-- 034: Finanzas fase 2 · cuentas por pagar (CxP) a proveedores sobre las COMPRAS de Inventarios (026). Reglas:
--  · No se duplican datos de Inventarios: la factura referencia al proveedor (inventory_suppliers), a la orden de compra
--    (inventory_purchase_orders) y, si las ampara, a sus recepciones (inventory_purchase_receipts) con FK compuestas.
--    El valor recibido se lee de las líneas de recepción (cantidad × costo unitario de la OC); nunca se copia.
--  · La factura es el documento del proveedor CAPTURADO tal cual: folio del proveedor, fecha e importe total. Sin cálculo
--    fiscal (ni IVA, ni CFDI, ni timbrado, ni RFC). La diferencia contra el valor recibido es solo informativa
--    (conciliación de tres vías como aviso): puede incluir impuestos que este sistema no calcula.
--  · Vencimiento = fecha de la factura + días de crédito del proveedor (configuración versionada finanzas.cxp; si el
--    proveedor no tiene días propios, el valor por defecto del ámbito). Sin configuración: 409 CONFIGURACION_PENDIENTE.
--  · Libro solo de alta, como en 024: la factura se ANULA una vez (con motivo y sin pagos aplicados); el pago se REVERSA
--    una vez (con motivo) con aplicaciones negativas que restituyen el saldo de cada factura. Nada se edita ni se borra.
--  · Saldo de una factura = importe − Σ aplicaciones (con signo); estado (abierta, vencida, pagada, anulada) DERIVADO a la
--    fecha del laboratorio. Concurrencia por proveedor: supplier_account_state (409 SALDO_CAMBIO).

-- 1. Ficha de concurrencia por proveedor.
CREATE TABLE public.supplier_account_state (
 laboratory_id uuid NOT NULL, supplier_id uuid NOT NULL,
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0), updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,supplier_id),
 FOREIGN KEY(laboratory_id,supplier_id) REFERENCES public.inventory_suppliers(laboratory_id,id)
);
CREATE FUNCTION public.guard_supplier_account_state() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' OR NEW.laboratory_id IS DISTINCT FROM OLD.laboratory_id OR NEW.supplier_id IS DISTINCT FROM OLD.supplier_id
  OR NEW.revision IS DISTINCT FROM OLD.revision+1 THEN RAISE EXCEPTION 'supplier account revision must increase by one'; END IF;
 NEW.updated_at:=clock_timestamp(); RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_supplier_account_state() FROM PUBLIC;
CREATE TRIGGER guard_supplier_account_state BEFORE UPDATE OR DELETE ON public.supplier_account_state FOR EACH ROW EXECUTE FUNCTION public.guard_supplier_account_state();

