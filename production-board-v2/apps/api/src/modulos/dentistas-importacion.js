import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {ApiError, authFor, csrf} from '../security.js';
import {parse} from '../contracts.js';
import {readOnly, requireAny, receiptFrom, commandRoute, fail, audit, requireSettings} from '../comun.js';
import {ESPECIALIDADES, correo, telefono, codigo, foldText, sql, clientesExistentes} from '../dominio/crm.js';
import {leerLibroSeguro, construirPlantilla, RechazoArchivo, LIMITES} from '../dominio/xlsx-seguro.js';

// ARR-06 y DP30 (docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md §2): importación de dentistas desde Excel. DP30: un dentista pide por UNA sola clínica o por su cuenta independiente (disparador
// capture_unique_dentist_link, migración 104), por eso la columna Clínica admite una sola. Copia el patrón de
// clientes-importacion.js (mismo filtro de archivo dominio/xlsx-seguro.js, validación sin efectos y carga todo o nada bajo bloqueo).
//  · GET  /api/v1/dentistas/doctores/importacion/plantilla   descarga la plantilla .xlsx (obligatoria marcada con «*»).
//  · POST /api/v1/dentistas/doctores/importacion/validacion  vista previa fila por fila, sin efectos.
//  · POST /api/v1/dentistas/doctores/importacion             carga: revalida bajo bloqueo y aplica todo o nada.
// Hoja «Dentistas», un dentista por renglón; el encabezado puede estar en el renglón 1 o en el 2. Los renglones cuyo nombre
// empieza con «ejemplo» se ignoran. Cada renglón crea lo mismo que el comando guardarDentista (modulos/dentistas.js).
// Sin valores de fábrica: lo que la fila no trae queda vacío (classification queda NULL).
const GESTIONAR = ['dentistas.gestionar'];
export const HOJA = 'Dentistas';
const ESPECIALIDAD_TEXTO = {prostodoncia: 'Prostodoncia', removible: 'Removible', implantologia: 'Implantología', ortodoncia: 'Ortodoncia', endodoncia: 'Endodoncia', general: 'General'};
const CANAL_TEXTO = {whatsapp: 'WhatsApp', telefono: 'Teléfono', email: 'Correo', app: 'App'};
const ESPECIALIDADES_VALIDAS = Object.fromEntries(ESPECIALIDADES.map(e => [foldText(ESPECIALIDAD_TEXTO[e]), e]));
const CANALES_VALIDOS = Object.fromEntries(Object.entries(CANAL_TEXTO).map(([k, t]) => [foldText(t), k]));
export const COLUMNAS = [
  {k: 'nombre', t: 'Nombre del dentista', req: true, ayuda: 'Máximo 160 caracteres. No puede repetir el de un dentista existente ni repetirse en el archivo.'},
  {k: 'clinica', t: 'Clínica', ayuda: 'Nombre de UNA clínica existente (un dentista pide por una sola clínica). Vacía: dentista independiente (se crea también su cuenta de cliente, si el laboratorio lo permite).'},
  {k: 'codigo', t: 'Código', ayuda: 'Letras, números, punto, guion o guion bajo; máximo 40. No puede repetirse.'},
  {k: 'especialidad', t: 'Especialidad', ayuda: `Una de: ${Object.values(ESPECIALIDAD_TEXTO).join(', ')}.`},
  {k: 'telefono', t: 'Teléfono', ayuda: 'Máximo 40 caracteres.'},
  {k: 'correo', t: 'Correo', ayuda: 'Correo electrónico válido.'},
  {k: 'canal', t: 'Canal preferido', ayuda: `Uno de: ${Object.values(CANAL_TEXTO).join(', ')}.`},
];
const CLAVE = c => foldText(c.t);
const MAX_FILAS = LIMITES.filas - 1;
const cuerpo = z.strictObject({file_name: z.string().trim().min(1).max(255), contenido_base64: z.string().min(1).max(7_200_000).regex(/^[A-Za-z0-9+/]+={0,2}$/),
  reference: z.string().trim().min(1).max(200).nullable().optional().default(null)});
