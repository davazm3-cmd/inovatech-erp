import {almacenPredeterminado} from '../../almacen.js';
import {z} from 'zod';
import {ApiError} from '../../security.js';
import {parse, uuid} from '../../contracts.js';
import {cursorFor, page, cursorParam, limitParam, isoText, atText, AT, ID, KEY, labScope, fail} from '../../comun.js';
import {LEER, COSTOS, verCostos, verPacientes, folio, fechaLaboratorio, metodoCosteo, POSICIONES_SQL, POSICION_COLS, PARTES_SQL, posicion,
  TIPO_MOVIMIENTO_JOINS, TIPO_MOVIMIENTO_SQL, ORIGEN_MOVIMIENTO_SQL, ESTADOS, ocultosPorConteo, exigirVisible} from '../../dominio/inventarios.js';
import {reordenSql} from './abastecimiento-sql.js';
import {fechaDiaTexto} from '../../../../../shared/fechas-texto.js';

// Lecturas del módulo. Laboratorio y actor salen de la sesión; los costos y valores solo se proyectan a quien tiene
// inventario.costos y existe un método de costeo vigente (si no, se informa como pendiente). Cantidades y dinero en texto.
const idParam = z.strictObject({id: uuid});
const TIPOS = ['recepcion', 'carga_inicial', 'transferencia', 'surtido', 'consumo', 'devolucion', 'merma', 'baja', 'ajuste', 'correccion'];
const dia = z.iso.date();
// AUD-36: por qué un lote queda sin costo con cada método (todos toman la referencia del artículo cuando les falta su costo, y una
// referencia en cero cuenta como ninguna).
const SIN_COSTO_LOTE = {
  estandar: 'Lote sin costo: con el método estándar vale el costo de referencia, y su artículo no lo tiene (o lo tiene en cero).',
  identificado_por_lote: 'Lote sin costo: no tiene costo de compra ni de carga, y su artículo no tiene costo de referencia (o lo tiene en cero).',
  promedio_ponderado: 'Lote sin costo: su artículo no tiene promedio vigente ni costo de referencia (o lo tiene en cero).',
};
const SIN_COSTO_NOTA = 'No suma al valor del inventario y nunca se toma como cero.';

export async function costeoDe(c, config, auth) {
  const visibles = verCostos(auth);
  const metodo = visibles ? await metodoCosteo(c, config, auth) : null;
  return {visibles, metodo, pendiente: visibles && !metodo};
}

// Filtros de existencias (posiciones lote × almacén vigentes) y su condición sobre `costed` de POSICIONES_SQL.
export const EXISTENCIAS_FILTROS = {q: z.string().trim().max(100).optional(), warehouse_id: uuid.optional(), sku_id: uuid.optional(), lot_id: uuid.optional(),
  estado: z.enum(ESTADOS).optional()};
export function existenciasConsulta(config, fecha, metodo, q, ocultos = []) {
  const where = `($4::text IS NULL OR sku_code ILIKE $4 OR sku_name ILIKE $4 OR lot_code ILIKE $4 OR warehouse_code ILIKE $4 OR coalesce(location_code,'') ILIKE $4)
    AND ($5::uuid IS NULL OR warehouse_id=$5) AND ($6::uuid IS NULL OR sku_id=$6) AND ($7::uuid IS NULL OR lot_id=$7)
    AND ($8::text IS NULL OR ($8='reservado' AND reserved>0) OR ($8<>'reservado' AND state=$8)) AND NOT (sku_id::text=ANY($9::text[]))`;
  return {where, args: [config.labId, fecha, metodo, q.q ? `%${q.q}%` : null, q.warehouse_id ?? null, q.sku_id ?? null, q.lot_id ?? null, q.estado ?? null, ocultos]};
}

// Valor por artículo de la existencia de almacén vigente (args: laboratorio, fecha del laboratorio, método de costeo).
export const valorPorArticuloSql = orden => `${POSICIONES_SQL} SELECT s.id,s.code,s.display_name AS name,s.unit,sp.photo_key,sp.category_code,
    coalesce(sum(cs.on_hand) FILTER (WHERE cs.state='disponible'),0)::text AS disponible,coalesce(sum(cs.on_hand),0)::text AS existencia,
    sum(cs.value_num) AS valor,count(cs.lot_id)::int AS posiciones,count(*) FILTER (WHERE cs.lot_id IS NOT NULL AND cs.unit_cost IS NULL)::int AS sin_costo,
    max(cs.unit_cost)::numeric(14,4)::text AS unit_cost_max,min(cs.cost_source) AS cost_source
  FROM skus s LEFT JOIN inventory_sku_profiles sp ON (sp.laboratory_id,sp.sku_id)=(s.laboratory_id,s.id) LEFT JOIN costed cs ON cs.sku_id=s.id
  WHERE s.laboratory_id=$1 GROUP BY s.id,s.code,s.display_name,s.unit,sp.photo_key,sp.category_code ORDER BY ${orden}`;

// Filtros del kardex y su consulta (lectura paginada y exportación CSV): un movimiento por fila con su tipo de negocio y
// documento de origen. Los días se interpretan en la zona del laboratorio.
export const KARDEX_FILTROS = {q: z.string().trim().max(100).optional(), tipo: z.enum(TIPOS).optional(), warehouse_id: uuid.optional(),
  sku_id: uuid.optional(), lot_id: uuid.optional(), order_id: uuid.optional(), unit_id: uuid.optional(), dia_desde: dia.optional(), dia_hasta: dia.optional()};
// `ocultos`: artículos que el usuario cuenta a ciegas; se quitan dentro de la consulta para que la página y el tope de la exportación cuenten solo lo visible.
export function kardexConsulta(config, q, ocultos = []) {
  if (q.dia_desde && q.dia_hasta && q.dia_desde > q.dia_hasta) fail(400, 'DATOS_INVALIDOS', 'rango de días invertido');
  const sql = `SELECT * FROM (SELECT m.id,${isoText('m.created_at')} AS at,${atText('m.created_at')} AS at_key,m.movement_type,${TIPO_MOVIMIENTO_SQL} AS kind,
      m.quantity::text AS quantity,m.unit,m.sku_id,s.code AS sku_code,s.display_name AS sku_name,m.lot_id,l.code AS lot_code,
      m.warehouse_id,w.code AS warehouse_code,w.display_name AS warehouse_name,u.display_name AS actor,m.reason,
      ${ORIGEN_MOVIMIENTO_SQL} AS origin,m.created_at AS ts,m.order_id,pu.id AS unit_id
    FROM stock_movements m JOIN skus s ON (s.laboratory_id,s.id)=(m.laboratory_id,m.sku_id) JOIN stock_lots l ON (l.laboratory_id,l.id)=(m.laboratory_id,m.lot_id)
    JOIN warehouses w ON (w.laboratory_id,w.id)=(m.laboratory_id,m.warehouse_id) JOIN users u ON (u.laboratory_id,u.id)=(m.laboratory_id,m.actor_id)
    ${TIPO_MOVIMIENTO_JOINS}
    WHERE m.laboratory_id=$1 AND ($2::uuid IS NULL OR m.warehouse_id=$2) AND ($3::uuid IS NULL OR m.sku_id=$3) AND ($4::uuid IS NULL OR m.lot_id=$4)
      AND ($5::uuid IS NULL OR m.order_id=$5) AND m.sku_id<>ALL($12::uuid[])
      AND ($6::date IS NULL OR m.created_at>=($6::date::timestamp AT TIME ZONE $8)) AND ($7::date IS NULL OR m.created_at<(($7::date+1)::timestamp AT TIME ZONE $8))
      AND ($9::text IS NULL OR s.code ILIKE $9 OR s.display_name ILIKE $9 OR l.code ILIKE $9 OR u.display_name ILIKE $9 OR coalesce(oa.folio,'') ILIKE $9
        OR coalesce(pu.code,'') ILIKE $9 OR coalesce(m.reason,'') ILIKE $9)) k
    WHERE ($10::text IS NULL OR k.kind=$10) AND ($11::uuid IS NULL OR k.unit_id=$11)`;
  return {sql, args: [config.labId, q.warehouse_id ?? null, q.sku_id ?? null, q.lot_id ?? null, q.order_id ?? null, q.dia_desde ?? null,
    q.dia_hasta ?? null, config.laboratoryTimezone, q.q ? `%${q.q}%` : null, q.tipo ?? null, q.unit_id ?? null, ocultos]};
}

