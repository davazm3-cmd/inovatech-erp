// Contrato de privilegios del runtime para 269_historial_retencion.sql: solo una función SECURITY DEFINER nueva
// (history_change_purge, EXECUTE a innovatech_api); no concede tablas ni columnas. El runtime sigue sin DELETE sobre
// history_changes e history_change_days: borra solo la función, con la guarda de solo altas abierta para su transacción.
export const MIGRACION = '269_historial_retencion.sql';
export const PRIVILEGIOS = {};
