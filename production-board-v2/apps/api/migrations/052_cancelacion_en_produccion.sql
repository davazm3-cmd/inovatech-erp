-- 052 · D27, opción 1 (decidida por David el 2026-10-05: «D27, de acuerdo con 1»; docs/ERP-PENDIENTES.md §11.22): cancelar una
-- orden que ya está en producción. Coordinación la cancela con motivo, como en D2 (a):
--  · sus unidades en producción (en flujo o listas) pasan a «cancelada»: salen del tablero, de Calidad y de Logística y
--    conservan su historia (posición, pasos, tiempos, consumos y destajo). Las ya entregadas no se tocan;
--  · el destajo registrado por los pasos hechos se paga normal (no cambia nada en Destajo);
--  · el cargo no cambia: Finanzas recibe el aviso y decide la nota de crédito;
--  · el material sigue D2 (a): las reservas se cancelan, lo entregado queda por resolver y lo consumido es costo de la orden;
--  · sus retrabajos abiertos se cancelan y sus partidas en envíos abiertos salen del envío (una unidad en ruta o en un bulto
--    sellado no se cancela hasta que Logística la retire).

-- 1. Unidad cancelada: quién, cuándo, por qué y con qué operación. Cancelar solo fija eso; después la unidad ya no cambia.
ALTER TABLE public.production_units
 ADD COLUMN cancelled_at timestamptz, ADD COLUMN cancelled_by uuid, ADD COLUMN cancel_reason text, ADD COLUMN cancel_operation_id uuid,
 DROP CONSTRAINT production_units_status_check,
 ADD CONSTRAINT production_units_status_check CHECK(status IN ('en_flujo','lista','entregada','cancelada')),
 ADD CONSTRAINT production_units_cancelacion CHECK((status='cancelada')=(cancelled_at IS NOT NULL) AND (cancelled_at IS NULL)=(cancelled_by IS NULL)
  AND (cancelled_at IS NULL)=(cancel_reason IS NULL) AND (cancelled_at IS NULL)=(cancel_operation_id IS NULL)
  AND (cancel_reason IS NULL OR length(btrim(cancel_reason)) BETWEEN 1 AND 1000)),
 ADD CONSTRAINT production_units_cancelacion_operacion FOREIGN KEY(laboratory_id,cancelled_by,cancel_operation_id)
  REFERENCES public.operations(laboratory_id,actor_id,operation_id);
DROP INDEX public.production_units_station;
CREATE INDEX production_units_station ON public.production_units(laboratory_id,station_id) WHERE status IN ('en_flujo','lista');

CREATE OR REPLACE FUNCTION public.guard_production_unit() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF ROW(NEW.laboratory_id,NEW.id,NEW.unit_number,NEW.code,NEW.order_id,NEW.work_id,NEW.line_id,NEW.route_id,NEW.route_version,NEW.created_by,NEW.created_at)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.unit_number,OLD.code,OLD.order_id,OLD.work_id,OLD.line_id,OLD.route_id,OLD.route_version,OLD.created_by,OLD.created_at)
  OR NEW.revision IS DISTINCT FROM OLD.revision+1 OR OLD.status IN ('entregada','cancelada')
  -- D27: se cancela una unidad en producción y la cancelación solo fija quién, cuándo y por qué (la posición queda como estaba).
  OR (NEW.status='cancelada' AND (OLD.status NOT IN ('en_flujo','lista')
   OR ROW(NEW.node_ordinal,NEW.station_id,NEW.entered_at,NEW.started_at,NEW.quality_status,NEW.delivered_at)
    IS DISTINCT FROM ROW(OLD.node_ordinal,OLD.station_id,OLD.entered_at,OLD.started_at,OLD.quality_status,OLD.delivered_at)))
 THEN RAISE EXCEPTION 'production unit identity is immutable; delivered and cancelled units are closed'; END IF;
 RETURN NEW;
END $$;

-- Una unidad solo se cancela con su orden (comprobado al confirmar: la orden se cancela en la misma operación).
CREATE FUNCTION public.check_production_unit_cancelled() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.order_admin oa WHERE oa.laboratory_id=NEW.laboratory_id AND oa.order_id=NEW.order_id AND oa.cancelled_at IS NOT NULL
   AND oa.cancel_operation_id=NEW.cancel_operation_id) THEN
  RAISE EXCEPTION 'a production unit is cancelled only with its order';
 END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.check_production_unit_cancelled() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER check_production_unit_cancelled AFTER UPDATE ON public.production_units DEFERRABLE INITIALLY DEFERRED
 FOR EACH ROW WHEN (NEW.status='cancelada' AND OLD.status<>'cancelada') EXECUTE FUNCTION public.check_production_unit_cancelled();

ALTER TABLE public.production_unit_events DROP CONSTRAINT production_unit_events_type_check,
 ADD CONSTRAINT production_unit_events_type_check CHECK(type IN ('creada','entrada','inicio','salida','regreso','calidad_aprobada','calidad_rechazada',
  'retrabajo_iniciado','retrabajo_completado','lista','entregada','excepcion','cancelada'));

