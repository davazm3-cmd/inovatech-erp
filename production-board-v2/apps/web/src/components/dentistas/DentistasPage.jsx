import { useCallback, useEffect, useMemo, useState } from 'react';
import { Helmet } from 'react-helmet';
import { RefreshCw } from 'lucide-react';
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
import { useDireccion, VISTA_PAGINA } from '@/lib/useRegistro';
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
  // La pestaña pedida por la dirección (recarga o enlace) es la inicial: si arrancara en «Clínicas», `volver` anotaría esa pestaña antes
  // de que se aplique la pedida y descartaría el registro abierto.
  const inicial = quickNav?.module === 'dentistas' ? vistaDentistas(quickNav.key) : null;
  const [tab, setTab] = useState(inicial?.tab ?? 'clinicas');
  const [subDoctores, setSubDoctores] = useState(inicial?.tab === 'doctores' ? inicial.sub ?? 'directorio' : 'directorio');
  // Fichas de clínica y doctor (Paneles Fase 4, David 2026-12-05): `registro` = ID INTERNO (CLN y DOC son editables) con la pestaña
  // vigente: clínica en «clinicas», doctor en «doctores». Sin `vista` es el panel angosto (reemplaza la entrada del historial); con
  // `vista=detalle` es la página completa (agrega entrada: «Atrás» regresa al panel). Una ficha que se abre desde otra pestaña
  // (Resumen, Historial, la ficha de otra entidad) no cabe en la dirección y usa estado local (panel); su «Detalle completo» pasa a la
  // pestaña propia de la entidad. Cambiar de pestaña quita el registro.
  const [clinicaLocal, setClinicaLocal] = useState(null);
  const [doctorLocal, setDoctorLocal] = useState(null);
  const { parametros, escribir, location: ubicacion, navigate: ir } = useDireccion();
  const registro = parametros.registro ?? null;
  const enPagina = registro != null && parametros.vista === VISTA_PAGINA;
  const cerrarRegistro = useCallback(() => escribir({ registro: null, vista: null }), [escribir]);
  const abrirRegistro = useCallback((id) => escribir({ registro: id, vista: null }), [escribir]);
  // La página que agregó este tablero regresa con «Atrás» (al panel de donde salió); si llegó por enlace o recarga, quita el registro.
  const cerrarPagina = useCallback(() => {
    if (ubicacion.state?.registroEmpujado) ir(-1);
    else cerrarRegistro();
  }, [ubicacion.state, ir, cerrarRegistro]);
  const abrirDetalle = useCallback((id, pestanaDestino) => {
    setClinicaLocal(null); setDoctorLocal(null);
    setTab(pestanaDestino);
    escribir({ pestana: pestanaDestino, registro: id, vista: VISTA_PAGINA }, { nueva: true, marcar: true });
  }, [escribir]);
  const clinicaId = (tab === 'clinicas' && registro) || clinicaLocal;
  const doctorId = (tab === 'doctores' && registro) || doctorLocal;
  const clinicaPagina = tab === 'clinicas' && enPagina;
  const doctorPagina = tab === 'doctores' && enPagina;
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
    // Una pestaña que viene de la dirección (primera carga, «Atrás», «Adelante») trae su propio registro: se conserva. La navegación
    // rápida del sidebar sí cierra la ficha abierta.
    if (quickNav.desdeDireccion) { setClinicaLocal(null); setDoctorLocal(null); } else cerrarRegistro();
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
  volver?.(tab); // anota la pestaña en la dirección (H-45); ya no hay botón «← Órdenes»
  const comunes = { perms, opciones: opciones.data, version, onChanged: cambiado, onNavigateModule, onNavigateTab: irA, onOpenOrdenes, onOpenProduccion,
    onOpenClinica: setClinicaId, onOpenDoctor: setDoctorId, onOpenPortal: setPortalId };

  // Página completa de la clínica o del doctor (`registro=<id>&vista=detalle`).
  if (clinicaPagina || doctorPagina) {
    const props = { ...comunes, pagina: true, onClose: cerrarPagina, onInvalido: cerrarRegistro };
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <Helmet><title>{clinicaPagina ? 'Clínica' : 'Doctor'} · Mancilla InovvaTech</title></Helmet>
        {clinicaPagina
          ? <FichaClinica key={registro} clienteId={registro} {...props} onOpenPortal={(id) => { cerrarRegistro(); setPortalId(id); }} onOpenDoctor={(id) => { cerrarRegistro(); setDoctorLocal(id); }} />
          : <FichaDoctor key={registro} doctorId={registro} {...props} onOpenClinica={(id) => { cerrarRegistro(); setClinicaLocal(id); }} />}
      </div>
    );
  }

  return (
    // Con una ficha abierta en panel (vistazo), la lista se recorre a la izquierda para quedar completa junto a él.
    <div className={cn('flex min-h-0 flex-1 flex-col', (clinicaId || doctorId) && 'lg:pr-[480px]')}>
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

      {clinicaId && <FichaClinica key={clinicaId} clienteId={clinicaId} onClose={() => setClinicaId(null)} onDetalle={(id) => abrirDetalle(id, 'clinicas')} {...comunes}
        onOpenPortal={(id) => { setClinicaId(null); setPortalId(id); }} onOpenDoctor={(id) => { setClinicaId(null); setDoctorId(id); }} />}
      {doctorId && <FichaDoctor key={doctorId} doctorId={doctorId} onClose={() => setDoctorId(null)} onDetalle={(id) => abrirDetalle(id, 'doctores')} {...comunes}
        onOpenClinica={(id) => { setDoctorId(null); setClinicaId(id); }} />}
      {portalId && <PortalClinica key={portalId} clienteId={portalId} onClose={() => setPortalId(null)} {...comunes} />}
    </div>
  );
};

export default DentistasPage;
