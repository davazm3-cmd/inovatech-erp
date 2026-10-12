-- Claves/nodos del snapshot ORIGINAL vigente de 081, exclusivamente para Diferencias.
-- No usa líneas de resolución, cantidades ni filtros nuevos por cancelación.
-- SKU malformado invalida la lectura rápida; nunca impide una escritura antes válida.
CREATE TABLE public.inventory_demand_original_headers (
 laboratory_id uuid NOT NULL,work_id uuid NOT NULL,event_id uuid,valid boolean NOT NULL,
 PRIMARY KEY(laboratory_id,work_id),
 FOREIGN KEY(laboratory_id,work_id) REFERENCES public.works(laboratory_id,id),
 FOREIGN KEY(laboratory_id,event_id) REFERENCES public.business_events(laboratory_id,id)
);
CREATE INDEX inventory_demand_original_invalid ON public.inventory_demand_original_headers(laboratory_id) WHERE NOT valid;
CREATE TABLE public.inventory_demand_original_pairs (
 laboratory_id uuid NOT NULL,work_id uuid NOT NULL,sku_id uuid NOT NULL,route_node text,
 PRIMARY KEY(laboratory_id,work_id,sku_id),
 FOREIGN KEY(laboratory_id,work_id) REFERENCES public.inventory_demand_original_headers(laboratory_id,work_id)
);
CREATE TABLE public.inventory_demand_original_state (
 laboratory_id uuid NOT NULL REFERENCES public.laboratory_context(id),id text NOT NULL CHECK(id='original'),fingerprint text NOT NULL,
 PRIMARY KEY(laboratory_id,id)
);
GRANT SELECT ON public.inventory_demand_original_headers,public.inventory_demand_original_pairs,public.inventory_demand_original_state TO innovatech_api;

CREATE FUNCTION public.inventory_demand_original_guard() RETURNS trigger
 LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF coalesce(current_setting('innovatech.demanda_original',true),'')<>'refresco' THEN
  RAISE EXCEPTION 'la demanda original solo la escribe su productor (%)',TG_TABLE_NAME;
 END IF;
 RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
END $$;
REVOKE ALL ON FUNCTION public.inventory_demand_original_guard() FROM PUBLIC;

-- Este oráculo reproduce el JSON original del camino vigente anterior. No convierte SKU.
CREATE FUNCTION public.inventory_demand_original_source(lab uuid,work_ids uuid[] DEFAULT NULL)
 RETURNS TABLE(work_id uuid,sku_text text,route_node text,document_count bigint)
 LANGUAGE sql STABLE SET search_path=pg_catalog,public,pg_temp AS $$
 WITH actual AS (
 SELECT c.event_id,array_agg(c.work_id::text) AS works FROM public.inventory_work_demand_current c
 WHERE c.laboratory_id=lab AND c.event_id IS NOT NULL AND(work_ids IS NULL OR c.work_id=ANY(work_ids)) GROUP BY c.event_id),
 documents AS(SELECT e.order_id,d,
  CASE WHEN d->>'work_id'=ANY(a.works) THEN(d->>'work_id')::uuid END AS work,
  count(*) OVER(PARTITION BY e.id,d->>'work_id') AS document_count
 FROM actual a JOIN public.business_events e ON e.laboratory_id=lab AND e.id=a.event_id
 CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(e.content->'demand')='array' THEN e.content->'demand' ELSE '[]'::jsonb END)d
 WHERE e.type='orden_enviada' AND(e.content->>'origin') IS DISTINCT FROM 'material_adicional' AND d->>'work_id'=ANY(a.works))
 SELECT x.work,l->>'sku_id',l->>'route_node',x.document_count FROM documents x
 CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(x.d->'lines')='array' THEN x.d->'lines' ELSE '[]'::jsonb END
   ||CASE WHEN jsonb_typeof(x.d->'material_coverage')='array' THEN x.d->'material_coverage' ELSE '[]'::jsonb END)l
 JOIN public.works w ON w.laboratory_id=lab AND w.id=x.work AND w.order_id=x.order_id
