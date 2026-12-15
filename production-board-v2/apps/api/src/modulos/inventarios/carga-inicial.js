import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {ApiError, authFor, csrf} from '../../security.js';
import {parse, uuid} from '../../contracts.js';
import {readOnly, requireAny, receiptFrom, fail, audit, isoText, QUANTITY} from '../../comun.js';
import {LEER, folio, fechaLaboratorio, bloquearClaves, insertarMovimiento, verCostos} from '../../dominio/inventarios.js';
import {NO_CADUCA, skusSinCaducidad, vencidoEn} from '../../dominio/caducidad.js';
import {leerCsv, columnaCsv} from '../../dominio/csv.js';
import {fechaDiaTexto} from '../../../../../shared/fechas-texto.js';

// D17 (David, 2026-10-04): carga inicial de inventario por importación CSV validada (migración 046). El laboratorio entrega
// lo que ya tiene en sus almacenes el primer día; cada línea entra al libro mayor como un hecho propio («carga inicial»),
// con lote, caducidad, almacén y costo explícito, de referencia (AUD-22) o desconocido (nunca cero).
//  · Validación sin efectos (POST …/carga-inicial/validacion) y carga (POST …/carga-inicial): la misma regla, línea por
//    línea; la carga revalida bajo bloqueo y aplica todo o nada.
//  · Una posición (artículo, almacén) que ya tiene movimientos no admite carga inicial: lo que llegue después se recibe o se
//    ajusta por conteo. Así la carga no duplica existencias.
//  · Caducidad vacía solo en una categoría «no caduca» (D18). Un lote vencido se acepta con aviso: refleja lo que hay y queda
//    caducado (no elegible) hasta su baja.
//  · La autoriza el permiso de ajuste (inventario.ajustar), el mismo de las correcciones de captura (D15).
// AUD-22 (David, 2026-10-06; R15): Almacén carga cantidades, lotes y caducidades; el costo de cada lote lo captura quien
// tiene el permiso de costos o sale del costo de referencia del artículo:
//  · con inventario.costos, el costo_unitario que traiga la línea es el del lote («capturado»);
//  · una línea sin costo toma el costo de referencia del artículo, leído al registrar la carga y guardado en su línea:
//    queda congelado aunque la referencia cambie después («referencia»);
//  · sin costo de referencia (o con referencia cero: la carga nunca guarda cero) el lote queda sin costo (NULL, como hoy:
//    la valuación lo trata como cualquier lote sin costo, desconocido y nunca cero) y la vista previa lo avisa;
//  · si quien no tiene el permiso envía algún costo_unitario, la validación y la carga completas se rechazan con 403, como
//    el precio de una OC (AUD-03). Por eso la columna costo_unitario es opcional: la plantilla sin el permiso no la trae;
//  · la vista previa muestra el costo solo con el permiso (a los demás, de dónde saldrá) y la bitácora guarda la procedencia
//    de cada línea (capturado, referencia o desconocido), sin montos.
export const COLUMNAS = ['articulo', 'almacen', 'lote', 'caducidad', 'cantidad', 'costo_unitario', 'documento'];
const OPCIONALES = ['costo_unitario', 'documento'];
const OBLIGATORIAS = COLUMNAS.filter(c => !OPCIONALES.includes(c));
const MAX_FILAS = 2000;
const LOTE = /^[A-Za-z0-9][A-Za-z0-9._\-/]{0,59}$/;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const AJUSTAR = 'inventario.ajustar';
const cuerpo = z.strictObject({csv: z.string().min(1).max(250000), reference: z.string().trim().min(1).max(200),
  file_name: z.string().trim().min(1).max(200).nullable().optional().default(null)});
// Procedencia del costo de cada línea: la escribió quien tiene el permiso, la referencia del artículo o ninguna (desconocido).
const PROCEDENCIAS = {capturado: 'capturado', referencia: 'referencia', sin_costo: 'desconocido'};
const SIN_PERMISO_COSTO = 'el costo de cada lote lo captura quien tiene el permiso de costos («Pagos y costos»); sin ese permiso, deja vacía la '
  + 'columna costo_unitario o quítala: cada lote toma el costo de referencia del artículo';
