// B1 (David, 2026-12-05): texto de una fecha de calendario (AAAA-MM-DD) para lo que se arma fuera de apps/web
// (servidor y shared/), con el mismo formato que apps/web/src/lib/fechas.js: «24 oct 2026»; con `anioActual`, sin el
// año cuando coincide («24 oct»). tests/fechas-b1.test.mjs comprueba que ambos coinciden.
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
// Acepta también el Date que entrega node-pg para una columna date (medianoche local del proceso): se toma ese mismo día.
// Sin esto saldría «Sat Dec 05 2026 …» en inglés. NO sirve para un instante (timestamptz): su día depende de la zona; un
// instante se convierte en SQL con `AT TIME ZONE` y la zona del laboratorio antes de pasarlo aquí.
export function fechaDiaTexto(valor, { anioActual } = {}) {
  if (valor instanceof Date) {
    if (Number.isNaN(valor.getTime())) return '';
    valor = `${valor.getFullYear()}-${String(valor.getMonth() + 1).padStart(2, '0')}-${String(valor.getDate()).padStart(2, '0')}`;
  }
  const [a, m, d] = String(valor).slice(0, 10).split('-').map(Number);
  if (!a || !m || !d) return String(valor ?? '');
  return `${d} ${MESES[m - 1]}${anioActual != null && String(a) === String(anioActual) ? '' : ` ${a}`}`;
}
// Mismo texto que fechaDiaTexto (sin `anioActual`), armado en SQL para razones que salen de una consulta
// («vencido el 1 ene 2020»). `col` es una columna o expresión de tipo date, nunca un dato del usuario.
export const fechaDiaTextoSql = (col) => `(extract(day FROM (${col})::date)::int||' '||(ARRAY['${MESES.join("','")}'])[extract(month FROM (${col})::date)::int]||' '||extract(year FROM (${col})::date)::int)`;
