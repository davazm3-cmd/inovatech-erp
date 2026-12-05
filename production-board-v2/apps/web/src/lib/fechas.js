// B1 (auditoría de UX, David, 2026-12-05): un solo formato de fecha para todo el ERP, en 24 h y en la zona del
// laboratorio (la informa la sesión: `laboratory_timezone`).
//   fecha      «12 nov 2026»
//   fechaHora  «12 nov 2026, 18:33»
//   hora       «18:33»
//   en tablas (`{ tabla: true }`) se omite el año si es el año en curso: «12 nov», «12 nov, 18:33».
// Una fecha de calendario («2026-11-12», sin hora) se muestra tal cual, sin pasar por la zona: no es un instante.
// Un dato faltante es «—». Los meses van fijos para no depender de la versión de ICU del navegador («sep»/«sept»).

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const ZONA_DE_FABRICA = 'America/Mexico_City';
const SOLO_FECHA = /^(\d{4})-(\d{2})-(\d{2})$/;

let zona = ZONA_DE_FABRICA;

// La llama la sesión al cargarse (`aplicarSesion`). Una zona inválida se ignora.
export function fijarZonaLaboratorio(tz) {
  if (typeof tz !== 'string' || !tz) return;
  try {
    new Intl.DateTimeFormat('es-MX', { timeZone: tz });
    zona = tz;
  } catch {
    /* zona desconocida: se conserva la anterior */
  }
}

export const zonaLaboratorio = () => zona;

const partesCache = new Map();
function formateador(tz) {
  if (!partesCache.has(tz)) {
    partesCache.set(tz, new Intl.DateTimeFormat('en-US', {
      timeZone: tz, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23',
    }));
  }
  return partesCache.get(tz);
}

// Partes numéricas de un valor: instante (Date, número o ISO con hora) en la zona del laboratorio, o fecha de calendario.
function partes(valor) {
  if (valor === null || valor === undefined || valor === '') return null;
  if (typeof valor === 'string') {
    const m = SOLO_FECHA.exec(valor);
    if (m) return { anio: Number(m[1]), mes: Number(m[2]), dia: Number(m[3]), hora: null, minuto: null };
  }
  const d = valor instanceof Date ? valor : new Date(valor);
  if (Number.isNaN(d.getTime())) return null;
  const p = Object.fromEntries(formateador(zona).formatToParts(d).map((x) => [x.type, x.value]));
  return { anio: Number(p.year), mes: Number(p.month), dia: Number(p.day), hora: Number(p.hour) % 24, minuto: Number(p.minute) };
}

const dos = (n) => String(n).padStart(2, '0');
const anioActual = (ahora) => partes(ahora ?? new Date()).anio;

function textoFecha(p, { tabla = false, ahora } = {}) {
  const base = `${p.dia} ${MESES[p.mes - 1]}`;
  return tabla && p.anio === anioActual(ahora) ? base : `${base} ${p.anio}`;
}

export function fecha(valor, opciones) {
  const p = partes(valor);
  return p ? textoFecha(p, opciones) : '—';
}

export function fechaHora(valor, opciones) {
  const p = partes(valor);
  if (!p) return '—';
  if (p.hora === null) return textoFecha(p, opciones);
  return `${textoFecha(p, opciones)}, ${dos(p.hora)}:${dos(p.minuto)}`;
}

export function hora(valor) {
  const p = partes(valor);
  return p && p.hora !== null ? `${dos(p.hora)}:${dos(p.minuto)}` : '—';
}

// «Hoy» del laboratorio como fecha de calendario (AAAA-MM-DD): no usar `toISOString().slice(0, 10)`, que da el día UTC.
export function hoyLaboratorio(ahora = new Date()) {
  const p = partes(ahora);
  return `${p.anio}-${dos(p.mes)}-${dos(p.dia)}`;
}
