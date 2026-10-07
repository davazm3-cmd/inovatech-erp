// Contrato de privilegios del runtime para 066_rechazo_y_aviso_cancelacion_nomina.sql (AUD-29 y AUD-31; transcripción explícita de
// su GRANT): el rechazo de una solicitud de cancelación escribe su motivo junto a la resolución de la 065. Lo limita la misma
// guarda de la 065 (guard_payroll_cancellation_request, que la 066 reemplaza con el rechazo: se resuelve una sola vez y no lo
// rechaza quien lo pidió), ya declarada en src/privilegios/065_cuatro_ojos_nomina.js. La columna nueva de los avisos
// (audience_except_user_id) queda bajo el SELECT e INSERT de tabla de 019 sobre notifications.
export const MIGRACION = '066_rechazo_y_aviso_cancelacion_nomina.sql';
export const PRIVILEGIOS = {
  columns: {payroll_cancellation_requests: {UPDATE: ['resolution_reason']}},
};
