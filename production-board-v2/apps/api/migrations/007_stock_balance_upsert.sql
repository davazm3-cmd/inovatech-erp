-- 007: apply_stock_movement sin carrera en la primera inserción de un saldo.
-- Con UPDATE→INSERT, dos transacciones que crean el mismo saldo a la vez fallan por PK.
-- Ahora: INSERT ... ON CONFLICT DO NOTHING garantiza la fila (saldo cero, válido para el CHECK)
-- y espera si otra transacción la está creando; el UPDATE posterior toma el bloqueo de fila
-- y serializa los movimientos. CHECK(on_hand>=0) sigue rechazando sobregiros en el UPDATE.
CREATE OR REPLACE FUNCTION apply_stock_movement() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 INSERT INTO stock_balances(laboratory_id,sku_id,lot_id,warehouse_id,on_hand)
 VALUES(NEW.laboratory_id,NEW.sku_id,NEW.lot_id,NEW.warehouse_id,0)
 ON CONFLICT(laboratory_id,sku_id,lot_id,warehouse_id) DO NOTHING;
 UPDATE stock_balances SET on_hand=on_hand+NEW.quantity,updated_at=now()
 WHERE (laboratory_id,sku_id,lot_id,warehouse_id)=(NEW.laboratory_id,NEW.sku_id,NEW.lot_id,NEW.warehouse_id);
 RETURN NULL;
END $$;
