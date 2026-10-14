-- R233. Opaque, session-bound server references to the quote actually previewed.
INSERT INTO public.commands(name) VALUES('vistaPreviaConversionPresupuesto');
CREATE TABLE public.capture_quote_previews(
 laboratory_id uuid NOT NULL,reference_hash text NOT NULL CHECK(reference_hash~'^[0-9a-f]{64}$'),
 order_id uuid NOT NULL,source_order_revision bigint NOT NULL,actor_id uuid NOT NULL,context_id uuid NOT NULL,session_hash text NOT NULL,
 clinical_hash text NOT NULL CHECK(clinical_hash~'^[0-9a-f]{64}$'),financial_hash text NOT NULL CHECK(financial_hash~'^[0-9a-f]{64}$'),
 financial_snapshot jsonb NOT NULL CHECK(jsonb_typeof(financial_snapshot)='object'),operation_id uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),expires_at timestamptz NOT NULL,
 PRIMARY KEY(laboratory_id,reference_hash),
 FOREIGN KEY(laboratory_id,order_id) REFERENCES public.orders(laboratory_id,id),
 FOREIGN KEY(laboratory_id,context_id) REFERENCES public.order_contexts(laboratory_id,id),
 FOREIGN KEY(laboratory_id,actor_id,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(session_hash) REFERENCES public.sessions(token_hash));
CREATE TRIGGER immutable_capture_quote_preview BEFORE UPDATE OR DELETE ON public.capture_quote_previews FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE FUNCTION public.capture_guard_quote_preview() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE ctx public.order_contexts;s public.sessions;o public.orders;
BEGIN
 SELECT * INTO ctx FROM public.order_contexts WHERE laboratory_id=NEW.laboratory_id AND id=NEW.context_id AND user_id=NEW.actor_id AND active;
 SELECT * INTO s FROM public.sessions WHERE token_hash=NEW.session_hash AND laboratory_id=NEW.laboratory_id AND user_id=NEW.actor_id AND NOT revoked AND expires_at>clock_timestamp();
 SELECT * INTO o FROM public.orders WHERE laboratory_id=NEW.laboratory_id AND id=NEW.order_id;
 IF ctx.id IS NULL OR ctx.kind NOT IN('clinic_admin','independent_dentist') OR ctx.customer_id IS DISTINCT FROM o.customer_id OR s.token_hash IS NULL
 OR NOT EXISTS(SELECT 1 FROM public.order_context_grants WHERE laboratory_id=ctx.laboratory_id AND context_id=ctx.id AND permission='orders.economy.read')
 OR NOT EXISTS(SELECT 1 FROM public.operations WHERE laboratory_id=NEW.laboratory_id AND actor_id=NEW.actor_id AND operation_id=NEW.operation_id AND command='vistaPreviaConversionPresupuesto' AND status IS NULL)
 THEN RAISE EXCEPTION 'NO_AUTORIZADO' USING ERRCODE='23514',CONSTRAINT='NO_AUTORIZADO';END IF;
 IF o.revision<>NEW.source_order_revision THEN RAISE EXCEPTION 'REVISION_CAMBIO' USING ERRCODE='23514',CONSTRAINT='REVISION_CAMBIO';END IF;
 NEW.created_at:=clock_timestamp();NEW.expires_at:=s.expires_at;RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.capture_guard_quote_preview() FROM PUBLIC;
CREATE TRIGGER capture_guard_quote_preview BEFORE INSERT ON public.capture_quote_previews FOR EACH ROW EXECUTE FUNCTION public.capture_guard_quote_preview();
GRANT SELECT,INSERT ON public.capture_quote_previews TO innovatech_api;

