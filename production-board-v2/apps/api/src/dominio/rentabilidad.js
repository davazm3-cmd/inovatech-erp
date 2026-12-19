import {labScope} from '../comun.js';
import {movimientosIngreso, cuentaEnVentas, ordenesCanceladas, resumenCanceladas, llegoAProduccion, decisionesSeCobra, KIND_SE_COBRA, ETIQUETA_SE_COBRA} from './ingreso-neto.js';

// Rentabilidad DIRECTA por orden y por unidad de producción (Finanzas fase 2). Reutilizable (Inteligencia la usa para
// su margen de contribución): las funciones reciben el cliente de la transacción y banderas explícitas de visibilidad,
// nunca la petición HTTP. Todo el dinero se calcula en numeric de PostgreSQL y sale como texto.
//
// Componentes (nada se prorratea: sin costos indirectos ni repartos inventados):
//  · ingreso de la orden = cargo de la orden (024, kind 'orden', congelado al aprobar) − Σ notas de crédito de ese cargo
//    REGISTRADAS EN EL PERIODO, con el cálculo único de ingreso neto (dominio/ingreso-neto.js, AUD-25): cada orden en el
//    periodo de su cargo y cada nota en el suyo. Una nota de un periodo posterior no reexpresa el periodo de la orden: cuenta
//    en su periodo como ajuste aparte («notas de crédito de órdenes de periodos anteriores»). La orden cancelada antes de
//    producción no está en ningún periodo (R-194): se informa aparte como «canceladas», y su costo, en «costo de órdenes
//    canceladas» (AUD-38; cada costo en la fecha en que se conoce, AUD-57 y AUD-70). La cancelada en producción es una fila con
//    el costo que se conocía al cancelarse (AUD-37, AUD-70): lo que se le registra o se conoce después va como «costo posterior
//    de órdenes canceladas en producción» en el periodo en que se conoce; además se informa aparte como «cancelada en producción»;
//    ingreso de una UP = importe congelado de su trabajo (order_quote_works.total; NULL si el importe se capturó a
//    mano sin desglose). Las notas de crédito son de la orden y no se reparten entre sus UP. AUD-71 y AUD-81: lo que cobranza
//    decide cobrar de una cancelada antes de producción es venta en la fecha de la decisión (y la reversión la resta en la suya),
//    pero no es una fila (la orden no tiene rentabilidad): es un ajuste aparte del periodo, «cancelada · se cobra (decisión de
//    cobranza)», en el ingreso neto y entre las canceladas.
//  · material = Σ cargos de material de la orden (o del trabajo de la UP) de inventory_material_charges (042), valorados con
//    el método vigente de inventario.costeo: consumo directo, consumo desde la custodia de producción al costo de su
//    entrega, pérdidas y bajas de esa custodia. El surtido es una entrega a custodia y la devolución vuelve al almacén al
//    costo de su entrega: ninguno es un cargo. Las mermas de almacén no se cargan a la orden, salvo la de una unidad abierta (un disco)
//    al cerrarse, que se reparte entre los trabajos que la usaron por su fracción atribuida (D13, 278: cargo «merma_repartida»). Completo si hay cargos, todos tienen costo y no queda material en custodia sin resolver; sin cargos =
//    «sin costo» (nunca se supone cero).
//  · mano de obra = Σ líneas de nómina de destajo (payroll_lines.amount) de la corrida que cuenta para cada participación
//    de la orden/UP: la liquidada (pagable en un periodo aprobado o pagado) o, si no, la del periodo más reciente que la
//    calculó. Excluida o anulada = 0. Sin cálculo o con incidencia = pendiente. Estado: final (todas liquidadas),
//    calculada (alguna en un periodo abierto o en revisión: puede cambiar al recalcular), pendiente, sin participaciones.
//    Los ajustes por persona del periodo (bonos, descuentos) no se atribuyen a órdenes.
//  · margen = ingreso − material − mano de obra, SOLO si el material y la mano de obra están completos; margen % =
//    margen ÷ ingreso × 100 (1 decimal). Si falta algo, el margen es null («sin costo») y se dice por qué.

export const TIPOS_MATERIAL = ['consumo', 'consumo_corregido', 'consumo_custodia', 'consumo_custodia_corregido', 'perdida_custodia', 'baja_custodia', 'merma_repartida'];

// Visibilidad por permisos (alcance laboratorio): importes de órdenes con finanzas.leer u ordenes.economia; material con
// inventario.costos y un método de costeo configurado; mano de obra con nomina.leer.
export function visibilidad(auth, metodo) {
  const costos = labScope(auth, 'inventario.costos'), nomina = labScope(auth, 'nomina.leer');
  return {
    ingreso: labScope(auth, 'finanzas.leer') || labScope(auth, 'ordenes.economia'),
    material: costos && Boolean(metodo), metodo: costos ? metodo ?? null : null,
    material_motivo: !costos ? 'sin_permiso' : !metodo ? 'sin_metodo' : null,
    mano_obra: nomina, mano_obra_motivo: nomina ? null : 'sin_permiso',
  };
}

// La entrega en custodia `k` (alias de inventory_delivery_custody) tenía material abierto (asignado, por resolver, en devolución
// o no apto sin baja) en el instante `t` (expresión; incluido). Se reconstruye con su bitácora (inventory_custody_entries, solo de
// alta): lo entregado menos lo que salió de la custodia hasta `t` (consumido, perdido, devuelto o dado de baja) más lo que volvió
// a ella por una corrección de consumo. Los demás registros mueven material dentro de lo abierto. Con `t` posterior a todo da la
// custodia vigente (assigned+pending+in_return+rejected>0).
const abiertaAl = (k, t) => `(${k}.created_at<=${t} AND ${k}.delivered-coalesce((SELECT coalesce(sum(e.quantity) FILTER (WHERE e.kind IN ('consumido','perdido',
    'devolucion_recibida','baja','devuelto_up')),0)-coalesce(sum(e.quantity) FILTER (WHERE e.kind='consumo_corregido'),0) FROM inventory_custody_entries e
    WHERE e.laboratory_id=${k}.laboratory_id AND e.delivery_movement_id=${k}.delivery_movement_id AND e.created_at<=${t}),0)>0)`;

