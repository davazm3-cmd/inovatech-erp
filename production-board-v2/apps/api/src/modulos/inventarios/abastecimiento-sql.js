import {heldSql, ajustesOpcionales} from '../../dominio/inventarios.js';
import {almacenPredeterminado} from '../../almacen.js';

// Estado de reorden por (artículo, almacén). Fórmulas (todas en numeric de PostgreSQL):
//  L (libre)        = max(0, E − C) con E y C de la definición del módulo (lotes vigentes sin retención; reservas protegidas).
//  en pedido        = Σ (cantidad − recibido) de líneas de OC en borrador, enviadas o parciales hacia ese almacén (una
//                     solicitud convertida cuenta por su OC, también en borrador: DEF-INV-10).
//  faltantes        = Σ (cantidad − surtido) de reservas 'faltante' (demanda sin protección) de ese almacén.
//  posición         = L + en pedido − faltantes.
//  estado           = 'critico' si L ≤ mínimo × critico_pct_minimo/100 (configuración inventario.reorden);
//                     'reorden' si posición ≤ mínimo; si no, 'ok'.
//  sugerencia       = max(0, máximo − posición), también en unidades de compra (techo de sugerencia / factor) si el
//                     artículo tiene presentación de compra.
//  cobertura (días) = L / (consumo neto de los últimos N días / N), N = dias_historial_consumo; NULL sin consumo.
//  cobertura del artículo (días) = la misma fórmula con la existencia libre y el consumo del artículo en TODOS los almacenes
//                     (un almacén que abastece a otro por traspasos no consume, pero su existencia se agota). DEF-INV-10 e.
//  tiempo de entrega = el del proveedor habitual del artículo; `cobertura_menor_que_entrega` cuando la cobertura del
//                     artículo es menor que ese tiempo. Solo informa: la sugerencia sigue siendo máximo − posición
//                     (incorporar el tiempo de entrega o un inventario de seguridad a la regla es una decisión). DEF-INV-10 d.
// Sin configuración vigente de inventario.reorden no se clasifica 'critico' ni se calcula cobertura (se informa).
export async function reordenSql(c, config, fecha, {skuId = null, warehouseId = null, incluirInactivos = false} = {}) {
  const ajustes = await ajustesOpcionales(c, config, 'inventario.reorden');
  const items = (await c.query(`WITH base AS (
      SELECT rp.sku_id,s.code AS sku_code,s.display_name AS sku_name,s.unit,s.active AS sku_active,rp.warehouse_id,w.code AS warehouse_code,w.display_name AS warehouse_name,
        rp.min_qty,rp.max_qty,rp.active,rp.revision,sp.purchase_unit,sp.purchase_factor,sp.default_supplier_id,sup.name AS default_supplier,sup.lead_time_days,
        art.e AS art_e,art.c AS art_c,coalesce(art.consumed,0) AS art_consumed,
        x.e,x.c,greatest(0,x.e-x.c) AS l,coalesce(po.pending,0) AS on_order,coalesce(cons.qty,0) AS consumed,x.f AS shortages,
        (SELECT count(*) FROM inventory_purchase_requests r WHERE r.laboratory_id=rp.laboratory_id AND r.sku_id=rp.sku_id AND r.warehouse_id=rp.warehouse_id
          AND r.status IN ('abierta','en_aprobacion','aprobada'))::int AS open_requests
      FROM inventory_reorder_points rp JOIN skus s ON (s.laboratory_id,s.id)=(rp.laboratory_id,rp.sku_id)
      JOIN warehouses w ON (w.laboratory_id,w.id)=(rp.laboratory_id,rp.warehouse_id)
      LEFT JOIN inventory_sku_profiles sp ON (sp.laboratory_id,sp.sku_id)=(rp.laboratory_id,rp.sku_id)
      LEFT JOIN inventory_suppliers sup ON (sup.laboratory_id,sup.id)=(sp.laboratory_id,sp.default_supplier_id)
      CROSS JOIN LATERAL (SELECT
        (SELECT coalesce(sum(b.on_hand),0) FROM stock_balances b JOIN stock_lots lo ON (lo.laboratory_id,lo.id)=(b.laboratory_id,b.lot_id)
          WHERE b.laboratory_id=rp.laboratory_id AND b.warehouse_id=rp.warehouse_id AND b.sku_id=rp.sku_id AND lo.expires_at IS NOT NULL AND lo.expires_at>=$2::date
          AND NOT ${heldSql('rp.laboratory_id', 'b.lot_id', 'b.warehouse_id')}) AS e,
        (SELECT coalesce(sum(r.quantity-r.fulfilled),0) FROM stock_reservations r WHERE r.laboratory_id=rp.laboratory_id AND r.warehouse_id=rp.warehouse_id
          AND r.sku_id=rp.sku_id AND r.status='reservada') AS c,
        (SELECT coalesce(sum(r.quantity-r.fulfilled),0) FROM stock_reservations r WHERE r.laboratory_id=rp.laboratory_id AND r.warehouse_id=rp.warehouse_id
          AND r.sku_id=rp.sku_id AND r.status='faltante') AS f) x
      CROSS JOIN LATERAL (SELECT
        (SELECT coalesce(sum(b.on_hand),0) FROM stock_balances b JOIN stock_lots lo ON (lo.laboratory_id,lo.id)=(b.laboratory_id,b.lot_id)
          WHERE b.laboratory_id=rp.laboratory_id AND b.sku_id=rp.sku_id AND lo.expires_at IS NOT NULL AND lo.expires_at>=$2::date
          AND NOT ${heldSql('rp.laboratory_id', 'b.lot_id', 'b.warehouse_id')}) AS e,
        (SELECT coalesce(sum(r.quantity-r.fulfilled),0) FROM stock_reservations r WHERE r.laboratory_id=rp.laboratory_id AND r.sku_id=rp.sku_id AND r.status='reservada') AS c,
        (SELECT -sum(m.quantity) FROM stock_movements m WHERE m.laboratory_id=rp.laboratory_id AND m.sku_id=rp.sku_id
          AND m.movement_type IN ('surtido','consumo','devolucion') AND $3::int IS NOT NULL AND m.created_at>=(($2::date-($3::int-1))::timestamp AT TIME ZONE $4)) AS consumed) art
      LEFT JOIN LATERAL (SELECT sum(pl.quantity-pl.received_qty) AS pending FROM inventory_purchase_order_lines pl
        JOIN inventory_purchase_orders o ON (o.laboratory_id,o.id)=(pl.laboratory_id,pl.purchase_order_id)
        WHERE pl.laboratory_id=rp.laboratory_id AND pl.sku_id=rp.sku_id AND o.warehouse_id=rp.warehouse_id AND o.status IN ('borrador','enviada','parcial')
          AND pl.quantity>pl.received_qty) po ON true
      LEFT JOIN LATERAL (SELECT -sum(m.quantity) AS qty FROM stock_movements m WHERE m.laboratory_id=rp.laboratory_id AND m.sku_id=rp.sku_id
        AND m.warehouse_id=rp.warehouse_id AND m.movement_type IN ('surtido','consumo','devolucion') AND $3::int IS NOT NULL
        AND m.created_at>=(($2::date-($3::int-1))::timestamp AT TIME ZONE $4)) cons ON true
      WHERE rp.laboratory_id=$1 AND ($5::uuid IS NULL OR rp.sku_id=$5) AND ($6::uuid IS NULL OR rp.warehouse_id=$6) AND ($8::boolean OR rp.active))
    SELECT sku_id,sku_code,sku_name,unit,sku_active,warehouse_id,warehouse_code,warehouse_name,min_qty::text AS min,max_qty::text AS max,active,revision::text AS revision,
      purchase_unit,purchase_factor::text AS purchase_factor,default_supplier_id,default_supplier,e::text AS e,c::text AS c,l::text AS l,on_order::text AS on_order,
      consumed::text AS consumed,shortages::text AS shortages,(l+on_order-shortages)::numeric(14,4)::text AS position,open_requests,
      CASE WHEN NOT active THEN 'inactivo' WHEN $7::numeric IS NOT NULL AND l<=min_qty*$7::numeric/100 THEN 'critico'
        WHEN l+on_order-shortages<=min_qty THEN 'reorden' ELSE 'ok' END AS status,
      greatest(0,max_qty-(l+on_order-shortages))::numeric(14,4)::text AS suggestion,
      CASE WHEN purchase_factor IS NULL THEN NULL ELSE ceil(greatest(0,max_qty-(l+on_order-shortages))/purchase_factor)::text END AS suggestion_purchase_units,
      CASE WHEN $3::int IS NULL OR consumed<=0 THEN NULL ELSE round(l/(consumed/$3::int),1)::text END AS coverage_days,
      CASE WHEN $3::int IS NULL OR art_consumed<=0 THEN NULL ELSE round(greatest(0,art_e-art_c)/(art_consumed/$3::int),1)::text END AS article_coverage_days,
      lead_time_days,
      ($3::int IS NOT NULL AND art_consumed>0 AND lead_time_days IS NOT NULL AND greatest(0,art_e-art_c)/(art_consumed/$3::int)<lead_time_days) AS coverage_below_lead_time
    FROM base ORDER BY CASE WHEN NOT active THEN 3 WHEN $7::numeric IS NOT NULL AND l<=min_qty*$7::numeric/100 THEN 0 WHEN l+on_order-shortages<=min_qty THEN 1 ELSE 2 END,sku_code,warehouse_code`,
  [config.labId, fecha, ajustes?.dias_historial_consumo ?? null, config.laboratoryTimezone, skuId, warehouseId,
    ajustes ? String(ajustes.critico_pct_minimo) : null, incluirInactivos])).rows;
  return {configurado: !!ajustes, ajustes, items};
}

