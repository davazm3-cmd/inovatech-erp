// Contrato de privilegios del runtime para 034_finanzas_cxp.sql (transcripción de sus GRANT).
export const MIGRACION = '034_finanzas_cxp.sql';
const SI = ['SELECT', 'INSERT'];
export const PRIVILEGIOS = {
  table: {supplier_account_state: SI, supplier_invoices: SI, supplier_invoice_receipts: SI, supplier_payments: SI, supplier_payment_applications: SI},
  columns: {
    supplier_account_state: {UPDATE: ['revision']},
    supplier_invoices: {UPDATE: ['cancelled_at', 'cancelled_by', 'cancel_reason', 'cancel_operation_id']},
    supplier_payments: {UPDATE: ['reversed_at', 'reversed_by', 'reversal_reason', 'reversal_operation_id']},
  },
};
