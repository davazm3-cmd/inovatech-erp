// B1 (David, 2026-12-05): texto de una fecha de calendario (AAAA-MM-DD) para lo que se arma fuera de apps/web
// (servidor y shared/), con el mismo formato que apps/web/src/lib/fechas.js: «24 oct 2026»; con `anioActual`, sin el
// año cuando coincide («24 oct»). tests/fechas-b1.test.mjs comprueba que ambos coinciden.
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
export function fechaDiaTexto(valor, { anioActual } = {}) {
  const [a, m, d] = String(valor).slice(0, 10).split('-').map(Number);
  if (!a || !m || !d) return String(valor ?? '');
  return `${d} ${MESES[m - 1]}${anioActual != null && String(a) === String(anioActual) ? '' : ` ${a}`}`;
}
