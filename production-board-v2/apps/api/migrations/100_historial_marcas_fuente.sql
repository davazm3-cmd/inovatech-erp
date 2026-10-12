-- La caché de Historial sólo depende de las tablas leídas por su cálculo canónico.
-- Las marcas son transaccionales e inmutables; Salud conserva sus marcas globales.
CREATE TABLE public.history_changes (
 laboratory_id uuid NOT NULL REFERENCES public.laboratory_context(id),
 instance_started timestamptz NOT NULL,
 transaction_id xid8 NOT NULL,
 PRIMARY KEY(laboratory_id,instance_started,transaction_id)
);
GRANT SELECT ON public.history_changes TO innovatech_api;

CREATE TABLE public.history_change_state (
 id text PRIMARY KEY CHECK(id='historial'), fingerprint text NOT NULL
);
GRANT SELECT ON public.history_change_state TO innovatech_api;

CREATE FUNCTION public.history_changes_immutable() RETURNS trigger
 LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 RAISE EXCEPTION 'Las marcas de Historial solo admiten altas';
END $$;
REVOKE ALL ON FUNCTION public.history_changes_immutable() FROM PUBLIC;
CREATE TRIGGER history_changes_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON public.history_changes
 FOR EACH STATEMENT EXECUTE FUNCTION public.history_changes_immutable();
ALTER TABLE public.history_changes ENABLE ALWAYS TRIGGER history_changes_immutable;

-- Sólo certifica el INSERT automático de admin de una orden aún no confirmada.
-- Se consume en la misma transacción; nunca forma parte de los hechos de negocio.
CREATE TABLE public.history_new_orders (
 laboratory_id uuid NOT NULL REFERENCES public.laboratory_context(id),order_id uuid NOT NULL,
 instance_started timestamptz NOT NULL,transaction_id xid8 NOT NULL,
 PRIMARY KEY(laboratory_id,order_id,instance_started,transaction_id)
);
REVOKE ALL ON public.history_new_orders FROM PUBLIC,innovatech_api;
CREATE FUNCTION public.history_new_order_mark() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 INSERT INTO public.history_new_orders VALUES(NEW.laboratory_id,NEW.id,pg_postmaster_start_time(),pg_current_xact_id());
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.history_new_order_mark() FROM PUBLIC,innovatech_api;
CREATE TRIGGER history_new_order_mark BEFORE INSERT ON public.orders
 FOR EACH ROW EXECUTE FUNCTION public.history_new_order_mark();
ALTER TABLE public.orders ENABLE ALWAYS TRIGGER history_new_order_mark;

-- El productor automático de order_admin debe consumir cada marca; si se
-- deshabilita, incluso bajo session_replication_role=replica, el COMMIT falla.
CREATE FUNCTION public.history_new_order_empty() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM public.history_new_orders m WHERE m.laboratory_id=NEW.laboratory_id AND m.order_id=NEW.order_id
    AND m.instance_started=NEW.instance_started AND m.transaction_id=NEW.transaction_id) THEN
   RAISE EXCEPTION 'Alta de orden sin order_admin automático';
 END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.history_new_order_empty() FROM PUBLIC,innovatech_api;
CREATE CONSTRAINT TRIGGER history_new_order_empty AFTER INSERT ON public.history_new_orders
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.history_new_order_empty();
ALTER TABLE public.history_new_orders ENABLE ALWAYS TRIGGER history_new_order_empty;

CREATE FUNCTION public.history_record_change() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE previous_lab uuid; next_lab uuid;
BEGIN
 IF TG_OP='TRUNCATE' THEN
   INSERT INTO public.history_changes(laboratory_id,instance_started,transaction_id)
    SELECT id,pg_postmaster_start_time(),pg_current_xact_id() FROM public.laboratory_context ON CONFLICT DO NOTHING;
   RETURN NULL;
 END IF;
 IF TG_OP IN ('UPDATE','DELETE') THEN previous_lab:=OLD.laboratory_id; END IF;
 IF TG_OP IN ('UPDATE','INSERT') THEN next_lab:=NEW.laboratory_id; END IF;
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
 IF previous_lab IS NOT NULL THEN
   INSERT INTO public.history_changes VALUES(previous_lab,pg_postmaster_start_time(),pg_current_xact_id()) ON CONFLICT DO NOTHING;
 END IF;
 IF next_lab IS NOT NULL AND next_lab IS DISTINCT FROM previous_lab THEN
   INSERT INTO public.history_changes VALUES(next_lab,pg_postmaster_start_time(),pg_current_xact_id()) ON CONFLICT DO NOTHING;
 END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.history_record_change() FROM PUBLIC;

