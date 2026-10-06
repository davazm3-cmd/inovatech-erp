// Contrato de privilegios del runtime para 033_inteligencia.sql (transcripción de sus GRANT).
export const MIGRACION = '033_inteligencia.sql';
const SI = ['SELECT', 'INSERT'];
export const PRIVILEGIOS = {
  table: {bi_strategies: SI, bi_strategy_events: SI, bi_forecast_snapshots: SI},
  columns: {
    bi_strategies: {UPDATE: ['title', 'description', 'kpi_id', 'baseline', 'target', 'progress_mode', 'progress_pct', 'status', 'responsible_user_id',
      'start_date', 'due_date', 'updated_by', 'closed_at', 'revision']},
  },
};
