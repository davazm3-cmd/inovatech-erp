-- R230. Approval of a clinic's request; never acceptance or approval of money.
INSERT INTO public.commands(name) VALUES('solicitarAprobacionClinica'),('resolverAprobacionClinica');
CREATE TABLE public.order_clinic_approval_requests(
 laboratory_id uuid NOT NULL,id uuid NOT NULL,order_id uuid NOT NULL,customer_id uuid NOT NULL,
 order_revision bigint NOT NULL,header_revision bigint NOT NULL,policy_revision bigint NOT NULL,
 requested_by uuid NOT NULL,requested_context_id uuid NOT NULL,operation_id uuid NOT NULL,requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id),UNIQUE(laboratory_id,id,order_id,order_revision),
 FOREIGN KEY(laboratory_id,order_id) REFERENCES public.orders(laboratory_id,id),
 FOREIGN KEY(laboratory_id,order_id,header_revision) REFERENCES public.order_header_versions(laboratory_id,order_id,header_revision),
 FOREIGN KEY(laboratory_id,customer_id,policy_revision) REFERENCES public.customer_portal_policy_versions(laboratory_id,customer_id,revision),
 FOREIGN KEY(laboratory_id,requested_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,requested_context_id) REFERENCES public.order_contexts(laboratory_id,id));
CREATE TABLE public.order_clinic_approval_request_works(
 laboratory_id uuid NOT NULL,request_id uuid NOT NULL,work_id uuid NOT NULL,work_revision bigint NOT NULL,
 PRIMARY KEY(laboratory_id,request_id,work_id),
 FOREIGN KEY(laboratory_id,request_id) REFERENCES public.order_clinic_approval_requests(laboratory_id,id),
 FOREIGN KEY(laboratory_id,work_id,work_revision) REFERENCES public.work_versions(laboratory_id,work_id,work_revision));
CREATE TABLE public.order_clinic_approvals(
 laboratory_id uuid NOT NULL,id uuid NOT NULL,request_id uuid NOT NULL,order_id uuid NOT NULL,order_revision bigint NOT NULL,
 result text NOT NULL CHECK(result IN('aprobada','rechazada')),reason text,
 decided_by uuid NOT NULL,decided_context_id uuid NOT NULL,operation_id uuid NOT NULL,decided_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id),UNIQUE(laboratory_id,request_id),
 CHECK((result='rechazada' AND reason IS NOT NULL AND char_length(btrim(reason))+char_length(regexp_replace(btrim(reason),U&'[^\+010000-\+10FFFF]','','g')) BETWEEN 1 AND 500)OR(result='aprobada' AND reason IS NULL)),
 FOREIGN KEY(laboratory_id,request_id,order_id,order_revision) REFERENCES public.order_clinic_approval_requests(laboratory_id,id,order_id,order_revision),
 FOREIGN KEY(laboratory_id,order_id) REFERENCES public.orders(laboratory_id,id),
 FOREIGN KEY(laboratory_id,decided_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,decided_context_id) REFERENCES public.order_contexts(laboratory_id,id));
CREATE TRIGGER immutable_clinic_approval_request BEFORE UPDATE OR DELETE ON public.order_clinic_approval_requests FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE TRIGGER immutable_clinic_approval_request_work BEFORE UPDATE OR DELETE ON public.order_clinic_approval_request_works FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE TRIGGER immutable_clinic_approval BEFORE UPDATE OR DELETE ON public.order_clinic_approvals FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE INDEX clinic_requests_order ON public.order_clinic_approval_requests(laboratory_id,order_id,requested_at DESC,id);
CREATE INDEX clinic_request_works_work ON public.order_clinic_approval_request_works(laboratory_id,work_id,work_revision);
CREATE FUNCTION public.capture_pending_clinic_approval(lab uuid,ord uuid) RETURNS uuid LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
 SELECT r.id FROM public.order_clinic_approval_requests r WHERE r.laboratory_id=lab AND r.order_id=ord
 AND NOT EXISTS(SELECT 1 FROM public.order_clinic_approvals a WHERE a.laboratory_id=r.laboratory_id AND a.request_id=r.id)
 ORDER BY r.requested_at DESC,r.id DESC LIMIT 1
