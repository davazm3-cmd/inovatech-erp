import { useEffect, useMemo, useState } from 'react';
import { Helmet } from 'react-helmet';
import { Link } from 'react-router-dom';
import { ArrowLeft, ShieldCheck, Lock, ShieldAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import BarraDesplazable from '@/components/ui/barra-desplazable';
import { useSession } from '@/lib/session';
import { pestanaVisible } from '@/lib/orderConfig';
import Resumen from './Resumen';
import Existencias from './Existencias';
import Catalogo from './Catalogo';
import Movimientos from './Movimientos';
import SurtidoConsumo from './SurtidoConsumo';
import Conteos from './Conteos';
import Reorden from './Reorden';
import Compras from './Compras';
import Proveedores from './Proveedores';
import EquiposMantenimiento from './EquiposMantenimiento';
import Reportes from './Reportes';
import PorCaducar from './PorCaducar';
import Merma from './Merma';
import MovilAlmacen from './MovilAlmacen';
import LoteDetalle from './LoteDetalle';
import ArticuloDetalle from './ArticuloDetalle';
import ReservasView from './Reservas';
import RecallLote from './RecallLote';
import UnidadesRendimiento from './UnidadesRendimiento';
import ValorInventario from './ValorInventario';
import RecepcionPanel from './RecepcionPanel';
import ConsumoPU from './ConsumoPU';
import MaterialEntregado from './MaterialEntregado';
import DiferenciasConsumo from './DiferenciasConsumo';
import CargaInicial from './CargaInicial';
import LimiteError from './LimiteError';
import { useInvQuery, usePermisos } from './useInventario';

// Pestañas del módulo. La visibilidad la deciden los permisos de la sesión con las reglas de lib/orderConfig.js (pestanaVisible,
// AUD-65), las mismas que consultan los botones de otros módulos que llevan a una pestaña de Inventarios; es presentación: el
// servidor vuelve a autorizar cada consulta y cada comando. AUD-21: sin inventario.leer (p. ej. «Pagos y costos», que entra por el
// permiso de costos) el módulo muestra solo Compras: ni existencias, lotes, movimientos, conteos ni ajustes, y tampoco el resumen.
// AUD-76 (David, 2026-10-08): lo mismo para quien entra solo por comprar o por aprobar compras.
const TABS = [
  { id: 'resumen', label: 'Resumen', icon: 'LayoutDashboard' },
  { id: 'consumo-pu', label: 'Consumo por Unidad de Producción', icon: 'Flow' },
  { id: 'valor', label: 'Valor inventario', icon: 'Coins' },
  { id: 'existencias', label: 'Existencias', icon: 'Boxes' },
  { id: 'caducar', label: 'Por caducar', icon: 'CalendarClock' },
  { id: 'catalogo', label: 'Catálogo', icon: 'Library' },
  { id: 'movimientos', label: 'Movimientos', icon: 'ArrowLeftRight' },
  { id: 'recepcion', label: 'Recepción', icon: 'Boxes' },
  { id: 'carga-inicial', label: 'Carga inicial', icon: 'FileUp' },
  { id: 'surtido', label: 'Surtido y consumo', icon: 'HandPlatter' },
  { id: 'material', label: 'Material entregado', icon: 'PackageCheck' },
  { id: 'diferencias', label: 'Diferencias de consumo', icon: 'Scale' },
  { id: 'merma', label: 'Merma', icon: 'TrendingDown' },
  { id: 'reservas', label: 'Reservas', icon: 'BookmarkCheck' },
  { id: 'recall', label: 'Recall por lote', icon: 'ShieldAlert' },
  { id: 'unidades', label: 'Unidades y rendimiento', icon: 'Gauge' },
  { id: 'conteos', label: 'Conteos cíclicos', icon: 'ClipboardList' },
  { id: 'reorden', label: 'Reorden', icon: 'RefreshCw' },
  { id: 'compras', label: 'Compras', icon: 'ShoppingCart' },
  { id: 'proveedores', label: 'Proveedores', icon: 'Building2' },
  { id: 'equipos', label: 'Equipos y mantenimiento', icon: 'Wrench' },
  { id: 'movil', label: 'Almacén móvil', icon: 'ScanLine' },
  { id: 'reportes', label: 'Reportes', icon: 'BarChart3' },
];

const ICONS = {
  FileUp: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M12 12v6"/><path d="m15 15-3-3-3 3"/></svg>,
  Flow: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><circle cx="5" cy="6" r="2"/><circle cx="19" cy="18" r="2"/><path d="M7 6h6a4 4 0 0 1 4 4v0a4 4 0 0 1-4 4H9a4 4 0 0 0-4 4v0"/><path d="M15 18h2"/></svg>,
  LayoutDashboard: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/></svg>,
  Coins: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><circle cx="8" cy="8" r="6"/><path d="M18.09 10.37A6 6 0 1 1 10.34 18"/><path d="M7 6h1v4"/><path d="m16.71 13.88.7.71-2.82 2.82"/></svg>,
  Boxes: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M2.97 12.92A2 2 0 0 0 2 14.63v3.24a2 2 0 0 0 .97 1.71l3 1.8a2 2 0 0 0 2.06 0L12 19v-5.5l-4.97 2.9a2 2 0 0 1-2.06 0z"/><path d="m7 16.5-4-2.5"/><path d="M9.5 7.5 12 9l2.5-1.5"/><path d="M7 10v4"/><path d="M17 10v4"/><path d="m16 16.5 4-2.5"/></svg>,
  Library: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="m16 6 4 14"/><path d="M12 6v14"/><path d="M8 8v12"/><path d="M4 4v16"/></svg>,
  ArrowLeftRight: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M8 3 4 7l4 4"/><path d="M4 7h16"/><path d="m16 21 4-4-4-4"/><path d="M20 17H4"/></svg>,
  HandPlatter: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M3 4h18"/><path d="M4 4v10a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V4"/><path d="M9 20a2 2 0 0 0 2-2v-2"/><path d="M13 20a2 2 0 0 1-2-2v-2"/></svg>,
  ClipboardList: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="M12 11h4"/><path d="M12 16h4"/><path d="M8 11h.01"/><path d="M8 16h.01"/></svg>,
  RefreshCw: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M3 21v-5h5"/></svg>,
  ShoppingCart: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><circle cx="8" cy="21" r="1"/><circle cx="19" cy="21" r="1"/><path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12"/></svg>,
  Building2: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z"/><path d="M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2"/><path d="M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2"/><path d="M10 6h4"/><path d="M10 10h4"/><path d="M10 14h4"/><path d="M10 18h4"/></svg>,
  Wrench: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>,
  BarChart3: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M3 3v18h18"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/></svg>,
  CalendarClock: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M21 7.5V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-1.5"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/><circle cx="17" cy="17" r="4"/><path d="M17 15v2l1.5 1"/></svg>,
  TrendingDown: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M16 7h6v6"/><path d="m22 7-8.5 8.5-5-5L2 17"/></svg>,
  ScanLine: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/><path d="M7 12h10"/></svg>,
  BookmarkCheck: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/><path d="M9 10h6"/><path d="M9 14h6"/></svg>,
  ShieldAlert: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="M12 8v4"/><path d="M12 16h.01"/></svg>,
  PackageCheck: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="m16 16 2 2 4-4"/><path d="M21 10V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l2-1.14"/><path d="m7.5 4.27 9 5.15"/><polyline points="3.29 7 12 12 20.71 7"/><line x1="12" x2="12" y1="22" y2="12"/></svg>,
  Scale: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="m16 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"/><path d="m2 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"/><path d="M7 21h10"/><path d="M12 3v18"/><path d="M3 7h2c2 0 5-1 7-2 2 1 5 2 7 2h2"/></svg>,
  Gauge: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="m12 14 4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/></svg>,
};

const InventariosPage = ({ volver, quickNav }) => {
  const permisos = usePermisos();
  const { session, can, status } = useSession();
  // Como usePermisos: sin sesión lista, ninguna pestaña.
  const visibles = useMemo(() => TABS.filter((t) => status === 'ready' && pestanaVisible('inventarios', t.id, can)), [status, can]);
  const [tab, setTab] = useState(permisos.listo && !permisos.leer ? 'compras' : 'resumen');
  const [selectedLot, setSelectedLot] = useState(null); // id de lote
  const [selectedSku, setSelectedSku] = useState(null); // id de artículo
  // Señal para abrir «Registrar movimiento» desde Existencias → Movimientos.
  const [registerSignal, setRegisterSignal] = useState(0);
  // El resumen exige inventario.leer: sin él no se pide (AUD-21).
  const resumen = useInvQuery(!permisos.listo || permisos.leer ? '/inventario/resumen' : null);

  // Navegación rápida desde el panel lateral contextual global.
  useEffect(() => {
    if (quickNav && quickNav.module === 'inventarios' && quickNav.key) setTab(quickNav.key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quickNav?.nonce]);
  useEffect(() => {
    if (permisos.listo && visibles.length && !visibles.some((t) => t.id === tab)) setTab(visibles[0].id);
  }, [permisos.listo, visibles, tab]);
  // La pestaña que se monta siempre es una visible: una navegación rápida hacia otra (p. ej. «Pagos y costos» hacia
  // Existencias) no monta su vista ni pide sus datos mientras el efecto de arriba corrige el estado (AUD-21).
  const actual = !permisos.listo || visibles.some((t) => t.id === tab) ? tab : (visibles[0]?.id ?? tab);
  // AUD-65: los botones de una pestaña que llevan a otra la consultan (puedeIr) antes de mostrarse.
  const puedeIr = (id) => visibles.some((t) => t.id === id);

  const r = resumen.data;
  const counts = useMemo(() => (r ? {
    existencias: r.totals.posiciones,
    caducar: (r.por_caducar.lotes ?? 0) + r.totals.vencidas,
    merma: r.merma.registros,
    reservas: r.alertas.reservas_activas,
    reorden: r.reorden.reorden + r.reorden.critico,
    conteos: r.alertas.conteos_en_revision,
    compras: r.alertas.solicitudes_en_proceso ?? 0,
    recall: r.alertas.recalls_abiertos,
    unidades: r.alertas.unidades_abiertas,
    material: ['material_por_resolver', 'devoluciones_por_recibir', 'devoluciones_sin_cuantificar', 'cuarentena_por_evaluar', 'no_apto_por_baja']
      .reduce((n, k) => n + (r.alertas[k] ?? 0), 0),
  } : {}), [r]);

  const puedeMover = permisos.transferir || permisos.ajustar || permisos.consumir;
  const openRegisterFromExistencias = () => {
    if (!puedeMover) return;
    setTab('movimientos');
    setRegisterSignal((n) => n + 1);
  };
  const roles = session?.roles?.length ? session.roles.join(', ') : null;
  // Sin inventario.leer: «cotizaciones y precios» solo a quien ve los precios de compra (costos o aprobar compras, AUD-03 y AUD-21);
  // quien entra solo por comprar (AUD-76) no los ve.
  const soloCompras = permisos.costos || permisos.aprobarCompras ? 'Solo Compras: cotizaciones y precios' : 'Solo Compras';
  // AUD-66: «← Órdenes», o «← Inicio» para quien no ve Órdenes; no aparece en su pantalla de inicio.
  const regreso = volver?.(actual);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Helmet>
        <title>Inventarios · LAB INOVATECH</title>
        <meta
          name="description"
          content="Módulo de Inventarios conectado al servidor: existencias por lote y almacén, kardex, reservas, surtido y consumo por unidad de producción, merma, conteos, reorden, compras, recall de lote, valor de inventario y reportes."
        />
      </Helmet>

      {/* Encabezado del módulo */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b bg-card px-4 py-3 sm:px-6">
        <div className="flex items-center gap-3">
          {regreso && (
            <>
              <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-muted-foreground" onClick={regreso.ir} data-testid="modulo-volver">
                <ArrowLeft className="h-4 w-4" /> {regreso.etiqueta}
              </Button>
              <div className="hidden h-5 w-px bg-border sm:block" />
            </>
          )}
          <div>
            <h1 className="text-base font-bold tracking-tight">Inventarios</h1>
            <p className="text-[11px] text-muted-foreground">
              Materiales, repuestos y almacenes
            </p>
          </div>
        </div>
        {permisos.resolver && (
          <Button asChild variant="outline" size="sm" className="h-8 gap-1.5 text-[11px]">
            <Link to="/inventario/cuarentena" data-testid="inv-cuarentena-eventos"><ShieldAlert className="h-3.5 w-3.5" /> Cuarentena de eventos</Link>
          </Button>
        )}
        <div className="flex items-center gap-2 text-[11px] text-muted-foreground" data-testid="inv-perfil">
          {puedeMover ? <ShieldCheck className="h-3.5 w-3.5 text-primary" /> : <Lock className="h-3.5 w-3.5 text-amber-700" />}
          <span>{permisos.listo && !permisos.leer ? soloCompras : permisos.ajustar || permisos.transferir ? 'Operación de almacén' : permisos.consumir ? 'Consulta y consumo por UP' : permisos.liberarMaterial ? 'Consulta y evaluación de material' : 'Solo lectura'}{roles ? ` · ${roles}` : ''}</span>
        </div>
      </div>

      {/* Sub-navegación */}
      <BarraDesplazable className="flex shrink-0 items-center gap-0.5 border-b bg-card px-3 sm:px-5" role="tablist" aria-label="Inventarios" testId="barra-pestanas-inventarios">
        {visibles.map((t) => {
          const active = t.id === actual;
          const count = counts[t.id];
          const Icon = ICONS[t.icon];
          return (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              role="tab"
              aria-selected={active}
              data-testid={`inv-tab-${t.id}`}
              className={cn(
                'relative flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap px-3 text-[13px] font-medium transition-colors',
                active ? 'text-primary' : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {Icon && <Icon className="h-4 w-4" />}
              {t.label}
              {typeof count === 'number' && count > 0 && (
                <span className={cn(
                  'rounded-full px-1.5 py-0.5 text-[10px] font-semibold',
                  active ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'
                )}>{count}</span>
              )}
              {active && <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-t-full bg-primary" />}
            </button>
          );
        })}
      </BarraDesplazable>

      {/* Contenido */}
      <div className="flex min-h-0 flex-1 flex-col">
        {actual === 'consumo-pu' && <ConsumoPU contexto={quickNav?.module === 'inventarios' && quickNav.key === 'consumo-pu' ? quickNav : null} />}
        {actual === 'resumen' && <Resumen query={resumen} onNavigate={setTab} puedeIr={puedeIr} onSelectLot={setSelectedLot} />}
        {actual === 'valor' && <ValorInventario onSelectSku={setSelectedSku} />}
        {actual === 'existencias' && <Existencias canMove={puedeMover} onSelectLot={setSelectedLot} onSelectSku={setSelectedSku} onRegisterMovimiento={openRegisterFromExistencias} />}
        {actual === 'caducar' && <PorCaducar onSelectLot={setSelectedLot} />}
        {actual === 'catalogo' && <Catalogo onSelectSku={setSelectedSku} />}
        {actual === 'movimientos' && <Movimientos onSelectLot={setSelectedLot} registerSignal={registerSignal} onNavigate={setTab} />}
        {actual === 'recepcion' && <RecepcionPanel />}
        {actual === 'carga-inicial' && <CargaInicial />}
        {actual === 'surtido' && <SurtidoConsumo onSelectLot={setSelectedLot} onNavigate={setTab} />}
        {actual === 'material' && <MaterialEntregado onSelectLot={setSelectedLot} />}
        {actual === 'diferencias' && <DiferenciasConsumo />}
        {actual === 'merma' && <Merma onSelectLot={setSelectedLot} onNavigate={setTab} />}
        {actual === 'reservas' && <ReservasView onSelectSku={setSelectedSku} />}
        {actual === 'recall' && <RecallLote onSelectLot={setSelectedLot} />}
        {actual === 'unidades' && <UnidadesRendimiento onSelectLot={setSelectedLot} />}
        {actual === 'conteos' && <Conteos onSelectLot={setSelectedLot} />}
        {actual === 'reorden' && <Reorden onSelectSku={setSelectedSku} onNavigate={setTab} puedeIr={puedeIr} />}
        {actual === 'compras' && <Compras onSelectSku={setSelectedSku} />}
        {actual === 'proveedores' && <Proveedores />}
        {/* Vista del módulo Equipos (obtiene sus datos de /api/v1/equipos…); se monta sin props y aislada. */}
        {actual === 'equipos' && (
          <LimiteError titulo="Equipos y mantenimiento no disponible" descripcion="No se pudo mostrar esta vista, que usa los mismos datos del módulo Equipos. Vuelve a abrir la pestaña o consulta el equipo desde el módulo Equipos.">
            <EquiposMantenimiento />
          </LimiteError>
        )}
        {actual === 'movil' && <MovilAlmacen onSelectLot={setSelectedLot} />}
        {actual === 'reportes' && <Reportes />}
      </div>

      <LoteDetalle
        lotId={selectedLot}
        open={!!selectedLot}
        onOpenChange={(o) => !o && setSelectedLot(null)}
        onSelectSku={(skuId) => { setSelectedSku(skuId); }}
      />
      <ArticuloDetalle
        skuId={selectedSku}
        open={!!selectedSku}
        onOpenChange={(o) => !o && setSelectedSku(null)}
        onSelectLot={(lot) => setSelectedLot(lot)}
      />
    </div>
  );
};

export default InventariosPage;
