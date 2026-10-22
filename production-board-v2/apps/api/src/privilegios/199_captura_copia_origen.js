// Contrato de privilegios del runtime para 199_captura_copia_origen.sql: la columna se escribe solo al crear la orden
// (INSERT ya concedido sobre orders en la 001); no se concede UPDATE nuevo.
export const MIGRACION='199_captura_copia_origen.sql';
export const PRIVILEGIOS={};
