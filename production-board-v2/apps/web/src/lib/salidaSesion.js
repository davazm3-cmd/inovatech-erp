// Cerrar sesión no debe preguntar «¿Salir del sitio?» (David, 2026-11-18). El aviso sigue al salir por accidente de una
// orden a medio llenar. Este escucha se instala antes que cualquier pantalla y, solo mientras se cierra la sesión, detiene
// los demás avisos de «beforeunload» de la ventana.
let cerrando = false;

export function instalarSalidaSesion() {
  window.addEventListener('beforeunload', (e) => { if (cerrando) e.stopImmediatePropagation(); });
}

export function marcarCierreSesion(activo = true) { cerrando = activo; }
