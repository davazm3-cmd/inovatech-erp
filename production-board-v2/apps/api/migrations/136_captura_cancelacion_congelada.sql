CREATE OR REPLACE FUNCTION public.capture_guard_quote_admin() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE native boolean;q public.order_quotes;op public.operations;ctx public.order_contexts;allow_cancel boolean:=false;
BEGIN
 SELECT capture_schema='captura-v1' INTO native FROM public.orders WHERE laboratory_id=NEW.laboratory_id AND id=NEW.order_id;
 IF NOT coalesce(native,false) THEN RETURN NEW;END IF;
 -- R193: remove cancelled orders from finance projection without changing frozen quote history.
 IF OLD.frozen_at IS NOT NULL AND OLD.cancelled_at IS NULL AND NEW.cancelled_at IS NOT NULL
 AND NEW.amount IS NULL AND NEW.amount_source IS NULL
 AND(NEW.frozen_at,NEW.frozen_quote_revision,NEW.frozen_by,NEW.current_quote_revision)
 IS NOT DISTINCT FROM(OLD.frozen_at,OLD.frozen_quote_revision,OLD.frozen_by,OLD.current_quote_revision) THEN
  SELECT * INTO op FROM public.operations WHERE laboratory_id=NEW.laboratory_id AND actor_id=NEW.cancelled_by AND operation_id=NEW.cancel_operation_id AND order_id=NEW.order_id AND status IS NULL AND command IN('cancelarOrdenCaptura','resolverSolicitudCambioCaptura');
  SELECT * INTO ctx FROM public.order_contexts WHERE laboratory_id=NEW.laboratory_id AND id=op.context_id AND user_id=op.actor_id AND active AND kind='lab_staff';
  IF op.operation_id IS NOT NULL AND ctx.id IS NOT NULL THEN
   PERFORM public.require_command_authority(NEW.laboratory_id,NEW.cancelled_by,NEW.cancel_operation_id,op.command,'ordenes.cancelar');
   allow_cancel:=op.command='cancelarOrdenCaptura' OR EXISTS(SELECT 1 FROM public.order_change_requests r JOIN public.orders o ON(o.laboratory_id,o.id)=(r.laboratory_id,r.order_id) WHERE r.laboratory_id=NEW.laboratory_id AND r.order_id=NEW.order_id AND r.request_kind='cancelacion' AND r.status='abierta' AND r.base_order_revision+1=o.revision);
  END IF;
 END IF;
 IF OLD.frozen_at IS NOT NULL AND (NEW.frozen_at,NEW.frozen_quote_revision,NEW.frozen_by,NEW.amount,NEW.amount_source,NEW.current_quote_revision)
  IS DISTINCT FROM(OLD.frozen_at,OLD.frozen_quote_revision,OLD.frozen_by,OLD.amount,OLD.amount_source,OLD.current_quote_revision)
 AND NOT allow_cancel THEN RAISE EXCEPTION 'PRECIO_CONGELADO';END IF;
 IF (OLD.approved_at IS NULL AND NEW.approved_at IS NOT NULL) OR(OLD.frozen_at IS NULL AND NEW.frozen_at IS NOT NULL) THEN
  IF OLD.frozen_at IS NULL AND NEW.frozen_at IS NOT NULL AND NEW.review_status<>'revisada_conforme' THEN RAISE EXCEPTION 'REVISION_PENDIENTE';END IF;
  SELECT * INTO q FROM public.order_quotes WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id AND quote_revision=NEW.current_quote_revision;
  IF q.quote_revision IS NULL OR q.total IS NULL OR q.missing_count<>0 THEN RAISE EXCEPTION 'ACEPTACION_INCOMPLETA';END IF;
  IF NOT public.captura_cotizacion_vigente(NEW.laboratory_id,NEW.order_id,NEW.current_quote_revision) THEN RAISE EXCEPTION 'COTIZACION_DESACTUALIZADA';END IF;
  IF NEW.frozen_at IS NOT NULL AND (NEW.frozen_quote_revision IS DISTINCT FROM NEW.current_quote_revision OR NEW.amount IS DISTINCT FROM q.total)
   THEN RAISE EXCEPTION 'COTIZACION_TOTAL_INVALIDO';END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.capture_guard_quote_admin() FROM PUBLIC;
