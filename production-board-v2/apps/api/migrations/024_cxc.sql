-- 024: núcleo de cuentas por cobrar. Decisión del usuario (2026-10-02): el cargo de una orden nace al APROBARLA, con
-- el importe congelado en order_admin. Anticipos = pagos sin aplicar; se aplican al nacer el cargo.
-- Pagos manuales solo efectivo o transferencia y solo por usuarios internos con la concesión payments.manual.record
-- (ACC-04, H02.2). Libro solo de alta: nada se borra ni se edita; un reverso es un contramovimiento con motivo.
-- Saldo de un cargo = importe − Σ aplicaciones vigentes − Σ notas de crédito. El estado (corriente/vencido/pagado)
-- se DERIVA de saldo y vencimiento a la fecha del laboratorio; nunca se almacena. Sin reglas fiscales (AGENTS.md:15).

-- Revisión por cuenta (cliente): fichas de concurrencia para pagos y aplicaciones (409 SALDO_CAMBIO).
CREATE TABLE public.customer_account_state (
 laboratory_id uuid NOT NULL, customer_id uuid NOT NULL,
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0), updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,customer_id),
 FOREIGN KEY(laboratory_id,customer_id) REFERENCES public.customers(laboratory_id,id)
);
CREATE FUNCTION public.guard_account_state() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF NEW.customer_id IS DISTINCT FROM OLD.customer_id OR NEW.revision IS DISTINCT FROM OLD.revision+1 THEN RAISE EXCEPTION 'account revision must increase by one'; END IF;
 NEW.updated_at:=clock_timestamp(); RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_account_state() FROM PUBLIC;
CREATE TRIGGER guard_account_state BEFORE UPDATE ON public.customer_account_state FOR EACH ROW EXECUTE FUNCTION public.guard_account_state();

