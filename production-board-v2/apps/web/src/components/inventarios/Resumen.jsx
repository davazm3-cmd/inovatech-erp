import {
  Boxes,
  AlertTriangle,
  RefreshCw,
  TrendingDown,
  Coins,
  CalendarClock,
  PackageCheck,
  ShieldAlert,
  BellRing,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { STOCK_STATES, STOCK_STATE_ORDER, TONE_BAR, fmtMoney, fmtSigned, fmtDateTime, MOVEMENT_KINDS } from './meta';
import { toneBadge, toneDot } from './shared';
import { QueryState } from './ui';

const StatCard = ({ icon: Icon, label, value, sub, tone = 'slate', onClick, testId }) => (
  <button
    onClick={onClick}
    data-testid={testId}
    className="group flex flex-col rounded-xl border bg-card p-4 text-left transition-colors hover:border-primary/40"
  >
    <div className="flex items-center justify-between">
      <span className={cn('flex h-9 w-9 items-center justify-center rounded-lg', toneBadge(tone))}>
        <Icon className="h-4.5 w-4.5" strokeWidth={1.8} />
      </span>
      <TrendingDown className="h-4 w-4 text-muted-foreground/40 transition-colors group-hover:text-primary" />
    </div>
    <p className="mt-3 text-2xl font-bold tracking-tight tabular-nums">{value}</p>
    <p className="text-[11px] text-muted-foreground">{label}</p>
    {sub && <p className="mt-1 text-[11px] text-muted-foreground/80">{sub}</p>}
  </button>
);

const MiniStat = ({ icon: Icon, label, value, tone, onClick }) => (
  <button
    onClick={onClick}
    className="group flex items-center gap-3 rounded-xl border bg-card p-3 text-left transition-colors hover:border-primary/40"
  >
    <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-lg', toneBadge(tone))}>
      <Icon className="h-4 w-4" strokeWidth={1.8} />
    </span>
    <div className="min-w-0">
      <p className="truncate text-sm font-bold tabular-nums text-foreground">{value}</p>
      <p className="truncate text-[11px] text-muted-foreground">{label}</p>
    </div>
  </button>
);

const AlertaFila = ({ label, value, tone, onClick }) => (
  <button onClick={onClick} disabled={!value} className="flex w-full items-center justify-between rounded-lg border bg-muted/30 p-2.5 text-left transition-colors enabled:hover:border-primary/40 disabled:opacity-60">
    <span className="flex items-center gap-2 text-[12px] text-foreground">
      <span className={cn('h-2 w-2 rounded-full', toneDot(value ? tone : 'slate'))} /> {label}
    </span>
    <span className="font-mono text-[12px] font-semibold tabular-nums">{value ?? '—'}</span>
  </button>
);

// AUD-65: `puedeIr(pestaña)` dice si la sesión puede abrir una pestaña (InventariosPage, con las reglas de lib/orderConfig.js). Las
// tarjetas que llevan a una pestaña con permiso propio (Valor, Compras) lo consultan; las demás llevan a pestañas que se abren con
// el mismo «consultar inventario» que este resumen.
const Resumen = ({ query, onNavigate, puedeIr = () => false, onSelectLot }) => (
  <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
    <QueryState query={query}>
      {(d) => {
        const costos = d.costs.visible && d.costs.method;
        const valorMap = Object.fromEntries(d.by_state.map((s) => [s.state, s]));
        const maxValor = Math.max(1, ...d.by_state.map((s) => Number(costos ? s.valor ?? 0 : s.posiciones)));
        const reordenPend = d.reorden.reorden + d.reorden.critico;
        const a = d.alertas;
        return (
          <>
            {/* KPIs — valor en pesos (con inventario.costos); nunca se suman unidades distintas */}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <StatCard
                icon={Coins}
                testId="inv-kpi-valor-apto"
                label="Valor de inventario apto"
                value={costos ? fmtMoney(d.totals.valor_apto) : d.costs.pending ? 'Sin método de costeo' : 'Restringido'}
                sub={costos ? 'Disponible + reservado + cuarentena' : d.costs.pending ? 'Configura inventario.costeo' : 'Requiere «Pagos y costos»'}
                tone="emerald"
                onClick={() => onNavigate(costos && puedeIr('valor') ? 'valor' : 'existencias')}
              />
              <StatCard
                icon={Boxes}
                label="Lotes con existencia"
                value={d.totals.lotes}
                sub={`${d.totals.posiciones} posiciones · ${d.totals.skus_activos} artículos activos`}
                tone="blue"
                onClick={() => onNavigate('existencias')}
              />
              <StatCard
                icon={AlertTriangle}
                label="Pérdida potencial"
                value={costos ? fmtMoney(d.totals.valor_perdida) : `${d.totals.vencidas + d.totals.retenidas} posición(es)`}
                sub="Caducado + dañado + bloqueado"
                tone="amber"
                onClick={() => onNavigate('existencias')}
              />
              <StatCard
                icon={RefreshCw}
                label="Puntos de reorden"
                value={reordenPend}
                sub={d.reorden.critico > 0 ? `${d.reorden.critico} en nivel crítico` : d.reorden.configurado ? 'Cobertura baja' : 'Clasificación crítica sin configurar'}
                tone={d.reorden.critico > 0 ? 'red' : 'amber'}
                onClick={() => onNavigate('reorden')}
              />
            </div>

            {/* Avisos secundarios */}
            <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
              <MiniStat icon={CalendarClock} label={d.por_caducar.configurado ? `Por caducar (${d.por_caducar.ventana_dias} d)` : 'Por caducar (sin ventana configurada)'}
                value={d.por_caducar.lotes ?? '—'} tone="amber" onClick={() => onNavigate('caducar')} />
              <MiniStat icon={TrendingDown} label={`Merma · ${d.periodo.dias} días`} value={costos ? fmtMoney(d.merma.valor ?? '0') : `${d.merma.registros} registro(s)`} tone="orange" onClick={() => onNavigate('merma')} />
              <MiniStat icon={PackageCheck} label={`Movimientos · ${d.periodo.dias} días`} value={d.movimientos.periodo} tone="blue" onClick={() => onNavigate('movimientos')} />
              <MiniStat icon={ShieldAlert} label="Recalls abiertos" value={a.recalls_abiertos} tone="red" onClick={() => onNavigate('recall')} />
            </div>

            <div className="mt-4 grid gap-4 lg:grid-cols-3">
              {/* Valor (o posiciones) por estado */}
              <div className="rounded-xl border bg-card p-4 lg:col-span-2">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-sm font-semibold">{costos ? 'Valor de inventario por estado' : 'Posiciones por estado'}</h2>
                    <p className="text-[11px] text-muted-foreground">
                      {costos ? `Valor en pesos (método ${d.costs.method.replace(/_/g, ' ')}). No se suman unidades incompatibles.` : 'Lote × almacén con existencia. Los valores requieren «Pagos y costos» y método configurado.'}
                    </p>
                    {/* AUD-36: lo que no tiene costo (tampoco referencia, o la tiene en cero) no suma y nunca vale $0. */}
                    {costos && d.by_state.some((s) => s.sin_costo > 0) && (
                      <p className="text-[11px] text-amber-700" data-testid="inv-resumen-sin-costo">
                        Hay posiciones sin costo conocido: no suman al valor y nunca se toman como cero.
                      </p>
                    )}
                  </div>
                  <button onClick={() => onNavigate('existencias')} className="text-[11px] font-medium text-primary hover:underline">Ver detalle</button>
                </div>
                <div className="mt-4 space-y-2.5">
                  {STOCK_STATE_ORDER.map((state) => {
                    const meta = STOCK_STATES[state];
                    const s = valorMap[state] || { posiciones: 0, lotes: 0, valor: null };
                    const n = Number(costos ? s.valor ?? 0 : s.posiciones);
                    const pct = Math.round((n / maxValor) * 100);
                    return (
                      <div key={state} className="flex items-center gap-3" data-testid={`inv-estado-${state}`}>
                        <span className="flex w-32 shrink-0 items-center gap-1.5 text-[11px] text-muted-foreground">
                          <span className={cn('h-2 w-2 rounded-full', toneDot(meta.tone))} />
                          {meta.label}
                        </span>
                        <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-muted">
                          <div className={cn('h-full rounded-full', TONE_BAR[meta.tone])} style={{ width: `${pct}%` }} />
                        </div>
                        <span className="w-28 shrink-0 text-right font-mono text-xs tabular-nums text-foreground">
                          {costos ? fmtMoney(s.valor ?? '0') : `${s.posiciones}`}
                        </span>
                        <span className="hidden w-16 shrink-0 text-right text-[10px] text-muted-foreground sm:inline">{s.lotes} lote(s)</span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Alertas del inventario (sustituye «Equipos con alertas»: esos datos pertenecen al módulo Equipos) */}
              <div className="rounded-xl border bg-card p-4">
                <div className="flex items-center gap-2">
                  <BellRing className="h-4 w-4 text-primary" />
                  <h2 className="text-sm font-semibold">Alertas del inventario</h2>
                </div>
                <div className="mt-3 space-y-2">
                  <AlertaFila label="Retenciones activas" value={a.retenciones} tone="amber" onClick={() => onNavigate('existencias')} />
                  <AlertaFila label="Conteos por aprobar" value={a.conteos_en_revision} tone="amber" onClick={() => onNavigate('conteos')} />
                  <AlertaFila label="Reservas faltantes" value={a.reservas_faltantes} tone="red" onClick={() => onNavigate('reservas')} />
                  {a.solicitudes_en_aprobacion !== null && puedeIr('compras') && <AlertaFila label="Compras por aprobar" value={a.solicitudes_en_aprobacion} tone="violet" onClick={() => onNavigate('compras')} />}
                  {a.ordenes_por_recibir !== null && puedeIr('compras') && <AlertaFila label="Órdenes de compra por recibir" value={a.ordenes_por_recibir} tone="blue" onClick={() => onNavigate('compras')} />}
                  <AlertaFila label="Unidades abiertas" value={a.unidades_abiertas} tone="teal" onClick={() => onNavigate('unidades')} />
                </div>
              </div>
            </div>

            {/* Movimientos recientes */}
            <div className="mt-4 rounded-xl border bg-card p-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <TrendingDown className="h-4 w-4 text-primary" />
                  <h2 className="text-sm font-semibold">Movimientos recientes</h2>
                </div>
                <button onClick={() => onNavigate('movimientos')} className="text-[11px] font-medium text-primary hover:underline">Ver todos</button>
              </div>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                Registro append-only: el stock no se edita directamente, se refleja como movimiento. Consumo y merma restan.
              </p>
              <div className="mt-3 divide-y rounded-lg border">
                {d.recientes.length === 0 && <p className="px-3 py-4 text-center text-[11px] text-muted-foreground">Sin movimientos registrados.</p>}
                {d.recientes.map((m) => (
                  <button key={m.id} onClick={() => onSelectLot && onSelectLot(m.lot_id)} className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-muted/40">
                    <span className={cn('rounded-full border px-1.5 py-0.5 text-[10px] font-medium', toneBadge(MOVEMENT_KINDS[m.kind]?.tone))}>{MOVEMENT_KINDS[m.kind]?.label || m.kind}</span>
                    <span className="min-w-0 flex-1 truncate text-[12px] text-foreground">{m.sku_name} · <span className="font-mono">{m.lot_code}</span></span>
                    <span className={cn('font-mono text-[11px] tabular-nums', m.quantity.startsWith('-') ? 'text-red-600' : 'text-emerald-600')}>{fmtSigned(m.quantity, m.unit)}</span>
                    <span className="hidden text-[11px] text-muted-foreground sm:inline">{fmtDateTime(m.at)}</span>
                  </button>
                ))}
              </div>
            </div>

            <p className="mt-4 text-center text-[11px] text-muted-foreground">
              Fecha del laboratorio {d.lab_date} · los costos solo se muestran con permiso.
            </p>
          </>
        );
      }}
    </QueryState>
  </div>
);

export default Resumen;
