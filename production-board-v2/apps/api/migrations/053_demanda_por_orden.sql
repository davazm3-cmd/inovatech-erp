-- 053 · Rendimiento: la demanda estimada de un trabajo se busca solo en los eventos de su orden.
-- inventory_estimated_quantity (045) recorría todos los orden_enviada del laboratorio y desplegaba el JSON de demanda de cada
-- uno para encontrar un trabajo: cada llamada crecía con el historial completo. La lista del tablero la llama por cada reserva
-- (estado de materiales) y con ~700 eventos ya tardaba más de 5 s. Un trabajo pertenece a una sola orden y la demanda de sus
-- trabajos solo viaja en los eventos de esa orden, así que el resultado es el mismo.
CREATE INDEX business_events_order ON public.business_events(laboratory_id,order_id,type,sequence DESC);

CREATE OR REPLACE FUNCTION public.inventory_estimated_quantity(lab uuid, work uuid, sku uuid) RETURNS numeric
 LANGUAGE sql STABLE SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT coalesce(sum((l->>'quantity')::numeric),0)::numeric(14,4)
 FROM (SELECT d AS dem FROM public.business_events e
   CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(e.content->'demand')='array' THEN e.content->'demand' ELSE '[]'::jsonb END) d
   WHERE e.laboratory_id=lab AND e.type='orden_enviada'
     AND e.order_id=(SELECT w.order_id FROM public.works w WHERE w.laboratory_id=lab AND w.id=work)
     AND d->>'work_id'=work::text AND (e.content->>'origin') IS DISTINCT FROM 'material_adicional'
   ORDER BY e.sequence DESC LIMIT 1) u
 CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(u.dem->'lines')='array' THEN u.dem->'lines' ELSE '[]'::jsonb END
   || CASE WHEN jsonb_typeof(u.dem->'material_coverage')='array' THEN u.dem->'material_coverage' ELSE '[]'::jsonb END) l
 WHERE l->>'sku_id'=sku::text
$$;
