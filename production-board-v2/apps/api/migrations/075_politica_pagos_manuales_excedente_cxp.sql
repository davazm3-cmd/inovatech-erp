-- 075 · Seguimiento de la etapa 5 en pagos manuales y CxP (decisiones de David del 2026-10-08: AUD-107 y AUD-110). Una sola
-- migración porque a este grupo se le reservó un solo número; cada sección es un tema aparte y ninguna trae datos de ejemplo.
-- AUD-108 (aviso al reabrir una conciliación de efectivo) no necesita migración: su regla de aviso la crea el migrador desde el
-- catálogo (src/avisos-catalogo.js, AUD-64) y la instalación real al instalar.
--  1. AUD-107: permiso propio «Política de pagos manuales» (`finanzas.politica_pagos_manuales`), como «Política de nómina»
--     (AUD-23, 065). Apagar la regla «nadie se concede ni se retira a sí mismo la facultad de pago manual» (AUD-09, 073) lo
--     exige además de configuracion.gestionar; encenderla sigue como antes. Aquí no se concede a ningún rol: de fábrica lo
--     tiene el mismo rol que «Política de nómina», solo Administración (la instalación y la semilla le dan los permisos que no
--     son protegidos ni de «Pagos y costos»). En una instalación existente nadie lo tiene hasta que Administración lo asigne
--     (Configuración › Roles y permisos) y la regla sigue como esté. Dar a una segunda persona la facultad de delegar sigue
--     siendo del propietario: esta migración no la toca.
--  2. AUD-110 (H-96), factura de proveedor: la tolerancia sigue siendo un porcentaje vacío de fábrica. Si después de registrar la
--     factura llegan recepciones de su OC y se amparan en ella (comando ampararRecepcionesFactura), el excedente se recalcula con
--     lo recibido que ampara ahora y puede dejar de pedir autorización. El recálculo usa el total de la OC, lo facturado antes y
--     la tolerancia guardados al registrar, y nunca sube el excedente (lo que la decisión no cubre queda fijo, como hoy).
--  3. AUD-110: «lo autoriza otra persona» se puede apagar en Configuración (finanzas.cxp, excedente_autoriza_otra_persona) con
--     motivo y bitácora, como AUD-09. Viene encendida: sin versión o sin la clave cuenta como encendida. La base lo repite.

-- ── 1. AUD-107 · Permiso «Política de pagos manuales» ───────────────────────────────────────────────────────────────────────
INSERT INTO public.permissions(code) VALUES ('finanzas.politica_pagos_manuales');

