import {isoText} from '../comun.js';
import {hechos as hechosDestajo} from './destajo.js';
import {metodoCosteo} from './inventarios.js';

// Inteligencia de Negocios (fase 2): lectura de los módulos fuente que se conectaron después de la fase 1. BI solo
// agrega hechos ya registrados; nunca escribe en esos módulos ni repite sus reglas:
//  - Destajo: participaciones con su versión vigente mediante `hechos()` de dominio/destajo.js (la misma selección que
//    usa Destajo). La agregación por persona se hace en PostgreSQL: el responsable participa con 100 − Σ % de sus
//    colaboradores y cada colaborador con su %, como declara 025_destajo.sql. Sin montos: la mano de obra con dinero es
//    de Nómina y de la rentabilidad (Finanzas fase 2).
//  - Inventarios y Equipos: su API de lectura con la sesión de quien consulta (ctx.leer). Así la valuación, el estado de
//    reorden, el estado derivado de cada equipo y sus alertas son exactamente los del módulo dueño, y sus permisos se
//    aplican igual (p. ej., /inventario/valor exige inventario.costos y responde 403 sin él).
//  - Logística: hechos de sus tablas (bultos, despachos = acuses, envíos y rutas) con los estados que declara
//    028_logistica.sql. Logística no calcula indicadores de periodo; BI cuenta y compara contra la ventana registrada.
const fila = async (c, sql, args) => (await c.query(sql, args)).rows[0];
const filas = async (c, sql, args) => (await c.query(sql, args)).rows;
const cfgDe = ctx => ({labId: ctx.lab, laboratoryTimezone: ctx.tz});

// Permisos que habilitan ver datos por persona (los mismos que exige Destajo para leer participaciones o nómina).
export const PERSONAS = ['destajo.leer', 'nomina.leer'];

// Lectura de la API de otro módulo. Resultado: {estado: 'ok', datos} o {estado: 'restringido'|'configuracion_pendiente'|
// 'error', detalle}. Sin lector (p. ej., una llamada fuera de una petición HTTP) el dato no está disponible.
export async function leerModulo(ctx, url) {
  if (!ctx.leer) return {estado: 'error', detalle: 'La lectura del módulo fuente no está disponible en este contexto.'};
  return ctx.leer(url);
}

// ── Destajo: participaciones por persona ───────────────────────────────────────────────────────────────────────
// Participaciones de la ventana anterior y la actual (una sola lectura con hechos() de Destajo).
async function participacionesDosVentanas(c, ctx, w, {estacion = null, linea = null} = {}) {
  return hechosDestajo(c, cfgDe(ctx), `p.work_at>=$3::timestamptz AND p.work_at<$4::timestamptz AND ($5::text IS NULL OR s.code=$5) AND ($6::text IS NULL OR pl.code=$6)`,
    [w.pini, w.fin, estacion, linea]);
}
// Proyección mínima de cada participación para agregarla en PostgreSQL (sin datos del paciente ni montos).
const proyeccion = rows => JSON.stringify(rows.map(h => ({id: h.id, code: h.code, unit_id: h.unit_id, unit_code: h.unit_code, folio: h.folio,
  station_code: h.station_code, station_label: h.station_label, line_code: h.line_code, work_at: h.work_at, responsible_staff_id: h.responsible_staff_id,
  collaborators: h.collaborators, complexity: h.complexity, completeness: h.completeness, units: h.units, work_minutes: h.work_minutes, voided: h.voided,
  visit_number: h.visit_number, origin: h.origin})));
const hSql = n => `h AS (SELECT * FROM json_to_recordset($${n}::json) AS x(id uuid,code text,unit_id uuid,unit_code text,folio text,station_code text,station_label text,
    line_code text,work_at timestamptz,responsible_staff_id uuid,collaborators jsonb,complexity text,completeness text,units numeric,work_minutes int,
    voided boolean,visit_number int,origin text))`;
