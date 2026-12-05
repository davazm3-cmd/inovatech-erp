import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { lazySegura as lazy, motivoParaNoRecargar } from '@/lib/recargaSegura';
import { Navigate, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { Helmet } from 'react-helmet';
import { toast } from 'sonner';
import { AlertTriangle, Loader2, RefreshCw } from 'lucide-react';
import { MODULES, canSeeModule, pantallaInicio, puedeAbrir, botonVolver } from '@/lib/orderConfig';
import Sidebar, { SidebarContent } from '@/components/layout/Sidebar';
import TopBar from '@/components/layout/TopBar';
import { salirConGuarda } from '@/lib/guardaSalida';
import ExecutiveBar from '@/components/layout/ExecutiveBar';
import AvisoEntorno from '@/components/layout/AvisoEntorno';
import AvisoConfiguracion from '@/components/layout/AvisoConfiguracion';
import BarreraErrores from '@/components/layout/BarreraErrores';
import ConfirmarSalida from '@/components/layout/ConfirmarSalida';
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
import { anotarPestana, destinoDe, destinoSinModulos, escribirDireccion, leerDireccion, pantallaPedida, pestanaRestaurable } from '@/lib/navegacion';
import { useContextosCaptura } from '@/lib/contextosCaptura';
import ForzarBloqueoDialog from '@/components/produccion/ForzarBloqueoDialog';
// Hoja de ruta, fila 28: cada módulo se descarga la primera vez que se abre.
const OrdenesPage = lazy(() => import('@/components/ordenes/OrdenesPage'));
const ProduccionPage = lazy(() => import('@/components/produccion/ProduccionPage'));
const InventariosPage = lazy(() => import('@/components/inventarios/InventariosPage'));
const FinanzasPage = lazy(() => import('@/components/finanzas/FinanzasPage'));
const LogisticaPage = lazy(() => import('@/components/logistica/LogisticaPage'));
const InteligenciaPage = lazy(() => import('@/components/inteligencia/InteligenciaPage'));
const EquiposPage = lazy(() => import('@/components/equipos/EquiposPage'));
const DentistasPage = lazy(() => import('@/components/dentistas/DentistasPage'));
const ConfiguracionPage = lazy(() => import('@/components/configuracion/ConfiguracionPage'));

// Comando sobre una Unidad de Producción con aviso del resultado. Los rechazos del servidor (revisión cambiada,
// calidad pendiente, permiso) se muestran tal cual y el tablero se vuelve a leer. `enviar` es el de useCommand: conserva la
// clave mientras el resultado sea incierto.
// `forzar` (solo quien tiene `produccion.supervisar`): pide el motivo para entrar a una estación con equipo bloqueado (DEC-4).
async function comandoUP(enviar, path, body, { ok, reload, forzar }) {
  try {
    const r = await enviar(path, body);
    if (ok) toast.success(typeof ok === 'function' ? ok(r) : ok);
    return r;
  } catch (e) {
    if(e.code==='AVISO_SIN_MOTIVO'){
      const items=e.body?.acceptance_errors?.map(p=>`• ${p.message}`).join('\n')??'';
      const reason=window.prompt(`Hay pruebas abiertas en el trabajo. Revisa la lista y confirma con un motivo para continuar:\n${items}\n\nMotivo (máximo 500 caracteres):`);
      if(reason===null)return null;
      const clean=reason.trim();
      if(!clean||Array.from(clean).length>500){toast.error('Escribe un motivo de hasta 500 caracteres para confirmar.');return null;}
      try{
        const confirmed=await enviar(path,{...body,motivo_pruebas:clean});
        if(ok)toast.success(typeof ok==='function'?ok(confirmed):ok);
        return confirmed;
      }catch(confirmedError){toast.error(describeError(confirmedError));return null;}
    }
    if (e.code === 'ESTACION_BLOQUEADA' && forzar) {
      const motivo = await forzar(describeError(e));
      if (!motivo) return null;
      try {
        const forzado = await enviar(path, { ...body, forzar_bloqueo: motivo });
        if (ok) toast.success(typeof ok === 'function' ? ok(forzado) : ok);
        return forzado;
      } catch (forzadoError) { toast.error(describeError(forzadoError)); return null; }
    }
    toast.error(describeError(e), { description: e.code === 'CALIDAD_PENDIENTE' ? 'La UP necesita una inspección aprobada para salir de Calidad.' : e.code === 'REVISION_CAMBIO' ? 'Otro usuario la movió; se actualizó el tablero.' : undefined });
    return null;
  } finally {
    reload();
  }
}


// Cambio de módulo (B03, David, 2026-11-21). React Router hace el cambio de `?modulo` como transición y React sostiene la
// pantalla anterior mientras se descarga la parte del módulo nuevo; esa pantalla, con la dirección ya cambiada, sigue viva y
// consultando. Por eso cada módulo lleva su propia clave en el punto de espera: sin nada que perder, el módulo saliente se
// desmonta de inmediato. Si hay algo que perder (la regla de lib/recargaSegura.js: cambios sin guardar, texto escrito o una
// escritura en curso), la clave no cambia y la pantalla anterior se sostiene como antes, para que un fallo de descarga no la
// pierda (aviso con «Seguir aquí»).
function useClaveModulo(modulo) {
  const mostrada = useRef({ modulo, clave: `${modulo}#0`, n: 0 });
  const actual = mostrada.current;
  let siguiente = actual;
  if (modulo !== actual.modulo) {
    siguiente = motivoParaNoRecargar() !== null
      ? { modulo, clave: actual.clave, n: actual.n }
      : { modulo, clave: `${modulo}#${actual.n + 1}`, n: actual.n + 1 };
  }
  useEffect(() => { mostrada.current = siguiente; });
  return { clave: siguiente.clave, sostenida: modulo !== actual.modulo && siguiente.clave === actual.clave };
}
// «Cargando módulo…» solo si la espera pasa de 300 ms; antes, nada (el área queda en blanco o con la pantalla sostenida).
function useDespuesDe(ms, activo = true) {
  const [listo, setListo] = useState(false);
  useEffect(() => {
    setListo(false);
    if (!activo) return undefined;
    const t = setTimeout(() => setListo(true), ms);
    return () => clearTimeout(t);
  }, [ms, activo]);
  return activo && listo;
}
function CargandoModulo() {
  const visible = useDespuesDe(300);
  if (!visible) return <div className="flex flex-1" aria-hidden="true" />;
  return <div className="flex flex-1 items-center justify-center gap-2 text-sm text-muted-foreground" role="status"><Loader2 className="h-4 w-4 animate-spin" /> Cargando módulo…</div>;
}
// Pantalla sostenida: el clic se registró aunque el módulo nuevo aún no esté; aviso encima de la pantalla anterior.
function CargandoSobrePantalla({ activo }) {
  const visible = useDespuesDe(300, activo);
  if (!visible) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 top-2 z-20 flex justify-center">
      <div className="flex items-center gap-2 rounded-md border bg-background px-3 py-1.5 text-sm text-muted-foreground shadow-sm" role="status" data-testid="cargando-modulo-sostenido">
        <Loader2 className="h-4 w-4 animate-spin" /> Cargando módulo…
      </div>
    </div>
  );
}

