import {
  ScanLine,
  Inbox,
  PenTool,
  Factory,
  Sparkles,
  ShieldCheck,
  Truck,
} from 'lucide-react';
import {
  OrdenesIcon,
  ProduccionIcon,
  EquiposIcon,
  LogisticaIcon,
  InventariosIcon,
  FinanzasIcon,
  InteligenciaIcon,
  DentistasIcon,
  ConfiguracionIcon,
} from '@/components/icons/ModuleIcons';

// Estilo visual por código de estación (icono y colores). Las estaciones REALES (cuáles, orden, nombre y tipo) vienen
// del servidor (`GET /api/v1/produccion/estructura`) y se aplican con aplicarEstaciones(); una estación nueva sin
// estilo propio usa el genérico.
const ESTILO_ESTACION = [
  {
    id: 'escaneo',
    index: '01',
    label: 'Escaneo',
    icon: ScanLine,
    tile: 'border-sky-100 bg-sky-50 text-sky-600',
    bar: 'bg-sky-400',
  },
  {
    id: 'recepcion',
    index: '02',
    label: 'Recepción',
    icon: Inbox,
    tile: 'border-blue-100 bg-blue-50 text-blue-600',
    bar: 'bg-blue-500',
  },
  {
    id: 'diseno',
    index: '03',
    label: 'Diseño',
    icon: PenTool,
    tile: 'border-violet-100 bg-violet-50 text-violet-600',
    bar: 'bg-violet-400',
  },
  {
    id: 'produccion',
    index: '04',
    label: 'Producción',
    icon: Factory,
    tile: 'border-amber-100 bg-amber-50 text-amber-600',
    bar: 'bg-amber-400',
  },
  {
    id: 'acabado',
    index: '05',
    label: 'Acabado',
    icon: Sparkles,
    tile: 'border-teal-100 bg-teal-50 text-teal-600',
    bar: 'bg-teal-400',
  },
  {
    id: 'calidad',
    index: '06',
    label: 'Calidad',
    icon: ShieldCheck,
    tile: 'border-rose-100 bg-rose-50 text-rose-600',
    bar: 'bg-rose-400',
  },
  {
    id: 'entrega',
    index: '07',
    label: 'Entrega',
    icon: Truck,
    tile: 'border-emerald-100 bg-emerald-50 text-emerald-600',
    bar: 'bg-emerald-500',
  },
];
const ESTILO_POR_CODIGO = Object.fromEntries(ESTILO_ESTACION.map((s) => [s.id, s]));
const ESTILO_GENERICO = { icon: Factory, tile: 'border-slate-200 bg-slate-50 text-slate-600', bar: 'bg-slate-400' };

// Estaciones vigentes del tablero (enlace vivo: los importadores ven la lista aplicada). Antes de cargar del
// servidor conserva el orden de referencia del prototipo para no romper la primera pintura.
export let STATIONS = ESTILO_ESTACION.map((s) => ({ ...s, kind: s.id === 'calidad' ? 'calidad' : s.id === 'entrega' ? 'entrega' : 'operativa' }));

export function aplicarEstaciones(apiStations = []) {
  const visibles = apiStations.filter((s) => s.active && s.on_board).sort((a, b) => a.ordinal - b.ordinal || a.code.localeCompare(b.code));
  if (!visibles.length) return STATIONS;
  STATIONS = visibles.map((s, i) => {
    const estilo = ESTILO_POR_CODIGO[s.code] || ESTILO_GENERICO;
    return { id: s.code, uuid: s.id, index: String(i + 1).padStart(2, '0'), label: s.label, kind: s.kind, responsable: s.responsible || null,
      icon: estilo.icon, tile: estilo.tile, bar: estilo.bar };
  });
  return STATIONS;
}

export const PRIORITIES = {
  normal: {
    label: 'Normal',
    chip: 'border-slate-200 bg-slate-50 text-slate-700',
    dot: 'bg-slate-400',
  },
  alta: {
    label: 'Alta',
    chip: 'border-red-200 bg-red-50 text-red-700',
    dot: 'bg-red-500',
  },
  urgente: {
    label: 'Urgente',
    chip: 'border-rose-300 bg-rose-50 text-rose-700',
    dot: 'bg-rose-600',
  },
};

// Ordenadas de mayor a menor urgencia para clasificar tarjetas y filtros.
export const PRIORITY_ORDER = ['urgente', 'alta', 'normal'];

