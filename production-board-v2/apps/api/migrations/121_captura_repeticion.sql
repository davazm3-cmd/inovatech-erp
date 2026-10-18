-- R202-204. Una orden nueva real, ligada a entregas; sin reglas de cobro de fábrica.
INSERT INTO public.commands(name) VALUES('crearRepeticionCaptura');
CREATE TABLE public.order_repetitions(
 laboratory_id uuid NOT NULL,order_id uuid NOT NULL,original_order_id uuid NOT NULL,
 reason_catalog text NOT NULL DEFAULT 'motivos_repeticion' CHECK(reason_catalog='motivos_repeticion'),reason_code text NOT NULL,
 reason_label text NOT NULL,reason_text text CHECK(length(reason_text)<=500),
 charge_treatment text NOT NULL CHECK(charge_treatment IN('cobro_completo','sin_cargo','descuento')),
 discount_pct numeric(7,4),settings_scope text NOT NULL DEFAULT 'ordenes.repeticion' CHECK(settings_scope='ordenes.repeticion'),settings_revision bigint NOT NULL,
 nonconformity_id uuid,rework_id uuid,created_by uuid NOT NULL,context_id uuid NOT NULL,operation_id uuid NOT NULL,
 at timestamptz NOT NULL DEFAULT clock_timestamp(),PRIMARY KEY(laboratory_id,order_id),
 UNIQUE(laboratory_id,order_id,original_order_id),CHECK(order_id<>original_order_id),
 CHECK((charge_treatment='descuento' AND discount_pct IS NOT NULL AND discount_pct>0 AND discount_pct<=100) OR(charge_treatment<>'descuento' AND discount_pct IS NULL)),
 FOREIGN KEY(laboratory_id,order_id) REFERENCES public.orders(laboratory_id,id),
 FOREIGN KEY(laboratory_id,original_order_id) REFERENCES public.orders(laboratory_id,id),
 FOREIGN KEY(laboratory_id,reason_catalog,reason_code) REFERENCES public.tech_catalog_items(laboratory_id,catalog_key,code),
 FOREIGN KEY(laboratory_id,nonconformity_id) REFERENCES public.nonconformities(laboratory_id,id),
 FOREIGN KEY(laboratory_id,rework_id) REFERENCES public.reworks(laboratory_id,id),
 FOREIGN KEY(laboratory_id,context_id) REFERENCES public.order_contexts(laboratory_id,id),
 FOREIGN KEY(laboratory_id,created_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,settings_scope,settings_revision) REFERENCES public.settings_versions(laboratory_id,scope,revision)
);
CREATE TABLE public.order_repetition_works(
 laboratory_id uuid NOT NULL,order_id uuid NOT NULL,original_order_id uuid NOT NULL,original_work_id uuid NOT NULL,
 original_work_revision bigint NOT NULL,new_work_id uuid NOT NULL,
 PRIMARY KEY(laboratory_id,order_id,original_work_id),UNIQUE(laboratory_id,order_id,new_work_id),
 FOREIGN KEY(laboratory_id,order_id,original_order_id) REFERENCES public.order_repetitions(laboratory_id,order_id,original_order_id),
 FOREIGN KEY(laboratory_id,original_order_id,original_work_id) REFERENCES public.works(laboratory_id,order_id,id),
 FOREIGN KEY(laboratory_id,original_work_id,original_work_revision) REFERENCES public.work_versions(laboratory_id,work_id,work_revision),
 FOREIGN KEY(laboratory_id,order_id,new_work_id) REFERENCES public.works(laboratory_id,order_id,id)
);
CREATE TRIGGER immutable_order_repetition BEFORE UPDATE OR DELETE ON public.order_repetitions FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE TRIGGER immutable_order_repetition_work BEFORE UPDATE OR DELETE ON public.order_repetition_works FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE FUNCTION public.capture_guard_repetition() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE source public.orders;target public.orders;source_admin public.order_admin;ctx public.order_contexts;motif public.tech_catalog_items;policy jsonb;source_key text;target_key text;
BEGIN
 PERFORM public.require_command_authority(NEW.laboratory_id,NEW.created_by,NEW.operation_id,'crearRepeticionCaptura','ordenes.crear');
 SELECT * INTO source FROM public.orders WHERE laboratory_id=NEW.laboratory_id AND id=NEW.original_order_id FOR SHARE;
 SELECT * INTO target FROM public.orders WHERE laboratory_id=NEW.laboratory_id AND id=NEW.order_id;
 SELECT * INTO source_admin FROM public.order_admin WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.original_order_id FOR SHARE;
 SELECT * INTO ctx FROM public.order_contexts WHERE laboratory_id=NEW.laboratory_id AND id=NEW.context_id AND user_id=NEW.created_by AND active;
 IF ctx.id IS NULL OR ctx.kind<>'lab_staff' OR NOT EXISTS(SELECT 1 FROM public.order_context_grants WHERE laboratory_id=ctx.laboratory_id AND context_id=ctx.id AND permission='orders.create')
  OR(ctx.customer_id IS NOT NULL AND ctx.customer_id IS DISTINCT FROM source.customer_id)
  OR(ctx.customer_id IS NULL AND ctx.capture_duty IS DISTINCT FROM 'reception')
  OR target.capture_context_id IS DISTINCT FROM NEW.context_id OR target.captured_by IS DISTINCT FROM NEW.created_by
  OR target.capture_schema IS DISTINCT FROM 'captura-v1' THEN
  RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='NO_AUTORIZADO',MESSAGE='NO_AUTORIZADO';END IF;
 IF source_admin.cancelled_at IS NOT NULL THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='ORDEN_CANCELADA',MESSAGE='ORDEN_CANCELADA';END IF;
 SELECT patient_comparison_key INTO source_key FROM public.order_header_versions WHERE laboratory_id=source.laboratory_id AND order_id=source.id AND header_revision=source.header_revision;
 SELECT patient_comparison_key INTO target_key FROM public.order_header_versions WHERE laboratory_id=target.laboratory_id AND order_id=target.id AND header_revision=target.header_revision;
 IF source.customer_id IS DISTINCT FROM target.customer_id OR source_key IS DISTINCT FROM target_key THEN
  RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='PACIENTE_INCOMPATIBLE',MESSAGE='PACIENTE_INCOMPATIBLE';END IF;
 SELECT * INTO motif FROM public.tech_catalog_items WHERE laboratory_id=NEW.laboratory_id AND catalog_key='motivos_repeticion' AND code=NEW.reason_code AND active;
 IF motif.id IS NULL OR motif.attributes->>'causa' NOT IN('laboratorio','clinica','paciente') OR motif.attributes->>'causa' IS NULL THEN
  RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='MOTIVO_REPETICION_INVALIDO',MESSAGE='MOTIVO_REPETICION_INVALIDO';END IF;
 SELECT p.value INTO policy FROM public.settings_versions v JOIN public.settings_current sc
 ON(sc.laboratory_id,sc.scope,sc.revision)=(v.laboratory_id,v.scope,v.revision)
 CROSS JOIN LATERAL jsonb_array_elements(v.payload->'motivos') AS p(value)
 WHERE v.laboratory_id=NEW.laboratory_id AND v.scope='ordenes.repeticion' AND v.revision=NEW.settings_revision AND p.value->>'codigo'=NEW.reason_code;
 IF policy IS NULL OR policy->>'trato' IS DISTINCT FROM NEW.charge_treatment OR (policy->>'pct')::numeric IS DISTINCT FROM NEW.discount_pct THEN
  RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='CONFIGURACION_PENDIENTE',MESSAGE='CONFIGURACION_PENDIENTE';END IF;
 IF NEW.nonconformity_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.nonconformities WHERE laboratory_id=NEW.laboratory_id AND id=NEW.nonconformity_id AND order_id=NEW.original_order_id)
  OR NEW.rework_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.reworks WHERE laboratory_id=NEW.laboratory_id AND id=NEW.rework_id AND order_id=NEW.original_order_id) THEN
  RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='ORIGEN_CALIDAD_INVALIDO',MESSAGE='ORIGEN_CALIDAD_INVALIDO';END IF;
 NEW.reason_label:=motif.label;NEW.at:=clock_timestamp();RETURN NEW;