$$;
REVOKE ALL ON FUNCTION public.inventory_demand_original_source(uuid,uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.inventory_demand_original_source(uuid,uuid[]) TO innovatech_api;

CREATE FUNCTION public.inventory_demand_original_fill(lab uuid,work_ids uuid[]) RETURNS void
 LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE previous text:=coalesce(current_setting('innovatech.demanda_original',true),'');
BEGIN
 PERFORM set_config('innovatech.demanda_original','refresco',true);
 DELETE FROM public.inventory_demand_original_pairs WHERE laboratory_id=lab AND(work_ids IS NULL OR work_id=ANY(work_ids));
 DELETE FROM public.inventory_demand_original_headers WHERE laboratory_id=lab AND(work_ids IS NULL OR work_id=ANY(work_ids));
 WITH source AS MATERIALIZED(SELECT * FROM public.inventory_demand_original_source(lab,work_ids)),
 validity AS(SELECT s.work_id,bool_and(coalesce(pg_input_is_valid(s.sku_text,'uuid'),false) AND s.document_count=1) AS valid FROM source s GROUP BY s.work_id),
 headers AS(INSERT INTO public.inventory_demand_original_headers(laboratory_id,work_id,event_id,valid)
   SELECT lab,c.work_id,c.event_id,coalesce(v.valid,true) FROM public.inventory_work_demand_current c
   LEFT JOIN validity v ON v.work_id=c.work_id WHERE c.laboratory_id=lab AND(work_ids IS NULL OR c.work_id=ANY(work_ids)) RETURNING work_id)
 INSERT INTO public.inventory_demand_original_pairs(laboratory_id,work_id,sku_id,route_node)
 SELECT lab,s.work_id,CASE WHEN pg_input_is_valid(s.sku_text,'uuid') THEN s.sku_text::uuid END,max(s.route_node)
 FROM source s JOIN headers h ON h.work_id=s.work_id WHERE s.sku_text IS NOT NULL AND pg_input_is_valid(s.sku_text,'uuid')
 GROUP BY s.work_id,CASE WHEN pg_input_is_valid(s.sku_text,'uuid') THEN s.sku_text::uuid END;
 PERFORM set_config('innovatech.demanda_original',previous,true);
EXCEPTION WHEN OTHERS THEN
 PERFORM set_config('innovatech.demanda_original',previous,true);RAISE;
END $$;
REVOKE ALL ON FUNCTION public.inventory_demand_original_fill(uuid,uuid[]) FROM PUBLIC;

CREATE FUNCTION public.inventory_demand_original_changed() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' THEN PERFORM public.inventory_demand_original_fill(OLD.laboratory_id,ARRAY[OLD.work_id]);
 ELSE PERFORM public.inventory_demand_original_fill(NEW.laboratory_id,ARRAY[NEW.work_id]);END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.inventory_demand_original_changed() FROM PUBLIC;
CREATE TRIGGER inventory_demand_original_changed AFTER INSERT OR UPDATE OR DELETE ON public.inventory_work_demand_current
 FOR EACH ROW EXECUTE FUNCTION public.inventory_demand_original_changed();
ALTER TABLE public.inventory_work_demand_current ENABLE ALWAYS TRIGGER inventory_demand_original_changed;

CREATE FUNCTION public.inventory_demand_original_truncated() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE previous text:=coalesce(current_setting('innovatech.demanda_original',true),'');
BEGIN
 PERFORM set_config('innovatech.demanda_original','refresco',true);
 DELETE FROM public.inventory_demand_original_state;
 PERFORM set_config('innovatech.demanda_original',previous,true);RETURN NULL;
EXCEPTION WHEN OTHERS THEN PERFORM set_config('innovatech.demanda_original',previous,true);RAISE;
END $$;
REVOKE ALL ON FUNCTION public.inventory_demand_original_truncated() FROM PUBLIC;

-- Los modos originales de 081 y de las guardas históricas no cambian. Una
-- importación administrativa en réplica puede omitir esos productores: invalidar
-- explícitamente, sin bloquear escrituras que antes se permitían.
CREATE FUNCTION public.inventory_demand_original_invalidate() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE invalidate boolean:=false;previous text:=coalesce(current_setting('innovatech.demanda_original',true),'');
BEGIN
 IF TG_TABLE_NAME IN('inventory_work_demand_current','inventory_work_demand_current_lines') THEN
  invalidate:=coalesce(current_setting('innovatech.demanda_vigente',true),'')<>'refresco';
 ELSIF current_setting('session_replication_role')='replica' THEN
  IF TG_OP IN('INSERT','DELETE') THEN invalidate:=true;
  ELSIF TG_TABLE_NAME='works' THEN
   invalidate:=ROW(NEW.laboratory_id,NEW.id,NEW.order_id) IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.order_id);
  ELSIF TG_TABLE_NAME='business_events' THEN
   invalidate:=ROW(NEW.laboratory_id,NEW.id,NEW.order_id,NEW.type,NEW.content,NEW.sequence,NEW.selected_resolution_version)
     IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.order_id,OLD.type,OLD.content,OLD.sequence,OLD.selected_resolution_version);
  ELSE invalidate:=true;END IF;
 END IF;
 IF invalidate THEN
  PERFORM set_config('innovatech.demanda_original','refresco',true);
  DELETE FROM public.inventory_demand_original_state;
  PERFORM set_config('innovatech.demanda_original',previous,true);
 END IF;
 RETURN NULL;
