-- R174/R192/R198: append a validated acceptance snapshot; preserve original acceptance.
ALTER TABLE public.order_reviews ADD updates_review_id uuid,ADD update_reason text,ADD update_request_id uuid,
 ADD FOREIGN KEY(laboratory_id,order_id,update_request_id)REFERENCES public.order_change_requests(laboratory_id,order_id,id),
 ADD FOREIGN KEY(laboratory_id,order_id,updates_review_id) REFERENCES public.order_reviews(laboratory_id,order_id,id),
 ADD CHECK((updates_review_id IS NULL)=(update_reason IS NULL)),
 ADD CHECK(updates_review_id IS NULL OR outcome='conforme' AND updates_review_id<>id AND char_length(btrim(update_reason))+char_length(regexp_replace(btrim(update_reason),U&'[^\+010000-\+10FFFF]','','g')) BETWEEN 1 AND 500);
CREATE OR REPLACE FUNCTION public.capture_guard_review() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE o public.orders;a public.order_admin;cmd text;previous public.order_reviews;ctx public.order_contexts;
BEGIN
 SELECT * INTO o FROM public.orders WHERE laboratory_id=NEW.laboratory_id AND id=NEW.order_id;
 IF o.capture_schema IS DISTINCT FROM 'captura-v1' THEN RETURN NEW;END IF;
 IF NEW.outcome NOT IN('conforme','requiere_correccion') THEN RETURN NEW;END IF;
 IF NEW.updates_review_id IS NOT NULL THEN
  SELECT * INTO a FROM public.order_admin WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id FOR UPDATE;
  SELECT command INTO cmd FROM public.operations WHERE laboratory_id=NEW.laboratory_id AND actor_id=NEW.actor_id AND operation_id=NEW.operation_id AND (order_id=NEW.order_id OR command='resolverSolicitudCambioCaptura' AND EXISTS(SELECT 1 FROM public.capture_change_request_applications m WHERE m.laboratory_id=NEW.laboratory_id AND m.actor_id=NEW.actor_id AND m.operation_id=NEW.operation_id AND m.order_id=NEW.order_id)) AND status IS NULL;
  SELECT * INTO ctx FROM public.order_contexts WHERE laboratory_id=NEW.laboratory_id AND id=coalesce((SELECT context_id FROM public.operations WHERE laboratory_id=NEW.laboratory_id AND actor_id=NEW.actor_id AND operation_id=NEW.operation_id),(SELECT context_id FROM public.capture_change_request_applications WHERE laboratory_id=NEW.laboratory_id AND actor_id=NEW.actor_id AND operation_id=NEW.operation_id)) AND user_id=NEW.actor_id AND active AND kind='lab_staff';
  SELECT * INTO previous FROM public.order_reviews WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id AND outcome='conforme' AND NOT EXISTS(SELECT 1 FROM public.order_reviews annul WHERE annul.laboratory_id=NEW.laboratory_id AND annul.compensates_review_id=order_reviews.id) ORDER BY at DESC,id DESC LIMIT 1;
  IF cmd NOT IN('editarCapturaOrden','retirarTrabajoCaptura','restaurarTrabajoCaptura','resolverSolicitudCambioCaptura') OR cmd IS NULL OR ctx.id IS NULL OR previous.id IS DISTINCT FROM NEW.updates_review_id OR a.approved_at IS NULL OR a.review_status<>'revisada_conforme' OR EXISTS(SELECT 1 FROM public.production_units WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id) THEN
   RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='TRANSICION_INVALIDA',MESSAGE='TRANSICION_INVALIDA';END IF;
  IF cmd='resolverSolicitudCambioCaptura' THEN
   IF NEW.update_request_id IS NULL OR NOT EXISTS(SELECT 1 FROM public.capture_change_request_applications m WHERE m.laboratory_id=NEW.laboratory_id AND m.actor_id=NEW.actor_id AND m.operation_id=NEW.operation_id AND m.order_id=NEW.order_id AND m.request_id=NEW.update_request_id AND m.context_id=ctx.id AND m.source_order_revision+1=NEW.reviewed_order_revision) THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='NO_AUTORIZADO',MESSAGE='NO_AUTORIZADO';END IF;
  ELSIF NEW.update_request_id IS NOT NULL THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='NO_AUTORIZADO',MESSAGE='NO_AUTORIZADO';END IF;
  PERFORM public.require_command_authority(NEW.laboratory_id,NEW.actor_id,NEW.operation_id,cmd,'ordenes.revisar');
 ELSE
  PERFORM public.require_command_authority(NEW.laboratory_id,NEW.actor_id,NEW.operation_id,
   CASE WHEN NEW.outcome='conforme' THEN 'aceptarPedidoCaptura' ELSE 'devolverPedidoCaptura' END,'ordenes.revisar');
 END IF;
 SELECT * INTO a FROM public.order_admin WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id FOR UPDATE;
 IF (NEW.updates_review_id IS NULL AND a.review_status<>'en_revision') OR a.cancelled_at IS NOT NULL OR a.delivered_at IS NOT NULL OR a.discarded_at IS NOT NULL THEN
  RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='TRANSICION_INVALIDA',MESSAGE='TRANSICION_INVALIDA';END IF;
 IF NEW.reviewed_order_revision IS DISTINCT FROM o.revision OR NEW.reviewed_header_revision IS DISTINCT FROM o.header_revision THEN
  RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='REVISION_CAMBIO',MESSAGE='REVISION_CAMBIO';END IF;
 IF NEW.outcome='conforme' AND NOT EXISTS(SELECT 1 FROM public.order_quotes q
  WHERE q.laboratory_id=o.laboratory_id AND q.order_id=o.id AND q.quote_revision=NEW.quote_revision
  AND q.quote_revision=a.current_quote_revision AND q.total IS NOT NULL AND q.missing_count=0
  AND public.captura_cotizacion_vigente(o.laboratory_id,o.id,q.quote_revision)) THEN
  RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='ACEPTACION_INCOMPLETA',MESSAGE='ACEPTACION_INCOMPLETA';END IF;
 RETURN NEW;