// Material: `col` es la columna de stock_movements que agrupa (order_id o work_id); `filtro` un SELECT de esas claves. `donde`
// (opcional): condición extra sobre cada cargo de material (`ch`) y sobre cada entrega en custodia (`k`), como la ventana del
// costo de canceladas (AUD-57). `donde.abiertaAl` (opcional): instante de cada entrega `k` (expresión; NULL = hoy) al que se evalúa
// si tenía material en custodia, como el de la cancelación de una cancelada en producción que es fila (AUD-70).
const materialCte = (col, filtro, metodo, donde = {}) => `mov AS (SELECT ch.${col} AS k,ch.quantity,ch.unit_cost FROM inventory_material_charges($1,${metodo}::text) ch${donde.join ? ` JOIN ${donde.join === 'u' ? 'u' : 'b'} material_order ON material_order.k=ch.order_id` : ''}
    WHERE ch.${col} IN (${filtro})${donde.mov ? ` AND ${donde.mov}` : ''}),
  custodia AS (SELECT k.${col} AS k,count(*)::int AS n FROM inventory_delivery_custody k${donde.join ? ` JOIN ${donde.join === 'u' ? 'u' : 'b'} material_order ON material_order.k=k.order_id` : ''} WHERE k.laboratory_id=$1
    AND ${donde.abiertaAl ? `CASE WHEN ${donde.abiertaAl} IS NULL THEN k.assigned+k.pending+k.in_return+k.rejected>0 ELSE ${abiertaAl('k', donde.abiertaAl)} END`
    : 'k.assigned+k.pending+k.in_return+k.rejected>0'} AND k.${col} IN (${filtro})${donde.custodia ? ` AND ${donde.custodia}` : ''} GROUP BY k.${col}),
  mat AS (SELECT coalesce(m.k,cu.k) AS k,count(m.k)::int AS movimientos,count(m.k) FILTER (WHERE m.unit_cost IS NULL)::int AS sin_costo,
      round(sum(m.quantity*m.unit_cost),2) AS material,coalesce(max(cu.n),0)::int AS en_custodia
    FROM mov m FULL JOIN custodia cu ON cu.k=m.k GROUP BY coalesce(m.k,cu.k))`;
const sinMaterial = metodo => `mat AS (SELECT NULL::uuid AS k,0 AS movimientos,0 AS sin_costo,NULL::numeric AS material,0 AS en_custodia WHERE ${metodo}::text IS NULL AND false)`;

// Participaciones con la corrida que cuenta y su monto (ver arriba). `col`: order_id o unit_id de la participación. `donde`
// (opcional): condición extra sobre cada participación (`p`), como la ventana del costo de canceladas (AUD-57).
const participacionesCte = (col, filtro, donde = null) => `part AS (SELECT p.id,p.${col} AS k,p.unit_id,p.station_id,p.work_at,p.code,v.voided
    FROM piecework_participations p JOIN piecework_participation_versions v ON (v.laboratory_id,v.participation_id,v.revision)=(p.laboratory_id,p.id,p.revision)
    WHERE p.laboratory_id=$1 AND p.${col} IN (${filtro})${donde ? ` AND ${donde}` : ''}),
  corrida AS (SELECT DISTINCT ON (i.participation_id) i.participation_id,i.period_id,i.run,i.outcome,per.status AS period_status,per.code AS period_code
    FROM payroll_run_items i JOIN payroll_periods per ON (per.laboratory_id,per.id,per.current_run)=(i.laboratory_id,i.period_id,i.run)
    WHERE i.laboratory_id=$1 AND i.participation_id IN (SELECT id FROM part) AND per.status<>'cancelado'
    ORDER BY i.participation_id,(i.outcome='pagable' AND per.status IN ('aprobado','pagado')) DESC,per.starts_on DESC,per.id),
  pmo AS (SELECT p.*,cr.period_code,cr.period_status,cr.outcome,
      CASE WHEN cr.outcome='pagable' THEN (SELECT coalesce(sum(l.amount),0.00) FROM payroll_lines l WHERE l.laboratory_id=$1 AND l.period_id=cr.period_id AND l.run=cr.run
          AND l.participation_id=p.id)
        WHEN cr.outcome='excluida' OR (cr.participation_id IS NULL AND p.voided) THEN 0 END AS monto,
      CASE WHEN cr.outcome='pagable' AND cr.period_status IN ('aprobado','pagado') THEN 'final' WHEN cr.outcome='pagable' THEN 'calculada'
        WHEN cr.outcome='excluida' OR (cr.participation_id IS NULL AND p.voided) THEN 'excluida' WHEN cr.outcome='incidencia' THEN 'incidencia'
        ELSE 'sin_calculo' END AS estado
    FROM part p LEFT JOIN corrida cr ON cr.participation_id=p.id)`;
const manoObraCte = (col, filtro, donde = null) => `${participacionesCte(col, filtro, donde)},
  mo AS (SELECT k,count(*)::int AS participaciones,count(*) FILTER (WHERE estado IN ('incidencia','sin_calculo'))::int AS pendientes,
    count(*) FILTER (WHERE estado='calculada')::int AS calculadas,round(sum(monto),2) AS mano_obra FROM pmo GROUP BY k)`;
const sinManoObra = `mo AS (SELECT NULL::uuid AS k,0 AS participaciones,0 AS pendientes,0 AS calculadas,NULL::numeric AS mano_obra WHERE false)`;

// AUD-70 (David, 2026-10-07): destajo CONOCIDO de una participación en un instante. `pares` es un SELECT con pid (la
// participación), t (el instante, incluido), registrada (si ya estaba registrada en t) y las columnas que se quieran pasar. Es la
// regla de la columna Mano de obra (la corrida que cuenta, AUD-58) con lo que se sabía en t: solo las corridas calculadas hasta t
// (la vigente de cada periodo en t es la última calculada), sin los periodos cancelados hasta t, con «liquidada» si su periodo ya
// estaba aprobado en t, y la versión de la participación vigente en t (anulada). Columnas nuevas: monto (NULL = sin registrar,
// sin cálculo o con incidencia; 0 = excluida o anulada) y estado. En un t posterior a todo, es la columna Mano de obra.
const destajoAl = pares => `SELECT q.*,
    CASE WHEN NOT q.registrada THEN NULL WHEN sel.outcome='pagable' THEN (SELECT coalesce(sum(l.amount),0.00) FROM payroll_lines l WHERE l.laboratory_id=$1
        AND l.period_id=sel.period_id AND l.run=sel.run AND l.participation_id=q.pid)
      WHEN sel.outcome='excluida' OR (sel.outcome IS NULL AND an.voided) THEN 0 END AS monto,
    CASE WHEN NOT q.registrada THEN 'no_registrada' WHEN sel.outcome='pagable' AND sel.liquidada THEN 'final' WHEN sel.outcome='pagable' THEN 'calculada'
      WHEN sel.outcome='excluida' OR (sel.outcome IS NULL AND an.voided) THEN 'excluida' WHEN sel.outcome='incidencia' THEN 'incidencia' ELSE 'sin_calculo' END AS estado
  FROM (${pares}) q
  LEFT JOIN LATERAL (SELECT i.period_id,i.run,i.outcome,coalesce(i.outcome='pagable' AND per.approved_at<=q.t,false) AS liquidada
    FROM payroll_run_items i JOIN payroll_periods per ON (per.laboratory_id,per.id)=(i.laboratory_id,i.period_id)
    WHERE i.laboratory_id=$1 AND i.participation_id=q.pid AND (per.cancelled_at IS NULL OR per.cancelled_at>q.t)
      AND i.run=(SELECT max(r.run) FROM payroll_runs r WHERE r.laboratory_id=$1 AND r.period_id=i.period_id AND r.calculated_at<=q.t)
    ORDER BY coalesce(i.outcome='pagable' AND per.approved_at<=q.t,false) DESC,per.starts_on DESC,per.id LIMIT 1) sel ON true
  LEFT JOIN LATERAL (SELECT v.voided FROM piecework_participation_versions v WHERE v.laboratory_id=$1 AND v.participation_id=q.pid AND v.created_at<=q.t
    ORDER BY v.revision DESC LIMIT 1) an ON true`;

