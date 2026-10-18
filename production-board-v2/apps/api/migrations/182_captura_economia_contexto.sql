-- S34-T1 · R-25 (CA-025): el personal y el dentista de clínica nunca reciben `orders.economy.read`.
-- Un CHECK no puede leer el tipo de contexto (vive en order_contexts); lo impide un disparador sobre order_context_grants.
CREATE FUNCTION public.guard_economy_context_grant() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF NEW.permission='orders.economy.read' AND EXISTS(SELECT 1 FROM public.order_contexts c WHERE c.laboratory_id=NEW.laboratory_id AND c.id=NEW.context_id AND c.kind IN('clinic_staff','clinic_dentist'))
 THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='NO_AUTORIZADO',MESSAGE='NO_AUTORIZADO: clinic staff and clinic dentist contexts never receive economy grants';END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_economy_context_grant() FROM PUBLIC;
CREATE TRIGGER guard_economy_context_grant BEFORE INSERT OR UPDATE ON public.order_context_grants FOR EACH ROW EXECUTE FUNCTION public.guard_economy_context_grant();
