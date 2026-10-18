-- R169: marcar trabajos concretos de una devolucion; las filas de aceptacion conservan sus fechas.
ALTER TABLE public.order_review_works
 ALTER COLUMN committed_due_date DROP NOT NULL,
 ADD COLUMN flagged_in_return boolean NOT NULL DEFAULT false,
 ADD COLUMN return_note text,
 ADD CONSTRAINT capture_return_work_shape CHECK (
  (flagged_in_return AND committed_due_date IS NULL AND requested_due_date IS NULL
   AND requested_due_date_response IS NULL)
  OR (NOT flagged_in_return AND committed_due_date IS NOT NULL AND return_note IS NULL)),
 ADD CONSTRAINT capture_return_work_note_length CHECK (
  return_note IS NULL OR char_length(btrim(return_note)) BETWEEN 1 AND 4000);

CREATE FUNCTION public.capture_guard_return_review_work() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE r public.order_reviews;w public.works;o public.orders;
BEGIN
 SELECT * INTO r FROM public.order_reviews WHERE laboratory_id=NEW.laboratory_id AND id=NEW.review_id AND order_id=NEW.order_id;
 SELECT * INTO o FROM public.orders WHERE laboratory_id=NEW.laboratory_id AND id=NEW.order_id;
 IF o.capture_schema IS DISTINCT FROM 'captura-v1' THEN RETURN NEW;END IF;
 SELECT * INTO w FROM public.works WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id AND id=NEW.work_id;
 IF r.id IS NULL OR w.id IS NULL OR w.retired_at IS NOT NULL OR w.work_revision<>NEW.work_revision THEN
  RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='TRABAJO_AJENO',MESSAGE='TRABAJO_AJENO';END IF;
 IF (r.outcome='requiere_correccion' AND NOT NEW.flagged_in_return)
  OR (r.outcome='conforme' AND NEW.flagged_in_return)
  OR r.outcome NOT IN('requiere_correccion','conforme') THEN
  RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='TRANSICION_INVALIDA',MESSAGE='TRANSICION_INVALIDA';END IF;
 IF NEW.flagged_in_return AND NOT EXISTS(
  SELECT 1 FROM public.operations op WHERE op.laboratory_id=r.laboratory_id AND op.actor_id=r.actor_id
   AND op.operation_id=r.operation_id AND op.order_id=r.order_id
   AND op.command='devolverPedidoCaptura' AND op.status IS NULL) THEN
  RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='NO_AUTORIZADO',MESSAGE='NO_AUTORIZADO';END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.capture_guard_return_review_work() FROM PUBLIC;
CREATE TRIGGER capture_guard_return_review_work BEFORE INSERT ON public.order_review_works
 FOR EACH ROW EXECUTE FUNCTION public.capture_guard_return_review_work();
