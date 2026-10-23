-- R-195: una cancelación de trabajo con UP corta solo su vigencia. Conserva la orden,
-- el cargo y la cotización congelada. La historia y las UP cerradas comparten operación.
INSERT INTO public.commands(name) VALUES('cancelarTrabajoCaptura') ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION public.check_production_unit_cancelled() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM public.order_admin oa WHERE oa.laboratory_id=NEW.laboratory_id AND oa.order_id=NEW.order_id
   AND oa.cancelled_at IS NOT NULL AND oa.cancel_operation_id=NEW.cancel_operation_id) THEN RETURN NULL;END IF;
 IF EXISTS(SELECT 1 FROM public.order_state_changes h JOIN public.works w
   ON(w.laboratory_id,w.order_id,w.id)=(h.laboratory_id,h.order_id,h.work_id)
   WHERE h.laboratory_id=NEW.laboratory_id AND h.order_id=NEW.order_id AND h.work_id=NEW.work_id
   AND h.kind='cancelacion_trabajo' AND h.operation_id=NEW.cancel_operation_id AND w.retired_at IS NOT NULL
   AND w.retire_operation_id=NEW.cancel_operation_id) THEN RETURN NULL;END IF;
 RAISE EXCEPTION 'a production unit is cancelled only with its order or work';
END $$;
REVOKE ALL ON FUNCTION public.check_production_unit_cancelled() FROM PUBLIC;

-- Además de la guarda general de estado, comprobar autoridad y alcance exacto para el
-- hecho granular; una escritura SQL de una operación ajena no puede simular el comando.
CREATE FUNCTION public.guard_capture_work_cancellation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE op public.operations;ctx public.order_contexts;
BEGIN
 IF NEW.kind<>'cancelacion_trabajo' THEN RETURN NEW;END IF;
 SELECT * INTO op FROM public.operations WHERE laboratory_id=NEW.laboratory_id AND actor_id=NEW.actor_id
   AND operation_id=NEW.operation_id AND status IS NULL AND command='cancelarTrabajoCaptura'
   AND order_id=NEW.order_id AND context_id=NEW.context_id;
 SELECT * INTO ctx FROM public.order_contexts WHERE laboratory_id=NEW.laboratory_id AND id=NEW.context_id
   AND user_id=NEW.actor_id AND active AND kind='lab_staff';
 IF op.operation_id IS NULL OR ctx.id IS NULL OR NEW.side<>'laboratorio'
   OR NEW.reason_catalog<>'motivos_cancelacion' OR NEW.work_id IS NULL
   OR NOT EXISTS(SELECT 1 FROM public.tech_catalog_items t WHERE t.laboratory_id=NEW.laboratory_id
     AND t.catalog_key='motivos_cancelacion' AND t.code=NEW.reason_code AND t.active AND t.label=NEW.reason_label)
   OR NOT EXISTS(SELECT 1 FROM public.works w WHERE w.laboratory_id=NEW.laboratory_id AND w.order_id=NEW.order_id
     AND w.id=NEW.work_id AND w.retired_at IS NULL)
   OR NOT EXISTS(SELECT 1 FROM public.works w WHERE w.laboratory_id=NEW.laboratory_id AND w.order_id=NEW.order_id
     AND w.id<>NEW.work_id AND w.retired_at IS NULL)
   OR NOT EXISTS(SELECT 1 FROM public.order_admin a WHERE a.laboratory_id=NEW.laboratory_id AND a.order_id=NEW.order_id
     AND a.approved_at IS NOT NULL AND a.frozen_at IS NOT NULL AND a.cancelled_at IS NULL AND a.delivered_at IS NULL)
   OR public.capture_pending_clinic_approval(NEW.laboratory_id,NEW.order_id) IS NOT NULL
   OR NOT EXISTS(SELECT 1 FROM public.production_units u WHERE u.laboratory_id=NEW.laboratory_id AND u.order_id=NEW.order_id
     AND u.work_id=NEW.work_id AND u.status IN('en_flujo','lista'))
   OR EXISTS(SELECT 1 FROM public.production_units u WHERE u.laboratory_id=NEW.laboratory_id AND u.order_id=NEW.order_id
     AND u.work_id=NEW.work_id AND u.status NOT IN('en_flujo','lista'))
   OR EXISTS(SELECT 1 FROM public.order_terminations t WHERE t.laboratory_id=NEW.laboratory_id AND t.order_id=NEW.order_id)
 THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='TRANSICION_INVALIDA',MESSAGE='TRANSICION_INVALIDA';END IF;
 PERFORM public.require_command_authority(NEW.laboratory_id,NEW.actor_id,NEW.operation_id,'cancelarTrabajoCaptura','ordenes.cancelar');
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_capture_work_cancellation() FROM PUBLIC;
CREATE TRIGGER guard_capture_work_cancellation BEFORE INSERT ON public.order_state_changes
 FOR EACH ROW EXECUTE FUNCTION public.guard_capture_work_cancellation();

