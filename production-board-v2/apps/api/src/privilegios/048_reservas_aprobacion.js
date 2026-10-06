// Contrato de privilegios del runtime para 048_reservas_aprobacion.sql: la cancelación de la orden (D2 a) escribe sus cuatro
// columnas en order_admin, bajo la guarda de la orden (una cancelada ya no cambia; no se cancela con unidades de producción).
export const MIGRACION = '048_reservas_aprobacion.sql';
export const PRIVILEGIOS = {
  table: {},
  columns: {
    order_admin: {UPDATE: ['cancelled_at', 'cancelled_by', 'cancel_reason', 'cancel_operation_id']},
  },
  guardedBy: {
    order_admin: [['guard_order_admin', 'guard_order_admin']],
  },
};