// Material por faltar por (artículo, almacén) (paso 5, David 2026-10-21; docs/ERP-MATERIAL-POR-FALTAR-PLAN.md). Sin fechas:
//  D (demanda sin aprobar) = Σ cantidad de las líneas 'linea' de la demanda vigente (081) de trabajos no retirados de órdenes
//                            enviadas sin aprobar ni cancelar; el almacén es el de su evento orden_enviada. Esas órdenes aún
//                            no reservan (D1), así que D no repite lo que ya cuentan C o F.
//    + Captura en revisión  (S4, David 2026-10-21) = la receta vigente × cantidad de cada trabajo no retirado de pedidos
//                            'en_revision' sin evento orden_enviada (en Captura el evento nace al aceptar; la fila de 081 existe
//                            con event_id nulo), con la misma fórmula de demandSnapshot y en el almacén predeterminado, el que
//                            usará la aceptación. Se entrega aparte como `review_demand`.
//  F (faltantes)           = Σ (cantidad − surtido) de reservas 'faltante'.
//  L (libre) y en pedido   = las mismas fórmulas de reordenSql.
//  por faltar              = D + F > L + en pedido; falta = D + F − (L + en pedido).
// Una línea de demanda sin artículo, cantidad o almacén válidos no se suma: se cuenta en `lineas_sin_dato`.
const UUID_RE = '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
// Trabajos de órdenes sin aprobar con su almacén. El almacén se lee una vez por evento: el contenido de orden_enviada puede pesar
// megabytes (una orden de 200 trabajos × 60 líneas) y leerlo por línea vence el statement_timeout.
const TRABAJOS_SIN_APROBAR = `tr AS MATERIALIZED (
      SELECT dc.work_id,dc.event_id,w.work_revision,oa.folio
      FROM inventory_work_demand_current dc
      JOIN works w ON (w.laboratory_id,w.id)=(dc.laboratory_id,dc.work_id) AND w.retired_at IS NULL
      JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(w.laboratory_id,w.order_id) AND oa.approved_at IS NULL AND oa.cancelled_at IS NULL
      WHERE dc.laboratory_id=$1 AND dc.event_id IS NOT NULL),
    ev AS MATERIALIZED (
      SELECT be.id,CASE WHEN be.content->>'warehouse_id' ~ '${UUID_RE}' THEN (be.content->>'warehouse_id')::uuid END AS warehouse_id
      FROM business_events be WHERE be.laboratory_id=$1 AND be.id IN (SELECT event_id FROM tr))`;