CREATE OR REPLACE FUNCTION public.guard_work_revision() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE op public.operations;h public.order_state_changes;has_unit boolean;
BEGIN
 IF NEW.position IS DISTINCT FROM OLD.position THEN RAISE EXCEPTION 'work revision transition not allowed';END IF;
 SELECT EXISTS(SELECT 1 FROM public.production_units WHERE laboratory_id=NEW.laboratory_id AND work_id=NEW.id) INTO has_unit;
 IF OLD.retired_at IS NOT NULL THEN
  IF NEW.retired_at IS NOT NULL OR NEW.work_revision IS DISTINCT FROM OLD.work_revision THEN RAISE EXCEPTION 'retired work is immutable';END IF;
  IF has_unit THEN RAISE EXCEPTION 'incorporated work content is immutable';END IF;
  SELECT * INTO h FROM public.order_state_changes WHERE laboratory_id=OLD.laboratory_id AND work_id=OLD.id AND kind='restauracion_trabajo' ORDER BY at DESC,id DESC LIMIT 1;
  SELECT * INTO op FROM public.operations WHERE laboratory_id=h.laboratory_id AND actor_id=h.actor_id AND operation_id=h.operation_id AND status IS NULL AND command='restaurarTrabajoCaptura';
  IF op.operation_id IS NULL OR op.order_id IS DISTINCT FROM OLD.order_id THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='NO_AUTORIZADO',MESSAGE='NO_AUTORIZADO';END IF;
  PERFORM public.require_command_authority(OLD.laboratory_id,h.actor_id,h.operation_id,'restaurarTrabajoCaptura','ordenes.gestionar');
 ELSIF NEW.retired_at IS NULL THEN
  IF NEW.work_revision IS DISTINCT FROM OLD.work_revision+1 THEN RAISE EXCEPTION 'work revision transition not allowed';END IF;
 ELSIF NEW.work_revision IS DISTINCT FROM OLD.work_revision THEN RAISE EXCEPTION 'work revision transition not allowed';END IF;
 IF has_unit THEN
  IF NEW.retired_at IS NOT NULL THEN
   SELECT * INTO h FROM public.order_state_changes WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id AND work_id=NEW.id
     AND kind='cancelacion_trabajo' AND actor_id=NEW.retired_by AND operation_id=NEW.retire_operation_id
     AND reason_text=NEW.retire_reason ORDER BY at DESC,id DESC LIMIT 1;
   SELECT * INTO op FROM public.operations WHERE laboratory_id=h.laboratory_id AND actor_id=h.actor_id AND operation_id=h.operation_id
     AND status IS NULL AND command='cancelarTrabajoCaptura' AND order_id=NEW.order_id AND context_id=h.context_id;
   IF h.id IS NULL OR op.operation_id IS NULL OR EXISTS(SELECT 1 FROM public.production_units pu WHERE pu.laboratory_id=NEW.laboratory_id
     AND pu.work_id=NEW.id AND (pu.status<>'cancelada' OR pu.cancel_operation_id<>NEW.retire_operation_id))
   THEN RAISE EXCEPTION 'incorporated work content is immutable';END IF;
   PERFORM public.require_command_authority(NEW.laboratory_id,NEW.retired_by,NEW.retire_operation_id,'cancelarTrabajoCaptura','ordenes.cancelar');
  ELSIF NOT EXISTS(SELECT 1 FROM public.production_work_changes ch JOIN public.operations o
    ON(o.laboratory_id,o.actor_id,o.operation_id)=(ch.laboratory_id,ch.actor_id,ch.operation_id)
    WHERE ch.laboratory_id=NEW.laboratory_id AND ch.work_id=NEW.id AND ch.base_work_revision=OLD.work_revision AND ch.work_revision=NEW.work_revision
      AND o.command='cambiarTrabajoEnProduccion' AND o.status IS NULL AND o.order_id=NEW.order_id)
  THEN RAISE EXCEPTION 'incorporated work content is immutable';END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_work_revision() FROM PUBLIC;

