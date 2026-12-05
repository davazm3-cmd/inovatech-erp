import { useCallback, useEffect, useMemo, useState } from 'react';
import { Helmet } from 'react-helmet';
import { ArrowLeft, Plus, RefreshCw, ArrowLeftRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useSession } from '@/lib/session';
import { pestanaVisible } from '@/lib/orderConfig';
import { pestanaVigente, VALOR_DIRECCION } from '@/lib/navegacion';
import { useRegistro } from '@/lib/useRegistro';
import BarraInventarios from './BarraInventarios';
import ResumenInventarios from './ResumenInventarios';
import Subvistas from './Subvistas';
import Existencias from './Existencias';
import Catalogo from './Catalogo';
import Movimientos from './Movimientos';
import SurtidoConsumo from './SurtidoConsumo';
import Conteos from './Conteos';
import Compras from './Compras';
import RefaccionesEquipos from './RefaccionesEquipos';
import Reportes from './Reportes';
import Merma from './Merma';
import MovilAlmacen from './MovilAlmacen';
import LoteDetalle from './LoteDetalle';
import ArticuloDetalle from './ArticuloDetalle';
import ArticuloForm from './ArticuloForm';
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

// Rediseño de Inventarios (SPEC-INVENTARIOS, maquetas aprobadas por David 2026-12-03): cinco vistas en la barra (Existencias,
// Recepción, Consumo, Compras y Conteos) y el resto en «Más». Existencias une Catálogo («Por artículo») y las posiciones («Por
// ubicación») y abre la ficha del artículo como página; Consumo une Surtido y Consumo por trabajo; Compras une Reorden y
// Proveedores; Conteos une el Almacén móvil; Valor y reportes une Valor del inventario y Reportes. El Resumen sustituye a la
// pestaña y al panel lateral.
// La visibilidad la deciden los permisos de la sesión con las reglas de lib/orderConfig.js (pestanaVisible, AUD-65); es
// presentación: el servidor vuelve a autorizar cada consulta y cada comando. AUD-21: sin inventario.leer el módulo muestra solo
// Compras (también AUD-76: quien entra solo por comprar o por aprobar compras).
const TABS = [
  { id: 'existencias', label: 'Existencias' },
  { id: 'recepcion', label: 'Recepción' },
  { id: 'consumo', label: 'Consumo' },
  { id: 'compras', label: 'Compras' },
  { id: 'conteos', label: 'Conteos' },
  { id: 'movimientos', label: 'Movimientos' },
  { id: 'reservas', label: 'Reservas' },
  { id: 'material', label: 'Material entregado' },
  { id: 'diferencias', label: 'Diferencias de consumo' },
  { id: 'merma', label: 'Merma' },
  { id: 'unidades', label: 'Unidades y rendimiento' },
  { id: 'recall', label: 'Retiro de lote' },
  { id: 'reportes', label: 'Valor y reportes' },
  { id: 'equipos', label: 'Refacciones de equipos' },
  { id: 'carga-inicial', label: 'Carga inicial' },
];

// Subvista que abría cada clave anterior dentro de su vista unida (SPEC-INVENTARIOS RI-02..RI-06).
const SUBVISTA_DE = {
  catalogo: 'articulo', surtido: 'surtir', 'consumo-pu': 'trabajo', reorden: 'reorden', proveedores: 'proveedores', movil: 'celular', valor: 'valor',
};

// Clave pedida desde otro módulo, una notificación, una dirección guardada o una vista interna → { tab, sub } vigentes, o null.
export const vistaInventarios = (key) => {
  const tab = pestanaVigente('inventarios', key);
  if (!TABS.some((t) => t.id === tab)) return null;
  return { tab, sub: SUBVISTA_DE[key] };
};

const SUB_INICIAL = { existencias: 'articulo', consumo: 'surtir', compras: 'solicitudes', conteos: 'conteos' };

// Ficha abierta desde la dirección (`registro` = código del artículo, único e inmutable). Resuelve código → id con la lista de
// artículos (activos e inactivos) y toma solo la coincidencia exacta; si no existe o no se puede leer, avisa para quitarlo.
const FichaPorCodigo = ({ codigo, onVolver, onSelectLot, onNoExiste }) => {
  const query = useInvQuery(`/inventario/articulos?${new URLSearchParams({ q: codigo, estado: 'todos' })}`);
  const articulo = query.data?.items?.find((a) => a.code === codigo) ?? null;
  const sinResolver = !query.loading && (!!query.error || (!!query.data && !articulo));
  useEffect(() => { if (sinResolver) onNoExiste(); }, [sinResolver, onNoExiste]);
  if (articulo) return <ArticuloDetalle skuId={articulo.id} onVolver={onVolver} onSelectLot={onSelectLot} />;
  return <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground" data-testid="inv-art-cargando">Cargando el artículo…</div>;
};

