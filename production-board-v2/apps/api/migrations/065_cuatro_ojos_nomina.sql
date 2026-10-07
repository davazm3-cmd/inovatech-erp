-- 065 · Cuatro ojos en nómina: permiso propio para apagar reglas, cancelación autorizada por otra persona y aviso dirigido
-- (decisión AUD-23 de David del 2026-10-06; revisión de la etapa 3, hallazgos R22 y R23).
--  1. Permiso propio «Política de nómina» (`nomina.politica`). Apagar una regla de cuatro ojos de la política de nómina (el
--     ámbito nomina.politica, src/ajustes/destajo.js) lo exige además del permiso de escritura del ámbito; encender una regla y
--     editar los demás campos sigue como antes. Aquí no se concede a ningún rol: de fábrica lo tiene solo Administración (la
--     instalación y la semilla le dan todos los permisos que no son protegidos ni de «Pagos y costos»), que no ajusta, ni aprueba
--     ni paga nómina; ningún rol propuesto que ajuste, apruebe o pague lo trae. En una instalación existente nadie lo tiene hasta
--     que Administración lo asigne (Configuración › Roles y permisos) y las reglas siguen como estén. Es el mecanismo de la
--     política de compras (`inventario.politica_compras`, 043), el mismo que H-42 pide para la de conteos.
--  2. Solicitud de cancelación de un periodo abierto (payroll_cancellation_requests). Si el periodo tiene ajustes que registró
--     otra persona, o ajustes en la ficha de quien cancela, la cancelación la pide una persona y la autoriza otra (regla
--     separar_cancelacion_con_ajustes de la política, en el código). Quien la pidió puede retirarla. Mientras está pendiente el
--     periodo queda en pausa: la base no admite ajustes ni corridas de cálculo, ni que el periodo cambie de estado o de corrida;
--     para cancelarlo, la misma operación autoriza antes la solicitud. Una solicitud nace pendiente, se resuelve una sola vez
--     (autorizada o retirada) y no se borra; una autorizada deja cancelado su periodo en esa misma operación.
--  3. Avisos dirigidos a una persona (notifications.audience_user_id): solo esa persona lo ve, con cualquier permiso (el aviso
--     no lleva montos). Un aviso va a un permiso o a una persona, nunca a los dos. Lo usa la cancelación para avisar a quien
--     registró los ajustes descartados.

-- 1. Permiso nuevo ---------------------------------------------------------------------------------------------------------
INSERT INTO public.permissions(code) VALUES ('nomina.politica');

-- 2. Solicitud de cancelación de un periodo abierto ------------------------------------------------------------------------
CREATE TABLE public.payroll_cancellation_requests (
 laboratory_id uuid NOT NULL, id uuid NOT NULL, period_id uuid NOT NULL,
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 500),
 requested_by uuid NOT NULL, operation_id uuid NOT NULL, requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 status text NOT NULL DEFAULT 'pendiente' CHECK(status IN ('pendiente','autorizada','retirada')),
 resolved_by uuid, resolved_at timestamptz, resolved_operation_id uuid,
 CONSTRAINT payroll_cancellation_requests_resolucion CHECK((status='pendiente')=(resolved_at IS NULL) AND (resolved_at IS NULL)=(resolved_by IS NULL)
   AND (resolved_at IS NULL)=(resolved_operation_id IS NULL)),
 PRIMARY KEY(laboratory_id,id),
 FOREIGN KEY(laboratory_id,period_id) REFERENCES public.payroll_periods(laboratory_id,id),
 FOREIGN KEY(laboratory_id,requested_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,resolved_by,resolved_operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
COMMENT ON TABLE public.payroll_cancellation_requests IS
 'Solicitudes para cancelar un periodo de nómina abierto que otra persona autoriza (065, AUD-23). Pendiente: el periodo queda en pausa.';
-- Una sola solicitud pendiente por periodo; el historial de cada periodo, en orden.
CREATE UNIQUE INDEX payroll_cancellation_requests_pendiente ON public.payroll_cancellation_requests(laboratory_id,period_id) WHERE status='pendiente';
CREATE INDEX payroll_cancellation_requests_periodo ON public.payroll_cancellation_requests(laboratory_id,period_id,requested_at);

-- Nace pendiente sobre un periodo abierto; se resuelve una vez; la retira solo quien la pidió (quién la autoriza lo decide la
-- política, en el código).
CREATE FUNCTION public.guard_payroll_cancellation_request() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'payroll cancellation requests are not deleted'; END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.status IS DISTINCT FROM 'pendiente' OR NEW.resolved_at IS NOT NULL OR NEW.resolved_by IS NOT NULL OR NEW.resolved_operation_id IS NOT NULL
  THEN RAISE EXCEPTION 'SOLICITUD_NACE_PENDIENTE: una solicitud de cancelación se registra pendiente y se resuelve después, una sola vez'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.payroll_periods p WHERE p.laboratory_id=NEW.laboratory_id AND p.id=NEW.period_id AND p.status='abierto')
  THEN RAISE EXCEPTION 'TRANSICION_INVALIDA: solo se pide cancelar un periodo abierto'; END IF;
  RETURN NEW;
 END IF;
 IF ROW(NEW.laboratory_id,NEW.id,NEW.period_id,NEW.reason,NEW.requested_by,NEW.operation_id,NEW.requested_at)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.period_id,OLD.reason,OLD.requested_by,OLD.operation_id,OLD.requested_at)
  OR OLD.status<>'pendiente' OR NEW.status NOT IN ('autorizada','retirada')
 THEN RAISE EXCEPTION 'SOLICITUD_RESUELTA: una solicitud de cancelación no cambia; se autoriza o se retira una sola vez'; END IF;
 IF NEW.status='retirada' AND NEW.resolved_by IS DISTINCT FROM OLD.requested_by
 THEN RAISE EXCEPTION 'RETIRO_NO_PERMITIDO: solo quien pidió la cancelación la retira'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_payroll_cancellation_request() FROM PUBLIC;
