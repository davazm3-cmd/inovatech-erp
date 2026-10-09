import { useCallback, useEffect, useMemo, useState } from 'react';
import { Helmet } from 'react-helmet';
import { ArrowLeft, Lock, ShieldCheck, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import BarraDesplazable from '@/components/ui/barra-desplazable';
import { useApiQuery } from '@/lib/useApi';
import { useSession } from '@/lib/session';
import { puedeAbrir } from '@/lib/orderConfig';
import Resumen from './Resumen';
import DirectorioClinicas from './DirectorioClinicas';
import DirectorioDoctores from './DirectorioDoctores';
import Preferencias from './Preferencias';
import Historial from './Historial';
import Estadisticas from './Estadisticas';
import EstadoCuenta from './EstadoCuenta';
import Notas from './Notas';
import Archivos from './Archivos';
import FichaClinica from './FichaClinica';
import FichaDoctor from './FichaDoctor';
import PortalClinica from './PortalClinica';
import { EVENTO_CAMBIO } from '@/components/layout/summaries/DentistasSummary';

const TABS = [
  { id: 'resumen', label: 'Resumen', icon: 'LayoutDashboard' },
  { id: 'clinicas', label: 'Clínicas', icon: 'Building2' },
  { id: 'doctores', label: 'Doctores', icon: 'Stethoscope' },
  { id: 'preferencias', label: 'Preferencias', icon: 'SlidersHorizontal' },
  { id: 'historial', label: 'Historial', icon: 'History' },
  { id: 'estadisticas', label: 'Estadísticas', icon: 'BarChart3' },
  { id: 'cuenta', label: 'Estado de cuenta', icon: 'Wallet' },
  { id: 'notas', label: 'Notas internas', icon: 'Lock' },
  { id: 'archivos', label: 'Archivos', icon: 'FolderOpen' },
];

const ICONS = {
  LayoutDashboard: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><rect width="7" height="9" x="3" y="3" rx="1"/><rect width="7" height="5" x="14" y="3" rx="1"/><rect width="7" height="9" x="14" y="12" rx="1"/><rect width="7" height="5" x="3" y="16" rx="1"/></svg>,
  Building2: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z"/><path d="M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2"/><path d="M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2"/><path d="M10 6h4"/><path d="M10 10h4"/><path d="M10 14h4"/><path d="M10 18h4"/></svg>,
  Stethoscope: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M11 2v2"/><path d="M5 2v2"/><path d="M5 3H4a2 2 0 0 0-2 2v4a6 6 0 0 0 12 0V5a2 2 0 0 0-2-2h-1"/><path d="M8 15a6 6 0 0 0 12 0v-3"/><circle cx="20" cy="10" r="2"/></svg>,
  SlidersHorizontal: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><line x1="21" x2="14" y1="4" y2="4"/><line x1="10" x2="3" y1="4" y2="4"/><line x1="21" x2="12" y1="12" y2="12"/><line x1="8" x2="3" y1="12" y2="12"/><line x1="21" x2="16" y1="20" y2="20"/><line x1="12" x2="3" y1="20" y2="20"/><line x1="14" x2="14" y1="2" y2="6"/><line x1="8" x2="8" y1="10" y2="14"/><line x1="16" x2="16" y1="18" y2="22"/></svg>,
  History: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/></svg>,
  BarChart3: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M3 3v16a2 2 0 0 0 2 2h16"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/></svg>,
  Wallet: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1"/><path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4"/></svg>,
  Lock: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>,
  FolderOpen: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="m6 14 1.45-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.55 6a2 2 0 0 1-1.94 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.93a2 2 0 0 1 1.66.9l.82 1.2a2 2 0 0 0 1.66.9H18a2 2 0 0 1 2 2v2"/></svg>,
};

// Props de DashboardPage: volver (AUD-66), onNavigateModule, quickNav, orders (no se usa: el módulo lee sus datos del API) y los
// filtros cruzados onOpenOrdenes / onOpenProduccion, que reciben UUID: {doctorId} y/o {clinicaId} (solo llegan si la sesión puede
// abrir ese módulo, AUD-65).
const DentistasPage = ({ volver, onNavigateModule, quickNav, onOpenOrdenes, onOpenProduccion }) => {
  const { can, session } = useSession();
  const [tab, setTab] = useState('resumen');
  const [clinicaId, setClinicaId] = useState(null);
  const [doctorId, setDoctorId] = useState(null);
  const [portalId, setPortalId] = useState(null);
  const [filtroHistorial, setFiltroHistorial] = useState(null);
  const resumen = useApiQuery('/dentistas/resumen');
  const opciones = useApiQuery('/dentistas/opciones');

  // Permisos con alcance laboratorio (solo presentación: el servidor vuelve a autorizar cada lectura y comando). Los enlaces a otros
  // módulos se muestran solo si la sesión puede abrir su destino (AUD-65, puedeAbrir): «Ver en Órdenes» y «Ver en Producción», si
  // ve esos módulos; «Ir a Finanzas» y el estado de cuenta, si abre Finanzas › Estados de cuenta (finanzas.leer).
  const perms = useMemo(() => ({
    gestionar: can('dentistas.gestionar'),
    notas: can('dentistas.notas'),
    economia: can('ordenes.economia', 'finanzas.leer'),
    ordenes: puedeAbrir('ordenes', null, can),
    produccion: puedeAbrir('produccion', null, can),
    finanzas: puedeAbrir('finanzas', 'estados', can),
    zona: session?.laboratory_timezone,
  }), [can, session]);

  useEffect(() => {
    if (quickNav && quickNav.module === 'dentistas' && TABS.some((t) => t.id === quickNav.key)) setTab(quickNav.key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quickNav?.nonce]);

  // Tras cualquier cambio confirmado por el servidor se releen contadores, opciones y la lista visible (version).
  const [version, setVersion] = useState(0);
  const reloadResumen = resumen.reload, reloadOpciones = opciones.reload;
  const cambiado = useCallback(() => {
    reloadResumen(); reloadOpciones(); setVersion((v) => v + 1);
    window.dispatchEvent(new CustomEvent(EVENTO_CAMBIO)); // la barra lateral (DentistasSummary) relee su resumen
  }, [reloadResumen, reloadOpciones]);
  const irA = useCallback((id, filtro) => { if (id === 'historial') setFiltroHistorial(filtro ?? null); setTab(id); }, []);
  const conteos = resumen.data?.conteos ?? {};
  // AUD-66: «← Órdenes», o «← Inicio» para quien no ve Órdenes; no aparece en su pantalla de inicio.
  const regreso = volver?.(tab);
  const comunes = { perms, opciones: opciones.data, version, onChanged: cambiado, onNavigateModule, onNavigateTab: irA, onOpenOrdenes, onOpenProduccion,
    onOpenClinica: setClinicaId, onOpenDoctor: setDoctorId, onOpenPortal: setPortalId };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Helmet>
        <title>Dentistas · LAB INOVATECH</title>
        <meta name="description" content="Módulo Dentistas: clínicas y doctores del laboratorio dental. Directorios, fichas, preferencias, historial de órdenes, estadísticas, estado de cuenta con permiso, notas internas privadas y archivos." />
      </Helmet>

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
            <h1 className="text-base font-bold tracking-tight">Dentistas</h1>
            <p className="text-[11px] text-muted-foreground">Clínicas, doctores, preferencias e historial comercial</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className={cn('inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs', perms.gestionar ? 'border-primary/30 text-primary' : 'border-amber-200 text-amber-700')}
            title="Permisos de tu sesión; el servidor los vuelve a comprobar en cada acción">
            {perms.gestionar ? <ShieldCheck className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
            {perms.gestionar ? 'Gestión de clínicas y doctores' : 'Solo lectura'}
            {perms.economia ? ' · con importes' : ''}
          </span>
          <Button variant="outline" size="sm" className="h-8 gap-1.5 bg-card text-xs" onClick={cambiado} disabled={resumen.loading}>
            <RefreshCw className={cn('h-3.5 w-3.5', resumen.loading && 'animate-spin')} /> Actualizar
          </Button>
        </div>
      </div>

      <BarraDesplazable className="flex shrink-0 items-center gap-0.5 border-b bg-card px-3 sm:px-5" role="tablist" aria-label="Pestañas de Dentistas" testId="barra-pestanas-dentistas">
        {TABS.map((t) => {
          const active = t.id === tab;
          const count = conteos[t.id];
          const Icon = ICONS[t.icon];
          return (
            <button key={t.id} role="tab" aria-selected={active} onClick={() => irA(t.id)}
              className={cn('relative flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap px-3 text-[13px] font-medium transition-colors', active ? 'text-primary' : 'text-muted-foreground hover:text-foreground')}>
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

      <div className="flex min-h-0 flex-1 flex-col">
        {tab === 'resumen' && <Resumen query={resumen} {...comunes} />}
        {tab === 'clinicas' && <DirectorioClinicas {...comunes} />}
        {tab === 'doctores' && <DirectorioDoctores {...comunes} />}
        {tab === 'preferencias' && <Preferencias {...comunes} />}
        {tab === 'historial' && <Historial {...comunes} filtroInicial={filtroHistorial} />}
        {tab === 'estadisticas' && <Estadisticas {...comunes} />}
        {tab === 'cuenta' && <EstadoCuenta {...comunes} />}
        {tab === 'notas' && <Notas {...comunes} />}
        {tab === 'archivos' && <Archivos {...comunes} />}
      </div>

      {clinicaId && <FichaClinica key={clinicaId} clienteId={clinicaId} onClose={() => setClinicaId(null)} {...comunes}
        onOpenPortal={(id) => { setClinicaId(null); setPortalId(id); }} onOpenDoctor={(id) => { setClinicaId(null); setDoctorId(id); }} />}
      {doctorId && <FichaDoctor key={doctorId} doctorId={doctorId} onClose={() => setDoctorId(null)} {...comunes}
        onOpenClinica={(id) => { setDoctorId(null); setClinicaId(id); }} />}
      {portalId && <PortalClinica key={portalId} clienteId={portalId} onClose={() => setPortalId(null)} {...comunes} />}
    </div>
  );
};

export default DentistasPage;
