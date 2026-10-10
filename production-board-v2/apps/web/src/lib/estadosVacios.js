// Estado vacío de la lista de Órdenes (H-113, etapa 6 de la auditoría del 2026-10-06; regla de AUD-19). Distingue los casos que
// antes decían todos «Ninguna orden coincide con los filtros»:
//  · 'sin-ordenes': el laboratorio no tiene ninguna orden (instalación nueva): recuadro de «datos que da el laboratorio» con lo
//    que hace falta para empezar;
//  · 'sin-recientes' (restos de la etapa 6): la lista está vacía pero el laboratorio sí tiene órdenes, todas cerradas antes de la
//    ventana del tablero (60 días): no se dice «Todavía no hay órdenes»;
//  · 'sin-coincidencias': hay órdenes pero la búsqueda o los filtros no dejan ninguna: se ofrece limpiar los filtros;
//  · 'estado-vacio': sin filtros, el estado general elegido (p. ej. «Devuelta») no tiene órdenes: se ofrece ver todas.
// `total`: órdenes de la lista; `hayFiltros`: búsqueda o filtros activos; `pestana`: estado general elegido ('all' = todos);
// `hayOrdenes`: dato del servidor (GET /tablero/ordenes → hay_ordenes); null si no se sabe (se trata como antes: sin órdenes).
export function estadoVacioOrdenes({ total, hayFiltros, pestana, hayOrdenes = null }) {
  if (!total) return hayOrdenes === true ? 'sin-recientes' : 'sin-ordenes';
  if (hayFiltros || !pestana || pestana === 'all') return 'sin-coincidencias';
  return 'estado-vacio';
}

// Estado vacío del Tablero de Flujo de Producción (H-113, restos de la etapa 6):
//  · 'sin-coincidencias': hay Unidades de Producción pero los filtros no dejan ninguna: se ofrece limpiar los filtros;
//  · 'sin-ordenes': el laboratorio no tiene ninguna orden;
//  · 'sin-unidades': hay órdenes pero ninguna Unidad de Producción en el tablero (aún no se aprueban e incorporan, o ya se
//    entregaron).
// `total`: UP del tablero antes de los filtros; `hayFiltros`: filtros activos; `hayOrdenes`: como arriba.
export function estadoVacioTablero({ total, hayFiltros, hayOrdenes = null }) {
  if (total && hayFiltros) return 'sin-coincidencias';
  if (total) return null;
  return hayOrdenes === false ? 'sin-ordenes' : 'sin-unidades';
}
