-- 265 · Historial: la puntualidad sigue al compromiso que de verdad cuenta (LIS-30 sprint 5; David 2026-12-10: «metes el
-- arreglo»). Desde la 100 el Historial cuenta «a tiempo» con el compromiso del trabajo (work_admin.committed_due_date) en las
-- órdenes captura-v1 y con el de la orden (order_admin) en las demás, según orders.capture_schema; pero solo order_admin
-- marcaba. Corregir la fecha prometida de un trabajo no invalidaba el Historial: antes lo corregía la siguiente escritura en
-- Producción y, con los días cerrados de la 264, podía tardar hasta el día siguiente. Ahora work_admin y orders son fuentes
-- de Historial con su propio «desde» (la primera entrega de sus UP, nunca después del inicio de la transacción), solo
-- cuando cambia lo que el Historial lee; el alta de una orden no marca (no puede tener UP aún). La huella cubre las dos
-- tablas y sus disparadores, y los certificados válidos se renuevan con el patrón de la 264.

DO $$
BEGIN
 PERFORM set_config('innovatech.m265_production_valid',coalesce((SELECT bool_and(public.health_production_valid(id)) FROM public.laboratory_context),false)::text,true);
 PERFORM set_config('innovatech.m265_custody_valid',coalesce((SELECT bool_and(public.health_custody_valid(id)) FROM public.laboratory_context),false)::text,true);
 PERFORM set_config('innovatech.m265_material_valid',coalesce((SELECT bool_and(public.health_material_valid(id)) FROM public.laboratory_context),false)::text,true);
 PERFORM set_config('innovatech.m265_demand_valid',coalesce((SELECT bool_and(public.inventory_demand_original_valid(id)) FROM public.laboratory_context),false)::text,true);
 PERFORM set_config('innovatech.m265_history_valid',coalesce(public.history_change_valid(),false)::text,true);
 PERFORM set_config('innovatech.m265_unit_valid',coalesce(public.unit_change_valid(),false)::text,true);
END $$;

