// Contrato de privilegios del runtime para 046_arranque_datos_reales.sql (transcripción explícita de sus GRANT y de las guardas
// que limitan esas escrituras).
export const MIGRACION = '046_arranque_datos_reales.sql';
const SI = ['SELECT', 'INSERT'];
export const PRIVILEGIOS = {
  table: {
    inventory_initial_loads: SI, inventory_initial_load_lines: SI, inventory_capture_corrections: SI,
  },
  columns: {},
  guardedBy: {
    inventory_initial_load_lines: [['inventory_guard_initial_load_line', 'inventory_guard_initial_load_line']],
    inventory_capture_corrections: [['inventory_guard_capture_correction', 'inventory_guard_capture_correction']],
  },
};