// Instantes de una ventana de fechas del laboratorio (`desde`, `hasta` y `tz`, marcadores): justo antes de su inicio y su último
// instante. Un hecho cae en la ventana si ini < instante <= fin, lo mismo que su fecha del laboratorio entre desde y hasta.
const iniVentana = (desde, tz) => `((${desde}::date::timestamp AT TIME ZONE ${tz})-interval '1 microsecond')`;
const finVentana = (hasta, tz) => `(((${hasta}::date+1)::timestamp AT TIME ZONE ${tz})-interval '1 microsecond')`;

// AUD-57 y AUD-70: destajo de las órdenes canceladas `u` (CTE con k y cancelled_at) que cuenta en la ventana (ini, fin]: cada
// participación por lo que se conoce de ella, en la fecha en que se conoce. Lo conocido hasta la cancelación cuenta en la fecha de
// la cancelación; después, cada cambio de lo conocido (el cálculo de la nómina, un recálculo con otro monto, una anulación) cuenta
// en la ventana en que ocurre: lo conocido al cierre menos lo conocido al inicio. Así un periodo ya informado no cambia.
//  · filas = false (canceladas que no son filas: el costo de órdenes canceladas): todo cuenta así;
//  · filas = true (canceladas en producción con cargo, filas de la rentabilidad): lo conocido al cancelarse ya está en su fila (base);
//    aquí va solo lo que se conoce después, el costo posterior.
// Por participación: listada (cuenta en la ventana: es nueva en ella o cambió su monto), pendiente (nueva en la ventana y sin
// cálculo o con incidencia al cierre) y delta (NULL si no hay monto conocido). Agregado por orden en `mo`.
const destajoVentanaCte = ({ini, fin, filas}) => `dp AS (SELECT p.id AS pid,p.order_id AS k,p.created_at AS creada,u.cancelled_at AS c
      FROM piecework_participations p JOIN u ON u.k=p.order_id WHERE p.laboratory_id=$1 AND p.created_at<=${fin}),
  dk AS (${destajoAl(`SELECT pid,'fin' AS rol,${fin} AS t,true AS registrada FROM dp
      UNION ALL SELECT pid,'ini',${ini},creada<=${ini} FROM dp WHERE c<=${ini}${filas ? `
      UNION ALL SELECT pid,'base',c,creada<=c FROM dp WHERE c>${ini}` : ''}`)}),
  dv AS (SELECT dp.k,f.monto AS mf,f.estado AS ef,${filas ? `CASE WHEN dp.c<=${ini} THEN i.monto ELSE b.monto END` : `i.monto`} AS ms,
      ${filas ? `dp.creada>dp.c AND dp.creada>${ini}` : `greatest(dp.c,dp.creada)>${ini}`} AS nueva
    FROM dp JOIN dk f ON f.pid=dp.pid AND f.rol='fin' LEFT JOIN dk i ON i.pid=dp.pid AND i.rol='ini' LEFT JOIN dk b ON b.pid=dp.pid AND b.rol='base'),
  mo AS (SELECT k,count(*) FILTER (WHERE nueva OR mf IS DISTINCT FROM ms)::int AS participaciones,
      count(*) FILTER (WHERE nueva AND ef IN ('incidencia','sin_calculo'))::int AS pendientes,0 AS calculadas,
      round(sum(CASE WHEN mf IS NULL AND ms IS NULL THEN NULL ELSE coalesce(mf,0)-coalesce(ms,0) END),2) AS mano_obra
    FROM dv GROUP BY k)`;

// AUD-70: mano de obra de las filas de la rentabilidad (`b`, con cancelled_at). La de una orden vigente es la columna Mano de obra
// de siempre; la de una cancelada en producción con cargo (fila, AUD-37) es la que se conocía al cancelarse: lo que se le registra
// o se conoce después (un destajo calculado después) va como «costo posterior» en el periodo en que se conoce, no en su fila.
const manoObraFilas = `${participacionesCte('order_id', 'SELECT k FROM b WHERE b.cancelled_at IS NULL')},
  pcf AS (SELECT p.id AS pid,p.order_id AS k,b.cancelled_at AS t,true AS registrada FROM piecework_participations p JOIN b ON b.k=p.order_id
    WHERE p.laboratory_id=$1 AND b.cancelled_at IS NOT NULL AND p.created_at<=b.cancelled_at),
  mcf AS (${destajoAl('SELECT * FROM pcf')}),
  mo AS (SELECT k,count(*)::int AS participaciones,count(*) FILTER (WHERE estado IN ('incidencia','sin_calculo'))::int AS pendientes,
    count(*) FILTER (WHERE estado='calculada')::int AS calculadas,round(sum(monto),2) AS mano_obra
    FROM (SELECT k,estado,monto FROM pmo UNION ALL SELECT k,estado,monto FROM mcf) z GROUP BY k)`;

// Columnas derivadas comunes sobre `f` (con ingreso, movimientos, sin_costo, material, participaciones, pendientes,
// calculadas, mano_obra) → `r`.
const derivadas = (material, manoObra) => `r AS (SELECT f.*,
    (${material ? 'true' : 'false'} AND f.movimientos>0 AND f.sin_costo=0 AND f.en_custodia=0) AS material_completo,
    (${manoObra ? 'true' : 'false'} AND f.participaciones>0 AND f.pendientes=0) AS mano_obra_completa,
    CASE WHEN NOT ${manoObra ? 'true' : 'false'} THEN 'sin_permiso' WHEN f.participaciones=0 THEN 'sin_participaciones' WHEN f.pendientes>0 THEN 'pendiente'
      WHEN f.calculadas>0 THEN 'calculada' ELSE 'final' END AS mano_obra_estado
  FROM f),
  x AS (SELECT r.*,CASE WHEN r.ingreso IS NOT NULL AND r.material_completo AND r.mano_obra_completa THEN r.ingreso-r.material-r.mano_obra END AS margen FROM r)`;
