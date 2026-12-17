import {randomUUID} from 'node:crypto';
import {ApiError} from '../security.js';
import {reintentarFaltantes} from './espera-material.js';
import {labScope, currentSettings, requireSettings, fail, notify, marcarLeidoParaTodos} from '../comun.js';

// Dominio del módulo Inventarios (migración 026). Reglas comunes:
//  - El saldo solo cambia por stock_movements (el disparador heredado mantiene stock_balances). Cada movimiento que crea
//    este módulo queda ligado a un hecho propio (transferencia, merma, consumo, ajuste de conteo, recepción contra OC).
//  - Bloqueo de inventario en ORDEN GLOBAL (sku_id, warehouse_id) ascendente, compatible con el orden heredado
//    (inventory.js: un almacén, SKU ascendente): advisory locks por clave y, después, filas de saldo por (sku, lote, almacén).
//  - Elegibilidad de un lote para salir hacia producción: vencimiento conocido y vigente a la fecha del laboratorio (misma
//    regla que 016/stock-availability.js) y SIN retención activa en ese almacén (026).
//  - E, C y L por clave (laboratorio, almacén, SKU) con la definición heredada, excluyendo además los lotes retenidos.
//  - Cantidades y dinero como texto; aritmética en numeric de PostgreSQL.

export const MODULO = 'inventarios';
export const LEER = ['inventario.leer'];
export const COSTOS = 'inventario.costos';
export const verCostos = auth => labScope(auth, COSTOS);
export const verPacientes = auth => labScope(auth, 'ordenes.leer');

// Folios legibles a partir de las columnas identity (solo presentación).
// El ancho (5) es un mínimo: lpad truncaría un número más largo.
export const folio = (prefix, column) => `('${prefix}-'||lpad((${column})::text,greatest(5,length((${column})::text)),'0'))`;

// Fecha del laboratorio (zona IANA configurada) evaluada en PostgreSQL.
export async function fechaLaboratorio(c, config) {
  return (await c.query('SELECT (clock_timestamp() AT TIME ZONE $1)::date::text AS d', [config.laboratoryTimezone])).rows[0].d;
}

// Método de costeo vigente o null. Quien no tiene inventario.costos nunca recibe costos (null sin consultar).
export async function metodoCosteo(c, config, auth) {
  if (auth && !verCostos(auth)) return null;
  return (await currentSettings(c, config, 'inventario.costeo'))?.payload?.metodo ?? null;
}
export async function ajustesOpcionales(c, config, scope) {
  return (await currentSettings(c, config, scope))?.payload ?? null;
}
export async function ajustesRequeridos(c, config, scope) {
  return (await requireSettings(c, config, scope)).payload;
}

// ── Estado derivado de una posición (lote × almacén) ─────────────────────────────────────────────────────────────
// $lab y $fecha son índices de parámetros. Prioridad: caducado > bloqueado > dañado > cuarentena > disponible.
// Un almacén de tipo cuarentena (041) retiene todo lo que tiene: está en evaluación de Calidad o pendiente de baja.
const holdExists = (lab, kind, lot = 'b.lot_id', wh = 'b.warehouse_id') => `EXISTS(SELECT 1 FROM inventory_lot_holds h WHERE h.laboratory_id=${lab}
  AND h.lot_id=${lot} AND h.released_at IS NULL AND (h.warehouse_id IS NULL OR h.warehouse_id=${wh})${kind ? ` AND h.kind='${kind}'` : ''})`;
export const enCuarentenaSql = (lab, wh) => `EXISTS(SELECT 1 FROM inventory_warehouse_profiles wq WHERE wq.laboratory_id=${lab} AND wq.warehouse_id=${wh}
  AND wq.kind='cuarentena')`;
export const heldSql = (lab, lot, wh) => `(${holdExists(lab, null, lot, wh)} OR ${enCuarentenaSql(lab, wh)})`;
export const estadoSql = (lab, fecha, lot = 'b.lot_id', wh = 'b.warehouse_id', expires = 'l.expires_at') => `CASE
  WHEN ${expires} IS NOT NULL AND ${expires}<${fecha}::date THEN 'caducado'
  WHEN ${holdExists(lab, 'bloqueo', lot, wh)} THEN 'bloqueado'
  WHEN ${holdExists(lab, 'danado', lot, wh)} THEN 'danado'
  WHEN ${holdExists(lab, 'cuarentena', lot, wh)} OR ${enCuarentenaSql(lab, wh)} THEN 'cuarentena'
  ELSE 'disponible' END`;
export const ESTADOS = ['disponible', 'reservado', 'cuarentena', 'caducado', 'danado', 'bloqueado'];
export const ESTADOS_APTOS = ['disponible', 'reservado', 'cuarentena'];
export const ESTADOS_PERDIDA = ['caducado', 'danado', 'bloqueado'];

