// Metadatos de PRESENTACIÓN del módulo Inventarios (etiquetas, tonos y formato). No son datos: existencias, estados,
// costos y permisos los decide y entrega el servidor (/api/v1/inventario/*).
import { fecha, fechaHora, fijarZonaLaboratorio } from '@/lib/fechas';

export const TONE_BADGE = {
  blue: 'border-blue-200 bg-blue-50 text-blue-700',
  teal: 'border-teal-200 bg-teal-50 text-teal-700',
  amber: 'border-amber-200 bg-amber-50 text-amber-700',
  orange: 'border-orange-200 bg-orange-50 text-orange-700',
  red: 'border-red-200 bg-red-50 text-red-700',
  emerald: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  slate: 'border-slate-200 bg-slate-50 text-slate-700',
  violet: 'border-violet-200 bg-violet-50 text-violet-700',
};
export const TONE_DOT = {
  blue: 'bg-blue-500', teal: 'bg-teal-500', amber: 'bg-amber-500', orange: 'bg-orange-500',
  red: 'bg-red-500', emerald: 'bg-emerald-500', slate: 'bg-slate-500', violet: 'bg-violet-500',
};
export const TONE_BAR = {
  blue: 'bg-blue-400', teal: 'bg-teal-400', amber: 'bg-amber-400', orange: 'bg-orange-400',
  red: 'bg-red-400', emerald: 'bg-emerald-400', slate: 'bg-slate-400', violet: 'bg-violet-400',
};
export const TONE_TEXT = {
  blue: 'text-blue-700', teal: 'text-teal-700', amber: 'text-amber-700', orange: 'text-orange-700',
  red: 'text-red-700', emerald: 'text-emerald-700', slate: 'text-slate-700', violet: 'text-violet-700',
};

// Estados de una posición (lote × almacén) derivados por el servidor. «Reservado» es la porción comprometida por reservas
// de órdenes (asignación FEFO informativa); «en tránsito» no existe: hay una sola Bodega, sin traspasos.
export const STOCK_STATES = {
  disponible: { label: 'Disponible', tone: 'emerald' },
  reservado: { label: 'Reservado', tone: 'blue' },
  cuarentena: { label: 'Cuarentena', tone: 'red' },
  caducado: { label: 'Caducado', tone: 'orange' },
  danado: { label: 'Dañado', tone: 'orange' },
  bloqueado: { label: 'Bloqueado', tone: 'slate' },
};
export const STOCK_STATE_ORDER = ['disponible', 'reservado', 'cuarentena', 'caducado', 'danado', 'bloqueado'];
export const APTO = ['disponible', 'reservado', 'cuarentena'];

// Tipo de negocio de cada movimiento del libro mayor (el servidor lo deriva de su hecho de origen).
export const MOVEMENT_KINDS = {
  recepcion: { label: 'Recepción', sign: '+', tone: 'emerald' },
  carga_inicial: { label: 'Carga inicial', sign: '+', tone: 'emerald' },
  transferencia: { label: 'Transferencia', sign: '±', tone: 'blue' },
  surtido: { label: 'Surtido', sign: '−', tone: 'violet' },
  consumo: { label: 'Consumo', sign: '−', tone: 'orange' },
  devolucion: { label: 'Devolución', sign: '+', tone: 'teal' },
  merma: { label: 'Merma', sign: '−', tone: 'orange' },
  baja: { label: 'Baja', sign: '−', tone: 'orange' },
  ajuste: { label: 'Ajuste', sign: '±', tone: 'slate' },
  correccion: { label: 'Corrección', sign: '±', tone: 'amber' },
};
export const MOVEMENT_KIND_ORDER = Object.keys(MOVEMENT_KINDS);

