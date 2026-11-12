-- 10 % por pago anticipado (C2, C10, COB-04 (b); decisiones de David del 2026-11-10). El anticipo queda ligado a su orden (N2):
-- lo registra recepción antes de pasar a producción, cubre la orden completa ya con el descuento y solo procede si el cliente
-- no debe nada (I-1: se revisa al cotizar y al registrar el pago). Caja lo valida después; si no ha validado al pasar a
-- producción, la orden pasa con el descuento. Si Caja lo rechaza, el pago se reversa y se avisa a Dirección.
-- El porcentaje vive en Configuración (comercial.pago_anticipado), sin valor de fábrica.
CREATE TABLE public.order_prepayments(
 laboratory_id uuid NOT NULL,id uuid NOT NULL,order_id uuid NOT NULL,customer_id uuid NOT NULL,payment_id uuid NOT NULL,
 pct numeric(7,4) NOT NULL CHECK(pct>0 AND pct<=100),quote_revision bigint NOT NULL CHECK(quote_revision>0),
 quote_total numeric(14,2) NOT NULL CHECK(quote_total>0),discount_amount numeric(14,2) NOT NULL CHECK(discount_amount>=0),
 total numeric(14,2) NOT NULL CHECK(total>0),
 status text NOT NULL DEFAULT 'por_validar' CHECK(status IN('por_validar','validado','rechazado')),
 registered_by uuid NOT NULL,registered_at timestamptz NOT NULL DEFAULT clock_timestamp(),operation_id uuid NOT NULL,
 reviewed_by uuid,reviewed_at timestamptz,review_reason text CHECK(review_reason IS NULL OR length(btrim(review_reason)) BETWEEN 1 AND 500),
 review_operation_id uuid,
 PRIMARY KEY(laboratory_id,id),UNIQUE(laboratory_id,payment_id),
 FOREIGN KEY(laboratory_id,order_id) REFERENCES public.orders(laboratory_id,id),
 FOREIGN KEY(laboratory_id,customer_id) REFERENCES public.customers(laboratory_id,id),
 FOREIGN KEY(laboratory_id,payment_id) REFERENCES public.payments(laboratory_id,id),
 CHECK(total=quote_total-discount_amount),
 CHECK((status='por_validar')=(reviewed_at IS NULL AND reviewed_by IS NULL)),
 CHECK(status<>'rechazado' OR review_reason IS NOT NULL)
);
-- Un solo anticipo vigente por orden; el rechazado queda como historia.
CREATE UNIQUE INDEX order_prepayments_vigente ON public.order_prepayments(laboratory_id,order_id) WHERE status<>'rechazado';
-- Solo se revisa una vez: por validar → validado o rechazado; nada más cambia.
CREATE FUNCTION public.guard_order_prepayment() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'un anticipo no se borra' USING ERRCODE='23514'; END IF;
 IF OLD.status<>'por_validar' OR NEW.status='por_validar'
  OR (NEW.laboratory_id,NEW.id,NEW.order_id,NEW.customer_id,NEW.payment_id,NEW.pct,NEW.quote_revision,NEW.quote_total,NEW.discount_amount,NEW.total,
      NEW.registered_by,NEW.registered_at,NEW.operation_id)
   IS DISTINCT FROM (OLD.laboratory_id,OLD.id,OLD.order_id,OLD.customer_id,OLD.payment_id,OLD.pct,OLD.quote_revision,OLD.quote_total,OLD.discount_amount,OLD.total,
      OLD.registered_by,OLD.registered_at,OLD.operation_id) THEN
  RAISE EXCEPTION 'el anticipo solo pasa una vez de por validar a validado o rechazado' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_order_prepayment() FROM PUBLIC;
CREATE TRIGGER guard_order_prepayment BEFORE UPDATE OR DELETE ON public.order_prepayments FOR EACH ROW EXECUTE FUNCTION public.guard_order_prepayment();
-- Salud reutiliza su foto solo si todas las tablas del laboratorio registran sus cambios (salud-cache.js).
CREATE TRIGGER health_record_change AFTER INSERT OR UPDATE OR DELETE ON public.order_prepayments
 FOR EACH ROW EXECUTE FUNCTION public.health_record_change();
ALTER TABLE public.order_prepayments ENABLE ALWAYS TRIGGER health_record_change;
CREATE TRIGGER health_record_truncate AFTER TRUNCATE ON public.order_prepayments
 FOR EACH STATEMENT EXECUTE FUNCTION public.health_record_change();
ALTER TABLE public.order_prepayments ENABLE ALWAYS TRIGGER health_record_truncate;
GRANT SELECT,INSERT,UPDATE ON public.order_prepayments TO innovatech_api;
INSERT INTO public.commands(name) VALUES ('registrarAnticipoCaptura'),('validarAnticipoCaptura'),('rechazarAnticipoCaptura') ON CONFLICT DO NOTHING;

-- El cargo de la orden puede llevar el descuento del anticipo vigente (R-119 con R-251): el resto de la regla de 123 queda igual.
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
  AND op.status<>'rechazado' AND ch.amount=q.total-round(q.total*op.pct/100,2))))
 OR q.total=0 AND EXISTS(SELECT 1 FROM public.charges ch WHERE ch.laboratory_id=o.laboratory_id AND ch.order_id=o.id AND ch.kind='orden')THEN
 RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='CARGO_INCOMPATIBLE',MESSAGE='CARGO_INCOMPATIBLE';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.production_unit_events e JOIN public.operations p ON(p.laboratory_id,p.actor_id,p.operation_id)=(e.laboratory_id,e.actor_id,e.operation_id)WHERE e.laboratory_id=NEW.laboratory_id AND e.unit_id=NEW.id AND e.type='creada'AND p.command='incorporarOrdenCaptura')THEN RAISE EXCEPTION 'INCORPORACION_SIN_OPERACION';END IF;
 RETURN NULL;
END $$;
