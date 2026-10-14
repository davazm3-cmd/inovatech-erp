CREATE OR REPLACE FUNCTION public.guard_capture_state_change() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE cmd text;ctx public.order_contexts;ord public.orders;admin_rev bigint;op public.operations;solicitud public.order_change_requests;
BEGIN
 SELECT command INTO cmd FROM public.operations WHERE laboratory_id=NEW.laboratory_id AND actor_id=NEW.actor_id AND operation_id=NEW.operation_id AND status IS NULL;
 IF cmd IS NULL OR NOT ((NEW.kind='publicacion' AND cmd='publicarPresupuestoCaptura')
  OR(NEW.kind='envio' AND cmd IN('enviarBorradorCaptura','enviarOrden','registrarOrdenCaptura','convertirPresupuestoCaptura','crearRepeticionCaptura','resolverAprobacionClinica'))
  OR(NEW.kind='descarte' AND cmd='descartarBorradorCaptura') OR(NEW.kind='restauracion' AND cmd='restaurarBorradorCaptura')
  OR(NEW.kind='cancelacion' AND cmd IN('cancelarOrden','cancelarOrdenCaptura','resolverSolicitudCambioCaptura')) OR(NEW.kind='descancelacion' AND cmd IN('descancelarOrden','descancelarOrdenCaptura'))
  OR(NEW.kind='retiro_trabajo' AND cmd IN('retirarTrabajo','retirarTrabajoCaptura')) OR(NEW.kind='cancelacion_trabajo' AND cmd IN('cancelarTrabajo','cancelarTrabajoCaptura'))
  OR(NEW.kind='restauracion_trabajo' AND cmd IN('restaurarTrabajo','restaurarTrabajoCaptura')))
 THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='capture_state_command',MESSAGE='La historia exige una operación reservada para esta intención.';END IF;
 IF cmd='resolverSolicitudCambioCaptura' THEN
  SELECT * INTO op FROM public.operations WHERE laboratory_id=NEW.laboratory_id AND actor_id=NEW.actor_id AND operation_id=NEW.operation_id AND order_id=NEW.order_id AND context_id=NEW.context_id AND status IS NULL AND command=cmd;
  SELECT * INTO solicitud FROM public.order_change_requests WHERE laboratory_id=NEW.laboratory_id AND id=NEW.change_request_id AND order_id=NEW.order_id AND request_kind='cancelacion' AND status='abierta';
  IF op.operation_id IS NULL OR solicitud.id IS NULL OR NEW.kind<>'cancelacion' OR NEW.side<>'laboratorio' OR solicitud.base_order_revision+1<>NEW.order_revision OR NOT EXISTS(SELECT 1 FROM public.order_contexts WHERE laboratory_id=NEW.laboratory_id AND id=NEW.context_id AND user_id=NEW.actor_id AND active AND kind='lab_staff') THEN
   RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='capture_request_cancellation_intent',MESSAGE='La cancelación debe corresponder a la solicitud vigente y su intención reservada.';END IF;
  PERFORM public.require_command_authority(NEW.laboratory_id,NEW.actor_id,NEW.operation_id,cmd,'ordenes.cancelar');
 ELSIF NEW.change_request_id IS NOT NULL THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='capture_request_cancellation_intent',MESSAGE='Esta intención no aplica una solicitud de cancelación.';
 END IF;
 IF cmd='crearRepeticionCaptura' AND NOT EXISTS(SELECT 1 FROM public.order_repetitions r WHERE r.laboratory_id=NEW.laboratory_id AND r.order_id=NEW.order_id AND r.created_by=NEW.actor_id AND r.context_id=NEW.context_id AND r.operation_id=NEW.operation_id) THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 IF cmd='resolverAprobacionClinica' AND NOT EXISTS(SELECT 1 FROM public.order_clinic_approvals d WHERE d.laboratory_id=NEW.laboratory_id AND d.order_id=NEW.order_id AND d.result='aprobada' AND d.decided_by=NEW.actor_id AND d.decided_context_id=NEW.context_id AND d.operation_id=NEW.operation_id) THEN RAISE EXCEPTION 'NO_AUTORIZADO' USING ERRCODE='23514',CONSTRAINT='NO_AUTORIZADO';END IF;
 SELECT * INTO ctx FROM public.order_contexts WHERE laboratory_id=NEW.laboratory_id AND id=NEW.context_id AND user_id=NEW.actor_id AND active;
 IF NOT FOUND OR NEW.side IS DISTINCT FROM (CASE WHEN ctx.kind IN('lab_staff','lab_admin','technician') THEN 'laboratorio' ELSE 'clinica' END) THEN
  RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='capture_state_actor_context',MESSAGE='La historia exige el contexto vigente del actor.';END IF;
 SELECT * INTO ord FROM public.orders WHERE laboratory_id=NEW.laboratory_id AND id=NEW.order_id;
 SELECT revision INTO admin_rev FROM public.order_admin WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id;
 IF NEW.admin_revision IS NOT NULL AND NEW.admin_revision<>admin_rev THEN RAISE EXCEPTION 'capture history administration revision mismatch';END IF;
 NEW.admin_revision:=admin_rev;
 IF NEW.order_revision<>ord.revision OR(ctx.customer_id IS NOT NULL AND ctx.customer_id<>ord.customer_id) THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='capture_state_order_context',MESSAGE='La historia no corresponde a la revisión o alcance de la orden.';END IF;
 IF NEW.kind IN('descarte','restauracion') AND ord.captured_by<>NEW.actor_id THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='capture_trash_owner',MESSAGE='Solo el autor administra su papelera.';END IF;
 IF NEW.kind='publicacion' AND NEW.side<>'laboratorio' THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='capture_publication_lab',MESSAGE='Solo el laboratorio publica presupuestos.';END IF;
 IF NEW.related_order_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.orders WHERE laboratory_id=NEW.laboratory_id AND id=NEW.related_order_id AND customer_id=ord.customer_id) THEN
  RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='capture_state_related_customer',MESSAGE='La orden relacionada debe pertenecer al mismo cliente.';END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_capture_state_change()FROM PUBLIC;
