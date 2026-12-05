// Interruptor único de sedes (David, 2026-12-03; respuesta INV-26: el laboratorio trabaja en un solo local).
// Con false se OCULTA todo lo relativo a sedes en la interfaz y los informes; no se borra código, tablas, endpoints ni datos.
// Para volver a mostrarlas si un día abren otra sede: poner true aquí y en el interruptor gemelo (web: apps/web/src/lib/sedes.js, API: apps/api/src/dominio/sedes.js).
export const SEDES_ACTIVAS = false;