// Posiciones con existencia: estado, elegibilidad, reservado asignado FEFO (informativo: las reservas heredadas son por
// SKU y almacén, no por lote) y costo unitario según el método (NULL si no se ven costos o no hay costo conocido).
// Parámetros: $1 laboratorio, $2 fecha del laboratorio, $3 método de costeo (texto o NULL).
export const POSICIONES_SQL = `WITH pos AS (
  SELECT b.sku_id,b.lot_id,b.warehouse_id,b.on_hand,s.code AS sku_code,s.display_name AS sku_name,s.unit,s.active AS sku_active,
    l.code AS lot_code,l.expires_at,w.code AS warehouse_code,w.display_name AS warehouse_name,w.active AS warehouse_active,
    wp.kind AS warehouse_kind,sp.category_code,sp.photo_key,
    ${estadoSql('$1', '$2')} AS state,
    (l.expires_at IS NOT NULL AND l.expires_at>=$2::date AND NOT ${heldSql('$1', 'b.lot_id', 'b.warehouse_id')}) AS eligible,
    CASE WHEN isfinite(l.expires_at) THEN (l.expires_at-$2::date) END AS days_to_expiry,
    loc.code AS location_code,loc.label AS location_label,coalesce(ll.revision,0) AS location_revision
  FROM stock_balances b JOIN skus s ON (s.laboratory_id,s.id)=(b.laboratory_id,b.sku_id)
  JOIN stock_lots l ON (l.laboratory_id,l.id)=(b.laboratory_id,b.lot_id)
  JOIN warehouses w ON (w.laboratory_id,w.id)=(b.laboratory_id,b.warehouse_id)
  LEFT JOIN inventory_warehouse_profiles wp ON (wp.laboratory_id,wp.warehouse_id)=(b.laboratory_id,b.warehouse_id)
  LEFT JOIN inventory_sku_profiles sp ON (sp.laboratory_id,sp.sku_id)=(b.laboratory_id,b.sku_id)
  LEFT JOIN inventory_lot_locations ll ON (ll.laboratory_id,ll.lot_id,ll.warehouse_id)=(b.laboratory_id,b.lot_id,b.warehouse_id)
  LEFT JOIN inventory_locations loc ON (loc.laboratory_id,loc.id)=(ll.laboratory_id,ll.location_id)
  WHERE b.laboratory_id=$1 AND b.on_hand>0
), committed AS (
  SELECT r.sku_id,r.warehouse_id,sum(r.quantity-r.fulfilled) AS c FROM stock_reservations r
  WHERE r.laboratory_id=$1 AND r.status='reservada' GROUP BY r.sku_id,r.warehouse_id
), alloc AS (
  SELECT p.*,coalesce(cm.c,0) AS committed_key,
    CASE WHEN p.eligible THEN least(p.on_hand,greatest(0,coalesce(cm.c,0)-coalesce(sum(p.on_hand) FILTER (WHERE p.eligible) OVER (PARTITION BY p.sku_id,p.warehouse_id
      ORDER BY p.expires_at NULLS LAST,p.lot_code,p.lot_id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING),0))) ELSE 0 END AS reserved
  FROM pos p LEFT JOIN committed cm ON (cm.sku_id,cm.warehouse_id)=(p.sku_id,p.warehouse_id)
), costed AS (
  -- Regla de valuación: cada posición se valora a centavos (round(existencia × costo, 2)); los totales son sumas de
  -- posiciones y el reparto reservado/disponible de una posición suma exactamente su valor.
  SELECT a.*,lc.unit_cost,lc.cost_source,round(a.on_hand*lc.unit_cost,2) AS value_num,round(a.reserved*lc.unit_cost,2) AS reserved_value FROM alloc a
  LEFT JOIN inventory_lot_costs($1,$3::text) lc ON lc.lot_id=a.lot_id
)`;
// Partes por estado sobre `costed`: la porción reservada (asignación FEFO informativa) de una posición disponible se informa
// como 'reservado'; el resto de la posición, como 'disponible'.
export const PARTES_SQL = `, partes AS (
  SELECT 'disponible' AS state,on_hand-reserved AS q,value_num-reserved_value AS v,unit_cost,lot_id,sku_id,warehouse_id FROM costed WHERE state='disponible' AND on_hand-reserved>0
  UNION ALL SELECT 'reservado',reserved,reserved_value,unit_cost,lot_id,sku_id,warehouse_id FROM costed WHERE state='disponible' AND reserved>0
  UNION ALL SELECT state,on_hand,value_num,unit_cost,lot_id,sku_id,warehouse_id FROM costed WHERE state<>'disponible')`;

// Proyección de una posición (los costos solo salen si el método no es NULL).
// D6 (c) · conteo ciego real (David, 2026-10-06). Mientras un conteo ciego está abierto, quien lo abrió o ya capturó alguna
// de sus líneas no ve la existencia de los artículos que cuenta: las listas de existencias los omiten (y lo dicen) y el
// detalle de su lote o artículo responde 409 CONTEO_CIEGO_EN_CURSO. Al enviar el conteo vuelven a verse. Recepción le deja
// recibir en esos lotes sin mostrar su existencia. El selector de posiciones de las hojas de operación (merma, traspaso)
// usa Existencias, así que mientras cuenta no opera con esos artículos; el surtido de órdenes conserva su disponibilidad.
// D-9: las consultas propias de Inteligencia sobre existencias o reservas toman de aquí los ocultos de la persona y dejan
// marca de que la respuesta usó cifras de Inventarios (para su `partial_total`).
export function ocultosInventario(ctx) {
  if (ctx.marca) ctx.marca.usado = true;
  return ctx.ocultos ?? [];
}
export async function ocultosPorConteo(c, config, auth) {
  const rows = (await c.query(`SELECT DISTINCT cl.sku_id::text AS sku_id,${folio('CC', 'k.number')} AS folio FROM inventory_counts k
    JOIN inventory_count_lines cl ON (cl.laboratory_id,cl.count_id)=(k.laboratory_id,k.id)
    WHERE k.laboratory_id=$1 AND k.blind AND k.status='abierto' AND (k.created_by=$2 OR EXISTS(SELECT 1 FROM inventory_count_lines x
      WHERE x.laboratory_id=k.laboratory_id AND x.count_id=k.id AND x.counted_by=$2))`, [config.labId, auth.user_id])).rows;
  const skus = new Set(rows.map(r => r.sku_id));
  return {skus, lista: [...skus], visible: skuId => !skus.has(String(skuId)),
    // D-9 (David, 2026-12-17): un solo aviso para quien cuenta, sin cuántos ni cuáles artículos. Los folios solo sirven al 409 del
    // detalle de un artículo que la persona ya eligió.
    parcial: skus.size > 0, folios: [...new Set(rows.map(r => r.folio))].sort()};
}
export function exigirVisible(ocultos, skuId) {
  if (!ocultos.visible(skuId)) {
    throw new ApiError(409, 'CONTEO_CIEGO_EN_CURSO', `estás contando este artículo a ciegas (${ocultos.folios.join(', ')}): su existencia se ve al enviar el conteo`);
  }
}