-- Misma función de la 264 (mismo OID y privilegios) con work_admin y orders.
CREATE OR REPLACE FUNCTION public.history_record_change() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE previous_lab uuid; next_lab uuid; o jsonb; n jsonb; since timestamptz; col text;
BEGIN
 IF TG_OP='TRUNCATE' THEN
   INSERT INTO public.history_changes(laboratory_id,instance_started,transaction_id)
    SELECT id,pg_postmaster_start_time(),pg_current_xact_id() FROM public.laboratory_context ON CONFLICT DO NOTHING;
   INSERT INTO public.history_change_days(laboratory_id,instance_started,transaction_id,since)
    SELECT id,pg_postmaster_start_time(),pg_current_xact_id(),'-infinity' FROM public.laboratory_context ON CONFLICT DO NOTHING;
   RETURN NULL;
 END IF;
 IF TG_OP IN ('UPDATE','DELETE') THEN previous_lab:=OLD.laboratory_id; o:=to_jsonb(OLD); END IF;
 IF TG_OP IN ('UPDATE','INSERT') THEN next_lab:=NEW.laboratory_id; n:=to_jsonb(NEW); END IF;
 -- Sólo la inserción automática de admin de una orden nueva es inocua.
 -- Una corrección de fecha sin UP entregada puede confirmar después de una
 -- entrega concurrente; por eso UPDATE relevante y DELETE siempre marcan.
 IF TG_TABLE_NAME='order_admin' THEN
   IF TG_OP='INSERT' THEN
     DELETE FROM public.history_new_orders m WHERE m.laboratory_id=NEW.laboratory_id AND m.order_id=NEW.order_id
       AND m.instance_started=pg_postmaster_start_time() AND m.transaction_id=pg_current_xact_id();
     IF FOUND THEN RETURN NULL; END IF;
   ELSIF TG_OP='UPDATE' AND ROW(OLD.laboratory_id,OLD.order_id,OLD.committed_due_date)
       IS NOT DISTINCT FROM ROW(NEW.laboratory_id,NEW.order_id,NEW.committed_due_date) THEN RETURN NULL; END IF;
 END IF;
 -- 265: la puntualidad de las órdenes de captura-v1 usa el compromiso del trabajo (work_admin) y el esquema de la orden
 -- elige cuál compromiso cuenta. Solo marcan si cambia lo que lee el Historial. Un alta de orden no puede tener UP todavía
 -- (las UP la referencian), así que no marca.
 IF TG_TABLE_NAME='work_admin' AND TG_OP='UPDATE' AND ROW(o->'laboratory_id',o->'work_id',o->'committed_due_date')
     IS NOT DISTINCT FROM ROW(n->'laboratory_id',n->'work_id',n->'committed_due_date') THEN RETURN NULL; END IF;
 IF TG_TABLE_NAME='orders' AND (TG_OP='INSERT' OR (TG_OP='UPDATE' AND ROW(o->'laboratory_id',o->'id',o->'capture_schema')
     IS NOT DISTINCT FROM ROW(n->'laboratory_id',n->'id',n->'capture_schema'))) THEN RETURN NULL; END IF;
 -- Desde qué instante puede cambiar el historial por esta fila (least ignora NULL).
 IF TG_TABLE_NAME='production_unit_events' THEN
   since:=least((o->>'at')::timestamptz,(n->>'at')::timestamptz,
     (SELECT min(e.at) FROM public.production_unit_events e WHERE e.laboratory_id=coalesce(next_lab,previous_lab)
       AND e.unit_id=(coalesce(n,o)->>'unit_id')::uuid AND e.seq>(coalesce(n,o)->>'seq')::int));
 ELSIF TG_TABLE_NAME IN ('reworks','nonconformities') THEN
   IF TG_OP='UPDATE' AND ROW(o->'created_at',o->'laboratory_id') IS NOT DISTINCT FROM ROW(n->'created_at',n->'laboratory_id') THEN
     since:='infinity';
   ELSE since:=least((o->>'created_at')::timestamptz,(n->>'created_at')::timestamptz); END IF;
 ELSIF TG_TABLE_NAME='production_units' THEN
   IF TG_OP='UPDATE' AND ROW(o->'order_id',o->'work_id',o->'laboratory_id') IS NOT DISTINCT FROM ROW(n->'order_id',n->'work_id',n->'laboratory_id') THEN
     since:='infinity';
     FOREACH col IN ARRAY ARRAY['created_at','delivered_at','cancelled_at'] LOOP
       IF (o->col) IS DISTINCT FROM (n->col) THEN since:=least(since,(o->>col)::timestamptz,(n->>col)::timestamptz); END IF;
     END LOOP;
   ELSE
     since:=least((o->>'created_at')::timestamptz,(o->>'delivered_at')::timestamptz,(o->>'cancelled_at')::timestamptz,
       (n->>'created_at')::timestamptz,(n->>'delivered_at')::timestamptz,(n->>'cancelled_at')::timestamptz);
   END IF;
 ELSIF TG_TABLE_NAME='order_admin' THEN
   since:=least(transaction_timestamp(),(SELECT min(pu.delivered_at) FROM public.production_units pu
     WHERE pu.laboratory_id IN (previous_lab,next_lab) AND pu.order_id IN ((o->>'order_id')::uuid,(n->>'order_id')::uuid)));
 ELSIF TG_TABLE_NAME='orders' THEN
   since:=least(transaction_timestamp(),(SELECT min(pu.delivered_at) FROM public.production_units pu
     WHERE pu.laboratory_id IN (previous_lab,next_lab) AND pu.order_id IN ((o->>'id')::uuid,(n->>'id')::uuid)));
 ELSIF TG_TABLE_NAME='work_admin' THEN
   since:=least(transaction_timestamp(),(SELECT min(pu.delivered_at) FROM public.production_units pu
     WHERE pu.laboratory_id IN (previous_lab,next_lab) AND pu.work_id IN ((o->>'work_id')::uuid,(n->>'work_id')::uuid)));
 END IF;
 -- Cualquier otra fuente (estaciones) o un instante desconocido: todo el historial.
 since:=coalesce(since,'-infinity');
 IF previous_lab IS NOT NULL THEN
   INSERT INTO public.history_changes VALUES(previous_lab,pg_postmaster_start_time(),pg_current_xact_id()) ON CONFLICT DO NOTHING;
   INSERT INTO public.history_change_days VALUES(previous_lab,pg_postmaster_start_time(),pg_current_xact_id(),since) ON CONFLICT DO NOTHING;
 END IF;
 IF next_lab IS NOT NULL AND next_lab IS DISTINCT FROM previous_lab THEN
   INSERT INTO public.history_changes VALUES(next_lab,pg_postmaster_start_time(),pg_current_xact_id()) ON CONFLICT DO NOTHING;
   INSERT INTO public.history_change_days VALUES(next_lab,pg_postmaster_start_time(),pg_current_xact_id(),since) ON CONFLICT DO NOTHING;
 END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.history_record_change() FROM PUBLIC;

