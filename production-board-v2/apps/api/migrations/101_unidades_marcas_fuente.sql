-- 101 · Sólo la fuente RAW de Unidades. No cambia hechos ni el modelo.
-- Todas las referencias OLD/NEW se registran sin consultar existencia de UP.
CREATE TABLE public.unit_changes (
 laboratory_id uuid NOT NULL REFERENCES public.laboratory_context(id),
 instance_started timestamptz NOT NULL,transaction_id xid8 NOT NULL,
 scope_kind text NOT NULL CHECK(scope_kind IN ('global','order','work','unit')),
 scope_id uuid NOT NULL CHECK((scope_kind='global')=(scope_id='00000000-0000-0000-0000-000000000000'::uuid)),
 PRIMARY KEY(laboratory_id,instance_started,transaction_id,scope_kind,scope_id)
);
CREATE INDEX unit_changes_since ON public.unit_changes(laboratory_id,instance_started,transaction_id DESC);
CREATE INDEX unit_changes_unit ON public.unit_changes(laboratory_id,instance_started,transaction_id DESC) WHERE scope_kind='unit';
CREATE INDEX unit_changes_scope ON public.unit_changes(laboratory_id,instance_started,scope_kind,scope_id,transaction_id DESC);
CREATE TABLE public.unit_change_state(id text PRIMARY KEY CHECK(id='unidades'),fingerprint text NOT NULL);
GRANT SELECT ON public.unit_changes,public.unit_change_state TO innovatech_api;

CREATE FUNCTION public.unit_changes_immutable() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN RAISE EXCEPTION 'Las marcas de Unidades solo admiten altas';END $$;
REVOKE ALL ON FUNCTION public.unit_changes_immutable() FROM PUBLIC,innovatech_api;
CREATE TRIGGER unit_changes_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON public.unit_changes
 FOR EACH STATEMENT EXECUTE FUNCTION public.unit_changes_immutable();
ALTER TABLE public.unit_changes ENABLE ALWAYS TRIGGER unit_changes_immutable;

CREATE FUNCTION public.unit_record_change() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE row_value jsonb; scope text; reference uuid; lab uuid;
BEGIN
 IF TG_OP='TRUNCATE' THEN
  INSERT INTO public.unit_changes SELECT id,pg_postmaster_start_time(),pg_current_xact_id(),'global','00000000-0000-0000-0000-000000000000'::uuid
    FROM public.laboratory_context ON CONFLICT DO NOTHING;RETURN NULL;
 END IF;
 FOR row_value IN SELECT value FROM jsonb_array_elements(
   CASE TG_OP WHEN 'INSERT' THEN jsonb_build_array(to_jsonb(NEW)) WHEN 'DELETE' THEN jsonb_build_array(to_jsonb(OLD))
     ELSE jsonb_build_array(to_jsonb(OLD),to_jsonb(NEW)) END) LOOP
  lab:=(row_value->>'laboratory_id')::uuid;scope:=TG_ARGV[0];reference:=NULL;
  IF TG_TABLE_NAME='attachments' AND (row_value->>'entity') IS DISTINCT FROM 'unidad' THEN scope:='global';END IF;
  IF scope<>'global' THEN reference:=(row_value->>TG_ARGV[1])::uuid;END IF;
  IF reference IS NULL OR reference='00000000-0000-0000-0000-000000000000'::uuid THEN scope:='global';reference:='00000000-0000-0000-0000-000000000000'::uuid;END IF;
  INSERT INTO public.unit_changes VALUES(lab,pg_postmaster_start_time(),pg_current_xact_id(),scope,reference) ON CONFLICT DO NOTHING;
 END LOOP;RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.unit_record_change() FROM PUBLIC,innovatech_api;

DO $$DECLARE r record;BEGIN
 FOR r IN SELECT * FROM (VALUES
 ('orders','order','id'),
 ('order_admin','order','order_id'),
 ('order_header_versions','order','order_id'),
 ('order_price_lines','work','work_id'),
 ('works','work','id'),
 ('work_versions','work','work_id'),
 ('production_units','unit','id'),
 ('production_unit_events','unit','unit_id'),
 ('quality_inspections','unit','unit_id'),
 ('reworks','unit','unit_id'),
 ('nonconformities','unit','unit_id'),
 ('attachments','unit','entity_id'),
 ('customers','global','-'),
 ('dentists','global','-'),
 ('sites','global','-'),
 ('users','global','-'),
 ('staff_members','global','-'),
 ('catalog_items','global','-'),
 ('catalog_item_versions','global','-'),
 ('production_lines','global','-'),
 ('production_routes','global','-'),
 ('route_nodes','global','-'),
 ('stations','global','-'),
 ('health_material_state','global','-'),
 ('inventory_capture_corrections','global','-'),
 ('event_resolutions','global','-'),
 ('stock_reservations','work','work_id'),
 ('inventory_delivery_custody','work','work_id'),
 ('inventory_work_demand_current','work','work_id'),
 ('inventory_work_demand_current_lines','work','work_id'),
 ('inventory_consumptions','work','work_id'),
 ('inventory_consumption_inutilizations','work','work_id'),
 ('inventory_demand_differences','work','work_id'),
 ('health_material_facts','work','work_id'),
 ('health_material_keys','work','id'),
 ('business_events','order','order_id')) s(name,scope,field) LOOP
  EXECUTE format('CREATE TRIGGER unit_record_change AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.unit_record_change(%L,%L)',r.name,r.scope,r.field);
  EXECUTE format('ALTER TABLE public.%I ENABLE ALWAYS TRIGGER unit_record_change',r.name);
  EXECUTE format('CREATE TRIGGER unit_record_truncate AFTER TRUNCATE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION public.unit_record_change(%L,%L)',r.name,r.scope,r.field);
  EXECUTE format('ALTER TABLE public.%I ENABLE ALWAYS TRIGGER unit_record_truncate',r.name);
 END LOOP;END $$;

