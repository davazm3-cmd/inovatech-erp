// LOG-07 (laboratorio, 2026-11-19), DV-1201-07 y DV-1201-10 (David, 2026-12-01): el aviso de resguardo cuenta solo las horas dentro del
// horario de trabajo, en los días hábiles del calendario vigente del laboratorio (el de Captura: días laborables, no laborables y abiertos
// extraordinarios, más su horario de inicio y fin). Función pura: sin base de datos ni reloj propio, para probar el umbral exacto.
// Las horas se cuentan sobre el reloj de pared de la zona del laboratorio (sin ajustes de horario de verano).
// 48 horas es el valor de fábrica del umbral (ámbito `logistica.resguardo`, que el laboratorio ajusta en Configuración). Única fuente del 48:
// `ajustes-fabrica.js` la importa para la instalación y la semilla, y `lecturas.js` la usa de respaldo si el ajuste no existe.
import {horarioDeCalendario} from '../../../../../shared/captura-fechas.mjs';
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

const aMs = hhmm => { const [h, m] = hhmm.split(':').map(Number); return (h * 60 + m) * 60_000; };

/** Horas entre `desde` y `hasta` en la zona `zona`, contando solo el horario de trabajo (`horario_inicio` a `horario_fin` del calendario)
 *  de los días hábiles del `calendario` vigente del laboratorio. 0 si `hasta` no es posterior. Sin horario en el calendario no hay medida. */
export function horasHabiles(desde, hasta, zona, calendario) {
  if (!calendario) throw new RangeError('calendario requerido');
  const horario = horarioDeCalendario(calendario);
  if (!horario) throw new RangeError('horario requerido');
  const ini = aMs(horario.inicio), fin = aMs(horario.fin);
  const limite = pared(hasta, zona), origen = pared(desde, zona);
  let total = 0;
  for (let dia = Math.floor(origen / DIA_MS) * DIA_MS; dia < limite; dia += DIA_MS) {
    if (!diaHabil(new Date(dia).toISOString().slice(0, 10), calendario)) continue;
    const a = Math.max(origen, dia + ini), b = Math.min(limite, dia + fin);
    if (b > a) total += b - a;
  }
  return total / 3_600_000;
}

/** El aviso solo corre con un calendario vigente que traiga su horario; si no, está apagado. */
export const avisoResguardoActivo = calendario => Boolean(calendario && horarioDeCalendario(calendario));

/** Verdadero cuando el resguardo lleva MÁS de `umbral` horas hábiles (exactamente el umbral no avisa). Sin calendario vigente o sin su
 *  horario el aviso queda en espera (false), como los demás plazos que dependen del calendario. */
export const resguardoVencido = (desde, hasta, zona, calendario, umbral = UMBRAL_RESGUARDO_HORAS) =>
  avisoResguardoActivo(calendario) ? horasHabiles(desde, hasta, zona, calendario) > umbral : false;