EXCEPTION WHEN raise_exception THEN
 IF SQLERRM LIKE 'NO_AUTORIZADO:%' THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='NO_AUTORIZADO',MESSAGE='NO_AUTORIZADO';END IF;RAISE;
END $$;
REVOKE ALL ON FUNCTION public.capture_guard_repetition() FROM PUBLIC;
CREATE TRIGGER capture_guard_repetition BEFORE INSERT ON public.order_repetitions FOR EACH ROW EXECUTE FUNCTION public.capture_guard_repetition();
CREATE FUNCTION public.capture_guard_repetition_work() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.works w WHERE w.laboratory_id=NEW.laboratory_id AND w.id=NEW.original_work_id AND w.retired_at IS NULL AND w.work_revision=NEW.original_work_revision)
 OR NOT EXISTS(SELECT 1 FROM public.production_units pu WHERE pu.laboratory_id=NEW.laboratory_id AND pu.work_id=NEW.original_work_id AND pu.status='entregada')
 OR EXISTS(SELECT 1 FROM public.production_units pu WHERE pu.laboratory_id=NEW.laboratory_id AND pu.work_id=NEW.original_work_id AND pu.status NOT IN('entregada','cancelada')) THEN
  RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='TRABAJO_NO_ENTREGADO',MESSAGE='TRABAJO_NO_ENTREGADO';END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.capture_guard_repetition_work() FROM PUBLIC;
