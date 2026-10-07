-- 059 · Rendimiento: la demanda vigente (055) se expande en la consulta que la usa (etapa 1 de la auditoría técnica del
-- 2026-10-06, H-09 y H-12; la 057 y la 058 son de la etapa 4).
-- inventory_work_demand_event, inventory_work_demand e inventory_estimated_quantity llevaban SET search_path: PostgreSQL no
-- expande en línea una función con SET y, además, cambia la configuración en cada llamada. La línea de material D20
-- (inventory_material_line, 054) las evalúa por cada trabajo y artículo de la historia (conciliación de Inventarios en Salud
-- del dato, estado de materiales del tablero y de Producción, Diferencias de consumo): con 5 400 órdenes, cada línea costaba
-- casi el doble que con la definición anterior a la 055. Aquí van los MISMOS cuerpos de la 055, sin el SET (−20 % por línea
-- medido; inventory_work_demand se expande en quien la une). Nada cambia de lo que devuelven.
-- Como en la 054: sin SET, cada nombre va calificado con public. y los operadores y funciones del sistema se resuelven en
-- pg_catalog (siempre primero); el runtime no puede crear objetos en public ni tablas temporales. Siguen siendo SECURITY
-- INVOKER, y sus privilegios no cambian (CREATE OR REPLACE los conserva).

CREATE OR REPLACE FUNCTION public.inventory_work_demand_event(lab uuid, work uuid)
 RETURNS TABLE(event_id uuid, event_sequence bigint, warehouse_id uuid, published boolean, quarantined boolean, resolution_version integer,
  work_demand jsonb)
 LANGUAGE sql STABLE AS $$
 SELECT e.id,e.sequence,
  CASE WHEN (e.content->>'warehouse_id') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN (e.content->>'warehouse_id')::uuid END,
  e.published_at IS NOT NULL,e.quarantined_at IS NOT NULL,e.selected_resolution_version,d
 FROM public.business_events e
 CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(e.content->'demand')='array' THEN e.content->'demand' ELSE '[]'::jsonb END) d
 WHERE e.laboratory_id=lab AND e.type='orden_enviada'
   AND e.order_id=(SELECT w.order_id FROM public.works w WHERE w.laboratory_id=lab AND w.id=work)
   AND d->>'work_id'=work::text AND (e.content->>'origin') IS DISTINCT FROM 'material_adicional'
 ORDER BY e.sequence DESC LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.inventory_work_demand(lab uuid, work uuid)
 RETURNS TABLE(event_id uuid, published boolean, quarantined boolean, resolution_version integer, replaced boolean, kind text, sku_id uuid, unit text,
  quantity numeric)
 LANGUAGE sql STABLE AS $$
 WITH ev AS (SELECT * FROM public.inventory_work_demand_event(lab,work)),
 res AS (SELECT CASE WHEN jsonb_typeof(x->'lines')='array' THEN x->'lines' ELSE '[]'::jsonb END AS lines FROM ev
   JOIN public.event_resolutions r ON r.laboratory_id=lab AND r.event_id=ev.event_id AND r.version=ev.resolution_version
   CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(r.authorized_demand)='array' THEN r.authorized_demand ELSE '[]'::jsonb END) x
   WHERE x->>'work_id'=work::text LIMIT 1)
 SELECT ev.event_id,ev.published,ev.quarantined,ev.resolution_version,EXISTS(SELECT 1 FROM res),l.kind,
  CASE WHEN (l.line->>'sku_id') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN (l.line->>'sku_id')::uuid END,
  l.line->>'unit',
  CASE WHEN (l.line->>'quantity') ~ '^(0|[1-9][0-9]*)(\.[0-9]+)?$' THEN (l.line->>'quantity')::numeric END
 FROM ev CROSS JOIN LATERAL (
   SELECT 'linea'::text AS kind,x AS line FROM jsonb_array_elements(coalesce((SELECT lines FROM res),
     CASE WHEN jsonb_typeof(ev.work_demand->'lines')='array' THEN ev.work_demand->'lines' ELSE '[]'::jsonb END)) x
   UNION ALL
   SELECT 'cobertura',x FROM jsonb_array_elements(CASE WHEN jsonb_typeof(ev.work_demand->'material_coverage')='array'
     THEN ev.work_demand->'material_coverage' ELSE '[]'::jsonb END) x) l
$$;

CREATE OR REPLACE FUNCTION public.inventory_estimated_quantity(lab uuid, work uuid, sku uuid) RETURNS numeric
 LANGUAGE sql STABLE AS $$
 SELECT coalesce(sum(d.quantity),0)::numeric(14,4) FROM public.inventory_work_demand(lab,work) d WHERE d.sku_id=sku
$$;