export function posicion(r, conCostos) {
  const base = {
    sku: {id: r.sku_id, code: r.sku_code, name: r.sku_name, unit: r.unit, category_code: r.category_code ?? null, photo_key: r.photo_key ?? null},
    lot: {id: r.lot_id, code: r.lot_code, expires_at: r.expires_at, days_to_expiry: r.days_to_expiry === null ? null : Number(r.days_to_expiry)},
    warehouse: {id: r.warehouse_id, code: r.warehouse_code, name: r.warehouse_name, kind: r.warehouse_kind ?? null},
    location: r.location_code ? {code: r.location_code, label: r.location_label} : null, location_revision: r.location_revision ?? '0',
    state: r.state, eligible: r.eligible, on_hand: r.on_hand, reserved: r.reserved, free: r.free,
  };
  if (conCostos) Object.assign(base, {unit_cost: r.unit_cost ?? null, value: r.value ?? null, cost_source: r.cost_source ?? null});
  return base;
}
// Columnas de texto exacto para POSICIONES_SQL (usar sobre `costed`).
export const POSICION_COLS = `sku_id,sku_code,sku_name,unit,category_code,photo_key,lot_id,lot_code,expires_at::text AS expires_at,days_to_expiry,
  warehouse_id,warehouse_code,warehouse_name,warehouse_kind,location_code,location_label,location_revision::text AS location_revision,state,eligible,
  on_hand::text AS on_hand,reserved::numeric(14,4)::text AS reserved,(on_hand-reserved)::numeric(14,4)::text AS free,
  unit_cost::numeric(14,4)::text AS unit_cost,value_num::text AS value,cost_source`;

// ── Bloqueo de inventario en orden global ────────────────────────────────────────────────────────────────────────
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
export async function bloquearClaves(c, config, claves) {
  const unicas = [...new Map(claves.map(k => [`${k.sku_id}|${k.warehouse_id}`, k])).values()]
    .sort((a, b) => cmp(a.sku_id, b.sku_id) || cmp(a.warehouse_id, b.warehouse_id));
  for (const k of unicas) await c.query('SELECT stock_key_lock($1,$2,$3)', [config.labId, k.warehouse_id, k.sku_id]);
  if (!unicas.length) return;
  const filas = (await c.query(`SELECT sku_id,lot_id,warehouse_id FROM stock_balances WHERE laboratory_id=$1
    AND (sku_id,warehouse_id) IN (SELECT * FROM unnest($2::uuid[],$3::uuid[]))`,
  [config.labId, unicas.map(k => k.sku_id), unicas.map(k => k.warehouse_id)])).rows
    .sort((a, b) => cmp(a.sku_id, b.sku_id) || cmp(a.lot_id, b.lot_id) || cmp(a.warehouse_id, b.warehouse_id));
  for (const f of filas) {
    await c.query('SELECT 1 FROM stock_balances WHERE (laboratory_id,sku_id,lot_id,warehouse_id)=($1,$2,$3,$4) FOR UPDATE',
      [config.labId, f.sku_id, f.lot_id, f.warehouse_id]);
  }
}

// Disponibilidad por clave (almacén, SKU) a una fecha: E (lotes elegibles sin retención), C (pendiente protegido de
// reservas 'reservada') y L = max(0, E − C). Una fila por SKU pedido, en numeric como texto.
export async function disponibilidad(c, config, warehouseId, skuIds, fecha) {
  const rows = (await c.query(`SELECT k.sku_id,x.e::text AS e,x.c::text AS c,greatest(0,x.e-x.c)::text AS l FROM unnest($3::uuid[]) AS k(sku_id)
    CROSS JOIN LATERAL (SELECT
      (SELECT coalesce(sum(b.on_hand),0) FROM stock_balances b JOIN stock_lots lo ON (lo.laboratory_id,lo.id)=(b.laboratory_id,b.lot_id)
        WHERE b.laboratory_id=$1 AND b.warehouse_id=$2 AND b.sku_id=k.sku_id AND lo.expires_at IS NOT NULL AND lo.expires_at>=$4::date
        AND NOT ${heldSql('$1', 'b.lot_id', 'b.warehouse_id')}) AS e,
      (SELECT coalesce(sum(r.quantity-r.fulfilled),0) FROM stock_reservations r
        WHERE r.laboratory_id=$1 AND r.warehouse_id=$2 AND r.sku_id=k.sku_id AND r.status='reservada') AS c) x`,
  [config.labId, warehouseId, [...new Set(skuIds)], fecha])).rows;
  return new Map(rows.map(r => [r.sku_id, r]));
}

