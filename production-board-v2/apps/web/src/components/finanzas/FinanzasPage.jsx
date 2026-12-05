import { useCallback, useEffect, useState } from 'react';
import { Helmet } from 'react-helmet';
import { ArrowLeft, RefreshCw, Banknote, ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useSession } from '@/lib/session';
import { useApiQuery } from '@/lib/useApi';
import { pestanaVisible, puedeAbrir } from '@/lib/orderConfig';
import Subvistas from '@/components/inventarios/Subvistas';
import BarraFinanzas from './BarraFinanzas';
import ResumenFinanzas from './ResumenFinanzas';
import CuentasPorCobrar from './CuentasPorCobrar';
import EstadosCuenta from './EstadosCuenta';
import Pagos from './Pagos';
import Notas from './Notas';
import Cobranza from './Cobranza';
import Aging from './Aging';
import ActivosReposicion from './ActivosReposicion';
import Configuracion from './Configuracion';
import NominaProductiva from './NominaProductiva';
import ComprasCxP from './ComprasCxP';
import Rentabilidad from './Rentabilidad';
import FlowEconomics from './FlowEconomics';
import { money, useAlCambiarFinanzas } from './shared';

// Finanzas conectado al servidor (SPEC-FINANZAS, maqueta aprobada por David 2026-12-03): una barra con cinco vistas (Cuentas
// por cobrar, Pagos, Estados de cuenta, Compras y pagos a proveedores, Rentabilidad) y «Más» (Nómina, Activos, Configuración),
// un Resumen en ventana y Actualizar. Cada vista lee del API con su propio estado de carga, error y 403; las acciones son
// comandos (idempotentes, con CSRF) y al terminar se vuelven a leer los datos. Una vista que exige un permiso de otro módulo
// solo se muestra con él; las demás exigen finanzas.leer. DEC-5: quien tiene «Pagos y costos» sin Finanzas ve solo Nómina
// productiva (en la barra, sin «Más»). Las reglas viven en lib/orderConfig.js (pestanaVisible, AUD-65).
const TABS = [
  { id: 'cxc', label: 'Cuentas por cobrar', count: (c) => c.cuentas_con_saldo },
  { id: 'pagos', label: 'Pagos', count: (c) => c.pagos_con_remanente },
  { id: 'estados', label: 'Estados de cuenta' },
  { id: 'compras', label: 'Compras y pagos a proveedores', count: (c) => c.cxp?.facturas_vencidas },
  { id: 'rentabilidad', label: 'Rentabilidad' },
  { id: 'nomina', label: 'Nómina productiva' },
  { id: 'activos', label: 'Activos y reposición' },
  { id: 'configuracion', label: 'Configuración financiera' },
];

// Claves de dirección y de enlace → vista y subvista. Las claves de pestañas que ahora son subvistas siguen funcionando.
const SUBVISTA_DE = { aging: 'antiguedad', cobranza: 'cobranza', notas: 'notas', 'flow-economics': 'trabajo' };
// `resumen` (la pestaña que se retiró) abre la vista inicial, Cuentas por cobrar (SPEC-FINANZAS RF-02).
const VISTA_DE = { resumen: 'cxc', aging: 'cxc', cobranza: 'cxc', notas: 'pagos', 'flow-economics': 'rentabilidad' };
const SUB_INICIAL = { cxc: 'por-cliente', pagos: 'pagos', rentabilidad: 'por-orden' };
export const vistaFinanzas = (key) => {
  const tab = VISTA_DE[key] ?? key;
  if (!TABS.some((t) => t.id === tab)) return null;
  return { tab, sub: SUBVISTA_DE[key] };
};