const fila = z.strictObject({nombre: z.string().trim().min(1).max(160), codigo, telefono, email: correo});
// Mismo texto que TEXTO_INDEPENDIENTES_NO_PERMITIDOS de modulos/dentistas.js.
const TEXTO_INDEPENDIENTES_NO_PERMITIDOS = 'Este laboratorio no da de alta dentistas independientes como clientes. Da de alta una clínica o cambia la configuración de Clientes.';
const ESTADO_INDEPENDIENTE = 'activo';

const INSTRUCCIONES = [
  'Plantilla de importación de dentistas · Mancilla InovvaTech',
  'Llena la hoja «Dentistas», un dentista por fila, sin cambiar los encabezados. La columna marcada con «*» es obligatoria.',
  'Guarda como «Libro de Excel (.xlsx)». El ERP rechaza archivos con macros (.xlsm), formato antiguo (.xls), fórmulas, vínculos externos y objetos incrustados.',
  'Pega solo valores: una celda que empiece con = + - @ se rechaza porque Excel la interpretaría como fórmula.',
  'Los renglones cuyo nombre empieza con EJEMPLO se ignoran: no se cargan y no cuentan como error.',
  'Nada viene precargado: lo que deje vacío queda vacío.',
  `Máximo ${MAX_FILAS} dentistas por archivo.`,
  ...COLUMNAS.map(c => `${c.t}${c.req ? ' *' : ''}: ${c.ayuda}`),
];

export function plantilla() {
  return construirPlantilla({hoja: HOJA, columnas: COLUMNAS.map(c => c.t + (c.req ? ' *' : '')), instrucciones: INSTRUCCIONES});
}

// Archivo → filas o rechazo del filtro. Todo rechazo del filtro es 422 ARCHIVO_RECHAZADO con su motivo.
function leerArchivo({file_name, contenido_base64}) {
  let contenido;
  try {
    contenido = Buffer.from(contenido_base64, 'base64');
    return leerLibroSeguro({nombre: file_name, contenido, hoja: HOJA});
  } catch (e) {
    if (e instanceof RechazoArchivo) {
      const err = new ApiError(422, 'ARCHIVO_RECHAZADO', `ARCHIVO_RECHAZADO: ${e.motivo}: ${e.message}`);
      err.rechazo = {motivo: e.motivo, bytes: contenido?.length ?? 0};
      throw err;
    }
    throw e;
  }
}

