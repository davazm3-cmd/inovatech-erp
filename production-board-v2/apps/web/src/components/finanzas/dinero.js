// Importes en la interfaz de Finanzas. El servidor calcula todo en numeric y envía texto; aquí solo se presentan y,
// para la vista previa de una aplicación, se suman en CENTAVOS enteros (nunca en flotante: 1000.10 + 0.20 = 1000.30).
// El servidor vuelve a validar cada importe: esta aritmética es solo de presentación.

// Importe positivo con hasta 2 decimales (mismo formato que acepta el API).
export const MONTO_RE = /^(0|[1-9][0-9]{0,11})(\.[0-9]{1,2})?$/;
export const esMonto = (texto) => MONTO_RE.test(String(texto ?? '').trim()) && /[1-9]/.test(String(texto));

// Texto decimal ("1234.5", "-0.20") → centavos enteros (Number seguro hasta 9·10^15). null si no es un número.
export function aCentavos(texto) {
  const t = String(texto ?? '').trim();
  const m = /^(-)?([0-9]+)(?:\.([0-9]{1,2})[0-9]*)?$/.exec(t);
  if (!m) return null;
  const cent = Number(m[2]) * 100 + Number((m[3] ?? '').padEnd(2, '0'));
  return m[1] ? -cent : cent;
}
export function deCentavos(cent) {
  const neg = cent < 0;
  const abs = Math.abs(Math.trunc(cent));
  return `${neg ? '-' : ''}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}
export const sumaCentavos = (lista) => lista.reduce((a, x) => a + (aCentavos(x) ?? 0), 0);

// Propuesta FIFO: reparte `monto` entre los cargos en el orden recibido del servidor (vencimiento más antiguo primero).
export function distribuirFifo(montoTexto, cargos) {
  let resto = aCentavos(montoTexto) ?? 0;
  const out = {};
  for (const c of cargos) {
    if (resto <= 0) break;
    const saldo = aCentavos(c.balance) ?? 0;
    const apl = Math.min(saldo, resto);
    if (apl > 0) { out[c.id] = deCentavos(apl); resto -= apl; }
  }
  return out;
}