const FinanzasPage = ({ volver, onNavigateModule, quickNav, flowModel }) => {
  const { can } = useSession();
  const tabs = TABS.filter((t) => pestanaVisible('finanzas', t.id, can));
  const [tab, setTab] = useState(() => tabs[0]?.id ?? 'cxc');
  const [sub, setSub] = useState({});
  const [version, setVersion] = useState(0);
  // Foco al navegar entre vistas (p. ej. de Cuentas por cobrar al estado de cuenta o a los pagos de un cliente).
  const [foco, setFoco] = useState(null);
  const subDe = (id) => sub[id] ?? SUB_INICIAL[id];
  const poner = (id) => (v) => setSub((s) => ({ ...s, [id]: v }));
  const ir = useCallback((key, subvista, f = null) => {
    const v = vistaFinanzas(key);
    if (!v || !tabs.some((t) => t.id === v.tab)) return;
    setFoco(f ? { ...f, nonce: Date.now() } : null);
    setTab(v.tab);
    // Un enlace a la vista misma (p. ej. `pagos` con el foco de un cliente) abre su subvista inicial, no la última elegida.
    const destino = subvista ?? v.sub ?? SUB_INICIAL[v.tab];
    if (destino) setSub((s) => ({ ...s, [v.tab]: destino }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [can]);
  // Contadores y facultades del actor (servidor). Se vuelven a leer tras cada comando del módulo.
  const contadores = useApiQuery(can('finanzas.leer') ? '/finanzas/contadores' : null);
  useAlCambiarFinanzas(contadores.reload);
  const c = contadores.data;
  const puede = c?.puede ?? {};
  const contextosPago = c?.contextos_pago ?? [];
  // AUD-65: un botón hacia otro módulo o vista se muestra solo si la sesión puede abrirla.
  const canNavigate = useCallback((modulo, pestana = null) => puedeAbrir(modulo, pestana, can), [can]);

  // Navegación rápida y enlaces de otros módulos. Una cuenta de cliente (`customerId`, p. ej. desde Dentistas) se preselecciona.
  // La clave anterior `inventario` ahora es Inventarios › Valor (D-F5).
  useEffect(() => {
    if (!quickNav || quickNav.module !== 'finanzas' || !quickNav.key) return;
    if (quickNav.key === 'inventario') { onNavigateModule?.('inventarios', 'valor'); return; }
    ir(quickNav.key, undefined, quickNav.customerId ? { customerId: quickNav.customerId } : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quickNav?.nonce]);
  useEffect(() => {
    if (tabs.length && !tabs.some((t) => t.id === tab)) setTab(tabs[0].id);
  }, [tabs, tab]);
  const actual = tabs.some((t) => t.id === tab) ? tab : (tabs[0]?.id ?? tab);

  const nav = { onNavigateModule, canNavigate };
  const efectivo = c?.efectivo_por_recibir;
  const avisoCaja = (actual === 'cxc' || actual === 'pagos') && efectivo && Number(efectivo.monto) > 0;
  // AUD-66: «← Órdenes», o «← Inicio» para quien no ve Órdenes; no aparece en su pantalla de inicio (Nómina productiva, AUD-53).
  const regreso = volver?.(actual);
  const actualizar = () => { window.dispatchEvent(new Event('finanzas:cambio')); contadores.reload?.(); setVersion((v) => v + 1); };
  const counts = c ? Object.fromEntries(TABS.filter((t) => t.count).map((t) => [t.id, t.count(c)])) : {};
  const aConfig = () => setTab('configuracion');

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Helmet>
        <title>Finanzas · Mancilla InovvaTech</title>
        <meta
          name="description"
          content="Finanzas del laboratorio: cuentas por cobrar, antigüedad de saldos, cobranza, pagos y notas, estados de cuenta, compras y pagos a proveedores, rentabilidad, nómina, activos y configuración."
        />
      </Helmet>

      {/* Único renglón de encabezado: regreso, vistas, Resumen y Actualizar. */}
      <BarraFinanzas
        tabs={tabs}
        value={actual}
        onChange={(id) => { setFoco(null); setTab(id); }}
        counts={counts}
        left={regreso && (
          <Button variant="ghost" size="sm" className="h-8 gap-1 px-2 text-muted-foreground" onClick={regreso.ir} data-testid="modulo-volver"
            title={regreso.etiqueta === 'Órdenes' ? 'Volver a Órdenes de trabajo' : 'Volver a tu pantalla de inicio'} aria-label={regreso.etiqueta}>
            <ArrowLeft className="h-4 w-4" /> <span className="hidden sm:inline">{regreso.etiqueta}</span>
          </Button>
        )}
        right={(
          <div className="flex shrink-0 items-center gap-1.5">
            {/* SPEC-FINANZAS RF-10: también quien solo ve Nómina (DEC-5), con la nómina por pagar. */}
            {(can('finanzas.leer') || can('nomina.leer')) && <ResumenFinanzas onElegir={ir} />}
            <Button variant="ghost" size="sm" className="h-8 shrink-0 gap-1.5 px-2 text-xs text-muted-foreground" onClick={actualizar}
              disabled={contadores.loading} data-testid="finanzas-actualizar">
              <RefreshCw className={cn('h-3.5 w-3.5', contadores.loading && 'animate-spin')} /> <span className="hidden sm:inline">Actualizar</span>
            </Button>
          </div>
        )}
      />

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
      <div className="flex min-h-0 flex-1 flex-col" key={`${actual}-${actual === 'compras' ? sub.compras ?? '' : ''}-${version}`}>
        {actual === 'cxc' && (
          <>
            <Subvistas ariaLabel="Cuentas por cobrar" value={subDe('cxc')} onChange={poner('cxc')} opciones={[
              { id: 'por-cliente', label: 'Por cliente', testId: 'fin-sub-por-cliente' },
              { id: 'antiguedad', label: 'Antigüedad', testId: 'fin-tab-aging' },
              { id: 'cobranza', label: 'Cobranza', testId: 'fin-tab-cobranza' },
            ]} />
            {subDe('cxc') === 'por-cliente' && <CuentasPorCobrar puede={puede} onNavigate={(id, f) => ir(id, undefined, f)} onVerAntiguedad={() => ir('aging')} />}
            {subDe('cxc') === 'antiguedad' && <Aging onConfigurar={aConfig} />}
            {subDe('cxc') === 'cobranza' && <Cobranza puede={puede} />}
          </>
        )}
        {actual === 'pagos' && (
          <>
            <Subvistas ariaLabel="Pagos" value={subDe('pagos')} onChange={poner('pagos')} opciones={[
              { id: 'pagos', label: 'Pagos', testId: 'fin-sub-pagos' },
              { id: 'notas', label: 'Notas de crédito y cargo', testId: 'fin-tab-notas' },
            ]} />
            {subDe('pagos') === 'pagos' && <Pagos puede={puede} contextosPago={contextosPago} hoy={c?.hoy} foco={foco} />}
            {subDe('pagos') === 'notas' && <Notas puede={puede} />}
          </>
        )}
        {actual === 'estados' && <EstadosCuenta foco={foco} />}
        {actual === 'compras' && <ComprasCxP puede={puede} hoy={c?.hoy} onConfigurar={aConfig} subInicial={sub.compras} {...nav} />}
        {actual === 'rentabilidad' && (
          <>
            <Subvistas ariaLabel="Rentabilidad" value={subDe('rentabilidad')} onChange={poner('rentabilidad')} opciones={[
              { id: 'por-orden', label: 'Por orden', testId: 'fin-sub-por-orden' },
              { id: 'trabajo', label: 'Por trabajo en proceso', testId: 'fin-tab-flow-economics' },
            ]} />
            {subDe('rentabilidad') === 'por-orden' && (
              <Rentabilidad hoy={c?.hoy}
                onConfigurarCosteo={canNavigate('configuracion', 'inventarios') ? () => onNavigateModule?.('configuracion', 'inventarios') : undefined} />
            )}
            {subDe('rentabilidad') === 'trabajo' && <FlowEconomics model={flowModel} onConfigurar={aConfig} />}
          </>
        )}
        {actual === 'nomina' && can('nomina.leer') && (
          // Nómina productiva pertenece al módulo de Destajo; Finanzas solo la monta.
          <NominaProductiva canEdit={can('nomina.aprobar', 'nomina.pagar')} onNavigateModule={onNavigateModule} />
        )}
        {actual === 'activos' && can('equipos.leer') && <ActivosReposicion onConfigurar={aConfig} {...nav} />}
        {actual === 'configuracion' && <Configuracion />}
      </div>
    </div>
  );
};

export default FinanzasPage;