// Una fila por persona y participación: el responsable con 100 − Σ colaboradores; cada colaborador con su porcentaje.
const A_SQL = `a AS (SELECT h.*,h.responsible_staff_id AS staff_id,'responsable'::text AS rol,
      100-coalesce((SELECT sum((x->>'percent')::numeric) FROM jsonb_array_elements(h.collaborators) x),0) AS pct FROM h WHERE NOT h.voided
    UNION ALL
    SELECT h.*,(x->>'staff_id')::uuid,'colaborador',(x->>'percent')::numeric FROM h CROSS JOIN LATERAL jsonb_array_elements(h.collaborators) x WHERE NOT h.voided)`;

// Conteos del periodo y del anterior: participaciones no anuladas y personas distintas (responsables o colaboradores).
export async function conteosDestajo(c, ctx, w, filtros = {}) {
  const rows = await participacionesDosVentanas(c, ctx, w, filtros);
  return fila(c, `WITH ${hSql(1)},${A_SQL}
    SELECT (SELECT count(*) FROM h WHERE NOT voided AND work_at>=$2::timestamptz)::text AS v,
      (SELECT count(*) FROM h WHERE NOT voided AND work_at<$3::timestamptz)::text AS p,
      (SELECT count(*) FROM h WHERE voided AND work_at>=$2::timestamptz)::int AS anuladas,
      (SELECT count(DISTINCT staff_id) FROM a WHERE work_at>=$2::timestamptz)::text AS personas,
      (SELECT count(DISTINCT staff_id) FROM a WHERE work_at<$3::timestamptz)::text AS personas_p,
      (SELECT count(*) FROM h WHERE NOT voided AND work_at>=$2::timestamptz AND work_minutes IS NOT NULL)::int AS con_tiempo`,
  [proyeccion(rows), w.ini, w.pfin]);
}

// Consumo de material registrado (Inventarios: inventory_consumptions) por persona o por estación, en la ventana. El
// costo usa la valuación de Inventarios (inventory_movement_costs con el método configurado): el del movimiento del consumo
// directo o, si se consumió desde la custodia de producción (040), el de su entrega. Solo con inventario.costos; sin método
// o sin permiso queda nulo. Las devoluciones no restan: solo vuelve al almacén lo entregado sin consumir.
async function consumos(c, ctx, w, campo, {linea = null} = {}) {
  const metodo = ctx.costos ? await metodoCosteo(c, cfgDe(ctx), null) : null;
  return filas(c, `WITH ${metodo ? 'mc AS MATERIALIZED (SELECT movement_id,unit_cost FROM inventory_movement_costs($1,$5::text)),' : ''}
      ic AS (SELECT ic.* FROM inventory_consumptions_net ic LEFT JOIN production_units pu ON (pu.laboratory_id,pu.id)=(ic.laboratory_id,ic.production_unit_id)
        LEFT JOIN production_lines pl ON (pl.laboratory_id,pl.id)=(pu.laboratory_id,pu.line_id)
        WHERE ic.laboratory_id=$1 AND ic.quantity>0 AND ic.created_at>=$2::timestamptz AND ic.created_at<$3::timestamptz AND ($4::text IS NULL OR pl.code=$4))
    SELECT ic.${campo} AS clave,count(*)::int AS consumos,
      ${metodo ? `round(sum(ic.quantity*coalesce(mcm.unit_cost,mcd.unit_cost)),2)::text AS costo,
      count(*) FILTER (WHERE coalesce(mcm.unit_cost,mcd.unit_cost) IS NULL)::int AS sin_costo` : 'NULL::text AS costo,NULL::int AS sin_costo'}
    FROM ic ${metodo ? `LEFT JOIN mc mcm ON mcm.movement_id=ic.movement_id LEFT JOIN mc mcd ON mcd.movement_id=ic.delivery_movement_id` : ''}
    WHERE ic.${campo} IS NOT NULL GROUP BY ic.${campo}`,
  metodo ? [ctx.lab, w.ini, w.fin, linea, metodo] : [ctx.lab, w.ini, w.fin, linea]);
}
export const consumoPorEstacion = (c, ctx, w, filtros) => consumos(c, ctx, w, 'station_id', filtros);

