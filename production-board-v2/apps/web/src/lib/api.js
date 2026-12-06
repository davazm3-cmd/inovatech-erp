// Cliente HTTP del API local. La autoridad la decide siempre el servidor; aquí solo se transporta la sesión (cookie
// HttpOnly), el token CSRF y la clave de idempotencia de cada comando.
import { MENSAJE_INCIERTO } from '@/lib/intentos';
import { mensajeVisible } from '@/lib/mensajesError';
import { conFechas } from '@/lib/fechas';
// Cada escritura (método distinto de GET/HEAD, comando o subida) se cuenta mientras está en curso: con alguna pendiente no hay
// recarga automática al faltar una parte del portal (lib/recargaSegura.js).
import { iniciarEscritura } from '@/lib/recargaSegura';

// AUD-123: `message` es el texto para la persona, sin el código técnico y con los campos con su nombre visible
// (lib/mensajesError.js); el código queda en `code` y el texto tal como llegó, en `body.message` (soporte).
export class ApiError extends Error {
  constructor(status, body) {
    super(body?.message || body?.code ? mensajeVisible(status, body) : `Error HTTP ${status}`);
    this.status = status;
    this.code = body?.code;
    this.body = body;
    this.requestId = body?.request_id;
  }
}

// H-112 (auditoría 2026-10-06, etapa 6): una respuesta 401 a mitad del trabajo (la sesión venció) avisa a la sesión de la web
// (lib/session.jsx), que ofrece volver a entrar en otra pestaña sin salir de la pantalla: lo capturado sigue en el formulario.
// La consulta de la propia sesión (/session, /entorno) no avisa: un 401 ahí es «sin sesión», no «sesión vencida».
const avisosSesion = new Set();
export function alVencerSesion(fn) { avisosSesion.add(fn); return () => avisosSesion.delete(fn); }
let sesionPorRenovar = false;
function revisar401(status, path) {
  if (status !== 401 || path === '/session' || path === '/entorno') return;
  sesionPorRenovar = true;
  for (const fn of avisosSesion) fn();
}

async function parse(response) {
  const type = response.headers.get('content-type') || '';
  if (response.status === 204) return null;
  if (type.includes('application/json')) return response.json();
  return response.text();
}

export async function api(path, options = {}) {
  const metodo = String(options.method ?? 'GET').toUpperCase();
  const fin = metodo === 'GET' || metodo === 'HEAD' ? null : iniciarEscritura();
  try { return await pedir(path, options); } finally { fin?.(); }
}
async function pedir(path, options) {
  const response = await fetch(`/api/v1${path}`, {
    credentials: 'same-origin',
    ...options,
    headers: { Accept: 'application/json', ...options.headers },
  });
  const body = await parse(response);
  revisar401(response.status, path);
  if (!response.ok) throw new ApiError(response.status, typeof body === 'object' ? body : { message: String(body).slice(0, 200) });
  return body;
}

// Token CSRF de la sesión vigente (lo entrega GET /api/v1/session). Se actualiza al cargar la sesión.
let csrfToken = null;
export function setCsrfToken(token) { csrfToken = token; sesionPorRenovar = false; }

// Tras volver a iniciar sesión en otra pestaña, la sesión (y su token CSRF) es otra: antes del siguiente comando se lee de
// nuevo. Devuelve la sesión vigente o null si aún no hay (H-112).
export async function renovarSesion() {
  try {
    const session = await api('/session');
    setCsrfToken(session.csrf_token);
    return session;
  } catch { return null; }
}
const tokenVigente = async () => { if (sesionPorRenovar) await renovarSesion(); return csrfToken ?? ''; };
// Token para las pantallas que guardan su propia copia de la sesión (Recepción y Surtido): tras volver a entrar en otra pestaña
// esa copia trae el token de la sesión vencida y el servidor rechazaría el reintento (403 CSRF_INVALIDO). Se usa el token
// vigente de la web (releído si hubo un 401) y, si esta pantalla aún no tiene ninguno, el propio (H-112).
export async function csrfVigente(propio) { if (sesionPorRenovar) await renovarSesion(); return csrfToken ?? propio ?? ''; }

