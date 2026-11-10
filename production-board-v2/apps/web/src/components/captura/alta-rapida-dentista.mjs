const TITULOS = /^(?:(?:dra?|doctora?|odont[oó]loga?)\.?\s+)+/iu;

export function nombreComparableDentista(value) {
  return String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('es-MX').replace(TITULOS, '').replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ').trim();
}

function distanciaCorta(a, b, limite) {
  if (Math.abs(a.length - b.length) > limite) return limite + 1;
  let anterior = Array.from({length: b.length + 1}, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const actual = [i];
    for (let j = 1; j <= b.length; j++) actual[j] = Math.min(actual[j - 1] + 1, anterior[j] + 1, anterior[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (Math.min(...actual) > limite) return limite + 1;
    anterior = actual;
  }
  return anterior[b.length];
}

export function dentistaParecido(nombre, disponibles) {
  const nuevo = nombreComparableDentista(nombre);
  if (!nuevo) return null;
  return disponibles.find(d => {
    const previo = nombreComparableDentista(d.display_name);
    return previo === nuevo || (Math.min(previo.length, nuevo.length) >= 8 && distanciaCorta(previo, nuevo, 2) <= 2);
  }) ?? null;
}

// ARR-06: el aviso de duplicado ya no recibe la lista completa; se busca en el servidor por la palabra más larga del nombre.
export function palabraDeBusqueda(nombre) {
  return nombreComparableDentista(nombre).split(' ').filter(p => p.length >= 3).sort((a, b) => b.length - a.length)[0] ?? '';
}
