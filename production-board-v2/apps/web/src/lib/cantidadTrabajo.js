// Cantidad de un trabajo (AUD-01, David, 2026-10-06): mayor que cero, como máximo dos decimales (el tope técnico del formato) y
// hasta 8 enteros. Es la misma regla que aplica la API (apps/api/src/contracts.js, validarCantidadTrabajo) y la prueba
// tests/cantidad-trabajo.test.mjs exige que coincidan. Aquí solo se avisa antes de enviar: el servidor decide (422).
export const CANTIDAD_TRABAJO_ENTEROS = 8;
export const CANTIDAD_TRABAJO_DECIMALES = 2;
// Para el atributo `pattern` de un <input> (el navegador lo ancla al valor completo).
export const CANTIDAD_TRABAJO_PATRON = `(0|[1-9][0-9]{0,${CANTIDAD_TRABAJO_ENTEROS - 1}})([.][0-9]{1,${CANTIDAD_TRABAJO_DECIMALES}})?`;
export const CANTIDAD_TRABAJO_AYUDA = 'Número mayor que cero, con hasta dos decimales (por ejemplo 1, 2.5 o 0.25).';
// Rechazo del servidor (422 CANTIDAD_INVALIDA) cuando la respuesta no trae el detalle (el acuse de la captura solo lleva el código).
export const CANTIDAD_TRABAJO_RECHAZO = 'El laboratorio rechazó la cantidad de un trabajo: debe ser mayor que cero, con hasta dos decimales y hasta 8 enteros.';

// Motivo del rechazo o null si la cantidad es válida.
export function errorCantidadTrabajo(valor) {
  if (typeof valor !== 'string' || !/^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/.test(valor)) return 'debe ser un número sin signo ni exponente';
  if (!/[1-9]/.test(valor)) return 'debe ser mayor que cero';
  const [enteros, decimales = ''] = valor.split('.');
  if (decimales.length > CANTIDAD_TRABAJO_DECIMALES) return `admite como máximo ${CANTIDAD_TRABAJO_DECIMALES} decimales`;
  if (enteros.length > CANTIDAD_TRABAJO_ENTEROS) return `admite como máximo ${CANTIDAD_TRABAJO_ENTEROS} enteros (hasta 99999999.99)`;
  return null;
}