export async function registrar({app, pool, config}) {
  const lab = config.labId;
  const command = commandRoute(app, pool, config);

  const auditarRechazo = (c, actor, key, nombre, err) => audit(c, config, {actor, operation: key, module: 'dentistas', entity: 'importacion_dentistas',
    action: 'importacion_rechazada', data: {motivo: err.rechazo.motivo, bytes: String(err.rechazo.bytes), archivo: String(nombre).replace(/[^\x20-\x7e]/g, '?').slice(0, 80)}});

  // Lee la hoja y valida cada fila. Sin efectos. `c` ya está dentro de una transacción.
  async function validar(c, filasHoja) {
    const generales = [];
    // El encabezado es el primer renglón (1 o 2) cuya celda corresponde a «Nombre del dentista».
    const esCabecera = f => (f ?? []).some(t => foldText(String(t).replace(/\*/g, '')) === CLAVE(COLUMNAS[0]));
    const filaCab = [1, 2].find(n => esCabecera(filasHoja[n]));
    if (!filaCab) generales.push('No se encontró el encabezado «Nombre del dentista» en el renglón 1 ni en el 2. Usa la plantilla del ERP.');
    const cabecera = (filasHoja[filaCab] ?? []).map(t => foldText(String(t).replace(/\*/g, '')));
    const idx = Object.fromEntries(COLUMNAS.map(col => [col.k, cabecera.indexOf(CLAVE(col))]));
    if (filaCab) {
      const desconocidas = cabecera.filter(x => x && !COLUMNAS.some(col => CLAVE(col) === x));
      const repetidas = cabecera.filter((x, i) => x && cabecera.indexOf(x) !== i);
      if (desconocidas.length) generales.push(`Columnas desconocidas: ${desconocidas.join(', ')}. Usa la plantilla del ERP.`);
      if (repetidas.length) generales.push(`Columnas repetidas: ${[...new Set(repetidas)].join(', ')}.`);
    }
    const datos = [];
    for (let n = (filaCab ?? 0) + 1; filaCab && n < filasHoja.length; n++) {
      const f = filasHoja[n];
      if (f && f.some(t => String(t).trim() !== '')) datos.push({n, f});
    }
    const val = (f, k) => (idx[k] < 0 ? '' : String(f[idx[k]] ?? '').trim());
    const esEjemplo = ({f}) => foldText(val(f, 'nombre')).startsWith('ejemplo');
    if (filaCab && !datos.length) generales.push('El archivo no tiene dentistas después del encabezado.');
    else if (filaCab && datos.every(esEjemplo)) generales.push('El archivo no tiene dentistas, solo renglones de ejemplo.');
    if (datos.filter(d => !esEjemplo(d)).length > MAX_FILAS) generales.push(`El archivo tiene ${datos.length} dentistas; el máximo es ${MAX_FILAS}. Divídelo en varias cargas.`);
    if (generales.length) return {general_errors: generales, lines: [], summary: resumen([])};

    const independientes = (await requireSettings(c, config, 'clientes.independientes')).payload.permitir_independientes;
    const estadosIniciales = (await requireSettings(c, config, 'clientes.transiciones')).payload.estados_iniciales;
    const clinicasPorNombre = new Map();
    for (const r of (await c.query("SELECT id,display_name FROM customers WHERE laboratory_id=$1 AND kind='clinic'", [lab])).rows) {
      const k = foldText(r.display_name);
      clinicasPorNombre.set(k, [...(clinicasPorNombre.get(k) ?? []), r.id]);
    }
    const nombresExistentes = new Set((await c.query('SELECT display_name FROM dentists WHERE laboratory_id=$1', [lab])).rows.map(r => foldText(r.display_name)));
    const codigosExistentes = new Set((await c.query('SELECT code FROM dentist_profiles WHERE laboratory_id=$1 AND code IS NOT NULL', [lab])).rows.map(r => r.code));
    const clientes = await clientesExistentes(c, lab);
    const vistosCodigo = new Set(), vistosNombre = new Set();
    const lineas = datos.map(({n, f}) => {
      const l = {line: n, nombre: val(f, 'nombre'), clinicas: [], independiente: false, errors: [], warnings: []};
      if (esEjemplo({f})) {
        l.ejemplo = true; l.warnings.push('Renglón de ejemplo: no se importa'); return l;
      }
      const r = fila.safeParse({nombre: l.nombre, codigo: val(f, 'codigo'), telefono: val(f, 'telefono'), email: val(f, 'correo')});
      if (!r.success) {
        for (const i of r.error.issues) {
          const col = {nombre: 'nombre', codigo: 'codigo', telefono: 'telefono', email: 'correo'}[i.path[0]];
          l.errors.push(`${COLUMNAS.find(x => x.k === col)?.t ?? i.path[0]}: valor inválido.`);
        }
      }
      const d = r.success ? r.data : {};
      // Clínicas: cada nombre debe existir una sola vez entre las clínicas (kind='clinic').
      const ids = [];
      const nombresClinica = val(f, 'clinica').split(/[;,]/).map(x => x.trim()).filter(Boolean);
      if (nombresClinica.length > 1) l.errors.push('Un dentista pide por una sola clínica (o es independiente); este renglón trae varias. Deja una.');
      else for (const nombre of nombresClinica) {
        const hit = clinicasPorNombre.get(foldText(nombre)) ?? [];
        if (!hit.length) l.errors.push(`La clínica «${nombre}» no existe.`);
        else if (hit.length > 1) l.errors.push(`El nombre de clínica «${nombre}» coincide con más de una clínica.`);
        else {ids.push(hit[0]); l.clinicas.push(nombre);}
      }
      l.independiente = !nombresClinica.length;
      if (l.independiente) {
        if (!independientes) l.errors.push(TEXTO_INDEPENDIENTES_NO_PERMITIDOS);
        else if (!estadosIniciales.includes(ESTADO_INDEPENDIENTE)) l.errors.push(`La cuenta del dentista independiente nace en estado «${ESTADO_INDEPENDIENTE}», que la configuración de Clientes no admite como estado inicial.`);
      }
      const esp = val(f, 'especialidad');
      const canal = val(f, 'canal');
      const especialidad = esp ? ESPECIALIDADES_VALIDAS[foldText(esp)] : null;
      const canalPref = canal ? CANALES_VALIDOS[foldText(canal)] : null;
      if (esp && !especialidad) l.errors.push(`Especialidad: «${esp}» no es válida. Usa ${Object.values(ESPECIALIDAD_TEXTO).join(', ')}.`);
      if (canal && !canalPref) l.errors.push(`Canal preferido: «${canal}» no es válido. Usa ${Object.values(CANAL_TEXTO).join(', ')}.`);
      if (d.codigo) {
        if (codigosExistentes.has(d.codigo)) l.errors.push(`El código «${d.codigo}» ya existe.`);
        else if (vistosCodigo.has(d.codigo)) l.errors.push(`El código «${d.codigo}» se repite en el archivo.`);
        vistosCodigo.add(d.codigo);
      }
      if (d.nombre) {
        const nf = foldText(d.nombre);
        if (nombresExistentes.has(nf)) l.errors.push(`Ya existe un dentista con el nombre «${d.nombre}».`);
        else if (vistosNombre.has(nf)) l.errors.push(`El nombre «${d.nombre}» se repite en el archivo.`);
        else if (l.independiente && clientes.nombreRepetido(d.nombre)) l.errors.push(`Ya existe un cliente con el nombre «${d.nombre}»: la cuenta propia del dentista no puede repetirlo.`);
        vistosNombre.add(nf);
      }
      l.datos = {nombre: d.nombre, codigo: d.codigo ?? null, especialidad, telefono: d.telefono ?? null, email: d.email ?? null, canal: canalPref, clinicas: ids};
      return l;
    });
    const reales = lineas.filter(l => !l.ejemplo);
    return {general_errors: [], lines: lineas.map(({datos: _, ...l}) => ({...l, ok: !l.errors.length})), summary: resumen(reales), _datos: reales};
  }
  const resumen = ls => ({lines: ls.length, ok: ls.filter(l => !l.errors.length).length, with_errors: ls.filter(l => l.errors.length).length});

  app.get('/api/v1/dentistas/doctores/importacion/plantilla', {config:{acceso:{sesion:'permiso de gestión de dentistas (el manejador)'}}}, (req, reply) => readOnly(pool, async c => {
    const auth = await authFor(c, config, req.cookies.innovatech_session);
    requireAny(auth, ...GESTIONAR);
    return plantilla();
  }).then(buf => reply.header('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    .header('content-disposition', 'attachment; filename="plantilla-dentistas.xlsx"').header('cache-control', 'no-store').send(buf)));

  app.post('/api/v1/dentistas/doctores/importacion/validacion', {config:{acceso:{sesion:'permiso de gestión de dentistas (el manejador)'}},bodyLimit: 7_500_000}, async req => {
    let rechazo = null, actor = null;
    const out = await readOnly(pool, async c => {
      const auth = await authFor(c, config, req.cookies.innovatech_session);
      csrf(req, auth, config);
      requireAny(auth, ...GESTIONAR);
      actor = auth.user_id;
      const body = parse(cuerpo, req.body);
      try {
        const r = await validar(c, leerArchivo(body));
        const {_datos, ...vista} = r;
        return vista;
      } catch (e) {
        if (e.rechazo) {rechazo = {e, nombre: body.file_name}; return null;}
        throw e;
      }
    });
    if (rechazo) {
      const c = await pool.connect();
      try {
        await c.query('BEGIN');
        await auditarRechazo(c, actor, null, rechazo.nombre, rechazo.e);
        await c.query('COMMIT');
      } catch (e) {await c.query('ROLLBACK').catch(() => {}); throw e;} finally {c.release();}
      throw rechazo.e;
    }
    return out;
  });

  command('/api/v1/dentistas/doctores/importacion', {
    name: 'importarDentistas', permissions: GESTIONAR, bodyLimit: 7_500_000, schema: cuerpo,
    receipt: receiptFrom({operation_id: z.string(), creados: z.string(), file_name: z.string()}),
    onRejected: async ({client: c, auth, key, body, error}) => {
      if (error?.rechazo) await auditarRechazo(c, auth.user_id, key, body.file_name, error);
    },
    execute: async ({client: c, auth, key, body}) => {
      await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`importarDentistas:${lab}`]);
      await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`importarClientes:${lab}`]); // crea cuentas propias: la misma cola que las altas de clientes
      const r = await validar(c, leerArchivo(body));
      if (r.general_errors.length) fail(422, 'CARGA_INVALIDA', r.general_errors.join(' '));
      const malas = r._datos.filter(l => l.errors.length);
      if (malas.length) fail(422, 'CARGA_INVALIDA', `${malas.length} fila(s) con errores (${malas.slice(0, 5).map(l => l.line).join(', ')}${malas.length > 5 ? '…' : ''}); no se cargó ninguna`);
      for (const {datos: d, line, independiente} of r._datos) {
        const id = randomUUID();
        // Igual que guardarDentista (modulos/dentistas.js).
        await sql(c, 'SELECT created FROM public.crm_upsert_dentist($1,$2,$3,$4,true)', [auth.user_id, key, id, d.nombre]);
        await sql(c, `INSERT INTO dentist_profiles(laboratory_id,dentist_id,code,specialty,phone,email,preferred_channel,classification) VALUES($1,$2,$3,$4,$5,$6,$7,NULL)`,
          [lab, id, d.codigo, d.especialidad, d.telefono, d.email, d.canal]);
        for (const cl of d.clinicas) await sql(c, 'SELECT changed FROM public.crm_set_dentist_link($1,$2,$3,$4,true)', [auth.user_id, key, cl, id]);
        let customerId = null;
        if (independiente) {
          // Réplica de crearCuentaIndependiente (modulos/dentistas.js ~125-138): decisión de David del 2026-11-09, el dentista sin
          // clínica nace con su cuenta de cliente independiente, mismo nombre y estado «activo». La configuración ya se validó arriba.
          customerId = randomUUID();
          await sql(c, "SELECT created FROM public.crm_upsert_customer($1,$2,$3,'independent_dentist',$4,true)", [auth.user_id, key, customerId, d.nombre]);
          await sql(c, `INSERT INTO customer_profiles(laboratory_id,customer_id,code,status,phone,email,preferred_channels) VALUES($1,$2,$3,$4,$5,$6,$7)`,
            [lab, customerId, null, ESTADO_INDEPENDIENTE, d.telefono, d.email, d.canal ? [d.canal] : []]);
          await c.query('INSERT INTO customer_portal_settings(laboratory_id,customer_id) VALUES($1,$2)', [lab, customerId]);
          await sql(c, 'SELECT changed FROM public.crm_set_dentist_link($1,$2,$3,$4,true)', [auth.user_id, key, customerId, id]);
        }
        await audit(c, config, {actor: auth.user_id, operation: key, module: 'dentistas', entity: 'dentista', entityId: id, action: 'dentista_creado',
          data: {codigo: d.codigo, clinicas: String(d.clinicas.length), cuenta_independiente: customerId, via: 'importacion', fila: String(line)}});
      }
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'dentistas', entity: 'importacion_dentistas', action: 'importacion_dentistas',
        data: {archivo: body.file_name.replace(/[^\x20-\x7e]/g, '?').slice(0, 80), filas: String(r._datos.length), creados: String(r._datos.length), referencia: body.reference}});
      return {status: 201, result: {operation_id: key, creados: String(r._datos.length), file_name: body.file_name}};
    },
  });
}
