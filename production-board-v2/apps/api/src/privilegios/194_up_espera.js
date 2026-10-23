// Contrato de privilegios del runtime para 194_up_espera.sql: poner y liberar la espera de una unidad. La guarda impide que
// una unidad en espera se mueva y que la espera cambie algo más de la unidad.
export const MIGRACION = '194_up_espera.sql';
export const PRIVILEGIOS = {
  table: {},
  columns: {production_units: {UPDATE: ['on_hold_at', 'on_hold_by', 'hold_reason', 'hold_operation_id']}},
  guardedBy: {production_units: [['guard_production_unit', 'guard_production_unit']]},
};