// Estados generales (administrativos) de una orden — independientes del
// tablero productivo por estaciones. Gobernados por Órdenes de trabajo.
export const ESTADOS_GENERALES = {
  'en-revision': {
    label: 'En revisión',
    chip: 'border-[#a8dcff] bg-[#f0faff] text-[#17426c]',
    dot: 'bg-[#62bdf5]',
    tab: 'text-[#17426c] hover:bg-[#e2f4ff]',
    tabActive: 'border-[#70bfff] bg-[#e2f4ff] text-[#17426c] ring-1 ring-[#a8dcff]',
  },
  aprobada: {
    label: 'Aprobada',
    chip: 'border-[#7bb5ff] bg-[#c3dbff] text-[#17488a]',
    dot: 'bg-[#3d8ff5]',
    tab: 'text-[#17488a] hover:bg-[#dceaff]',
    tabActive: 'border-[#7bb5ff] bg-[#c3dbff] text-[#17488a] ring-1 ring-[#a5caff]',
  },
  'en-proceso': {
    label: 'En proceso',
    chip: 'border-[#ffe17a] bg-[#fffbe0] text-[#786000]',
    dot: 'bg-[#f2c833]',
    tab: 'text-[#786000] hover:bg-[#fff8c9]',
    tabActive: 'border-[#ffe17a] bg-[#fffbe0] text-[#786000] ring-1 ring-[#ffe7a0]',
  },
  terminada: {
    label: 'Terminada',
    chip: 'border-[#9eeec0] bg-[#f2fff7] text-[#187044]',
    dot: 'bg-[#56d98e]',
    tab: 'text-[#187044] hover:bg-[#e2fbed]',
    tabActive: 'border-[#9eeec0] bg-[#f2fff7] text-[#187044] ring-1 ring-[#c1f5d4]',
  },
  entregada: {
    label: 'Entregada',
    chip: 'border-[#50dda0] bg-[#c1f5da] text-[#12663d]',
    dot: 'bg-[#2bcf83]',
    tab: 'text-[#12663d] hover:bg-[#dcfbea]',
    tabActive: 'border-[#50dda0] bg-[#c1f5da] text-[#12663d] ring-1 ring-[#8ceabc]',
  },
  // D2 (a) (David, 2026-10-04): Coordinación cancela una orden abandonada; queda como historia, igual que una entregada.
  cancelada: {
    label: 'Cancelada',
    chip: 'border-slate-300 bg-slate-100 text-slate-600',
    dot: 'bg-slate-400',
    tab: 'text-slate-600 hover:bg-slate-100',
    tabActive: 'border-slate-300 bg-slate-100 text-slate-700 ring-1 ring-slate-200',
  },
};

export const ESTADO_GENERAL_ORDER = ['en-revision', 'aprobada', 'en-proceso', 'terminada', 'entregada', 'cancelada'];

export const ESTADO_GENERAL_TABS = [
  { id: 'all', label: 'Todas' },
  { id: 'en-revision', label: 'En revisión' },
  { id: 'aprobada', label: 'Aprobada' },
  { id: 'en-proceso', label: 'En proceso' },
  { id: 'terminada', label: 'Terminada' },
  { id: 'entregada', label: 'Entregada' },
  { id: 'cancelada', label: 'Cancelada' },
  { id: 'historial', label: 'Historial' },
];

// Estado administrativo de cobranza — informativo, no conciliación contable.
export const ESTADOS_ADMIN = {
  pagado: { label: 'Pagado', chip: 'border-emerald-200 bg-emerald-50 text-emerald-700', dot: 'bg-emerald-500' },
  pendiente: { label: 'Por cobrar', chip: 'border-amber-200 bg-amber-50 text-amber-700', dot: 'bg-amber-500' },
  vencido: { label: 'Vencido', chip: 'border-red-200 bg-red-50 text-red-700', dot: 'bg-red-500' },
  'sin-cargo': { label: 'Sin cargo', chip: 'border-slate-200 bg-slate-50 text-slate-600', dot: 'bg-slate-400' },
};
// Sin permiso de economía: el estado de cobranza no se proyecta.
export const ESTADO_ADMIN_OCULTO = { label: '—', chip: 'border-slate-200 bg-slate-50 text-slate-400', dot: 'bg-slate-300' };

// Especialidades / tipos de trabajo — sistema de badges consistente en toda la app.
// Colores sutiles tipo SaaS premium, distintos entre sí para escaneo visual.
// Estos colores son EXCLUSIVOS de especialidad: no se reutilizan para prioridad
// ni para estado (esos tienen su propio sistema visual en PRIORITIES / ESTADOS_*).
// Fija → azul/slate · Removible → morado suave · Implantología → verde/teal · otro → gris neutro.
export const SPECIALTY_CHIP = {
  fija: 'border-blue-200 bg-blue-50 text-blue-700',
  removible: 'border-violet-200 bg-violet-50 text-violet-700',
  implantologia: 'border-teal-200 bg-teal-50 text-teal-700',
  otros: 'border-slate-200 bg-slate-50 text-slate-700',
};

export const specialtyChip = (id) => SPECIALTY_CHIP[id] || SPECIALTY_CHIP.otros;

