import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {ApiError, authFor, csrf} from '../security.js';
import {parse} from '../contracts.js';
import {readOnly, requireAny, receiptFrom, commandRoute, fail, audit, requireSettings} from '../comun.js';
import {ESTADOS, CANALES, texto, correo, telefono, codigo, zona, contacto, foldText, sql} from '../dominio/crm.js';
import {leerLibroSeguro, construirPlantilla, RechazoArchivo, LIMITES} from '../dominio/xlsx-seguro.js';

// Importación de clientes (clínicas) desde Excel. Respuesta 25 del cuestionario de Captura (David, 2026-10-22): los clientes
// existentes vienen en un Excel y el ERP lo importa, con un filtro que no acepte archivos modificados, con macros ni con
// código malicioso. El filtro vive en dominio/xlsx-seguro.js y corre ANTES de leer el contenido; el archivo nunca se guarda
// (solo queda en la bitácora que se rechazó, con el motivo, sin el contenido).
//  · GET  /api/v1/dentistas/clientes/importacion/plantilla  descarga la plantilla .xlsx (obligatorias marcadas con «*»).
//  · POST /api/v1/dentistas/clientes/importacion/validacion vista previa fila por fila, sin efectos.
//  · POST /api/v1/dentistas/clientes/importacion            carga: revalida bajo bloqueo y aplica todo o nada.
// Permiso: el mismo que da de alta clientes (dentistas.gestionar). Cada fila se valida con las mismas reglas del alta
// individual (dominio/crm.js, estados iniciales de clientes.transiciones, zona del catálogo). Solo clínicas; sin sede,
// segmento, lista de precios ni crédito (esas condiciones comerciales las captura quien tiene permiso económico en la ficha).
// Sin valores de fábrica: todo lo que no trae la fila queda vacío; el portal de la clínica nace con los valores de la tabla.
const GESTIONAR = ['dentistas.gestionar'];
export const HOJA = 'Clientes';
export const COLUMNAS = [
  {k: 'nombre', t: 'Nombre', req: true, ayuda: 'Nombre de la clínica o cuenta. Máximo 200 caracteres. No puede repetir el de un cliente existente.'},
  {k: 'estado', t: 'Estado', req: true, ayuda: `Uno de: ${ESTADOS.join(', ')} (el laboratorio decide cuáles admite como estado inicial en Configuración).`},
  {k: 'codigo', t: 'Código', ayuda: 'Letras, números, punto, guion o guion bajo; máximo 40. No puede repetirse.'},
  {k: 'razon_social', t: 'Razón social', ayuda: 'Máximo 200 caracteres.'},
  {k: 'direccion', t: 'Dirección', ayuda: 'Máximo 500 caracteres.'},
  {k: 'telefono', t: 'Teléfono', ayuda: 'Máximo 40 caracteres.'},
  {k: 'correo', t: 'Correo', ayuda: 'Correo electrónico válido.'},
  {k: 'horario', t: 'Horario', ayuda: 'Máximo 200 caracteres.'},
  {k: 'canales', t: 'Canales', ayuda: `Separados por punto y coma: ${CANALES.join(', ')}.`},
  {k: 'zona', t: 'Zona', ayuda: 'Código de una zona activa del catálogo de zonas (Configuración).'},
  {k: 'contacto_nombre', t: 'Contacto', ayuda: 'Nombre de la persona de contacto (opcional).'},
  {k: 'contacto_telefono', t: 'Teléfono del contacto', ayuda: 'Solo con Contacto.'},
  {k: 'contacto_correo', t: 'Correo del contacto', ayuda: 'Solo con Contacto.'},
];
const CLAVE = c => foldText(c.t);
const MAX_FILAS = LIMITES.filas - 1;
const cuerpo = z.strictObject({file_name: z.string().trim().min(1).max(255), contenido_base64: z.string().min(1).max(7_200_000).regex(/^[A-Za-z0-9+/]+={0,2}$/),
  reference: z.string().trim().min(1).max(200).nullable().optional().default(null)});
const fila = z.strictObject({nombre: z.string().trim().min(1).max(200), estado: z.enum(ESTADOS), codigo, razon_social: texto(200), direccion: texto(500),
  telefono, correo, horario: texto(200), zona, canales: z.array(z.enum(CANALES)).max(4).refine(v => new Set(v).size === v.length, 'canales repetidos'),
  contacto: contacto.nullable()});

const INSTRUCCIONES = [
  'Plantilla de importación de clientes (clínicas) · Inovatech ERP',
  'Llene la hoja «Clientes», una clínica por fila, sin cambiar los encabezados. Las columnas marcadas con «*» son obligatorias.',
  'Guarde como «Libro de Excel (.xlsx)». El ERP rechaza archivos con macros (.xlsm), formato antiguo (.xls), fórmulas, vínculos externos y objetos incrustados.',
  'Pegue solo valores: una celda que empiece con = + - @ se rechaza porque Excel la interpretaría como fórmula.',
  'Nada viene precargado: el ERP no inventa estados, zonas, canales ni condiciones comerciales; lo que deje vacío queda vacío.',
  `Máximo ${MAX_FILAS} clientes por archivo.`,
  ...COLUMNAS.map(c => `${c.t}${c.req ? ' *' : ''}: ${c.ayuda}`),
];

