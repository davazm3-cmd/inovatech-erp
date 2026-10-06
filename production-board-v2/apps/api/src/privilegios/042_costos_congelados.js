// Contrato de privilegios del runtime para 042_costos_congelados.sql (transcripción explícita de sus GRANT y guardas).
export const MIGRACION = '042_costos_congelados.sql';
export const PRIVILEGIOS = {
  table: {inventory_movement_cost_snapshots: ['SELECT', 'INSERT'], inventory_cost_running: ['SELECT', 'INSERT']},
  columns: {inventory_cost_running: {UPDATE: ['qty', 'avg', 'updated_at']}},
  guardedBy: {
    inventory_movement_cost_snapshots: [['immutable_inventory_movement_cost', 'immutable_record']],
    stock_movements: [['inventory_freeze_movement_cost', 'inventory_freeze_movement_cost']],
  },
};
