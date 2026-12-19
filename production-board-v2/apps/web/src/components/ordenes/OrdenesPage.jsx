import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Helmet } from 'react-helmet';
import { toast } from 'sonner';
import {
  Search,
  Plus,
  RotateCcw,
  SearchX,
  LayoutGrid,
  Table2,
  Trello,
  SlidersHorizontal,
  Stethoscope,
  MoreVertical,
  ChevronRight,
  FileText,
  Copy,
  Printer,
  AlertTriangle,
  CalendarDays,
  Wallet,
  CircleDot,
  Building2,
  ShieldCheck,
  Lock,
  RefreshCw,
  X,
  Hourglass,
  Columns3,
  MessageCircle,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { claseColumna, columnasOpcionales, guardarColumnas, leerColumnas } from './columnas';
import { marcaPlazo } from './plazos';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { formatCurrency } from '@/lib/format';
import {
  CATEGORY_TABS,
  PRIORITIES,
  PRIORITY_ORDER,
  ESTADOS_GENERALES,
  etiquetaEstadoGeneral,
  ESTADO_GENERAL_TABS,
  ESTADOS_ADMIN,
  ESTADO_ADMIN_OCULTO,
  STATIONS,
} from '@/lib/orderConfig';
import { useConsultaLista } from '@/lib/useConsultaLista';
import { enrichOrden as enrichOrdenConClinica } from '@/lib/clientesOrden';
import { SpecialtyBadge } from '@/components/shared/SpecialtyBadge';
import { MaterialStatusChip } from '@/components/shared/MaterialStatusChip';
import { fecha, fechaHora, hora } from '@/lib/fechas';
import { fmtHours, fmtDays, stationLabel as flowStationLabel } from '@/lib/flow';
import { SlaChip } from '@/components/flow/shared';
import { useSession } from '@/lib/session';
import {useApiQuery} from '@/lib/useApi';
import BorradoresLista from './BorradoresLista';
import PorAceptarLista, { usePorAceptar } from './PorAceptarLista';
import { api, download, describeError } from '@/lib/api';
import { ordenDesdeApi } from '@/lib/operacion';
import { AccionesOrden, BotonAprobarOrden } from '@/components/ordenes/AccionesOrden';
import { OrdenesSinAvance } from '@/components/ordenes/OrdenesSinAvance';
import { useContextosCaptura } from '@/lib/contextosCaptura';
import { unidadesPorEntregar } from '@/lib/entregaDirecta';
import { useDireccion, useRegistro, VISTA_PAGINA } from '@/lib/useRegistro';
import { Cajon } from '@/components/ui/cajon';
import { BotonDetalleCompleto, PiePanel } from '@/components/ui/pie-panel';
import { estadoVacioOrdenes } from '@/lib/estadosVacios';
import { AvisoDatosLaboratorio } from '@/components/shared/AvisoDatosLaboratorio';
import { EntregaDialog } from '@/components/flow/DialogosFlujo';
import OrdenDetalle from '@/components/produccion/OrdenDetalle';
import { LoadingState } from '@/components/produccion/StateViews';
import { imprimirOrden, imprimirListado } from '@/components/ordenes/impresion';
import ActualizadoHace from '@/components/layout/ActualizadoHace';
import ResumenOrdenes from '@/components/ordenes/ResumenOrdenes';

// Órdenes de trabajo — vista administrativa (listado) con datos del servidor. Las acciones (revisar, aprobar,
// incorporar, cambiar datos, entregar) son comandos; la captura de órdenes nuevas vive en /ordenes.

// Progreso productivo estimado según la estación actual.
const stationProgress = (stationId) => {
  if (stationId === 'entregado') return 100;
  if (stationId === 'cancelada') return 0;
  const idx = STATIONS.findIndex((s) => s.id === stationId);
  if (idx < 0) return 0;
  return Math.round(((idx + 1) / STATIONS.length) * 100);
};

const stationLabel = (stationId) => {
  if (stationId === 'entregado') return 'Entregada al cliente';
  if (stationId === 'cancelada') return 'Orden cancelada: ya no avanza';
  if (!stationId) return 'Sin incorporar a producción';
  const s = STATIONS.find((st) => st.id === stationId);
  return s ? s.label : '—';
};
const adminDe = (o) => (o.economiaVisible ? ESTADOS_ADMIN[o.estadoAdmin] || ESTADOS_ADMIN['sin-cargo'] : ESTADO_ADMIN_OCULTO);
// Color del saldo: rojo solo si está vencido. AUD-87 (David, 2026-10-08): el saldo por decidir (orden cancelada antes de
// producción, sin «se cobra») va en ámbar, no en rojo; el servidor ya no lo llama «vencido».
const saldoClase = (o, vencido) => (o.estadoAdmin === 'vencido' ? vencido : ESTADOS_ADMIN[o.estadoAdmin]?.saldo);
// Chip del estado de cobranza: el punto de color y la etiqueta; AUD-99 (David, 2026-10-08): el estado con `icono` («Por decidir»)
// lleva el icono delante en lugar del punto y su borde punteado (orderConfig). Mismo chip en la lista, las tarjetas, el filtro y
// el detalle; `className` da el tamaño de cada lugar.
const ChipCobranza = ({ ad, className, ...props }) => {
  const Icono = ad.icono;
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border font-medium', className, ad.chip)} {...props}>
      {Icono ? <Icono className="h-2.5 w-2.5 shrink-0" aria-hidden="true" data-icono="pausa" /> : <span className={cn('h-1.5 w-1.5 rounded-full', ad.dot)} />}
      {ad.label}
    </span>
  );
};

