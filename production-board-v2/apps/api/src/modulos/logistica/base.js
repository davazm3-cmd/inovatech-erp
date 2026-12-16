import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {uuid} from '../../contracts.js';
import {fail, labScope, requireSettings, currentSettings, isoText} from '../../comun.js';
import {SALDOS_ORDEN_CTE} from '../../dominio/finanzas.js';

// Piezas comunes del módulo Logística (src/modulos/logistica.js). Orden de bloqueo en TODOS los comandos para evitar
// interbloqueos: rutas → envíos → bultos → celdas → order_admin → production_units → efectivo. Un comando que parte de
// un envío y necesita su ruta la lee sin bloqueo, bloquea la ruta y después el envío, y verifica que no cambió.
// AUD-02: conciliar y reabrir la conciliación del efectivo bloquean antes la cuenta del cliente (customer_account_state),
// como los comandos de dinero de Finanzas: cuenta → efectivo.

export const LEER = ['logistica.leer'];
export const OPERAR = ['logistica.operar'];
export const CAJA = ['logistica.caja'];
// LOG-03 (David, 2026-11-30 DV-1130-06 y 2026-12-01 P-3): el rol «Mensajero» solo tiene este permiso. Quien lo tiene sin
// logistica.leer / logistica.operar queda limitado a SU ruta (el personal activo con rol operativo «mensajero» ligado a su cuenta).
export const MENSAJERO = ['logistica.mensajero'];
export const CONFIGURAR = ['logistica.configurar'];
// La caja la leen quien custodia (logistica.caja) y Finanzas (finanzas.leer); los importes no son economía de órdenes.
export const CAJA_LEER = ['logistica.caja', 'finanzas.leer'];
// Confirmar la recepción del efectivo y vincular el pago registrado es de Finanzas (cobranza), nunca de Logística.
export const FINANZAS = ['finanzas.cobranza'];
// DV-1201-09 (David, 2026-12-01): el aviso de Resguardo también lo recibe la jefa de producción (Coordinación de producción, ACC-05), que el
// ERP distingue por produccion.supervisar.
export const SUPERVISAR = ['produccion.supervisar'];
// DV-1201-11 (David, 2026-12-01): el saldo esperado de un cobro lo ve quien tiene el permiso de Caja (logistica.caja) o el de Finanzas
// (finanzas.leer): son los mismos que leen Caja. Fuera de ellos, la lectura no lo trae.
export const SALDO_ESPERADO = ['logistica.caja', 'finanzas.leer'];
export const puede = (auth, permisos) => permisos.some(p => labScope(auth, p));

// DV-1201-07 (David, 2026-12-01): el envío que regresó sin entregar queda en «resguardo». Para el laboratorio sigue siendo un envío
// que aún no sale (se asigna, se carga, se edita o se cancela como uno «abierta»); estos son los dos estados «sin salir».
export const ESTADOS_SIN_SALIR = ['abierta', 'resguardo'];
export const sinSalir = env => ESTADOS_SIN_SALIR.includes(env.status);
// Lo que las pantallas muestran del resguardo: la causa de la devolución, cuántas veces regresó sin entregarse y desde cuándo (ISO).
export const resguardoDe = s => (s.status === 'resguardo' ? {motivo: s.resguardo_reason, intentos: Number(s.return_attempts), desde: s.resguardo_since} : null);

export const hora = z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/);
export const idParam = z.strictObject({id: uuid});
export const tipoIncidencia = z.string().regex(/^[a-z0-9][a-z0-9_.-]{0,39}$/);
// Efectivo en pesos con centavos: hasta 12 enteros y 2 decimales (la columna es numeric(14,2); nunca se redondea en silencio).
export const efectivo = z.string().max(15).regex(/^(0|[1-9][0-9]{0,11})(\.[0-9]{1,2})?$/);
export const efectivoPositivo = efectivo.refine(v => /[1-9]/.test(v), 'importe no positivo');

// Configuración versionada de Logística (ámbitos en src/ajustes/logistica.js).
export const ajuste = (c, config, scope) => requireSettings(c, config, scope).then(s => s.payload);
export const ajusteOpcional = async (c, config, scope) => (await currentSettings(c, config, scope))?.payload ?? null;

