-- R174: petición separada del contenido; snapshot revisable + historia append-only.
CREATE TABLE public.order_change_requests(
 laboratory_id uuid NOT NULL,id uuid NOT NULL,order_id uuid NOT NULL,
 request_kind text NOT NULL CHECK(request_kind IN('cambio','cancelacion')),
 base_order_revision bigint NOT NULL CHECK(base_order_revision>0),requested_changes jsonb,
 reason text NOT NULL CHECK((char_length(btrim(reason))+char_length(regexp_replace(btrim(reason),U&'[^\+010000-\+10FFFF]','','g'))) BETWEEN 1 AND 500),
 attachment_ids uuid[] NOT NULL DEFAULT '{}',status text NOT NULL DEFAULT 'abierta' CHECK(status IN('abierta','aplicada','rechazada','retirada')),
 decision_reason text CHECK((char_length(btrim(decision_reason))+char_length(regexp_replace(btrim(decision_reason),U&'[^\+010000-\+10FFFF]','','g'))) BETWEEN 1 AND 500),
 applied_order_revision bigint,requested_by uuid NOT NULL,context_id uuid NOT NULL,operation_id uuid NOT NULL,
 requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),decided_by uuid,decided_context_id uuid,decision_operation_id uuid,decided_at timestamptz,
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 PRIMARY KEY(laboratory_id,id),UNIQUE(laboratory_id,order_id,id),
 FOREIGN KEY(laboratory_id,order_id)REFERENCES public.orders(laboratory_id,id),
 FOREIGN KEY(laboratory_id,requested_by,operation_id)REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,decided_by,decision_operation_id)REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,context_id)REFERENCES public.order_contexts(laboratory_id,id),
 FOREIGN KEY(laboratory_id,decided_context_id)REFERENCES public.order_contexts(laboratory_id,id),
 CHECK(requested_changes IS NULL OR (jsonb_typeof(requested_changes)='object' AND octet_length(requested_changes::text)<=1048576)),
 CHECK(cardinality(attachment_ids)<=100),CHECK(request_kind<>'cancelacion' OR requested_changes IS NULL),
 CHECK((status='abierta' AND decided_by IS NULL AND decided_at IS NULL AND decision_operation_id IS NULL AND decision_reason IS NULL AND applied_order_revision IS NULL)
 OR(status<>'abierta' AND decided_by IS NOT NULL AND decided_at IS NOT NULL AND decision_operation_id IS NOT NULL AND decided_context_id IS NOT NULL)),
 CHECK(status<>'rechazada' OR decision_reason IS NOT NULL),
 CHECK(status<>'aplicada' OR decision_reason IS NOT NULL),
 CHECK(applied_order_revision IS NULL OR(status='aplicada'AND request_kind='cambio')),
 CHECK((status='aplicada' AND request_kind='cambio' AND applied_order_revision IS NOT NULL AND applied_order_revision>base_order_revision)OR(status<>'aplicada' OR request_kind='cancelacion'))
);
ALTER TABLE public.order_state_changes ADD COLUMN change_request_id uuid;
ALTER TABLE public.order_state_changes ADD CONSTRAINT state_change_request_fk FOREIGN KEY(laboratory_id,order_id,change_request_id)REFERENCES public.order_change_requests(laboratory_id,order_id,id);
CREATE INDEX state_change_request ON public.order_state_changes(laboratory_id,order_id,change_request_id);
CREATE INDEX change_requests_open ON public.order_change_requests(laboratory_id,order_id)WHERE status='abierta';
CREATE INDEX change_requests_actor ON public.order_change_requests(laboratory_id,requested_by,operation_id);
CREATE INDEX change_requests_decision ON public.order_change_requests(laboratory_id,decided_by,decision_operation_id);
CREATE INDEX change_requests_context ON public.order_change_requests(laboratory_id,context_id);
CREATE INDEX change_requests_decided_context ON public.order_change_requests(laboratory_id,decided_context_id);
CREATE TABLE public.order_change_request_events(
 laboratory_id uuid NOT NULL,request_id uuid NOT NULL,revision bigint NOT NULL,status text NOT NULL,actor_id uuid NOT NULL,context_id uuid NOT NULL,operation_id uuid NOT NULL,
 reason text,applied_order_revision bigint,at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,request_id,revision),
 FOREIGN KEY(laboratory_id,request_id)REFERENCES public.order_change_requests(laboratory_id,id),
 FOREIGN KEY(laboratory_id,actor_id,operation_id)REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,context_id)REFERENCES public.order_contexts(laboratory_id,id)
);
CREATE INDEX change_request_events_actor ON public.order_change_request_events(laboratory_id,actor_id,operation_id);
CREATE INDEX change_request_events_context ON public.order_change_request_events(laboratory_id,context_id);
CREATE TRIGGER immutable_change_request_event BEFORE UPDATE OR DELETE ON public.order_change_request_events FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE FUNCTION public.capture_guard_change_request()RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE o public.orders;a public.order_admin;ctx public.order_contexts;actor uuid;op uuid;cmd text;dentist uuid;finished boolean;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'INMUTABLE';END IF;
 SELECT * INTO o FROM public.orders WHERE laboratory_id=NEW.laboratory_id AND id=NEW.order_id FOR UPDATE;
 SELECT * INTO a FROM public.order_admin WHERE laboratory_id=o.laboratory_id AND order_id=o.id;
 SELECT requesting_dentist_id INTO dentist FROM public.order_header_versions WHERE laboratory_id=o.laboratory_id AND order_id=o.id AND header_revision=o.header_revision;
 SELECT a.incorporation_status='incorporada' AND count(*)>0 AND bool_and(status IN('lista','entregada')) INTO finished FROM public.production_units WHERE laboratory_id=o.laboratory_id AND order_id=o.id;
 actor:=CASE WHEN TG_OP='INSERT' THEN NEW.requested_by ELSE NEW.decided_by END;
 op:=CASE WHEN TG_OP='INSERT' THEN NEW.operation_id ELSE NEW.decision_operation_id END;
 SELECT * INTO ctx FROM public.order_contexts WHERE laboratory_id=NEW.laboratory_id AND id=(CASE WHEN TG_OP='INSERT' THEN NEW.context_id ELSE NEW.decided_context_id END)AND user_id=actor AND active;
 SELECT command INTO cmd FROM public.operations WHERE laboratory_id=NEW.laboratory_id AND actor_id=actor AND operation_id=op AND status IS NULL;
 IF ctx.id IS NULL OR cmd IS NULL THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 IF TG_OP='INSERT' THEN
  IF cmd<>'solicitarCambioCaptura' OR NEW.status<>'abierta' OR NEW.revision<>1 OR a.approved_at IS NULL OR a.cancelled_at IS NOT NULL OR NEW.base_order_revision<>o.revision THEN RAISE EXCEPTION 'TRANSICION_INVALIDA';END IF;
  IF ctx.kind NOT IN('clinic_staff','clinic_admin','clinic_dentist','independent_dentist')OR ctx.customer_id IS DISTINCT FROM o.customer_id
  OR NOT EXISTS(SELECT 1 FROM public.order_context_grants WHERE laboratory_id=ctx.laboratory_id AND context_id=ctx.id AND permission='orders.create')
  OR(ctx.kind IN('clinic_dentist','independent_dentist')AND ctx.dentist_id IS DISTINCT FROM dentist)
  OR(ctx.kind='clinic_staff' AND ctx.dentist_scope_restricted AND NOT EXISTS(SELECT 1 FROM public.order_context_dentist_scope WHERE laboratory_id=ctx.laboratory_id AND context_id=ctx.id AND dentist_id=dentist))
  OR(ctx.kind='clinic_staff' AND ctx.branch_scope_restricted AND NOT EXISTS(SELECT 1 FROM public.order_context_branch_scope s JOIN public.order_header_versions h ON h.laboratory_id=s.laboratory_id AND h.order_id=o.id AND h.header_revision=o.header_revision WHERE s.laboratory_id=ctx.laboratory_id AND s.context_id=ctx.id AND s.branch_id=h.customer_branch_id)) THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
  IF NEW.request_kind='cancelacion' AND finished THEN RAISE EXCEPTION 'ORDEN_TERMINADA';END IF;
  IF EXISTS(SELECT 1 FROM unnest(NEW.attachment_ids)AS supplied(file_id) WHERE NOT EXISTS(SELECT 1 FROM public.attachments att WHERE att.laboratory_id=NEW.laboratory_id AND att.id=supplied.file_id AND att.entity='orden' AND att.entity_id=NEW.order_id))THEN RAISE EXCEPTION 'ARCHIVO_AJENO';END IF;
  NEW.requested_at:=clock_timestamp();
 ELSE
  IF (to_jsonb(NEW)-ARRAY['status','decision_reason','applied_order_revision','decided_by','decided_context_id','decision_operation_id','decided_at','revision'])IS DISTINCT FROM(to_jsonb(OLD)-ARRAY['status','decision_reason','applied_order_revision','decided_by','decided_context_id','decision_operation_id','decided_at','revision'])OR OLD.status<>'abierta' OR NEW.status='abierta' OR NEW.revision<>OLD.revision+1 THEN RAISE EXCEPTION 'TRANSICION_INVALIDA';END IF;
  IF NEW.status='retirada' THEN
   IF cmd<>'retirarSolicitudCambioCaptura'OR actor<>OLD.requested_by OR ctx.customer_id IS DISTINCT FROM o.customer_id OR NOT EXISTS(SELECT 1 FROM public.order_context_grants WHERE laboratory_id=ctx.laboratory_id AND context_id=ctx.id AND permission='orders.create')THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
  ELSE
   IF cmd<>'resolverSolicitudCambioCaptura'OR ctx.kind<>'lab_staff'OR NOT EXISTS(SELECT 1 FROM public.user_grants WHERE laboratory_id=NEW.laboratory_id AND user_id=actor AND permission='ordenes.revisar'AND scope='laboratorio')AND NOT EXISTS(SELECT 1 FROM public.user_roles ur JOIN public.role_permissions rp ON(rp.laboratory_id,rp.role_id)=(ur.laboratory_id,ur.role_id)WHERE ur.laboratory_id=NEW.laboratory_id AND ur.user_id=actor AND rp.permission='ordenes.revisar'AND rp.scope='laboratorio')THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
   IF NEW.status='aplicada' AND NEW.request_kind='cancelacion'AND finished THEN RAISE EXCEPTION 'ORDEN_TERMINADA';END IF;
   IF NEW.status='aplicada' AND NEW.request_kind='cambio' AND(o.revision IS DISTINCT FROM NEW.applied_order_revision OR NOT EXISTS(SELECT 1 FROM public.order_reviews WHERE laboratory_id=o.laboratory_id AND order_id=o.id AND outcome='conforme'AND reviewed_order_revision=o.revision))THEN RAISE EXCEPTION 'CAMBIO_NO_ACEPTADO';END IF;
   IF NEW.status='aplicada'AND NEW.request_kind='cancelacion' AND NOT EXISTS(SELECT 1 FROM public.order_state_changes WHERE laboratory_id=o.laboratory_id AND order_id=o.id AND change_request_id=NEW.id)THEN RAISE EXCEPTION 'CANCELACION_NO_REGISTRADA';END IF;
  END IF;
  NEW.decided_at:=clock_timestamp();
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.capture_guard_change_request()FROM PUBLIC;
CREATE TRIGGER capture_guard_change_request BEFORE INSERT OR UPDATE OR DELETE ON public.order_change_requests FOR EACH ROW EXECUTE FUNCTION public.capture_guard_change_request();
CREATE FUNCTION public.capture_log_change_request()RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 INSERT INTO public.order_change_request_events(laboratory_id,request_id,revision,status,actor_id,context_id,operation_id,reason,applied_order_revision)
 VALUES(NEW.laboratory_id,NEW.id,NEW.revision,NEW.status,CASE WHEN TG_OP='INSERT' THEN NEW.requested_by ELSE NEW.decided_by END,CASE WHEN TG_OP='INSERT' THEN NEW.context_id ELSE NEW.decided_context_id END,CASE WHEN TG_OP='INSERT' THEN NEW.operation_id ELSE NEW.decision_operation_id END,CASE WHEN TG_OP='INSERT' THEN NEW.reason ELSE NEW.decision_reason END,NEW.applied_order_revision);RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.capture_log_change_request()FROM PUBLIC;
