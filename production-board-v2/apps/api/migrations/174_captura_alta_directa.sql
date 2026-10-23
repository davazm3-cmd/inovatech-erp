-- CA-161: medios preparados antes del alta directa, sin cabecera ni trabajos.
INSERT INTO public.commands(name) VALUES
 ('prepararAltaCaptura'),('subirArchivoPreparadoCaptura'),('agregarEnlacePreparadoCaptura'),('descartarPreparacionCaptura'),('altaDirectaCaptura'),('cotizarAltaAceptacionCaptura')
ON CONFLICT DO NOTHING;

CREATE TABLE public.capture_preparations(
 laboratory_id uuid NOT NULL,id uuid NOT NULL,actor_id uuid NOT NULL,context_id uuid NOT NULL,
 customer_id uuid NOT NULL,requesting_dentist_id uuid NOT NULL,operation_id uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),expires_at timestamptz NOT NULL,
 consumed_at timestamptz,discarded_at timestamptz,order_id uuid,
 PRIMARY KEY(laboratory_id,id),
 FOREIGN KEY(laboratory_id,actor_id,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,context_id) REFERENCES public.order_contexts(laboratory_id,id),
 FOREIGN KEY(laboratory_id,customer_id,requesting_dentist_id) REFERENCES public.customer_dentists(laboratory_id,customer_id,dentist_id),
 FOREIGN KEY(laboratory_id,order_id) REFERENCES public.orders(laboratory_id,id),
 CHECK(expires_at>created_at),CHECK((consumed_at IS NULL)=(order_id IS NULL)),
 CHECK(consumed_at IS NULL OR discarded_at IS NULL)
);
CREATE INDEX capture_preparations_actor ON public.capture_preparations(laboratory_id,actor_id,context_id,expires_at);
CREATE INDEX capture_preparations_expiry ON public.capture_preparations(laboratory_id,expires_at) WHERE consumed_at IS NULL;
CREATE TABLE public.capture_prepared_files(
 laboratory_id uuid NOT NULL,preparation_id uuid NOT NULL,id uuid NOT NULL,
 file_name text NOT NULL CHECK(length(btrim(file_name)) BETWEEN 1 AND 200 AND file_name !~ '[/\\]'),
 media_type text NOT NULL,byte_size integer NOT NULL CHECK(byte_size BETWEEN 1 AND 62914560),
 sha256 text NOT NULL CHECK(sha256 ~ '^[0-9a-f]{64}$'),
 visibility text NOT NULL CHECK(visibility IN('compartida','comercial','interna')),
 category text,upload_operation_id uuid NOT NULL,uploaded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id),UNIQUE(laboratory_id,preparation_id,id),
 FOREIGN KEY(laboratory_id,preparation_id) REFERENCES public.capture_preparations(laboratory_id,id)
);
CREATE INDEX capture_prepared_files_batch ON public.capture_prepared_files(laboratory_id,preparation_id,uploaded_at,id);
CREATE TABLE public.capture_prepared_file_contents(
 laboratory_id uuid NOT NULL,preparation_id uuid NOT NULL,attachment_id uuid NOT NULL,content bytea NOT NULL,
 PRIMARY KEY(laboratory_id,attachment_id),
 FOREIGN KEY(laboratory_id,preparation_id,attachment_id) REFERENCES public.capture_prepared_files(laboratory_id,preparation_id,id),
 CHECK(octet_length(content) BETWEEN 1 AND 62914560)
);
CREATE INDEX capture_prepared_contents_batch ON public.capture_prepared_file_contents(laboratory_id,preparation_id);
CREATE TABLE public.capture_prepared_links(
 laboratory_id uuid NOT NULL,preparation_id uuid NOT NULL,id uuid NOT NULL,
 url text NOT NULL CHECK(char_length(url) BETWEEN 1 AND 2048),
 upload_operation_id uuid NOT NULL,added_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id),UNIQUE(laboratory_id,preparation_id,id),
 FOREIGN KEY(laboratory_id,preparation_id) REFERENCES public.capture_preparations(laboratory_id,id)
);
CREATE INDEX capture_prepared_links_batch ON public.capture_prepared_links(laboratory_id,preparation_id,added_at,id);
CREATE FUNCTION public.capture_preparation_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' OR ROW(NEW.laboratory_id,NEW.id,NEW.actor_id,NEW.context_id,NEW.customer_id,NEW.requesting_dentist_id,NEW.operation_id,NEW.created_at,NEW.expires_at)
  IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.actor_id,OLD.context_id,OLD.customer_id,OLD.requesting_dentist_id,OLD.operation_id,OLD.created_at,OLD.expires_at)
  OR OLD.consumed_at IS NOT NULL OR OLD.discarded_at IS NOT NULL
  OR NOT ((NEW.consumed_at IS NOT NULL AND NEW.order_id IS NOT NULL AND NEW.discarded_at IS NULL)
   OR (NEW.discarded_at IS NOT NULL AND NEW.consumed_at IS NULL AND NEW.order_id IS NULL))
 THEN RAISE EXCEPTION 'PREPARACION_INMUTABLE';END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.capture_preparation_guard() FROM PUBLIC;
