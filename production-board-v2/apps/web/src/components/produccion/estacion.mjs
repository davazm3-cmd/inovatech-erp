// Lógica pura de la pantalla de la tablet de estación (sin React), para probarla aparte.
import { leerCodigoEscaneo } from '../../../../../shared/produccion-codigo.mjs';

// Lecturas que se muestran: la duplicada (< 1 s) se ignora.
export const lecturasVisibles = (scans = []) => scans.filter((s) => s.result !== 'duplicada').slice(0, 5);

// Buena: verde; rechazo: rojo.
export const esBuena = (result) => ['inicio', 'salida', 'gafete'].includes(result);

// Tono: corto para inicio y gafete, doble para la salida, de error para el rechazo; la duplicada no suena.
export function tonoDe(result) {
  if (result === 'salida') return 'doble';
  if (result === 'inicio' || result === 'gafete') return 'corto';
  if (result === 'rechazo') return 'error';
  return null;
}

// Texto principal de una lectura.
export function textoLectura({ result, reason, unit_code: unidad, technician }) {
  if (result === 'inicio') return `Inicio · ${unidad}`;
  if (result === 'salida') return `Salida · ${unidad}`;
  if (result === 'gafete') return `Gafete · ${technician ?? ''}`.trim();
  if (result === 'rechazo') return unidad ? `${unidad} · ${reason}` : reason;
  return 'Lectura repetida';
}

// La hora llega como texto de PostgreSQL («2026-10-21 10:00:00.123+00»); se lleva a ISO antes de leerla.
export function horaLectura(at) {
  if (!at) return '';
  const iso = String(at).replace(' ', 'T').replace(/([+-]\d{2})$/, '$1:00');
  const fecha = new Date(iso);
  return Number.isNaN(fecha.getTime()) ? '' : fecha.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

// Captura manual: código corto de la UP («123-4») o gafete («GAF-…», que pide PIN). Devuelve qué se va a registrar o
// el motivo para no enviarlo.
export function revisarManual(texto, pin) {
  const leido = leerCodigoEscaneo(texto, { manual: true });
  if (leido.tipo === 'unidad') return { ok: true, tipo: 'unidad', resumen: `Registrar la UP ${String(texto).trim()} en esta estación.` };
  if (leido.tipo === 'gafete') {
    if (!/^[0-9]{4,8}$/.test(String(pin ?? ''))) return { ok: false, motivo: 'Escribe el PIN del gafete (4 a 8 dígitos).' };
    return { ok: true, tipo: 'gafete', resumen: `Identificarse con el gafete ${leido.codigoEmpleado}.` };
  }
  if (leido.motivo === 'digito') return { ok: false, motivo: 'El dígito verificador no coincide.' };
  if (leido.motivo === 'sin_digito') return { ok: false, motivo: 'Escribe el código corto impreso en la etiqueta (número, guion y dígito).' };
  return { ok: false, motivo: 'Código no reconocido.' };
}

export const esGafeteManual = (texto) => leerCodigoEscaneo(texto, { manual: true }).tipo === 'gafete';
