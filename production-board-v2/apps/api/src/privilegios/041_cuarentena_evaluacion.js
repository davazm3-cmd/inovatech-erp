// Contrato de privilegios del runtime para 041_cuarentena_evaluacion.sql (transcripción explícita de sus GRANT y guardas).
export const MIGRACION = '041_cuarentena_evaluacion.sql';
const SI = ['SELECT', 'INSERT'];
export const PRIVILEGIOS = {
  table: {inventory_quarantine_items: SI, inventory_material_evaluations: SI, inventory_material_disposals: SI},
  columns: {
    inventory_quarantine_items: {UPDATE: ['pending', 'released', 'rejected', 'written_off', 'revision', 'updated_at']},
  },
  guardedBy: {
    inventory_quarantine_items: [['inventory_guard_quarantine_item', 'inventory_guard_quarantine_item'],
      ['inventory_evaluation_consistency', 'inventory_evaluation_consistency']],
    inventory_material_evaluations: [['inventory_guard_evaluation', 'inventory_guard_evaluation'], ['immutable_inventory_material_evaluation', 'immutable_record'],
      ['inventory_evaluation_consistency', 'inventory_evaluation_consistency']],
    inventory_material_disposals: [['inventory_guard_disposal', 'inventory_guard_disposal'], ['immutable_inventory_material_disposal', 'immutable_record'],
      ['inventory_evaluation_consistency', 'inventory_evaluation_consistency']],
    inventory_delivery_custody: [['inventory_evaluation_consistency', 'inventory_evaluation_consistency']],
    stock_movements: [['inventory_quarantine_inflow', 'inventory_quarantine_inflow'], ['inventory_guard_quarantine_exit', 'inventory_guard_quarantine_exit']],
  },
};