CREATE TRIGGER capture_preparation_guard BEFORE UPDATE OR DELETE ON public.capture_preparations
 FOR EACH ROW EXECUTE FUNCTION public.capture_preparation_guard();
CREATE TRIGGER immutable_capture_prepared_files BEFORE UPDATE OR DELETE ON public.capture_prepared_files
 FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE TRIGGER immutable_capture_prepared_links BEFORE UPDATE OR DELETE ON public.capture_prepared_links
 FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE FUNCTION public.capture_prepared_content_delete_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.capture_preparations p WHERE p.laboratory_id=OLD.laboratory_id AND p.id=OLD.preparation_id
  AND (p.consumed_at IS NOT NULL OR p.discarded_at IS NOT NULL OR p.expires_at<=clock_timestamp()))
 THEN RAISE EXCEPTION 'PREPARACION_VIGENTE';END IF;
 RETURN OLD;
END $$;
REVOKE ALL ON FUNCTION public.capture_prepared_content_delete_guard() FROM PUBLIC;
CREATE TRIGGER capture_prepared_content_delete_guard BEFORE DELETE ON public.capture_prepared_file_contents
 FOR EACH ROW EXECUTE FUNCTION public.capture_prepared_content_delete_guard();
GRANT SELECT,INSERT ON public.capture_preparations,public.capture_prepared_files,public.capture_prepared_links,public.capture_prepared_file_contents TO innovatech_api;
GRANT UPDATE(consumed_at,discarded_at,order_id) ON public.capture_preparations TO innovatech_api;
GRANT DELETE ON public.capture_prepared_file_contents TO innovatech_api;

CREATE TRIGGER health_record_change AFTER INSERT OR UPDATE OR DELETE ON public.capture_preparations
 FOR EACH ROW EXECUTE FUNCTION public.health_record_change();
ALTER TABLE public.capture_preparations ENABLE ALWAYS TRIGGER health_record_change;
CREATE TRIGGER health_record_truncate AFTER TRUNCATE ON public.capture_preparations
 FOR EACH STATEMENT EXECUTE FUNCTION public.health_record_change();
ALTER TABLE public.capture_preparations ENABLE ALWAYS TRIGGER health_record_truncate;
CREATE TRIGGER health_record_change AFTER INSERT OR UPDATE OR DELETE ON public.capture_prepared_files
 FOR EACH ROW EXECUTE FUNCTION public.health_record_change();
ALTER TABLE public.capture_prepared_files ENABLE ALWAYS TRIGGER health_record_change;
CREATE TRIGGER health_record_truncate AFTER TRUNCATE ON public.capture_prepared_files
 FOR EACH STATEMENT EXECUTE FUNCTION public.health_record_change();
ALTER TABLE public.capture_prepared_files ENABLE ALWAYS TRIGGER health_record_truncate;
CREATE TRIGGER health_record_change AFTER INSERT OR UPDATE OR DELETE ON public.capture_prepared_file_contents
 FOR EACH ROW EXECUTE FUNCTION public.health_record_change();
ALTER TABLE public.capture_prepared_file_contents ENABLE ALWAYS TRIGGER health_record_change;
CREATE TRIGGER health_record_truncate AFTER TRUNCATE ON public.capture_prepared_file_contents
 FOR EACH STATEMENT EXECUTE FUNCTION public.health_record_change();
ALTER TABLE public.capture_prepared_file_contents ENABLE ALWAYS TRIGGER health_record_truncate;
CREATE TRIGGER health_record_change AFTER INSERT OR UPDATE OR DELETE ON public.capture_prepared_links
 FOR EACH ROW EXECUTE FUNCTION public.health_record_change();
