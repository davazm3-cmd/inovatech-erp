-- Append-only compensations; historical reviews remain unchanged.
ALTER TABLE public.order_reviews DROP CONSTRAINT order_reviews_outcome_check;
ALTER TABLE public.order_reviews ADD CONSTRAINT order_reviews_outcome_check CHECK(outcome IN('conforme','requiere_correccion','aceptacion_anulada','devolucion_anulada'));
ALTER TABLE public.order_reviews
 ADD COLUMN compensates_review_id uuid,
 ADD COLUMN reason_catalog text,
 ADD COLUMN reason_code text,
 ADD COLUMN reason_label text,
 ADD COLUMN reason_text text,
 ADD COLUMN admin_revision bigint CHECK(admin_revision>0),
 ADD CONSTRAINT order_review_compensation_fk FOREIGN KEY(laboratory_id,compensates_review_id)REFERENCES public.order_reviews(laboratory_id,id),
 ADD CONSTRAINT order_review_reason_fk FOREIGN KEY(laboratory_id,reason_catalog,reason_code)REFERENCES public.tech_catalog_items(laboratory_id,catalog_key,code),
 ADD CONSTRAINT order_review_compensation_shape CHECK(outcome NOT IN('aceptacion_anulada','devolucion_anulada')OR(compensates_review_id IS NOT NULL AND reason_catalog='motivos_correccion_estado'AND reason_code IS NOT NULL AND reason_label IS NOT NULL AND reason_text IS NOT NULL AND length(btrim(reason_text))>0 AND char_length(reason_text)+char_length(regexp_replace(reason_text,U&'[^\+010000-\+10FFFF]','','g'))<=500 AND admin_revision IS NOT NULL));
CREATE UNIQUE INDEX order_review_one_compensation ON public.order_reviews(laboratory_id,compensates_review_id)WHERE compensates_review_id IS NOT NULL;
CREATE INDEX order_review_reason ON public.order_reviews(laboratory_id,reason_catalog,reason_code);
CREATE FUNCTION public.guard_capture_review_compensation()RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE original public.order_reviews;cmd text;current_order public.order_admin;
BEGIN
 IF NEW.outcome NOT IN('aceptacion_anulada','devolucion_anulada')THEN RETURN NEW;END IF;
 SELECT * INTO original FROM public.order_reviews WHERE laboratory_id=NEW.laboratory_id AND id=NEW.compensates_review_id;
 IF original.order_id IS DISTINCT FROM NEW.order_id OR original.outcome IS DISTINCT FROM (CASE WHEN NEW.outcome='aceptacion_anulada'THEN 'conforme'ELSE 'requiere_correccion'END)THEN RAISE EXCEPTION 'COMPENSACION_INVALIDA';END IF;
 SELECT command INTO cmd FROM public.operations WHERE laboratory_id=NEW.laboratory_id AND actor_id=NEW.actor_id AND operation_id=NEW.operation_id AND status IS NULL;
 IF cmd IS DISTINCT FROM (CASE WHEN NEW.outcome='aceptacion_anulada'THEN 'reabrirRevisionCaptura'ELSE 'anularDevolucionCaptura'END)THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 PERFORM public.require_command_authority(NEW.laboratory_id,NEW.actor_id,NEW.operation_id,cmd,'ordenes.administrar');
 SELECT * INTO current_order FROM public.order_admin WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id FOR UPDATE;
 IF current_order.cancelled_at IS NOT NULL OR current_order.delivered_at IS NOT NULL OR EXISTS(SELECT 1 FROM public.order_terminations WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id)OR EXISTS(SELECT 1 FROM public.production_units WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id)THEN RAISE EXCEPTION 'TRANSICION_INVALIDA';END IF;
 IF EXISTS(SELECT 1 FROM public.order_reviews newer WHERE newer.laboratory_id=NEW.laboratory_id AND newer.order_id=NEW.order_id AND newer.at>original.at AND newer.outcome IN('conforme','requiere_correccion'))THEN RAISE EXCEPTION 'REVISION_CAMBIO';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.tech_catalog_items t WHERE t.laboratory_id=NEW.laboratory_id AND t.catalog_key='motivos_correccion_estado'AND t.code=NEW.reason_code AND t.active AND t.label=NEW.reason_label)THEN RAISE EXCEPTION 'MOTIVO_INVALIDO';END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_capture_review_compensation BEFORE INSERT ON public.order_reviews FOR EACH ROW EXECUTE FUNCTION public.guard_capture_review_compensation();
