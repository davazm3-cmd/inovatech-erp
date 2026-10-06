// Contrato de privilegios del runtime para 051_correcciones_oc_consumos.sql (transcripción explícita de sus GRANT y de las
// guardas que limitan esas escrituras). Las columnas nuevas de inventory_capture_corrections e inventory_custody_entries quedan
// cubiertas por el INSERT de tabla de 046 y 040; las vistas de cantidades netas son de solo lectura.
export const MIGRACION = '051_correcciones_oc_consumos.sql';
export const PRIVILEGIOS = {
  table: {
    inventory_consumptions_net: ['SELECT'], inventory_purchase_receipt_lines_net: ['SELECT'], inventory_initial_load_lines_net: ['SELECT'],
  },
  columns: {},
  guardedBy: {
    inventory_purchase_order_lines: [['inventory_guard_purchase_line', 'inventory_guard_purchase_line']],
    inventory_purchase_orders: [['inventory_guard_purchase_order', 'inventory_guard_purchase_order']],
  },
};
