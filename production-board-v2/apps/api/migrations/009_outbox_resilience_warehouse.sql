-- 009: resiliencia del outbox. business_events: attempt_count, last_error, quarantined_at. El dispatcher solo toma
-- eventos sin publicar y sin cuarentena; tras 5 fallos el evento entra en cuarentena y espera a un humano. Reanudar = poner
-- quarantined_at en NULL y attempt_count en 0 (owner).
ALTER TABLE business_events
 ADD COLUMN attempt_count integer NOT NULL DEFAULT 0 CHECK(attempt_count>=0),
 ADD COLUMN last_error text,
 ADD COLUMN quarantined_at timestamptz;
DROP INDEX business_events_outbox;
CREATE INDEX business_events_outbox ON business_events(laboratory_id,sequence) WHERE published_at IS NULL AND quarantined_at IS NULL;
-- Identidad y contenido inmutables. Columnas operativas con reglas:
--  published_at: solo NULL → valor. attempt_count/quarantined_at no cambian en eventos publicados.
--  runtime: attempt_count solo crece; quarantined_at solo NULL → valor. Owner puede reanudar.
CREATE OR REPLACE FUNCTION publish_event_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE'
  OR ROW(NEW.laboratory_id,NEW.id,NEW.order_id,NEW.actor_id,NEW.operation_id,NEW.type,NEW.revision,NEW.content,NEW.created_at,NEW.sequence,NEW.schema_version)
   IS DISTINCT FROM ROW(OLD.laboratory_id,OLD.id,OLD.order_id,OLD.actor_id,OLD.operation_id,OLD.type,OLD.revision,OLD.content,OLD.created_at,OLD.sequence,OLD.schema_version)
  OR (OLD.published_at IS NOT NULL AND NEW.published_at IS DISTINCT FROM OLD.published_at)
  OR (NEW.published_at IS NOT NULL AND (NEW.attempt_count<>OLD.attempt_count OR NEW.quarantined_at IS DISTINCT FROM OLD.quarantined_at))
 THEN RAISE EXCEPTION 'immutable historical record'; END IF;
 IF current_user='innovatech_api' AND (NEW.attempt_count<OLD.attempt_count OR (OLD.quarantined_at IS NOT NULL AND NEW.quarantined_at IS DISTINCT FROM OLD.quarantined_at))
 THEN RAISE EXCEPTION 'runtime cannot requeue events'; END IF;
 RETURN NEW;
END $$;
GRANT UPDATE(attempt_count,last_error,quarantined_at) ON business_events TO innovatech_api;

