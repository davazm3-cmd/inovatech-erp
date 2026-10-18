ALTER TABLE public.order_context_grants DROP CONSTRAINT order_context_grants_permission_check;
ALTER TABLE public.order_context_grants ADD CONSTRAINT order_context_grants_permission_check CHECK(permission IN('orders.create','orders.read','orders.economy.read','payments.manual.record','payments.manual.delegate','proofs.approve','proofs.request_adjustments'));
CREATE FUNCTION public.guard_proof_context_grant() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF NEW.permission IN('proofs.approve','proofs.request_adjustments')AND NOT EXISTS(SELECT 1 FROM public.order_contexts c WHERE c.laboratory_id=NEW.laboratory_id AND c.id=NEW.context_id AND c.kind IN('independent_dentist','clinic_dentist')AND c.dentist_id IS NOT NULL)THEN RAISE EXCEPTION 'NO_AUTORIZADO: only requesting dentist context may receive proof grants';END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_proof_context_grant() FROM PUBLIC;
CREATE TRIGGER guard_proof_context_grant BEFORE INSERT OR UPDATE ON public.order_context_grants FOR EACH ROW EXECUTE FUNCTION public.guard_proof_context_grant();
-- R136-143: plan por trabajo, sin versiones, precios ni fechas compromiso.
CREATE TABLE public.order_proofs(
 laboratory_id uuid NOT NULL,id uuid NOT NULL,order_id uuid NOT NULL,work_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN('catalogo','otro')),proof_catalog text,proof_code text,other_text text,name text NOT NULL,
 plan_order smallint NOT NULL CHECK(plan_order>0),created_by uuid NOT NULL,context_id uuid,operation_id uuid NOT NULL,at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id),UNIQUE(laboratory_id,order_id,id),
 FOREIGN KEY(laboratory_id,order_id) REFERENCES public.orders(laboratory_id,id),
 FOREIGN KEY(laboratory_id,work_id) REFERENCES public.works(laboratory_id,id),
 FOREIGN KEY(laboratory_id,proof_catalog,proof_code) REFERENCES public.tech_catalog_items(laboratory_id,catalog_key,code),
 FOREIGN KEY(laboratory_id,created_by,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,context_id) REFERENCES public.order_contexts(laboratory_id,id),
 CHECK((kind='catalogo' AND proof_catalog='pruebas' AND proof_code IS NOT NULL AND other_text IS NULL) OR(kind='otro' AND proof_catalog IS NULL AND proof_code IS NULL AND name='Otro' AND other_text IS NOT NULL AND (char_length(btrim(other_text))+char_length(regexp_replace(btrim(other_text),U&'[^\+010000-\+10FFFF]','','g'))) BETWEEN 1 AND 100))
);
CREATE INDEX proofs_work_plan ON public.order_proofs(laboratory_id,work_id,plan_order,id);
CREATE INDEX proofs_order ON public.order_proofs(laboratory_id,order_id,id);
CREATE INDEX proofs_actor_op ON public.order_proofs(laboratory_id,created_by,operation_id);
CREATE INDEX proofs_context ON public.order_proofs(laboratory_id,context_id);
CREATE INDEX proofs_catalog ON public.order_proofs(laboratory_id,proof_catalog,proof_code);
CREATE TRIGGER immutable_proof BEFORE UPDATE OR DELETE ON public.order_proofs FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE TABLE public.order_proof_events(
 laboratory_id uuid NOT NULL,id uuid NOT NULL,proof_id uuid NOT NULL,seq bigint NOT NULL CHECK(seq>0),
 kind text NOT NULL CHECK(kind IN('enviada','de_regreso','aprobada','requiere_ajuste','cancelada','cerrada_por_cancelacion')),
 attempt integer NOT NULL CHECK(attempt>0),note text CHECK((char_length(btrim(note))+char_length(regexp_replace(btrim(note),U&'[^\+010000-\+10FFFF]','','g'))) BETWEEN 1 AND 500),
 channel_kind text NOT NULL CHECK(channel_kind IN('portal','laboratorio')),channel_catalog text,channel_code text,
 actor_id uuid NOT NULL,on_behalf_dentist_id uuid,context_id uuid,operation_id uuid NOT NULL,at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id),UNIQUE(laboratory_id,proof_id,seq),
 FOREIGN KEY(laboratory_id,proof_id) REFERENCES public.order_proofs(laboratory_id,id),
 FOREIGN KEY(laboratory_id,actor_id,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,on_behalf_dentist_id) REFERENCES public.dentists(laboratory_id,id),
 FOREIGN KEY(laboratory_id,context_id) REFERENCES public.order_contexts(laboratory_id,id),
 FOREIGN KEY(laboratory_id,channel_catalog,channel_code) REFERENCES public.tech_catalog_items(laboratory_id,catalog_key,code),
 CHECK(kind NOT IN('requiere_ajuste','cancelada') OR note IS NOT NULL),
 CHECK((channel_kind='portal' AND channel_catalog IS NULL AND channel_code IS NULL AND on_behalf_dentist_id IS NULL)OR(channel_kind='laboratorio' AND((channel_catalog='canales_contacto' AND channel_code IS NOT NULL)OR(kind IN('cancelada','cerrada_por_cancelacion') AND channel_catalog IS NULL AND channel_code IS NULL))))
);
CREATE INDEX proof_events_actor_op ON public.order_proof_events(laboratory_id,actor_id,operation_id);
CREATE INDEX proof_events_context ON public.order_proof_events(laboratory_id,context_id);
CREATE INDEX proof_events_channel ON public.order_proof_events(laboratory_id,channel_catalog,channel_code);
CREATE INDEX proof_events_dentist ON public.order_proof_events(laboratory_id,on_behalf_dentist_id);
CREATE TRIGGER immutable_proof_event BEFORE UPDATE OR DELETE ON public.order_proof_events FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE FUNCTION public.guard_order_proof() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE w public.works;o public.orders;a public.order_admin;t public.tech_catalog_items;p jsonb;active_count bigint;ctx public.order_contexts;op public.operations;
BEGIN
 SELECT * INTO w FROM public.works WHERE laboratory_id=NEW.laboratory_id AND id=NEW.work_id FOR UPDATE;
 SELECT * INTO o FROM public.orders WHERE laboratory_id=NEW.laboratory_id AND id=NEW.order_id;
 SELECT * INTO a FROM public.order_admin WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id FOR UPDATE;
 IF w.id IS NULL OR w.order_id IS DISTINCT FROM NEW.order_id OR w.retired_at IS NOT NULL THEN RAISE EXCEPTION 'TRABAJO_NO_VIGENTE';END IF;
 IF a.cancelled_at IS NOT NULL OR a.delivered_at IS NOT NULL THEN RAISE EXCEPTION 'ORDEN_CERRADA';END IF;
 SELECT * INTO op FROM public.operations WHERE laboratory_id=NEW.laboratory_id AND actor_id=NEW.created_by AND operation_id=NEW.operation_id AND status IS NULL;
 IF op.command IS NULL OR op.command NOT IN('guardarBorradorCaptura','editarCapturaOrden','agregarPruebaCaptura') THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 IF NEW.context_id IS NOT NULL THEN SELECT * INTO ctx FROM public.order_contexts WHERE laboratory_id=NEW.laboratory_id AND id=NEW.context_id AND user_id=NEW.created_by AND active;END IF;
 IF ctx.id IS NULL OR ctx.kind IN('lab_staff','lab_admin','technician') THEN
  PERFORM public.require_command_authority_any(NEW.laboratory_id,NEW.created_by,NEW.operation_id,ARRAY[op.command],'ordenes.gestionar');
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
REVOKE ALL ON FUNCTION public.guard_order_proof() FROM PUBLIC;
CREATE TRIGGER guard_order_proof BEFORE INSERT ON public.order_proofs FOR EACH ROW EXECUTE FUNCTION public.guard_order_proof();
CREATE FUNCTION public.guard_order_proof_event() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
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
 SELECT * INTO op FROM public.operations WHERE laboratory_id=NEW.laboratory_id AND actor_id=NEW.actor_id AND operation_id=NEW.operation_id AND status IS NULL AND(command='registrarEventoPruebaCaptura' OR(command='guardarBorradorCaptura' AND order_id=proof.order_id AND NEW.kind='cancelada' AND a.review_status='borrador' AND a.approved_at IS NULL AND NEW.channel_code IS NULL AND NEW.on_behalf_dentist_id IS NULL));
 IF op.operation_id IS NULL THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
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
  PERFORM public.require_command_authority_any(NEW.laboratory_id,NEW.actor_id,NEW.operation_id,ARRAY['registrarEventoPruebaCaptura','guardarBorradorCaptura'],'ordenes.gestionar');
  IF op.command<>'guardarBorradorCaptura' AND NOT EXISTS(SELECT 1 FROM public.tech_catalog_items WHERE laboratory_id=NEW.laboratory_id AND catalog_key='canales_contacto' AND code=NEW.channel_code AND active)THEN RAISE EXCEPTION 'CANAL_INVALIDO';END IF;
  IF NEW.kind IN('aprobada','requiere_ajuste')THEN
   IF NEW.on_behalf_dentist_id IS DISTINCT FROM dentist OR EXISTS(SELECT 1 FROM public.order_contexts c JOIN public.users u ON(u.laboratory_id,u.id)=(c.laboratory_id,c.user_id)WHERE c.laboratory_id=NEW.laboratory_id AND c.dentist_id=dentist AND c.active AND u.active AND c.kind IN('independent_dentist','clinic_dentist'))THEN RAISE EXCEPTION 'DENTISTA_CON_PORTAL';END IF;
  ELSIF NEW.on_behalf_dentist_id IS NOT NULL THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 END IF;
 IF NEW.channel_kind='portal' AND NEW.kind IN('aprobada','requiere_ajuste') AND NOT EXISTS(SELECT 1 FROM public.order_context_grants g WHERE g.laboratory_id=ctx.laboratory_id AND g.context_id=ctx.id AND g.permission=(CASE WHEN NEW.kind='aprobada' THEN 'proofs.approve' ELSE 'proofs.request_adjustments' END))THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 IF NEW.kind<>'cancelada' AND a.approved_at IS NULL THEN RAISE EXCEPTION 'ORDEN_NO_ACEPTADA';END IF;
 NEW.at:=clock_timestamp();RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_order_proof_event() FROM PUBLIC;
CREATE TRIGGER guard_order_proof_event BEFORE INSERT ON public.order_proof_events FOR EACH ROW EXECUTE FUNCTION public.guard_order_proof_event();
GRANT SELECT,INSERT ON public.order_proofs,public.order_proof_events TO innovatech_api;
INSERT INTO public.commands(name)VALUES('agregarPruebaCaptura'),('registrarEventoPruebaCaptura');
