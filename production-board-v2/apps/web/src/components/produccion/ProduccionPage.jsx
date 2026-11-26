import { useEffect, useMemo, useState } from 'react';
import {toast} from 'sonner';
import { Helmet } from 'react-helmet';
import {
  ClipboardCheck,
  XCircle,
  Wrench,
  PackageSearch,
  History as HistoryIcon,
  ArrowLeft,
  RefreshCw,
  FolderOpen,
  Route as RouteIcon,
  KanbanSquare,
  Users,
  Gauge,
  Activity,
  Timer,
  LineChart,
  RotateCcw,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { estadoVacioTablero } from '@/lib/estadosVacios';
import { cn } from '@/lib/utils';
import FilterBar from '@/components/kanban/FilterBar';
import FlowBoard from '@/components/flow/FlowBoard';
import DesplazamientoTablero from '@/components/flow/DesplazamientoTablero';
import UnitTimelineSheet from '@/components/flow/UnitTimelineSheet';
import ReturnStationDialog from '@/components/flow/ReturnStationDialog';
import { AdelantarDialog, EntregaDialog } from '@/components/flow/DialogosFlujo';
import {modeloPresentacion} from '@/lib/operacion';
import {useApiQuery} from '@/lib/useApi';
import {useConsultaLista} from '@/lib/useConsultaLista';
import {api, describeError} from '@/lib/api';
import Paginacion from './Paginacion';
import {LoadingState, ErrorState} from './StateViews';
import { SLA_META, buildFlowModel } from '@/lib/flow';
import { FLOW_COSTS } from '@/data/flow';
import { useSession } from '@/lib/session';
import { pestanaVisible } from '@/lib/orderConfig';
import { salirConGuarda } from '@/lib/guardaSalida';
import Inspeccion from './Inspeccion';
import NoConformidades from './NoConformidades';
import Retrabajos from './Retrabajos';
import Trazabilidad from './Trazabilidad';
import Historial from './Historial';
import OrdenDetalle from './OrdenDetalle';
import RutasProduccion from './RutasProduccion';
import ProduccionDestajo from './ProduccionDestajo';
import Capacidad from './Capacidad';
import Bottlenecks from './Bottlenecks';
import SlaEngine from './SlaEngine';
import FlowAnalytics from './FlowAnalytics';
import EventosFlujo from './EventosFlujo';
import ConsumoAlCompletar, { materialesPorConsumir } from './ConsumoAlCompletar';
import TabsScroller from './TabsScroller';

// Torre de Control Operacional: primero el núcleo de flujo (Tablero,
// Capacidad, Restricciones, Riesgo de Entrega, Analítica); después calidad
// operacional (Inspección, No conformidades, Retrabajos, Trazabilidad) y al
// final administración (Destajo, Rutas, Historial, Detalle de orden).
const TABS = [
  { id: 'tablero', label: 'Tablero de Flujo', icon: KanbanSquare },
  { id: 'capacidad', label: 'Capacidad', icon: Gauge },
  { id: 'restricciones', label: 'Restricciones', icon: Activity },
  { id: 'riesgo-sla', label: 'Riesgo de Entrega', icon: Timer },
  { id: 'analitica', label: 'Analítica de Flujo', icon: LineChart },
  { id: 'inspeccion', label: 'Inspección', icon: ClipboardCheck },
  { id: 'no-conformidades', label: 'No conformidades', icon: XCircle },
  { id: 'retrabajos', label: 'Retrabajos', icon: Wrench },
  { id: 'trazabilidad', label: 'Trazabilidad', icon: PackageSearch },
  { id: 'destajo', label: 'Destajo', icon: Users },
  { id: 'rutas', label: 'Rutas de producción', icon: RouteIcon },
  { id: 'historial', label: 'Historial', icon: HistoryIcon },
  { id: 'orden', label: 'Detalle de orden', icon: FolderOpen },
];

const ProduccionPage = ({
  volver,
  quickNav,
  orders = [],
  flowModel: globalModel,
  onCompleteUnit,
  onMoveUnit,
  onReturnUnit,
  onStartUnit,
  onDeliverUnits,
  onReload: reloadGlobal,
  onReloadExacto,
  headerCompact = false,
  onHeaderCompact,
  onOpenInventarios,
  orderFilter,
  onClearOrderFilter,
  mostrarEntregadas = false,
  hayOrdenes = null,
  onOpenOrdenes,
}) => {
  const { can } = useSession();
  // Permisos reales de la sesión (presentación); el servidor vuelve a autorizar cada comando.
  const canInspect = can('calidad.inspeccionar');
  const canOperate = can('produccion.operar');
  const canSeeCosts = FLOW_COSTS.disponible;
  // Destajo solo para quien puede leerlo (el servidor responde 403 a los demás): la pestaña no se ofrece ni se consulta.
  // DEC-5 (David, 2026-10-05): quien registra el destajo (Coordinación) entra a Destajo sin ver montos; los ve «Pagos y costos».
  // La regla vive en lib/orderConfig.js (pestanaVisible, AUD-65), la misma que consultan los botones que llevan a una pestaña.
  const verDestajo = pestanaVisible('produccion', 'destajo', can);
  const tabsVisibles = useMemo(() => TABS.filter((t) => pestanaVisible('produccion', t.id, can)), [can]);
  const [tab, setTab] = useState('tablero');
  const [summaryKey, setSummaryKey] = useState(null); // navegación rápida desde el resumen
  const [timelineUnit, setTimelineUnit] = useState(null); // UP abierta en la línea de tiempo
  const [returnUnit, setReturnUnit] = useState(null); // UP a regresar de estación
  const [adelanto, setAdelanto] = useState(null); // { unit, node }
  const [entrega, setEntrega] = useState(null); // { orderId, orderCode, listas, pendientes }
  const [focusInspeccion, setFocusInspeccion] = useState(null);
  const [consumo, setConsumo] = useState(null); // { unit, materiales } al completar una estación con material previsto
  const [kbSla, setKbSla] = useState('all'); // filtro de estado de compromiso del tablero
  // Compactar la zona fija al hacer scroll en cualquier contenido de la pestaña.
  const handleScrollCapture = (e) => {
    const top = e.target?.scrollTop ?? 0;
    if (top > 80 && !headerCompact) onHeaderCompact?.(true);
    else if (top < 16 && headerCompact) onHeaderCompact?.(false);
  };

  // Completar estación: NO consume material. Si la receta prevé material pendiente para el nodo actual, primero se ofrece
  // registrar el consumo con confirmación humana (como el prototipo); sin material previsto se completa directamente.
  const completarUnidad = async (u) => {
    const materiales = canOperate ? await materialesPorConsumir(u) : null;
    if (materiales) setConsumo({ unit: u, materiales });
    else trasComando(await onCompleteUnit(u));
  };

  // Filtros del tablero (vida propia dentro de Producción).
  const [kbSearch, setKbSearch] = useState('');
  const [kbPriority, setKbPriority] = useState('all');
  const [kbCategory, setKbCategory] = useState('all');
  const [kbDoctor, setKbDoctor] = useState('all');
  const [kbClinica, setKbClinica] = useState('all');
  const [kbOnlyUrgent, setKbOnlyUrgent] = useState(false);
  const [kbOnlyToday, setKbOnlyToday] = useState(false);
  const opciones = useApiQuery(can('ordenes.leer') ? '/tablero/ordenes/opciones' : null);
  const doctores = (opciones.data?.dentists ?? []).map(d => ({id:d.id,label:d.name}));
  const clinicas = [{id:'all',label:'Todas las clínicas'}, {id:'independiente',label:'Clientes independientes'},
    ...(opciones.data?.customers ?? []).filter(c => c.kind === 'clinic').map(c => ({id:c.id,label:c.name}))];

  // Retrabajos (lista real) para la pestaña y su resumen.


  // Navegación rápida desde el sidebar contextual global.
  // El resumen de hoy ya no vive dentro del contenido principal.
  useEffect(() => {
    if (!quickNav || quickNav.module !== 'produccion' || !quickNav.key) return;
    const key = quickNav.key;
    // H-45: una pestaña pedida por la dirección (Recargar, Atrás, un enlace) se abre tal cual, sin el filtro de la navegación
    // rápida del panel lateral; así se restauran las 13 pestañas (Detalle de orden abre la primera orden activa, como al entrar).
    if (quickNav.desdeDireccion && TABS.some((t) => t.id === key)) {
      setSummaryKey(null);
      setTab(key === 'destajo' && !verDestajo ? 'tablero' : key);
      return;
    }
    const tabMap = {
      nc: 'no-conformidades', retrabajos: 'retrabajos', tablero: 'tablero', destajo: 'destajo',
      capacidad: 'capacidad', restricciones: 'restricciones', 'riesgo-sla': 'riesgo-sla', analitica: 'analitica',
      bloqueados: 'inspeccion', trazabilidad: 'trazabilidad', rutas: 'rutas',
    };
    setSummaryKey(key);
    const destino = tabMap[key] || 'inspeccion';
    setTab(destino === 'destajo' && !verDestajo ? 'tablero' : destino);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quickNav?.nonce]);

  // Filtro cruzado desde Dentistas (dentista o clínica, por UUID).
  useEffect(() => {
    if (!orderFilter) return;
    if (orderFilter.doctorId) setKbDoctor(orderFilter.doctorId);
    if (orderFilter.clinicaId) setKbClinica(orderFilter.clinicaId);
    if (orderFilter.doctorId || orderFilter.clinicaId) {
      setTab('tablero');
      setKbSearch('');
    }
  }, [orderFilter]);

  // Filtro derivado para la vista de Inspección según la métrica activa.
  const inspeccionListFilter = (() => {
    if (!summaryKey) return 'pendiente';
    const map = { hoy: 'hoy', pendiente: 'pendiente', completada: 'pendiente', alta: 'alta', bloqueados: 'bloqueados', liberadas: 'liberadas', logistica: 'logistica' };
    return map[summaryKey] || 'pendiente';
  })();

  // Contadores de pestañas: todos derivados de la UP (model.calidad).
  const counts = useMemo(() => ({
    tablero: globalModel ? globalModel.kpis.find((k) => k.id === 'wip')?.value : 0,
    restricciones: globalModel ? globalModel.stations.filter((s) => s.constraintScore >= 50).length : 0,
    'riesgo-sla': globalModel ? globalModel.sla.counts?.atRisk ?? globalModel.sla.atRisk.length : 0,
    inspeccion: globalModel?.calidad.pendientesInspeccion ?? 0,
    'no-conformidades': globalModel?.calidad.ncAbiertas ?? 0,
    retrabajos: globalModel?.calidad.retrabajosActivos ?? 0,
  }), [globalModel]);

  const vista = tab === 'riesgo-sla' ? 'riesgo' : tab === 'inspeccion' ? 'inspeccion' : tab === 'restricciones' ? 'restricciones' : 'tablero';
  const pagina = useConsultaLista(['tablero','riesgo-sla','inspeccion','restricciones'].includes(tab) ? '/produccion/tablero' : null,
    {q: kbSearch, categoria: kbCategory, prioridad: kbPriority, dentista: kbDoctor === 'all' ? undefined : kbDoctor,
      clinica: kbClinica === 'all' ? undefined : kbClinica, sla: kbSla, solo_prioritarias: kbOnlyUrgent, solo_hoy: kbOnlyToday,
      entregadas: mostrarEntregadas, orden: orderFilter?.orderId || undefined, vista, inspeccion: inspeccionListFilter});
  const flowModel = useMemo(() => {
    const base = pagina.data?.model ? modeloPresentacion(pagina.data.model) : globalModel ?? buildFlowModel(null);
    const units = pagina.data?.items ?? [];
    const risk = units.filter(u => !u.pendiente && !u.delivered && u.sla !== 'ok');
    const ordersAtRisk = Object.values(risk.reduce((a,u) => {
      (a[u.orderId] ||= {orderCode: u.orderCode, orderId: u.orderId, paciente: u.paciente, dentista: u.dentista,
        dueTs: u.dueTs, worstBuffer: u.bufferH, units: []}).units.push(u); return a;
    }, {}));
    return {...base, units, stations: base.stations.map(s => ({...s, units: units.filter(u => !u.delivered && u.station === s.id)})),
      sla: {...base.sla, atRisk: risk, ordersAtRisk, live: units.filter(u => !u.pendiente && !u.delivered)}};
  }, [globalModel, pagina.data]);
  const onReload = () => {pagina.refresh(); reloadGlobal?.();};
  // LIS-30 (David, 2026-11-26): la respuesta de un comando de UP trae su estación, estado y revisión; la tarjeta se mueve con
  // ellos en la página que se ve mientras llega la lectura exacta del autor (que la reemplaza). Iniciar deja la UP empezada en
  // su estación; avanzar, adelantar o regresar la dejan en otra sin empezar.
  const trasComando = (r, {iniciada = false} = {}) => {
    if (r?.unit_id) pagina.parchar(u => u.uuid === r.unit_id, {station: r.station, status: r.status, revision: r.revision, started: iniciada});
    pagina.refresh();
    return r;
  };
  // «Actualizar» pide la lectura exacta (como en Órdenes); tras un comando basta la foto compartida (onReload).
  const actualizarExacto = () => {pagina.refresh(); (onReloadExacto ?? reloadGlobal)?.();};
  const boardUnits = flowModel.units;
  const hayFiltrosTablero = Boolean(kbSearch.trim()) || kbPriority !== 'all' || kbCategory !== 'all' || kbDoctor !== 'all' || kbClinica !== 'all'
    || kbSla !== 'all' || kbOnlyUrgent || kbOnlyToday;
  // H-113: el total de la página ya viene filtrado; con filtros, «hay UP en el tablero» se mide con el contador global
  // de la pestaña (el mismo número que muestra), no con lo que quedó tras filtrar.
  const unidadesTablero = {length: hayFiltrosTablero ? (counts.tablero ?? 0) : (pagina.data?.total ?? 0)};
  const vacioTablero = estadoVacioTablero({ total: unidadesTablero.length, hayFiltros: hayFiltrosTablero, hayOrdenes });
  const limpiarFiltrosTablero = () => {
    setKbSearch(''); setKbPriority('all'); setKbCategory('all'); setKbDoctor('all'); setKbClinica('all'); setKbSla('all');
    setKbOnlyUrgent(false); setKbOnlyToday(false); onClearOrderFilter?.();
  };

  const clearKbAdvanced = () => {
    setKbDoctor('all');
    setKbClinica('all');
    setKbSla('all');
    setKbOnlyUrgent(false);
    setKbOnlyToday(false);
    onClearOrderFilter?.();
  };

  // Entregar: todas las UP listas de la orden (el diálogo permite elegir).
  const abrirEntrega = async (unit) => {
    let hermanas;
    try {hermanas = (await api(`/produccion/ordenes/${unit.orderId}/unidades`)).items.filter(u => !u.pendiente);}
    catch (error) {toast.error(describeError(error)); return;}
    setEntrega({
      orderId: unit.orderId, orderCode: unit.orderCode,
      listas: hermanas.filter((u) => u.status === 'lista'),
      pendientes: hermanas.filter((u) => u.status === 'en_flujo').length,
    });
  };
  const abrirInspeccion = (unit) => {
    setFocusInspeccion(unit.id);
    setSummaryKey(null);
    setTab('inspeccion');
  };

  const openStationAnalysis = () => {
    setTab('restricciones');
    setSummaryKey(null);
  };

  // AUD-66: «← Órdenes», o «← Inicio» para quien no ve Órdenes; no aparece en su pantalla de inicio.
  const regreso = volver?.(tab);

  const slaFilters = [
    { id: 'all', label: 'Todo estado' },
    { id: 'ok', label: SLA_META.ok.label },
    { id: 'en-riesgo', label: SLA_META['en-riesgo'].label },
    { id: 'incumplido', label: SLA_META.incumplido.label },
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Helmet>
        <title>Producción · Torre de Control · LABDEN 2.0</title>
        <meta
          name="description"
          content="Torre de Control Operacional: Tablero de Flujo de Unidades de Producción, restricción activa (Teoría de Restricciones), capacidad, riesgo de entrega y analítica de flujo; con calidad integrada: inspección, no conformidades, retrabajos, trazabilidad e historial."
        />
      </Helmet>

      {/* Navegación operacional: pestañas desplazables + perfil. Sin encabezado
          duplicado: el nombre del módulo ya está en la navegación superior. */}
      <TabsScroller
        tabs={tabsVisibles}
        value={tab}
        // Cambiar de pestaña cierra el editor de rutas: pasa por la guarda de la regla única (lib/guardaSalida.js).
        onChange={(id) => salirConGuarda(() => { setTab(id); setSummaryKey(null); })}
        counts={counts}
        compact={headerCompact}
        left={regreso && (
          <Button variant="ghost" size="sm" className="h-8 gap-1 px-2 text-muted-foreground" onClick={regreso.ir} data-testid="modulo-volver"
            title={regreso.etiqueta === 'Órdenes' ? 'Volver a Órdenes de trabajo' : 'Volver a tu pantalla de inicio'} aria-label={regreso.etiqueta}>
            <ArrowLeft className="h-4 w-4" /> <span className="hidden sm:inline">{regreso.etiqueta}</span>
          </Button>
        )}
        right={(
          <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground" onClick={actualizarExacto} title="Volver a leer del servidor">
            <RefreshCw className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Actualizar</span>
          </Button>
        )}
      />

      {/* La Restricción Activa vive una sola vez, en la barra ejecutiva superior
          (con acceso a "Ver análisis"); aquí no se repite. */}

      {/* Contenido — el resumen de hoy vive en el sidebar global, no aquí */}
      <div className="flex min-h-0 flex-1 flex-col" onScrollCapture={handleScrollCapture}>
          {tab === 'tablero' && (
            <>
              {/* Filtros + estado de compromiso en UNA línea; en modo compacto
                  (scroll) se ocultan para dar el espacio al tablero. */}
              {!headerCompact && (
                <FilterBar
                  dense
                  search={kbSearch}
                  onSearchChange={setKbSearch}
                  priority={kbPriority}
                  onPriorityChange={setKbPriority}
                  category={kbCategory}
                  onCategoryChange={setKbCategory}
                  doctor={kbDoctor}
                  onDoctorChange={setKbDoctor}
                  doctors={doctores}
                  clinica={kbClinica}
                  onClinicaChange={setKbClinica}
                  clinicas={clinicas}
                  onlyUrgent={kbOnlyUrgent}
                  onOnlyUrgentChange={setKbOnlyUrgent}
                  onlyToday={kbOnlyToday}
                  onOnlyTodayChange={setKbOnlyToday}
                  onClearAdvanced={clearKbAdvanced}
                >
                  <div className="flex items-center rounded-lg border bg-card p-0.5" role="group" aria-label="Filtrar por estado de compromiso">
                    {slaFilters.map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setKbSla(f.id)}
                        className={cn(
                          'rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors',
                          kbSla === f.id ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                        )}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                  <p className="text-[11px] text-muted-foreground" title="Trabajo en Proceso = UP en cola, asignadas, en proceso, inspección, retrabajo o bloqueadas. El tablero también muestra trabajos por incorporar (Creada) y UP completadas (listas para entrega).">
                    <span className="font-semibold text-foreground">{boardUnits.length}</span> UP en tablero ·
                    <span className="ml-1 font-semibold text-foreground">{flowModel?.kpis.find((k) => k.id === 'wip')?.value}</span> en Trabajo en Proceso
                  </p>
                </FilterBar>
              )}
              {boardUnits.length === 0 ? (
                // H-113 (restos de la etapa 6): el vacío dice por qué: filtros sin resultado, laboratorio sin órdenes o sin UP.
                <div className="flex min-h-0 flex-1 items-center justify-center px-6 pb-10" data-testid={`tablero-vacio-${vacioTablero}`}>
                  <div className="max-w-md text-center">
                    {vacioTablero === 'sin-coincidencias' ? (
                      <>
                        <p className="text-sm font-semibold">Ninguna Unidad de Producción coincide con los filtros</p>
                        <p className="mt-1 text-xs text-muted-foreground">Hay {unidadesTablero.length} UP en el tablero; ajusta la búsqueda o limpia los filtros.</p>
                        <Button variant="outline" size="sm" className="mt-4 gap-1.5" onClick={limpiarFiltrosTablero}><RotateCcw className="h-3.5 w-3.5" /> Limpiar filtros</Button>
                      </>
                    ) : vacioTablero === 'sin-ordenes' ? (
                      <>
                        <p className="text-sm font-semibold">Todavía no hay órdenes</p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          Las Unidades de Producción aparecen aquí cuando una orden se aprueba y se incorpora a Producción.
                        </p>
                        {onOpenOrdenes && <Button variant="outline" size="sm" className="mt-4" onClick={onOpenOrdenes}>Ir a Órdenes de trabajo</Button>}
                      </>
                    ) : (
                      <>
                        <p className="text-sm font-semibold">Sin Unidades de Producción en el Tablero de Flujo</p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          Ninguna orden está aprobada e incorporada a Producción en este momento{mostrarEntregadas ? '' : ' (las UP entregadas no se muestran)'}.
                        </p>
                        {onOpenOrdenes && <Button variant="outline" size="sm" className="mt-4" onClick={onOpenOrdenes}>Ir a Órdenes de trabajo</Button>}
                      </>
                    )}
                  </div>
                </div>
              ) : (
                <DesplazamientoTablero>
                  <FlowBoard
                    units={boardUnits}
                    stations={flowModel.stations}
                    constraintId={flowModel.constraint?.id}
                    onComplete={completarUnidad}
                    onMove={(unit, node) => setAdelanto({ unit, node })}
                    onReturn={setReturnUnit}
                    onOpenTimeline={setTimelineUnit}
                    onOpenStation={openStationAnalysis}
                    onStart={async u => trasComando(await onStartUnit(u), {iniciada: true})}
                    onDeliver={abrirEntrega}
                    onInspect={abrirInspeccion}
                  />
                </DesplazamientoTablero>
              )}
            </>
          )}
          {['tablero','riesgo-sla','inspeccion','restricciones'].includes(tab) && <>
            {pagina.loading && !pagina.data && <LoadingState label="Cargando página…" />}
            {pagina.error && <ErrorState description={describeError(pagina.error)} onRetry={pagina.refresh} />}
            <Paginacion pagina={pagina} />
          </>}
          {tab === 'capacidad' && <Capacidad model={flowModel} onOpenTimeline={setTimelineUnit} />}
          {tab === 'restricciones' && <Bottlenecks model={flowModel} onOpenTimeline={setTimelineUnit} />}
          {tab === 'riesgo-sla' && <SlaEngine model={flowModel} onOpenTimeline={setTimelineUnit} />}
          {tab === 'analitica' && <FlowAnalytics model={flowModel} />}
          {tab === 'inspeccion' && (
            <Inspeccion
              model={flowModel}
              canInspect={canInspect}
              canReturn={canOperate}
              listFilter={inspeccionListFilter}
              total={pagina.data?.total}
              filterLabel={summaryKey ? 'Panel operacional' : null}
              onClearFilter={() => setSummaryKey(null)}
              onChanged={onReload}
              focusUnitId={focusInspeccion}
            />
          )}
          {tab === 'no-conformidades' && (
            <NoConformidades
              model={flowModel}
              contador={flowModel?.calidad.ncAbiertas}
              externalStatus={summaryKey === 'nc' ? 'abierta' : null}
              onClearFilter={() => setSummaryKey(null)}
              canRegister={can('calidad.inspeccionar', 'calidad.gestionar')}
              canManage={can('calidad.gestionar')}
              canRework={can('calidad.inspeccionar', 'calidad.gestionar')}
              onChanged={onReload}
            />
          )}
          {tab === 'retrabajos' && (
            <div className="kanban-scroll flex min-h-0 flex-1 flex-col overflow-y-auto">
              <Retrabajos model={flowModel} externalStatus={summaryKey === 'retrabajos' ? 'activos' : null} onClearFilter={() => setSummaryKey(null)}
                canCreate={can('calidad.inspeccionar', 'calidad.gestionar')} canUpdate={can('calidad.gestionar', 'produccion.operar')} onChanged={onReload} />
            </div>
          )}
        {tab === 'trazabilidad' && (
          <div className="kanban-scroll flex min-h-0 flex-1 flex-col overflow-y-auto">
            <EventosFlujo model={flowModel} onOpenTimeline={setTimelineUnit} />
            <Trazabilidad model={flowModel} />
          </div>
        )}
        {tab === 'destajo' && verDestajo && (
          <ProduccionDestajo
            canInspect={can('destajo.registrar')}
            model={flowModel}
            onOpenTimeline={setTimelineUnit}
          />
        )}
        {tab === 'rutas' && <RutasProduccion canInspect={can('produccion.configurar')} onOpenInventarios={onOpenInventarios} model={flowModel} />}
        {tab === 'historial' && <Historial />}
        {tab === 'orden' && <OrdenDetalle orders={orders} onBack={() => setTab('tablero')} canSeeCosts={canSeeCosts} onOpenInventarios={onOpenInventarios} onChanged={onReload} />}
      </div>

      <ReturnStationDialog
        unit={returnUnit}
        open={!!returnUnit}
        onOpenChange={(o) => { if (!o) setReturnUnit(null); }}
        onConfirm={async data => trasComando(await onReturnUnit?.(returnUnit,data))}
      />
      <AdelantarDialog target={adelanto} onOpenChange={(o) => { if (!o) setAdelanto(null); }} onConfirm={async (...args) => trasComando(await onMoveUnit(...args))} />
      <EntregaDialog target={entrega} onOpenChange={(o) => { if (!o) setEntrega(null); }} onConfirm={async (...args) => {const result = await onDeliverUnits(...args); pagina.refresh(); return result;}} />
      <ConsumoAlCompletar
        key={consumo?.unit?.uuid ?? 'sin-consumo'}
        objetivo={consumo}
        onCancel={() => setConsumo(null)}
        onCompletar={async u => {setConsumo(null); trasComando(await onCompleteUnit(u));}}
      />

      <UnitTimelineSheet unit={timelineUnit} open={!!timelineUnit} onOpenChange={(o) => { if (!o) setTimelineUnit(null); }} />
    </div>
  );
};

export default ProduccionPage;
