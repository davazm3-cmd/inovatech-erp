// Contrato de privilegios del runtime para 025_destajo.sql (transcripción explícita de sus GRANT).
export const MIGRACION = '025_destajo.sql';
const SI = ['SELECT', 'INSERT'];
export const PRIVILEGIOS = {
  table: {
    piecework_participations: SI, piecework_participation_versions: SI, piecework_quarantine: SI,
    payroll_periods: SI, payroll_runs: SI, payroll_run_items: SI, payroll_lines: SI, payroll_adjustments: SI, payroll_payments: SI,
  },
  columns: {
    piecework_participations: {UPDATE: ['revision']},
    payroll_periods: {UPDATE: ['status', 'current_run', 'review_by', 'review_at', 'approved_by', 'approved_at', 'paid_at', 'revision']},
  },
};
