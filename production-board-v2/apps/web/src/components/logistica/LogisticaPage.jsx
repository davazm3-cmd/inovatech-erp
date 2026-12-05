import { useCallback, useEffect, useMemo, useState } from 'react';
import { Helmet } from 'react-helmet';
import { ArrowLeft, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useRegistro } from '@/lib/useRegistro';
import { cn } from '@/lib/utils';
import { useApiQuery } from '@/lib/useApi';
import { useSession } from '@/lib/session';
import { pestanaVisible } from '@/lib/orderConfig';
import { pestanaVigente } from '@/lib/navegacion';
import BarraLogistica from './BarraLogistica';
import ResumenLogistica from './ResumenLogistica';
import Tablero from './Tablero';
import Envios from './Envios';
import Rutas from './Rutas';
import Entregas from './Entregas';
import Recolecciones from './Recolecciones';
import Acuses from './Acuses';
import AlmacenSalida from './AlmacenSalida';
import Caja from './Caja';
import Custodia from './Custodia';
import Alertas from './Alertas';
import { LogisticaContext, VistaApi, fijarZona } from './shared';
import { EVENTO_CAMBIO, NOMBRE_VISTA, avisarCambio } from './constantes';

// Rediseño de Logística (SPEC-LOGISTICA, maquetas aprobadas por David 2026-12-03): Tablero, Envíos (une Consolidador y Empaque;
// el envío abierto es una página dentro de Envíos), Rutas (antes Despacho, con el material del dentista) y Entregas (antes
// Mensajero, con «No entregado» y las recolecciones del día); en «Más» Recolecciones y Acuses (antes Recepción), Almacén de
// salida, Caja, Cadena de custodia y Alertas. Se quitó «Flujo y Entregas»: su tránsito promedio y sus entregas en riesgo están
// en el Resumen, que sustituye al panel lateral.
// Conectada al API (/api/v1/logistica/*): los permisos y estados vienen del servidor y cada acción se vuelve a autorizar. Las
// vistas visibles salen de lib/orderConfig.js (pestanaVisible, AUD-65): Caja, para quien custodia el efectivo o lo recibe en
// Finanzas, el mismo criterio del servidor.

// Vistas del módulo (SPEC-LOGISTICA RL-01 y RL-02): las cuatro primeras van en la barra y el resto en «Más».
const TABS = [
  { id: 'tablero', label: NOMBRE_VISTA.tablero },
  { id: 'envios', label: NOMBRE_VISTA.envios },
  { id: 'rutas', label: NOMBRE_VISTA.rutas },
  { id: 'entregas', label: NOMBRE_VISTA.entregas },
  { id: 'recolecciones', label: NOMBRE_VISTA.recolecciones },
  { id: 'acuses', label: NOMBRE_VISTA.acuses },
  { id: 'almacen', label: NOMBRE_VISTA.almacen },
  { id: 'caja', label: NOMBRE_VISTA.caja },
  { id: 'custodia', label: NOMBRE_VISTA.custodia },
  { id: 'alertas', label: NOMBRE_VISTA.alertas },
];

// Clave pedida desde otro módulo, una notificación o una dirección guardada → vista vigente (RL-02), o null.
export const vistaLogistica = (key) => { const k = pestanaVigente('logistica', key); return TABS.some((t) => t.id === k) ? k : null; };