ALTER TABLE public.capture_prepared_links ENABLE ALWAYS TRIGGER health_record_change;
CREATE TRIGGER health_record_truncate AFTER TRUNCATE ON public.capture_prepared_links
 FOR EACH STATEMENT EXECUTE FUNCTION public.health_record_change();
ALTER TABLE public.capture_prepared_links ENABLE ALWAYS TRIGGER health_record_truncate;

-- La cotización interna de «registrar y aceptar» exige revisión, sin conceder
-- al actor acceso general a importes ni a órdenes de otros autores.
CREATE OR REPLACE FUNCTION public.capture_guard_new_quote() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE a public.order_admin;actual bigint;schema text;cmd text;
BEGIN
 SELECT * INTO a FROM public.order_admin WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id FOR UPDATE;
 SELECT capture_schema INTO schema FROM public.orders WHERE laboratory_id=NEW.laboratory_id AND id=NEW.order_id;
 IF NEW.kind='legado' THEN
  IF schema='captura-v1' THEN RAISE EXCEPTION 'LEGADO_NO_PERMITIDO';END IF;RETURN NEW;
 END IF;
 IF a.frozen_at IS NOT NULL THEN RAISE EXCEPTION 'PRECIO_CONGELADO';END IF;
 IF a.cancelled_at IS NOT NULL OR a.delivered_at IS NOT NULL THEN RAISE EXCEPTION 'ORDEN_CERRADA';END IF;
 SELECT coalesce(max(quote_revision),0)+1 INTO actual FROM public.order_quotes WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id;
 IF NEW.quote_revision<>actual THEN RAISE EXCEPTION 'REVISION_CAMBIO';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.operations o WHERE o.laboratory_id=NEW.laboratory_id AND o.actor_id=NEW.created_by
  AND o.operation_id=NEW.operation_id AND o.status IS NULL)
  OR NOT EXISTS(SELECT 1 FROM public.order_contexts oc
   WHERE oc.laboratory_id=NEW.laboratory_id AND oc.id=NEW.context_id AND oc.user_id=NEW.created_by AND oc.active)
 THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 IF NEW.kind='aceptada_portal' AND (NEW.accepted_by<>NEW.created_by OR NEW.accepted_context_id<>NEW.context_id)
 THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 SELECT command INTO cmd FROM public.operations WHERE laboratory_id=NEW.laboratory_id AND actor_id=NEW.created_by AND operation_id=NEW.operation_id;
 IF NEW.kind<>'aceptada_portal' THEN
  IF cmd='crearRepeticionCaptura' THEN
   PERFORM public.require_command_authority(NEW.laboratory_id,NEW.created_by,NEW.operation_id,cmd,'ordenes.crear');
   IF NOT EXISTS(SELECT 1 FROM public.order_repetitions r WHERE r.laboratory_id=NEW.laboratory_id AND r.order_id=NEW.order_id AND r.created_by=NEW.created_by AND r.context_id=NEW.context_id AND r.operation_id=NEW.operation_id) THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
  ELSIF cmd='cotizarAltaAceptacionCaptura' THEN
   PERFORM public.require_command_authority(NEW.laboratory_id,NEW.created_by,NEW.operation_id,cmd,'ordenes.revisar');
   IF NEW.kind<>'guardada' OR NOT EXISTS(
    SELECT 1 FROM public.operations op JOIN public.orders ord
     ON(ord.laboratory_id,ord.id)=(op.laboratory_id,op.order_id)
     JOIN public.order_admin adm
     ON(adm.laboratory_id,adm.order_id)=(ord.laboratory_id,ord.id)
     JOIN public.order_contexts ctx ON(ctx.laboratory_id,ctx.id)=(ord.laboratory_id,NEW.context_id)
    WHERE op.laboratory_id=NEW.laboratory_id AND op.actor_id=NEW.created_by
     AND op.operation_id=NEW.operation_id AND op.order_id=NEW.order_id
     AND op.context_id=NEW.context_id AND op.status IS NULL
     AND ord.captured_by=NEW.created_by AND ord.submitted_at IS NULL
     AND adm.review_status='borrador' AND adm.published_at IS NULL
     AND (ctx.customer_id=ord.customer_id OR (ctx.kind='lab_staff' AND ctx.capture_duty='reception' AND ctx.customer_id IS NULL))
     AND ctx.kind IN('lab_staff','lab_admin','technician')
   ) THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
  ELSE
   BEGIN PERFORM public.require_command_authority(NEW.laboratory_id,NEW.created_by,NEW.operation_id,cmd,'ordenes.economia');
   EXCEPTION WHEN OTHERS THEN PERFORM public.require_command_authority(NEW.laboratory_id,NEW.created_by,NEW.operation_id,cmd,'finanzas.leer');END;
  END IF;
 ELSIF NOT EXISTS(SELECT 1 FROM public.order_contexts oc JOIN public.orders o ON(o.laboratory_id,o.customer_id)=(oc.laboratory_id,oc.customer_id)
  JOIN public.order_context_grants cg ON(cg.laboratory_id,cg.context_id)=(oc.laboratory_id,oc.id)
  WHERE oc.laboratory_id=NEW.laboratory_id AND oc.id=NEW.context_id AND o.id=NEW.order_id
   AND oc.kind IN('independent_dentist','clinic_admin') AND cg.permission='orders.economy.read')
 THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 RETURN NEW;
