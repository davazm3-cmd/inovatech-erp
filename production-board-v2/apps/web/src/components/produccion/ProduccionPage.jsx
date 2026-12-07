import { useEffect, useMemo, useRef, useState } from 'react';
import {toast} from 'sonner';
import { Helmet } from 'react-helmet';
import {
  ClipboardCheck,
  XCircle,
  Wrench,
  PackageSearch,
  History as HistoryIcon,
  RefreshCw,
  Route as RouteIcon,
  KanbanSquare,
  Users,
  Gauge,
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
import { useRegistroPanelPagina } from '@/lib/useRegistro';
import PaginaUnidad from '@/components/flow/PaginaUnidad';
import Inspeccion from './Inspeccion';
import NoConformidades from './NoConformidades';
import Retrabajos from './Retrabajos';
import DevolucionesPorRevisar from './DevolucionesPorRevisar';
import Trazabilidad from './Trazabilidad';
import Historial from './Historial';
import OrdenDetalle from './OrdenDetalle';
import RutasProduccion from './RutasProduccion';
import ProduccionDestajo from './ProduccionDestajo';
import Capacidad from './Capacidad';
import SlaEngine from './SlaEngine';
import FlowAnalytics from './FlowAnalytics';
import ConsumoAlCompletar, { materialesPorConsumir } from './ConsumoAlCompletar';
import BarraProduccion, { SubpestanasCalidad } from './BarraProduccion';
import ActualizadoHace from '@/components/layout/ActualizadoHace';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';

// Vistas de Producción (SPEC-PRODUCCION RP-01 a RP-03, David 2026-11-28): Tablero de flujo, Capacidad, Riesgo de entrega y
// Calidad (Inspección, No conformidades y Retrabajos) en la barra; Analítica de flujo, Trazabilidad, Destajo, Rutas de producción
// e Historial en «Más» (BarraProduccion). Restricciones se fusionó con Capacidad (D-P8) y la orden se abre desde la unidad (D-P6).
const TABS = [
  { id: 'tablero', label: 'Tablero de flujo', icon: KanbanSquare },
  { id: 'capacidad', label: 'Capacidad', icon: Gauge },
  { id: 'riesgo-sla', label: 'Riesgo de entrega', icon: Timer },
  { id: 'inspeccion', label: 'Inspección', icon: ClipboardCheck },
  { id: 'no-conformidades', label: 'No conformidades', icon: XCircle },
  { id: 'retrabajos', label: 'Retrabajos', icon: Wrench },
  { id: 'analitica', label: 'Analítica de flujo', icon: LineChart },
  { id: 'trazabilidad', label: 'Trazabilidad', icon: PackageSearch },
  { id: 'destajo', label: 'Destajo', icon: Users },
  { id: 'rutas', label: 'Rutas de producción', icon: RouteIcon },
  { id: 'historial', label: 'Historial', icon: HistoryIcon },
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
  calculadoEn,
  onConfigurar,
}) => {
  const { can, session } = useSession();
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
  // UP abierta: su código vive en la dirección (`registro`). Se abre en un panel amplio (no agrega entrada de historial) y
  // «Detalle completo» la pasa a su página (`vista=detalle`, agrega una entrada: «Atrás» regresa al panel). Paneles Fase 5.
  const { registro: upRegistro, enPagina: upEnPagina, abrirPanel: abrirUp, abrirPagina: abrirPaginaUp, volverAlPanel: volverDeUp, cerrar: cerrarUp } = useRegistroPanelPagina();
  const ultimaUp = useRef(null);
  const [ordenAbierta, setOrdenAbierta] = useState(null); // orden abierta desde la unidad (D-P6)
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
    // rápida; así se restauran las pestañas. Una dirección vieja a Restricciones abre Capacidad (D-P8).
    const pedida = key === 'restricciones' ? 'capacidad' : key;
    if (quickNav.desdeDireccion && TABS.some((t) => t.id === pedida)) {
      setSummaryKey(null);
      setTab(pedida === 'destajo' && !verDestajo ? 'tablero' : pedida);
      return;
    }
    const tabMap = {
      nc: 'no-conformidades', retrabajos: 'retrabajos', tablero: 'tablero', destajo: 'destajo',
      capacidad: 'capacidad', restricciones: 'capacidad', 'riesgo-sla': 'riesgo-sla', analitica: 'analitica',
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
    'riesgo-sla': globalModel ? globalModel.sla.counts?.atRisk ?? globalModel.sla.atRisk.length : 0,
    inspeccion: globalModel?.calidad.pendientesInspeccion ?? 0,
    'no-conformidades': globalModel?.calidad.ncAbiertas ?? 0,
    retrabajos: globalModel?.calidad.retrabajosActivos ?? 0,
  }), [globalModel]);

  const vista = tab === 'riesgo-sla' ? 'riesgo' : tab === 'inspeccion' ? 'inspeccion' : 'tablero';
  const pagina = useConsultaLista(['tablero','riesgo-sla','inspeccion'].includes(tab) ? '/produccion/tablero' : null,
    {q: kbSearch, categoria: kbCategory, prioridad: kbPriority, dentista: kbDoctor === 'all' ? undefined : kbDoctor,
      clinica: kbClinica === 'all' ? undefined : kbClinica, sla: kbSla, solo_hoy: kbOnlyToday,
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
  const setTimelineUnit = (u) => { if (u) { ultimaUp.current = u; abrirUp(u.id); } else cerrarUp(); };
  const timelineUnit = useMemo(
    () => (upRegistro ? flowModel.units.find((u) => u.id === upRegistro) ?? (ultimaUp.current?.id === upRegistro ? ultimaUp.current : null) : null),
    [upRegistro, flowModel.units],
  );
  // La página de la UP reemplaza el contenido de la vista; el panel queda cerrado mientras tanto. «← vista» regresa al panel.
  const paginaUp = upEnPagina && timelineUnit ? timelineUnit : null;
  const etiquetaVista = TABS.find((t) => t.id === tab)?.label ?? 'Producción';
  // Un código de la dirección que no existe entre las unidades cargadas se quita.
  useEffect(() => {
    if (upRegistro && !timelineUnit && !pagina.loading && pagina.data) cerrarUp();
  }, [upRegistro, timelineUnit, pagina.loading, pagina.data, cerrarUp]);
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
    || kbSla !== 'all' || kbOnlyToday;
  // H-113: el total de la página ya viene filtrado; con filtros, «hay UP en el tablero» se mide con el contador global
  // de la pestaña (el mismo número que muestra), no con lo que quedó tras filtrar.
  const unidadesTablero = {length: hayFiltrosTablero ? (counts.tablero ?? 0) : (pagina.data?.total ?? 0)};
  const vacioTablero = estadoVacioTablero({ total: unidadesTablero.length, hayFiltros: hayFiltrosTablero, hayOrdenes });
  const limpiarFiltrosTablero = () => {
    setKbSearch(''); setKbPriority('all'); setKbCategory('all'); setKbDoctor('all'); setKbClinica('all'); setKbSla('all');
    setKbOnlyToday(false); onClearOrderFilter?.();
  };

  const clearKbAdvanced = () => {
    setKbDoctor('all');
    setKbClinica('all');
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

  // El botón de la estación que es cuello de botella abre Capacidad (RP-12).
  const openStationAnalysis = () => {
    setTab('capacidad');
    setSummaryKey(null);
  };

  volver?.(tab); // anota la pestaña en la dirección (H-45); ya no hay botón «← Órdenes»

  const slaFilters = [
    { id: 'all', label: 'Todos' },
    { id: 'ok', label: SLA_META.ok.label },
    { id: 'en-riesgo', label: SLA_META['en-riesgo'].label },
    { id: 'incumplido', label: SLA_META.incumplido.label },
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Helmet>
        <title>Producción · Mancilla InovvaTech</title>
        <meta
          name="description"
          content="Producción: tablero de flujo de las unidades de producción, capacidad y cuellos de botella, riesgo de entrega y calidad; analítica de flujo, trazabilidad de materiales, destajo, rutas e historial."
        />
      </Helmet>

      <BarraProduccion
        tabs={tabsVisibles}
        value={tab}
        // Cambiar de pestaña cierra el editor de rutas: pasa por la guarda de la regla única (lib/guardaSalida.js).
        onChange={(id) => salirConGuarda(() => { setTab(id); setSummaryKey(null); })}
        counts={counts}
        right={(
          <Button variant="ghost" size="sm" className="h-8 shrink-0 gap-1.5 px-2 text-xs text-muted-foreground" onClick={actualizarExacto} title="Volver a leer del servidor">
            <RefreshCw className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Actualizar</span>
            {calculadoEn && <span className="hidden lg:inline">· <ActualizadoHace iso={calculadoEn} className="inline" /></span>}
          </Button>
        )}
      />
      <SubpestanasCalidad tabs={tabsVisibles} value={tab} onChange={(id) => { setTab(id); setSummaryKey(null); }} counts={counts} />

      <div className="flex min-h-0 flex-1 flex-col" onScrollCapture={handleScrollCapture}>
        {paginaUp && (
          <PaginaUnidad
            unit={paginaUp}
            volver={{ etiqueta: etiquetaVista, onClick: volverDeUp }}
            onOpenOrder={(u) => { setTimelineUnit(null); setOrdenAbierta(u.orderId); }}
            onComplete={completarUnidad} onReturn={setReturnUnit} onDeliver={abrirEntrega}
            onInspect={(u) => { setTimelineUnit(null); abrirInspeccion(u); }}
            onMove={(unit, node) => setAdelanto({ unit, node })}
            onStart={async u => trasComando(await onStartUnit(u), {iniciada: true})} onOpenInventarios={onOpenInventarios}
          />
        )}
        {!paginaUp && <>
          {tab === 'tablero' && (
            <>
              {/* Filtros + estado de compromiso en UNA línea; en modo compacto
                  (scroll) se ocultan para dar el espacio al tablero. */}
              {!headerCompact && (
                <FilterBar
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
                  onlyToday={kbOnlyToday}
                  onOnlyTodayChange={setKbOnlyToday}
                  onClearAdvanced={clearKbAdvanced}
                >
                  <div className="flex items-center rounded-lg border bg-card p-0.5" role="group" aria-label="Compromiso de entrega">
                    {slaFilters.map((f) => (
                      <button key={f.id} type="button" onClick={() => setKbSla(f.id)} aria-pressed={kbSla === f.id}
                        className={cn('flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[12.5px] font-medium transition-colors',
                          kbSla === f.id ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:bg-muted hover:text-foreground')}>
                        {f.id !== 'all' && <span className={cn('h-1.5 w-1.5 rounded-full', SLA_META[f.id].dot)} aria-hidden="true" />}
                        {f.label}
                      </button>
                    ))}
                  </div>
                  <p className="ml-auto flex items-center gap-2 text-[12px] text-muted-foreground" data-testid="tablero-conteo">
                    {hayFiltrosTablero ? (
                      <>
                        <span>Mostrando <span className="font-semibold text-foreground">{pagina.data?.total ?? boardUnits.length}</span> de <span className="font-semibold text-foreground">{unidadesTablero.length}</span></span>
                        <button type="button" onClick={limpiarFiltrosTablero} className="font-medium text-primary hover:underline">Quitar filtros</button>
                      </>
                    ) : (
                      <span><span className="font-semibold text-foreground">{boardUnits.length}</span> UP en el tablero · <span className="font-semibold text-foreground">{flowModel?.kpis.find((k) => k.id === 'wip')?.value}</span> en proceso</span>
                    )}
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
                    usuario={session?.user_id}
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
          {['tablero','riesgo-sla','inspeccion'].includes(tab) && <>
            {pagina.loading && !pagina.data && <LoadingState label="Cargando página…" />}
            {pagina.error && <ErrorState description={describeError(pagina.error)} onRetry={pagina.refresh} />}
            {/* B8 (David, 2026-12-05): la paginación va abajo de la lista; en Riesgo de entrega e Inspección, después de su contenido. */}
            {tab === 'tablero' && <Paginacion pagina={pagina} />}
          </>}
          {tab === 'capacidad' && <Capacidad model={flowModel} onOpenTimeline={setTimelineUnit} onConfigurar={onConfigurar} />}
          {tab === 'riesgo-sla' && <SlaEngine model={flowModel} onOpenTimeline={setTimelineUnit} onConfigurar={onConfigurar} />}
          {tab === 'analitica' && <FlowAnalytics model={flowModel} />}
          {tab === 'inspeccion' && (
            <Inspeccion
              model={flowModel}
              canInspect={canInspect}
              canReturn={canOperate && can('produccion.supervisar')}
              listFilter={inspeccionListFilter}
              total={pagina.data?.total}
              filterLabel={summaryKey ? 'Panel operacional' : null}
              onClearFilter={() => setSummaryKey(null)}
              onChanged={onReload}
              focusUnitId={focusInspeccion}
            />
          )}
          {['riesgo-sla', 'inspeccion'].includes(tab) && <Paginacion pagina={pagina} />}
          {tab === 'no-conformidades' && can('calidad.leer', 'produccion.leer') && <DevolucionesPorRevisar canManage={can('calidad.gestionar')} />}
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
                canCreate={can('produccion.supervisar') && can('calidad.inspeccionar', 'calidad.gestionar')} canUpdate={can('calidad.gestionar', 'produccion.operar')} onChanged={onReload} />
            </div>
          )}
        {tab === 'trazabilidad' && (
          <div className="kanban-scroll flex min-h-0 flex-1 flex-col overflow-y-auto">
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
        {tab === 'rutas' && <RutasProduccion onConfigurar={onConfigurar} />}
        {tab === 'historial' && <Historial onOpenTimeline={setTimelineUnit} />}
        </>}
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

      <UnitTimelineSheet unit={timelineUnit} open={!!timelineUnit && !upEnPagina} onOpenChange={(o) => { if (!o) setTimelineUnit(null); }}
        onOpenOrder={(u) => { setTimelineUnit(null); setOrdenAbierta(u.orderId); }} onDetalleCompleto={abrirPaginaUp}
        onComplete={completarUnidad} onReturn={setReturnUnit} onDeliver={abrirEntrega} onInspect={abrirInspeccion}
        onMove={(unit, node) => setAdelanto({ unit, node })}
        onStart={async u => trasComando(await onStartUnit(u), {iniciada: true})} onOpenInventarios={onOpenInventarios} />

      {/* La orden se abre desde la unidad (D-P6), con el mismo detalle que usa Órdenes. */}
      <Sheet open={!!ordenAbierta} onOpenChange={(open) => { if (!open) setOrdenAbierta(null); }}>
        <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-4xl">
          <SheetHeader className="sr-only"><SheetTitle>Detalle de la orden</SheetTitle><SheetDescription>Resumen, materiales, actividad, notas y archivos</SheetDescription></SheetHeader>
          {ordenAbierta && <OrdenDetalle orders={orders} orderId={ordenAbierta} canSeeCosts={canSeeCosts} onOpenInventarios={onOpenInventarios} onChanged={onReload} />}
        </SheetContent>
      </Sheet>
    </div>
  );
};

export default ProduccionPage;