-- 2. Factura de proveedor (folio interno FP-). Siempre contra una orden de compra del MISMO proveedor.
CREATE TABLE public.supplier_invoices (
 laboratory_id uuid NOT NULL, id uuid NOT NULL,
 invoice_number bigint GENERATED ALWAYS AS IDENTITY, folio text NOT NULL,
 supplier_id uuid NOT NULL, purchase_order_id uuid NOT NULL,
 supplier_folio text NOT NULL CHECK(length(btrim(supplier_folio)) BETWEEN 1 AND 60),
 invoice_date date NOT NULL, credit_days integer NOT NULL CHECK(credit_days BETWEEN 0 AND 365),
 due_date date NOT NULL, CHECK(due_date=invoice_date+credit_days),
 amount numeric(14,2) NOT NULL CHECK(amount>0), currency text NOT NULL DEFAULT 'MXN' CHECK(currency='MXN'),
 notes text CHECK(notes IS NULL OR length(btrim(notes)) BETWEEN 1 AND 1000),
 created_by uuid NOT NULL, operation_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 cancelled_at timestamptz, cancelled_by uuid, cancel_reason text, cancel_operation_id uuid,
 CHECK((cancelled_at IS NULL AND cancelled_by IS NULL AND cancel_reason IS NULL AND cancel_operation_id IS NULL)
  OR (cancelled_at IS NOT NULL AND cancelled_by IS NOT NULL AND length(btrim(cancel_reason)) BETWEEN 1 AND 500 AND cancel_operation_id IS NOT NULL)),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,folio), UNIQUE(laboratory_id,id,purchase_order_id),
 FOREIGN KEY(laboratory_id,supplier_id) REFERENCES public.inventory_suppliers(laboratory_id,id),
 FOREIGN KEY(laboratory_id,purchase_order_id) REFERENCES public.inventory_purchase_orders(laboratory_id,id),
 FOREIGN KEY(laboratory_id,created_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,cancelled_by,cancel_operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
-- El mismo documento del proveedor no se captura dos veces (salvo que la captura anterior se haya anulado).
CREATE UNIQUE INDEX supplier_invoices_supplier_folio ON public.supplier_invoices(laboratory_id,supplier_id,upper(btrim(supplier_folio))) WHERE cancelled_at IS NULL;
CREATE INDEX supplier_invoices_supplier ON public.supplier_invoices(laboratory_id,supplier_id,due_date);
CREATE INDEX supplier_invoices_order ON public.supplier_invoices(laboratory_id,purchase_order_id);
CREATE FUNCTION public.supplier_invoice_insert() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.inventory_purchase_orders o WHERE o.laboratory_id=NEW.laboratory_id AND o.id=NEW.purchase_order_id
   AND o.supplier_id=NEW.supplier_id AND o.status IN ('enviada','parcial','recibida','cerrada'))
 THEN RAISE EXCEPTION 'OC_NO_FACTURABLE: la orden de compra no es del proveedor o no se ha enviado'; END IF;
 NEW.folio:='FP-'||lpad(NEW.invoice_number::text,greatest(5,length(NEW.invoice_number::text)),'0');
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.supplier_invoice_insert() FROM PUBLIC;
CREATE TRIGGER supplier_invoice_insert BEFORE INSERT ON public.supplier_invoices FOR EACH ROW EXECUTE FUNCTION public.supplier_invoice_insert();
-- Inmutable salvo una anulación, y solo sin pagos aplicados (saldo neto aplicado = 0).
CREATE FUNCTION public.guard_supplier_invoice() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' OR OLD.cancelled_at IS NOT NULL OR NEW.cancelled_at IS NULL
  OR ROW(NEW.laboratory_id,NEW.id,NEW.invoice_number,NEW.folio,NEW.supplier_id,NEW.purchase_order_id,NEW.supplier_folio,NEW.invoice_date,NEW.credit_days,
     NEW.due_date,NEW.amount,NEW.currency,NEW.notes,NEW.created_by,NEW.operation_id,NEW.created_at)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.invoice_number,OLD.folio,OLD.supplier_id,OLD.purchase_order_id,OLD.supplier_folio,OLD.invoice_date,OLD.credit_days,
     OLD.due_date,OLD.amount,OLD.currency,OLD.notes,OLD.created_by,OLD.operation_id,OLD.created_at)
 THEN RAISE EXCEPTION 'supplier invoices are immutable; one cancellation is allowed'; END IF;
 IF EXISTS(SELECT 1 FROM public.supplier_payment_applications a WHERE a.laboratory_id=NEW.laboratory_id AND a.invoice_id=NEW.id HAVING sum(a.amount)<>0)
 THEN RAISE EXCEPTION 'FACTURA_CON_PAGOS: la factura tiene pagos aplicados; reverse o reaplique los pagos antes de anularla'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_supplier_invoice() FROM PUBLIC;
CREATE TRIGGER guard_supplier_invoice BEFORE UPDATE OR DELETE ON public.supplier_invoices FOR EACH ROW EXECUTE FUNCTION public.guard_supplier_invoice();

