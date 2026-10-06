import { Fragment, useState } from 'react';
import { Hourglass, ChevronRight, Building2, Lock } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useApiQuery } from '@/lib/useApi';
import { money, ApiEstado, toneDot, TONE_BAR, toneTramo, EmptyState, useAlCambiarFinanzas } from './shared';

// Antigüedad de saldos a la fecha del laboratorio: cada cargo con saldo cae en un tramo por sus días vencidos
// (tramos configurados en finanzas.aging). Un cliente aparece en cada tramo donde tiene saldo; el monto por tramo es
// el saldo de sus cargos en ese tramo (no su saldo total).
const Aging = ({ onConfigurar }) => {
  const q = useApiQuery('/finanzas/aging');
  useAlCambiarFinanzas(q.reload);
  const [open, setOpen] = useState(null);
  const [cliente, setCliente] = useState(null);

  return (
    <ApiEstado query={q} loadingLabel="Calculando antigüedad de saldos…" restrictedTitle="Montos restringidos" onConfigurar={onConfigurar}>
      {(a) => {
        const total = Number(a.total);
        const maxMonto = Math.max(1, ...a.tramos.map((t) => Number(t.monto)));
        const n = a.tramos.length;
        return (
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
            <div className="flex items-center gap-2 rounded-lg border bg-muted/30 px-3 py-2">
              <Lock className="h-3.5 w-3.5 text-muted-foreground" />
              <p className="text-[11px] text-muted-foreground">
                Corte: <span className="font-medium text-foreground">{a.corte}</span> (fecha del laboratorio) · tramos configurados: {a.limites_dias.join(', ')} días ·
                saldo total por cobrar <span className="font-mono font-medium text-foreground">{money(a.total)}</span>. Semáforo con texto y días, no solo color.
              </p>
            </div>

            <div className={cn('mt-4 grid gap-3', n <= 5 ? 'lg:grid-cols-5' : 'lg:grid-cols-4')}>
              {a.tramos.map((t) => {
                const tone = toneTramo(t.indice, n);
                const isOpen = open === t.indice;
                const clientes = a.clientes.filter((c) => Number(c.por_tramo[t.indice]) > 0);
                return (
                  <div key={t.indice} className="flex flex-col rounded-xl border bg-card p-4" data-testid={`fin-tramo-${t.indice}`}>
                    <div className="flex items-center gap-2">
                      <span className={cn('h-2.5 w-2.5 rounded-full', toneDot(tone))} />
                      <div>
                        <p className="text-[13px] font-semibold text-foreground">{t.etiqueta}</p>
                        <p className="text-[10px] text-muted-foreground">{t.rango}</p>
                      </div>
                    </div>
                    <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted">
                      <div className={cn('h-full rounded-full', TONE_BAR[tone])} style={{ width: `${Math.round((Number(t.monto) / maxMonto) * 100)}%` }} />
                    </div>
                    <p className="mt-2 font-mono text-lg font-bold tabular-nums text-foreground">{money(t.monto)}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {t.cargos} cargo(s) · {t.clientes} cliente(s) · {total > 0 ? Math.round((Number(t.monto) / total) * 100) : 0}% del total
                    </p>
                    <button onClick={() => setOpen(isOpen ? null : t.indice)} className="mt-3 flex items-center gap-1 text-[11px] font-medium text-primary hover:underline" aria-expanded={isOpen}>
                      <ChevronRight className={cn('h-3 w-3 transition-transform', isOpen && 'rotate-90')} />
                      {clientes.length} cliente(s) en este tramo
                    </button>
                    {isOpen && (
                      <div className="mt-2 space-y-1.5">
                        {clientes.length === 0 && <p className="text-[11px] text-muted-foreground">Sin clientes en este tramo.</p>}
                        {clientes.map((c) => (
                          <div key={c.customer_id} className="rounded-lg border bg-muted/30 px-2.5 py-2">
                            <div className="flex items-center gap-1.5">
                              <Building2 className="h-3 w-3 text-muted-foreground" />
                              <span className="truncate text-[11px] font-medium text-foreground">{c.name}</span>
                            </div>
                            <div className="mt-1 flex items-center justify-between">
                              <span className="font-mono text-[10px] text-muted-foreground">{c.code}</span>
                              <span className="font-mono text-[11px] tabular-nums text-foreground" title="Saldo del cliente en este tramo">{money(c.por_tramo[t.indice])}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="mt-4 overflow-hidden rounded-xl border bg-card">
              <div className="flex items-center gap-2 border-b bg-muted/30 px-4 py-2.5">
                <Hourglass className="h-4 w-4 text-primary" />
                <h2 className="text-sm font-semibold">Antigüedad por cliente y tramo</h2>
              </div>
              {a.clientes.length === 0 ? (
                <EmptyState title="Sin saldos por cobrar" description="No hay cargos con saldo a la fecha del laboratorio." />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-[12px]" data-testid="fin-aging-clientes">
                    <thead className="bg-muted/20 text-[10px] uppercase tracking-wide text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2 text-left font-medium">Cliente</th>
                        {a.tramos.map((t) => <th key={t.indice} className="px-3 py-2 text-right font-medium">{t.etiqueta}</th>)}
                        <th className="px-3 py-2 text-right font-medium">Vencido</th>
                        <th className="px-3 py-2 text-right font-medium">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {a.clientes.map((c) => (
                        <Fragment key={c.customer_id}>
                          <tr className="cursor-pointer hover:bg-muted/30" onClick={() => setCliente(cliente === c.customer_id ? null : c.customer_id)}>
                            <td className="px-3 py-2">
                              <span className="inline-flex items-center gap-1.5 font-medium"><ChevronRight className={cn('h-3 w-3 transition-transform', cliente === c.customer_id && 'rotate-90')} />{c.name}</span>
                              <span className="ms-5 block font-mono text-[10px] text-muted-foreground">{c.code}</span>
                            </td>
                            {c.por_tramo.map((m, i) => <td key={i} className={cn('px-3 py-2 text-right font-mono tabular-nums', Number(m) > 0 ? (i > 0 ? 'text-red-700' : 'text-foreground') : 'text-muted-foreground/50')}>{Number(m) > 0 ? money(m) : '—'}</td>)}
                            <td className="px-3 py-2 text-right font-mono tabular-nums text-red-700">{Number(c.vencido) > 0 ? money(c.vencido) : '—'}</td>
                            <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums">{money(c.total)}</td>
                          </tr>
                          {cliente === c.customer_id && (
                            <tr className="bg-muted/10">
                              <td colSpan={n + 3} className="px-6 py-2">
                                <div className="grid gap-1 sm:grid-cols-2">
                                  {c.cargos.map((x) => (
                                    <p key={x.id} className="font-mono text-[11px] text-muted-foreground">
                                      {x.folio}{x.order_folio ? ` (${x.order_folio})` : ''} · vence {x.due_date} · {x.dias > 0 ? `${x.dias} d vencido` : 'corriente'} · {a.tramos[x.tramo]?.etiqueta} · <span className="text-foreground">{money(x.balance)}</span>
                                    </p>
                                  ))}
                                </div>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
            <p className="mt-4 text-center text-[11px] text-muted-foreground">Aging por vencimiento · tramos de la configuración del laboratorio · datos del servidor</p>
          </div>
        );
      }}
    </ApiEstado>
  );
};

export default Aging;