CREATE TRIGGER capture_guard_repetition_work BEFORE INSERT ON public.order_repetition_works FOR EACH ROW EXECUTE FUNCTION public.capture_guard_repetition_work();
CREATE FUNCTION public.capture_complete_repetition() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE ord uuid:=NEW.order_id;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.order_repetition_works WHERE laboratory_id=NEW.laboratory_id AND order_id=ord)
 OR EXISTS(SELECT 1 FROM public.works w WHERE w.laboratory_id=NEW.laboratory_id AND w.order_id=ord AND w.retired_at IS NULL
  AND NOT EXISTS(SELECT 1 FROM public.order_repetition_works r WHERE r.laboratory_id=w.laboratory_id AND r.order_id=w.order_id AND r.new_work_id=w.id)) THEN
  RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='REPETICION_INCOMPLETA',MESSAGE='REPETICION_INCOMPLETA';END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.capture_complete_repetition() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER capture_complete_repetition AFTER INSERT ON public.order_repetitions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.capture_complete_repetition();
GRANT SELECT,INSERT ON public.order_repetitions,public.order_repetition_works TO innovatech_api;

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
  AND o.operation_id=NEW.operation_id AND o.status IS NULL) OR NOT EXISTS(SELECT 1 FROM public.order_contexts oc
  WHERE oc.laboratory_id=NEW.laboratory_id AND oc.id=NEW.context_id AND oc.user_id=NEW.created_by AND oc.active)
 THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 IF NEW.kind='aceptada_portal' AND (NEW.accepted_by<>NEW.created_by OR NEW.accepted_context_id<>NEW.context_id)
 THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 SELECT command INTO cmd FROM public.operations WHERE laboratory_id=NEW.laboratory_id AND actor_id=NEW.created_by AND operation_id=NEW.operation_id;
 IF NEW.kind<>'aceptada_portal' THEN
  IF cmd='crearRepeticionCaptura' THEN
   PERFORM public.require_command_authority(NEW.laboratory_id,NEW.created_by,NEW.operation_id,cmd,'ordenes.crear');
   IF NOT EXISTS(SELECT 1 FROM public.order_repetitions r WHERE r.laboratory_id=NEW.laboratory_id AND r.order_id=NEW.order_id AND r.created_by=NEW.created_by AND r.context_id=NEW.context_id AND r.operation_id=NEW.operation_id) THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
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

CREATE OR REPLACE FUNCTION public.guard_order_proof() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE w public.works;o public.orders;a public.order_admin;t public.tech_catalog_items;p jsonb;active_count bigint;ctx public.order_contexts;op public.operations;
BEGIN
 SELECT * INTO w FROM public.works WHERE laboratory_id=NEW.laboratory_id AND id=NEW.work_id FOR UPDATE;
 SELECT * INTO o FROM public.orders WHERE laboratory_id=NEW.laboratory_id AND id=NEW.order_id;
 SELECT * INTO a FROM public.order_admin WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id FOR UPDATE;
 IF w.id IS NULL OR w.order_id IS DISTINCT FROM NEW.order_id OR w.retired_at IS NOT NULL THEN RAISE EXCEPTION 'TRABAJO_NO_VIGENTE';END IF;
 IF a.cancelled_at IS NOT NULL OR a.delivered_at IS NOT NULL THEN RAISE EXCEPTION 'ORDEN_CERRADA';END IF;
 SELECT * INTO op FROM public.operations WHERE laboratory_id=NEW.laboratory_id AND actor_id=NEW.created_by AND operation_id=NEW.operation_id AND status IS NULL;
 IF op.command IS NULL OR op.command NOT IN('guardarBorradorCaptura','editarCapturaOrden','agregarPruebaCaptura','crearRepeticionCaptura') THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 IF op.command='crearRepeticionCaptura' AND NOT EXISTS(SELECT 1 FROM public.order_repetitions r WHERE r.laboratory_id=NEW.laboratory_id AND r.order_id=NEW.order_id AND r.created_by=NEW.created_by AND r.context_id=NEW.context_id AND r.operation_id=NEW.operation_id) THEN RAISE EXCEPTION 'NO_AUTORIZADO' USING ERRCODE='23514',CONSTRAINT='NO_AUTORIZADO';END IF;
 IF NEW.context_id IS NOT NULL THEN SELECT * INTO ctx FROM public.order_contexts WHERE laboratory_id=NEW.laboratory_id AND id=NEW.context_id AND user_id=NEW.created_by AND active;END IF;
 IF ctx.id IS NULL OR ctx.kind IN('lab_staff','lab_admin','technician') THEN
  PERFORM public.require_command_authority_any(NEW.laboratory_id,NEW.created_by,NEW.operation_id,ARRAY[op.command],CASE WHEN op.command='crearRepeticionCaptura' THEN 'ordenes.crear' ELSE 'ordenes.gestionar' END);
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