const LogisticaCompleta = ({ volver, quickNav }) => {
  const { can } = useSession();
  const [tab, setTab] = useState('tablero');
  // Envío abierto dentro de Envíos (página con «← Envíos»).
  // El envío abierto vive en la dirección (`registro` = código del envío, panel: Fase 1 del registro en la URL) y solo vale en Envíos.
  const { registro, abrir: abrirRegistro, cerrar: cerrarRegistro } = useRegistro({ pagina: false });
  const envioAbierto = tab === 'envios' ? registro : null;
  const setEnvioAbierto = useCallback((codigo) => (codigo ? abrirRegistro(codigo) : cerrarRegistro()), [abrirRegistro, cerrarRegistro]);
  const opciones = useApiQuery('/logistica/opciones');
  const resumen = useApiQuery('/logistica/resumen');
  const reloadResumen = resumen.reload;

  // Navegación desde otros módulos (Inteligencia, Finanzas, notificaciones): solo hacia una vista que la sesión puede abrir.
  useEffect(() => {
    if (quickNav && quickNav.module === 'logistica') {
      const vista = vistaLogistica(quickNav.key);
      if (vista && pestanaVisible('logistica', vista, can)) { setTab(vista); cerrarRegistro(); }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quickNav?.nonce]);

  useEffect(() => { fijarZona(opciones.data?.timezone); }, [opciones.data?.timezone]);

  // El Resumen y los conteos de la barra se recargan al cambiar algo en Logística y cada minuto (como el panel que sustituyen).
  useEffect(() => {
    window.addEventListener(EVENTO_CAMBIO, reloadResumen);
    const t = setInterval(reloadResumen, 60000);
    return () => { window.removeEventListener(EVENTO_CAMBIO, reloadResumen); clearInterval(t); };
  }, [reloadResumen]);

  const cambio = useCallback(() => {
    reloadResumen();
    avisarCambio();
  }, [reloadResumen]);

  const navegar = useCallback((id, extra) => {
    const vista = vistaLogistica(id) ?? 'tablero';
    setTab(vista);
    if (vista === 'envios' && extra?.envioCodigo) abrirRegistro(extra.envioCodigo); else cerrarRegistro();
  }, [abrirRegistro, cerrarRegistro]);

  const ctx = useMemo(() => ({
    opciones: opciones.data,
    permisos: opciones.data?.permisos ?? {},
    today: opciones.data?.today,
    navegar,
    cambio,
    recargarOpciones: opciones.reload,
    envioAbierto,
    abrirEnvio: setEnvioAbierto,
    registro,
    cerrarRegistro,
    abrirRegistro,
  }), [opciones.data, opciones.reload, navegar, cambio, envioAbierto, registro, cerrarRegistro, abrirRegistro, setEnvioAbierto]);

  const r = resumen.data;
  const counts = r ? {
    tablero: r.centro, envios: r.consolidador, rutas: r.despacho, entregas: r.mensajero, recolecciones: r.recolecciones_pendientes,
    acuses: r.acuses_abiertos, almacen: r.almacen, caja: r.caja ?? undefined, alertas: r.alertas,
  } : {};
  const vistas = TABS.filter((t) => pestanaVisible('logistica', t.id, can));
  const elegir = (id) => { setTab(id); cerrarRegistro(); };
  const actualizar = () => { reloadResumen(); opciones.reload?.(); avisarCambio(); };
  // AUD-66: «← Órdenes», o «← Inicio» para quien no ve Órdenes; no aparece en su pantalla de inicio.
  const regreso = volver?.(tab);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Helmet>
        <title>Logística · Mancilla InovvaTech</title>
        <meta
          name="description"
          content="Módulo de Logística del laboratorio dental: tablero de salida, envíos y empaque, rutas de reparto, entregas, recolecciones, acuses, almacén de salida, caja, cadena de custodia y alertas."
        />
      </Helmet>

      {/* Único renglón de encabezado (SPEC-LOGISTICA RL-03): regreso, vistas, Resumen y Actualizar. */}
      <BarraLogistica
        tabs={vistas}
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
            <ResumenLogistica resumen={resumen} onElegir={elegir} verCaja={pestanaVisible('logistica', 'caja', can)} />
            <Button variant="ghost" size="sm" className="h-8 shrink-0 gap-1.5 px-2 text-xs text-muted-foreground" onClick={actualizar}
              disabled={resumen.loading} data-testid="logistica-actualizar">
              <RefreshCw className={cn('h-3.5 w-3.5', resumen.loading && 'animate-spin')} /> <span className="hidden sm:inline">Actualizar</span>
            </Button>
          </div>
        )}
      />

      {/* Contenido */}
      <div className="flex min-h-0 flex-1 flex-col">
        <VistaApi query={opciones} label="Cargando Logística…" restrictedTitle="Logística restringida"
          restrictedDescription="Tu perfil no tiene permiso para ver Logística.">
          {() => (
            <LogisticaContext.Provider value={ctx}>
              {tab === 'tablero' && <Tablero />}
              {tab === 'envios' && <Envios />}
              {tab === 'rutas' && <Rutas />}
              {tab === 'entregas' && <Entregas />}
              {tab === 'recolecciones' && <Recolecciones />}
              {tab === 'acuses' && <Acuses />}
              {tab === 'almacen' && <AlmacenSalida />}
              {tab === 'caja' && pestanaVisible('logistica', 'caja', can) && <Caja />}
              {tab === 'custodia' && <Custodia />}
              {tab === 'alertas' && <Alertas />}
            </LogisticaContext.Provider>
          )}
        </VistaApi>
      </div>
    </div>
  );
};

// LOG-03 (David, 2026-11-30 DV-1130-06 y 2026-12-01 P-3): quien solo tiene el rol «Mensajero» (logistica.mensajero, sin
// logistica.leer) ve únicamente su ruta: ni tablero ni caja. Cada acción se vuelve a autorizar en el servidor, que limita todo a
// su ruta. SPEC-LOGISTICA D-L10: no cambia con el rediseño.
const LogisticaMensajero = ({ volver }) => {
  const ctx = useMemo(() => ({
    opciones: null, permisos: { mensajero: true }, today: undefined, navegar: () => {}, cambio: () => {}, recargarOpciones: () => {},
    envioAbierto: null, abrirEnvio: () => {},
  }), []);
  const regreso = volver?.('entregas');
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="logistica-mensajero">
      <Helmet><title>Mi ruta · Mancilla InovvaTech</title></Helmet>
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
      <LogisticaContext.Provider value={ctx}><Entregas /></LogisticaContext.Provider>
    </div>
  );
};

const LogisticaPage = (props) => {
  const { can } = useSession();
  return can('logistica.leer') ? <LogisticaCompleta {...props} /> : <LogisticaMensajero {...props} />;
};

export default LogisticaPage;
