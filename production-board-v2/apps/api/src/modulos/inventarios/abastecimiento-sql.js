import {heldSql, ajustesOpcionales} from '../../dominio/inventarios.js';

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
