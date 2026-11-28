import {fail, isoText} from '../comun.js';
import {KPIS, MODULOS_PENDIENTES} from './inteligencia-kpis.js';
import {rentabilidadOrdenes} from './rentabilidad.js';
import {movimientosIngreso, netoPorCliente, resumenCanceladas, fueraDelDso, KIND_SE_COBRA, ETIQUETA_SE_COBRA, TIPOS_SE_COBRA} from './ingreso-neto.js';
import {TOPE_FILAS, SALDOS_SQL, PRIMERA_CALIDAD_SQL, VISITAS_SQL, ventana, alertas, saludDato, coberturasSalud, fuentes, pronostico, precisionPronostico, puedeVer,
  notaCanceladas} from './inteligencia.js';
import {porPersona, participacionesDetalle, bultosEnRutaDetalle, despachosDetalle, entregasDetalle, equiposLista, equiposAlertas, equiposBloqueos, equiposPlanes,
  inventarioValor, inventarioReorden, inventarioProveedores, inventarioReportes, esReordenAlerta} from './inteligencia-modulos.js';

// «Ver hechos autorizados»: filas fuente de cada indicador (solo lectura), con el módulo dueño de cada registro.
// Mismos filtros y ventanas que el indicador, para que el conteo de filas cuadre con el valor. Sin datos del paciente.
// Tipos de columna para presentar: texto · instante (ISO UTC) · fecha (AAAA-MM-DD) · numero · dinero · pct.
const col = (id, etiqueta, tipo = 'texto') => ({id, etiqueta, tipo});
// Órdenes del periodo con costos completos (las que forman el costo directo y el margen), con el cálculo de Finanzas
// (dominio/rentabilidad.js). Exige ver costos de inventario y nómina, como Finanzas · Rentabilidad.
async function ordenesConCosto(c, ctx, w) {
  if (!ctx.rent.material || !ctx.rent.mano_obra) fail(403, 'NO_AUTORIZADO', 'costos de inventario y nómina');
  const r = await rentabilidadOrdenes(c, {lab: ctx.lab, tz: ctx.tz, desde: w.desde, hasta: w.hasta, vis: ctx.rent, limite: 5000, orden: 'margen'});
  return {modulo: 'Finanzas (rentabilidad)', nota: `${r.totales.con_margen} de ${r.totales.ordenes} orden(es) del periodo con costos completos.`,
    columnas: [col('folio', 'Orden'), col('cliente', 'Cliente'), col('ingreso', 'Ingreso', 'dinero'), col('material', 'Material', 'dinero'),
      col('mano_obra', 'Mano de obra', 'dinero'), col('margen', 'Margen', 'dinero'), col('margen_pct', 'Margen %', 'pct')],
    filas: r.items.filter(o => o.margen !== null).map(o => ({folio: o.folio, cliente: o.customer_name, ingreso: o.ingreso, material: o.material,
      mano_obra: o.mano_obra, margen: o.margen, margen_pct: o.margen_pct}))};
}
const filas = async (c, sql, args) => (await c.query(sql, args)).rows;
const TOPE = TOPE_FILAS + 1;

const TRABAJOS_SQL = `(SELECT string_agg(cv.display_name||CASE WHEN wv.quantity>1 THEN ' ×'||wv.quantity::text ELSE '' END,' + ' ORDER BY w.position)
  FROM works w JOIN work_versions wv ON (wv.laboratory_id,wv.work_id,wv.work_revision)=(w.laboratory_id,w.id,w.work_revision)
  JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(wv.laboratory_id,wv.catalog_item_id,wv.catalog_item_version)
  WHERE w.laboratory_id=o.laboratory_id AND w.order_id=o.id AND w.retired_at IS NULL)`;
const REVISION = `CASE oa.review_status WHEN 'revisada_conforme' THEN 'Aprobada' WHEN 'requiere_correccion' THEN 'Requiere corrección' ELSE 'En revisión' END`;

