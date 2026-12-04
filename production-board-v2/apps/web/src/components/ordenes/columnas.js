// AUD-125 (David, 2026-10-08): columnas de la tabla de Órdenes en laptops. Debajo de 1440 px siempre se ven Folio, Trabajo,
// Clínica, Estado, Fecha compromiso e Ingreso, y Cobranza para quien ve la economía (DEC-5); las demás se ocultan y el botón «Columnas»
// las muestra. La elección se recuerda por persona (en su navegador). A 1440 px o más se ven todas, como antes.
// El corte es solo CSS (`min-[1440px]:`): sin escuchar el tamaño de la ventana ni volver a dibujar.

// Orden de la tabla. `economia`: solo con permiso de ver montos (DEC-5); sin él la columna no existe.
export const COLUMNAS_ORDENES = [
  { id: 'folio', label: 'Orden' },
  { id: 'paciente', label: 'Paciente' },
  { id: 'trabajo', label: 'Trabajo' },
  { id: 'up', label: 'UP' },
  { id: 'dentista', label: 'Dentista' },
  { id: 'clinica', label: 'Clínica' },
  { id: 'tipo', label: 'Tipo' },
  { id: 'estado', label: 'Estado general' },
  { id: 'compromiso', label: 'Fecha compromiso' },
  { id: 'cobranza', label: 'Cobranza', economia: true },
  { id: 'materiales', label: 'Materiales' },
  { id: 'monto', label: 'Monto', economia: true },
  { id: 'saldo', label: 'Saldo', economia: true },
  { id: 'ingreso', label: 'Ingreso' },
];

// Siempre visibles debajo de 1440 px (Cobranza, solo si existe: con economía).
export const COLUMNAS_FIJAS = ['folio', 'trabajo', 'clinica', 'estado', 'compromiso', 'ingreso', 'cobranza'];

// Columnas de la tabla para esta sesión y las que el botón «Columnas» puede mostrar u ocultar.
export const columnasDe = (economia) => COLUMNAS_ORDENES.filter((c) => economia || !c.economia);
export const columnasOpcionales = (economia) => columnasDe(economia).filter((c) => !COLUMNAS_FIJAS.includes(c.id));

// Clase de una celda: fija o elegida, siempre; si no, oculta hasta 1440 px.
export const claseColumna = (id, elegidas = []) => (COLUMNAS_FIJAS.includes(id) || elegidas.includes(id) ? '' : 'hidden min-[1440px]:table-cell');

// Preferencia por persona en su navegador. Sin almacenamiento (ventana privada, bloqueo) se usa la de fábrica: ninguna opcional.
const clave = (usuario) => `inovvatech.ordenes.columnas.${usuario || 'anonimo'}`;
const VALIDAS = new Set(COLUMNAS_ORDENES.filter((c) => !COLUMNAS_FIJAS.includes(c.id)).map((c) => c.id));
export function leerColumnas(usuario) {
  try {
    const valor = JSON.parse(window.localStorage.getItem(clave(usuario)) || '[]');
    return Array.isArray(valor) ? valor.filter((id) => VALIDAS.has(id)) : [];
  } catch { return []; }
}
export function guardarColumnas(usuario, elegidas) {
  try { window.localStorage.setItem(clave(usuario), JSON.stringify(elegidas.filter((id) => VALIDAS.has(id)))); } catch { /* sin almacenamiento */ }
}
