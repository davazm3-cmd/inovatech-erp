// Columnas del tablero de Producción plegadas por la persona (David, 2026-12-05: «como en Trello»). Preferencia por persona
// en su navegador, como las columnas de Órdenes; sin almacenamiento (ventana privada, bloqueo) ninguna va plegada.
const clave = (usuario) => `inovvatech.produccion.plegadas.${usuario || 'anonimo'}`;
export function leerPlegadas(usuario) {
  try {
    const valor = JSON.parse(window.localStorage.getItem(clave(usuario)) || '[]');
    return Array.isArray(valor) ? valor.filter((id) => typeof id === 'string') : [];
  } catch { return []; }
}
export function guardarPlegadas(usuario, ids) {
  try { window.localStorage.setItem(clave(usuario), JSON.stringify(ids)); } catch { /* sin almacenamiento */ }
}