// POST sin efectos (p. ej., la validación previa de una carga): lleva el token CSRF de la sesión y ninguna clave de operación.
export async function consultaPost(path, body) {
  return api(path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': await tokenVigente() }, body: JSON.stringify(body) });
}

export function newKey() {
  return crypto.randomUUID();
}

// Comando idempotente. Las pantallas lo envían por `useCommand` (lib/useApi.js), que elige la clave: la conserva mientras
// el resultado sea incierto (lib/intentos.js). La clave por omisión solo sirve a una llamada aislada.
export async function command(path, body, opciones = {}) {
  const fin = iniciarEscritura();
  try { return await comando(path, body, opciones); } finally { fin(); }
}
async function comando(path, body, { key = newKey(), headers = {}, signal } = {}) {
  const token = await tokenVigente();
  const response = await fetch(`/api/v1${path}`, {
    method: 'POST',
    credentials: 'same-origin',
    signal,
    headers: {
      Accept: 'application/json', 'Content-Type': 'application/json', 'X-CSRF-Token': token, 'Idempotency-Key': key, ...headers,
    },
    body: JSON.stringify(body ?? {}),
  });
  const parsed = await parse(response);
  revisar401(response.status, path);
  if (!response.ok) {
    const error = new ApiError(response.status, typeof parsed === 'object' ? parsed : { message: String(parsed).slice(0, 200) });
    error.key = key;
    throw error;
  }
  return { ...(parsed ?? {}), __key: key };
}

// Subida binaria de un archivo a una entidad (metadatos en la consulta). Las pantallas la envían por
// `useCommand().subirArchivo`, con la misma retención de clave que los comandos.
export async function upload(datos) {
  const fin = iniciarEscritura();
  try { return await subir(datos); } finally { fin(); }
}
async function subir({ entidad, id, file, visibilidad = 'interna', categoria, solicitudCambio, trabajo, key = newKey(), headers = {} }) {
  const params = new URLSearchParams({ entidad, id, nombre: file.name, visibilidad, ...(categoria ? { categoria } : {}), ...(solicitudCambio ? { solicitud_cambio: solicitudCambio } : {}), ...(trabajo ? { trabajo } : {}) });
  const token = await tokenVigente();
  const response = await fetch(`/api/v1/archivos?${params}`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { ...headers, Accept: 'application/json', 'Content-Type': 'application/octet-stream', 'X-CSRF-Token': token, 'Idempotency-Key': key },
    body: file,
  });
  const parsed = await parse(response);
  revisar401(response.status, '/archivos');
  if (!response.ok) throw new ApiError(response.status, parsed);
  return parsed;
}

// Descarga autenticada (CSV, archivos). Abre el diálogo de guardado del navegador.
export async function download(path, fallbackName = 'descarga', { headers = {}, method = 'GET' } = {}) {
  const response = await fetch(`/api/v1${path}`, { method, credentials: 'same-origin', headers: method === 'POST' ? { ...headers, 'X-CSRF-Token': await tokenVigente() } : headers });
  revisar401(response.status, path);
  if (!response.ok) throw new ApiError(response.status, await parse(response));
  const blob = await response.blob();
  const expectedHash = response.headers.get('x-content-sha256');
  if (expectedHash) {
    const hash = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
    const actualHash = [...new Uint8Array(hash)].map((x) => x.toString(16).padStart(2, '0')).join('');
    if (actualHash !== expectedHash) throw new ApiError(422, {code: 'DESCARGA_INCOMPLETA', message: 'La descarga está incompleta; vuelve a exportarla.'});
  }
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
  // H-110: «el servidor», sin «local»; H-112: el aviso de sesión vencida ofrece volver a entrar sin perder lo capturado.
  if (!(error instanceof ApiError)) return 'No se pudo conectar con el servidor.';
  if (error.status === 401) return 'La sesión expiró. Vuelve a iniciar sesión con «Iniciar sesión» (se abre en otra pestaña); lo capturado en esta pantalla se conserva.';
  if (error.status === 429) return 'Demasiadas subidas seguidas; espera un minuto e intenta de nuevo.';
  if (error.status === 403) return 'No tienes permiso para esta acción.';
  if (error.status === 503) return `Servicio no disponible${error.requestId ? ` (ref. ${error.requestId})` : ''}.`;
  return conFechas(error.message || `Error ${error.status}`);
}