// Lote del laboratorio con su SKU (y unidad), existencia en el almacén, elegibilidad y retenciones activas.
export async function loteEnAlmacen(c, config, lotId, warehouseId, fecha) {
  const r = (await c.query(`SELECT l.id,l.sku_id,l.code,l.expires_at::text AS expires_at,s.code AS sku_code,s.display_name AS sku_name,s.unit,s.active AS sku_active,
    coalesce(b.on_hand,0)::text AS on_hand,
    (l.expires_at IS NOT NULL AND l.expires_at>=$4::date) AS vigente,
    ${heldSql('$1', 'l.id', '$3')} AS retenido,
    concat_ws(',',(SELECT string_agg(DISTINCT h.kind,',') FROM inventory_lot_holds h WHERE h.laboratory_id=$1 AND h.lot_id=l.id AND h.released_at IS NULL
      AND (h.warehouse_id IS NULL OR h.warehouse_id=$3)),CASE WHEN ${enCuarentenaSql('$1', '$3')} THEN 'almacén de cuarentena' END) AS retenciones,
    ${enCuarentenaSql('$1', '$3')} AS en_cuarentena
    FROM stock_lots l JOIN skus s ON (s.laboratory_id,s.id)=(l.laboratory_id,l.sku_id)
    LEFT JOIN stock_balances b ON (b.laboratory_id,b.sku_id,b.lot_id,b.warehouse_id)=(l.laboratory_id,l.sku_id,l.id,$3)
    WHERE l.laboratory_id=$1 AND l.id=$2`, [config.labId, lotId, warehouseId, fecha])).rows[0];
  if (!r) fail(422, 'DATOS_INVALIDOS', `lote ${lotId} inexistente en el laboratorio`);
  return r;
}

export async function almacenActivo(c, config, warehouseId) {
  const w = (await c.query(`SELECT w.id,w.code,w.display_name,w.active,wp.kind FROM warehouses w
    LEFT JOIN inventory_warehouse_profiles wp ON (wp.laboratory_id,wp.warehouse_id)=(w.laboratory_id,w.id)
    WHERE w.laboratory_id=$1 AND w.id=$2`, [config.labId, warehouseId])).rows[0];
  if (!w) fail(422, 'DATOS_INVALIDOS', `almacén ${warehouseId} inexistente`);
  if (!w.active) fail(409, 'ALMACEN_INACTIVO', `el almacén ${w.code} está inactivo`);
  return w;
}

// Comparaciones exactas en PostgreSQL.
export async function compara(c, a, op, b) {
  if (!['<', '<=', '>', '>=', '=', '<>'].includes(op)) throw new Error('operador inválido');
  return (await c.query(`SELECT ($1::numeric ${op} $2::numeric) AS ok`, [a, b])).rows[0].ok;
}
export async function calcula(c, expr, params) {
  return (await c.query(`SELECT (${expr})::text AS v`, params)).rows[0].v;
}

// D5 (David, 2026-10-30, opción B; 2026-12-13): un artículo marcado «pieza entera» solo mueve cantidades enteras. Una fracción se
// acepta en un lote solo hasta lo que queda de su unidad abierta en ese almacén (inventory_open_units, status 'abierta'): el conteo puede
// registrar 0,75, el recall y la merma pueden dar de baja ese resto. Sin unidad abierta (o sin lote y almacén), nada fraccionario.
// El resto vale solo en conteo, merma, baja de lo no apto y recall (David, 2026-12-14); los demás comandos no pasan lote ni almacén.
// Los comandos que escriben el libro mayor la llaman antes de escribir.
export async function exigirPiezaEntera(c, config, {skuId = null, lotId = null, quantity, warehouseId = null, baja = false}) {
  const r = (await c.query(`SELECT s.code,
      CASE WHEN $3::uuid IS NULL OR $5::uuid IS NULL THEN 0::numeric ELSE coalesce((
        SELECT sum(greatest(1-(coalesce((SELECT sum(n.quantity) FROM inventory_consumptions_net n WHERE n.laboratory_id=ou.laboratory_id AND n.open_unit_id=ou.id),0)
          +coalesce((SELECT sum(x.quantity) FROM inventory_losses x WHERE x.laboratory_id=ou.laboratory_id AND x.open_unit_id=ou.id),0)),0))
        FROM inventory_open_units ou WHERE ou.laboratory_id=$1 AND ou.lot_id=$3 AND ou.warehouse_id=$5 AND ou.status='abierta'),0) END AS resto_unidad,
      (abs($4::numeric)-trunc(abs($4::numeric))) AS fraccion,
      (SELECT coalesce(sum(b.on_hand),0)-trunc(coalesce(sum(b.on_hand),0)) FROM stock_balances b
        WHERE b.laboratory_id=$1 AND b.lot_id=$3 AND b.warehouse_id=$5) AS fraccion_existencia
    FROM skus s JOIN inventory_sku_profiles sp ON (sp.laboratory_id,sp.sku_id)=(s.laboratory_id,s.id)
    WHERE s.laboratory_id=$1 AND sp.whole_units AND $4::numeric<>trunc($4::numeric)
      AND s.id=coalesce($2::uuid,(SELECT l.sku_id FROM stock_lots l WHERE l.laboratory_id=$1 AND l.id=$3))`, [config.labId, skuId, lotId, quantity, warehouseId])).rows[0];
  // Una baja (merma, no apto, recall) tampoco pasa de la parte fraccionaria de la existencia del lote en el almacén: el mismo resto no
  // se da de baja dos veces (David, 2026-12-14).
  const resto = r && baja && r.fraccion_existencia !== null && (await compara(c, r.fraccion_existencia, '<', r.resto_unidad)) ? r.fraccion_existencia : r?.resto_unidad;
  if (r && !(await compara(c, r.fraccion, '<=', resto))) {
    throw new ApiError(409, 'PIEZA_ENTERA', `PIEZA_ENTERA: ${r.code} se maneja por pieza entera: una fracción solo se consume desde una unidad abierta (Unidades abiertas) y solo cabe hasta lo que queda de una unidad abierta en ese almacén`);
  }
}