const proyeccion = `x.ingreso::text AS ingreso,x.material::text AS material,x.movimientos,x.sin_costo AS movimientos_sin_costo,x.material_completo,
  x.en_custodia AS material_en_custodia,
  x.mano_obra::text AS mano_obra,x.participaciones,x.pendientes AS participaciones_pendientes,x.mano_obra_estado,x.mano_obra_completa,x.margen::text AS margen,
  CASE WHEN x.margen IS NOT NULL AND x.ingreso>0 THEN round(x.margen*100/x.ingreso,1)::text END AS margen_pct`;
const totales = `count(*)::int AS ordenes,coalesce(sum(x.ingreso),0.00)::text AS ingreso,sum(x.material)::text AS material_registrado,
  sum(x.mano_obra)::text AS mano_obra_registrada,count(*) FILTER (WHERE x.margen IS NOT NULL)::int AS con_margen,
  coalesce(sum(x.ingreso) FILTER (WHERE x.margen IS NOT NULL),0)::text AS ingreso_con_margen,
  coalesce(sum(x.material) FILTER (WHERE x.margen IS NOT NULL),0)::text AS material_con_margen,
  coalesce(sum(x.mano_obra) FILTER (WHERE x.margen IS NOT NULL),0)::text AS mano_obra_con_margen,
  sum(x.margen)::text AS margen,
  CASE WHEN sum(x.ingreso) FILTER (WHERE x.margen IS NOT NULL)>0 THEN round(sum(x.margen)*100/sum(x.ingreso) FILTER (WHERE x.margen IS NOT NULL),1)::text END AS margen_pct,
  count(*) FILTER (WHERE x.movimientos=0)::int AS sin_consumos,count(*) FILTER (WHERE x.sin_costo>0 OR x.en_custodia>0)::int AS material_incompleto,
  count(*) FILTER (WHERE x.en_custodia>0)::int AS material_en_custodia,
  count(*) FILTER (WHERE x.mano_obra_estado IN ('pendiente','sin_participaciones'))::int AS mano_obra_pendiente`;

// Órdenes cuyo cargo se emitió entre `desde` y `hasta` (fechas del laboratorio, inclusive), con las notas de crédito de su
// cargo registradas en esa misma ventana: los movimientos de ingreso de dominio/ingreso-neto.js (sin las canceladas antes de
// producción, AUD-25; con las canceladas en producción, AUD-37). $1 lab, $2 desde, $3 hasta, $4 órdenes (uuid[] o NULL),
// $5 método, $6 búsqueda (patrón ILIKE o NULL), $7 zona del laboratorio.
// AUD-70 (David, 2026-10-07): la fila de una cancelada en producción lleva el costo que se conocía al cancelarse: el material
// registrado hasta la cancelación, lo entregado que seguía en custodia en ese instante y el destajo conocido entonces. Lo que se le
// registra o se conoce después no cambia su fila (ya informada en el periodo de su cargo): cuenta como «costo posterior de órdenes
// canceladas en producción» en el periodo en que se conoce (costoPosteriorCanceladas). Las demás filas no cambian.
function cteOrdenes({material, manoObra}) {
  return `WITH mv AS (${movimientosIngreso({lab: '$1', tz: '$7', desde: '$2', hasta: '$3'})}),
  nc AS (SELECT charge_id,-sum(importe) AS notas FROM mv WHERE es_cargo=0 AND kind<>'${KIND_SE_COBRA}' GROUP BY charge_id),
  b AS (SELECT ch.order_id AS k,ch.id AS charge_id,ch.folio AS charge_folio,ch.issued_on,ch.amount AS cargo,ch.customer_id,coalesce(nc.notas,0.00) AS notas,
      oa.folio,cu.display_name AS customer_name,oa.delivered_at,oa.cancelled_at
    FROM charges ch JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(ch.laboratory_id,ch.order_id)
    JOIN customers cu ON (cu.laboratory_id,cu.id)=(ch.laboratory_id,ch.customer_id) LEFT JOIN nc ON nc.charge_id=ch.id
    WHERE ch.laboratory_id=$1 AND ch.kind='orden' AND ch.issued_on BETWEEN $2::date AND $3::date
      AND ${cuentaEnVentas('$1', 'ch.order_id')} AND ($4::uuid[] IS NULL OR ch.order_id=ANY($4::uuid[]))
      AND ($6::text IS NULL OR concat_ws(' ',oa.folio,ch.folio,cu.display_name) ILIKE $6)),
  ${material ? materialCte('order_id', 'SELECT k FROM b', '$5', {join: true, mov: '(material_order.cancelled_at IS NULL OR ch.at<=material_order.cancelled_at)',
    abiertaAl: 'material_order.cancelled_at'}) : sinMaterial('$5')},
  ${manoObra ? manoObraFilas : sinManoObra},
  f AS (SELECT b.*,b.cargo-b.notas AS ingreso,coalesce(mat.movimientos,0) AS movimientos,coalesce(mat.sin_costo,0) AS sin_costo,mat.material,
      coalesce(mat.en_custodia,0) AS en_custodia,
      coalesce(mo.participaciones,0) AS participaciones,coalesce(mo.pendientes,0) AS pendientes,coalesce(mo.calculadas,0) AS calculadas,mo.mano_obra
    FROM b LEFT JOIN mat ON mat.k=b.k LEFT JOIN mo ON mo.k=b.k),
  ${derivadas(material, manoObra)}`;
}

// Rentabilidad por orden en un periodo: {items (máx. `limite`), truncado, totales}. `vis` = visibilidad(...) o banderas
// equivalentes {material, metodo, mano_obra}; `tz` = zona del laboratorio (fecha de las notas de crédito). `cancelada_el`: la
// fecha de cancelación de una orden cancelada en producción, que cuenta como venta (AUD-37); null en las demás.
export async function rentabilidadOrdenes(c, {lab, tz, desde, hasta, orderIds = null, busqueda = null, vis, limite = 500, orden = 'fecha'}) {
  const cte = cteOrdenes({material: vis.material, manoObra: vis.mano_obra});
  const args = [lab, desde, hasta, orderIds, vis.material ? vis.metodo : null, busqueda, tz];
  const ord = {margen: 'x.margen ASC NULLS LAST,x.issued_on DESC,x.folio', fecha: 'x.issued_on DESC,x.folio', ingreso: 'x.ingreso DESC,x.folio'}[orden] ?? 'x.issued_on DESC';
  // x se calcula una sola vez para la página y sus totales, en el mismo snapshot.
  const compartido = cte.replace('x AS (SELECT', 'x AS MATERIALIZED (SELECT');
  const result = (await c.query(`${compartido},
    pagina AS (SELECT row_number() OVER (ORDER BY ${ord},x.k) AS __position,x.k AS order_id,x.folio,x.customer_id,x.customer_name,x.charge_id,x.charge_folio,x.issued_on::text AS issued_on,
      x.cargo::text AS cargo,x.notas::text AS notas_credito,${proyeccion},x.delivered_at IS NOT NULL AS entregada,
      (x.cancelled_at AT TIME ZONE $7)::date::text AS cancelada_el
      FROM x ORDER BY ${ord},x.k LIMIT ${Number(limite) + 1}),
    resumen AS (SELECT ${totales} FROM x)
    SELECT coalesce((SELECT jsonb_agg(to_jsonb(p)-'__position' ORDER BY p.__position) FROM pagina p),'[]'::jsonb) AS filas,(SELECT to_jsonb(t) FROM resumen t) AS totales`, args)).rows[0];
  return {items: result.filas.slice(0, limite).map(conMotivos(vis)), truncado: result.filas.length > limite, totales: result.totales};
}

