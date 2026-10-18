-- DEC-CAP-36/R117/R119: first native production insertion is atomic with whole-order freeze.
INSERT INTO public.commands(name)VALUES('incorporarOrdenCaptura');
CREATE FUNCTION public.capture_check_native_incorporation()RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE o public.orders;a public.order_admin;q public.order_quotes;
BEGIN
 SELECT * INTO o FROM public.orders WHERE laboratory_id=NEW.laboratory_id AND id=NEW.order_id;
 IF o.capture_schema IS DISTINCT FROM 'captura-v1'THEN RETURN NULL;END IF;
 SELECT * INTO a FROM public.order_admin WHERE laboratory_id=o.laboratory_id AND order_id=o.id;
 SELECT * INTO q FROM public.order_quotes WHERE laboratory_id=o.laboratory_id AND order_id=o.id AND quote_revision=a.frozen_quote_revision;
 IF a.cancelled_at IS NOT NULL OR a.delivered_at IS NOT NULL OR a.review_status<>'revisada_conforme'OR a.approved_at IS NULL OR a.frozen_at IS NULL OR a.frozen_quote_revision IS DISTINCT FROM a.current_quote_revision
 OR q.total IS NULL OR q.missing_count<>0 OR a.amount IS DISTINCT FROM q.total OR a.amount_source<>'cotizacion'
 OR NOT public.captura_cotizacion_vigente(o.laboratory_id,o.id,a.frozen_quote_revision)
 OR EXISTS(SELECT 1 FROM public.works w LEFT JOIN public.work_admin wa ON(wa.laboratory_id,wa.work_id)=(w.laboratory_id,w.id)WHERE w.laboratory_id=o.laboratory_id AND w.order_id=o.id AND w.retired_at IS NULL AND(wa.frozen_at IS NULL OR wa.frozen_quote_revision IS DISTINCT FROM a.frozen_quote_revision))
 THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='CONGELAMIENTO_INCOMPLETO',MESSAGE='CONGELAMIENTO_INCOMPLETO';END IF;
 IF q.total>0 AND NOT EXISTS(SELECT 1 FROM public.charges ch WHERE ch.laboratory_id=o.laboratory_id AND ch.order_id=o.id AND ch.kind='orden'AND ch.amount=q.total)
 OR q.total=0 AND EXISTS(SELECT 1 FROM public.charges ch WHERE ch.laboratory_id=o.laboratory_id AND ch.order_id=o.id AND ch.kind='orden')THEN
 RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='CARGO_INCOMPATIBLE',MESSAGE='CARGO_INCOMPATIBLE';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.production_unit_events e JOIN public.operations p ON(p.laboratory_id,p.actor_id,p.operation_id)=(e.laboratory_id,e.actor_id,e.operation_id)WHERE e.laboratory_id=NEW.laboratory_id AND e.unit_id=NEW.id AND e.type='creada'AND p.command='incorporarOrdenCaptura')THEN RAISE EXCEPTION 'INCORPORACION_SIN_OPERACION';END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER capture_native_incorporation_complete AFTER INSERT ON public.production_units DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.capture_check_native_incorporation();
CREATE FUNCTION public.capture_guard_native_unit_event()RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE o public.orders;u public.production_units;
BEGIN
 IF NEW.type<>'creada'THEN RETURN NEW;END IF;
 SELECT * INTO u FROM public.production_units WHERE laboratory_id=NEW.laboratory_id AND id=NEW.unit_id;
 SELECT * INTO o FROM public.orders WHERE laboratory_id=u.laboratory_id AND id=u.order_id;
 IF o.capture_schema IS DISTINCT FROM 'captura-v1'THEN RETURN NEW;END IF;
 IF u.created_by IS DISTINCT FROM NEW.actor_id THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 PERFORM public.require_command_authority(NEW.laboratory_id,NEW.actor_id,NEW.operation_id,'incorporarOrdenCaptura','ordenes.revisar');
 RETURN NEW;
END $$;
CREATE TRIGGER capture_guard_native_unit_event BEFORE INSERT ON public.production_unit_events FOR EACH ROW EXECUTE FUNCTION public.capture_guard_native_unit_event();
REVOKE ALL ON FUNCTION public.capture_check_native_incorporation(),public.capture_guard_native_unit_event()FROM PUBLIC;
ALTER TABLE public.work_admin ADD CONSTRAINT capture_work_frozen_quote_fk FOREIGN KEY(laboratory_id,order_id,frozen_quote_revision)REFERENCES public.order_quotes(laboratory_id,order_id,quote_revision);
CREATE INDEX capture_work_frozen_quote ON public.work_admin(laboratory_id,order_id,frozen_quote_revision)WHERE frozen_quote_revision IS NOT NULL;

CREATE FUNCTION public.captura_congelar_trabajos(lab uuid,ord uuid,actor uuid,operation uuid,quote bigint)RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE a public.order_admin;
BEGIN
 PERFORM public.require_command_authority(lab,actor,operation,'incorporarOrdenCaptura','ordenes.revisar');
 SELECT * INTO a FROM public.order_admin WHERE laboratory_id=lab AND order_id=ord FOR UPDATE;
 IF a.frozen_at IS NULL OR a.frozen_by<>actor OR a.frozen_quote_revision<>quote OR a.current_quote_revision<>quote OR a.approved_at IS NULL OR a.cancelled_at IS NOT NULL OR a.delivered_at IS NOT NULL THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 INSERT INTO public.work_admin(laboratory_id,work_id,order_id,frozen_quote_revision,frozen_at)
 SELECT laboratory_id,id,order_id,quote,a.frozen_at FROM public.works WHERE laboratory_id=lab AND order_id=ord AND retired_at IS NULL
 ON CONFLICT(laboratory_id,work_id)DO UPDATE SET frozen_quote_revision=excluded.frozen_quote_revision,frozen_at=excluded.frozen_at,revision=work_admin.revision+1;
END $$;
REVOKE ALL ON FUNCTION public.captura_congelar_trabajos(uuid,uuid,uuid,uuid,bigint)FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.captura_congelar_trabajos(uuid,uuid,uuid,uuid,bigint)TO innovatech_api;
