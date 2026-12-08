// ARR-06 · lógica pura del selector con búsqueda en el servidor (sin React, para poder probarla).
export const RETARDO_BUSQUEDA_MS = 250;
export const LIMITE_BUSQUEDA = 20;

// Texto de consulta listo para enviar: sin espacios sobrantes; vacío = primera página sin filtro.
export const consultaLimpia = (texto) => String(texto ?? '').replace(/\s+/g, ' ').trim();

// Retardo corto: solo la última llamada dentro de la ventana se ejecuta.
export function conRetardo(fn, ms = RETARDO_BUSQUEDA_MS, {setTimer = setTimeout, clearTimer = clearTimeout} = {}) {
  let id = null;
  const llamar = (...args) => { if (id !== null) clearTimer(id); id = setTimer(() => { id = null; fn(...args); }, ms); };
  llamar.cancelar = () => { if (id !== null) { clearTimer(id); id = null; } };
  return llamar;
}

// Un elemento ya elegido siempre se muestra, aunque no esté en la página de resultados (va primero, sin duplicarse).
export function opcionesConSeleccion(resultados, seleccionados = [], idDe = (x) => x.id) {
  const vistos = new Set(), salida = [];
  for (const item of [...seleccionados, ...resultados]) {
    if (!item || vistos.has(idDe(item))) continue;
    vistos.add(idDe(item)); salida.push(item);
  }
  return salida;
}

// Descarta respuestas viejas: solo la última consulta lanzada puede pintar resultados.
export function guardaDeSecuencia() {
  let actual = 0;
  return {nueva: () => ++actual, vigente: (n) => n === actual};
}

// Valor de selección múltiple tras marcar o desmarcar un id.
export const alternarId = (ids, id) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);

// David, 2026-12-08: la lista de doctores va en orden alfabético por el nombre sin título (Dr., Dra., Lic., C.D., Mtro.…), sin importar acentos ni
// mayúsculas; empata por cliente. La API ordena parecido (captura-ordenes.js, ORDER BY sin título ni acentos) solo para elegir la primera página; la lista
// se REORDENA aquí al recibirla, porque el servidor pliega «ñ» como «n» y el colador español la separa (va después de «n»).
const TITULO_PROFESIONAL = /^\s*(?:(?:dra?|lic|c\.?\s?d|mtra?|mtro|esp|od|ing)\.?(?=\s)\s*)+/i;
export const sinTituloProfesional = (nombre) => String(nombre ?? '').replace(TITULO_PROFESIONAL, '').trim();
const ES = new Intl.Collator('es', {sensitivity: 'base'});
export function compararDentistas(a, b) {
  return ES.compare(sinTituloProfesional(a.nombre), sinTituloProfesional(b.nombre))
    || ES.compare(String(a.cliente ?? ''), String(b.cliente ?? ''))
    || ES.compare(String(a.nombre ?? ''), String(b.nombre ?? ''));
}