// Totales del periodo (para indicadores): mismo cálculo, sin filas.
export async function costoDirectoPeriodo(c, {lab, tz, desde, hasta, vis}) {
  const cte = cteOrdenes({material: vis.material, manoObra: vis.mano_obra});
  return (await c.query(`${cte} SELECT ${totales} FROM x`, [lab, desde, hasta, null, vis.material ? vis.metodo : null, null, tz])).rows[0];
}

// El resto del ingreso neto del periodo, aparte de las órdenes del periodo (AUD-25), con la misma búsqueda que las filas:
//  · notas de crédito registradas en el periodo sobre órdenes cuyo cargo es de otro periodo (siempre anterior: una nota no
//    precede a su cargo), que restan aquí y no reexpresan el periodo de la orden;
//  · notas de cargo (cargos sin orden) emitidas en el periodo y las notas de crédito del periodo sobre notas de cargo;
//  · AUD-71 y AUD-81: «cancelada · se cobra (decisión de cobranza)»: lo que cobranza decidió cobrar en el periodo de órdenes
//    canceladas antes de producción, menos lo que se revirtió en el periodo (`se_cobra`: importe, decisiones y reversiones). AUD-83: con la
//    decisión vigente, también las notas de crédito y los reversos de pago posteriores; cada uno se cuenta por su subtipo, no por signo.
// Órdenes del periodo + esos ajustes = ingreso neto del periodo: el mismo «ingreso cargado» de Inteligencia y el «facturado»
// de Dentistas para la misma ventana. $1 lab, $2 desde, $3 hasta, $4 búsqueda, $5 zona.
export async function ajustesIngreso(c, {lab, tz, desde, hasta, busqueda = null}) {
  const r = (await c.query(`WITH mv AS (${movimientosIngreso({lab: '$1', tz: '$5', desde: '$2', hasta: '$3'})}),
    f AS (SELECT mv.* FROM mv JOIN charges ch ON (ch.laboratory_id,ch.id)=($1,mv.charge_id) JOIN customers cu ON (cu.laboratory_id,cu.id)=(ch.laboratory_id,ch.customer_id)
      LEFT JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(ch.laboratory_id,ch.order_id)
      WHERE $4::text IS NULL OR concat_ws(' ',oa.folio,ch.folio,cu.display_name) ILIKE $4)
    SELECT coalesce(sum(importe) FILTER (WHERE kind='orden' AND es_cargo=0 AND emitido NOT BETWEEN $2::date AND $3::date),0)::numeric(14,2)::text AS anteriores,
      count(*) FILTER (WHERE kind='orden' AND es_cargo=0 AND emitido NOT BETWEEN $2::date AND $3::date)::int AS anteriores_notas,
      coalesce(sum(importe) FILTER (WHERE kind='nota_cargo'),0)::numeric(14,2)::text AS notas_cargo,
      count(*) FILTER (WHERE kind='nota_cargo' AND es_cargo=1)::int AS notas_cargo_cargos,count(*) FILTER (WHERE kind='nota_cargo' AND es_cargo=0)::int AS notas_cargo_notas,
      coalesce(sum(importe) FILTER (WHERE kind='${KIND_SE_COBRA}'),0)::numeric(14,2)::text AS se_cobra,
      count(*) FILTER (WHERE subtipo='decision')::int AS se_cobra_decisiones,count(*) FILTER (WHERE subtipo='reversion')::int AS se_cobra_reversiones,
      count(*) FILTER (WHERE subtipo='nota_credito')::int AS se_cobra_notas,count(*) FILTER (WHERE subtipo='reverso_pago')::int AS se_cobra_reversos,
      coalesce(sum(importe),0)::numeric(14,2)::text AS ingreso_neto FROM f`, [lab, desde, hasta, busqueda, tz])).rows[0];
  return {notas_ordenes_anteriores: {importe: r.anteriores, notas: r.anteriores_notas},
    notas_cargo: {importe: r.notas_cargo, cargos: r.notas_cargo_cargos, notas: r.notas_cargo_notas},
    se_cobra: {etiqueta: ETIQUETA_SE_COBRA, importe: r.se_cobra, decisiones: r.se_cobra_decisiones, reversiones: r.se_cobra_reversiones,
      notas_credito: r.se_cobra_notas, reversos_pago: r.se_cobra_reversos}, ingreso_neto: r.ingreso_neto};
}

