// Contrato de privilegios del runtime para 019_base_modulos.sql (transcripción explícita de sus GRANT).
export const MIGRACION = '019_base_modulos.sql';
const SI = ['SELECT', 'INSERT'];
export const PRIVILEGIOS = {
  table: {
    sites: SI, staff_members: SI, settings_versions: SI, settings_current: SI, user_preferences: SI, user_profiles: SI,
    tech_catalog_items: SI, audit_entries: SI, notification_rules: SI, notifications: SI,
    notification_reads: ['SELECT', 'INSERT', 'DELETE'], attachments: SI, attachment_contents: SI,
  },
  columns: {
    sites: {UPDATE: ['display_name', 'address', 'active', 'revision']},
    staff_members: {UPDATE: ['user_id', 'display_name', 'position', 'operational_roles', 'specialties', 'site_id', 'phone', 'email', 'active', 'revision']},
    settings_current: {UPDATE: ['revision']},
    user_preferences: {UPDATE: ['payload', 'revision']},
    user_profiles: {UPDATE: ['position', 'phone', 'contact_email', 'revision']},
    tech_catalog_items: {UPDATE: ['label', 'description', 'ordinal', 'attributes', 'active', 'revision']},
    notification_rules: {UPDATE: ['panel', 'email', 'audience_permission', 'revision']},
    attachments: {UPDATE: ['withdrawn_at', 'withdrawn_by', 'withdraw_reason']},
  },
};
