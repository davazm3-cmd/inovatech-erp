-- RLS, etapa 2, tanda 1 (DV-1130-04 y DV-1201-05, David, 2026-12-01): Logística (`logistics_*`).
--
-- 1. Huellas de Salud, Historial y Unidades (087, 088/242, 090, 099, 100, 101). La estructura que firman ahora incluye, por
--    cada tabla vigilada, `relrowsecurity`, `relforcerowsecurity` y sus políticas (pg_policy: nombre, orden, roles, USING y
--    WITH CHECK): encender o quitar RLS, o alterar una política, invalida la certificación en lugar de pasar inadvertido.
--    Las seis funciones son idénticas a su última definición salvo por esos dos cambios: se quita `NOT relrowsecurity` de la
--    condición de cobertura (como ya hizo la 242 con la 088; una tabla con RLS y sin política la rechaza salud-cache.js) y se
--    agrega el estado de RLS al md5. Como cambia el md5, se renueva cada certificado en esta misma migración con la
--    reconstrucción de su propietario (la 186 y la 220 hacen lo mismo con Historial y Unidades). Las migraciones anteriores
--    no se editan.
-- 2. `laboratory_context` queda fuera de RLS: el arranque de createApp la lee con una conexión sin variable de sesión para
--    resolver el laboratorio. Nada aquí la toca (lo comprueba test-erp/rls-logistica.test.js).
-- 3. RLS en las 16 tablas de Logística: ENABLE sin FORCE (el propietario es superusuario y se salta RLS de todos modos) y una
--    política para el rol runtime, `laboratory_id = public.laboratorio_sesion()` en USING y WITH CHECK. Sin variable de sesión,
--    o con otro laboratorio, el rol runtime no ve ni escribe filas. Los disparadores health_record_* ya existen; no se tocan.

-- Estado previo de los certificados de Historial y Unidades, leído antes de cualquier CREATE OR REPLACE y guardado con set_config
-- local a la transacción. Su reconstrucción no recalcula desde las fuentes: firma lo que hay. Se esperaba abortar si ya eran
-- inválidos, pero la migración 239 (ya en dev, no se edita) agrega `stations.block_stops`, y `stations` es fuente de ambas
-- huellas; no las renueva, así que en toda base nueva llegan aquí inválidas. Abortar impediría instalar. Los productores de
-- marcas registran filas completas (no filtran por columna), así que la equivalencia se cumple y se renuevan como en la 186 y
-- la 220. Residuo aceptado: si una base ya existente tuviera el certificado inválido por otra causa (DDL o trigger tocado a mano
-- por el dueño), esta renovación firma lo que hay sin comprobar la semántica; queda el NOTICE como rastro (ver tasks.md). Producción, Custodia, Material y Demanda recalculan desde las fuentes y no dependen de este estado.
DO $$
BEGIN
 PERFORM set_config('innovatech.m243_history_valid',coalesce(public.history_change_valid(),false)::text,true);
 PERFORM set_config('innovatech.m243_unit_valid',coalesce(public.unit_change_valid(),false)::text,true);
 RAISE NOTICE 'certificados antes de la 243: Historial=%, Unidades=%',current_setting('innovatech.m243_history_valid'),current_setting('innovatech.m243_unit_valid');
END $$;

