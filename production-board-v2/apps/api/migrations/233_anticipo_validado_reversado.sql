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

-- El cargo emitido con el descuento se conserva aunque después se rechace su anticipo (decisión de David, 2026-11-27). La
-- revisión de 225 solo aceptaba ese cargo con un anticipo vigente, así que una orden incorporada en parte no podía
-- incorporar el resto tras el rechazo (CARGO_INCOMPATIBLE); pasaba ya con el rechazo de Caja de uno por validar. Ahora vale
-- cualquier anticipo de la orden. El resto de la regla de 123 y 225 queda igual.
CREATE OR REPLACE FUNCTION public.capture_check_native_incorporation()RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE o public.orders;a public.order_admin;q public.order_quotes;
BEGIN
 SELECT * INTO o FROM public.orders WHERE laboratory_id=NEW.laboratory_id AND id=NEW.order_id;
 IF o.capture_schema IS DISTINCT FROM 'captura-v1'THEN RETURN NULL;END IF;
 SELECT * INTO a FROM public.order_admin WHERE laboratory_id=o.laboratory_id AND order_id=o.id;
 SELECT * INTO q FROM public.order_quotes WHERE laboratory_id=o.laboratory_id AND order_id=o.id AND quote_revision=a.frozen_quote_revision;
 IF a.cancelled_at IS NOT NULL OR a.delivered_at IS NOT NULL OR a.review_status<>'revisada_conforme'OR a.approved_at IS NULL OR a.frozen_at IS NULL OR a.frozen_quote_revision IS DISTINCT FROM a.current_quote_revision
 OR q.total IS NULL OR q.missing_count<>0 OR a.amount IS DISTINCT FROM q.total OR a.amount_source<>'cotizacion'
 OR NOT public.captura_cotizacion_vigente(o.laboratory_id,o.id,a.frozen_quote_revision)
 OR EXISTS(SELECT 1 FROM public.works w LEFT JOIN public.work_admin wa ON(wa.laboratory_id,wa.work_id)=(w.laboratory_id,w.id)WHERE w.laboratory_id=o.laboratory_id AND w.order_id=o.id AND w.retired_at IS NULL AND(wa.frozen_at IS NULL OR wa.frozen_quote_revision IS DISTINCT FROM a.frozen_quote_revision))
 THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='CONGELAMIENTO_INCOMPLETO',MESSAGE='CONGELAMIENTO_INCOMPLETO';END IF;
 IF q.total>0 AND NOT EXISTS(SELECT 1 FROM public.charges ch WHERE ch.laboratory_id=o.laboratory_id AND ch.order_id=o.id AND ch.kind='orden'AND(ch.amount=q.total OR EXISTS(SELECT 1 FROM public.order_prepayments op WHERE op.laboratory_id=o.laboratory_id AND op.order_id=o.id
  AND ch.amount=q.total-round(q.total*op.pct/100,2))))
 OR q.total=0 AND EXISTS(SELECT 1 FROM public.charges ch WHERE ch.laboratory_id=o.laboratory_id AND ch.order_id=o.id AND ch.kind='orden')THEN
 RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='CARGO_INCOMPATIBLE',MESSAGE='CARGO_INCOMPATIBLE';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.production_unit_events e JOIN public.operations p ON(p.laboratory_id,p.actor_id,p.operation_id)=(e.laboratory_id,e.actor_id,e.operation_id)WHERE e.laboratory_id=NEW.laboratory_id AND e.unit_id=NEW.id AND e.type='creada'AND p.command='incorporarOrdenCaptura')THEN RAISE EXCEPTION 'INCORPORACION_SIN_OPERACION';END IF;
 RETURN NULL;
END $$;