// Cuarentena por lote (270; David, 2026-12-15): lo dañado o lo que pide evaluación entra a la Bodega como un lote propio «en
// revisión» del lote original (mismo código del proveedor con la marca). Uno por lote original; la base le pone su retención
// «cuarentena» y abre el registro en evaluación con cada entrada. Devuelve el lote en revisión (si ya lo es, el mismo).
export const MARCA_EN_REVISION = ' (en revisión)';
export async function loteEnRevision(c, config, lotId) {
  const sql = 'SELECT id,sku_id,code,expires_at,review_of_lot_id FROM stock_lots WHERE laboratory_id=$1 AND ';
  const o = (await c.query(sql + 'id=$2', [config.labId, lotId])).rows[0];
  if (!o) throw new ApiError(422, 'DATOS_INVALIDOS', 'lote inexistente');
  if (o.review_of_lot_id) return o;
  await c.query(`INSERT INTO stock_lots(laboratory_id,id,sku_id,code,expires_at,review_of_lot_id) VALUES($1,$2,$3,$4,$5,$6)
    ON CONFLICT (laboratory_id,review_of_lot_id) WHERE review_of_lot_id IS NOT NULL DO NOTHING`,
  [config.labId, randomUUID(), o.sku_id, `${o.code}${MARCA_EN_REVISION}`, o.expires_at, o.id]);
  return (await c.query(sql + 'review_of_lot_id=$2', [config.labId, o.id])).rows[0];
}

// Pasa una cantidad entre un lote y su lote en revisión dentro de un almacén, con un par de ajustes (sale de uno y entra al otro, al
// mismo instante de la transacción). `aRevision`: del original al lote en revisión (lo que pide evaluación; la base abre el registro
// en evaluación y la retención); si no, de la revisión al original (apto, 270). Quien llama ya bloqueó la clave (sku, almacén).
export async function moverEntreLotes(c, config, {lotId, warehouseId, quantity, unit, actor, operation, reason, aRevision = true}) {
  const revision = await loteEnRevision(c, config, lotId);
  const [de, a] = aRevision ? [revision.review_of_lot_id, revision.id] : [revision.id, revision.review_of_lot_id];
  const base = {type: 'ajuste', sku_id: revision.sku_id, warehouse_id: warehouseId, unit, actor, operation, reason};
  const salida = await insertarMovimiento(c, config, {...base, lot_id: de, quantity: `-${quantity}`});
  const entrada = await insertarMovimiento(c, config, {...base, lot_id: a, quantity});
  return {revision, salida, entrada};
}

// ── Movimientos ─────────────────────────────────────────────────────────────────────────────────────────────────
// Inserta un movimiento del libro mayor con instante propio (clock_timestamp: orden estricto dentro de la transacción).
// Las restricciones conocidas se convierten en rechazos de negocio terminales.
export async function insertarMovimiento(c, config, {type, sku_id, lot_id, warehouse_id, quantity, unit, order_id = null, work_id = null, actor, operation, reason}) {
  const id = randomUUID();
  let q;
  try {
    q = (await c.query(`INSERT INTO stock_movements(laboratory_id,id,sku_id,lot_id,warehouse_id,movement_type,quantity,unit,order_id,work_id,actor_id,operation_id,reason,created_at)
      VALUES($1,$2,$3,$4,$5,$6,$7::numeric,$8,$9,$10,$11,$12,$13,clock_timestamp()) RETURNING quantity::text AS q`,
    [config.labId, id, sku_id, lot_id, warehouse_id, type, quantity, unit, order_id, work_id, actor, operation, reason])).rows[0].q;
  } catch (e) {
    if (e?.code === 'P0I01') throw new ApiError(409, 'LOTE_RETENIDO', 'LOTE_RETENIDO: el lote tiene una retención activa en este almacén');
    // 041: material en cuarentena, en evaluación o pendiente de baja (solo sale por la evaluación de Calidad o la baja).
    if (e?.code === 'P0I02') throw new ApiError(409, 'MATERIAL_EN_EVALUACION', String(e.message));
    if (e?.code === '23514' && /on_hand/.test(String(e.constraint ?? e.message))) {
      throw new ApiError(409, 'EXISTENCIA_INSUFICIENTE', 'EXISTENCIA_INSUFICIENTE: el saldo del lote no alcanza para el movimiento');
    }
    if (e?.code === '22003') throw new ApiError(409, 'CAPACIDAD_EXCEDIDA', 'CAPACIDAD_EXCEDIDA: el saldo resultante excede la capacidad numérica');
    throw e;
  }
  // David (2026-12-07): el material que entra reintenta las reservas «faltante» de la clave y libera lo que quedó cubierto.
  if (!q.startsWith('-') && !/^0+(\.0+)?$/.test(q)) await reintentarFaltantes(c, config, {sku_id, warehouse_id, actor, operation});
  return {id, quantity: q};
}

// Errores de las funciones controladas (RAISE EXCEPTION 'CODIGO: detalle') → rechazo de negocio.
const ESTADOS_FUNCION = {DATOS_INVALIDOS: 422, UNIDAD_INVALIDA: 422, NO_AUTORIZADO: 403, CODIGO_DUPLICADO: 409, CODIGO_INMUTABLE: 409,
  UNIDAD_INMUTABLE: 409, ALMACEN_CON_EXISTENCIA: 409, ALMACEN_CON_RESERVAS: 409, ALMACEN_CON_COMPRAS: 409, ARTICULO_CON_EXISTENCIA: 409,
  ARTICULO_CON_RESERVAS: 409, ARTICULO_EN_RECETA: 409, ARTICULO_EN_COMPRA: 409};
export async function funcionControlada(c, sql, params) {
  try {return (await c.query(sql, params)).rows;} catch (e) {
    const m = /^([A-Z_]+): (.*)$/s.exec(String(e?.message ?? ''));
    if (e?.code === 'P0001' && m && ESTADOS_FUNCION[m[1]]) throw new ApiError(ESTADOS_FUNCION[m[1]], m[1], `${m[1]}: ${m[2]}`);
    throw e;
  }
}