async function ordenesEnviadas(c, ctx, w) {
  return {modulo: 'Órdenes', columnas: [col('folio', 'Folio'), col('cliente', 'Cliente'), col('enviada_at', 'Enviada', 'instante'), col('trabajos', 'Trabajos'), col('revision', 'Revisión')],
    filas: await filas(c, `SELECT oa.folio,cu.display_name AS cliente,${isoText('o.submitted_at')} AS enviada_at,${TRABAJOS_SQL} AS trabajos,${REVISION} AS revision
      FROM orders o JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id) LEFT JOIN customers cu ON (cu.laboratory_id,cu.id)=(o.laboratory_id,o.customer_id)
      WHERE o.laboratory_id=$1 AND oa.cancelled_at IS NULL AND o.submitted_at>=$2::timestamptz AND o.submitted_at<$3::timestamptz ORDER BY o.submitted_at DESC LIMIT ${TOPE}`, [ctx.lab, w.ini, w.fin])};
}
async function ordenesEntregadas(c, ctx, w) {
  return {modulo: 'Órdenes', columnas: [col('folio', 'Folio'), col('cliente', 'Cliente'), col('enviada_at', 'Enviada', 'instante'), col('entregada_at', 'Entregada', 'instante'),
    col('ciclo_dias', 'Ciclo (días)', 'numero'), col('compromiso', 'Compromiso', 'fecha'), col('a_tiempo', 'A tiempo')],
  filas: await filas(c, `SELECT oa.folio,cu.display_name AS cliente,${isoText('o.submitted_at')} AS enviada_at,${isoText('oa.delivered_at')} AS entregada_at,
      round(extract(epoch FROM oa.delivered_at-o.submitted_at)/86400,1)::text AS ciclo_dias,oa.committed_due_date::text AS compromiso,
      CASE WHEN oa.committed_due_date IS NULL THEN '—' WHEN (oa.delivered_at AT TIME ZONE $4)::date<=oa.committed_due_date THEN 'Sí' ELSE 'No' END AS a_tiempo
    FROM order_admin oa JOIN orders o ON (o.laboratory_id,o.id)=(oa.laboratory_id,oa.order_id) LEFT JOIN customers cu ON (cu.laboratory_id,cu.id)=(o.laboratory_id,o.customer_id)
    WHERE oa.laboratory_id=$1 AND oa.delivered_at>=$2::timestamptz AND oa.delivered_at<$3::timestamptz ORDER BY oa.delivered_at DESC LIMIT ${TOPE}`, [ctx.lab, w.ini, w.fin, ctx.tz])};
}
async function pagosRecibidos(c, ctx, desde, hasta) {
  return {modulo: 'Finanzas', columnas: [col('folio', 'Pago'), col('cliente', 'Cliente'), col('recibido', 'Recibido', 'fecha'), col('metodo', 'Método'), col('importe', 'Importe', 'dinero'),
    col('aplicado', 'Aplicado', 'dinero')],
  filas: await filas(c, `SELECT p.folio,cu.display_name AS cliente,p.received_on::text AS recibido,p.method AS metodo,p.amount::text AS importe,
      coalesce((SELECT sum(a.amount) FROM payment_applications a WHERE a.laboratory_id=p.laboratory_id AND a.payment_id=p.id),0)::numeric(14,2)::text AS aplicado
    FROM payments p JOIN customers cu ON (cu.laboratory_id,cu.id)=(p.laboratory_id,p.customer_id)
    WHERE p.laboratory_id=$1 AND p.reversed_at IS NULL AND p.received_on BETWEEN $2::date AND $3::date ORDER BY p.received_on DESC,p.folio DESC LIMIT ${TOPE}`, [ctx.lab, desde, hasta])};
}
// Cargos con saldo al corte. AUD-68 (David, 2026-10-07): los del saldo vencido no incluyen lo por decidir (cargo de una orden
// cancelada antes de producción sin decisión «se cobra»), como el indicador; la nota lo dice. El saldo por cobrar sí lo incluye.
async function saldos(c, ctx, soloVencido) {
  const pd = (await c.query(`WITH s AS (${SALDOS_SQL}) SELECT count(*)::int AS n,coalesce(sum(s.saldo),0)::numeric(14,2)::text AS monto FROM s
    WHERE s.saldo>0 AND s.por_decidir AND ($3::boolean=false OR s.due_date<$2::date)`, [ctx.lab, ctx.hoy, soloVencido])).rows[0];
  const nota = !pd.n ? null : soloVencido
    ? `Aparte, fuera del saldo vencido: ${pd.n} cargo(s) vencido(s) de órdenes canceladas · por decidir ($${pd.monto}); se ven en la antigüedad.`
    : `Incluye ${pd.n} cargo(s) de órdenes canceladas · por decidir ($${pd.monto}), que la antigüedad muestra aparte.`;
  return {modulo: 'Finanzas', columnas: [col('folio', 'Cargo'), col('cliente', 'Cliente'), col('orden', 'Orden'), col('saldo', 'Saldo', 'dinero'), col('vence', 'Vence', 'fecha'),
    col('dias_vencido', 'Días vencido', 'numero')], nota,
  filas: await filas(c, `WITH s AS (${SALDOS_SQL}) SELECT s.folio,cu.display_name AS cliente,oa.folio AS orden,s.saldo::numeric(14,2)::text AS saldo,s.due_date::text AS vence,
      greatest(0,$2::date-s.due_date) AS dias_vencido FROM s JOIN customers cu ON (cu.laboratory_id,cu.id)=($1,s.customer_id)
      LEFT JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=($1,s.order_id) WHERE s.saldo>0 AND ($3::boolean=false OR (s.due_date<$2::date AND NOT s.por_decidir))
      ORDER BY s.due_date,s.folio LIMIT ${TOPE}`, [ctx.lab, ctx.hoy, soloVencido])};
}
async function lotes(c, ctx, modo, dias) {
  return {modulo: 'Inventarios', columnas: [col('sku', 'SKU'), col('material', 'Material'), col('lote', 'Lote'), col('vence', 'Vence', 'fecha'), col('existencia', 'Existencia', 'numero'), col('unidad', 'Unidad')],
    filas: await filas(c, `SELECT sk.code AS sku,sk.display_name AS material,l.code AS lote,l.expires_at::text AS vence,sum(b.on_hand)::text AS existencia,sk.unit AS unidad
      FROM stock_balances b JOIN stock_lots l ON (l.laboratory_id,l.id)=(b.laboratory_id,b.lot_id) JOIN skus sk ON (sk.laboratory_id,sk.id)=(b.laboratory_id,b.sku_id)
      WHERE b.laboratory_id=$1 GROUP BY sk.code,sk.display_name,l.code,l.expires_at,sk.unit HAVING sum(b.on_hand)>0
        AND ($2::text='todos' OR ($2::text='por_caducar' AND l.expires_at>=$3::date AND l.expires_at<=$3::date+$4::int) OR ($2::text='caducados' AND l.expires_at<$3::date))
      ORDER BY l.expires_at NULLS LAST,sk.code,l.code LIMIT ${TOPE}`, [ctx.lab, modo, ctx.hoy, dias ?? 0])};
}

