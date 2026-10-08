import { Wallet, AlertTriangle, TrendingUp, ArrowRight, Banknote, Building2, Hourglass } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useApiQuery } from '@/lib/useApi';
import { money, ApiEstado, toneDot, TONE_BAR, toneTramo, EstadoPagoBadge, METODO_PAGO, useAlCambiarFinanzas } from './shared';

const TONE_TILE = {
  slate: 'border-slate-200 bg-slate-50 text-slate-600',
  blue: 'border-blue-200 bg-blue-50 text-blue-600',
  red: 'border-red-200 bg-red-50 text-red-600',
  emerald: 'border-emerald-200 bg-emerald-50 text-emerald-600',
  violet: 'border-violet-200 bg-violet-50 text-violet-600',
  amber: 'border-amber-200 bg-amber-50 text-amber-600',
};

const StatCard = ({ icon: Icon, label, value, sub, tone = 'slate', onClick, testid }) => (
  <button onClick={onClick} className="group flex flex-col rounded-xl border bg-card p-4 text-left transition-colors hover:border-primary/40" data-testid={testid}>
    <div className="flex items-center justify-between">
      <span className={cn('flex h-9 w-9 items-center justify-center rounded-lg border', TONE_TILE[tone] || TONE_TILE.slate)}>
        <Icon className="h-4 w-4" strokeWidth={1.8} />
      </span>
      <ArrowRight className="h-4 w-4 text-muted-foreground/40 transition-colors group-hover:text-primary" />
    </div>
    <p className="mt-3 text-2xl font-bold tracking-tight tabular-nums">{value}</p>
    <p className="text-[11px] text-muted-foreground">{label}</p>
    {sub && <p className="mt-1 text-[11px] text-muted-foreground/80">{sub}</p>}
  </button>
);

const nombreMes = (ym) => new Date(`${ym}-15T12:00:00`).toLocaleDateString('es-MX', { month: 'short', year: '2-digit' }).replace('.', '');

