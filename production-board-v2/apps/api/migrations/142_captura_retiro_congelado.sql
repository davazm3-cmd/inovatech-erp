-- R192/R117: remove one non-incorporated work from accepted coverage without repricing frozen order.
ALTER TABLE public.order_reviews ADD COLUMN frozen_retirement_change_id uuid,
 ADD CONSTRAINT capture_frozen_retirement_history FOREIGN KEY(laboratory_id,frozen_retirement_change_id)REFERENCES public.order_state_changes(laboratory_id,id);
CREATE FUNCTION public.capture_frozen_retirement_quote_valid(lab uuid,ord uuid,rev bigint)RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM public.order_admin a JOIN public.order_quotes q ON(q.laboratory_id,q.order_id,q.quote_revision)=(a.laboratory_id,a.order_id,a.frozen_quote_revision)
 WHERE a.laboratory_id=lab AND a.order_id=ord AND a.frozen_at IS NOT NULL AND a.frozen_quote_revision=rev AND a.current_quote_revision=rev AND q.total IS NOT NULL AND q.missing_count=0
 AND EXISTS(SELECT 1 FROM public.works WHERE laboratory_id=lab AND order_id=ord AND retired_at IS NULL)
 AND NOT EXISTS(SELECT 1 FROM public.works w LEFT JOIN public.order_quote_works qw ON(qw.laboratory_id,qw.order_id,qw.work_id,qw.quote_revision)=(w.laboratory_id,w.order_id,w.id,rev)
 WHERE w.laboratory_id=lab AND w.order_id=ord AND w.retired_at IS NULL AND(qw.work_id IS NULL OR NOT public.captura_mismo_contenido_cotizable(lab,w.id,qw.work_revision,w.work_revision)))
 AND NOT EXISTS(SELECT 1 FROM public.order_quote_works qw LEFT JOIN public.works w ON(w.laboratory_id,w.order_id,w.id)=(qw.laboratory_id,qw.order_id,qw.work_id)
 WHERE qw.laboratory_id=lab AND qw.order_id=ord AND qw.quote_revision=rev AND(w.id IS NULL OR(w.retired_at IS NOT NULL AND NOT EXISTS(
 SELECT 1 FROM public.order_state_changes h JOIN public.operations op ON(op.laboratory_id,op.actor_id,op.operation_id)=(h.laboratory_id,h.actor_id,h.operation_id)
 WHERE h.laboratory_id=lab AND h.order_id=ord AND h.work_id=w.id AND h.kind='retiro_trabajo' AND h.operation_id=w.retire_operation_id AND op.command='retirarTrabajoCaptura'
 AND NOT EXISTS(SELECT 1 FROM public.production_units WHERE laboratory_id=lab AND work_id=w.id))))))
$$;
REVOKE ALL ON FUNCTION public.capture_frozen_retirement_quote_valid(uuid,uuid,bigint)FROM PUBLIC;
CREATE FUNCTION public.capture_frozen_retirement_review_valid(r public.order_reviews)RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM public.order_state_changes h JOIN public.operations op ON(op.laboratory_id,op.actor_id,op.operation_id)=(h.laboratory_id,h.actor_id,h.operation_id)
 JOIN public.order_reviews old ON(old.laboratory_id,old.order_id,old.id)=(r.laboratory_id,r.order_id,r.updates_review_id)
 JOIN public.order_admin a ON(a.laboratory_id,a.order_id)=(r.laboratory_id,r.order_id)
 WHERE h.laboratory_id=r.laboratory_id AND h.id=r.frozen_retirement_change_id AND h.order_id=r.order_id AND h.kind='retiro_trabajo'
 AND h.actor_id=r.actor_id AND h.operation_id=r.operation_id AND h.order_revision=r.reviewed_order_revision
 AND op.command='retirarTrabajoCaptura' AND op.order_id=r.order_id AND op.context_id=h.context_id AND op.status IS NULL
 AND a.frozen_at IS NOT NULL AND a.frozen_quote_revision=r.quote_revision AND a.current_quote_revision=r.quote_revision
 AND old.quote_revision=r.quote_revision AND old.reviewed_header_revision=r.reviewed_header_revision
 AND NOT EXISTS(SELECT 1 FROM public.production_units WHERE laboratory_id=r.laboratory_id AND work_id=h.work_id)
 AND NOT EXISTS(SELECT 1 FROM public.works w LEFT JOIN public.order_review_works rw ON(rw.laboratory_id,rw.review_id,rw.work_id)=(w.laboratory_id,old.id,w.id) LEFT JOIN public.work_admin wa ON(wa.laboratory_id,wa.work_id)=(w.laboratory_id,w.id)
 WHERE w.laboratory_id=r.laboratory_id AND w.order_id=r.order_id AND w.retired_at IS NULL AND(rw.work_id IS NULL OR rw.work_revision<>w.work_revision OR rw.committed_due_date IS DISTINCT FROM wa.committed_due_date))
 AND public.capture_frozen_retirement_quote_valid(r.laboratory_id,r.order_id,r.quote_revision))
