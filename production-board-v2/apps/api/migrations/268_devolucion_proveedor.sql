-- 268 · Devolución de material al proveedor y nota de crédito de cuentas por pagar (D16; David, 2026-12-10).
-- «Almacén registra qué lote y cuánto regresa de una orden de compra; sale del inventario y el sistema genera la nota de crédito
-- (cantidad × precio de la OC) que baja el saldo por pagar de la factura de esa OC. No hay nota por monto sin material.»
-- Libros de solo agregar, sin datos ni valores de fábrica (ronda 1, David 2026-12-11: anulación de la devolución y nota como saldo a favor):
--   · inventory_supplier_returns: qué lote y cuánto regresa, con el costo unitario de la línea de la OC, el motivo y su movimiento de salida.
--   · supplier_credit_notes: una nota por devolución (registro interno de cuentas por pagar; NO es un CFDI) con su importe.
--   · supplier_credit_note_applications: a qué factura de esa OC se aplica (parte de) una nota. Lo no aplicado queda «por aplicar» y se
--     aplica solo al registrarse la factura. El estado de la nota se deriva; una factura anulada libera lo que se le aplicó. Las
--     aplicaciones llevan signo (como las de los pagos): anular la devolución o una factura las contrarresta con aplicaciones negativas.
--   · inventory_supplier_return_voids: la anulación de una devolución completa (otra persona de Cuentas por pagar, con motivo).
--   · supplier_credit_note_refunds: la nota que quedó como saldo a favor y el proveedor devolvió en dinero («reembolsada»).
-- El saldo de la factura pasa a ser importe − pagos aplicados − notas aplicadas.

