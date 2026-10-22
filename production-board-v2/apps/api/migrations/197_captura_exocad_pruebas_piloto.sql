-- 197 · Pruebas de apertura en exocad con el laboratorio piloto (decisión 32 de David, 2026-10-21; DEC-CAP-58, DEC-CAP-59,
-- DEC-CAP-108, R-157, CA-157). Administración registra cada prueba con su archivo (un adjunto existente) y su resultado.
-- Las dos pruebas son: 'apertura_dentaldb' (la DentalDB abre un archivo generado) y 'puente_posterior' (un puente posterior
-- real confirma la regla de MesialConnector). Las estructuras se liberan solo cuando la última de cada una es «aprobada».
-- La tabla nace vacía: ninguna prueba viene registrada de fábrica. El historial no se edita ni se borra.
CREATE TABLE public.exocad_pilot_tests(
 laboratory_id uuid NOT NULL,id uuid NOT NULL,
 test_kind text NOT NULL CHECK(test_kind IN('apertura_dentaldb','puente_posterior')),
 result text NOT NULL CHECK(result IN('aprobada','fallida')),
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 500),
 attachment_id uuid NOT NULL,
 created_by uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id),
 FOREIGN KEY(laboratory_id,attachment_id) REFERENCES public.attachments(laboratory_id,id),
 FOREIGN KEY(laboratory_id,created_by) REFERENCES public.users(laboratory_id,id));
CREATE INDEX exocad_pilot_tests_kind ON public.exocad_pilot_tests(laboratory_id,test_kind,created_at DESC,id DESC);

CREATE FUNCTION public.guard_exocad_pilot_test() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='TRANSICION_INVALIDA',MESSAGE='TRANSICION_INVALIDA';
END $$;
REVOKE ALL ON FUNCTION public.guard_exocad_pilot_test() FROM PUBLIC;
CREATE TRIGGER guard_exocad_pilot_test BEFORE UPDATE OR DELETE ON public.exocad_pilot_tests
 FOR EACH ROW EXECUTE FUNCTION public.guard_exocad_pilot_test();

GRANT SELECT,INSERT ON public.exocad_pilot_tests TO innovatech_api;
INSERT INTO public.commands(name) VALUES ('registrarPruebaExocadPiloto') ON CONFLICT DO NOTHING;

-- Con las dos pruebas aprobadas el archivo deja de salir «pendiente de verificación»: la marca ya no es fija (146).
ALTER TABLE public.order_exports DROP CONSTRAINT order_exports_pending_verification_check;

-- Salud (086/150): toda tabla del laboratorio registra sus cambios.
CREATE TRIGGER health_record_change AFTER INSERT OR UPDATE OR DELETE ON public.exocad_pilot_tests
 FOR EACH ROW EXECUTE FUNCTION public.health_record_change();
ALTER TABLE public.exocad_pilot_tests ENABLE ALWAYS TRIGGER health_record_change;
CREATE TRIGGER health_record_truncate AFTER TRUNCATE ON public.exocad_pilot_tests
 FOR EACH STATEMENT EXECUTE FUNCTION public.health_record_change();
ALTER TABLE public.exocad_pilot_tests ENABLE ALWAYS TRIGGER health_record_truncate;
