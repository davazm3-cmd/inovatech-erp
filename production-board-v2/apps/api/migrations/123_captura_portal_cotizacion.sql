-- R233: referencia previa a la primera orden; no FK a una orden fantasma.
INSERT INTO public.commands(name)VALUES('vistaPreviaNuevoPedidoPortal'),('vistaPreviaCostoEnvioPortal');
CREATE TABLE public.capture_new_order_quote_previews(
 laboratory_id uuid NOT NULL,reference_hash text NOT NULL CHECK(reference_hash~'^[0-9a-f]{64}$'),
 order_id uuid CHECK(order_id IS NULL),customer_id uuid NOT NULL,requesting_dentist_id uuid NOT NULL,
 actor_id uuid NOT NULL,context_id uuid NOT NULL,session_hash text NOT NULL,
 clinical_hash text NOT NULL CHECK(clinical_hash~'^[0-9a-f]{64}$'),financial_hash text NOT NULL CHECK(financial_hash~'^[0-9a-f]{64}$'),
 financial_snapshot jsonb NOT NULL CHECK(jsonb_typeof(financial_snapshot)='object'),operation_id uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),expires_at timestamptz NOT NULL,
 PRIMARY KEY(laboratory_id,reference_hash),
 FOREIGN KEY(laboratory_id,customer_id)REFERENCES public.customers(laboratory_id,id),
 FOREIGN KEY(laboratory_id,requesting_dentist_id)REFERENCES public.dentists(laboratory_id,id),
 FOREIGN KEY(laboratory_id,context_id)REFERENCES public.order_contexts(laboratory_id,id),
 FOREIGN KEY(laboratory_id,actor_id,operation_id)REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(session_hash)REFERENCES public.sessions(token_hash)
);
CREATE INDEX new_order_previews_customer ON public.capture_new_order_quote_previews(laboratory_id,customer_id);
CREATE INDEX new_order_previews_dentist ON public.capture_new_order_quote_previews(laboratory_id,requesting_dentist_id);
CREATE INDEX new_order_previews_context ON public.capture_new_order_quote_previews(laboratory_id,context_id);
CREATE INDEX new_order_previews_actor ON public.capture_new_order_quote_previews(laboratory_id,actor_id,operation_id);
CREATE INDEX new_order_previews_session ON public.capture_new_order_quote_previews(session_hash);
CREATE TRIGGER immutable_new_order_preview BEFORE UPDATE OR DELETE ON public.capture_new_order_quote_previews FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE FUNCTION public.capture_guard_new_order_preview()RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE ctx public.order_contexts;s public.sessions;op public.operations;
BEGIN
 SELECT * INTO ctx FROM public.order_contexts WHERE laboratory_id=NEW.laboratory_id AND id=NEW.context_id AND user_id=NEW.actor_id AND active;
 SELECT * INTO s FROM public.sessions WHERE token_hash=NEW.session_hash AND laboratory_id=NEW.laboratory_id AND user_id=NEW.actor_id AND NOT revoked AND expires_at>clock_timestamp();
 SELECT * INTO op FROM public.operations WHERE laboratory_id=NEW.laboratory_id AND actor_id=NEW.actor_id AND operation_id=NEW.operation_id AND command IN('vistaPreviaNuevoPedidoPortal','vistaPreviaCostoEnvioPortal')AND status IS NULL;
 IF ctx.id IS NULL OR ctx.kind NOT IN('clinic_admin','independent_dentist')OR ctx.customer_id IS DISTINCT FROM NEW.customer_id OR s.token_hash IS NULL
 OR op.operation_id IS NULL OR op.context_id IS DISTINCT FROM ctx.id OR op.customer_id IS DISTINCT FROM NEW.customer_id OR op.requesting_dentist_id IS DISTINCT FROM NEW.requesting_dentist_id OR op.capture_schema IS DISTINCT FROM 'captura-v1'
 OR(ctx.kind='independent_dentist'AND ctx.dentist_id IS DISTINCT FROM NEW.requesting_dentist_id)
 OR NOT EXISTS(SELECT 1 FROM public.customer_dentists WHERE laboratory_id=NEW.laboratory_id AND customer_id=NEW.customer_id AND dentist_id=NEW.requesting_dentist_id AND active)
 OR NOT EXISTS(SELECT 1 FROM public.order_context_grants WHERE laboratory_id=ctx.laboratory_id AND context_id=ctx.id AND permission='orders.economy.read')
 OR NOT EXISTS(SELECT 1 FROM public.order_context_grants WHERE laboratory_id=ctx.laboratory_id AND context_id=ctx.id AND permission='orders.create')THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 NEW.created_at:=clock_timestamp();NEW.expires_at:=s.expires_at;RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.capture_guard_new_order_preview()FROM PUBLIC;
CREATE TRIGGER capture_guard_new_order_preview BEFORE INSERT ON public.capture_new_order_quote_previews FOR EACH ROW EXECUTE FUNCTION public.capture_guard_new_order_preview();
GRANT SELECT,INSERT ON public.capture_new_order_quote_previews TO innovatech_api;