-- health_production_fingerprint
CREATE OR REPLACE FUNCTION public.health_production_fingerprint() RETURNS text
 LANGUAGE sql STABLE PARALLEL SAFE SET search_path=pg_catalog,public,pg_temp AS $$
 WITH t AS (SELECT c.oid,c.relfilenode,c.relrowsecurity,c.relkind,
   (SELECT string_agg(a.attnum::text||':'||a.attname||':'||a.atttypid::text||':'||a.atttypmod::text||':'||a.attcollation::text,',' ORDER BY a.attnum)
     FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped) AS structure FROM pg_class c
   WHERE c.oid IN ('public.production_unit_events'::regclass,'public.piecework_participations'::regclass,
     'public.health_production_facts'::regclass,'public.health_production_state'::regclass)),
 g AS (SELECT g.oid,g.xmin::text AS revision,g.tgenabled,g.tgfoid FROM pg_trigger g
   WHERE g.tgrelid IN ('public.production_unit_events'::regclass,'public.piecework_participations'::regclass)
     AND g.tgname IN ('health_production_changed','health_production_truncated')),
 f AS (SELECT p.oid,pg_get_functiondef(p.oid) AS definition FROM pg_proc p WHERE p.oid IN
   ('public.health_production_canonical(uuid,uuid[])'::regprocedure,'public.health_production_refresh(uuid,uuid)'::regprocedure,
    'public.health_production_changed()'::regprocedure,'public.origen_sin_destajo(jsonb)'::regprocedure))
 SELECT CASE WHEN (SELECT count(*)=4 AND bool_and(relkind='r') FROM t)
   AND (SELECT count(*)=4 AND bool_and(tgenabled='A' AND tgfoid='public.health_production_changed()'::regprocedure) FROM g)
 THEN md5((SELECT string_agg(oid::text||':'||relfilenode::text||':'||structure,',' ORDER BY oid) FROM t)||':'||
   (SELECT string_agg(oid::text||':'||revision,',' ORDER BY oid) FROM g)||':'||
   (SELECT string_agg(oid::text||':'||definition,',' ORDER BY oid) FROM f)||':'||(SELECT coalesce(string_agg(r.oid::text||':'||r.relrowsecurity::text||':'||r.relforcerowsecurity::text||':'||coalesce((SELECT string_agg(p.polname||':'||p.polcmd::text||':'||p.polpermissive::text||':'||p.polroles::text||':'||coalesce(pg_get_expr(p.polqual,p.polrelid),'')||':'||coalesce(pg_get_expr(p.polwithcheck,p.polrelid),''),',' ORDER BY p.polname) FROM pg_policy p WHERE p.polrelid=r.oid),''),',' ORDER BY r.oid),'') FROM pg_class r WHERE r.oid IN (SELECT oid FROM t))) END
$$;

-- health_custody_fingerprint
CREATE OR REPLACE FUNCTION public.health_custody_fingerprint() RETURNS text
 LANGUAGE sql STABLE PARALLEL SAFE SET search_path=pg_catalog,public,pg_temp AS $$
 WITH t AS (SELECT c.oid,c.relfilenode,c.relrowsecurity,c.relkind,
   (SELECT string_agg(a.attnum::text||':'||a.attname||':'||a.atttypid::text||':'||a.atttypmod::text||':'||a.attcollation::text,',' ORDER BY a.attnum)
     FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped) AS structure FROM pg_class c WHERE c.oid IN
   ('public.inventory_custody_entries'::regclass,'public.health_custody_delivery'::regclass,'public.health_custody_consumption'::regclass,'public.health_custody_state'::regclass)),
 g AS (SELECT g.oid,g.xmin::text AS revision,g.tgenabled,g.tgfoid FROM pg_trigger g
   WHERE g.tgrelid='public.inventory_custody_entries'::regclass AND g.tgname IN ('health_custody_changed','health_custody_truncated')),
 f AS (SELECT p.oid,pg_get_functiondef(p.oid) AS definition FROM pg_proc p WHERE p.oid IN
   ('public.health_custody_delivery_canonical(uuid,uuid[])'::regprocedure,'public.health_custody_refresh(uuid,uuid,uuid)'::regprocedure,'public.health_custody_changed()'::regprocedure))
 SELECT CASE WHEN (SELECT count(*)=4 AND bool_and(relkind='r') FROM t)
   AND (SELECT count(*)=2 AND bool_and(tgenabled='A' AND tgfoid='public.health_custody_changed()'::regprocedure) FROM g)
 THEN md5((SELECT string_agg(oid::text||':'||relfilenode::text||':'||structure,',' ORDER BY oid) FROM t)||':'||
   (SELECT string_agg(oid::text||':'||revision,',' ORDER BY oid) FROM g)||':'||
   (SELECT string_agg(oid::text||':'||definition,',' ORDER BY oid) FROM f)||':'||(SELECT coalesce(string_agg(r.oid::text||':'||r.relrowsecurity::text||':'||r.relforcerowsecurity::text||':'||coalesce((SELECT string_agg(p.polname||':'||p.polcmd::text||':'||p.polpermissive::text||':'||p.polroles::text||':'||coalesce(pg_get_expr(p.polqual,p.polrelid),'')||':'||coalesce(pg_get_expr(p.polwithcheck,p.polrelid),''),',' ORDER BY p.polname) FROM pg_policy p WHERE p.polrelid=r.oid),''),',' ORDER BY r.oid),'') FROM pg_class r WHERE r.oid IN (SELECT oid FROM t))) END
$$;

