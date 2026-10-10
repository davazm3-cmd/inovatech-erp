-- 066 · Solicitud de cancelación de nómina: rechazo con motivo y aviso a quienes pueden autorizarla (decisiones AUD-29 y AUD-31
-- de David del 2026-10-07, sobre la solicitud de la 065, AUD-23).
--  1. Rechazo (AUD-29). Otra persona con permiso de aprobar nómina rechaza la solicitud pendiente con motivo: queda «rechazada»,
--     con su motivo en resolution_reason, y el periodo sale de la pausa (la pausa es tener una solicitud pendiente) y sigue
--     abierto. Quien la pidió no la rechaza: la retira. Como las otras dos resoluciones, se resuelve una sola vez y no se borra.
--     Quién rechaza (nomina.aprobar) lo decide el código; la base repite que no sea quien la pidió.
--  2. Aviso por permiso que no ve una persona (AUD-31; notifications.audience_except_user_id). Al pedir una cancelación se avisa
--     a quienes tienen el permiso de la regla del aviso (de fábrica, aprobar nómina) menos a quien la pidió: ni lo ve ni lo
--     cuenta. Solo en un aviso por permiso; uno dirigido (065) ya es de una sola persona.

-- 1. Rechazo de la solicitud -----------------------------------------------------------------------------------------------
ALTER TABLE public.payroll_cancellation_requests DROP CONSTRAINT payroll_cancellation_requests_status_check,
 ADD CONSTRAINT payroll_cancellation_requests_status_check CHECK(status IN ('pendiente','autorizada','retirada','rechazada')),
 ADD COLUMN resolution_reason text CHECK(resolution_reason IS NULL OR length(btrim(resolution_reason)) BETWEEN 1 AND 500);
-- El motivo del rechazo va solo en una rechazada, y una rechazada siempre lo lleva.
ALTER TABLE public.payroll_cancellation_requests
 ADD CONSTRAINT payroll_cancellation_requests_rechazo CHECK((status='rechazada')=(resolution_reason IS NOT NULL));
COMMENT ON COLUMN public.payroll_cancellation_requests.resolution_reason IS
 'Motivo del rechazo (066, AUD-29): solo en una solicitud rechazada, que resolvió otra persona distinta de quien la pidió.';

-- Igual que en la 065, más el rechazo: nace pendiente y sin motivo de rechazo, se resuelve una sola vez (autorizada, retirada o
-- rechazada), la retira solo quien la pidió y la rechaza otra persona.
CREATE OR REPLACE FUNCTION public.guard_payroll_cancellation_request() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'payroll cancellation requests are not deleted'; END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.status IS DISTINCT FROM 'pendiente' OR NEW.resolved_at IS NOT NULL OR NEW.resolved_by IS NOT NULL OR NEW.resolved_operation_id IS NOT NULL
   OR NEW.resolution_reason IS NOT NULL
  THEN RAISE EXCEPTION 'SOLICITUD_NACE_PENDIENTE: una solicitud de cancelación se registra pendiente y se resuelve después, una sola vez'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.payroll_periods p WHERE p.laboratory_id=NEW.laboratory_id AND p.id=NEW.period_id AND p.status='abierto')
  THEN RAISE EXCEPTION 'TRANSICION_INVALIDA: solo se pide cancelar un periodo abierto'; END IF;
  RETURN NEW;
 END IF;
 IF ROW(NEW.laboratory_id,NEW.id,NEW.period_id,NEW.reason,NEW.requested_by,NEW.operation_id,NEW.requested_at)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.period_id,OLD.reason,OLD.requested_by,OLD.operation_id,OLD.requested_at)
  OR OLD.status<>'pendiente' OR NEW.status NOT IN ('autorizada','retirada','rechazada')
 THEN RAISE EXCEPTION 'SOLICITUD_RESUELTA: una solicitud de cancelación no cambia; se autoriza, se rechaza o se retira una sola vez'; END IF;
 IF NEW.status='retirada' AND NEW.resolved_by IS DISTINCT FROM OLD.requested_by
 THEN RAISE EXCEPTION 'RETIRO_NO_PERMITIDO: solo quien pidió la cancelación la retira'; END IF;
 IF NEW.status='rechazada' AND NEW.resolved_by IS NOT DISTINCT FROM OLD.requested_by
 THEN RAISE EXCEPTION 'RECHAZO_NO_PERMITIDO: quien pidió la cancelación no la rechaza: la retira'; END IF;
 RETURN NEW;
END $$;

-- 2. Aviso por permiso que no ve una persona -------------------------------------------------------------------------------
ALTER TABLE public.notifications ADD COLUMN audience_except_user_id uuid,
 ADD CONSTRAINT notifications_excepcion CHECK(audience_except_user_id IS NULL OR audience_permission IS NOT NULL),
 ADD FOREIGN KEY(laboratory_id,audience_except_user_id) REFERENCES public.users(laboratory_id,id);
COMMENT ON COLUMN public.notifications.audience_except_user_id IS
 'Persona que no ve un aviso por permiso (066, AUD-31): p. ej., quien pidió la cancelación de nómina que el aviso anuncia.';

-- 3. Comando y privilegios del runtime (src/privilegios/066_rechazo_y_aviso_cancelacion_nomina.js): el rechazo escribe su motivo
--    junto a la resolución (065), limitado por la guarda de arriba. La columna nueva de los avisos queda bajo el SELECT e INSERT de
--    tabla de la 019.
INSERT INTO public.commands(name) VALUES ('rechazarCancelacionNomina');
GRANT UPDATE(resolution_reason) ON public.payroll_cancellation_requests TO innovatech_api;
