// Contrato de privilegios del runtime para 052_cancelacion_en_produccion.sql (transcripción explícita de sus GRANT y de las
// guardas que limitan esas escrituras): la cancelación de una unidad y de sus retrabajos abiertos (D27).
export const MIGRACION = '052_cancelacion_en_produccion.sql';
export const PRIVILEGIOS = {
  table: {},
  columns: {
    production_units: {UPDATE: ['cancelled_at', 'cancelled_by', 'cancel_reason', 'cancel_operation_id']},
    reworks: {UPDATE: ['cancelled_at', 'cancelled_by', 'cancel_reason']},
  },
  guardedBy: {
    production_units: [['guard_production_unit', 'guard_production_unit'], ['check_production_unit_cancelled', 'check_production_unit_cancelled']],
    reworks: [['guard_rework', 'guard_rework']],
  },
};