export const HOLD_KINDS = {
  cuarentena: { label: 'Cuarentena', tone: 'red' },
  bloqueo: { label: 'Bloqueo', tone: 'slate' },
  danado: { label: 'Dañado', tone: 'orange' },
};
export const RESERVATION_STATUS = {
  reservada: { label: 'Reservada', tone: 'blue' },
  faltante: { label: 'Faltante', tone: 'amber' },
  surtida: { label: 'Surtida', tone: 'emerald' },
  cancelada: { label: 'Cancelada', tone: 'slate' },
};
export const COUNT_STATUS = {
  abierto: { label: 'En conteo', tone: 'blue' },
  en_revision: { label: 'Pendiente de aprobación', tone: 'amber' },
  aprobado: { label: 'Aprobado', tone: 'emerald' },
  rechazado: { label: 'Rechazado', tone: 'orange' },
  cancelado: { label: 'Cancelado', tone: 'slate' },
};
export const COUNT_SCOPES = { almacen: 'Almacén completo', articulo: 'Por artículo', lote: 'Por lote', movil: 'Almacén móvil' };
export const PURCHASE_STAGES = {
  solicitud: { label: 'Solicitud', tone: 'slate' },
  cotizacion: { label: 'Cotización', tone: 'blue' },
  comparacion: { label: 'Comparación', tone: 'violet' },
  aprobacion: { label: 'Aprobación', tone: 'amber' },
  oc: { label: 'Orden de compra', tone: 'teal' },
  recepcion: { label: 'Recepción', tone: 'emerald' },
  rechazada: { label: 'Rechazada', tone: 'orange' },
  cancelada: { label: 'Cancelada', tone: 'slate' },
};
export const STAGE_ORDER = ['solicitud', 'cotizacion', 'comparacion', 'aprobacion', 'oc', 'recepcion'];
export const REQUEST_STATUS = {
  abierta: { label: 'Abierta', tone: 'blue' },
  en_aprobacion: { label: 'En aprobación', tone: 'amber' },
  aprobada: { label: 'Aprobada', tone: 'emerald' },
  rechazada: { label: 'Rechazada', tone: 'orange' },
  cancelada: { label: 'Cancelada', tone: 'slate' },
  convertida: { label: 'Convertida en OC', tone: 'teal' },
};
// Aprobación de la OC (migración 043): una aprobación vigente ampara proveedor, almacén y líneas; cambiarlos la anula.
export const PO_APPROVAL = {
  pendiente: { label: 'Aprobación pendiente', tone: 'amber' },
  aprobada: { label: 'Aprobada', tone: 'emerald' },
  no_requerida: { label: 'Sin aprobación (no requerida)', tone: 'slate' },
};
export const PO_STATUS = {
  borrador: { label: 'Borrador', tone: 'slate' },
  enviada: { label: 'Enviada', tone: 'blue' },
  parcial: { label: 'Recepción parcial', tone: 'amber' },
  recibida: { label: 'Recibida', tone: 'emerald' },
  cerrada: { label: 'Cerrada con faltante', tone: 'violet' },
  cancelada: { label: 'Cancelada', tone: 'orange' },
};
export const REORDER_STATUS = {
  critico: { label: 'Crítico', tone: 'orange' },
  reorden: { label: 'Reordenar', tone: 'amber' },
  ok: { label: 'Cubierto', tone: 'emerald' },
  inactivo: { label: 'Inactivo', tone: 'slate' },
};
// B3: el crítico solo es rojo (bloquea producir) cuando no queda existencia libre; con existencia es naranja.
export const reorderMeta = (status, libre) => {
  const base = REORDER_STATUS[status] ?? REORDER_STATUS.ok;
  return status === 'critico' && !(Number(libre) > 0) ? { ...base, tone: 'red' } : base;
};
export const RECALL_SEVERITY = { baja: { label: 'Baja', tone: 'slate' }, media: { label: 'Media', tone: 'amber' }, alta: { label: 'Alta', tone: 'red' } };
export const WAREHOUSE_KINDS = { materiales: 'Materiales', produccion: 'Producción (en proceso)', salida: 'Salida (terminado)', cuarentena: 'Cuarentena', otro: 'Otro' };
export const MATERIALS_STATUS = {
  'sin-demanda': { label: 'Sin demanda', tone: 'slate' },
  'demanda-pendiente': { label: 'Demanda en proceso', tone: 'amber' },
  incompleto: { label: 'Faltante', tone: 'amber' },
  reservado: { label: 'Reservado', tone: 'blue' },
  surtido: { label: 'Entregado', tone: 'violet' },
  consumido: { label: 'Consumido', tone: 'emerald' },
};
export const RATING_TONE = { A: 'emerald', B: 'amber', C: 'orange' };

