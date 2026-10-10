-- La fórmula D20 de 081, agregada por conjuntos para auditorías y listados de todo el historial.
-- No guarda precálculos ni cambia la función canónica por línea; la equivalencia se prueba contra ella.
CREATE FUNCTION public.inventory_material_lines(lab uuid, work_ids uuid[] DEFAULT NULL)
 RETURNS TABLE(work_id uuid,sku_id uuid,estimated numeric,consumed numeric,accepted numeric,accepted_effective numeric,
 duplicated numeric,pending numeric,excess numeric,open_unit boolean)
 LANGUAGE sql STABLE AS $$
 WITH w AS MATERIALIZED (SELECT id,work_revision FROM public.works WHERE laboratory_id=lab AND (work_ids IS NULL OR id=ANY(work_ids))),
 d AS (SELECT l.work_id,l.sku_id,sum(l.quantity)::numeric(14,4) AS q FROM public.inventory_work_demand_current_lines l
   JOIN w ON w.id=l.work_id WHERE l.laboratory_id=lab AND l.sku_id IS NOT NULL GROUP BY l.work_id,l.sku_id),
 c AS (SELECT n.work_id,n.sku_id,sum(n.quantity) AS q,bool_or(n.open_unit_id IS NOT NULL AND n.quantity>0) AS abierta
   FROM public.inventory_consumptions_net n JOIN w ON w.id=n.work_id AND w.work_revision=n.work_revision
   WHERE n.laboratory_id=lab GROUP BY n.work_id,n.sku_id),
 i AS (SELECT n.work_id,n.sku_id,sum(n.quantity) AS q FROM public.inventory_consumption_inutilizations n
   JOIN w ON w.id=n.work_id AND w.work_revision=n.work_revision WHERE n.laboratory_id=lab GROUP BY n.work_id,n.sku_id),
 a AS (SELECT n.work_id,n.sku_id,sum(n.quantity)::numeric(14,4) AS q FROM public.inventory_demand_differences n
   JOIN w ON w.id=n.work_id AND w.work_revision=n.work_revision WHERE n.laboratory_id=lab AND n.status='aceptada' GROUP BY n.work_id,n.sku_id),
 k AS (SELECT work_id,sku_id FROM d UNION SELECT work_id,sku_id FROM c UNION SELECT work_id,sku_id FROM i UNION SELECT work_id,sku_id FROM a
   UNION SELECT n.work_id,n.sku_id FROM public.stock_reservations n JOIN w ON w.id=n.work_id WHERE n.laboratory_id=lab
   UNION SELECT n.work_id,n.sku_id FROM public.inventory_demand_differences n JOIN w ON w.id=n.work_id WHERE n.laboratory_id=lab
   UNION SELECT n.work_id,n.sku_id FROM public.inventory_consumptions n JOIN w ON w.id=n.work_id WHERE n.laboratory_id=lab),
 b AS (SELECT k.work_id,k.sku_id,coalesce(d.q,0) AS e,coalesce(c.q,0)-coalesce(i.q,0) AS r,coalesce(a.q,0) AS a,
   coalesce(c.abierta,false) AS o FROM k LEFT JOIN d USING(work_id,sku_id) LEFT JOIN c USING(work_id,sku_id)
   LEFT JOIN i USING(work_id,sku_id) LEFT JOIN a USING(work_id,sku_id))
 SELECT b.work_id,b.sku_id,b.e::numeric(14,4),b.r::numeric(14,4),b.a::numeric(14,4),
   (CASE WHEN b.o THEN 0 ELSE least(b.a,greatest(0,b.e-b.r)) END)::numeric(14,4),
   (CASE WHEN b.o THEN 0 ELSE b.a-least(b.a,greatest(0,b.e-b.r)) END)::numeric(14,4),
   (CASE WHEN b.o THEN 0 ELSE greatest(0,b.e-b.r-b.a) END)::numeric(14,4),
   (CASE WHEN b.o THEN 0 ELSE greatest(0,b.r-b.e) END)::numeric(14,4),b.o FROM b
$$;
REVOKE ALL ON FUNCTION public.inventory_material_lines(uuid,uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.inventory_material_lines(uuid,uuid[]) TO innovatech_api;
