-- R173/R233: opaque price witness for PUBLIC native editing, separate from
-- initial draft123 and budget conversion118. Session TTL, no business defaults.
INSERT INTO public.commands(name)VALUES('vistaPreviaEdicionCaptura');
CREATE TABLE public.capture_edit_order_quote_previews(
 laboratory_id uuid NOT NULL,reference_hash text NOT NULL CHECK(reference_hash~'^[0-9a-f]{64}$'),purpose text NOT NULL CHECK(purpose='edicion_orden'),
 order_id uuid NOT NULL,source_order_revision bigint NOT NULL CHECK(source_order_revision>0),actor_id uuid NOT NULL,context_id uuid NOT NULL,session_hash text NOT NULL,
 clinical_hash text NOT NULL CHECK(clinical_hash~'^[0-9a-f]{64}$'),financial_hash text NOT NULL CHECK(financial_hash~'^[0-9a-f]{64}$'),financial_snapshot jsonb NOT NULL CHECK(jsonb_typeof(financial_snapshot)='object'),
 operation_id uuid NOT NULL,at timestamptz NOT NULL DEFAULT clock_timestamp(),expires_at timestamptz NOT NULL,
 PRIMARY KEY(laboratory_id,reference_hash),
 FOREIGN KEY(laboratory_id,order_id)REFERENCES public.orders(laboratory_id,id),
 FOREIGN KEY(laboratory_id,context_id)REFERENCES public.order_contexts(laboratory_id,id),
 FOREIGN KEY(laboratory_id,actor_id,operation_id)REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(session_hash)REFERENCES public.sessions(token_hash),CHECK(expires_at>at));
CREATE TRIGGER immutable_capture_edit_order_preview BEFORE UPDATE OR DELETE ON public.capture_edit_order_quote_previews FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE FUNCTION public.guard_capture_edit_order_preview()RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE o public.orders;a public.order_admin;ctx public.order_contexts;s public.sessions;sent_kind text;
BEGIN
 SELECT * INTO o FROM public.orders WHERE laboratory_id=NEW.laboratory_id AND id=NEW.order_id;
 SELECT * INTO a FROM public.order_admin WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id;
 SELECT kind INTO sent_kind FROM public.order_contexts WHERE laboratory_id=o.laboratory_id AND id=o.submitted_context_id;
 SELECT * INTO ctx FROM public.order_contexts WHERE laboratory_id=NEW.laboratory_id AND id=NEW.context_id AND user_id=NEW.actor_id AND active AND kind IN('clinic_admin','independent_dentist');
 SELECT * INTO s FROM public.sessions WHERE token_hash=NEW.session_hash AND laboratory_id=NEW.laboratory_id AND user_id=NEW.actor_id AND NOT revoked AND expires_at>clock_timestamp();
 IF o.id IS NULL OR o.capture_schema IS DISTINCT FROM 'captura-v1' OR o.revision<>NEW.source_order_revision OR o.submitted_at IS NULL OR sent_kind IS NULL OR sent_kind IN('lab_staff','lab_admin','technician') OR a.review_status NOT IN('en_revision','requiere_correccion') OR a.approved_at IS NOT NULL OR a.cancelled_at IS NOT NULL OR a.delivered_at IS NOT NULL OR ctx.id IS NULL OR ctx.customer_id IS DISTINCT FROM o.customer_id OR s.token_hash IS NULL OR NOT EXISTS(SELECT 1 FROM public.operations WHERE laboratory_id=NEW.laboratory_id AND actor_id=NEW.actor_id AND operation_id=NEW.operation_id AND order_id=NEW.order_id AND context_id=NEW.context_id AND command='vistaPreviaEdicionCaptura' AND status IS NULL) THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='NO_AUTORIZADO',MESSAGE='NO_AUTORIZADO';END IF;
 IF EXISTS(SELECT 1 FROM unnest(ARRAY['orders.read','orders.create','orders.economy.read'])p(permission)WHERE NOT EXISTS(SELECT 1 FROM public.order_context_grants g WHERE g.laboratory_id=ctx.laboratory_id AND g.context_id=ctx.id AND g.permission=p.permission)) THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='NO_AUTORIZADO',MESSAGE='NO_AUTORIZADO';END IF;
 NEW.at:=clock_timestamp();NEW.expires_at:=s.expires_at;RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_capture_edit_order_preview()FROM PUBLIC;
CREATE TRIGGER guard_capture_edit_order_preview BEFORE INSERT ON public.capture_edit_order_quote_previews FOR EACH ROW EXECUTE FUNCTION public.guard_capture_edit_order_preview();
CREATE TABLE public.capture_edit_order_quote_acceptances(
 laboratory_id uuid NOT NULL,order_id uuid NOT NULL,quote_revision bigint NOT NULL,reference_hash text NOT NULL,
 source_order_revision bigint NOT NULL,body_snapshot jsonb NOT NULL CHECK(jsonb_typeof(body_snapshot)='object'),mapping jsonb NOT NULL CHECK(jsonb_typeof(mapping)='array'),actor_id uuid NOT NULL,context_id uuid NOT NULL,operation_id uuid NOT NULL,
 PRIMARY KEY(laboratory_id,order_id,quote_revision),
 FOREIGN KEY(laboratory_id,order_id,quote_revision)REFERENCES public.order_quotes(laboratory_id,order_id,quote_revision),
 FOREIGN KEY(laboratory_id,reference_hash)REFERENCES public.capture_edit_order_quote_previews(laboratory_id,reference_hash),
 FOREIGN KEY(laboratory_id,actor_id,operation_id)REFERENCES public.operations(laboratory_id,actor_id,operation_id));
CREATE TRIGGER immutable_edit_order_acceptance BEFORE UPDATE OR DELETE ON public.capture_edit_order_quote_acceptances FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE FUNCTION public.guard_capture_edit_order_acceptance()RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE p public.capture_edit_order_quote_previews;q public.order_quotes;
BEGIN
 SELECT * INTO p FROM public.capture_edit_order_quote_previews WHERE laboratory_id=NEW.laboratory_id AND reference_hash=NEW.reference_hash;
 SELECT * INTO q FROM public.order_quotes WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id AND quote_revision=NEW.quote_revision;
 IF p.order_id IS DISTINCT FROM NEW.order_id OR p.actor_id IS DISTINCT FROM NEW.actor_id OR p.context_id IS DISTINCT FROM NEW.context_id OR p.source_order_revision IS DISTINCT FROM NEW.source_order_revision OR q.kind IS DISTINCT FROM 'aceptada_portal' OR q.created_by IS DISTINCT FROM NEW.actor_id OR q.context_id IS DISTINCT FROM NEW.context_id OR q.operation_id IS DISTINCT FROM NEW.operation_id OR q.base_order_revision IS DISTINCT FROM NEW.source_order_revision+1 OR NOT EXISTS(SELECT 1 FROM public.operations WHERE laboratory_id=NEW.laboratory_id AND actor_id=NEW.actor_id AND operation_id=NEW.operation_id AND command='editarCapturaOrden' AND order_id=NEW.order_id AND context_id=NEW.context_id AND status IS NULL) THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='NO_AUTORIZADO',MESSAGE='NO_AUTORIZADO';END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_capture_edit_order_acceptance()FROM PUBLIC;
CREATE TRIGGER guard_capture_edit_order_acceptance BEFORE INSERT ON public.capture_edit_order_quote_acceptances FOR EACH ROW EXECUTE FUNCTION public.guard_capture_edit_order_acceptance();
GRANT SELECT,INSERT ON public.capture_edit_order_quote_previews,public.capture_edit_order_quote_acceptances TO innovatech_api;