const DashboardPage = () => {
  const { enviarComando } = useCommand();
  const { can } = useSession();
  const location = useLocation();
  const navigate = useNavigate();
  const tipoNavegacion = useNavigationType();
  // Módulos visibles según los permisos de la sesión (presentación; el servidor autoriza cada consulta), con la misma regla que
  // consultan los botones hacia otro módulo (canSeeModule, AUD-65).
  const modules = useMemo(() => MODULES.filter((m) => canSeeModule(m.id, can)), [can]);
  // Pantalla de inicio (AUD-53: Finanzas › Nómina productiva para quien solo tiene «Pagos y costos»; para los demás, el primer
  // módulo visible). También es adonde se vuelve si el módulo pedido no es visible.
  const inicio = useMemo(() => pantallaInicio(can), [can]);
  // H-45: el módulo sale de la dirección (`?modulo=…&pestana=…`, lib/navegacion.js), validada con los permisos de la sesión; sin
  // una válida, la pantalla de inicio. Cambiar de módulo agrega una entrada al historial («Atrás» regresa a él en lugar de salir del
  // sistema); cambiar de pestaña dentro del módulo reemplaza la entrada actual.
  const pedida = useMemo(() => leerDireccion(location.search, can), [location.search, can]);
  const activeModule = pedida?.module ?? inicio.module;
  // Salir del módulo visible pasa siempre por la guarda de la regla única (lib/guardaSalida.js: pregunta si alguna pantalla tiene
  // su marca propia de cambios sin guardar), venga
  // de la barra de módulos, de un indicador de arriba o de un atajo. `alIr` lleva lo que solo vale si de verdad se sale
  // (filtros y pestaña del destino): si la guarda se cancela, no se aplica.
  const irA = (module, tab = null, alIr = null) => {
    const destino = module === 'cuenta' || modules.some((m) => m.id === module) ? module : inicio.module;
    const mismo = destino === activeModule;
    // Mismo módulo sin pestaña que anotar: nada que cambiar (la página aplica la navegación rápida por su cuenta).
    if (mismo && !pestanaRestaurable(destino, tab, can)) { alIr?.(); return; }
    const ir = () => {
      if (!mismo) setModuloPedido(destino);
      escribirDireccion(navigate, location, { modulo: destino, pestana: pestanaRestaurable(destino, tab, can) ? tab : null }, { nueva: !mismo, reiniciar: !mismo });
      alIr?.();
    };
    if (mismo) ir();
    else salirConGuarda(ir);
  };
  const setActiveModule = (id, alIr = null) => irA(id, null, alIr);
  // Módulo pedido con un clic (actualización urgente: se ve aunque la transición siga pendiente). Se olvida en cuanto la
  // dirección mostrada cambia (el módulo nuevo ya está, o «Seguir aquí» volvió atrás).
  const [moduloPedido, setModuloPedido] = useState(null);
  useEffect(() => { setModuloPedido(null); }, [location.key]);
  const { clave: claveModulo } = useClaveModulo(activeModule);
  const esperandoModulo = Boolean(moduloPedido && moduloPedido !== activeModule);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  // Encabezado operacional: expandido al entrar, compacto al hacer scroll.
  const [headerCompact, setHeaderCompact] = useState(false);

  // Órdenes, Unidades de Producción, calidad y parámetros vienen del servidor; cada acción es un comando.
  const op = useOperacion(can);
  const { orders, flowModel, reload } = op;

  // Filtro rápido del sidebar contextual para Órdenes (estado general).
  const [summaryFilter, setSummaryFilter] = useState('all');
  // Navegación rápida desde el sidebar contextual hacia las vistas internas. Arranca con la pestaña de inicio, si la hay.
  // H-45: si la dirección pide una pestaña, se arranca en ella.
  // `desdeDireccion`: la pestaña viene de la dirección (H-45); Producción la abre tal cual, sin el filtro de su navegación rápida.
  const [quickNav, setQuickNav] = useState(() => {
    const p = pantallaPedida(location.search, can);
    return p.tab ? { module: p.module, key: p.tab, nonce: Date.now(), desdeDireccion: true } : null;
  }); // { module, key, nonce, desdeDireccion? }
  // Filtro cruzado Dentistas → Órdenes / Producción (doctor o clínica matriz, por UUID).
  const [orderFilter, setOrderFilter] = useState(null); // { doctorId?, clinicaId?, nonce }

  // H-45: «Atrás» y «Adelante» (POP) llevan a otra entrada del historial: se abre la pestaña que esa entrada anotó. La primera carga
  // ya arrancó con ella (estado inicial de quickNav).
  const primeraCarga = useRef(true);
  useEffect(() => {
    if (primeraCarga.current) { primeraCarga.current = false; return; }
    if (tipoNavegacion !== 'POP') return;
    const p = pantallaPedida(location.search, can);
    setQuickNav(p.tab ? { module: p.module, key: p.tab, nonce: Date.now(), desdeDireccion: true } : null);
    setMobileNavOpen(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.key]);
  // Una dirección que pide un módulo que la sesión no puede abrir se corrige a la pantalla de inicio (sin entrada nueva). Sin
  // módulos se quita la consulta en lugar de escribir «?modulo=cuenta»: así quien tiene contexto de captura sigue yendo a su
  // captura (H-47) y no se queda en «Mi cuenta» como si la hubiera pedido.
  useEffect(() => {
    if (!pedida && new URLSearchParams(location.search).has('modulo')) {
      escribirDireccion(navigate, location, modules.length
        ? { modulo: inicio.module, pestana: pestanaRestaurable(inicio.module, inicio.tab, can) ? inicio.tab : null } : {}, { reiniciar: true });
    }
  }, [pedida, location, navigate, inicio, can, modules.length]);

  // H-47: quien no ve ningún módulo del laboratorio y tiene un contexto de captura (dentista o cuenta de cliente) va a su captura
  // de órdenes, no a un tablero interno vacío; sin contexto, su inicio es «Mi cuenta».
  const captura = useContextosCaptura();
  // «Mi cuenta» pedida por la dirección se respeta (perfil y sesiones del dentista); desde ella, «Volver» lleva a su captura.
  const sinModulos = modules.length === 0 ? destinoSinModulos(captura, pedida?.module) : null;

  // Completar estación = avanzar al siguiente nodo de su ruta (el servidor aplica la compuerta de Calidad).
  // DEC-4: el diálogo del motivo solo existe para quien puede forzar; los demás ven el rechazo del servidor.
  const [pedidoForzar, setPedidoForzar] = useState(null);
  const forzar = can('produccion.supervisar')
    ? (detalle) => new Promise((resolve) => setPedidoForzar({ detalle, resolve }))
    : undefined;
  const resolverForzar = (motivo) => { pedidoForzar?.resolve(motivo); setPedidoForzar(null); };
  const completeUnit = (unit, extra = {}) => comandoUP(enviarComando, `/produccion/unidades/${unit.uuid}/avance`, { expected_revision: unit.revision, ...extra }, {
    reload, ok: (r) => `${r.unit_code} → ${stationLabel(r.station)}`, forzar,
  });

  // Adelantar a una estación posterior (supervisión): exige motivo y nunca salta Calidad.
  const moveUnit = (unit, toNode, motivo) => comandoUP(enviarComando, `/produccion/unidades/${unit.uuid}/adelanto`, { expected_revision: unit.revision, to_node: toNode, motivo }, {
    reload, ok: (r) => `${r.unit_code} adelantada a ${stationLabel(r.station)}`, forzar,
  });

  // Regresar a un nodo anterior con tipo y causa; un retrabajo crea su registro en Calidad. AUD-104: si estaba en un envío abierto,
  // el acuse dice de cuál salió.
  const returnUnit = (unit, { toNode, tipo, causa, nota }) => comandoUP(enviarComando, `/produccion/unidades/${unit.uuid}/regreso`, { expected_revision: unit.revision, to_node: toNode, tipo, causa, nota: nota || null }, {
    reload, ok: (r) => `${r.unit_code} regresada a ${stationLabel(r.station)}${r.rework_code ? ` · retrabajo ${r.rework_code}` : ''}${r.shipments?.length ? ` · sale del envío ${r.shipments.map((x) => x.shipment).join(', ')}` : ''}`, forzar,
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
      rework: 'retrabajos', wip: 'tablero', capacity: 'capacidad', slaRisk: 'riesgo-sla', constraint: 'capacidad',
      duwot: 'analitica', forecast: 'analitica',
    };
    const key = map[kpiId] || 'tablero';
    if (!puedeAbrir('produccion', key, can)) return;
    setActiveModule('produccion', () => setQuickNav({ module: 'produccion', key, nonce: Date.now() }));
    setMobileNavOpen(false);
  };

  // Navegación rápida contextual: una métrica del sidebar filtra o abre la vista correspondiente dentro del módulo.
  const handleQuickNav = (module, key) => {
    if (!key) {
      setQuickNav(null);
      return;
    }
    if (module === 'ordenes') {
      setActiveModule('ordenes', () => setSummaryFilter(key));
      setMobileNavOpen(false);
      return;
    }
    setActiveModule(module, () => setQuickNav({ module, key, nonce: Date.now() }));
    setMobileNavOpen(false);
  };

  // Navegación entre módulos desde un módulo (p. ej. Equipos → Finanzas · Activos): abre el módulo y, si se indica,
  // la pestaña `key` mediante quickNav (cada página la aplica con setTab). `extra` lleva datos de contexto, como
  // `{customerId}` para abrir el estado de cuenta de un cliente concreto. AUD-65: cada botón se muestra solo si la sesión puede
  // abrir su destino (puedeAbrir); si alguno se escapara, no lleva a otra pantalla: no hace nada.
  const navegarA = (modulo, clave, extra = null) => {
    // Una clave que cambió de módulo (Finanzas › inventario → Inventarios › valor) se traduce antes de validar.
    const { modulo: module, clave: key } = destinoDe(modulo, clave);
    if (!puedeAbrir(module, key, can)) return;
    setActiveModule(module, key ? () => setQuickNav({ module, key, nonce: Date.now(), ...(extra || {}) }) : null);
    setMobileNavOpen(false);
  };
  // Órdenes y Producción → Inventarios › Consumo por UP (materiales del detalle de una orden y detalle de partida). AUD-54 y
  // AUD-65: si la sesión no puede abrir esa pestaña no se pasa y esos botones no se muestran.
  const abrirConsumoPU = puedeAbrir('inventarios', 'consumo-pu', can)
    ? (contexto) => navegarA('inventarios', contexto ? 'consumo-pu' : null, contexto)
    : undefined;
  // Órdenes y Dentistas → Producción u Órdenes (AUD-65): sin el módulo de destino no se pasa y el botón no se muestra.
  const abrirProduccion = puedeAbrir('produccion', null, can) ? () => setActiveModule('produccion') : undefined;
  const verOrdenesFiltradas = puedeAbrir('ordenes', null, can);

  // Abre una pantalla `{ module, tab }`: el módulo y, si se indica, su pestaña (quickNav, que la página aplica aunque ya esté abierta).
  const abrir = ({ module, tab }) => {
    irA(module, tab, tab ? () => setQuickNav({ module, key: tab, nonce: Date.now() }) : null);
    setMobileNavOpen(false);
  };
  // AUD-66: botón de volver de cada módulo. Cada página lo pide con su pestaña actual: `volver(pestaña)` da `{ etiqueta, ir }`
  // («Órdenes» para quien ve Órdenes; «Inicio» para quien no) o null en su pantalla de inicio (botonVolver en lib/orderConfig.js).
  // H-45: como cada página lo pide al dibujarse con su pestaña actual, aquí también se anota esa pestaña en la dirección (después
  // del dibujo, sin entrada nueva en el historial y sin volver a dibujar): «Recargar» la conserva sin tocar cada página.
  const volverDesde = (modulo) => (pestana) => {
    queueMicrotask(() => anotarPestana(modulo, pestana, can, inicio.module));
    const b = botonVolver(modulo, pestana, can);
    return b && { etiqueta: b.etiqueta, ir: () => abrir(b.destino) };
  };

  const handleSummaryFilter = (key) => {
    setActiveModule('ordenes', () => setSummaryFilter(key));
    setMobileNavOpen(false);
  };

  const activeModuleData = MODULES.find((m) => m.id === activeModule);
  const verFlujo = op.permisos.verProduccion;
  // Rediseño de Órdenes (maqueta v2 aprobada por David, 2026-11-27): Órdenes no lleva panel lateral (su resumen se abre con el
  // botón «Resumen») y la franja de indicadores y el aviso de ajustes pendientes solo se muestran en Producción.
  // Producción tampoco lleva panel lateral (SPEC-PRODUCCION D-P1): sus indicadores van en la franja de arriba. Equipos, Logística, Inventarios y Finanzas
  // tampoco (SPEC-EQUIPOS, SPEC-LOGISTICA, SPEC-INVENTARIOS y SPEC-FINANZAS, 2026-12-03): su resumen se abre con el botón «Resumen» de su barra de vistas.
  const sinPanel = ['ordenes', 'produccion', 'equipos', 'logistica', 'inventarios', 'finanzas', 'inteligencia-negocios', 'dentistas'].includes(activeModule);
  const enProduccion = activeModule === 'produccion';
  // H-108: Órdenes, Producción, Equipos, Logística e Inventarios no tienen título propio en pantalla (su nombre ya está en la barra de módulos): se da uno para
  // lectores de pantalla. Los demás módulos ya tienen su h1.
  const tituloOculto = ['ordenes', 'produccion', 'equipos', 'logistica', 'inventarios', 'finanzas', 'inteligencia-negocios', 'dentistas'].includes(activeModule) ? activeModuleData?.label : null;
  // H-108: «Saltar al contenido» lleva el foco a la zona principal sin cambiar la dirección (un #ancla agregaría una entrada al
  // historial). Es un botón y no un enlace: Firefox en macOS, de fábrica, solo enfoca controles con Tab (no enlaces).
  const saltarAlContenido = () => document.getElementById('contenido')?.focus();

  if (sinModulos === '/ordenes') return <Navigate to="/ordenes" replace />;

  return (
    <InventariosProvider>
    <div className="relative flex h-[100dvh] overflow-hidden bg-background text-foreground">
      <button type="button" onClick={saltarAlContenido} data-testid="saltar-contenido"
        className="sr-only rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50">
        Saltar al contenido
      </button>
      <Helmet>
        <title>Mancilla InovvaTech</title>
        <meta
          name="description"
          content="Mancilla InovvaTech: sistema operativo de flujo para laboratorios dentales. Órdenes, Producción (Tablero de flujo, Capacidad y cuellos de botella, Riesgo de entrega, Calidad), Logística, Inventarios, Equipos, Finanzas, Inteligencia de negocios, Dentistas y Configuración."
        />
      </Helmet>

      {!sinPanel && <Sidebar
        activeModule={activeModule}
        orders={orders}
        ordersSummary={op.ordersSummary}
        flowModel={flowModel}
        calculadoEn={op.calculadoEn}
        summaryFilter={summaryFilter}
        onSummaryFilter={handleSummaryFilter}
        onQuickNav={handleQuickNav}
        quickNav={quickNav}
      />}

      <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
        <SheetContent side="left" className="w-72 p-0">
          <SheetHeader className="sr-only">
            <SheetTitle>Panel del laboratorio</SheetTitle>
            <SheetDescription>Identidad y resumen operativo del laboratorio dental</SheetDescription>
          </SheetHeader>
          <SidebarContent
            activeModule={activeModule}
            orders={orders}
            ordersSummary={op.ordersSummary}
            flowModel={flowModel}
            calculadoEn={op.calculadoEn}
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
          // Cambiar de módulo pasa por la guarda del módulo visible dentro de irA.
          onModuleChange={(id) => setActiveModule(id)}
          onOpenMobileNav={() => setMobileNavOpen(true)}
          onOpenCuenta={() => irA('cuenta')}
          conMarca={sinPanel}
        />
        {verFlujo && enProduccion && (
          // AUD-65: los indicadores llevan a Producción solo si la sesión puede abrirla (quien lee Órdenes sin Producción los ve sin enlace).
          <ExecutiveBar kpis={flowModel.kpis} constraint={flowModel.constraint} onNavigate={abrirProduccion && handleExecutiveNav}
            compact={headerCompact}
            aviso={<AvisoConfiguracion compacto pendientes={op.configPendiente} can={can} onAbrir={(categoria) => abrir({ module: 'configuracion', tab: categoria })} />} />
        )}
        {op.status === 'error' && (
          <div className="flex items-center gap-2 border-b border-red-200 bg-red-50 px-4 py-2 text-xs text-red-800">
            <AlertTriangle className="h-4 w-4" /> No se pudieron cargar los datos operativos: {describeError(op.error)}
            <Button size="sm" variant="outline" className="ms-auto h-7 gap-1" onClick={reload}><RefreshCw className="h-3.5 w-3.5" /> Reintentar</Button>
          </div>
        )}
        {enProduccion && !verFlujo && <AvisoConfiguracion pendientes={op.configPendiente} can={can} onAbrir={(categoria) => abrir({ module: 'configuracion', tab: categoria })} />}
        <ConfirmarSalida />
        {/* La región principal es siempre el mismo <main>, también en Mi cuenta: si el elemento cambiara según el módulo, React
            desmontaría la pantalla anterior al salir y no podría sostenerse mientras llega la siguiente (recargaSegura). */}
        <main id="contenido" tabIndex={-1} className="relative flex min-h-0 flex-1 flex-col outline-none">
        <CargandoSobrePantalla activo={esperandoModulo} />
        {/* Un fallo al dibujar el módulo queda dentro de su barrera, con «Reintentar»; la barra de módulos sigue funcionando. */}
        <BarreraErrores reinicio={claveModulo} nombre={activeModule === 'cuenta' ? 'Mi cuenta' : activeModuleData?.label ?? 'este módulo'}>
        <Suspense key={claveModulo} fallback={<CargandoModulo />}>
        {tituloOculto && <h1 className="sr-only">{tituloOculto}</h1>}
        {op.status === 'loading' || (modules.length === 0 && !sinModulos) ? (
          <div className="flex flex-1 items-center justify-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Cargando datos del laboratorio…</div>
        ) : activeModule === 'cuenta' ? (
          // «Volver» lleva a la pantalla de inicio; si la sesión no ve ningún módulo, Mi cuenta es su inicio y no se ofrece (AUD-66).
          // Sin módulos pero con contexto de captura (H-47), «Volver» lleva a su captura de órdenes.
          <MiCuenta onBack={inicio.module !== 'cuenta' ? () => abrir(inicio) : captura.puedeCapturar ? () => navigate('/ordenes') : undefined} />
        ) : activeModule === 'ordenes' ? (
          <OrdenesPage
            orders={orders}
            summaryFilter={summaryFilter}
            onClearSummaryFilter={() => setSummaryFilter('all')}
            onOpenProduccion={abrirProduccion}
            onOpenInventarios={abrirConsumoPU}
            orderFilter={orderFilter}
            onClearOrderFilter={() => setOrderFilter(null)}
            flowModel={flowModel}
            onReload={op.recargarExacto}
            loadedAt={op.loadedAt}
            refreshing={op.status === 'refreshing'}
            onDeliverUnits={deliverUnits}
            onOpenConfiguracion={puedeAbrir('configuracion', null, can) ? () => abrir({ module: 'configuracion', tab: null }) : undefined}
            hayOrdenes={op.hayOrdenes}
            ordersSummary={op.ordersSummary}
            calculadoEn={op.calculadoEn?.ordenes}
          />
        ) : activeModule === 'produccion' ? (
          <ProduccionPage
            volver={volverDesde('produccion')}
            quickNav={quickNav}
            orders={orders}
            ordersSummary={op.ordersSummary}
            flowModel={flowModel}
            onCompleteUnit={completeUnit}
            onMoveUnit={moveUnit}
            onReturnUnit={returnUnit}
            onStartUnit={startUnit}
            onDeliverUnits={deliverUnits}
            onReload={reload}
            onReloadExacto={op.recargarExacto}
            headerCompact={headerCompact}
            onHeaderCompact={setHeaderCompact}
            onOpenInventarios={abrirConsumoPU}
            orderFilter={orderFilter}
            onClearOrderFilter={() => setOrderFilter(null)}
            mostrarEntregadas={op.estructura?.settings?.['produccion.tablero']?.mostrar_entregadas === true}
            hayOrdenes={op.hayOrdenes}
            onOpenOrdenes={verOrdenesFiltradas ? () => setActiveModule('ordenes') : undefined}
            calculadoEn={op.calculadoEn?.produccion}
            onConfigurar={puedeAbrir('configuracion', null, can) ? (categoria) => abrir({ module: 'configuracion', tab: categoria }) : undefined}
          />
        ) : activeModule === 'inventarios' ? (
          <InventariosPage volver={volverDesde('inventarios')} onNavigateModule={navegarA} quickNav={quickNav} flowModel={flowModel} />
        ) : activeModule === 'finanzas' ? (
          <FinanzasPage volver={volverDesde('finanzas')} onNavigateModule={navegarA} quickNav={quickNav} flowModel={flowModel} />
        ) : activeModule === 'logistica' ? (
          <LogisticaPage volver={volverDesde('logistica')} onNavigateModule={navegarA} quickNav={quickNav} />
        ) : activeModule === 'inteligencia-negocios' ? (
          <InteligenciaPage volver={volverDesde('inteligencia-negocios')} quickNav={quickNav} flowModel={flowModel} onNavigateModule={navegarA} />
        ) : activeModule === 'equipos' ? (
          <EquiposPage volver={volverDesde('equipos')} onNavigateModule={navegarA} quickNav={quickNav} />
        ) : activeModule === 'dentistas' ? (
          <DentistasPage
            volver={volverDesde('dentistas')}
            onNavigateModule={navegarA}
            quickNav={quickNav}
            orders={orders}
            onOpenOrdenes={verOrdenesFiltradas ? (filter) => {
              setActiveModule('ordenes', () => {
                setOrderFilter({ ...filter, nonce: Date.now() });
                setSummaryFilter('all');
              });
            } : undefined}
            onOpenProduccion={abrirProduccion && ((filter) => {
              setActiveModule('produccion', () => setOrderFilter({ ...filter, nonce: Date.now() }));
            })}
          />
        ) : activeModule === 'configuracion' ? (
          <ConfiguracionPage
            volver={volverDesde('configuracion')}
            onNavigateModule={navegarA}
            quickNav={quickNav}
          />
        ) : null /* H-104: todo módulo visible tiene su página; ya no hay pantalla de relleno del prototipo. */}
        </Suspense>
        </BarreraErrores>
        </main>
      </div>
    <ForzarBloqueoDialog pedido={pedidoForzar} onResolver={resolverForzar} />
    </div>
    </InventariosProvider>
  );
};

export default DashboardPage;