$$;
REVOKE ALL ON FUNCTION public.capture_frozen_retirement_review_valid(public.order_reviews)FROM PUBLIC;
CREATE OR REPLACE FUNCTION public.captura_cotizacion_vigente(lab uuid,item uuid,rev bigint) RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT public.capture_frozen_retirement_quote_valid(lab,item,rev) OR EXISTS(SELECT 1 FROM public.order_quotes q JOIN public.orders o
  ON(o.laboratory_id,o.id)=(q.laboratory_id,q.order_id)
  JOIN public.order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
  WHERE q.laboratory_id=lab AND q.order_id=item AND q.quote_revision=rev
   AND(q.kind='legado' OR coalesce(q.commercial_revision,0)=coalesce((SELECT s.revision FROM public.capture_commercial_state s WHERE s.laboratory_id=lab AND s.order_id=item),0))
   AND q.priced_customer_id IS NOT DISTINCT FROM o.customer_id AND q.priced_dentist_id=h.requesting_dentist_id
   AND NOT EXISTS(SELECT 1 FROM public.works w LEFT JOIN public.order_quote_works qw
    ON(qw.laboratory_id,qw.order_id,qw.work_id,qw.quote_revision)=(w.laboratory_id,w.order_id,w.id,rev)
    LEFT JOIN public.work_admin wa ON(wa.laboratory_id,wa.work_id)=(w.laboratory_id,w.id)
    JOIN public.work_versions wv ON(wv.laboratory_id,wv.work_id,wv.work_revision)=(w.laboratory_id,w.id,w.work_revision)
    WHERE w.laboratory_id=lab AND w.order_id=item AND w.retired_at IS NULL
     AND(qw.work_id IS NULL OR NOT public.captura_mismo_contenido_cotizable(lab,w.id,qw.work_revision,w.work_revision) OR (CASE WHEN q.kind='aceptada_portal' THEN qw.source_urgency_pct ELSE qw.urgency_pct END) IS DISTINCT FROM wa.urgency_pct
       OR qw.urgency_requested IS DISTINCT FROM wv.urgent))
   AND NOT EXISTS(SELECT 1 FROM public.order_quote_works qw LEFT JOIN public.works w
    ON(w.laboratory_id,w.order_id,w.id)=(qw.laboratory_id,qw.order_id,qw.work_id)
    WHERE qw.laboratory_id=lab AND qw.order_id=item AND qw.quote_revision=rev AND(w.id IS NULL OR w.retired_at IS NOT NULL)))
$$;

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
  IF cmd NOT IN('editarCapturaOrden','retirarTrabajoCaptura','restaurarTrabajoCaptura','resolverSolicitudCambioCaptura') OR cmd IS NULL OR ctx.id IS NULL OR previous.id IS DISTINCT FROM NEW.updates_review_id OR a.approved_at IS NULL OR a.review_status<>'revisada_conforme' OR(EXISTS(SELECT 1 FROM public.production_units WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id) AND NOT public.capture_frozen_retirement_review_valid(NEW)) THEN
   RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='TRANSICION_INVALIDA',MESSAGE='TRANSICION_INVALIDA';END IF;
  IF NEW.frozen_retirement_change_id IS NOT NULL AND NOT public.capture_frozen_retirement_review_valid(NEW) THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='TRANSICION_INVALIDA',MESSAGE='TRANSICION_INVALIDA';END IF;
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