END $$;

-- CA-161: permiso de captura para pruebas de borrador privado.
CREATE FUNCTION public.capture_initial_lab_draft_authorized(lab uuid,actor uuid,operation uuid,ord uuid,context uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT EXISTS(
  SELECT 1 FROM public.operations op
  JOIN public.orders o ON(o.laboratory_id,o.id)=(op.laboratory_id,ord)
  JOIN public.order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)
  JOIN public.order_contexts ctx ON(ctx.laboratory_id,ctx.id)=(op.laboratory_id,context)
  WHERE op.laboratory_id=lab AND op.actor_id=actor AND op.operation_id=operation
   AND op.command='guardarBorradorCaptura' AND op.status IS NULL
   AND op.context_id=context AND op.customer_id=o.customer_id
   AND op.capture_schema='captura-v1'
   AND ctx.user_id=actor AND ctx.active AND ctx.kind='lab_staff'
   AND ctx.capture_duty='reception'
   AND (ctx.customer_id=o.customer_id OR ctx.customer_id IS NULL)
   AND o.captured_by=actor AND o.capture_context_id=context
   AND o.capture_schema='captura-v1' AND o.submitted_at IS NULL
   AND a.review_status='borrador' AND a.published_at IS NULL
   AND a.discarded_at IS NULL AND a.cancelled_at IS NULL
   AND EXISTS(SELECT 1 FROM public.order_context_grants g
    WHERE g.laboratory_id=lab AND g.context_id=context AND g.permission='orders.create')
 );