EXCEPTION WHEN raise_exception THEN
 IF SQLERRM LIKE 'NO_AUTORIZADO:%' THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='NO_AUTORIZADO',MESSAGE='NO_AUTORIZADO';END IF;
 RAISE;
END $$;
CREATE OR REPLACE FUNCTION public.captura_compromiso_aceptado(lab uuid,review uuid,work uuid,actor uuid,operation uuid,proposal jsonb,reason_code text,reason_text text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE r public.order_reviews;rw public.order_review_works;label text;cmd text;
BEGIN
 SELECT command INTO cmd FROM public.operations WHERE laboratory_id=lab AND actor_id=actor AND operation_id=operation AND status IS NULL;
 IF cmd<>'aceptarPedidoCaptura' THEN
  IF cmd NOT IN('editarCapturaOrden','retirarTrabajoCaptura','restaurarTrabajoCaptura','resolverSolicitudCambioCaptura') OR NOT EXISTS(SELECT 1 FROM public.order_reviews WHERE laboratory_id=lab AND id=review AND actor_id=actor AND operation_id=operation AND updates_review_id IS NOT NULL AND outcome='conforme') THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 END IF;
 PERFORM public.require_command_authority(lab,actor,operation,cmd,'ordenes.revisar');
 SELECT * INTO r FROM public.order_reviews WHERE laboratory_id=lab AND id=review AND actor_id=actor AND operation_id=operation AND outcome='conforme';
 SELECT * INTO rw FROM public.order_review_works WHERE laboratory_id=lab AND review_id=review AND work_id=work;
 IF r.id IS NULL OR rw.work_id IS NULL OR rw.order_id<>r.order_id THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 IF reason_code IS NOT NULL THEN
  SELECT s.label INTO label FROM public.capture_system_reasons s WHERE s.kind='fecha_compromiso' AND s.code=reason_code;
  IF label IS NULL OR(reason_code='otro' AND coalesce(length(btrim(reason_text)),0)=0) THEN RAISE EXCEPTION 'MOTIVO_REQUERIDO';END IF;
 END IF;
 INSERT INTO public.work_admin(laboratory_id,order_id,work_id,committed_due_date,proposed_due_date,proposal_base_date,proposal_business_days,proposal_item_id,proposal_item_version,proposal_calendar_revision)
 VALUES(lab,r.order_id,work,rw.committed_due_date,(proposal->>'proposed_due_date')::date,(proposal->>'proposal_base_date')::date,(proposal->>'proposal_business_days')::int,(proposal->>'proposal_item_id')::uuid,(proposal->>'proposal_item_version')::bigint,(proposal->>'proposal_calendar_revision')::bigint)
 ON CONFLICT(laboratory_id,work_id) DO UPDATE SET committed_due_date=excluded.committed_due_date,proposed_due_date=excluded.proposed_due_date,proposal_base_date=excluded.proposal_base_date,proposal_business_days=excluded.proposal_business_days,proposal_item_id=excluded.proposal_item_id,proposal_item_version=excluded.proposal_item_version,proposal_calendar_revision=excluded.proposal_calendar_revision,revision=work_admin.revision+1;
 INSERT INTO public.work_commitment_changes(laboratory_id,id,order_id,work_id,new_date,proposed_date,reason_code,reason_label,reason,actor_id,operation_id)
 VALUES(lab,gen_random_uuid(),r.order_id,work,rw.committed_due_date,(proposal->>'proposed_due_date')::date,reason_code,label,reason_text,actor,operation);
END $$;
-- Directed notices carry their order context; revocation is checked again on read.
CREATE TABLE public.capture_change_notice_contexts(
 laboratory_id uuid NOT NULL,notification_id uuid NOT NULL,order_id uuid NOT NULL,user_id uuid NOT NULL,context_id uuid NOT NULL,actor_id uuid NOT NULL,operation_id uuid NOT NULL,requires_economy boolean NOT NULL,
 PRIMARY KEY(laboratory_id,notification_id),
 FOREIGN KEY(laboratory_id,notification_id) REFERENCES public.notifications(laboratory_id,id),
 FOREIGN KEY(laboratory_id,order_id) REFERENCES public.orders(laboratory_id,id),
 FOREIGN KEY(laboratory_id,context_id) REFERENCES public.order_contexts(laboratory_id,id),
 FOREIGN KEY(laboratory_id,user_id) REFERENCES public.users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,actor_id,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id));
