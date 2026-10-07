// Contrato de privilegios del runtime para 067_compras_eleccion_costo_referencia.sql (AUD-33; transcripción explícita de su GRANT):
// quién eligió la cotización se escribe en su columna de la solicitud, limitada por la guarda de la solicitud que la 043 ya
// declara (se fija con la cotización elegida y se borra con ella). El costo de referencia (AUD-35) usa el UPDATE de columna de
// la 026 y las funciones de costo (AUD-36) conservan sus privilegios.
export const MIGRACION = '067_compras_eleccion_costo_referencia.sql';
export const PRIVILEGIOS = {
  columns: {inventory_purchase_requests: {UPDATE: ['selected_by']}},
};
