-- 194 · UP en espera (hoja de ruta contra SimpleLabOS, paso 2, decidido por David el 2026-10-21: «haz la migración»).
-- Producción pone una unidad en espera con motivo y la libera después. Mientras espera no se mueve: ni avance, ni regreso,
-- ni inicio, ni inspección, ni entrega; el escáner de estación la rechaza con «Libera la espera primero». Poner en espera
-- y liberar no cambian nada más de la unidad. Una orden se puede cancelar con sus unidades en espera (D27): la espera queda
-- registrada como estaba. Sin plazo ni motivo de fábrica: el motivo lo escribe quien la pone en espera.

-- 1. Quién, cuándo, por qué y con qué operación. Las cuatro columnas van juntas.
ALTER TABLE public.production_units
 ADD COLUMN on_hold_at timestamptz, ADD COLUMN on_hold_by uuid, ADD COLUMN hold_reason text, ADD COLUMN hold_operation_id uuid,
 ADD CONSTRAINT production_units_espera CHECK((on_hold_at IS NULL)=(on_hold_by IS NULL) AND (on_hold_at IS NULL)=(hold_reason IS NULL)
  AND (on_hold_at IS NULL)=(hold_operation_id IS NULL) AND (hold_reason IS NULL OR length(btrim(hold_reason)) BETWEEN 1 AND 500)),
 ADD CONSTRAINT production_units_espera_operacion FOREIGN KEY(laboratory_id,on_hold_by,hold_operation_id)
  REFERENCES public.operations(laboratory_id,actor_id,operation_id);
GRANT UPDATE(on_hold_at,on_hold_by,hold_reason,hold_operation_id) ON public.production_units TO innovatech_api;

-- 2. La guarda conserva las reglas de la 052 y agrega las de la espera.
CREATE OR REPLACE FUNCTION public.guard_production_unit() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE
 hold_changed boolean := ROW(NEW.on_hold_at,NEW.on_hold_by,NEW.hold_reason,NEW.hold_operation_id)
  IS DISTINCT FROM ROW(OLD.on_hold_at,OLD.on_hold_by,OLD.hold_reason,OLD.hold_operation_id);
 position_changed boolean := ROW(NEW.node_ordinal,NEW.station_id,NEW.entered_at,NEW.started_at,NEW.status,NEW.quality_status,NEW.delivered_at)
  IS DISTINCT FROM ROW(OLD.node_ordinal,OLD.station_id,OLD.entered_at,OLD.started_at,OLD.status,OLD.quality_status,OLD.delivered_at);
BEGIN
 IF ROW(NEW.laboratory_id,NEW.id,NEW.unit_number,NEW.code,NEW.order_id,NEW.work_id,NEW.line_id,NEW.route_id,NEW.route_version,NEW.created_by,NEW.created_at)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.unit_number,OLD.code,OLD.order_id,OLD.work_id,OLD.line_id,OLD.route_id,OLD.route_version,OLD.created_by,OLD.created_at)
  OR NEW.revision IS DISTINCT FROM OLD.revision+1 OR OLD.status IN ('entregada','cancelada')
  -- D27: se cancela una unidad en producción y la cancelación solo fija quién, cuándo y por qué (la posición queda como estaba).
  OR (NEW.status='cancelada' AND (OLD.status NOT IN ('en_flujo','lista')
   OR ROW(NEW.node_ordinal,NEW.station_id,NEW.entered_at,NEW.started_at,NEW.quality_status,NEW.delivered_at)
    IS DISTINCT FROM ROW(OLD.node_ordinal,OLD.station_id,OLD.entered_at,OLD.started_at,OLD.quality_status,OLD.delivered_at)))
 THEN RAISE EXCEPTION 'production unit identity is immutable; delivered and cancelled units are closed'; END IF;
 -- Espera: poner y liberar no cambian nada más; una espera vigente no se reemplaza; la unidad en espera no se mueve
 -- (solo se cancela con su orden, sin tocar la espera).
 IF (hold_changed AND (position_changed OR (OLD.on_hold_at IS NOT NULL AND NEW.on_hold_at IS NOT NULL)))
  OR (OLD.on_hold_at IS NOT NULL AND NOT hold_changed AND position_changed AND NEW.status<>'cancelada')
 THEN RAISE EXCEPTION 'a production unit on hold does not move; holding or releasing changes nothing else'; END IF;
 RETURN NEW;
END $$;

-- 3. Historia de la unidad: inicio y fin de la espera, con el motivo en cause.
ALTER TABLE public.production_unit_events DROP CONSTRAINT production_unit_events_type_check,
 ADD CONSTRAINT production_unit_events_type_check CHECK(type IN ('creada','entrada','inicio','salida','regreso','calidad_aprobada','calidad_rechazada',
  'retrabajo_iniciado','retrabajo_completado','lista','entregada','excepcion','cancelada','contenido_cambiado','espera_iniciada','espera_liberada'));

INSERT INTO public.commands(name) VALUES ('ponerUnidadEnEspera'),('liberarEsperaUnidad') ON CONFLICT DO NOTHING;

-- 4. Marcas de lectura: las columnas nuevas cambian las firmas; se vuelven a certificar como en la 186.
SELECT public.history_change_rebuild();
DO $$ DECLARE signature text; BEGIN
 LOCK TABLE public.unit_changes,public.unit_change_state IN SHARE ROW EXCLUSIVE MODE;
 signature:=public.unit_change_fingerprint();
 IF signature IS NULL THEN RAISE EXCEPTION 'Productores de Unidades incompletos'; END IF;
 UPDATE public.unit_change_state SET fingerprint=signature WHERE id='unidades';
 IF NOT FOUND THEN RAISE EXCEPTION 'Certificado de Unidades ausente'; END IF;
END $$;