CREATE TABLE public.charges (
 laboratory_id uuid NOT NULL, id uuid NOT NULL,
 charge_number bigint GENERATED ALWAYS AS IDENTITY, folio text NOT NULL,
 customer_id uuid NOT NULL, order_id uuid,
 kind text NOT NULL CHECK(kind IN ('orden','nota_cargo')),
 concept text NOT NULL CHECK(length(btrim(concept)) BETWEEN 1 AND 300),
 amount numeric(14,2) NOT NULL CHECK(amount>0), currency text NOT NULL DEFAULT 'MXN' CHECK(currency='MXN'),
 issued_on date NOT NULL, due_date date NOT NULL CHECK(due_date>=issued_on),
 created_by uuid NOT NULL, operation_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK((kind='orden')=(order_id IS NOT NULL)),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,folio),
 FOREIGN KEY(laboratory_id,customer_id) REFERENCES public.customers(laboratory_id,id),
 FOREIGN KEY(laboratory_id,order_id) REFERENCES public.orders(laboratory_id,id),
 FOREIGN KEY(laboratory_id,created_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
CREATE UNIQUE INDEX charges_one_per_order ON public.charges(laboratory_id,order_id) WHERE kind='orden';
CREATE INDEX charges_customer ON public.charges(laboratory_id,customer_id,due_date);
CREATE FUNCTION public.charge_folio() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN NEW.folio:=CASE NEW.kind WHEN 'orden' THEN 'CAR-' ELSE 'NCA-' END||lpad(NEW.charge_number::text,greatest(5,length(NEW.charge_number::text)),'0'); RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.charge_folio() FROM PUBLIC;
CREATE TRIGGER charge_folio BEFORE INSERT ON public.charges FOR EACH ROW EXECUTE FUNCTION public.charge_folio();
CREATE TRIGGER immutable_charge BEFORE UPDATE OR DELETE ON public.charges FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

-- Notas de crédito sobre un cargo (reducen su saldo). Motivo obligatorio; sin efecto fiscal en este sistema.
CREATE TABLE public.charge_credits (
 laboratory_id uuid NOT NULL, id uuid NOT NULL,
 credit_number bigint GENERATED ALWAYS AS IDENTITY, folio text NOT NULL,
 charge_id uuid NOT NULL, amount numeric(14,2) NOT NULL CHECK(amount>0),
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 500),
 created_by uuid NOT NULL, operation_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,folio),
 FOREIGN KEY(laboratory_id,charge_id) REFERENCES public.charges(laboratory_id,id),
 FOREIGN KEY(laboratory_id,created_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
CREATE FUNCTION public.credit_folio() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN NEW.folio:='NC-'||lpad(NEW.credit_number::text,greatest(5,length(NEW.credit_number::text)),'0'); RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.credit_folio() FROM PUBLIC;
CREATE TRIGGER credit_folio BEFORE INSERT ON public.charge_credits FOR EACH ROW EXECUTE FUNCTION public.credit_folio();
CREATE TRIGGER immutable_charge_credit BEFORE UPDATE OR DELETE ON public.charge_credits FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

CREATE TABLE public.payments (
 laboratory_id uuid NOT NULL, id uuid NOT NULL,
 payment_number bigint GENERATED ALWAYS AS IDENTITY, folio text NOT NULL,
 customer_id uuid NOT NULL, amount numeric(14,2) NOT NULL CHECK(amount>0), currency text NOT NULL DEFAULT 'MXN' CHECK(currency='MXN'),
 method text NOT NULL CHECK(method IN ('efectivo','transferencia')),
 reference text CHECK(reference IS NULL OR length(btrim(reference)) BETWEEN 1 AND 120),
 received_on date NOT NULL, context_id uuid NOT NULL,
 recorded_by uuid NOT NULL, operation_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 reversed_at timestamptz, reversed_by uuid, reversal_reason text, reversal_operation_id uuid,
 CHECK(method<>'transferencia' OR reference IS NOT NULL),
 CHECK((reversed_at IS NULL AND reversed_by IS NULL AND reversal_reason IS NULL AND reversal_operation_id IS NULL)
  OR (reversed_at IS NOT NULL AND reversed_by IS NOT NULL AND length(btrim(reversal_reason)) BETWEEN 1 AND 500 AND reversal_operation_id IS NOT NULL)),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,folio),
 FOREIGN KEY(laboratory_id,customer_id) REFERENCES public.customers(laboratory_id,id),
 FOREIGN KEY(laboratory_id,context_id) REFERENCES public.order_contexts(laboratory_id,id),
 FOREIGN KEY(laboratory_id,recorded_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,reversed_by,reversal_operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
CREATE INDEX payments_customer ON public.payments(laboratory_id,customer_id,received_on);
CREATE FUNCTION public.payment_folio() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN NEW.folio:='PAG-'||lpad(NEW.payment_number::text,greatest(5,length(NEW.payment_number::text)),'0'); RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.payment_folio() FROM PUBLIC;
CREATE TRIGGER payment_folio BEFORE INSERT ON public.payments FOR EACH ROW EXECUTE FUNCTION public.payment_folio();
CREATE FUNCTION public.guard_payment() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' OR OLD.reversed_at IS NOT NULL
  OR ROW(NEW.laboratory_id,NEW.id,NEW.payment_number,NEW.folio,NEW.customer_id,NEW.amount,NEW.currency,NEW.method,NEW.reference,NEW.received_on,NEW.context_id,NEW.recorded_by,NEW.operation_id,NEW.created_at)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.payment_number,OLD.folio,OLD.customer_id,OLD.amount,OLD.currency,OLD.method,OLD.reference,OLD.received_on,OLD.context_id,OLD.recorded_by,OLD.operation_id,OLD.created_at)
 THEN RAISE EXCEPTION 'payments are immutable; one reversal is allowed'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_payment() FROM PUBLIC;
CREATE TRIGGER guard_payment BEFORE UPDATE OR DELETE ON public.payments FOR EACH ROW EXECUTE FUNCTION public.guard_payment();

-- Aplicación de un pago a un cargo. Con signo: el reverso agrega aplicaciones negativas (nunca borra).
CREATE TABLE public.payment_applications (
 laboratory_id uuid NOT NULL, id uuid NOT NULL, payment_id uuid NOT NULL, charge_id uuid NOT NULL,
 amount numeric(14,2) NOT NULL CHECK(amount<>0),
 applied_by uuid NOT NULL, operation_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id),
 FOREIGN KEY(laboratory_id,payment_id) REFERENCES public.payments(laboratory_id,id),
 FOREIGN KEY(laboratory_id,charge_id) REFERENCES public.charges(laboratory_id,id),
 FOREIGN KEY(laboratory_id,applied_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
CREATE INDEX payment_applications_charge ON public.payment_applications(laboratory_id,charge_id);
CREATE INDEX payment_applications_payment ON public.payment_applications(laboratory_id,payment_id);
CREATE TRIGGER immutable_payment_application BEFORE UPDATE OR DELETE ON public.payment_applications FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

-- Invariantes de saldo comprobados en la base al cierre de la transacción: ningún cargo queda con saldo negativo y
-- ningún pago aplica más de su importe ni queda con aplicaciones netas negativas.
CREATE FUNCTION public.check_application_balances() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE applied numeric; credited numeric; charge_amount numeric; pay_amount numeric;
BEGIN
 SELECT c.amount INTO charge_amount FROM public.charges c WHERE c.laboratory_id=NEW.laboratory_id AND c.id=NEW.charge_id;
 SELECT coalesce(sum(a.amount),0) INTO applied FROM public.payment_applications a WHERE a.laboratory_id=NEW.laboratory_id AND a.charge_id=NEW.charge_id;
 SELECT coalesce(sum(x.amount),0) INTO credited FROM public.charge_credits x WHERE x.laboratory_id=NEW.laboratory_id AND x.charge_id=NEW.charge_id;
 IF applied+credited>charge_amount OR applied<0 THEN RAISE EXCEPTION 'SALDO_INVALIDO: aplicación excede el saldo del cargo'; END IF;
 SELECT p.amount INTO pay_amount FROM public.payments p WHERE p.laboratory_id=NEW.laboratory_id AND p.id=NEW.payment_id;
 SELECT coalesce(sum(a.amount),0) INTO applied FROM public.payment_applications a WHERE a.laboratory_id=NEW.laboratory_id AND a.payment_id=NEW.payment_id;
 IF applied>pay_amount OR applied<0 THEN RAISE EXCEPTION 'SALDO_INVALIDO: aplicación excede el importe del pago'; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.check_application_balances() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER check_application_balances AFTER INSERT ON public.payment_applications DEFERRABLE INITIALLY DEFERRED
 FOR EACH ROW EXECUTE FUNCTION public.check_application_balances();
CREATE FUNCTION public.check_credit_balance() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE applied numeric; credited numeric; charge_amount numeric;
BEGIN
 SELECT c.amount INTO charge_amount FROM public.charges c WHERE c.laboratory_id=NEW.laboratory_id AND c.id=NEW.charge_id;
 SELECT coalesce(sum(a.amount),0) INTO applied FROM public.payment_applications a WHERE a.laboratory_id=NEW.laboratory_id AND a.charge_id=NEW.charge_id;
 SELECT coalesce(sum(x.amount),0) INTO credited FROM public.charge_credits x WHERE x.laboratory_id=NEW.laboratory_id AND x.charge_id=NEW.charge_id;
 IF applied+credited>charge_amount THEN RAISE EXCEPTION 'SALDO_INVALIDO: la nota de crédito excede el saldo del cargo'; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.check_credit_balance() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER check_credit_balance AFTER INSERT ON public.charge_credits DEFERRABLE INITIALLY DEFERRED
 FOR EACH ROW EXECUTE FUNCTION public.check_credit_balance();

INSERT INTO public.commands(name) VALUES ('registrarPago'),('aplicarPago'),('reversarPago'),('registrarNotaCredito'),('registrarNotaCargo');

GRANT SELECT,INSERT ON public.customer_account_state,public.charges,public.charge_credits,public.payments,public.payment_applications TO innovatech_api;
GRANT UPDATE(revision) ON public.customer_account_state TO innovatech_api;
GRANT UPDATE(reversed_at,reversed_by,reversal_reason,reversal_operation_id) ON public.payments TO innovatech_api;