// Aviso de la línea que queda sin costo. Es el mismo sin referencia y con referencia cero: la vista previa la ve quien no
// tiene el permiso de costos, y decirle que la referencia es cero sería mostrarle un costo (AUD-03; revisión de aud/compras).
const AVISO_SIN_COSTO = 'Sin costo: el artículo no tiene costo de referencia (o lo tiene en cero); el lote queda con costo «desconocido» (nunca cero).';

// ¿Trae el archivo algún costo (una celda no vacía en una columna costo_unitario)? Un archivo ilegible no se juzga aquí: la
// validación lo rechaza con su error.
function traeCostos(csv) {
  let filas;
  try {filas = leerCsv(csv).filas;} catch {return false;}
  const columnas = (filas[0] ?? []).flatMap((x, i) => (columnaCsv(x) === 'costo_unitario' ? [i] : []));
  return filas.slice(1).some(f => columnas.some(i => (f[i] ?? '').trim() !== ''));
}
// AUD-22: sin el permiso de costos, cualquier costo en el archivo rechaza la petición completa (403, antes de validar o cargar).
function exigirPermisoCosto(auth, csv) {
  if (!verCostos(auth) && traeCostos(csv)) throw new ApiError(403, 'NO_AUTORIZADO', `NO_AUTORIZADO: ${SIN_PERMISO_COSTO}`);
}

