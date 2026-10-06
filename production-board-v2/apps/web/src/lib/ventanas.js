// Ventana preferida del laboratorio (logistica.despacho.ventana_preferida), solo sugerencia al crear un envío: la primera
// franja configurada de la mañana (inicio antes de las 12:00) para «Matutina», la primera de la tarde para «Vespertina» y
// ninguna para «Flexible». La ventana real va por envío y se puede cambiar. Función pura (tests/ventanas.test.mjs).
export const PREFERIDA = { am: 'Matutina', pm: 'Vespertina', flex: 'Flexible' };

export function franjaSugerida(preferida, ventanas) {
  const orden = [...(ventanas ?? [])].sort((a, b) => a.inicio.localeCompare(b.inicio));
  if (preferida === 'am') return orden.find((v) => v.inicio < '12:00') ?? null;
  if (preferida === 'pm') return orden.find((v) => v.inicio >= '12:00') ?? null;
  return null;
}
