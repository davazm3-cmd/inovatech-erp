import { useEffect, useState } from 'react';
import { Helmet } from 'react-helmet';
import { ArrowLeft, Lock, ShieldCheck, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { pestanaVigente, VALOR_DIRECCION } from '@/lib/navegacion';
import { useRegistro } from '@/lib/useRegistro';
import { EquiposProvider, useEquipos } from './datos';
import { EstadoConsulta } from './shared';
import BarraEquipos from './BarraEquipos';
import ResumenEquipos from './ResumenEquipos';
import PorAtender from './PorAtender';
import Catalogo from './Catalogo';
import FichaEquipo from './FichaEquipo';
import Mantenimiento from './Mantenimiento';
import UsoReal from './UsoReal';
import Historial from './Historial';
import Bloqueos from './Bloqueos';
import VidaUtilCostos from './VidaUtilCostos';

// Rediseño de Equipos (SPEC-EQUIPOS, maquetas aprobadas por David 2026-12-03): «Por atender» es la primera vista (sustituye
// Alertas); «Equipos» une Catálogo y Ficha técnica (la ficha se abre como página con sus apartados); «Mantenimiento» es la
// agenda del laboratorio; en «Más» van Uso real, Historial, Bloqueos y «Vida útil y costos» (une Vida útil y Financiero).
const TABS = [
  { id: 'atender', label: 'Por atender' },
  { id: 'equipos', label: 'Equipos' },
  { id: 'mantenimiento', label: 'Mantenimiento' },
  { id: 'uso', label: 'Uso real' },
  { id: 'historial', label: 'Historial' },
  { id: 'bloqueos', label: 'Bloqueos' },
  { id: 'vidautil', label: 'Vida útil y costos' },
];

// Claves anteriores (enlaces de Inteligencia, notificaciones o direcciones guardadas) → vista nueva.
export const vistaEquipos = (key) => { const k = pestanaVigente('equipos', key); return TABS.some((t) => t.id === k) ? k : null; };

const EquiposPage = (props) => (
  <EquiposProvider>
    <EquiposContenido {...props} />
  </EquiposProvider>
);

const EquiposContenido = ({ volver, onNavigateModule, quickNav }) => {
  const { equipos, lista, resumen, puedeGestionar, refresh } = useEquipos();
  // Ficha en la dirección (`registro` = id interno del equipo, porque su código es editable): recargar la conserva y «Atrás»
  // regresa a la lista. La sección abierta (datos, mantenimiento…) no va en la dirección.
  const { registro, abrir: abrirRegistro, cerrar: cerrarRegistro, escribir } = useRegistro({ pagina: true });
  const [tab, setTab] = useState(registro ? 'equipos' : 'atender');
  const [seccion, setSeccion] = useState('datos');
  // Solo si el id no cabe en la dirección: ficha local { id, seccion }.
  const [fichaLocal, setFichaLocal] = useState(null);
  const ficha = registro ? { id: registro, seccion } : fichaLocal;
  const soltarFicha = () => { setFichaLocal(null); if (registro) escribir({ registro: null }); };

  // Navegación desde otros módulos (Inteligencia, notificaciones).
  useEffect(() => {
    if (quickNav && quickNav.module === 'equipos') {
      const vista = vistaEquipos(quickNav.key);
      // Una pestaña que viene de la dirección conserva su registro (recargar o «Atrás»); las demás lo sueltan.
      if (vista) { setTab(vista); if (quickNav.desdeDireccion) setFichaLocal(null); else soltarFicha(); }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quickNav?.nonce]);

  const r = resumen.data;
  const counts = {
    atender: r?.alertas_total,
    equipos: r ? r.registrados + r.retirados : undefined,
    mantenimiento: r?.ordenes_abiertas,
    bloqueos: r?.bloqueos_vigentes,
  };
  const elegir = (id) => { setTab(id); soltarFicha(); };
  const abrirFicha = (id, seccionInicial = 'datos') => {
    setTab('equipos');
    setSeccion(seccionInicial);
    if (VALOR_DIRECCION.test(String(id))) { setFichaLocal(null); abrirRegistro(id); } else setFichaLocal({ id, seccion: seccionInicial });
  };
  // Un id que no existe en el catálogo ya cargado se quita de la dirección y se muestra la lista.
  const sinEquipo = !!registro && !equipos.loading && !!equipos.data && !lista.some((e) => e.id === registro);
  useEffect(() => { if (sinEquipo) cerrarRegistro(); }, [sinEquipo, cerrarRegistro]);
  // AUD-66: «← Órdenes», o «← Inicio» para quien no ve Órdenes; no aparece en su pantalla de inicio.
  const regreso = volver?.(tab);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Helmet>
        <title>Equipos · Mancilla InovvaTech</title>
        <meta
          name="description"
          content="Módulo de Equipos: fresadoras, escáneres, impresoras 3D, hornos y compresores del laboratorio dental. Lo que hay por atender, ficha de cada equipo, mantenimiento, uso real, historial, bloqueos, vida útil y costos."
        />
      </Helmet>

      {/* Único renglón de encabezado (David 2026-12-03): vistas, regreso, acceso, Resumen y Actualizar. */}
      <BarraEquipos
        tabs={TABS}
        value={tab}
        onChange={elegir}
        counts={counts}
        left={regreso && (
          <Button variant="ghost" size="sm" className="h-8 gap-1 px-2 text-muted-foreground" onClick={regreso.ir} data-testid="modulo-volver"
            title={regreso.etiqueta === 'Órdenes' ? 'Volver a Órdenes de trabajo' : 'Volver a tu pantalla de inicio'} aria-label={regreso.etiqueta}>
            <ArrowLeft className="h-4 w-4" /> <span className="hidden sm:inline">{regreso.etiqueta}</span>
          </Button>
        )}
        right={(
          <div className="flex shrink-0 items-center gap-1.5">
            {/* Acceso efectivo según los permisos de la sesión (el servidor vuelve a autorizar cada acción). */}
            <span className={cn('inline-flex h-8 items-center gap-1.5 rounded-md border px-2 text-xs',
              puedeGestionar ? 'border-primary/30 text-primary' : 'border-amber-200 text-amber-700')}
              title={puedeGestionar ? 'Gestión de equipos' : 'Solo lectura'}>
              {puedeGestionar ? <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" /> : <Lock className="h-3.5 w-3.5" aria-hidden="true" />}
              <span className="hidden xl:inline">{puedeGestionar ? 'Gestión de equipos' : 'Solo lectura'}</span>
              <span className="sr-only xl:hidden">{puedeGestionar ? 'Gestión de equipos' : 'Solo lectura'}</span>
            </span>
            <ResumenEquipos onElegir={elegir} />
            <Button variant="ghost" size="sm" className="h-8 shrink-0 gap-1.5 px-2 text-xs text-muted-foreground" onClick={refresh} disabled={equipos.loading}>
              <RefreshCw className={cn('h-3.5 w-3.5', equipos.loading && 'animate-spin')} /> <span className="hidden sm:inline">Actualizar</span>
            </Button>
          </div>
        )}
      />

      {/* Contenido: estados reales (cargando, error, sin permiso) del catálogo compartido. */}
      <div className="flex min-h-0 flex-1 flex-col">
        <EstadoConsulta query={equipos} restrictedDescription="Tu perfil no tiene permiso para consultar Equipos (equipos.leer).">
          {tab === 'atender' && <PorAtender onOpenFicha={abrirFicha} />}
          {tab === 'equipos' && (ficha
            ? <FichaEquipo equipoId={ficha.id} seccion={ficha.seccion} onSeccion={(nueva) => (registro ? setSeccion(nueva) : setFichaLocal((f) => ({ ...f, seccion: nueva })))}
                onVolver={registro ? cerrarRegistro : () => setFichaLocal(null)} onIrVista={elegir} />
            : <Catalogo onOpenFicha={abrirFicha} />)}
          {tab === 'mantenimiento' && <Mantenimiento onOpenFicha={abrirFicha} />}
          {tab === 'uso' && <UsoReal onOpenFicha={abrirFicha} />}
          {tab === 'historial' && <Historial onOpenFicha={abrirFicha} />}
          {tab === 'bloqueos' && <Bloqueos onOpenFicha={abrirFicha} />}
          {tab === 'vidautil' && <VidaUtilCostos onOpenFicha={abrirFicha} onNavigateModule={onNavigateModule} />}
        </EstadoConsulta>
      </div>
    </div>
  );
};

export default EquiposPage;
