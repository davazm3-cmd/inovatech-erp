import { useCallback, useEffect, useMemo, useState } from 'react';
import { Helmet } from 'react-helmet';
import { ArrowLeft, Lock, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import BarraDesplazable from '@/components/ui/barra-desplazable';
import { useApiQuery } from '@/lib/useApi';
import { useSession } from '@/lib/session';
import { pestanaVisible } from '@/lib/orderConfig';
import Centro from './Centro';
import Consolidador from './Consolidador';
import Empaque from './Empaque';
import AlmacenSalida from './AlmacenSalida';
import Despacho from './Despacho';
import Mensajero from './Mensajero';
import Recepcion from './Recepcion';
import Caja from './Caja';
import Alertas from './Alertas';
import Custodia from './Custodia';
import FlujoLogistico from './FlujoLogistico';
import { LogisticaContext, VistaApi, fijarZona } from './shared';
import { avisarCambio } from './constantes';

const TABS = [
  { id: 'centro', label: 'Centro de Logística', icon: 'LayoutGrid' },
  { id: 'flujo', label: 'Flujo y Entregas', icon: 'Flow' },
  { id: 'consolidador', label: 'Consolidador', icon: 'Boxes' },
  { id: 'empaque', label: 'Empaque', icon: 'Package' },
  { id: 'almacen', label: 'Almacén de salida', icon: 'Warehouse' },
  { id: 'despacho', label: 'Despacho', icon: 'Route' },
  { id: 'mensajero', label: 'Mensajero', icon: 'Smartphone' },
  { id: 'recepcion', label: 'Recepción', icon: 'ClipboardCheck' },
  { id: 'custodia', label: 'Cadena de custodia', icon: 'ShieldCheck' },
  { id: 'caja', label: 'Caja', icon: 'Banknote' },
  { id: 'alertas', label: 'Alertas', icon: 'Bell' },
];

const ICONS = {
  Flow: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><circle cx="5" cy="6" r="2"/><circle cx="19" cy="18" r="2"/><path d="M7 6h6a4 4 0 0 1 4 4v0a4 4 0 0 1-4 4H9a4 4 0 0 0-4 4v0"/><path d="M15 18h2"/></svg>,
  LayoutGrid: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/></svg>,
  Boxes: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M2.97 12.92A2 2 0 0 0 2 14.63v3.24a2 2 0 0 0 .97 1.71l3 1.8a2 2 0 0 0 2.06 0L12 19v-5.5l-5-3-4.03 2.42Z"/><path d="m7 16.5-4-2.5"/><path d="M7 16.5l5-3"/><path d="M7 16.5V22"/><path d="M12 13.5V19l3.97 2.38a2 2 0 0 0 2.06 0l3-1.8a2 2 0 0 0 .97-1.71v-3.24a2 2 0 0 0-.97-1.71L17 10.5l-5 3Z"/><path d="m17 13.5 4-2.5"/><path d="M17 13.5l-5 3"/><path d="M17 13.5V19"/></svg>,
  Package: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="m7.5 4.27 9 5.15"/><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/></svg>,
  Warehouse: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M22 8.35V20a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8.35A2 2 0 0 1 3.26 6.5l14-3.5A2 2 0 0 1 20 5v.35Z"/><path d="M6 18h12"/><path d="M6 14h12"/><path d="M6 10h12"/></svg>,
  Route: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><circle cx="6" cy="19" r="3"/><path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15"/><circle cx="18" cy="5" r="3"/></svg>,
  Smartphone: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><rect x="5" y="2" width="14" height="20" rx="2" ry="2"/><path d="M12 18h.01"/></svg>,
  ClipboardCheck: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><rect x="8" y="2" width="8" height="4" rx="1" ry="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="m9 14 2 2 4-4"/></svg>,
  Banknote: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2"/><path d="M6 12h.01M18 12h.01"/></svg>,
  Bell: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M10.268 21a2 2 0 0 0 3.464 0"/><path d="M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326"/></svg>,
  ShieldCheck: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/></svg>,
};

// Logística conectada al API (/api/v1/logistica/*). Los permisos y estados vienen del servidor: la interfaz solo
// presenta (oculta o deshabilita) y cada acción se vuelve a autorizar. Sin selectores de rol ni de estado simulados.
// `flowModel` se conserva en la firma (DashboardPage lo entrega) pero el flujo logístico lee sus propios datos reales.
// Las pestañas visibles salen de lib/orderConfig.js (pestanaVisible, AUD-65): Caja, para quien custodia el efectivo o lo recibe en
// Finanzas, el mismo criterio del servidor; son las reglas que consultan los botones de otros módulos que llevan a Logística.
const LogisticaCompleta = ({ volver, quickNav }) => {
  const { can } = useSession();
  const [tab, setTab] = useState('centro');
  const opciones = useApiQuery('/logistica/opciones');
  const resumen = useApiQuery('/logistica/resumen');
  const reloadResumen = resumen.reload;

  // Navegación rápida desde el sidebar contextual global (solo hacia una pestaña que la sesión puede abrir).
  useEffect(() => {
    if (quickNav && quickNav.module === 'logistica' && quickNav.key && pestanaVisible('logistica', quickNav.key, can)) setTab(quickNav.key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quickNav?.nonce]);

  useEffect(() => { fijarZona(opciones.data?.timezone); }, [opciones.data?.timezone]);

  const cambio = useCallback(() => {
    reloadResumen();
    avisarCambio();
  }, [reloadResumen]);

  const ctx = useMemo(() => ({
    opciones: opciones.data,
    permisos: opciones.data?.permisos ?? {},
    today: opciones.data?.today,
    navegar: setTab,
    cambio,
    recargarOpciones: opciones.reload,
  }), [opciones.data, opciones.reload, cambio]);

  const r = resumen.data;
  const counts = r ? {
    centro: r.centro, consolidador: r.consolidador, empaque: r.empaque, almacen: r.almacen, despacho: r.despacho,
    mensajero: r.mensajero, recepcion: r.recepcion, custodia: r.custodia, caja: r.caja ?? undefined, alertas: r.alertas,
  } : {};
  const operar = Boolean(ctx.permisos.operar);
  // AUD-66: «← Órdenes», o «← Inicio» para quien no ve Órdenes; no aparece en su pantalla de inicio.
  const regreso = volver?.(tab);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Helmet>
        <title>Logística · LAB INOVATECH</title>
        <meta
          name="description"
          content="Módulo de Logística conectado al servidor: centro de coordinación, flujo y entregas, recolecciones, consolidador N/M partidas y bultos, empaque con receta y sellado, almacén de salida con celdas, despacho y rutas, mensajero, acuse de entrega, cadena de custodia, custodia de efectivo y alertas."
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
            <h1 className="text-base font-bold tracking-tight">Logística</h1>
            <p className="text-[11px] text-muted-foreground">
              Recolección, consolidación, empaque, almacén de salida, rutas, mensajero, acuse y caja
            </p>
          </div>
        </div>

        {opciones.data && (
          <span
            className={cn('inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs',
              operar ? 'border-primary/30 bg-primary/5 text-primary' : 'border-amber-200 bg-amber-50 text-amber-700')}
            title="Permisos de tu sesión (el servidor vuelve a autorizar cada acción)"
            data-testid="logistica-permiso"
          >
            {operar ? <ShieldCheck className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
            {operar ? 'Coordinación logística' : 'Solo lectura'}
          </span>
        )}
      </div>

      {/* Sub-navegación */}
      <BarraDesplazable className="flex shrink-0 items-center gap-0.5 border-b bg-card px-3 sm:px-5" role="tablist" aria-label="Pestañas de Logística" testId="barra-pestanas-logistica">
        {TABS.filter((t) => pestanaVisible('logistica', t.id, can)).map((t) => {
          const active = t.id === tab;
          const count = counts[t.id];
          const Icon = ICONS[t.icon];
          return (
            <button
              key={t.id}
              role="tab"
              aria-selected={active}
              data-testid={`tab-${t.id}`}
              onClick={() => setTab(t.id)}
              className={cn(
                'relative flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap px-3 text-[13px] font-medium transition-colors',
                active ? 'text-primary' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {Icon && <Icon className="h-4 w-4" />}
              {t.label}
              {typeof count === 'number' && count > 0 && (
                <span className={cn(
                  'rounded-full px-1.5 py-0.5 text-[10px] font-semibold',
                  active ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground',
                )}>{count}</span>
              )}
              {active && <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-t-full bg-primary" />}
            </button>
          );
        })}
      </BarraDesplazable>

      {/* Contenido */}
      <div className="flex min-h-0 flex-1 flex-col">
        <VistaApi query={opciones} label="Cargando Logística…" restrictedTitle="Logística restringida"
          restrictedDescription="Tu perfil no tiene permiso para ver Logística (logistica.leer).">
          {() => (
            <LogisticaContext.Provider value={ctx}>
              {tab === 'flujo' && <FlujoLogistico />}
              {tab === 'centro' && <Centro />}
              {tab === 'consolidador' && <Consolidador />}
              {tab === 'empaque' && <Empaque />}
              {tab === 'almacen' && <AlmacenSalida />}
              {tab === 'despacho' && <Despacho />}
              {tab === 'mensajero' && <Mensajero />}
              {tab === 'recepcion' && <Recepcion />}
              {tab === 'custodia' && <Custodia />}
              {tab === 'caja' && <Caja />}
              {tab === 'alertas' && <Alertas />}
            </LogisticaContext.Provider>
          )}
        </VistaApi>
      </div>
    </div>
  );
};

// LOG-03 (David, 2026-11-30 DV-1130-06 y 2026-12-01 P-3): quien solo tiene el rol «Mensajero» (logistica.mensajero, sin logistica.leer)
// ve únicamente su ruta: ni centro, ni flujo, ni caja. Cada acción se vuelve a autorizar en el servidor, que limita todo a su ruta.
const LogisticaMensajero = ({ volver }) => {
  const ctx = useMemo(() => ({
    opciones: null, permisos: { mensajero: true }, today: undefined, navegar: () => {}, cambio: () => {}, recargarOpciones: () => {},
  }), []);
  const regreso = volver?.('mensajero');
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="logistica-mensajero">
      <Helmet><title>Mi ruta · LAB INOVATECH</title></Helmet>
      <div className="flex shrink-0 flex-wrap items-center gap-3 border-b bg-card px-4 py-3 sm:px-6">
        {regreso && (
          <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-muted-foreground" onClick={regreso.ir} data-testid="modulo-volver">
            <ArrowLeft className="h-4 w-4" /> {regreso.etiqueta}
          </Button>
        )}
        <div>
          <h1 className="text-base font-bold tracking-tight">Mi ruta</h1>
          <p className="text-[11px] text-muted-foreground">Tus paradas: confirma la entrega con evidencia, marca las no entregadas y registra el efectivo que cobras</p>
        </div>
      </div>
      <LogisticaContext.Provider value={ctx}><Mensajero /></LogisticaContext.Provider>
    </div>
  );
};

const LogisticaPage = (props) => {
  const { can } = useSession();
  return can('logistica.leer') ? <LogisticaCompleta {...props} /> : <LogisticaMensajero {...props} />;
};

export default LogisticaPage;
