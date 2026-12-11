// Cerrar sesión no debe preguntar «¿Salir del sitio?» (David, 2026-11-18). El aviso sigue al salir por accidente de una
// orden a medio llenar. Este escucha se instala antes que cualquier pantalla y, solo mientras se cierra la sesión, detiene
// los demás avisos de «beforeunload» de la ventana.
let cerrando = false;

export function instalarSalidaSesion() {
  window.addEventListener('beforeunload', (e) => { if (cerrando) e.stopImmediatePropagation(); });
}

export function marcarCierreSesion(activo = true) { cerrando = activo; }
export const cerrandoSesion = () => cerrando; // la puerta de acceso no salta sola al proveedor mientras se sale

// Salir (DV-1130-02): POST /auth/salir con el token CSRF cierra la sesión local y responde la dirección de cierre del
// proveedor de identidad. Tres resultados: con URL (sesión cerrada: devuelve la URL), 401 (la sesión ya venció: devuelve
// '/auth/salir', la pantalla de cierre del proveedor, que no cambia estado) y fallo (403, 5xx, red o respuesta ilegible:
// lanza, porque la sesión puede seguir viva). Ante un 403 reintenta una vez con el token vigente de /api/v1/session.
export const MENSAJE_SALIR_FALLO = 'No se pudo cerrar la sesión. Intenta de nuevo.';
async function postSalir(token) {
  return fetch('/auth/salir', { method: 'POST', credentials: 'same-origin', headers: { 'X-CSRF-Token': token ?? '' } });
}
export async function cerrarSesionYProveedor(csrfToken) {
  try {
    let r = await postSalir(csrfToken);
    if (r.status === 403) {
      const sesion = await fetch('/api/v1/session', { credentials: 'same-origin', headers: { Accept: 'application/json' } });
      if (sesion.status === 401) return '/auth/salir'; // la sesión ya venció
      if (sesion.ok) r = await postSalir((await sesion.json())?.csrf_token);
    }
    if (r.status === 401) return '/auth/salir';
    if (r.ok) { const { url } = await r.json(); if (typeof url === 'string' && url) return url; }
  } catch { /* cae al error de abajo */ }
  throw new Error(MENSAJE_SALIR_FALLO);
}