DO $$DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['work_admin','orders'] LOOP
   EXECUTE format('CREATE TRIGGER history_record_change AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.history_record_change()',t);
   EXECUTE format('ALTER TABLE public.%I ENABLE ALWAYS TRIGGER history_record_change',t);
   EXECUTE format('CREATE TRIGGER history_record_truncate AFTER TRUNCATE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION public.history_record_change()',t);
   EXECUTE format('ALTER TABLE public.%I ENABLE ALWAYS TRIGGER history_record_truncate',t);
 END LOOP;
END $$;

-- Huella de Historial (264) con las dos fuentes nuevas.
CREATE OR REPLACE FUNCTION public.history_change_fingerprint() RETURNS text
 LANGUAGE sql STABLE SET search_path=pg_catalog,public,pg_temp AS $$
 WITH sources(name) AS (VALUES('production_unit_events'),('production_units'),('reworks'),
   ('nonconformities'),('stations'),('order_admin'),('work_admin'),('orders')),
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
 days AS (SELECT c.oid,c.relfilenode,c.relkind,c.relrowsecurity,g.tgenabled,g.tgfoid,g.tgtype,g.tgqual,g.xmin::text AS revision,
   (SELECT string_agg(a.attnum::text||':'||a.attname||':'||a.atttypid::text||':'||a.atttypmod::text,',' ORDER BY a.attnum)
     FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped) AS structure
   FROM pg_class c LEFT JOIN pg_trigger g ON g.tgrelid=c.oid AND g.tgname='history_change_days_immutable'
   WHERE c.oid=to_regclass('public.history_change_days')),
 mg AS (SELECT p.oid,p.tgname,p.tgenabled,p.tgfoid,p.tgtype,p.tgdeferrable,p.tginitdeferred,p.xmin::text AS revision
   FROM pg_trigger p WHERE (p.tgrelid='public.orders'::regclass AND p.tgname='history_new_order_mark')
     OR (p.tgrelid='public.history_new_orders'::regclass AND p.tgname='history_new_order_empty'))
 SELECT CASE WHEN (SELECT count(*)=8 AND bool_and(oid IS NOT NULL AND relkind='r') FROM t)
   AND (SELECT count(*)=16 AND bool_and(oid IS NOT NULL AND tgenabled='A'
     AND tgfoid='public.history_record_change()'::regprocedure
     AND tgtype=CASE WHEN trigger_name='history_record_change' THEN 29 ELSE 32 END
     AND tgqual IS NULL AND tgattr::text='') FROM g)
   AND (SELECT count(*)=1 AND bool_and(relkind='r' AND tgenabled='A'
     AND tgfoid='public.history_changes_immutable()'::regprocedure AND tgtype=58 AND tgqual IS NULL) FROM guard)
   AND (SELECT count(*)=1 AND bool_and(relkind='r') FROM marker)
   AND (SELECT count(*)=2 AND bool_and(tgenabled='A' AND
     CASE WHEN tgname='history_new_order_mark' THEN tgfoid='public.history_new_order_mark()'::regprocedure AND tgtype=7
       ELSE tgfoid='public.history_new_order_empty()'::regprocedure AND tgtype=5 AND tgdeferrable AND tginitdeferred END) FROM mg)
   AND (SELECT count(*)=1 AND bool_and(relkind='r' AND tgenabled='A'
     AND tgfoid='public.history_changes_immutable()'::regprocedure AND tgtype=58 AND tgqual IS NULL) FROM days)
   AND (SELECT count(*)=4 FROM f)
 THEN md5((SELECT string_agg(name||':'||oid||':'||relfilenode||':'||structure,',' ORDER BY name) FROM t)||':'||
   (SELECT string_agg(name||':'||trigger_name||':'||revision,',' ORDER BY name,trigger_name) FROM g)||':'||
   (SELECT string_agg(oid::text||':'||definition,',' ORDER BY oid) FROM f)||':'||
   (SELECT oid::text||':'||relfilenode::text||':'||revision FROM guard)||':'||
   (SELECT oid::text||':'||relfilenode::text||':'||structure FROM marker)||':'||
   (SELECT string_agg(oid::text||':'||revision,',' ORDER BY oid) FROM mg)||':'||(SELECT oid::text||':'||relfilenode::text||':'||revision||':'||structure FROM days)||':'||(SELECT coalesce(string_agg(r.oid::text||':'||r.relrowsecurity::text||':'||r.relforcerowsecurity::text||':'||coalesce((SELECT string_agg(p.polname||':'||p.polcmd::text||':'||p.polpermissive::text||':'||p.polroles::text||':'||coalesce(pg_get_expr(p.polqual,p.polrelid),'')||':'||coalesce(pg_get_expr(p.polwithcheck,p.polrelid),''),',' ORDER BY p.polname) FROM pg_policy p WHERE p.polrelid=r.oid),''),',' ORDER BY r.oid),'') FROM pg_class r WHERE r.oid IN (SELECT oid FROM t UNION SELECT oid FROM guard UNION SELECT oid FROM marker UNION SELECT oid FROM days))) END