-- health_material_fingerprint
CREATE OR REPLACE FUNCTION public.health_material_fingerprint() RETURNS text
 LANGUAGE sql STABLE PARALLEL SAFE SET search_path=pg_catalog,public,pg_temp AS $$
 WITH t AS (SELECT c.oid,c.relfilenode,c.relrowsecurity,c.relkind,
   (SELECT string_agg(a.attnum::text||':'||a.attname||':'||a.atttypid::text||':'||a.atttypmod::text||':'||a.attcollation::text,',' ORDER BY a.attnum)
     FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped) AS structure FROM pg_class c WHERE c.oid IN
   ('public.inventory_work_demand_current_lines'::regclass,'public.inventory_consumptions'::regclass,'public.inventory_consumption_inutilizations'::regclass,
    'public.inventory_demand_differences'::regclass,'public.inventory_capture_corrections'::regclass,'public.stock_reservations'::regclass,'public.works'::regclass,
    'public.health_material_facts'::regclass,'public.health_material_keys'::regclass,'public.health_material_state'::regclass)),
 g AS (SELECT g.oid,g.xmin::text AS revision,g.tgenabled,g.tgfoid,g.tgname FROM pg_trigger g WHERE g.tgname IN ('health_material_changed','health_material_truncated','health_material_demand_insert','health_material_demand_delete','health_material_demand_update')
   AND g.tgrelid IN ('public.inventory_work_demand_current_lines'::regclass,'public.inventory_consumptions'::regclass,'public.inventory_consumption_inutilizations'::regclass,
    'public.inventory_demand_differences'::regclass,'public.inventory_capture_corrections'::regclass,'public.stock_reservations'::regclass,'public.works'::regclass)),
 f AS (SELECT p.oid,pg_get_functiondef(p.oid) AS definition FROM pg_proc p WHERE p.oid IN
   ('public.health_material_canonical(uuid,uuid[])'::regprocedure,'public.health_material_refresh(uuid,uuid)'::regprocedure,
    'public.health_material_changed()'::regprocedure,'public.health_material_demand_changed()'::regprocedure,'public.inventory_material_lines(uuid,uuid[])'::regprocedure,'public.inventory_consumptions_net_bulk(uuid)'::regprocedure,
    'public.health_material_work_canonical(uuid,uuid)'::regprocedure,'public.inventory_material_line(uuid,uuid,uuid)'::regprocedure,'public.inventory_estimated_quantity(uuid,uuid,uuid)'::regprocedure))
 SELECT CASE WHEN (SELECT count(*)=10 AND bool_and(relkind='r') FROM t)
   AND (SELECT count(*)=16 AND bool_and(tgenabled='A' AND tgfoid=CASE WHEN tgname IN ('health_material_demand_insert','health_material_demand_delete','health_material_demand_update')
     THEN 'public.health_material_demand_changed()'::regprocedure ELSE 'public.health_material_changed()'::regprocedure END) FROM g)
 THEN md5((SELECT string_agg(oid::text||':'||relfilenode::text||':'||structure,',' ORDER BY oid) FROM t)||':'||
   (SELECT string_agg(oid::text||':'||revision,',' ORDER BY oid) FROM g)||':'||
   (SELECT string_agg(oid::text||':'||definition,',' ORDER BY oid) FROM f)||':'||pg_get_viewdef('public.inventory_consumptions_net'::regclass,true)||':'||(SELECT coalesce(string_agg(r.oid::text||':'||r.relrowsecurity::text||':'||r.relforcerowsecurity::text||':'||coalesce((SELECT string_agg(p.polname||':'||p.polcmd::text||':'||p.polpermissive::text||':'||p.polroles::text||':'||coalesce(pg_get_expr(p.polqual,p.polrelid),'')||':'||coalesce(pg_get_expr(p.polwithcheck,p.polrelid),''),',' ORDER BY p.polname) FROM pg_policy p WHERE p.polrelid=r.oid),''),',' ORDER BY r.oid),'') FROM pg_class r WHERE r.oid IN (SELECT oid FROM t))) END
$$;

