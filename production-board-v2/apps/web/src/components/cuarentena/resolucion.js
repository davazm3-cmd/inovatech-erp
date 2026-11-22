import { api, ApiError } from '@/lib/api';
import { isQuantity } from '@/lib/decimal4';

// Incremento III-B · cliente del flujo de resolución. El servidor es la autoridad: aquí solo se
// prepara el cuerpo del contrato 2 con datos leídos (IDs reales) y se clasifican respuestas reales.
export const MAX_WORKS = 200;   // resolutions.js: authorized_demand .max(200)
export const MAX_LINES = 200;   // resolutions.js: lines .max(200)
const MAX_PAGES = 40;           // 40 × 50 = 2000 trabajos o líneas legibles antes de declarar el límite

export class PreparationError extends Error {}

// Lee TODAS las páginas de una sección y exige que cada página describa el mismo estado del evento.
export async function allPages(path, token) {
  const items = [];
  let cursor = null, pages = 0, last = null;
  do {
    last = await api(`${path}?limit=50${cursor ? `&cursor=${cursor}` : ''}`);
    if (last.state_token !== token) throw new PreparationError('El estado del evento cambió durante la preparación; actualiza el evento y vuelve a preparar.');
    items.push(...last.items);
    cursor = last.next_cursor;
    if (++pages > MAX_PAGES && cursor) throw new PreparationError('La sección excede lo que esta interfaz puede preparar de forma completa; no se envía una reparación parcial.');
  } while (cursor);
  return { items, last };
}

// Trabajo que requiere cobertura según datos del servidor (aviso empty_recipe_detected y sin líneas).
export const requiresCoverage = (w) => w.element_status === 'objeto' && w.lines_status === 'lista' && w.lines_total === 0 && w.warnings.includes('empty_recipe_detected');

export function draftIssues(draft) {
  const issues = [];
  const included = draft.works.filter((w) => w.included);
  if (!included.length) issues.push('Incluye al menos un trabajo.');
  if (included.length > MAX_WORKS) issues.push(`El comando admite como máximo ${MAX_WORKS} trabajos por resolución.`);
  for (const w of included) {
    if (w.required && !w.lines.length) issues.push(`El trabajo ${w.ordinal} requiere al menos una línea de material.`);
    if (w.lines.length > MAX_LINES) issues.push(`El trabajo ${w.ordinal} excede ${MAX_LINES} líneas.`);
    for (const l of w.lines) if (!isQuantity(l.quantity)) issues.push(`Cantidad inválida para ${l.sku_code ?? l.sku_id} en el trabajo ${w.ordinal}: hasta 10 enteros y 4 decimales, positiva.`);
  }
  const reason = draft.reason.trim();
  if (!reason) issues.push('El motivo es obligatorio.');
  if (reason.length > 500) issues.push('El motivo admite como máximo 500 caracteres.');
  return issues;
}

// Cuerpo EXACTO del contrato 2; cantidades como texto, sin conversión numérica.
export function contractBody(draft) {
  return JSON.stringify({
    contract_version: '2', event_id: draft.eventId, expected_state_token: draft.token,
    authorized_demand: draft.works.filter((w) => w.included).map((w) => ({ work_id: w.work_id, lines: w.lines.map((l) => ({ sku_id: l.sku_id, quantity: l.quantity, unit: l.unit })) })),
    reason: draft.reason.trim(),
  });
}

// Rechazos de negocio persistidos por el servidor (definitivos para esa clave).
const DEFINITIVE = new Set(['EVENTO_INEXISTENTE', 'EVENTO_PUBLICADO', 'EVENTO_NO_ADMITIDO', 'ESTADO_CAMBIADO', 'EVENTO_NO_EN_CUARENTENA', 'ERROR_NO_RESOLUBLE',
  'TOKEN_INVALIDO', 'SNAPSHOT_INCONSISTENTE', 'RESOLUCION_INCONSISTENTE', 'DEMANDA_CRITICA_VACIA', 'RECHAZADO']);
export function classifyPostFailure(failure) {
  if (!(failure instanceof ApiError)) return { kind: 'transporte' };
  if (failure.status === 401 || failure.status === 403) return { kind: 'acceso', status: failure.status };
  if (failure.code === 'OPERACION_CERRADA') return { kind: 'cerrada_por_clave' };
  if (failure.status === 400) return { kind: 'invalida' };
  if ([404, 409, 422].includes(failure.status) && DEFINITIVE.has(failure.code)) return { kind: 'rechazo', rejection: { code: failure.code, message: failure.body?.message, requested_event_id: failure.body?.requested_event_id ?? null, event_association: failure.body?.event_association ?? null } };
  return { kind: 'transporte' };   // 5xx u otros: sin resultado conocido
}
