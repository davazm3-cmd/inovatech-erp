import {z} from 'zod';
import {ApiError} from '../security.js';
import {parse, uuid} from '../contracts.js';
import {readRoute, labScope, fail, isoDate, labToday, currentSettings, isoText} from '../comun.js';
import {COSTOS, metodoCosteo, fechaLaboratorio, POSICIONES_SQL, PARTES_SQL, ESTADOS, ESTADOS_APTOS, ESTADOS_PERDIDA, TIPO_MOVIMIENTO_SQL,
  TIPO_MOVIMIENTO_JOINS} from '../dominio/inventarios.js';
import {visibilidad, rentabilidadOrdenes, rentabilidadUnidades, detalleOrden, ajustesIngreso, canceladasDelPeriodo, costoCanceladas,
  costoPosteriorCanceladas} from '../dominio/rentabilidad.js';
import {fechaNota, llegoAProduccion} from '../dominio/ingreso-neto.js';
import {patronBusqueda} from '../dominio/finanzas.js';
import {crearCacheLectura} from '../dominio/salud-cache.js';
import {ocultosPorConteo} from '../dominio/inventarios.js';

// Finanzas · análisis (fase 2): rentabilidad por orden y por UP, valuación de inventario y activos (depreciación). Solo
// lecturas; ninguna cifra se supone. Fuentes (sin copiar datos):
//  · Rentabilidad: cargos y notas (024) con el cálculo único de ingreso neto (dominio/ingreso-neto.js, AUD-25), movimientos
//    de Inventarios valorados con SU función de costeo (026) y líneas de nómina de Destajo (025). Fórmulas en
//    dominio/rentabilidad.js.
//  · Valuación: las mismas posiciones y valor de Inventarios (POSICIONES_SQL con el método de inventario.costeo), solo
//    agrupadas por almacén y categoría; el total coincide con GET /api/v1/inventario/valor.
//  · Activos: equipos de Equipos (027: costo, fechas, vida útil, baja) con la depreciación configurada en
//    finanzas.depreciacion (valores de EJEMPLO). La recomendación de reposición es la de Equipos (umbrales equipos.vida_util).
// Permisos: finanzas.leer para entrar; los costos de material exigen inventario.costos; la mano de obra, nomina.leer;
// la valuación, inventario.costos; los activos, finanzas.leer o finanzas.activos más equipos.leer.
const LEER = ['finanzas.leer'];
const ACTIVOS = ['finanzas.leer', 'finanzas.activos'];
const rango = z.strictObject({desde: isoDate.optional(), hasta: isoDate.optional(), q: z.string().trim().max(120).optional(),
  orden: z.enum(['fecha', 'margen', 'ingreso']).optional().default('fecha')});

async function periodo(c, config, q, diasAtras = 29) {
  const hoy = await labToday(c, config);
  const desde = q.desde ?? (await c.query('SELECT ($1::date-$2::int)::text AS d', [hoy, diasAtras])).rows[0].d;
  const hasta = q.hasta ?? hoy;
  if (desde > hasta) fail(400, 'DATOS_INVALIDOS', 'rango de fechas invertido');
  return {hoy, desde, hasta};
}

// Depreciación acumulada al cabo de `k` meses (expresión SQL sobre `m`). $4 método, $6 factor (saldos decrecientes).
const ACUMULADA = k => `CASE WHEN m.costo IS NULL OR m.fecha_base IS NULL OR coalesce(m.n,0)=0 THEN NULL
  WHEN $4='linea_recta' THEN least(m.costo-m.residual,round((m.costo-m.residual)*least(${k},m.n)/m.n,2))
  ELSE m.costo-CASE WHEN ${k}>=m.n THEN m.residual ELSE greatest(m.residual,round(m.costo*power(greatest(0,1-$6::numeric/m.vida_anios),(${k})/12.0),2)) END END`;