-- ── 2. AUD-110 · Recalcular el excedente de una factura de proveedor ────────────────────────────────────────────────────────
-- Inmutable salvo una anulación (034) o, desde aquí, el recálculo del excedente de una factura vigente con comparación guardada
-- (074): solo cambian lo recibido que ampara (igual a sus recepciones amparadas, netas de correcciones) y el excedente, que es el
-- de 074 con esos datos y nunca mayor que el que tenía. La anulación no cambia la comparación.
CREATE OR REPLACE FUNCTION public.guard_supplier_invoice() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE recibido numeric; tol numeric; calculado numeric;
BEGIN
 IF TG_OP='DELETE' OR OLD.cancelled_at IS NOT NULL
  OR ROW(NEW.laboratory_id,NEW.id,NEW.invoice_number,NEW.folio,NEW.supplier_id,NEW.purchase_order_id,NEW.supplier_folio,NEW.invoice_date,NEW.credit_days,
     NEW.due_date,NEW.amount,NEW.currency,NEW.notes,NEW.created_by,NEW.operation_id,NEW.created_at,NEW.order_total,NEW.invoiced_before,NEW.tolerance_pct)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.invoice_number,OLD.folio,OLD.supplier_id,OLD.purchase_order_id,OLD.supplier_folio,OLD.invoice_date,OLD.credit_days,
     OLD.due_date,OLD.amount,OLD.currency,OLD.notes,OLD.created_by,OLD.operation_id,OLD.created_at,OLD.order_total,OLD.invoiced_before,OLD.tolerance_pct)
 THEN RAISE EXCEPTION 'supplier invoices are immutable; one cancellation is allowed'; END IF;
 IF NEW.cancelled_at IS NULL THEN
  IF OLD.excess IS NULL OR NEW.excess IS NULL OR NEW.cancelled_by IS NOT NULL OR NEW.cancel_reason IS NOT NULL OR NEW.cancel_operation_id IS NOT NULL
  THEN RAISE EXCEPTION 'supplier invoices are immutable; one cancellation is allowed'; END IF;
  SELECT round(coalesce(sum(rl.quantity*rl.unit_cost),0),2) INTO recibido FROM public.supplier_invoice_receipts s
   JOIN public.inventory_purchase_receipt_lines_net rl ON (rl.laboratory_id,rl.receipt_id)=(s.laboratory_id,s.receipt_id)
   WHERE s.laboratory_id=NEW.laboratory_id AND s.invoice_id=NEW.id;
  tol:=1+coalesce(OLD.tolerance_pct,0)/100;
  calculado:=round(greatest(0,OLD.amount-recibido*tol,
   CASE WHEN OLD.order_total IS NULL THEN OLD.amount ELSE least(OLD.amount,OLD.invoiced_before+OLD.amount-OLD.order_total*tol) END),2);
  IF NEW.received_value IS DISTINCT FROM recibido OR NEW.excess IS DISTINCT FROM least(OLD.excess,calculado)
  THEN RAISE EXCEPTION 'EXCEDENTE_RECALCULO: el excedente se recalcula solo con lo recibido que ampara la factura y nunca sube'; END IF;
  RETURN NEW;
 END IF;
 IF ROW(NEW.received_value,NEW.excess) IS DISTINCT FROM ROW(OLD.received_value,OLD.excess)
 THEN RAISE EXCEPTION 'supplier invoices are immutable; one cancellation is allowed'; END IF;
 IF EXISTS(SELECT 1 FROM public.supplier_payment_applications a WHERE a.laboratory_id=NEW.laboratory_id AND a.invoice_id=NEW.id HAVING sum(a.amount)<>0)
 THEN RAISE EXCEPTION 'FACTURA_CON_PAGOS: la factura tiene pagos aplicados; reverse o reaplique los pagos antes de anularla'; END IF;
 RETURN NEW;
END $$;

-- ── 3. AUD-110 · «Lo autoriza otra persona» se puede apagar ─────────────────────────────────────────────────────────────────
-- Como 074, salvo que la versión vigente de finanzas.cxp traiga excedente_autoriza_otra_persona en false: entonces quien registró
-- la factura también puede autorizar su excedente (el comando lo deja en la bitácora como excepción).
CREATE OR REPLACE FUNCTION public.guard_supplier_invoice_excess_authorization() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE i record;
BEGIN
 SELECT created_by,cancelled_at,excess INTO i FROM public.supplier_invoices WHERE laboratory_id=NEW.laboratory_id AND id=NEW.invoice_id FOR SHARE;
 IF i.cancelled_at IS NOT NULL OR coalesce(i.excess,0)=0 THEN
  RAISE EXCEPTION 'SIN_EXCEDENTE: solo se autoriza el excedente de una factura vigente que excede lo recibido o la OC';
 END IF;
 IF NEW.authorized_by=i.created_by AND coalesce((SELECT v.payload->>'excedente_autoriza_otra_persona' FROM public.settings_current s
     JOIN public.settings_versions v ON (v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision)
     WHERE s.laboratory_id=NEW.laboratory_id AND s.scope='finanzas.cxp'),'true')<>'false'
 THEN RAISE EXCEPTION 'AUTORIZA_OTRA_PERSONA: el excedente lo autoriza una persona distinta de quien registró la factura'; END IF;
 NEW.authorized_at:=clock_timestamp();
 RETURN NEW;
END $$;

-- ── 4. Comandos y privilegios del runtime (src/privilegios/075_politica_pagos_manuales_excedente_cxp.js) ─────────────────────
INSERT INTO public.commands(name) VALUES ('ampararRecepcionesFactura');
-- El recálculo escribe solo lo recibido y el excedente, limitado por guard_supplier_invoice.
GRANT UPDATE(received_value,excess) ON public.supplier_invoices TO innovatech_api;
