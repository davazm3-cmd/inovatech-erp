-- 263 · Materiales de Consumo por UP incrementales (LIS-30, sprint 3 de Consumo; David 2026-12-09: «has la 1 y la 2 al mismo tiempo»).
-- La lista de UP de Consumo ya se relee por marcas (unit_changes); los materiales de cada trabajo se calculaban completos en
-- cada producción (≈660 ms con 26 000 órdenes; INFORME-RAILWAY-20261208-CONSUMO). Para reutilizar los de un trabajo sin
-- cambios, todo lo que lee esa consulta tiene que dejar marca. Ya la dejan reservas, custodias de entrega (cada entrada de
-- la bitácora de custodia mueve su custodia en la misma transacción, dominio/custodia.js), consumos, inutilizaciones y
-- correcciones de captura (global). Faltan:
--   · stock_movements, por trabajo (surtido y devolución). Un movimiento sin trabajo no marca (abajo).
--   · skus y stock_lots, global al cambiar o borrarse: código, nombre y unidad del artículo y código del lote salen en
--     la lista. Sus altas no marcan (abajo).
-- Los costos se congelan por movimiento al insertarlo (042, inmutables) en la misma transacción que el movimiento, así que
-- la marca del movimiento los cubre. El certificado de Unidades (101, 243) exige la forma exacta de cada fuente: se
-- redefine su huella con las tres fuentes nuevas (39 fuentes, 78 disparadores) y se renueva. Se anota qué certificados de
-- Salud eran válidos y se renuevan si alguno dejara de serlo, como en la 253; nada que fuera válido puede quedar inválido.

DO $$
BEGIN
 PERFORM set_config('innovatech.m263_production_valid',coalesce((SELECT bool_and(public.health_production_valid(id)) FROM public.laboratory_context),false)::text,true);
 PERFORM set_config('innovatech.m263_custody_valid',coalesce((SELECT bool_and(public.health_custody_valid(id)) FROM public.laboratory_context),false)::text,true);
 PERFORM set_config('innovatech.m263_material_valid',coalesce((SELECT bool_and(public.health_material_valid(id)) FROM public.laboratory_context),false)::text,true);
 PERFORM set_config('innovatech.m263_demand_valid',coalesce((SELECT bool_and(public.inventory_demand_original_valid(id)) FROM public.laboratory_context),false)::text,true);
 PERFORM set_config('innovatech.m263_history_valid',coalesce(public.history_change_valid(),false)::text,true);
 PERFORM set_config('innovatech.m263_unit_valid',coalesce(public.unit_change_valid(),false)::text,true);
END $$;

-- Altas de artículos y lotes y movimientos sin trabajo no marcan: un artículo o lote nuevo no aparece en filas que ya
-- existían (el movimiento que lo use marca su trabajo) y un movimiento sin trabajo (compra, ajuste, transferencia) no entra
-- en los materiales de ningún trabajo; sus costos congelados son de ese movimiento. Así recibir un lote no relee todo.
-- Misma función de la 101 (mismo OID y privilegios) con esas excepciones, como la de adjuntos.
CREATE OR REPLACE FUNCTION public.unit_record_change() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE row_value jsonb; scope text; reference uuid; lab uuid;
BEGIN
 IF TG_OP='TRUNCATE' THEN
  INSERT INTO public.unit_changes SELECT id,pg_postmaster_start_time(),pg_current_xact_id(),'global','00000000-0000-0000-0000-000000000000'::uuid
    FROM public.laboratory_context ON CONFLICT DO NOTHING;RETURN NULL;
 END IF;
 IF TG_OP='INSERT' AND TG_TABLE_NAME IN ('skus','stock_lots') THEN RETURN NULL;END IF;
 FOR row_value IN SELECT value FROM jsonb_array_elements(
   CASE TG_OP WHEN 'INSERT' THEN jsonb_build_array(to_jsonb(NEW)) WHEN 'DELETE' THEN jsonb_build_array(to_jsonb(OLD))
     ELSE jsonb_build_array(to_jsonb(OLD),to_jsonb(NEW)) END) LOOP
  lab:=(row_value->>'laboratory_id')::uuid;scope:=TG_ARGV[0];reference:=NULL;
  IF TG_TABLE_NAME='attachments' AND (row_value->>'entity') IS DISTINCT FROM 'unidad' THEN scope:='global';END IF;
  IF TG_TABLE_NAME='stock_movements' AND (row_value->>'work_id') IS NULL THEN CONTINUE;END IF;
  IF scope<>'global' THEN reference:=(row_value->>TG_ARGV[1])::uuid;END IF;
  IF reference IS NULL OR reference='00000000-0000-0000-0000-000000000000'::uuid THEN scope:='global';reference:='00000000-0000-0000-0000-000000000000'::uuid;END IF;
  INSERT INTO public.unit_changes VALUES(lab,pg_postmaster_start_time(),pg_current_xact_id(),scope,reference) ON CONFLICT DO NOTHING;
 END LOOP;RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.unit_record_change() FROM PUBLIC,innovatech_api;