// Cada indicador: función (c, ctx, w, filtros) → {modulo, columnas, filas, nota?}.
const HECHOS = {
  'hoy.ordenes_ingresadas': async (c, ctx) => ordenesEnviadas(c, ctx, await ventana(c, ctx, 'hoy')),
  'hoy.ordenes_entregadas': async (c, ctx) => ordenesEntregadas(c, ctx, await ventana(c, ctx, 'hoy')),
  'hoy.ot_en_produccion': async (c, ctx) => ({modulo: 'Producción', columnas: [col('folio', 'Folio'), col('cliente', 'Cliente'), col('up_en_flujo', 'UP en flujo', 'numero'),
    col('up_listas', 'UP listas', 'numero'), col('estaciones', 'Estaciones'), col('compromiso', 'Compromiso', 'fecha')],
  filas: await filas(c, `SELECT oa.folio,cu.display_name AS cliente,count(*) FILTER (WHERE pu.status='en_flujo')::int AS up_en_flujo,count(*) FILTER (WHERE pu.status='lista')::int AS up_listas,
      string_agg(DISTINCT s.label,', ') AS estaciones,oa.committed_due_date::text AS compromiso
    FROM production_units pu JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(pu.laboratory_id,pu.order_id) JOIN orders o ON (o.laboratory_id,o.id)=(pu.laboratory_id,pu.order_id)
    LEFT JOIN customers cu ON (cu.laboratory_id,cu.id)=(o.laboratory_id,o.customer_id) JOIN stations s ON (s.laboratory_id,s.id)=(pu.laboratory_id,pu.station_id)
    WHERE pu.laboratory_id=$1 AND pu.delivered_at IS NULL AND pu.cancelled_at IS NULL GROUP BY oa.folio,cu.display_name,oa.committed_due_date ORDER BY oa.committed_due_date NULLS LAST,oa.folio LIMIT ${TOPE}`, [ctx.lab])}),
  'hoy.alertas_criticas': async (c, ctx) => {
    const a = await alertas(c, ctx);
    return {modulo: 'Inteligencia', columnas: [col('titulo', 'Alerta'), col('modulo', 'Módulo'), col('detalle', 'Detalle')],
      filas: a.items.filter(x => x.severidad === 'critica').map(x => ({titulo: x.titulo, modulo: x.modulo, detalle: x.detalle})),
      nota: a.configurada ? null : 'Las reglas de alerta no están configuradas (inteligencia.alertas).'};
  },
  'hoy.cobranza_dia': async (c, ctx) => pagosRecibidos(c, ctx, ctx.hoy, ctx.hoy),
  'produccion.ot_recibidas': (c, ctx, w) => ordenesEnviadas(c, ctx, w),
  'produccion.ot_entregadas': (c, ctx, w) => ordenesEntregadas(c, ctx, w),
  'produccion.entregas_por_dia': (c, ctx, w) => ordenesEntregadas(c, ctx, w),
  'produccion.ciclo_promedio': (c, ctx, w) => ordenesEntregadas(c, ctx, w),
  'produccion.up_producidas': async (c, ctx, w) => ({modulo: 'Producción', columnas: [col('unidad', 'UP'), col('folio', 'Orden'), col('linea', 'Línea'), col('llegada_at', 'Llegó a Calidad', 'instante')],
    filas: await filas(c, `SELECT pu.code AS unidad,oa.folio,pl.label AS linea,${isoText('f.t')} AS llegada_at FROM ${PRIMERA_CALIDAD_SQL}
      JOIN production_units pu ON (pu.laboratory_id,pu.id)=($1,f.unit_id) JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(pu.laboratory_id,pu.order_id) JOIN orders o ON (o.laboratory_id,o.id)=(pu.laboratory_id,pu.order_id) LEFT JOIN work_admin wa ON (wa.laboratory_id,wa.work_id)=(pu.laboratory_id,pu.work_id)
      JOIN production_lines pl ON (pl.laboratory_id,pl.id)=(pu.laboratory_id,pu.line_id) WHERE f.t>=$2::timestamptz AND f.t<$3::timestamptz ORDER BY f.t DESC LIMIT ${TOPE}`, [ctx.lab, w.ini, w.fin])}),
  'produccion.up_liberadas': async (c, ctx, w) => ({modulo: 'Calidad', columnas: [col('unidad', 'UP'), col('folio', 'Orden'), col('intento', 'Intento', 'numero'), col('liberada_at', 'Liberada', 'instante')],
    filas: await filas(c, `SELECT DISTINCT ON (qi.unit_id) pu.code AS unidad,oa.folio,qi.attempt AS intento,${isoText('qi.at')} AS liberada_at
      FROM quality_inspections qi JOIN production_units pu ON (pu.laboratory_id,pu.id)=(qi.laboratory_id,qi.unit_id) JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(pu.laboratory_id,pu.order_id)
      WHERE qi.laboratory_id=$1 AND qi.outcome='aprobada' AND qi.at>=$2::timestamptz AND qi.at<$3::timestamptz ORDER BY qi.unit_id,qi.at LIMIT ${TOPE}`, [ctx.lab, w.ini, w.fin])}),
  'calidad.fpy': async (c, ctx, w, f) => ({modulo: 'Calidad', columnas: [col('unidad', 'UP'), col('folio', 'Orden'), col('linea', 'Línea'), col('inspeccion_at', 'Primer intento', 'instante'),
    col('resultado', 'Resultado')],
  filas: await filas(c, `SELECT pu.code AS unidad,oa.folio,pl.label AS linea,${isoText('qi.at')} AS inspeccion_at,CASE qi.outcome WHEN 'aprobada' THEN 'Aprobada' ELSE 'Rechazada' END AS resultado
    FROM quality_inspections qi JOIN production_units pu ON (pu.laboratory_id,pu.id)=(qi.laboratory_id,qi.unit_id) JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(pu.laboratory_id,pu.order_id)
    JOIN production_lines pl ON (pl.laboratory_id,pl.id)=(pu.laboratory_id,pu.line_id)
    WHERE qi.laboratory_id=$1 AND qi.attempt=1 AND qi.at>=$2::timestamptz AND qi.at<$3::timestamptz AND ($4::text IS NULL OR pl.code=$4) ORDER BY qi.at DESC LIMIT ${TOPE}`,
  [ctx.lab, w.ini, w.fin, f.linea])}),
  'calidad.nc': (c, ctx, w, f) => noConformidades(c, ctx, w, f),
  'calidad.tasa_nc': (c, ctx, w, f) => noConformidades(c, ctx, w, f),
  'calidad.retrabajos': async (c, ctx, w, f) => ({modulo: 'Calidad', columnas: [col('codigo', 'Retrabajo'), col('origen', 'Origen'), col('motivo', 'Motivo'), col('unidad', 'UP'), col('folio', 'Orden'),
    col('estacion', 'Estación'), col('estado', 'Estado'), col('creado_at', 'Creado', 'instante')],
  filas: await filas(c, `SELECT rw.code AS codigo,rw.origin AS origen,rw.reason AS motivo,pu.code AS unidad,oa.folio,s.label AS estacion,rw.status AS estado,${isoText('rw.created_at')} AS creado_at
    FROM reworks rw JOIN production_units pu ON (pu.laboratory_id,pu.id)=(rw.laboratory_id,rw.unit_id) JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(rw.laboratory_id,rw.order_id)
    JOIN stations s ON (s.laboratory_id,s.id)=(rw.laboratory_id,rw.station_id) JOIN production_lines pl ON (pl.laboratory_id,pl.id)=(pu.laboratory_id,pu.line_id)
    WHERE rw.laboratory_id=$1 AND rw.created_at>=$2::timestamptz AND rw.created_at<$3::timestamptz AND ($4::text IS NULL OR pl.code=$4) AND ($5::text IS NULL OR s.code=$5)
    ORDER BY rw.created_at DESC LIMIT ${TOPE}`, [ctx.lab, w.ini, w.fin, f.linea, f.estacion])}),
  'productividad.pasos_completados': async (c, ctx, w, f) => ({modulo: 'Producción', columnas: [col('unidad', 'UP'), col('folio', 'Orden'), col('estacion', 'Estación'), col('tecnico', 'Técnico'),
    col('salida_at', 'Salida', 'instante'), col('horas_estacion', 'Horas en estación', 'numero'), col('con_inicio', 'Inicio registrado')],
  filas: await filas(c, `${VISITAS_SQL} SELECT pu.code AS unidad,oa.folio,s.label AS estacion,sm.display_name AS tecnico,${isoText('v.at')} AS salida_at,
      round(extract(epoch FROM v.at-v.entrada_at)/3600,2)::text AS horas_estacion,CASE WHEN v.inicio_at IS NULL THEN 'No' ELSE 'Sí' END AS con_inicio
    FROM v JOIN production_units pu ON (pu.laboratory_id,pu.id)=($1,v.unit_id) JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(pu.laboratory_id,pu.order_id)
    JOIN stations s ON (s.laboratory_id,s.id)=($1,v.from_station_id) LEFT JOIN staff_members sm ON (sm.laboratory_id,sm.id)=($1,v.technician_staff_id)
    WHERE ($5::text IS NULL OR s.code=$5) ORDER BY v.at DESC LIMIT ${TOPE}`, [ctx.lab, w.ini, w.fin, f.linea, f.estacion])}),
  'rentabilidad.costo_directo': (c, ctx, w) => ordenesConCosto(c, ctx, w),
  'rentabilidad.margen_contribucion': (c, ctx, w) => ordenesConCosto(c, ctx, w),
  'rentabilidad.margen_pct': (c, ctx, w) => ordenesConCosto(c, ctx, w),
  // Los documentos que forman el indicador: los movimientos de ingreso del periodo (cálculo único, AUD-25), sin las órdenes
  // canceladas antes de producción y con las canceladas en producción (AUD-37); las canceladas del periodo se nombran en la nota.
  // AUD-71, AUD-81 y AUD-83: los movimientos de una «se cobra» llevan su propio tipo (decisión, reversión, nota de crédito o reverso
  // de pago posteriores a la decisión), nunca «Nota de crédito» normal.
  'rentabilidad.ingreso_cargado': async (c, ctx, w) => {
    const k = notaCanceladas(await resumenCanceladas(c, {lab: ctx.lab, tz: ctx.tz, desde: w.desde, hasta: w.hasta}));
    return {modulo: 'Finanzas', columnas: [col('folio', 'Documento'), col('tipo', 'Tipo'), col('cliente', 'Cliente'), col('orden', 'Orden'),
      col('fecha', 'Fecha', 'fecha'), col('importe', 'Importe', 'dinero')],
    filas: await filas(c, `SELECT m.folio,CASE WHEN m.kind='${KIND_SE_COBRA}' THEN ($5::jsonb)->>m.subtipo
        WHEN m.es_cargo=0 THEN 'Nota de crédito' WHEN m.kind='orden' THEN 'Cargo de orden' ELSE 'Nota de cargo' END AS tipo,
        cu.display_name AS cliente,oa.folio AS orden,m.fecha::text AS fecha,m.importe::text AS importe
      FROM (${movimientosIngreso({lab: '$1', tz: '$4', desde: '$2', hasta: '$3'})}) m JOIN customers cu ON (cu.laboratory_id,cu.id)=($1,m.customer_id)
      LEFT JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=($1,m.order_id) ORDER BY m.fecha DESC,m.folio DESC LIMIT ${TOPE}`,
    [ctx.lab, w.desde, w.hasta, ctx.tz, JSON.stringify(TIPOS_SE_COBRA)]),
    nota: k ? `${k} Una orden cancelada antes de producción no cuenta en ningún periodo, salvo lo que cobranza decide cobrar de ella («${ETIQUETA_SE_COBRA.toLowerCase()}», desde el día de la decisión); la cancelada en producción cuenta como venta por lo que no se acredite.` : null};
  },
  'clientes.activos': async (c, ctx) => {
    const dias = ctx.tablero?.ventana_clientes_activos_dias;
    if (!dias) return {modulo: 'Dentistas', columnas: [], filas: [], nota: 'Ventana de clientes activos no configurada.'};
    return {modulo: 'Dentistas', columnas: [col('cliente', 'Cliente'), col('tipo', 'Tipo'), col('ordenes', `Órdenes (${dias} días)`, 'numero'), col('ultima_orden_at', 'Última orden', 'instante')],
      filas: await filas(c, `SELECT cu.display_name AS cliente,CASE cu.kind WHEN 'clinic' THEN 'Clínica' ELSE 'Dentista independiente' END AS tipo,count(*)::int AS ordenes,
          ${isoText('max(o.submitted_at)')} AS ultima_orden_at FROM orders o JOIN customers cu ON (cu.laboratory_id,cu.id)=(o.laboratory_id,o.customer_id)
        JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id)
        WHERE o.laboratory_id=$1 AND oa.cancelled_at IS NULL AND o.submitted_at>=(((clock_timestamp() AT TIME ZONE $2)::date-($3::int-1))::timestamp AT TIME ZONE $2)
        GROUP BY cu.id,cu.display_name,cu.kind ORDER BY count(*) DESC,cu.display_name LIMIT ${TOPE}`, [ctx.lab, ctx.tz, dias])};
  },
  'clientes.nuevos': async (c, ctx, w) => ({modulo: 'Dentistas', columnas: [col('cliente', 'Cliente'), col('tipo', 'Tipo'), col('primera_orden', 'Primera orden'), col('primera_orden_at', 'Fecha', 'instante')],
    filas: await filas(c, `SELECT * FROM (SELECT DISTINCT ON (o.customer_id) cu.display_name AS cliente,CASE cu.kind WHEN 'clinic' THEN 'Clínica' ELSE 'Dentista independiente' END AS tipo,
        oa.folio AS primera_orden,o.submitted_at AS t,${isoText('o.submitted_at')} AS primera_orden_at FROM orders o JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id)
        JOIN customers cu ON (cu.laboratory_id,cu.id)=(o.laboratory_id,o.customer_id)
        WHERE o.laboratory_id=$1 AND o.submitted_at IS NOT NULL AND oa.cancelled_at IS NULL ORDER BY o.customer_id,o.submitted_at,o.id) q
      WHERE q.t>=$2::timestamptz AND q.t<$3::timestamptz ORDER BY q.t DESC LIMIT ${TOPE}`, [ctx.lab, w.ini, w.fin]).then(rows => rows.map(({t, ...x}) => x))}),
  'clientes.retencion': async (c, ctx, w) => ({modulo: 'Dentistas', columnas: [col('cliente', 'Cliente'), col('ordenes_anterior', 'Órdenes periodo anterior', 'numero'),
    col('ordenes_actual', 'Órdenes este periodo', 'numero'), col('retenido', 'Retenido')],
  filas: await filas(c, `SELECT cu.display_name AS cliente,count(*) FILTER (WHERE o.submitted_at>=$4::timestamptz AND o.submitted_at<$5::timestamptz)::int AS ordenes_anterior,
      count(*) FILTER (WHERE o.submitted_at>=$2::timestamptz AND o.submitted_at<$3::timestamptz)::int AS ordenes_actual,
      CASE WHEN count(*) FILTER (WHERE o.submitted_at>=$2::timestamptz AND o.submitted_at<$3::timestamptz)>0 THEN 'Sí' ELSE 'No' END AS retenido
    FROM orders o JOIN customers cu ON (cu.laboratory_id,cu.id)=(o.laboratory_id,o.customer_id)
    JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id)
    WHERE o.laboratory_id=$1 AND oa.cancelled_at IS NULL AND o.submitted_at>=$4::timestamptz AND o.submitted_at<$3::timestamptz
    GROUP BY cu.id,cu.display_name HAVING count(*) FILTER (WHERE o.submitted_at>=$4::timestamptz AND o.submitted_at<$5::timestamptz)>0 ORDER BY 4 DESC,cu.display_name LIMIT ${TOPE}`,
  [ctx.lab, w.ini, w.fin, w.pini, w.pfin])}),
  // Ingreso cargado neto por cliente (cálculo único de ingreso neto, AUD-25), como el indicador: solo los clientes con neto
  // positivo entran al top y al total (R2 de la revisión de la etapa 3), así ninguna participación es negativa.
  'clientes.concentracion_top5': async (c, ctx, w) => ({modulo: 'Finanzas', columnas: [col('posicion', '#', 'numero'), col('cliente', 'Cliente'), col('cargado', 'Cargado neto', 'dinero'),
    col('participacion', 'Participación', 'pct'), col('top5', 'Top 5')],
  filas: await filas(c, `WITH t AS (${netoPorCliente({lab: '$1', tz: '$4', desde: '$2', hasta: '$3'})}),
      k AS (SELECT customer_id,s,row_number() OVER (ORDER BY s DESC,customer_id) AS rn,sum(s) OVER () AS total FROM t WHERE s>0)
    SELECT k.rn::int AS posicion,cu.display_name AS cliente,k.s::numeric(14,2)::text AS cargado,
      CASE WHEN k.total>0 THEN round(100*k.s/k.total,1)::text END AS participacion,CASE WHEN k.rn<=5 THEN 'Sí' ELSE 'No' END AS top5
    FROM k JOIN customers cu ON (cu.laboratory_id,cu.id)=($1,k.customer_id) ORDER BY k.rn LIMIT ${TOPE}`, [ctx.lab, w.desde, w.hasta, ctx.tz])}),
  'finanzas.saldo_por_cobrar': (c, ctx) => saldos(c, ctx, false),
  'finanzas.vencido': (c, ctx) => saldos(c, ctx, true),
  'finanzas.cobrado': (c, ctx, w) => pagosRecibidos(c, ctx, w.desde, w.hasta),
  'finanzas.dso': async (c, ctx, w) => {
    // Denominador del indicador: ingreso cargado neto del periodo (cálculo único, AUD-25: sin órdenes canceladas antes de
    // producción, AUD-37). El saldo por cobrar es la cuenta: cuenta todos los cargos y notas. AUD-59 y AUD-67: el numerador deja
    // fuera el saldo de las órdenes canceladas antes de producción sin decisión «se cobra» (AUD-69), como el indicador; en el corte
    // de hoy es lo por decidir. AUD-83: lo «se cobra» del denominador incluye las notas de crédito (−) y los reversos de pago (+)
    // posteriores a la decisión, que mueven el saldo del numerador en la misma medida: saldo y venta siguen cuadrando.
    const x = (await c.query(`WITH m AS (${movimientosIngreso({lab: '$1', tz: '$4', desde: '$2', hasta: '$3'})}),
      sd AS (SELECT q.saldo,${fueraDelDso('$1', 'q.order_id', 'q.id', 'clock_timestamp()')} AS por_decidir FROM (${SALDOS_SQL}) q WHERE q.saldo>0)
      SELECT (SELECT coalesce(sum(saldo),0) FROM sd)::numeric(14,2)::text AS saldo,
        (SELECT coalesce(sum(saldo) FILTER (WHERE por_decidir),0) FROM sd)::numeric(14,2)::text AS por_decidir,
        (SELECT coalesce(sum(saldo) FILTER (WHERE NOT por_decidir),0) FROM sd)::numeric(14,2)::text AS saldo_dso,
        coalesce((SELECT sum(importe) FROM m WHERE es_cargo=1),0)::numeric(14,2)::text AS cargos,
        coalesce((SELECT -sum(importe) FROM m WHERE es_cargo=0 AND kind<>'${KIND_SE_COBRA}'),0)::numeric(14,2)::text AS notas,
        coalesce((SELECT sum(importe) FROM m WHERE kind='${KIND_SE_COBRA}'),0)::numeric(14,2)::text AS se_cobra,
        coalesce((SELECT sum(importe) FROM m),0)::numeric(14,2)::text AS neto`, [ctx.lab, w.desde, w.hasta, ctx.tz])).rows[0];
    return {modulo: 'Finanzas', columnas: [col('concepto', 'Componente'), col('valor', 'Valor')], filas: [
      {concepto: 'Saldo por cobrar al corte', valor: `$${x.saldo}`},
      {concepto: 'Órdenes canceladas antes de producción por decidir (fuera del DSO)', valor: `−$${x.por_decidir}`},
      {concepto: 'Saldo del DSO (numerador)', valor: `$${x.saldo_dso}`},
      {concepto: 'Cargos emitidos en el periodo (sin órdenes canceladas antes de producción)', valor: `$${x.cargos}`},
      {concepto: 'Notas de crédito registradas en el periodo (sin órdenes canceladas antes de producción)', valor: `−$${x.notas}`},
      {concepto: `${ETIQUETA_SE_COBRA}: decisiones menos reversiones, menos notas de crédito y más reversos de pago posteriores a la decisión, del periodo`,
        valor: `$${x.se_cobra}`}, {concepto: 'Ingreso cargado del periodo (denominador)', valor: `$${x.neto}`},
      {concepto: 'Días del periodo', valor: String(w.dias)}]};
  },
  'inventario.articulos': async (c, ctx) => ({modulo: 'Inventarios', columnas: [col('sku', 'SKU'), col('material', 'Material'), col('unidad', 'Unidad'), col('existencia', 'Existencia', 'numero')],
    filas: await filas(c, `SELECT sk.code AS sku,sk.display_name AS material,sk.unit AS unidad,coalesce(sum(b.on_hand),0)::text AS existencia FROM skus sk
      LEFT JOIN stock_balances b ON (b.laboratory_id,b.sku_id)=(sk.laboratory_id,sk.id) WHERE sk.laboratory_id=$1 AND sk.active GROUP BY sk.id,sk.code,sk.display_name,sk.unit
      ORDER BY sk.code LIMIT ${TOPE}`, [ctx.lab])}),
  'inventario.lotes': (c, ctx) => lotes(c, ctx, 'todos'),
  'inventario.por_caducar': (c, ctx) => lotes(c, ctx, 'por_caducar', ctx.tablero?.dias_por_caducar),
  'inventario.caducados': (c, ctx) => lotes(c, ctx, 'caducados'),
  'inventario.ot_consumo_pendiente': async (c, ctx) => ({modulo: 'Inventarios', columnas: [col('folio', 'Orden'), col('pendientes', 'Reservas por surtir', 'numero'),
    col('faltantes', 'Faltantes', 'numero'), col('compromiso', 'Compromiso', 'fecha')],
  filas: await filas(c, `SELECT oa.folio,count(*)::int AS pendientes,count(*) FILTER (WHERE sr.status='faltante')::int AS faltantes,(CASE WHEN o.capture_schema='captura-v1' THEN wa.committed_due_date ELSE oa.committed_due_date END)::text AS compromiso
    FROM stock_reservations sr JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(sr.laboratory_id,sr.order_id)
    JOIN orders o ON (o.laboratory_id,o.id)=(sr.laboratory_id,sr.order_id) LEFT JOIN work_admin wa ON (wa.laboratory_id,wa.work_id)=(sr.laboratory_id,sr.work_id)
    WHERE sr.laboratory_id=$1 AND sr.status IN ('reservada','faltante') AND oa.delivered_at IS NULL GROUP BY oa.folio,(CASE WHEN o.capture_schema='captura-v1' THEN wa.committed_due_date ELSE oa.committed_due_date END)
    ORDER BY (CASE WHEN o.capture_schema='captura-v1' THEN wa.committed_due_date ELSE oa.committed_due_date END) NULLS LAST,oa.folio LIMIT ${TOPE}`, [ctx.lab])}),
  'inventario.faltantes': async (c, ctx) => ({modulo: 'Inventarios', columnas: [col('folio', 'Orden'), col('sku', 'SKU'), col('material', 'Material'), col('pendiente', 'Pendiente', 'numero'), col('unidad', 'Unidad')],
    filas: await filas(c, `SELECT oa.folio,sk.code AS sku,sk.display_name AS material,(sr.quantity-sr.fulfilled)::text AS pendiente,sr.unit AS unidad
      FROM stock_reservations sr JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(sr.laboratory_id,sr.order_id) JOIN skus sk ON (sk.laboratory_id,sk.id)=(sr.laboratory_id,sr.sku_id)
      WHERE sr.laboratory_id=$1 AND sr.status='faltante' AND oa.delivered_at IS NULL ORDER BY sk.code,oa.folio LIMIT ${TOPE}`, [ctx.lab])}),
  'logistica.entregas_registradas': async (c, ctx, w) => ({modulo: 'Órdenes', columnas: [col('folio', 'Orden'), col('entregada_at', 'Entregada', 'instante'), col('recibio', 'Recibió'),
    col('origen', 'Registro'), col('unidades', 'UP', 'numero'), col('evidencia', 'Evidencia')],
  filas: await filas(c, `SELECT oa.folio,${isoText('d.delivered_at')} AS entregada_at,d.received_by AS recibio,CASE d.source WHEN 'logistica' THEN 'Logística' ELSE 'Tablero' END AS origen,
      (SELECT count(*) FROM order_delivery_units du WHERE du.laboratory_id=d.laboratory_id AND du.delivery_id=d.id)::int AS unidades,CASE WHEN d.evidence IS NULL THEN 'No' ELSE 'Sí' END AS evidencia
    FROM order_deliveries d JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(d.laboratory_id,d.order_id)
    WHERE d.laboratory_id=$1 AND d.delivered_at>=$2::timestamptz AND d.delivered_at<$3::timestamptz ORDER BY d.delivered_at DESC LIMIT ${TOPE}`, [ctx.lab, w.ini, w.fin])}),
  'logistica.entregas_a_tiempo': async (c, ctx, w) => ({modulo: 'Órdenes', columnas: [col('unidad', 'UP'), col('folio', 'Orden'), col('entregada_at', 'Entregada', 'instante'),
    col('compromiso', 'Compromiso', 'fecha'), col('a_tiempo', 'A tiempo')],
  filas: await filas(c, `SELECT pu.code AS unidad,oa.folio,${isoText('pu.delivered_at')} AS entregada_at,(CASE WHEN o.capture_schema='captura-v1' THEN wa.committed_due_date ELSE oa.committed_due_date END)::text AS compromiso,
      CASE WHEN (pu.delivered_at AT TIME ZONE $4)::date<=(CASE WHEN o.capture_schema='captura-v1' THEN wa.committed_due_date ELSE oa.committed_due_date END) THEN 'Sí' ELSE 'No' END AS a_tiempo
    FROM production_units pu JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(pu.laboratory_id,pu.order_id) JOIN orders o ON (o.laboratory_id,o.id)=(pu.laboratory_id,pu.order_id)
    LEFT JOIN work_admin wa ON (wa.laboratory_id,wa.work_id)=(pu.laboratory_id,pu.work_id)
    WHERE pu.laboratory_id=$1 AND pu.delivered_at>=$2::timestamptz AND pu.delivered_at<$3::timestamptz AND (CASE WHEN o.capture_schema='captura-v1' THEN wa.committed_due_date ELSE oa.committed_due_date END) IS NOT NULL ORDER BY pu.delivered_at DESC LIMIT ${TOPE}`,
  [ctx.lab, w.ini, w.fin, ctx.tz])}),
  // Coberturas y fuentes sin la conciliación completa de Inventarios (solo la necesitan conflictos y brechas; H-09).
  'salud.cobertura_global': async (c, ctx) => {
    const coberturas = await coberturasSalud(c, ctx);
    return {modulo: 'Inteligencia', columnas: [col('titulo', 'Cobertura'), col('afecta', 'Afecta a'), col('num', 'Completos', 'numero'), col('den', 'Total', 'numero'), col('pct', '%', 'pct')],
      filas: coberturas.filter(x => !x.restringida).map(({titulo, afecta, num, den, pct}) => ({titulo, afecta, num, den, pct}))};
  },
  'salud.fuentes_conectadas': async (c, ctx) => {
    const fts = await fuentes(c, ctx);
    return {modulo: 'Inteligencia', columnas: [col('fuente', 'Fuente'), col('estado', 'Estado'), col('ultimo_hecho', 'Último hecho', 'instante')],
      filas: Object.values(fts).map(f => ({fuente: f.label, estado: f.conectada ? (f.restringida ? 'Conectada (sin permiso de lectura)' : 'Conectada') : `Pendiente: ${f.pendiente}`,
        ultimo_hecho: f.restringida ? null : f.ultimo_hecho}))};
  },
  'salud.conflictos': async (c, ctx) => hallazgosComoFilas((await saludDato(c, ctx)).conflictos, 'descripcion'),
  'salud.brechas': async (c, ctx) => hallazgosComoFilas((await saludDato(c, ctx)).brechas, 'detalle'),
  'operacional.pronostico_semana': async (c, ctx) => {
    const p = await pronostico(c, ctx);
    return {modulo: 'Producción', columnas: [col('inicio', 'Semana', 'fecha'), col('fin', 'Hasta', 'fecha'), col('entregadas', 'UP entregadas', 'numero')],
      filas: p.configurado ? p.base : [], nota: p.configurado ? p.formula : p.detalle};
  },
  'operacional.precision_pronostico': async (c, ctx) => {
    const p = await precisionPronostico(c, ctx);
    return {modulo: 'Inteligencia', columnas: [col('inicio', 'Semana', 'fecha'), col('pronostico', 'Pronóstico', 'numero'), col('real', 'Real', 'numero'), col('desvio', 'Desvío', 'numero'),
      col('precision', 'Precisión', 'pct')], filas: p.historial.filter(x => x.cerrada).map(({inicio, pronostico: pr, real, desvio, precision}) => ({inicio, pronostico: pr, real, desvio, precision})),
    nota: p.semanas_cerradas ? null : 'Sin historial: aún no hay semanas cerradas con pronóstico registrado.'};
  },
};
// ── Fase 2: Destajo, Inventarios, Logística y Equipos ───────────────────────────────────────────────────────────
// Lectura de otro módulo para un detalle: sin acceso o sin configuración se responde como lo haría el módulo dueño.
function datosDe(res, modulo) {
  if (res.estado === 'restringido') fail(403, 'NO_AUTORIZADO', `requiere permiso de ${modulo}`);
  if (res.estado === 'configuracion_pendiente') fail(409, 'CONFIGURACION_PENDIENTE', res.detalle ?? `${modulo} sin configuración`);
  if (res.estado !== 'ok') fail(503, 'FUENTE_NO_DISPONIBLE', `${modulo} no respondió`);
  return res.datos;
}
const COLS_DESPACHO = [col('acuse', 'Acuse'), col('envio', 'Envío'), col('destino', 'Destino'), col('ruta', 'Ruta'), col('mensajero', 'Mensajero'), col('estado', 'Estado'),
  col('bultos', 'Bultos', 'numero'), col('entregados', 'Entregados', 'numero'), col('devueltos', 'Devueltos', 'numero'), col('cargado_at', 'Cargado', 'instante')];
