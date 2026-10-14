-- CA-206: la NC y el retrabajo de la orden original deben pertenecer a un
-- trabajo elegido para la repetición. La validación es diferida porque las
-- relaciones de trabajos se insertan después de order_repetitions.
CREATE OR REPLACE FUNCTION public.capture_complete_repetition() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE ord uuid:=NEW.order_id;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.order_repetition_works WHERE laboratory_id=NEW.laboratory_id AND order_id=ord)
 OR EXISTS(SELECT 1 FROM public.works w WHERE w.laboratory_id=NEW.laboratory_id AND w.order_id=ord AND w.retired_at IS NULL
  AND NOT EXISTS(SELECT 1 FROM public.order_repetition_works r WHERE r.laboratory_id=w.laboratory_id AND r.order_id=w.order_id AND r.new_work_id=w.id)) THEN
  RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='REPETICION_INCOMPLETA',MESSAGE='REPETICION_INCOMPLETA';END IF;
 IF NEW.nonconformity_id IS NOT NULL AND NOT EXISTS(
  SELECT 1 FROM public.nonconformities nc
  JOIN public.production_units pu ON (pu.laboratory_id,pu.id)=(nc.laboratory_id,nc.unit_id)
  JOIN public.order_repetition_works rw ON (rw.laboratory_id,rw.original_work_id)=(pu.laboratory_id,pu.work_id)
  WHERE nc.laboratory_id=NEW.laboratory_id AND nc.id=NEW.nonconformity_id AND nc.order_id=NEW.original_order_id
    AND rw.order_id=NEW.order_id) THEN
  RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='ORIGEN_CALIDAD_INVALIDO',MESSAGE='ORIGEN_CALIDAD_INVALIDO';END IF;
 IF NEW.rework_id IS NOT NULL AND NOT EXISTS(
  SELECT 1 FROM public.reworks r
  JOIN public.production_units pu ON (pu.laboratory_id,pu.id)=(r.laboratory_id,r.unit_id)
  JOIN public.order_repetition_works rw ON (rw.laboratory_id,rw.original_work_id)=(pu.laboratory_id,pu.work_id)
  WHERE r.laboratory_id=NEW.laboratory_id AND r.id=NEW.rework_id AND r.order_id=NEW.original_order_id
    AND rw.order_id=NEW.order_id) THEN
  RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='ORIGEN_CALIDAD_INVALIDO',MESSAGE='ORIGEN_CALIDAD_INVALIDO';END IF;
 RETURN NULL;
END $$;
