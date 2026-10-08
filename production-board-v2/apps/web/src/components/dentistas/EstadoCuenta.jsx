import { useState } from 'react';
import { Wallet, Building2, Stethoscope, ExternalLink, Info, X, ArrowRight, TrendingUp, AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useApiQuery } from '@/lib/useApi';
import { NOTA_GOBIERNO, TIPO_CLIENTE, POR_DECIDIR } from './catalogos';
import { QueryState, RestrictedState, ClinicaEstadoBadge, Avatar, ClinicaIcon, money, EstadoCobroBadge, Badge } from './shared';

const TONE_TILE = {
  slate: 'border-slate-200 bg-slate-50 text-slate-600', blue: 'border-blue-200 bg-blue-50 text-blue-600', red: 'border-red-200 bg-red-50 text-red-600',
  emerald: 'border-emerald-200 bg-emerald-50 text-emerald-600', amber: 'border-amber-200 bg-amber-50 text-amber-600',
};
const StatCard = ({ icon: Icon, label, value, sub, tone = 'slate', testId }) => (
  <div className="flex flex-col rounded-xl border bg-card p-4" data-testid={testId}>
    <span className={cn('flex h-9 w-9 items-center justify-center rounded-lg border', TONE_TILE[tone] || TONE_TILE.slate)}><Icon className="h-4 w-4" strokeWidth={1.8} /></span>
    <p className="mt-3 text-xl font-bold tracking-tight tabular-nums">{value}</p>
    <p className="text-[11px] text-muted-foreground">{label}</p>
    {sub && <p className="mt-0.5 text-[11px] text-muted-foreground/80">{sub}</p>}
  </div>
);
const MOV = { cargo: { label: 'Cargo', tone: 'blue' }, pago: { label: 'Pago', tone: 'emerald' }, reverso: { label: 'Reverso', tone: 'red' }, nota_credito: { label: 'Nota de crédito', tone: 'violet' } };