const InventariosPage = ({ volver, quickNav, onNavigateModule }) => {
  const permisos = usePermisos();
  const { can, status } = useSession();
  // Como usePermisos: sin sesión lista, ninguna vista.
  // Compras también la abre quien solo consulta el inventario (SPEC-INVENTARIOS RI-05): dentro están Por reordenar y Proveedores,
  // que eran pestañas con la regla base (inventario.leer). Sin comprar, costos ni aprobar compras no ve solicitudes ni órdenes de
  // compra, y la regla de la pestaña `compras` (orderConfig, usada por los enlaces de otros módulos) no cambia.
  const conCompras = status === 'ready' && pestanaVisible('inventarios', 'compras', can);
  const visibles = useMemo(() => TABS.filter((t) => status === 'ready' && (pestanaVisible('inventarios', t.id, can)
    || (t.id === 'compras' && pestanaVisible('inventarios', 'reorden', can))
    // SPEC-FINANZAS D-F5: quien solo tiene «Pagos y costos» (inventario.costos) abre «Valor y reportes» con la subvista Valor.
    || (t.id === 'reportes' && pestanaVisible('inventarios', 'valor', can)))), [status, can]);
  const [tab, setTab] = useState(permisos.listo && !permisos.leer ? 'compras' : 'existencias');
  const [sub, setSub] = useState({});
  const [selectedLot, setSelectedLot] = useState(null); // id de lote
  const [selectedSku, setSelectedSku] = useState(null); // id de artículo (ficha como página dentro de Existencias)
  const [nuevoArticulo, setNuevoArticulo] = useState(false);
  // Ficha del artículo en la dirección (`registro` = código): recargar la conserva y «Atrás» regresa a la lista.
  const { registro, abrir: abrirRegistro, cerrar: cerrarRegistro, escribir } = useRegistro({ pagina: true });
  // Señal para abrir «Registrar movimiento» desde Existencias → Movimientos.
  const [registerSignal, setRegisterSignal] = useState(0);
  // Cada «Actualizar» vuelve a montar la vista actual, que así pide sus datos de nuevo.
  const [version, setVersion] = useState(0);
  // El resumen exige inventario.leer: sin él no se pide (AUD-21).
  const resumen = useInvQuery(!permisos.listo || permisos.leer ? '/inventario/resumen?dias=30' : null);
  const reloadResumen = resumen.reload;

  const puedeIr = useCallback((key) => {
    const v = vistaInventarios(key);
    return !!v && visibles.some((t) => t.id === v.tab);
  }, [visibles]);
  const subDe = (id) => sub[id] ?? SUB_INICIAL[id] ?? (id === 'reportes' ? (pestanaVisible('inventarios', 'valor', can) ? 'valor' : 'reportes') : undefined);
  // Cambiar de vista suelta la ficha abierta, sea la de la dirección o la abierta solo por id.
  const soltarFicha = useCallback(() => {
    setSelectedSku(null);
    if (registro) escribir({ registro: null });
  }, [registro, escribir]);
  const ir = useCallback((key, subvista) => {
    const v = vistaInventarios(key);
    if (!v || !visibles.some((t) => t.id === v.tab)) return;
    setTab(v.tab);
    soltarFicha();
    const destino = subvista ?? v.sub;
    if (destino) setSub((s) => ({ ...s, [v.tab]: destino }));
  }, [visibles, soltarFicha]);
  const elegir = (id) => { setTab(id); soltarFicha(); };
  // `codigo` abre la ficha por la dirección; sin código (o con uno que la dirección no admite) queda como antes, solo por id.
  const abrirFicha = useCallback((id, codigo) => {
    if (!visibles.some((t) => t.id === 'existencias')) return;
    setTab('existencias');
    setSelectedLot(null);
    if (codigo && VALOR_DIRECCION.test(codigo)) { setSelectedSku(null); abrirRegistro(codigo); } else setSelectedSku(id);
  }, [visibles, abrirRegistro]);

  // Navegación desde otros módulos y desde el panel de navegación rápida.
  useEffect(() => {
    if (quickNav && quickNav.module === 'inventarios' && quickNav.key) {
      const v = vistaInventarios(quickNav.key);
      // Una pestaña que viene de la dirección conserva su registro (recargar o «Atrás»); las demás lo sueltan.
      if (v) { setTab(v.tab); if (quickNav.desdeDireccion) setSelectedSku(null); else soltarFicha(); if (v.sub) setSub((s) => ({ ...s, [v.tab]: v.sub })); }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quickNav?.nonce]);
  useEffect(() => {
    if (permisos.listo && visibles.length && !visibles.some((t) => t.id === tab)) setTab(visibles[0].id);
  }, [permisos.listo, visibles, tab]);
  // La vista que se monta siempre es una visible: una navegación hacia otra no monta su vista ni pide sus datos mientras el
  // efecto de arriba corrige el estado (AUD-21).
  const actual = !permisos.listo || visibles.some((t) => t.id === tab) ? tab : (visibles[0]?.id ?? tab);

  const r = resumen.data;
  const counts = useMemo(() => (r ? {
    recepcion: r.alertas.ordenes_por_recibir,
    compras: r.alertas.solicitudes_en_proceso ?? 0,
    conteos: r.alertas.conteos_en_revision,
    reservas: r.alertas.reservas_activas,
    merma: r.merma.registros,
    recall: r.alertas.recalls_abiertos,
    unidades: r.alertas.unidades_abiertas,
    material: ['material_por_resolver', 'devoluciones_por_recibir', 'devoluciones_sin_cuantificar', 'cuarentena_por_evaluar', 'no_apto_por_baja']
      .reduce((n, k) => n + (r.alertas[k] ?? 0), 0),
  } : {}), [r]);

  const puedeMover = permisos.transferir || permisos.ajustar || permisos.consumir;
  const abrirMovimientos = () => {
    if (!puedeMover) return;
    ir('movimientos');
    setRegisterSignal((n) => n + 1);
  };
  const actualizar = () => { reloadResumen(); setVersion((n) => n + 1); };
  // AUD-66: «← Órdenes», o «← Inicio» para quien no ve Órdenes; no aparece en su pantalla de inicio.
  const regreso = volver?.(actual);
  const poner = (id) => (v) => setSub((s) => ({ ...s, [id]: v }));

  const verValor = pestanaVisible('inventarios', 'valor', can);
  const verReportes = pestanaVisible('inventarios', 'reportes', can);
  const subReportes = subDe('reportes');

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Helmet>
        <title>Inventarios · Mancilla InovvaTech</title>
        <meta
          name="description"
          content="Módulo de Inventarios conectado al servidor: existencias por artículo y ubicación, movimientos, reservas, consumo por trabajo, merma, conteos, compras, retiro de lote, valor de inventario y reportes."
        />
      </Helmet>

      {/* Único renglón de encabezado: regreso, vistas, Resumen y Actualizar. */}
      <BarraInventarios
        tabs={visibles}
        value={actual}
        onChange={elegir}
        counts={counts}
        cuarentena={permisos.resolver}
        left={regreso && (
          <Button variant="ghost" size="sm" className="h-8 gap-1 px-2 text-muted-foreground" onClick={regreso.ir} data-testid="modulo-volver"
            title={regreso.etiqueta === 'Órdenes' ? 'Volver a Órdenes de trabajo' : 'Volver a tu pantalla de inicio'} aria-label={regreso.etiqueta}>
            <ArrowLeft className="h-4 w-4" /> <span className="hidden sm:inline">{regreso.etiqueta}</span>
          </Button>
        )}
        right={(
          <div className="flex shrink-0 items-center gap-1.5">
            {permisos.listo && permisos.leer && <ResumenInventarios resumen={resumen} onElegir={ir} />}
            <Button variant="ghost" size="sm" className="h-8 shrink-0 gap-1.5 px-2 text-xs text-muted-foreground" onClick={actualizar}
              disabled={resumen.loading} data-testid="inventarios-actualizar">
              <RefreshCw className={cn('h-3.5 w-3.5', resumen.loading && 'animate-spin')} /> <span className="hidden sm:inline">Actualizar</span>
            </Button>
          </div>
        )}
      />

      {/* Contenido */}
      <div className="flex min-h-0 flex-1 flex-col" key={`${actual}-${version}`}>
        {actual === 'existencias' && (registro ? (
          <FichaPorCodigo codigo={registro} onVolver={cerrarRegistro} onSelectLot={setSelectedLot} onNoExiste={cerrarRegistro} />
        ) : selectedSku ? (
          <ArticuloDetalle skuId={selectedSku} onVolver={() => setSelectedSku(null)} onSelectLot={setSelectedLot} />
        ) : (
          <>
            <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-b bg-card px-4 py-2 sm:px-5">
              <Button variant="outline" size="sm" className="h-8 gap-1.5" disabled={!puedeMover} onClick={abrirMovimientos}
                title={puedeMover ? undefined : 'Tu perfil no puede mover ni ajustar existencias'} data-testid="inv-mover-ajustar">
                <ArrowLeftRight className="h-3.5 w-3.5" /> Mover o ajustar
              </Button>
              {permisos.configurar && (
                <Button size="sm" className="h-8 gap-1.5" onClick={() => setNuevoArticulo(true)} data-testid="inv-art-nuevo">
                  <Plus className="h-3.5 w-3.5" /> Nuevo artículo
                </Button>
              )}
            </div>
            <Subvistas ariaLabel="Existencias" value={subDe('existencias')} onChange={poner('existencias')} opciones={[
              { id: 'articulo', label: 'Por artículo', testId: 'inv-tab-catalogo' },
              { id: 'ubicacion', label: 'Por ubicación', testId: 'inv-existencias-por-ubicacion' },
            ]} />
            {subDe('existencias') === 'ubicacion'
              ? <Existencias onSelectLot={setSelectedLot} onSelectSku={abrirFicha} />
              : <Catalogo onSelectSku={abrirFicha} />}
            <ArticuloForm open={nuevoArticulo} onOpenChange={setNuevoArticulo} onSaved={(res) => res?.sku_id && abrirFicha(res.sku_id)} />
          </>
        ))}
        {actual === 'recepcion' && <RecepcionPanel />}
        {actual === 'consumo' && (
          <>
            <Subvistas ariaLabel="Consumo" value={subDe('consumo')} onChange={poner('consumo')} opciones={[
              { id: 'surtir', label: 'Por surtir', testId: 'inv-tab-surtido' },
              { id: 'trabajo', label: 'Consumo por trabajo', testId: 'inv-tab-consumo-pu' },
            ]} />
            {subDe('consumo') === 'trabajo'
              ? <ConsumoPU contexto={quickNav?.module === 'inventarios' && quickNav.key === 'consumo-pu' ? quickNav : null} />
              : <SurtidoConsumo onSelectLot={setSelectedLot} onNavigate={ir} />}
          </>
        )}
        {actual === 'compras' && <Compras sub={subDe('compras')} onSub={poner('compras')} conCompras={conCompras} onSelectSku={abrirFicha} onNavigate={ir} puedeIr={puedeIr} />}
        {actual === 'conteos' && (
          <>
            <Subvistas ariaLabel="Conteos" value={subDe('conteos')} onChange={poner('conteos')} opciones={[
              { id: 'conteos', label: 'Conteos', testId: 'inv-conteos-conteos' },
              { id: 'celular', label: 'Contar desde el celular', testId: 'inv-tab-movil' },
            ]} />
            {subDe('conteos') === 'celular' ? <MovilAlmacen onSelectLot={setSelectedLot} /> : <Conteos onSelectLot={setSelectedLot} />}
          </>
        )}
        {actual === 'movimientos' && <Movimientos onSelectLot={setSelectedLot} registerSignal={registerSignal} onNavigate={ir} />}
        {actual === 'reservas' && <ReservasView onSelectSku={abrirFicha} />}
        {actual === 'material' && <MaterialEntregado onSelectLot={setSelectedLot} />}
        {actual === 'diferencias' && <DiferenciasConsumo />}
        {actual === 'merma' && <Merma onSelectLot={setSelectedLot} onNavigate={ir} />}
        {actual === 'unidades' && <UnidadesRendimiento onSelectLot={setSelectedLot} />}
        {actual === 'recall' && <RecallLote onSelectLot={setSelectedLot} />}
        {actual === 'reportes' && (
          <>
            {verValor && verReportes && (
              <Subvistas ariaLabel="Valor y reportes" value={subReportes} onChange={poner('reportes')} opciones={[
                { id: 'valor', label: 'Valor del inventario', testId: 'inv-tab-valor' },
                { id: 'reportes', label: 'Reportes', testId: 'inv-reportes-reportes' },
              ]} />
            )}
            {verValor && (!verReportes || subReportes === 'valor') ? <ValorInventario onSelectSku={abrirFicha} /> : <Reportes />}
          </>
        )}
        {/* Vista del módulo Equipos (obtiene sus datos de /api/v1/equipos…); se monta aislada. */}
        {actual === 'equipos' && (
          <LimiteError titulo="Refacciones de equipos no disponible" descripcion="No se pudo mostrar esta vista, que usa los mismos datos del módulo Equipos. Vuelve a abrir la vista o consulta el equipo desde el módulo Equipos.">
            <RefaccionesEquipos onNavigateModule={onNavigateModule} />
          </LimiteError>
        )}
        {actual === 'carga-inicial' && <CargaInicial />}
      </div>

      <LoteDetalle
        lotId={selectedLot}
        open={!!selectedLot}
        onOpenChange={(o) => !o && setSelectedLot(null)}
        onSelectSku={abrirFicha}
      />
    </div>
  );
};

export default InventariosPage;