// Validación de referencias opcionales del laboratorio (estación, personal, catálogo técnico).
export async function existeActivo(c, config, tabla, id, etiqueta) {
  if (!id) return null;
  const tablas = {stations: 'stations', staff_members: 'staff_members', suppliers: 'inventory_suppliers'};
  const t = tablas[tabla];
  if (!t) throw new Error('tabla no admitida');
  const r = (await c.query(`SELECT id,active FROM ${t} WHERE laboratory_id=$1 AND id=$2`, [config.labId, id])).rows[0];
  if (!r) fail(422, 'DATOS_INVALIDOS', `${etiqueta} inexistente`);
  if (!r.active) fail(409, 'REFERENCIA_INACTIVA', `${etiqueta} inactivo`);
  return r;
}
export async function codigoCatalogo(c, config, catalogo, code, etiqueta) {
  if (!code) return null;
  const r = (await c.query('SELECT code,label,active FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key=$2 AND code=$3', [config.labId, catalogo, code])).rows[0];
  if (!r) fail(422, 'DATOS_INVALIDOS', `${etiqueta} ${code} no existe en el catálogo ${catalogo}`);
  if (!r.active) fail(409, 'REFERENCIA_INACTIVA', `${etiqueta} ${code} está inactivo en el catálogo`);
  return r;
}

// UP del laboratorio con su orden y trabajo (para consumo, devolución, merma o atribución).
// A1 (auditoría a6d120d): con `bloquear`, la UP queda con bloqueo compartido hasta el commit. Su estado (entregada,
// cancelada) ya no cambia mientras el comando decide con él: la entrega y la cancelación la actualizan y esperan.
export async function unidadProduccion(c, config, unitId, {bloquear = false} = {}) {
  const u = (await c.query(`SELECT pu.id,pu.code,pu.order_id,pu.work_id,pu.status,pu.station_id,oa.folio FROM production_units pu
    JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(pu.laboratory_id,pu.order_id) WHERE pu.laboratory_id=$1 AND pu.id=$2${bloquear ? ' FOR SHARE OF pu' : ''}`, [config.labId, unitId])).rows[0];
  if (!u) fail(422, 'DATOS_INVALIDOS', `unidad de producción ${unitId} inexistente`);
  return u;
}

// Tipo de negocio de cada movimiento (el libro mayor heredado solo distingue seis tipos) y su documento de origen.
// Requiere el alias m de stock_movements.
export const TIPO_MOVIMIENTO_JOINS = `LEFT JOIN inventory_transfers tout ON (tout.laboratory_id,tout.out_movement_id)=(m.laboratory_id,m.id)
  LEFT JOIN inventory_transfers tin ON (tin.laboratory_id,tin.in_movement_id)=(m.laboratory_id,m.id)
  LEFT JOIN inventory_count_lines cl ON (cl.laboratory_id,cl.adjustment_movement_id)=(m.laboratory_id,m.id)
  LEFT JOIN inventory_counts cn ON (cn.laboratory_id,cn.id)=(cl.laboratory_id,cl.count_id)
  LEFT JOIN inventory_losses lo ON (lo.laboratory_id,lo.movement_id)=(m.laboratory_id,m.id)
  LEFT JOIN inventory_consumptions co ON (co.laboratory_id,co.movement_id)=(m.laboratory_id,m.id)
  LEFT JOIN inventory_purchase_receipt_lines prl ON (prl.laboratory_id,prl.movement_id)=(m.laboratory_id,m.id)
  LEFT JOIN inventory_purchase_orders po ON (po.laboratory_id,po.id)=(prl.laboratory_id,prl.purchase_order_id)
  LEFT JOIN inventory_suppliers sup ON (sup.laboratory_id,sup.id)=(po.laboratory_id,po.supplier_id)
  LEFT JOIN stock_receptions sr ON m.movement_type='recepcion' AND (sr.laboratory_id,sr.actor_id,sr.operation_id)=(m.laboratory_id,m.actor_id,m.operation_id)
  LEFT JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(m.laboratory_id,m.order_id)
  LEFT JOIN production_units pu ON (pu.laboratory_id,pu.work_id)=(m.laboratory_id,m.work_id)
  LEFT JOIN tech_catalog_items mm ON (mm.laboratory_id,mm.catalog_key,mm.code)=(lo.laboratory_id,lo.reason_catalog,lo.reason_code)
  LEFT JOIN stations st ON (st.laboratory_id,st.id)=(m.laboratory_id,coalesce(co.station_id,lo.station_id))
  LEFT JOIN staff_members sm ON (sm.laboratory_id,sm.id)=(m.laboratory_id,coalesce(co.staff_id,lo.staff_id))
  LEFT JOIN warehouses tw ON (tw.laboratory_id,tw.id)=(m.laboratory_id,CASE WHEN tout.id IS NOT NULL THEN tout.to_warehouse_id ELSE tin.from_warehouse_id END)
  LEFT JOIN inventory_initial_load_lines ill ON (ill.laboratory_id,ill.movement_id)=(m.laboratory_id,m.id)
  LEFT JOIN inventory_initial_loads ilh ON (ilh.laboratory_id,ilh.id)=(ill.laboratory_id,ill.load_id)
  LEFT JOIN inventory_capture_corrections cco ON cco.laboratory_id=m.laboratory_id AND (cco.out_movement_id=m.id OR cco.in_movement_id=m.id)`;
export const TIPO_MOVIMIENTO_SQL = `CASE WHEN cco.id IS NOT NULL THEN 'correccion' WHEN tout.id IS NOT NULL OR tin.id IS NOT NULL THEN 'transferencia'
  WHEN cl.count_id IS NOT NULL THEN 'ajuste' WHEN lo.id IS NOT NULL THEN lo.kind WHEN ill.movement_id IS NOT NULL THEN 'carga_inicial' ELSE m.movement_type END`;
