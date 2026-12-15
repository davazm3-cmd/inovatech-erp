// Contrato de privilegios del runtime para 268_devolucion_proveedor.sql: la API registra devoluciones de material al proveedor, sus notas
// de crédito y sus aplicaciones a facturas con signo, las anulaciones de devolución, los reembolsos de nota y lee; la única columna nueva que actualiza es `returned` de la partida de
// cuarentena (lo devuelto al proveedor desde lo que seguía en evaluación). Las guardas de cuarentena y de aplicación de pagos se redefinen
// sin cambiar su contrato (041, 034).
export const MIGRACION = '268_devolucion_proveedor.sql';
const SI = ['SELECT', 'INSERT'];
export const PRIVILEGIOS = {
  table: {inventory_supplier_returns: SI, supplier_credit_notes: SI, supplier_credit_note_applications: SI,
    inventory_supplier_return_voids: SI, supplier_credit_note_refunds: SI},
  columns: {inventory_quarantine_items: {UPDATE: ['returned']}},
  guardedBy: {
    inventory_supplier_returns: [['immutable_inventory_supplier_return', 'immutable_record']],
    supplier_credit_notes: [['immutable_supplier_credit_note', 'immutable_record'], ['supplier_credit_note_folio', 'supplier_credit_note_folio']],
    supplier_credit_note_applications: [['immutable_supplier_credit_note_application', 'immutable_record'],
      ['check_supplier_credit_note_application', 'check_supplier_credit_note_application']],
    inventory_supplier_return_voids: [['immutable_inventory_supplier_return_void', 'immutable_record'], ['check_supplier_return_void', 'check_supplier_return_void']],
    supplier_credit_note_refunds: [['immutable_supplier_credit_note_refund', 'immutable_record'], ['check_supplier_credit_note_refund', 'check_supplier_credit_note_refund']],
  },
};