CREATE OR REPLACE FUNCTION public.guard_capture_state_change() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE cmd text;ctx public.order_contexts;ord public.orders;admin_rev bigint;
BEGIN
 SELECT command INTO cmd FROM public.operations WHERE laboratory_id=NEW.laboratory_id AND actor_id=NEW.actor_id AND operation_id=NEW.operation_id AND status IS NULL;
 IF cmd IS NULL OR NOT ((NEW.kind='publicacion' AND cmd='publicarPresupuestoCaptura')
  OR(NEW.kind='envio' AND cmd IN('enviarBorradorCaptura','enviarOrden','registrarOrdenCaptura','convertirPresupuestoCaptura','crearRepeticionCaptura'))
  OR(NEW.kind='descarte' AND cmd='descartarBorradorCaptura') OR(NEW.kind='restauracion' AND cmd='restaurarBorradorCaptura')
  OR(NEW.kind='cancelacion' AND cmd IN('cancelarOrden','cancelarOrdenCaptura')) OR(NEW.kind='descancelacion' AND cmd IN('descancelarOrden','descancelarOrdenCaptura'))
  OR(NEW.kind='retiro_trabajo' AND cmd IN('retirarTrabajo','retirarTrabajoCaptura')) OR(NEW.kind='cancelacion_trabajo' AND cmd IN('cancelarTrabajo','cancelarTrabajoCaptura'))
  OR(NEW.kind='restauracion_trabajo' AND cmd IN('restaurarTrabajo','restaurarTrabajoCaptura')))
 THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='capture_state_command',MESSAGE='La historia exige una operación reservada para esta intención.';END IF;
 IF cmd='crearRepeticionCaptura' AND NOT EXISTS(SELECT 1 FROM public.order_repetitions r WHERE r.laboratory_id=NEW.laboratory_id AND r.order_id=NEW.order_id AND r.created_by=NEW.actor_id AND r.context_id=NEW.context_id AND r.operation_id=NEW.operation_id) THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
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

-- References remain on the original; neither storage content nor attachment ownership is copied.
CREATE OR REPLACE FUNCTION public.capture_require_sent_items() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE o public.orders;
BEGIN
 SELECT * INTO o FROM public.orders WHERE laboratory_id=NEW.laboratory_id AND id=NEW.id;
 IF o.capture_schema='captura-v1' AND o.submitted_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.order_sent_items WHERE laboratory_id=o.laboratory_id AND order_id=o.id AND header_revision=o.header_revision)
 AND NOT EXISTS(SELECT 1 FROM public.order_scan_links l WHERE l.laboratory_id=o.laboratory_id AND l.order_id=o.id AND l.withdrawn_at IS NULL AND NOT EXISTS(SELECT 1 FROM public.order_scan_links n WHERE n.laboratory_id=l.laboratory_id AND n.replaces_link_id=l.id))
 AND NOT EXISTS(SELECT 1 FROM public.attachments a LEFT JOIN LATERAL(SELECT kind FROM public.attachment_withdrawals w WHERE w.laboratory_id=a.laboratory_id AND w.attachment_id=a.id ORDER BY seq DESC LIMIT 1)last ON true WHERE a.laboratory_id=o.laboratory_id AND a.entity='orden' AND a.entity_id=o.id AND a.category='escaneo' AND NOT coalesce(last.kind='retiro',a.withdrawn_at IS NOT NULL))
 AND NOT EXISTS(SELECT 1 FROM public.order_repetitions r WHERE r.laboratory_id=o.laboratory_id AND r.order_id=o.id
 AND (EXISTS(SELECT 1 FROM public.order_scan_links l WHERE l.laboratory_id=r.laboratory_id AND l.order_id=r.original_order_id AND l.withdrawn_at IS NULL AND NOT EXISTS(SELECT 1 FROM public.order_scan_links n WHERE n.laboratory_id=l.laboratory_id AND n.replaces_link_id=l.id))
 OR EXISTS(SELECT 1 FROM public.attachments a LEFT JOIN LATERAL(SELECT kind FROM public.attachment_withdrawals w WHERE w.laboratory_id=a.laboratory_id AND w.attachment_id=a.id ORDER BY seq DESC LIMIT 1)last ON true WHERE a.laboratory_id=r.laboratory_id AND a.entity='orden' AND a.entity_id=r.original_order_id AND a.category='escaneo' AND NOT coalesce(last.kind='retiro',a.withdrawn_at IS NOT NULL))))
 THEN RAISE EXCEPTION 'ELEMENTO_REQUERIDO' USING ERRCODE='23514',CONSTRAINT='capture_sent_item_required';END IF;
 RETURN NULL;
END $$;