DO $$
DECLARE r record;
BEGIN
 FOR r IN SELECT * FROM (VALUES('stock_movements','work','work_id'),('skus','global','-'),('stock_lots','global','-')) v(name,scope,field) LOOP
  EXECUTE format('CREATE TRIGGER unit_record_change AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.unit_record_change(%L,%L)',r.name,r.scope,r.field);
  EXECUTE format('ALTER TABLE public.%I ENABLE ALWAYS TRIGGER unit_record_change',r.name);
  EXECUTE format('CREATE TRIGGER unit_record_truncate AFTER TRUNCATE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION public.unit_record_change(%L,%L)',r.name,r.scope,r.field);
  EXECUTE format('ALTER TABLE public.%I ENABLE ALWAYS TRIGGER unit_record_truncate',r.name);
 END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.unit_change_fingerprint() RETURNS text LANGUAGE sql STABLE SET search_path=pg_catalog,public,pg_temp AS $$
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
 ('business_events','order','order_id'),
 ('stock_movements','work','work_id'),
 ('skus','global','-'),
 ('stock_lots','global','-')),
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
 SELECT CASE WHEN (SELECT count(*)=39 AND bool_and(oid IS NOT NULL AND relkind='r') FROM t)
  AND (SELECT count(*)=78 AND bool_and(coalesce(tgenabled='A' AND tgfoid=to_regprocedure('public.unit_record_change()')
   AND tgtype=CASE WHEN trigger_name='unit_record_change' THEN 29 ELSE 32 END AND tgattr=''::int2vector AND tgqual IS NULL
   AND NOT tgdeferrable AND NOT tginitdeferred AND tgnargs=2 AND tgargs=convert_to(scope,'UTF8')||decode('00','hex')||convert_to(field,'UTF8')||decode('00','hex'),false)) FROM g)
  AND (SELECT count(*)=2 AND bool_and(relkind='r') FROM own_tables)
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
  (SELECT string_agg(oid||':'||revision||':'||definition,',' ORDER BY oid) FROM f)||':'||(SELECT coalesce(string_agg(r.oid::text||':'||r.relrowsecurity::text||':'||r.relforcerowsecurity::text||':'||coalesce((SELECT string_agg(p.polname||':'||p.polcmd::text||':'||p.polpermissive::text||':'||p.polroles::text||':'||coalesce(pg_get_expr(p.polqual,p.polrelid),'')||':'||coalesce(pg_get_expr(p.polwithcheck,p.polrelid),''),',' ORDER BY p.polname) FROM pg_policy p WHERE p.polrelid=r.oid),''),',' ORDER BY r.oid),'') FROM pg_class r WHERE r.oid IN (SELECT oid FROM t UNION SELECT oid FROM own_tables))) END
$$;

DO $$
DECLARE signature text;
BEGIN
 IF current_setting('innovatech.m263_production_valid')='true'
   AND NOT coalesce((SELECT bool_and(public.health_production_valid(id)) FROM public.laboratory_context),false) THEN
  PERFORM public.health_production_rebuild();
  RAISE NOTICE 'certificado de Producción renovado';
 END IF;
 IF current_setting('innovatech.m263_custody_valid')='true'
   AND NOT coalesce((SELECT bool_and(public.health_custody_valid(id)) FROM public.laboratory_context),false) THEN
  PERFORM public.health_custody_rebuild();
  RAISE NOTICE 'certificado de Custodia renovado';
 END IF;
 IF current_setting('innovatech.m263_material_valid')='true'
   AND NOT coalesce((SELECT bool_and(public.health_material_valid(id)) FROM public.laboratory_context),false) THEN
  PERFORM public.health_material_rebuild();
  RAISE NOTICE 'certificado de Material renovado';
 END IF;
 IF current_setting('innovatech.m263_demand_valid')='true'
   AND NOT coalesce((SELECT bool_and(public.inventory_demand_original_valid(id)) FROM public.laboratory_context),false) THEN
  PERFORM public.inventory_demand_original_rebuild();
  RAISE NOTICE 'certificado de Demanda original renovado';
 END IF;
 IF current_setting('innovatech.m263_history_valid')='true' AND NOT coalesce(public.history_change_valid(),false) THEN
  PERFORM public.history_change_rebuild();
  RAISE NOTICE 'certificado de Historial renovado';
 END IF;
 IF current_setting('innovatech.m263_unit_valid')='true' AND NOT coalesce(public.unit_change_valid(),false) THEN
  LOCK TABLE public.unit_changes,public.unit_change_state IN SHARE ROW EXCLUSIVE MODE;
  signature:=public.unit_change_fingerprint();
  IF signature IS NULL THEN RAISE EXCEPTION 'Productores de Unidades incompletos'; END IF;
  UPDATE public.unit_change_state SET fingerprint=signature WHERE id='unidades';
  IF NOT FOUND THEN RAISE EXCEPTION 'Certificado de Unidades ausente'; END IF;
  RAISE NOTICE 'certificado de Unidades renovado';
 END IF;
 -- Nada que fuera válido puede quedar inválido.
 IF (current_setting('innovatech.m263_production_valid')='true'
     AND NOT coalesce((SELECT bool_and(public.health_production_valid(id)) FROM public.laboratory_context),false))
  OR (current_setting('innovatech.m263_custody_valid')='true'
     AND NOT coalesce((SELECT bool_and(public.health_custody_valid(id)) FROM public.laboratory_context),false))
  OR (current_setting('innovatech.m263_material_valid')='true'
     AND NOT coalesce((SELECT bool_and(public.health_material_valid(id)) FROM public.laboratory_context),false))
  OR (current_setting('innovatech.m263_demand_valid')='true'
     AND NOT coalesce((SELECT bool_and(public.inventory_demand_original_valid(id)) FROM public.laboratory_context),false))
  OR (current_setting('innovatech.m263_history_valid')='true' AND NOT coalesce(public.history_change_valid(),false))
  OR (current_setting('innovatech.m263_unit_valid')='true' AND NOT coalesce(public.unit_change_valid(),false)) THEN
  RAISE EXCEPTION 'un certificado de Salud válido antes de la 263 quedó inválido tras renovarlo';
 END IF;
END $$;
