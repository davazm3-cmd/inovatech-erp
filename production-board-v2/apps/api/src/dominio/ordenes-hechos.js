import {estadoCobro} from './ordenes.js';

// Sólo estos campos de BASE_SQL pueden entrar en la versión compartida.
// Una columna nueva exige revisión explícita antes de publicarse.
const PUBLICOS = new Set(['order_id', 'folio', 'priority', 'review_status', 'incorporation_status',
  'committed_due_date', 'revision', 'submitted_at', 'submitted_day', 'patient_reference',
  'requested_due_date', 'received_at', 'cancelled_at', 'cancel_reason', 'dentist_id',
  'dentist_name', 'customer_id', 'customer_name', 'customer_kind', 'site_id', 'site_code',
  'site_name', 'estado_general', 'units_total', 'units_delivered', 'units_ready',
  'units_in_flow', 'units_cancelled', 'stations', 'delivered_at', 'terminated_at',
  'works', 'materials_status']);

export function separarHechosOrden(row) {
  const {order_amount, charge_id, charge_folio, charge_amount, balance, due_date, por_decidir, ...publico} = row;
  for (const key of Object.keys(publico)) if (!PUBLICOS.has(key)) throw new Error(`Campo de orden sin clasificación: ${key}`);
  return {publico, economico: {order_amount, charge_id, charge_folio, charge_amount, balance, due_date, por_decidir}};
}

export function proyectarHechosOrden(publico, economico, economiaVisible, today) {
  return {...publico, economy: economiaVisible
    ? {visible: true, amount: economico.order_amount, charge_id: economico.charge_id,
      charge_folio: economico.charge_folio, charge_amount: economico.charge_amount,
      balance: economico.balance, due_date: economico.due_date,
      payment_status: estadoCobro(economico, today)}
    : {visible: false}};
}
