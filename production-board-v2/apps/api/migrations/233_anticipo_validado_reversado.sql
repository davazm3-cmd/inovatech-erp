-- A1 (David, 2026-11-27): si Finanzas reversa a mano el pago de un anticipo que Caja ya validó, el anticipo pasa a
-- rechazado, igual que el que estaba por validar. El candado de 225 solo dejaba revisar una vez; ahora también deja
-- validado → rechazado, y solo cuando el pago del anticipo ya está reversado. Nada más cambia: los datos del anticipo
-- siguen fijos y un rechazado no se mueve. La validación previa queda en los eventos de la orden y en la auditoría.
CREATE OR REPLACE FUNCTION public.guard_order_prepayment() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'un anticipo no se borra' USING ERRCODE='23514'; END IF;
 IF (NEW.laboratory_id,NEW.id,NEW.order_id,NEW.customer_id,NEW.payment_id,NEW.pct,NEW.quote_revision,NEW.quote_total,NEW.discount_amount,NEW.total,
      NEW.registered_by,NEW.registered_at,NEW.operation_id)
   IS DISTINCT FROM (OLD.laboratory_id,OLD.id,OLD.order_id,OLD.customer_id,OLD.payment_id,OLD.pct,OLD.quote_revision,OLD.quote_total,OLD.discount_amount,OLD.total,
      OLD.registered_by,OLD.registered_at,OLD.operation_id) THEN
  RAISE EXCEPTION 'el anticipo solo pasa una vez de por validar a validado o rechazado' USING ERRCODE='23514';
 END IF;
 IF OLD.status='por_validar' AND NEW.status<>'por_validar' THEN RETURN NEW; END IF;
 IF OLD.status='validado' AND NEW.status='rechazado' AND EXISTS(SELECT 1 FROM public.payments p
     WHERE p.laboratory_id=OLD.laboratory_id AND p.id=OLD.payment_id AND p.reversed_at IS NOT NULL) THEN RETURN NEW; END IF;
 RAISE EXCEPTION 'el anticipo solo pasa una vez de por validar a validado o rechazado, o de validado a rechazado con su pago reversado' USING ERRCODE='23514';
END $$;
REVOKE ALL ON FUNCTION public.guard_order_prepayment() FROM PUBLIC;