$$;
REVOKE ALL ON FUNCTION public.capture_pending_clinic_approval(uuid,uuid) FROM PUBLIC;
CREATE FUNCTION public.capture_guard_clinic_request() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE o public.orders;a public.order_admin;ctx public.order_contexts;p public.customer_portal_settings;dentist uuid;cmd text;
BEGIN
 SELECT * INTO o FROM public.orders WHERE laboratory_id=NEW.laboratory_id AND id=NEW.order_id FOR UPDATE;
 SELECT * INTO a FROM public.order_admin WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id;
 SELECT * INTO ctx FROM public.order_contexts WHERE laboratory_id=NEW.laboratory_id AND id=NEW.requested_context_id AND user_id=NEW.requested_by AND active;
 SELECT * INTO p FROM public.customer_portal_settings WHERE laboratory_id=NEW.laboratory_id AND customer_id=o.customer_id FOR SHARE;
 SELECT command INTO cmd FROM public.operations WHERE laboratory_id=NEW.laboratory_id AND actor_id=NEW.requested_by AND operation_id=NEW.operation_id AND status IS NULL;
 IF cmd NOT IN('solicitarAprobacionClinica','enviarBorradorCaptura','convertirPresupuestoCaptura')OR cmd IS NULL OR ctx.kind NOT IN('clinic_staff','clinic_dentist')OR ctx.id IS NULL OR ctx.customer_id IS DISTINCT FROM o.customer_id
 OR NOT EXISTS(SELECT 1 FROM public.order_context_grants WHERE laboratory_id=ctx.laboratory_id AND context_id=ctx.id AND permission='orders.create')
 OR p.capture_confirmed_at IS NULL OR p.clinic_approves_orders IS DISTINCT FROM true THEN RAISE EXCEPTION 'NO_AUTORIZADO' USING ERRCODE='23514',CONSTRAINT='NO_AUTORIZADO';END IF;
 IF(ctx.kind='clinic_staff' AND p.who_creates_orders NOT IN('solo_clinica','ambos'))OR(ctx.kind='clinic_dentist' AND p.who_creates_orders NOT IN('dentistas','ambos'))
 OR(a.published_at IS NULL AND o.captured_by<>NEW.requested_by)
 OR(a.published_at IS NOT NULL AND p.budget_visibility='designada' AND p.budget_user_id IS DISTINCT FROM NEW.requested_by)
 THEN RAISE EXCEPTION 'NO_AUTORIZADO' USING ERRCODE='23514',CONSTRAINT='NO_AUTORIZADO';END IF;
 IF o.capture_schema IS DISTINCT FROM 'captura-v1' OR o.submitted_at IS NOT NULL OR a.review_status<>'borrador' OR a.cancelled_at IS NOT NULL OR a.delivered_at IS NOT NULL OR a.discarded_at IS NOT NULL THEN RAISE EXCEPTION 'TRANSICION_INVALIDA' USING ERRCODE='23514',CONSTRAINT='TRANSICION_INVALIDA';END IF;
 IF o.customer_id IS DISTINCT FROM NEW.customer_id OR o.revision<>NEW.order_revision OR o.header_revision<>NEW.header_revision OR p.revision<>NEW.policy_revision THEN RAISE EXCEPTION 'REVISION_CAMBIO' USING ERRCODE='23514',CONSTRAINT='REVISION_CAMBIO';END IF;
 IF public.capture_pending_clinic_approval(NEW.laboratory_id,NEW.order_id) IS NOT NULL THEN RAISE EXCEPTION 'APROBACION_CLINICA_PENDIENTE' USING ERRCODE='23514',CONSTRAINT='APROBACION_CLINICA_PENDIENTE';END IF;
 SELECT requesting_dentist_id INTO dentist FROM public.order_header_versions WHERE laboratory_id=o.laboratory_id AND order_id=o.id AND header_revision=o.header_revision;
 IF NOT EXISTS(SELECT 1 FROM public.customer_dentists WHERE laboratory_id=o.laboratory_id AND customer_id=o.customer_id AND dentist_id=dentist AND active)
 OR(ctx.kind='clinic_dentist' AND ctx.dentist_id IS DISTINCT FROM dentist) THEN RAISE EXCEPTION 'NO_AUTORIZADO' USING ERRCODE='23514',CONSTRAINT='NO_AUTORIZADO';END IF;
 IF ctx.kind='clinic_staff' AND ((ctx.dentist_scope_restricted AND NOT EXISTS(SELECT 1 FROM public.order_context_dentist_scope s WHERE s.laboratory_id=ctx.laboratory_id AND s.context_id=ctx.id AND s.dentist_id=dentist))
 OR(ctx.branch_scope_restricted AND NOT EXISTS(SELECT 1 FROM public.order_context_branch_scope s JOIN public.order_header_versions h ON h.laboratory_id=s.laboratory_id AND h.order_id=o.id AND h.header_revision=o.header_revision WHERE s.laboratory_id=ctx.laboratory_id AND s.context_id=ctx.id AND s.branch_id=h.customer_branch_id)))
 THEN RAISE EXCEPTION 'NO_AUTORIZADO' USING ERRCODE='23514',CONSTRAINT='NO_AUTORIZADO';END IF;
 NEW.requested_at:=clock_timestamp();RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.capture_guard_clinic_request() FROM PUBLIC;
