-- Salud sólo reutiliza su evaluación si todas las tablas del laboratorio están
-- cubiertas. Captura añadió tablas después de 090; registrar sus cambios sin
-- rehacer datos ni desactivar la comprobación de cobertura.
-- Las marcas propias de Historial, Unidades y versiones de lectura quedan fuera,
-- igual que en la comprobación de cobertura de salud-cache.js.
DO $$
DECLARE t record;
BEGIN
 FOR t IN SELECT c.oid,c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='public' AND c.relkind='r'
     AND c.relname NOT IN ('health_changes','history_changes','history_new_orders','unit_changes','sessions','oidc_attempts','read_queries','read_query_items','production_board_versions','read_versions','read_version_items')
     AND EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attname='laboratory_id' AND a.atttypid='uuid'::regtype AND NOT a.attisdropped)
 LOOP
   IF NOT EXISTS(SELECT 1 FROM pg_trigger g WHERE g.tgrelid=t.oid AND g.tgname='health_record_change') THEN
     EXECUTE format('CREATE TRIGGER health_record_change AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.health_record_change()',t.relname);
   END IF;
   -- Evitar ALTER redundante: una actualización desde 101 puede tener eventos
   -- pendientes sobre tablas ya cubiertas por 086 en esta misma transacción.
   IF EXISTS(SELECT 1 FROM pg_trigger g WHERE g.tgrelid=t.oid
     AND g.tgname='health_record_change' AND g.tgenabled<>'A') THEN
     EXECUTE format('ALTER TABLE public.%I ENABLE ALWAYS TRIGGER health_record_change',t.relname);
   END IF;
   IF NOT EXISTS(SELECT 1 FROM pg_trigger g WHERE g.tgrelid=t.oid AND g.tgname='health_record_truncate') THEN
     EXECUTE format('CREATE TRIGGER health_record_truncate AFTER TRUNCATE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION public.health_record_change()',t.relname);
   END IF;
   IF EXISTS(SELECT 1 FROM pg_trigger g WHERE g.tgrelid=t.oid
     AND g.tgname='health_record_truncate' AND g.tgenabled<>'A') THEN
     EXECUTE format('ALTER TABLE public.%I ENABLE ALWAYS TRIGGER health_record_truncate',t.relname);
   END IF;
 END LOOP;
END $$;
