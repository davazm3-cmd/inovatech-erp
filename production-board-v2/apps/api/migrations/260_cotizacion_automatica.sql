-- 260 · Cotización automática (David, 2026-12-07: «la orden recién llegada ya debe venir con su respectiva cotización… es el
-- sistema el que debe recotizar cuando termino de llenar la orden»). El disparador de order_quotes admite, además de las
-- ramas de 174, la cotización «Cotización automática» (kind 'guardada') que el servidor guarda dentro de enviar, editar,
-- aceptar o resolver una solicitud, sin pedir ordenes.economia al actor: exige la operación reservada del propio actor sobre
-- esa orden y un contexto activo suyo con acceso a ella. El resto del disparador queda igual que en 174.
CREATE OR REPLACE FUNCTION public.capture_guard_new_quote() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE a public.order_admin;actual bigint;schema text;cmd text;
BEGIN
 SELECT * INTO a FROM public.order_admin WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id FOR UPDATE;
 SELECT capture_schema INTO schema FROM public.orders WHERE laboratory_id=NEW.laboratory_id AND id=NEW.order_id;
 IF NEW.kind='legado' THEN
  IF schema='captura-v1' THEN RAISE EXCEPTION 'LEGADO_NO_PERMITIDO';END IF;RETURN NEW;
 END IF;
 IF a.frozen_at IS NOT NULL THEN RAISE EXCEPTION 'PRECIO_CONGELADO';END IF;
 IF a.cancelled_at IS NOT NULL OR a.delivered_at IS NOT NULL THEN RAISE EXCEPTION 'ORDEN_CERRADA';END IF;
 SELECT coalesce(max(quote_revision),0)+1 INTO actual FROM public.order_quotes WHERE laboratory_id=NEW.laboratory_id AND order_id=NEW.order_id;
 IF NEW.quote_revision<>actual THEN RAISE EXCEPTION 'REVISION_CAMBIO';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.operations o WHERE o.laboratory_id=NEW.laboratory_id AND o.actor_id=NEW.created_by
  AND o.operation_id=NEW.operation_id AND o.status IS NULL)
  OR NOT EXISTS(SELECT 1 FROM public.order_contexts oc
   WHERE oc.laboratory_id=NEW.laboratory_id AND oc.id=NEW.context_id AND oc.user_id=NEW.created_by AND oc.active)
 THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 IF NEW.kind='aceptada_portal' AND (NEW.accepted_by<>NEW.created_by OR NEW.accepted_context_id<>NEW.context_id)
 THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 SELECT command INTO cmd FROM public.operations WHERE laboratory_id=NEW.laboratory_id AND actor_id=NEW.created_by AND operation_id=NEW.operation_id;
 IF NEW.kind<>'aceptada_portal' THEN
  IF cmd='crearRepeticionCaptura' THEN
   PERFORM public.require_command_authority(NEW.laboratory_id,NEW.created_by,NEW.operation_id,cmd,'ordenes.crear');
   IF NOT EXISTS(SELECT 1 FROM public.order_repetitions r WHERE r.laboratory_id=NEW.laboratory_id AND r.order_id=NEW.order_id AND r.created_by=NEW.created_by AND r.context_id=NEW.context_id AND r.operation_id=NEW.operation_id) THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
  ELSIF cmd='cotizarAltaAceptacionCaptura' THEN
   PERFORM public.require_command_authority(NEW.laboratory_id,NEW.created_by,NEW.operation_id,cmd,'ordenes.revisar');
   IF NEW.kind<>'guardada' OR NOT EXISTS(
    SELECT 1 FROM public.operations op JOIN public.orders ord
     ON(ord.laboratory_id,ord.id)=(op.laboratory_id,op.order_id)
     JOIN public.order_admin adm
     ON(adm.laboratory_id,adm.order_id)=(ord.laboratory_id,ord.id)
     JOIN public.order_contexts ctx ON(ctx.laboratory_id,ctx.id)=(ord.laboratory_id,NEW.context_id)
    WHERE op.laboratory_id=NEW.laboratory_id AND op.actor_id=NEW.created_by
     AND op.operation_id=NEW.operation_id AND op.order_id=NEW.order_id
     AND op.context_id=NEW.context_id AND op.status IS NULL
     AND ord.captured_by=NEW.created_by AND ord.submitted_at IS NULL
     AND adm.review_status='borrador' AND adm.published_at IS NULL
     AND (ctx.customer_id=ord.customer_id OR (ctx.kind='lab_staff' AND ctx.capture_duty='reception' AND ctx.customer_id IS NULL))
     AND ctx.kind IN('lab_staff','lab_admin','technician')
   ) THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
  ELSIF NEW.kind='guardada' AND NEW.reason='Cotización automática'
   AND cmd IN('enviarBorradorCaptura','convertirPresupuestoCaptura','editarCapturaOrden','aceptarPedidoCaptura','resolverSolicitudCambioCaptura') THEN
   -- David, 2026-12-07: el sistema cotiza solo. Sin permiso de economía, pero solo dentro de un comando de captura del propio
   -- actor, con el contexto activo de esa orden y la marca fija del motivo; el API nunca recibe importes del navegador.
   IF NOT EXISTS(SELECT 1 FROM public.operations op JOIN public.orders ord ON(ord.laboratory_id,ord.id)=(op.laboratory_id,op.order_id)
     JOIN public.order_contexts ctx ON(ctx.laboratory_id,ctx.id,ctx.user_id)=(op.laboratory_id,NEW.context_id,op.actor_id)
    WHERE op.laboratory_id=NEW.laboratory_id AND op.actor_id=NEW.created_by AND op.operation_id=NEW.operation_id
     AND op.order_id=NEW.order_id AND op.context_id=NEW.context_id AND op.status IS NULL AND ctx.active
     AND ctx.kind IN('lab_staff','lab_admin','technician','clinic_admin','clinic_staff','clinic_dentist','independent_dentist')
     AND(ctx.customer_id=ord.customer_id OR(ctx.kind='lab_staff' AND ctx.capture_duty='reception' AND ctx.customer_id IS NULL)))
   THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
  ELSE
   BEGIN PERFORM public.require_command_authority(NEW.laboratory_id,NEW.created_by,NEW.operation_id,cmd,'ordenes.economia');
   EXCEPTION WHEN OTHERS THEN PERFORM public.require_command_authority(NEW.laboratory_id,NEW.created_by,NEW.operation_id,cmd,'finanzas.leer');END;
  END IF;
 ELSIF NOT EXISTS(SELECT 1 FROM public.order_contexts oc JOIN public.orders o ON(o.laboratory_id,o.customer_id)=(oc.laboratory_id,oc.customer_id)
  JOIN public.order_context_grants cg ON(cg.laboratory_id,cg.context_id)=(oc.laboratory_id,oc.id)
  WHERE oc.laboratory_id=NEW.laboratory_id AND oc.id=NEW.context_id AND o.id=NEW.order_id
   AND oc.kind IN('independent_dentist','clinic_admin') AND cg.permission='orders.economy.read')
 THEN RAISE EXCEPTION 'NO_AUTORIZADO';END IF;
 RETURN NEW;
END $$;