CREATE TRIGGER capture_guard_clinic_request BEFORE INSERT ON public.order_clinic_approval_requests FOR EACH ROW EXECUTE FUNCTION public.capture_guard_clinic_request();
CREATE FUNCTION public.capture_guard_clinic_decision() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE r public.order_clinic_approval_requests;o public.orders;ctx public.order_contexts;p public.customer_portal_settings;
BEGIN
 SELECT * INTO r FROM public.order_clinic_approval_requests WHERE laboratory_id=NEW.laboratory_id AND id=NEW.request_id;
 SELECT * INTO o FROM public.orders WHERE laboratory_id=r.laboratory_id AND id=r.order_id FOR UPDATE;
 SELECT * INTO ctx FROM public.order_contexts WHERE laboratory_id=NEW.laboratory_id AND id=NEW.decided_context_id AND user_id=NEW.decided_by AND active;
 SELECT * INTO p FROM public.customer_portal_settings WHERE laboratory_id=r.laboratory_id AND customer_id=r.customer_id FOR SHARE;
 IF ctx.id IS NULL OR ctx.kind<>'clinic_admin' OR ctx.customer_id IS DISTINCT FROM r.customer_id
 OR NOT EXISTS(SELECT 1 FROM public.operations WHERE laboratory_id=NEW.laboratory_id AND actor_id=NEW.decided_by AND operation_id=NEW.operation_id AND command='resolverAprobacionClinica' AND status IS NULL)
 OR NOT EXISTS(SELECT 1 FROM public.order_context_grants WHERE laboratory_id=ctx.laboratory_id AND context_id=ctx.id AND permission='orders.read')
 THEN RAISE EXCEPTION 'NO_AUTORIZADO' USING ERRCODE='23514',CONSTRAINT='NO_AUTORIZADO';END IF;
 IF public.capture_pending_clinic_approval(r.laboratory_id,r.order_id) IS DISTINCT FROM r.id THEN RAISE EXCEPTION 'TRANSICION_INVALIDA' USING ERRCODE='23514',CONSTRAINT='TRANSICION_INVALIDA';END IF;
 IF o.revision<>r.order_revision OR o.header_revision<>r.header_revision OR NEW.order_revision<>r.order_revision
 OR p.revision<>r.policy_revision OR p.capture_confirmed_at IS NULL OR p.clinic_approves_orders IS DISTINCT FROM true THEN RAISE EXCEPTION 'REVISION_CAMBIO' USING ERRCODE='23514',CONSTRAINT='REVISION_CAMBIO';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.customers WHERE laboratory_id=o.laboratory_id AND id=o.customer_id AND active)
 OR NOT EXISTS(SELECT 1 FROM public.order_header_versions h JOIN public.customer_dentists d ON(d.laboratory_id,d.customer_id,d.dentist_id)=(h.laboratory_id,o.customer_id,h.requesting_dentist_id)WHERE h.laboratory_id=o.laboratory_id AND h.order_id=o.id AND h.header_revision=o.header_revision AND d.active)
 THEN RAISE EXCEPTION 'CONFIGURACION_PENDIENTE' USING ERRCODE='23514',CONSTRAINT='CONFIGURACION_PENDIENTE';END IF;
 IF EXISTS(SELECT 1 FROM public.works w WHERE w.laboratory_id=o.laboratory_id AND w.order_id=o.id AND w.retired_at IS NULL AND NOT EXISTS(SELECT 1 FROM public.order_clinic_approval_request_works x WHERE x.laboratory_id=w.laboratory_id AND x.request_id=r.id AND x.work_id=w.id AND x.work_revision=w.work_revision))
 OR EXISTS(SELECT 1 FROM public.order_clinic_approval_request_works x JOIN public.works w ON(w.laboratory_id,w.id)=(x.laboratory_id,x.work_id)WHERE x.laboratory_id=r.laboratory_id AND x.request_id=r.id AND(w.order_id<>r.order_id OR w.retired_at IS NOT NULL OR w.work_revision<>x.work_revision))
 THEN RAISE EXCEPTION 'REVISION_CAMBIO' USING ERRCODE='23514',CONSTRAINT='REVISION_CAMBIO';END IF;
 NEW.decided_at:=clock_timestamp();RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.capture_guard_clinic_decision() FROM PUBLIC;
