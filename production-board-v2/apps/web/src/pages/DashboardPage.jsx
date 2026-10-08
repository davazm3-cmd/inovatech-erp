import { useMemo, useState } from 'react';
import { Helmet } from 'react-helmet';
import { toast } from 'sonner';
import { AlertTriangle, Loader2, RefreshCw } from 'lucide-react';
import { MODULES, pantallaInicio, mostrarEnlaceInventarios } from '@/lib/orderConfig';
import Sidebar, { SidebarContent } from '@/components/layout/Sidebar';
import TopBar from '@/components/layout/TopBar';
import ExecutiveBar from '@/components/layout/ExecutiveBar';
import AvisoEntorno from '@/components/layout/AvisoEntorno';
import OrdenesPage from '@/components/ordenes/OrdenesPage';
import ModulePlaceholder from '@/components/ModulePlaceholder';
import ProduccionPage from '@/components/produccion/ProduccionPage';
import InventariosPage from '@/components/inventarios/InventariosPage';
import FinanzasPage from '@/components/finanzas/FinanzasPage';
import LogisticaPage from '@/components/logistica/LogisticaPage';
import InteligenciaPage from '@/components/inteligencia/InteligenciaPage';
import EquiposPage from '@/components/equipos/EquiposPage';
import DentistasPage from '@/components/dentistas/DentistasPage';
import ConfiguracionPage from '@/components/configuracion/ConfiguracionPage';
import MiCuenta from '@/components/configuracion/MiCuenta';
import { InventariosProvider } from '@/components/inventarios/InventariosContext';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { useSession } from '@/lib/session';
import { useOperacion } from '@/lib/operacion';
import { describeError } from '@/lib/api';
import { useCommand } from '@/lib/useApi';
import { stationLabel } from '@/lib/flow';

// Comando sobre una Unidad de Producción con aviso del resultado. Los rechazos del servidor (revisión cambiada,
// calidad pendiente, permiso) se muestran tal cual y el tablero se vuelve a leer. `enviar` es el de useCommand: conserva la
// clave mientras el resultado sea incierto.
async function comandoUP(enviar, path, body, { ok, reload }) {
  try {
    const r = await enviar(path, body);
    if (ok) toast.success(typeof ok === 'function' ? ok(r) : ok);
    return r;
  } catch (e) {
    toast.error(describeError(e), { description: e.code === 'CALIDAD_PENDIENTE' ? 'La UP necesita una inspección aprobada para salir de Calidad.' : e.code === 'REVISION_CAMBIO' ? 'Otro usuario la movió; se actualizó el tablero.' : undefined });
    return null;
  } finally {
    reload();
  }
}

