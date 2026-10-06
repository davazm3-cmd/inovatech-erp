// Contrato de privilegios del runtime para 043_compras_aprobacion.sql (transcripción explícita de sus GRANT).
export const MIGRACION = '043_compras_aprobacion.sql';
export const PRIVILEGIOS = {
  table: {
    inventory_purchase_order_lines: ['DELETE'],
  },
  columns: {
    inventory_purchase_requests: {UPDATE: ['approval_kind']},
    inventory_purchase_orders: {UPDATE: ['supplier_id', 'warehouse_id', 'approval_status', 'approval_basis', 'approved_by', 'approved_at', 'approval_note',
      'approval_fingerprint', 'edited_by', 'edited_at', 'send_policy']},
    inventory_purchase_order_lines: {UPDATE: ['sku_id', 'unit', 'quantity', 'unit_cost']},
  },
  guardedBy: {
    inventory_purchase_orders: [['inventory_guard_purchase_order', 'inventory_guard_purchase_order']],
    inventory_purchase_order_lines: [['inventory_guard_purchase_line', 'inventory_guard_purchase_line']],
    inventory_purchase_requests: [['inventory_guard_purchase_request', 'inventory_guard_purchase_request']],
  },
};
