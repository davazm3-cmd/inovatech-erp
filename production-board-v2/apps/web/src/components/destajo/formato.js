// Presentación de importes y cantidades que el servidor entrega como TEXTO decimal (calculados en numeric de
// PostgreSQL). Aquí no se calcula nada de negocio: solo se redondea para mostrar (medio hacia arriba) sin pasar por
// flotantes, se agrupan miles y se traducen códigos a etiquetas.
import { TONE_BADGE, TONE_DOT, ESTADO_CORTE as ESTADO_CORTE_PROTOTIPO } from '@/data/nomina';

const partes = (texto) => {
  const s = String(texto ?? '0').trim();
  const negativo = s.startsWith('-');
  const [entero = '0', decimal = ''] = s.replace(/^[-+]/, '').split('.');
  return { negativo, entero: entero || '0', decimal };
};
const conMiles = (digitos) => digitos.replace(/\B(?=(\d{3})+(?!\d))/g, ',');

// '1234.5678' → '$1,234.57'; '-18.1100' → '-$18.11'. null/'' → '—'.
export function dinero(texto, decimales = 2) {
  if (texto === null || texto === undefined || texto === '') return '—';
  const { negativo, entero, decimal } = partes(texto);
  const escala = 10n ** BigInt(decimales);
  let valor = BigInt(entero) * escala + BigInt((decimal + '0'.repeat(decimales)).slice(0, decimales) || '0');
  if (Number((decimal + '0'.repeat(decimales + 1))[decimales]) >= 5) valor += 1n;
  const e = valor / escala;
  const d = (valor % escala).toString().padStart(decimales, '0');
  return `${negativo && valor !== 0n ? '-' : ''}$${conMiles(e.toString())}${decimales ? `.${d}` : ''}`;
}
// Signo del importe sin convertirlo a número: -1, 0 o 1.
export function signo(texto) {
  const { negativo, entero, decimal } = partes(texto);
  if (/^0*$/.test(entero) && /^0*$/.test(decimal)) return 0;
  return negativo ? -1 : 1;
}
// '2.5000' → '2.5'; '30.0000' → '30'.
export function cantidad(texto) {
  if (texto === null || texto === undefined || texto === '') return '—';
  const { negativo, entero, decimal } = partes(texto);
  const d = decimal.replace(/0+$/, '');
  return `${negativo ? '-' : ''}${conMiles(String(BigInt(entero)))}${d ? `.${d}` : ''}`;
}
// Valor para precargar un campo editable: sin miles ni ceros sobrantes; vacío si no hay dato. '1234.5000' → '1234.5'.
export function editable(texto) {
  if (texto === null || texto === undefined || texto === '') return '';
  const { negativo, entero, decimal } = partes(texto);
  const d = decimal.replace(/0+$/, '');
  return `${negativo ? '-' : ''}${BigInt(entero)}${d ? `.${d}` : ''}`;
}
export const porcentaje = (texto) => (texto === null || texto === undefined ? '—' : `${cantidad(texto)}%`);
// Cambio de completitud en el diálogo de participación: devuelve lo que cambia del formulario. Cambiar la completitud vacía las
// unidades: al pasar a parcial, las hechas se capturan y no se heredan de la cantidad del trabajo (H-08); al salir de parcial,
// las unidades parciales no pasan a la completa, que sin unidades se paga por la cantidad vigente del trabajo (R20), y se avisa
// si había unidades capturadas.
export function cambioDeCompletitud(form, completitud) {
  if (completitud === form.completitud) return {};
  return { completitud, unidades: '', avisoUnidades: form.completitud === 'parcial' && form.unidades !== '' };
}
// Suma exacta de porcentajes de texto (hasta 4 decimales) para validar en la interfaz; el servidor revalida.
export function sumaPorcentajes(lista) {
  const total = lista.reduce((a, t) => {
    const { entero, decimal } = partes(t || '0');
    return a + BigInt(entero) * 10000n + BigInt((decimal + '0000').slice(0, 4) || '0');
  }, 0n);
  return { excede: total > 1000000n, texto: cantidad(`${total / 10000n}.${(total % 10000n).toString().padStart(4, '0')}`) };
}

export function fechaHora(iso, zona = 'America/Mexico_City') {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('es-MX', { timeZone: zona, day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(d);
}
export function fecha(texto) {
  if (!texto) return '—';
  const [y, m, d] = String(texto).slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

export const toneBadge = (t) => TONE_BADGE[t] || TONE_BADGE.slate;
export const toneDot = (t) => TONE_DOT[t] || TONE_DOT.slate;

export const RESULTADO_LABEL = {
  pagable: { label: 'Pagable', tone: 'emerald' },
  excluida: { label: 'No pagable', tone: 'amber' },
  incidencia: { label: 'Incidencia', tone: 'red' },
};
export const MOTIVO_LABEL = {
  ANULADA: 'Participación anulada',
  VISITA_SIN_DESTAJO: 'La visita nace de un adelanto o de una corrección de ubicación: no genera destajo',
  SIN_EVIDENCIA: 'Sin la evidencia que exige la regla vigente',
  PARCIAL_NO_PAGABLE: 'Trabajo parcial: la regla vigente no lo paga',
  PARCIAL_SIN_UNIDADES: 'Trabajo parcial sin unidades registradas: se paga cuando se registren las unidades hechas',
  CONFIGURACION_PENDIENTE: 'Sin configuración de destajo vigente a la fecha del trabajo',
  SIN_TARIFA: 'Sin tarifa vigente para la estación y la línea',
  SIN_MULTIPLICADOR: 'Sin multiplicador para la complejidad',
};
export const ESTADO_PERIODO = {
  abierto: { label: 'Abierto', tone: 'amber' },
  en_revision: { label: 'En revisión', tone: 'blue' },
  aprobado: { label: 'Aprobado', tone: 'sky' },
  pagado: { label: 'Pagado', tone: 'emerald' },
  cancelado: { label: 'Cancelado', tone: 'slate' },
};
// Estados del corte por empleado: los del prototipo más «sin pago» (total ≤ 0 en un periodo aprobado o pagado).
export const ESTADO_CORTE = { ...ESTADO_CORTE_PROTOTIPO, 'sin-pago': { label: 'Sin pago (total ≤ 0)', tone: 'slate' }, cancelado: { label: 'Periodo cancelado', tone: 'slate' } };
export const COMPLEJIDAD_LABEL = { simple: 'Simple', media: 'Media', alta: 'Alta' };
export const MARCA_LABEL = {
  bono_calidad: 'Bono de calidad',
  penalizacion_retrabajo: 'Retrabajo imputable',
  penalizacion_nc: 'No conformidad imputable',
};
export const ORIGEN_VERSION = { tablero: 'Tablero (al completar la estación)', registro: 'Registro posterior', correccion: 'Corrección', evidencia: 'Cambio de evidencia' };
export const METODO_PAGO = { transferencia: 'Transferencia', efectivo: 'Efectivo' };