// Valida el archivo completo. Devuelve cada línea con sus errores y avisos, los errores del archivo y un resumen; sin efectos.
// Cada línea con artículo trae de dónde sale su costo (cost_origin) y el costo que tendrá el lote (unit_cost): el capturado o
// la referencia vigente del artículo. Quien llama oculta unit_cost a quien no tiene el permiso de costos.
export async function validarCarga(c, config, {csv}) {
  const generales = [];
  let filas;
  try {filas = leerCsv(csv).filas;} catch (e) {return {general_errors: [`Archivo ilegible: ${e.message}.`], lines: [], summary: resumen([])};}
  if (!filas.length) return {general_errors: ['El archivo está vacío.'], lines: [], summary: resumen([])};
  const cabecera = filas[0].map(columnaCsv);
  const repetidas = cabecera.filter((x, i) => cabecera.indexOf(x) !== i);
  const desconocidas = cabecera.filter(x => !COLUMNAS.includes(x));
  const faltan = OBLIGATORIAS.filter(x => !cabecera.includes(x));
  if (repetidas.length) generales.push(`Columnas repetidas: ${[...new Set(repetidas)].join(', ')}.`);
  if (desconocidas.length) generales.push(`Columnas desconocidas: ${desconocidas.join(', ')}. Las columnas son: ${COLUMNAS.join(', ')}.`);
  if (faltan.length) generales.push(`Faltan columnas: ${faltan.join(', ')}.`);
  if (filas.length - 1 > MAX_FILAS) generales.push(`El archivo tiene ${filas.length - 1} líneas; el máximo es ${MAX_FILAS}. Divídelo en varias cargas.`);
  if (filas.length < 2) generales.push('El archivo no tiene líneas después de la cabecera.');
  if (generales.length) return {general_errors: generales, lines: [], summary: resumen([])};
  const valor = (f, col) => (f[cabecera.indexOf(col)] ?? '').trim();
  const lineas = filas.slice(1).map((f, i) => ({line: i + 1, articulo: valor(f, 'articulo'), almacen: valor(f, 'almacen'), lote: valor(f, 'lote'),
    caducidad: valor(f, 'caducidad'), cantidad: valor(f, 'cantidad'), costo_unitario: valor(f, 'costo_unitario'),
    documento: cabecera.includes('documento') ? valor(f, 'documento') : '', errors: [], warnings: [], sku_id: null, warehouse_id: null, lot_id: null,
    expires_at: null, unit: null, lot_exists: false, cost_origin: null, unit_cost: null,
    extra_cells: f.length > cabecera.length && f.slice(cabecera.length).some(x => x.trim() !== '')}));
  const fecha = await fechaLaboratorio(c, config);
  // AUD-22: el costo de referencia vigente de cada artículo (el que tomará la línea sin costo capturado).
  const skus = new Map((await c.query(`SELECT s.id,s.code,s.unit,s.active,p.reference_cost::text AS reference_cost, coalesce(p.whole_units,false) AS whole_units FROM skus s
    LEFT JOIN inventory_sku_profiles p ON (p.laboratory_id,p.sku_id)=(s.laboratory_id,s.id) WHERE s.laboratory_id=$1 AND s.code=ANY($2::text[])`,
    [config.labId, [...new Set(lineas.map(l => l.articulo))]])).rows.map(r => [r.code, r]));
  const almacenes = new Map((await c.query('SELECT id,code,active FROM warehouses WHERE laboratory_id=$1 AND code=ANY($2::text[])',
    [config.labId, [...new Set(lineas.map(l => l.almacen))]])).rows.map(r => [r.code, r]));
  const sinCaducidad = await skusSinCaducidad(c, config, [...skus.values()].map(s => s.id));
  for (const l of lineas) {
    if (l.extra_cells) l.errors.push('La línea tiene más celdas que la cabecera.');
    const s = skus.get(l.articulo);
    if (!l.articulo) l.errors.push('Falta el artículo.');
    else if (!s) l.errors.push(`El artículo ${l.articulo} no existe.`);
    else if (!s.active) l.errors.push(`El artículo ${l.articulo} está inactivo.`);
    else {l.sku_id = s.id; l.unit = s.unit;}
    const w = almacenes.get(l.almacen);
    if (!l.almacen) l.errors.push('Falta el almacén.');
    else if (!w) l.errors.push(`El almacén ${l.almacen} no existe.`);
    else if (!w.active) l.errors.push(`El almacén ${l.almacen} está inactivo.`);
    else l.warehouse_id = w.id;
    if (!LOTE.test(l.lote)) l.errors.push(l.lote ? `Código de lote inválido «${l.lote}»: letras, números, punto, guion o diagonal, sin espacios.` : 'Falta el lote.');
    if (!l.caducidad) {
      if (l.sku_id && sinCaducidad.has(l.sku_id)) l.expires_at = NO_CADUCA;
      else if (l.sku_id) l.errors.push('Falta la caducidad: la categoría del artículo no está configurada como «no caduca».');
    } else if (!FECHA.test(l.caducidad) || Number.isNaN(Date.parse(`${l.caducidad}T00:00:00Z`)) || new Date(`${l.caducidad}T00:00:00Z`).toISOString().slice(0, 10) !== l.caducidad) {
      l.errors.push(`Caducidad inválida «${l.caducidad}»: usa AAAA-MM-DD.`);
    } else {
      l.expires_at = l.caducidad;
      if (vencidoEn(l.caducidad, fecha)) l.warnings.push(`El lote venció el ${fechaDiaTexto(l.caducidad)}: quedará como caducado (no elegible) hasta su baja.`);
    }
    if (!QUANTITY.test(l.cantidad) || !/[1-9]/.test(l.cantidad)) l.errors.push(`Cantidad inválida «${l.cantidad}»: un número mayor que cero, con punto decimal y hasta 4 decimales.`);
    // D5: un artículo de pieza entera se carga en piezas completas; la fracción de una pieza abierta se registra desde Unidades abiertas.
    else if (s?.whole_units && /\.\d*[1-9]/.test(l.cantidad)) l.errors.push(`El artículo ${l.articulo} se maneja por pieza entera: la cantidad debe ser un número entero.`);
    // El costo cabe en la línea (numeric(14,4): hasta 10 enteros y 4 decimales, como QUANTITY); uno mayor es un error de la
    // línea, no un fallo al insertar (revisión de aud/compras).
    const costoInvalido = l.costo_unitario && (!QUANTITY.test(l.costo_unitario) || !/[1-9]/.test(l.costo_unitario));
    if (costoInvalido) {
      l.errors.push(`Costo unitario inválido «${l.costo_unitario}»: un número mayor que cero y menor que diez mil millones, con punto decimal y hasta 4 decimales; `
        + 'déjalo vacío para tomar el costo de referencia del artículo.');
    }
    // AUD-22: costo capturado, o el de referencia del artículo; sin referencia (o en cero) el lote queda sin costo.
    if (!s || costoInvalido) l.cost_origin = null;
    else if (l.costo_unitario) Object.assign(l, {cost_origin: 'capturado', unit_cost: l.costo_unitario});
    else if (s.reference_cost !== null && /[1-9]/.test(s.reference_cost)) Object.assign(l, {cost_origin: 'referencia', unit_cost: s.reference_cost});
    else {
      l.cost_origin = 'sin_costo';
      l.warnings.push(AVISO_SIN_COSTO);
    }
    if (l.documento.length > 200) l.errors.push('El documento tiene más de 200 caracteres.');
  }
  // Repetidas en el archivo y lotes de un mismo artículo con dos caducidades.
  const vistas = new Map(), caducidades = new Map();
  for (const l of lineas.filter(x => x.sku_id && x.warehouse_id && LOTE.test(x.lote))) {
    const k = `${l.sku_id}|${l.lote}|${l.warehouse_id}`;
    if (vistas.has(k)) l.errors.push(`Repite la línea ${vistas.get(k)} (mismo artículo, lote y almacén).`); else vistas.set(k, l.line);
    const kl = `${l.sku_id}|${l.lote}`;
    if (l.expires_at && caducidades.has(kl) && caducidades.get(kl).expires !== l.expires_at) {
      l.errors.push(`El lote ${l.lote} aparece en la línea ${caducidades.get(kl).line} con otra caducidad.`);
    } else if (l.expires_at && !caducidades.has(kl)) caducidades.set(kl, {expires: l.expires_at, line: l.line});
  }
  // Lotes que ya existen (se reutilizan con su misma caducidad) y posiciones con movimientos (no admiten carga inicial).
  const conLote = lineas.filter(l => l.sku_id && LOTE.test(l.lote));
  const lotes = new Map((await c.query(`SELECT l.id,l.sku_id,l.code,l.expires_at::text AS expires_at FROM stock_lots l
    WHERE l.laboratory_id=$1 AND (l.sku_id,l.code) IN (SELECT * FROM unnest($2::uuid[],$3::text[]))`,
  [config.labId, conLote.map(l => l.sku_id), conLote.map(l => l.lote)])).rows.map(r => [`${r.sku_id}|${r.code}`, r]));
  const posiciones = lineas.filter(l => l.sku_id && l.warehouse_id);
  const conMovimientos = new Set((await c.query(`SELECT DISTINCT m.sku_id,m.warehouse_id FROM stock_movements m WHERE m.laboratory_id=$1
    AND (m.sku_id,m.warehouse_id) IN (SELECT * FROM unnest($2::uuid[],$3::uuid[]))`,
  [config.labId, posiciones.map(l => l.sku_id), posiciones.map(l => l.warehouse_id)])).rows.map(r => `${r.sku_id}|${r.warehouse_id}`));
  for (const l of lineas) {
    const lot = l.sku_id ? lotes.get(`${l.sku_id}|${l.lote}`) : null;
    if (lot) {
      l.lot_id = lot.id; l.lot_exists = true;
      if (l.expires_at && lot.expires_at !== l.expires_at) {
        l.errors.push(`El lote ${l.lote} ya existe con caducidad ${lot.expires_at === NO_CADUCA ? '«no caduca»' : lot.expires_at ? fechaDiaTexto(lot.expires_at) : 'sin fecha'}; no se corrige desde la carga.`);
      }
    }
    if (l.sku_id && l.warehouse_id && conMovimientos.has(`${l.sku_id}|${l.warehouse_id}`)) {
      l.errors.push(`${l.articulo} ya tiene movimientos en ${l.almacen}: la carga inicial no aplica; registra una recepción o un conteo.`);
    }
  }
  return {general_errors: [], lines: lineas.map(({extra_cells, ...l}) => l), summary: resumen(lineas)};
}
// without_cost: líneas cuyo lote quedará sin costo (sin captura ni referencia); cost_captured y cost_from_reference, las demás.
function resumen(lineas) {
  const de = origen => lineas.filter(l => l.cost_origin === origen).length;
  return {lines: lineas.length, with_errors: lineas.filter(l => l.errors.length).length, with_warnings: lineas.filter(l => l.warnings.length).length,
    without_cost: de('sin_costo'), cost_captured: de('capturado'), cost_from_reference: de('referencia'),
    new_lots: lineas.filter(l => l.sku_id && !l.lot_exists && !l.errors.length).length};
}
// Vista previa para quien la pide: el costo de cada lote (capturado o de referencia) solo con el permiso de costos (AUD-22).
const vistaPrevia = (v, costos) => ({...v, costs_visible: costos, lines: costos ? v.lines : v.lines.map(l => ({...l, unit_cost: null}))});