-- Native proof-plan operations under the same closed conversion intent; all preview writes roll back.
CREATE OR REPLACE FUNCTION public.guard_order_proof() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE w public.works;o public.orders;a public.order_admin;t public.tech_catalog_items;p jsonb;active_count bigint;ctx public.order_contexts;op public.operations;
BEGIN
 SELECT * INTO w FROM public.works WHERE laboratory_id=NEW.laboratory_id AND id=NEW.work_id FOR UPDATE;
 SELECT * INTO o FROM public.orders WHERE laboratory_id=NEW.laboratory_id AND id=NEW.order_id;
 SELECT * INTO a FROM public.order_admin WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id FOR UPDATE;
 IF w.id IS NULL OR w.order_id IS DISTINCT FROM NEW.order_id OR w.retired_at IS NOT NULL THEN RAISE EXCEPTION 'TRABAJO_NO_VIGENTE';END IF;
 IF a.cancelled_at IS NOT NULL OR a.delivered_at IS NOT NULL THEN RAISE EXCEPTION 'ORDEN_CERRADA';END IF;
 SELECT * INTO op FROM public.operations WHERE laboratory_id=NEW.laboratory_id AND actor_id=NEW.created_by AND operation_id=NEW.operation_id AND status IS NULL;
 IF op.command IS NULL OR op.command NOT IN('guardarBorradorCaptura','editarCapturaOrden','agregarPruebaCaptura','crearRepeticionCaptura','convertirPresupuestoCaptura','vistaPreviaConversionPresupuesto') THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 IF op.command='crearRepeticionCaptura' AND NOT EXISTS(SELECT 1 FROM public.order_repetitions r WHERE r.laboratory_id=NEW.laboratory_id AND r.order_id=NEW.order_id AND r.created_by=NEW.created_by AND r.context_id=NEW.context_id AND r.operation_id=NEW.operation_id) THEN RAISE EXCEPTION 'NO_AUTORIZADO' USING ERRCODE='23514',CONSTRAINT='NO_AUTORIZADO';END IF;
 IF op.command IN('convertirPresupuestoCaptura','vistaPreviaConversionPresupuesto') AND(op.order_id IS DISTINCT FROM NEW.order_id OR op.context_id IS DISTINCT FROM NEW.context_id) THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 IF NEW.context_id IS NOT NULL THEN SELECT * INTO ctx FROM public.order_contexts WHERE laboratory_id=NEW.laboratory_id AND id=NEW.context_id AND user_id=NEW.created_by AND active;END IF;
 IF ctx.id IS NULL OR ctx.kind IN('lab_staff','lab_admin','technician') THEN
  PERFORM public.require_command_authority_any(NEW.laboratory_id,NEW.created_by,NEW.operation_id,ARRAY[op.command],CASE WHEN op.command IN('crearRepeticionCaptura','convertirPresupuestoCaptura','vistaPreviaConversionPresupuesto') THEN 'ordenes.crear' ELSE 'ordenes.gestionar' END);
 ELSE
  IF ctx.customer_id IS DISTINCT FROM o.customer_id OR NOT EXISTS(SELECT 1 FROM public.order_context_grants WHERE laboratory_id=ctx.laboratory_id AND context_id=ctx.id AND permission='orders.create') OR a.approved_at IS NOT NULL THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
  IF ctx.dentist_id IS NOT NULL AND ctx.dentist_id IS DISTINCT FROM(SELECT requesting_dentist_id FROM public.order_header_versions WHERE laboratory_id=o.laboratory_id AND order_id=o.id AND header_revision=o.header_revision) THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
  IF ctx.kind='clinic_staff' AND((ctx.dentist_scope_restricted AND NOT EXISTS(SELECT 1 FROM public.order_context_dentist_scope d JOIN public.order_header_versions h ON h.laboratory_id=d.laboratory_id AND h.order_id=o.id AND h.header_revision=o.header_revision WHERE d.laboratory_id=ctx.laboratory_id AND d.context_id=ctx.id AND d.dentist_id=h.requesting_dentist_id))OR(ctx.branch_scope_restricted AND NOT EXISTS(SELECT 1 FROM public.order_context_branch_scope b JOIN public.order_header_versions h ON h.laboratory_id=b.laboratory_id AND h.order_id=o.id AND h.header_revision=o.header_revision WHERE b.laboratory_id=ctx.laboratory_id AND b.context_id=ctx.id AND b.branch_id=h.customer_branch_id)))THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;

 END IF;
 SELECT v.payload INTO p FROM public.settings_current c JOIN public.settings_versions v ON(v.laboratory_id,v.scope,v.revision)=(c.laboratory_id,c.scope,c.revision)WHERE c.laboratory_id=NEW.laboratory_id AND c.scope='ordenes.pruebas';
 IF NEW.kind='otro' AND(p IS NULL OR p->>'admite_otro' IS NULL) THEN RAISE EXCEPTION 'CONFIGURACION_PENDIENTE';END IF;
 IF NEW.kind='otro' AND NOT(p->>'admite_otro')::boolean THEN RAISE EXCEPTION 'OTRO_NO_ADMITIDO';END IF;
 SELECT count(*) INTO active_count FROM public.order_proofs f WHERE f.laboratory_id=NEW.laboratory_id AND f.work_id=NEW.work_id AND coalesce((SELECT e.kind FROM public.order_proof_events e WHERE e.laboratory_id=f.laboratory_id AND e.proof_id=f.id ORDER BY e.seq DESC LIMIT 1),'creada')NOT IN('cancelada','cerrada_por_cancelacion');
 IF p->>'maximo_por_trabajo' IS NOT NULL AND active_count >=(p->>'maximo_por_trabajo')::integer THEN RAISE EXCEPTION 'LIMITE_PRUEBAS';END IF;
 IF NEW.kind='catalogo' THEN
  SELECT * INTO t FROM public.tech_catalog_items WHERE laboratory_id=NEW.laboratory_id AND catalog_key='pruebas' AND code=NEW.proof_code;
  IF NOT coalesce(t.active,false) OR NOT EXISTS(SELECT 1 FROM public.work_versions v JOIN public.catalog_items i ON(i.laboratory_id,i.id)=(v.laboratory_id,v.catalog_item_id) WHERE v.laboratory_id=w.laboratory_id AND v.work_id=w.id AND v.work_revision=w.work_revision AND t.attributes->'tipos_trabajo' ? i.category)THEN RAISE EXCEPTION 'PRUEBA_NO_VALIDA';END IF;
  NEW.name:=t.label;
 END IF;
 NEW.at:=clock_timestamp();RETURN NEW;