// ── Validaciones de catálogos y maestros ─────────────────────────────────────────────────────────────
export async function mensajeroValido(c, config, staffId) {
  const s = (await c.query(`SELECT id,display_name FROM staff_members WHERE laboratory_id=$1 AND id=$2 AND active AND 'mensajero'=ANY(operational_roles)`,
    [config.labId, staffId])).rows[0];
  if (!s) fail(422, 'MENSAJERO_INVALIDO', 'el mensajero debe ser personal activo con rol operativo «mensajero»');
  return s;
}
// Personal de mensajería ligado a la cuenta (staff_members.user_id), o null.
export async function personalDelMensajero(c, config, userId) {
  return (await c.query(`SELECT id,display_name FROM staff_members WHERE laboratory_id=$1 AND user_id=$2 AND active AND 'mensajero'=ANY(operational_roles)`,
    [config.labId, userId])).rows[0] ?? null;
}
// Quien opera Logística actúa sobre cualquier envío; el mensajero (solo logistica.mensajero) únicamente sobre un envío de su ruta.
// El envío de otro mensajero, sin ruta o inexistente se responde igual: 404, sin revelar que existe.
// Devuelve true si el envío es de la ruta del personal ligado a la cuenta (propio), también para quien opera.
// `soloEnRuta` (M-1): además exige envío «en_ruta» y ruta publicada o en ruta (para evidencia, entrega y devolución del mensajero).
// «Una foto no sirve para dos marcas» (David, 2026-12-02): la evidencia del mensajero es una imagen `evidencia_entrega` del envío, no
// retirada, subida después de la carga y DESPUÉS de la última marca de ese envío (entrega, aunque sea parcial, o devolución): cada marca
// que exige foto consume la suya. Un envío devuelto y vuelto a cargar empieza de cero (la carga nueva es posterior a toda marca anterior).
// Fragmento SQL para un envío `s` (logistics_shipments) y un adjunto `a`; no lleva parámetros propios.
export const EVIDENCIA_SIN_USAR_SQL = `a.entity='envio' AND a.entity_id=s.id AND a.withdrawn_at IS NULL AND a.category='evidencia_entrega' AND a.media_type LIKE 'image/%'
  AND s.loaded_at IS NOT NULL AND a.uploaded_at>=s.loaded_at
  AND a.uploaded_at>coalesce((SELECT max(greatest(d.delivered_at,d.returned_at)) FROM logistics_dispatches d WHERE d.laboratory_id=s.laboratory_id AND d.shipment_id=s.id),'-infinity'::timestamptz)`;
export async function evidenciasSinUsar(c, config, shipmentId) {
  return Number((await c.query(`SELECT count(*) FROM attachments a JOIN logistics_shipments s ON (s.laboratory_id,s.id)=(a.laboratory_id,a.entity_id)
    WHERE a.laboratory_id=$1 AND s.id=$2 AND ${EVIDENCIA_SIN_USAR_SQL}`, [config.labId, shipmentId])).rows[0].count);
}

export async function exigirEnvioPropio(c, config, auth, shipmentId, {soloEnRuta = false} = {}) {
  const fila = (await c.query(`SELECT s.status,r.status AS route_status,(sm.user_id=$3 AND sm.active AND 'mensajero'=ANY(sm.operational_roles)) AS propio
    FROM logistics_shipments s LEFT JOIN logistics_routes r ON (r.laboratory_id,r.id)=(s.laboratory_id,s.route_id)
    LEFT JOIN staff_members sm ON (sm.laboratory_id,sm.id)=(r.laboratory_id,r.courier_staff_id)
    WHERE s.laboratory_id=$1 AND s.id=$2`, [config.labId, shipmentId, auth.user_id])).rows[0];
  const propio = Boolean(fila?.propio);
  if (puede(auth, OPERAR)) return propio;
  if (!propio) fail(404, 'NO_ENCONTRADO');
  if (soloEnRuta && (fila.status !== 'en_ruta' || !['publicada', 'en_ruta'].includes(fila.route_status))) {
    fail(409, 'ENVIO_NO_EN_RUTA', 'el envío no está en ruta; no se puede operar desde la cuenta del mensajero');
  }
  return true;
}
export async function catalogoValido(c, config, key, code, etiqueta) {
  const r = (await c.query('SELECT label FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key=$2 AND code=$3 AND active', [config.labId, key, code])).rows[0];
  if (!r) fail(422, 'DATOS_INVALIDOS', `${etiqueta} inexistente o inactivo en el catálogo técnico «${key}»`);
  return r.label;
}
export async function sedeValida(c, config, siteId) {
  if (!siteId) return;
  if (!(await c.query('SELECT 1 FROM sites WHERE laboratory_id=$1 AND id=$2 AND active', [config.labId, siteId])).rowCount) fail(422, 'DATOS_INVALIDOS', 'sede inexistente');
}
export async function hoy(c, config) {
  return (await c.query('SELECT (clock_timestamp() AT TIME ZONE $1)::date::text AS d', [config.laboratoryTimezone])).rows[0].d;
}

