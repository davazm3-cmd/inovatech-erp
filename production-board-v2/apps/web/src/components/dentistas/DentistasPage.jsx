import { useCallback, useEffect, useMemo, useState } from 'react';
import { Helmet } from 'react-helmet';
import { ArrowLeft, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useApiQuery } from '@/lib/useApi';
import { useSession } from '@/lib/session';
import { puedeAbrir } from '@/lib/orderConfig';
import ResumenDentistas from './ResumenDentistas';
import BarraDentistas from './BarraDentistas';
import Subvistas from '@/components/inventarios/Subvistas';
import DirectorioClinicas from './DirectorioClinicas';
import DirectorioDoctores from './DirectorioDoctores';
import Preferencias from './Preferencias';
import Historial from './Historial';
import Estadisticas from './Estadisticas';
import Notas from './Notas';
import Archivos from './Archivos';
import { useRegistro } from '@/lib/useRegistro';
import FichaClinica from './FichaClinica';
import FichaDoctor from './FichaDoctor';
import PortalClinica from './PortalClinica';
import { EVENTO_CAMBIO } from './catalogos';

// Vistas (SPEC-DENTISTAS RD-01, RD-02, maqueta aprobada por David 2026-12-04). Resumen salió de la barra (ahora es una ventana);
// Estado de cuenta salió del módulo (D-D2: vive en Finanzas); Estadísticas está en «Más» (DD-1, David 2026-12-04); Preferencias es
// subvista de Doctores. Las claves anteriores que siguen llegando (navegación rápida, direcciones guardadas) se traducen con `vistaDentistas`.
const TABS = [
  { id: 'clinicas', label: 'Clínicas' },
  { id: 'doctores', label: 'Doctores' },
  { id: 'historial', label: 'Historial' },
  { id: 'estadisticas', label: 'Estadísticas' },
  { id: 'notas', label: 'Notas internas' },
  { id: 'archivos', label: 'Archivos' },
];
const VISTA_DE = { resumen: 'clinicas', cuenta: 'clinicas', preferencias: 'doctores' };
const SUBVISTA_DE = { preferencias: 'preferencias' };
export const vistaDentistas = (key) => {
  const tab = VISTA_DE[key] ?? key;
  if (!TABS.some((t) => t.id === tab)) return null;
  return { tab, sub: SUBVISTA_DE[key] };
};

