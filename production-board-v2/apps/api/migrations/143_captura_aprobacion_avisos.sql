CREATE TABLE public.capture_clinic_approval_notice_contexts(
 laboratory_id uuid NOT NULL,notification_id uuid NOT NULL,order_id uuid NOT NULL,request_id uuid NOT NULL,user_id uuid NOT NULL,context_id uuid NOT NULL,actor_id uuid NOT NULL,operation_id uuid NOT NULL,purpose text NOT NULL CHECK(purpose IN('pendiente','rechazada')),
 PRIMARY KEY(laboratory_id,notification_id),
 FOREIGN KEY(laboratory_id,notification_id)REFERENCES public.notifications(laboratory_id,id),
 FOREIGN KEY(laboratory_id,request_id)REFERENCES public.order_clinic_approval_requests(laboratory_id,id),
 FOREIGN KEY(laboratory_id,order_id)REFERENCES public.orders(laboratory_id,id),
 FOREIGN KEY(laboratory_id,context_id)REFERENCES public.order_contexts(laboratory_id,id),
 FOREIGN KEY(laboratory_id,user_id)REFERENCES public.users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,actor_id,operation_id)REFERENCES public.operations(laboratory_id,actor_id,operation_id));
CREATE TRIGGER immutable_capture_clinic_notice BEFORE UPDATE OR DELETE ON public.capture_clinic_approval_notice_contexts FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE FUNCTION public.guard_capture_clinic_notice()RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE r public.order_clinic_approval_requests;ctx public.order_contexts;o public.orders;op public.operations;k text;
BEGIN
 SELECT * INTO r FROM public.order_clinic_approval_requests WHERE laboratory_id=NEW.laboratory_id AND id=NEW.request_id AND order_id=NEW.order_id;
 SELECT * INTO o FROM public.orders WHERE laboratory_id=NEW.laboratory_id AND id=NEW.order_id;
 SELECT * INTO ctx FROM public.order_contexts WHERE laboratory_id=NEW.laboratory_id AND id=NEW.context_id AND user_id=NEW.user_id AND active;
 SELECT * INTO op FROM public.operations WHERE laboratory_id=NEW.laboratory_id AND actor_id=NEW.actor_id AND operation_id=NEW.operation_id AND order_id=NEW.order_id AND status IS NULL;
 IF r.id IS NULL OR o.id IS NULL OR ctx.id IS NULL OR ctx.customer_id IS DISTINCT FROM o.customer_id OR NOT EXISTS(SELECT 1 FROM public.order_context_grants WHERE laboratory_id=NEW.laboratory_id AND context_id=ctx.id AND permission='orders.read') THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='NO_AUTORIZADO',MESSAGE='NO_AUTORIZADO';END IF;
 IF NEW.purpose='pendiente' THEN
  k:='captura.pedido_por_aprobar';
  IF ctx.kind<>'clinic_admin' OR op.command IS NULL OR op.command NOT IN('solicitarAprobacionClinica','enviarBorradorCaptura') OR r.operation_id IS DISTINCT FROM NEW.operation_id OR r.requested_by IS DISTINCT FROM NEW.actor_id OR EXISTS(SELECT 1 FROM public.order_clinic_approvals WHERE laboratory_id=NEW.laboratory_id AND request_id=r.id)THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='NO_AUTORIZADO',MESSAGE='NO_AUTORIZADO';END IF;
 ELSE
  k:='captura.pedido_rechazado_clinica';
  IF op.command IS DISTINCT FROM 'resolverAprobacionClinica' OR NEW.user_id IS DISTINCT FROM o.captured_by OR NEW.context_id IS DISTINCT FROM o.capture_context_id OR ctx.kind NOT IN('clinic_staff','clinic_dentist') OR NOT EXISTS(SELECT 1 FROM public.order_clinic_approvals WHERE laboratory_id=NEW.laboratory_id AND request_id=r.id AND result='rechazada' AND decided_by=NEW.actor_id AND operation_id=NEW.operation_id)THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='NO_AUTORIZADO',MESSAGE='NO_AUTORIZADO';END IF;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.notifications WHERE laboratory_id=NEW.laboratory_id AND id=NEW.notification_id AND kind=k AND entity='orden' AND entity_id=NEW.order_id AND audience_user_id=NEW.user_id) THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='NO_AUTORIZADO',MESSAGE='NO_AUTORIZADO';END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_capture_clinic_notice()FROM PUBLIC;
CREATE TRIGGER guard_capture_clinic_notice BEFORE INSERT ON public.capture_clinic_approval_notice_contexts FOR EACH ROW EXECUTE FUNCTION public.guard_capture_clinic_notice();
GRANT SELECT,INSERT ON public.capture_clinic_approval_notice_contexts TO innovatech_api;
