-- 018: cierre persistente de intenciones de autorización de resoluciones (incremento IV).
-- Mismo protocolo que 015 (surtido) y 016 (recepción): identidad (laboratorio, actor, clave), el
-- mismo bloqueo de intención (intent_key_lock) y la misma función de exclusión en operations y en
-- las tablas de cierre. Un cierre NO resuelve el evento ni cancela la orden: solo impide que esa
-- clave del actor ejecute posteriormente autorizarYReanudar (ni ningún otro comando).
-- Además se impiden cierres contradictorios: una clave cerrada como intención de resolución no
-- puede cerrarse también como intención de surtido o recepción, ni al revés (P0C03). La relación
-- entre cierres de surtido y de recepción no cambia.
-- El owner (superusuario local) sigue siendo una frontera privilegiada.

CREATE TABLE public.resolucion_intent_closures (
 laboratory_id uuid NOT NULL, actor_id uuid NOT NULL, operation_id uuid NOT NULL, event_id uuid NOT NULL,
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 500),
 closed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,actor_id) REFERENCES public.users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,event_id) REFERENCES public.business_events(laboratory_id,id)
);
CREATE INDEX resolucion_intent_closures_event ON public.resolucion_intent_closures(laboratory_id,event_id,closed_at);
CREATE TRIGGER immutable_resolucion_closure BEFORE UPDATE OR DELETE ON public.resolucion_intent_closures
 FOR EACH ROW EXECUTE FUNCTION public.immutable_record();

-- Exclusión ampliada. Toda inserción en operations o en una tabla de cierre toma primero el bloqueo
-- de intención de su identidad; la decisión se toma bajo ese bloqueo.
CREATE OR REPLACE FUNCTION public.guard_intent_exclusion() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 PERFORM public.intent_key_lock(NEW.laboratory_id,NEW.actor_id,NEW.operation_id);
 IF TG_TABLE_NAME='operations' THEN
  IF EXISTS(SELECT 1 FROM public.surtido_intent_closures c
    WHERE (c.laboratory_id,c.actor_id,c.operation_id)=(NEW.laboratory_id,NEW.actor_id,NEW.operation_id))
   OR EXISTS(SELECT 1 FROM public.recepcion_intent_closures c
    WHERE (c.laboratory_id,c.actor_id,c.operation_id)=(NEW.laboratory_id,NEW.actor_id,NEW.operation_id))
   OR EXISTS(SELECT 1 FROM public.resolucion_intent_closures c
    WHERE (c.laboratory_id,c.actor_id,c.operation_id)=(NEW.laboratory_id,NEW.actor_id,NEW.operation_id)) THEN
   RAISE EXCEPTION USING ERRCODE='P0C01', MESSAGE='OPERACION_CERRADA';
  END IF;
 ELSE
  IF EXISTS(SELECT 1 FROM public.operations o
    WHERE (o.laboratory_id,o.actor_id,o.operation_id)=(NEW.laboratory_id,NEW.actor_id,NEW.operation_id)) THEN
   RAISE EXCEPTION USING ERRCODE='P0C02', MESSAGE='OPERACION_YA_REGISTRADA';
  END IF;
  IF TG_TABLE_NAME='resolucion_intent_closures' AND (
    EXISTS(SELECT 1 FROM public.surtido_intent_closures c
     WHERE (c.laboratory_id,c.actor_id,c.operation_id)=(NEW.laboratory_id,NEW.actor_id,NEW.operation_id))
    OR EXISTS(SELECT 1 FROM public.recepcion_intent_closures c
     WHERE (c.laboratory_id,c.actor_id,c.operation_id)=(NEW.laboratory_id,NEW.actor_id,NEW.operation_id))) THEN
   RAISE EXCEPTION USING ERRCODE='P0C03', MESSAGE='CIERRE_INCOMPATIBLE';
  END IF;
  IF TG_TABLE_NAME IN ('surtido_intent_closures','recepcion_intent_closures') AND
    EXISTS(SELECT 1 FROM public.resolucion_intent_closures c
     WHERE (c.laboratory_id,c.actor_id,c.operation_id)=(NEW.laboratory_id,NEW.actor_id,NEW.operation_id)) THEN
   RAISE EXCEPTION USING ERRCODE='P0C03', MESSAGE='CIERRE_INCOMPATIBLE';
  END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_intent_exclusion() FROM PUBLIC;
CREATE TRIGGER guard_resolucion_closure BEFORE INSERT ON public.resolucion_intent_closures
 FOR EACH ROW EXECUTE FUNCTION public.guard_intent_exclusion();

REVOKE ALL ON public.resolucion_intent_closures FROM PUBLIC;
GRANT SELECT,INSERT ON public.resolucion_intent_closures TO innovatech_api;
COMMENT ON TABLE public.resolucion_intent_closures IS
 'Cierre persistente de una intención de autorización (autorizarYReanudar) sin resultado. Inmutable. No resuelve el evento.';