export const ORIGEN_MOVIMIENTO_SQL = `json_build_object(
  'transfer',CASE WHEN coalesce(tout.id,tin.id) IS NULL THEN NULL ELSE json_build_object('folio',${folio('TR', 'coalesce(tout.number,tin.number)')},
    'direction',CASE WHEN tout.id IS NOT NULL THEN 'salida' ELSE 'entrada' END,'counterpart_code',tw.code,'counterpart_name',tw.display_name,
    'purpose',coalesce(tout.purpose,tin.purpose)) END,
  'count',CASE WHEN cn.id IS NULL THEN NULL ELSE json_build_object('id',cn.id,'folio',${folio('CC', 'cn.number')},'line',cl.line) END,
  'loss',CASE WHEN lo.id IS NULL THEN NULL ELSE json_build_object('id',lo.id,'folio',${folio('MER', 'lo.number')},'reason_code',lo.reason_code,'reason_label',mm.label) END,
  'consumption',CASE WHEN co.id IS NULL THEN NULL ELSE json_build_object('id',co.id,'folio',${folio('CON', 'co.number')},'rework_id',co.rework_id,'open_unit_id',co.open_unit_id) END,
  'reception',CASE WHEN sr.id IS NULL THEN NULL ELSE json_build_object('id',sr.id,'reference',sr.reference) END,
  'initial_load',CASE WHEN ilh.id IS NULL THEN NULL ELSE json_build_object('id',ilh.id,'folio',${folio('CI', 'ilh.number')},'reference',ilh.reference,'line',ill.line) END,
  'correction',CASE WHEN cco.id IS NULL THEN NULL ELSE json_build_object('id',cco.id,'folio',${folio('COR', 'cco.number')},'kind',cco.kind,'reason',cco.reason,
    'original_movement_id',cco.original_movement_id) END,
  'purchase_order',CASE WHEN po.id IS NULL THEN NULL ELSE json_build_object('id',po.id,'folio',${folio('OC', 'po.number')},'supplier',sup.name) END,
  'order',CASE WHEN m.order_id IS NULL THEN NULL ELSE json_build_object('id',m.order_id,'folio',oa.folio) END,
  'unit',CASE WHEN pu.id IS NULL THEN NULL ELSE json_build_object('id',pu.id,'code',pu.code) END,
  'station',st.label,'staff',sm.display_name)`;

// Aviso de reorden cuando una clave (SKU, almacén) queda en reorden o crítica tras un comando de este módulo.
// Aviso de reorden con la MISMA base que la lista de reorden (DEF-INV-10): posición = libre + en pedido − faltantes.
export async function avisarReorden(c, config, claves, fecha) {
  const {reordenSql} = await import('../modulos/inventarios/abastecimiento-sql.js');
  for (const k of [...new Map(claves.map(x => [`${x.sku_id}|${x.warehouse_id}`, x])).values()]) {
    const [p] = (await reordenSql(c, config, fecha, {skuId: k.sku_id, warehouseId: k.warehouse_id})).items;
    if (!p || !['reorden', 'critico'].includes(p.status)) continue;
    const critico = p.status === 'critico';
    // B3 (David, 2026-12-05): el reorden crítico es advertencia (naranja); solo es crítico (rojo) si lo libre llegó a 0.
    const sinExistencia = critico && Number(p.l) <= 0;
    await notify(c, config, {kind: 'inventario.reorden', severity: sinExistencia ? 'critica' : 'advertencia', module: MODULO,
      title: `${p.sku_code} ${critico ? 'en nivel crítico' : 'bajo punto de reorden'} (${p.warehouse_code})`,
      body: `${p.sku_name}: libre ${p.l} · en pedido ${p.on_order} · faltantes ${p.shortages} · mínimo ${p.min}`, entity: 'articulo', entityId: k.sku_id,
      audience: 'inventario.leer'});
  }
}

// Material por faltar (paso 5, David 2026-10-21): tras un comando que cambia la necesidad o lo disponible de unos artículos, se
// evalúan en todos sus almacenes con la misma consulta que la lista (materialPorFaltarSql). Si alguno no alcanza y el artículo no
// tiene un aviso abierto (sin resolver), se avisa a Surtido con los folios; si ya no le falta nada, sus avisos quedan resueltos.
export async function avisarMaterialPorFaltar(c, config, claves, fecha) {
  const {materialPorFaltarSql} = await import('../modulos/inventarios/abastecimiento-sql.js');
  const kind = 'inventario.material_por_faltar';
  for (const skuId of [...new Set(claves.map(x => x.sku_id).filter(Boolean))]) {
    const faltan = (await materialPorFaltarSql(c, config, fecha, {skuId, sinDato: false})).items.filter(x => x.short);
    if (!faltan.length) {
      await marcarLeidoParaTodos(c, config, {kind, entity: 'articulo', entityId: skuId});
      continue;
    }
    const abierto = (await c.query(`SELECT 1 FROM notifications n WHERE n.laboratory_id=$1 AND n.kind=$2 AND n.entity='articulo' AND n.entity_id=$3
      AND NOT EXISTS (SELECT 1 FROM notification_resolutions s WHERE (s.laboratory_id,s.notification_id)=(n.laboratory_id,n.id)) LIMIT 1`,
    [config.labId, kind, skuId])).rowCount > 0;
    if (abierto) continue;
    const p = faltan[0];
    const folios = [...new Set(faltan.flatMap(x => x.folios))].sort();
    await notify(c, config, {kind: 'inventario.material_por_faltar', severity: 'advertencia', module: MODULO,
      title: `${p.sku_code}: el material no alcanza (${faltan.map(x => x.warehouse_code).join(', ')})`.slice(0, 200),
      body: [...faltan.map(x => `${x.warehouse_code}: necesidad ${x.need} · disponible ${x.available} · falta ${x.missing} ${x.unit}`),
        `Órdenes: ${folios.join(', ') || 'sin folio'}`].join('\n').slice(0, 2000),
      entity: 'articulo', entityId: skuId, audience: 'inventario.surtir'});
  }
}
// S4: un pedido de Captura que entra a revisión (o se edita en ella) suma su receta vigente a la necesidad sin evento todavía;
// se evalúan los artículos de esa receta. Bajar la necesidad (devolver, cancelar) no evalúa: el aviso se resuelve en la
// siguiente evaluación del artículo, como en S3.
export async function avisarMaterialPorFaltarOrden(c, config, orderId) {
  const claves = (await c.query(`SELECT DISTINCT l.sku_id FROM works w
    JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
    JOIN recipes rc ON (rc.laboratory_id,rc.catalog_item_id,rc.catalog_item_version)=(v.laboratory_id,v.catalog_item_id,v.catalog_item_version)
    JOIN recipe_lines l ON (l.laboratory_id,l.catalog_item_id,l.catalog_item_version,l.recipe_version)
      =(rc.laboratory_id,rc.catalog_item_id,rc.catalog_item_version,rc.current_recipe_version)
    WHERE w.laboratory_id=$1 AND w.order_id=$2 AND w.retired_at IS NULL`, [config.labId, orderId])).rows;
  if (claves.length) await avisarMaterialPorFaltar(c, config, claves, await fechaLaboratorio(c, config));
}