const MESES = (hasta, desde) => `(extract(year FROM age(${hasta},${desde}))*12+extract(month FROM age(${hasta},${desde})))::int`;
// $1 lab, $2 hoy, $3 zona, $4 método, $5 residual %, $6 factor, $7 fecha base, $8 vida útil por defecto (equipos.vida_util).
const ACTIVOS_CTE = `WITH b AS (SELECT e.id,e.code,e.name,e.type_code,e.brand,e.model,e.acquisition_cost AS costo,e.retired_at,e.retirement_reason,
    CASE WHEN $7='instalacion' THEN coalesce(e.installation_date,e.purchase_date) ELSE coalesce(e.purchase_date,e.installation_date) END AS fecha_base,
    CASE WHEN $7='instalacion' THEN CASE WHEN e.installation_date IS NOT NULL THEN 'instalacion' WHEN e.purchase_date IS NOT NULL THEN 'compra' END
      ELSE CASE WHEN e.purchase_date IS NOT NULL THEN 'compra' WHEN e.installation_date IS NOT NULL THEN 'instalacion' END END AS fecha_base_origen,
    coalesce(e.useful_life_years,$8::int) AS vida_anios,
    CASE WHEN e.useful_life_years IS NOT NULL THEN 'equipo' WHEN $8::int IS NOT NULL THEN 'configuracion' END AS vida_origen,
    CASE WHEN e.retired_at IS NULL THEN $2::date ELSE least($2::date,(e.retired_at AT TIME ZONE $3)::date) END AS corte
   FROM equipment e WHERE e.laboratory_id=$1),
  m AS (SELECT b.*,round(b.costo*$5::numeric/100,2) AS residual,b.vida_anios*12 AS n,
    CASE WHEN b.fecha_base IS NULL OR b.corte<b.fecha_base THEN 0 ELSE ${MESES('b.corte', 'b.fecha_base')} END AS meses,
    CASE WHEN b.fecha_base IS NULL OR least(b.corte,date_trunc('year',$2::date)::date)<b.fecha_base THEN 0
      ELSE ${MESES('least(b.corte,date_trunc(\'year\',$2::date)::date)', 'b.fecha_base')} END AS meses_ejercicio
   FROM b),
  d AS (SELECT m.*,${ACUMULADA('m.meses')} AS acumulada,${ACUMULADA('m.meses_ejercicio')} AS acumulada_inicio,${ACUMULADA('m.meses+1')} AS acumulada_siguiente FROM m),
  x AS (SELECT d.*,d.costo-d.acumulada AS valor_libros,
    CASE WHEN d.acumulada IS NULL THEN NULL WHEN d.retired_at IS NOT NULL THEN 0.00 ELSE d.acumulada_siguiente-d.acumulada END AS depreciacion_mes,
    d.acumulada-d.acumulada_inicio AS depreciacion_ejercicio,
    CASE WHEN d.costo IS NULL THEN 'sin_costo' WHEN d.fecha_base IS NULL THEN 'sin_fecha' WHEN d.vida_anios IS NULL THEN 'sin_vida_util'
      WHEN d.retired_at IS NOT NULL THEN 'retirado' WHEN d.meses>=d.n THEN 'depreciado' ELSE 'en_uso' END AS estado_calculo
   FROM d)`;

