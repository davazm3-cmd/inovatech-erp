// Guarda de salida de la regla única de cambios sin guardar (David, 2026-11-22; ver lib/recargaSegura.js). Toda salida de una
// pantalla con marca propia (cambio de módulo en irA, cambio de categoría en Configuración, cerrar el editor de rutas) pasa por
// salirConGuarda: sin marcas sale directo; con marcas abre el diálogo genérico (components/layout/ConfirmarSalida.jsx).
// Captura queda fuera (ver FUERA_DE_LA_REGLA): conserva su propio flujo.
import { useSyncExternalStore } from 'react';
import { descartarCambios, hayCambiosSinGuardar, olvidarTextoEscrito } from '@/lib/recargaSegura';

let pendiente = null; // { accion }
let saliendo = false;
const oyentes = new Set();
const emitir = () => { for (const f of oyentes) f(); };
const suscribir = (f) => { oyentes.add(f); return () => oyentes.delete(f); };

export function salirConGuarda(accion) {
  // Durante «Descartar y salir» la acción puede volver a pasar por aquí (p. ej. un atajo que también cambia de pestaña): ya se
  // preguntó una vez y no se vuelve a preguntar.
  if (saliendo || !hayCambiosSinGuardar()) { accion(); return; }
  pendiente = { accion };
  emitir();
}
export function useSalidaPendiente() { return useSyncExternalStore(suscribir, () => pendiente, () => null); }
export function confirmarSalida() {
  const p = pendiente;
  pendiente = null;
  emitir();
  descartarCambios();
  olvidarTextoEscrito();
  saliendo = true;
  try { p?.accion(); } finally { saliendo = false; }
}
export function cancelarSalida() { pendiente = null; emitir(); }
