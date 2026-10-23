-- Lecturas del estado de materiales: la custodia ya resuelta no interviene en
-- NOT EXISTS(pending+in_return+rejected>0). Evita buscarla por trabajo y leer
-- su heap para descartarla. El segundo índice cubre las columnas necesarias
-- de las reservas vigentes; MVCC puede exigir acceso al heap por visibilidad.
CREATE INDEX inventory_delivery_custody_unresolved_work
 ON public.inventory_delivery_custody(laboratory_id,work_id)
 WHERE pending+in_return+rejected>0;
CREATE INDEX stock_reservations_order_material_status
 ON public.stock_reservations(laboratory_id,order_id)
 INCLUDE(work_id,sku_id,status) WHERE status<>'cancelada';
-- La existencia de demanda antes de aprobar no necesita deserializar el JSON
-- del evento en cada lectura. El predicado coincide con la consulta canónica.
CREATE INDEX business_events_order_has_material_demand
 ON public.business_events(laboratory_id,order_id)
 WHERE type='orden_enviada' AND jsonb_path_exists(content,'$.demand[*].lines[*]');