-- 2. La orden: ya se cancela con unidades, siempre que ninguna siga en producción (se cancelan antes, en la misma operación).
CREATE OR REPLACE FUNCTION public.guard_order_admin() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF ROW(NEW.laboratory_id,NEW.order_id,NEW.folio_number,NEW.folio) IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.order_id,OLD.folio_number,OLD.folio)
  OR NEW.revision IS DISTINCT FROM OLD.revision+1
  -- El importe congelado y la aprobación no cambian una vez fijados.
  OR (OLD.approved_at IS NOT NULL AND ROW(NEW.approved_at,NEW.approved_by,NEW.amount,NEW.amount_source,NEW.price_list_id,NEW.discount_pct)
      IS DISTINCT FROM ROW(OLD.approved_at,OLD.approved_by,OLD.amount,OLD.amount_source,OLD.price_list_id,OLD.discount_pct))
  OR (OLD.delivered_at IS NOT NULL AND NEW.delivered_at IS DISTINCT FROM OLD.delivered_at)
  OR (OLD.review_status='revisada_conforme' AND NEW.review_status<>'revisada_conforme')
  -- D2 (a): una orden cancelada ya no cambia; cancelar solo fija la cancelación (nada más cambia en esa misma escritura).
  OR OLD.cancelled_at IS NOT NULL
  OR (NEW.cancelled_at IS NOT NULL AND ROW(NEW.priority,NEW.site_id,NEW.committed_due_date,NEW.review_status,NEW.incorporation_status,NEW.amount,
      NEW.amount_source,NEW.price_list_id,NEW.discount_pct,NEW.approved_at,NEW.approved_by,NEW.delivered_at)
      IS DISTINCT FROM ROW(OLD.priority,OLD.site_id,OLD.committed_due_date,OLD.review_status,OLD.incorporation_status,OLD.amount,
      OLD.amount_source,OLD.price_list_id,OLD.discount_pct,OLD.approved_at,OLD.approved_by,OLD.delivered_at))
 THEN RAISE EXCEPTION 'order administration transition not allowed'; END IF;
 -- D27: la orden se cancela cuando ninguna de sus unidades sigue en producción (las suyas se cancelan con ella).
 IF NEW.cancelled_at IS NOT NULL AND EXISTS(SELECT 1 FROM public.production_units pu WHERE pu.laboratory_id=NEW.laboratory_id AND pu.order_id=NEW.order_id
   AND pu.status IN ('en_flujo','lista')) THEN
  RAISE EXCEPTION 'an order with units in production is cancelled together with them';
 END IF;
 NEW.updated_at:=clock_timestamp(); RETURN NEW;
END $$;

-- 3. Retrabajos: uno abierto de una unidad cancelada se cancela (pendiente o en proceso → cancelado), con quién y por qué.
ALTER TABLE public.reworks
 ADD COLUMN cancelled_at timestamptz, ADD COLUMN cancelled_by uuid, ADD COLUMN cancel_reason text,
 DROP CONSTRAINT reworks_status_check,
 ADD CONSTRAINT reworks_status_check CHECK(status IN ('pendiente','en_proceso','completado','cancelado')),
 DROP CONSTRAINT reworks_check1,
 ADD CONSTRAINT reworks_check1 CHECK(status IN ('pendiente','cancelado') OR started_at IS NOT NULL),
 ADD CONSTRAINT reworks_cancelacion CHECK((status='cancelado')=(cancelled_at IS NOT NULL) AND (cancelled_at IS NULL)=(cancelled_by IS NULL)
  AND (cancelled_at IS NULL)=(cancel_reason IS NULL) AND (cancel_reason IS NULL OR length(btrim(cancel_reason)) BETWEEN 1 AND 1000)),
 ADD FOREIGN KEY(laboratory_id,cancelled_by) REFERENCES public.users(laboratory_id,id);
CREATE OR REPLACE FUNCTION public.guard_rework() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF ROW(NEW.laboratory_id,NEW.id,NEW.rework_number,NEW.code,NEW.unit_id,NEW.order_id,NEW.nonconformity_id,NEW.origin,NEW.reason,NEW.created_by,NEW.operation_id,NEW.created_at)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.rework_number,OLD.code,OLD.unit_id,OLD.order_id,OLD.nonconformity_id,OLD.origin,OLD.reason,OLD.created_by,OLD.operation_id,OLD.created_at)
  OR NEW.revision IS DISTINCT FROM OLD.revision+1 OR OLD.status IN ('completado','cancelado')
  OR NOT (NEW.status=OLD.status OR (OLD.status='pendiente' AND NEW.status IN ('en_proceso','completado','cancelado'))
   OR (OLD.status='en_proceso' AND NEW.status IN ('completado','cancelado')))
  -- D27: solo se cancela el retrabajo de una unidad cancelada.
  OR (NEW.status='cancelado' AND NOT EXISTS(SELECT 1 FROM public.production_units pu WHERE pu.laboratory_id=NEW.laboratory_id AND pu.id=NEW.unit_id
   AND pu.status='cancelada'))
 THEN RAISE EXCEPTION 'rework transition not allowed'; END IF;
 RETURN NEW;
END $$;

-- 4. Privilegios del runtime (src/privilegios/052_cancelacion_en_produccion.js).
GRANT UPDATE(cancelled_at,cancelled_by,cancel_reason,cancel_operation_id) ON public.production_units TO innovatech_api;
GRANT UPDATE(cancelled_at,cancelled_by,cancel_reason) ON public.reworks TO innovatech_api;