const despachos = async (c, ctx, w, modo, extra = [], nota = null) => ({modulo: 'Logística', columnas: [...COLS_DESPACHO, ...extra],
  filas: await despachosDetalle(c, ctx, w, modo), nota});
async function consumoArticulos(c, ctx, w, nota) {
  const d = datosDe(await inventarioReportes(ctx, w), 'Inventarios');
  return {modulo: 'Inventarios', columnas: [col('sku', 'SKU'), col('material', 'Material'), col('unidad', 'Unidad'), col('cantidad', 'Consumo neto', 'numero'),
    col('ordenes', 'Órdenes', 'numero'), col('valor', 'Costo', 'dinero')],
  filas: (d.consumo_por_articulo ?? []).map(x => ({sku: x.code, material: x.name, unidad: x.unit, cantidad: x.net_quantity, ordenes: x.orders, valor: x.valor ?? null})), nota};
}
const EQUIPO_COLS = [col('codigo', 'Equipo'), col('nombre', 'Nombre'), col('tipo', 'Tipo'), col('estado', 'Estado (Equipos)'), col('estacion', 'Estación'), col('sede', 'Sede')];
async function equipos(ctx, filtro) {
  const d = datosDe(await equiposLista(ctx), 'Equipos');
  return {modulo: 'Equipos', columnas: EQUIPO_COLS, filas: d.items.filter(filtro).map(i => ({codigo: i.code, nombre: i.name, tipo: i.type_label, estado: i.status,
    estacion: i.station_label ?? '—', sede: i.site_name ?? '—'}))};
}
Object.assign(HECHOS, {
  'hoy.bultos_transito': async (c, ctx) => ({modulo: 'Logística', columnas: [col('bulto', 'Bulto'), col('envio', 'Envío'), col('destino', 'Destino'), col('ruta', 'Ruta'),
    col('mensajero', 'Mensajero'), col('cargado_at', 'Cargado', 'instante'), col('ventana_fecha', 'Ventana', 'fecha'), col('ventana_horario', 'Horario'), col('acuse', 'Acuse')],
  filas: await bultosEnRutaDetalle(c, ctx)}),
  'productividad.participaciones': async (c, ctx, w, f) => ({modulo: 'Destajo', columnas: [col('participacion', 'Participación'), col('unidad', 'UP'), col('folio', 'Orden'),
    col('estacion', 'Estación'), col('linea', 'Línea'), col('trabajo_at', 'Trabajo', 'instante'), col('responsable', 'Responsable'), col('colaboradores', 'Colaboradores', 'numero'),
    col('complejidad', 'Complejidad'), col('completitud', 'Completitud'), col('minutos', 'Minutos', 'numero'), col('visita', 'Visita', 'numero')],
  filas: (await participacionesDetalle(c, ctx, w, f)).filter(x => x.estado === 'Vigente').map(({estado, ...x}) => ({...x, responsable: x.responsable ?? 'Restringido'})),
  nota: ctx.personas ? null : 'Los nombres de las personas los ve quien tiene «Pagos y costos» (lo asigna el administrador del laboratorio en Configuración).'}),
  'productividad.personas_activas': async (c, ctx, w, f) => {
    if (!ctx.personas) fail(403, 'NO_AUTORIZADO', 'requiere «Pagos y costos»');
    return {modulo: 'Destajo', columnas: [col('codigo', 'Código'), col('nombre', 'Persona'), col('puesto', 'Puesto'), col('participaciones', 'Participaciones', 'numero'),
      col('como_responsable', 'Como responsable', 'numero'), col('como_colaborador', 'Como colaborador', 'numero'), col('ups', 'UP', 'numero'),
      col('pasos_equivalentes', 'Pasos equivalentes', 'numero')],
    filas: (await porPersona(c, ctx, w, f)).personas.map(x => ({codigo: x.codigo, nombre: x.nombre, puesto: x.puesto ?? '—', participaciones: x.participaciones,
      como_responsable: x.como_responsable, como_colaborador: x.como_colaborador, ups: x.ups, pasos_equivalentes: x.pasos_equivalentes}))};
  },
  'productividad.consumo_material': (c, ctx, w) => consumoArticulos(c, ctx, w, 'Reporte de consumo de Inventarios (consumo − devoluciones, valuado con su método); sin filtros de estación o línea.'),
  'inventario.valor': async (c, ctx) => {
    const d = datosDe(await inventarioValor(ctx), 'Inventarios');
    const aptos = ['disponible', 'reservado', 'cuarentena'];
    return {modulo: 'Inventarios', columnas: [col('estado', 'Estado'), col('apto', 'Apto'), col('valor', 'Valor', 'dinero'), col('posiciones', 'Posiciones', 'numero')],
      filas: d.by_state.map(x => ({estado: x.state, apto: aptos.includes(x.state) ? 'Sí' : 'No', valor: x.valor, posiciones: x.posiciones})),
      nota: `Método ${d.method}. El indicador suma los estados aptos (disponible, reservado y cuarentena).`};
  },
  'inventario.rotacion': (c, ctx, w) => consumoArticulos(c, ctx, w, 'Numerador de la rotación: consumo neto del periodo valuado por Inventarios; el denominador es el valor apto al corte.'),
  'inventario.skus_criticos': async (c, ctx) => {
    const d = datosDe(await inventarioReorden(ctx), 'Inventarios');
    return {modulo: 'Inventarios', columnas: [col('sku', 'SKU'), col('material', 'Material'), col('almacen', 'Almacén'), col('estado', 'Estado'), col('libre', 'Libre', 'numero'),
      col('minimo', 'Mínimo', 'numero'), col('pedido', 'En pedido', 'numero'), col('sugerido', 'Sugerido', 'numero'), col('unidad', 'Unidad')],
    filas: d.items.filter(esReordenAlerta).map(x => ({sku: x.sku_code, material: x.sku_name, almacen: x.warehouse_name, estado: x.status, libre: x.l, minimo: x.min,
      pedido: x.on_order, sugerido: x.suggestion, unidad: x.unit}))};
  },
  'inventario.oc_abiertas': async (c, ctx) => {
    const d = datosDe(await inventarioProveedores(ctx), 'Inventarios');
    return {modulo: 'Inventarios', columnas: [col('codigo', 'Proveedor'), col('nombre', 'Nombre'), col('oc_abiertas', 'OC abiertas', 'numero'), col('entrega_dias', 'Entrega (días)', 'numero'),
      col('calificacion', 'Calificación')],
    filas: d.items.filter(x => x.open_orders > 0).map(x => ({codigo: x.code, nombre: x.name, oc_abiertas: x.open_orders, entrega_dias: x.lead_time_days, calificacion: x.rating ?? '—'})),
    nota: 'El detalle de cada orden de compra está en Inventarios (requiere permiso de compras o de costos).'};
  },
  'logistica.despachos': (c, ctx, w) => despachos(c, ctx, w, {}),
  'logistica.acuses_abiertos': (c, ctx, w) => despachos(c, ctx, w, {soloAbiertos: true}),
  'logistica.devoluciones': (c, ctx, w) => despachos(c, ctx, w, {soloDevueltos: true}, [col('devuelto_at', 'Devuelto', 'instante'), col('motivo_devolucion', 'Motivo')],
    'El indicador suma los bultos devueltos de cada despacho.'),
  'logistica.entregas_en_ventana': (c, ctx, w) => despachos(c, ctx, w, {entregados: true}, [col('entregado_at', 'Entregado', 'instante'), col('ventana', 'Ventana')],
    'Despachos entregados en el periodo; «dentro» cuenta para el indicador y «sin_ventana» queda fuera del denominador.'),
  'logistica.entregas_con_acuse': async (c, ctx, w) => ({modulo: 'Órdenes · Logística', columnas: [col('folio', 'Orden'), col('cliente', 'Cliente'),
    col('entregada_at', 'Entregada', 'instante'), col('registro', 'Registro'), col('acuse', 'Acuse'), col('recibio', 'Recibió')], filas: await entregasDetalle(c, ctx, w),
  nota: 'Entregas del periodo; las que tienen acuse de Logística cuentan para el indicador.'}),
  'equipos.disponibilidad': (c, ctx) => equipos(ctx, i => i.status !== 'retirado'),
  'equipos.fuera_de_operacion': (c, ctx) => equipos(ctx, i => ['mantenimiento', 'fallando', 'bloqueado'].includes(i.status)),
  'equipos.fallas_abiertas': async (c, ctx) => {
    const d = datosDe(await equiposAlertas(ctx), 'Equipos');
    return {modulo: 'Equipos', columnas: [col('equipo', 'Equipo'), col('nombre', 'Nombre'), col('tipo', 'Tipo'), col('nivel', 'Nivel'), col('fecha', 'Desde', 'fecha'), col('texto', 'Detalle')],
      filas: d.items.filter(a => a.origin === 'falla').map(a => ({equipo: a.equipment_code, nombre: a.equipment_name, tipo: a.kind, nivel: a.level, fecha: a.date, texto: a.text}))};
  },
  'equipos.mantenimientos_vencidos': async (c, ctx) => {
    const d = datosDe(await equiposPlanes(ctx), 'Equipos');
    return {modulo: 'Equipos', columnas: [col('equipo', 'Equipo'), col('plan', 'Plan'), col('vence', 'Vencía', 'fecha'), col('dias', 'Días de atraso', 'numero')],
      filas: d.items.filter(x => x.calendar_status === 'vencido').map(x => ({equipo: x.equipment_code, plan: x.name, vence: x.next_due_on, dias: x.days_to_due === null ? null : -x.days_to_due}))};
  },
  'equipos.bloqueos_vigentes': async (c, ctx) => {
    const d = datosDe(await equiposBloqueos(ctx), 'Equipos');
    return {modulo: 'Equipos', columnas: [col('codigo', 'Bloqueo'), col('equipo', 'Equipo'), col('estacion', 'Estación'), col('desde', 'Desde', 'instante'), col('motivo', 'Motivo'),
      col('unidades_afectadas', 'UP afectadas', 'numero')],
    filas: d.items.map(b => ({codigo: b.code, equipo: b.equipment_code, estacion: b.station_label, desde: b.starts_at, motivo: b.reason, unidades_afectadas: b.unidades_afectadas}))};
  },
});
async function noConformidades(c, ctx, w, f) {
  return {modulo: 'Calidad', columnas: [col('codigo', 'NC'), col('severidad', 'Severidad'), col('categoria', 'Categoría'), col('unidad', 'UP'), col('folio', 'Orden'), col('estacion', 'Detectada en'),
    col('estado', 'Estado'), col('registrada_at', 'Registrada', 'instante')],
  filas: await filas(c, `SELECT x.code AS codigo,x.severity AS severidad,coalesce(cat.label,x.category_code) AS categoria,pu.code AS unidad,oa.folio,s.label AS estacion,x.status AS estado,
      ${isoText('x.created_at')} AS registrada_at FROM nonconformities x JOIN production_units pu ON (pu.laboratory_id,pu.id)=(x.laboratory_id,x.unit_id)
    JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(x.laboratory_id,x.order_id) JOIN stations s ON (s.laboratory_id,s.id)=(x.laboratory_id,x.station_id)
    JOIN production_lines pl ON (pl.laboratory_id,pl.id)=(pu.laboratory_id,pu.line_id)
    LEFT JOIN tech_catalog_items cat ON (cat.laboratory_id,cat.catalog_key,cat.code)=(x.laboratory_id,'categorias_nc',x.category_code)
    WHERE x.laboratory_id=$1 AND x.created_at>=$2::timestamptz AND x.created_at<$3::timestamptz AND ($4::text IS NULL OR pl.code=$4) AND ($5::text IS NULL OR s.code=$5)
    ORDER BY x.created_at DESC LIMIT ${TOPE}`, [ctx.lab, w.ini, w.fin, f.linea, f.estacion])};
}
function hallazgosComoFilas(lista, campo) {
  return {modulo: 'Inteligencia', columnas: [col('regla', 'Regla'), col('conteo', 'Registros', 'numero'), col('ejemplos', 'Ejemplos')],
    filas: lista.map(x => ({regla: x[campo], conteo: x.conteo, ejemplos: x.ejemplos.join(', ') || '—'}))};
}