export async function registrar({app, pool, config}) {
  const read = readRoute(app, pool, config);
  // Solo DTO financiero: misma fecha civil, filtros y visibilidad; autorización
  // actual en cada petición. Foto compartida de hasta 15 min (P7 frescura); con `actualizar=1`, exacta al momento.
  const leerRentabilidad=crearCacheLectura({nombre:'rentabilidad',limite:16,frescuraMs:config.frescura.reportesMs,calcular:async(c,{ventana,vis,orden,hoy,busqueda})=>{
    const r=await rentabilidadOrdenes(c,{...ventana,vis,orden});
    const {ingreso_neto,...ajustes}=await ajustesIngreso(c,ventana);
    const k=await canceladasDelPeriodo(c,ventana);
    return {hoy,periodo:{desde:ventana.desde,hasta:ventana.hasta,
      criterio:'cada orden en la fecha de emisión de su cargo, con las notas de crédito registradas en el periodo; cada nota en su propia fecha'},
      busqueda,visibilidad:vis,...r,ajustes,ingreso_neto,canceladas:k.canceladas,canceladas_en_produccion:k.en_produccion,
      canceladas_se_cobra:k.se_cobra,costo_canceladas:await costoCanceladas(c,{...ventana,vis}),
      costo_posterior_canceladas_en_produccion:await costoPosteriorCanceladas(c,{...ventana,vis})};
  }});

  // ── Rentabilidad por orden ──────────────────────────────────────────────────────────────────────────────────────
  // AUD-25: cada orden en el periodo de su cargo con las notas de crédito registradas en el periodo; las notas de periodos
  // posteriores cuentan en el suyo como ajuste aparte, junto con las notas de cargo (cargos sin orden). Órdenes + ajustes =
  // ingreso neto del periodo, el mismo de Inteligencia y Dentistas. Las órdenes canceladas antes de producción no cuentan en
  // ningún periodo (R-194) y se informan aparte, en el periodo de su cancelación; las canceladas en producción cuentan como
  // venta (son filas) y también se informan aparte (AUD-37). `costo_canceladas` (AUD-38): el costo de las canceladas que no son
  // filas; cada costo en la fecha en que se conoce, y lo conocido hasta la cancelación, en la de la cancelación (AUD-57, AUD-70).
  // `costo_posterior_canceladas_en_produccion` (AUD-70): lo que se registra o se conoce de una cancelada en producción (fila, con el
  // costo que se conocía al cancelarse) después de su cancelación, en el periodo en que se conoce. AUD-71 y AUD-81: lo que cobranza
  // decidió cobrar en el periodo de canceladas antes de producción (menos lo revertido en él) es venta: va en `ajustes.se_cobra`
  // (órdenes + ajustes = ingreso neto) y, con sus decisiones y reversiones, aparte en `canceladas_se_cobra`.
  read('/api/v1/finanzas/rentabilidad/ordenes', LEER, async (c, req, auth) => {
    const {actualizar, ...consulta} = parse(rango.extend({actualizar: z.literal('1').optional()}), req.query ?? {});
    const q = consulta;
    const p = await periodo(c, config, q);
    const vis = visibilidad(auth, await metodoCosteo(c, config, auth));
    const ventana = {lab: config.labId, tz: config.laboratoryTimezone, desde: p.desde, hasta: p.hasta, busqueda: patronBusqueda(q.q)};
    // `busqueda`: la que se aplicó a filas, ajustes y canceladas (null sin búsqueda). Con ella el ingreso neto es solo de lo que
    // coincide y ya no es el total de Inteligencia y Dentistas; la pantalla lo dice con el mismo dato que recibió.
    const meta = {};
    const r = await leerRentabilidad(c,{lab:config.labId,ventana,vis,orden:q.orden,hoy:p.hoy,busqueda:ventana.busqueda?q.q:null},undefined,
      {exacta: actualizar === '1', meta});
    return {...r, calculado_en: meta.calculado_en};
  });

  // Desglose de una orden. Con `desde` y `hasta` (el periodo de la vista), el ingreso es el de ese periodo y las notas de
  // crédito registradas fuera de él se informan aparte (cuentan en su propio periodo); sin ellos, la orden completa a la fecha.
  // Una orden cancelada antes de producción no tiene rentabilidad: no cuenta en ningún periodo (R-194, AUD-25); la cancelada en
  // producción sí, como cualquier orden (AUD-37). Lo que cobranza decide cobrar de ella (AUD-71) es un ajuste aparte del periodo de
  // la decisión, no una fila: el desglose la sigue rechazando.
  read('/api/v1/finanzas/rentabilidad/ordenes/:orderId', LEER, async (c, req, auth) => {
    const {orderId} = parse(z.strictObject({orderId: uuid}), req.params);
    const q = parse(z.strictObject({desde: isoDate.optional(), hasta: isoDate.optional()}), req.query ?? {});
    const desde = q.desde ?? '1900-01-01', hasta = q.hasta ?? '2999-12-31';
    if (desde > hasta) fail(400, 'DATOS_INVALIDOS', 'rango de fechas invertido');
    const oa = (await c.query(`SELECT oa.folio,oa.cancelled_at IS NOT NULL AND NOT ${llegoAProduccion('oa.laboratory_id', 'oa.order_id')} AS fuera FROM order_admin oa
      WHERE oa.laboratory_id=$1 AND oa.order_id=$2`, [config.labId, orderId])).rows[0];
    if (oa?.fuera) {
      fail(409, 'ORDEN_CANCELADA', `la orden ${oa.folio} se canceló antes de producción: no cuenta para la rentabilidad en ningún periodo; su costo está en «costo de órdenes canceladas»: lo registrado hasta su cancelación, en el periodo de la cancelación, y lo registrado después, en el de su registro`);
    }
    const vis = visibilidad(auth, await metodoCosteo(c, config, auth));
    const r = await rentabilidadOrdenes(c, {lab: config.labId, tz: config.laboratoryTimezone, desde, hasta, orderIds: [orderId], vis, limite: 1});
    if (!r.items.length) throw new ApiError(404, 'NO_ENCONTRADO', 'NO_ENCONTRADO: la orden no existe, aún no tiene cargo (se emite al aprobarla) o su cargo es de otro periodo');
    const fuera = (await c.query(`SELECT coalesce(sum(x.amount),0)::numeric(14,2)::text AS importe,count(*)::int AS notas FROM charge_credits x
      WHERE x.laboratory_id=$1 AND x.charge_id=$2 AND ${fechaNota('x', '$5')} NOT BETWEEN $3::date AND $4::date`,
    [config.labId, r.items[0].charge_id, desde, hasta, config.laboratoryTimezone])).rows[0];
    return {visibilidad: vis, orden: r.items[0], notas_fuera_del_periodo: fuera, ...(await detalleOrden(c, {lab: config.labId, orderId, vis}))};
  });

  // Rentabilidad REAL a la fecha por UP en proceso (para la economía del flujo): costo de material ya consumido y mano
  // de obra ya calculada. Lo que falte se sigue estimando en la vista y se rotula como estimación.
  read('/api/v1/finanzas/rentabilidad/unidades', LEER, async (c, req, auth) => {
    parse(z.strictObject({}), req.query ?? {});
    const vis = visibilidad(auth, await metodoCosteo(c, config, auth));
    const ids = (await c.query("SELECT id FROM production_units WHERE laboratory_id=$1 AND status IN ('en_flujo','lista') ORDER BY unit_number LIMIT 1000", [config.labId])).rows.map(r => r.id);
    return {visibilidad: vis, items: await rentabilidadUnidades(c, {lab: config.labId, unitIds: ids, vis})};
  });

  // ── Valuación de inventario (la de Inventarios, desglosada) ────────────────────────────────────────────────────────
  // DEC-5 (David, 2026-10-05): la ve quien tiene costos de inventario («Pagos y costos»), aunque no lea Finanzas.
  read('/api/v1/finanzas/inventario/valuacion', [...LEER, COSTOS], async (c, req, auth) => {
    if (!labScope(auth, COSTOS)) throw new ApiError(403, 'NO_AUTORIZADO', 'NO_AUTORIZADO: la valuación exige el permiso de costos de inventario');
    const q = parse(z.strictObject({desde: isoDate.optional(), hasta: isoDate.optional()}), req.query ?? {});
    const metodo = await metodoCosteo(c, config, auth);
    if (!metodo) fail(409, 'CONFIGURACION_PENDIENTE', 'el laboratorio no ha configurado inventario.costeo (método de costeo)');
    const fecha = await fechaLaboratorio(c, config);
    // D-9 (David, 2026-12-16): quien cuenta a ciegas ve la valuación sin los artículos que cuenta (total parcial, con aviso).
    const ocultos = await ocultosPorConteo(c, config, auth);
    const args = [config.labId, fecha, metodo, ocultos.lista];
    const total = (await c.query(`${POSICIONES_SQL}${PARTES_SQL}, vis AS (SELECT * FROM costed WHERE sku_id<>ALL($4::uuid[])),
        pv AS (SELECT * FROM partes WHERE sku_id<>ALL($4::uuid[]))
      SELECT (SELECT coalesce(sum(value_num),0.00) FROM vis)::text AS total,
        (SELECT count(*) FROM vis)::int AS posiciones,(SELECT count(*) FROM vis WHERE unit_cost IS NULL)::int AS posiciones_sin_costo,
        (SELECT count(DISTINCT sku_id) FROM vis)::int AS skus,
        (SELECT coalesce(sum(v),0.00) FROM pv WHERE state=ANY($5::text[]))::text AS apto,(SELECT coalesce(sum(v),0.00) FROM pv WHERE state=ANY($6::text[]))::text AS perdida`,
    [...args, ESTADOS_APTOS, ESTADOS_PERDIDA])).rows[0];
    const estados = (await c.query(`${POSICIONES_SQL}${PARTES_SQL} SELECT state,sum(v)::text AS valor,count(*)::int AS posiciones FROM partes
      WHERE sku_id<>ALL($4::uuid[]) GROUP BY state`, args)).rows;
    const CAT = `coalesce(x.category_code,'sin_categoria')`;
    const almacenes = (await c.query(`${POSICIONES_SQL} SELECT x.warehouse_id,x.warehouse_code,x.warehouse_name,x.warehouse_kind,coalesce(sum(x.value_num),0.00)::text AS valor,
        count(DISTINCT x.sku_id)::int AS skus,count(*)::int AS posiciones,count(*) FILTER (WHERE x.unit_cost IS NULL)::int AS sin_costo
      FROM costed x WHERE x.sku_id<>ALL($4::uuid[]) GROUP BY x.warehouse_id,x.warehouse_code,x.warehouse_name,x.warehouse_kind ORDER BY sum(x.value_num) DESC NULLS LAST,x.warehouse_code`, args)).rows;
    const categorias = (await c.query(`${POSICIONES_SQL} SELECT ${CAT} AS category_code,coalesce(t.label,'Sin categoría') AS category_label,
        coalesce(sum(x.value_num),0.00)::text AS valor,count(DISTINCT x.sku_id)::int AS skus,count(*)::int AS posiciones,count(*) FILTER (WHERE x.unit_cost IS NULL)::int AS sin_costo
      FROM costed x LEFT JOIN tech_catalog_items t ON (t.laboratory_id,t.catalog_key,t.code)=($1,'categorias_inventario',x.category_code)
      WHERE x.sku_id<>ALL($4::uuid[]) GROUP BY 1,2 ORDER BY sum(x.value_num) DESC NULLS LAST,1`, args)).rows;
    const celdas = (await c.query(`${POSICIONES_SQL} SELECT x.warehouse_id,${CAT} AS category_code,coalesce(sum(x.value_num),0.00)::text AS valor,count(*)::int AS posiciones,
        count(*) FILTER (WHERE x.unit_cost IS NULL)::int AS sin_costo FROM costed x WHERE x.sku_id<>ALL($4::uuid[]) GROUP BY 1,2`, args)).rows;
    // Movimientos valorados del periodo (mes en curso por defecto) por tipo de negocio de Inventarios: entradas (+) y salidas (−).
    const desde = q.desde ?? (await c.query("SELECT date_trunc('month',$1::date)::date::text AS d", [fecha])).rows[0].d;
    const hasta = q.hasta ?? fecha;
    if (desde > hasta) fail(400, 'DATOS_INVALIDOS', 'rango de fechas invertido');
    const movimientos = (await c.query(`SELECT k.kind,count(*)::int AS movimientos,coalesce(round(sum(k.quantity*k.unit_cost),2),0.00)::text AS valor,
        count(*) FILTER (WHERE k.unit_cost IS NULL)::int AS sin_costo
      FROM (SELECT ${TIPO_MOVIMIENTO_SQL} AS kind,m.quantity,mc.unit_cost FROM stock_movements m ${TIPO_MOVIMIENTO_JOINS}
        LEFT JOIN inventory_movement_costs($1,$5::text) mc ON mc.movement_id=m.id
        WHERE m.laboratory_id=$1 AND m.created_at>=($2::date::timestamp AT TIME ZONE $4) AND m.created_at<(($3::date+1)::timestamp AT TIME ZONE $4)
          AND m.sku_id<>ALL($6::uuid[])) k
      GROUP BY k.kind ORDER BY k.kind`, [config.labId, desde, hasta, config.laboratoryTimezone, metodo, ocultos.lista])).rows;
    // Material entregado a la custodia de producción y aún sin consumir (inventario en proceso), al costo de su entrega.
    const custodia = (await c.query(`SELECT round(sum(open_qty*unit_cost),2)::text AS valor,count(*)::int AS entregas,count(*) FILTER (WHERE unit_cost IS NULL)::int AS sin_costo
      FROM inventory_custody_value($1,$2::text) WHERE sku_id<>ALL($3::uuid[])`, [config.labId, metodo, ocultos.lista])).rows[0];
    return {lab_date: fecha, method: metodo, partial_total: ocultos.lista.length > 0, totals: total, en_custodia: {valor: custodia.valor ?? '0.00', entregas: custodia.entregas, sin_costo: custodia.sin_costo},
      by_state: ESTADOS.map(s => ({state: s, valor: estados.find(e => e.state === s)?.valor ?? '0.00', posiciones: estados.find(e => e.state === s)?.posiciones ?? 0})),
      by_warehouse: almacenes, by_category: categorias, cells: celdas, movimientos: {desde, hasta, items: movimientos}};
  });

  // ── Activos: depreciación configurada sobre los equipos de Equipos ─────────────────────────────────────────────────
  read('/api/v1/finanzas/activos', ACTIVOS, async (c, req, auth) => {
    if (!labScope(auth, 'equipos.leer')) throw new ApiError(403, 'NO_AUTORIZADO', 'NO_AUTORIZADO: los activos se leen de Equipos (equipos.leer)');
    parse(z.strictObject({}), req.query ?? {});
    const hoy = await labToday(c, config);
    const dep = await currentSettings(c, config, 'finanzas.depreciacion');
    const vida = (await currentSettings(c, config, 'equipos.vida_util'))?.payload ?? null;
    if (!dep) {
      const items = (await c.query(`SELECT e.id,e.code,e.name,e.type_code,e.acquisition_cost::text AS acquisition_cost,e.retired_at IS NOT NULL AS retirado
        FROM equipment e WHERE e.laboratory_id=$1 ORDER BY e.code`, [config.labId])).rows;
      return {hoy, configuracion_pendiente: ['finanzas.depreciacion'], configuracion: null, vida_util_default_anios: vida?.vida_util_default_anios ?? null, totales: null, items};
    }
    const cfg = dep.payload;
    const args = [config.labId, hoy, config.laboratoryTimezone, cfg.metodo, cfg.valor_residual_pct, cfg.factor_saldos_decrecientes, cfg.fecha_base,
      vida?.vida_util_default_anios ?? null];
    const items = (await c.query(`${ACTIVOS_CTE} SELECT x.id,x.code,x.name,x.type_code,x.brand,x.model,x.costo::text AS acquisition_cost,x.fecha_base::text AS fecha_base,
        x.fecha_base_origen,x.vida_anios,x.vida_origen,x.residual::text AS valor_residual,x.meses AS meses_transcurridos,x.n AS meses_vida,
        CASE WHEN x.n IS NULL THEN NULL ELSE greatest(0,x.n-x.meses) END AS meses_restantes,
        CASE WHEN x.fecha_base IS NULL OR x.vida_anios IS NULL THEN NULL ELSE (x.fecha_base+make_interval(years=>x.vida_anios))::date::text END AS fin_vida,
        x.acumulada::text AS depreciacion_acumulada,x.valor_libros::text AS valor_libros,x.depreciacion_mes::text AS depreciacion_mes,
        x.depreciacion_ejercicio::text AS depreciacion_ejercicio,
        CASE WHEN x.acumulada IS NULL OR x.costo=0 THEN NULL ELSE round(x.acumulada*100/x.costo,1)::text END AS pct_depreciado,
        x.estado_calculo,x.retired_at IS NOT NULL AS retirado,${isoText('x.retired_at')} AS retired_at,x.retirement_reason
      FROM x ORDER BY x.retired_at IS NOT NULL,x.code`, args)).rows;
    const t = (await c.query(`${ACTIVOS_CTE} SELECT count(*) FILTER (WHERE x.retired_at IS NULL)::int AS equipos,
        count(*) FILTER (WHERE x.retired_at IS NULL AND x.acumulada IS NOT NULL)::int AS calculados,
        count(*) FILTER (WHERE x.retired_at IS NULL AND x.acumulada IS NULL)::int AS sin_datos,
        count(*) FILTER (WHERE x.estado_calculo='depreciado')::int AS depreciados,count(*) FILTER (WHERE x.retired_at IS NOT NULL)::int AS retirados,
        coalesce(sum(x.costo) FILTER (WHERE x.retired_at IS NULL AND x.acumulada IS NOT NULL),0)::text AS costo,
        coalesce(sum(x.acumulada) FILTER (WHERE x.retired_at IS NULL),0)::text AS depreciacion_acumulada,
        coalesce(sum(x.valor_libros) FILTER (WHERE x.retired_at IS NULL),0)::text AS valor_libros,
        coalesce(sum(x.depreciacion_mes) FILTER (WHERE x.retired_at IS NULL),0)::text AS depreciacion_mes,
        coalesce(sum(x.depreciacion_ejercicio),0.00)::text AS depreciacion_ejercicio,
        coalesce(sum(x.valor_libros) FILTER (WHERE x.retired_at IS NOT NULL),0)::text AS valor_libros_retirados FROM x`, args)).rows[0];
    return {hoy, configuracion_pendiente: [], configuracion: {...cfg, revision: dep.revision}, vida_util_default_anios: vida?.vida_util_default_anios ?? null,
      totales: t, items};
  });
}
