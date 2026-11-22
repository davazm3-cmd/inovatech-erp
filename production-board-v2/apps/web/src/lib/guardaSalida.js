// Guarda de salida del módulo visible. Un módulo con algo que perder (hoy, los borradores de Configuración) registra aquí
// su forma de confirmar la salida; la barra superior pasa por ella antes de cambiar de módulo. Sin guarda, se sale directo.
// Una sola a la vez: solo hay un módulo montado.
let guarda = null;

export function registrarGuardaSalida(fn) {
  guarda = fn;
  return () => { if (guarda === fn) guarda = null; };
}

export function salirConGuarda(accion) {
  if (guarda) guarda(accion);
  else accion();
}