// Órdenes canceladas en el periodo (fecha de su cancelación) con la misma búsqueda, en dos grupos que se muestran aparte:
//  · canceladas: las canceladas antes de producción, que no cuentan en ningún periodo (R-194);
//  · en_produccion: las canceladas en producción, que cuentan como venta por lo que Finanzas no acredite: su cargo es una fila
//    del periodo de su emisión y cada nota resta en el suyo (AUD-37). `neto` = cargo − notas de crédito a la fecha.
// Cada grupo: {ordenes, importe, notas_credito[, neto], items (máx. `limite`), truncado}. Además, AUD-71 y AUD-81:
//  · se_cobra: las decisiones «se cobra» y sus reversiones registradas en el periodo (fecha de cada registro, no la de la
//    cancelación): {etiqueta, ordenes, decisiones, reversiones, importe (lo que suman a la venta del periodo), items (tipo
//    'decision' | 'reversion', importe con signo, fecha y motivo), truncado}. Su importe ya está en el ingreso neto (ajuste aparte).
export async function canceladasDelPeriodo(c, {lab, tz, desde, hasta, busqueda = null, limite = 50}) {
  const donde = "($5::text IS NULL OR concat_ws(' ',k.orden_folio,k.cargo_folio,k.cliente) ILIKE $5)";
  const r = await resumenCanceladas(c, {lab, tz, desde, hasta, donde, args: [busqueda]});
  const filas = (await c.query(`SELECT q.* FROM (SELECT k.order_id,k.orden_folio AS folio,k.cliente AS customer_name,k.cargo_folio AS charge_folio,
      k.importe::text AS importe,k.notas::numeric(14,2)::text AS notas_credito,(k.importe-k.notas)::numeric(14,2)::text AS neto,k.fecha::text AS cancelada_el,
      k.en_produccion,row_number() OVER (PARTITION BY k.en_produccion ORDER BY k.cancelled_at DESC,k.orden_folio)::int AS n
    FROM (${ordenesCanceladas({lab: '$1', tz: '$2', desde: '$3', hasta: '$4'})}) k WHERE ${donde}) q WHERE q.n<=${Number(limite) + 1} ORDER BY q.n`,
  [lab, tz, desde, hasta, busqueda])).rows;
  const grupo = enProduccion => {
    const items = filas.filter(f => f.en_produccion === enProduccion).map(({en_produccion, n, neto, ...f}) => (enProduccion ? {...f, neto} : f));
    return {items: items.slice(0, limite), truncado: items.length > limite};
  };
  const sc = (await c.query(`SELECT k.order_id,k.orden_folio AS folio,k.cliente AS customer_name,k.cargo_folio AS charge_folio,k.decision_id,k.tipo,
      k.importe::numeric(14,2)::text AS importe,k.fecha::text AS fecha,k.motivo
    FROM (${decisionesSeCobra({lab: '$1', tz: '$2', desde: '$3', hasta: '$4'})}) k WHERE ${donde} ORDER BY k.at DESC,k.orden_folio LIMIT ${Number(limite) + 1}`,
  [lab, tz, desde, hasta, busqueda])).rows;
  return {canceladas: {...r.canceladas, ...grupo(false)}, en_produccion: {...r.en_produccion, ...grupo(true)},
    se_cobra: {...r.se_cobra, items: sc.slice(0, limite), truncado: sc.length > limite}};
}

// AUD-38 (David, 2026-10-07): «costo de órdenes canceladas», aparte y con la misma búsqueda que las filas. Son las órdenes
// canceladas que no son filas de la rentabilidad: las canceladas antes de producción, que salen de ventas (R-194), y las que no
// tienen cargo de orden (aprobadas sin cargo con importe manual 0, AUD-27). La cancelada en producción con cargo cuenta como
// venta y lleva su costo en su fila, en el periodo de su cargo (AUD-37). Así ningún costo de una orden cancelada desaparece.
// Costo = material cargado a la orden (consumido, perdido o dado de baja, valorado con el método vigente: la columna Material de
// las filas) + mano de obra de destajo (la corrida que cuenta: la columna Mano de obra, que AUD-58 confirma).
// AUD-57 (David, 2026-10-07): cada costo cuenta en la fecha en que se registra (zona del laboratorio), como las notas de crédito
// (AUD-25): el cargo de material en la de su registro (consumo, corrección, pérdida o baja: inventory_material_charges.at). Lo
// registrado antes de la cancelación cuenta en la fecha de la cancelación, porque hasta entonces no era costo de una cancelada:
// fecha efectiva = la mayor de las dos. Así un periodo ya informado no cambia: lo registrado después va al periodo de su registro y
// la cancelación no lleva costos a un periodo anterior. AUD-70 (David, 2026-10-07): regla única, cada costo cuenta en la fecha en
// que se CONOCE; el destajo, cuando se conoce su monto (el cálculo de la nómina, o un recálculo que lo cambia), no cuando se
// registra la participación (destajoVentanaCte). Una participación sin cálculo se informa pendiente en el periodo en que entra.
// Una orden cancelada en un periodo anterior entra a la ventana con lo que se le registró en ella (`cancelada_antes_del_periodo`;
// sus importes, en `canceladas_antes_del_periodo`). Lo entregado que sigue en custodia aún no es costo: se dice, en el periodo de
// la cancelación, cuántas órdenes lo tienen (estado vigente); al resolverlo, su costo cuenta en el periodo en que se registre.
// Entran las órdenes con algún costo visible en la ventana (cargos de material o participaciones de destajo) y las canceladas en
// ella con material en custodia. Misma visibilidad que las filas (DEC-5): material con costos de inventario y método de costeo;
// mano de obra con nómina; sin ninguno, nada se calcula. `total` = material + mano de obra, solo si se ven los dos. $1 lab,
// $2 desde, $3 hasta, $4 método, $5 búsqueda (patrón ILIKE o NULL), $6 zona del laboratorio.
export const costoCanceladas = (c, opciones) => costoDeCanceladas(c, {...opciones, filas: false});

// AUD-70 (David, 2026-10-07): «costo posterior de órdenes canceladas en producción», aparte y con la misma búsqueda que las filas.
// La cancelada en producción con cargo es una fila del periodo de su cargo con el costo que se conocía al cancelarse (cteOrdenes);
// lo que se le registra después (p. ej., lo entregado que se pierde al mes siguiente) y lo que se conoce después (el destajo que se
// calcula o se recalcula después) cuenta aquí, en la fecha en que se conoce, como línea aparte de ese periodo: su fila, ya
// informada, no cambia. Misma forma que costoCanceladas; cada orden dice la fecha de su cargo (`cargo_emitido`), la de su fila.
export const costoPosteriorCanceladas = (c, opciones) => costoDeCanceladas(c, {...opciones, filas: true});