CREATE TRIGGER capture_guard_clinic_decision BEFORE INSERT ON public.order_clinic_approvals FOR EACH ROW EXECUTE FUNCTION public.capture_guard_clinic_decision();
CREATE FUNCTION public.capture_clinic_request_complete() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE r public.order_clinic_approval_requests;
BEGIN
 SELECT * INTO r FROM public.order_clinic_approval_requests WHERE laboratory_id=NEW.laboratory_id AND id=NEW.id;
 IF NOT EXISTS(SELECT 1 FROM public.order_clinic_approval_request_works WHERE laboratory_id=r.laboratory_id AND request_id=r.id)
 OR EXISTS(SELECT 1 FROM public.works w WHERE w.laboratory_id=r.laboratory_id AND w.order_id=r.order_id AND w.retired_at IS NULL AND NOT EXISTS(SELECT 1 FROM public.order_clinic_approval_request_works x WHERE x.laboratory_id=w.laboratory_id AND x.request_id=r.id AND x.work_id=w.id AND x.work_revision=w.work_revision))
 THEN RAISE EXCEPTION 'SOLICITUD_CLINICA_INCOMPLETA' USING ERRCODE='23514',CONSTRAINT='SOLICITUD_CLINICA_INCOMPLETA';END IF;RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.capture_clinic_request_complete() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER capture_clinic_request_complete AFTER INSERT ON public.order_clinic_approval_requests DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.capture_clinic_request_complete();
GRANT SELECT,INSERT ON public.order_clinic_approval_requests,public.order_clinic_approval_request_works,public.order_clinic_approvals TO innovatech_api;
CREATE FUNCTION public.capture_guard_pending_clinic_mutation() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE ord uuid;
BEGIN
 IF TG_TABLE_NAME='orders' THEN ord:=NEW.id;ELSE ord:=NEW.order_id;END IF;
 IF public.capture_pending_clinic_approval(NEW.laboratory_id,ord) IS NOT NULL THEN RAISE EXCEPTION 'APROBACION_CLINICA_PENDIENTE' USING ERRCODE='23514',CONSTRAINT='APROBACION_CLINICA_PENDIENTE';END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.capture_guard_pending_clinic_mutation() FROM PUBLIC;
CREATE TRIGGER capture_pending_clinic_order BEFORE UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION public.capture_guard_pending_clinic_mutation();
CREATE TRIGGER capture_pending_clinic_admin BEFORE UPDATE ON public.order_admin FOR EACH ROW EXECUTE FUNCTION public.capture_guard_pending_clinic_mutation();
CREATE TRIGGER capture_pending_clinic_work BEFORE INSERT OR UPDATE ON public.works FOR EACH ROW EXECUTE FUNCTION public.capture_guard_pending_clinic_mutation();

