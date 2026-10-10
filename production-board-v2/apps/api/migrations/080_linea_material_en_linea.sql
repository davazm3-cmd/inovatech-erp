-- 080 · Línea de material D20 sin llamadas a funciones por componente (volumen en CI, 2026-10-09).
-- inventory_material_line (054) se evalúa una vez por reserva surtida en el estado de materiales del tablero de órdenes y de
-- Producción (estadoMaterialesSql), y también en la conciliación de Inventarios, Salud del dato y Diferencias de consumo. Sus
-- componentes eran tres llamadas a funciones escalares (inventory_estimated_quantity, inventory_satisfied_quantity e
-- inventory_accepted_quantity); PostgreSQL no expande en línea una función escalar con FROM, así que cada línea pagaba tres
-- ejecuciones de función (y dos con SET search_path). Con 2 000 órdenes, eso era unos 0,043 ms por línea y la mayor parte del
-- tiempo de GET /tablero/ordenes (1 793 líneas) y de GET /produccion/unidades (885): con 20 usuarios el pool se llenaba y, en
-- CI, la espera de una conexión pasó de 5 s (503 «timeout exceeded when trying to connect»).
-- Aquí los MISMOS cuerpos van como subconsultas escalares dentro de la línea (el planificador las prepara una vez por consulta):
--  · estimado = la suma de inventory_work_demand (059) del artículo (el cuerpo de inventory_estimated_quantity);
--  · satisfecho = consumo neto de la versión vigente menos lo inutilizado en ella (el cuerpo de inventory_satisfied_quantity, 051);
--    sin trabajo, nulo, y la línea lo vuelve 0 como antes;
--  · aceptado = diferencias aceptadas en la versión vigente (el cuerpo de inventory_accepted_quantity, 045).
-- Nada cambia de lo que devuelve (lo fija test-erp/linea-material.test.js contra las tres funciones, que siguen existiendo).
-- Como en la 054: sin SET, cada nombre va calificado con public.; sigue siendo SECURITY INVOKER y CREATE OR REPLACE conserva
-- sus privilegios. Sin datos de ejemplo ni privilegios nuevos.

CREATE OR REPLACE FUNCTION public.inventory_material_line(lab uuid, work uuid, sku uuid)
 RETURNS TABLE(estimated numeric, consumed numeric, accepted numeric, accepted_effective numeric, duplicated numeric, pending numeric, excess numeric,
  open_unit boolean)
 LANGUAGE sql STABLE AS $$
 SELECT b.e::numeric(14,4),b.r::numeric(14,4),b.a::numeric(14,4),(CASE WHEN b.o THEN 0 ELSE least(b.a,greatest(0,b.e-b.r)) END)::numeric(14,4),
  (CASE WHEN b.o THEN 0 ELSE b.a-least(b.a,greatest(0,b.e-b.r)) END)::numeric(14,4),(CASE WHEN b.o THEN 0 ELSE greatest(0,b.e-b.r-b.a) END)::numeric(14,4),
  (CASE WHEN b.o THEN 0 ELSE greatest(0,b.r-b.e) END)::numeric(14,4),b.o
 FROM (SELECT
   (SELECT coalesce(sum(d.quantity),0)::numeric(14,4) FROM public.inventory_work_demand(lab,work) d WHERE d.sku_id=sku) AS e,
   coalesce((SELECT coalesce((SELECT sum(co.quantity) FROM public.inventory_consumptions_net co WHERE co.laboratory_id=lab AND co.work_id=work
       AND co.sku_id=sku AND co.work_revision=w.work_revision),0)
     -coalesce((SELECT sum(i.quantity) FROM public.inventory_consumption_inutilizations i WHERE i.laboratory_id=lab AND i.work_id=work AND i.sku_id=sku
       AND i.work_revision=w.work_revision),0)
    FROM public.works w WHERE w.laboratory_id=lab AND w.id=work),0) AS r,
   (SELECT coalesce(sum(d.quantity),0)::numeric(14,4) FROM public.inventory_demand_differences d
    JOIN public.works w ON (w.laboratory_id,w.id)=(d.laboratory_id,d.work_id)
    WHERE d.laboratory_id=lab AND d.work_id=work AND d.sku_id=sku AND d.status='aceptada' AND d.work_revision=w.work_revision) AS a,
   EXISTS(SELECT 1 FROM public.inventory_consumptions_net u JOIN public.works uw ON (uw.laboratory_id,uw.id)=(u.laboratory_id,u.work_id)
     WHERE u.laboratory_id=lab AND u.work_id=work AND u.sku_id=sku AND u.open_unit_id IS NOT NULL AND u.work_revision=uw.work_revision AND u.quantity>0) AS o
   OFFSET 0) b
$$;
