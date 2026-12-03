import {
  ScanLine,
  Inbox,
  Pause,
  PenTool,
  Factory,
  Sparkles,
  ShieldCheck,
  Truck,
} from 'lucide-react';
import { etiquetaConDevuelta } from './estadoOrden';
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
    tile: 'border-sky-100 bg-sky-50 text-sky-700',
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
    tile: 'border-amber-100 bg-amber-50 text-amber-700',
    bar: 'bg-amber-400',
  },
  {
    id: 'acabado',
    index: '05',
    label: 'Acabado',
    icon: Sparkles,
    tile: 'border-teal-100 bg-teal-50 text-teal-700',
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
    tile: 'border-emerald-100 bg-emerald-50 text-emerald-700',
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
};

// Ordenadas de mayor a menor para clasificar tarjetas y filtros.
export const PRIORITY_ORDER = ['alta', 'normal'];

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

export const etiquetaEstadoGeneral = (o) => etiquetaConDevuelta(o, ESTADOS_GENERALES[o?.estadoGeneral]?.label);

export const ESTADO_GENERAL_ORDER = ['en-revision', 'aprobada', 'en-proceso', 'terminada', 'entregada', 'cancelada'];

export const ESTADO_GENERAL_TABS = [
  { id: 'all', label: 'Todas' },
  // Borradores propios (R-163): no son estado general del tablero; los lista /captura/borradores (BorradoresLista).
  { id: 'borradores', label: 'Borradores' },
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
  // AUD-87 (David, 2026-10-08): orden cancelada antes de producción con saldo sin decidir (sin «se cobra»). Ámbar, no rojo: no es
  // vencida ni entra en el filtro ni en el contador de vencidas; tiene su propio filtro. Tras «se cobra» vuelve a su estado normal.
  // AUD-99 (David, 2026-10-08): para distinguirlo de «Por cobrar» (que no cambia), ámbar con borde punteado de 2 px y un icono de
  // pausa delante (`icono`, en lugar del punto), igual en la lista, las tarjetas, el filtro y el detalle (ChipCobranza).
  'por-decidir': { label: 'Por decidir', chip: 'border-2 border-dotted border-amber-500 bg-amber-100 text-amber-800', dot: 'bg-amber-600', saldo: 'text-amber-700', icono: Pause },
  'sin-cargo': { label: 'Sin cargo', chip: 'border-slate-200 bg-slate-50 text-slate-600', dot: 'bg-slate-400' },
};
// Sin permiso de economía: el estado de cobranza no se proyecta.
export const ESTADO_ADMIN_OCULTO = { label: '—', chip: 'border-slate-200 bg-slate-50 text-slate-600', dot: 'bg-slate-300' };

// Especialidades / tipos de trabajo — sistema de badges consistente en toda la app.
// Colores sutiles tipo SaaS premium, distintos entre sí para escaneo visual.
// Estos colores son EXCLUSIVOS de especialidad: no se reutilizan para prioridad
// ni para estado (esos tienen su propio sistema visual en PRIORITIES / ESTADOS_*).
// Fija → azul/slate · Removible → morado suave · Implantología → verde/teal · Barras → ámbar · otro → gris neutro.
export const SPECIALTY_CHIP = {
  fija: 'border-blue-200 bg-blue-50 text-blue-700',
  removible: 'border-violet-200 bg-violet-50 text-violet-700',
  implantologia: 'border-teal-200 bg-teal-50 text-teal-700',
  barras: 'border-amber-200 bg-amber-50 text-amber-700',
  otros: 'border-slate-200 bg-slate-50 text-slate-700',
};

export const specialtyChip = (id) => SPECIALTY_CHIP[id] || SPECIALTY_CHIP.otros;

export const CATEGORIES = {
  fija: { label: 'Fija', chip: SPECIALTY_CHIP.fija },
  removible: { label: 'Removible', chip: SPECIALTY_CHIP.removible },
  implantologia: { label: 'Implantología', chip: SPECIALTY_CHIP.implantologia },
  barras: { label: 'Barras', chip: SPECIALTY_CHIP.barras },
  otros: { label: 'Otros', chip: SPECIALTY_CHIP.otros },
};

export const CATEGORY_TABS = [
  { id: 'all', label: 'Todos' },
  { id: 'fija', label: 'Fija' },
  { id: 'removible', label: 'Removible' },
  { id: 'implantologia', label: 'Implantología' },
  { id: 'barras', label: 'Barras' },
];

export const SEDES = [
  { id: 'norte', label: 'Sede Norte' },
  { id: 'centro', label: 'Sede Centro' },
  { id: 'sur', label: 'Sede Sur' },
];