-- 1. Devolución de material.
CREATE TABLE public.inventory_supplier_returns (
 laboratory_id uuid NOT NULL, id uuid NOT NULL, number bigint GENERATED ALWAYS AS IDENTITY,
 purchase_order_id uuid NOT NULL, po_line integer NOT NULL, supplier_id uuid NOT NULL,
 sku_id uuid NOT NULL, lot_id uuid NOT NULL, warehouse_id uuid NOT NULL, unit text NOT NULL,
 quantity numeric(14,4) NOT NULL CHECK(quantity>0),
 unit_cost numeric(14,4) NOT NULL CHECK(unit_cost>=0),
 amount numeric(14,2) NOT NULL CHECK(amount>0 AND amount=round(quantity*unit_cost,2)),
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 500),
 note text CHECK(note IS NULL OR length(btrim(note)) BETWEEN 1 AND 1000),
 movement_id uuid NOT NULL,
 created_by uuid NOT NULL, operation_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,number), UNIQUE(laboratory_id,movement_id),
 UNIQUE(laboratory_id,id,purchase_order_id,supplier_id,amount),
 FOREIGN KEY(laboratory_id,purchase_order_id,po_line) REFERENCES public.inventory_purchase_order_lines(laboratory_id,purchase_order_id,line),
 FOREIGN KEY(laboratory_id,supplier_id) REFERENCES public.inventory_suppliers(laboratory_id,id),
 FOREIGN KEY(laboratory_id,lot_id,sku_id) REFERENCES public.stock_lots(laboratory_id,id,sku_id),
 FOREIGN KEY(laboratory_id,warehouse_id) REFERENCES public.warehouses(laboratory_id,id),
 FOREIGN KEY(laboratory_id,movement_id) REFERENCES public.stock_movements(laboratory_id,id),
 FOREIGN KEY(laboratory_id,created_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
CREATE INDEX inventory_supplier_returns_order ON public.inventory_supplier_returns(laboratory_id,purchase_order_id,po_line,lot_id);
CREATE TRIGGER immutable_inventory_supplier_return BEFORE UPDATE OR DELETE ON public.inventory_supplier_returns
 FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

-- 2. Nota de crédito del proveedor (folio interno NC-), una por devolución.
CREATE TABLE public.supplier_credit_notes (
 laboratory_id uuid NOT NULL, id uuid NOT NULL, note_number bigint GENERATED ALWAYS AS IDENTITY, folio text NOT NULL,
 supplier_id uuid NOT NULL, purchase_order_id uuid NOT NULL, return_id uuid NOT NULL,
 amount numeric(14,2) NOT NULL CHECK(amount>0), currency text NOT NULL DEFAULT 'MXN' CHECK(currency='MXN'),
 created_by uuid NOT NULL, operation_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,folio), UNIQUE(laboratory_id,return_id), UNIQUE(laboratory_id,id,purchase_order_id),
 -- La base impone «nota = importe de la devolución»: el importe viaja en la llave.
 FOREIGN KEY(laboratory_id,return_id,purchase_order_id,supplier_id,amount) REFERENCES public.inventory_supplier_returns(laboratory_id,id,purchase_order_id,supplier_id,amount),
 FOREIGN KEY(laboratory_id,created_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
CREATE INDEX supplier_credit_notes_supplier ON public.supplier_credit_notes(laboratory_id,supplier_id);
CREATE INDEX supplier_credit_notes_order ON public.supplier_credit_notes(laboratory_id,purchase_order_id);
CREATE FUNCTION public.supplier_credit_note_folio() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN NEW.folio:='NC-'||lpad(NEW.note_number::text,greatest(5,length(NEW.note_number::text)),'0'); RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.supplier_credit_note_folio() FROM PUBLIC;
CREATE TRIGGER supplier_credit_note_folio BEFORE INSERT ON public.supplier_credit_notes FOR EACH ROW EXECUTE FUNCTION public.supplier_credit_note_folio();
CREATE TRIGGER immutable_supplier_credit_note BEFORE UPDATE OR DELETE ON public.supplier_credit_notes FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

-- 3. Aplicación de una nota a una factura de la MISMA orden de compra, con signo (la negativa contrarresta una anterior; lo aplicado a una
--    factura anulada no cuenta).
CREATE TABLE public.supplier_credit_note_applications (
 laboratory_id uuid NOT NULL, id uuid NOT NULL, note_id uuid NOT NULL, invoice_id uuid NOT NULL, purchase_order_id uuid NOT NULL,
 amount numeric(14,2) NOT NULL CHECK(amount<>0),
 applied_by uuid NOT NULL, operation_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id),
 FOREIGN KEY(laboratory_id,note_id,purchase_order_id) REFERENCES public.supplier_credit_notes(laboratory_id,id,purchase_order_id),
 FOREIGN KEY(laboratory_id,invoice_id,purchase_order_id) REFERENCES public.supplier_invoices(laboratory_id,id,purchase_order_id),
 FOREIGN KEY(laboratory_id,applied_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
CREATE INDEX supplier_credit_note_applications_invoice ON public.supplier_credit_note_applications(laboratory_id,invoice_id);
CREATE INDEX supplier_credit_note_applications_note ON public.supplier_credit_note_applications(laboratory_id,note_id);
CREATE TRIGGER immutable_supplier_credit_note_application BEFORE UPDATE OR DELETE ON public.supplier_credit_note_applications
 FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

-- Invariantes al cierre de la transacción: una factura vigente nunca recibe entre pagos y notas más que su importe ni notas netas negativas;
-- una nota nunca suma entre lo aplicado (a facturas vigentes) y lo reembolsado más que su importe; una aplicación positiva no va a una
-- factura anulada ni a una nota anulada. El estado de la nota se deriva de esos importes: no hay candado «reembolsada».
CREATE FUNCTION public.check_supplier_credit_note_application() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE inv record; pagos numeric; notas numeric; nota record; aplicado numeric; reembolsado numeric;
BEGIN
 -- M-1 (ronda 3): los invariantes de la nota no dependen solo del bloqueo del proveedor; todo lo que toca una nota de una OC se serializa por la OC.
 PERFORM pg_advisory_xact_lock(hashtextextended('devprov:'||NEW.laboratory_id::text||':'||NEW.purchase_order_id::text,0));
 SELECT i.amount,i.supplier_id,i.cancelled_at INTO inv FROM public.supplier_invoices i WHERE i.laboratory_id=NEW.laboratory_id AND i.id=NEW.invoice_id;
 SELECT n.amount,n.supplier_id,n.return_id INTO nota FROM public.supplier_credit_notes n WHERE n.laboratory_id=NEW.laboratory_id AND n.id=NEW.note_id;
 IF inv.supplier_id IS DISTINCT FROM nota.supplier_id THEN RAISE EXCEPTION 'SALDO_INVALIDO: la nota y la factura son de proveedores distintos'; END IF;
 IF NEW.amount>0 THEN
  IF inv.cancelled_at IS NOT NULL THEN RAISE EXCEPTION 'SALDO_INVALIDO: la nota no se aplica a una factura anulada'; END IF;
  IF EXISTS (SELECT 1 FROM public.inventory_supplier_return_voids v WHERE v.laboratory_id=NEW.laboratory_id AND v.return_id=nota.return_id)
   THEN RAISE EXCEPTION 'SALDO_INVALIDO: la nota está anulada'; END IF;
 END IF;
 IF inv.cancelled_at IS NULL THEN
  SELECT coalesce(sum(a.amount),0) INTO pagos FROM public.supplier_payment_applications a WHERE a.laboratory_id=NEW.laboratory_id AND a.invoice_id=NEW.invoice_id;
  SELECT coalesce(sum(a.amount),0) INTO notas FROM public.supplier_credit_note_applications a WHERE a.laboratory_id=NEW.laboratory_id AND a.invoice_id=NEW.invoice_id;
  IF pagos+notas>inv.amount OR notas<0 THEN RAISE EXCEPTION 'SALDO_INVALIDO: la nota excede el saldo de la factura'; END IF;
 END IF;
 SELECT coalesce(sum(a.amount),0) INTO aplicado FROM public.supplier_credit_note_applications a
  JOIN public.supplier_invoices i ON (i.laboratory_id,i.id)=(a.laboratory_id,a.invoice_id)
  WHERE a.laboratory_id=NEW.laboratory_id AND a.note_id=NEW.note_id AND i.cancelled_at IS NULL;
 SELECT coalesce(sum(r.amount),0) INTO reembolsado FROM public.supplier_credit_note_refunds r WHERE r.laboratory_id=NEW.laboratory_id AND r.note_id=NEW.note_id;
 IF aplicado<0 OR aplicado+reembolsado>nota.amount THEN RAISE EXCEPTION 'SALDO_INVALIDO: la nota se aplicó por más de su importe'; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.check_supplier_credit_note_application() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER check_supplier_credit_note_application AFTER INSERT ON public.supplier_credit_note_applications DEFERRABLE INITIALLY DEFERRED
 FOR EACH ROW EXECUTE FUNCTION public.check_supplier_credit_note_application();

-- La validación de las aplicaciones de pago (034) cuenta también las notas aplicadas: pagos + notas ≤ importe de la factura. La regla
-- «anulada sin pagos» sigue siendo solo sobre pagos (una nota aplicada a una factura anulada queda libre).
CREATE OR REPLACE FUNCTION public.check_supplier_application() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE inv record; pay record; applied numeric; notas numeric;
BEGIN
 SELECT i.amount,i.supplier_id,i.cancelled_at INTO inv FROM public.supplier_invoices i WHERE i.laboratory_id=NEW.laboratory_id AND i.id=NEW.invoice_id;
 SELECT p.amount,p.supplier_id INTO pay FROM public.supplier_payments p WHERE p.laboratory_id=NEW.laboratory_id AND p.id=NEW.payment_id;
 IF inv.supplier_id IS DISTINCT FROM pay.supplier_id THEN RAISE EXCEPTION 'SALDO_INVALIDO: el pago y la factura son de proveedores distintos'; END IF;
 SELECT coalesce(sum(a.amount),0) INTO applied FROM public.supplier_payment_applications a WHERE a.laboratory_id=NEW.laboratory_id AND a.invoice_id=NEW.invoice_id;
 SELECT coalesce(sum(a.amount),0) INTO notas FROM public.supplier_credit_note_applications a WHERE a.laboratory_id=NEW.laboratory_id AND a.invoice_id=NEW.invoice_id;
 IF inv.cancelled_at IS NOT NULL THEN notas:=0; END IF;
 IF applied+notas>inv.amount OR applied<0 THEN RAISE EXCEPTION 'SALDO_INVALIDO: la aplicación excede el saldo de la factura'; END IF;
 IF inv.cancelled_at IS NOT NULL AND applied<>0 THEN RAISE EXCEPTION 'SALDO_INVALIDO: la factura está anulada'; END IF;
 SELECT coalesce(sum(a.amount),0) INTO applied FROM public.supplier_payment_applications a WHERE a.laboratory_id=NEW.laboratory_id AND a.payment_id=NEW.payment_id;
 IF applied>pay.amount OR applied<0 THEN RAISE EXCEPTION 'SALDO_INVALIDO: la aplicación excede el importe del pago'; END IF;
 RETURN NULL;
END $$;

-- El excedente sin autorizar de la tercera vía cuenta lo aplicado en pagos y en notas (netas) a la factura (redefine la de 078).
CREATE OR REPLACE FUNCTION public.check_supplier_application_excess() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE i record; cubierto numeric; aplicado numeric; notas numeric;
BEGIN
 SELECT folio,amount,excess INTO i FROM public.supplier_invoices WHERE laboratory_id=NEW.laboratory_id AND id=NEW.invoice_id;
 SELECT coalesce(max(z.authorized_excess),0) INTO cubierto FROM public.supplier_invoice_excess_authorizations z
  WHERE z.laboratory_id=NEW.laboratory_id AND z.invoice_id=NEW.invoice_id;
 IF coalesce(i.excess,0)<=cubierto THEN RETURN NULL; END IF;
 SELECT coalesce(sum(a.amount),0) INTO aplicado FROM public.supplier_payment_applications a WHERE a.laboratory_id=NEW.laboratory_id AND a.invoice_id=NEW.invoice_id;
 SELECT coalesce(sum(a.amount),0) INTO notas FROM public.supplier_credit_note_applications a WHERE a.laboratory_id=NEW.laboratory_id AND a.invoice_id=NEW.invoice_id;
 IF aplicado+notas>i.amount-(i.excess-cubierto) THEN
  RAISE EXCEPTION 'EXCEDENTE_SIN_AUTORIZACION: la factura % excede lo recibido o la OC en % sin autorizar; ese importe no se paga sin autorización', i.folio, i.excess-cubierto;
 END IF;
 RETURN NULL;
END $$;

-- 3b. Anulación de una devolución completa (David, 2026-12-11): la hace una persona con finanzas.cxp DISTINTA de quien la registró, con
-- motivo; el material regresa al lote y almacén de origen (movimiento inverso) y la nota se cancela quitando sus aplicaciones. Un
-- registro nuevo, sin UPDATE.
CREATE TABLE public.inventory_supplier_return_voids (
 laboratory_id uuid NOT NULL, id uuid NOT NULL, return_id uuid NOT NULL,
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 500),
 movement_id uuid NOT NULL, voided_by uuid NOT NULL, operation_id uuid NOT NULL, voided_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id), UNIQUE(laboratory_id,return_id), UNIQUE(laboratory_id,movement_id),
 FOREIGN KEY(laboratory_id,return_id) REFERENCES public.inventory_supplier_returns(laboratory_id,id),
 FOREIGN KEY(laboratory_id,movement_id) REFERENCES public.stock_movements(laboratory_id,id),
 FOREIGN KEY(laboratory_id,voided_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
CREATE TRIGGER immutable_inventory_supplier_return_void BEFORE UPDATE OR DELETE ON public.inventory_supplier_return_voids
 FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE FUNCTION public.check_supplier_return_void() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE r record;
BEGIN
 SELECT created_by,purchase_order_id INTO r FROM public.inventory_supplier_returns WHERE laboratory_id=NEW.laboratory_id AND id=NEW.return_id;
 PERFORM pg_advisory_xact_lock(hashtextextended('devprov:'||NEW.laboratory_id::text||':'||r.purchase_order_id::text,0));
 IF r.created_by=NEW.voided_by THEN RAISE EXCEPTION 'ANULA_OTRA_PERSONA: la devolución la anula una persona distinta de quien la registró'; END IF;
 IF EXISTS (SELECT 1 FROM public.supplier_credit_notes n JOIN public.supplier_credit_note_refunds f ON (f.laboratory_id,f.note_id)=(n.laboratory_id,n.id)
   WHERE n.laboratory_id=NEW.laboratory_id AND n.return_id=NEW.return_id) THEN RAISE EXCEPTION 'NOTA_REEMBOLSADA: la nota de la devolución ya fue reembolsada'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.check_supplier_return_void() FROM PUBLIC;
CREATE TRIGGER check_supplier_return_void BEFORE INSERT ON public.inventory_supplier_return_voids FOR EACH ROW EXECUTE FUNCTION public.check_supplier_return_void();

-- 3c. Reembolso de una nota que quedó como saldo a favor: cubre el total pendiente EN ESE MOMENTO. Lo que se libere después (al anular
-- la factura donde estaba aplicada) vuelve a ser saldo a favor y puede aplicarse o reembolsarse otra vez (otro registro). El reverso de un
-- pago no libera notas: sube el saldo de la factura y las notas pendientes se le aplican. Lo hace una persona
-- distinta de quien registró la devolución.
CREATE TABLE public.supplier_credit_note_refunds (
 laboratory_id uuid NOT NULL, id uuid NOT NULL, note_id uuid NOT NULL,
 amount numeric(14,2) NOT NULL CHECK(amount>0), refunded_on date NOT NULL,
 reference text NOT NULL CHECK(length(btrim(reference)) BETWEEN 1 AND 120),
 note text CHECK(note IS NULL OR length(btrim(note)) BETWEEN 1 AND 1000),
 created_by uuid NOT NULL, operation_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id),
 FOREIGN KEY(laboratory_id,note_id) REFERENCES public.supplier_credit_notes(laboratory_id,id),
 FOREIGN KEY(laboratory_id,created_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
CREATE INDEX supplier_credit_note_refunds_note ON public.supplier_credit_note_refunds(laboratory_id,note_id);
CREATE TRIGGER immutable_supplier_credit_note_refund BEFORE UPDATE OR DELETE ON public.supplier_credit_note_refunds
 FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE FUNCTION public.check_supplier_credit_note_refund() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE n record; aplicado numeric; reembolsado numeric; pagado numeric; reembolsado_oc numeric;
BEGIN
 SELECT nc.amount,nc.return_id,nc.purchase_order_id,r.created_by INTO n FROM public.supplier_credit_notes nc
  JOIN public.inventory_supplier_returns r ON (r.laboratory_id,r.id)=(nc.laboratory_id,nc.return_id) WHERE nc.laboratory_id=NEW.laboratory_id AND nc.id=NEW.note_id;
 PERFORM pg_advisory_xact_lock(hashtextextended('devprov:'||NEW.laboratory_id::text||':'||n.purchase_order_id::text,0));
 IF n.created_by=NEW.created_by THEN RAISE EXCEPTION 'REEMBOLSA_OTRA_PERSONA: el reembolso lo registra una persona distinta de quien registró la devolución'; END IF;
 IF EXISTS (SELECT 1 FROM public.inventory_supplier_return_voids v WHERE v.laboratory_id=NEW.laboratory_id AND v.return_id=n.return_id)
  THEN RAISE EXCEPTION 'NOTA_ANULADA: la nota está anulada'; END IF;
 SELECT coalesce(sum(a.amount),0) INTO aplicado FROM public.supplier_credit_note_applications a
  JOIN public.supplier_invoices i ON (i.laboratory_id,i.id)=(a.laboratory_id,a.invoice_id)
  WHERE a.laboratory_id=NEW.laboratory_id AND a.note_id=NEW.note_id AND i.cancelled_at IS NULL;

 SELECT coalesce(sum(r.amount),0) INTO reembolsado FROM public.supplier_credit_note_refunds r WHERE r.laboratory_id=NEW.laboratory_id AND r.note_id=NEW.note_id;
 IF n.amount-aplicado-reembolsado<=0 OR NEW.amount<>n.amount-aplicado-reembolsado
  THEN RAISE EXCEPTION 'REEMBOLSO_INVALIDO: el reembolso es por el total pendiente de la nota'; END IF;
 -- David, 2026-12-12: solo se reembolsa si a ese proveedor ya se le pagó algo por esa OC. Lo reembolsado de las notas de la OC (con este
 -- reembolso) no puede exceder lo pagado (aplicaciones de pago netas de reversos) a facturas vigentes de la OC.
 SELECT coalesce(sum(pa.amount),0) INTO pagado FROM public.supplier_payment_applications pa
  JOIN public.supplier_invoices i ON (i.laboratory_id,i.id)=(pa.laboratory_id,pa.invoice_id)
  WHERE pa.laboratory_id=NEW.laboratory_id AND i.purchase_order_id=n.purchase_order_id AND i.cancelled_at IS NULL;
 SELECT coalesce(sum(r.amount),0) INTO reembolsado_oc FROM public.supplier_credit_note_refunds r
  JOIN public.supplier_credit_notes nn ON (nn.laboratory_id,nn.id)=(r.laboratory_id,r.note_id)
  WHERE r.laboratory_id=NEW.laboratory_id AND nn.purchase_order_id=n.purchase_order_id;
 IF reembolsado_oc+NEW.amount>pagado
  THEN RAISE EXCEPTION 'NOTA_SIN_PAGO: solo se reembolsa lo que ya se pagó al proveedor por esa orden de compra (pagado %, ya reembolsado %)',pagado,reembolsado_oc; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.check_supplier_credit_note_refund() FROM PUBLIC;
CREATE TRIGGER check_supplier_credit_note_refund BEFORE INSERT ON public.supplier_credit_note_refunds FOR EACH ROW EXECUTE FUNCTION public.check_supplier_credit_note_refund();

-- 4. Cuarentena: lo que se devuelve al proveedor desde lo «en evaluación» sale de la partida sin ser apto ni baja (columna propia).
ALTER TABLE public.inventory_quarantine_items ADD COLUMN returned numeric(14,4) NOT NULL DEFAULT 0 CHECK(returned>=0);
ALTER TABLE public.inventory_quarantine_items DROP CONSTRAINT inventory_quarantine_items_balance;
ALTER TABLE public.inventory_quarantine_items ADD CONSTRAINT inventory_quarantine_items_balance CHECK(pending+released+rejected+written_off+returned=quantity);
-- Una partida nunca regresa de «devuelto» a «en evaluación»: si se anula la devolución, el material que vuelve a la cuarentena abre
-- una partida nueva en evaluación (la entrada la abre el disparador de la 041).
CREATE OR REPLACE FUNCTION public.inventory_guard_quarantine_item() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'quarantine items are not deleted'; END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.pending<>NEW.quantity OR NEW.revision<>1 OR NEW.returned<>0 THEN RAISE EXCEPTION 'a quarantine item starts in evaluation'; END IF;
  RETURN NEW;
 END IF;
 IF ROW(NEW.laboratory_id,NEW.id,NEW.number,NEW.movement_id,NEW.sku_id,NEW.lot_id,NEW.warehouse_id,NEW.unit,NEW.origin,NEW.quantity,NEW.created_at)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.number,OLD.movement_id,OLD.sku_id,OLD.lot_id,OLD.warehouse_id,OLD.unit,OLD.origin,OLD.quantity,OLD.created_at)
  OR NEW.revision IS DISTINCT FROM OLD.revision+1 OR NEW.released<OLD.released OR NEW.written_off<OLD.written_off
 THEN RAISE EXCEPTION 'quarantine item transition not allowed'; END IF;
 IF NEW.pending>OLD.pending OR NEW.returned<OLD.returned THEN RAISE EXCEPTION 'quarantine item transition not allowed'; END IF;
 RETURN NEW;
END $$;
GRANT UPDATE(returned) ON public.inventory_quarantine_items TO innovatech_api;

-- 5. Permisos del runtime, salud, RLS y comando.
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['inventory_supplier_returns','supplier_credit_notes','supplier_credit_note_applications','inventory_supplier_return_voids','supplier_credit_note_refunds'] LOOP
  EXECUTE format('CREATE TRIGGER health_record_change AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.health_record_change()',t);
  EXECUTE format('ALTER TABLE public.%I ENABLE ALWAYS TRIGGER health_record_change',t);
  EXECUTE format('CREATE TRIGGER health_record_truncate AFTER TRUNCATE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION public.health_record_change()',t);
  EXECUTE format('ALTER TABLE public.%I ENABLE ALWAYS TRIGGER health_record_truncate',t);
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY rls_laboratorio ON public.%I AS PERMISSIVE FOR ALL TO innovatech_api USING (laboratory_id = public.laboratorio_sesion()) WITH CHECK (laboratory_id = public.laboratorio_sesion())',t);
  EXECUTE format('GRANT SELECT,INSERT ON public.%I TO innovatech_api',t);
 END LOOP;
END $$;
INSERT INTO public.commands(name) VALUES ('devolverMaterialProveedor'),('anularDevolucionProveedor'),('reembolsarNotaCredito');