const cargaReceipt = receiptFrom({operation_id: z.string(), load_id: z.string(), folio: z.string(), line_count: z.number(), created_lots: z.number()});

export function registrarCargaInicial({app, pool, config, read, command}) {
  // Validación sin efectos: misma regla que la carga, en una transacción de solo lectura. POST por el tamaño del archivo.
  app.post('/api/v1/inventario/carga-inicial/validacion', {config:{acceso:{sesion:'permiso de ajuste de inventario (el manejador)'}}}, req => readOnly(pool, async c => {
    const auth = await authFor(c, config, req.cookies.innovatech_session);
    csrf(req, auth, config);
    requireAny(auth, AJUSTAR);
    const body = parse(cuerpo, req.body);
    exigirPermisoCosto(auth, body.csv);
    return vistaPrevia(await validarCarga(c, config, body), verCostos(auth));
  }));

  command('/api/v1/inventario/carga-inicial', {name: 'cargarInventarioInicial', permissions: [AJUSTAR], schema: cuerpo, receipt: cargaReceipt,
    // AUD-22: un costo enviado sin el permiso rechaza la carga completa antes de reservar la operación (nada queda registrado).
    authorize: async ({auth, body}) => exigirPermisoCosto(auth, body.csv),
    execute: async ({client: c, auth, key, body}) => {
      let v = await validarCarga(c, config, body);
      const rechazar = r => fail(422, 'CARGA_INVALIDA', r.general_errors.length ? r.general_errors.join(' ')
        : `${r.summary.with_errors} de ${r.summary.lines} líneas con errores (primera: línea ${r.lines.find(l => l.errors.length).line}: ${r.lines.find(l => l.errors.length).errors[0]}). Valida el archivo y corrígelo.`);
      if (v.general_errors.length || v.summary.with_errors) rechazar(v);
      // 1. Identidad de lotes nuevos en orden (artículo, código), como la recepción general: nunca se sobrescribe un lote.
      const nuevos = [...new Map(v.lines.filter(l => !l.lot_exists).map(l => [`${l.sku_id}|${l.lote}`, l])).values()]
        .sort((a, b) => (a.sku_id < b.sku_id ? -1 : a.sku_id > b.sku_id ? 1 : a.lote < b.lote ? -1 : a.lote > b.lote ? 1 : 0));
      let creados = 0;
      for (const l of nuevos) {
        const ins = (await c.query(`INSERT INTO stock_lots(laboratory_id,id,sku_id,code,expires_at) VALUES($1,$2,$3,$4,$5::date)
          ON CONFLICT (laboratory_id,sku_id,code) DO NOTHING RETURNING id`, [config.labId, randomUUID(), l.sku_id, l.lote, l.expires_at])).rows[0];
        if (ins) creados++;
      }
      // 2. Inventario en el orden global y 3. revalidación bajo bloqueo (otra captura pudo cambiar lotes o posiciones).
      await bloquearClaves(c, config, v.lines.map(l => ({sku_id: l.sku_id, warehouse_id: l.warehouse_id})));
      v = await validarCarga(c, config, body);
      if (v.general_errors.length || v.summary.with_errors) rechazar(v);
      // 4. Cabecera, movimientos y líneas (el costo se congela al confirmar, con la procedencia «carga_inicial»). AUD-22: la línea
      //    guarda el costo capturado o el de referencia leído en esta revalidación; sin ninguno, queda sin costo (NULL).
      const id = randomUUID();
      const cab = (await c.query(`INSERT INTO inventory_initial_loads(laboratory_id,id,reference,file_name,line_count,created_by,operation_id)
        VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING ${folio('CI', 'number')} AS folio`, [config.labId, id, body.reference, body.file_name, v.lines.length, auth.user_id, key])).rows[0];
      for (const l of v.lines) {
        const mov = await insertarMovimiento(c, config, {type: 'recepcion', sku_id: l.sku_id, lot_id: l.lot_id, warehouse_id: l.warehouse_id, quantity: l.cantidad,
          unit: l.unit, actor: auth.user_id, operation: key, reason: `Carga inicial ${cab.folio}: ${body.reference}`});
        await c.query(`INSERT INTO inventory_initial_load_lines(laboratory_id,load_id,line,movement_id,sku_id,lot_id,warehouse_id,quantity,unit_cost,document)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8::numeric,$9::numeric,$10)`,
        [config.labId, id, l.line, mov.id, l.sku_id, l.lot_id, l.warehouse_id, l.cantidad, l.unit_cost, l.documento || null]);
      }
      // AUD-22: la bitácora dice de dónde salió el costo de cada línea (número de línea del archivo), sin montos; las claves no
      // son de costo, así que también las lee quien no tiene el permiso de costos.
      const lineasDe = origen => v.lines.filter(l => l.cost_origin === origen).map(l => String(l.line));
      const procedencia = Object.fromEntries(Object.entries(PROCEDENCIAS).map(([origen, nombre]) => [nombre, lineasDe(origen)]));
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'inventarios', entity: 'carga_inicial', entityId: id, action: 'carga_inicial',
        data: {folio: cab.folio, reference: body.reference, file_name: body.file_name, lines: v.lines.length, created_lots: creados, without_cost: v.summary.without_cost,
          procedencia: Object.fromEntries(Object.entries(procedencia).map(([k, ls]) => [k, ls.length])), procedencia_lineas: procedencia}});
      return {status: 201, result: {operation_id: key, load_id: id, folio: cab.folio, line_count: v.lines.length, created_lots: creados}};
    }});

  read('/api/v1/inventario/cargas-iniciales', LEER, async c => {
    const items = (await c.query(`SELECT h.id,${folio('CI', 'h.number')} AS folio,h.reference,h.file_name,h.line_count,u.display_name AS created_by,
        ${isoText('h.created_at')} AS created_at,(SELECT count(*)::int FROM inventory_initial_load_lines x WHERE x.laboratory_id=h.laboratory_id AND x.load_id=h.id
          AND x.unit_cost IS NULL) AS without_cost
      FROM inventory_initial_loads h JOIN users u ON (u.laboratory_id,u.id)=(h.laboratory_id,h.created_by)
      WHERE h.laboratory_id=$1 ORDER BY h.number DESC LIMIT 200`, [config.labId])).rows;
    return {items};
  });

  read('/api/v1/inventario/cargas-iniciales/:id', LEER, async (c, req, auth) => {
    const {id} = parse(z.strictObject({id: uuid}), req.params);
    const h = (await c.query(`SELECT h.id,${folio('CI', 'h.number')} AS folio,h.reference,h.file_name,h.line_count,u.display_name AS created_by,
        ${isoText('h.created_at')} AS created_at FROM inventory_initial_loads h JOIN users u ON (u.laboratory_id,u.id)=(h.laboratory_id,h.created_by)
      WHERE h.laboratory_id=$1 AND h.id=$2`, [config.labId, id])).rows[0];
    if (!h) throw new ApiError(404, 'NO_ENCONTRADO');
    const costos = verCostos(auth);
    h.lines = (await c.query(`SELECT x.line,x.movement_id,s.code AS sku_code,s.display_name AS sku_name,s.unit,l.code AS lot_code,l.expires_at::text AS expires_at,
        w.code AS warehouse_code,x.quantity::text AS quantity,${costos ? 'x.unit_cost::text' : 'NULL::text'} AS unit_cost,x.unit_cost IS NULL AS without_cost,x.document
      FROM inventory_initial_load_lines x JOIN skus s ON (s.laboratory_id,s.id)=(x.laboratory_id,x.sku_id) JOIN stock_lots l ON (l.laboratory_id,l.id)=(x.laboratory_id,x.lot_id)
      JOIN warehouses w ON (w.laboratory_id,w.id)=(x.laboratory_id,x.warehouse_id) WHERE x.laboratory_id=$1 AND x.load_id=$2 ORDER BY x.line`, [config.labId, id])).rows;
    return h;
  });
}
