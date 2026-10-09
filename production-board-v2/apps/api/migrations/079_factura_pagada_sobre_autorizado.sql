-- 079 · Factura de proveedor pagada por encima de lo autorizado (decisión del 2026-10-08, AUD-127, sobre AUD-117 y la 078).
-- Si el excedente de una factura sube después de pagarla (el recálculo de la 078: se corrige una recepción que ampara, se anula
-- otra factura de su OC), lo ya aplicado puede pasar de lo que se paga sin autorización (su importe menos lo que excede sin
-- autorizar). No se revierte ningún pago: la factura queda marcada «pagada por encima de lo autorizado» (esta tabla), visible en
-- Facturas de proveedor y en la bitácora. Con «el excedente lo autoriza otra persona» encendida (finanzas.cxp,
-- excedente_autoriza_otra_persona; sin la clave, encendida) pide una autorización posterior de otra persona con cuentas por pagar:
-- es la autorización del excedente de siempre (supplier_invoice_excess_authorizations, con sus guardas de la 078). Con la regla
-- apagada solo queda la marca. La marca guarda cómo estaba la regla al marcarse.
--  · Cada marca es de un excedente: el que la factura tenía al marcarse (una por excedente; si vuelve a subir, otra marca).
--  · Los datos los fija la base (como authorized_excess en la 078): el excedente, lo cubierto por las autorizaciones, lo aplicado
--    y la regla. Solo se marca una factura vigente con comparación guardada cuyo aplicado pasa de lo que se paga sin autorización.
--  · Solo de alta: sin UPDATE ni DELETE (immutable_record).
-- Sin datos de ejemplo. Privilegios del runtime (src/privilegios/079_factura_pagada_sobre_autorizado.js): SELECT e INSERT,
-- limitado por la guarda y por immutable_record.
CREATE TABLE public.supplier_invoice_overpayment_marks (
 laboratory_id uuid NOT NULL, invoice_id uuid NOT NULL,
 excess numeric(14,2) NOT NULL CHECK(excess>0),
 covered numeric(14,2) NOT NULL CHECK(covered>=0),
 applied numeric(14,2) NOT NULL,
 rule_active boolean NOT NULL,
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 500),
 marked_by uuid NOT NULL, operation_id uuid NOT NULL, marked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,invoice_id,excess),
 CHECK(excess>covered),
 FOREIGN KEY(laboratory_id,invoice_id) REFERENCES public.supplier_invoices(laboratory_id,id),
 FOREIGN KEY(laboratory_id,marked_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
COMMENT ON TABLE public.supplier_invoice_overpayment_marks IS
 'Marca «pagada por encima de lo autorizado» de una factura de proveedor (079, AUD-127): su excedente subió después de pagarla. No revierte pagos; con la regla «lo autoriza otra persona» encendida pide una autorización posterior (supplier_invoice_excess_authorizations).';
COMMENT ON COLUMN public.supplier_invoice_overpayment_marks.excess IS 'Excedente de la factura al marcarse (lo fija la base).';
COMMENT ON COLUMN public.supplier_invoice_overpayment_marks.covered IS 'Lo cubierto por sus autorizaciones al marcarse (lo fija la base).';
COMMENT ON COLUMN public.supplier_invoice_overpayment_marks.applied IS 'Lo aplicado a la factura al marcarse (lo fija la base).';
COMMENT ON COLUMN public.supplier_invoice_overpayment_marks.rule_active IS
 '«El excedente lo autoriza otra persona» al marcarse (lo fija la base). Encendida: pide autorización posterior; apagada: solo la marca.';
COMMENT ON COLUMN public.supplier_invoice_overpayment_marks.reason IS 'Por qué se recalculó el excedente (p. ej. la corrección de una recepción).';
CREATE TRIGGER immutable_supplier_invoice_overpayment_mark BEFORE UPDATE OR DELETE ON public.supplier_invoice_overpayment_marks
 FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

CREATE FUNCTION public.guard_supplier_invoice_overpayment_mark() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE i record; cubierto numeric; aplicado numeric;
BEGIN
 SELECT amount,cancelled_at,excess INTO i FROM public.supplier_invoices WHERE laboratory_id=NEW.laboratory_id AND id=NEW.invoice_id FOR SHARE;
 IF NOT FOUND OR i.cancelled_at IS NOT NULL OR coalesce(i.excess,0)=0 THEN
  RAISE EXCEPTION 'SIN_PAGO_SOBRE_AUTORIZADO: solo se marca una factura vigente que excede lo recibido o la OC';
 END IF;
 SELECT coalesce(max(z.authorized_excess),0) INTO cubierto FROM public.supplier_invoice_excess_authorizations z
  WHERE z.laboratory_id=NEW.laboratory_id AND z.invoice_id=NEW.invoice_id;
 SELECT coalesce(sum(a.amount),0) INTO aplicado FROM public.supplier_payment_applications a WHERE a.laboratory_id=NEW.laboratory_id AND a.invoice_id=NEW.invoice_id;
 IF i.excess<=cubierto OR aplicado<=i.amount-(i.excess-cubierto) THEN
  RAISE EXCEPTION 'SIN_PAGO_SOBRE_AUTORIZADO: lo aplicado a la factura no pasa de lo que se paga sin autorización';
 END IF;
 NEW.excess:=i.excess;
 NEW.covered:=cubierto;
 NEW.applied:=aplicado;
 NEW.rule_active:=coalesce((SELECT v.payload->>'excedente_autoriza_otra_persona' FROM public.settings_current s
   JOIN public.settings_versions v ON (v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision)
   WHERE s.laboratory_id=NEW.laboratory_id AND s.scope='finanzas.cxp'),'true')<>'false';
 NEW.marked_at:=clock_timestamp();
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_supplier_invoice_overpayment_mark() FROM PUBLIC;
CREATE TRIGGER guard_supplier_invoice_overpayment_mark BEFORE INSERT ON public.supplier_invoice_overpayment_marks
 FOR EACH ROW EXECUTE FUNCTION public.guard_supplier_invoice_overpayment_mark();

GRANT SELECT,INSERT ON public.supplier_invoice_overpayment_marks TO innovatech_api;
