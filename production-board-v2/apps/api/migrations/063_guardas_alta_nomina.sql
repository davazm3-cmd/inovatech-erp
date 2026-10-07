-- 063 · Nómina: un pago nace vigente y un periodo nace abierto (revisión independiente de la etapa 3, hallazgo R31; decisión
-- AUD-08 de David del 2026-10-06, docs/ERP-DECISIONES-PENDIENTES.md §4.13).
-- 062 agregó el reverso de un pago (reversed_*) y la cancelación de un periodo (cancelled_*) con guardas solo en UPDATE y DELETE
-- (guard_payroll_payment, guard_payroll_period). El runtime conserva el INSERT de tabla de 025 sobre payroll_payments y
-- payroll_periods, que alcanza esas columnas: un error del código podía registrar un reverso sin pago original ni cuatro ojos
-- (y, con una fecha futura, devolver un periodo pagado a aprobado sin reverso real) o un periodo que nace cancelado. Desde 063 la
-- base solo admite el alta que hacen los comandos:
--  · un pago nace vigente, sin ningún dato de reverso: el reverso es un UPDATE posterior, único, limitado por guard_payroll_payment;
--  · un periodo nace abierto y sin cancelación: cancelar es un UPDATE desde «abierto», limitado por guard_payroll_period.
-- Valen para cualquier rol, como las demás guardas de nómina (los comandos y la semilla ya registran así).

CREATE FUNCTION public.guard_payroll_payment_insert() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF NEW.reversed_at IS NOT NULL OR NEW.reversed_by IS NOT NULL OR NEW.reversal_reason IS NOT NULL OR NEW.reversal_operation_id IS NOT NULL
 THEN RAISE EXCEPTION 'PAGO_NACE_VIGENTE: un pago se registra vigente; su reverso se registra después, una sola vez'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_payroll_payment_insert() FROM PUBLIC;
CREATE TRIGGER guard_payroll_payment_insert BEFORE INSERT ON public.payroll_payments FOR EACH ROW EXECUTE FUNCTION public.guard_payroll_payment_insert();

CREATE FUNCTION public.guard_payroll_period_insert() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF NEW.status IS DISTINCT FROM 'abierto' OR NEW.cancelled_at IS NOT NULL OR NEW.cancelled_by IS NOT NULL OR NEW.cancel_reason IS NOT NULL
   OR NEW.cancel_operation_id IS NOT NULL
 THEN RAISE EXCEPTION 'PERIODO_NACE_ABIERTO: un periodo se registra abierto y sin cancelación; se cancela después, con motivo'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_payroll_period_insert() FROM PUBLIC;
CREATE TRIGGER guard_payroll_period_insert BEFORE INSERT ON public.payroll_periods FOR EACH ROW EXECUTE FUNCTION public.guard_payroll_period_insert();