// `read`: permisos (alcance laboratorio) que permiten consultar el módulo; basta uno. Es presentación: cada consulta y
// comando se vuelve a autorizar en el servidor.
// Orden de la barra de módulos (David, 2026-12-03): Órdenes, Producción, Logística, Inventarios, Equipos, Finanzas,
// Inteligencia de Negocios, Dentistas y Configuración.
export const MODULES = [
  { id: 'ordenes', label: 'Órdenes de trabajo', icon: OrdenesIcon, read: ['ordenes.leer', 'ordenes.revisar', 'ordenes.gestionar'] },
  { id: 'produccion', label: 'Producción', icon: ProduccionIcon, read: ['produccion.leer', 'calidad.leer'] },
  { id: 'logistica', label: 'Logística', icon: LogisticaIcon, read: ['logistica.leer', 'logistica.mensajero'] },
  // AUD-21 (David, 2026-10-06): quien tiene el permiso de costos sin inventario.leer («Pagos y costos») entra solo a la pestaña
  // Compras (InventariosPage la deja como única pestaña). AUD-76 (David, 2026-10-08), coherente con AUD-65: igual quien abre Compras
  // por comprar o por aprobar compras (los permisos de esa pestaña en PERMISO_PESTANA). Hoy no afecta a ningún rol de fábrica.
  { id: 'inventarios', label: 'Inventarios', icon: InventariosIcon, read: ['inventario.leer', 'inventario.costos', 'inventario.comprar', 'inventario.aprobar_compras'] },
  { id: 'equipos', label: 'Equipos', icon: EquiposIcon, read: ['equipos.leer'] },
  // DEC-5 (David, 2026-10-05): quien tiene «Pagos y costos» sin Finanzas entra a sus pestañas (Nómina productiva y valuación).
  { id: 'finanzas', label: 'Finanzas', icon: FinanzasIcon, read: ['finanzas.leer', 'nomina.leer'] },
  { id: 'inteligencia-negocios', label: 'Inteligencia de Negocios', icon: InteligenciaIcon, read: ['inteligencia.leer'] },
  { id: 'dentistas', label: 'Dentistas', icon: DentistasIcon, read: ['dentistas.leer'] },
  // Configuración: sus permisos propios o el de configurar un área (*.configurar). Dentro, cada categoría se filtra por la
  // lectura que exige su contenido (components/configuracion/visibilidad.js, que repite esta lista).
  { id: 'configuracion', label: 'Configuración', icon: ConfiguracionIcon, read: ['configuracion.leer', 'configuracion.usuarios', 'auditoria.leer',
    'calidad.configurar', 'destajo.configurar', 'equipos.configurar', 'finanzas.configurar', 'inventario.configurar', 'logistica.configurar', 'produccion.configurar',
    'inteligencia.gestionar'] },
];

// Módulo visible para la sesión: basta uno de sus permisos de lectura (`read`). `can` es el de la sesión (useSession).
export function canSeeModule(modulo, can) {
  const m = MODULES.find((x) => x.id === modulo);
  return Boolean(m && can(...m.read));
}

