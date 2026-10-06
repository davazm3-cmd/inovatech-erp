// Contrato de privilegios del runtime para 037_retiro_precios.sql (transcripción de sus GRANT).
export const MIGRACION = '037_retiro_precios.sql';
export const PRIVILEGIOS = {
  columns: {price_list_items: {UPDATE: ['retired_at', 'retired_by', 'retire_reason', 'retire_operation_id']}},
};
