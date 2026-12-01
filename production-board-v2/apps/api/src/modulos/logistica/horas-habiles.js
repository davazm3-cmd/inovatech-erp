// LOG-07 (laboratorio, 2026-11-19) y DV-1201-07 (David, 2026-12-01): el aviso de resguardo mide horas sin contar sábados ni domingos
// del calendario vigente del laboratorio (el de Captura: días laborables, no laborables y abiertos extraordinarios). Función pura: sin base de datos ni reloj propio, para probar el umbral exacto.
// Las horas se cuentan sobre el reloj de pared de la zona del laboratorio (un día de 24 h, sin ajustes de horario de verano).
export const UMBRAL_RESGUARDO_HORAS = 48;
const DIA_MS = 86_400_000;

const formato = new Map();
function pared(instante, zona) {
  if (!formato.has(zona)) {
    formato.set(zona, new Intl.DateTimeFormat('en-CA', {timeZone: zona, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit'}));
  }
  const d = new Date(instante);
  if (Number.isNaN(d.getTime())) throw new RangeError('instante inválido');
  const p = Object.fromEntries(formato.get(zona).formatToParts(d).map(x => [x.type, Number(x.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) + (d.getTime() % 1000 + 1000) % 1000;
}

/** ¿Es hábil la fecha civil `YYYY-MM-DD`? Mismo criterio que Captura (shared/captura-fechas.mjs): abierto extraordinario, o laborable y no cerrado. */
export function diaHabil(fecha, calendario) {
  if (calendario.dias_abiertos_extraordinarios.some(i => i.fecha === fecha)) return true;
  if (calendario.dias_no_laborables.some(i => i.fecha === fecha)) return false;
  return calendario.dias_laborables.includes(new Date(`${fecha}T00:00:00.000Z`).getUTCDay() || 7);
}

/** Horas entre `desde` y `hasta` en la zona `zona`, solo en los días hábiles del `calendario` vigente del laboratorio (el mismo de Captura:
 *  `leerCalendarioPlazos`). 0 si `hasta` no es posterior. */
export function horasHabiles(desde, hasta, zona, calendario) {
  if (!calendario) throw new RangeError('calendario requerido');
  const fin = pared(hasta, zona);
  let cursor = pared(desde, zona), total = 0;
  while (cursor < fin) {
    const inicioDia = Math.floor(cursor / DIA_MS) * DIA_MS;
    const siguiente = Math.min(inicioDia + DIA_MS, fin);
    if (diaHabil(new Date(inicioDia).toISOString().slice(0, 10), calendario)) total += siguiente - cursor;
    cursor = siguiente;
  }
  return total / 3_600_000;
}

/** Verdadero cuando el resguardo lleva MÁS de `umbral` horas hábiles (exactamente 48 no avisa). Sin calendario vigente el aviso queda en
 *  espera (false), como los demás plazos que dependen del calendario. */
export const resguardoVencido = (desde, hasta, zona, calendario, umbral = UMBRAL_RESGUARDO_HORAS) =>
  calendario ? horasHabiles(desde, hasta, zona, calendario) > umbral : false;
