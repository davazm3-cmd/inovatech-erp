// Estado vacío de la lista de Órdenes (H-113, etapa 6 de la auditoría del 2026-10-06; regla de AUD-19). Distingue tres casos que
// antes decían todos «Ninguna orden coincide con los filtros»:
//  · 'sin-ordenes': la lista del laboratorio está vacía (instalación nueva o nada en curso ni cerrado en la ventana del tablero):
//    recuadro de «datos que da el laboratorio» con lo que hace falta para empezar;
//  · 'sin-coincidencias': hay órdenes pero la búsqueda o los filtros no dejan ninguna: se ofrece limpiar los filtros;
//  · 'estado-vacio': sin filtros, el estado general elegido (p. ej. «Devuelta») no tiene órdenes: se ofrece ver todas.
// `total`: órdenes de la lista; `hayFiltros`: búsqueda o filtros activos; `pestana`: estado general elegido ('all' = todos).
export function estadoVacioOrdenes({ total, hayFiltros, pestana }) {
  if (!total) return 'sin-ordenes';
  if (hayFiltros || !pestana || pestana === 'all') return 'sin-coincidencias';
  return 'estado-vacio';
}
