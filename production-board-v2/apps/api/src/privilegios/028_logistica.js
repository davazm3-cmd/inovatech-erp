// Contrato de privilegios del runtime para 028_logistica.sql (transcripción explícita de sus GRANT). Sin DELETE:
// las partidas y los vínculos se retiran con marca (removed_at / unlinked_at); los historiales son append-only.
export const MIGRACION = '028_logistica.sql';
const SI = ['SELECT', 'INSERT'];
export const PRIVILEGIOS = {
  table: {
    logistics_cells: SI, logistics_routes: SI, logistics_shipments: SI, logistics_packages: SI, logistics_shipment_units: SI,
    logistics_dispatches: SI, logistics_dispatch_deliveries: SI, logistics_pickups: SI, logistics_pickup_orders: SI,
    logistics_incidents: SI, logistics_custody_events: SI, logistics_cash_custody: SI, logistics_cash_events: SI,
  },
  columns: {
    logistics_cells: {UPDATE: ['capacity', 'blocked', 'block_reason', 'active', 'revision']},
    logistics_routes: {UPDATE: ['route_date', 'courier_staff_id', 'zone_code', 'site_id', 'capacity_bultos', 'window_start', 'window_end', 'notes',
      'status', 'published_at', 'published_by', 'started_at', 'closed_at', 'closed_by', 'cancelled_at', 'cancel_reason', 'revision']},
    logistics_shipments: {UPDATE: ['delivery_address', 'zone_code', 'site_id', 'window_date', 'window_start', 'window_end', 'collect_on_delivery', 'notes',
      'status', 'route_id', 'stop_sequence', 'loaded_at', 'delivered_at', 'cancelled_at', 'cancel_reason', 'revision']},
    logistics_packages: {UPDATE: ['description', 'weight_kg', 'status', 'checklist', 'seal_number', 'sealed_at', 'sealed_by', 'cell_id', 'located_at',
      'delivered_at', 'revision']},
    logistics_shipment_units: {UPDATE: ['package_id', 'removed_by', 'removed_at', 'remove_reason']},
    logistics_dispatches: {UPDATE: ['delivered_count', 'returned_count', 'status', 'received_by', 'evidence_summary', 'delivered_at', 'returned_at',
      'return_reason', 'closed_at', 'closed_by', 'revision']},
    logistics_pickups: {UPDATE: ['address', 'zone_code', 'pickup_date', 'window_start', 'window_end', 'courier_staff_id', 'expected_cases', 'collected_cases',
      'collected_at', 'received_cases', 'received_at', 'received_by', 'status', 'notes', 'cancelled_at', 'cancel_reason', 'revision']},
    logistics_pickup_orders: {UPDATE: ['unlinked_by', 'unlinked_at', 'unlink_reason']},
    logistics_incidents: {UPDATE: ['status', 'resolution', 'resolved_at', 'resolved_by', 'revision']},
    logistics_cash_custody: {UPDATE: ['status', 'handed_over_at', 'handed_over_by', 'handover_note', 'received_at', 'received_by', 'counted_amount',
      'difference_reason', 'payment_id', 'reconciled_at', 'reconciled_by', 'revision']},
  },
};