export function registrarLecturas({read, config}) {
  // ── Resumen ────────────────────────────────────────────────────────────────────────────────────────────────────
  read('/api/v1/inventario/resumen', LEER, async (c, req, auth) => {
    const q = parse(z.strictObject({dias: z.coerce.number().int().min(1).max(365).optional().default(30)}), req.query ?? {});
    const fecha = await fechaLaboratorio(c, config);
    const costeo = await costeoDe(c, config, auth);
    // D-9 (David, 2026-12-16): quien cuenta a ciegas ve los totales sin los artículos que cuenta (total parcial, con aviso).
    const ocultos = await ocultosPorConteo(c, config, auth);
    const args = [config.labId, fecha, costeo.metodo, ocultos.lista];
    const porEstado = (await c.query(`${POSICIONES_SQL}${PARTES_SQL}
      SELECT state,count(*)::int AS posiciones,count(DISTINCT lot_id)::int AS lotes,sum(v)::text AS valor,
        count(*) FILTER (WHERE unit_cost IS NULL)::int AS sin_costo FROM partes WHERE sku_id<>ALL($4::uuid[]) GROUP BY state`, args)).rows;
    const totales = (await c.query(`${POSICIONES_SQL} SELECT count(*)::int AS posiciones,count(DISTINCT lot_id)::int AS lotes,
        count(*) FILTER (WHERE state='caducado')::int AS vencidas,
        count(*) FILTER (WHERE state IN ('cuarentena','bloqueado','danado'))::int AS retenidas FROM costed WHERE sku_id<>ALL($4::uuid[])`, args)).rows[0];
    const reorden = await reordenSql(c, config, fecha);
    const reordenVisible = reorden.items.filter(r => ocultos.visible(r.sku_id));
    const skus = (await c.query('SELECT count(*) FILTER (WHERE active)::int AS activos,count(*)::int AS total FROM skus WHERE laboratory_id=$1', [config.labId])).rows[0];
    const desde = (await c.query(`SELECT ((clock_timestamp() AT TIME ZONE $1)::date-($2::int-1))::text AS d`, [config.laboratoryTimezone, q.dias])).rows[0].d;
    const merma = (await c.query(`SELECT count(*)::int AS registros,
        ${costeo.metodo ? 'round(sum(lo.quantity*mc.unit_cost),2)::text' : 'NULL::text'} AS valor
      FROM inventory_losses lo ${costeo.metodo ? 'LEFT JOIN inventory_movement_costs($1,$4::text) mc ON mc.movement_id=lo.movement_id' : ''}
      WHERE lo.laboratory_id=$1 AND lo.created_at>=($2::date::timestamp AT TIME ZONE $3) AND lo.sku_id<>ALL($5::uuid[]) ${costeo.metodo ? '' : 'AND $4::text IS NULL'}`,
    [config.labId, desde, config.laboratoryTimezone, costeo.metodo, ocultos.lista])).rows[0];
    const movs = (await c.query(`SELECT count(*)::int AS n FROM stock_movements WHERE laboratory_id=$1 AND created_at>=($2::date::timestamp AT TIME ZONE $3)
        AND sku_id<>ALL($4::uuid[])`, [config.labId, desde, config.laboratoryTimezone, ocultos.lista])).rows[0].n;
    const recientes = (await c.query(`SELECT m.id,${isoText('m.created_at')} AS at,${TIPO_MOVIMIENTO_SQL} AS kind,m.quantity::text AS quantity,m.unit,
        s.code AS sku_code,s.display_name AS sku_name,m.lot_id,l.code AS lot_code,w.code AS warehouse_code,${ORIGEN_MOVIMIENTO_SQL} AS origin
      FROM stock_movements m JOIN skus s ON (s.laboratory_id,s.id)=(m.laboratory_id,m.sku_id) JOIN stock_lots l ON (l.laboratory_id,l.id)=(m.laboratory_id,m.lot_id)
      JOIN warehouses w ON (w.laboratory_id,w.id)=(m.laboratory_id,m.warehouse_id) ${TIPO_MOVIMIENTO_JOINS}
      WHERE m.laboratory_id=$1 AND m.sku_id<>ALL($2::uuid[]) ORDER BY m.created_at DESC,m.id DESC LIMIT 5`, [config.labId, ocultos.lista])).rows;
    const alertas = (await c.query(`SELECT
      (SELECT count(*) FROM inventory_lot_holds WHERE laboratory_id=$1 AND released_at IS NULL AND sku_id<>ALL($2::uuid[]))::int AS retenciones,
      (SELECT count(*) FROM inventory_recalls WHERE laboratory_id=$1 AND status='abierto' AND sku_id<>ALL($2::uuid[]))::int AS recalls_abiertos,
      (SELECT count(*) FROM inventory_counts WHERE laboratory_id=$1 AND status='en_revision')::int AS conteos_en_revision,
      (SELECT count(*) FROM inventory_counts WHERE laboratory_id=$1 AND status='abierto')::int AS conteos_abiertos,
      (SELECT count(*) FROM inventory_purchase_requests WHERE laboratory_id=$1 AND status IN ('abierta','en_aprobacion') AND sku_id<>ALL($2::uuid[]))::int AS solicitudes_en_proceso,
      (SELECT count(*) FROM inventory_purchase_requests WHERE laboratory_id=$1 AND status='en_aprobacion' AND sku_id<>ALL($2::uuid[]))::int AS solicitudes_en_aprobacion,
      (SELECT count(*) FROM inventory_purchase_orders WHERE laboratory_id=$1 AND status IN ('enviada','parcial'))::int AS ordenes_por_recibir,
      (SELECT count(*) FROM stock_reservations WHERE laboratory_id=$1 AND status IN ('reservada','faltante') AND sku_id<>ALL($2::uuid[]))::int AS reservas_activas,
      (SELECT count(*) FROM stock_reservations WHERE laboratory_id=$1 AND status='faltante' AND sku_id<>ALL($2::uuid[]))::int AS reservas_faltantes,
      (SELECT count(*) FROM inventory_open_units WHERE laboratory_id=$1 AND status='abierta' AND sku_id<>ALL($2::uuid[]))::int AS unidades_abiertas,
      (SELECT count(*) FROM inventory_delivery_custody WHERE laboratory_id=$1 AND pending>0 AND sku_id<>ALL($2::uuid[]))::int AS material_por_resolver,
      (SELECT count(*) FROM inventory_delivery_returns WHERE laboratory_id=$1 AND status='registrada' AND sku_id<>ALL($2::uuid[]))::int AS devoluciones_por_recibir,
      (SELECT count(*) FROM inventory_delivery_returns WHERE laboratory_id=$1 AND status='sin_cuantificar' AND sku_id<>ALL($2::uuid[]))::int AS devoluciones_sin_cuantificar,
      (SELECT count(*) FROM inventory_quarantine_items WHERE laboratory_id=$1 AND pending>0 AND sku_id<>ALL($2::uuid[]))::int AS cuarentena_por_evaluar,
      ((SELECT count(*) FROM inventory_delivery_custody WHERE laboratory_id=$1 AND rejected>0 AND sku_id<>ALL($2::uuid[]))
        +(SELECT count(*) FROM inventory_quarantine_items WHERE laboratory_id=$1 AND rejected>0 AND sku_id<>ALL($2::uuid[])))::int AS no_apto_por_baja`, [config.labId, ocultos.lista])).rows[0];
    const compras = labScope(auth, 'inventario.comprar') || verCostos(auth);
    return {lab_date: fecha, periodo: {dias: q.dias, desde},
      costs: {visible: costeo.visibles, method: costeo.metodo, pending: costeo.pendiente},
      totals: {posiciones: totales.posiciones, lotes: totales.lotes, vencidas: totales.vencidas, retenidas: totales.retenidas,
        skus_activos: skus.activos, skus_total: skus.total,
        valor_apto: costeo.metodo ? sumaValor(porEstado, ['disponible', 'reservado', 'cuarentena']) : null,
        valor_perdida: costeo.metodo ? sumaValor(porEstado, ['caducado', 'danado', 'bloqueado']) : null},
      by_state: ESTADOS.map(s => {
        const r = porEstado.find(x => x.state === s);
        return {state: s, posiciones: r?.posiciones ?? 0, lotes: r?.lotes ?? 0, valor: costeo.metodo ? (r?.valor ?? '0.00') : null, sin_costo: r?.sin_costo ?? 0};
      }),
      reorden: {configurado: reorden.configurado, reorden: reordenVisible.filter(r => r.status === 'reorden').length,
        critico: reordenVisible.filter(r => r.status === 'critico').length, puntos: reordenVisible.length},
      merma: {registros: merma.registros, valor: merma.valor},
      movimientos: {periodo: movs},
      recientes,
      alertas: {...alertas, ...(compras ? {} : {solicitudes_en_proceso: null, solicitudes_en_aprobacion: null, ordenes_por_recibir: null})},
      partial_total: ocultos.lista.length > 0};
  });

  // ── Existencias por lote y almacén ───────────────────────────────────────────────────────────────────────────────
  read('/api/v1/inventario/existencias', LEER, async (c, req, auth) => {
    const q = parse(z.strictObject({...EXISTENCIAS_FILTROS, limit: limitParam(500, 200), cursor: cursorParam}), req.query ?? {});
    const fecha = await fechaLaboratorio(c, config);
    const costeo = await costeoDe(c, config, auth);
    const filtros = {route: 'existencias', q: q.q, warehouse_id: q.warehouse_id, sku_id: q.sku_id, lot_id: q.lot_id, estado: q.estado};
    const codec = cursorFor(filtros);
    const cur = codec.decode(q.cursor, [KEY, KEY, KEY]);
    const ocultos = await ocultosPorConteo(c, config, auth);
    const {where, args} = existenciasConsulta(config, fecha, costeo.metodo, q, ocultos.lista);
    const rows = (await c.query(`${POSICIONES_SQL} SELECT ${POSICION_COLS} FROM costed WHERE ${where}
      AND ($10::text IS NULL OR (sku_code,lot_code,warehouse_code)>($10::text,$11::text,$12::text)) ORDER BY sku_code,lot_code,warehouse_code LIMIT $13`,
    [...args, cur?.[0] ?? null, cur?.[1] ?? null, cur?.[2] ?? null, q.limit + 1])).rows;
    const resumen = (await c.query(`${POSICIONES_SQL} SELECT count(*)::int AS total,sum(value_num)::text AS valor,
      count(*) FILTER (WHERE unit_cost IS NULL)::int AS sin_costo FROM costed WHERE ${where}`, args)).rows[0];
    const out = page(rows, q.limit, codec, r => [r.sku_code, r.lot_code, r.warehouse_code]);
    return {lab_date: fecha, costs: {visible: costeo.visibles, method: costeo.metodo, pending: costeo.pendiente},
      total: resumen.total, value_total: costeo.metodo ? resumen.valor ?? '0.00' : null, sin_costo: costeo.metodo ? resumen.sin_costo : null,
      items: out.items.map(r => posicion(r, !!costeo.metodo)), next_cursor: out.next_cursor, partial_total: ocultos.parcial};
  });

  // ── Kardex: libro mayor con el tipo de negocio y el documento de origen de cada movimiento ─────────────────────────────
  read('/api/v1/inventario/kardex', LEER, async (c, req, auth) => {
    const q = parse(z.strictObject({...KARDEX_FILTROS, limit: limitParam(200, 50), cursor: cursorParam}), req.query ?? {});
    const filtros = {route: 'kardex', ...q, limit: undefined, cursor: undefined};
    const codec = cursorFor(filtros);
    const cur = codec.decode(q.cursor, [AT, ID]);
    const ocultos = await ocultosPorConteo(c, config, auth);
    const k = kardexConsulta(config, q, ocultos.lista);
    const rows = (await c.query(`SELECT * FROM (${k.sql}) k WHERE ($${k.args.length + 1}::timestamptz IS NULL OR (k.ts,k.id)<($${k.args.length + 1}::timestamptz,$${k.args.length + 2}::uuid))
      ORDER BY k.ts DESC,k.id DESC LIMIT $${k.args.length + 3}`, [...k.args, cur?.[0] ?? null, cur?.[1] ?? null, q.limit + 1])).rows;
    const out = page(rows, q.limit, codec, r => [r.at_key, r.id], ['at_key', 'ts', 'unit_id']);
    return {items: out.items, next_cursor: out.next_cursor, timezone: config.laboratoryTimezone, partial_total: ocultos.parcial};
  });

  // ── Búsqueda de lotes (recall, almacén móvil, selectores) ───────────────────────────────────────────────────────────
  read('/api/v1/inventario/lotes', LEER, async (c, req, auth) => {
    const q = parse(z.strictObject({q: z.string().trim().max(100).optional(), codigo: z.string().trim().min(1).max(100).optional(), sku_id: uuid.optional(),
      con_existencia: z.enum(['0', '1']).optional(), limit: limitParam(100, 30)}), req.query ?? {});
    const fecha = await fechaLaboratorio(c, config);
    const items = (await c.query(`SELECT l.id,l.code,l.expires_at::text AS expires_at,CASE WHEN isfinite(l.expires_at) THEN (l.expires_at-$6::date) END AS days_to_expiry,
        s.id AS sku_id,s.code AS sku_code,s.display_name AS sku_name,s.unit,
        coalesce((SELECT sum(b.on_hand) FROM stock_balances b WHERE b.laboratory_id=l.laboratory_id AND b.lot_id=l.id),0)::text AS on_hand,
        EXISTS(SELECT 1 FROM inventory_lot_holds h WHERE h.laboratory_id=l.laboratory_id AND h.lot_id=l.id AND h.released_at IS NULL) AS held,
        EXISTS(SELECT 1 FROM inventory_recalls r WHERE r.laboratory_id=l.laboratory_id AND r.lot_id=l.id AND r.status='abierto') AS recall_open
      FROM stock_lots l JOIN skus s ON (s.laboratory_id,s.id)=(l.laboratory_id,l.sku_id)
      WHERE l.laboratory_id=$1 AND ($2::text IS NULL OR l.code ILIKE $2 OR s.code ILIKE $2 OR s.display_name ILIKE $2)
        AND ($3::text IS NULL OR lower(l.code)=lower($3) OR lower(s.code)=lower($3)) AND ($4::uuid IS NULL OR l.sku_id=$4)
        AND ($5::boolean IS NOT TRUE OR EXISTS(SELECT 1 FROM stock_balances b WHERE b.laboratory_id=l.laboratory_id AND b.lot_id=l.id AND b.on_hand>0))
      ORDER BY l.expires_at NULLS LAST,l.code LIMIT $7`, [config.labId, q.q ? `%${q.q}%` : null, q.codigo ?? null, q.sku_id ?? null,
      q.con_existencia === '1', fecha, q.limit])).rows;
    const ocultos = await ocultosPorConteo(c, config, auth);
    return {lab_date: fecha, items: items.filter(r => ocultos.visible(r.sku_id)).map(r => ({...r, days_to_expiry: r.days_to_expiry === null ? null : Number(r.days_to_expiry)})),
      partial_total: ocultos.parcial};
  });

  // ── Detalle de lote: origen, existencias por almacén, kardex con saldos, retenciones, usos y recalls ─────────────────
  read('/api/v1/inventario/lotes/:id', LEER, async (c, req, auth) => {
    const {id} = parse(idParam, req.params);
    const fecha = await fechaLaboratorio(c, config);
    const costeo = await costeoDe(c, config, auth);
    const lot = (await c.query(`SELECT l.id,l.code,l.expires_at::text AS expires_at,CASE WHEN isfinite(l.expires_at) THEN (l.expires_at-$3::date) END AS days_to_expiry,${isoText('l.created_at')} AS created_at,
        s.id AS sku_id,s.code AS sku_code,s.display_name AS sku_name,s.unit,sp.category_code,sp.photo_key
      FROM stock_lots l JOIN skus s ON (s.laboratory_id,s.id)=(l.laboratory_id,l.sku_id)
      LEFT JOIN inventory_sku_profiles sp ON (sp.laboratory_id,sp.sku_id)=(s.laboratory_id,s.id) WHERE l.laboratory_id=$1 AND l.id=$2`, [config.labId, id, fecha])).rows[0];
    if (!lot) throw new ApiError(404, 'NO_ENCONTRADO');
    exigirVisible(await ocultosPorConteo(c, config, auth), lot.sku_id);
    lot.days_to_expiry = lot.days_to_expiry === null ? null : Number(lot.days_to_expiry);
    const posiciones = (await c.query(`${POSICIONES_SQL} SELECT ${POSICION_COLS} FROM costed WHERE lot_id=$4 ORDER BY warehouse_code`,
      [config.labId, fecha, costeo.metodo, id])).rows.map(r => posicion(r, !!costeo.metodo));
    const total = (await c.query('SELECT coalesce(sum(on_hand),0)::text AS q FROM stock_balances WHERE laboratory_id=$1 AND lot_id=$2', [config.labId, id])).rows[0].q;
    const valor = costeo.metodo ? (await c.query(`SELECT sum(round(b.on_hand*lc.unit_cost,2))::text AS v FROM stock_balances b JOIN inventory_lot_costs($1,$3::text) lc ON lc.lot_id=b.lot_id
      WHERE b.laboratory_id=$1 AND b.lot_id=$2 AND b.on_hand>0`, [config.labId, id, costeo.metodo])).rows[0].v : null;
    const kardex = (await c.query(`SELECT m.id,${isoText('m.created_at')} AS at,m.movement_type,${TIPO_MOVIMIENTO_SQL} AS kind,m.quantity::text AS quantity,m.unit,
        w.code AS warehouse_code,u.display_name AS actor,m.reason,${ORIGEN_MOVIMIENTO_SQL} AS origin,
        (sum(m.quantity) OVER w_all - m.quantity)::text AS saldo_anterior,(sum(m.quantity) OVER w_all)::text AS saldo_posterior
        ${costeo.metodo ? ',mc.unit_cost::numeric(14,4)::text AS unit_cost,round(m.quantity*mc.unit_cost,2)::text AS value' : ''}
      FROM stock_movements m JOIN warehouses w ON (w.laboratory_id,w.id)=(m.laboratory_id,m.warehouse_id) JOIN users u ON (u.laboratory_id,u.id)=(m.laboratory_id,m.actor_id)
      ${TIPO_MOVIMIENTO_JOINS} ${costeo.metodo ? 'LEFT JOIN inventory_movement_costs($1,$3::text) mc ON mc.movement_id=m.id' : ''}
      WHERE m.laboratory_id=$1 AND m.lot_id=$2 ${costeo.metodo ? '' : 'AND $3::text IS NULL'}
      WINDOW w_all AS (PARTITION BY m.warehouse_id ORDER BY m.created_at,m.id ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW)
      ORDER BY m.created_at DESC,m.id DESC`, [config.labId, id, costeo.metodo])).rows;
    const origenes = (await c.query(`SELECT sr.id AS reception_id,${isoText('sr.received_at')} AS received_at,sr.reference,w.code AS warehouse_code,
        sum(m.quantity)::text AS quantity,sum(coalesce(cor.q,0))::numeric(14,4)::text AS corrected,${folio('OC', 'po.number')} AS po_folio,sup.name AS supplier
        ${costeo.visibles ? ',max(prl.unit_cost)::text AS purchase_unit_cost' : ''}
      FROM stock_movements m JOIN stock_receptions sr ON (sr.laboratory_id,sr.actor_id,sr.operation_id)=(m.laboratory_id,m.actor_id,m.operation_id)
      JOIN warehouses w ON (w.laboratory_id,w.id)=(sr.laboratory_id,sr.warehouse_id)
      LEFT JOIN inventory_purchase_receipt_lines prl ON (prl.laboratory_id,prl.movement_id)=(m.laboratory_id,m.id)
      LEFT JOIN inventory_purchase_orders po ON (po.laboratory_id,po.id)=(prl.laboratory_id,prl.purchase_order_id)
      LEFT JOIN inventory_suppliers sup ON (sup.laboratory_id,sup.id)=(po.laboratory_id,po.supplier_id)
      LEFT JOIN LATERAL (SELECT sum(cc.quantity) AS q FROM inventory_capture_corrections cc WHERE cc.laboratory_id=m.laboratory_id AND cc.original_movement_id=m.id) cor ON true
      WHERE m.laboratory_id=$1 AND m.lot_id=$2 AND m.movement_type='recepcion'
      GROUP BY sr.id,sr.received_at,sr.reference,w.code,po.number,sup.name ORDER BY sr.received_at`, [config.labId, id])).rows;
    const retenciones = (await c.query(`SELECT h.id,${folio('RET', 'h.number')} AS folio,h.kind,h.reason,w.code AS warehouse_code,${isoText('h.created_at')} AS created_at,
        cu.display_name AS created_by,${isoText('h.released_at')} AS released_at,ru.display_name AS released_by,h.release_reason,h.recall_id
      FROM inventory_lot_holds h LEFT JOIN warehouses w ON (w.laboratory_id,w.id)=(h.laboratory_id,h.warehouse_id)
      JOIN users cu ON (cu.laboratory_id,cu.id)=(h.laboratory_id,h.created_by) LEFT JOIN users ru ON (ru.laboratory_id,ru.id)=(h.laboratory_id,h.released_by)
      WHERE h.laboratory_id=$1 AND h.lot_id=$2 ORDER BY h.created_at DESC`, [config.labId, id])).rows;
    const usos = await usosDeLote(c, config, auth, id);
    const recalls = (await c.query(`SELECT r.id,${folio('RC', 'r.number')} AS folio,r.status,r.severity,r.reason,r.resolution,${isoText('r.opened_at')} AS opened_at,
      ${isoText('r.closed_at')} AS closed_at FROM inventory_recalls r WHERE r.laboratory_id=$1 AND r.lot_id=$2 ORDER BY r.opened_at DESC`, [config.labId, id])).rows;
    // Fuera de las existencias pero a la vista (decisión de David del 2026-10-04): lo recibido sin cuantificar (custodia de
    // Almacén, sin cantidad) y lo entregado a producción aún sin consumir ni resolver (custodia de producción, 040).
    const sinCuantificar = (await c.query(`SELECT r.id,${folio('DEV', 'r.number')} AS folio,r.quantity::text AS registered_quantity,r.unit,oa.folio AS order_folio,
        w.position,${isoText('r.received_at')} AS received_at,u.display_name AS received_by,r.reception_note,${folio('DEV', 'pr.number')} AS parent_folio
      FROM inventory_delivery_returns r JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(r.laboratory_id,r.order_id)
      JOIN works w ON (w.laboratory_id,w.id)=(r.laboratory_id,r.work_id) JOIN users u ON (u.laboratory_id,u.id)=(r.laboratory_id,r.received_by)
      LEFT JOIN inventory_delivery_returns pr ON (pr.laboratory_id,pr.id)=(r.laboratory_id,r.parent_return_id)
      WHERE r.laboratory_id=$1 AND r.lot_id=$2 AND r.status='sin_cuantificar' ORDER BY r.received_at`, [config.labId, id])).rows;
    const enProduccion = (await c.query(`SELECT k.delivery_movement_id,oa.folio AS order_folio,w.position,k.unit,k.assigned::text AS assigned,k.pending::text AS pending,
        k.in_return::text AS in_return,k.rejected::text AS rejected
      FROM inventory_delivery_custody k JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(k.laboratory_id,k.order_id)
      JOIN works w ON (w.laboratory_id,w.id)=(k.laboratory_id,k.work_id)
      WHERE k.laboratory_id=$1 AND k.lot_id=$2 AND k.assigned+k.pending+k.in_return+k.rejected>0 ORDER BY oa.folio,w.position`, [config.labId, id])).rows;
    const alertas = [];
    if (sinCuantificar.length) {
      alertas.push({kind: 'sin_cuantificar', text: `${sinCuantificar.length} devolución(es) recibida(s) sin cuantificar: en Almacén, fuera de existencias hasta medirlas.`});
    }
    if (lot.days_to_expiry !== null && lot.days_to_expiry < 0 && Number(total) > 0) alertas.push({kind: 'caducado', text: `Lote vencido el ${fechaDiaTexto(lot.expires_at)} con existencia: dar de baja.`});
    if (retenciones.some(h => !h.released_at && h.kind === 'cuarentena')) alertas.push({kind: 'cuarentena', text: 'Lote en cuarentena: pendiente de liberación.'});
    if (retenciones.some(h => !h.released_at && h.kind === 'bloqueo')) alertas.push({kind: 'bloqueado', text: 'Lote bloqueado: no disponible para surtido ni consumo.'});
    if (retenciones.some(h => !h.released_at && h.kind === 'danado')) alertas.push({kind: 'danado', text: 'Lote marcado como dañado: pendiente de baja o liberación.'});
    // AUD-36 (David, 2026-10-07): un lote con existencia y sin costo con el método vigente (ninguno de sus costos y su artículo sin
    // costo de referencia, o con la referencia en cero) no vale $0: no suma al valor y se avisa. Solo a quien ve costos.
    if (costeo.metodo && posiciones.some(p => p.unit_cost === null)) alertas.push({kind: 'sin_costo', text: `${SIN_COSTO_LOTE[costeo.metodo]} ${SIN_COSTO_NOTA}`});
    return {lab_date: fecha, costs: {visible: costeo.visibles, method: costeo.metodo, pending: costeo.pendiente},
      lot, total, value: valor, positions: posiciones, origins: origenes, kardex, holds: retenciones, uses: usos.items, uses_summary: usos.resumen,
      patients_visible: verPacientes(auth), recalls, alerts: alertas, unquantified: sinCuantificar, in_production: enProduccion};
  });

  // ── Detalle de artículo ───────────────────────────────────────────────────────────────────────────────────────────
  read('/api/v1/inventario/articulos/:id', LEER, async (c, req, auth) => {
    const {id} = parse(idParam, req.params);
    const fecha = await fechaLaboratorio(c, config);
    const costeo = await costeoDe(c, config, auth);
    const sku = (await articuloBase(c, config, auth, id));
    if (!sku) throw new ApiError(404, 'NO_ENCONTRADO');
    exigirVisible(await ocultosPorConteo(c, config, auth), id);
    const posiciones = (await c.query(`${POSICIONES_SQL} SELECT ${POSICION_COLS} FROM costed WHERE sku_id=$4 ORDER BY expires_at NULLS LAST,lot_code,warehouse_code`,
      [config.labId, fecha, costeo.metodo, id])).rows.map(r => posicion(r, !!costeo.metodo));
    const estados = (await c.query(`${POSICIONES_SQL}${PARTES_SQL}
      SELECT state,sum(q)::numeric(14,4)::text AS qty,sum(v)::text AS valor FROM partes WHERE sku_id=$4 GROUP BY state`, [config.labId, fecha, costeo.metodo, id])).rows;
    const totales = (await c.query(`SELECT coalesce(sum(b.on_hand),0)::text AS on_hand
        ${costeo.metodo ? ',(sum(round(b.on_hand*lc.unit_cost,2)) FILTER (WHERE b.on_hand>0))::text AS valor' : ''}
      FROM stock_balances b ${costeo.metodo ? 'LEFT JOIN inventory_lot_costs($1,$3::text) lc ON lc.lot_id=b.lot_id' : ''}
      WHERE b.laboratory_id=$1 AND b.sku_id=$2 ${costeo.metodo ? '' : 'AND $3::text IS NULL'}`, [config.labId, id, costeo.metodo])).rows[0];
    // AUD-36: las posiciones sin costo no suman al valor y se cuentan aparte; si ninguna posición con existencia tiene costo, el
    // valor es desconocido (null), no $0.
    const sinCosto = costeo.metodo ? posiciones.filter(p => p.unit_cost === null).length : null;
    const movimientos = (await c.query(`SELECT m.id,${isoText('m.created_at')} AS at,${TIPO_MOVIMIENTO_SQL} AS kind,m.quantity::text AS quantity,m.unit,
        m.lot_id,l.code AS lot_code,w.code AS warehouse_code,u.display_name AS actor,${ORIGEN_MOVIMIENTO_SQL} AS origin
      FROM stock_movements m JOIN stock_lots l ON (l.laboratory_id,l.id)=(m.laboratory_id,m.lot_id) JOIN warehouses w ON (w.laboratory_id,w.id)=(m.laboratory_id,m.warehouse_id)
      JOIN users u ON (u.laboratory_id,u.id)=(m.laboratory_id,m.actor_id) ${TIPO_MOVIMIENTO_JOINS}
      WHERE m.laboratory_id=$1 AND m.sku_id=$2 ORDER BY m.created_at DESC,m.id DESC LIMIT 8`, [config.labId, id])).rows;
    const ordenes = (await c.query(`SELECT m.order_id,oa.folio,${verPacientes(auth) ? 'h.patient_reference' : 'NULL::text'} AS patient,d.display_name AS dentist,
        cu.display_name AS customer,(-sum(m.quantity))::text AS net_quantity,max(${isoText('m.created_at')}) AS last_at,
        string_agg(DISTINCT pu.code,', ') AS units
      FROM stock_movements m JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(m.laboratory_id,m.order_id)
      JOIN orders o ON (o.laboratory_id,o.id)=(m.laboratory_id,m.order_id)
      JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
      JOIN dentists d ON (d.laboratory_id,d.id)=(h.laboratory_id,h.requesting_dentist_id) LEFT JOIN customers cu ON (cu.laboratory_id,cu.id)=(o.laboratory_id,o.customer_id)
      LEFT JOIN production_units pu ON (pu.laboratory_id,pu.work_id)=(m.laboratory_id,m.work_id)
      WHERE m.laboratory_id=$1 AND m.sku_id=$2 AND m.movement_type IN ('surtido','consumo','devolucion')
      GROUP BY m.order_id,oa.folio,h.patient_reference,d.display_name,cu.display_name ORDER BY max(m.created_at) DESC LIMIT 20`, [config.labId, id])).rows;
    const reorden = (await reordenSql(c, config, fecha, {skuId: id})).items;
    const compras = (labScope(auth, 'inventario.comprar') || verCostos(auth)) ? (await c.query(`SELECT o.id,${folio('OC', 'o.number')} AS folio,o.status,sup.name AS supplier,
        pl.quantity::text AS quantity,pl.received_qty::text AS received,o.expected_date::text AS expected_date
      FROM inventory_purchase_order_lines pl JOIN inventory_purchase_orders o ON (o.laboratory_id,o.id)=(pl.laboratory_id,pl.purchase_order_id)
      JOIN inventory_suppliers sup ON (sup.laboratory_id,sup.id)=(o.laboratory_id,o.supplier_id)
      WHERE pl.laboratory_id=$1 AND pl.sku_id=$2 AND o.status IN ('borrador','enviada','parcial') ORDER BY o.created_at DESC`, [config.labId, id])).rows : null;
    return {lab_date: fecha, costs: {visible: costeo.visibles, method: costeo.metodo, pending: costeo.pendiente}, sku,
      totals: {on_hand: totales.on_hand, value: costeo.metodo ? totales.valor ?? (sinCosto ? null : '0.00') : null, sin_costo: sinCosto,
        lots: new Set(posiciones.map(p => p.lot.id)).size},
      by_state: ESTADOS.map(s => ({state: s, qty: estados.find(e => e.state === s)?.qty ?? '0.0000', valor: costeo.metodo ? estados.find(e => e.state === s)?.valor ?? '0.00' : null})),
      positions: posiciones, movements: movimientos, orders: ordenes, patients_visible: verPacientes(auth), reorder: reorden, purchases: compras};
  });

  // ── Valor de inventario (inventario.costos; método de costeo configurado) ───────────────────────────────────────────
  // Procedencia de los costos (punto 7 de la autorización del 2026-10-04). Cada movimiento tiene su costo congelado al
  // registrarse (042) por método; aquí se clasifica su base sin recalcularla:
  // · documento: costo de la compra que lo respalda (recepción con documento de compra);
  // · referencia: costo de referencia (o estándar) vigente al registrar el movimiento, congelado entonces;
  // · derivado: promedio ponderado del artículo al registrarse;
  // · heredado: la devolución toma el costo de la entrega de la que vuelve;
  // · desconocido: sin costo; nunca se toma como cero y no suma valor.
  read('/api/v1/inventario/costos/procedencia', [COSTOS], async (c, req, auth) => {
    const metodo = await metodoCosteo(c, config, auth);
    if (!metodo) return {method: null, classes: [], unknown: [], stock: []};
    const ocultos = await ocultosPorConteo(c, config, auth);
    const clase = `CASE WHEN s.unit_cost IS NULL OR s.source='sin_costo' THEN 'desconocido'
      WHEN s.source='compra' THEN 'documento' WHEN s.source='entrega' THEN 'heredado' WHEN s.source='promedio' THEN 'derivado' ELSE 'referencia' END`;
    const base = `WITH s AS (SELECT x.movement_id,m.movement_type,m.quantity,m.created_at,m.sku_id,m.lot_id,
        CASE $2::text WHEN 'estandar' THEN x.cost_estandar WHEN 'promedio_ponderado' THEN x.cost_promedio ELSE x.cost_lote END AS unit_cost,
        CASE $2::text WHEN 'estandar' THEN x.source_estandar WHEN 'promedio_ponderado' THEN x.source_promedio ELSE x.source_lote END AS source
      FROM inventory_movement_cost_snapshots x JOIN stock_movements m ON (m.laboratory_id,m.id)=(x.laboratory_id,x.movement_id)
      WHERE x.laboratory_id=$1 AND m.sku_id<>ALL($3::uuid[]))`;
    const clases = (await c.query(`${base} SELECT ${clase} AS clase,count(*)::int AS movimientos,
        round(sum(abs(s.quantity)*s.unit_cost),2)::text AS valor_movido FROM s GROUP BY 1 ORDER BY 1`, [config.labId, metodo, ocultos.lista])).rows;
    const desconocidos = (await c.query(`${base} SELECT s.movement_id,${isoText('s.created_at')} AS at,s.movement_type,s.quantity::text AS quantity,sk.code AS sku_code,
        l.code AS lot_code FROM s JOIN skus sk ON (sk.laboratory_id,sk.id)=($1,s.sku_id) JOIN stock_lots l ON (l.laboratory_id,l.id)=($1,s.lot_id)
      WHERE ${clase}='desconocido' ORDER BY s.created_at DESC LIMIT 50`, [config.labId, metodo, ocultos.lista])).rows;
    // Existencia actual por fuente del costo con que se valora (inventory_lot_costs).
    const existencia = (await c.query(`SELECT lc.cost_source AS source,count(*)::int AS posiciones,round(sum(b.on_hand*lc.unit_cost),2)::text AS valor
      FROM stock_balances b JOIN inventory_lot_costs($1,$2::text) lc ON lc.lot_id=b.lot_id WHERE b.laboratory_id=$1 AND b.on_hand>0 AND b.sku_id<>ALL($3::uuid[]) GROUP BY 1 ORDER BY 1`,
    [config.labId, metodo, ocultos.lista])).rows;
    return {method: metodo, classes: clases, unknown: desconocidos, stock: existencia, partial_total: ocultos.lista.length > 0};
  });

  read('/api/v1/inventario/valor', [COSTOS], async (c, req, auth) => {
    const q = parse(z.strictObject({orden: z.enum(['valor', 'codigo']).optional().default('valor')}), req.query ?? {});
    const metodo = await metodoCosteo(c, config, auth);
    if (!metodo) fail(409, 'CONFIGURACION_PENDIENTE', 'el laboratorio no ha configurado inventario.costeo (método de costeo)');
    const fecha = await fechaLaboratorio(c, config);
    const ocultos = await ocultosPorConteo(c, config, auth);
    const args = [config.labId, fecha, metodo];
    const conOcultos = [...args, ocultos.lista];
    const estados = (await c.query(`${POSICIONES_SQL}${PARTES_SQL}
      SELECT state,sum(v)::text AS valor,count(*)::int AS posiciones FROM partes WHERE sku_id<>ALL($4::uuid[]) GROUP BY state`, conOcultos)).rows;
    const almacenes = (await c.query(`${POSICIONES_SQL} SELECT warehouse_id,warehouse_code,warehouse_name,warehouse_kind,sum(value_num)::text AS valor,
      count(DISTINCT sku_id)::int AS skus,count(*)::int AS posiciones FROM costed WHERE sku_id<>ALL($4::uuid[])
      GROUP BY warehouse_id,warehouse_code,warehouse_name,warehouse_kind ORDER BY warehouse_code`, conOcultos)).rows;
    const articulos = (await c.query(valorPorArticuloSql({valor: 'valor DESC NULLS LAST,s.code', codigo: 's.code'}[q.orden]), args)).rows;
    const total = (await c.query(`${POSICIONES_SQL} SELECT sum(value_num)::text AS valor,count(*) FILTER (WHERE unit_cost IS NULL)::int AS sin_costo FROM costed
      WHERE sku_id<>ALL($4::uuid[])`, conOcultos)).rows[0];
    // Lo surtido sigue siendo inventario mientras no se consume: valor en custodia de producción (inventario en proceso),
    // al costo de su entrega. Se informa aparte de las existencias de almacén (no se suma a ellas).
    const custodia = (await c.query(`SELECT round(sum(open_qty*unit_cost),2)::text AS valor,count(*)::int AS entregas,count(*) FILTER (WHERE unit_cost IS NULL)::int AS sin_costo
      FROM inventory_custody_value($1,$2::text) WHERE sku_id<>ALL($3::uuid[])`, [config.labId, metodo, ocultos.lista])).rows[0];
    const sumar = s => sumaValor(estados, s);
    return {lab_date: fecha, method: metodo, totals: {apto: sumar(['disponible', 'reservado', 'cuarentena']), perdida: sumar(['caducado', 'danado', 'bloqueado']),
      total: total.valor ?? '0.00', posiciones_sin_costo: total.sin_costo,
      en_custodia: {valor: custodia.valor ?? '0.00', entregas: custodia.entregas, sin_costo: custodia.sin_costo}},
      by_state: ESTADOS.map(s => ({state: s, valor: estados.find(e => e.state === s)?.valor ?? '0.00', posiciones: estados.find(e => e.state === s)?.posiciones ?? 0})),
      by_warehouse: almacenes,
      by_article: articulos.filter(a => ocultos.visible(a.id)).map(a => ({...a, valor: a.valor === null ? null : String(a.valor)})),
      partial_total: ocultos.parcial};
  });

  // ── Reportes del periodo ─────────────────────────────────────────────────────────────────────────────────────────
  read('/api/v1/inventario/reportes', LEER, async (c, req, auth) => {
    const q = parse(z.strictObject({dia_desde: dia.optional(), dia_hasta: dia.optional()}), req.query ?? {});
    const fecha = await fechaLaboratorio(c, config);
    const desde = q.dia_desde ?? (await c.query('SELECT ($1::date-29)::text AS d', [fecha])).rows[0].d;
    const hasta = q.dia_hasta ?? fecha;
    if (desde > hasta) fail(400, 'DATOS_INVALIDOS', 'rango de días invertido');
    const costeo = await costeoDe(c, config, auth);
    // D-9 (David, 2026-12-16): quien cuenta a ciegas ve los totales y listas del periodo sin los artículos que cuenta.
    const ocultos = await ocultosPorConteo(c, config, auth);
    const rango = `m.created_at>=($2::date::timestamp AT TIME ZONE $4) AND m.created_at<(($3::date+1)::timestamp AT TIME ZONE $4)`;
    const porTipo = (await c.query(`SELECT k.kind,count(*)::int AS movimientos FROM (SELECT ${TIPO_MOVIMIENTO_SQL} AS kind FROM stock_movements m ${TIPO_MOVIMIENTO_JOINS}
      WHERE m.laboratory_id=$1 AND ${rango} AND m.sku_id<>ALL($5::uuid[])) k GROUP BY k.kind ORDER BY count(*) DESC`,
    [config.labId, desde, hasta, config.laboratoryTimezone, ocultos.lista])).rows;
    // Material cargado a trabajos por artículo en su propia unidad (nunca se suman unidades distintas): cargos de
    // inventory_material_charges (042): consumo directo y desde custodia, pérdidas y bajas de custodia y la parte de la merma de un
    // disco que le toca a cada trabajo (D13, 278). Entregar a la custodia
    // (surtir) no es consumo.
    const rangoCh = `ch.at>=($2::date::timestamp AT TIME ZONE $4) AND ch.at<(($3::date+1)::timestamp AT TIME ZONE $4)`;
    const consumo = (await c.query(`SELECT s.id AS sku_id,s.code,s.display_name AS name,s.unit,sum(ch.quantity)::numeric(14,4)::text AS net_quantity,
        count(DISTINCT ch.order_id)::int AS orders ${costeo.metodo ? ',round(sum(ch.quantity*ch.unit_cost),2)::text AS valor' : ''}
      FROM inventory_material_charges($1,$5::text,NULL) ch JOIN skus s ON (s.laboratory_id,s.id)=($1,ch.sku_id)
      WHERE ${rangoCh} AND ch.sku_id<>ALL($6::uuid[]) GROUP BY s.id,s.code,s.display_name,s.unit ORDER BY ${costeo.metodo ? 'sum(ch.quantity*ch.unit_cost) DESC NULLS LAST' : 's.code'}`,
    [config.labId, desde, hasta, config.laboratoryTimezone, costeo.metodo, ocultos.lista])).rows;
    // Costo de material por orden (costos) y margen ilustrativo contra el importe congelado (solo con economía de órdenes).
    const economia = labScope(auth, 'ordenes.economia') || labScope(auth, 'finanzas.leer');
    const porOrden = costeo.metodo ? (await c.query(`SELECT ch.order_id,oa.folio,round(sum(ch.quantity*ch.unit_cost),2)::text AS costo_material,
        count(DISTINCT ch.work_id)::int AS trabajos,${economia ? 'oa.amount::text' : 'NULL::text'} AS importe,
        ${economia ? 'CASE WHEN oa.amount IS NULL THEN NULL ELSE round(oa.amount-sum(ch.quantity*ch.unit_cost),2)::text END' : 'NULL::text'} AS margen,
        ${economia ? 'CASE WHEN coalesce(oa.amount,0)=0 THEN NULL ELSE round((oa.amount-sum(ch.quantity*ch.unit_cost))/oa.amount*100,1)::text END' : 'NULL::text'} AS margen_pct,
        (bool_or(ch.unit_cost IS NULL) OR EXISTS(SELECT 1 FROM inventory_delivery_custody k WHERE k.laboratory_id=$1 AND k.order_id=ch.order_id
          AND k.assigned+k.pending+k.in_return+k.rejected>0 AND k.sku_id<>ALL($6::uuid[]))) AS costo_incompleto
      FROM inventory_material_charges($1,$5::text,NULL) ch JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=($1,ch.order_id)
      WHERE ${rangoCh} AND ch.sku_id<>ALL($6::uuid[]) GROUP BY ch.order_id,oa.folio,oa.amount ORDER BY sum(ch.quantity*ch.unit_cost) DESC NULLS LAST LIMIT 50`,
    [config.labId, desde, hasta, config.laboratoryTimezone, costeo.metodo, ocultos.lista])).rows : null;
    // D13 (278): de la merma, lo que se repartió a las órdenes al cerrar un disco ya está en «material cargado a trabajos» y en el
    // costo de cada orden; se dice aparte para no sumarlo dos veces.
    const mermas = (await c.query(`SELECT lo.reason_code,t.label,count(*)::int AS registros ${costeo.metodo ? ',round(sum(lo.quantity*mc.unit_cost),2)::text AS valor' : ''}
      FROM inventory_losses lo JOIN stock_movements m ON (m.laboratory_id,m.id)=(lo.laboratory_id,lo.movement_id)
      JOIN tech_catalog_items t ON (t.laboratory_id,t.catalog_key,t.code)=(lo.laboratory_id,lo.reason_catalog,lo.reason_code)
      ${costeo.metodo ? 'LEFT JOIN inventory_movement_costs($1,$5::text) mc ON mc.movement_id=lo.movement_id' : ''}
      WHERE lo.laboratory_id=$1 AND ${rango} AND lo.sku_id<>ALL($6::uuid[]) ${costeo.metodo ? '' : 'AND $5::text IS NULL'} GROUP BY lo.reason_code,t.label ORDER BY count(*) DESC`,
    [config.labId, desde, hasta, config.laboratoryTimezone, costeo.metodo, ocultos.lista])).rows;
    const mermaRepartida = (await c.query(`SELECT coalesce(sum(x.n),0)::int AS registros,${costeo.metodo ? 'round(sum(x.v),2)::text' : 'NULL::text'} AS valor
      FROM (SELECT 1 AS n,${costeo.metodo ? 'r.q*mc.unit_cost' : 'NULL::numeric'} AS v FROM inventory_losses lo JOIN stock_movements m ON (m.laboratory_id,m.id)=(lo.laboratory_id,lo.movement_id)
        JOIN LATERAL (SELECT sum(a.quantity) AS q FROM inventory_loss_allocations a WHERE a.laboratory_id=lo.laboratory_id AND a.loss_id=lo.id) r ON r.q IS NOT NULL
        ${costeo.metodo ? 'LEFT JOIN inventory_movement_costs($1,$5::text) mc ON mc.movement_id=lo.movement_id' : ''}
        WHERE lo.laboratory_id=$1 AND ${rango} AND lo.sku_id<>ALL($6::uuid[]) ${costeo.metodo ? '' : 'AND $5::text IS NULL'}) x`,
    [config.labId, desde, hasta, config.laboratoryTimezone, costeo.metodo, ocultos.lista])).rows[0];
    // Diferencias entre lo estimado y lo consumido del periodo (D20): solicitudes por causa y estado, y consumo superior a lo
    // estimado por motivo del catálogo (cantidades en su unidad, por artículo).
    const rangoDif = `d.requested_at>=($2::date::timestamp AT TIME ZONE $4) AND d.requested_at<(($3::date+1)::timestamp AT TIME ZONE $4)`;
    const diferencias = (await c.query(`SELECT d.cause,d.status,count(*)::int AS registros,count(DISTINCT d.order_id)::int AS orders FROM inventory_demand_differences d
      WHERE d.laboratory_id=$1 AND ${rangoDif} AND d.sku_id<>ALL($5::uuid[]) GROUP BY d.cause,d.status ORDER BY d.cause,d.status`,
    [config.labId, desde, hasta, config.laboratoryTimezone, ocultos.lista])).rows;
    const superior = (await c.query(`SELECT co.excess_reason_code AS reason_code,t.label,s.code AS sku_code,s.unit,count(*)::int AS registros,
        sum(co.excess_quantity)::numeric(14,4)::text AS quantity,count(DISTINCT co.order_id)::int AS orders
      FROM inventory_consumptions co JOIN skus s ON (s.laboratory_id,s.id)=(co.laboratory_id,co.sku_id)
      JOIN tech_catalog_items t ON (t.laboratory_id,t.catalog_key,t.code)=(co.laboratory_id,co.excess_reason_catalog,co.excess_reason_code)
      WHERE co.laboratory_id=$1 AND co.excess_quantity>0 AND co.created_at>=($2::date::timestamp AT TIME ZONE $4) AND co.created_at<(($3::date+1)::timestamp AT TIME ZONE $4)
        AND co.sku_id<>ALL($5::uuid[])
      GROUP BY co.excess_reason_code,t.label,s.code,s.unit ORDER BY t.label,s.code`, [config.labId, desde, hasta, config.laboratoryTimezone, ocultos.lista])).rows;
    // Cobertura duplicada vigente: diferencias aceptadas que un consumo posterior contradijo (D25: se ratifican o revocan en Diferencias). Es un estado de
    // la línea, no un movimiento del periodo: se lista mientras dure, para que el motivo del consumo no la oculte.
    const duplicada = (await c.query(`SELECT oa.folio,w.position,s.code AS sku_code,s.unit,ml.accepted::text AS accepted,ml.accepted_effective::text AS accepted_effective,
        ml.duplicated::text AS duplicated
      FROM (SELECT DISTINCT d.work_id,d.sku_id FROM inventory_demand_differences d JOIN works w ON (w.laboratory_id,w.id)=(d.laboratory_id,d.work_id)
        WHERE d.laboratory_id=$1 AND d.status='aceptada' AND d.work_revision=w.work_revision AND d.sku_id<>ALL($2::uuid[])) x
      JOIN works w ON (w.laboratory_id,w.id)=($1,x.work_id) JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(w.laboratory_id,w.order_id)
      JOIN skus s ON (s.laboratory_id,s.id)=($1,x.sku_id) CROSS JOIN LATERAL inventory_material_line($1,x.work_id,x.sku_id) ml
      WHERE ml.duplicated>0 ORDER BY oa.folio,w.position,s.code LIMIT 200`, [config.labId, ocultos.lista])).rows;
    let valor = null;
    if (costeo.metodo) {
      const args = [config.labId, fecha, costeo.metodo, ocultos.lista];
      const est = (await c.query(`${POSICIONES_SQL}${PARTES_SQL}
        SELECT state,sum(v)::text AS valor FROM partes WHERE sku_id<>ALL($4::uuid[]) GROUP BY state`, args)).rows;
      const alm = (await c.query(`${POSICIONES_SQL} SELECT warehouse_code,warehouse_name,sum(value_num)::text AS valor,count(DISTINCT sku_id)::int AS skus
        FROM costed WHERE sku_id<>ALL($4::uuid[]) GROUP BY warehouse_code,warehouse_name ORDER BY warehouse_code`, args)).rows;
      const custodia = (await c.query('SELECT round(sum(open_qty*unit_cost),2)::text AS valor FROM inventory_custody_value($1,$2::text) WHERE sku_id<>ALL($3::uuid[])',
        [config.labId, costeo.metodo, ocultos.lista])).rows[0];
      valor = {al: fecha, alcance: 'existencia_actual', en_custodia: custodia.valor ?? '0.00',
        apto: sumaValor(est, ['disponible', 'reservado', 'cuarentena']), perdida: sumaValor(est, ['caducado', 'danado', 'bloqueado']),
        total: sumaValor(est, ESTADOS), by_state: ESTADOS.map(s => ({state: s, valor: est.find(e => e.state === s)?.valor ?? '0.00'})), by_warehouse: alm};
    }
    return {lab_date: fecha, periodo: {desde, hasta, timezone: config.laboratoryTimezone},
      costs: {visible: costeo.visibles, method: costeo.metodo, pending: costeo.pendiente}, economy_visible: economia,
      movimientos_por_tipo: porTipo, consumo_por_articulo: consumo, costo_por_orden: porOrden, merma_por_motivo: mermas, merma_repartida: mermaRepartida, valor,
      diferencias: {por_causa: diferencias, consumo_superior: superior, cobertura_duplicada: duplicada}, partial_total: ocultos.lista.length > 0};
  });

  // ── Opciones de formularios (almacenes, artículos, unidades, categorías, motivos, estaciones, personal, proveedores) ──
  read('/api/v1/inventario/catalogos', LEER, async (c) => {
    const almacenes = (await c.query(`SELECT w.id,w.code,w.display_name AS name,w.active,wp.kind FROM warehouses w
      LEFT JOIN inventory_warehouse_profiles wp ON (wp.laboratory_id,wp.warehouse_id)=(w.laboratory_id,w.id) WHERE w.laboratory_id=$1 ORDER BY w.active DESC,w.code`, [config.labId])).rows;
    const ubicaciones = (await c.query('SELECT id,warehouse_id,code,label FROM inventory_locations WHERE laboratory_id=$1 AND active ORDER BY warehouse_id,code', [config.labId])).rows;
    const articulos = (await c.query(`SELECT s.id,s.code,s.display_name AS name,s.unit,s.active,sp.yield_per_unit::text AS yield_per_unit,sp.yield_label,sp.purchase_unit,
      sp.purchase_factor::text AS purchase_factor,coalesce(sp.whole_units,false) AS whole_units FROM skus s LEFT JOIN inventory_sku_profiles sp ON (sp.laboratory_id,sp.sku_id)=(s.laboratory_id,s.id)
      WHERE s.laboratory_id=$1 ORDER BY s.active DESC,s.code`, [config.labId])).rows;
    const catalogo = async key => (await c.query('SELECT code,label,description,active FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key=$2 ORDER BY ordinal,code',
      [config.labId, key])).rows;
    const estaciones = (await c.query('SELECT id,code,label,kind FROM stations WHERE laboratory_id=$1 AND active ORDER BY ordinal,code', [config.labId])).rows;
    const personal = (await c.query(`SELECT id,employee_code AS code,display_name AS name,operational_roles AS roles FROM staff_members WHERE laboratory_id=$1 AND active
      ORDER BY display_name`, [config.labId])).rows;
    const proveedores = (await c.query('SELECT id,code,name,active FROM inventory_suppliers WHERE laboratory_id=$1 ORDER BY active DESC,name', [config.labId])).rows;
    // Productos del catálogo (versión vigente): un requisito técnico de cantidad mínima se define por producto (D20).
    const productos = (await c.query(`SELECT i.id,cv.display_name AS name,i.category,cv.enabled AS active FROM catalog_items i
      JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(i.laboratory_id,i.id,i.current_version) WHERE i.laboratory_id=$1 ORDER BY cv.display_name`,
    [config.labId])).rows;
    return {almacenes, ubicaciones, articulos, unidades: await catalogo('unidades'), categorias: await catalogo('categorias_inventario'),
      motivos_merma: await catalogo('motivos_merma'), motivos_consumo_adicional: await catalogo('motivos_consumo_adicional'), estaciones, personal, proveedores,
      productos, default_warehouse_id: await almacenPredeterminado(c, config)};
  });
}