CREATE TRIGGER capture_log_change_request AFTER INSERT OR UPDATE ON public.order_change_requests FOR EACH ROW EXECUTE FUNCTION public.capture_log_change_request();
INSERT INTO public.commands(name)VALUES('solicitarCambioCaptura'),('retirarSolicitudCambioCaptura'),('resolverSolicitudCambioCaptura');
GRANT SELECT,INSERT ON public.order_change_requests TO innovatech_api;
GRANT UPDATE(status,decision_reason,applied_order_revision,decided_by,decided_context_id,decision_operation_id,decided_at,revision)ON public.order_change_requests TO innovatech_api;
GRANT SELECT ON public.order_change_request_events TO innovatech_api;

-- Control técnico para consumidores nativos y existentes, sin cambiar fuentes P6.
CREATE FUNCTION public.capture_guard_open_change_request()RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF((OLD.approved_at IS DISTINCT FROM NEW.approved_at AND NEW.approved_at IS NOT NULL)
 OR(OLD.incorporation_status IS DISTINCT FROM NEW.incorporation_status AND NEW.incorporation_status='incorporada'))
 AND EXISTS(SELECT 1 FROM public.order_change_requests WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id AND status='abierta')
 THEN RAISE EXCEPTION 'SOLICITUD_CAMBIO_ABIERTA';END IF;RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.capture_guard_open_change_request()FROM PUBLIC;
CREATE TRIGGER capture_guard_open_change_request BEFORE UPDATE ON public.order_admin FOR EACH ROW EXECUTE FUNCTION public.capture_guard_open_change_request();