export async function materialPorFaltarSql(c, config, fecha, {skuId = null, warehouseId = null, sinDato = true} = {}) {
  // Demanda por trabajo y artículo, menos lo aceptado como diferencia de la misma revisión: lo que la aprobación reservaría.
  const r = (await c.query(`WITH ${TRABAJOS_SIN_APROBAR},
    dem AS (
      SELECT dl.work_id,dl.sku_id,tr.work_revision,tr.folio,sum(dl.quantity) AS q,ev.warehouse_id
      FROM tr JOIN ev ON ev.id=tr.event_id
      JOIN inventory_work_demand_current_lines dl ON (dl.laboratory_id,dl.work_id)=($1::uuid,tr.work_id) AND dl.kind='linea'
        AND dl.sku_id IS NOT NULL AND dl.quantity IS NOT NULL AND ($3::uuid IS NULL OR dl.sku_id=$3)
      GROUP BY dl.work_id,dl.sku_id,tr.work_revision,tr.folio,ev.warehouse_id),
    neta AS (SELECT dem.sku_id,dem.warehouse_id,dem.folio,greatest(0,dem.q-coalesce((SELECT sum(n.quantity) FROM inventory_demand_differences n
        WHERE n.laboratory_id=$1 AND n.work_id=dem.work_id AND n.sku_id=dem.sku_id AND n.work_revision=dem.work_revision AND n.status='aceptada'
        AND NOT EXISTS(SELECT 1 FROM inventory_difference_reviews v WHERE v.laboratory_id=n.laboratory_id AND v.difference_id=n.id AND v.outcome='revocada')),0)) AS q
      FROM dem WHERE dem.warehouse_id IS NOT NULL),
    cap AS (
      SELECT l.sku_id,$5::uuid AS warehouse_id,oa.folio,
        round(CASE WHEN l.yield_pieces IS NULL THEN l.quantity*v.quantity ELSE v.quantity/l.yield_pieces END,4) AS q
      FROM order_admin oa
      JOIN works w ON (w.laboratory_id,w.order_id)=(oa.laboratory_id,oa.order_id) AND w.retired_at IS NULL
      JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
      JOIN recipes rc ON (rc.laboratory_id,rc.catalog_item_id,rc.catalog_item_version)=(v.laboratory_id,v.catalog_item_id,v.catalog_item_version)
      JOIN recipe_lines l ON (l.laboratory_id,l.catalog_item_id,l.catalog_item_version,l.recipe_version)
        =(rc.laboratory_id,rc.catalog_item_id,rc.catalog_item_version,rc.current_recipe_version)
      WHERE oa.laboratory_id=$1 AND oa.review_status='en_revision' AND oa.approved_at IS NULL AND oa.cancelled_at IS NULL
        AND $5::uuid IS NOT NULL AND ($3::uuid IS NULL OR l.sku_id=$3)
        AND NOT EXISTS (SELECT 1 FROM inventory_work_demand_current dc WHERE (dc.laboratory_id,dc.work_id)=(w.laboratory_id,w.id) AND dc.event_id IS NOT NULL)),
    d AS (SELECT sku_id,warehouse_id,sum(q) AS q,sum(q) FILTER (WHERE captura) AS qc,
        array_agg(DISTINCT folio) FILTER (WHERE folio IS NOT NULL AND q>0) AS folios
      FROM (SELECT sku_id,warehouse_id,folio,q,false AS captura FROM neta UNION ALL SELECT sku_id,warehouse_id,folio,q,true FROM cap) x
      GROUP BY sku_id,warehouse_id HAVING sum(q)>0),
    f AS (SELECT r.sku_id,r.warehouse_id,sum(r.quantity-r.fulfilled) AS q,array_agg(DISTINCT oa.folio) FILTER (WHERE oa.folio IS NOT NULL) AS folios
      FROM stock_reservations r LEFT JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(r.laboratory_id,r.order_id)
      WHERE r.laboratory_id=$1 AND r.status='faltante' AND r.quantity>r.fulfilled AND ($3::uuid IS NULL OR r.sku_id=$3)
      GROUP BY r.sku_id,r.warehouse_id),
    k AS (SELECT sku_id,warehouse_id FROM d UNION SELECT sku_id,warehouse_id FROM f),
    base AS (
      SELECT k.sku_id,s.code AS sku_code,s.display_name AS sku_name,s.unit,k.warehouse_id,wh.code AS warehouse_code,wh.display_name AS warehouse_name,
        coalesce(d.q,0) AS demand,coalesce(d.qc,0) AS review_demand,coalesce(f.q,0) AS shortages,x.e,x.c,greatest(0,x.e-x.c) AS l,coalesce(po.pending,0) AS on_order,
        ARRAY(SELECT DISTINCT u FROM unnest(coalesce(d.folios,'{}')||coalesce(f.folios,'{}')) u ORDER BY u) AS folios
      FROM k JOIN skus s ON (s.laboratory_id,s.id)=($1::uuid,k.sku_id) JOIN warehouses wh ON (wh.laboratory_id,wh.id)=($1::uuid,k.warehouse_id)
      LEFT JOIN d ON (d.sku_id,d.warehouse_id)=(k.sku_id,k.warehouse_id) LEFT JOIN f ON (f.sku_id,f.warehouse_id)=(k.sku_id,k.warehouse_id)
      CROSS JOIN LATERAL (SELECT
        (SELECT coalesce(sum(b.on_hand),0) FROM stock_balances b JOIN stock_lots lo ON (lo.laboratory_id,lo.id)=(b.laboratory_id,b.lot_id)
          WHERE b.laboratory_id=$1 AND b.warehouse_id=k.warehouse_id AND b.sku_id=k.sku_id AND lo.expires_at IS NOT NULL AND lo.expires_at>=$2::date
          AND NOT ${heldSql('b.laboratory_id', 'b.lot_id', 'b.warehouse_id')}) AS e,
        (SELECT coalesce(sum(r.quantity-r.fulfilled),0) FROM stock_reservations r WHERE r.laboratory_id=$1 AND r.warehouse_id=k.warehouse_id
          AND r.sku_id=k.sku_id AND r.status='reservada') AS c) x
      LEFT JOIN LATERAL (SELECT sum(pl.quantity-pl.received_qty) AS pending FROM inventory_purchase_order_lines pl
        JOIN inventory_purchase_orders o ON (o.laboratory_id,o.id)=(pl.laboratory_id,pl.purchase_order_id)
        WHERE pl.laboratory_id=$1 AND pl.sku_id=k.sku_id AND o.warehouse_id=k.warehouse_id AND o.status IN ('borrador','enviada','parcial')
          AND pl.quantity>pl.received_qty) po ON true
      WHERE ($3::uuid IS NULL OR k.sku_id=$3) AND ($4::uuid IS NULL OR k.warehouse_id=$4))
    SELECT sku_id,sku_code,sku_name,unit,warehouse_id,warehouse_code,warehouse_name,demand::text AS demand,review_demand::text AS review_demand,
      shortages::text AS shortages,
      e::text AS e,c::text AS c,l::text AS l,on_order::text AS on_order,(demand+shortages)::text AS need,(l+on_order)::text AS available,
      greatest(0,demand+shortages-l-on_order)::text AS missing,demand+shortages>l+on_order AS short,folios
    FROM base ORDER BY demand+shortages-l-on_order DESC,sku_code,warehouse_code`,
  [config.labId, fecha, skuId, warehouseId, await almacenPredeterminado(c, config)])).rows;
  // Mismo universo que `dem`: líneas de órdenes sin aprobar a las que les falta artículo, cantidad o almacén válido. El aviso
  // por artículo no lo usa y lo omite (sinDato: false).
  if (!sinDato) return {items: r, lineas_sin_dato: null};
  const {n: lineasSinDato} = (await c.query(`WITH ${TRABAJOS_SIN_APROBAR}
    SELECT count(*)::int AS n FROM tr JOIN ev ON ev.id=tr.event_id
    JOIN inventory_work_demand_current_lines dl ON (dl.laboratory_id,dl.work_id)=($1::uuid,tr.work_id) AND dl.kind='linea'
    WHERE dl.sku_id IS NULL OR dl.quantity IS NULL OR ev.warehouse_id IS NULL`,
  [config.labId])).rows[0];
  return {items: r, lineas_sin_dato: lineasSinDato};
}