// Suma exacta (en JS solo se concatenan resultados de PostgreSQL con BigInt escalado a centavos).
export function sumaValor(filas, estados) {
  let total = 0n, alguno = false;
  for (const f of filas) {
    if (!estados.includes(f.state) || f.valor === null || f.valor === undefined) continue;
    alguno = true;
    const [ent, dec = ''] = String(f.valor).replace('-', '').split('.');
    const v = BigInt(ent + dec.padEnd(2, '0').slice(0, 2)) * (String(f.valor).startsWith('-') ? -1n : 1n);
    total += v;
  }
  if (!alguno) return '0.00';
  const neg = total < 0n, abs = neg ? -total : total, s = abs.toString().padStart(3, '0');
  return `${neg ? '-' : ''}${s.slice(0, -2)}.${s.slice(-2)}`;
}

// Usos de un lote en órdenes, agrupados por orden y trabajo. «neto» es lo que salió del almacén hacia el trabajo (surtido y
// consumo directo, menos lo devuelto); de eso, «consumo» es lo consumido (directo o desde lo entregado) y «en_custodia» lo
// que sigue entregado sin consumir ni resolver. Las estaciones son las de sus consumos.
export async function usosDeLote(c, config, auth, lotId) {
  const pacientes = verPacientes(auth);
  const items = (await c.query(`SELECT m.order_id,oa.folio,m.work_id,pu.id AS unit_id,pu.code AS unit_code,${pacientes ? 'h.patient_reference' : 'NULL::text'} AS patient,
      d.display_name AS dentist,cu.id AS customer_id,cu.display_name AS customer,cu.kind AS customer_kind,
      (-sum(m.quantity) FILTER (WHERE m.movement_type='surtido'))::text AS surtido,
      (SELECT sum(co.quantity) FROM inventory_consumptions_net co WHERE co.laboratory_id=$1 AND co.lot_id=$2 AND co.work_id=m.work_id)::numeric(14,4)::text AS consumo,
      (SELECT sum(k.assigned+k.pending+k.in_return+k.rejected) FROM inventory_delivery_custody k WHERE k.laboratory_id=$1 AND k.lot_id=$2
        AND k.work_id=m.work_id)::numeric(14,4)::text AS en_custodia,
      (sum(m.quantity) FILTER (WHERE m.movement_type='devolucion'))::text AS devuelto,(-sum(m.quantity))::text AS neto,min(m.unit) AS unit,
      max(${isoText('m.created_at')}) AS last_at,
      (SELECT string_agg(DISTINCT st.label,', ') FROM inventory_consumptions co JOIN stations st ON (st.laboratory_id,st.id)=(co.laboratory_id,co.station_id)
        WHERE co.laboratory_id=$1 AND co.lot_id=$2 AND co.work_id=m.work_id) AS stations
    FROM stock_movements m JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(m.laboratory_id,m.order_id)
    JOIN orders o ON (o.laboratory_id,o.id)=(m.laboratory_id,m.order_id)
    JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
    JOIN dentists d ON (d.laboratory_id,d.id)=(h.laboratory_id,h.requesting_dentist_id) LEFT JOIN customers cu ON (cu.laboratory_id,cu.id)=(o.laboratory_id,o.customer_id)
    LEFT JOIN production_units pu ON (pu.laboratory_id,pu.work_id)=(m.laboratory_id,m.work_id)
    WHERE m.laboratory_id=$1 AND m.lot_id=$2 AND m.movement_type IN ('surtido','consumo','devolucion')
    GROUP BY m.order_id,oa.folio,m.work_id,pu.id,pu.code,h.patient_reference,d.display_name,cu.id,cu.display_name,cu.kind ORDER BY max(m.created_at) DESC`,
  [config.labId, lotId])).rows;
  // El número de pacientes sale de la referencia del paciente: como el detalle, solo para quien lee órdenes (`verPacientes`).
  const resumen = (await c.query(`SELECT count(DISTINCT m.order_id)::int AS ordenes,count(DISTINCT o.customer_id)::int AS clientes,
      ${pacientes ? 'count(DISTINCT (h.patient_reference,o.customer_id))::int' : 'NULL::int'} AS pacientes,coalesce(-sum(m.quantity),0)::text AS neto
    FROM stock_movements m JOIN orders o ON (o.laboratory_id,o.id)=(m.laboratory_id,m.order_id)
    JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
    WHERE m.laboratory_id=$1 AND m.lot_id=$2 AND m.movement_type IN ('surtido','consumo','devolucion')`, [config.labId, lotId])).rows[0];
  return {items, resumen};
}

