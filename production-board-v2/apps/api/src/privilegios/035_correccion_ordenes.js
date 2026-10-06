// Contrato de privilegios del runtime para 035_correccion_ordenes.sql (transcripción de sus GRANT). Las dos concesiones de
// columna solo sirven para subir revisiones: los disparadores impiden cualquier otro cambio.
export const MIGRACION = '035_correccion_ordenes.sql';
export const PRIVILEGIOS = {
  columns: {orders: {UPDATE: ['revision', 'header_revision']}, works: {UPDATE: ['work_revision']}},
  guardedBy: {
    orders: [['guard_order_revision', 'guard_order_revision']],
    works: [['guard_work_revision', 'guard_work_revision']],
  },
};
