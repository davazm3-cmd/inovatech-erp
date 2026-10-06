// Contrato de privilegios del runtime para 021_clientes.sql.
export const MIGRACION = '021_clientes.sql';
const SI = ['SELECT', 'INSERT'];
export const PRIVILEGIOS = {
  table: {
    price_lists: SI, price_list_items: SI, customer_segments: SI, customer_profiles: SI,
    customer_contacts: SI, customer_portal_settings: SI, dentist_profiles: SI, crm_notes: SI,
  },
  columns: {
    price_lists: {UPDATE: ['code', 'name', 'is_default', 'active', 'revision']},
    price_list_items: {UPDATE: ['price', 'revision']},
    customer_segments: {UPDATE: ['name', 'description', 'discount_pct', 'price_list_id', 'active', 'revision']},
    customer_profiles: {UPDATE: ['code', 'legal_name', 'status', 'address', 'phone', 'email', 'schedule', 'preferred_channels', 'segment_id',
      'price_list_id', 'credit_days', 'credit_limit', 'site_id', 'zone_code', 'revision']},
    customer_contacts: {UPDATE: ['name', 'role_label', 'phone', 'email', 'is_billing', 'is_primary', 'active', 'revision']},
    customer_portal_settings: {UPDATE: ['who_creates_orders', 'who_approves_charges', 'visibility', 'billing_contact_id', 'revision']},
    dentist_profiles: {UPDATE: ['code', 'specialty', 'phone', 'email', 'preferred_channel', 'classification', 'preferences', 'revision']},
    crm_notes: {UPDATE: ['resolved_at', 'resolved_by']},
  },
};