export function plantilla() {
  return construirPlantilla({hoja: HOJA, columnas: COLUMNAS.map(c => c.t + (c.req ? ' *' : '')), instrucciones: INSTRUCCIONES});
}

// Archivo → buffer o rechazo del filtro. Todo rechazo del filtro es 422 ARCHIVO_RECHAZADO con su motivo.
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

  // Bitácora del intento rechazado: solo el motivo, el tamaño y el nombre recortado; jamás el contenido.
  const auditarRechazo = (c, actor, key, nombre, err) => audit(c, config, {actor, operation: key, module: 'dentistas', entity: 'importacion_clientes',
    action: 'importacion_rechazada', data: {motivo: err.rechazo.motivo, bytes: String(err.rechazo.bytes), archivo: String(nombre).replace(/[^\x20-\x7e]/g, '?').slice(0, 80)}});

  // Lee la hoja y valida cada fila con las reglas del alta. Sin efectos. `c` ya está dentro de una transacción.
  async function validar(c, filasHoja) {
    const generales = [];
    const cabecera = (filasHoja[1] ?? []).map(t => foldText(String(t).replace(/\*/g, '')));
    const idx = Object.fromEntries(COLUMNAS.map(col => [col.k, cabecera.indexOf(CLAVE(col))]));
    const desconocidas = cabecera.filter((x, i) => x && !COLUMNAS.some(col => CLAVE(col) === x));
    const repetidas = cabecera.filter((x, i) => x && cabecera.indexOf(x) !== i);
    const faltan = COLUMNAS.filter(col => col.req && idx[col.k] < 0).map(col => col.t);
    if (desconocidas.length) generales.push(`Columnas desconocidas: ${desconocidas.join(', ')}. Use la plantilla del ERP.`);
    if (repetidas.length) generales.push(`Columnas repetidas: ${[...new Set(repetidas)].join(', ')}.`);
    if (faltan.length) generales.push(`Faltan columnas obligatorias: ${faltan.join(', ')}.`);
    const datos = [];
    for (let n = 2; n < filasHoja.length; n++) {
      const f = filasHoja[n];
      if (f && f.some(t => String(t).trim() !== '')) datos.push({n, f});
    }
    if (!datos.length) generales.push('El archivo no tiene clientes después del encabezado.');
    if (datos.length > MAX_FILAS) generales.push(`El archivo tiene ${datos.length} clientes; el máximo es ${MAX_FILAS}. Divídalo en varias cargas.`);
    if (generales.length) return {general_errors: generales, lines: [], summary: resumen([])};
    const val = (f, k) => (idx[k] < 0 ? '' : String(f[idx[k]] ?? '').trim());
    const cfg = (await requireSettings(c, config, 'clientes.transiciones')).payload;
    const zonas = new Set((await c.query("SELECT code FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='zonas' AND active", [lab])).rows.map(r => r.code));
    const codigos = new Set((await c.query('SELECT code FROM customer_profiles WHERE laboratory_id=$1 AND code IS NOT NULL', [lab])).rows.map(r => r.code));
    const nombres = new Set((await c.query('SELECT display_name FROM customers WHERE laboratory_id=$1', [lab])).rows.map(r => foldText(r.display_name)));
    const vistosCodigo = new Set(), vistosNombre = new Set();
    const lineas = datos.map(({n, f}) => {
      const l = {line: n, nombre: val(f, 'nombre'), estado: val(f, 'estado'), codigo: val(f, 'codigo'), errors: [], warnings: []};
      const canales = val(f, 'canales').split(/[;,]/).map(s => foldText(s)).filter(Boolean);
      const nombreContacto = val(f, 'contacto_nombre');
      if (!nombreContacto && (val(f, 'contacto_telefono') || val(f, 'contacto_correo'))) l.errors.push('Hay teléfono o correo de contacto sin el nombre del contacto.');
      const r = fila.safeParse({nombre: l.nombre, estado: foldText(l.estado), codigo: l.codigo, razon_social: val(f, 'razon_social'), direccion: val(f, 'direccion'),
        telefono: val(f, 'telefono'), correo: val(f, 'correo'), horario: val(f, 'horario'), zona: val(f, 'zona'), canales,
        contacto: nombreContacto ? {nombre: nombreContacto, telefono: val(f, 'contacto_telefono'), email: val(f, 'contacto_correo'), es_principal: true} : null});
      if (!r.success) {
        for (const i of r.error.issues) l.errors.push(`${COLUMNAS.find(col => col.k === (i.path[0] === 'correo' ? 'correo' : i.path[0] === 'contacto' ? 'contacto_nombre' : i.path[0]))?.t ?? i.path[0]}: valor inválido.`);
      } else {
        l.datos = r.data;
        if (!cfg.estados_iniciales.includes(r.data.estado)) l.errors.push(`Estado inicial «${r.data.estado}» no admitido por la configuración de Clientes.`);
        if (r.data.zona && !zonas.has(r.data.zona)) l.errors.push(`La zona «${r.data.zona}» no existe o está inactiva en el catálogo de zonas.`);
        if (r.data.codigo) {
          if (codigos.has(r.data.codigo)) l.errors.push(`El código «${r.data.codigo}» ya existe.`);
          else if (vistosCodigo.has(r.data.codigo)) l.errors.push(`El código «${r.data.codigo}» se repite en el archivo.`);
          vistosCodigo.add(r.data.codigo);
        }
        const nf = foldText(r.data.nombre);
        if (nombres.has(nf)) l.errors.push(`Ya existe un cliente con el nombre «${r.data.nombre}».`);
        else if (vistosNombre.has(nf)) l.errors.push(`El nombre «${r.data.nombre}» se repite en el archivo.`);
        vistosNombre.add(nf);
      }
      return l;
    });
    return {general_errors: [], lines: lineas.map(({datos: _, ...l}) => ({...l, ok: !l.errors.length})), summary: resumen(lineas), _datos: lineas};
  }
  const resumen = ls => ({lines: ls.length, ok: ls.filter(l => !l.errors.length).length, with_errors: ls.filter(l => l.errors.length).length});

  app.get('/api/v1/dentistas/clientes/importacion/plantilla', (req, reply) => readOnly(pool, async c => {
    const auth = await authFor(c, config, req.cookies.innovatech_session);
    requireAny(auth, ...GESTIONAR);
    return plantilla();
  }).then(buf => reply.header('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    .header('content-disposition', 'attachment; filename="plantilla-clientes.xlsx"').header('cache-control', 'no-store').send(buf)));

  app.post('/api/v1/dentistas/clientes/importacion/validacion', {bodyLimit: 7_500_000}, async req => {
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
        if (e.rechazo) {rechazo = {e, nombre: body.file_name};return null;}
        throw e;
      }
    });
    if (rechazo) {
      const c = await pool.connect();
      try {
        await c.query('BEGIN');
        await auditarRechazo(c, actor, null, rechazo.nombre, rechazo.e);
        await c.query('COMMIT');
      } catch (e) {await c.query('ROLLBACK').catch(() => {});throw e;} finally {c.release();}
      throw rechazo.e;
    }
    return out;
  });

  command('/api/v1/dentistas/clientes/importacion', {
    name: 'importarClientes', permissions: GESTIONAR, bodyLimit: 7_500_000, schema: cuerpo,
    receipt: receiptFrom({operation_id: z.string(), creados: z.string(), file_name: z.string()}),
    onRejected: async ({client: c, auth, key, body, error}) => {
      if (error?.rechazo) await auditarRechazo(c, auth.user_id, key, body.file_name, error);
    },
    execute: async ({client: c, auth, key, body}) => {
      await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`importarClientes:${lab}`]);
      const r = await validar(c, leerArchivo(body));
      if (r.general_errors.length) fail(422, 'CARGA_INVALIDA', r.general_errors.join(' '));
      const malas = r._datos.filter(l => l.errors.length);
      if (malas.length) fail(422, 'CARGA_INVALIDA', `${malas.length} fila(s) con errores (${malas.slice(0, 5).map(l => l.line).join(', ')}${malas.length > 5 ? '…' : ''}); no se cargó ninguna`);
      for (const {datos: d, line} of r._datos) {
        const id = randomUUID();
        await sql(c, "SELECT created FROM public.crm_upsert_customer($1,$2,$3,'clinic',$4,true)", [auth.user_id, key, id, d.nombre]);
        await sql(c, `INSERT INTO customer_profiles(laboratory_id,customer_id,code,legal_name,status,address,phone,email,schedule,preferred_channels,zone_code)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [lab, id, d.codigo ?? null, d.razon_social ?? null, d.estado, d.direccion ?? null, d.telefono ?? null, d.correo ?? null, d.horario ?? null, d.canales, d.zona ?? null]);
        let billing = null;
        if (d.contacto) {
          billing = randomUUID();
          await c.query(`INSERT INTO customer_contacts(laboratory_id,id,customer_id,name,role_label,phone,email,is_billing,is_primary) VALUES($1,$2,$3,$4,NULL,$5,$6,false,true)`,
            [lab, billing, id, d.contacto.nombre, d.contacto.telefono ?? null, d.contacto.email ?? null]);
        }
        await c.query('INSERT INTO customer_portal_settings(laboratory_id,customer_id) VALUES($1,$2)', [lab, id]);
        await audit(c, config, {actor: auth.user_id, operation: key, module: 'dentistas', entity: 'cliente', entityId: id, action: 'cliente_creado',
          data: {tipo: 'clinic', codigo: d.codigo ?? null, estado: d.estado, via: 'importacion', fila: String(line)}});
      }
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'dentistas', entity: 'importacion_clientes', action: 'importacion_clientes',
        data: {archivo: body.file_name.replace(/[^\x20-\x7e]/g, '?').slice(0, 80), filas: String(r._datos.length), creados: String(r._datos.length), referencia: body.reference}});
      return {status: 201, result: {operation_id: key, creados: String(r._datos.length), file_name: body.file_name}};
    },
  });
}