$$;

CREATE OR REPLACE FUNCTION public.history_change_rebuild() RETURNS void
 LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE signature text;
BEGIN
 LOCK TABLE public.production_unit_events,public.production_units,public.reworks,
   public.nonconformities,public.stations,public.order_admin,public.orders,public.work_admin,
   public.history_changes,public.history_change_days,public.history_new_orders IN SHARE MODE;
 IF EXISTS(SELECT 1 FROM public.history_new_orders) THEN RAISE EXCEPTION 'Marcadores de orden nueva sin consumir'; END IF;
 signature:=public.history_change_fingerprint();
 IF signature IS NULL THEN RAISE EXCEPTION 'Productores de Historial incompletos'; END IF;
 INSERT INTO public.history_change_state(id,fingerprint) VALUES('historial',signature)
   ON CONFLICT(id) DO UPDATE SET fingerprint=excluded.fingerprint;
END $$;

DO $$
DECLARE signature text;
BEGIN
 IF current_setting('innovatech.m265_production_valid')='true'
   AND NOT coalesce((SELECT bool_and(public.health_production_valid(id)) FROM public.laboratory_context),false) THEN
  PERFORM public.health_production_rebuild();
  RAISE NOTICE 'certificado de Producción renovado';
 END IF;
 IF current_setting('innovatech.m265_custody_valid')='true'
   AND NOT coalesce((SELECT bool_and(public.health_custody_valid(id)) FROM public.laboratory_context),false) THEN
  PERFORM public.health_custody_rebuild();
  RAISE NOTICE 'certificado de Custodia renovado';
 END IF;
 IF current_setting('innovatech.m265_material_valid')='true'
   AND NOT coalesce((SELECT bool_and(public.health_material_valid(id)) FROM public.laboratory_context),false) THEN
  PERFORM public.health_material_rebuild();
  RAISE NOTICE 'certificado de Material renovado';
 END IF;
 IF current_setting('innovatech.m265_demand_valid')='true'
   AND NOT coalesce((SELECT bool_and(public.inventory_demand_original_valid(id)) FROM public.laboratory_context),false) THEN
  PERFORM public.inventory_demand_original_rebuild();
  RAISE NOTICE 'certificado de Demanda original renovado';
 END IF;
 IF current_setting('innovatech.m265_history_valid')='true' AND NOT coalesce(public.history_change_valid(),false) THEN
  PERFORM public.history_change_rebuild();
  RAISE NOTICE 'certificado de Historial renovado';
 END IF;
 IF current_setting('innovatech.m265_unit_valid')='true' AND NOT coalesce(public.unit_change_valid(),false) THEN
  LOCK TABLE public.unit_changes,public.unit_change_state IN SHARE ROW EXCLUSIVE MODE;
  signature:=public.unit_change_fingerprint();
  IF signature IS NULL THEN RAISE EXCEPTION 'Productores de Unidades incompletos'; END IF;
  UPDATE public.unit_change_state SET fingerprint=signature WHERE id='unidades';
  IF NOT FOUND THEN RAISE EXCEPTION 'Certificado de Unidades ausente'; END IF;
  RAISE NOTICE 'certificado de Unidades renovado';
 END IF;
 -- Nada que fuera válido puede quedar inválido.
 IF (current_setting('innovatech.m265_production_valid')='true'
     AND NOT coalesce((SELECT bool_and(public.health_production_valid(id)) FROM public.laboratory_context),false))
  OR (current_setting('innovatech.m265_custody_valid')='true'
     AND NOT coalesce((SELECT bool_and(public.health_custody_valid(id)) FROM public.laboratory_context),false))
  OR (current_setting('innovatech.m265_material_valid')='true'
     AND NOT coalesce((SELECT bool_and(public.health_material_valid(id)) FROM public.laboratory_context),false))
  OR (current_setting('innovatech.m265_demand_valid')='true'
     AND NOT coalesce((SELECT bool_and(public.inventory_demand_original_valid(id)) FROM public.laboratory_context),false))
  OR (current_setting('innovatech.m265_history_valid')='true' AND NOT coalesce(public.history_change_valid(),false))
  OR (current_setting('innovatech.m265_unit_valid')='true' AND NOT coalesce(public.unit_change_valid(),false)) THEN
  RAISE EXCEPTION 'un certificado de Salud válido antes de la 265 quedó inválido tras renovarlo';
 END IF;
END $$;