// Fechas y horas como texto (sin conversión a Date de JavaScript, que dependería de la zona del proceso).
const RUTA_TXT = `revision::text AS revision_text,route_date::text AS route_date_text,to_char(window_start,'HH24:MI') AS window_start_text,
  to_char(window_end,'HH24:MI') AS window_end_text`;
// ── Bloqueos con revisión optimista ──────────────────────────────────────────────────────────────────
function revisar(row, expected, que) {
  if (!row) fail(404, 'NO_ENCONTRADO');
  if (expected !== undefined && row.revision_text !== expected) fail(409, 'REVISION_CAMBIO', `${que} cambió (revisión vigente ${row.revision_text})`);
  return row;
}
export async function rutaBloqueada(c, config, id, expected) {
  return revisar((await c.query(`SELECT *,${RUTA_TXT} FROM logistics_routes WHERE laboratory_id=$1 AND id=$2 FOR UPDATE`,
    [config.labId, id])).rows[0], expected, 'la ruta');
}
export async function envioBloqueado(c, config, id, expected) {
  return revisar((await c.query(`SELECT *,revision::text AS revision_text,window_date::text AS window_date_text,to_char(window_start,'HH24:MI') AS window_start_text,
    to_char(window_end,'HH24:MI') AS window_end_text FROM logistics_shipments WHERE laboratory_id=$1 AND id=$2 FOR UPDATE`,
    [config.labId, id])).rows[0], expected, 'el envío');
}
// Bloquea primero la(s) ruta(s) vigente(s) del envío y después el envío; repite si la ruta cambió entre la lectura y el bloqueo.
export async function envioConRutaBloqueada(c, config, id, expected, extraRouteIds = []) {
  for (let i = 0; i < 3; i++) {
    const peek = (await c.query('SELECT route_id FROM logistics_shipments WHERE laboratory_id=$1 AND id=$2', [config.labId, id])).rows[0];
    if (!peek) fail(404, 'NO_ENCONTRADO');
    const ids = [...new Set([peek.route_id, ...extraRouteIds].filter(Boolean))].sort();
    const routes = {};
    for (const rid of ids) routes[rid] = (await c.query(`SELECT *,${RUTA_TXT} FROM logistics_routes WHERE laboratory_id=$1 AND id=$2 FOR UPDATE`,
      [config.labId, rid])).rows[0];
    const env = await envioBloqueado(c, config, id, expected);
    if (env.route_id === peek.route_id) return {env, routes};
  }
  fail(409, 'REVISION_CAMBIO', 'el envío cambió de ruta durante la operación; reintenta');
}
export async function bultoBloqueado(c, config, id, expected) {
  // Envío antes que bulto (orden global de bloqueo).
  const peek = (await c.query('SELECT shipment_id FROM logistics_packages WHERE laboratory_id=$1 AND id=$2', [config.labId, id])).rows[0];
  if (!peek) fail(404, 'NO_ENCONTRADO');
  const env = await envioBloqueado(c, config, peek.shipment_id);
  const pkg = revisar((await c.query('SELECT *,revision::text AS revision_text FROM logistics_packages WHERE laboratory_id=$1 AND id=$2 FOR UPDATE',
    [config.labId, id])).rows[0], expected, 'el bulto');
  return {env, pkg};
}
export async function recoleccionBloqueada(c, config, id, expected) {
  return revisar((await c.query(`SELECT *,revision::text AS revision_text,pickup_date::text AS pickup_date_text,to_char(window_start,'HH24:MI') AS window_start_text,
    to_char(window_end,'HH24:MI') AS window_end_text FROM logistics_pickups WHERE laboratory_id=$1 AND id=$2 FOR UPDATE`,
    [config.labId, id])).rows[0], expected, 'la recolección');
}
export async function efectivoBloqueado(c, config, id, expected) {
  return revisar((await c.query('SELECT *,revision::text AS revision_text FROM logistics_cash_custody WHERE laboratory_id=$1 AND id=$2 FOR UPDATE',
    [config.labId, id])).rows[0], expected, 'el registro de efectivo');
}