async function costoDeCanceladas(c, {lab, tz, desde, hasta, busqueda = null, vis, limite = 50, filas}) {
  const material = vis.material, manoObra = vis.mano_obra;
  if (!material && !manoObra) return {visible: false, material_motivo: vis.material_motivo, mano_obra_motivo: vis.mano_obra_motivo};
  // Material que cuenta en la ventana: el de una cancelada que no es fila, en su fecha efectiva (la mayor entre su registro y la
  // cancelación, AUD-57); el de una fila, solo lo registrado después de la cancelación, en la fecha de su registro (AUD-70).
  const movVentana = filas ? `ch.at>material_order.cancelled_at AND (ch.at AT TIME ZONE $6)::date BETWEEN $2::date AND $3::date`
    : `greatest(material_order.cancelada_el,(ch.at AT TIME ZONE $6)::date) BETWEEN $2::date AND $3::date`;
  // u: las canceladas de la línea (no filas; o filas: en producción con cargo), canceladas hasta el fin de la ventana (lo que se les
  // registre o se conozca después de su cancelación puede caer en esta ventana).
  const cte = `WITH u AS (SELECT oa.order_id AS k,oa.folio,cu.display_name AS customer_name,ch.folio AS charge_folio,ch.issued_on AS cargo_emitido,oa.cancelled_at,
        (oa.cancelled_at AT TIME ZONE $6)::date AS cancelada_el,${llegoAProduccion('oa.laboratory_id', 'oa.order_id')} AS en_produccion
      FROM order_admin oa JOIN orders o ON (o.laboratory_id,o.id)=(oa.laboratory_id,oa.order_id)
      LEFT JOIN customers cu ON (cu.laboratory_id,cu.id)=(o.laboratory_id,o.customer_id)
      LEFT JOIN charges ch ON ch.laboratory_id=oa.laboratory_id AND ch.order_id=oa.order_id AND ch.kind='orden'
      WHERE oa.laboratory_id=$1 AND oa.cancelled_at IS NOT NULL AND (oa.cancelled_at AT TIME ZONE $6)::date<=$3::date
        AND ${filas ? `ch.id IS NOT NULL AND ${llegoAProduccion('oa.laboratory_id', 'oa.order_id')}` : `(ch.id IS NULL OR NOT ${llegoAProduccion('oa.laboratory_id', 'oa.order_id')})`}
        AND ($5::text IS NULL OR concat_ws(' ',oa.folio,ch.folio,cu.display_name) ILIKE $5)),
    ${material ? materialCte('order_id', 'SELECT k FROM u', '$4', {join: 'u', mov: movVentana,
    custodia: 'k.order_id IN (SELECT u.k FROM u WHERE u.cancelada_el BETWEEN $2::date AND $3::date)'}) : sinMaterial('$4')},
    ${manoObra ? destajoVentanaCte({ini: iniVentana('$2', '$6'), fin: finVentana('$3', '$6'), filas}) : sinManoObra},
    x AS MATERIALIZED (SELECT u.*,u.cancelada_el<$2::date AS antes,coalesce(mat.movimientos,0) AS movimientos,coalesce(mat.sin_costo,0) AS sin_costo,mat.material,
        coalesce(mat.en_custodia,0) AS en_custodia,coalesce(mo.participaciones,0) AS participaciones,coalesce(mo.pendientes,0) AS pendientes,mo.mano_obra
      FROM u LEFT JOIN mat ON mat.k=u.k LEFT JOIN mo ON mo.k=u.k
      WHERE coalesce(mat.movimientos,0)>0 OR coalesce(mat.en_custodia,0)>0 OR coalesce(mo.participaciones,0)>0)`;
  const args = [lab, desde, hasta, material ? vis.metodo : null, busqueda, tz];
  const dinero = (visible, expr) => (visible ? `coalesce(${expr},0.00)::numeric(14,2)::text` : 'NULL::text');
  const antes = expr => `${expr} FILTER (WHERE x.antes)`;
  const resumenSql = `
    SELECT count(*)::int AS ordenes,${filas ? '' : 'count(*) FILTER (WHERE x.en_produccion)::int AS en_produccion_sin_cargo,'}
      ${dinero(material, 'sum(x.material)')} AS material,coalesce(sum(x.movimientos),0)::int AS movimientos,coalesce(sum(x.sin_costo),0)::int AS movimientos_sin_costo,
      count(*) FILTER (WHERE x.en_custodia>0)::int AS ordenes_con_material_en_custodia,
      ${dinero(manoObra, 'sum(x.mano_obra)')} AS mano_obra,coalesce(sum(x.participaciones),0)::int AS participaciones,
      coalesce(sum(x.pendientes),0)::int AS participaciones_pendientes,${dinero(material && manoObra, 'coalesce(sum(x.material),0)+coalesce(sum(x.mano_obra),0)')} AS total,
      count(*) FILTER (WHERE x.antes)::int AS antes_ordenes,${dinero(material, antes('sum(x.material)'))} AS antes_material,
      ${dinero(manoObra, antes('sum(x.mano_obra)'))} AS antes_mano_obra,
      ${dinero(material && manoObra, `coalesce(${antes('sum(x.material)')},0)+coalesce(${antes('sum(x.mano_obra)')},0)`)} AS antes_total
    FROM x`;
  const paginaSql = `SELECT row_number() OVER (ORDER BY x.cancelled_at DESC,x.folio,x.k) AS __position,x.k AS order_id,x.folio,x.customer_name,x.charge_folio,${filas ? 'x.cargo_emitido::text AS cargo_emitido,' : ''}
      x.cancelada_el::text AS cancelada_el,x.en_produccion,x.antes AS cancelada_antes_del_periodo,${material ? 'x.material::text' : 'NULL::text'} AS material,x.movimientos,
      x.sin_costo AS movimientos_sin_costo,x.en_custodia AS material_en_custodia,${manoObra ? 'x.mano_obra::text' : 'NULL::text'} AS mano_obra,x.participaciones,
      x.pendientes AS participaciones_pendientes
    FROM x ORDER BY x.cancelled_at DESC,x.folio,x.k LIMIT ${Number(limite) + 1}`;
  const result = (await c.query(`${cte},resumen AS (${resumenSql}),pagina AS (${paginaSql})
    SELECT (SELECT to_jsonb(r) FROM resumen r) AS totales,
      coalesce((SELECT jsonb_agg(to_jsonb(p)-'__position' ORDER BY p.__position) FROM pagina p),'[]'::jsonb) AS filas`, args)).rows[0];
  const {antes_ordenes: ordenesAntes, antes_material: materialAntes, antes_mano_obra: manoObraAntes, antes_total: totalAntes, ...t} = result.totales;
  const lista = result.filas;
  return {visible: true, visibilidad: {material, mano_obra: manoObra}, material_motivo: vis.material_motivo, mano_obra_motivo: vis.mano_obra_motivo, ...t,
    canceladas_antes_del_periodo: {ordenes: ordenesAntes, material: materialAntes, mano_obra: manoObraAntes, total: totalAntes},
    items: lista.slice(0, limite), truncado: lista.length > limite};
}

// Rentabilidad por UP. $1 lab, $2 UP (uuid[]), $3 método.
export async function rentabilidadUnidades(c, {lab, unitIds, vis}) {
  if (!unitIds.length) return [];
  const material = vis.material, manoObra = vis.mano_obra;
  const sql = `WITH b AS (SELECT pu.id AS k,pu.work_id,pu.order_id,pu.code,pu.status,oa.folio,pl.code AS line_code,qw.total AS ingreso
      FROM production_units pu JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(pu.laboratory_id,pu.order_id)
      JOIN production_lines pl ON (pl.laboratory_id,pl.id)=(pu.laboratory_id,pu.line_id)
      LEFT JOIN order_quote_works qw ON (qw.laboratory_id,qw.order_id,qw.quote_revision,qw.work_id)=
        (pu.laboratory_id,pu.order_id,coalesce(oa.frozen_quote_revision,oa.current_quote_revision),pu.work_id)
      WHERE pu.laboratory_id=$1 AND pu.id=ANY($2::uuid[])),
    ${material ? materialCte('work_id', 'SELECT work_id FROM b', '$3') : sinMaterial('$3')},
    ${manoObra ? manoObraCte('unit_id', 'SELECT k FROM b') : sinManoObra},
    f AS (SELECT b.*,coalesce(mat.movimientos,0) AS movimientos,coalesce(mat.sin_costo,0) AS sin_costo,mat.material,coalesce(mat.en_custodia,0) AS en_custodia,
        coalesce(mo.participaciones,0) AS participaciones,coalesce(mo.pendientes,0) AS pendientes,coalesce(mo.calculadas,0) AS calculadas,mo.mano_obra
      FROM b LEFT JOIN mat ON mat.k=b.work_id LEFT JOIN mo ON mo.k=b.k),
    ${derivadas(material, manoObra)}
    SELECT x.k AS unit_id,x.code,x.order_id,x.folio,x.work_id,x.line_code,x.status,${proyeccion} FROM x ORDER BY x.code`;
  return (await c.query(sql, [lab, unitIds, material ? vis.metodo : null])).rows.map(conMotivos(vis));
}

