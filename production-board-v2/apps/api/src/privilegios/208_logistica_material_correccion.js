// Contrato de privilegios del runtime para 208_logistica_material_correccion.sql: cada corrección del resultado de una pieza que
// dejó la clínica es un registro inmutable; el runtime solo lo lee y lo inserta.
export const MIGRACION = '208_logistica_material_correccion.sql';
export const PRIVILEGIOS = {
  table: {logistics_sent_item_outcome_corrections: ['SELECT', 'INSERT']},
  columns: {},
};
