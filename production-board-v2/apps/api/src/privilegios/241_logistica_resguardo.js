// Contrato de privilegios del runtime para 241_logistica_resguardo.sql: la devolución escribe la causa, los intentos y la fecha de
// entrada del resguardo en logistics_shipments; la guarda (guard_logistics_shipment) limita cuándo cambia cada columna.
export const MIGRACION = '241_logistica_resguardo.sql';
export const PRIVILEGIOS = {
  table: {},
  columns: {logistics_shipments: {UPDATE: ['return_attempts', 'resguardo_reason', 'resguardo_since']}},
};