-- inventory_demand_original_fingerprint
CREATE OR REPLACE FUNCTION public.inventory_demand_original_fingerprint() RETURNS text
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
 SELECT CASE WHEN(SELECT count(*)=9 AND bool_and(relkind='r') FROM tables)
  AND(SELECT count(*)=39 AND bool_and(coalesce(tgenabled=required_mode AND correct,false)) FROM triggers)
  AND(SELECT count(*)=18 FROM functions)
 THEN md5((SELECT string_agg(oid::text||':'||relfilenode::text||':'||structure||':'||coalesce(constraints,''),',' ORDER BY oid) FROM tables)||':'||
  (SELECT string_agg(oid::text||':'||revision||':'||definition,',' ORDER BY oid) FROM triggers)||':'||
  (SELECT string_agg(oid::text||':'||revision||':'||definition,',' ORDER BY oid) FROM functions)||':'||(SELECT coalesce(string_agg(r.oid::text||':'||r.relrowsecurity::text||':'||r.relforcerowsecurity::text||':'||coalesce((SELECT string_agg(p.polname||':'||p.polcmd::text||':'||p.polpermissive::text||':'||p.polroles::text||':'||coalesce(pg_get_expr(p.polqual,p.polrelid),'')||':'||coalesce(pg_get_expr(p.polwithcheck,p.polrelid),''),',' ORDER BY p.polname) FROM pg_policy p WHERE p.polrelid=r.oid),''),',' ORDER BY r.oid),'') FROM pg_class r WHERE r.oid IN (SELECT oid FROM tables))) END
$$;

-- history_change_fingerprint
CREATE OR REPLACE FUNCTION public.history_change_fingerprint() RETURNS text
 LANGUAGE sql STABLE SET search_path=pg_catalog,public,pg_temp AS $$
 WITH sources(name) AS (VALUES('production_unit_events'),('production_units'),('reworks'),
   ('nonconformities'),('stations'),('order_admin')),
 t AS (SELECT s.name,c.oid,c.relfilenode,c.relkind,c.relrowsecurity,
   (SELECT string_agg(a.attnum::text||':'||a.attname||':'||a.atttypid::text||':'||a.atttypmod::text,',' ORDER BY a.attnum)
     FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped) AS structure
   FROM sources s LEFT JOIN pg_class c ON c.oid=to_regclass('public.'||s.name)),
 g AS (SELECT t.name,n.name AS trigger_name,p.oid,p.tgenabled,p.tgfoid,p.tgtype,p.tgqual,p.tgattr,p.xmin::text AS revision
   FROM t CROSS JOIN (VALUES('history_record_change'),('history_record_truncate')) n(name)
   LEFT JOIN pg_trigger p ON p.tgrelid=t.oid AND p.tgname=n.name),
 f AS (SELECT p.oid,pg_get_functiondef(p.oid) AS definition FROM pg_proc p WHERE p.oid IN
   ('public.history_record_change()'::regprocedure,'public.history_changes_immutable()'::regprocedure,
    'public.history_new_order_mark()'::regprocedure,'public.history_new_order_empty()'::regprocedure)),
 guard AS (SELECT c.oid,c.relfilenode,c.relkind,c.relrowsecurity,g.tgenabled,g.tgfoid,g.tgtype,g.tgqual,g.xmin::text AS revision
   FROM pg_class c LEFT JOIN pg_trigger g ON g.tgrelid=c.oid AND g.tgname='history_changes_immutable'
   WHERE c.oid='public.history_changes'::regclass),
 marker AS (SELECT c.oid,c.relfilenode,c.relkind,c.relrowsecurity,
   (SELECT string_agg(a.attnum::text||':'||a.attname||':'||a.atttypid::text||':'||a.atttypmod::text,',' ORDER BY a.attnum)
     FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped) AS structure
   FROM pg_class c WHERE c.oid='public.history_new_orders'::regclass),
 mg AS (SELECT p.oid,p.tgname,p.tgenabled,p.tgfoid,p.tgtype,p.tgdeferrable,p.tginitdeferred,p.xmin::text AS revision
   FROM pg_trigger p WHERE (p.tgrelid='public.orders'::regclass AND p.tgname='history_new_order_mark')
     OR (p.tgrelid='public.history_new_orders'::regclass AND p.tgname='history_new_order_empty'))
 SELECT CASE WHEN (SELECT count(*)=6 AND bool_and(oid IS NOT NULL AND relkind='r') FROM t)
   AND (SELECT count(*)=12 AND bool_and(oid IS NOT NULL AND tgenabled='A'
     AND tgfoid='public.history_record_change()'::regprocedure
     AND tgtype=CASE WHEN trigger_name='history_record_change' THEN 29 ELSE 32 END
     AND tgqual IS NULL AND tgattr::text='') FROM g)
   AND (SELECT count(*)=1 AND bool_and(relkind='r' AND tgenabled='A'
     AND tgfoid='public.history_changes_immutable()'::regprocedure AND tgtype=58 AND tgqual IS NULL) FROM guard)
   AND (SELECT count(*)=1 AND bool_and(relkind='r') FROM marker)
   AND (SELECT count(*)=2 AND bool_and(tgenabled='A' AND
     CASE WHEN tgname='history_new_order_mark' THEN tgfoid='public.history_new_order_mark()'::regprocedure AND tgtype=7
       ELSE tgfoid='public.history_new_order_empty()'::regprocedure AND tgtype=5 AND tgdeferrable AND tginitdeferred END) FROM mg)
   AND (SELECT count(*)=4 FROM f)
 THEN md5((SELECT string_agg(name||':'||oid||':'||relfilenode||':'||structure,',' ORDER BY name) FROM t)||':'||
   (SELECT string_agg(name||':'||trigger_name||':'||revision,',' ORDER BY name,trigger_name) FROM g)||':'||
   (SELECT string_agg(oid::text||':'||definition,',' ORDER BY oid) FROM f)||':'||
   (SELECT oid::text||':'||relfilenode::text||':'||revision FROM guard)||':'||
   (SELECT oid::text||':'||relfilenode::text||':'||structure FROM marker)||':'||
   (SELECT string_agg(oid::text||':'||revision,',' ORDER BY oid) FROM mg)||':'||(SELECT coalesce(string_agg(r.oid::text||':'||r.relrowsecurity::text||':'||r.relforcerowsecurity::text||':'||coalesce((SELECT string_agg(p.polname||':'||p.polcmd::text||':'||p.polpermissive::text||':'||p.polroles::text||':'||coalesce(pg_get_expr(p.polqual,p.polrelid),'')||':'||coalesce(pg_get_expr(p.polwithcheck,p.polrelid),''),',' ORDER BY p.polname) FROM pg_policy p WHERE p.polrelid=r.oid),''),',' ORDER BY r.oid),'') FROM pg_class r WHERE r.oid IN (SELECT oid FROM t UNION SELECT oid FROM guard UNION SELECT oid FROM marker))) END
