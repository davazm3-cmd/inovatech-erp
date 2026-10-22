// Contrato de privilegios del runtime para 201_logistica_envio_externo.sql: método de entrega, paquetería, guía, entrega a la
// paquetería y quien recibe en logistics_shipments. La guarda (guard_logistics_shipment) limita cuándo cambia cada columna.
export const MIGRACION = '201_logistica_envio_externo.sql';
export const PRIVILEGIOS = {
  table: {},
  columns: {logistics_shipments: {UPDATE: ['delivery_method', 'carrier_code', 'tracking_number', 'handed_over_at', 'handed_over_by', 'received_by']}},
};