export const tieneHechos = id => Boolean(HECHOS[id]);
// Hechos de un indicador. El llamador ya comprobó inteligencia.leer; aquí se aplica la economía y el estado.
export async function hechos(c, ctx, id, w, filtros = {}) {
  const def = KPIS[id];
  if (!def) fail(400, 'DATOS_INVALIDOS', 'indicador desconocido');
  if (!puedeVer(ctx, id)) fail(403, 'NO_AUTORIZADO', def.economico === 'costos' ? 'costos de inventario' : 'información económica');
  const base = {kpi: {id, label: def.label, unidad: def.unidad, fuente: def.fuente}, columnas: [], filas: [], total: 0, truncado: false};
  if (def.pendiente) return {...base, estado: 'pendiente_modulo', nota: `Pendiente de ${MODULOS_PENDIENTES[def.pendiente]}.`};
  const fn = HECHOS[id];
  if (!fn) return {...base, estado: 'sin_detalle', nota: 'Este indicador no tiene detalle de hechos.'};
  const x = await fn(c, ctx, w, {linea: filtros.linea ?? null, estacion: filtros.estacion ?? null});
  return {...base, estado: 'ok', modulo: x.modulo, columnas: x.columnas, filas: x.filas.slice(0, TOPE_FILAS), total: Math.min(x.filas.length, TOPE_FILAS),
    truncado: x.filas.length > TOPE_FILAS, nota: x.nota ?? null};
}