-- Propuesta nueva: sólo alta de plan (no retiro ni eventos de prueba operativa).
CREATE OR REPLACE FUNCTION public.guard_order_proof() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE w public.works;o public.orders;a public.order_admin;t public.tech_catalog_items;p jsonb;active_count bigint;ctx public.order_contexts;op public.operations;
BEGIN
 SELECT * INTO w FROM public.works WHERE laboratory_id=NEW.laboratory_id AND id=NEW.work_id FOR UPDATE;
 SELECT * INTO o FROM public.orders WHERE laboratory_id=NEW.laboratory_id AND id=NEW.order_id;
 SELECT * INTO a FROM public.order_admin WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id FOR UPDATE;
 IF w.id IS NULL OR w.order_id IS DISTINCT FROM NEW.order_id OR w.retired_at IS NOT NULL THEN RAISE EXCEPTION 'TRABAJO_NO_VIGENTE';END IF;
 IF a.cancelled_at IS NOT NULL OR a.delivered_at IS NOT NULL THEN RAISE EXCEPTION 'ORDEN_CERRADA';END IF;
 SELECT * INTO op FROM public.operations WHERE laboratory_id=NEW.laboratory_id AND actor_id=NEW.created_by AND operation_id=NEW.operation_id AND status IS NULL;
 IF op.command IS NULL OR op.command NOT IN('guardarBorradorCaptura','editarCapturaOrden','agregarPruebaCaptura','vistaPreviaNuevoPedidoPortal','crearRepeticionCaptura','convertirPresupuestoCaptura','vistaPreviaConversionPresupuesto') THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 IF op.command='crearRepeticionCaptura' AND NOT EXISTS(SELECT 1 FROM public.order_repetitions r WHERE r.laboratory_id=NEW.laboratory_id AND r.order_id=NEW.order_id AND r.created_by=NEW.created_by AND r.context_id=NEW.context_id AND r.operation_id=NEW.operation_id) THEN RAISE EXCEPTION 'NO_AUTORIZADO' USING ERRCODE='23514',CONSTRAINT='NO_AUTORIZADO';END IF;
 IF op.command IN('convertirPresupuestoCaptura','vistaPreviaConversionPresupuesto') AND(op.order_id IS DISTINCT FROM NEW.order_id OR op.context_id IS DISTINCT FROM NEW.context_id) THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 IF op.command='vistaPreviaNuevoPedidoPortal'AND(op.context_id IS DISTINCT FROM NEW.context_id OR op.customer_id IS DISTINCT FROM o.customer_id OR op.capture_schema IS DISTINCT FROM 'captura-v1')THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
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
-- Durable server mapping for revalidation at send; no raw opaque token.
CREATE TABLE public.capture_new_order_quote_acceptances(
 laboratory_id uuid NOT NULL,order_id uuid NOT NULL,quote_revision bigint NOT NULL,reference_hash text NOT NULL,
 body_snapshot jsonb NOT NULL CHECK(jsonb_typeof(body_snapshot)='object'AND octet_length(body_snapshot::text)<=1048576),
 mapping jsonb NOT NULL CHECK(jsonb_typeof(mapping)='array'),actor_id uuid NOT NULL,operation_id uuid NOT NULL,
 PRIMARY KEY(laboratory_id,order_id,quote_revision),
 FOREIGN KEY(laboratory_id,order_id,quote_revision)REFERENCES public.order_quotes(laboratory_id,order_id,quote_revision),
 FOREIGN KEY(laboratory_id,reference_hash)REFERENCES public.capture_new_order_quote_previews(laboratory_id,reference_hash),
 FOREIGN KEY(laboratory_id,actor_id,operation_id)REFERENCES public.operations(laboratory_id,actor_id,operation_id)
);
CREATE INDEX new_quote_acceptance_reference ON public.capture_new_order_quote_acceptances(laboratory_id,reference_hash);
CREATE INDEX new_quote_acceptance_actor ON public.capture_new_order_quote_acceptances(laboratory_id,actor_id,operation_id);
CREATE TRIGGER immutable_new_quote_acceptance BEFORE UPDATE OR DELETE ON public.capture_new_order_quote_acceptances FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE FUNCTION public.capture_guard_new_quote_acceptance()RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE q public.order_quotes;p public.capture_new_order_quote_previews;
BEGIN
 SELECT * INTO q FROM public.order_quotes WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id AND quote_revision=NEW.quote_revision;
 SELECT * INTO p FROM public.capture_new_order_quote_previews WHERE laboratory_id=NEW.laboratory_id AND reference_hash=NEW.reference_hash;
 IF q.kind IS DISTINCT FROM 'aceptada_portal' OR q.created_by IS DISTINCT FROM NEW.actor_id OR q.operation_id IS DISTINCT FROM NEW.operation_id OR p.actor_id IS DISTINCT FROM NEW.actor_id OR p.context_id IS DISTINCT FROM q.context_id
 OR NOT EXISTS(SELECT 1 FROM public.operations WHERE laboratory_id=NEW.laboratory_id AND actor_id=NEW.actor_id AND operation_id=NEW.operation_id AND status IS NULL AND command='guardarBorradorCaptura')THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.capture_guard_new_quote_acceptance()FROM PUBLIC;
CREATE TRIGGER capture_guard_new_quote_acceptance BEFORE INSERT ON public.capture_new_order_quote_acceptances FOR EACH ROW EXECUTE FUNCTION public.capture_guard_new_quote_acceptance();
GRANT SELECT,INSERT ON public.capture_new_order_quote_acceptances TO innovatech_api;
