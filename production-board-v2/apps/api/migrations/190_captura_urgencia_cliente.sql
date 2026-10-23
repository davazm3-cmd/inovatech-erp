-- 190 · Urgencia habilitada por cliente (Decisión de David, 2026-10-19).
-- «El checkbox de "urgente" debe poder habilitarse y deshabilitarse desde Configuración para una clínica y sus dentistas y
-- para dentistas independientes.» Cada cliente (clínica o dentista independiente) tiene su historia de versiones; la de una
-- clínica cubre a todos sus dentistas. Sin versión, la urgencia está apagada hasta que el laboratorio la encienda («Apagado
-- hasta encenderlo»). Un trabajo que ya era urgente conserva su marca; lo que se rechaza es marcar urgencia nueva.
-- No crea versiones ni valores de fábrica: el laboratorio la enciende en Configuración, con motivo.
CREATE TABLE public.customer_urgency_versions(
 laboratory_id uuid NOT NULL,customer_id uuid NOT NULL,revision bigint NOT NULL CHECK(revision>0),
 urgent_allowed boolean NOT NULL,
 actor_id uuid NOT NULL,reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 500),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,customer_id,revision),
 FOREIGN KEY(laboratory_id,customer_id) REFERENCES public.customers(laboratory_id,id),
 FOREIGN KEY(laboratory_id,actor_id) REFERENCES public.users(laboratory_id,id));
-- Historial de solo alta: cada cambio es una versión nueva.
CREATE TRIGGER immutable_customer_urgency_version BEFORE UPDATE OR DELETE ON public.customer_urgency_versions FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
GRANT SELECT,INSERT ON public.customer_urgency_versions TO innovatech_api;
INSERT INTO public.commands(name) VALUES ('guardarUrgenciaClienteCaptura') ON CONFLICT DO NOTHING;

-- Salud (086/150): toda tabla del laboratorio registra sus cambios; así las cachés de lectura saben qué cambió.
CREATE TRIGGER health_record_change AFTER INSERT OR UPDATE OR DELETE ON public.customer_urgency_versions FOR EACH ROW EXECUTE FUNCTION public.health_record_change();
ALTER TABLE public.customer_urgency_versions ENABLE ALWAYS TRIGGER health_record_change;
CREATE TRIGGER health_record_truncate AFTER TRUNCATE ON public.customer_urgency_versions FOR EACH STATEMENT EXECUTE FUNCTION public.health_record_change();
ALTER TABLE public.customer_urgency_versions ENABLE ALWAYS TRIGGER health_record_truncate;

-- Esta migración toca tablas fuente de Unidades (101) después de firmado su certificado: se recertifica como en la 186;
-- si un productor quedó incompleto, se detiene.
DO $$
DECLARE signature text;
BEGIN
 LOCK TABLE public.unit_changes,public.unit_change_state IN SHARE ROW EXCLUSIVE MODE;
 signature:=public.unit_change_fingerprint();
 IF signature IS NULL THEN RAISE EXCEPTION 'Productores de Unidades incompletos'; END IF;
 UPDATE public.unit_change_state SET fingerprint=signature WHERE id='unidades';
 IF NOT FOUND THEN RAISE EXCEPTION 'Certificado de Unidades ausente'; END IF;
END $$;
