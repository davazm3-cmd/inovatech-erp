-- 191 · Hora opcional en la fecha deseada (Decisión de David, 2026-10-19; reemplaza DEC-CAP-87 «solo fecha, sin hora»
-- para la fecha deseada). La fecha deseada de la orden y la de cada trabajo admiten una hora opcional; la hora sin fecha no
-- existe. La fecha compromiso sigue siendo solo fecha. La hora es parte de la fecha deseada: se corrige igual que ella, con
-- el ajuste administrativo con motivo, también en producción.
ALTER TABLE public.order_header_versions ADD requested_due_time time(0) without time zone,
 ADD CONSTRAINT order_header_versions_hora_deseada_con_fecha CHECK(requested_due_time IS NULL OR requested_due_date IS NOT NULL);
ALTER TABLE public.work_versions ADD requested_due_time time(0) without time zone,
 ADD CONSTRAINT work_versions_hora_deseada_con_fecha CHECK(requested_due_time IS NULL OR requested_due_date IS NOT NULL);

-- Cambio de cabecera en producción (176): la hora deseada cambia junto con la fecha deseada.
-- S2-A L8: las fechas en producción admiten gestionar o revisar; instrucciones conservan ambas facultades.
CREATE OR REPLACE FUNCTION public.capture_guard_production_header_change() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE op public.operations;oa public.order_admin;o public.orders;old_h public.order_header_versions;new_h public.order_header_versions;permission text;
BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM public.user_grants g WHERE g.laboratory_id=NEW.laboratory_id AND g.user_id=NEW.actor_id AND g.permission='ordenes.gestionar' AND g.scope='laboratorio')
  OR EXISTS(SELECT 1 FROM public.user_roles ur JOIN public.role_permissions rp ON(rp.laboratory_id,rp.role_id)=(ur.laboratory_id,ur.role_id)
   WHERE ur.laboratory_id=NEW.laboratory_id AND ur.user_id=NEW.actor_id AND rp.permission='ordenes.gestionar' AND rp.scope='laboratorio')
  THEN 'ordenes.gestionar' ELSE 'ordenes.revisar' END INTO permission;
 PERFORM public.require_command_authority(NEW.laboratory_id,NEW.actor_id,NEW.operation_id,'cambiarCabeceraEnProduccion',permission);
 SELECT * INTO op FROM public.operations WHERE laboratory_id=NEW.laboratory_id AND actor_id=NEW.actor_id AND operation_id=NEW.operation_id
  AND command='cambiarCabeceraEnProduccion' AND status IS NULL AND order_id=NEW.order_id;
 SELECT * INTO oa FROM public.order_admin WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id FOR UPDATE;
 SELECT * INTO o FROM public.orders WHERE laboratory_id=NEW.laboratory_id AND id=NEW.order_id FOR UPDATE;
 SELECT * INTO old_h FROM public.order_header_versions WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id AND header_revision=NEW.base_header_revision;
 SELECT * INTO new_h FROM public.order_header_versions WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id AND header_revision=NEW.header_revision;
 IF op.operation_id IS NULL OR o.header_revision IS DISTINCT FROM NEW.base_header_revision OR oa.frozen_at IS NULL
  OR oa.cancelled_at IS NOT NULL OR oa.delivered_at IS NOT NULL OR oa.discarded_at IS NOT NULL
  OR EXISTS(SELECT 1 FROM public.order_terminations WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id)
  OR NOT EXISTS(SELECT 1 FROM public.production_units WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id)
  OR EXISTS(SELECT 1 FROM public.production_units WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id AND status<>'en_flujo')
  OR old_h.order_id IS NULL OR new_h.order_id IS NULL
  OR (old_h.instructions,old_h.received_at,old_h.requested_due_date,old_h.requested_due_time)
     IS NOT DISTINCT FROM (new_h.instructions,new_h.received_at,new_h.requested_due_date,new_h.requested_due_time)
  OR (old_h.instructions IS DISTINCT FROM new_h.instructions AND (permission <> 'ordenes.gestionar' OR NOT EXISTS (
   SELECT 1 FROM public.user_grants g WHERE g.laboratory_id=NEW.laboratory_id AND g.user_id=NEW.actor_id AND g.permission='ordenes.revisar' AND g.scope='laboratorio')
   AND NOT EXISTS (SELECT 1 FROM public.user_roles ur JOIN public.role_permissions rp ON(rp.laboratory_id,rp.role_id)=(ur.laboratory_id,ur.role_id)
   WHERE ur.laboratory_id=NEW.laboratory_id AND ur.user_id=NEW.actor_id AND rp.permission='ordenes.revisar' AND rp.scope='laboratorio')))
  OR (to_jsonb(old_h)-'header_revision'-'instructions'-'received_at'-'requested_due_date'-'requested_due_time'-'patient_comparison_key') IS DISTINCT FROM
     (to_jsonb(new_h)-'header_revision'-'instructions'-'received_at'-'requested_due_date'-'requested_due_time'-'patient_comparison_key')
 THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='TRANSICION_INVALIDA',MESSAGE='TRANSICION_INVALIDA'; END IF;
 RETURN NEW;
END $$;

-- Esta migración toca tablas fuente de Unidades (101) después de firmado su certificado: se recertifica como en la 186;
-- si un productor quedó incompleto, se detiene.
DO $$
DECLARE signature text;
BEGIN
 LOCK TABLE public.unit_changes,public.unit_change_state IN SHARE ROW EXCLUSIVE MODE;
 signature:=public.unit_change_fingerprint();
 IF signature IS NULL THEN RAISE EXCEPTION 'Productores de Unidades incompletos'; END IF;
 UPDATE public.unit_change_state SET fingerprint=signature WHERE id='unidades';
 IF NOT FOUND THEN RAISE EXCEPTION 'Certificado de Unidades ausente'; END IF;
END $$;
