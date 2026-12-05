-- CAP-01 (David, 2026-11-10: «la fecha compromiso se recorre los días que el trabajo estuvo en prueba. Cambiar SPEC y código»;
-- SPEC R-142): al volver una prueba del dentista, la fecha compromiso de su trabajo se recorre los días hábiles que estuvo con él,
-- como un cambio de fecha compromiso con motivo del sistema (historial en work_commitment_changes) y aviso a la clínica.
-- La API calcula la fecha nueva con el calendario laboral y llama a esta función en la misma transacción del evento de la prueba.
-- La autoridad es el propio evento: la función solo actúa si, con ese actor y esa operación, se acaba de registrar el regreso
-- («de_regreso») o la respuesta («aprobada», «requiere_ajuste») de esa prueba. Quien registra eso ya pasó la autorización del
-- comando de pruebas (laboratorio con ordenes.gestionar o el dentista de la orden en el portal); no se pide ordenes.gestionar aquí.
-- El motivo «prueba» / «Prueba con el dentista» es del sistema y solo lo escribe esta función: no se agrega a
-- capture_system_reasons, la lista cerrada que se elige a mano (decisión 48 de cierre, migración 198), así que ningún cambio
-- manual de fecha lo puede usar.
-- Revisión de seguridad (ronda 1): la función solo actúa dentro de la operación en curso del comando de pruebas
-- (operations.command='registrarEventoPruebaCaptura' y status IS NULL), con un evento de esta misma transacción, y no recorre
-- más de 366 días de una vez.

CREATE FUNCTION public.capture_shift_commitment_for_proof(actor uuid,operation uuid,target_order uuid,target_proof uuid,new_date date,reason_text text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
#variable_conflict use_variable
DECLARE lab uuid:=public.single_laboratory(); ord public.order_admin; target_work uuid; old_date date; label text:='Prueba con el dentista';
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.operations o WHERE o.laboratory_id=lab AND o.actor_id=actor AND o.operation_id=operation
   AND o.command='registrarEventoPruebaCaptura' AND o.status IS NULL) THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 SELECT p.work_id INTO target_work FROM public.order_proof_events e
  JOIN public.order_proofs p ON(p.laboratory_id,p.id)=(e.laboratory_id,e.proof_id)
  WHERE e.laboratory_id=lab AND e.proof_id=target_proof AND e.actor_id=actor AND e.operation_id=operation
   AND e.kind IN('aprobada','requiere_ajuste','de_regreso') AND p.order_id=target_order AND e.at>=transaction_timestamp();
 IF NOT FOUND OR target_work IS NULL THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 IF EXISTS(SELECT 1 FROM public.work_commitment_changes ch WHERE ch.laboratory_id=lab AND ch.work_id=target_work
   AND ch.actor_id=actor AND ch.operation_id=operation) THEN RAISE EXCEPTION 'SIN_CAMBIOS';END IF;
 SELECT * INTO ord FROM public.order_admin WHERE laboratory_id=lab AND order_id=target_order FOR UPDATE;
 IF ord.approved_at IS NULL OR ord.cancelled_at IS NOT NULL OR ord.delivered_at IS NOT NULL THEN RAISE EXCEPTION 'TRANSICION_INVALIDA';END IF;
 SELECT wa.committed_due_date INTO old_date FROM public.work_admin wa JOIN public.works w ON(w.laboratory_id,w.id)=(wa.laboratory_id,wa.work_id)
  WHERE wa.laboratory_id=lab AND wa.order_id=target_order AND wa.work_id=target_work AND w.retired_at IS NULL FOR UPDATE OF wa;
 IF NOT FOUND OR old_date IS NULL THEN RAISE EXCEPTION 'TRABAJO_AJENO';END IF;
 IF new_date<=old_date THEN RAISE EXCEPTION 'SIN_CAMBIOS';END IF;
 IF new_date>old_date+366 THEN RAISE EXCEPTION 'DATOS_INVALIDOS';END IF;
 IF coalesce(length(btrim(reason_text)),0) NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'MOTIVO_REQUERIDO';END IF;
 UPDATE public.work_admin SET committed_due_date=new_date,revision=revision+1 WHERE laboratory_id=lab AND work_id=target_work;
 INSERT INTO public.work_commitment_changes(laboratory_id,id,order_id,work_id,previous_date,new_date,proposed_date,reason_code,reason_label,reason,actor_id,operation_id)
  SELECT lab,gen_random_uuid(),target_order,target_work,old_date,new_date,wa.proposed_due_date,'prueba',label,btrim(reason_text),actor,operation
  FROM public.work_admin wa WHERE wa.laboratory_id=lab AND wa.work_id=target_work;
 UPDATE public.order_admin SET committed_due_date=(SELECT max(wa.committed_due_date) FROM public.work_admin wa JOIN public.works w ON(w.laboratory_id,w.id)=(wa.laboratory_id,wa.work_id)
  WHERE wa.laboratory_id=lab AND wa.order_id=target_order AND w.retired_at IS NULL),revision=revision+1
  WHERE laboratory_id=lab AND order_id=target_order;
END $$;
REVOKE ALL ON FUNCTION public.capture_shift_commitment_for_proof(uuid,uuid,uuid,uuid,date,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.capture_shift_commitment_for_proof(uuid,uuid,uuid,uuid,date,text) TO innovatech_api;