// Resumen financiero con datos del servidor: saldo por cobrar y vencido a la fecha del laboratorio, pagos del mes en
// curso, cuentas con saldo, tendencia de 6 meses (cargos, notas de crédito, pagos netos y saldo neto al cierre),
// antigüedad resumida y pagos recientes. AUD-68: el saldo vencido no cuenta lo por decidir (orden cancelada antes de producción
// con saldo, AUD-59); su parte vencida se dice aparte en la tarjeta, como en la antigüedad.
const Resumen = ({ onNavigate, onConfigurar }) => {
  const q = useApiQuery('/finanzas/resumen');
  useAlCambiarFinanzas(q.reload);

  return (
    <ApiEstado query={q} loadingLabel="Cargando resumen financiero…" restrictedTitle="Montos restringidos"
      restrictedDescription="Tu perfil no tiene permiso para ver saldos, cargos ni pagos (el servidor respondió 403).">
      {(r) => {
        const maxTend = Math.max(1, ...r.tendencia.map((t) => Math.max(Number(t.cargos), Math.abs(Number(t.pagos)))));
        const maxAging = Math.max(1, ...(r.aging || []).map((b) => Number(b.monto)));
        return (
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <StatCard icon={Wallet} label="Saldo total por cobrar" value={money(r.saldo_total)}
                sub={`Cargos abiertos · anticipos sin aplicar ${money(r.anticipos_total)}`} tone="blue" onClick={() => onNavigate('cxc')} />
              <StatCard icon={AlertTriangle} label="Saldo vencido" value={money(r.vencido_total)} testid="fin-resumen-vencido"
                sub={`${r.pct_vencido != null ? `${r.pct_vencido}% del saldo · ${r.cuentas_vencidas} cuenta(s)` : 'Sin saldo por cobrar'}${r.vencido_por_decidir?.cargos > 0
                  ? ` · aparte, ${r.vencido_por_decidir.etiqueta.toLowerCase()}: ${money(r.vencido_por_decidir.monto)} vencido` : ''}`} tone="red" onClick={() => onNavigate('aging')} />
              <StatCard icon={Banknote} label="Pagos del mes en curso" value={money(r.pagos_mes)}
                sub={`${r.pagos_mes_n} pago(s) desde ${r.mes_desde} · sin reversados`} tone="emerald" onClick={() => onNavigate('pagos')} />
              <StatCard icon={Building2} label="Cuentas con saldo" value={r.cuentas_con_saldo} sub="Clientes responsables (clínicas y dentistas independientes)"
                tone="violet" onClick={() => onNavigate('cxc')} />
            </div>

            <div className="mt-4 grid gap-4 lg:grid-cols-3">
              <div className="rounded-xl border bg-card p-4 lg:col-span-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <TrendingUp className="h-4 w-4 text-primary" />
                    <h2 className="text-sm font-semibold">Tendencia mensual</h2>
                  </div>
                  <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
                    <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-blue-500" /> Cargos</span>
                    <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-emerald-500" /> Pagos netos</span>
                  </div>
                </div>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  Cargos emitidos (órdenes y notas de cargo) frente a pagos recibidos menos reversos · saldo neto al cierre de cada mes.
                </p>
                <div className="mt-4 flex h-44 items-end gap-3" data-testid="fin-tendencia">
                  {r.tendencia.map((t) => (
                    <div key={t.mes} className="flex flex-1 flex-col items-center gap-1.5">
                      <div className="flex h-36 w-full items-end justify-center gap-1">
                        <div className="w-3 rounded-t bg-blue-500/80" style={{ height: `${(Number(t.cargos) / maxTend) * 100}%` }} title={`Cargos: ${money(t.cargos)}`} />
                        <div className="w-3 rounded-t bg-emerald-500/80" style={{ height: `${(Math.max(0, Number(t.pagos)) / maxTend) * 100}%` }} title={`Pagos netos: ${money(t.pagos)}`} />
                      </div>
                      <span className="text-[10px] text-muted-foreground">{nombreMes(t.mes)}</span>
                      <span className="font-mono text-[9px] text-muted-foreground" title="Saldo neto al cierre">{money(t.saldo_cierre)}</span>
                    </div>
                  ))}
                </div>
                <div className="mt-3 flex items-center justify-between rounded-lg border bg-muted/30 px-3 py-2">
                  <span className="text-[11px] text-muted-foreground">Saldo neto a hoy (por cobrar − anticipos)</span>
                  <span className="font-mono text-sm font-semibold tabular-nums">{money(r.tendencia.at(-1)?.saldo_cierre)}</span>
                </div>
              </div>

              <div className="rounded-xl border bg-card p-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Hourglass className="h-4 w-4 text-primary" />
                    <h2 className="text-sm font-semibold">Aging por vencimiento</h2>
                  </div>
                  <button onClick={() => onNavigate('aging')} className="text-[11px] font-medium text-primary hover:underline">Ver detalle</button>
                </div>
                {r.aging ? (
                  <div className="mt-3 space-y-2.5">
                    {r.aging.map((b) => {
                      const tone = toneTramo(b.indice, r.aging.length);
                      return (
                        <div key={b.indice} className="flex items-center gap-2">
                          <span className="flex w-24 shrink-0 items-center gap-1.5 text-[11px] text-muted-foreground">
                            <span className={cn('h-2 w-2 rounded-full', toneDot(tone))} />{b.etiqueta}
                          </span>
                          <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-muted">
                            <div className={cn('h-full rounded-full', TONE_BAR[tone])} style={{ width: `${Math.round((Number(b.monto) / maxAging) * 100)}%` }} />
                          </div>
                          <span className="w-24 shrink-0 text-right font-mono text-[11px] tabular-nums text-foreground">{money(b.monto)}</span>
                        </div>
                      );
                    })}
                    {/* AUD-59: aparte de los tramos; tramos + por decidir = saldo total por cobrar. */}
                    {r.aging_por_decidir?.cargos > 0 && (
                      <div className="flex items-center justify-between gap-2 border-t pt-2 text-[11px]" data-testid="fin-resumen-por-decidir">
                        <span className="text-amber-800">{r.aging_por_decidir.etiqueta} · {r.aging_por_decidir.cargos} cargo(s), aparte de los tramos</span>
                        <span className="shrink-0 font-mono tabular-nums text-foreground">{money(r.aging_por_decidir.monto)}</span>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
                    Tramos de antigüedad sin configurar (finanzas.aging).{' '}
                    <button className="font-medium underline" onClick={onConfigurar}>Configurar</button>
                  </div>
                )}
              </div>
            </div>

            <div className="mt-4 rounded-xl border bg-card p-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Banknote className="h-4 w-4 text-primary" />
                  <h2 className="text-sm font-semibold">Pagos recientes</h2>
                </div>
                <button onClick={() => onNavigate('pagos')} className="text-[11px] font-medium text-primary hover:underline">Ver todos</button>
              </div>
              {r.recientes.length === 0 ? (
                <p className="mt-3 text-[11px] text-muted-foreground">Aún no hay pagos registrados.</p>
              ) : (
                <div className="mt-3 divide-y rounded-lg border">
                  {r.recientes.map((p) => (
                    <div key={p.id} className="flex items-center gap-3 px-3 py-2.5">
                      <span className="font-mono text-[11px] text-muted-foreground">{p.folio}</span>
                      <span className="hidden font-mono text-[11px] text-muted-foreground md:inline">{p.received_on}</span>
                      <span className="min-w-0 flex-1 truncate text-[12px] text-foreground">{p.customer_name}</span>
                      <span className="hidden text-[11px] text-muted-foreground sm:inline">{METODO_PAGO[p.method] || p.method}</span>
                      <EstadoPagoBadge estado={p.status} />
                      <span className="w-24 shrink-0 text-right font-mono text-[12px] tabular-nums text-emerald-600">{money(p.amount)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <p className="mt-4 text-center text-[11px] text-muted-foreground">
              Datos del servidor a la fecha del laboratorio ({r.hoy}) · sin impuestos ni CFDI.
            </p>
          </div>
        );
      }}
    </ApiEstado>
  );
};

export default Resumen;