DO $$DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['production_unit_events','production_units','reworks','nonconformities','stations','order_admin'] LOOP
   EXECUTE format('CREATE TRIGGER history_record_change AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.history_record_change()',t);
   EXECUTE format('ALTER TABLE public.%I ENABLE ALWAYS TRIGGER history_record_change',t);
   EXECUTE format('CREATE TRIGGER history_record_truncate AFTER TRUNCATE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION public.history_record_change()',t);
   EXECUTE format('ALTER TABLE public.%I ENABLE ALWAYS TRIGGER history_record_truncate',t);
 END LOOP;
END $$;

-- La firma invalida ante cambios de tabla, reemplazo de función, disparador,
-- TRUNCATE o restauración de tablas. Sólo el propietario la puede renovar tras
-- comprobar los productores; la API nunca escribe este estado.
CREATE FUNCTION public.history_change_fingerprint() RETURNS text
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
 SELECT CASE WHEN (SELECT count(*)=6 AND bool_and(oid IS NOT NULL AND relkind='r' AND NOT relrowsecurity) FROM t)
   AND (SELECT count(*)=12 AND bool_and(oid IS NOT NULL AND tgenabled='A'
     AND tgfoid='public.history_record_change()'::regprocedure
     AND tgtype=CASE WHEN trigger_name='history_record_change' THEN 29 ELSE 32 END
     AND tgqual IS NULL AND tgattr::text='') FROM g)
   AND (SELECT count(*)=1 AND bool_and(relkind='r' AND NOT relrowsecurity AND tgenabled='A'
     AND tgfoid='public.history_changes_immutable()'::regprocedure AND tgtype=58 AND tgqual IS NULL) FROM guard)
   AND (SELECT count(*)=1 AND bool_and(relkind='r' AND NOT relrowsecurity) FROM marker)
   AND (SELECT count(*)=2 AND bool_and(tgenabled='A' AND
     CASE WHEN tgname='history_new_order_mark' THEN tgfoid='public.history_new_order_mark()'::regprocedure AND tgtype=7
       ELSE tgfoid='public.history_new_order_empty()'::regprocedure AND tgtype=5 AND tgdeferrable AND tginitdeferred END) FROM mg)
   AND (SELECT count(*)=4 FROM f)
 THEN md5((SELECT string_agg(name||':'||oid||':'||relfilenode||':'||structure,',' ORDER BY name) FROM t)||':'||
   (SELECT string_agg(name||':'||trigger_name||':'||revision,',' ORDER BY name,trigger_name) FROM g)||':'||
   (SELECT string_agg(oid::text||':'||definition,',' ORDER BY oid) FROM f)||':'||
   (SELECT oid::text||':'||relfilenode::text||':'||revision FROM guard)||':'||
   (SELECT oid::text||':'||relfilenode::text||':'||structure FROM marker)||':'||
   (SELECT string_agg(oid::text||':'||revision,',' ORDER BY oid) FROM mg)) END
$$;
REVOKE ALL ON FUNCTION public.history_change_fingerprint() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.history_change_fingerprint() TO innovatech_api;

CREATE FUNCTION public.history_change_valid() RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT coalesce((SELECT fingerprint=public.history_change_fingerprint() FROM public.history_change_state WHERE id='historial'),false)
   AND NOT EXISTS(SELECT 1 FROM public.history_new_orders)
$$;
REVOKE ALL ON FUNCTION public.history_change_valid() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.history_change_valid() TO innovatech_api;

-- Operación exclusiva del propietario tras un DDL: comprobar las seis fuentes
-- (production_unit_events, production_units, reworks, nonconformities, stations,
-- order_admin), triggers ALWAYS, ACL y equivalencia de JSON canónico en los
-- roles/ventanas afectados antes de llamar history_change_rebuild(). La huella
-- detecta cambios estructurales, pero renovarla no certifica que una función
-- alterada a mano conserve su semántica. Si no se puede comprobar, mantener
-- el cálculo canónico sin reconstruir. Los bloqueos evitan cruces DML/DDL.
CREATE FUNCTION public.history_change_rebuild() RETURNS void
 LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE signature text;
BEGIN
 LOCK TABLE public.production_unit_events,public.production_units,public.reworks,
   public.nonconformities,public.stations,public.order_admin,public.orders,
   public.history_changes,public.history_new_orders IN SHARE MODE;
 IF EXISTS(SELECT 1 FROM public.history_new_orders) THEN RAISE EXCEPTION 'Marcadores de orden nueva sin consumir'; END IF;
 signature:=public.history_change_fingerprint();
 IF signature IS NULL THEN RAISE EXCEPTION 'Productores de Historial incompletos'; END IF;
 INSERT INTO public.history_change_state(id,fingerprint) VALUES('historial',signature)
   ON CONFLICT(id) DO UPDATE SET fingerprint=excluded.fingerprint;
END $$;
REVOKE ALL ON FUNCTION public.history_change_rebuild() FROM PUBLIC;

INSERT INTO public.history_change_state(id,fingerprint)
 SELECT 'historial',public.history_change_fingerprint();
