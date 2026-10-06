-- 010: backoff exponencial en el outbox y bloqueo global de inventario a nivel base de datos.
-- (a) next_attempt_at: el dispatcher solo toma eventos cuyo próximo intento ya venció.
-- (b) stock_key_lock(lab, almacén, sku): advisory lock de transacción con clave única. Lo toman
--     obligatoriamente el trigger del libro mayor (antes de tocar saldos) y el trigger de
--     reservas. Ninguna escritura de inventario, desde ninguna ruta, ocurre sin él. El código
--     de aplicación lo llama además por adelantado en orden estable de sku para fijar el orden.
ALTER TABLE business_events ADD COLUMN next_attempt_at timestamptz;
DROP INDEX business_events_outbox;
CREATE INDEX business_events_outbox ON business_events(laboratory_id,sequence) INCLUDE (next_attempt_at)
 WHERE published_at IS NULL AND quarantined_at IS NULL;
GRANT UPDATE(next_attempt_at) ON business_events TO innovatech_api;

CREATE FUNCTION stock_key_lock(lab uuid,warehouse uuid,sku uuid) RETURNS void LANGUAGE sql AS $$
 SELECT pg_advisory_xact_lock(hashtextextended('stock:'||lab::text||':'||warehouse::text||':'||sku::text,0));
$$;
CREATE OR REPLACE FUNCTION apply_stock_movement() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 PERFORM stock_key_lock(NEW.laboratory_id,NEW.warehouse_id,NEW.sku_id);
 INSERT INTO stock_balances(laboratory_id,sku_id,lot_id,warehouse_id,on_hand)
 VALUES(NEW.laboratory_id,NEW.sku_id,NEW.lot_id,NEW.warehouse_id,0)
 ON CONFLICT(laboratory_id,sku_id,lot_id,warehouse_id) DO NOTHING;
 UPDATE stock_balances SET on_hand=on_hand+NEW.quantity,updated_at=now()
 WHERE (laboratory_id,sku_id,lot_id,warehouse_id)=(NEW.laboratory_id,NEW.sku_id,NEW.lot_id,NEW.warehouse_id);
 RETURN NULL;
END $$;
CREATE FUNCTION lock_stock_reservation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN PERFORM stock_key_lock(NEW.laboratory_id,NEW.warehouse_id,NEW.sku_id); RETURN NEW; END $$;
-- Se ejecuta antes que protect_reservation (orden alfabético de triggers BEFORE).
CREATE TRIGGER lock_stock_reservation BEFORE INSERT OR UPDATE ON stock_reservations FOR EACH ROW EXECUTE FUNCTION lock_stock_reservation();
