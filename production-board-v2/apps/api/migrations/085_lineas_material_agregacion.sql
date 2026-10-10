-- Una agregación sobre contribuciones sustituye las uniones y materializaciones
-- repetidas de 083. Mantiene claves históricas, revisiones vigentes y fórmula D20.
-- Sin nuevos precálculos ni cambios a la función canónica por línea.
-- La vista canónica busca correcciones por consumo (óptimo para un trabajo).
-- En la historia completa se agrupan una vez. Mismas columnas y cantidades que
-- inventory_consumptions_net; esta función devuelve el tipo de esa vista.
CREATE FUNCTION public.inventory_consumptions_net_bulk(lab uuid)
 RETURNS SETOF public.inventory_consumptions_net LANGUAGE sql STABLE PARALLEL SAFE AS $$
 SELECT co.laboratory_id,co.id,co.number,co.movement_id,co.order_id,co.work_id,co.production_unit_id,co.sku_id,co.lot_id,co.warehouse_id,co.unit,
  (co.quantity-coalesce(x.q,0))::numeric(14,4) AS quantity,co.reservation_id,co.applied_to_reservation,co.station_id,co.staff_id,co.rework_id,co.open_unit_id,
  CASE WHEN co.quantity-coalesce(x.q,0)>0 THEN co.pieces END AS pieces,co.note,co.created_by,co.operation_id,co.created_at,co.delivery_movement_id,co.work_revision,
  co.excess_quantity,co.excess_reason_catalog,co.excess_reason_code,co.covered_accepted_quantity,
  co.quantity AS captured_quantity,coalesce(x.q,0)::numeric(14,4) AS corrected_quantity,co.pieces AS captured_pieces
 FROM public.inventory_consumptions co LEFT JOIN (
   SELECT consumption_id,sum(quantity) AS q FROM public.inventory_capture_corrections
   WHERE laboratory_id=lab AND consumption_id IS NOT NULL GROUP BY consumption_id
 ) x ON x.consumption_id=co.id WHERE co.laboratory_id=lab
$$;
REVOKE ALL ON FUNCTION public.inventory_consumptions_net_bulk(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.inventory_consumptions_net_bulk(uuid) TO innovatech_api;

CREATE OR REPLACE FUNCTION public.inventory_material_lines(lab uuid, work_ids uuid[] DEFAULT NULL)
 RETURNS TABLE(work_id uuid,sku_id uuid,estimated numeric,consumed numeric,accepted numeric,accepted_effective numeric,
 duplicated numeric,pending numeric,excess numeric,open_unit boolean)
 LANGUAGE sql STABLE AS $$
 WITH w AS MATERIALIZED (SELECT id,work_revision FROM public.works WHERE laboratory_id=lab AND (work_ids IS NULL OR id=ANY(work_ids))),
 b AS (SELECT k.work_id,k.sku_id,coalesce(sum(k.e),0)::numeric(14,4) AS e,
   coalesce(sum(k.r),0) AS r,coalesce(sum(k.a),0)::numeric(14,4) AS a,bool_or(k.o) AS o
 FROM (
   SELECT l.work_id,l.sku_id,l.quantity AS e,NULL::numeric AS r,NULL::numeric AS a,false AS o
     FROM public.inventory_work_demand_current_lines l JOIN w ON w.id=l.work_id WHERE l.laboratory_id=lab AND l.sku_id IS NOT NULL
   UNION ALL SELECT n.work_id,n.sku_id,NULL,n.quantity,NULL,n.open_unit_id IS NOT NULL AND n.quantity>0
     FROM public.inventory_consumptions_net_bulk(lab) n JOIN w ON w.id=n.work_id AND w.work_revision=n.work_revision
   UNION ALL SELECT n.work_id,n.sku_id,NULL,-n.quantity,NULL,false
     FROM public.inventory_consumption_inutilizations n JOIN w ON w.id=n.work_id AND w.work_revision=n.work_revision WHERE n.laboratory_id=lab
   UNION ALL SELECT n.work_id,n.sku_id,NULL,NULL,n.quantity,false
     FROM public.inventory_demand_differences n JOIN w ON w.id=n.work_id AND w.work_revision=n.work_revision WHERE n.laboratory_id=lab AND n.status='aceptada'
   UNION ALL SELECT n.work_id,n.sku_id,NULL,NULL,NULL,false FROM public.stock_reservations n JOIN w ON w.id=n.work_id WHERE n.laboratory_id=lab
   UNION ALL SELECT n.work_id,n.sku_id,NULL,NULL,NULL,false FROM public.inventory_demand_differences n JOIN w ON w.id=n.work_id WHERE n.laboratory_id=lab
   UNION ALL SELECT n.work_id,n.sku_id,NULL,NULL,NULL,false FROM public.inventory_consumptions n JOIN w ON w.id=n.work_id WHERE n.laboratory_id=lab
 ) k GROUP BY k.work_id,k.sku_id)
 SELECT b.work_id,b.sku_id,b.e::numeric(14,4),b.r::numeric(14,4),b.a::numeric(14,4),
   (CASE WHEN b.o THEN 0 ELSE least(b.a,greatest(0,b.e-b.r)) END)::numeric(14,4),
   (CASE WHEN b.o THEN 0 ELSE b.a-least(b.a,greatest(0,b.e-b.r)) END)::numeric(14,4),
   (CASE WHEN b.o THEN 0 ELSE greatest(0,b.e-b.r-b.a) END)::numeric(14,4),
   (CASE WHEN b.o THEN 0 ELSE greatest(0,b.r-b.e) END)::numeric(14,4),b.o FROM b
$$;
