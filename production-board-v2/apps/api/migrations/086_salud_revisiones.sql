-- Reutilización exacta de Salud: una marca inmutable por laboratorio y transacción
-- que cambia datos de negocio. No guarda resultados ni reglas de negocio.
-- Las instantáneas nativas detectan también commits fuera de orden: max(id) por
-- sí solo no lo haría. El índice busca cambios nuevos sin contar toda la historia.
-- Rollback revierte la marca con los datos.
CREATE TABLE public.health_changes (
 laboratory_id uuid NOT NULL REFERENCES public.laboratory_context(id),
 -- Inicio del servidor + xid: no colisiona con marcas restauradas de otro
 -- clúster que reutiliza numeración de transacciones. No es un folio de negocio.
 id text NOT NULL,
 instance_started timestamptz NOT NULL,
 transaction_id xid8 NOT NULL,
 PRIMARY KEY(laboratory_id,id)
);
CREATE INDEX health_changes_since ON public.health_changes(laboratory_id,instance_started,transaction_id);
GRANT SELECT ON public.health_changes TO innovatech_api;

CREATE FUNCTION public.health_changes_immutable() RETURNS trigger
 LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 RAISE EXCEPTION 'Las marcas de Salud solo admiten altas';
END $$;
REVOKE ALL ON FUNCTION public.health_changes_immutable() FROM PUBLIC;
CREATE TRIGGER health_changes_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON public.health_changes
 FOR EACH STATEMENT EXECUTE FUNCTION public.health_changes_immutable();
ALTER TABLE public.health_changes ENABLE ALWAYS TRIGGER health_changes_immutable;

CREATE FUNCTION public.health_record_change() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF TG_OP='TRUNCATE' THEN
   INSERT INTO public.health_changes(laboratory_id,id,instance_started,transaction_id)
     SELECT id,extract(epoch FROM pg_postmaster_start_time())::text||':'||pg_current_xact_id()::text,pg_postmaster_start_time(),pg_current_xact_id()
     FROM public.laboratory_context ON CONFLICT DO NOTHING;
 ELSE
   IF TG_OP IN ('UPDATE','DELETE') THEN
     INSERT INTO public.health_changes(laboratory_id,id,instance_started,transaction_id)
       SELECT id,extract(epoch FROM pg_postmaster_start_time())::text||':'||pg_current_xact_id()::text,pg_postmaster_start_time(),pg_current_xact_id()
       FROM public.laboratory_context WHERE id=OLD.laboratory_id ON CONFLICT DO NOTHING;
   END IF;
   IF TG_OP IN ('INSERT','UPDATE') THEN
     INSERT INTO public.health_changes(laboratory_id,id,instance_started,transaction_id)
       SELECT id,extract(epoch FROM pg_postmaster_start_time())::text||':'||pg_current_xact_id()::text,pg_postmaster_start_time(),pg_current_xact_id()
       FROM public.laboratory_context WHERE id=NEW.laboratory_id ON CONFLICT DO NOTHING;
   END IF;
 END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.health_record_change() FROM PUBLIC;

-- Todas las tablas del laboratorio, salvo identidad de sesión y proyecciones de
-- lectura temporales. No intervienen en ningún cálculo de Salud. La API verifica
-- cobertura de disparadores; una tabla nueva sin registrar desactiva la reutilización.
DO $$
DECLARE t record;
BEGIN
 FOR t IN SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='public' AND c.relkind='r'
     AND c.relname NOT IN ('health_changes','sessions','oidc_attempts','read_queries','read_query_items')
     AND EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attname='laboratory_id' AND a.atttypid='uuid'::regtype AND NOT a.attisdropped)
 LOOP
   EXECUTE format('CREATE TRIGGER health_record_change AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.health_record_change()',t.relname);
   EXECUTE format('ALTER TABLE public.%I ENABLE ALWAYS TRIGGER health_record_change',t.relname);
   EXECUTE format('CREATE TRIGGER health_record_truncate AFTER TRUNCATE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION public.health_record_change()',t.relname);
   EXECUTE format('ALTER TABLE public.%I ENABLE ALWAYS TRIGGER health_record_truncate',t.relname);
 END LOOP;
END $$;