INSERT INTO public.commands(name)VALUES('cancelarOrdenCaptura'),('descancelarOrdenCaptura'),('reabrirRevisionCaptura'),('anularDevolucionCaptura');
-- Required core seam remains pending: guard_order_admin currently prohibits undoing
-- acceptance. Root must add the narrow deferred proof/permission gate against the
-- latest 113 guard BEFORE registering correction endpoints.

CREATE OR REPLACE FUNCTION public.guard_order_admin() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE schema text;comp public.order_reviews;statechange public.order_state_changes;
BEGIN
 SELECT capture_schema INTO schema FROM public.orders WHERE laboratory_id=NEW.laboratory_id AND id=NEW.order_id;
 SELECT * INTO comp FROM public.order_reviews WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id AND admin_revision=NEW.revision AND outcome IN('aceptacion_anulada','devolucion_anulada');
 IF schema='captura-v1' AND FOUND THEN
  PERFORM public.require_command_authority(comp.laboratory_id,comp.actor_id,comp.operation_id,CASE WHEN comp.outcome='aceptacion_anulada' THEN 'reabrirRevisionCaptura' ELSE 'anularDevolucionCaptura' END,'ordenes.administrar');
  IF NEW.revision<>OLD.revision+1 OR NEW.review_status<>'en_revision' OR NEW.approved_at IS NOT NULL OR NEW.approved_by IS NOT NULL
   OR (comp.outcome='aceptacion_anulada' AND (OLD.approved_at IS NULL OR OLD.review_status<>'revisada_conforme'))
   OR (comp.outcome='devolucion_anulada' AND OLD.review_status<>'requiere_correccion')
   OR (to_jsonb(NEW)-ARRAY['revision','review_status','approved_at','approved_by','updated_at'])IS DISTINCT FROM(to_jsonb(OLD)-ARRAY['revision','review_status','approved_at','approved_by','updated_at'])
  THEN RAISE EXCEPTION 'COMPENSACION_INVALIDA';END IF;
  NEW.updated_at:=clock_timestamp();RETURN NEW;
 END IF;

 IF schema IS DISTINCT FROM 'captura-v1' THEN

 IF ROW(NEW.laboratory_id,NEW.order_id,NEW.folio_number,NEW.folio) IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.order_id,OLD.folio_number,OLD.folio)
  OR NEW.revision IS DISTINCT FROM OLD.revision+1
  -- El importe congelado y la aprobación no cambian una vez fijados.
  OR (OLD.approved_at IS NOT NULL AND ROW(NEW.approved_at,NEW.approved_by,NEW.amount,NEW.amount_source,NEW.price_list_id,NEW.discount_pct)
      IS DISTINCT FROM ROW(OLD.approved_at,OLD.approved_by,OLD.amount,OLD.amount_source,OLD.price_list_id,OLD.discount_pct))
  OR (OLD.delivered_at IS NOT NULL AND NEW.delivered_at IS DISTINCT FROM OLD.delivered_at)
  OR (OLD.review_status='revisada_conforme' AND NEW.review_status<>'revisada_conforme')
  -- D2 (a): una orden cancelada ya no cambia; cancelar solo fija la cancelación (nada más cambia en esa misma escritura).
  OR OLD.cancelled_at IS NOT NULL
  OR (NEW.cancelled_at IS NOT NULL AND ROW(NEW.priority,NEW.site_id,NEW.committed_due_date,NEW.review_status,NEW.incorporation_status,NEW.amount,
      NEW.amount_source,NEW.price_list_id,NEW.discount_pct,NEW.approved_at,NEW.approved_by,NEW.delivered_at)
      IS DISTINCT FROM ROW(OLD.priority,OLD.site_id,OLD.committed_due_date,OLD.review_status,OLD.incorporation_status,OLD.amount,
      OLD.amount_source,OLD.price_list_id,OLD.discount_pct,OLD.approved_at,OLD.approved_by,OLD.delivered_at))
 THEN RAISE EXCEPTION 'order administration transition not allowed'; END IF;
 -- D27: la orden se cancela cuando ninguna de sus unidades sigue en producción (las suyas se cancelan con ella).
 IF NEW.cancelled_at IS NOT NULL AND EXISTS(SELECT 1 FROM public.production_units pu WHERE pu.laboratory_id=NEW.laboratory_id AND pu.order_id=NEW.order_id
   AND pu.status IN ('en_flujo','lista')) THEN
  RAISE EXCEPTION 'an order with units in production is cancelled together with them';
 END IF;
 NEW.updated_at:=clock_timestamp(); RETURN NEW;
 END IF;
 IF ROW(NEW.laboratory_id,NEW.order_id) IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.order_id) OR NEW.revision IS DISTINCT FROM OLD.revision+1 THEN RAISE EXCEPTION 'order administration transition not allowed';END IF;
 IF OLD.folio_number IS NOT NULL AND ROW(NEW.folio_number,NEW.folio) IS DISTINCT FROM ROW(OLD.folio_number,OLD.folio) THEN RAISE EXCEPTION 'immutable order folio';END IF;
 IF OLD.published_at IS NOT NULL AND ROW(NEW.published_at,NEW.published_by,NEW.quote_valid_until) IS DISTINCT FROM ROW(OLD.published_at,OLD.published_by,OLD.quote_valid_until) THEN RAISE EXCEPTION 'immutable publication';END IF;
 IF OLD.published_at IS NULL AND NEW.published_at IS NOT NULL AND OLD.review_status<>'borrador' THEN RAISE EXCEPTION 'publication requires draft';END IF;
 IF OLD.review_status<>'borrador' AND NEW.review_status='borrador' THEN RAISE EXCEPTION 'order never returns to draft';END IF;
 IF OLD.review_status='borrador' AND NEW.review_status NOT IN ('borrador','en_revision') THEN RAISE EXCEPTION 'draft first becomes submitted';END IF;
 IF ROW(NEW.discarded_at,NEW.discarded_by) IS DISTINCT FROM ROW(OLD.discarded_at,OLD.discarded_by) AND (OLD.review_status<>'borrador' OR NEW.review_status<>'borrador') THEN RAISE EXCEPTION 'trash requires draft';END IF;
 IF OLD.approved_at IS NOT NULL AND ROW(NEW.approved_at,NEW.approved_by) IS DISTINCT FROM ROW(OLD.approved_at,OLD.approved_by) THEN RAISE EXCEPTION 'immutable acceptance';END IF;
 IF OLD.review_status='revisada_conforme' AND NEW.review_status<>'revisada_conforme' THEN RAISE EXCEPTION 'acceptance compensation required';END IF;
 IF OLD.delivered_at IS NOT NULL AND NEW.delivered_at IS DISTINCT FROM OLD.delivered_at THEN RAISE EXCEPTION 'immutable delivery';END IF;
 IF NEW.cancelled_at IS NOT NULL AND EXISTS(SELECT 1 FROM public.production_units WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id AND status IN ('en_flujo','lista')) THEN RAISE EXCEPTION 'an order with units in production is cancelled together with them';END IF;
 NEW.updated_at:=clock_timestamp();RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_capture_review_compensation(),public.guard_order_admin() FROM PUBLIC;
