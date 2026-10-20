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

const diaLocal = (iso, tz) => new Date(iso).toLocaleDateString('sv-SE', tz ? {timeZone: tz} : undefined);
const diasEntre = (desde, hasta) => Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86400000);

// Hoja de ruta, rama 1 (David, 2026-10-20; supuestos provisionales sin valor confirmado por el laboratorio): días naturales;
// manda el compromiso de la orden; una orden terminada sin entregar sigue atrasada hasta entregarse; «Por aceptar» solo
// informa su antigüedad, aunque la fecha deseada haya vencido. El umbral de alerta es un ajuste y lo aplica la pantalla.
export function plazosOrden(o, today, tz) {
  const abierta = !o.cancelled_at && !o.delivered_at && o.estado_general !== 'cancelada' && o.estado_general !== 'entregada';
  const atraso = abierta && o.committed_due_date && o.committed_due_date < today ? diasEntre(o.committed_due_date, today) : null;
  const dia = o.estado_general === 'en-revision' && o.submitted_at ? o.submitted_day ?? diaLocal(o.submitted_at, tz) : null;
  return {dias_atraso: atraso, dias_por_aceptar: dia === null ? null : Math.max(0, diasEntre(dia, today))};
}

export function proyectarHechosOrden(publico, economico, economiaVisible, today, tz) {
  return {...publico, ...plazosOrden(publico, today, tz), economy: economiaVisible
    ? {visible: true, amount: economico.order_amount, charge_id: economico.charge_id,
      charge_folio: economico.charge_folio, charge_amount: economico.charge_amount,
      balance: economico.balance, due_date: economico.due_date,
      payment_status: estadoCobro(economico, today)}
    : {visible: false}};
}
