// Contrato de privilegios del runtime para 056_reintento_cuarentena.sql (transcripción explícita de su GRANT): la bitácora de
// reintentos es de solo lectura para el runtime; solo la escribe retry_quarantined_event (SECURITY DEFINER).
export const MIGRACION = '056_reintento_cuarentena.sql';
export const PRIVILEGIOS = {
  table: {event_retries: ['SELECT']},
  columns: {},
  guardedBy: {},
};
