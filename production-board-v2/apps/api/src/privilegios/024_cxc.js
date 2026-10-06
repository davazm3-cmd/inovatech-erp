// Contrato de privilegios del runtime para 024_cxc.sql.
export const MIGRACION = '024_cxc.sql';
const SI = ['SELECT', 'INSERT'];
export const PRIVILEGIOS = {
  table: {customer_account_state: SI, charges: SI, charge_credits: SI, payments: SI, payment_applications: SI},
  columns: {
    customer_account_state: {UPDATE: ['revision']},
    payments: {UPDATE: ['reversed_at', 'reversed_by', 'reversal_reason', 'reversal_operation_id']},
  },
};