// Estado de cuenta contextual: LECTURA de cuentas por cobrar (cargos, pagos, aplicaciones y notas de crédito). Solo con
// ordenes.economia o finanzas.leer; el servidor responde 403 a cualquier otro perfil.
const EstadoCuenta = ({ perms, onNavigateModule, onOpenClinica, onOpenDoctor }) => {
  const [vista, setVista] = useState('clinicas');
  const [detalle, setDetalle] = useState(null);
  const q = useApiQuery(perms.economia ? '/dentistas/estado-cuenta' : null);

  if (!perms.economia) {
    return <RestrictedState title="Montos restringidos" description="Tu perfil no tiene permiso de economía (ordenes.economia o finanzas.leer): no puedes ver saldos ni facturación. Solicita el acceso al responsable del laboratorio." />;
  }
  return (
    <QueryState query={q} loadingLabel="Cargando estado de cuenta…" restrictedTitle="Montos restringidos" restrictedDescription="El servidor rechazó la consulta: tu perfil no tiene permiso de economía.">
      {(e) => (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex shrink-0 items-center gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
            <div className="inline-flex rounded-lg border bg-muted/30 p-0.5" role="group" aria-label="Vista">
              <button type="button" onClick={() => setVista('clinicas')} aria-pressed={vista === 'clinicas'} className={cn('inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors', vista === 'clinicas' ? 'bg-card text-primary shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
                <Building2 className="h-3.5 w-3.5" /> Clínicas y cuentas
              </button>
              <button type="button" onClick={() => setVista('doctores')} aria-pressed={vista === 'doctores'} className={cn('inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors', vista === 'doctores' ? 'bg-card text-primary shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
                <Stethoscope className="h-3.5 w-3.5" /> Doctores
              </button>
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
            <div className="mb-4 flex items-start gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2.5 text-xs text-blue-800">
              <Info className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <p className="font-semibold">Estado de cuenta contextual (solo lectura)</p>
                <p className="mt-0.5 text-blue-800/80">Saldos derivados de cuentas por cobrar al {e.today}: el cargo nace al aprobar la orden; saldo = cargo − pagos aplicados − notas de crédito. Registrar pagos, aplicar o reversar se hace en Finanzas.</p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <StatCard icon={Wallet} label="Saldo por cobrar" value={money(e.kpis.saldo)} tone="amber" sub="Todos los clientes" />
              {/* AUD-73: el vencido no cuenta lo por decidir (orden cancelada antes de producción con saldo); su parte vencida va aparte. */}
              <StatCard icon={AlertTriangle} label="Saldo vencido" value={money(e.kpis.vencido)} tone="red" testId="dentistas-cuenta-vencido"
                sub={`${e.kpis.clientes_con_vencido} cliente(s) con vencido${e.kpis.vencido_por_decidir?.cargos > 0
                  ? ` · aparte, ${e.kpis.vencido_por_decidir.etiqueta.toLowerCase()}: ${money(e.kpis.vencido_por_decidir.monto)} vencido` : ''}`} />
              {/* AUD-25: facturación = cargos − notas de crédito, cada uno en su fecha, sin las órdenes canceladas antes de producción
                  (aparte); AUD-37: las canceladas en producción cuentan por su neto y también se dicen aparte. */}
              <StatCard icon={TrendingUp} label="Facturación del año" value={money(e.kpis.facturado_anio)} tone="emerald"
                sub={`Cargos − notas de crédito, cada uno en su fecha · fuera: ${e.kpis.canceladas_anio.ordenes} cancelada(s) antes de producción, ${money(e.kpis.canceladas_anio.importe)}`
                  + ` · dentro: ${e.kpis.canceladas_en_produccion_anio.ordenes} cancelada(s) en producción, ${money(e.kpis.canceladas_en_produccion_anio.neto)} neto`} />
              <StatCard icon={Wallet} label="Facturación histórica" value={money(e.kpis.facturado_total)} tone="blue" sub="Desde el primer cargo · sin órdenes canceladas antes de producción" />
            </div>

            {vista === 'clinicas' ? (
              <div className="mt-4 rounded-xl border bg-card">
                <div className="flex items-center justify-between border-b px-4 py-3">
                  <div className="flex items-center gap-2"><Building2 className="h-4 w-4 text-primary" /><h2 className="text-sm font-semibold">Saldo y facturación por cliente</h2></div>
                  <span className="text-[10px] text-muted-foreground">MXN</span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-[12px]">
                    <thead className="bg-muted/40 text-[10px] uppercase tracking-wide text-muted-foreground">
                      <tr><th className="px-3 py-2 font-medium">Cliente</th><th className="px-3 py-2 font-medium">Estado</th><th className="hidden px-3 py-2 text-right font-medium sm:table-cell">Facturación año</th>
                        <th className="px-3 py-2 text-right font-medium">Saldo</th><th className="hidden px-3 py-2 font-medium md:table-cell">Cobro</th><th className="px-3 py-2" /></tr>
                    </thead>
                    <tbody className="divide-y">
                      {e.clientes.map((c) => (
                        <tr key={c.id} className="cursor-pointer hover:bg-muted/20" onClick={() => setDetalle(c.id)} data-testid={`dentistas-cuenta-${c.id}`}>
                          <td className="px-3 py-2.5">
                            <p className="truncate font-medium text-foreground">{c.nombre}</p>
                            <p className="font-mono text-[10px] text-muted-foreground">{c.codigo || 'Sin código'} · {TIPO_CLIENTE[c.tipo]} · {c.doctores} doctor(es)</p>
                          </td>
                          <td className="px-3 py-2.5"><ClinicaEstadoBadge estado={c.estado} /></td>
                          <td className="hidden px-3 py-2.5 text-right font-mono tabular-nums text-muted-foreground sm:table-cell">{money(c.facturado_anio)}</td>
                          <td className={cn('px-3 py-2.5 text-right font-mono font-medium tabular-nums', Number(c.vencido) > 0 && 'text-red-600')}>{money(c.saldo)}
                            {/* AUD-73: lo por decidir sigue en el saldo y se dice aparte del vencido. */}
                            {Number(c.por_decidir) > 0 && <span className="block text-[10px] font-normal text-amber-700">por decidir {money(c.por_decidir)}</span>}</td>
                          <td className="hidden px-3 py-2.5 md:table-cell"><EstadoCobroBadge estado={c.estado_cobro} /></td>
                          <td className="px-3 py-2.5 text-right"><ArrowRight className="ml-auto h-3.5 w-3.5 text-muted-foreground/50" /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <div className="mt-4 rounded-xl border bg-card">
                <div className="flex items-center justify-between border-b px-4 py-3">
                  <div className="flex items-center gap-2"><Stethoscope className="h-4 w-4 text-primary" /><h2 className="text-sm font-semibold">Facturación por doctor solicitante</h2></div>
                  <span className="text-[10px] text-muted-foreground">MXN</span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-[12px]">
                    <thead className="bg-muted/40 text-[10px] uppercase tracking-wide text-muted-foreground">
                      <tr><th className="px-3 py-2 font-medium">Doctor</th><th className="hidden px-3 py-2 font-medium sm:table-cell">Clínicas / cuenta</th><th className="hidden px-3 py-2 text-right font-medium md:table-cell">Órdenes año</th>
                        <th className="px-3 py-2 text-right font-medium">Facturación año</th><th className="hidden px-3 py-2 text-right font-medium lg:table-cell">Histórico</th><th className="px-3 py-2" /></tr>
                    </thead>
                    <tbody className="divide-y">
                      {e.doctores.map((d) => (
                        <tr key={d.id} className="hover:bg-muted/20">
                          <td className="px-3 py-2.5"><button type="button" className="truncate font-medium text-foreground hover:underline" onClick={() => onOpenDoctor?.(d.id)}>{d.nombre}</button>
                            <p className="font-mono text-[10px] text-muted-foreground">{d.codigo || 'Sin código'}</p></td>
                          <td className="hidden max-w-[240px] truncate px-3 py-2.5 text-muted-foreground sm:table-cell">{d.clientes || '—'}</td>
                          <td className="hidden px-3 py-2.5 text-right font-mono tabular-nums text-muted-foreground md:table-cell">{d.ordenes_anio}</td>
                          <td className="px-3 py-2.5 text-right font-mono font-medium tabular-nums">{money(d.facturado_anio)}</td>
                          <td className="hidden px-3 py-2.5 text-right font-mono tabular-nums text-muted-foreground lg:table-cell">{money(d.facturado_total)}</td>
                          <td className="px-3 py-2.5 text-right">
                            {perms.finanzas && <Button variant="ghost" size="sm" className="h-7 gap-1 px-2 text-[11px] text-primary" onClick={() => onNavigateModule?.('finanzas')}>Finanzas <ExternalLink className="h-3 w-3" /></Button>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="border-t px-4 py-2 text-[10px] text-muted-foreground">La facturación se atribuye al doctor solicitante de cada orden; el saldo pertenece al cliente responsable.</p>
              </div>
            )}

            <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border bg-card p-4">
              <div>
                <p className="text-[13px] font-semibold">Estados de cuenta, pagos y cobranza</p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">Pagos, crédito, aplicación y conciliación los gobierna Finanzas.</p>
              </div>
              {perms.finanzas && <Button variant="outline" size="sm" className="gap-1.5" onClick={() => onNavigateModule?.('finanzas')}>Ir a Finanzas <ExternalLink className="h-3.5 w-3.5" /></Button>}
            </div>
            <p className="mt-4 text-center text-[11px] text-muted-foreground">{NOTA_GOBIERNO}</p>
          </div>
          {detalle && <DetalleCliente clienteId={detalle} perms={perms} onClose={() => setDetalle(null)} onNavigateModule={onNavigateModule} onOpenClinica={onOpenClinica} onOpenDoctor={onOpenDoctor} />}
        </div>
      )}
    </QueryState>
  );
};

const DetalleCliente = ({ clienteId, perms, onClose, onNavigateModule, onOpenClinica, onOpenDoctor }) => {
  const q = useApiQuery(`/dentistas/estado-cuenta/clientes/${clienteId}`, { keepPrevious: false });
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/30" onClick={onClose}>
      <div className="flex h-full w-full max-w-md flex-col border-l bg-card shadow-xl" onClick={(ev) => ev.stopPropagation()} role="dialog" aria-modal="true" aria-label="Estado de cuenta del cliente">
        <QueryState query={q} loadingLabel="Cargando estado de cuenta…">
          {(d) => (
            <>
              <div className="flex shrink-0 items-start justify-between gap-3 border-b px-4 py-3">
                <div className="flex min-w-0 items-start gap-3">
                  <ClinicaIcon size="lg" />
                  <div className="min-w-0">
                    <p className="font-mono text-[10px] text-muted-foreground">{d.cliente.codigo || 'Sin código'} · {TIPO_CLIENTE[d.cliente.tipo]}</p>
                    <button type="button" className="mt-0.5 truncate text-left text-sm font-bold tracking-tight hover:underline" onClick={() => { onClose(); onOpenClinica?.(d.cliente.id); }}>{d.cliente.nombre}</button>
                    <div className="mt-1.5 flex items-center gap-2"><ClinicaEstadoBadge estado={d.cliente.estado} /><EstadoCobroBadge estado={d.resumen.estado_cobro} /></div>
                  </div>
                </div>
                <Button variant="ghost" size="sm" className="h-8 w-8 shrink-0 p-0" onClick={onClose} aria-label="Cerrar"><X className="h-4 w-4" /></Button>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
                <div className="rounded-xl border bg-card p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Saldo por cobrar</span>
                    <span className={cn('font-mono text-[15px] font-bold tabular-nums', Number(d.resumen.vencido) > 0 && 'text-red-600')}>{money(d.resumen.saldo)}</span>
                  </div>
                  {/* AUD-73: el vencido sin lo por decidir, que sigue en el saldo y va aparte, como en Finanzas. */}
                  <p className="mt-1.5 text-[11px] text-muted-foreground" data-testid="dentistas-cuenta-detalle-vencido">Vencido {money(d.resumen.vencido)}
                    {Number(d.resumen.por_decidir) > 0 ? ` · ${POR_DECIDIR.toLowerCase()} ${money(d.resumen.por_decidir)} (aparte)` : ''} · {d.resumen.cargos} cargo(s)
                    {d.resumen.ultimo_pago ? ` · último pago ${d.resumen.ultimo_pago.fecha} (${money(d.resumen.ultimo_pago.monto)})` : ' · sin pagos'}</p>
                </div>
                {/* AUD-56: «Cargos del mes» y «Notas de crédito del mes» son la cuenta del cliente (cargos emitidos y notas aparte), como en el
                    portal; la facturación sigue siendo el ingreso (cargos − notas, sin canceladas antes de producción). */}
                <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3">
                  {[['Facturación año', money(d.resumen.facturado_anio)], ['Facturación histórica', money(d.resumen.facturado_total)], ['Cargos del mes', money(d.resumen.cargos_mes)],
                    ['Notas de crédito del mes', money(d.resumen.notas_credito_mes)],
                    ['Canceladas antes de producción (año)', `${d.resumen.canceladas_anio.ordenes} · ${money(d.resumen.canceladas_anio.importe)} fuera`],
                    ['Canceladas en producción (año)', `${d.resumen.canceladas_en_produccion_anio.ordenes} · ${money(d.resumen.canceladas_en_produccion_anio.neto)} neto dentro`],
                    ['Límite de crédito', d.cliente.limite_credito ? money(d.cliente.limite_credito) : 'Sin límite registrado'], ['Días de crédito', d.cliente.dias_credito ?? 'Valor por defecto']].map(([k, v]) => (
                    <div key={k}><dt className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{k}</dt><dd className="mt-0.5 font-mono text-[13px] text-foreground">{v}</dd></div>
                  ))}
                </dl>
                <div className="mt-4 rounded-xl border bg-card">
                  <div className="border-b px-4 py-2.5"><p className="text-[12px] font-semibold">Cargos</p></div>
                  <div className="divide-y">
                    {d.cargos.length === 0 && <p className="px-4 py-3 text-[11px] text-muted-foreground">Sin cargos.</p>}
                    {d.cargos.map((c) => (
                      <div key={c.id} className="flex items-center justify-between gap-3 px-4 py-2" data-testid={`dentistas-cargo-${c.folio}`}>
                        <div className="min-w-0"><p className="truncate text-[12px] font-medium">{c.folio} · {c.concepto}</p>
                          <p className="text-[10px] text-muted-foreground">Emitido {c.emitido} · vence {c.vence}
                            {/* AUD-73: el cargo por decidir no es vencido ni pendiente: tiene su propio estado. */}
                            {c.estado === 'por_decidir' && <span className="text-amber-700"> · {POR_DECIDIR.toLowerCase()}, aparte del vencido</span>}</p></div>
                        <div className="shrink-0 text-right"><p className="font-mono text-[12px] tabular-nums">{money(c.monto)}</p>
                          <Badge tone={c.estado === 'pagado' ? 'emerald' : c.estado === 'vencido' ? 'red' : 'amber'}>
                            {c.estado === 'pagado' ? 'Pagado' : c.estado === 'por_decidir' ? `Por decidir ${money(c.saldo)}` : `Saldo ${money(c.saldo)}`}</Badge></div>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="mt-4 rounded-xl border bg-card">
                  <div className="border-b px-4 py-2.5"><p className="text-[12px] font-semibold">Movimientos</p></div>
                  <div className="divide-y">
                    {d.movimientos.length === 0 && <p className="px-4 py-3 text-[11px] text-muted-foreground">Sin movimientos.</p>}
                    {d.movimientos.map((m, i) => (
                      <div key={`${m.tipo}-${m.folio}-${i}`} className="flex items-center justify-between gap-3 px-4 py-2">
                        <div className="min-w-0"><p className="truncate text-[12px]">{m.concepto}</p><p className="text-[10px] text-muted-foreground">{m.fecha} · {m.folio}{m.orden_folio ? ` · ${m.orden_folio}` : ''}</p></div>
                        <div className="flex shrink-0 items-center gap-2"><Badge tone={MOV[m.tipo]?.tone}>{MOV[m.tipo]?.label ?? m.tipo}</Badge>
                          <span className={cn('font-mono text-[12px] tabular-nums', Number(m.monto) < 0 ? 'text-emerald-600' : 'text-foreground')}>{money(m.monto)}</span></div>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="mt-4 rounded-xl border bg-card">
                  <div className="border-b px-4 py-2.5"><p className="text-[12px] font-semibold">Doctores y facturación</p></div>
                  <div className="divide-y">
                    {d.doctores.length === 0 && <p className="px-4 py-3 text-[11px] text-muted-foreground">Sin órdenes de doctores.</p>}
                    {d.doctores.map((doc) => (
                      <button key={doc.id} type="button" onClick={() => { onClose(); onOpenDoctor?.(doc.id); }} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-muted/20">
                        <Avatar nombre={doc.nombre} size="sm" />
                        <div className="min-w-0 flex-1"><p className="truncate text-[12px] font-medium">{doc.nombre}</p><p className="text-[10px] text-muted-foreground">{doc.ordenes_anio} órdenes en el año</p></div>
                        <span className="shrink-0 font-mono text-[12px] tabular-nums">{money(doc.facturado_anio)}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              {perms.finanzas && (
                <div className="shrink-0 border-t px-4 py-3">
                  <Button variant="outline" size="sm" className="w-full gap-1.5" onClick={() => onNavigateModule?.('finanzas', 'estados', { customerId: clienteId })}>Ver estado de cuenta en Finanzas <ExternalLink className="h-3.5 w-3.5" /></Button>
                </div>
              )}
            </>
          )}
        </QueryState>
      </div>
    </div>
  );
};

export default EstadoCuenta;
