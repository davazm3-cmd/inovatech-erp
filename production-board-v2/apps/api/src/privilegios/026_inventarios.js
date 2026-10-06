// Contrato de privilegios del runtime para 026_inventarios.sql (transcripción explícita de sus GRANT).
export const MIGRACION = '026_inventarios.sql';
const SI = ['SELECT', 'INSERT'];
export const PRIVILEGIOS = {
  table: {
    inventory_warehouse_profiles: SI, inventory_locations: SI, inventory_lot_locations: SI, inventory_suppliers: SI,
    inventory_sku_profiles: SI, inventory_recalls: SI, inventory_lot_holds: SI, inventory_transfers: SI, inventory_open_units: SI,
    inventory_losses: SI, inventory_consumptions: SI, inventory_counts: SI, inventory_count_lines: SI, inventory_reorder_points: SI,
    inventory_purchase_requests: SI, inventory_purchase_quotes: SI, inventory_purchase_orders: SI, inventory_purchase_order_lines: SI,
    inventory_purchase_receipts: SI, inventory_purchase_receipt_lines: SI, inventory_reservation_actions: SI,
  },
  columns: {
    inventory_warehouse_profiles: {UPDATE: ['kind', 'site_id', 'address', 'description', 'revision', 'updated_at']},
    inventory_locations: {UPDATE: ['label', 'active', 'revision']},
    inventory_lot_locations: {UPDATE: ['location_id', 'revision', 'updated_by', 'updated_at']},
    inventory_suppliers: {UPDATE: ['name', 'category_code', 'contact_name', 'email', 'phone', 'lead_time_days', 'rating', 'notes', 'active', 'revision']},
    inventory_sku_profiles: {UPDATE: ['category_code', 'presentation', 'storage', 'purchase_unit', 'purchase_factor', 'reference_cost', 'default_supplier_id',
      'yield_per_unit', 'yield_label', 'photo_key', 'notes', 'revision', 'updated_at']},
    inventory_recalls: {UPDATE: ['status', 'resolution', 'resolution_note', 'closed_by', 'closed_at', 'close_operation_id', 'revision']},
    inventory_lot_holds: {UPDATE: ['released_at', 'released_by', 'release_reason', 'release_operation_id']},
    inventory_open_units: {UPDATE: ['status', 'closed_by', 'closed_at', 'close_operation_id', 'close_note', 'revision']},
    inventory_counts: {UPDATE: ['status', 'submitted_by', 'submitted_at', 'decided_by', 'decided_at', 'decision_note', 'revision']},
    inventory_count_lines: {UPDATE: ['counted_qty', 'book_qty_at_count', 'counted_by', 'counted_at', 'adjustment_movement_id', 'note', 'revision']},
    inventory_reorder_points: {UPDATE: ['min_qty', 'max_qty', 'active', 'revision', 'updated_by', 'updated_at']},
    inventory_purchase_requests: {UPDATE: ['status', 'selected_quote_id', 'decided_by', 'decided_at', 'decision_note', 'purchase_order_id', 'revision']},
    inventory_purchase_orders: {UPDATE: ['status', 'expected_date', 'notes', 'sent_by', 'sent_at', 'cancelled_by', 'cancelled_at', 'cancel_reason',
      'closed_by', 'closed_at', 'close_reason', 'revision']},
    inventory_purchase_order_lines: {UPDATE: ['received_qty']},
  },
};
