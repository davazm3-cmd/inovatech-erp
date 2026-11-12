-- Barras (All on X) como cuarto tipo de trabajo de Captura (PRO-04; David, 2026-11-11: «crear la opción de barras con lo que
-- tenemos»). Hasta aquí la barra solo existía como concepto de Implante cobrado por arcada o prótesis. El tipo nuevo admite
-- conceptos, alcances de segmento, especialidades del personal, catálogos técnicos (pruebas, elementos enviados) y demanda
-- de materiales igual que los otros tres. Plazo, conceptos, precios y rutas no traen valor de fábrica: esperan BAR-01..BAR-12.
ALTER TABLE catalog_items DROP CONSTRAINT catalog_items_category_check,
  ADD CONSTRAINT catalog_items_category_check CHECK (category IN ('fija','removible','implante','barras'));
ALTER TABLE staff_members DROP CONSTRAINT staff_members_specialties_check,
  ADD CONSTRAINT staff_members_specialties_check CHECK (specialties <@ ARRAY['fija','removible','implante','barras']::text[]);
ALTER TABLE customer_segment_scopes DROP CONSTRAINT customer_segment_scopes_work_type_check,
  ADD CONSTRAINT customer_segment_scopes_work_type_check CHECK (work_type IN ('fija','removible','implante','barras'));

-- Las funciones que enumeran los tipos se reescriben sobre su definición vigente: solo cambia la lista y la migración se
-- detiene si la lista esperada no aparece exactamente una vez (la función ya cambió y hay que revisarla a mano).
DO $$
DECLARE r record; def text; n int;
BEGIN
 FOR r IN SELECT * FROM (VALUES
   ('public.authorize_and_resume(uuid,uuid,uuid,uuid,jsonb,text)',
    $a$critical constant text[]:=ARRAY['fija','removible','implante'];$a$,
    $a$critical constant text[]:=ARRAY['fija','removible','implante','barras'];$a$),
   ('public.authorize_and_resume(uuid,uuid,uuid,uuid,jsonb,text)',
    $a$categories constant text[]:=ARRAY['fija','removible','implante','ortodoncia','guardas','servicios'];$a$,
    $a$categories constant text[]:=ARRAY['fija','removible','implante','barras','ortodoncia','guardas','servicios'];$a$),
   ('public.capture_guard_tech_attributes()',
    $a$t#>>'{}'<>ALL(ARRAY['fija','removible','implante','ortodoncia','guardas','servicios'])$a$,
    $a$t#>>'{}'<>ALL(ARRAY['fija','removible','implante','barras','ortodoncia','guardas','servicios'])$a$)
 ) AS v(fn,viejo,nuevo) LOOP
  def:=pg_get_functiondef(r.fn::regprocedure);
  n:=(length(def)-length(replace(def,r.viejo,'')))/length(r.viejo);
  IF n<>1 THEN RAISE EXCEPTION '226: % no contiene una sola vez la lista esperada (% veces); revise la función', r.fn, n; END IF;
  EXECUTE replace(def,r.viejo,r.nuevo);
 END LOOP;
END $$;

-- Demanda pendiente de inventario (055): la barra también consume material aunque su línea no traiga detalle.
CREATE OR REPLACE VIEW public.inventory_pending_demand AS
 SELECT e.laboratory_id,e.order_id,w.id AS work_id,e.id AS event_id,(e.quarantined_at IS NOT NULL) AS quarantined
 FROM public.business_events e
 CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(e.content->'demand')='array' THEN e.content->'demand' ELSE '[]'::jsonb END) d
 JOIN public.works w ON w.laboratory_id=e.laboratory_id AND w.order_id=e.order_id AND w.id::text=(d->>'work_id')
 JOIN public.order_admin oa ON (oa.laboratory_id,oa.order_id)=(e.laboratory_id,e.order_id)
 WHERE e.type='orden_enviada' AND e.published_at IS NULL AND oa.cancelled_at IS NULL AND w.retired_at IS NULL
   AND (jsonb_path_exists(d,'$.lines[*]') OR (d->>'category') IN ('fija','removible','implante','barras'))
   AND NOT (EXISTS(SELECT 1 FROM public.production_units pu WHERE pu.laboratory_id=w.laboratory_id AND pu.work_id=w.id)
    AND NOT EXISTS(SELECT 1 FROM public.production_units pu WHERE pu.laboratory_id=w.laboratory_id AND pu.work_id=w.id AND pu.status IN ('en_flujo','lista')));