END $$;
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
  PERFORM public.require_command_authority_any(NEW.laboratory_id,NEW.actor_id,NEW.operation_id,ARRAY['cancelarOrden','cancelarOrdenCaptura'],'ordenes.cancelar');
  IF a.cancelled_at IS NULL OR oldkind IN('aprobada','cancelada','cerrada_por_cancelacion') OR NEW.channel_kind<>'laboratorio' OR NEW.channel_code IS NOT NULL OR NEW.on_behalf_dentist_id IS NOT NULL THEN RAISE EXCEPTION 'TRANSICION_INVALIDA';END IF;
  NEW.at:=clock_timestamp();RETURN NEW;
 END IF;
 IF NOT((NEW.kind='enviada' AND oldkind IN('creada','requiere_ajuste'))OR(NEW.kind='de_regreso' AND oldkind='enviada')OR(NEW.kind IN('aprobada','requiere_ajuste')AND oldkind='enviada')OR(NEW.kind='cancelada'AND oldkind NOT IN('aprobada','cancelada','cerrada_por_cancelacion')))THEN RAISE EXCEPTION 'TRANSICION_INVALIDA';END IF;
 SELECT * INTO op FROM public.operations WHERE laboratory_id=NEW.laboratory_id AND actor_id=NEW.actor_id AND operation_id=NEW.operation_id AND status IS NULL AND(command='registrarEventoPruebaCaptura' OR(command IN('guardarBorradorCaptura','convertirPresupuestoCaptura','vistaPreviaConversionPresupuesto') AND order_id=proof.order_id AND NEW.kind='cancelada' AND a.review_status='borrador' AND a.approved_at IS NULL AND NEW.channel_code IS NULL AND NEW.on_behalf_dentist_id IS NULL));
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
  PERFORM public.require_command_authority_any(NEW.laboratory_id,NEW.actor_id,NEW.operation_id,ARRAY['registrarEventoPruebaCaptura','guardarBorradorCaptura','convertirPresupuestoCaptura','vistaPreviaConversionPresupuesto'],CASE WHEN op.command IN('convertirPresupuestoCaptura','vistaPreviaConversionPresupuesto') THEN 'ordenes.crear' ELSE 'ordenes.gestionar' END);
  IF op.command NOT IN('guardarBorradorCaptura','convertirPresupuestoCaptura','vistaPreviaConversionPresupuesto') AND NOT EXISTS(SELECT 1 FROM public.tech_catalog_items WHERE laboratory_id=NEW.laboratory_id AND catalog_key='canales_contacto' AND code=NEW.channel_code AND active)THEN RAISE EXCEPTION 'CANAL_INVALIDO';END IF;
  IF NEW.kind IN('aprobada','requiere_ajuste')THEN
   IF NEW.on_behalf_dentist_id IS DISTINCT FROM dentist OR EXISTS(SELECT 1 FROM public.order_contexts c JOIN public.users u ON(u.laboratory_id,u.id)=(c.laboratory_id,c.user_id)WHERE c.laboratory_id=NEW.laboratory_id AND c.dentist_id=dentist AND c.active AND u.active AND c.kind IN('independent_dentist','clinic_dentist'))THEN RAISE EXCEPTION 'DENTISTA_CON_PORTAL';END IF;
  ELSIF NEW.on_behalf_dentist_id IS NOT NULL THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 END IF;
 IF NEW.channel_kind='portal' AND NEW.kind IN('aprobada','requiere_ajuste') AND NOT EXISTS(SELECT 1 FROM public.order_context_grants g WHERE g.laboratory_id=ctx.laboratory_id AND g.context_id=ctx.id AND g.permission=(CASE WHEN NEW.kind='aprobada' THEN 'proofs.approve' ELSE 'proofs.request_adjustments' END))THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 IF NEW.kind<>'cancelada' AND a.approved_at IS NULL THEN RAISE EXCEPTION 'ORDEN_NO_ACEPTADA';END IF;
 NEW.at:=clock_timestamp();RETURN NEW;
END $$;