// Props de DashboardPage: volver (AUD-66), onNavigateModule, quickNav, orders (no se usa: el módulo lee sus datos del API) y los
// filtros cruzados onOpenOrdenes / onOpenProduccion, que reciben UUID: {doctorId} y/o {clinicaId} (solo llegan si la sesión puede
// abrir ese módulo, AUD-65).
const DentistasPage = ({ volver, onNavigateModule, quickNav, onOpenOrdenes, onOpenProduccion }) => {
  const { can, session } = useSession();
  const [tab, setTab] = useState('clinicas');
  const [subDoctores, setSubDoctores] = useState('directorio');
  // Fichas de clínica y doctor (panel, Fase 1 del registro en la URL): el registro es el ID INTERNO (CLN y DOC son editables) y va con
  // su pestaña, la vigente: clínica en «clinicas», doctor en «doctores». Una ficha que se abre desde otra pestaña (Resumen, Historial,
  // la ficha de otra entidad) no cabe en la dirección y usa estado local; cambiar de pestaña quita el registro.
  const { registro, abrir: abrirRegistro, cerrar: cerrarRegistro } = useRegistro({ pagina: false });
  const [clinicaLocal, setClinicaLocal] = useState(null);
  const [doctorLocal, setDoctorLocal] = useState(null);
  const clinicaId = (tab === 'clinicas' && registro) || clinicaLocal;
  const doctorId = (tab === 'doctores' && registro) || doctorLocal;
  const setClinicaId = useCallback((id) => {
    setClinicaLocal(null);
    if (id && tab === 'clinicas') abrirRegistro(id);
    else { if (!id && tab === 'clinicas') cerrarRegistro(); setClinicaLocal(id || null); }
  }, [tab, abrirRegistro, cerrarRegistro]);
  const setDoctorId = useCallback((id) => {
    setDoctorLocal(null);
    if (id && tab === 'doctores') abrirRegistro(id);
    else { if (!id && tab === 'doctores') cerrarRegistro(); setDoctorLocal(id || null); }
  }, [tab, abrirRegistro, cerrarRegistro]);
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
    if (!quickNav || quickNav.module !== 'dentistas') return;
    const v = vistaDentistas(quickNav.key);
    if (!v) return;
    setTab(v.tab);
    cerrarRegistro();
    if (v.tab === 'doctores') setSubDoctores(v.sub ?? 'directorio');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quickNav?.nonce]);

  // Tras cualquier cambio confirmado por el servidor se releen contadores, opciones y la lista visible (version).
  const [version, setVersion] = useState(0);
  const reloadResumen = resumen.reload, reloadOpciones = opciones.reload;
  const cambiado = useCallback(() => {
    reloadResumen(); reloadOpciones(); setVersion((v) => v + 1);
    window.dispatchEvent(new CustomEvent(EVENTO_CAMBIO)); // el Resumen (ventana) relee sus cifras
  }, [reloadResumen, reloadOpciones]);
  const irA = useCallback((id, filtro) => {
    const v = vistaDentistas(id);
    if (!v) return;
    if (v.tab === 'historial') setFiltroHistorial(filtro ?? null);
    if (v.tab === 'doctores') setSubDoctores(v.sub ?? 'directorio');
    if (v.tab !== tab) cerrarRegistro();
    setTab(v.tab);
  }, [tab, cerrarRegistro]);
  const conteos = resumen.data?.conteos ?? {};
  // AUD-66: «← Órdenes», o «← Inicio» para quien no ve Órdenes; no aparece en su pantalla de inicio.
  const regreso = volver?.(tab);
  const comunes = { perms, opciones: opciones.data, version, onChanged: cambiado, onNavigateModule, onNavigateTab: irA, onOpenOrdenes, onOpenProduccion,
    onOpenClinica: setClinicaId, onOpenDoctor: setDoctorId, onOpenPortal: setPortalId };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Helmet>
        <title>Dentistas · Mancilla InovvaTech</title>
        <meta name="description" content="Módulo Dentistas: clínicas y doctores del laboratorio dental. Directorios, fichas, preferencias, historial de órdenes, notas internas privadas y archivos." />
      </Helmet>

      {/* Único renglón de encabezado (RD-03): regreso, vistas, Resumen y Actualizar. */}
      <BarraDentistas
        tabs={TABS}
        value={tab}
        onChange={(id) => irA(id)}
        counts={conteos}
        left={regreso && (
          <Button variant="ghost" size="sm" className="h-8 gap-1 px-2 text-muted-foreground" onClick={regreso.ir} data-testid="modulo-volver"
            title={regreso.etiqueta === 'Órdenes' ? 'Volver a Órdenes de trabajo' : 'Volver a tu pantalla de inicio'} aria-label={regreso.etiqueta}>
            <ArrowLeft className="h-4 w-4" /> <span className="hidden sm:inline">{regreso.etiqueta}</span>
          </Button>
        )}
        right={(
          <div className="flex shrink-0 items-center gap-1.5">
            <ResumenDentistas query={resumen} perms={perms} onElegir={irA} onOpenClinica={setClinicaId} onOpenDoctor={setDoctorId} onNavigateModule={onNavigateModule} />
            <Button variant="ghost" size="sm" className="h-8 shrink-0 gap-1.5 px-2 text-xs text-muted-foreground" onClick={cambiado} disabled={resumen.loading}
              data-testid="dentistas-actualizar">
              <RefreshCw className={cn('h-3.5 w-3.5', resumen.loading && 'animate-spin')} /> <span className="hidden sm:inline">Actualizar</span>
            </Button>
          </div>
        )}
      />

      <div className="flex min-h-0 flex-1 flex-col">
        {tab === 'clinicas' && <DirectorioClinicas {...comunes} />}
        {tab === 'doctores' && (
          <>
            <Subvistas ariaLabel="Doctores" value={subDoctores} onChange={setSubDoctores} opciones={[
              { id: 'directorio', label: 'Directorio', testId: 'dent-sub-directorio' },
              { id: 'preferencias', label: 'Preferencias', testId: 'dent-sub-preferencias' },
            ]} />
            {subDoctores === 'directorio' && <DirectorioDoctores {...comunes} />}
            {subDoctores === 'preferencias' && <Preferencias {...comunes} />}
          </>
        )}
        {tab === 'historial' && <Historial {...comunes} filtroInicial={filtroHistorial} />}
        {tab === 'estadisticas' && <Estadisticas {...comunes} />}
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