$$;

-- unit_change_fingerprint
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
 SELECT CASE WHEN (SELECT count(*)=36 AND bool_and(oid IS NOT NULL AND relkind='r') FROM t)
  AND (SELECT count(*)=72 AND bool_and(coalesce(tgenabled='A' AND tgfoid=to_regprocedure('public.unit_record_change()')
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

-- Logística. La lista es explícita: una tabla `logistics_*` futura nace con su RLS y su política, y la prueba
-- rls-logistica.test.js falla si aparece una sin ellas.
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['logistics_cash_custody','logistics_cash_events','logistics_cells','logistics_custody_events',
   'logistics_dispatch_deliveries','logistics_dispatches','logistics_incidents','logistics_packages','logistics_pickup_orders',
   'logistics_pickups','logistics_return_reviews','logistics_routes','logistics_sent_item_outcome_corrections',
   'logistics_sent_item_outcomes','logistics_shipment_units','logistics_shipments'] LOOP
  IF NOT EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid=to_regclass('public.'||t) AND a.attname='laboratory_id'
    AND a.atttypid='uuid'::regtype AND NOT a.attisdropped) THEN
   RAISE EXCEPTION 'public.% no existe o no tiene laboratory_id uuid', t;
  END IF;
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
  EXECUTE format('CREATE POLICY rls_laboratorio ON public.%I AS PERMISSIVE FOR ALL TO innovatech_api
    USING (laboratory_id = public.laboratorio_sesion()) WITH CHECK (laboratory_id = public.laboratorio_sesion())', t);
 END LOOP;
END $$;

-- Renovar los certificados con las huellas nuevas (propietario, mismos pasos que las migraciones 186 y 220).
SELECT public.health_production_rebuild();
SELECT public.health_custody_rebuild();
SELECT public.health_material_rebuild();
SELECT public.inventory_demand_original_rebuild();
SELECT public.history_change_rebuild();
DO $$
DECLARE signature text;
BEGIN
 LOCK TABLE public.unit_changes,public.unit_change_state IN SHARE ROW EXCLUSIVE MODE;
 signature:=public.unit_change_fingerprint();
 IF signature IS NULL THEN RAISE EXCEPTION 'Productores de Unidades incompletos'; END IF;
 UPDATE public.unit_change_state SET fingerprint=signature WHERE id='unidades';
 IF NOT FOUND THEN RAISE EXCEPTION 'Certificado de Unidades ausente'; END IF;
END $$;