CREATE TRIGGER guard_payroll_cancellation_request BEFORE INSERT OR UPDATE OR DELETE ON public.payroll_cancellation_requests
 FOR EACH ROW EXECUTE FUNCTION public.guard_payroll_cancellation_request();

-- Una solicitud autorizada deja cancelado su periodo en la misma operación (se comprueba al confirmar la transacción).
CREATE FUNCTION public.check_payroll_cancellation_authorized() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.payroll_periods p WHERE p.laboratory_id=NEW.laboratory_id AND p.id=NEW.period_id AND p.status='cancelado'
   AND p.cancelled_by=NEW.resolved_by AND p.cancel_operation_id=NEW.resolved_operation_id)
 THEN RAISE EXCEPTION 'SOLICITUD_SIN_CANCELACION: una solicitud autorizada cancela su periodo en la misma operación'; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.check_payroll_cancellation_authorized() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER check_payroll_cancellation_authorized AFTER UPDATE ON public.payroll_cancellation_requests
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.status='autorizada') EXECUTE FUNCTION public.check_payroll_cancellation_authorized();

-- Periodo en pausa mientras su solicitud está pendiente: sin ajustes ni corridas de cálculo, y sin cambio de estado ni de corrida
-- (la revisión sí avanza: la solicitud y su retiro son cambios del periodo).
CREATE FUNCTION public.guard_payroll_cancellation_pending() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF TG_TABLE_NAME='payroll_periods' THEN
  IF (NEW.status IS DISTINCT FROM OLD.status OR NEW.current_run IS DISTINCT FROM OLD.current_run)
   AND EXISTS(SELECT 1 FROM public.payroll_cancellation_requests r WHERE r.laboratory_id=NEW.laboratory_id AND r.period_id=NEW.id AND r.status='pendiente')
  THEN RAISE EXCEPTION 'CANCELACION_PENDIENTE: el periodo tiene una solicitud de cancelación pendiente'; END IF;
 ELSIF EXISTS(SELECT 1 FROM public.payroll_cancellation_requests r WHERE r.laboratory_id=NEW.laboratory_id AND r.period_id=NEW.period_id AND r.status='pendiente')
 THEN RAISE EXCEPTION 'CANCELACION_PENDIENTE: el periodo tiene una solicitud de cancelación pendiente'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_payroll_cancellation_pending() FROM PUBLIC;
CREATE TRIGGER guard_payroll_cancellation_pending BEFORE INSERT ON public.payroll_adjustments FOR EACH ROW EXECUTE FUNCTION public.guard_payroll_cancellation_pending();
CREATE TRIGGER guard_payroll_cancellation_pending BEFORE INSERT ON public.payroll_runs FOR EACH ROW EXECUTE FUNCTION public.guard_payroll_cancellation_pending();
CREATE TRIGGER guard_payroll_cancellation_pending BEFORE UPDATE ON public.payroll_periods FOR EACH ROW EXECUTE FUNCTION public.guard_payroll_cancellation_pending();

-- 3. Avisos dirigidos a una persona ----------------------------------------------------------------------------------------
ALTER TABLE public.notifications ADD COLUMN audience_user_id uuid,
 ALTER COLUMN audience_permission DROP NOT NULL,
 ADD CONSTRAINT notifications_audiencia CHECK((audience_permission IS NULL)<>(audience_user_id IS NULL)),
 ADD FOREIGN KEY(laboratory_id,audience_user_id) REFERENCES public.users(laboratory_id,id);
COMMENT ON COLUMN public.notifications.audience_user_id IS
 'Aviso dirigido a una persona (065, AUD-23): solo ella lo ve. Excluye audience_permission.';
CREATE INDEX notifications_dirigidos ON public.notifications(laboratory_id,audience_user_id,created_at DESC,id DESC) WHERE audience_user_id IS NOT NULL;

-- 4. Comandos (la solicitud la registra cancelarPeriodoNomina, de la 062).
INSERT INTO public.commands(name) VALUES ('autorizarCancelacionNomina'),('retirarCancelacionNomina');

-- 5. Privilegios del runtime (src/privilegios/065_cuatro_ojos_nomina.js): registra la solicitud y la resuelve en sus columnas,
--    limitado por sus guardas. Los avisos dirigidos usan el SELECT e INSERT de tabla de la 019.
GRANT SELECT,INSERT ON public.payroll_cancellation_requests TO innovatech_api;
GRANT UPDATE(status,resolved_by,resolved_at,resolved_operation_id) ON public.payroll_cancellation_requests TO innovatech_api;