// ── Cadena de custodia (append-only). El llamador ya bloqueó el bulto: la secuencia no compite. ──────────────────
export async function eventoCustodia(c, config, {packageId, type, custodian, staffId = null, cellId = null, routeId = null, dispatchId = null,
  receivedBy = null, detail = null, actor, operation = null, data = {}}) {
  const seq = (await c.query('SELECT coalesce(max(seq),0)+1 AS s FROM logistics_custody_events WHERE laboratory_id=$1 AND package_id=$2', [config.labId, packageId])).rows[0].s;
  await c.query(`INSERT INTO logistics_custody_events(laboratory_id,id,package_id,seq,type,custodian_kind,custodian_staff_id,cell_id,route_id,dispatch_id,
    received_by,detail,actor_id,operation_id,data) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
    [config.labId, randomUUID(), packageId, seq, type, custodian, staffId, cellId, routeId, dispatchId, receivedBy, detail ? String(detail).slice(0, 500) : null,
      actor, operation, data]);
}
export async function eventoEfectivo(c, config, {custodyId, type, amount = null, note = null, actor, operation}) {
  const seq = (await c.query('SELECT coalesce(max(seq),0)+1 AS s FROM logistics_cash_events WHERE laboratory_id=$1 AND custody_id=$2', [config.labId, custodyId])).rows[0].s;
  await c.query(`INSERT INTO logistics_cash_events(laboratory_id,id,custody_id,seq,type,amount,note,actor_id,operation_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [config.labId, randomUUID(), custodyId, seq, type, amount, note, actor, operation]);
}

// Receta de empaque vigente → lista de pasos del bulto (copia; los cambios posteriores de la receta no la alteran).
export async function recetaVigente(c, config) {
  const s = await requireSettings(c, config, 'logistica.empaque');
  return {revision: s.revision, checklist: s.payload.receta.map(r => ({id: r.id, label: r.etiqueta, required: r.obligatorio, done: false, done_by: null, done_at: null}))};
}

// ── Proyección de envíos (consolidaciones) con partidas, bultos, incidencias abiertas y último acuse ─────────────────
export const ENVIO_SQL = `SELECT s.id,s.code,s.status,s.customer_id,cu.kind AS customer_kind,s.destination_name,s.delivery_address,s.zone_code,
  s.site_id,si.code AS site_code,si.display_name AS site_name,s.window_date::text AS window_date,to_char(s.window_start,'HH24:MI') AS window_start,
  to_char(s.window_end,'HH24:MI') AS window_end,s.collect_on_delivery,s.notes,s.route_id,r.code AS route_code,r.status AS route_status,
  r.route_date::text AS route_date,s.stop_sequence,r.courier_staff_id,cs.display_name AS courier_name,s.revision::text AS revision,
  ${isoText('s.created_at')} AS created_at,${isoText('s.loaded_at')} AS loaded_at,${isoText('s.delivered_at')} AS delivered_at,
  ${isoText('s.cancelled_at')} AS cancelled_at,s.cancel_reason,s.delivery_method,s.return_attempts,s.resguardo_reason,${isoText('s.resguardo_since')} AS resguardo_since,
  coalesce(un.items,'[]') AS units,coalesce(pk.items,'[]') AS packages,coalesce(inc.items,'[]') AS incidents,dp.dispatch
 FROM logistics_shipments s
 JOIN customers cu ON (cu.laboratory_id,cu.id)=(s.laboratory_id,s.customer_id)
 LEFT JOIN sites si ON (si.laboratory_id,si.id)=(s.laboratory_id,s.site_id)
 LEFT JOIN logistics_routes r ON (r.laboratory_id,r.id)=(s.laboratory_id,s.route_id)
 LEFT JOIN staff_members cs ON (cs.laboratory_id,cs.id)=(r.laboratory_id,r.courier_staff_id)
 LEFT JOIN LATERAL (SELECT json_agg(json_build_object('unit_id',pu.id,'unit_code',pu.code,'unit_status',pu.status,'station_code',st.code,
     'station_label',st.label,'order_id',pu.order_id,'folio',oa.folio,'priority',oa.priority,'committed_due_date',oa.committed_due_date::text,
     'work_name',cv.display_name,'package_id',su.package_id) ORDER BY pu.unit_number) AS items
   FROM logistics_shipment_units su JOIN production_units pu ON (pu.laboratory_id,pu.id)=(su.laboratory_id,su.unit_id)
   JOIN stations st ON (st.laboratory_id,st.id)=(pu.laboratory_id,pu.station_id)
   JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(pu.laboratory_id,pu.order_id)
   JOIN works w ON (w.laboratory_id,w.id)=(pu.laboratory_id,pu.work_id)
   JOIN work_versions wv ON (wv.laboratory_id,wv.work_id,wv.work_revision)=(w.laboratory_id,w.id,w.work_revision)
   JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(wv.laboratory_id,wv.catalog_item_id,wv.catalog_item_version)
   WHERE su.laboratory_id=s.laboratory_id AND su.shipment_id=s.id AND su.removed_at IS NULL) un ON true
 LEFT JOIN LATERAL (SELECT json_agg(json_build_object('id',p.id,'code',p.code,'status',p.status,'description',p.description,
     'weight_kg',p.weight_kg::text,'checklist',p.checklist,'seal_number',p.seal_number,'sealed_at',${isoText('p.sealed_at')},
     'cell_id',p.cell_id,'cell_code',cl.code,'located_at',${isoText('p.located_at')},'delivered_at',${isoText('p.delivered_at')},
     'revision',p.revision::text,
     'custodian',(SELECT json_build_object('kind',e.custodian_kind,'staff',sm.display_name,'cell',ec.code,'received_by',e.received_by,
        'type',e.type,'at',${isoText('e.at')}) FROM logistics_custody_events e
        LEFT JOIN staff_members sm ON (sm.laboratory_id,sm.id)=(e.laboratory_id,e.custodian_staff_id)
        LEFT JOIN logistics_cells ec ON (ec.laboratory_id,ec.id)=(e.laboratory_id,e.cell_id)
        WHERE e.laboratory_id=p.laboratory_id AND e.package_id=p.id ORDER BY e.seq DESC LIMIT 1)) ORDER BY p.package_number) AS items
   FROM logistics_packages p LEFT JOIN logistics_cells cl ON (cl.laboratory_id,cl.id)=(p.laboratory_id,p.cell_id)
   WHERE p.laboratory_id=s.laboratory_id AND p.shipment_id=s.id AND p.status<>'cancelado') pk ON true
 LEFT JOIN LATERAL (SELECT json_agg(json_build_object('id',i.id,'code',i.code,'stage',i.stage,'type_code',i.type_code,'type_label',tc.label,
     'description',i.description,'created_at',${isoText('i.created_at')},'revision',i.revision::text) ORDER BY i.created_at) AS items
   FROM logistics_incidents i LEFT JOIN tech_catalog_items tc ON (tc.laboratory_id,tc.catalog_key,tc.code)=(i.laboratory_id,'incidencias_logistica',i.type_code)
   WHERE i.laboratory_id=s.laboratory_id AND i.shipment_id=s.id AND i.status='abierta') inc ON true
 LEFT JOIN LATERAL (SELECT json_build_object('id',d.id,'code',d.code,'status',d.status,'packages_count',d.packages_count,
     'delivered_count',d.delivered_count,'returned_count',d.returned_count,'received_by',d.received_by,'loaded_at',${isoText('d.loaded_at')},
     'delivered_at',${isoText('d.delivered_at')},'closed',d.closed_at IS NOT NULL,'revision',d.revision::text) AS dispatch
   FROM logistics_dispatches d WHERE d.laboratory_id=s.laboratory_id AND d.shipment_id=s.id ORDER BY d.dispatch_number DESC LIMIT 1) dp ON true`;

// Material que dejó la clínica (HR-1): piezas de la revisión de cabecera VIGENTE de cada orden (orders.header_revision) con el
// resultado que Logística registró (regresa / va_en_trabajo) o null. Solo es constancia: sin inventario ni custodia.
// HR-1b (208): el resultado vigente es el de la corrección de mayor correction_no, o el original; `corregido` lo anuncia y
// `shipment_id` es el envío en que se registró la pieza. Una sola consulta, sin una por pieza.
// 217: `trabajos` son las posiciones de los trabajos donde la captura lo marcó (vacío en órdenes anteriores); la pieza se
// registra y se regresa una vez aunque esté en varios.
// Una revisión nueva que conserva la pieza (p. ej. al cambiar una fecha) conserva su resultado: se toma el registro más reciente de la misma
// pieza en la orden. `registro` dice en qué revisión y renglón quedó, que es donde se anotan sus correcciones.
export async function materialPorOrden(c, config, orderIds) {
  const porOrden = new Map(orderIds.map(id => [id, []]));
  if (!orderIds.length) return porOrden;
  const rows = (await c.query(`SELECT e.order_id,e.item_no,e.label,e.other_text,x.outcome AS outcome_original,x.shipment_id,x.header_revision::text AS registro_revision,x.item_no AS registro_item,k.new_outcome,
      coalesce(k.n,0)::int AS correcciones,
      coalesce((SELECT array_agg(w.position ORDER BY w.position) FROM order_sent_item_works l JOIN works w ON (w.laboratory_id,w.id)=(l.laboratory_id,l.work_id)
        WHERE (l.laboratory_id,l.order_id,l.header_revision,l.item_no)=(e.laboratory_id,e.order_id,e.header_revision,e.item_no)),'{}') AS trabajos FROM orders o
    JOIN order_sent_items e ON (e.laboratory_id,e.order_id,e.header_revision)=(o.laboratory_id,o.id,o.header_revision)
    LEFT JOIN LATERAL (SELECT y.* FROM logistics_sent_item_outcomes y JOIN order_sent_items p ON (p.laboratory_id,p.order_id,p.header_revision,p.item_no)=(y.laboratory_id,y.order_id,y.header_revision,y.item_no)
      WHERE y.laboratory_id=e.laboratory_id AND y.order_id=e.order_id AND y.header_revision<=e.header_revision
        AND (p.kind,p.item_code,p.other_text) IS NOT DISTINCT FROM (e.kind,e.item_code,e.other_text)
      ORDER BY y.header_revision DESC,(y.item_no=e.item_no) DESC,y.item_no LIMIT 1) x ON true
    LEFT JOIN LATERAL (SELECT (array_agg(k.new_outcome ORDER BY k.correction_no DESC))[1] AS new_outcome,count(*) AS n
      FROM logistics_sent_item_outcome_corrections k
      WHERE (k.laboratory_id,k.order_id,k.header_revision,k.item_no)=(x.laboratory_id,x.order_id,x.header_revision,x.item_no)) k ON true
    WHERE o.laboratory_id=$1 AND o.id=ANY($2::uuid[]) ORDER BY e.order_id,e.item_no`, [config.labId, orderIds])).rows;
  for (const x of rows) porOrden.get(x.order_id).push({item_no: x.item_no, label: x.label, other_text: x.other_text,
    outcome: x.new_outcome ?? x.outcome_original, outcome_original: x.outcome_original, corregido: x.correcciones > 0, correcciones: x.correcciones,
    shipment_id: x.shipment_id, registro: x.registro_revision === null ? null : {revision: x.registro_revision, item_no: x.registro_item}, trabajos: x.trabajos});
  return porOrden;
}
// Única consulta del candado: órdenes vigentes del envío con piezas sin registrar. Sirve a cargarEnvio y a entregarEnvio.
export async function materialPendienteDelEnvio(c, config, shipmentId) {
  const ordenes = (await c.query(`SELECT DISTINCT pu.order_id,oa.folio FROM logistics_shipment_units su
    JOIN production_units pu ON (pu.laboratory_id,pu.id)=(su.laboratory_id,su.unit_id)
    JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(pu.laboratory_id,pu.order_id)
    WHERE su.laboratory_id=$1 AND su.shipment_id=$2 AND su.removed_at IS NULL ORDER BY oa.folio`, [config.labId, shipmentId])).rows;
  const mat = await materialPorOrden(c, config, ordenes.map(o => o.order_id));
  return ordenes.map(o => ({order_id: o.order_id, folio: o.folio, piezas: mat.get(o.order_id).filter(p => !p.outcome)})).filter(o => o.piezas.length);
}
export function exigirMaterialRegistrado(pendientes) {
  if (!pendientes.length) return;
  const txt = pendientes.map(o => `${o.folio}: ${o.piezas.map(p => (p.other_text ? `${p.label} (${p.other_text})` : p.label)).join(', ')}`).join('; ');
  fail(409, 'MATERIAL_REGRESO_PENDIENTE', `registra si se regresa o va en el trabajo el material que dejó el dentista (${txt})`);
}

export async function cargarEnvios(c, config, where = 'TRUE', params = []) {
  const rows = (await c.query(`${ENVIO_SQL} WHERE s.laboratory_id=$1 AND (${where}) ORDER BY s.shipment_number DESC LIMIT 500`, [config.labId, ...params])).rows;
  const mat = await materialPorOrden(c, config, [...new Set(rows.flatMap(s => s.units.map(u => u.order_id)))]);
  // LOG-04 (DV-1201-01): bultos devueltos con la revisión de Calidad pendiente o retenidos; bloquean volver a salir.
  const bloq = await devolucionesBloqueantes(c, config, rows.map(s => s.id));
  for (const s of rows) {
    s.devoluciones_bloqueantes = bloq.filter(b => b.shipment_id === s.id).map(b => ({package_code: b.package_code, estado: b.status === 'pendiente' ? 'en_revision' : 'retenido'}));
    const vistas = new Map(s.units.map(u => [u.order_id, u.folio]));
    s.material = [...vistas].map(([order_id, folio]) => ({order_id, folio, material_regreso: mat.get(order_id) ?? []}));
    s.material_pendiente = s.material.some(o => o.material_regreso.some(p => !p.outcome));
  }
  return rows;
}

// Preparación del envío (readiness): la liberación técnica es el estado `lista` de sus UP; la logística exige bultos
// sellados, ubicados (o ya en ruta) y ventana confirmada. Etapa del Centro DERIVADA de esos hechos, nunca marcada a mano.
export function preparacion(s) {
  const activos = s.packages.filter(p => p.status !== 'cancelado');
  const pendientes = s.units.filter(u => !['lista', 'entregada'].includes(u.unit_status));
  const sinBulto = s.units.filter(u => !u.package_id);
  // UP entregada por otro canal (tablero de Órdenes) mientras su bulto no se ha entregado: hay que retirarla del envío.
  const fuera = s.units.filter(u => u.unit_status === 'entregada' && activos.find(p => p.id === u.package_id)?.status !== 'entregado');
  return {
    liberacion_tecnica: s.units.length > 0 && pendientes.length === 0,
    unidades_no_liberadas: pendientes.map(u => u.unit_code),
    entregadas_por_otro_canal: fuera.map(u => u.unit_code),
    empacado: s.units.length > 0 && sinBulto.length === 0 && activos.length > 0 && activos.every(p => p.status !== 'abierto'),
    ubicado: activos.length > 0 && activos.every(p => p.status !== 'sellado' || p.cell_id),
    ventana: Boolean(s.window_start),
    incidencias_abiertas: s.incidents.length,
    devolucion_bloqueada: s.devoluciones_bloqueantes?.length ?? 0,
    devolucion_estado: s.devoluciones_bloqueantes?.some(d => d.estado === 'retenido') ? 'retenido' : s.devoluciones_bloqueantes?.length ? 'en_revision' : null,
  };
}
// Bultos que el envío todavía lleva: lo ya entregado en una entrega parcial no ocupa lugar en la ruta.
export const bultosPorLlevar = s => s.packages.filter(p => p.status !== 'entregado').length;
export function etapaEnvio(s) {
  const p = preparacion(s);
  if (s.status === 'cancelada') return 'cancelado';
  if (s.status === 'entregada') return 'entregado';
  if (p.incidencias_abiertas || !p.liberacion_tecnica || p.entregadas_por_otro_canal.length) return 'resolver';
  if (s.status === 'en_ruta') return 'entregar';
  if (!p.empacado) return 'empacar';
  if (s.route_id && s.route_status && s.route_status !== 'borrador') return 'entregar';
  if (!p.ubicado) return 'ubicar';
  return 'rutear';
}
export function siguienteAccion(s, etapa) {
  const p = preparacion(s);
  switch (etapa) {
    case 'resolver':
      if (p.incidencias_abiertas) return 'Resolver la incidencia abierta';
      if (p.entregadas_por_otro_canal.length) return `Retirar ${p.entregadas_por_otro_canal.join(', ')} del envío: ya se entregó desde el tablero de Órdenes`;
      return `Revisar ${p.unidades_no_liberadas.join(', ')}: ya no está liberada por Calidad`;
    case 'empacar': return 'Completar la receta y sellar los bultos';
    case 'ubicar': return 'Ubicar los bultos sellados en una celda del almacén de salida';
    case 'rutear': return p.ventana ? 'Asignar a una ruta y publicarla' : 'Confirmar la ventana de entrega y asignar ruta';
    case 'entregar': return s.status === 'en_ruta' ? 'Confirmar la entrega en la parada' : 'Cargar en la salida del mensajero';
    default: return null;
  }
}
// Custodio vigente legible (último evento de custodia de los bultos activos).
export function custodioDe(s) {
  const kinds = s.packages.map(p => p.custodian).filter(Boolean);
  if (!kinds.length) return null;
  const k = kinds[kinds.length - 1];
  if (k.kind === 'almacen') return `Almacén de salida · celda ${k.cell}`;
  if (k.kind === 'mensajero') return `Mensajero · ${k.staff}`;
  if (k.kind === 'cliente') return `Cliente · recibe ${k.received_by}`;
  if (k.kind === 'laboratorio') return 'Laboratorio · área de empaque';
  return null;
}

// LOG-04 (David, 2026-12-01, DV-1201-01): un envío con un bulto devuelto pendiente de revisión, o retenido por Calidad, no se asigna a
// ruta, no se carga, no se cancela y sus unidades no salen de ese bulto (reabrir, mover, retirar, descartar). Con `packageIds` solo
// cuentan esos bultos. Un retenido se libera únicamente por Calidad (`calidad.gestionar`); cancelar o descartar no lo libera.
// Única consulta de lo que bloquea (la usan cargarEnvios y exigirDevolucionLiberada): revisiones pendientes primero, luego retenidas sin liberar.
export async function devolucionesBloqueantes(c, config, shipmentIds, packageIds = null) {
  if (!shipmentIds.length) return [];
  return (await c.query(`SELECT x.shipment_id,x.package_id,p.code AS package_code,x.status FROM logistics_return_reviews x
    JOIN logistics_packages p ON (p.laboratory_id,p.id)=(x.laboratory_id,x.package_id)
    WHERE x.laboratory_id=$1 AND x.shipment_id=ANY($2::uuid[]) AND ($3::uuid[] IS NULL OR x.package_id=ANY($3::uuid[]))
    AND (x.status='pendiente' OR (x.outcome='retener' AND x.released_at IS NULL)) ORDER BY (x.status='pendiente') DESC,x.created_at`,
  [config.labId, shipmentIds, packageIds])).rows;
}
export async function exigirDevolucionLiberada(c, config, shipmentId, packageIds = null) {
  const x = (await devolucionesBloqueantes(c, config, [shipmentId], packageIds))[0];
  if (!x) return;
  if (x.status === 'pendiente') fail(409, 'DEVOLUCION_EN_REVISION', `el bulto ${x.package_code} volvió devuelto y Calidad aún no lo revisa; no puede salir ni cambiar`);
  fail(409, 'DEVOLUCION_RETENIDA', `Calidad retuvo el bulto ${x.package_code}; solo Calidad lo libera`);
}

// DV-1201-06 y DV-1201-12 (David, 2026-12-01): saldo esperado de la orden en el momento en que se registra un cobro: el saldo vigente de sus
// cargos (SALDOS_CTE de Finanzas, el de cuentas por cobrar), como texto con dos decimales. Se guarda en el cobro (`expected_balance`) y no
// se recalcula después. Sin orden o sin cargos de la orden no hay saldo (null). No bloquea ni rechaza el cobro.
export async function saldoEsperadoDeOrden(c, config, orderId) {
  if (!orderId) return null;
  return (await c.query(`WITH ${SALDOS_ORDEN_CTE} SELECT sum(s.balance)::numeric(14,2)::text AS saldo FROM saldos s WHERE s.order_id=$2`, [config.labId, orderId])).rows[0]?.saldo ?? null;
}