// ── Formato (solo presentación; ningún cálculo de negocio en el navegador) ─────────────────────────────────────────
// Zona horaria del laboratorio (la entrega GET /session: laboratory_timezone). Mientras no llega, la del ensayo.
// B1: la zona del laboratorio la guarda lib/fechas.js; esta función se conserva para quien ya la llama.
export function fijarZonaHoraria(tz) { fijarZonaLaboratorio(tz); }
const nf = (max) => new Intl.NumberFormat('es-MX', { maximumFractionDigits: max });
// Cantidad textual exacta del servidor ('12.5000') → '12.5'.
export function fmtQty(text, unit) {
  if (text === null || text === undefined || text === '') return '—';
  const s = String(text);
  const neg = s.startsWith('-');
  const [ent, dec = ''] = s.replace('-', '').split('.');
  const d = dec.replace(/0+$/, '');
  const entero = nf(0).format(Number(ent));
  return `${neg ? '−' : ''}${entero}${d ? `.${d}` : ''}${unit ? ` ${unit}` : ''}`;
}
export function fmtSigned(text, unit) {
  if (text === null || text === undefined) return '—';
  const s = String(text);
  return s.startsWith('-') ? fmtQty(s, unit) : `+${fmtQty(s, unit)}`;
}
export function fmtMoney(text) {
  if (text === null || text === undefined || text === '') return '—';
  return Number(text).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });
}
// Importe abreviado para mosaicos estrechos (el valor exacto va en el título).
export function fmtMoneyCorto(text) {
  if (text === null || text === undefined || text === '') return '—';
  const n = Number(text);
  return Math.abs(n) < 10000 ? fmtMoney(text) : n.toLocaleString('es-MX', { style: 'currency', currency: 'MXN', notation: 'compact', maximumFractionDigits: 1 });
}
export function fmtDate(iso) {
  return fecha(iso);
}
// D18: un lote «no caduca» llega con la fecha especial 'infinity' de PostgreSQL (distinta de «sin dato», que es null).
export const NO_CADUCA = 'infinity';
export const fmtCaducidad = (x) => (x === NO_CADUCA ? 'No caduca' : fmtDate(x));
export const fmtVence = (x) => (x === NO_CADUCA ? 'no caduca' : x ? `vence ${fmtDate(x)}` : 'sin vencimiento');
// Un lote se puede usar si tiene caducidad conocida (fecha o «no caduca») y no está vencido.
export const loteVigente = (x) => Boolean(x.expires_at) && (x.days_to_expiry === null || x.days_to_expiry >= 0);
export function fmtDateTime(iso) {
  return fechaHora(iso);
}
// Cantidad capturada: hasta 10 enteros y 4 decimales, sin signo (mismo formato que valida el servidor).
export const QUANTITY_RE = /^(0|[1-9][0-9]{0,9})(\.[0-9]{1,4})?$/;
export const isQty = (v, { positive = true } = {}) => typeof v === 'string' && QUANTITY_RE.test(v.trim()) && (!positive || /[1-9]/.test(v));
// Mensaje legible de un rechazo del servidor ('CODIGO: detalle' → 'detalle').
export const sinCodigo = (message) => String(message || '').replace(/^[A-Z_]{3,}:\s*/, '');

// AUD-109: la devolución por excedente sin consumo de un material con requisito técnico o no medible deja su diferencia en revisión
// técnica (D20) en vez de cerrarla; el acuse lo dice.
export const enRevisionTecnica = (d) => (d?.status === 'en_revision' ? ` · ${d.folio} «no fue necesario» en revisión técnica antes de cerrar` : '');