-- 3. Recepciones que ampara la factura (todas de su orden de compra: FK compuesta con la OC).
CREATE TABLE public.supplier_invoice_receipts (
 laboratory_id uuid NOT NULL, invoice_id uuid NOT NULL, purchase_order_id uuid NOT NULL, receipt_id uuid NOT NULL,
 PRIMARY KEY(laboratory_id,invoice_id,receipt_id),
 FOREIGN KEY(laboratory_id,invoice_id,purchase_order_id) REFERENCES public.supplier_invoices(laboratory_id,id,purchase_order_id),
 FOREIGN KEY(laboratory_id,receipt_id,purchase_order_id) REFERENCES public.inventory_purchase_receipts(laboratory_id,id,purchase_order_id)
);
CREATE INDEX supplier_invoice_receipts_receipt ON public.supplier_invoice_receipts(laboratory_id,receipt_id);
CREATE TRIGGER immutable_supplier_invoice_receipt BEFORE UPDATE OR DELETE ON public.supplier_invoice_receipts FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
-- Una recepción se ampara en UNA sola factura vigente (la anulada la libera). Comprobado al cierre de la transacción.
CREATE FUNCTION public.check_supplier_invoice_receipt() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF (SELECT count(*) FROM public.supplier_invoice_receipts s JOIN public.supplier_invoices i ON (i.laboratory_id,i.id)=(s.laboratory_id,s.invoice_id)
     WHERE s.laboratory_id=NEW.laboratory_id AND s.receipt_id=NEW.receipt_id AND i.cancelled_at IS NULL)>1
 THEN RAISE EXCEPTION 'RECEPCION_YA_FACTURADA: la recepción ya está amparada por otra factura vigente'; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.check_supplier_invoice_receipt() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER check_supplier_invoice_receipt AFTER INSERT ON public.supplier_invoice_receipts DEFERRABLE INITIALLY DEFERRED
 FOR EACH ROW EXECUTE FUNCTION public.check_supplier_invoice_receipt();

-- 4. Pago a proveedor (folio interno PP-). Transferencia exige referencia. Un reverso por pago, con motivo.
CREATE TABLE public.supplier_payments (
 laboratory_id uuid NOT NULL, id uuid NOT NULL,
 payment_number bigint GENERATED ALWAYS AS IDENTITY, folio text NOT NULL,
 supplier_id uuid NOT NULL, amount numeric(14,2) NOT NULL CHECK(amount>0), currency text NOT NULL DEFAULT 'MXN' CHECK(currency='MXN'),
 method text NOT NULL CHECK(method IN ('transferencia','efectivo')),
 reference text CHECK(reference IS NULL OR length(btrim(reference)) BETWEEN 1 AND 120),
 paid_on date NOT NULL,
 notes text CHECK(notes IS NULL OR length(btrim(notes)) BETWEEN 1 AND 1000),
 recorded_by uuid NOT NULL, operation_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 reversed_at timestamptz, reversed_by uuid, reversal_reason text, reversal_operation_id uuid,
 CHECK(method<>'transferencia' OR reference IS NOT NULL),
 CHECK((reversed_at IS NULL AND reversed_by IS NULL AND reversal_reason IS NULL AND reversal_operation_id IS NULL)
  OR (reversed_at IS NOT NULL AND reversed_by IS NOT NULL AND length(btrim(reversal_reason)) BETWEEN 1 AND 500 AND reversal_operation_id IS NOT NULL)),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,folio),
 FOREIGN KEY(laboratory_id,supplier_id) REFERENCES public.inventory_suppliers(laboratory_id,id),
 FOREIGN KEY(laboratory_id,recorded_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,reversed_by,reversal_operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
CREATE INDEX supplier_payments_supplier ON public.supplier_payments(laboratory_id,supplier_id,paid_on);
CREATE FUNCTION public.supplier_payment_folio() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN NEW.folio:='PP-'||lpad(NEW.payment_number::text,greatest(5,length(NEW.payment_number::text)),'0'); RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.supplier_payment_folio() FROM PUBLIC;
CREATE TRIGGER supplier_payment_folio BEFORE INSERT ON public.supplier_payments FOR EACH ROW EXECUTE FUNCTION public.supplier_payment_folio();
CREATE FUNCTION public.guard_supplier_payment() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' OR OLD.reversed_at IS NOT NULL OR NEW.reversed_at IS NULL
  OR ROW(NEW.laboratory_id,NEW.id,NEW.payment_number,NEW.folio,NEW.supplier_id,NEW.amount,NEW.currency,NEW.method,NEW.reference,NEW.paid_on,NEW.notes,
     NEW.recorded_by,NEW.operation_id,NEW.created_at)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.payment_number,OLD.folio,OLD.supplier_id,OLD.amount,OLD.currency,OLD.method,OLD.reference,OLD.paid_on,OLD.notes,
     OLD.recorded_by,OLD.operation_id,OLD.created_at)
 THEN RAISE EXCEPTION 'supplier payments are immutable; one reversal is allowed'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_supplier_payment() FROM PUBLIC;
CREATE TRIGGER guard_supplier_payment BEFORE UPDATE OR DELETE ON public.supplier_payments FOR EACH ROW EXECUTE FUNCTION public.guard_supplier_payment();

