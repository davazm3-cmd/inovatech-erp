-- R192/R198: retirement is a pointer change; its immutable history remains.
INSERT INTO public.commands(name) VALUES('retirarTrabajoCaptura'),('restaurarTrabajoCaptura') ON CONFLICT DO NOTHING;
CREATE OR REPLACE FUNCTION public.guard_work_revision() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE op public.operations;h public.order_state_changes;
BEGIN
 IF NEW.position IS DISTINCT FROM OLD.position THEN RAISE EXCEPTION 'work revision transition not allowed';END IF;
 IF OLD.retired_at IS NOT NULL THEN
  IF NEW.retired_at IS NOT NULL OR NEW.work_revision IS DISTINCT FROM OLD.work_revision THEN RAISE EXCEPTION 'retired work is immutable';END IF;
  SELECT * INTO h FROM public.order_state_changes WHERE laboratory_id=OLD.laboratory_id AND work_id=OLD.id AND kind='restauracion_trabajo' ORDER BY at DESC,id DESC LIMIT 1;
  SELECT * INTO op FROM public.operations WHERE laboratory_id=h.laboratory_id AND actor_id=h.actor_id AND operation_id=h.operation_id AND status IS NULL AND command='restaurarTrabajoCaptura';
  IF op.operation_id IS NULL OR op.order_id IS DISTINCT FROM OLD.order_id THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='NO_AUTORIZADO',MESSAGE='NO_AUTORIZADO';END IF;
  PERFORM public.require_command_authority(OLD.laboratory_id,h.actor_id,h.operation_id,'restaurarTrabajoCaptura','ordenes.gestionar');
 ELSIF NEW.retired_at IS NULL THEN
  IF NEW.work_revision IS DISTINCT FROM OLD.work_revision+1 THEN RAISE EXCEPTION 'work revision transition not allowed';END IF;
 ELSIF NEW.work_revision IS DISTINCT FROM OLD.work_revision THEN RAISE EXCEPTION 'work revision transition not allowed';
 END IF;
 IF EXISTS(SELECT 1 FROM public.production_units WHERE laboratory_id=NEW.laboratory_id AND work_id=NEW.id) THEN RAISE EXCEPTION 'incorporated work content is immutable';END IF;
 RETURN NEW;
END $$;
-- Narrow security-definer entry point; no runtime permission expansion.
CREATE FUNCTION public.captura_cambiar_vigencia_trabajo(lab uuid,actor uuid,operation uuid,orderid uuid,workid uuid,restore boolean,reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE w public.works;o public.operations;h public.order_state_changes;cmd text;a public.order_admin;
BEGIN
 cmd:=CASE WHEN restore THEN 'restaurarTrabajoCaptura' ELSE 'retirarTrabajoCaptura' END;
 PERFORM public.require_command_authority(lab,actor,operation,cmd,'ordenes.gestionar');
 SELECT * INTO o FROM public.operations WHERE laboratory_id=lab AND actor_id=actor AND operation_id=operation AND status IS NULL AND command=cmd;
 SELECT * INTO a FROM public.order_admin WHERE laboratory_id=lab AND order_id=orderid FOR UPDATE;
 IF a.delivered_at IS NOT NULL THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='ORDEN_ENTREGADA',MESSAGE='ORDEN_ENTREGADA';END IF;
 IF EXISTS(SELECT 1 FROM public.order_terminations WHERE laboratory_id=lab AND order_id=orderid) THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='ORDEN_TERMINADA',MESSAGE='ORDEN_TERMINADA';END IF;
 IF a.cancelled_at IS NOT NULL OR a.discarded_at IS NOT NULL OR public.capture_pending_clinic_approval(lab,orderid) IS NOT NULL THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='TRANSICION_INVALIDA',MESSAGE='TRANSICION_INVALIDA';END IF;
 SELECT * INTO w FROM public.works WHERE laboratory_id=lab AND order_id=orderid AND id=workid FOR UPDATE;
 IF w.id IS NULL OR o.order_id IS DISTINCT FROM orderid THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='NO_AUTORIZADO',MESSAGE='NO_AUTORIZADO';END IF;
 SELECT * INTO h FROM public.order_state_changes WHERE laboratory_id=lab AND work_id=workid ORDER BY at DESC,id DESC LIMIT 1;
 IF h.id IS NULL OR h.operation_id<>operation OR h.actor_id<>actor OR h.context_id IS DISTINCT FROM o.context_id OR h.kind IS DISTINCT FROM (CASE WHEN restore THEN 'restauracion_trabajo' ELSE 'retiro_trabajo' END) THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='NO_AUTORIZADO',MESSAGE='NO_AUTORIZADO';END IF;
 IF restore THEN
  IF w.retired_at IS NULL OR EXISTS(SELECT 1 FROM public.production_units WHERE laboratory_id=lab AND order_id=orderid) THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='TRANSICION_INVALIDA',MESSAGE='TRANSICION_INVALIDA';END IF;
  UPDATE public.works SET retired_at=NULL,retired_by=NULL,retire_reason=NULL,retire_operation_id=NULL WHERE laboratory_id=lab AND id=workid;
 ELSE
  IF w.retired_at IS NOT NULL OR EXISTS(SELECT 1 FROM public.production_units WHERE laboratory_id=lab AND work_id=workid) OR NOT EXISTS(SELECT 1 FROM public.works WHERE laboratory_id=lab AND order_id=orderid AND retired_at IS NULL AND id<>workid) THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='TRANSICION_INVALIDA',MESSAGE='TRANSICION_INVALIDA';END IF;
  UPDATE public.works SET retired_at=clock_timestamp(),retired_by=actor,retire_reason=reason,retire_operation_id=operation WHERE laboratory_id=lab AND id=workid;
 END IF;
END $$;
REVOKE ALL ON FUNCTION public.captura_cambiar_vigencia_trabajo(uuid,uuid,uuid,uuid,uuid,boolean,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.captura_cambiar_vigencia_trabajo(uuid,uuid,uuid,uuid,uuid,boolean,text) TO innovatech_api;
