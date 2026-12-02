-- LOG-03 (David, 2026-12-01, DV-1201-12): el cobro que registra el mensajero guarda el saldo esperado que tenía la orden en ese momento
-- (el saldo vigente de sus cargos, calculado con SALDOS_CTE de Finanzas, sin bloquear ni rechazar el cobro). Caja lo muestra y compara siempre
-- contra este valor, no contra el saldo de hoy: una vez conciliado el pago, el saldo actual ya lo descontó y engañaría.
-- Nulo cuando el cobro no tiene orden o la orden no tiene cargos, y en los cobros registrados antes de esta migración: ahí Caja dice «Sin saldo»
-- y no se rellena con el saldo actual. Solo se escribe al registrar: el runtime no recibe UPDATE sobre la columna (el INSERT de la tabla ya lo tiene)
-- y la guarda de la tabla lo trata como inmutable, igual que el importe.
-- Aditiva: sin datos de ejemplo.
ALTER TABLE public.logistics_cash_custody ADD COLUMN expected_balance numeric(14,2);

-- guard_logistics_cash vigente (073) con una sola diferencia: expected_balance entra en las columnas inmutables.
CREATE OR REPLACE FUNCTION public.guard_logistics_cash() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE ev record;
BEGIN
 IF ROW(NEW.laboratory_id,NEW.id,NEW.custody_number,NEW.folio,NEW.customer_id,NEW.order_id,NEW.shipment_id,NEW.dispatch_id,NEW.courier_staff_id,
        NEW.amount,NEW.currency,NEW.method,NEW.receipt_reference,NEW.note,NEW.collected_at,NEW.recorded_by,NEW.operation_id,NEW.expected_balance)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.custody_number,OLD.folio,OLD.customer_id,OLD.order_id,OLD.shipment_id,OLD.dispatch_id,OLD.courier_staff_id,
        OLD.amount,OLD.currency,OLD.method,OLD.receipt_reference,OLD.note,OLD.collected_at,OLD.recorded_by,OLD.operation_id,OLD.expected_balance)
  OR NEW.revision IS DISTINCT FROM OLD.revision+1
  OR (OLD.received_at IS NOT NULL AND ROW(NEW.received_at,NEW.received_by,NEW.counted_amount,NEW.difference_reason)
      IS DISTINCT FROM ROW(OLD.received_at,OLD.received_by,OLD.counted_amount,OLD.difference_reason))
  OR (OLD.handed_over_at IS NOT NULL AND ROW(NEW.handed_over_at,NEW.handed_over_by,NEW.handover_note)
      IS DISTINCT FROM ROW(OLD.handed_over_at,OLD.handed_over_by,OLD.handover_note))
 THEN RAISE EXCEPTION 'cash custody transition not allowed'; END IF;
 IF OLD.status='conciliado' THEN
  SELECT e.type,e.payment_id,e.actor_id,e.operation_id INTO ev FROM public.logistics_cash_events e
   WHERE e.laboratory_id=NEW.laboratory_id AND e.custody_id=NEW.id ORDER BY e.seq DESC LIMIT 1;
  IF ev.type IS DISTINCT FROM 'conciliacion_reabierta' OR ev.payment_id IS DISTINCT FROM OLD.payment_id
   OR NOT EXISTS(SELECT 1 FROM public.operations o WHERE o.laboratory_id=NEW.laboratory_id AND o.actor_id=ev.actor_id AND o.operation_id=ev.operation_id
     AND o.command='reabrirConciliacionEfectivo')
   OR NEW.status IS DISTINCT FROM (CASE WHEN OLD.counted_amount=OLD.amount THEN 'recibido' ELSE 'diferencia' END)
   OR NEW.payment_id IS NOT NULL OR NEW.reconciled_at IS NOT NULL OR NEW.reconciled_by IS NOT NULL
  THEN RAISE EXCEPTION 'cash custody transition not allowed: solo «Reabrir conciliación» saca el efectivo de conciliado'; END IF;
  RETURN NEW;
 END IF;
 IF NOT ((OLD.status='en_custodia' AND NEW.status='entregado') OR (OLD.status='entregado' AND NEW.status IN ('recibido','diferencia'))
         OR (OLD.status IN ('recibido','diferencia') AND NEW.status='conciliado'))
 THEN RAISE EXCEPTION 'cash custody transition not allowed'; END IF;
 IF NEW.status='conciliado' AND NOT EXISTS(SELECT 1 FROM public.payments p WHERE p.laboratory_id=NEW.laboratory_id AND p.id=NEW.payment_id
   AND p.customer_id=NEW.customer_id AND p.method='efectivo' AND p.reversed_at IS NULL)
 THEN RAISE EXCEPTION 'PAGO_NO_VALIDO: solo un pago en efectivo vigente del mismo cliente concilia el efectivo'; END IF;
 RETURN NEW;
END $$;
