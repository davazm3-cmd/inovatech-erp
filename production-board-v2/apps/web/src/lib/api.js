// Cliente HTTP del API local. La autoridad la decide siempre el servidor; aquí solo se transporta la sesión (cookie
// HttpOnly), el token CSRF y la clave de idempotencia de cada comando.
import { MENSAJE_INCIERTO } from '@/lib/intentos';

export class ApiError extends Error {
  constructor(status, body) {
    super(body?.message || `Error HTTP ${status}`);
    this.status = status;
    this.code = body?.code;
    this.body = body;
    this.requestId = body?.request_id;
  }
}

async function parse(response) {
  const type = response.headers.get('content-type') || '';
  if (response.status === 204) return null;
  if (type.includes('application/json')) return response.json();
  return response.text();
}

export async function api(path, options = {}) {
  const response = await fetch(`/api/v1${path}`, {
    credentials: 'same-origin',
    ...options,
    headers: { Accept: 'application/json', ...options.headers },
  });
  const body = await parse(response);
  if (!response.ok) throw new ApiError(response.status, typeof body === 'object' ? body : { message: String(body).slice(0, 200) });
  return body;
}

// Token CSRF de la sesión vigente (lo entrega GET /api/v1/session). Se actualiza al cargar la sesión.
let csrfToken = null;
export function setCsrfToken(token) { csrfToken = token; }

// POST sin efectos (p. ej., la validación previa de una carga): lleva el token CSRF de la sesión y ninguna clave de operación.
export async function consultaPost(path, body) {
  return api(path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken ?? '' }, body: JSON.stringify(body) });
}

export function newKey() {
  return crypto.randomUUID();
}

// Comando idempotente. Las pantallas lo envían por `useCommand` (lib/useApi.js), que elige la clave: la conserva mientras
// el resultado sea incierto (lib/intentos.js). La clave por omisión solo sirve a una llamada aislada.
export async function command(path, body, { key = newKey(), headers = {} } = {}) {
  const response = await fetch(`/api/v1${path}`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      Accept: 'application/json', 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken ?? '', 'Idempotency-Key': key, ...headers,
    },
    body: JSON.stringify(body ?? {}),
  });
  const parsed = await parse(response);
  if (!response.ok) {
    const error = new ApiError(response.status, typeof parsed === 'object' ? parsed : { message: String(parsed).slice(0, 200) });
    error.key = key;
    throw error;
  }
  return { ...(parsed ?? {}), __key: key };
}

// Subida binaria de un archivo a una entidad (metadatos en la consulta). Las pantallas la envían por
// `useCommand().subirArchivo`, con la misma retención de clave que los comandos.
export async function upload({ entidad, id, file, visibilidad = 'interna', categoria, key = newKey() }) {
  const params = new URLSearchParams({ entidad, id, nombre: file.name, visibilidad, ...(categoria ? { categoria } : {}) });
  const response = await fetch(`/api/v1/archivos?${params}`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { Accept: 'application/json', 'Content-Type': 'application/octet-stream', 'X-CSRF-Token': csrfToken ?? '', 'Idempotency-Key': key },
    body: file,
  });
  const parsed = await parse(response);
  if (!response.ok) throw new ApiError(response.status, parsed);
  return parsed;
}

// Descarga autenticada (CSV, archivos). Abre el diálogo de guardado del navegador.
export async function download(path, fallbackName = 'descarga') {
  const response = await fetch(`/api/v1${path}`, { credentials: 'same-origin' });
  if (!response.ok) throw new ApiError(response.status, await parse(response));
  const blob = await response.blob();
  const disposition = response.headers.get('content-disposition') || '';
  const match = /filename\*=UTF-8''([^;]+)|filename="([^"]+)"/.exec(disposition);
  const name = match ? decodeURIComponent(match[1] || match[2]) : fallbackName;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Mensaje legible para la interfaz a partir de un error del API. Un comando sin respuesta definitiva (red o 5xx) enviado por
// useCommand lleva `incierto`: no dice «sin conexión», sino que pudo quedar hecho y que reintentar con los mismos datos no
// lo duplica (la clave se conservó).
export function describeError(error) {
  if (error?.incierto) return error.requestId ? `${MENSAJE_INCIERTO} Ref. ${error.requestId}.` : MENSAJE_INCIERTO;
  if (!(error instanceof ApiError)) return 'No se pudo conectar con el servidor local.';
  if (error.status === 401) return 'La sesión expiró. Vuelva a iniciar sesión.';
  if (error.status === 403) return 'No tiene permiso para esta acción.';
  if (error.status === 503) return `Servicio no disponible${error.requestId ? ` (ref. ${error.requestId})` : ''}.`;
  return error.message || `Error ${error.status}`;
}