export const CATEGORIES = {
  fija: { label: 'Fija', chip: SPECIALTY_CHIP.fija },
  removible: { label: 'Removible', chip: SPECIALTY_CHIP.removible },
  implantologia: { label: 'Implantología', chip: SPECIALTY_CHIP.implantologia },
  otros: { label: 'Otros', chip: SPECIALTY_CHIP.otros },
};

export const CATEGORY_TABS = [
  { id: 'all', label: 'Todos' },
  { id: 'fija', label: 'Fija' },
  { id: 'removible', label: 'Removible' },
  { id: 'implantologia', label: 'Implantología' },
];

export const SEDES = [
  { id: 'norte', label: 'Sede Norte' },
  { id: 'centro', label: 'Sede Centro' },
  { id: 'sur', label: 'Sede Sur' },
];

// `read`: permisos (alcance laboratorio) que permiten consultar el módulo; basta uno. Es presentación: cada consulta y
// comando se vuelve a autorizar en el servidor.
export const MODULES = [
  { id: 'ordenes', label: 'Órdenes de trabajo', icon: OrdenesIcon, read: ['ordenes.leer', 'ordenes.revisar', 'ordenes.gestionar'] },
  { id: 'produccion', label: 'Producción', icon: ProduccionIcon, read: ['produccion.leer', 'calidad.leer'] },
  { id: 'equipos', label: 'Equipos', icon: EquiposIcon, read: ['equipos.leer'] },
  { id: 'logistica', label: 'Logística', icon: LogisticaIcon, read: ['logistica.leer'] },
  // AUD-21 (David, 2026-10-06): quien tiene el permiso de costos sin inventario.leer («Pagos y costos») entra solo a la pestaña
  // Compras (InventariosPage la deja como única pestaña).
  { id: 'inventarios', label: 'Inventarios', icon: InventariosIcon, read: ['inventario.leer', 'inventario.costos'] },
  // DEC-5 (David, 2026-10-05): quien tiene «Pagos y costos» sin Finanzas entra a sus pestañas (Nómina productiva y valuación).
  { id: 'finanzas', label: 'Finanzas', icon: FinanzasIcon, read: ['finanzas.leer', 'nomina.leer', 'inventario.costos'] },
  { id: 'inteligencia-negocios', label: 'Inteligencia de Negocios', icon: InteligenciaIcon, read: ['inteligencia.leer'] },
  { id: 'dentistas', label: 'Dentistas', icon: DentistasIcon, read: ['dentistas.leer'] },
  // Configuración: sus permisos propios o el de configurar un área (*.configurar). Dentro, cada categoría se filtra por la
  // lectura que exige su contenido (components/configuracion/visibilidad.js, que repite esta lista).
  { id: 'configuracion', label: 'Configuración', icon: ConfiguracionIcon, read: ['configuracion.leer', 'configuracion.usuarios', 'auditoria.leer',
    'calidad.configurar', 'destajo.configurar', 'equipos.configurar', 'finanzas.configurar', 'inventario.configurar', 'logistica.configurar', 'produccion.configurar',
    'inteligencia.gestionar'] },
];

// Pantalla de inicio de la sesión: `module` y, si hace falta, la pestaña (`tab`). La barra conserva el orden de MODULES para
// todos y se abre el primer módulo visible. AUD-53 (David, 2026-10-07): quien solo tiene «Pagos y costos» abre en Finanzas ›
// Nómina productiva. Se decide con los permisos de la sesión, no con el nombre del rol: el primer módulo visible es Inventarios
// solo por el permiso de costos (sin inventario.leer, Inventarios le muestra solo Compras, AUD-21) y la sesión ve Nómina
// productiva (nomina.leer). Con un módulo antes de Inventarios (Órdenes, Producción, Equipos, Logística), con inventario.leer
// o sin nomina.leer, la entrada no cambia.
export function pantallaInicio(can) {
  const primero = MODULES.find((m) => can(...m.read));
  if (primero?.id === 'inventarios' && !can('inventario.leer') && can('nomina.leer')) return { module: 'finanzas', tab: 'nomina' };
  return { module: primero?.id ?? 'cuenta', tab: null };
}

// AUD-54 (David, 2026-10-07): un botón de otro módulo que lleva a una pestaña de Inventarios distinta de Compras (consumo por
// UP, existencias, lotes, valor, reorden, reservas, proveedores…) solo se muestra con «consultar inventario» (inventario.leer).
// Sin él, Inventarios muestra solo Compras (AUD-21) y el botón dejaba a la persona ahí sin explicación. Los botones hacia
// Compras siguen con sus propias condiciones.
export const mostrarEnlaceInventarios = (can, pestana) => pestana === 'compras' || can('inventario.leer');
