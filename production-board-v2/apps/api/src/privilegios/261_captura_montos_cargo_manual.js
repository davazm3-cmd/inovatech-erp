// Contrato de privilegios del runtime para 261_captura_montos_cargo_manual.sql: el asiento comercial de la orden (cargo manual y
// precio de un rubro) solo se lee; se escribe con la función SECURITY DEFINER capture_guardar_asiento_comercial.
export const MIGRACION='261_captura_montos_cargo_manual.sql';
export const PRIVILEGIOS={table:{capture_order_commercial_entries:['SELECT']}};
