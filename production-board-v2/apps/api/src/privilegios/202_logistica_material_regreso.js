// Contrato de privilegios del runtime para 202_logistica_material_regreso.sql: el resultado de cada pieza que dejó la clínica
// (regresa / va en el trabajo) es un registro inmutable; el runtime solo lo lee y lo inserta.
export const MIGRACION = '202_logistica_material_regreso.sql';
export const PRIVILEGIOS = {
  table: {logistics_sent_item_outcomes: ['SELECT', 'INSERT']},
  columns: {},
};