// Reglas de las pestañas (AUD-65, David, 2026-10-07): cada página filtra su barra con pestanaVisible() y todo botón o enlace
// que lleva a otra pestaña o a otro módulo se muestra solo si puedeAbrir() lo permite. Una sola regla por pestaña, sin copias en
// cada botón: nadie cae en una pantalla distinta de la que pidió. Un módulo sin reglas aquí (Órdenes, Equipos, Inteligencia,
// Dentistas) abre todas sus pestañas a quien lo ve.
//  - BASE_PESTANAS: lectura que exige toda pestaña del módulo, salvo las de `salvo`.
//  - PERMISO_PESTANA: permisos (basta uno) que la pestaña exige además de la base.
// AUD-76 (David, 2026-10-08): quien puede abrir una pestaña de `salvo` ve el módulo con solo esas pestañas, así que los permisos de
// esas pestañas están también en MODULES.read (tests/navegacion-aud76.test.mjs lo comprueba).
const BASE_PESTANAS = {
  // AUD-21: sin inventario.leer (p. ej. «Pagos y costos», que entra por el permiso de costos) Inventarios muestra solo Compras.
  // AUD-76: también a quien solo compra o solo aprueba compras.
  // SPEC-FINANZAS D-F5: `valor` (Valor del inventario, que salió de Finanzas) la sigue viendo quien solo tiene «Pagos y costos».
  inventarios: { permisos: ['inventario.leer'], salvo: ['compras', 'valor'] },
  // DEC-5 (David, 2026-10-05): quien tiene «Pagos y costos» sin Finanzas ve Nómina productiva; la valuación pasó a Inventarios ›
  // Valor (SPEC-FINANZAS D-F5).
  finanzas: { permisos: ['finanzas.leer'], salvo: ['nomina'] },
  // LOG-03 (David, 2026-11-30 y 2026-12-01): el rol «Mensajero» (logistica.mensajero) abre el módulo, pero sin barra de pestañas:
  // LogisticaPage le muestra directamente «Mi ruta»; todas las pestañas exigen logistica.leer.
  logistica: { permisos: ['logistica.leer'], salvo: [] },
};
const PERMISO_PESTANA = {
  inventarios: {
    valor: ['inventario.costos'], // AUD-03: Almacén no ve costos de compra.
    recepcion: ['inventario.recibir', 'inventario.leer'],
    'carga-inicial': ['inventario.ajustar', 'inventario.leer'],
    compras: ['inventario.comprar', 'inventario.costos', 'inventario.aprobar_compras'],
    equipos: ['equipos.leer'],
  },
  // Activos y reposición lee Equipos y exige además finanzas.leer (la base).
  finanzas: { nomina: ['nomina.leer'], activos: ['equipos.leer'] },
  // DEC-5: Destajo, para quien lo lee o lo registra (Coordinación lo registra sin ver montos).
  produccion: { destajo: ['destajo.leer', 'destajo.registrar'] },
  // Caja: quien custodia el efectivo o lo recibe en Finanzas (el mismo criterio del servidor, CAJA_LEER de Logística).
  logistica: { caja: ['logistica.caja', 'finanzas.leer'] },
};

export function pestanaVisible(modulo, pestana, can) {
  const base = BASE_PESTANAS[modulo];
  if (base && !base.salvo.includes(pestana) && !can(...base.permisos)) return false;
  const exige = PERMISO_PESTANA[modulo]?.[pestana];
  return !exige || can(...exige);
}

// ¿La sesión puede abrir el módulo y, si se indica, esa pestaña? Las categorías de Configuración dependen de las listas del
// servidor (components/configuracion/visibilidad.js): aquí solo se responde por el módulo y por «Mi cuenta», y ninguna otra
// categoría se da por abrible.
export function puedeAbrir(modulo, pestana, can) {
  if (!canSeeModule(modulo, can)) return false;
  if (!pestana) return true;
  if (modulo === 'configuracion') return pestana === 'mi-cuenta';
  return pestanaVisible(modulo, pestana, can);
}

// Pantalla de inicio de la sesión: `module` y, si hace falta, la pestaña (`tab`). La barra conserva el orden de MODULES para
// todos y se abre el primer módulo visible. AUD-53 (David, 2026-10-07): quien solo tiene «Pagos y costos» abre en Finanzas ›
// Nómina productiva. Se decide con los permisos de la sesión, no con el nombre del rol: el primer módulo visible es Inventarios
// solo por un permiso de Compras (costos, comprar o aprobar compras; sin inventario.leer, Inventarios le muestra solo Compras,
// AUD-21 y AUD-76) y la sesión ve Nómina productiva (nomina.leer). Con un módulo antes de Inventarios (Órdenes, Producción,
// Logística), con inventario.leer o sin nomina.leer, la entrada no cambia.
export function pantallaInicio(can) {
  const primero = MODULES.find((m) => canSeeModule(m.id, can));
  if (primero?.id === 'inventarios' && !can('inventario.leer') && can('nomina.leer')) return { module: 'finanzas', tab: 'nomina' };
  return { module: primero?.id ?? 'cuenta', tab: null };
}

// Botón de volver de cada módulo (AUD-66, David, 2026-10-07): quien ve Órdenes vuelve a Órdenes («← Órdenes»), como siempre.
// Quien no la ve vuelve a su pantalla de inicio («← Inicio»: la de AUD-53 o el primer módulo de su barra) y, si ya está en ella,
// el botón no aparece. Una pantalla de inicio con pestaña (Finanzas › Nómina productiva) es esa pestaña: desde otra pestaña del
// mismo módulo el botón lleva a ella. Devuelve `{ etiqueta, destino: { module, tab } }` o null.
export function botonVolver(modulo, pestana, can) {
  if (canSeeModule('ordenes', can)) return modulo === 'ordenes' ? null : { etiqueta: 'Órdenes', destino: { module: 'ordenes', tab: null } };
  const inicio = pantallaInicio(can);
  if (modulo === inicio.module && (!inicio.tab || pestana === inicio.tab)) return null;
  return { etiqueta: 'Inicio', destino: inicio };
}
