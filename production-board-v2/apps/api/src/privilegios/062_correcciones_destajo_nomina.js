// Contrato de privilegios del runtime para 062_correcciones_destajo_nomina.sql (transcripción explícita de sus GRANT y de las
// guardas que limitan esas escrituras): las liquidaciones son de solo lectura (las escribe el disparador de aprobación, SECURITY
// DEFINER); la cancelación de un periodo y el reverso de un pago se escriben en sus columnas, limitadas por sus guardas; la
// participación y su versión siguen bajo las concesiones de 025, ahora limitadas también por el origen de la visita y por las
// unidades de un parcial.
export const MIGRACION = '062_correcciones_destajo_nomina.sql';
export const PRIVILEGIOS = {
  table: {payroll_settlements: ['SELECT']},
  columns: {
    payroll_periods: {UPDATE: ['cancelled_at', 'cancelled_by', 'cancel_reason', 'cancel_operation_id']},
    payroll_payments: {UPDATE: ['reversed_at', 'reversed_by', 'reversal_reason', 'reversal_operation_id']},
  },
  guardedBy: {
    payroll_periods: [['guard_payroll_period', 'guard_payroll_period']],
    payroll_payments: [['guard_payroll_payment', 'guard_payroll_payment']],
    payroll_adjustments: [['guard_payroll_adjustment_correction', 'guard_payroll_adjustment_correction']],
    piecework_participations: [['guard_participation_visit', 'guard_participation_visit']],
    piecework_participation_versions: [['guard_piecework_version', 'guard_piecework_version']],
  },
};
