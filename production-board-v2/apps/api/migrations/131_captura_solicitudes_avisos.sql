CREATE TABLE public.capture_request_notice_contexts(
 laboratory_id uuid NOT NULL,notification_id uuid NOT NULL,order_id uuid NOT NULL,request_id uuid NOT NULL,user_id uuid NOT NULL,context_id uuid NOT NULL,actor_id uuid NOT NULL,operation_id uuid NOT NULL,
 PRIMARY KEY(laboratory_id,notification_id),
 FOREIGN KEY(laboratory_id,notification_id)REFERENCES public.notifications(laboratory_id,id),
 FOREIGN KEY(laboratory_id,order_id)REFERENCES public.orders(laboratory_id,id),
 FOREIGN KEY(laboratory_id,request_id)REFERENCES public.order_change_requests(laboratory_id,id),
 FOREIGN KEY(laboratory_id,context_id)REFERENCES public.order_contexts(laboratory_id,id),
 FOREIGN KEY(laboratory_id,user_id)REFERENCES public.users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,actor_id,operation_id)REFERENCES public.operations(laboratory_id,actor_id,operation_id));
CREATE TRIGGER immutable_capture_request_notice BEFORE UPDATE OR DELETE ON public.capture_request_notice_contexts FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE FUNCTION public.guard_capture_request_notice()RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE r public.order_change_requests;ctx public.order_contexts;op public.operations;k text;
BEGIN
 SELECT * INTO r FROM public.order_change_requests WHERE laboratory_id=NEW.laboratory_id AND id=NEW.request_id AND order_id=NEW.order_id;
 SELECT * INTO op FROM public.operations WHERE laboratory_id=NEW.laboratory_id AND actor_id=NEW.actor_id AND operation_id=NEW.operation_id AND order_id=NEW.order_id AND status IS NULL AND command IN('resolverSolicitudCambioCaptura','retirarSolicitudCambioCaptura');
 SELECT * INTO ctx FROM public.order_contexts WHERE laboratory_id=NEW.laboratory_id AND id=NEW.context_id AND user_id=NEW.user_id AND active;
 k:=CASE r.status WHEN 'aplicada' THEN 'captura.solicitud_cambio_aplicada' WHEN 'rechazada' THEN 'captura.solicitud_cambio_rechazada' WHEN 'retirada' THEN 'captura.solicitud_cambio_retirada' END;
 IF r.id IS NULL OR op.operation_id IS NULL OR k IS NULL OR r.requested_by IS DISTINCT FROM NEW.user_id OR r.context_id IS DISTINCT FROM NEW.context_id OR r.decision_operation_id IS DISTINCT FROM NEW.operation_id OR r.decided_by IS DISTINCT FROM NEW.actor_id OR ctx.id IS NULL OR NOT EXISTS(SELECT 1 FROM public.orders WHERE laboratory_id=NEW.laboratory_id AND id=NEW.order_id AND customer_id=ctx.customer_id) OR NOT EXISTS(SELECT 1 FROM public.order_context_grants WHERE laboratory_id=NEW.laboratory_id AND context_id=ctx.id AND permission='orders.read') OR NOT EXISTS(SELECT 1 FROM public.notifications WHERE laboratory_id=NEW.laboratory_id AND id=NEW.notification_id AND kind=k AND entity='orden' AND entity_id=NEW.order_id AND audience_user_id=NEW.user_id) THEN
 RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='NO_AUTORIZADO',MESSAGE='NO_AUTORIZADO';END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_capture_request_notice()FROM PUBLIC;
CREATE TRIGGER guard_capture_request_notice BEFORE INSERT ON public.capture_request_notice_contexts FOR EACH ROW EXECUTE FUNCTION public.guard_capture_request_notice();
GRANT SELECT,INSERT ON public.capture_request_notice_contexts TO innovatech_api;
