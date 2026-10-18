-- CA215: explicit audience on new order events; historic rows remain laboratory-only.
ALTER TABLE public.order_events ADD COLUMN portal_audience text NOT NULL DEFAULT 'ninguna'
 CHECK(portal_audience IN('ninguna','clinica','clinica_importes'));
ALTER TABLE public.order_events ALTER COLUMN portal_audience DROP DEFAULT;

CREATE FUNCTION public.capture_order_event_audience() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,pg_temp AS $$
DECLARE capture text; file_visibility text; previous_visibility text;
BEGIN
 SELECT capture_schema INTO capture FROM public.orders
 WHERE laboratory_id=NEW.laboratory_id AND id=NEW.order_id;
 IF capture='captura-v1' AND NEW.type IN('archivo_subido','archivo_retirado','archivo_restaurado','archivo_reclasificado') THEN
  SELECT coalesce(v.visibility,a.visibility),v.previous_visibility
   INTO file_visibility,previous_visibility
   FROM public.attachments a
   LEFT JOIN LATERAL(SELECT c.visibility,c.previous_visibility FROM public.attachment_visibility_changes c
    WHERE c.laboratory_id=a.laboratory_id AND c.attachment_id=a.id ORDER BY c.seq DESC LIMIT 1)v ON true
   WHERE a.laboratory_id=NEW.laboratory_id AND a.entity='orden' AND a.entity_id=NEW.order_id
    AND a.id::text=NEW.data->>'attachment_id';
  NEW.portal_audience:=CASE
   WHEN file_visibility='compartida' OR(NEW.type='archivo_reclasificado' AND previous_visibility='compartida') THEN 'clinica'
   WHEN file_visibility='comercial' OR(NEW.type='archivo_reclasificado' AND previous_visibility='comercial') THEN 'clinica_importes'
   ELSE 'ninguna' END;
  RETURN NEW;
 END IF;
 NEW.portal_audience:=CASE
  WHEN capture IS DISTINCT FROM 'captura-v1' THEN 'ninguna'
  WHEN NEW.type IN('borrador_guardado','borrador_descartado','borrador_restaurado',
   'pedido_enviado','orden_registrada','orden_editada','orden_corregida',
   'revision_con_observaciones','pedido_devuelto','pedido_aceptado','pedido_por_aprobar','pedido_aprobado_clinica',
   'pedido_rechazado_clinica','cambio_solicitado','cambio_retirado','cambio_aplicado',
   'cambio_rechazado','datos_actualizados','cabecera_actualizada','orden_incorporada','orden_en_produccion',
   'orden_cancelada','orden_descancelada','orden_reabierta','estado_corregido',
   'trabajo_retirado','trabajo_cancelado','trabajo_restaurado','prueba_cerrada_por_cancelacion',
   'enlace_agregado','enlace_retirado','repeticion_creada','orden_agrupada','orden_desagrupada',
   'orden_entregada','entrega_parcial','compromiso_fijado','prueba_planeada','prueba_enviada',
   'prueba_de_regreso','prueba_aprobada','prueba_requiere_ajuste','prueba_cancelada') THEN 'clinica'
  WHEN NEW.type IN('presupuesto_publicado','presupuesto_convertido','cotizacion_guardada',
   'orden_recotizada','costo_aceptado','cotizacion_aceptada_portal','precio_congelado','urgencia_fijada') THEN 'clinica_importes'
  ELSE 'ninguna' END;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.capture_order_event_audience() FROM PUBLIC;
CREATE TRIGGER capture_order_event_audience BEFORE INSERT ON public.order_events
 FOR EACH ROW EXECUTE FUNCTION public.capture_order_event_audience();

-- Version differences belong to the same confirmed command and are never updated.
CREATE TABLE public.capture_order_history_edits(
 laboratory_id uuid NOT NULL,order_id uuid NOT NULL,actor_id uuid NOT NULL,operation_id uuid NOT NULL,
 before_data jsonb NOT NULL,after_data jsonb NOT NULL,
 PRIMARY KEY(laboratory_id,order_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,order_id) REFERENCES public.orders(laboratory_id,id),
 FOREIGN KEY(laboratory_id,actor_id,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 CHECK(jsonb_typeof(before_data)='object' AND jsonb_typeof(after_data)='object')
);
CREATE FUNCTION public.guard_capture_order_history_edit() RETURNS trigger LANGUAGE plpgsql
 SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.operations op JOIN public.orders o
  ON(o.laboratory_id,o.id)=(op.laboratory_id,NEW.order_id)
  WHERE op.laboratory_id=NEW.laboratory_id AND op.actor_id=NEW.actor_id
   AND op.operation_id=NEW.operation_id AND op.status IS NULL AND o.capture_schema='captura-v1'
   AND((op.command='editarCapturaOrden' AND op.order_id=NEW.order_id)
    OR(op.command='resolverSolicitudCambioCaptura'
    AND EXISTS(SELECT 1 FROM public.capture_change_request_applications m
     WHERE(m.laboratory_id,m.actor_id,m.operation_id,m.order_id)=(NEW.laboratory_id,NEW.actor_id,NEW.operation_id,NEW.order_id)))))
 THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='NO_AUTORIZADO',MESSAGE='NO_AUTORIZADO';END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_capture_order_history_edit() FROM PUBLIC;
CREATE TRIGGER guard_capture_order_history_edit BEFORE INSERT ON public.capture_order_history_edits
 FOR EACH ROW EXECUTE FUNCTION public.guard_capture_order_history_edit();
CREATE TRIGGER immutable_capture_order_history_edits BEFORE UPDATE OR DELETE
 ON public.capture_order_history_edits FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE TRIGGER health_record_change AFTER INSERT OR UPDATE OR DELETE ON public.capture_order_history_edits
 FOR EACH ROW EXECUTE FUNCTION public.health_record_change();
ALTER TABLE public.capture_order_history_edits ENABLE ALWAYS TRIGGER health_record_change;
CREATE TRIGGER health_record_truncate AFTER TRUNCATE ON public.capture_order_history_edits
 FOR EACH STATEMENT EXECUTE FUNCTION public.health_record_change();
ALTER TABLE public.capture_order_history_edits ENABLE ALWAYS TRIGGER health_record_truncate;
GRANT SELECT,INSERT ON public.capture_order_history_edits TO innovatech_api;