-- 5. Aplicación de un pago a una factura (con signo; el reverso agrega negativas).
CREATE TABLE public.supplier_payment_applications (
 laboratory_id uuid NOT NULL, id uuid NOT NULL, payment_id uuid NOT NULL, invoice_id uuid NOT NULL,
 amount numeric(14,2) NOT NULL CHECK(amount<>0),
 applied_by uuid NOT NULL, operation_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id),
 FOREIGN KEY(laboratory_id,payment_id) REFERENCES public.supplier_payments(laboratory_id,id),
 FOREIGN KEY(laboratory_id,invoice_id) REFERENCES public.supplier_invoices(laboratory_id,id),
 FOREIGN KEY(laboratory_id,applied_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
CREATE INDEX supplier_payment_applications_invoice ON public.supplier_payment_applications(laboratory_id,invoice_id);
CREATE INDEX supplier_payment_applications_payment ON public.supplier_payment_applications(laboratory_id,payment_id);
CREATE TRIGGER immutable_supplier_payment_application BEFORE UPDATE OR DELETE ON public.supplier_payment_applications FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

-- Invariantes comprobados al cierre de la transacción (los comandos los adelantan con SET CONSTRAINTS ... IMMEDIATE):
-- mismo proveedor; ninguna factura con saldo negativo ni aplicaciones a una factura anulada; ningún pago aplica más de su
-- importe ni queda con aplicaciones netas negativas.
CREATE FUNCTION public.check_supplier_application() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE inv record; pay record; applied numeric;
BEGIN
 SELECT i.amount,i.supplier_id,i.cancelled_at INTO inv FROM public.supplier_invoices i WHERE i.laboratory_id=NEW.laboratory_id AND i.id=NEW.invoice_id;
 SELECT p.amount,p.supplier_id INTO pay FROM public.supplier_payments p WHERE p.laboratory_id=NEW.laboratory_id AND p.id=NEW.payment_id;
 IF inv.supplier_id IS DISTINCT FROM pay.supplier_id THEN RAISE EXCEPTION 'SALDO_INVALIDO: el pago y la factura son de proveedores distintos'; END IF;
 SELECT coalesce(sum(a.amount),0) INTO applied FROM public.supplier_payment_applications a WHERE a.laboratory_id=NEW.laboratory_id AND a.invoice_id=NEW.invoice_id;
 IF applied>inv.amount OR applied<0 THEN RAISE EXCEPTION 'SALDO_INVALIDO: la aplicación excede el saldo de la factura'; END IF;
 IF inv.cancelled_at IS NOT NULL AND applied<>0 THEN RAISE EXCEPTION 'SALDO_INVALIDO: la factura está anulada'; END IF;
 SELECT coalesce(sum(a.amount),0) INTO applied FROM public.supplier_payment_applications a WHERE a.laboratory_id=NEW.laboratory_id AND a.payment_id=NEW.payment_id;
 IF applied>pay.amount OR applied<0 THEN RAISE EXCEPTION 'SALDO_INVALIDO: la aplicación excede el importe del pago'; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.check_supplier_application() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER check_supplier_application AFTER INSERT ON public.supplier_payment_applications DEFERRABLE INITIALLY DEFERRED
 FOR EACH ROW EXECUTE FUNCTION public.check_supplier_application();

-- 6. Comandos de la base (operations.command tiene FK a commands).
INSERT INTO public.commands(name) VALUES ('registrarFacturaProveedor'),('anularFacturaProveedor'),('registrarPagoProveedor'),
 ('aplicarPagoProveedor'),('reversarPagoProveedor');

-- 7. Privilegios del runtime (src/privilegios/034_finanzas_cxp.js).
GRANT SELECT,INSERT ON public.supplier_account_state,public.supplier_invoices,public.supplier_invoice_receipts,public.supplier_payments,
 public.supplier_payment_applications TO innovatech_api;
GRANT UPDATE(revision) ON public.supplier_account_state TO innovatech_api;
GRANT UPDATE(cancelled_at,cancelled_by,cancel_reason,cancel_operation_id) ON public.supplier_invoices TO innovatech_api;
GRANT UPDATE(reversed_at,reversed_by,reversal_reason,reversal_operation_id) ON public.supplier_payments TO innovatech_api;
