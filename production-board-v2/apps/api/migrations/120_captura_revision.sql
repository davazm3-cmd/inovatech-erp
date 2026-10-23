-- R170: aceptación explícita de revisión completa, sin cargo ni precio congelado.
INSERT INTO public.commands(name) VALUES('aceptarPedidoCaptura'),('devolverPedidoCaptura');
ALTER TABLE public.order_reviews ADD reviewed_header_revision bigint,
 ADD UNIQUE(laboratory_id,order_id,id),
 ADD FOREIGN KEY(laboratory_id,order_id,reviewed_header_revision)
 REFERENCES public.order_header_versions(laboratory_id,order_id,header_revision);
CREATE TABLE public.order_review_works(
 laboratory_id uuid NOT NULL,review_id uuid NOT NULL,order_id uuid NOT NULL,work_id uuid NOT NULL,work_revision bigint NOT NULL,
 committed_due_date date NOT NULL,requested_due_date date,
 requested_due_date_response text CHECK(requested_due_date_response IN('aceptada','contrapropuesta')),
 PRIMARY KEY(laboratory_id,review_id,work_id),
 FOREIGN KEY(laboratory_id,order_id,review_id) REFERENCES public.order_reviews(laboratory_id,order_id,id),
 FOREIGN KEY(laboratory_id,order_id,work_id) REFERENCES public.works(laboratory_id,order_id,id),
 FOREIGN KEY(laboratory_id,work_id,work_revision) REFERENCES public.work_versions(laboratory_id,work_id,work_revision),
 CHECK((requested_due_date IS NULL)=(requested_due_date_response IS NULL)),
 CHECK(requested_due_date_response IS DISTINCT FROM 'aceptada' OR requested_due_date=committed_due_date),
 CHECK(requested_due_date_response IS DISTINCT FROM 'contrapropuesta' OR requested_due_date<>committed_due_date)
);
CREATE TRIGGER immutable_order_review_work BEFORE UPDATE OR DELETE ON public.order_review_works FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE FUNCTION public.capture_guard_review() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE o public.orders;a public.order_admin;
BEGIN
 SELECT * INTO o FROM public.orders WHERE laboratory_id=NEW.laboratory_id AND id=NEW.order_id;
 IF o.capture_schema IS DISTINCT FROM 'captura-v1' THEN RETURN NEW;END IF;
 IF NEW.outcome NOT IN('conforme','requiere_correccion') THEN RETURN NEW;END IF;
 PERFORM public.require_command_authority(NEW.laboratory_id,NEW.actor_id,NEW.operation_id,
  CASE WHEN NEW.outcome='conforme' THEN 'aceptarPedidoCaptura' ELSE 'devolverPedidoCaptura' END,'ordenes.revisar');
 SELECT * INTO a FROM public.order_admin WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id FOR UPDATE;
 IF a.review_status<>'en_revision' OR a.cancelled_at IS NOT NULL OR a.delivered_at IS NOT NULL OR a.discarded_at IS NOT NULL THEN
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
CREATE TRIGGER capture_guard_review BEFORE INSERT ON public.order_reviews FOR EACH ROW EXECUTE FUNCTION public.capture_guard_review();
CREATE FUNCTION public.capture_check_review_works() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE r public.order_reviews;o public.orders;
BEGIN
 SELECT * INTO r FROM public.order_reviews WHERE laboratory_id=NEW.laboratory_id AND id=coalesce(to_jsonb(NEW)->>'review_id',to_jsonb(NEW)->>'id')::uuid;
 SELECT * INTO o FROM public.orders WHERE laboratory_id=r.laboratory_id AND id=r.order_id;
 IF o.capture_schema IS DISTINCT FROM 'captura-v1' OR r.outcome<>'conforme' THEN RETURN NULL;END IF;
 IF NOT EXISTS(SELECT 1 FROM public.order_review_works WHERE laboratory_id=r.laboratory_id AND review_id=r.id)
 OR EXISTS(SELECT 1 FROM public.works w LEFT JOIN public.order_review_works rw
  ON(rw.laboratory_id,rw.review_id,rw.work_id)=(w.laboratory_id,r.id,w.id)
  WHERE w.laboratory_id=r.laboratory_id AND w.order_id=r.order_id AND w.retired_at IS NULL
  AND(rw.work_id IS NULL OR rw.work_revision<>w.work_revision))
 OR EXISTS(SELECT 1 FROM public.order_review_works rw JOIN public.works w ON(w.laboratory_id,w.id)=(rw.laboratory_id,rw.work_id)
  WHERE rw.laboratory_id=r.laboratory_id AND rw.review_id=r.id AND(w.retired_at IS NOT NULL OR rw.work_revision<>w.work_revision)) THEN
  RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='ACEPTACION_INCOMPLETA',MESSAGE='La aceptación debe registrar todos los trabajos vigentes.';END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.capture_check_review_works() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER capture_review_works_complete AFTER INSERT ON public.order_reviews DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.capture_check_review_works();
CREATE CONSTRAINT TRIGGER capture_review_works_row_complete AFTER INSERT ON public.order_review_works DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.capture_check_review_works();
GRANT SELECT,INSERT ON public.order_review_works TO innovatech_api;

CREATE FUNCTION public.captura_compromiso_aceptado(lab uuid,review uuid,work uuid,actor uuid,operation uuid,proposal jsonb,reason_code text,reason_text text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE r public.order_reviews;rw public.order_review_works;label text;
BEGIN
 PERFORM public.require_command_authority(lab,actor,operation,'aceptarPedidoCaptura','ordenes.revisar');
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
REVOKE ALL ON FUNCTION public.captura_compromiso_aceptado(uuid,uuid,uuid,uuid,uuid,jsonb,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.captura_compromiso_aceptado(uuid,uuid,uuid,uuid,uuid,jsonb,text,text) TO innovatech_api;