CREATE TRIGGER immutable_capture_change_notice BEFORE UPDATE OR DELETE ON public.capture_change_notice_contexts FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE FUNCTION public.guard_capture_change_notice()RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE cmd text;ctx public.order_contexts;ord public.orders;
BEGIN
 SELECT command INTO cmd FROM public.operations WHERE laboratory_id=NEW.laboratory_id AND actor_id=NEW.actor_id AND operation_id=NEW.operation_id AND order_id=NEW.order_id AND status IS NULL;
 SELECT * INTO ctx FROM public.order_contexts WHERE laboratory_id=NEW.laboratory_id AND id=NEW.context_id AND user_id=NEW.user_id AND active;
 SELECT * INTO ord FROM public.orders WHERE laboratory_id=NEW.laboratory_id AND id=NEW.order_id;
 IF cmd IS NULL OR cmd NOT IN('editarCapturaOrden','retirarTrabajoCaptura','restaurarTrabajoCaptura','guardarCotizacionCaptura','guardarComercialCaptura','guardarUrgenciaCaptura','resolverSolicitudCambioCaptura') OR ctx.id IS NULL OR ctx.customer_id IS DISTINCT FROM ord.customer_id OR NOT EXISTS(SELECT 1 FROM public.order_context_grants WHERE laboratory_id=NEW.laboratory_id AND context_id=NEW.context_id AND permission='orders.read') OR NOT EXISTS(SELECT 1 FROM public.notifications WHERE laboratory_id=NEW.laboratory_id AND id=NEW.notification_id AND kind='captura.cambio_clinica' AND entity='orden' AND entity_id=NEW.order_id AND audience_user_id=NEW.user_id) THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='NO_AUTORIZADO',MESSAGE='NO_AUTORIZADO';END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_capture_change_notice()FROM PUBLIC;
CREATE TRIGGER guard_capture_change_notice BEFORE INSERT ON public.capture_change_notice_contexts FOR EACH ROW EXECUTE FUNCTION public.guard_capture_change_notice();
GRANT SELECT,INSERT ON public.capture_change_notice_contexts TO innovatech_api;
-- Applying an open request may exclude ONLY that same request from the gate,
-- through this command-bound transaction marker; it is not a global bypass.
CREATE TABLE public.capture_change_request_applications(
 laboratory_id uuid NOT NULL,actor_id uuid NOT NULL,operation_id uuid NOT NULL,order_id uuid NOT NULL,request_id uuid NOT NULL,context_id uuid NOT NULL,source_order_revision bigint NOT NULL,
 PRIMARY KEY(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,actor_id,operation_id)REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,order_id,request_id)REFERENCES public.order_change_requests(laboratory_id,order_id,id),
 FOREIGN KEY(laboratory_id,context_id)REFERENCES public.order_contexts(laboratory_id,id));
CREATE TRIGGER immutable_change_request_application BEFORE UPDATE OR DELETE ON public.capture_change_request_applications FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE FUNCTION public.captura_autorizar_aplicacion_cambio(lab uuid,actor uuid,operation uuid,ord uuid,req uuid,ctx uuid,expected bigint)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE r public.order_change_requests;o public.orders;context public.order_contexts;
BEGIN
 PERFORM public.require_command_authority(lab,actor,operation,'resolverSolicitudCambioCaptura','ordenes.revisar');
 SELECT * INTO context FROM public.order_contexts WHERE laboratory_id=lab AND id=ctx AND user_id=actor AND active AND kind='lab_staff';
 SELECT * INTO o FROM public.orders WHERE laboratory_id=lab AND id=ord FOR UPDATE;
 SELECT * INTO r FROM public.order_change_requests WHERE laboratory_id=lab AND order_id=ord AND id=req AND request_kind='cambio' AND status='abierta' FOR UPDATE;
 IF context.id IS NULL OR o.id IS NULL OR r.id IS NULL OR o.revision<>expected OR r.base_order_revision<>expected OR (context.customer_id IS NOT NULL AND context.customer_id<>o.customer_id) OR(context.customer_id IS NULL AND context.capture_duty IS DISTINCT FROM 'reception') THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='NO_AUTORIZADO',MESSAGE='NO_AUTORIZADO';END IF;
 INSERT INTO public.capture_change_request_applications VALUES(lab,actor,operation,ord,req,ctx,expected);
END $$;
REVOKE ALL ON FUNCTION public.captura_autorizar_aplicacion_cambio(uuid,uuid,uuid,uuid,uuid,uuid,bigint)FROM PUBLIC;
GRANT SELECT ON public.capture_change_request_applications TO innovatech_api;
GRANT EXECUTE ON FUNCTION public.captura_autorizar_aplicacion_cambio(uuid,uuid,uuid,uuid,uuid,uuid,bigint)TO innovatech_api;