// Estado de materiales de un trabajo o de una orden (040: surtir entrega a custodia; consumir descuenta de ella). `ref` es el
// alias de la tabla de la consulta exterior y `filtro` la condición sobre sr (p. ej. `sr.work_id=pu.work_id`):
//  · demanda-pendiente (H-13, auditoría del 2026-10-06): Inventarios aún no procesa la demanda congelada de algún trabajo (su
//    evento sigue en curso, en reintento o en cuarentena; vista inventory_pending_demand, migración 055). Va primero: mientras
//    tanto lo reservado no es toda la demanda, y nunca se presenta como «sin demanda»;
//  · sin-demanda · incompleto (hay faltantes) · reservado (aún sin entregar todo);
//  · surtido: todo entregado a la custodia de producción, sin consumo suficiente registrado;
//  · consumido: la demanda de cada artículo está satisfecha por consumo (directo o desde custodia, menos lo inutilizado), por
//    diferencias aceptadas (D20) o por una unidad abierta que la atendió, y no queda custodia por resolver del trabajo.
// Satisfecha (D20, migración 045): la línea de la reserva sr no tiene pendiente de planificación. Su estimado es la demanda del
// último evento completo del trabajo (el material adicional vuelve a reservar parte de esa misma demanda y no la aumenta); la
// cubren el consumo de la versión vigente (menos lo inutilizado) y las diferencias aceptadas en esa versión, o una unidad
// abierta que la atendió (inventory_material_line).
const SATISFECHA_SQL = `((SELECT ml.pending=0 FROM inventory_material_line(sr.laboratory_id,sr.work_id,sr.sku_id) ml))`;
// Demanda aún sin procesar con el mismo filtro que las reservas: sus columnas (laboratory_id, order_id, work_id) se llaman igual.
const demandaPendienteSql = (ref, filtro) => `EXISTS(SELECT 1 FROM inventory_pending_demand pd WHERE pd.laboratory_id=${ref}.laboratory_id
    AND ${filtro.replace(/\bsr\./g, 'pd.')})`;
const DEMANDA_PENDIENTE = 'demanda-pendiente';
// Solo el llamador que comprobó health_material_valid en su propia transacción
// puede pedir las líneas D20 ya existentes. Los demás conservan el cálculo directo.
export async function proyeccionMaterialValida(c, lab) {
  const {acceso} = (await c.query(`SELECT
    has_function_privilege(current_user,'public.health_material_valid(uuid)','EXECUTE')
    AND has_function_privilege(current_user,'public.health_material_fingerprint()','EXECUTE')
    AND has_table_privilege(current_user,'public.health_material_state','SELECT')
    AND has_table_privilege(current_user,'public.health_material_facts','SELECT')
    AND has_table_privilege(current_user,'public.inventory_work_demand_current','SELECT') AS acceso`)).rows[0];
  return acceso && (await c.query('SELECT public.health_material_valid($1) AS valida', [lab])).rows[0].valida;
}
export const estadoMaterialesSql = (ref, filtro,{proyeccionD20=false}={}) => {
 const satisfecha=proyeccionD20 ? `(SELECT ml.pending=0 FROM health_material_facts ml
    WHERE ml.laboratory_id=sr.laboratory_id AND ml.work_id=sr.work_id AND ml.sku_id=sr.sku_id)` : SATISFECHA_SQL;
 return `(SELECT CASE WHEN ${demandaPendienteSql(ref, filtro)} THEN '${DEMANDA_PENDIENTE}'
    WHEN count(*)=0 THEN 'sin-demanda' WHEN bool_or(sr.status='faltante') THEN 'incompleto'
    WHEN NOT bool_and(sr.status='surtida') THEN 'reservado'
    WHEN bool_and(${satisfecha} AND NOT EXISTS(SELECT 1 FROM inventory_delivery_custody k WHERE k.laboratory_id=sr.laboratory_id AND k.work_id=sr.work_id
      AND k.pending+k.in_return+k.rejected>0)) THEN 'consumido' ELSE 'surtido' END
  FROM stock_reservations sr WHERE sr.laboratory_id=${ref}.laboratory_id AND ${filtro} AND sr.status<>'cancelada')`;
};
// Una reserva (fila sr) cuya demanda del artículo ya satisface el consumo registrado del trabajo.
export const RESERVA_SATISFECHA_SQL = SATISFECHA_SQL;
