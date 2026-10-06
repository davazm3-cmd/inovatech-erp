// Aritmética decimal EXACTA sobre texto para cantidades de inventario (hasta 10 enteros y 4
// decimales, como numeric(14,4) del servidor). Usa BigInt escalado a 4 decimales: nunca Number ni
// parseFloat. Solo sirve para mostrar totales y detectar errores evidentes de captura; los
// límites de inventario (E, C, L, cobertura) los decide el servidor.
const QUANTITY = /^(0|[1-9][0-9]{0,9})(\.[0-9]{1,4})?$/;
const DECIMAL = /^[0-9]+(\.[0-9]{1,4})?$/;

export const isQuantity = (text) => typeof text === 'string' && QUANTITY.test(text) && /[1-9]/.test(text);

export function scaled(text) {
  if (typeof text !== 'string' || !DECIMAL.test(text)) throw new Error(`Cantidad no decimal: ${text}`);
  const [whole, fraction = ''] = text.split('.');
  return BigInt(whole + fraction.padEnd(4, '0'));
}

export function toText(value) {
  const digits = value.toString().padStart(5, '0');
  return `${digits.slice(0, -4)}.${digits.slice(-4)}`;
}

export const sumText = (texts) => toText(texts.reduce((total, text) => total + scaled(text), 0n));
export const exceeds = (left, right) => scaled(left) > scaled(right);
