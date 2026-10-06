-- 016: recepción de materiales (Fase 3.3).
-- Decisiones confirmadas por el usuario (2026-09-27): solo lotes vigentes con vencimiento conocido;
-- referencia obligatoria e informativa (sin unicidad); inventario.recibir para registrar e
-- inventario.leer para consultar, sin concesión automática; alta de lote durante la recepción
-- reutilizando la identidad (sku, código) y rechazando un vencimiento distinto.
--
-- La recepción es una ENTRADA GENERAL: no se asigna a una orden. business_events exige order_id,
-- así que no se emite evento; el comprobante sale de stock_receptions y de sus movimientos.

-- 1. Comando y permiso. El permiso se declara; no se concede a nadie aquí.
INSERT INTO public.commands(name) VALUES ('recibirMaterial');
INSERT INTO public.permissions(code) VALUES ('inventario.recibir');

-- 2. Cabecera inmutable de cada recepción confirmada. Identidad compartida: id. Identidad de la
--    operación: (laboratory_id, actor_id, operation_id), la misma de runCommand. Los movimientos
--    de la recepción se localizan por esa identidad y movement_type='recepcion'.
CREATE TABLE public.stock_receptions (
 laboratory_id uuid NOT NULL, id uuid NOT NULL, actor_id uuid NOT NULL, operation_id uuid NOT NULL,
 warehouse_id uuid NOT NULL,
 reference text NOT NULL CHECK(length(btrim(reference)) BETWEEN 1 AND 200 AND reference=btrim(reference)),
 lab_date date NOT NULL,
 created_lot_ids uuid[] NOT NULL DEFAULT '{}',
 received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,id),
 UNIQUE(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,actor_id,operation_id) REFERENCES public.operations(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,actor_id) REFERENCES public.users(laboratory_id,id),
 FOREIGN KEY(laboratory_id,warehouse_id) REFERENCES public.warehouses(laboratory_id,id)
);
CREATE INDEX stock_receptions_recent ON public.stock_receptions(laboratory_id,received_at DESC,id DESC);
CREATE TRIGGER immutable_stock_reception BEFORE UPDATE OR DELETE ON public.stock_receptions
 FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE INDEX stock_movements_operation ON public.stock_movements(laboratory_id,actor_id,operation_id) WHERE operation_id IS NOT NULL;
CREATE INDEX stock_movements_history ON public.stock_movements(laboratory_id,created_at DESC,id DESC);

-- 3. Alta de lotes por el runtime, solo columnas de identidad y vencimiento. Un lote creado por el
--    runtime debe tener vencimiento conocido (decisión A). El UPDATE sigue negado por trigger (006):
--    un código existente nunca se sobrescribe; el comando usa INSERT ... ON CONFLICT DO NOTHING.
GRANT INSERT(laboratory_id,id,sku_id,code,expires_at) ON public.stock_lots TO innovatech_api;
CREATE FUNCTION public.guard_runtime_lot_insert() RETURNS trigger
 LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF current_user='innovatech_api' AND (NEW.expires_at IS NULL OR length(btrim(NEW.code))=0 OR NEW.code<>btrim(NEW.code)) THEN
  RAISE EXCEPTION 'runtime lot requires trimmed code and known expiry';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_runtime_lot_insert BEFORE INSERT ON public.stock_lots
 FOR EACH ROW EXECUTE FUNCTION public.guard_runtime_lot_insert();

-- 4. Cierre de intenciones de recepción: tabla propia, misma identidad y misma exclusión que el
--    cierre de surtido (015). La función de exclusión se amplía para considerar ambas tablas de
--    cierre al insertar una operación; el comportamiento para surtido no cambia.
CREATE TABLE public.recepcion_intent_closures (
 laboratory_id uuid NOT NULL, actor_id uuid NOT NULL, operation_id uuid NOT NULL,
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 500),
 closed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(laboratory_id,actor_id,operation_id),
 FOREIGN KEY(laboratory_id,actor_id) REFERENCES public.users(laboratory_id,id)
);
CREATE TRIGGER immutable_recepcion_closure BEFORE UPDATE OR DELETE ON public.recepcion_intent_closures
 FOR EACH ROW EXECUTE FUNCTION public.immutable_record();
CREATE OR REPLACE FUNCTION public.guard_intent_exclusion() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 PERFORM public.intent_key_lock(NEW.laboratory_id,NEW.actor_id,NEW.operation_id);
 IF TG_TABLE_NAME='operations' THEN
  IF EXISTS(SELECT 1 FROM public.surtido_intent_closures c
    WHERE (c.laboratory_id,c.actor_id,c.operation_id)=(NEW.laboratory_id,NEW.actor_id,NEW.operation_id))
   OR EXISTS(SELECT 1 FROM public.recepcion_intent_closures c
    WHERE (c.laboratory_id,c.actor_id,c.operation_id)=(NEW.laboratory_id,NEW.actor_id,NEW.operation_id)) THEN
   RAISE EXCEPTION USING ERRCODE='P0C01', MESSAGE='OPERACION_CERRADA';
  END IF;
 ELSE
  IF EXISTS(SELECT 1 FROM public.operations o
    WHERE (o.laboratory_id,o.actor_id,o.operation_id)=(NEW.laboratory_id,NEW.actor_id,NEW.operation_id)) THEN
   RAISE EXCEPTION USING ERRCODE='P0C02', MESSAGE='OPERACION_YA_REGISTRADA';
  END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_intent_exclusion() FROM PUBLIC;
CREATE TRIGGER guard_recepcion_closure BEFORE INSERT ON public.recepcion_intent_closures
 FOR EACH ROW EXECUTE FUNCTION public.guard_intent_exclusion();

GRANT SELECT,INSERT ON public.stock_receptions,public.recepcion_intent_closures TO innovatech_api;
