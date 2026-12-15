// Contrato de privilegios del runtime para 267_recepcion_diferencias.sql: la API registra las diferencias de una recepción contra OC
// (dañado aceptado, rechazado, faltante) y las lee; nunca las cambia ni las borra. La guarda de la OC (inventory_guard_purchase_order)
// se redefine sin cambiar su contrato (051).
export const MIGRACION = '267_recepcion_diferencias.sql';
export const PRIVILEGIOS = {
  table: {inventory_receipt_differences: ['SELECT', 'INSERT']},
  guardedBy: {inventory_receipt_differences: [['immutable_inventory_receipt_difference', 'immutable_record']]},
};
