-- 011: resoluciones manuales inmutables y notas de responsabilidad sobre los bloqueos.
-- event_resolutions: demanda AUTORIZADA por un humano para un evento concreto (típicamente en
-- cuarentena por receta vacía). El consumidor la usa tal cual, sin volver a interpretar recetas.
-- Solo la escribe el owner (hoy por SQL); el runtime la lee. Inmutable: corregir = fila nueva
-- para otro evento, nunca editar ésta. authorized_demand sigue la forma de content->'demand'.
CREATE TABLE event_resolutions (
 laboratory_id uuid NOT NULL, event_id uuid NOT NULL,
 authorized_demand jsonb NOT NULL CHECK(jsonb_typeof(authorized_demand)='array'),
 authorized_by uuid NOT NULL, reason text NOT NULL CHECK(length(trim(reason))>0),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(laboratory_id,event_id),
 FOREIGN KEY(laboratory_id,event_id) REFERENCES business_events(laboratory_id,id),
 FOREIGN KEY(laboratory_id,authorized_by) REFERENCES users(laboratory_id,id)
);
CREATE TRIGGER immutable_resolution BEFORE UPDATE OR DELETE ON event_resolutions FOR EACH ROW EXECUTE FUNCTION immutable_record();
GRANT SELECT ON event_resolutions TO innovatech_api;

-- Responsabilidad del orden de bloqueo. Los triggers toman stock_key_lock por fila en el orden
-- en que llegan las filas; NO ordenan. El orden global (sku_id ascendente, luego lot_id y
-- warehouse_id) lo garantiza el llamador desde la aplicación (lockStockKeys en inventory.js),
-- que es el único punto de entrada. El trigger es la última línea de defensa: asegura que
-- ninguna escritura ocurra sin el bloqueo, no que el orden evite un ciclo entre dos rutas
-- que ignoren la regla.
COMMENT ON FUNCTION stock_key_lock(uuid,uuid,uuid) IS
 'Advisory lock de transacción por (laboratorio, almacén, SKU). ORDEN GLOBAL: responsabilidad del llamador (app-level sorting por sku_id); reentrante.';
COMMENT ON FUNCTION apply_stock_movement() IS
 'Mantiene stock_balances desde el libro mayor. Toma stock_key_lock por fila en orden de llegada: última línea de defensa, NO ordena. El llamador debe bloquear antes en orden estable vía lockStockKeys.';
COMMENT ON FUNCTION lock_stock_reservation() IS
 'Toma stock_key_lock por reserva en orden de llegada: última línea de defensa, NO ordena. El llamador debe bloquear antes en orden estable vía lockStockKeys.';
COMMENT ON TRIGGER lock_stock_reservation ON stock_reservations IS 'Última línea de defensa; el orden global es del llamador.';
COMMENT ON TRIGGER apply_stock_movement ON stock_movements IS 'Última línea de defensa; el orden global es del llamador.';