CREATE FUNCTION public.captura_cancelar_trabajo_vigencia(lab uuid,actor uuid,operation uuid,orderid uuid,workid uuid,reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE op public.operations;h public.order_state_changes;
BEGIN
 SELECT * INTO op FROM public.operations WHERE laboratory_id=lab AND actor_id=actor AND operation_id=operation
   AND status IS NULL AND command='cancelarTrabajoCaptura' AND order_id=orderid;
 SELECT * INTO h FROM public.order_state_changes WHERE laboratory_id=lab AND order_id=orderid AND work_id=workid
   AND actor_id=actor AND operation_id=operation AND kind='cancelacion_trabajo';
 IF op.operation_id IS NULL OR h.id IS NULL OR op.context_id IS DISTINCT FROM h.context_id
   OR NOT EXISTS(SELECT 1 FROM public.works WHERE laboratory_id=lab AND order_id=orderid AND id=workid AND retired_at IS NULL)
 THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='NO_AUTORIZADO',MESSAGE='NO_AUTORIZADO';END IF;
 PERFORM public.require_command_authority(lab,actor,operation,'cancelarTrabajoCaptura','ordenes.cancelar');
 UPDATE public.works SET retired_at=clock_timestamp(),retired_by=actor,retire_reason=reason,retire_operation_id=operation
   WHERE laboratory_id=lab AND order_id=orderid AND id=workid;
END $$;
REVOKE ALL ON FUNCTION public.captura_cancelar_trabajo_vigencia(uuid,uuid,uuid,uuid,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.captura_cancelar_trabajo_vigencia(uuid,uuid,uuid,uuid,uuid,text) TO innovatech_api;

-- La cotización congelada conserva el precio anterior: una cancelación productiva
-- solo quita el trabajo de la cobertura vigente, sin mutar líneas ni cargo.
CREATE OR REPLACE FUNCTION public.capture_frozen_retirement_quote_valid(lab uuid,ord uuid,rev bigint)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM public.order_admin a JOIN public.order_quotes q
   ON(q.laboratory_id,q.order_id,q.quote_revision)=(a.laboratory_id,a.order_id,a.frozen_quote_revision)
 WHERE a.laboratory_id=lab AND a.order_id=ord AND a.frozen_at IS NOT NULL
   AND a.frozen_quote_revision=rev AND a.current_quote_revision=rev AND q.total IS NOT NULL AND q.missing_count=0
   AND EXISTS(SELECT 1 FROM public.works WHERE laboratory_id=lab AND order_id=ord AND retired_at IS NULL)
   AND NOT EXISTS(SELECT 1 FROM public.works w LEFT JOIN public.order_quote_works qw
     ON(qw.laboratory_id,qw.order_id,qw.work_id,qw.quote_revision)=(w.laboratory_id,w.order_id,w.id,rev)
     WHERE w.laboratory_id=lab AND w.order_id=ord AND w.retired_at IS NULL
       AND(qw.work_id IS NULL OR NOT public.captura_mismo_contenido_cotizable(lab,w.id,qw.work_revision,w.work_revision)))
   AND NOT EXISTS(SELECT 1 FROM public.order_quote_works qw LEFT JOIN public.works w
     ON(w.laboratory_id,w.order_id,w.id)=(qw.laboratory_id,qw.order_id,qw.work_id)
     WHERE qw.laboratory_id=lab AND qw.order_id=ord AND qw.quote_revision=rev
       AND(w.id IS NULL OR(w.retired_at IS NOT NULL AND NOT EXISTS(
         SELECT 1 FROM public.order_state_changes h JOIN public.operations op
           ON(op.laboratory_id,op.actor_id,op.operation_id)=(h.laboratory_id,h.actor_id,h.operation_id)
         WHERE h.laboratory_id=lab AND h.order_id=ord AND h.work_id=w.id
           AND h.operation_id=w.retire_operation_id
           AND ((h.kind='retiro_trabajo' AND op.command='retirarTrabajoCaptura'
               AND NOT EXISTS(SELECT 1 FROM public.production_units WHERE laboratory_id=lab AND work_id=w.id))
             OR(h.kind='cancelacion_trabajo' AND op.command='cancelarTrabajoCaptura'
               AND EXISTS(SELECT 1 FROM public.production_units WHERE laboratory_id=lab AND work_id=w.id)
               AND NOT EXISTS(SELECT 1 FROM public.production_units WHERE laboratory_id=lab AND work_id=w.id AND status<>'cancelada'))))))))
$$;
REVOKE ALL ON FUNCTION public.capture_frozen_retirement_quote_valid(uuid,uuid,bigint) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.capture_frozen_retirement_review_valid(r public.order_reviews)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM public.order_state_changes h JOIN public.operations op
   ON(op.laboratory_id,op.actor_id,op.operation_id)=(h.laboratory_id,h.actor_id,h.operation_id)
 JOIN public.order_reviews old ON(old.laboratory_id,old.order_id,old.id)=(r.laboratory_id,r.order_id,r.updates_review_id)
 JOIN public.order_admin a ON(a.laboratory_id,a.order_id)=(r.laboratory_id,r.order_id)
 WHERE h.laboratory_id=r.laboratory_id AND h.id=r.frozen_retirement_change_id AND h.order_id=r.order_id
   AND h.kind IN('retiro_trabajo','cancelacion_trabajo')
   AND h.actor_id=r.actor_id AND h.operation_id=r.operation_id AND h.order_revision=r.reviewed_order_revision
   AND ((h.kind='retiro_trabajo' AND op.command='retirarTrabajoCaptura'
     AND NOT EXISTS(SELECT 1 FROM public.production_units WHERE laboratory_id=r.laboratory_id AND work_id=h.work_id))
     OR(h.kind='cancelacion_trabajo' AND op.command='cancelarTrabajoCaptura'
     AND EXISTS(SELECT 1 FROM public.production_units WHERE laboratory_id=r.laboratory_id AND work_id=h.work_id)
     AND NOT EXISTS(SELECT 1 FROM public.production_units WHERE laboratory_id=r.laboratory_id AND work_id=h.work_id AND status<>'cancelada')))
   AND op.order_id=r.order_id AND op.context_id=h.context_id AND op.status IS NULL
   AND a.frozen_at IS NOT NULL AND a.frozen_quote_revision=r.quote_revision AND a.current_quote_revision=r.quote_revision
   AND old.quote_revision=r.quote_revision AND old.reviewed_header_revision=r.reviewed_header_revision
   AND NOT EXISTS(SELECT 1 FROM public.works w LEFT JOIN public.order_review_works rw
     ON(rw.laboratory_id,rw.review_id,rw.work_id)=(w.laboratory_id,old.id,w.id)
     LEFT JOIN public.work_admin wa ON(wa.laboratory_id,wa.work_id)=(w.laboratory_id,w.id)
     WHERE w.laboratory_id=r.laboratory_id AND w.order_id=r.order_id AND w.retired_at IS NULL
       AND(rw.work_id IS NULL OR rw.work_revision<>w.work_revision OR rw.committed_due_date IS DISTINCT FROM wa.committed_due_date))
   AND public.capture_frozen_retirement_quote_valid(r.laboratory_id,r.order_id,r.quote_revision))