// `onOpenConfiguracion` (H-113): abre Configuración desde el estado vacío; sin él (la sesión no la ve) el botón no aparece.
const OrdenesPage = ({ ordersSummary, calculadoEn, orders, summaryFilter, onClearSummaryFilter, onOpenProduccion, onOpenInventarios, orderFilter, onClearOrderFilter, flowModel, onReload, refreshing, onDeliverUnits, onOpenConfiguracion, hayOrdenes = null }) => {
  const { can, session } = useSession();
  // Acciones de captura (nueva orden, duplicar): solo con contexto de captura (ACC-01), como en la página de captura.
  const captura = useContextosCaptura();
  const economia = orders.some((o) => o.economiaVisible) || can('ordenes.economia', 'finanzas.leer');
  // AUD-125: columnas que la persona eligió mostrar debajo de 1440 px (columnas.js), recordadas en su navegador.
  const usuario = session?.user_id;
  const [columnasElegidas, setColumnasElegidas] = useState(() => leerColumnas(usuario));
  useEffect(() => { setColumnasElegidas(leerColumnas(usuario)); }, [usuario]);
  const alternarColumna = (id) => setColumnasElegidas((antes) => {
    const siguiente = antes.includes(id) ? antes.filter((x) => x !== id) : [...antes, id];
    guardarColumnas(usuario, siguiente);
    return siguiente;
  });
  const col = (id, clase = '') => cn(claseColumna(id, columnasElegidas), clase);
  const elegidasVisibles = columnasOpcionales(economia).filter((c) => columnasElegidas.includes(c.id)).length;
  const [opciones, setOpciones] = useState(null);
  useEffect(() => {let vigente = true; api('/tablero/ordenes/opciones').then(r => {if (vigente) setOpciones(r);}, e => toast.error(describeError(e))); return () => {vigente = false;};}, []);
  const doctores = (opciones?.dentists || []).map(d => ({id: d.id, label: d.name}));
  const clinicasFiltro = [{id: 'all', label: 'Todas las clínicas'}, {id: 'independiente', label: 'Clientes independientes'},
    ...(opciones?.customers || []).filter(c => c.kind === 'clinic').map(c => ({id: c.id, label: c.name}))];
  // Unidades de Producción por orden (contexto operacional derivado del comercial).
  const unitsByOrder = useMemo(() => {
    const map = {};
    for (const u of flowModel?.units || []) (map[u.orderId] ||= []).push(u);
    return map;
  }, [flowModel]);
  // La pestaña de estado y el detalle abierto viven en la dirección (`estado`, `registro` = folio de la orden); la búsqueda no.
  // `registro` = folio. Con `vista=detalle` es la página completa de la orden (agrega entrada al historial); sin ella, el panel
  // angosto (reemplaza la entrada). Fase 3 de paneles, 2026-12-05.
  const { parametros: parametrosDir, location: ubicacion, navigate: ir } = useDireccion();
  const esPagina = parametrosDir.vista === VISTA_PAGINA && !!parametrosDir.registro;
  const { registro, abrir, parametros, escribir } = useRegistro({ pagina: false });
  // Cerrar quita `registro` y `vista`; una página que agregó este tablero regresa con «Atrás» (a la lista o al panel de donde salió).
  const cerrar = useCallback(() => {
    if (esPagina && ubicacion.state?.registroEmpujado) ir(-1);
    else escribir({ registro: null, vista: null });
  }, [esPagina, ubicacion.state, ir, escribir]);
  const abrirPagina = (folio) => escribir({ registro: folio, vista: VISTA_PAGINA }, { nueva: true, marcar: true });
  const puedeRevisar = can('ordenes.revisar');
  const tabsVisibles = ESTADO_GENERAL_TABS.filter((t) => t.id !== 'por-aceptar' || puedeRevisar);
  const tab = tabsVisibles.some((t) => t.id === parametros.estado) ? parametros.estado : 'all';
  const aparte = tab === 'borradores' || tab === 'por-aceptar'; // pestañas con su propia consulta, no del tablero
  const escribirRef = useRef(escribir);
  escribirRef.current = escribir;
  // Estable (los efectos que lo usan no deben repetirse cada vez que cambia la dirección).
  const setTab = useCallback((id) => escribirRef.current({ estado: id === 'all' ? null : id }), []);
  const [category, setCategory] = useState('all');
  // Búsqueda: solo una palabra viaja en la dirección como `q` (lib/navegacion.js quita `q` si trae espacios).
  const [search, setSearchLocal] = useState(parametros.q ?? '');
  const setSearch = useCallback((v) => { setSearchLocal(v); escribirRef.current({ q: v.trim() || null }); }, []);
  const [priority, setPriority] = useState('all');
  const [doctor, setDoctor] = useState('all');
  const [admin, setAdmin] = useState('all');
  const [clinica, setClinica] = useState('all');
  const [onlyHighPriority, setOnlyHighPriority] = useState(false);
  // Ingresadas hoy, esta semana o este mes (David, 2026-12-18), en la zona del laboratorio.
  const [ingreso, setIngreso] = useState('all');
  const [onlyOverdue, setOnlyOverdue] = useState(false);
  // Umbral de alerta de «Por aceptar» (ajuste ordenes.alertas, sin valor de fábrica): sin él solo se ven los días.
  const alertas = useApiQuery('/configuracion/ajustes/ordenes.alertas');
  const umbralPorAceptar = alertas.data?.configurado ? alertas.data.payload?.dias_por_aceptar ?? null : null;
  const [filtersOpen, setFiltersOpen] = useState(false);
  const pedirPorDecidir = economia && admin === 'por-decidir';
  const pagina = useConsultaLista('/tablero/ordenes', {dias_historial: 60, estado: aparte ? 'all' : tab, categoria: category, q: search,
    prioridad: priority, ...(doctor !== 'all' ? {dentista: doctor} : {}), cobranza: admin,
    ...(clinica !== 'all' ? {clinica} : {}), solo_prioritarias: onlyHighPriority, solo_hoy: ingreso === 'hoy', ingreso: ['semana', 'mes'].includes(ingreso) ? ingreso : 'all', solo_atrasadas: onlyOverdue});
  const lista = useMemo(() => (pagina.data?.items || []).map(o => ordenDesdeApi(o, pagina.data.today)), [pagina.data]);

  // Alternar vista: tabla/listado o tarjetas tipo Trello.
  // En móvil la vista de tarjetas es la principal.
  const [viewMode, setViewMode] = useState(() => {
    if (typeof window !== 'undefined' && window.innerWidth < 768) return 'cards';
    return 'table';
  });

  // Detalle de orden abierto (drawer) — móvil y escritorio; y detalle completo (hoja ancha).
  const selectedRecord = useRef(null);
  // La orden abierta se resuelve por su folio aunque ya no esté en la página filtrada de la lista (una acción cambió su estado, la
  // pestaña o la búsqueda la excluyen, o el enlace trae un folio de otra página): se pide al servidor con la misma lectura de la lista.
  const enLista = useMemo(() => (registro ? lista.find((o) => o.code === registro) ?? null : null), [lista, registro]);
  const buscar = !!registro && !enLista && !!pagina.data && !pagina.loading;
  const buscada = useConsultaLista(buscar ? '/tablero/ordenes' : null, { dias_historial: 3650, estado: 'all', q: registro ?? '' });
  const buscadaOrden = useMemo(
    () => (buscada.data?.items || []).map((o) => ordenDesdeApi(o, buscada.data.today)).find((o) => o.code === registro) ?? null,
    [buscada.data, registro],
  );
  const selected = useMemo(() => {
    if (!registro) return null;
    const actual = enLista ?? buscadaOrden;
    if (actual) { selectedRecord.current = actual; return actual; }
    // Mientras llega la lectura, se conserva la última vista de ESTA orden.
    return selectedRecord.current?.code === registro ? selectedRecord.current : null;
  }, [registro, enLista, buscadaOrden]);
  const selectedId = selected?.id ?? null;
  const setSelectedId = (id) => {
    if (id == null) { cerrar(); return; }
    const o = lista.find((x) => x.id === id);
    if (o) abrir(o.code);
  };
  // La búsqueda por folio es por subcadena y de 50 en 50: si la exacta no está en la página, se recorren las siguientes hasta
  // encontrarla o agotarlas.
  const sigueBuscando = !!buscada.data?.next_cursor && !buscadaOrden;
  useEffect(() => {
    if (buscar && sigueBuscando && !buscada.loading) buscada.next();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buscar, sigueBuscando, buscada.loading, buscada.data]);
  // Se quita de la dirección solo si el servidor dice que la orden no existe (lectura completa sin ella) o que no hay acceso
  // (403/404); ante cualquier otro error (red, 503) se conserva y el reintento la vuelve a pedir.
  useEffect(() => {
    if (!registro || !buscar) return;
    const sinAcceso = [403, 404].includes(buscada.error?.status);
    const noExiste = !!buscada.data && !buscada.loading && !buscadaOrden && !sigueBuscando && !buscada.error;
    if (sinAcceso || noExiste) escribir({ registro: null, vista: null });
  }, [registro, buscar, buscada.error, buscada.data, buscada.loading, buscadaOrden, sigueBuscando, escribir]);
  // `vista=detalle` sin registro no abre nada: se quita.
  useEffect(() => { if (parametrosDir.vista && !registro) escribir({ vista: null }); }, [parametrosDir.vista, registro, escribir]);
  const selectedUnits = useApiQuery(selectedId ? `/produccion/ordenes/${selectedId}/unidades` : null, {keepPrevious:false});
  const [sinAvance, setSinAvance] = useState(false);
  const [entrega, setEntrega] = useState(null);
  const loading = pagina.loading;
  // LIS-30: la lista puede ser una foto de hasta 30 s; «Corte» dice la hora de esa foto, no la de la consulta.
  const horaFoto = pagina.cut?.calculado_en ?? pagina.data?.corte;
  const error = Boolean(pagina.error);

  // Navegación rápida desde el sidebar contextual: sincroniza el tab de
  // estado general con la métrica seleccionada.
  // El «Todas» con el que arranca el tablero no pisa el estado que trae la dirección (recargar lo conserva, fase 1 de paneles).
  const primerFiltro = useRef(true);
  useEffect(() => {
    const primero = primerFiltro.current;
    primerFiltro.current = false;
    if (!summaryFilter || (primero && summaryFilter === 'all')) return;
    const valid = ESTADO_GENERAL_TABS.some((t) => t.id === summaryFilter);
    if (valid) setTab(summaryFilter);
  }, [summaryFilter, setTab]);

  // Filtro cruzado desde Dentistas (dentista o clínica, por UUID).
  useEffect(() => {
    if (!orderFilter) return;
    if (orderFilter.doctorId) setDoctor(orderFilter.doctorId);
    if (orderFilter.clinicaId) setClinica(orderFilter.clinicaId);
    if (orderFilter.doctorId || orderFilter.clinicaId) {
      setTab('all');
      setSearch('');
      setFiltersOpen(true);
    }
  }, [orderFilter, setTab, setSearch]);

  // Borradores propios: consulta aparte, siempre cargada para el contador de su pestaña.
  const borradores = useApiQuery('/captura/borradores');
  const porAceptar = usePorAceptar(puedeRevisar);
  const counts = {...(pagina.data?.counts || {all: 0}), borradores: borradores.data?.total ?? 0, 'por-aceptar': porAceptar.total};
  // Mensajes del chat de la orden sin leer por esta persona, solo para las órdenes de la página visible. La consulta no
  // marca nada como leído; el servidor omite las órdenes sin chat (anteriores a la Captura de orden) o fuera de alcance.
  const idsVisibles = lista.slice(0, 100).map((o) => o.id).join(',');
  const noLeidos = useApiQuery(idsVisibles ? `/captura/mensajes/no-leidos?order_ids=${idsVisibles}` : null);
  const chatPendiente = useMemo(() => new Map((noLeidos.data?.items ?? []).filter((i) => i.unread_count > 0).map((i) => [i.order_id, i.unread_count])), [noLeidos.data]);
  const marcaChat = (id) => chatPendiente.get(id) ? (
    <span className="inline-flex items-center gap-0.5 rounded-full bg-teal-600 px-1.5 py-0.5 text-xs font-semibold text-white" title={`${chatPendiente.get(id)} mensaje(s) sin leer en el chat`} data-testid="orden-chat-pendiente">
      <MessageCircle className="h-3 w-3" />{chatPendiente.get(id)}
    </span>
  ) : null;
  const filtered = lista;

  // Estado de materiales por orden (reservas reales de la demanda congelada). AUD-131: la lista no lo calcula para una orden
  // entregada o cancelada (`materials_status: null`, «no aplica»); el detalle de la orden sí.
  const materialMap = useMemo(() => {
    const m = {};
    for (const o of lista) m[o.code] = { estado: o.materialsStatus ?? null, tieneMateriales: Boolean(o.materialsStatus && o.materialsStatus !== 'sin-demanda') };
    return m;
  }, [lista]);

  const hasActiveFilters =
    search.trim() !== '' ||
    category !== 'all' ||
    priority !== 'all' ||
    doctor !== 'all' ||
    admin !== 'all' ||
    clinica !== 'all' ||
    onlyHighPriority ||
    ingreso !== 'all' ||
    onlyOverdue;

  // H-113: qué estado vacío se muestra si la lista filtrada queda sin órdenes. `total` son las órdenes de la ventana antes de
  // búsqueda y filtros (counts.all del servidor), no las de la página filtrada: con una búsqueda sin resultados hay que decir
  // «Ninguna orden coincide», no «No hay órdenes recientes».
  const vacio = estadoVacioOrdenes({ total: counts.all ?? 0, hayFiltros: hasActiveFilters, pestana: tab, hayOrdenes });

  const extraFiltersCount =
    [priority, doctor, admin, clinica].filter((v) => v !== 'all').length +
    (onlyHighPriority ? 1 : 0) +
    (ingreso !== 'all' ? 1 : 0) +
    (onlyOverdue ? 1 : 0);

  const clearFilters = () => {
    onClearOrderFilter?.();
    setSearch('');
    setCategory('all');
    setPriority('all');
    setDoctor('all');
    setAdmin('all');
    setClinica('all');
    setOnlyHighPriority(false);
    setIngreso('all');
    setOnlyOverdue(false);
  };

  // Nueva orden: abre la Captura de orden (/ordenes), con contexto de captura y cliente responsable explícitos.
  const handleNewOrder = () => { window.location.href = '/ordenes'; };

  // Exportación: CSV del servidor (Excel lo abre; importes solo con permiso de economía; la columna Paciente solo con
  // `ordenes.exportar_pacientes`, TRV-05 y CLI-05) e impresión/PDF del listado, con la misma regla para la columna Paciente
  // (AUD-24, David, 2026-10-06). La hoja de una orden («Imprimir» en su detalle) no cambia.
  const exportaPacientes = can('ordenes.exportar_pacientes');
  const handleExport = async (kind) => {
    if (kind === 'PDF') {
      try {
        if (!pagina.cut || pagina.loading) return;
        const rows = []; let cursor = null, total;
        do {
          const result = await api(`/tablero/ordenes?consulta_id=${pagina.cut.consulta_id}&limit=100${cursor ? `&cursor=${cursor}` : ''}`);
          total = result.total; rows.push(...result.items.map(o => ordenDesdeApi(o, result.today))); cursor = result.next_cursor;
        } while (cursor);
        if (rows.length !== total) throw new Error('Listado incompleto');
        imprimirListado(rows, { economia, pacientes: exportaPacientes, titulo: activeTabLabel });
        if (!exportaPacientes) toast.message('Listado sin la columna Paciente', { description: 'Imprimir el listado con el nombre del paciente requiere el permiso «ordenes.exportar_pacientes».' });
      } catch (e) {toast.error(describeError(e));}
      return;
    }
    try {
      await download('/tablero/ordenes.csv', 'ordenes.csv');
      if (!exportaPacientes) toast.message('CSV sin la columna Paciente', { description: 'Exportar con el nombre del paciente requiere el permiso «ordenes.exportar_pacientes».' });
    } catch (e) {
      toast.error(describeError(e));
    }
  };

  // Duplicar: abre la captura con los datos de la orden como borrador nuevo (no copia estados ni importes).
  const handleDuplicate = (o) => { window.location.href = `/ordenes?duplicar=${encodeURIComponent(o.id)}&cliente=${encodeURIComponent(o.customerId || '')}`; };
  // La Captura solo duplica órdenes capturadas en ella: la API rechaza las demás (leerOrdenCaptura exige
  // capture_schema='captura-v1'). En las que no salieron de la Captura no se ofrece «Duplicar».
  const puedeDuplicar = (o) => o?.captureSchema === 'captura-v1' && captura.puedeCapturarPara(o.customerId);
  const abrirEntrega = async o => {
    const unidades = await unidadesPorEntregar(o.id);
    if (!unidades) return;
    setEntrega({ orderId: o.id, orderCode: o.code, listas: unidades.filter((u) => u.status === 'lista'), pendientes: unidades.filter((u) => u.status === 'en_flujo').length });
  };

  const activeTabLabel = ESTADO_GENERAL_TABS.find((t) => t.id === tab)?.label || 'Todas';
  const retry = () => {pagina.refresh(); buscada.refresh(); onReload?.();};

  // Contenido de filtros adicionales (compartido por popover de escritorio
  // y sheet de móvil).
  const FiltersBody = () => (
    <div className="space-y-3 p-3">
      <p className="text-xs font-semibold">Filtros adicionales</p>
      <div className="space-y-1.5">
        <p className="text-xs text-muted-foreground">Prioridad</p>
        <Select value={priority} onValueChange={setPriority}>
          <SelectTrigger className="h-9 bg-card">
            <SelectValue placeholder="Prioridad" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Toda prioridad</SelectItem>
            {PRIORITY_ORDER.map((p) => (
              <SelectItem key={p} value={p}>
                <span className="flex items-center gap-2">
                  <span className={cn('h-2 w-2 rounded-full', PRIORITIES[p].dot)} />
                  {PRIORITIES[p].label}
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {economia && <div className="space-y-1.5">
        <p className="text-xs text-muted-foreground">Cobranza</p>
        <Select value={admin} onValueChange={setAdmin}>
          <SelectTrigger className="h-9 bg-card" aria-label="Cobranza">
            <SelectValue placeholder="Cobranza" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Toda cobranza</SelectItem>
            {Object.entries(ESTADOS_ADMIN).map(([k, v]) => (
              <SelectItem key={k} value={k}>
                {v.icono ? <ChipCobranza ad={v} className="px-2 py-0.5 text-xs" data-testid="filtro-cobranza-chip" /> : v.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>}
      <div className="space-y-1.5">
        <p className="text-xs text-muted-foreground">Dentista</p>
        <Select value={doctor} onValueChange={setDoctor}>
          <SelectTrigger className="h-9 bg-card">
            <SelectValue placeholder="Dentista" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos los dentistas</SelectItem>
            {doctores.map((d) => (
              <SelectItem key={d.id} value={d.id}>{d.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1.5">
        <p className="text-xs text-muted-foreground">Clínica / origen</p>
        <Select value={clinica} onValueChange={setClinica}>
          <SelectTrigger className="h-9 bg-card">
            <SelectValue placeholder="Clínica" />
          </SelectTrigger>
          <SelectContent>
            {clinicasFiltro.map((c) => (
              <SelectItem key={c.id} value={c.id}>{c.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
        <div>
          <p className="text-xs font-medium">Solo prioridad alta</p>
          <p className="text-xs text-muted-foreground">Órdenes con prioridad alta</p>
        </div>
        <Switch checked={onlyHighPriority} onCheckedChange={setOnlyHighPriority} aria-label="Solo prioridad alta" />
      </div>
      <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
        <div>
          <p className="text-xs font-medium">Ingresadas</p>
          <p className="text-xs text-muted-foreground">Órdenes recibidas en el periodo</p>
        </div>
        <Select value={ingreso} onValueChange={setIngreso}>
          <SelectTrigger className="h-8 w-40 text-xs" aria-label="Ingresadas" data-testid="filtro-ingresadas"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Cualquier día</SelectItem>
            <SelectItem value="hoy">Ingresadas hoy</SelectItem>
            <SelectItem value="semana">Ingresadas esta semana</SelectItem>
            <SelectItem value="mes">Ingresadas este mes</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
        <div>
          <p className="text-xs font-medium">Atrasadas{counts.atrasadas != null ? ` · ${counts.atrasadas}` : ''}</p>
          <p className="text-xs text-muted-foreground">Compromiso vencido sin entregar</p>
        </div>
        <Switch checked={onlyOverdue} onCheckedChange={setOnlyOverdue} aria-label="Solo atrasadas" data-testid="filtro-atrasadas" />
      </div>
      {hasActiveFilters && (
        <Button variant="ghost" size="sm" className="h-8 w-full gap-1.5 text-xs text-muted-foreground" onClick={clearFilters}>
          <RotateCcw className="h-3.5 w-3.5" /> Limpiar filtros
        </Button>
      )}
    </div>
  );

  // Página completa de la orden (`registro=<folio>&vista=detalle`): misma ficha que el modelo de Inventarios y Equipos.
  if (esPagina) {
    if (!selected) return <LoadingState label="Cargando orden…" />;
    return (
      <>
        <Helmet><title>{`Orden ${selected.code} · Mancilla InovvaTech`}</title></Helmet>
        <OrdenDetalle
          pagina orders={[selected]} orderId={selected.id} canSeeCosts={can('inventario.costos')} onOpenInventarios={onOpenInventarios}
          onChanged={retry} onEntregar={abrirEntrega}
          volver={{ etiqueta: 'Órdenes de trabajo', onClick: cerrar, testId: 'orden-volver' }}
          acciones={<>
            {puedeDuplicar(selected) && (
              <Button variant="outline" size="sm" className="h-9 gap-1.5" onClick={() => handleDuplicate(selected)}><Copy className="h-4 w-4" /> Duplicar</Button>
            )}
            <Button variant="outline" size="sm" className="h-9 gap-1.5" onClick={() => imprimirOrden(selected, selectedUnits.data?.items || [])}><Printer className="h-4 w-4" /> Imprimir</Button>
            {can('produccion.leer') && onOpenProduccion && (
              <Button size="sm" className="h-9 gap-1.5" onClick={onOpenProduccion}><LayoutGrid className="h-4 w-4" /> Producción</Button>
            )}
          </>}
        />
        <EntregaDialog target={entrega} onOpenChange={(o) => { if (!o) setEntrega(null); }} onConfirm={onDeliverUnits} />
      </>
    );
  }

  return (
    // Con el panel abierto (vistazo), la lista se recorre a la izquierda para quedar completa junto a él y seguir a un clic.
    <div className={cn('flex min-h-0 flex-1 flex-col', !esPagina && !!selected && 'lg:pr-[480px]')}>
      <Helmet>
        <title>Órdenes de trabajo · Mancilla InovvaTech</title>
        <meta
          name="description"
          content="Gestión administrativa de órdenes de trabajo del laboratorio dental: estados generales, búsqueda, filtros, exportación y monto y saldo por orden."
        />
      </Helmet>

      <div className="kanban-scroll min-h-0 flex-1 overflow-y-auto px-3 py-3 sm:px-6 sm:py-4">
        {/* Rediseño de Órdenes (maqueta v2 aprobada por David, 2026-11-27). Arriba: «Nueva orden» y la búsqueda. Debajo, en una
            tarjeta: los estados como pestañas, una fila de filtros con nombre (Tipo, Prioridad, Más filtros), «Sin avance», «Resumen»
            y «Actualizar», y la frase de qué se está mostrando con «Quitar filtros». */}
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          {captura.puedeCapturar && (
            <Button className="h-10 shrink-0 gap-1.5 px-4 text-sm font-semibold" onClick={handleNewOrder}>
              <Plus className="h-4 w-4" />
              Nueva orden
            </Button>
          )}
          <div className="relative min-w-0 flex-1 sm:max-w-xl">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar orden, paciente o dentista…"
              className="h-10 bg-card pl-9 text-sm"
            />
          </div>
        </div>

        <div className="mt-3 rounded-xl border bg-card sm:mt-4">
          {/* Estados como pestañas de carpeta; un contador en cero se ve en gris. */}
          <div className="flex items-end gap-1 overflow-x-auto border-b px-3 pt-2 no-scrollbar" role="group" aria-label="Estado de la orden">
            {tabsVisibles.map((t) => {
              const activa = tab === t.id;
              const n = counts[t.id] ?? 0;
              return (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={activa}
                  onClick={() => { setTab(t.id); if (onClearSummaryFilter) onClearSummaryFilter(); }}
                  className={cn(
                    '-mb-px flex shrink-0 items-center whitespace-nowrap rounded-t-lg border border-b-0 px-3 py-2 text-[13px] font-medium transition-colors',
                    activa
                      ? 'border-border bg-background text-primary shadow-[inset_0_2px_0_hsl(var(--primary))]'
                      : 'border-transparent text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                  )}
                >
                  {t.label}
                  <span
                    className={cn(
                      'ml-1.5 rounded-full px-1.5 py-0.5 font-mono text-xs font-semibold',
                      activa ? 'bg-primary text-primary-foreground' : n > 0 ? 'bg-muted text-foreground' : 'bg-transparent text-muted-foreground',
                    )}
                  >
                    {n}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Fila de filtros */}
          <div className="flex flex-wrap items-center gap-2 px-3 py-2.5">
            <Select value={category} onValueChange={setCategory}>
              <SelectTrigger className="h-9 w-auto shrink-0 gap-1.5 bg-card text-[13px]" aria-label="Tipo de trabajo">
                <span className="text-muted-foreground">Tipo:</span>
                <span className={cn('font-semibold', category !== 'all' && 'text-primary')}>{CATEGORY_TABS.find((c) => c.id === category)?.label ?? 'Todos'}</span>
              </SelectTrigger>
              <SelectContent>
                {CATEGORY_TABS.map((c) => (
                  <SelectItem key={c.id} value={c.id}>{c.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select value={priority} onValueChange={setPriority}>
              <SelectTrigger className="h-9 w-auto shrink-0 gap-1.5 bg-card text-[13px]" aria-label="Prioridad">
                <span className="text-muted-foreground">Prioridad:</span>
                <span className={cn('font-semibold', priority !== 'all' && 'text-primary')}>{priority === 'all' ? 'Toda' : PRIORITIES[priority]?.label}</span>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Toda prioridad</SelectItem>
                {PRIORITY_ORDER.map((p) => (
                  <SelectItem key={p} value={p}>
                    <span className="flex items-center gap-2">
                      <span className={cn('h-2 w-2 rounded-full', PRIORITIES[p].dot)} />
                      {PRIORITIES[p].label}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Popover open={filtersOpen} onOpenChange={setFiltersOpen}>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  aria-label="Filtros adicionales"
                  className={cn('h-9 shrink-0 gap-1.5 bg-card text-[13px]', extraFiltersCount > 0 && 'border-primary/40 text-primary')}
                >
                  <SlidersHorizontal className="h-4 w-4" />
                  Más filtros
                  {extraFiltersCount > 0 && (
                    <span className="ml-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-xs font-semibold text-primary-foreground">
                      {extraFiltersCount}
                    </span>
                  )}
                </Button>
              </PopoverTrigger>
              <PopoverContent align="start" className="w-72 p-0">
                <FiltersBody />
              </PopoverContent>
            </Popover>

            {/* D2 (b): órdenes aprobadas con reservas que llevan los días configurados sin avance. */}
            {can('ordenes.revisar', 'ordenes.cancelar') && (
              <Button size="sm" variant="outline" className="h-9 shrink-0 gap-1.5 border-amber-300 bg-amber-50 text-[13px] text-amber-900 hover:bg-amber-100" onClick={() => setSinAvance(true)} data-testid="abrir-sin-avance">
                <Hourglass className="h-4 w-4" /> Sin avance
              </Button>
            )}

            <div className="ml-auto flex items-center gap-2">
              <ResumenOrdenes summary={ordersSummary} calculadoEn={calculadoEn} estadoActivo={tab}
                onElegir={(key) => { setTab(key); if (onClearSummaryFilter) onClearSummaryFilter(); }} />
              <Button variant="ghost" size="sm" className="h-9 shrink-0 gap-1.5 px-2.5 text-[13px] text-muted-foreground" onClick={retry}
                title={horaFoto ? `Corte ${hora(horaFoto)}` : 'Actualizar'} aria-label="Actualizar">
                <RefreshCw className={cn('h-4 w-4', refreshing && 'animate-spin')} />
                {pagina.cut?.calculado_en && <ActualizadoHace iso={pagina.cut.calculado_en} className="hidden md:inline" />}
              </Button>
            </div>
          </div>

          {/* Qué se está mostrando, en palabras. */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t bg-muted/30 px-4 py-2 text-[13px]" data-testid="ordenes-mostrando">
            {tab === 'all' && !hasActiveFilters ? (
              <span className="text-muted-foreground">
                Mostrando las {pagina.data?.total ?? 0} {pagina.data?.total === 1 ? 'orden' : 'órdenes'}
              </span>
            ) : (
              <span>
                <span className="text-muted-foreground">Mostrando: </span>
                <span className="font-semibold">
                  {[
                    activeTabLabel,
                    category !== 'all' ? CATEGORY_TABS.find((c) => c.id === category)?.label : null,
                    priority !== 'all' ? `Prioridad ${PRIORITIES[priority]?.label?.toLowerCase()}` : null,
                    search.trim() ? `«${search.trim()}»` : null,
                    extraFiltersCount - (priority !== 'all' ? 1 : 0) > 0 ? `${extraFiltersCount - (priority !== 'all' ? 1 : 0)} filtro(s) más` : null,
                  ].filter(Boolean).join(' · ')}
                </span>
              </span>
            )}
            {(tab !== 'all' || hasActiveFilters) && (
              <button type="button" className="font-medium text-primary underline-offset-2 hover:underline"
                onClick={() => { clearFilters(); setTab('all'); if (onClearSummaryFilter) onClearSummaryFilter(); }}>
                Quitar filtros
              </button>
            )}
          </div>
        </div>
        <OrdenesSinAvance open={sinAvance} onOpenChange={setSinAvance} onAbrir={(folio) => { setSinAvance(false); abrir(folio); }} />

        {/* ───────── Encabezado del listado + acciones de exportación ───────── */}
        {(doctor !== 'all' || clinica !== 'all') && (
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900 sm:mt-4">
            <span className="font-medium">Filtro activo:</span>
            {doctor !== 'all' && <span>Dentista · {doctores.find((d) => d.id === doctor)?.label || 'seleccionado'}</span>}
            {clinica !== 'all' && (
              <span>
                Clínica · {clinicasFiltro.find((c) => c.id === clinica)?.label || 'seleccionada'}
              </span>
            )}
            <button type="button" onClick={clearFilters} className="ml-auto font-medium text-sky-700 underline-offset-2 hover:underline">
              Quitar filtro
            </button>
          </div>
        )}

        <div className={`flex items-center justify-between gap-2 rounded-t-xl border border-b-0 bg-card px-4 py-2.5 ${doctor !== 'all' || clinica !== 'all' ? 'mt-2' : 'mt-3 sm:mt-4'}`}>
          <p className="text-xs font-semibold">
            {tab === 'borradores'
              ? `${counts.borradores} ${counts.borradores === 1 ? 'borrador' : 'borradores'}`
              : tab === 'por-aceptar'
              ? `${porAceptar.total} por aceptar`
              : `${pagina.data?.total ?? 0} ${pagina.data?.total === 1 ? 'orden' : 'órdenes'}`}
            <span className="ml-1.5 font-normal text-muted-foreground">· {activeTabLabel}</span>
            {pedirPorDecidir && (
              <span className="ml-1.5 font-normal text-muted-foreground" data-testid="por-decidir-sin-ventana">
                · todas las por decidir, también las canceladas hace más de 60 días
              </span>
            )}
          </p>
          <div className="flex items-center gap-1">
            {/* Alternar vista: tabla / tarjetas */}
            <div className="flex items-center rounded-full border bg-card p-0.5" role="group" aria-label="Alternar vista">
              <button
                type="button"
                onClick={() => setViewMode('table')}
                aria-label="Vista tabla"
                aria-pressed={viewMode === 'table'}
                className={cn(
                  'flex h-6 w-7 items-center justify-center rounded-full transition-colors',
                  viewMode === 'table'
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
              >
                <Table2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('cards')}
                aria-label="Vista tarjetas"
                aria-pressed={viewMode === 'cards'}
                className={cn(
                  'flex h-6 w-7 items-center justify-center rounded-full transition-colors',
                  viewMode === 'cards'
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
              >
                <Trello className="h-3.5 w-3.5" />
              </button>
            </div>
            {/* AUD-125: debajo de 1440 px, «Columnas» muestra u oculta las columnas que no son fijas (solo en la vista tabla). */}
            {viewMode === 'table' && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="sm" data-testid="ordenes-columnas"
                    className="hidden h-7 gap-1.5 px-2 text-xs text-muted-foreground md:inline-flex min-[1440px]:hidden">
                    <Columns3 className="h-3.5 w-3.5" />
                    Columnas
                    {/* Solo cuenta las que esta sesión puede ver: una de dinero recordada de antes no suma sin economía (DEC-5). */}
                    {elegidasVisibles > 0 && <span className="rounded-full bg-muted px-1.5 font-mono text-xs text-foreground">+{elegidasVisibles}</span>}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-60">
                  <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
                    Folio, Trabajo, Clínica, Estado, Fecha compromiso, Ingreso{economia ? ' y Cobranza' : ''} siempre se ven. Muestra también:
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  {columnasOpcionales(economia).map((c) => (
                    <DropdownMenuCheckboxItem key={c.id} checked={columnasElegidas.includes(c.id)} data-testid={`ordenes-columna-${c.id}`}
                      onSelect={(e) => e.preventDefault()} onCheckedChange={() => alternarColumna(c.id)}>
                      {c.label}
                    </DropdownMenuCheckboxItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" className="h-7 gap-1.5 px-2 text-xs text-muted-foreground">
                  <FileText className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Exportar</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => handleExport('PDF')} data-testid="ordenes-imprimir-listado">
                  <Printer className="mr-2 h-4 w-4" /> {exportaPacientes ? 'Imprimir / PDF (filtro actual)' : 'Imprimir / PDF (filtro actual, sin paciente)'}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => handleExport('Excel')} data-testid="ordenes-exportar-csv">
                  <FileText className="mr-2 h-4 w-4" /> {exportaPacientes ? 'Exportar CSV (Excel)' : 'Exportar CSV (Excel, sin paciente)'}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            {/* AUD-65: DashboardPage solo pasa onOpenProduccion a quien puede abrir Producción. */}
            {onOpenProduccion && (
              <Button
                variant="ghost"
                size="sm"
                className="h-7 gap-1.5 px-2 text-xs text-muted-foreground"
                onClick={onOpenProduccion}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                <span className="hidden md:inline">Ver tablero de producción</span>
              </Button>
            )}
          </div>
        </div>

        {aparte ? (
        <div className="flex flex-wrap items-center justify-end gap-2 border bg-card px-4 py-2 text-xs">
          {tab === 'borradores'
            ? <Button size="sm" variant="outline" onClick={borradores.reload} disabled={borradores.loading}>Actualizar borradores</Button>
            : <Button size="sm" variant="outline" onClick={porAceptar.recargar} disabled={porAceptar.loading}>Actualizar por aceptar</Button>}
        </div>
        ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 border bg-card px-4 py-2 text-xs" aria-label="Paginación de órdenes">
          <span className="flex flex-wrap items-center gap-x-2">
            <span>{pagina.data ? `Página ${pagina.index + 1} · ${lista.length} de ${pagina.data.total} · Corte ${hora(horaFoto)}` : 'Consultando órdenes…'}</span>
            {pagina.data && <ActualizadoHace iso={pagina.cut?.calculado_en} segundos className="text-muted-foreground" />}
          </span>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={pagina.previous} disabled={loading || pagina.index === 0}>Anterior</Button>
            <Button size="sm" variant="outline" onClick={pagina.next} disabled={loading || !pagina.data?.next_cursor}>Siguiente</Button>
            <Button size="sm" variant="outline" onClick={retry} disabled={loading}>Actualizar listado</Button>
          </div>
          {pagina.error && <p role="alert">{describeError(pagina.error)}</p>}
        </div>
        )}

        {/* ───────── Cuerpo del listado ───────── */}
        <div className="overflow-hidden rounded-b-xl border bg-card">
          {/* Estado de error */}
          {tab === 'borradores' ? (
            <BorradoresLista consulta={borradores} />
          ) : tab === 'por-aceptar' ? (
            <PorAceptarLista consulta={porAceptar} />
          ) : error ? (
            <div className="flex min-h-[260px] flex-col items-center justify-center px-6 py-10 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border bg-background text-red-700">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <p className="mt-4 text-sm font-semibold">No se pudieron cargar las órdenes</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Revisa tu conexión e inténtalo de nuevo.
              </p>
              <Button variant="outline" size="sm" className="mt-4 gap-1.5" onClick={retry}>
                <RotateCcw className="h-3.5 w-3.5" /> Reintentar
              </Button>
            </div>
          ) : loading && !pagina.data ? (
            /* Estado de carga (LIS-30: al releer la misma lista, la página que se ve se queda hasta que llega la nueva) */
            <div className="divide-y">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="flex items-center gap-3 px-4 py-3">
                  <div className="h-3 w-16 animate-pulsa rounded bg-muted" />
                  <div className="h-3 w-28 animate-pulsa rounded bg-muted" />
                  <div className="ml-auto h-3 w-20 animate-pulsa rounded bg-muted" />
                </div>
              ))}
            </div>
          ) : filtered.length === 0 ? (
            /* Estado vacío (H-113 y AUD-19): laboratorio sin órdenes, filtros sin coincidencias o estado general sin órdenes. */
            vacio === 'sin-ordenes' ? (
              <div className="flex min-h-[260px] flex-col items-center justify-center px-6 py-10 text-center" data-testid="ordenes-vacio-sin-ordenes">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border bg-background text-muted-foreground">
                  <FileText className="h-5 w-5" />
                </div>
                <p className="mt-4 text-sm font-semibold">Todavía no hay órdenes</p>
                <p className="mt-1 text-xs text-muted-foreground">No hay órdenes en curso ni entregadas o canceladas en los últimos 60 días.</p>
                <AvisoDatosLaboratorio testId="aviso-datos-ordenes" className="mt-4 max-w-xl text-left"
                  mientras="no hay para quién ni qué capturar, y esta lista sigue vacía.">
                  Para recibir órdenes hacen falta los clientes del laboratorio (dentistas y clínicas) y su catálogo de trabajos; para
                  incorporarlas a Producción, la ruta de cada trabajo.
                </AvisoDatosLaboratorio>
                <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                  {captura.puedeCapturar && (
                    <Button size="sm" className="gap-1.5" onClick={handleNewOrder}><Plus className="h-3.5 w-3.5" /> Nueva orden</Button>
                  )}
                  {onOpenConfiguracion && (
                    <Button variant="outline" size="sm" className="gap-1.5" onClick={onOpenConfiguracion} data-testid="ordenes-vacio-configuracion">
                      Ir a Configuración <ChevronRight className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              </div>
            ) : vacio === 'sin-recientes' ? (
              // H-113 (restos de la etapa 6): el laboratorio sí tiene órdenes, pero ninguna en curso ni cerrada en los últimos 60 días.
              <div className="flex min-h-[260px] flex-col items-center justify-center px-6 py-10 text-center" data-testid="ordenes-vacio-sin-recientes">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border bg-background text-muted-foreground">
                  <FileText className="h-5 w-5" />
                </div>
                <p className="mt-4 text-sm font-semibold">No hay órdenes recientes</p>
                <p className="mt-1 max-w-md text-xs text-muted-foreground">
                  Ninguna orden está en curso, y ninguna se entregó o canceló en los últimos 60 días. Las anteriores no se muestran en esta lista.
                </p>
                {captura.puedeCapturar && (
                  <Button size="sm" className="mt-4 gap-1.5" onClick={handleNewOrder}><Plus className="h-3.5 w-3.5" /> Nueva orden</Button>
                )}
              </div>
            ) : vacio === 'estado-vacio' ? (
              <div className="flex min-h-[260px] flex-col items-center justify-center px-6 py-10 text-center" data-testid="ordenes-vacio-estado">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border bg-background text-muted-foreground">
                  <SearchX className="h-5 w-5" />
                </div>
                <p className="mt-4 text-sm font-semibold">No hay órdenes en «{ESTADO_GENERAL_TABS.find((t) => t.id === tab)?.label ?? tab}»</p>
                <p className="mt-1 text-xs text-muted-foreground">Ninguna orden de la lista está en ese estado general.</p>
                <Button variant="outline" size="sm" className="mt-4 gap-1.5" onClick={() => { setTab('all'); onClearSummaryFilter?.(); }}>
                  <RotateCcw className="h-3.5 w-3.5" /> Ver todas
                </Button>
              </div>
            ) : (
              <div className="flex min-h-[260px] flex-col items-center justify-center px-6 py-10 text-center" data-testid="ordenes-vacio-filtros">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border bg-background text-muted-foreground">
                  <SearchX className="h-5 w-5" />
                </div>
                <p className="mt-4 text-sm font-semibold">Ninguna orden coincide con los filtros</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Ajusta la búsqueda, cambia de estado general o limpia los filtros.
                </p>
                <Button variant="outline" size="sm" className="mt-4 gap-1.5" onClick={clearFilters}>
                  <RotateCcw className="h-3.5 w-3.5" /> Limpiar filtros
                </Button>
              </div>
            )
          ) : viewMode === 'cards' ? (
            <OrderCardGrid orders={filtered} onSelect={setSelectedId} materialMap={materialMap} umbralPorAceptar={umbralPorAceptar} />
          ) : (
            <>
              {/* ── Tabla de escritorio (md+) ── */}
              <div className="hidden md:block">
                <div className="kanban-col-scroll max-h-[calc(100dvh-22rem)] overflow-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="hover:bg-transparent">
                        {/* AUD-125: cada columna con su clase de columnas.js (fija, elegida u oculta hasta 1440 px). */}
                        <TableHead className={col('folio', 'w-[88px]')} data-columna="folio">Orden</TableHead>
                        <TableHead className={col('paciente')} data-columna="paciente">Paciente</TableHead>
                        <TableHead className={col('trabajo')} data-columna="trabajo">Trabajo</TableHead>
                        <TableHead className={col('up')} data-columna="up">UP</TableHead>
                        <TableHead className={col('dentista')} data-columna="dentista">Dentista</TableHead>
                        <TableHead className={col('clinica')} data-columna="clinica">Clínica</TableHead>
                        <TableHead className={col('tipo')} data-columna="tipo">Tipo</TableHead>
                        <TableHead className={col('estado')} data-columna="estado">Estado general</TableHead>
                        <TableHead className={col('compromiso')} data-columna="compromiso">Fecha compromiso</TableHead>
                        {economia && <TableHead className={col('cobranza')} data-columna="cobranza">Cobranza</TableHead>}
                        <TableHead className={col('materiales')} data-columna="materiales">Materiales</TableHead>
                        {economia && <TableHead className={col('monto', 'text-right')} data-columna="monto">Monto</TableHead>}
                        {economia && <TableHead className={col('saldo', 'text-right')} data-columna="saldo">Saldo</TableHead>}
                        <TableHead className={col('ingreso')} data-columna="ingreso">Ingreso</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filtered.map((o) => {
                        const eg = ESTADOS_GENERALES[o.estadoGeneral];
                        const ad = adminDe(o);
                        const pr = PRIORITIES[o.priority];
                        return (
                          <TableRow
                            key={o.id}
                            className="cursor-pointer text-xs"
                            onClick={() => setSelectedId(o.id)}
                          >
                            <TableCell className={col('folio', 'font-mono font-semibold')}><span className="inline-flex items-center gap-1.5">{o.code}{marcaChat(o.id)}</span></TableCell>
                            <TableCell className={col('paciente')}>
                              <div className="flex items-center gap-1.5">
                                <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', pr.dot)} title={`Prioridad ${pr.label}`} />
                                <span className="font-medium text-foreground">{o.patient}</span>
                              </div>
                            </TableCell>
                            <TableCell className={col('trabajo', 'max-w-[220px] text-muted-foreground')}>
                              <span className="line-clamp-1">{o.work}</span>
                            </TableCell>
                            <TableCell className={col('up')}>
                              <PuCell units={unitsByOrder[o.id]} total={o.unidades} />
                            </TableCell>
                            <TableCell className={col('dentista', 'text-muted-foreground')}>
                              <span className="inline-flex items-center gap-1.5">
                                <Stethoscope className="h-3 w-3 shrink-0" />
                                <span className="line-clamp-1">{o.doctor}</span>
                              </span>
                            </TableCell>
                            <TableCell className={col('clinica')}>
                              <ClinicaCell order={o} />
                            </TableCell>
                            <TableCell className={col('tipo')}>
                              <SpecialtyBadge category={o.category} />
                            </TableCell>
                            <TableCell className={col('estado')}>
                              <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium', eg.chip)}>
                                <span className={cn('h-1.5 w-1.5 rounded-full', eg.dot)} />
                                {etiquetaEstadoGeneral(o)}
                              </span>
                            </TableCell>
                            <TableCell className={col('compromiso', 'whitespace-nowrap font-mono text-muted-foreground')} data-testid="orden-compromiso">
                              {o.committedDueDate ? fecha(o.committedDueDate, { tabla: true }) : '—'}
                              <MarcaPlazo order={o} umbral={umbralPorAceptar} className="mt-1 flex" />
                            </TableCell>
                            {economia && (
                              <TableCell className={col('cobranza')}>
                                <ChipCobranza ad={ad} className="px-2 py-0.5 text-xs" data-testid="orden-cobranza" />
                              </TableCell>
                            )}
                            <TableCell className={col('materiales')}>
                              {materialMap[o.code]?.estado
                                ? <MaterialStatusChip estado={materialMap[o.code].estado} />
                                : <span className="text-muted-foreground" title="No aplica: la orden está entregada o cancelada (su detalle muestra el estado de materiales)" data-testid="orden-materiales-no-aplica">—</span>}
                            </TableCell>
                            {economia && (
                              <TableCell className={col('monto', 'text-right font-mono font-medium')}>
                                {o.monto != null ? formatCurrency(o.monto) : <span className="text-muted-foreground">—</span>}
                              </TableCell>
                            )}
                            {economia && (
                              <TableCell className={col('saldo', 'text-right font-mono')}>
                                {o.saldo > 0 ? (
                                  <span className={saldoClase(o, 'font-semibold text-red-700') || 'text-foreground'}>
                                    {formatCurrency(o.saldo)}
                                  </span>
                                ) : (
                                  <span className="text-muted-foreground">—</span>
                                )}
                              </TableCell>
                            )}
                            <TableCell className={col('ingreso', 'whitespace-nowrap text-muted-foreground')}>{o.entered}</TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              </div>

              {/* ── Tarjetas móviles (< md) ── */}
              <div className="divide-y md:hidden">
                {filtered.map((o) => {
                  const eg = ESTADOS_GENERALES[o.estadoGeneral];
                  const ad = adminDe(o);
                  const pr = PRIORITIES[o.priority];
                  const progress = stationProgress(o.station);
                  return (
                    <div
                      key={o.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => setSelectedId(o.id)}
                      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelectedId(o.id); } }}
                      className="flex flex-col gap-2 px-4 py-3 active:bg-muted/60"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className={cn('h-2 w-2 shrink-0 rounded-full', pr.dot)} title={`Prioridad ${pr.label}`} />
                          <span className="font-mono text-xs font-semibold">{o.code}</span>
                          {marcaChat(o.id)}
                          <SpecialtyBadge category={o.category} />
                        </div>
                        {/* Menú de tres puntos — acciones secundarias */}
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button
                              type="button"
                              onClick={(e) => e.stopPropagation()}
                              className="-mr-1.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted"
                              aria-label="Acciones de la orden"
                            >
                              <MoreVertical className="h-4 w-4" />
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
                            <DropdownMenuItem onClick={() => setSelectedId(o.id)}>
                              <FileText className="mr-2 h-4 w-4" /> Ver detalle
                            </DropdownMenuItem>
                            {/* AUD-65: solo si la sesión puede abrir Producción (DashboardPage no pasa onOpenProduccion sin ella). */}
                            {onOpenProduccion && (
                              <DropdownMenuItem onClick={() => onOpenProduccion()}>
                                <LayoutGrid className="mr-2 h-4 w-4" /> Ver en producción
                              </DropdownMenuItem>
                            )}
                            {puedeDuplicar(o) && (
                              <DropdownMenuItem onClick={() => handleDuplicate(o)}>
                                <Copy className="mr-2 h-4 w-4" /> Duplicar orden
                              </DropdownMenuItem>
                            )}
                            <DropdownMenuItem onClick={async () => {try {const data=await api(`/produccion/ordenes/${o.id}/unidades`); imprimirOrden(o,data.items);} catch(error) {toast.error(describeError(error));}}}>
                              <Printer className="mr-2 h-4 w-4" /> Imprimir
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>

                      <div>
                        <p className="text-sm font-medium text-foreground">{o.patient}</p>
                        <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">{o.work}</p>
                      </div>

                      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <Stethoscope className="h-3 w-3 shrink-0" />
                        <span className="line-clamp-1">{o.doctor}</span>
                      </div>

                      <ClinicaCell order={o} compact />

                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium', eg.chip)}>
                          <span className={cn('h-1.5 w-1.5 rounded-full', eg.dot)} />
                          {etiquetaEstadoGeneral(o)}
                        </span>
                        {economia && (
                          <ChipCobranza ad={ad} className="px-2 py-0.5 text-xs" data-testid="movil-cobranza" />
                        )}
                        <MarcaPlazo order={o} umbral={umbralPorAceptar} />
                      </div>

                      {/* Estado de materiales */}
                      {materialMap[o.code]?.tieneMateriales && (
                        <MaterialStatusChip estado={materialMap[o.code].estado} />
                      )}

                      {/* Progreso productivo */}
                      <div>
                        <div className="flex items-center justify-between text-xs text-muted-foreground">
                          <span>Progreso · {stationLabel(o.station)}</span>
                          <span className="font-medium">{progress}%</span>
                        </div>
                        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
                          <div className="h-full rounded-full bg-primary" style={{ width: `${progress}%` }} />
                        </div>
                      </div>

                      {/* Monto y saldo (solo con permiso de economía) */}
                      {economia && <div className="flex items-center justify-between border-t pt-2">
                        <div>
                          <p className="text-xs text-muted-foreground">Monto</p>
                          <p className="font-mono text-xs font-medium">{o.monto != null ? formatCurrency(o.monto) : '—'}</p>
                        </div>
                        <div className="text-right">
                          <p className="text-xs text-muted-foreground">Saldo</p>
                          {o.saldo > 0 ? (
                            <p className={cn('font-mono text-xs font-medium', saldoClase(o, 'text-red-700'))}>
                              {formatCurrency(o.saldo)}
                            </p>
                          ) : (
                            <p className="font-mono text-xs text-muted-foreground">—</p>
                          )}
                        </div>
                        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                      </div>}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>

        <p className="mt-3 text-xs text-muted-foreground">
          Entregado ≠ pagado · saldo de cuentas por cobrar, no conciliación contable.
        </p>
      </div>

      {/* ───────── Panel angosto de la orden (vistazo rápido; «Detalle completo» abre la página) ───────── */}
      {!esPagina && !!selected && (
        <Cajon onClose={cerrar} etiqueta={`Orden ${selected.code}`} tamano="angosto" testId="orden-panel" vistazo>
          <DetalleOrden
            order={selected}
            units={selectedUnits.data?.items || []}
            economia={economia}
            onClose={cerrar}
            onOpenProduccion={can('produccion.leer') ? onOpenProduccion : null}
            onDuplicate={puedeDuplicar(selected) ? handleDuplicate : null}
            onOpenCompleto={() => abrirPagina(selected.code)}
            onChanged={retry}
            onEntregar={abrirEntrega}
            umbralPorAceptar={umbralPorAceptar}
          />
        </Cajon>
      )}

      <EntregaDialog target={entrega} onOpenChange={(o) => { if (!o) setEntrega(null); }} onConfirm={onDeliverUnits} />
    </div>
  );
};

/* ───────── Vista de tarjetas tipo Trello ───────── */
const OrderCardGrid = ({ orders, onSelect, materialMap, umbralPorAceptar = null }) => (
  <div className="kanban-col-scroll max-h-[calc(100dvh-22rem)] overflow-auto p-3 sm:p-4">
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {orders.map((o) => {
        const eg = ESTADOS_GENERALES[o.estadoGeneral];
        const pr = PRIORITIES[o.priority];
        const progress = stationProgress(o.station);
        return (
          <button
            key={o.id}
            type="button"
            onClick={() => onSelect(o.id)}
            className="group flex flex-col gap-2.5 rounded-xl border bg-card p-3.5 text-left transition-all hover:border-primary/40 hover:shadow-sm active:scale-[0.99] focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {/* Encabezado: orden + estado general */}
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <span className={cn('h-2 w-2 shrink-0 rounded-full', pr.dot)} title={`Prioridad ${pr.label}`} />
                <span className="font-mono text-sm font-semibold text-foreground">{o.code}</span>
              </div>
              <span className={cn('inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium', eg.chip)}>
                <span className={cn('h-1.5 w-1.5 rounded-full', eg.dot)} />
                {etiquetaEstadoGeneral(o)}
              </span>
            </div>

            {/* Paciente + tratamiento */}
            <div className="min-w-0">
              <p className="line-clamp-1 text-sm font-medium text-foreground">{o.patient}</p>
              <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{o.work}</p>
            </div>

            {/* Dentista + clínica */}
            <div className="space-y-1.5 text-xs">
              <div className="flex items-center gap-1.5 text-muted-foreground">
                <Stethoscope className="h-3 w-3 shrink-0" />
                <span className="line-clamp-1">{o.doctor}</span>
              </div>
              <ClinicaCell order={o} compact />
            </div>

            {/* Especialidad + fecha */}
            <div className="flex flex-wrap items-center gap-1.5">
              <SpecialtyBadge category={o.category} />
              <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                <CalendarDays className="h-3 w-3" />
                {o.entered}
              </span>
              <MarcaPlazo order={o} umbral={umbralPorAceptar} />
            </div>

            {/* Estado de materiales */}
            {materialMap[o.code]?.tieneMateriales && (
              <MaterialStatusChip estado={materialMap[o.code].estado} />
            )}

            {/* Progreso productivo */}
            <div className="mt-auto">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span className="line-clamp-1">{stationLabel(o.station)}</span>
                <span className="font-medium">{progress}%</span>
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
                <div className="h-full rounded-full bg-primary transition-all group-hover:bg-primary/90" style={{ width: `${progress}%` }} />
              </div>
            </div>
          </button>
        );
      })}
    </div>
  </div>
);

/* ───────── Unidades de Producción de la orden (celda compacta) ───────── */
const PuCell = ({ units = [], total = units.length }) => {
  if (!total) return <span className="text-muted-foreground">—</span>;
  const live = units.filter((u) => !u.delivered);
  const worst = live.find((u) => u.sla === 'incumplido') ? 'incumplido' : live.find((u) => u.sla === 'en-riesgo') ? 'en-riesgo' : null;
  return (
    <span className="inline-flex items-center gap-1.5" title={units.length ? units.map((u) => `${u.id} · ${u.tipo}`).join('\n') : 'Consulta el detalle para ver las UP y su riesgo de entrega'}>
      <span className="rounded-full border bg-card px-1.5 py-0.5 font-mono text-xs font-semibold">{total} UP</span>
      {worst && <span className={cn('h-1.5 w-1.5 rounded-full', worst === 'incumplido' ? 'bg-red-500' : 'bg-amber-500')} title={`Riesgo de entrega: ${worst}`} />}
    </span>
  );
};

/* ───────── Detalle de orden (drawer) ───────── */
const DetalleOrden = ({ order, units = [], economia, onClose, onOpenProduccion, onDuplicate, onOpenCompleto, onChanged, onEntregar, umbralPorAceptar = null }) => {
  const eg = ESTADOS_GENERALES[order.estadoGeneral];
  const ad = adminDe(order);
  const pr = PRIORITIES[order.priority];
  const progress = stationProgress(order.station);

  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 items-start gap-2 border-b px-4 py-3 text-left">
        <div className="min-w-0 flex-1">
          <h3 className="flex items-center gap-2 text-base font-semibold">
            <span className={cn('h-2 w-2 shrink-0 rounded-full', pr.dot)} />
            <span className="font-mono">{order.code}</span>
          </h3>
          <p className="truncate text-xs text-muted-foreground">{order.patient} · {order.work}</p>
        </div>
        <BotonDetalleCompleto onClick={onOpenCompleto} />
        <Button variant="ghost" size="sm" className="h-8 w-8 shrink-0 p-0" onClick={onClose} aria-label="Cerrar"><X className="h-4 w-4" /></Button>
      </div>

      <div className="kanban-col-scroll flex-1 overflow-y-auto px-4 py-4">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-medium', eg.chip)}>
            <span className={cn('h-1.5 w-1.5 rounded-full', eg.dot)} />{etiquetaEstadoGeneral(order)}
          </span>
          <BotonAprobarOrden order={order} onChanged={onChanged} />
          {economia && (
            <ChipCobranza ad={ad} className="px-2.5 py-1 text-xs" data-testid="detalle-cobranza" />
          )}
          <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-medium', pr.chip)}>
            <span className={cn('h-1.5 w-1.5 rounded-full', pr.dot)} />{pr.label}
          </span>
          <SpecialtyBadge category={order.category} size="md" />
        </div>

        <div className="mt-3"><AccionesOrden order={order} onChanged={onChanged} onEntregar={onEntregar} compact /></div>

        <div className="mt-4">
          <div className="flex items-center justify-between text-xs">
            <span className="text-muted-foreground">Progreso productivo</span>
            <span className="font-medium">{progress}%</span>
          </div>
          <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full bg-primary" style={{ width: `${progress}%` }} />
          </div>
          <p className="mt-1.5 text-xs text-muted-foreground" data-testid="orden-progreso-texto">
            {order.station === 'cancelada'
              ? `Orden cancelada${order.unitsCancelled ? `: ${order.unitsCancelled} unidad(es) cancelada(s), con su historia` : ''}. Ya no avanza.`
              : `Estación menos avanzada · ${stationLabel(order.station)}`}
          </p>
        </div>

        <dl className="mt-4 divide-y rounded-xl border">
          <Fila icon={CircleDot} label="Paciente" value={order.patient} />
          <Fila icon={Stethoscope} label="Dentista solicitante" value={order.doctor} />
          <Fila icon={Building2} label="Cliente responsable" value={order.customerName || '—'} />
          <Fila icon={FileText} label="Trabajo" value={order.work} />
          <Fila icon={CalendarDays} label="Ingreso" value={order.entered} />
          <Fila icon={CalendarDays} label="Fecha deseada" value={order.requestedDueDate ? fecha(order.requestedDueDate) : 'Sin fecha'} />
          {order.receivedAt && <Fila icon={CalendarDays} label="Fecha de recepción" value={fechaHora(order.receivedAt)} />}
          <Fila icon={CalendarDays} label="Fecha compromiso" value={order.committedDueDate ? fecha(order.committedDueDate) : 'Se confirma al aprobar'} />
          {marcaPlazo(order, umbralPorAceptar) && (
            <Fila icon={marcaPlazo(order).tipo === 'atraso' ? AlertTriangle : Hourglass} label="Plazo"
              value={<MarcaPlazo order={order} umbral={umbralPorAceptar} />} />
          )}
        </dl>

        {units.length > 0 && (
          <div className="mt-4">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">Unidades de Producción · {units.length}</p>
              <span className="text-xs text-muted-foreground">Lo que fluye en Producción</span>
            </div>
            <ul className="mt-2 divide-y rounded-xl border">
              {units.map((u) => (
                <li key={u.id} className="flex items-center gap-2.5 px-3 py-2 text-xs">
                  <span className="font-mono font-semibold">{u.id}</span>
                  <span className="min-w-0 flex-1 truncate text-muted-foreground">{u.tipo}{u.detalle ? ` · ${u.detalle}` : ''}</span>
                  <span className="hidden text-xs text-muted-foreground sm:inline">{u.delivered ? 'Entregada' : u.pendiente ? 'Por incorporar' : flowStationLabel(u.station)}</span>
                  {!u.pendiente && <span className="hidden font-mono text-xs text-muted-foreground sm:inline" title="Tiempo de ciclo · espera">{fmtDays(u.leadTimeDays)} · {fmtHours(u.waitingHours)}</span>}
                  <SlaChip sla={u.sla} />
                </li>
              ))}
            </ul>
          </div>
        )}

        <RelacionClinica order={order} />

        {economia && (
          <dl className="mt-3 divide-y rounded-xl border">
            <Fila icon={Wallet} label="Monto" value={order.monto != null ? formatCurrency(order.monto) : 'Se congela al aprobar'} mono />
            <Fila icon={Wallet} label="Saldo por cobrar" value={order.saldo > 0 ? formatCurrency(order.saldo) : 'Sin saldo'} mono
              valueClass={order.saldo > 0 ? saldoClase(order, 'text-red-700 font-semibold') : undefined} />
            <Fila icon={Wallet} label="Cobranza" value={`${ad.label}${order.chargeFolio ? ` · ${order.chargeFolio}` : ''}${order.dueDate ? ` · vence ${fecha(order.dueDate)}` : ''}`} />
          </dl>
        )}

        <p className="mt-3 text-xs text-muted-foreground">Saldo de cuentas por cobrar, no conciliación contable.</p>
      </div>

      <PiePanel>
        {onDuplicate && (
          <Button variant="outline" size="sm" className="gap-1.5" onClick={() => onDuplicate(order)}>
            <Copy className="h-4 w-4" /> Duplicar
          </Button>
        )}
        <Button variant="outline" size="sm" className="gap-1.5" onClick={() => imprimirOrden(order, units)}>
          <Printer className="h-4 w-4" /> Imprimir
        </Button>
        {onOpenProduccion && (
          <Button size="sm" className="gap-1.5" onClick={onOpenProduccion}>
            <LayoutGrid className="h-4 w-4" /> Producción
          </Button>
        )}
      </PiePanel>
    </div>
  );
};

// Hoja de ruta, rama 1: días de atraso (siempre en alerta) o días en «Por aceptar» (en alerta solo si el laboratorio
// configuró un umbral y se alcanzó). Los días vienen del servidor; ver plazos.js.
const MarcaPlazo = ({ order, umbral = null, className }) => {
  const marca = marcaPlazo(order, umbral);
  if (!marca) return null;
  const Icono = marca.tipo === 'atraso' ? AlertTriangle : Hourglass;
  return (
    <span
      data-testid={marca.tipo === 'atraso' ? 'orden-dias-atraso' : 'orden-dias-por-aceptar'}
      data-alerta={marca.alerta ? 'si' : 'no'}
      className={cn('inline-flex w-fit items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 font-sans text-xs font-medium',
        marca.alerta ? 'border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-900 dark:bg-orange-950/40 dark:text-orange-300'
          : 'border-border bg-muted text-muted-foreground', className)}
    >
      <Icono className="h-3 w-3 shrink-0" />
      {marca.texto}
    </span>
  );
};

const Fila = ({ icon: Icon, label, value, mono, valueClass }) => (
  <div className="flex items-center justify-between gap-3 px-3 py-2.5">
    <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
      <Icon className="h-3.5 w-3.5 shrink-0" />
      {label}
    </div>
    <div className={cn('min-w-0 truncate text-right text-xs font-medium text-foreground', mono && 'font-mono', valueClass)}>
      {value}
    </div>
  </div>
);

/* Célula de cliente responsable (clínica o independiente) para tabla y tarjetas. */
const ClinicaCell = ({ order }) => {
  const en = enrichOrdenConClinica(order);
  if (!en.clinicaId) {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
        <Stethoscope className="h-3 w-3 shrink-0" />
        <span className="line-clamp-1">{order.customerName ? `Independiente · ${order.customerName}` : 'Cliente no indicado'}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs">
      <Building2 className="h-3 w-3 shrink-0 text-muted-foreground" />
      <span className="line-clamp-1 text-muted-foreground">{en.clinicaNombre}</span>
    </span>
  );
};

/* Relación comercial de la orden: cliente responsable explícito (nunca el paciente). */
const RelacionClinica = ({ order }) => {
  const en = enrichOrdenConClinica(order);
  return (
    <div className="mt-3 rounded-xl border bg-card p-3">
      <div className="flex items-center gap-1.5">
        {en.cuentaMatriz ? <ShieldCheck className="h-3.5 w-3.5 text-sky-700" /> : <Stethoscope className="h-3.5 w-3.5 text-muted-foreground" />}
        <h4 className="text-[12px] font-semibold text-foreground">Cliente responsable</h4>
      </div>
      <dl className="mt-2.5 grid gap-x-4 gap-y-2 sm:grid-cols-2">
        <div className="min-w-0">
          <dt className="text-xs uppercase tracking-wide text-muted-foreground">Cliente</dt>
          <dd className="mt-0.5 truncate text-[12px] text-foreground">{order.customerName || 'No indicado (orden heredada v1)'}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-xs uppercase tracking-wide text-muted-foreground">Tipo</dt>
          <dd className="mt-0.5 text-[12px] text-foreground">{en.cuentaMatriz ? 'Clínica' : en.origen === 'laboratorio' ? 'Laboratorio' : 'Dentista independiente'}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-xs uppercase tracking-wide text-muted-foreground">Dentista solicitante</dt>
          <dd className="mt-0.5 truncate text-xs text-foreground">{order.doctor}</dd>
        </div>
      </dl>
      <p className="mt-2.5 flex items-start gap-1.5 text-xs text-muted-foreground">
        <Lock className="mt-0.5 h-3 w-3 shrink-0" />
        Los importes los ven, del lado del cliente, el dentista independiente y el administrador de la clínica; en el laboratorio, quien tiene permiso de economía.
      </p>
    </div>
  );
};

export default OrdenesPage;