$$;
REVOKE ALL ON FUNCTION public.capture_initial_lab_draft_authorized(uuid,uuid,uuid,uuid,uuid) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.guard_order_proof() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE w public.works;o public.orders;a public.order_admin;t public.tech_catalog_items;p jsonb;active_count bigint;ctx public.order_contexts;op public.operations;
BEGIN
 SELECT * INTO w FROM public.works WHERE laboratory_id=NEW.laboratory_id AND id=NEW.work_id FOR UPDATE;
 SELECT * INTO o FROM public.orders WHERE laboratory_id=NEW.laboratory_id AND id=NEW.order_id;
 SELECT * INTO a FROM public.order_admin WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id FOR UPDATE;
 IF w.id IS NULL OR w.order_id IS DISTINCT FROM NEW.order_id OR w.retired_at IS NOT NULL THEN RAISE EXCEPTION 'TRABAJO_NO_VIGENTE';END IF;
 IF a.cancelled_at IS NOT NULL OR a.delivered_at IS NOT NULL THEN RAISE EXCEPTION 'ORDEN_CERRADA';END IF;
 SELECT * INTO op FROM public.operations WHERE laboratory_id=NEW.laboratory_id AND actor_id=NEW.created_by AND operation_id=NEW.operation_id AND status IS NULL;
 IF op.command IS NULL OR op.command NOT IN('guardarBorradorCaptura','editarCapturaOrden','agregarPruebaCaptura','vistaPreviaNuevoPedidoPortal','crearRepeticionCaptura','convertirPresupuestoCaptura','vistaPreviaConversionPresupuesto','vistaPreviaEdicionCaptura','resolverSolicitudCambioCaptura') THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 IF op.command='crearRepeticionCaptura' AND NOT EXISTS(SELECT 1 FROM public.order_repetitions r WHERE r.laboratory_id=NEW.laboratory_id AND r.order_id=NEW.order_id AND r.created_by=NEW.created_by AND r.context_id=NEW.context_id AND r.operation_id=NEW.operation_id) THEN RAISE EXCEPTION 'NO_AUTORIZADO' USING ERRCODE='23514',CONSTRAINT='NO_AUTORIZADO';END IF;
 IF op.command IN('convertirPresupuestoCaptura','vistaPreviaConversionPresupuesto') AND(op.order_id IS DISTINCT FROM NEW.order_id OR op.context_id IS DISTINCT FROM NEW.context_id) THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 IF op.command='vistaPreviaNuevoPedidoPortal'AND(op.context_id IS DISTINCT FROM NEW.context_id OR op.customer_id IS DISTINCT FROM o.customer_id OR op.capture_schema IS DISTINCT FROM 'captura-v1')THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 IF op.command IN('editarCapturaOrden','vistaPreviaEdicionCaptura','resolverSolicitudCambioCaptura') AND NOT public.captura_plan_edicion_autorizada(NEW.laboratory_id,NEW.created_by,NEW.operation_id,NEW.order_id,NEW.context_id) THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 IF NEW.context_id IS NOT NULL THEN SELECT * INTO ctx FROM public.order_contexts WHERE laboratory_id=NEW.laboratory_id AND id=NEW.context_id AND user_id=NEW.created_by AND active;END IF;
 IF ctx.id IS NULL OR ctx.kind IN('lab_staff','lab_admin','technician') THEN
  PERFORM public.require_command_authority_any(NEW.laboratory_id,NEW.created_by,NEW.operation_id,ARRAY[op.command],CASE WHEN op.command IN('crearRepeticionCaptura','convertirPresupuestoCaptura','vistaPreviaConversionPresupuesto') OR public.capture_initial_lab_draft_authorized(NEW.laboratory_id,NEW.created_by,NEW.operation_id,NEW.order_id,NEW.context_id) THEN 'ordenes.crear' ELSE 'ordenes.gestionar' END);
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
  PERFORM public.require_command_authority_any(NEW.laboratory_id,NEW.actor_id,NEW.operation_id,ARRAY['registrarEventoPruebaCaptura','guardarBorradorCaptura','convertirPresupuestoCaptura','vistaPreviaConversionPresupuesto','editarCapturaOrden','vistaPreviaEdicionCaptura','resolverSolicitudCambioCaptura'],CASE WHEN op.command IN('convertirPresupuestoCaptura','vistaPreviaConversionPresupuesto') OR (NEW.kind='cancelada' AND public.capture_initial_lab_draft_authorized(NEW.laboratory_id,NEW.actor_id,NEW.operation_id,proof.order_id,NEW.context_id)) THEN 'ordenes.crear' ELSE 'ordenes.gestionar' END);
  IF op.command NOT IN('guardarBorradorCaptura','convertirPresupuestoCaptura','vistaPreviaConversionPresupuesto') AND NOT public.captura_plan_edicion_autorizada(NEW.laboratory_id,NEW.actor_id,NEW.operation_id,proof.order_id,NEW.context_id) AND NOT EXISTS(SELECT 1 FROM public.tech_catalog_items WHERE laboratory_id=NEW.laboratory_id AND catalog_key='canales_contacto' AND code=NEW.channel_code AND active)THEN RAISE EXCEPTION 'CANAL_INVALIDO';END IF;
  IF NEW.kind IN('aprobada','requiere_ajuste')THEN
   IF NEW.on_behalf_dentist_id IS DISTINCT FROM dentist OR EXISTS(SELECT 1 FROM public.order_contexts c JOIN public.users u ON(u.laboratory_id,u.id)=(c.laboratory_id,c.user_id)WHERE c.laboratory_id=NEW.laboratory_id AND c.dentist_id=dentist AND c.active AND u.active AND c.kind IN('independent_dentist','clinic_dentist'))THEN RAISE EXCEPTION 'DENTISTA_CON_PORTAL';END IF;
  ELSIF NEW.on_behalf_dentist_id IS NOT NULL THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 END IF;
 IF NEW.channel_kind='portal' AND NEW.kind IN('aprobada','requiere_ajuste') AND NOT EXISTS(SELECT 1 FROM public.order_context_grants g WHERE g.laboratory_id=ctx.laboratory_id AND g.context_id=ctx.id AND g.permission=(CASE WHEN NEW.kind='aprobada' THEN 'proofs.approve' ELSE 'proofs.request_adjustments' END))THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 IF NEW.kind<>'cancelada' AND a.approved_at IS NULL THEN RAISE EXCEPTION 'ORDEN_NO_ACEPTADA';END IF;
 NEW.at:=clock_timestamp();RETURN NEW;
END $$;