// Desglose de una orden: cargos de material valorizados (con su concepto) y participaciones con su monto y estado. AUD-70: en una
// orden cancelada, cada cargo de material dice si se registró después de la cancelación (`posterior_a_cancelacion`) y cada
// participación, lo que se conocía de ella al cancelarse (`monto_al_cancelar`, NULL si aún no estaba registrada o no tenía cálculo)
// frente a lo que se conoce hoy: en la cancelada en producción con cargo, la fila lleva lo de la cancelación y la diferencia es
// costo posterior, que cuenta en el periodo en que se conoce.
export async function detalleOrden(c, {lab, orderId, vis}) {
  // El instante de la cancelación se usa dentro de cada consulta (sin pasar por JavaScript, que lo truncaría a milisegundos).
  const CANCELADA = `(SELECT oa_x.cancelled_at FROM order_admin oa_x WHERE oa_x.laboratory_id=$1 AND oa_x.order_id=$2)`;
  const oa = (await c.query(`SELECT to_char(cancelled_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cancelada_at FROM order_admin
    WHERE laboratory_id=$1 AND order_id=$2`, [lab, orderId])).rows[0];
  const materiales = vis.material ? (await c.query(`SELECT CASE WHEN ch.kind='merma_repartida' THEN ch.movement_id::text||':'||ch.work_id::text ELSE coalesce(ch.movement_id,ch.consumption_id,ch.delivery_movement_id)::text END AS id,ch.kind AS movement_type,
      s.code AS sku_code,s.display_name AS sku_name,l.code AS lot_code,ch.quantity::numeric(14,4)::text AS quantity,s.unit,
      ch.unit_cost::numeric(14,4)::text AS unit_cost,round(ch.quantity*ch.unit_cost,2)::text AS costo,pu.code AS unit_code,
      to_char(ch.at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at,coalesce(ch.at>${CANCELADA},false) AS posterior_a_cancelacion
    FROM inventory_material_charges($1,$3::text) ch JOIN skus s ON (s.laboratory_id,s.id)=($1,ch.sku_id) JOIN stock_lots l ON (l.laboratory_id,l.id)=($1,ch.lot_id)
    LEFT JOIN production_units pu ON (pu.laboratory_id,pu.id)=($1,ch.production_unit_id)
    WHERE ch.order_id=$2 ORDER BY ch.at,ch.kind`, [lab, orderId, vis.metodo])).rows : null;
  const custodia = vis.material ? (await c.query(`SELECT v.delivery_movement_id,s.code AS sku_code,l.code AS lot_code,v.open_qty::numeric(14,4)::text AS quantity,s.unit,
      v.unit_cost::numeric(14,4)::text AS unit_cost,round(v.open_qty*v.unit_cost,2)::text AS valor
    FROM inventory_custody_value($1,$3::text) v JOIN skus s ON (s.laboratory_id,s.id)=($1,v.sku_id) JOIN stock_lots l ON (l.laboratory_id,l.id)=($1,v.lot_id)
    WHERE v.order_id=$2 ORDER BY s.code`, [lab, orderId, vis.metodo])).rows : null;
  const participaciones = vis.mano_obra ? (await c.query(`WITH ${participacionesCte('order_id', 'SELECT $2::uuid')},
      ac AS (${destajoAl(`SELECT pp.id AS pid,${CANCELADA} AS t,pp.created_at<=${CANCELADA} AS registrada FROM piecework_participations pp
        WHERE pp.laboratory_id=$1 AND pp.order_id=$2 AND ${CANCELADA} IS NOT NULL`)})
    SELECT p.id,p.code,pu.code AS unit_code,s.label AS station,to_char(p.work_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS work_at,
      p.period_code,p.period_status,p.estado,round(p.monto,2)::text AS monto,round(ac.monto,2)::text AS monto_al_cancelar,ac.estado AS estado_al_cancelar
    FROM pmo p JOIN production_units pu ON (pu.laboratory_id,pu.id)=($1,p.unit_id) JOIN stations s ON (s.laboratory_id,s.id)=($1,p.station_id)
    LEFT JOIN ac ON ac.pid=p.id
    ORDER BY p.work_at,p.code`, [lab, orderId])).rows : null;
  return {cancelada_at: oa?.cancelada_at ?? null, materiales, custodia, participaciones};
}

// Motivos legibles cuando no hay margen (presentación; las cifras ya vienen del servidor).
function conMotivos(vis) {
  return r => {
    const motivos = [];
    if (r.ingreso === null || r.ingreso === undefined) motivos.push('Sin importe congelado (capturado sin desglose).');
    if (!vis.material) motivos.push(vis.material_motivo === 'sin_metodo' ? 'Método de costeo de inventario sin configurar.' : 'Sin permiso de costos de inventario.');
    else if (r.movimientos === 0) motivos.push('Sin consumos de material registrados.');
    else if (r.movimientos_sin_costo > 0) motivos.push(`${r.movimientos_sin_costo} movimiento(s) de material sin costo conocido.`);
    // AUD-70: la fila de una cancelada en producción lleva lo que se conocía al cancelarse.
    const alCancelar = r.cancelada_el ? ' al cancelarse' : '';
    if (vis.material && r.material_en_custodia > 0) motivos.push(`${r.material_en_custodia} entrega(s) en custodia de producción sin consumo ni devolución registrados${alCancelar}.`);
    if (!vis.mano_obra) motivos.push('Sin permiso de nómina (mano de obra).');
    else if (r.mano_obra_estado === 'sin_participaciones') motivos.push(`Sin participaciones de destajo registradas${alCancelar}.`);
    else if (r.mano_obra_estado === 'pendiente') motivos.push(`${r.participaciones_pendientes} participación(es) sin cálculo de nómina o con incidencia${alCancelar}.`);
    return {...r, motivos: r.margen === null ? motivos : []};
  };
}
