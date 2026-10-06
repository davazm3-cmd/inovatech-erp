// Contrato de privilegios del runtime para 039_altas_retiros_trabajos.sql (transcripción de sus GRANT). Las columnas de retiro
// solo se llenan una vez, y nunca en un trabajo con UP ni dejando la orden sin trabajos vigentes (disparadores).
export const MIGRACION = '039_altas_retiros_trabajos.sql';
export const PRIVILEGIOS = {
  columns: {works: {UPDATE: ['retired_at', 'retired_by', 'retire_reason', 'retire_operation_id']}},
  guardedBy: {
    works: [['guard_work_revision', 'guard_work_revision'], ['check_order_current_work', 'check_order_current_work']],
    production_units: [['guard_unit_current_work', 'guard_unit_current_work']],
  },
};