// Productividad por persona en el periodo (con filtros de estación y línea sobre las participaciones). Incluye el
// rendimiento a primera pasada de las UP en que participó (contexto, NO causa) y el consumo registrado a su nombre.
export async function porPersona(c, ctx, w, {estacion = null, linea = null} = {}) {
  const rows = await participacionesDosVentanas(c, ctx, {...w, pini: w.ini}, {estacion, linea});
  const personas = await filas(c, `WITH ${hSql(2)},${A_SQL},
      q AS (SELECT DISTINCT ON (qi.unit_id) qi.unit_id,qi.outcome FROM quality_inspections qi
        WHERE qi.laboratory_id=$1 AND qi.attempt=1 AND qi.unit_id IN (SELECT a.unit_id FROM a) ORDER BY qi.unit_id,qi.at,qi.id)
    SELECT sm.id AS staff_id,sm.employee_code AS codigo,sm.display_name AS nombre,sm.position AS puesto,sm.specialties AS especialidades,sm.active AS activo,
      count(DISTINCT a.id)::int AS participaciones,
      count(DISTINCT a.id) FILTER (WHERE a.rol='responsable')::int AS como_responsable,
      count(DISTINCT a.id) FILTER (WHERE a.rol='colaborador')::int AS como_colaborador,
      count(DISTINCT a.unit_id)::int AS ups,
      round(sum(a.pct)/100,2)::text AS pasos_equivalentes,
      round(sum(a.units*a.pct)/100,2)::text AS unidades_equivalentes,
      sum(a.work_minutes) FILTER (WHERE a.rol='responsable')::int AS minutos_registrados,
      count(DISTINCT a.id) FILTER (WHERE a.rol='responsable' AND a.work_minutes IS NOT NULL)::int AS con_tiempo,
      count(DISTINCT a.id) FILTER (WHERE a.complexity='simple')::int AS complejidad_simple,
      count(DISTINCT a.id) FILTER (WHERE a.complexity='media')::int AS complejidad_media,
      count(DISTINCT a.id) FILTER (WHERE a.complexity='alta')::int AS complejidad_alta,
      count(DISTINCT a.id) FILTER (WHERE a.complexity IS NULL)::int AS complejidad_sin_dato,
      count(DISTINCT a.id) FILTER (WHERE a.visit_number>1)::int AS en_revisitas,
      count(DISTINCT a.id) FILTER (WHERE a.completeness='parcial')::int AS parciales,
      array_agg(DISTINCT a.station_label) AS estaciones,array_agg(DISTINCT a.line_code) AS lineas,
      count(DISTINCT q.unit_id)::int AS ups_inspeccionadas,
      count(DISTINCT q.unit_id) FILTER (WHERE q.outcome='aprobada')::int AS ups_aprobadas_primera,
      CASE WHEN count(DISTINCT q.unit_id)>0 THEN round(100.0*count(DISTINCT q.unit_id) FILTER (WHERE q.outcome='aprobada')/count(DISTINCT q.unit_id),1)::text END AS fpy_ups
    FROM a JOIN staff_members sm ON (sm.laboratory_id,sm.id)=($1,a.staff_id) LEFT JOIN q ON q.unit_id=a.unit_id
    GROUP BY sm.id,sm.employee_code,sm.display_name,sm.position,sm.specialties,sm.active ORDER BY sm.display_name,sm.employee_code`,
  [ctx.lab, proyeccion(rows)]);
  const consumo = Object.fromEntries((await consumos(c, ctx, w, 'staff_id', {linea})).map(x => [x.clave, x]));
  const minima = ctx.tablero?.muestra_minima ?? null;
  for (const p of personas) {
    p.estaciones = (p.estaciones ?? []).filter(Boolean).sort();
    p.lineas = (p.lineas ?? []).filter(Boolean).sort();
    p.consumos = consumo[p.staff_id]?.consumos ?? 0;
    p.consumo_costo = consumo[p.staff_id]?.costo ?? null;
    p.muestra_suficiente = minima === null ? null : p.participaciones >= minima;
  }
  return {personas, anuladas: rows.filter(h => h.voided).length, participaciones: rows.filter(h => !h.voided).length};
}
// Filas de participaciones del periodo (detalle autorizado): sin paciente ni montos; nombres de personas solo con permiso.
export async function participacionesDetalle(c, ctx, w, filtros = {}) {
  const rows = await participacionesDosVentanas(c, ctx, {...w, pini: w.ini}, filtros);
  return filas(c, `WITH ${hSql(2)}
    SELECT h.code AS participacion,h.unit_code AS unidad,h.folio,h.station_label AS estacion,h.line_code AS linea,${isoText('h.work_at')} AS trabajo_at,
      CASE WHEN $3::boolean THEN sm.display_name END AS responsable,jsonb_array_length(h.collaborators)::int AS colaboradores,
      coalesce(h.complexity,'—') AS complejidad,h.completeness AS completitud,h.work_minutes AS minutos,h.visit_number AS visita,
      CASE WHEN h.voided THEN 'Anulada' ELSE 'Vigente' END AS estado
    FROM h JOIN staff_members sm ON (sm.laboratory_id,sm.id)=($1,h.responsible_staff_id) ORDER BY h.work_at DESC,h.code DESC`,
  [ctx.lab, proyeccion(rows), Boolean(ctx.personas)]);
}