$$;
REVOKE ALL ON FUNCTION public.capture_frozen_retirement_review_valid(public.order_reviews) FROM PUBLIC;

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
  IF cmd NOT IN('editarCapturaOrden','retirarTrabajoCaptura','restaurarTrabajoCaptura','cancelarTrabajoCaptura','resolverSolicitudCambioCaptura') OR cmd IS NULL OR ctx.id IS NULL OR previous.id IS DISTINCT FROM NEW.updates_review_id OR a.approved_at IS NULL OR a.review_status<>'revisada_conforme' OR(EXISTS(SELECT 1 FROM public.production_units WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id) AND NOT public.capture_frozen_retirement_review_valid(NEW)) THEN
   RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='TRANSICION_INVALIDA',MESSAGE='TRANSICION_INVALIDA';END IF;
  IF NEW.frozen_retirement_change_id IS NOT NULL AND NOT public.capture_frozen_retirement_review_valid(NEW) THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='TRANSICION_INVALIDA',MESSAGE='TRANSICION_INVALIDA';END IF;
  IF cmd='resolverSolicitudCambioCaptura' THEN
   IF NEW.update_request_id IS NULL OR NOT EXISTS(SELECT 1 FROM public.capture_change_request_applications m WHERE m.laboratory_id=NEW.laboratory_id AND m.actor_id=NEW.actor_id AND m.operation_id=NEW.operation_id AND m.order_id=NEW.order_id AND m.request_id=NEW.update_request_id AND m.context_id=ctx.id AND m.source_order_revision+1=NEW.reviewed_order_revision) THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='NO_AUTORIZADO',MESSAGE='NO_AUTORIZADO';END IF;
  ELSIF NEW.update_request_id IS NOT NULL THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='NO_AUTORIZADO',MESSAGE='NO_AUTORIZADO';END IF;
  PERFORM public.require_command_authority(NEW.laboratory_id,NEW.actor_id,NEW.operation_id,cmd,CASE WHEN cmd='cancelarTrabajoCaptura' THEN 'ordenes.cancelar' ELSE 'ordenes.revisar' END);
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
REVOKE ALL ON FUNCTION public.capture_guard_review() FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.guard_order_proof_event() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE proof public.order_proofs;previous public.order_proof_events;a public.order_admin;dentist uuid;ctx public.order_contexts;op public.operations;oldkind text;
BEGIN
 SELECT * INTO proof FROM public.order_proofs WHERE laboratory_id=NEW.laboratory_id AND id=NEW.proof_id FOR UPDATE;
 SELECT * INTO a FROM public.order_admin WHERE laboratory_id=NEW.laboratory_id AND order_id=proof.order_id FOR UPDATE;
 IF NEW.kind<>'cerrada_por_cancelacion' AND(a.cancelled_at IS NOT NULL OR a.delivered_at IS NOT NULL) THEN RAISE EXCEPTION 'ORDEN_CERRADA';END IF;
 SELECT * INTO previous FROM public.order_proof_events WHERE laboratory_id=NEW.laboratory_id AND proof_id=NEW.proof_id ORDER BY seq DESC LIMIT 1;
 oldkind:=coalesce(previous.kind,'creada');
 IF NEW.seq IS DISTINCT FROM coalesce(previous.seq,0)+1 THEN RAISE EXCEPTION 'REVISION_CAMBIO';END IF;
 IF NEW.attempt IS DISTINCT FROM (CASE WHEN NEW.kind='enviada' AND oldkind='requiere_ajuste' THEN previous.attempt+1 ELSE coalesce(previous.attempt,1) END) THEN RAISE EXCEPTION 'INTENTO_INVALIDO';END IF;
 IF NEW.kind='cerrada_por_cancelacion' THEN
  PERFORM public.require_command_authority_any(NEW.laboratory_id,NEW.actor_id,NEW.operation_id,ARRAY['cancelarOrden','cancelarOrdenCaptura','cancelarTrabajoCaptura'],'ordenes.cancelar');
  IF (a.cancelled_at IS NULL AND NOT EXISTS(SELECT 1 FROM public.order_state_changes h
    JOIN public.works w ON(w.laboratory_id,w.order_id,w.id)=(h.laboratory_id,h.order_id,h.work_id)
    JOIN public.operations o ON(o.laboratory_id,o.actor_id,o.operation_id)=(h.laboratory_id,h.actor_id,h.operation_id)
    WHERE h.laboratory_id=proof.laboratory_id AND h.order_id=proof.order_id AND h.work_id=proof.work_id
      AND h.kind='cancelacion_trabajo' AND h.actor_id=NEW.actor_id AND h.operation_id=NEW.operation_id
      AND h.context_id=NEW.context_id AND w.retired_at IS NOT NULL AND w.retire_operation_id=NEW.operation_id
      AND o.command='cancelarTrabajoCaptura' AND o.status IS NULL))
   OR oldkind IN('aprobada','cancelada','cerrada_por_cancelacion') OR NEW.channel_kind<>'laboratorio' OR NEW.channel_code IS NOT NULL OR NEW.on_behalf_dentist_id IS NOT NULL THEN RAISE EXCEPTION 'TRANSICION_INVALIDA';END IF;
  NEW.at:=clock_timestamp();RETURN NEW;
 END IF;
 IF NOT((NEW.kind='enviada' AND oldkind IN('creada','requiere_ajuste'))OR(NEW.kind='de_regreso' AND oldkind='enviada')OR(NEW.kind IN('aprobada','requiere_ajuste')AND oldkind='enviada')OR(NEW.kind='cancelada'AND oldkind NOT IN('aprobada','cancelada','cerrada_por_cancelacion')))THEN RAISE EXCEPTION 'TRANSICION_INVALIDA';END IF;
 SELECT * INTO op FROM public.operations WHERE laboratory_id=NEW.laboratory_id AND actor_id=NEW.actor_id AND operation_id=NEW.operation_id AND status IS NULL AND(command='registrarEventoPruebaCaptura' OR(command IN('guardarBorradorCaptura','convertirPresupuestoCaptura','vistaPreviaConversionPresupuesto') AND order_id=proof.order_id AND NEW.kind='cancelada' AND a.review_status='borrador' AND a.approved_at IS NULL AND NEW.channel_code IS NULL AND NEW.on_behalf_dentist_id IS NULL) OR(public.captura_plan_edicion_autorizada(NEW.laboratory_id,NEW.actor_id,NEW.operation_id,proof.order_id,NEW.context_id) AND NEW.kind='cancelada' AND coalesce(previous.kind,'creada')='creada' AND NEW.channel_code IS NULL AND NEW.on_behalf_dentist_id IS NULL));
 IF op.operation_id IS NULL THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 IF op.command IN('convertirPresupuestoCaptura','vistaPreviaConversionPresupuesto') AND op.context_id IS DISTINCT FROM NEW.context_id THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 SELECT requesting_dentist_id INTO dentist FROM public.orders o JOIN public.order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)WHERE o.laboratory_id=proof.laboratory_id AND o.id=proof.order_id;
 IF NEW.context_id IS NOT NULL THEN SELECT * INTO ctx FROM public.order_contexts WHERE laboratory_id=NEW.laboratory_id AND id=NEW.context_id AND user_id=NEW.actor_id AND active;END IF;
 IF ctx.id IS NOT NULL AND ctx.kind IN('independent_dentist','clinic_dentist','clinic_admin','clinic_staff') THEN
  IF NOT EXISTS(SELECT 1 FROM public.users WHERE laboratory_id=ctx.laboratory_id AND id=ctx.user_id AND active) OR ctx.customer_id IS DISTINCT FROM(SELECT customer_id FROM public.orders WHERE laboratory_id=proof.laboratory_id AND id=proof.order_id) THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
  IF ctx.dentist_id IS NOT NULL AND ctx.dentist_id IS DISTINCT FROM dentist THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
  IF ctx.kind='clinic_staff' AND((ctx.dentist_scope_restricted AND NOT EXISTS(SELECT 1 FROM public.order_context_dentist_scope d WHERE d.laboratory_id=ctx.laboratory_id AND d.context_id=ctx.id AND d.dentist_id=dentist))OR(ctx.branch_scope_restricted AND NOT EXISTS(SELECT 1 FROM public.order_context_branch_scope b JOIN public.orders o ON o.laboratory_id=b.laboratory_id JOIN public.order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision) WHERE b.laboratory_id=ctx.laboratory_id AND b.context_id=ctx.id AND o.id=proof.order_id AND b.branch_id=h.customer_branch_id)))THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 END IF;
 IF NEW.channel_kind='portal' THEN
  IF NEW.kind='cancelada' THEN
   IF ctx.kind IS NULL OR ctx.customer_id IS DISTINCT FROM(SELECT customer_id FROM public.orders WHERE laboratory_id=proof.laboratory_id AND id=proof.order_id) OR a.approved_at IS NOT NULL OR NOT EXISTS(SELECT 1 FROM public.order_context_grants WHERE laboratory_id=ctx.laboratory_id AND context_id=ctx.id AND permission='orders.create')THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
  ELSIF ctx.kind IS NULL OR ctx.kind NOT IN('independent_dentist','clinic_dentist') OR ctx.dentist_id IS DISTINCT FROM dentist OR NOT EXISTS(SELECT 1 FROM public.order_context_grants WHERE laboratory_id=ctx.laboratory_id AND context_id=ctx.id AND permission='orders.read') OR NEW.kind NOT IN('aprobada','requiere_ajuste') THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 ELSE
  PERFORM public.require_command_authority_any(NEW.laboratory_id,NEW.actor_id,NEW.operation_id,ARRAY['registrarEventoPruebaCaptura','guardarBorradorCaptura','convertirPresupuestoCaptura','vistaPreviaConversionPresupuesto','editarCapturaOrden','vistaPreviaEdicionCaptura','resolverSolicitudCambioCaptura'],CASE WHEN op.command IN('convertirPresupuestoCaptura','vistaPreviaConversionPresupuesto') THEN 'ordenes.crear' ELSE 'ordenes.gestionar' END);
  IF op.command NOT IN('guardarBorradorCaptura','convertirPresupuestoCaptura','vistaPreviaConversionPresupuesto') AND NOT public.captura_plan_edicion_autorizada(NEW.laboratory_id,NEW.actor_id,NEW.operation_id,proof.order_id,NEW.context_id) AND NOT EXISTS(SELECT 1 FROM public.tech_catalog_items WHERE laboratory_id=NEW.laboratory_id AND catalog_key='canales_contacto' AND code=NEW.channel_code AND active)THEN RAISE EXCEPTION 'CANAL_INVALIDO';END IF;
  IF NEW.kind IN('aprobada','requiere_ajuste')THEN
   IF NEW.on_behalf_dentist_id IS DISTINCT FROM dentist OR EXISTS(SELECT 1 FROM public.order_contexts c JOIN public.users u ON(u.laboratory_id,u.id)=(c.laboratory_id,c.user_id)WHERE c.laboratory_id=NEW.laboratory_id AND c.dentist_id=dentist AND c.active AND u.active AND c.kind IN('independent_dentist','clinic_dentist'))THEN RAISE EXCEPTION 'DENTISTA_CON_PORTAL';END IF;
  ELSIF NEW.on_behalf_dentist_id IS NOT NULL THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 END IF;
 IF NEW.channel_kind='portal' AND NEW.kind IN('aprobada','requiere_ajuste') AND NOT EXISTS(SELECT 1 FROM public.order_context_grants g WHERE g.laboratory_id=ctx.laboratory_id AND g.context_id=ctx.id AND g.permission=(CASE WHEN NEW.kind='aprobada' THEN 'proofs.approve' ELSE 'proofs.request_adjustments' END))THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 IF NEW.kind<>'cancelada' AND a.approved_at IS NULL THEN RAISE EXCEPTION 'ORDEN_NO_ACEPTADA';END IF;
 NEW.at:=clock_timestamp();RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_order_proof_event() FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.guard_capture_change_notice()RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE cmd text;ctx public.order_contexts;ord public.orders;intent public.order_contexts;cancel public.order_state_changes;head public.order_header_versions;