-- Resolver en la instantánea del lector. Una marca de UP siempre cuenta,
-- incluso después de borrar la última UP. Las referencias de orden/trabajo
-- pueden volverse relevantes tras una incorporación concurrente tardía.
CREATE FUNCTION public.unit_change_relevant(lab uuid,scope text,reference uuid) RETURNS boolean
 LANGUAGE sql STABLE AS $$
 SELECT scope IN ('global','unit') OR (scope='order' AND EXISTS(SELECT 1 FROM public.production_units p WHERE p.laboratory_id=lab AND p.order_id=reference))
  OR (scope='work' AND EXISTS(SELECT 1 FROM public.production_units p WHERE p.laboratory_id=lab AND p.work_id=reference))
$$;
REVOKE ALL ON FUNCTION public.unit_change_relevant(uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.unit_change_relevant(uuid,text,uuid) TO innovatech_api;

CREATE FUNCTION public.unit_change_fingerprint() RETURNS text LANGUAGE sql STABLE SET search_path=pg_catalog,public,pg_temp AS $$
 WITH sources(name,scope,field) AS (VALUES
 ('orders','order','id'),
 ('order_admin','order','order_id'),
 ('order_header_versions','order','order_id'),
 ('order_price_lines','work','work_id'),
 ('works','work','id'),
 ('work_versions','work','work_id'),
 ('production_units','unit','id'),
 ('production_unit_events','unit','unit_id'),
 ('quality_inspections','unit','unit_id'),
 ('reworks','unit','unit_id'),
 ('nonconformities','unit','unit_id'),
 ('attachments','unit','entity_id'),
 ('customers','global','-'),
 ('dentists','global','-'),
 ('sites','global','-'),
 ('users','global','-'),
 ('staff_members','global','-'),
 ('catalog_items','global','-'),
 ('catalog_item_versions','global','-'),
 ('production_lines','global','-'),
 ('production_routes','global','-'),
 ('route_nodes','global','-'),
 ('stations','global','-'),
 ('health_material_state','global','-'),
 ('inventory_capture_corrections','global','-'),
 ('event_resolutions','global','-'),
 ('stock_reservations','work','work_id'),
 ('inventory_delivery_custody','work','work_id'),
 ('inventory_work_demand_current','work','work_id'),
 ('inventory_work_demand_current_lines','work','work_id'),
 ('inventory_consumptions','work','work_id'),
 ('inventory_consumption_inutilizations','work','work_id'),
 ('inventory_demand_differences','work','work_id'),
 ('health_material_facts','work','work_id'),
 ('health_material_keys','work','id'),
 ('business_events','order','order_id')),
 t AS (SELECT s.*,c.oid,c.relfilenode,c.relkind,c.relrowsecurity,
  (SELECT string_agg(a.attnum::text||':'||a.attname||':'||a.atttypid::text||':'||a.atttypmod::text||':'||a.attnotnull::text,',' ORDER BY a.attnum)
    FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped) AS structure
  FROM sources s LEFT JOIN pg_class c ON c.oid=to_regclass('public.'||s.name)),
 g AS (SELECT t.name,t.scope,t.field,n.name AS trigger_name,p.* ,p.xmin::text AS revision
  FROM t CROSS JOIN (VALUES('unit_record_change'),('unit_record_truncate')) n(name)
  LEFT JOIN pg_trigger p ON p.tgrelid=t.oid AND p.tgname=n.name),
 own_tables AS (SELECT c.oid,c.relfilenode,c.relkind,c.relrowsecurity,c.relname,coalesce(c.relacl::text,'') AS acl,
  (SELECT string_agg(a.attnum::text||':'||a.attname||':'||a.atttypid::text||':'||a.atttypmod::text||':'||a.attnotnull::text,',' ORDER BY a.attnum)
   FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped) AS structure,
  (SELECT string_agg(pg_get_constraintdef(k.oid,true),',' ORDER BY k.oid) FROM pg_constraint k WHERE k.conrelid=c.oid) AS constraints
  FROM pg_class c WHERE c.oid IN (to_regclass('public.unit_changes'),to_regclass('public.unit_change_state'))),
 guard AS (SELECT p.*,p.xmin::text AS revision FROM pg_trigger p WHERE p.tgrelid=to_regclass('public.unit_changes') AND p.tgname='unit_changes_immutable'),
 indexes AS (SELECT i.indisvalid,i.indisready,i.indisunique,pg_get_indexdef(i.indexrelid) AS definition FROM pg_index i WHERE i.indrelid=to_regclass('public.unit_changes')),
 f AS (SELECT p.oid,p.xmin::text AS revision,pg_get_functiondef(p.oid) AS definition FROM pg_proc p WHERE p.oid IN
  (to_regprocedure('public.unit_record_change()'),to_regprocedure('public.unit_changes_immutable()'),to_regprocedure('public.unit_change_relevant(uuid,text,uuid)'),to_regprocedure('public.unit_change_fingerprint()')))
 SELECT CASE WHEN (SELECT count(*)=36 AND bool_and(oid IS NOT NULL AND relkind='r' AND NOT relrowsecurity) FROM t)
  AND (SELECT count(*)=72 AND bool_and(coalesce(tgenabled='A' AND tgfoid=to_regprocedure('public.unit_record_change()')
   AND tgtype=CASE WHEN trigger_name='unit_record_change' THEN 29 ELSE 32 END AND tgattr=''::int2vector AND tgqual IS NULL
   AND NOT tgdeferrable AND NOT tginitdeferred AND tgnargs=2 AND tgargs=convert_to(scope,'UTF8')||decode('00','hex')||convert_to(field,'UTF8')||decode('00','hex'),false)) FROM g)
  AND (SELECT count(*)=2 AND bool_and(relkind='r' AND NOT relrowsecurity) FROM own_tables)
  AND (SELECT count(*)=1 AND bool_and(tgenabled='A' AND tgfoid=to_regprocedure('public.unit_changes_immutable()')
    AND tgtype=58 AND tgattr=''::int2vector AND tgqual IS NULL AND tgnargs=0 AND tgargs='\x'::bytea AND NOT tgdeferrable AND NOT tginitdeferred) FROM guard)
  -- Ningún productor auxiliar puede suprimir INSERT de marcas ni alterar el
  -- certificado. La forma exacta falla cerrada incluso tras recertificación.
  AND (SELECT count(*)=1 FROM pg_trigger WHERE tgrelid=to_regclass('public.unit_changes') AND NOT tgisinternal)
  AND NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid=to_regclass('public.unit_change_state') AND NOT tgisinternal)
  AND NOT EXISTS(SELECT 1 FROM pg_rewrite WHERE ev_class IN(to_regclass('public.unit_changes'),to_regclass('public.unit_change_state')))
  AND (SELECT count(*)=4 AND bool_and(indisvalid AND indisready) FROM indexes)
  AND EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid=to_regclass('public.unit_changes') AND contype='p' AND conkey=ARRAY[1,2,3,4,5]::smallint[])
  AND NOT has_table_privilege('innovatech_api',to_regclass('public.unit_changes')::oid,'INSERT,UPDATE,DELETE,TRUNCATE')
  AND NOT has_table_privilege('innovatech_api',to_regclass('public.unit_change_state')::oid,'INSERT,UPDATE,DELETE,TRUNCATE')
  AND NOT has_any_column_privilege('innovatech_api',to_regclass('public.unit_changes')::oid,'INSERT,UPDATE')
  AND NOT has_any_column_privilege('innovatech_api',to_regclass('public.unit_change_state')::oid,'INSERT,UPDATE')
  AND NOT has_function_privilege('innovatech_api',to_regprocedure('public.unit_record_change()')::oid,'EXECUTE')
  AND NOT has_function_privilege('innovatech_api',to_regprocedure('public.unit_changes_immutable()')::oid,'EXECUTE')
  AND (SELECT count(*)=4 FROM f)
 THEN md5((SELECT string_agg(name||':'||oid||':'||relfilenode||':'||structure,',' ORDER BY name) FROM t)||':'||
  (SELECT string_agg(name||':'||trigger_name||':'||revision,',' ORDER BY name,trigger_name) FROM g)||':'||
  (SELECT string_agg(relname||':'||oid||':'||relfilenode||':'||structure||':'||acl||':'||constraints,',' ORDER BY relname) FROM own_tables)||':'||
  (SELECT revision FROM guard)||':'||(SELECT string_agg(definition,',' ORDER BY definition) FROM indexes)||':'||
  (SELECT string_agg(oid||':'||revision||':'||definition,',' ORDER BY oid) FROM f)) END
$$;
REVOKE ALL ON FUNCTION public.unit_change_fingerprint() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.unit_change_fingerprint() TO innovatech_api;

CREATE FUNCTION public.unit_change_valid() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT coalesce((SELECT fingerprint=public.unit_change_fingerprint() FROM public.unit_change_state WHERE id='unidades'),false)
$$;
REVOKE ALL ON FUNCTION public.unit_change_valid() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.unit_change_valid() TO innovatech_api;
INSERT INTO public.unit_change_state SELECT 'unidades',public.unit_change_fingerprint();