// ── Logística: bultos, despachos (acuses), devoluciones, ventana de entrega y rutas ─────────────────────────────
// Ventana de entrega: el despacho se entregó dentro de la fecha y el horario del envío (hora del laboratorio). Si se
// entregó en partes, Logística guarda la última hora de entrega del despacho.
const VENTANA_SQL = `CASE WHEN s.window_date IS NULL THEN 'sin_ventana'
    WHEN (d.delivered_at AT TIME ZONE $6)<(s.window_date+coalesce(s.window_start,'00:00'::time)) THEN 'antes'
    WHEN (d.delivered_at AT TIME ZONE $6)>(s.window_date+coalesce(s.window_end,'23:59:59'::time)) THEN 'despues' ELSE 'dentro' END`;
export async function hechosLogistica(c, ctx, w) {
  return fila(c, `SELECT
      (SELECT count(*) FROM logistics_packages WHERE laboratory_id=$1 AND status='en_ruta')::text AS bultos_en_ruta,
      (SELECT count(*) FROM logistics_dispatches WHERE laboratory_id=$1 AND closed_at IS NULL)::text AS acuses_abiertos,
      (SELECT count(*) FROM logistics_dispatches WHERE laboratory_id=$1 AND loaded_at>=$2::timestamptz AND loaded_at<$3::timestamptz)::text AS despachos,
      (SELECT count(*) FROM logistics_dispatches WHERE laboratory_id=$1 AND loaded_at>=$4::timestamptz AND loaded_at<$5::timestamptz)::text AS despachos_p,
      (SELECT coalesce(sum(returned_count),0) FROM logistics_dispatches WHERE laboratory_id=$1 AND returned_at>=$2::timestamptz AND returned_at<$3::timestamptz)::text AS devueltos,
      (SELECT coalesce(sum(returned_count),0) FROM logistics_dispatches WHERE laboratory_id=$1 AND returned_at>=$4::timestamptz AND returned_at<$5::timestamptz)::text AS devueltos_p,
      (SELECT count(*) FROM order_deliveries od WHERE od.laboratory_id=$1 AND od.delivered_at>=$2::timestamptz AND od.delivered_at<$3::timestamptz)::int AS entregas,
      (SELECT count(*) FROM order_deliveries od WHERE od.laboratory_id=$1 AND od.delivered_at>=$2::timestamptz AND od.delivered_at<$3::timestamptz
        AND EXISTS(SELECT 1 FROM logistics_dispatch_deliveries x WHERE x.laboratory_id=od.laboratory_id AND x.delivery_id=od.id))::int AS con_acuse,
      (SELECT count(*) FROM order_deliveries od WHERE od.laboratory_id=$1 AND od.delivered_at>=$4::timestamptz AND od.delivered_at<$5::timestamptz)::int AS entregas_p,
      (SELECT count(*) FROM order_deliveries od WHERE od.laboratory_id=$1 AND od.delivered_at>=$4::timestamptz AND od.delivered_at<$5::timestamptz
        AND EXISTS(SELECT 1 FROM logistics_dispatch_deliveries x WHERE x.laboratory_id=od.laboratory_id AND x.delivery_id=od.id))::int AS con_acuse_p,
      (SELECT json_object_agg(k,n) FROM (SELECT ${VENTANA_SQL} AS k,count(*)::int AS n FROM logistics_dispatches d
        JOIN logistics_shipments s ON (s.laboratory_id,s.id)=(d.laboratory_id,d.shipment_id)
        WHERE d.laboratory_id=$1 AND d.delivered_count>0 AND d.delivered_at>=$2::timestamptz AND d.delivered_at<$3::timestamptz GROUP BY 1) v) AS ventana,
      (SELECT json_object_agg(k,n) FROM (SELECT ${VENTANA_SQL} AS k,count(*)::int AS n FROM logistics_dispatches d
        JOIN logistics_shipments s ON (s.laboratory_id,s.id)=(d.laboratory_id,d.shipment_id)
        WHERE d.laboratory_id=$1 AND d.delivered_count>0 AND d.delivered_at>=$4::timestamptz AND d.delivered_at<$5::timestamptz GROUP BY 1) v) AS ventana_p`,
  [ctx.lab, w.ini, w.fin, w.pini, w.pfin, ctx.tz]);
}
export async function bultosEnRuta(c, ctx) {
  return (await fila(c, "SELECT count(*)::text AS n FROM logistics_packages WHERE laboratory_id=$1 AND status='en_ruta'", [ctx.lab])).n;
}
// Rutas con fecha en el periodo: despachos, bultos cargados, entregados y devueltos (de sus acuses) e incidencias.
export async function rutasPeriodo(c, ctx, w) {
  return filas(c, `SELECT r.code,r.route_date::text AS fecha,sm.display_name AS mensajero,r.zone_code AS zona,r.status AS estado,r.capacity_bultos AS capacidad,
      count(d.id)::int AS despachos,coalesce(sum(d.packages_count),0)::int AS bultos,coalesce(sum(d.delivered_count),0)::int AS entregados,
      coalesce(sum(d.returned_count),0)::int AS devueltos,count(d.id) FILTER (WHERE d.closed_at IS NULL)::int AS acuses_abiertos,
      (SELECT count(*) FROM logistics_incidents i JOIN logistics_dispatches x ON (x.laboratory_id,x.id)=(i.laboratory_id,i.dispatch_id)
        WHERE i.laboratory_id=r.laboratory_id AND x.route_id=r.id)::int AS incidencias
    FROM logistics_routes r LEFT JOIN staff_members sm ON (sm.laboratory_id,sm.id)=(r.laboratory_id,r.courier_staff_id)
    LEFT JOIN logistics_dispatches d ON (d.laboratory_id,d.route_id)=(r.laboratory_id,r.id)
    WHERE r.laboratory_id=$1 AND r.route_date BETWEEN $2::date AND $3::date AND r.status<>'cancelada'
    GROUP BY r.laboratory_id,r.id,r.code,r.route_date,sm.display_name,r.zone_code,r.status,r.capacity_bultos ORDER BY r.route_date DESC,r.code LIMIT 200`, [ctx.lab, w.desde, w.hasta]);
}
// Detalle autorizado de Logística (sin montos de caja ni datos del paciente).
export async function bultosEnRutaDetalle(c, ctx) {
  return filas(c, `SELECT b.code AS bulto,s.code AS envio,s.destination_name AS destino,r.code AS ruta,sm.display_name AS mensajero,${isoText('d.loaded_at')} AS cargado_at,
      s.window_date::text AS ventana_fecha,to_char(s.window_start,'HH24:MI')||'–'||to_char(s.window_end,'HH24:MI') AS ventana_horario,d.code AS acuse
    FROM logistics_packages b JOIN logistics_shipments s ON (s.laboratory_id,s.id)=(b.laboratory_id,b.shipment_id)
    LEFT JOIN LATERAL (SELECT x.* FROM logistics_dispatches x WHERE x.laboratory_id=s.laboratory_id AND x.shipment_id=s.id ORDER BY x.loaded_at DESC LIMIT 1) d ON true
    LEFT JOIN logistics_routes r ON (r.laboratory_id,r.id)=(d.laboratory_id,d.route_id) LEFT JOIN staff_members sm ON (sm.laboratory_id,sm.id)=(d.laboratory_id,d.courier_staff_id)
    WHERE b.laboratory_id=$1 AND b.status='en_ruta' ORDER BY d.loaded_at,b.code LIMIT 201`, [ctx.lab]);
}
export async function despachosDetalle(c, ctx, w, {soloAbiertos = false, soloDevueltos = false, entregados = false} = {}) {
  // Filtro según el indicador: acuses abiertos (al corte), devoluciones, entregas o despachos cargados en el periodo.
  const col = soloDevueltos ? 'd.returned_at' : entregados ? 'd.delivered_at' : 'd.loaded_at';
  const filtro = soloAbiertos ? {sql: 'd.closed_at IS NULL', args: []}
    : {sql: `${col}>=$3::timestamptz AND ${col}<$4::timestamptz${entregados ? ' AND d.delivered_count>0' : ''}`, args: [w.ini, w.fin]};
  return filas(c, `SELECT d.code AS acuse,s.code AS envio,s.destination_name AS destino,r.code AS ruta,sm.display_name AS mensajero,d.status AS estado,
      d.packages_count AS bultos,d.delivered_count AS entregados,d.returned_count AS devueltos,${isoText('d.loaded_at')} AS cargado_at,
      ${isoText('d.delivered_at')} AS entregado_at,${isoText('d.returned_at')} AS devuelto_at,d.return_reason AS motivo_devolucion,
      CASE WHEN d.closed_at IS NULL THEN 'Abierto' ELSE 'Cerrado' END AS acuse_estado,
      CASE WHEN d.delivered_count=0 THEN NULL ELSE ${VENTANA_SQL.replaceAll('$6', '$2')} END AS ventana
    FROM logistics_dispatches d JOIN logistics_shipments s ON (s.laboratory_id,s.id)=(d.laboratory_id,d.shipment_id)
    JOIN logistics_routes r ON (r.laboratory_id,r.id)=(d.laboratory_id,d.route_id) LEFT JOIN staff_members sm ON (sm.laboratory_id,sm.id)=(d.laboratory_id,d.courier_staff_id)
    WHERE d.laboratory_id=$1 AND ${filtro.sql} ORDER BY d.loaded_at DESC LIMIT 201`, [ctx.lab, ctx.tz, ...filtro.args]);
}
export async function entregasDetalle(c, ctx, w) {
  return filas(c, `SELECT oa.folio,cu.display_name AS cliente,${isoText('od.delivered_at')} AS entregada_at,
      CASE od.source WHEN 'logistica' THEN 'Logística' ELSE 'Tablero' END AS registro,x.code AS acuse,od.received_by AS recibio
    FROM order_deliveries od JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(od.laboratory_id,od.order_id)
    JOIN orders o ON (o.laboratory_id,o.id)=(od.laboratory_id,od.order_id) LEFT JOIN customers cu ON (cu.laboratory_id,cu.id)=(o.laboratory_id,o.customer_id)
    LEFT JOIN LATERAL (SELECT dd.code FROM logistics_dispatch_deliveries l JOIN logistics_dispatches dd ON (dd.laboratory_id,dd.id)=(l.laboratory_id,l.dispatch_id)
      WHERE l.laboratory_id=od.laboratory_id AND l.delivery_id=od.id LIMIT 1) x ON true
    WHERE od.laboratory_id=$1 AND od.delivered_at>=$2::timestamptz AND od.delivered_at<$3::timestamptz ORDER BY od.delivered_at DESC LIMIT 201`, [ctx.lab, w.ini, w.fin]);
}