BEGIN
 SELECT command INTO cmd FROM public.operations WHERE laboratory_id=NEW.laboratory_id AND actor_id=NEW.actor_id AND operation_id=NEW.operation_id AND order_id=NEW.order_id AND status IS NULL;
 SELECT * INTO ctx FROM public.order_contexts WHERE laboratory_id=NEW.laboratory_id AND id=NEW.context_id AND user_id=NEW.user_id AND active;
 SELECT * INTO ord FROM public.orders WHERE laboratory_id=NEW.laboratory_id AND id=NEW.order_id;
 IF cmd IS NULL OR cmd NOT IN('editarCapturaOrden','retirarTrabajoCaptura','restaurarTrabajoCaptura','guardarCotizacionCaptura','guardarComercialCaptura','guardarUrgenciaCaptura','resolverSolicitudCambioCaptura','cancelarOrdenCaptura','cancelarTrabajoCaptura','aceptarPedidoCaptura') OR ctx.id IS NULL OR ctx.customer_id IS DISTINCT FROM ord.customer_id OR NOT EXISTS(SELECT 1 FROM public.order_context_grants WHERE laboratory_id=NEW.laboratory_id AND context_id=NEW.context_id AND permission='orders.read') OR NOT EXISTS(SELECT 1 FROM public.notifications WHERE laboratory_id=NEW.laboratory_id AND id=NEW.notification_id AND kind=CASE WHEN cmd='aceptarPedidoCaptura' THEN 'captura.pedido_aceptado' ELSE 'captura.cambio_clinica' END AND entity='orden' AND entity_id=NEW.order_id AND audience_user_id=NEW.user_id) THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='NO_AUTORIZADO',MESSAGE='NO_AUTORIZADO';END IF;
 IF cmd='aceptarPedidoCaptura' THEN
  PERFORM public.require_command_authority(NEW.laboratory_id,NEW.actor_id,NEW.operation_id,cmd,'ordenes.revisar');
  IF NEW.requires_economy OR NOT EXISTS(SELECT 1 FROM public.order_reviews r JOIN public.order_admin a ON(a.laboratory_id,a.order_id)=(r.laboratory_id,r.order_id) WHERE r.laboratory_id=NEW.laboratory_id AND r.order_id=NEW.order_id AND r.actor_id=NEW.actor_id AND r.operation_id=NEW.operation_id AND r.outcome='conforme' AND a.approved_at IS NOT NULL AND a.cancelled_at IS NULL) THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='NO_AUTORIZADO',MESSAGE='NO_AUTORIZADO';END IF;
 END IF;
 SELECT * INTO cancel FROM public.order_state_changes WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id AND actor_id=NEW.actor_id AND operation_id=NEW.operation_id AND kind=CASE WHEN cmd='cancelarTrabajoCaptura' THEN 'cancelacion_trabajo' ELSE 'cancelacion' END;
 IF cmd IN('cancelarOrdenCaptura','cancelarTrabajoCaptura') OR(cmd='resolverSolicitudCambioCaptura' AND cancel.id IS NOT NULL) THEN
  PERFORM public.require_command_authority(NEW.laboratory_id,NEW.actor_id,NEW.operation_id,cmd,'ordenes.cancelar');
  SELECT * INTO intent FROM public.order_contexts WHERE laboratory_id=NEW.laboratory_id AND id=(SELECT context_id FROM public.operations WHERE laboratory_id=NEW.laboratory_id AND actor_id=NEW.actor_id AND operation_id=NEW.operation_id) AND user_id=NEW.actor_id AND active;
  SELECT * INTO head FROM public.order_header_versions WHERE laboratory_id=ord.laboratory_id AND order_id=ord.id AND header_revision=ord.header_revision;
  IF cancel.id IS NULL OR cancel.side<>'laboratorio' OR intent.kind NOT IN('lab_staff','lab_admin','technician') OR intent.id IS NULL OR NEW.requires_economy OR ctx.kind NOT IN('clinic_admin','clinic_staff','clinic_dentist','independent_dentist') OR NOT EXISTS(SELECT 1 FROM public.users WHERE laboratory_id=NEW.laboratory_id AND id=NEW.user_id AND active) OR NOT EXISTS(SELECT 1 FROM public.order_admin a WHERE a.laboratory_id=NEW.laboratory_id AND a.order_id=NEW.order_id
   AND a.discarded_at IS NULL AND(a.review_status<>'borrador' OR a.published_at IS NOT NULL)
   AND ((cmd='cancelarTrabajoCaptura' AND a.cancelled_at IS NULL AND a.approved_at IS NOT NULL
     AND EXISTS(SELECT 1 FROM public.works w WHERE w.laboratory_id=cancel.laboratory_id AND w.order_id=cancel.order_id
       AND w.id=cancel.work_id AND w.retired_at IS NOT NULL AND w.retire_operation_id=cancel.operation_id
       AND EXISTS(SELECT 1 FROM public.production_units u WHERE u.laboratory_id=w.laboratory_id AND u.work_id=w.id)
       AND NOT EXISTS(SELECT 1 FROM public.production_units u WHERE u.laboratory_id=w.laboratory_id AND u.work_id=w.id AND u.status<>'cancelada')))
     OR(cmd<>'cancelarTrabajoCaptura' AND a.cancelled_at IS NOT NULL AND a.cancel_reason=cancel.reason_text))) OR NOT EXISTS(SELECT 1 FROM public.notifications WHERE laboratory_id=NEW.laboratory_id AND id=NEW.notification_id AND body=cancel.reason_text) OR NOT EXISTS(SELECT 1 FROM public.customers cu WHERE cu.laboratory_id=NEW.laboratory_id AND cu.id=ord.customer_id AND cu.active AND(cu.kind<>'clinic' OR EXISTS(SELECT 1 FROM public.customer_portal_settings ps WHERE(ps.laboratory_id,ps.customer_id)=(cu.laboratory_id,cu.id) AND ps.capture_confirmed_at IS NOT NULL AND 'ordenes'=ANY(ps.visibility) AND(NOT EXISTS(SELECT 1 FROM public.order_admin budget WHERE budget.laboratory_id=ord.laboratory_id AND budget.order_id=ord.id AND budget.review_status='borrador' AND budget.published_at IS NOT NULL) OR ps.budget_visibility='todos' OR(ps.budget_visibility='designada' AND ps.budget_user_id=NEW.user_id))))) THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='NO_AUTORIZADO',MESSAGE='NO_AUTORIZADO';END IF;
  IF(ctx.kind='clinic_dentist' AND(ctx.dentist_id IS DISTINCT FROM head.requesting_dentist_id OR NOT EXISTS(SELECT 1 FROM public.customer_dentists cd JOIN public.dentists d ON(d.laboratory_id,d.id)=(cd.laboratory_id,cd.dentist_id) WHERE cd.laboratory_id=ctx.laboratory_id AND cd.customer_id=ctx.customer_id AND cd.dentist_id=ctx.dentist_id AND cd.active AND d.active))) OR(ctx.kind='independent_dentist' AND NOT EXISTS(SELECT 1 FROM public.customer_dentists cd JOIN public.dentists d ON(d.laboratory_id,d.id)=(cd.laboratory_id,cd.dentist_id) WHERE cd.laboratory_id=ctx.laboratory_id AND cd.customer_id=ctx.customer_id AND cd.dentist_id=ctx.dentist_id AND cd.active AND d.active)) OR(ctx.kind='clinic_staff' AND((ctx.dentist_scope_restricted AND NOT EXISTS(SELECT 1 FROM public.order_context_dentist_scope ds WHERE(ds.laboratory_id,ds.context_id,ds.dentist_id)=(ctx.laboratory_id,ctx.id,head.requesting_dentist_id))) OR(ctx.branch_scope_restricted AND NOT EXISTS(SELECT 1 FROM public.order_context_branch_scope bs WHERE(bs.laboratory_id,bs.context_id,bs.branch_id)=(ctx.laboratory_id,ctx.id,head.customer_branch_id))))) THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='NO_AUTORIZADO',MESSAGE='NO_AUTORIZADO';END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_capture_change_notice() FROM PUBLIC;