export async function articuloBase(c, config, auth, id) {
  const costos = verCostos(auth);
  const r = (await c.query(`SELECT s.id,s.code,s.display_name AS name,s.unit,s.active,sp.category_code,ct.label AS category_label,sp.presentation,sp.storage,
      sp.purchase_unit,sp.purchase_factor::text AS purchase_factor,${costos ? 'sp.reference_cost::text' : 'NULL::text'} AS reference_cost,
      sp.default_supplier_id,sup.name AS default_supplier,sp.yield_per_unit::text AS yield_per_unit,sp.yield_label,coalesce(sp.whole_units,false) AS whole_units,sp.photo_key,sp.notes,
      coalesce(sp.revision,0)::text AS profile_revision,
      EXISTS(SELECT 1 FROM recipes rc JOIN recipe_lines l ON (l.laboratory_id,l.catalog_item_id,l.catalog_item_version,l.recipe_version)
        =(rc.laboratory_id,rc.catalog_item_id,rc.catalog_item_version,rc.current_recipe_version) WHERE rc.laboratory_id=s.laboratory_id AND l.sku_id=s.id) AS in_recipe
    FROM skus s LEFT JOIN inventory_sku_profiles sp ON (sp.laboratory_id,sp.sku_id)=(s.laboratory_id,s.id)
    LEFT JOIN tech_catalog_items ct ON (ct.laboratory_id,ct.catalog_key,ct.code)=(sp.laboratory_id,sp.category_catalog,sp.category_code)
    LEFT JOIN inventory_suppliers sup ON (sup.laboratory_id,sup.id)=(sp.laboratory_id,sp.default_supplier_id)
    WHERE s.laboratory_id=$1 AND s.id=$2`, [config.labId, id])).rows[0];
  if (r) r.costs_visible = costos;
  // AUD-16 (David, 2026-10-06; H-91): en el rendimiento manda la receta (D7); el del artículo es un valor sugerido al crear recetas.
  // Aviso sin bloqueo: recetas vigentes (versión vigente del producto habilitado) cuya línea de este artículo declara un rendimiento
  // distinto del de su ficha. Sin rendimiento en la ficha no hay con qué comparar.
  if (r) {
    r.yield_mismatches = r.yield_per_unit === null ? [] : (await c.query(`SELECT ci.id AS catalog_item_id,cv.display_name AS product,l.yield_pieces::text AS yield_pieces,
        rc.current_recipe_version::text AS recipe_version
      FROM catalog_items ci JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(ci.laboratory_id,ci.id,ci.current_version)
      JOIN recipes rc ON (rc.laboratory_id,rc.catalog_item_id,rc.catalog_item_version)=(ci.laboratory_id,ci.id,ci.current_version)
      JOIN recipe_lines l ON (l.laboratory_id,l.catalog_item_id,l.catalog_item_version,l.recipe_version)=(rc.laboratory_id,rc.catalog_item_id,rc.catalog_item_version,rc.current_recipe_version)
      WHERE ci.laboratory_id=$1 AND cv.enabled AND l.sku_id=$2 AND l.yield_pieces IS NOT NULL AND l.yield_pieces<>$3::numeric
      ORDER BY cv.display_name,l.line`, [config.labId, id, r.yield_per_unit])).rows;
  }
  return r ?? null;
}
