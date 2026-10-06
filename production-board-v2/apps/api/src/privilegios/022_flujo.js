// Contrato de privilegios del runtime para 022_flujo.sql.
export const MIGRACION = '022_flujo.sql';
const SI = ['SELECT', 'INSERT'];
export const PRIVILEGIOS = {
  table: {
    stations: SI, production_lines: SI, production_routes: SI, route_versions: ['SELECT', 'INSERT', 'DELETE'],
    route_nodes: ['SELECT', 'INSERT', 'DELETE'], catalog_item_routing: SI, order_admin: SI, order_events: SI, order_reviews: SI,
    order_price_lines: SI, production_units: SI, production_unit_events: SI, order_deliveries: SI, order_delivery_units: SI, order_notes: SI,
    incorporation_config: ['SELECT'], incorporation_config_versions: ['SELECT'],
  },
  columns: {
    stations: {UPDATE: ['label', 'kind', 'ordinal', 'on_board', 'responsible_user_id', 'site_id', 'active', 'revision']},
    production_lines: {UPDATE: ['label', 'active', 'revision']},
    production_routes: {UPDATE: ['name', 'line_id', 'variant', 'active', 'revision']},
    route_versions: {UPDATE: ['status', 'notes', 'published_by', 'published_at', 'archived_at']},
    route_nodes: {UPDATE: ['node_code', 'label', 'station_id', 'node_type', 'estimated_minutes']},
    catalog_item_routing: {UPDATE: ['line_id', 'route_id', 'revision']},
    order_admin: {UPDATE: ['priority', 'site_id', 'committed_due_date', 'review_status', 'incorporation_status', 'amount', 'amount_source',
      'price_list_id', 'discount_pct', 'approved_at', 'approved_by', 'delivered_at', 'revision']},
    production_units: {UPDATE: ['node_ordinal', 'station_id', 'entered_at', 'started_at', 'status', 'quality_status', 'delivered_at', 'revision']},
    order_notes: {UPDATE: ['body', 'category', 'type', 'priority', 'status', 'responsible_user_id', 'due_date', 'links', 'mentions', 'updated_by', 'revision']},
  },
};