CREATE FUNCTION public.guard_capture_cancellation_authority()RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE ctx public.order_contexts;a public.order_admin;cmd text;
BEGIN
 IF NEW.kind NOT IN('cancelacion','descancelacion')THEN RETURN NEW;END IF;
 SELECT command INTO cmd FROM public.operations WHERE laboratory_id=NEW.laboratory_id AND actor_id=NEW.actor_id AND operation_id=NEW.operation_id AND status IS NULL;
 SELECT * INTO a FROM public.order_admin WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id;
 SELECT * INTO ctx FROM public.order_contexts WHERE laboratory_id=NEW.laboratory_id AND id=NEW.context_id AND user_id=NEW.actor_id AND active;
 IF NOT FOUND THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 IF a.delivered_at IS NOT NULL OR EXISTS(SELECT 1 FROM public.order_terminations WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id)THEN RAISE EXCEPTION 'ORDEN_TERMINADA';END IF;
 IF NEW.kind='descancelacion'THEN
  IF NEW.side<>'laboratorio'OR NEW.reason_catalog<>'motivos_correccion_estado'THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
  PERFORM public.require_command_authority(NEW.laboratory_id,NEW.actor_id,NEW.operation_id,cmd,'ordenes.administrar');
 ELSIF NEW.side='laboratorio'THEN
  PERFORM public.require_command_authority(NEW.laboratory_id,NEW.actor_id,NEW.operation_id,cmd,'ordenes.cancelar');
 ELSE
  IF a.approved_at IS NOT NULL OR a.review_status='borrador'OR NOT EXISTS(SELECT 1 FROM public.order_context_grants WHERE laboratory_id=NEW.laboratory_id AND context_id=NEW.context_id AND permission='orders.create')THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.tech_catalog_items t WHERE t.laboratory_id=NEW.laboratory_id AND t.catalog_key=NEW.reason_catalog AND t.code=NEW.reason_code AND t.active AND t.label=NEW.reason_label)THEN RAISE EXCEPTION 'MOTIVO_INVALIDO';END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_capture_cancellation_authority()FROM PUBLIC;
CREATE TRIGGER guard_capture_cancellation_authority BEFORE INSERT ON public.order_state_changes FOR EACH ROW EXECUTE FUNCTION public.guard_capture_cancellation_authority();