EXCEPTION WHEN OTHERS THEN PERFORM set_config('innovatech.demanda_original',previous,true);RAISE;
END $$;
REVOKE ALL ON FUNCTION public.inventory_demand_original_invalidate() FROM PUBLIC;

DO $$DECLARE t text;BEGIN
 FOREACH t IN ARRAY ARRAY['works','business_events','event_resolutions','inventory_work_demand_current','inventory_work_demand_current_lines'] LOOP
  EXECUTE format('CREATE TRIGGER inventory_demand_original_invalidate AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.inventory_demand_original_invalidate()',t);
  EXECUTE format('ALTER TABLE public.%I ENABLE ALWAYS TRIGGER inventory_demand_original_invalidate',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['inventory_demand_original_headers','inventory_demand_original_pairs','inventory_demand_original_state'] LOOP
  EXECUTE format('CREATE TRIGGER inventory_demand_original_guard BEFORE INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.inventory_demand_original_guard()',t);
  EXECUTE format('CREATE TRIGGER inventory_demand_original_guard_truncate BEFORE TRUNCATE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION public.inventory_demand_original_guard()',t);
  EXECUTE format('ALTER TABLE public.%I ENABLE ALWAYS TRIGGER inventory_demand_original_guard',t);
  EXECUTE format('ALTER TABLE public.%I ENABLE ALWAYS TRIGGER inventory_demand_original_guard_truncate',t);
  EXECUTE format('CREATE TRIGGER health_record_change AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.health_record_change()',t);
  EXECUTE format('CREATE TRIGGER health_record_truncate AFTER TRUNCATE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION public.health_record_change()',t);
  EXECUTE format('ALTER TABLE public.%I ENABLE ALWAYS TRIGGER health_record_change',t);
  EXECUTE format('ALTER TABLE public.%I ENABLE ALWAYS TRIGGER health_record_truncate',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['works','business_events','event_resolutions','inventory_work_demand_current','inventory_work_demand_current_lines','laboratory_context',
   'inventory_demand_original_headers','inventory_demand_original_pairs','inventory_demand_original_state'] LOOP
  EXECUTE format('CREATE TRIGGER inventory_demand_original_truncated AFTER TRUNCATE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION public.inventory_demand_original_truncated()',t);
  EXECUTE format('ALTER TABLE public.%I ENABLE ALWAYS TRIGGER inventory_demand_original_truncated',t);
 END LOOP;
END $$;

CREATE FUNCTION public.inventory_demand_original_fingerprint() RETURNS text
 LANGUAGE sql STABLE PARALLEL SAFE SET search_path=pg_catalog,public,pg_temp AS $$
 WITH tables AS(SELECT c.oid,c.relfilenode,c.relrowsecurity,c.relkind,
  (SELECT string_agg(a.attnum::text||':'||a.attname||':'||a.atttypid::text||':'||a.atttypmod::text||':'||a.attcollation::text,',' ORDER BY a.attnum)
    FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped) AS structure,
  (SELECT string_agg(pg_get_constraintdef(k.oid),',' ORDER BY k.conname) FROM pg_constraint k WHERE k.conrelid=c.oid) AS constraints
  FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relname IN('works','business_events','event_resolutions',
   'inventory_work_demand_current','inventory_work_demand_current_lines','laboratory_context',
   'inventory_demand_original_headers','inventory_demand_original_pairs','inventory_demand_original_state')),
 expected(table_name,trigger_name,function_name) AS(VALUES
  ('works','inventory_work_demand_on_work','inventory_work_demand_sync'),('business_events','inventory_work_demand_on_event','inventory_work_demand_sync'),
  ('business_events','inventory_work_demand_on_resolution_choice','inventory_work_demand_sync'),('event_resolutions','inventory_work_demand_on_resolution','inventory_work_demand_sync'),
  ('works','work_parent','protect_work_parent'),('business_events','immutable_event','publish_event_only'),
  ('event_resolutions','immutable_resolution','immutable_record'),
  ('inventory_work_demand_current','guard_inventory_work_demand_current','guard_inventory_work_demand_current'),
  ('inventory_work_demand_current','guard_inventory_work_demand_current_truncate','guard_inventory_work_demand_current'),
  ('inventory_work_demand_current_lines','guard_inventory_work_demand_current_lines','guard_inventory_work_demand_current'),
  ('inventory_work_demand_current_lines','guard_inventory_work_demand_current_lines_truncate','guard_inventory_work_demand_current'),
  ('inventory_work_demand_current','inventory_demand_original_changed','inventory_demand_original_changed'),
  ('laboratory_context','inventory_demand_original_initial','inventory_demand_original_initial')),
 projection_expected AS(SELECT t,n,f FROM unnest(ARRAY['inventory_demand_original_headers','inventory_demand_original_pairs','inventory_demand_original_state'])t
  CROSS JOIN(VALUES('inventory_demand_original_guard','inventory_demand_original_guard'),('inventory_demand_original_guard_truncate','inventory_demand_original_guard'),
   ('health_record_change','health_record_change'),('health_record_truncate','health_record_change'))x(n,f)),
 truncate_expected AS(SELECT t,'inventory_demand_original_truncated','inventory_demand_original_truncated'
  FROM unnest(ARRAY['works','business_events','event_resolutions','inventory_work_demand_current','inventory_work_demand_current_lines','laboratory_context',
   'inventory_demand_original_headers','inventory_demand_original_pairs','inventory_demand_original_state'])t),
 invalidate_expected AS(SELECT t,'inventory_demand_original_invalidate','inventory_demand_original_invalidate'
  FROM unnest(ARRAY['works','business_events','event_resolutions','inventory_work_demand_current','inventory_work_demand_current_lines'])t),
 all_expected AS(SELECT * FROM expected UNION ALL SELECT * FROM projection_expected UNION ALL SELECT * FROM truncate_expected UNION ALL SELECT * FROM invalidate_expected),
 triggers AS(SELECT g.oid,g.xmin::text AS revision,g.tgenabled,g.tgfoid,pg_get_triggerdef(g.oid) AS definition,
   p.proname=e.function_name AND p.pronamespace='public'::regnamespace AS correct,
   CASE WHEN e.trigger_name IN('inventory_work_demand_on_work','inventory_work_demand_on_event','inventory_work_demand_on_resolution_choice','inventory_work_demand_on_resolution',
    'work_parent','immutable_event','immutable_resolution','guard_inventory_work_demand_current','guard_inventory_work_demand_current_truncate',
    'guard_inventory_work_demand_current_lines','guard_inventory_work_demand_current_lines_truncate') THEN 'O' ELSE 'A' END AS required_mode
  FROM all_expected e LEFT JOIN pg_class c ON c.relnamespace='public'::regnamespace AND c.relname=e.table_name
  LEFT JOIN pg_trigger g ON g.tgrelid=c.oid AND g.tgname=e.trigger_name LEFT JOIN pg_proc p ON p.oid=g.tgfoid),
 functions AS(SELECT p.oid,p.xmin::text AS revision,pg_get_functiondef(p.oid) AS definition FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.proname IN(
   'inventory_work_demand_event','inventory_work_demand_refresh','inventory_work_demand_sync','guard_inventory_work_demand_current','publish_event_only','protect_work_parent','immutable_record',
   'inventory_demand_original_source','inventory_demand_original_fill','inventory_demand_original_changed','inventory_demand_original_truncated',
   'inventory_demand_original_guard','inventory_demand_original_rebuild','inventory_demand_original_initial','health_record_change',
   'inventory_demand_original_fingerprint','inventory_demand_original_valid','inventory_demand_original_invalidate'))
 SELECT CASE WHEN(SELECT count(*)=9 AND bool_and(relkind='r' AND NOT relrowsecurity) FROM tables)
  AND(SELECT count(*)=39 AND bool_and(coalesce(tgenabled=required_mode AND correct,false)) FROM triggers)
  AND(SELECT count(*)=18 FROM functions)
 THEN md5((SELECT string_agg(oid::text||':'||relfilenode::text||':'||structure||':'||coalesce(constraints,''),',' ORDER BY oid) FROM tables)||':'||
  (SELECT string_agg(oid::text||':'||revision||':'||definition,',' ORDER BY oid) FROM triggers)||':'||
  (SELECT string_agg(oid::text||':'||revision||':'||definition,',' ORDER BY oid) FROM functions)) END
$$;
REVOKE ALL ON FUNCTION public.inventory_demand_original_fingerprint() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.inventory_demand_original_fingerprint() TO innovatech_api;

CREATE FUNCTION public.inventory_demand_original_valid(lab uuid) RETURNS boolean
 LANGUAGE sql STABLE PARALLEL SAFE SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT coalesce((SELECT s.fingerprint=public.inventory_demand_original_fingerprint() FROM public.inventory_demand_original_state s
   WHERE s.laboratory_id=lab AND s.id='original'),false)
 AND NOT EXISTS(SELECT 1 FROM public.inventory_demand_original_headers h WHERE h.laboratory_id=lab AND NOT h.valid)
 AND NOT EXISTS(SELECT 1 FROM public.works w LEFT JOIN public.inventory_work_demand_current c
  ON(c.laboratory_id,c.work_id)=(w.laboratory_id,w.id) WHERE w.laboratory_id=lab AND c.work_id IS NULL)
 AND NOT EXISTS(SELECT 1 FROM public.inventory_work_demand_current c LEFT JOIN public.inventory_demand_original_headers h
  ON(h.laboratory_id,h.work_id)=(c.laboratory_id,c.work_id) WHERE c.laboratory_id=lab AND(h.work_id IS NULL OR h.event_id IS DISTINCT FROM c.event_id))
 AND NOT EXISTS(SELECT 1 FROM public.inventory_demand_original_headers h LEFT JOIN public.inventory_work_demand_current c
  ON(c.laboratory_id,c.work_id)=(h.laboratory_id,h.work_id) WHERE h.laboratory_id=lab AND c.work_id IS NULL)
$$;
REVOKE ALL ON FUNCTION public.inventory_demand_original_valid(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.inventory_demand_original_valid(uuid) TO innovatech_api;

CREATE FUNCTION public.inventory_demand_original_rebuild() RETURNS void
 LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE lab record;previous text:=coalesce(current_setting('innovatech.demanda_original',true),'');signature text;
BEGIN
 LOCK TABLE public.works,public.business_events,public.event_resolutions,public.inventory_work_demand_current,
  public.inventory_work_demand_current_lines IN SHARE MODE;
 signature:=public.inventory_demand_original_fingerprint();IF signature IS NULL THEN RAISE EXCEPTION 'Productores de demanda original incompletos';END IF;
 -- No convertir una importación que omitió 081 en una proyección aparentemente
 -- válida. Comparar los punteros con el historial canónico en conjuntos.
 IF EXISTS(WITH events AS(SELECT DISTINCT ON(e.laboratory_id,e.order_id,d->>'work_id')
   e.laboratory_id,e.order_id,d->>'work_id' AS work_text,e.id AS event_id
   FROM public.business_events e CROSS JOIN LATERAL jsonb_array_elements(
    CASE WHEN jsonb_typeof(e.content->'demand')='array' THEN e.content->'demand' ELSE '[]'::jsonb END)d
   WHERE e.type='orden_enviada' AND(e.content->>'origin') IS DISTINCT FROM 'material_adicional'
   ORDER BY e.laboratory_id,e.order_id,d->>'work_id',e.sequence DESC)
  SELECT 1 FROM public.works w LEFT JOIN public.inventory_work_demand_current c ON(c.laboratory_id,c.work_id)=(w.laboratory_id,w.id)
  LEFT JOIN events e ON(e.laboratory_id,e.order_id,e.work_text)=(w.laboratory_id,w.order_id,w.id::text)
  WHERE c.work_id IS NULL OR c.event_id IS DISTINCT FROM e.event_id) THEN
   RAISE EXCEPTION 'Demanda 081 incompleta: reparar sus punteros antes de reconstruir demanda original';
 END IF;
 PERFORM set_config('innovatech.demanda_original','refresco',true);
 DELETE FROM public.inventory_demand_original_pairs;DELETE FROM public.inventory_demand_original_headers;DELETE FROM public.inventory_demand_original_state;
 FOR lab IN SELECT id FROM public.laboratory_context ORDER BY id LOOP
  PERFORM public.inventory_demand_original_fill(lab.id,NULL);
  INSERT INTO public.inventory_demand_original_state(laboratory_id,id,fingerprint) VALUES(lab.id,'original',signature);
 END LOOP;
 PERFORM set_config('innovatech.demanda_original',previous,true);
EXCEPTION WHEN OTHERS THEN PERFORM set_config('innovatech.demanda_original',previous,true);RAISE;
END $$;
REVOKE ALL ON FUNCTION public.inventory_demand_original_rebuild() FROM PUBLIC;
CREATE FUNCTION public.inventory_demand_original_initial() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE previous text:=coalesce(current_setting('innovatech.demanda_original',true),'');
BEGIN
 PERFORM set_config('innovatech.demanda_original','refresco',true);
 INSERT INTO public.inventory_demand_original_state(laboratory_id,id,fingerprint) VALUES(NEW.id,'original',public.inventory_demand_original_fingerprint());
 PERFORM set_config('innovatech.demanda_original',previous,true);RETURN NULL;
EXCEPTION WHEN OTHERS THEN PERFORM set_config('innovatech.demanda_original',previous,true);RAISE;
END $$;
REVOKE ALL ON FUNCTION public.inventory_demand_original_initial() FROM PUBLIC;
CREATE TRIGGER inventory_demand_original_initial AFTER INSERT ON public.laboratory_context FOR EACH ROW EXECUTE FUNCTION public.inventory_demand_original_initial();
ALTER TABLE public.laboratory_context ENABLE ALWAYS TRIGGER inventory_demand_original_initial;
SELECT public.inventory_demand_original_rebuild();
