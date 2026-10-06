// Contrato de privilegios del runtime para 045_diferencias_consumo.sql (transcripción explícita de sus GRANT y de las guardas
// que limitan esas escrituras). Las columnas nuevas de inventory_consumptions quedan cubiertas por el INSERT de tabla de 026.
export const MIGRACION = '045_diferencias_consumo.sql';
const SI = ['SELECT', 'INSERT'];
export const PRIVILEGIOS = {
  table: {
    inventory_demand_differences: SI, inventory_difference_consumptions: SI,
  },
  columns: {
    inventory_demand_differences: {UPDATE: ['status', 'reviewed_by', 'review_operation_id', 'reviewed_at', 'review_result', 'review_reason', 'review_note',
      'requirements_confirmed']},
  },
  guardedBy: {
    inventory_demand_differences: [['inventory_guard_difference', 'inventory_guard_difference'],
      ['inventory_substitution_consistency', 'inventory_substitution_consistency']],
    inventory_difference_consumptions: [['inventory_guard_difference_consumption', 'inventory_guard_difference_consumption']],
  },
};