// ── Equipos (API del módulo) ────────────────────────────────────────────────────────────────────────────────────
export const equiposResumen = ctx => leerModulo(ctx, '/api/v1/equipos/resumen');
export const equiposAlertas = ctx => leerModulo(ctx, '/api/v1/equipos/alertas');
export const equiposLista = ctx => leerModulo(ctx, '/api/v1/equipos');
export const equiposBloqueos = ctx => leerModulo(ctx, '/api/v1/equipos/bloqueos?estado=activo');
export const equiposPlanes = ctx => leerModulo(ctx, '/api/v1/equipos/planes');
// Clasificación de las alertas de Equipos (su origen y tipo, sin recalcularlas): fallas e incidencias abiertas y
// bloqueos vigentes; mantenimiento vencido por calendario o por uso al 100 % del umbral.
export const esAlertaFalla = a => a.origin === 'falla' || a.origin === 'bloqueo';
export const esAlertaMantenimiento = a => (a.origin === 'calendario' && a.kind === 'vencido') || (a.origin === 'uso' && a.kind === 'umbral');

// ── Inventarios (API del módulo) ───────────────────────────────────────────────────────────────────────────────
export const inventarioValor = ctx => leerModulo(ctx, '/api/v1/inventario/valor');
export const inventarioReorden = ctx => leerModulo(ctx, '/api/v1/inventario/reorden');
// Material por faltar (paso 5): Inventarios ya entrega solo las claves cuya necesidad rebasa lo disponible.
export const inventarioPorFaltar = ctx => leerModulo(ctx, '/api/v1/inventario/material-por-faltar');
export const inventarioProveedores = ctx => leerModulo(ctx, '/api/v1/inventario/proveedores');
// AUD-34 (David, 2026-10-07): la excepción de AUD-21 (quien aprueba compras ve precios y totales) se queda en Compras. Aquí los
// totales de las órdenes de compra siguen exigiendo el permiso de costos (DEC-5): sin él llegan vacíos, aunque Inventarios se los
// entregue a quien aprueba compras.
export async function inventarioOrdenes(ctx) {
  const res = await leerModulo(ctx, '/api/v1/inventario/compras/ordenes');
  if (res.estado !== 'ok' || ctx.costos) return res;
  return {...res, datos: {...res.datos, prices_visible: false, items: res.datos.items.map(o => ({...o, total: null}))}};
}
export const inventarioReportes = (ctx, w) => leerModulo(ctx, `/api/v1/inventario/reportes?dia_desde=${w.desde}&dia_hasta=${w.hasta}`);
// Puntos de reorden que Inventarios marca como críticos o en reorden (su cálculo: existencia libre + pedido vs. mínimo).
export const esReordenAlerta = it => it.status === 'critico' || it.status === 'reorden';
// Órdenes de compra abiertas según Inventarios (borrador, enviada o parcial).
export const OC_ABIERTAS = ['borrador', 'enviada', 'parcial'];