CREATE OR REPLACE FUNCTION public.guard_capture_state_change() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE cmd text;ctx public.order_contexts;ord public.orders;admin_rev bigint;
BEGIN
 SELECT command INTO cmd FROM public.operations WHERE laboratory_id=NEW.laboratory_id AND actor_id=NEW.actor_id AND operation_id=NEW.operation_id AND status IS NULL;
 IF cmd IS NULL OR NOT ((NEW.kind='publicacion' AND cmd='publicarPresupuestoCaptura')
  OR(NEW.kind='envio' AND cmd IN('enviarBorradorCaptura','enviarOrden','registrarOrdenCaptura','convertirPresupuestoCaptura','crearRepeticionCaptura','resolverAprobacionClinica'))
  OR(NEW.kind='descarte' AND cmd='descartarBorradorCaptura') OR(NEW.kind='restauracion' AND cmd='restaurarBorradorCaptura')
  OR(NEW.kind='cancelacion' AND cmd IN('cancelarOrden','cancelarOrdenCaptura')) OR(NEW.kind='descancelacion' AND cmd IN('descancelarOrden','descancelarOrdenCaptura'))
  OR(NEW.kind='retiro_trabajo' AND cmd IN('retirarTrabajo','retirarTrabajoCaptura')) OR(NEW.kind='cancelacion_trabajo' AND cmd IN('cancelarTrabajo','cancelarTrabajoCaptura'))
  OR(NEW.kind='restauracion_trabajo' AND cmd IN('restaurarTrabajo','restaurarTrabajoCaptura')))
 THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='capture_state_command',MESSAGE='La historia exige una operación reservada para esta intención.';END IF;
 IF cmd='crearRepeticionCaptura' AND NOT EXISTS(SELECT 1 FROM public.order_repetitions r WHERE r.laboratory_id=NEW.laboratory_id AND r.order_id=NEW.order_id AND r.created_by=NEW.actor_id AND r.context_id=NEW.context_id AND r.operation_id=NEW.operation_id) THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 IF cmd='resolverAprobacionClinica' AND NOT EXISTS(SELECT 1 FROM public.order_clinic_approvals d WHERE d.laboratory_id=NEW.laboratory_id AND d.order_id=NEW.order_id AND d.result='aprobada' AND d.decided_by=NEW.actor_id AND d.decided_context_id=NEW.context_id AND d.operation_id=NEW.operation_id) THEN RAISE EXCEPTION 'NO_AUTORIZADO' USING ERRCODE='23514',CONSTRAINT='NO_AUTORIZADO';END IF;
 SELECT * INTO ctx FROM public.order_contexts WHERE laboratory_id=NEW.laboratory_id AND id=NEW.context_id AND user_id=NEW.actor_id AND active;
 IF NOT FOUND OR NEW.side IS DISTINCT FROM (CASE WHEN ctx.kind IN('lab_staff','lab_admin','technician') THEN 'laboratorio' ELSE 'clinica' END) THEN
  RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='capture_state_actor_context',MESSAGE='La historia exige el contexto vigente del actor.';END IF;
 SELECT * INTO ord FROM public.orders WHERE laboratory_id=NEW.laboratory_id AND id=NEW.order_id;
 SELECT revision INTO admin_rev FROM public.order_admin WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id;
 IF NEW.admin_revision IS NOT NULL AND NEW.admin_revision<>admin_rev THEN RAISE EXCEPTION 'capture history administration revision mismatch';END IF;
 NEW.admin_revision:=admin_rev;
 IF NEW.order_revision<>ord.revision OR(ctx.customer_id IS NOT NULL AND ctx.customer_id<>ord.customer_id) THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='capture_state_order_context',MESSAGE='La historia no corresponde a la revisión o alcance de la orden.';END IF;
 IF NEW.kind IN('descarte','restauracion') AND ord.captured_by<>NEW.actor_id THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='capture_trash_owner',MESSAGE='Solo el autor administra su papelera.';END IF;
 IF NEW.kind='publicacion' AND NEW.side<>'laboratorio' THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='capture_publication_lab',MESSAGE='Solo el laboratorio publica presupuestos.';END IF;
 IF NEW.related_order_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.orders WHERE laboratory_id=NEW.laboratory_id AND id=NEW.related_order_id AND customer_id=ord.customer_id) THEN
  RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='capture_state_related_customer',MESSAGE='La orden relacionada debe pertenecer al mismo cliente.';END IF;
 RETURN NEW;
END $$;
