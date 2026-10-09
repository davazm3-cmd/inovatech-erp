import { useCallback, useEffect, useState } from 'react';
import { Helmet } from 'react-helmet';
import { ArrowLeft, Lock, ShieldCheck, RefreshCw, Banknote, ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import BarraDesplazable from '@/components/ui/barra-desplazable';
import { useSession } from '@/lib/session';
import { useApiQuery } from '@/lib/useApi';
import { pestanaVisible, puedeAbrir } from '@/lib/orderConfig';
import Resumen from './Resumen';
import CuentasPorCobrar from './CuentasPorCobrar';
import EstadosCuenta from './EstadosCuenta';
import Pagos from './Pagos';
import Notas from './Notas';
import Cobranza from './Cobranza';
import Aging from './Aging';
import ActivosReposicion from './ActivosReposicion';
import Configuracion from './Configuracion';
import NominaProductiva from './NominaProductiva';
import InventarioValuacion from './InventarioValuacion';
import ComprasCxP from './ComprasCxP';
import Rentabilidad from './Rentabilidad';
import FlowEconomics from './FlowEconomics';
import { money, useAlCambiarFinanzas } from './shared';

// Finanzas conectado al servidor: cada pestaña lee del API con su propio estado de carga, error y 403; las acciones son
// comandos (idempotentes, con CSRF) y al terminar se vuelven a leer los datos. Las facultades que se muestran
// (registrar, aplicar, reversar, pagar proveedores…) vienen del servidor; el servidor las vuelve a evaluar en cada
// comando. Fase 2: rentabilidad por orden, valuación de inventario, compras y cuentas por pagar, activos y reposición.
// Una pestaña que exige un permiso de otro módulo (costos de inventario, lectura de Equipos) solo se muestra con él; las demás
// exigen finanzas.leer. DEC-5 (David, 2026-10-05): quien tiene «Pagos y costos» sin Finanzas ve solo Nómina productiva y la
// valuación de inventario. Las reglas viven en lib/orderConfig.js (pestanaVisible, AUD-65): las mismas que consultan los botones
// de otros módulos que llevan a una pestaña de Finanzas.
const TABS = [
  { id: 'resumen', label: 'Resumen y tendencia', icon: 'LayoutDashboard' },
  { id: 'flow-economics', label: 'Rentabilidad por Unidad de Producción', icon: 'Flow' },
  { id: 'cxc', label: 'Cuentas por cobrar', icon: 'Users', count: (c) => c.cuentas_con_saldo },
  { id: 'estados', label: 'Estados de cuenta', icon: 'ScrollText' },
  { id: 'pagos', label: 'Pagos y aplicaciones', icon: 'Wallet', count: (c) => c.pagos_con_remanente },
  { id: 'notas', label: 'Notas de crédito y cargo', icon: 'FileText' },
  { id: 'cobranza', label: 'Cobranza', icon: 'PhoneCall', count: (c) => c.casos_activos },
  { id: 'aging', label: 'Aging por vencimiento', icon: 'Hourglass', count: (c) => c.cuentas_vencidas },
  { id: 'nomina', label: 'Nómina productiva', icon: 'Coins' },
  { id: 'rentabilidad', label: 'Rentabilidad por orden', icon: 'TrendingUp' },
  { id: 'inventario', label: 'Inventario · valuación', icon: 'Boxes' },
  { id: 'compras', label: 'Compras y CxP', icon: 'ShoppingCart', count: (c) => c.cxp?.facturas_vencidas },
  { id: 'activos', label: 'Activos y reposición', icon: 'Building2' },
  { id: 'configuracion', label: 'Configuración financiera', icon: 'Settings2' },
];

const ICONS = {
  Flow: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><circle cx="5" cy="6" r="2"/><circle cx="19" cy="18" r="2"/><path d="M7 6h6a4 4 0 0 1 4 4v0a4 4 0 0 1-4 4H9a4 4 0 0 0-4 4v0"/><path d="M15 18h2"/></svg>,
  LayoutDashboard: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/></svg>,
  Users: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>,
  ScrollText: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M19 17V5a2 2 0 0 0-2-2H4"/><path d="M8 21h12a2 2 0 0 0 2-2v-1a1 1 0 0 0-1-1H11a1 1 0 0 0-1 1v1a2 2 0 1 1-4 0V5a2 2 0 1 0-4 0v2a1 1 0 0 0 1 1h3"/><path d="M15 8h-5"/><path d="M15 12h-5"/></svg>,
  Wallet: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 1 0-4h3a0 0 0 0 1 0 0v6a1 1 0 0 1-1 1H5a2 2 0 0 1-2-2V5"/><path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-1"/></svg>,
  FileText: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/></svg>,
  PhoneCall: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M13 8a3 3 0 0 1 3 3"/><path d="M13 4a7 7 0 0 1 7 7"/><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"/></svg>,
  Hourglass: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M5 22h14"/><path d="M5 2h14"/><path d="M17 22v-4.172a2 2 0 0 0-.586-1.414L12 12l-4.414 4.414A2 2 0 0 0 7 17.828V22"/><path d="M7 2v4.172a2 2 0 0 0 .586 1.414L12 12l4.414-4.414A2 2 0 0 0 17 6.172V2"/></svg>,
  Building2: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z"/><path d="M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2"/><path d="M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2"/><path d="M10 6h4"/><path d="M10 10h4"/><path d="M10 14h4"/><path d="M10 18h4"/></svg>,
  Settings2: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M20 7h-9"/><path d="M14 17H5"/><circle cx="17" cy="17" r="3"/><circle cx="7" cy="7" r="3"/></svg>,
  Coins: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><circle cx="8" cy="8" r="6"/><path d="M18.09 10.37A6 6 0 1 1 10.34 18"/><path d="M7 6h1v4"/><path d="m16.71 13.88.7.71-2.82 2.82"/></svg>,
  TrendingUp: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M16 7h6v6"/><path d="m22 7-8.5 8.5-5-5L2 17"/></svg>,
  Boxes: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M2.97 12.92A2 2 0 0 0 2 14.63v3.24a2 2 0 0 0 .97 1.71l3 1.8a2 2 0 0 0 2.06 0L12 19v-5.5l-5-3-4.03 2.42Z"/><path d="m7 16.5-4-2.5"/><path d="M7 16.5l5-3"/><path d="M7 16.5V22"/><path d="M12 13.5V19l3.97 2.38a2 2 0 0 0 2.06 0l3-1.8a2 2 0 0 0 .97-1.71v-3.24a2 2 0 0 0-.97-1.71L17 10.5l-5 3Z"/><path d="m17 13.5 4-2.5"/><path d="M17 13.5l-5 3"/><path d="M17 13.5V19"/></svg>,
  ShoppingCart: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><circle cx="8" cy="21" r="1"/><circle cx="19" cy="21" r="1"/><path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12"/></svg>,
};

const FinanzasPage = ({ volver, onNavigateModule, quickNav, flowModel }) => {
  const { can } = useSession();
  const tabs = TABS.filter((t) => pestanaVisible('finanzas', t.id, can));
  const [tab, setTab] = useState(() => tabs[0]?.id ?? 'resumen');
  // Foco al navegar entre pestañas (p. ej. de Cuentas por cobrar al estado de cuenta o a los pagos de un cliente).
  const [foco, setFoco] = useState(null);
  const irA = useCallback((id, f = null) => { setFoco(f ? { ...f, nonce: Date.now() } : null); setTab(id); }, []);
  // Contadores de pestañas y facultades del actor (servidor). Se vuelven a leer tras cada comando del módulo.
  const contadores = useApiQuery(can('finanzas.leer') ? '/finanzas/contadores' : null);
  useAlCambiarFinanzas(contadores.reload);
  const c = contadores.data;
  const puede = c?.puede ?? {};
  const contextosPago = c?.contextos_pago ?? [];
  // AUD-65: un botón hacia otro módulo o pestaña se muestra solo si la sesión puede abrirla (p. ej. Inventarios › Compras o Valor).
  const canNavigate = useCallback((modulo, pestana = null) => puedeAbrir(modulo, pestana, can), [can]);

  // Navegación rápida desde el panel lateral (solo pestañas visibles para la sesión). Si la navegación trae un cliente
  // (`quickNav.customerId`, p. ej. desde Dentistas), la pestaña de destino lo preselecciona.
  useEffect(() => {
    if (quickNav && quickNav.module === 'finanzas' && quickNav.key && tabs.some((t) => t.id === quickNav.key)) {
      irA(quickNav.key, quickNav.customerId ? { customerId: quickNav.customerId } : null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quickNav?.nonce]);

  const soloLectura = !contextosPago.length && !puede.aplicar && !puede.reversar && !puede.notas && !puede.cobranza && !puede.configurar && !puede.cxp;
  const nav = { onNavigateModule, canNavigate };
  const efectivo = c?.efectivo_por_recibir;
  const avisoCaja = (tab === 'resumen' || tab === 'pagos') && efectivo && Number(efectivo.monto) > 0;
  // AUD-66: «← Órdenes», o «← Inicio» para quien no ve Órdenes; no aparece en su pantalla de inicio (Nómina productiva, AUD-53).
  const regreso = volver?.(tab);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Helmet>
        <title>Finanzas · LAB INOVATECH</title>
        <meta
          name="description"
          content="Finanzas del laboratorio: resumen, cuentas por cobrar y por pagar, antigüedad de saldos, estados de cuenta, pagos y su aplicación, notas de crédito y cargo, cobranza, rentabilidad por orden, valuación de inventario, activos y economía del flujo."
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
            <h1 className="text-base font-bold tracking-tight">Finanzas</h1>
            <p className="text-[11px] text-muted-foreground">
              {/* Sin finanzas.leer (p. ej., «Pagos y costos»), dice solo lo que la sesión ve. */}
              {can('finanzas.leer') ? 'Cuentas por cobrar y por pagar, cobranza, rentabilidad y activos' : tabs.map((t) => t.label).join(' · ')} · datos del servidor{c?.hoy ? ` · fecha del laboratorio ${c.hoy}` : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {c && (
            <span
              className={cn('inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-[11px]', soloLectura ? 'border-amber-200 bg-amber-50 text-amber-800' : 'border-primary/30 bg-accent text-primary')}
              title="Facultades evaluadas por el servidor para tu sesión"
              data-testid="fin-facultades"
            >
              {soloLectura ? <Lock className="h-3.5 w-3.5" /> : <ShieldCheck className="h-3.5 w-3.5" />}
              {soloLectura ? 'Solo lectura' : [contextosPago.length ? 'registra pagos' : null, puede.aplicar ? 'aplica' : null, puede.reversar ? 'reversa' : null,
                puede.notas ? 'emite notas' : null, puede.cobranza ? 'gestiona cobranza' : null, puede.cxp ? 'paga proveedores' : null].filter(Boolean).join(' · ') || 'Configura'}
            </span>
          )}
          <Button variant="outline" size="sm" className="h-8 gap-1.5 bg-card text-xs" onClick={() => window.dispatchEvent(new Event('finanzas:cambio'))}>
            <RefreshCw className={cn('h-3.5 w-3.5', contadores.loading && 'animate-spin')} /> Actualizar
          </Button>
        </div>
      </div>

      {/* Sub-navegación */}
      <BarraDesplazable className="flex shrink-0 items-center gap-0.5 border-b bg-card px-3 sm:px-5" role="tablist" aria-label="Pestañas de Finanzas" testId="barra-pestanas-finanzas">
        {tabs.map((t) => {
          const active = t.id === tab;
          const count = c && t.count ? t.count(c) : null;
          const Icon = ICONS[t.icon];
          return (
            <button
              key={t.id}
              role="tab"
              aria-selected={active}
              data-tab={t.id}
              onClick={() => irA(t.id)}
              className={cn(
                'relative flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap px-3 text-[13px] font-medium transition-colors',
                active ? 'text-primary' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {Icon && <Icon className="h-4 w-4" />}
              {t.label}
              {typeof count === 'number' && count > 0 && (
                <span className={cn('rounded-full px-1.5 py-0.5 text-[10px] font-semibold', active ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground')}>{count}</span>
              )}
              {active && <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-t-full bg-primary" />}
            </button>
          );
        })}
      </BarraDesplazable>

      {/* Efectivo cobrado por Logística y entregado por los mensajeros, pendiente de recibir en Caja (lo recibe Finanzas). */}
      {avisoCaja && (
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 sm:px-6" data-testid="fin-aviso-caja">
          <Banknote className="h-4 w-4 text-amber-700" />
          <p className="min-w-0 flex-1 text-[12px] text-amber-900">
            Logística: <span className="font-mono font-semibold">{money(efectivo.monto)}</span> en efectivo de {efectivo.registros} cobro(s) entregados por mensajeros, por recibir en Caja.
            {puede.cobranza ? ' Al recibirlo, regístralo como pago y concilia el registro.' : ''}
          </p>
          {canNavigate('logistica', 'caja') && (
            <Button variant="outline" size="sm" className="h-7 gap-1.5 bg-card text-[11px]" onClick={() => onNavigateModule?.('logistica', 'caja')}>
              Ir a Caja de Logística <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      )}

      {/* Contenido */}
      <div className="flex min-h-0 flex-1 flex-col">
        {tab === 'flow-economics' && <FlowEconomics model={flowModel} onConfigurar={() => setTab('configuracion')} />}
        {tab === 'resumen' && <Resumen onNavigate={irA} onConfigurar={() => setTab('configuracion')} />}
        {tab === 'cxc' && <CuentasPorCobrar puede={puede} onNavigate={irA} />}
        {tab === 'estados' && <EstadosCuenta foco={foco} />}
        {tab === 'pagos' && <Pagos puede={puede} contextosPago={contextosPago} hoy={c?.hoy} foco={foco} />}
        {tab === 'notas' && <Notas puede={puede} />}
        {tab === 'cobranza' && <Cobranza puede={puede} />}
        {tab === 'aging' && <Aging onConfigurar={() => setTab('configuracion')} />}
        {tab === 'nomina' && can('nomina.leer') && (
          // Nómina productiva pertenece al módulo de Destajo; Finanzas solo la monta.
          <NominaProductiva sim="normal" onRetry={() => {}} canEdit={can('nomina.aprobar', 'nomina.pagar')} onNavigateModule={onNavigateModule} />
        )}
        {tab === 'rentabilidad' && <Rentabilidad hoy={c?.hoy} />}
        {tab === 'inventario' && can('inventario.costos') && <InventarioValuacion {...nav} />}
        {tab === 'compras' && <ComprasCxP puede={puede} hoy={c?.hoy} onConfigurar={() => setTab('configuracion')} {...nav} />}
        {tab === 'activos' && can('equipos.leer') && <ActivosReposicion onConfigurar={() => setTab('configuracion')} {...nav} />}
        {tab === 'configuracion' && <Configuracion />}
      </div>
    </div>
  );
};

export default FinanzasPage;
