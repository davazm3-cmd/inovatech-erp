-- 055 · Demanda vigente de un trabajo: una sola definición (auditoría técnica del 2026-10-06, H-13: ARQ-04 y FUN-01).
-- La demanda congelada de un trabajo se proyectaba en seis sitios con tres variantes, y solo dos aplicaban la resolución
-- autorizada: el estimado D20 de un trabajo crítico liberado con una resolución quedaba en 0 aunque se reservara lo
-- autorizado. Aquí queda la definición única, en SQL, para todo el que lea la demanda de un trabajo:
--  · inventory_work_demand_event: el evento vigente de la demanda del trabajo, el último orden_enviada completo de su orden que
--    lo incluye (el de material adicional no cuenta: vuelve a reservar parte de esa misma demanda y no la cambia);
--  · inventory_work_demand: sus líneas, con la resolución autorizada que ese evento tenga seleccionada (sus líneas sustituyen
--    por completo las del snapshot para ese trabajo) y, aparte, la parte que cubre material entregado por resolver
--    (material_coverage, 040: informativa, el consumidor no la reserva). kind: 'linea' o 'cobertura';
--  · inventory_estimated_quantity (045 y 053) se redefine sobre ella: el estimado D20 ya incluye la resolución autorizada;
--  · inventory_pending_demand: la demanda que Inventarios aún no procesa (evento sin publicar: en curso, en reintento o en
--    cuarentena) de un trabajo vigente, de una orden sin cancelar y sin todas sus unidades cerradas. La compuerta de Calidad y el
--    estado de materiales la tratan como pendiente, no como «sin demanda». Un evento sin publicar siempre es el vigente o uno
--    de material adicional: corregir la orden y reservar material adicional se rechazan mientras haya uno (DEMANDA_PENDIENTE).
-- El consumidor del evento (src/inventory.js) sigue leyendo SU evento, por diseño: procesa una demanda congelada concreta.
-- Sin datos ni reglas de negocio nuevas: solo lecturas. Mismas firmas que las funciones que reemplaza.

-- 1. Evento vigente de la demanda de un trabajo (una fila o ninguna). Los textos del evento no se convierten sin validarlos:
--    un contenido fuera de contrato nunca hace fallar una lectura.
CREATE FUNCTION public.inventory_work_demand_event(lab uuid, work uuid)
 RETURNS TABLE(event_id uuid, event_sequence bigint, warehouse_id uuid, published boolean, quarantined boolean, resolution_version integer,
  work_demand jsonb)
 LANGUAGE sql STABLE SET search_path=pg_catalog,public,pg_temp AS $$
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

-- 2. Demanda vigente del trabajo, línea por línea (resolución autorizada aplicada; cobertura aparte).
CREATE FUNCTION public.inventory_work_demand(lab uuid, work uuid)
 RETURNS TABLE(event_id uuid, published boolean, quarantined boolean, resolution_version integer, replaced boolean, kind text, sku_id uuid, unit text,
  quantity numeric)
 LANGUAGE sql STABLE SET search_path=pg_catalog,public,pg_temp AS $$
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

-- 3. Estimado D20 de una línea (045, 053): la demanda vigente del artículo, líneas y cobertura, con la resolución autorizada.
CREATE OR REPLACE FUNCTION public.inventory_estimated_quantity(lab uuid, work uuid, sku uuid) RETURNS numeric
 LANGUAGE sql STABLE SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT coalesce(sum(d.quantity),0)::numeric(14,4) FROM public.inventory_work_demand(lab,work) d WHERE d.sku_id=sku
$$;

-- 4. Demanda que Inventarios aún no procesa. Una fila por trabajo y evento sin publicar que lleva demanda (líneas, o un trabajo
--    de categoría crítica, que se resuelve con una resolución autorizada). Sin las órdenes canceladas, los trabajos retirados ni
--    los trabajos con todas sus unidades entregadas o canceladas: a esos el consumidor ya no les reserva.
--    El estado de materiales la consulta por cada orden y cada unidad del tablero: el índice parcial solo guarda los eventos
--    orden_enviada sin publicar (pocos, también los de cuarentena), así la consulta no crece con la historia publicada.
CREATE INDEX business_events_demanda_pendiente ON public.business_events(laboratory_id,order_id) WHERE type='orden_enviada' AND published_at IS NULL;
CREATE VIEW public.inventory_pending_demand AS
 SELECT e.laboratory_id,e.order_id,w.id AS work_id,e.id AS event_id,(e.quarantined_at IS NOT NULL) AS quarantined
 FROM public.business_events e
 CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(e.content->'demand')='array' THEN e.content->'demand' ELSE '[]'::jsonb END) d
 JOIN public.works w ON w.laboratory_id=e.laboratory_id AND w.order_id=e.order_id AND w.id::text=(d->>'work_id')
 JOIN public.order_admin oa ON (oa.laboratory_id,oa.order_id)=(e.laboratory_id,e.order_id)
 WHERE e.type='orden_enviada' AND e.published_at IS NULL AND oa.cancelled_at IS NULL AND w.retired_at IS NULL
   AND (jsonb_path_exists(d,'$.lines[*]') OR (d->>'category') IN ('fija','removible','implante'))
   AND NOT (EXISTS(SELECT 1 FROM public.production_units pu WHERE pu.laboratory_id=w.laboratory_id AND pu.work_id=w.id)
    AND NOT EXISTS(SELECT 1 FROM public.production_units pu WHERE pu.laboratory_id=w.laboratory_id AND pu.work_id=w.id AND pu.status IN ('en_flujo','lista')));

-- 5. Privilegios del runtime (src/privilegios/055_demanda_vigente.js): solo lectura de la vista. Las funciones son de solo
--    lectura y se ejecutan con los privilegios de quien las llama, como las de 045.
GRANT SELECT ON public.inventory_pending_demand TO innovatech_api;
