// Only a non-clinical recovery reference is persisted. Never persist the payload.
const STORAGE_KEY = 'innovatech.local-order-operation';
const storageKey = (actorId) => `${STORAGE_KEY}:${actorId}`;

export function rememberOperation(actorId, operationId, contextId) {
  localStorage.setItem(storageKey(actorId), JSON.stringify({ actor_id: actorId, operation_id: operationId, ...(contextId ? { context_id: contextId } : {}) }));
}

// Selection reference only; the server still validates the original persisted context.
export function recalledOperationContext(actorId) {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey(actorId)));
    return value?.actor_id === actorId && typeof value.context_id === 'string' ? value.context_id : null;
  } catch { return null; }
}

export function recalledOperation(actorId) {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey(actorId)));
    return value?.actor_id === actorId && typeof value.operation_id === 'string' ? value.operation_id : null;
  } catch {
    return null;
  }
}

export function forgetOperation(actorId) {
  if (recalledOperation(actorId)) localStorage.removeItem(storageKey(actorId));
}

// Intenciones de otros comandos (p. ej. surtido). Misma regla: solo una referencia de
// recuperación, nunca el payload, tokens ni cookies. La referencia es POR ORDEN: iniciar o
// resolver un surtido en una orden no sustituye ni borra la referencia pendiente de otra.
const intentKey = (scope, actorId, orderId) => `${STORAGE_KEY}:${scope}:${actorId}:${orderId}`;

export function rememberIntent(scope, actorId, reference) {
  localStorage.setItem(intentKey(scope, actorId, reference.order_id), JSON.stringify({ actor_id: actorId, ...reference }));
}

export function recalledIntent(scope, actorId, orderId) {
  try {
    const value = JSON.parse(localStorage.getItem(intentKey(scope, actorId, orderId)));
    return value?.actor_id === actorId && value.order_id === orderId && typeof value.operation_id === 'string' ? value : null;
  } catch {
    return null;
  }
}

// Todas las referencias pendientes de un comando para el actor (p. ej. un surtido que completó la reserva y perdió la
// respuesta: su orden ya no aparece entre las que tienen reservas abiertas, pero la referencia debe poder resolverse).
export function pendingIntents(scope, actorId) {
  const prefijo = `${STORAGE_KEY}:${scope}:${actorId}:`;
  const out = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k?.startsWith(prefijo)) continue;
      const ref = recalledIntent(scope, actorId, k.slice(prefijo.length));
      if (ref) out.push(ref);
    }
  } catch { /* sin almacenamiento: no hay referencias que mostrar */ }
  return out;
}

export function forgetIntent(scope, actorId, orderId) {
  localStorage.removeItem(intentKey(scope, actorId, orderId));
}

// Intención de RECEPCIÓN de material: entrada general, sin orden. Una sola referencia por actor:
// mientras una recepción esté sin resultado definitivo no se captura otra desde este navegador.
// Solo {operation_id, created_at} y, tras confirmar, {confirmed, reception_id}; nunca el payload.
const receptionKey = (actorId) => `${STORAGE_KEY}:recepcion:${actorId}`;

export function rememberReceptionIntent(actorId, reference) {
  localStorage.setItem(receptionKey(actorId), JSON.stringify({ actor_id: actorId, ...reference }));
}

export function recalledReceptionIntent(actorId) {
  try {
    const value = JSON.parse(localStorage.getItem(receptionKey(actorId)));
    return value?.actor_id === actorId && typeof value.operation_id === 'string' ? value : null;
  } catch {
    return null;
  }
}

export function forgetReceptionIntent(actorId) {
  localStorage.removeItem(receptionKey(actorId));
}

// Intención de RESOLUCIÓN (autorizarYReanudar) por actor y evento (incremento III-B). Solo
// {actor_id, event_id, command, operation_id, created_at}: nunca payload, cantidades, motivos,
// tokens de estado, cookies ni tokens de sesión. No concede autoridad: el servidor verifica siempre.
const resolutionKey = (actorId, eventId) => `${STORAGE_KEY}:resolucion:${actorId}:${eventId}`;

export function recalledResolutionIntent(actorId, eventId) {
  try {
    const value = JSON.parse(localStorage.getItem(resolutionKey(actorId, eventId)));
    return value?.actor_id === actorId && value.event_id === eventId && value.command === 'autorizarYReanudar' && typeof value.operation_id === 'string' ? value : null;
  } catch {
    return null;
  }
}

// Persiste y relee: si la referencia no puede conservarse, lanza y el llamador NO envía.
export function rememberResolutionIntent(actorId, eventId, operationId) {
  localStorage.setItem(resolutionKey(actorId, eventId), JSON.stringify({ actor_id: actorId, event_id: eventId, command: 'autorizarYReanudar', operation_id: operationId, created_at: new Date().toISOString() }));
  if (recalledResolutionIntent(actorId, eventId)?.operation_id !== operationId) throw new Error('Referencia de recuperación no persistida');
}

// Solo se olvida la referencia de ESA clave, tras un resultado definitivo.
export function forgetResolutionIntent(actorId, eventId, operationId) {
  if (recalledResolutionIntent(actorId, eventId)?.operation_id === operationId) localStorage.removeItem(resolutionKey(actorId, eventId));
}
