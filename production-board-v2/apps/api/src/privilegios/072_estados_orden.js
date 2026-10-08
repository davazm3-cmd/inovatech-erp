// Contrato de privilegios del runtime para 072_estados_orden.sql (AUD-04; transcripción explícita de sus GRANT y de las guardas
// que limitan esas escrituras): la marca de «llegó a Terminada» es de solo lectura para el runtime (la escribe el disparador de
// production_units, SECURITY DEFINER), y la cancelación de la orden (UPDATE de 048 sobre order_admin) queda limitada también por
// la guarda que la rechaza si la orden tiene esa marca.
export const MIGRACION = '072_estados_orden.sql';
export const PRIVILEGIOS = {
  table: {order_terminations: ['SELECT']},
  guardedBy: {order_admin: [['guard_order_terminated_cancel', 'guard_order_terminated_cancel']]},
};
