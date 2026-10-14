-- S2-A L7: el runtime no recibe escritura directa sobre compromisos.
INSERT INTO public.commands(name) VALUES('ajustarAdministracionCaptura') ON CONFLICT DO NOTHING;
CREATE FUNCTION public.capture_change_commitment(actor uuid,operation uuid,context_id uuid,target_order uuid,target_work uuid,new_date date,reason_code text,reason_text text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
#variable_conflict use_variable
DECLARE lab uuid:=public.single_laboratory(); ord public.order_admin; old_date date; label text; permission text;
BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM public.user_grants g WHERE g.laboratory_id=lab AND g.user_id=actor AND g.permission='ordenes.gestionar' AND g.scope='laboratorio')
  OR EXISTS(SELECT 1 FROM public.user_roles ur JOIN public.role_permissions rp ON(rp.laboratory_id,rp.role_id)=(ur.laboratory_id,ur.role_id)
   WHERE ur.laboratory_id=lab AND ur.user_id=actor AND rp.permission='ordenes.gestionar' AND rp.scope='laboratorio')
  THEN 'ordenes.gestionar' ELSE 'ordenes.revisar' END INTO permission;
 PERFORM public.require_command_authority(lab,actor,operation,'ajustarAdministracionCaptura',permission);
 IF NOT EXISTS(SELECT 1 FROM public.order_contexts ctx JOIN public.orders o ON o.laboratory_id=ctx.laboratory_id AND o.id=target_order
   JOIN public.order_context_grants gr ON(gr.laboratory_id,gr.context_id)=(ctx.laboratory_id,ctx.id) AND gr.permission='orders.read'
   WHERE ctx.laboratory_id=lab AND ctx.id=context_id AND ctx.user_id=actor AND ctx.active AND ctx.kind='lab_staff'
   AND (ctx.customer_id=o.customer_id OR ctx.capture_duty='reception' AND ctx.customer_id IS NULL)) THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 SELECT * INTO ord FROM public.order_admin WHERE laboratory_id=lab AND order_id=target_order FOR UPDATE;
 IF ord.approved_at IS NULL OR ord.review_status<>'revisada_conforme' OR ord.cancelled_at IS NOT NULL OR ord.delivered_at IS NOT NULL
  OR EXISTS(SELECT 1 FROM public.order_terminations t WHERE t.laboratory_id=lab AND t.order_id=target_order) THEN RAISE EXCEPTION 'TRANSICION_INVALIDA';END IF;
 SELECT wa.committed_due_date INTO old_date FROM public.work_admin wa JOIN public.works w ON(w.laboratory_id,w.id)=(wa.laboratory_id,wa.work_id)
  WHERE wa.laboratory_id=lab AND wa.order_id=target_order AND wa.work_id=target_work AND w.retired_at IS NULL FOR UPDATE OF wa;
 IF NOT FOUND THEN RAISE EXCEPTION 'TRABAJO_AJENO';END IF;
 IF old_date=new_date THEN RAISE EXCEPTION 'SIN_CAMBIOS';END IF;
 SELECT r.label INTO label FROM public.capture_system_reasons r WHERE r.kind='fecha_compromiso' AND r.code=reason_code;
 IF label IS NULL OR coalesce(length(btrim(reason_text)),0) NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'MOTIVO_REQUERIDO';END IF;
 UPDATE public.work_admin SET committed_due_date=new_date,revision=revision+1 WHERE laboratory_id=lab AND work_id=target_work;
 INSERT INTO public.work_commitment_changes(laboratory_id,id,order_id,work_id,previous_date,new_date,proposed_date,reason_code,reason_label,reason,actor_id,operation_id)
  SELECT lab,gen_random_uuid(),target_order,target_work,old_date,new_date,wa.proposed_due_date,reason_code,label,btrim(reason_text),actor,operation
  FROM public.work_admin wa WHERE wa.laboratory_id=lab AND wa.work_id=target_work;
 UPDATE public.order_admin SET committed_due_date=(SELECT max(wa.committed_due_date) FROM public.work_admin wa JOIN public.works w ON(w.laboratory_id,w.id)=(wa.laboratory_id,wa.work_id)
  WHERE wa.laboratory_id=lab AND wa.order_id=target_order AND w.retired_at IS NULL),revision=revision+1
  WHERE laboratory_id=lab AND order_id=target_order;
END $$;
REVOKE ALL ON FUNCTION public.capture_change_commitment(uuid,uuid,uuid,uuid,uuid,date,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.capture_change_commitment(uuid,uuid,uuid,uuid,uuid,date,text,text) TO innovatech_api;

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
  OR (old_h.instructions,old_h.received_at,old_h.requested_due_date)
     IS NOT DISTINCT FROM (new_h.instructions,new_h.received_at,new_h.requested_due_date)
  OR (old_h.instructions IS DISTINCT FROM new_h.instructions AND (permission <> 'ordenes.gestionar' OR NOT EXISTS (
   SELECT 1 FROM public.user_grants g WHERE g.laboratory_id=NEW.laboratory_id AND g.user_id=NEW.actor_id AND g.permission='ordenes.revisar' AND g.scope='laboratorio')
   AND NOT EXISTS (SELECT 1 FROM public.user_roles ur JOIN public.role_permissions rp ON(rp.laboratory_id,rp.role_id)=(ur.laboratory_id,ur.role_id)
   WHERE ur.laboratory_id=NEW.laboratory_id AND ur.user_id=NEW.actor_id AND rp.permission='ordenes.revisar' AND rp.scope='laboratorio')))
  OR (to_jsonb(old_h)-'header_revision'-'instructions'-'received_at'-'requested_due_date'-'patient_comparison_key') IS DISTINCT FROM
     (to_jsonb(new_h)-'header_revision'-'instructions'-'received_at'-'requested_due_date'-'patient_comparison_key')
 THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='TRANSICION_INVALIDA',MESSAGE='TRANSICION_INVALIDA'; END IF;
 RETURN NEW;
END $$;
