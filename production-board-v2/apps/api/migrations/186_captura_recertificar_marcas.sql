-- Captura altera tablas fuente de Historial (100) y Unidades (101) después de
-- que se firmaran sus certificados. Al cerrar sus migraciones se recertifican
-- con la forma ya comprobada; si un productor quedó incompleto, se detiene.
-- Una base que aplicó la 150 anterior conserva disparadores de Salud en las
-- tablas de marcas, que la cobertura de salud-cache.js excluye: se quitan.
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['history_changes','history_new_orders','unit_changes','production_board_versions','read_versions','read_version_items'] LOOP
   IF to_regclass('public.'||t) IS NOT NULL THEN
     EXECUTE format('DROP TRIGGER IF EXISTS health_record_change ON public.%I',t);
     EXECUTE format('DROP TRIGGER IF EXISTS health_record_truncate ON public.%I',t);
   END IF;
 END LOOP;
END $$;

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
