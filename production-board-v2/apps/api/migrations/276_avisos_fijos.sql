-- 276 · Avisos fijos (David, 2026-12-18): algunos avisos se quedan en un recuadro arriba a la derecha de la pantalla hasta que
-- quien los recibe los marca leídos o los deja «sin leer»; sin leer, el recuadro se quita y el aviso sigue en la campana como no
-- leído. El primero es «Se solicita aprobación por parte de Coordinación» (Captura). Qué tipos son fijos lo declara el catálogo
-- de avisos (src/avisos-catalogo.js); aquí solo se guarda, por persona, que quitó el recuadro sin leer el aviso.
-- Privilegios del runtime: SELECT e INSERT (la marca es solo de alta; immutable_record lo repite).
CREATE TABLE public.notification_pin_dismissals (
 laboratory_id uuid NOT NULL, notification_id uuid NOT NULL, user_id uuid NOT NULL,
 dismissed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,notification_id,user_id),
 FOREIGN KEY(laboratory_id,notification_id) REFERENCES public.notifications(laboratory_id,id),
 FOREIGN KEY(laboratory_id,user_id) REFERENCES public.users(laboratory_id,id)
);
COMMENT ON TABLE public.notification_pin_dismissals IS
 'Persona que quitó el recuadro de un aviso fijo dejándolo sin leer (276): el aviso sigue no leído en la campana.';
CREATE TRIGGER immutable_notification_pin_dismissal BEFORE UPDATE OR DELETE ON public.notification_pin_dismissals
 FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE FUNCTION public.guard_notification_pin_dismissal() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 NEW.dismissed_at:=clock_timestamp();
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_notification_pin_dismissal() FROM PUBLIC;
CREATE TRIGGER guard_notification_pin_dismissal BEFORE INSERT ON public.notification_pin_dismissals
 FOR EACH ROW EXECUTE FUNCTION public.guard_notification_pin_dismissal();
-- Salud reutiliza su foto solo si todas las tablas del laboratorio registran sus cambios (salud-cache.js).
CREATE TRIGGER health_record_change AFTER INSERT OR UPDATE OR DELETE ON public.notification_pin_dismissals
 FOR EACH ROW EXECUTE FUNCTION public.health_record_change();
ALTER TABLE public.notification_pin_dismissals ENABLE ALWAYS TRIGGER health_record_change;
CREATE TRIGGER health_record_truncate AFTER TRUNCATE ON public.notification_pin_dismissals
 FOR EACH STATEMENT EXECUTE FUNCTION public.health_record_change();
ALTER TABLE public.notification_pin_dismissals ENABLE ALWAYS TRIGGER health_record_truncate;
ALTER TABLE public.notification_pin_dismissals ENABLE ROW LEVEL SECURITY;
CREATE POLICY rls_laboratorio ON public.notification_pin_dismissals AS PERMISSIVE FOR ALL TO innovatech_api
 USING (laboratory_id = public.laboratorio_sesion()) WITH CHECK (laboratory_id = public.laboratorio_sesion());

-- Privilegios del runtime (src/privilegios/276_avisos_fijos.js).
GRANT SELECT,INSERT ON public.notification_pin_dismissals TO innovatech_api;
