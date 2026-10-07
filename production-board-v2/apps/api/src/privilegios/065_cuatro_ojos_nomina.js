// Contrato de privilegios del runtime para 065_cuatro_ojos_nomina.sql (AUD-23; transcripción explícita de sus GRANT y de las
// guardas que limitan esas escrituras): la solicitud de cancelación se registra y se resuelve en sus columnas, limitada por su
// guarda (nace pendiente, se resuelve una vez, la retira quien la pidió) y por la comprobación diferida de que una autorizada
// cancela su periodo en la misma operación. Mientras está pendiente, la base no admite ajustes ni corridas de cálculo ni cambios de
// estado o de corrida del periodo (los INSERT de 025 y los UPDATE de columna de 025 y 062 quedan limitados también por esa guarda).
// Los avisos dirigidos usan el SELECT e INSERT de tabla de 019 sobre notifications.
export const MIGRACION = '065_cuatro_ojos_nomina.sql';
export const PRIVILEGIOS = {
  table: {payroll_cancellation_requests: ['SELECT', 'INSERT']},
  columns: {payroll_cancellation_requests: {UPDATE: ['status', 'resolved_by', 'resolved_at', 'resolved_operation_id']}},
  guardedBy: {
    payroll_cancellation_requests: [['guard_payroll_cancellation_request', 'guard_payroll_cancellation_request'],
      ['check_payroll_cancellation_authorized', 'check_payroll_cancellation_authorized']],
    payroll_adjustments: [['guard_payroll_cancellation_pending', 'guard_payroll_cancellation_pending']],
    payroll_runs: [['guard_payroll_cancellation_pending', 'guard_payroll_cancellation_pending']],
    payroll_periods: [['guard_payroll_cancellation_pending', 'guard_payroll_cancellation_pending']],
  },
};
