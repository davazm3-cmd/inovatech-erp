// Cerrar sesión no debe preguntar «¿Salir del sitio?» (David, 2026-11-18). El aviso sigue al salir por accidente de una
// orden a medio llenar. Este escucha se instala antes que cualquier pantalla y, solo mientras se cierra la sesión, detiene
// los demás avisos de «beforeunload» de la ventana.
let cerrando = false;

export function instalarSalidaSesion() {
  window.addEventListener('beforeunload', (e) => { if (cerrando) e.stopImmediatePropagation(); });
}

export function marcarCierreSesion(activo = true) { cerrando = activo; }

// Salir (DV-1130-02): POST /auth/salir con el token CSRF cierra la sesión local y responde la dirección de cierre del
// proveedor de identidad. Devuelve a dónde navegar. Con la sesión ya vencida (401) va a la pantalla de cierre del proveedor
// (GET /auth/salir, que no cambia estado); con cualquier otro fallo, al inicio.
export async function cerrarSesionYProveedor(csrfToken) {
  try {
    const r = await fetch('/auth/salir', { method: 'POST', credentials: 'same-origin', headers: { 'X-CSRF-Token': csrfToken ?? '' } });
    if (r.ok) { const { url } = await r.json(); if (typeof url === 'string' && url) return url; }
    return r.status === 401 ? '/auth/salir' : '/';
  } catch { return '/'; }
}