const DashboardPage = () => {
  const { enviarComando } = useCommand();
  const { can } = useSession();
  // Módulos visibles según los permisos de la sesión (presentación; el servidor autoriza cada consulta).
  const modules = useMemo(() => MODULES.filter((m) => can(...m.read)), [can]);
  // Pantalla de inicio (AUD-53: Finanzas › Nómina productiva para quien solo tiene «Pagos y costos»; para los demás, el primer
  // módulo visible). También es adonde se vuelve si el módulo pedido no es visible.
  const inicio = useMemo(() => pantallaInicio(can), [can]);
  const [activeModule, setActiveModuleRaw] = useState(() => inicio.module);
  const setActiveModule = (id) => setActiveModuleRaw(modules.some((m) => m.id === id) ? id : inicio.module);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  // Encabezado operacional: expandido al entrar, compacto al hacer scroll.
  const [headerCompact, setHeaderCompact] = useState(false);

  // Órdenes, Unidades de Producción, calidad y parámetros vienen del servidor; cada acción es un comando.
  const op = useOperacion(can);
  const { orders, flowModel, reload } = op;

  // Filtro rápido del sidebar contextual para Órdenes (estado general).
  const [summaryFilter, setSummaryFilter] = useState('all');
  // Navegación rápida desde el sidebar contextual hacia las vistas internas. Arranca con la pestaña de inicio, si la hay.
  const [quickNav, setQuickNav] = useState(() => (inicio.tab ? { module: inicio.module, key: inicio.tab, nonce: Date.now() } : null)); // { module, key, nonce }
  // Filtro cruzado Dentistas → Órdenes / Producción (doctor o clínica matriz, por UUID).
  const [orderFilter, setOrderFilter] = useState(null); // { doctorId?, clinicaId?, nonce }

  // Completar estación = avanzar al siguiente nodo de su ruta (el servidor aplica la compuerta de Calidad).
  const completeUnit = (unit, extra = {}) => comandoUP(enviarComando, `/produccion/unidades/${unit.uuid}/avance`, { expected_revision: unit.revision, ...extra }, {
    reload, ok: (r) => `${r.unit_code} → ${stationLabel(r.station)}`,
  });

  // Adelantar a una estación posterior (supervisión): exige motivo y nunca salta Calidad.
  const moveUnit = (unit, toNode, motivo) => comandoUP(enviarComando, `/produccion/unidades/${unit.uuid}/adelanto`, { expected_revision: unit.revision, to_node: toNode, motivo }, {
    reload, ok: (r) => `${r.unit_code} adelantada a ${stationLabel(r.station)}`,
  });

  // Regresar a un nodo anterior con tipo y causa; un retrabajo crea su registro en Calidad.
  const returnUnit = (unit, { toNode, tipo, causa, nota }) => comandoUP(enviarComando, `/produccion/unidades/${unit.uuid}/regreso`, { expected_revision: unit.revision, to_node: toNode, tipo, causa, nota: nota || null }, {
    reload, ok: (r) => `${r.unit_code} regresada a ${stationLabel(r.station)}${r.rework_code ? ` · retrabajo ${r.rework_code}` : ''}`,
  });

  // Iniciar trabajo en la estación (mide espera vs proceso).
  const startUnit = (unit) => comandoUP(enviarComando, `/produccion/unidades/${unit.uuid}/inicio`, { expected_revision: unit.revision }, {
    reload, ok: (r) => `${r.unit_code} iniciada en ${stationLabel(r.station)}`,
  });

  // Entrega al cliente de UP listas (todas las listas de la orden o las indicadas).
  const deliverUnits = (orderId, { unitIds, receivedBy, evidence }) => comandoUP(enviarComando, `/tablero/ordenes/${orderId}/entrega`, { unit_ids: unitIds, received_by: receivedBy, evidence: evidence || null }, {
    reload, ok: (r) => (r.order_delivered ? 'Orden entregada' : `${r.units.length} UP entregada(s)`),
  });

  // Barra ejecutiva → Torre de Control de Producción (pestaña según KPI).
  const handleExecutiveNav = (kpiId) => {
    const map = {
      throughput: 'analitica', otd: 'analitica', leadTime: 'analitica', flowEff: 'analitica',
      rework: 'retrabajos', wip: 'tablero', capacity: 'capacidad', slaRisk: 'riesgo-sla', constraint: 'restricciones',
      duwot: 'analitica', forecast: 'analitica',
    };
    if (!modules.some((m) => m.id === 'produccion')) return;
    setActiveModule('produccion');
    setMobileNavOpen(false);
    setQuickNav({ module: 'produccion', key: map[kpiId] || 'tablero', nonce: Date.now() });
  };

  // Navegación rápida contextual: una métrica del sidebar filtra o abre la vista correspondiente dentro del módulo.
  const handleQuickNav = (module, key) => {
    if (!key) {
      setQuickNav(null);
      return;
    }
    if (module === 'ordenes') {
      setSummaryFilter(key);
      setActiveModule('ordenes');
      setMobileNavOpen(false);
      return;
    }
    setActiveModule(module);
    setMobileNavOpen(false);
    setQuickNav({ module, key, nonce: Date.now() });
  };

  // Navegación entre módulos desde un módulo (p. ej. Equipos → Finanzas · Activos): abre el módulo y, si se indica,
  // la pestaña `key` mediante quickNav (cada página la aplica con setTab). `extra` lleva datos de contexto, como
  // `{customerId}` para abrir el estado de cuenta de un cliente concreto.
  const navegarA = (module, key, extra = null) => {
    setActiveModule(module);
    setMobileNavOpen(false);
    if (key) setQuickNav({ module, key, nonce: Date.now(), ...(extra || {}) });
  };
  // Órdenes y Producción → Inventarios › Consumo por UP (materiales del detalle de una orden y detalle de partida). AUD-54: sin
  // inventario.leer no se pasa y esos botones no se muestran.
  const abrirConsumoPU = mostrarEnlaceInventarios(can, 'consumo-pu')
    ? (contexto) => navegarA('inventarios', contexto ? 'consumo-pu' : null, contexto)
    : undefined;

  const handleSummaryFilter = (key) => {
    setSummaryFilter(key);
    setActiveModule('ordenes');
    setMobileNavOpen(false);
  };

  const activeModuleData = MODULES.find((m) => m.id === activeModule);
  const verFlujo = op.permisos.verProduccion;

  return (
    <InventariosProvider>
    <div className="flex h-[100dvh] overflow-hidden bg-background text-foreground">
      <Helmet>
        <title>LABDEN 2.0 · Sistema Operativo de Flujo · LAB INOVATECH</title>
        <meta
          name="description"
          content="LABDEN 2.0: sistema operativo de flujo para laboratorios dentales. Órdenes, Producción como Torre de Control (Tablero de Flujo, Capacidad, Restricciones, Riesgo de Entrega), Equipos, Logística, Inventarios, Finanzas, Inteligencia Operacional, Dentistas y Configuración."
        />
      </Helmet>

      <Sidebar
        activeModule={activeModule}
        orders={orders}
        flowModel={flowModel}
        summaryFilter={summaryFilter}
        onSummaryFilter={handleSummaryFilter}
        onQuickNav={handleQuickNav}
        quickNav={quickNav}
      />

      <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
        <SheetContent side="left" className="w-72 p-0">
          <SheetHeader className="sr-only">
            <SheetTitle>Panel del laboratorio</SheetTitle>
            <SheetDescription>Identidad y resumen operativo del laboratorio dental</SheetDescription>
          </SheetHeader>
          <SidebarContent
            activeModule={activeModule}
            orders={orders}
            flowModel={flowModel}
            summaryFilter={summaryFilter}
            onSummaryFilter={handleSummaryFilter}
            onQuickNav={handleQuickNav}
            quickNav={quickNav}
          />
        </SheetContent>
      </Sheet>

      <div className="flex min-w-0 flex-1 flex-col">
        <AvisoEntorno />
        <TopBar
          modules={modules}
          activeModule={activeModule}
          onModuleChange={setActiveModule}
          onOpenMobileNav={() => setMobileNavOpen(true)}
          onOpenCuenta={() => setActiveModuleRaw('cuenta')}
        />
        {verFlujo && (
          <ExecutiveBar kpis={flowModel.kpis} constraint={flowModel.constraint} onNavigate={handleExecutiveNav} compact={activeModule === 'produccion' && headerCompact} />
        )}
        {op.status === 'error' && (
          <div className="flex items-center gap-2 border-b border-red-200 bg-red-50 px-4 py-2 text-xs text-red-800">
            <AlertTriangle className="h-4 w-4" /> No se pudieron cargar los datos operativos: {describeError(op.error)}
            <Button size="sm" variant="outline" className="ms-auto h-7 gap-1" onClick={reload}><RefreshCw className="h-3.5 w-3.5" /> Reintentar</Button>
          </div>
        )}
        {op.configPendiente?.length > 0 && (
          <div className="border-b border-amber-200 bg-amber-50 px-4 py-1.5 text-[11px] text-amber-900">
            Configuración pendiente: {op.configPendiente.join(', ')}. Las métricas que dependen de ella no se calculan hasta configurarla.
          </div>
        )}
        {op.status === 'loading' ? (
          <div className="flex flex-1 items-center justify-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Cargando datos del laboratorio…</div>
        ) : activeModule === 'cuenta' ? (
          <MiCuenta onBack={() => setActiveModule(inicio.module)} />
        ) : activeModule === 'ordenes' ? (
          <OrdenesPage
            orders={orders}
            summaryFilter={summaryFilter}
            onClearSummaryFilter={() => setSummaryFilter('all')}
            onOpenProduccion={() => setActiveModule('produccion')}
            onOpenInventarios={abrirConsumoPU}
            orderFilter={orderFilter}
            onClearOrderFilter={() => setOrderFilter(null)}
            flowModel={flowModel}
            onReload={reload}
            loadedAt={op.loadedAt}
            refreshing={op.status === 'refreshing'}
            onDeliverUnits={deliverUnits}
          />
        ) : activeModule === 'produccion' ? (
          <ProduccionPage
            onBack={() => setActiveModule('ordenes')}
            quickNav={quickNav}
            orders={orders}
            flowModel={flowModel}
            onCompleteUnit={completeUnit}
            onMoveUnit={moveUnit}
            onReturnUnit={returnUnit}
            onStartUnit={startUnit}
            onDeliverUnits={deliverUnits}
            onReload={reload}
            headerCompact={headerCompact}
            onHeaderCompact={setHeaderCompact}
            onOpenInventarios={abrirConsumoPU}
            orderFilter={orderFilter}
            onClearOrderFilter={() => setOrderFilter(null)}
            mostrarEntregadas={op.estructura?.settings?.['produccion.tablero']?.mostrar_entregadas === true}
          />
        ) : activeModule === 'inventarios' ? (
          <InventariosPage onBack={() => setActiveModule('ordenes')} quickNav={quickNav} flowModel={flowModel} />
        ) : activeModule === 'finanzas' ? (
          <FinanzasPage onBack={() => setActiveModule('ordenes')} onNavigateModule={navegarA} quickNav={quickNav} flowModel={flowModel} />
        ) : activeModule === 'logistica' ? (
          <LogisticaPage onBack={() => setActiveModule('ordenes')} quickNav={quickNav} />
        ) : activeModule === 'inteligencia-negocios' ? (
          <InteligenciaPage onBack={() => setActiveModule('ordenes')} quickNav={quickNav} flowModel={flowModel} onNavigateModule={navegarA} />
        ) : activeModule === 'equipos' ? (
          <EquiposPage onBack={() => setActiveModule('ordenes')} onNavigateModule={navegarA} quickNav={quickNav} />
        ) : activeModule === 'dentistas' ? (
          <DentistasPage
            onBack={() => setActiveModule('ordenes')}
            onNavigateModule={navegarA}
            quickNav={quickNav}
            orders={orders}
            onOpenOrdenes={(filter) => {
              setOrderFilter({ ...filter, nonce: Date.now() });
              setSummaryFilter('all');
              setActiveModule('ordenes');
            }}
            onOpenProduccion={(filter) => {
              setOrderFilter({ ...filter, nonce: Date.now() });
              setActiveModule('produccion');
            }}
          />
        ) : activeModule === 'configuracion' ? (
          <ConfiguracionPage
            onBack={() => setActiveModule('ordenes')}
            onNavigateModule={navegarA}
            quickNav={quickNav}
          />
        ) : (
          <ModulePlaceholder module={activeModuleData} onBack={() => setActiveModule('ordenes')} />
        )}
      </div>
    </div>
    </InventariosProvider>
  );
};

export default DashboardPage;
