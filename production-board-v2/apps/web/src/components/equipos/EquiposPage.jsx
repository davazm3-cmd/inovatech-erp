import { useEffect, useState } from 'react';
import { Helmet } from 'react-helmet';
import { ArrowLeft, Lock, ShieldCheck, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import BarraDesplazable from '@/components/ui/barra-desplazable';
import { EquiposProvider, useEquipos } from './datos';
import { EstadoConsulta } from './shared';
import Catalogo from './Catalogo';
import FichaTecnica from './FichaTecnica';
import Mantenimiento from './Mantenimiento';
import UsoReal from './UsoReal';
import Alertas from './Alertas';
import Historial from './Historial';
import Bloqueos from './Bloqueos';
import VidaUtil from './VidaUtil';
import Financiero from './Financiero';

const TABS = [
  { id: 'catalogo', label: 'Catálogo', icon: 'Boxes' },
  { id: 'ficha', label: 'Ficha técnica', icon: 'FileText' },
  { id: 'mantenimiento', label: 'Mantenimiento', icon: 'Wrench' },
  { id: 'uso', label: 'Uso real', icon: 'Activity' },
  { id: 'alertas', label: 'Alertas', icon: 'Bell' },
  { id: 'historial', label: 'Historial', icon: 'History' },
  { id: 'bloqueos', label: 'Bloqueos', icon: 'ShieldAlert' },
  { id: 'vidautil', label: 'Vida útil', icon: 'Hourglass' },
  { id: 'financiero', label: 'Financiero', icon: 'Coins' },
];

const ICONS = {
  Boxes: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M2.97 12.92A2 2 0 0 0 2 14.63v3.24a2 2 0 0 0 .97 1.71l3 1.8a2 2 0 0 0 2.06 0L12 19v-5.5l-4.97 2.9a2 2 0 0 1-2.06 0z"/><path d="m7 16.5-4-2.5"/><path d="M9.5 7.5 12 9l2.5-1.5"/><path d="M7 10v4"/><path d="M17 10v4"/><path d="m16 16.5 4-2.5"/></svg>,
  FileText: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M16 13H8"/><path d="M16 17H8"/><path d="M10 9H8"/></svg>,
  Wrench: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>,
  Activity: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2"/></svg>,
  Bell: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M10.268 21a2 2 0 0 0 3.464 0"/><path d="M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326"/></svg>,
  History: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/></svg>,
  ShieldAlert: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>,
  Hourglass: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M5 22h14"/><path d="M5 2h14"/><path d="M17 22v-4.172a2 2 0 0 0-.586-1.414L12 12l-4.414 4.414A2 2 0 0 0 7 17.828V22"/><path d="M7 2v4.172a2 2 0 0 0 .586 1.414L12 12l4.414-4.414A2 2 0 0 0 17 6.172V2"/></svg>,
  Coins: (p) => <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><circle cx="8" cy="8" r="6"/><path d="M18.09 10.37A6 6 0 1 1 10.34 18"/><path d="M7 6h1v4"/><path d="m16.71 13.88.7.71-2.82 2.82"/></svg>,
};

const EquiposPage = (props) => (
  <EquiposProvider>
    <EquiposContenido {...props} />
  </EquiposProvider>
);

const EquiposContenido = ({ volver, onNavigateModule, quickNav }) => {
  const { equipos, resumen, lista, puedeGestionar, refresh } = useEquipos();
  const [tab, setTab] = useState('catalogo');
  const [selectedId, setSelectedId] = useState(null);

  // Equipo seleccionado por defecto: el primero del catálogo una vez cargado.
  useEffect(() => {
    if (!selectedId && lista.length) setSelectedId(lista[0].id);
  }, [lista, selectedId]);

  // Navegación rápida desde el sidebar contextual global.
  useEffect(() => {
    if (quickNav && quickNav.module === 'equipos' && quickNav.key) setTab(quickNav.key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quickNav?.nonce]);

  const r = resumen.data;
  const counts = {
    catalogo: r ? r.registrados + r.retirados : undefined,
    mantenimiento: r?.ordenes_abiertas,
    alertas: r?.alertas_total,
    historial: r?.fallas_abiertas,
    bloqueos: r?.bloqueos_vigentes,
  };
  const abrirFicha = (id) => { setSelectedId(id); setTab('ficha'); };
  const abrirMantenimiento = (id) => { setSelectedId(id); setTab('mantenimiento'); };
  const comun = { selectedId, setSelectedId, onOpenFicha: abrirFicha, onOpenMantenimiento: abrirMantenimiento };
  // AUD-66: «← Órdenes», o «← Inicio» para quien no ve Órdenes; no aparece en su pantalla de inicio.
  const regreso = volver?.(tab);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Helmet>
        <title>Equipos · LAB INOVATECH</title>
        <meta
          name="description"
          content="Módulo de Equipos: gestión de fresadoras, escáneres, impresoras 3D, hornos, compresores y otros equipos críticos del laboratorio dental. Estado técnico, mantenimiento preventivo, uso real, alertas, historial de fallas, bloqueo productivo, vida útil y apartado financiero informativo."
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
            <h1 className="text-base font-bold tracking-tight">Equipos</h1>
            <p className="text-[11px] text-muted-foreground">
              Fresadoras, escáneres, impresoras 3D, hornos y compresores
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Acceso efectivo según los permisos de la sesión (el servidor vuelve a autorizar cada acción). */}
          <span className={cn('inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs',
            puedeGestionar ? 'border-primary/30 text-primary' : 'border-amber-200 text-amber-700')}
          >
            {puedeGestionar ? <ShieldCheck className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
            {puedeGestionar ? 'Gestión de equipos' : 'Solo lectura'}
          </span>
          <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={refresh} disabled={equipos.loading}>
            <RefreshCw className={cn('h-3.5 w-3.5', equipos.loading && 'animate-spin')} /> Actualizar
          </Button>
        </div>
      </div>

      {/* Sub-navegación */}
      <BarraDesplazable className="flex shrink-0 items-center gap-0.5 border-b bg-card px-3 sm:px-5" role="tablist" aria-label="Pestañas de Equipos" testId="barra-pestanas-equipos">
        {TABS.map((t) => {
          const active = t.id === tab;
          const count = counts[t.id];
          const Icon = ICONS[t.icon];
          return (
            <button
              key={t.id}
              role="tab"
              aria-selected={active}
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

      {/* Contenido: estados reales (cargando, error, sin permiso) del catálogo compartido. */}
      <div className="flex min-h-0 flex-1 flex-col">
        <EstadoConsulta query={equipos} restrictedDescription="Tu perfil no tiene permiso para consultar Equipos (equipos.leer).">
          {tab === 'catalogo' && <Catalogo onSelect={abrirFicha} />}
          {tab === 'ficha' && <FichaTecnica {...comun} />}
          {tab === 'mantenimiento' && <Mantenimiento {...comun} />}
          {tab === 'uso' && <UsoReal {...comun} />}
          {tab === 'alertas' && <Alertas {...comun} />}
          {tab === 'historial' && <Historial {...comun} />}
          {tab === 'bloqueos' && <Bloqueos {...comun} />}
          {tab === 'vidautil' && <VidaUtil {...comun} />}
          {tab === 'financiero' && <Financiero {...comun} onNavigateModule={onNavigateModule} />}
        </EstadoConsulta>
      </div>
    </div>
  );
};

export default EquiposPage;
