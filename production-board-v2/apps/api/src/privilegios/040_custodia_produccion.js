// Contrato de privilegios del runtime para 040_custodia_produccion.sql (transcripción explícita de sus GRANT y de las guardas
// que limitan esas escrituras). Las columnas nuevas de inventory_consumptions quedan cubiertas por el INSERT de tabla de 026.
export const MIGRACION = '040_custodia_produccion.sql';
const SI = ['SELECT', 'INSERT'];
export const PRIVILEGIOS = {
  table: {
    inventory_delivery_custody: SI, inventory_delivery_returns: SI, inventory_custody_entries: SI, inventory_work_material_coverage: SI,
    inventory_consumption_inutilizations: SI,
  },
  columns: {
    inventory_delivery_custody: {UPDATE: ['assigned', 'pending', 'in_return', 'returned', 'consumed', 'lost', 'rejected', 'written_off', 'revision', 'updated_at']},
    inventory_delivery_returns: {UPDATE: ['status', 'received_quantity', 'warehouse_id', 'movement_id', 'received_by', 'reception_operation_id', 'received_at',
      'reception_note', 'criterion', 'measured_quantity', 'measured_unit', 'measure_factor', 'measure_method', 'measured_by', 'quantified_by',
      'quantification_operation_id', 'quantified_at', 'revision']},
    inventory_work_material_coverage: {UPDATE: ['work_revision', 'demand', 'provisional', 'revision', 'updated_at']},
  },
  guardedBy: {
    inventory_delivery_custody: [['inventory_guard_custody', 'inventory_guard_custody'], ['inventory_custody_consistency', 'inventory_custody_consistency']],
    inventory_delivery_returns: [['inventory_guard_delivery_return', 'inventory_guard_delivery_return'], ['inventory_custody_consistency', 'inventory_custody_consistency'],
      ['inventory_return_split_consistency', 'inventory_return_split_consistency']],
    inventory_custody_entries: [['immutable_inventory_custody_entry', 'immutable_record'],
      ['inventory_guard_custody_consumption', 'inventory_guard_custody_consumption'], ['inventory_guard_custody_return', 'inventory_guard_custody_return']],
    inventory_work_material_coverage: [['inventory_guard_coverage', 'inventory_guard_coverage'], ['inventory_custody_consistency', 'inventory_custody_consistency']],
    inventory_consumptions: [['inventory_consumption_work_revision', 'inventory_stamp_work_revision'],
      ['inventory_custody_consumption_consistency', 'inventory_custody_consumption_consistency']],
    inventory_consumption_inutilizations: [['inventory_guard_inutilization', 'inventory_guard_inutilization'],
      ['immutable_inventory_consumption_inutilization', 'immutable_record']],
    stock_movements: [['inventory_return_movement_consistency', 'inventory_return_movement_consistency']],
  },
};
