import { useEffect, useMemo, useState } from 'react';
import { ChevronRight, Building2, Stethoscope, ClipboardList, Search, RotateCcw, Lock, ArrowRight, FileMinus2, ScrollText, Wallet, AlertTriangle, BellRing, Loader2, Gavel } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { useApiQuery } from '@/lib/useApi';
import { money, ApiEstado, EstadoCargoBadge, EmptyState, Badge, useAlCambiarFinanzas } from './shared';
import { aCentavos, deCentavos } from './dinero';
import { NotaCreditoDialog } from './Notas';
import { DecisionPorDecidirDialog, RevertirDecisionDialog, BotonRevertirDecision, ETIQUETA_SE_COBRA } from './Aging';
import { useComando } from './useComando';

// AUD-68: el cargo «por decidir» (orden cancelada antes de producción con saldo, AUD-59) no es vencido ni corriente: tiene su filtro.
const ESTADOS = [
  ['abiertos', 'Con saldo (abiertos)'], ['vencidos', 'Vencidos'], ['corrientes', 'Corrientes (por vencer)'], ['por_decidir', 'Orden cancelada · por decidir'],
  ['pagados', 'Pagados'], ['todos', 'Todos'],
];
const suma = (lista, campo) => deCentavos(lista.reduce((a, x) => a + (aCentavos(x[campo]) ?? 0), 0));

// Cuentas por cobrar: árbol Cliente responsable → Dentista solicitante → Cargo. El paciente es solo la referencia del
// cargo (ACC-01: nunca es deudor ni nivel contable). Saldos y estado derivados en el servidor a la fecha del laboratorio.
// AUD-68: el vencido de cada cuenta y de cada dentista no cuenta lo por decidir, que se muestra aparte; AUD-69: quien gestiona la
// cobranza registra la decisión desde el cargo por decidir («se acredita», solo si además puede facturar: AUD-74). AUD-81: el cargo
// decidido «se cobra» lo dice y, para quien gestiona la cobranza, lleva «Revertir decisión» en su línea (con saldo o sin él); AUD-84:
// deshabilitado, con el motivo a la vista, si después de la decisión hubo pagos o notas sobre el cargo.
const CuentasPorCobrar = ({ puede, onNavigate }) => {
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [estado, setEstado] = useState('abiertos');
  const [openCuenta, setOpenCuenta] = useState(null);
  const [openDentista, setOpenDentista] = useState(null);
  const [nota, setNota] = useState(null);
  const [decidir, setDecidir] = useState(null);
  const [revertir, setRevertir] = useState(null);
  const avisos = useComando();
  useEffect(() => { const t = setTimeout(() => setQ(search.trim()), 300); return () => clearTimeout(t); }, [search]);

  const cuentas = useApiQuery('/finanzas/cuentas');
  const cargos = useApiQuery(`/finanzas/cargos?estado=${estado}${q ? `&q=${encodeURIComponent(q)}` : ''}`);
  useAlCambiarFinanzas(cuentas.reload);
  useAlCambiarFinanzas(cargos.reload);

  const arbol = useMemo(() => {
    const porCliente = new Map();
    for (const c of cargos.data?.items || []) {
      if (!porCliente.has(c.customer_id)) porCliente.set(c.customer_id, { id: c.customer_id, name: c.customer_name, code: c.customer_code, kind: c.customer_kind, grupos: new Map(), cargos: [] });
      const cli = porCliente.get(c.customer_id);
      cli.cargos.push(c);
      const key = c.dentist_id || `sin:${c.kind}`;
      if (!cli.grupos.has(key)) cli.grupos.set(key, { id: `${c.customer_id}:${key}`, name: c.dentist_name || (c.kind === 'nota_cargo' ? 'Notas de cargo (sin orden)' : 'Sin dentista'), cargos: [] });
      cli.grupos.get(key).cargos.push(c);
    }
    return [...porCliente.values()];
  }, [cargos.data]);
  const resumenCuenta = useMemo(() => new Map((cuentas.data?.items || []).map((x) => [x.customer_id, x])), [cuentas.data]);

  const hasFilters = search.trim() !== '' || estado !== 'abiertos';
  const clear = () => { setSearch(''); setEstado('abiertos'); };

  // H-114 (etapa 6, teléfono): en pantalla angosta la insignia («Excede límite») baja bajo el nombre en lugar de comérselo y las
  // acciones pasan a su propio renglón; desde sm todo vuelve a una sola línea.
  const Row = ({ icon: Icon, label, sub, saldo, vencido, porDecidir, open, onToggle, depth, children, badge, actions, testid }) => (
    <div>
      <div className="flex w-full flex-wrap items-center border-b transition-colors hover:bg-muted/30 sm:flex-nowrap" style={{ paddingLeft: `${depth * 20}px` }} data-testid={testid}>
        <button onClick={onToggle} className="flex min-w-0 flex-1 items-center gap-2.5 px-3 py-2.5 text-left" aria-expanded={open}>
          <ChevronRight className={cn('h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform', open && 'rotate-90')} />
          <Icon className="h-4 w-4 shrink-0 text-muted-foreground" strokeWidth={1.7} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="min-w-0 max-w-full truncate text-[13px] font-medium text-foreground">{label}</span>
              {badge}
            </div>
            {sub && <p className="truncate text-[11px] text-muted-foreground">{sub}</p>}
          </div>
          <div className="flex shrink-0 flex-col items-end">
            <span className="font-mono text-[12px] font-semibold tabular-nums text-foreground">{money(saldo)}</span>
            {Number(vencido) > 0 && <span className="font-mono text-[10px] tabular-nums text-red-700">vencido {money(vencido)}</span>}
            {Number(porDecidir) > 0 && <span className="font-mono text-[10px] tabular-nums text-amber-700">por decidir {money(porDecidir)}</span>}
          </div>
        </button>
        {actions && <div className="flex w-full shrink-0 items-center justify-end gap-1 px-3 pb-2 sm:w-auto sm:pb-0 sm:pl-0">{actions}</div>}
      </div>
      {open && children}
    </div>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar cliente, dentista, folio de cargo u orden, paciente…" className="h-8 pl-8 text-xs" aria-label="Buscar en cuentas por cobrar" />
        </div>
        <Select value={estado} onValueChange={setEstado}>
          <SelectTrigger className="h-8 w-[200px] text-xs" aria-label="Estado del cargo"><SelectValue /></SelectTrigger>
          <SelectContent>{ESTADOS.map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent>
        </Select>
        {hasFilters && (
          <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground" onClick={clear}><RotateCcw className="h-3 w-3" /> Limpiar</Button>
        )}
        {/* Regla «Saldo vencido»: se evalúa bajo demanda (un aviso por cliente y día), como las alertas de Logística. */}
        {puede?.cobranza && (
          <Button variant="outline" size="sm" className="h-8 gap-1.5 bg-card text-xs" disabled={avisos.busy} title="Avisa a la audiencia de la regla «Saldo vencido» (un aviso por cliente y día)"
            onClick={() => avisos.run('/finanzas/avisos-vencidos/evaluacion', {}, {
              exito: (r) => `Saldos vencidos evaluados: ${r.evaluados} cliente(s) · ${r.notificados} aviso(s) nuevo(s)` })}>
            {avisos.busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <BellRing className="h-3.5 w-3.5" />} Evaluar y avisar vencidos
          </Button>
        )}
        <div className="hidden items-center gap-3 text-[11px] text-muted-foreground md:flex">
          <span className="inline-flex items-center gap-1.5"><Building2 className="h-3.5 w-3.5" /> Cliente</span>
          <ArrowRight className="h-3 w-3" />
          <span className="inline-flex items-center gap-1.5"><Stethoscope className="h-3.5 w-3.5" /> Dentista</span>
          <ArrowRight className="h-3 w-3" />
          <span className="inline-flex items-center gap-1.5"><ClipboardList className="h-3.5 w-3.5" /> Cargo</span>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1.5 border-b bg-muted/20 px-4 py-2 text-[11px] text-muted-foreground sm:px-5">
        <Lock className="h-3.5 w-3.5" />
        <span>El deudor es el cliente responsable (clínica o dentista independiente); el paciente solo identifica el trabajo. Saldo = importe − pagos aplicados − notas de crédito.
          El saldo de una orden cancelada antes de producción por decidir no es vencido ni corriente: va aparte hasta que cobranza decide.</span>
      </div>

      <div className="min-h-0 flex-1 overflow-auto bg-card">
        <ApiEstado query={cargos} loadingLabel="Cargando cuentas por cobrar…" restrictedTitle="Montos restringidos">
          {(data) => (arbol.length === 0 ? (
            <EmptyState
              title={hasFilters ? 'Ningún cargo coincide con los filtros' : 'Sin cargos con saldo'}
              description={hasFilters ? 'Ajusta la búsqueda o el estado para ver otros cargos.' : 'Los cargos nacen al aprobar una orden o al emitir una nota de cargo.'}
              action={hasFilters ? <Button variant="outline" size="sm" className="mt-4 gap-1.5 bg-card" onClick={clear}><RotateCcw className="h-3.5 w-3.5" /> Limpiar filtros</Button> : null}
            />
          ) : (
            <>
              {data.truncated && <p className="border-b bg-amber-50 px-4 py-1.5 text-[11px] text-amber-900">Se muestran los primeros 500 cargos; usa la búsqueda o el filtro de estado.</p>}
              {arbol.map((cli) => {
                const open = openCuenta === cli.id;
                const r = resumenCuenta.get(cli.id);
                const saldoFiltro = suma(cli.cargos, 'balance');
                const vencFiltro = suma(cli.cargos.filter((x) => x.estado === 'vencido'), 'balance');
                const pdFiltro = suma(cli.cargos.filter((x) => x.estado === 'por_decidir'), 'balance');
                return (
                  <Row key={cli.id} icon={Building2} label={cli.name} depth={0} open={open} onToggle={() => setOpenCuenta(open ? null : cli.id)} testid={`fin-cuenta-${cli.code ?? cli.id}`}
                    sub={[cli.code, cli.kind === 'clinic' ? 'Clínica' : cli.kind === 'laboratorio' ? 'Laboratorio' : 'Dentista independiente', `${cli.cargos.length} cargo(s)`, r?.credit_days != null ? `crédito ${r.credit_days} días` : null,
                      r && Number(r.anticipos) > 0 ? `anticipos ${money(r.anticipos)}` : null].filter(Boolean).join(' · ')}
                    saldo={saldoFiltro} vencido={vencFiltro} porDecidir={pdFiltro}
                    badge={r?.excede_limite ? <Badge tone="red"><AlertTriangle className="h-3 w-3" /> Excede límite {money(r.credit_limit)}</Badge> : null}
                    actions={<>
                      <Button variant="ghost" size="sm" className="h-7 gap-1 px-2 text-[11px]" onClick={() => onNavigate('estados', { customerId: cli.id })}><ScrollText className="h-3.5 w-3.5" /> Estado de cuenta</Button>
                      <Button variant="ghost" size="sm" className="h-7 gap-1 px-2 text-[11px]" onClick={() => onNavigate('pagos', { customerId: cli.id })}><Wallet className="h-3.5 w-3.5" /> Pagos</Button>
                    </>}>
                    {[...cli.grupos.values()].map((g) => {
                      const gOpen = openDentista === g.id;
                      return (
                        <Row key={g.id} icon={Stethoscope} label={g.name} depth={1} open={gOpen} onToggle={() => setOpenDentista(gOpen ? null : g.id)}
                          sub={`${g.cargos.length} cargo(s)`} saldo={suma(g.cargos, 'balance')} vencido={suma(g.cargos.filter((x) => x.estado === 'vencido'), 'balance')}
                          porDecidir={suma(g.cargos.filter((x) => x.estado === 'por_decidir'), 'balance')}>
                          {g.cargos.map((o) => (
                            <div key={o.id} className="flex items-center gap-2.5 border-b px-3 py-2.5" style={{ paddingLeft: `${12 + 2 * 20 + 20}px` }} data-testid={`fin-cargo-${o.folio}`}>
                              <ClipboardList className="h-4 w-4 shrink-0 text-muted-foreground" strokeWidth={1.7} />
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-mono text-[12px] font-medium text-foreground">{o.folio}</span>
                                  {o.order_folio && <span className="font-mono text-[11px] text-muted-foreground">{o.order_folio}</span>}
                                  {o.estado === 'por_decidir'
                                    ? <Badge tone="amber">Orden cancelada · por decidir{o.cancelada_el ? ` (cancelada el ${o.cancelada_el})` : ''}</Badge>
                                    : <EstadoCargoBadge estado={o.estado} />}
                                  {o.estado !== 'por_decidir' && o.dias_vencido > 0 && <span className="text-[10px] text-red-700">{o.dias_vencido} días vencido</span>}
                                  {o.decision_id && <Badge tone="sky">{ETIQUETA_SE_COBRA} · decidido el {o.cobro_decidido_el}</Badge>}
                                  {o.revertida_el && <span className="text-[10px] text-amber-700">«se cobra» revertida el {o.revertida_el}</span>}
                                </div>
                                <p className="truncate text-[11px] text-muted-foreground">
                                  {o.concept}{o.patient_reference ? ` · paciente (referencia): ${o.patient_reference}` : ''} · importe {money(o.amount)}
                                  {Number(o.credited) > 0 ? ` · notas de crédito ${money(o.credited)}` : ''}
                                </p>
                              </div>
                              <div className="flex shrink-0 flex-col items-end">
                                <span className="font-mono text-[12px] font-semibold tabular-nums text-foreground">{money(o.balance)}</span>
                                <span className="text-[10px] text-muted-foreground">Vence {o.due_date}</span>
                              </div>
                              {/* AUD-69: sobre el cargo por decidir, la decisión de cobranza (se cobra o se acredita). */}
                              {puede?.cobranza && o.estado === 'por_decidir' && (
                                <Button variant="outline" size="sm" className="h-7 gap-1 bg-card px-2 text-[11px]" aria-label={`Decidir el saldo de ${o.order_folio}`}
                                  onClick={() => setDecidir({ id: o.id, folio: o.folio, order_folio: o.order_folio, customer_id: o.customer_id, name: o.customer_name, balance: o.balance,
                                    due_date: o.due_date, cancelada_el: o.cancelada_el })}>
                                  <Gavel className="h-3.5 w-3.5" /> Decidir
                                </Button>
                              )}
                              {/* AUD-81: sobre el cargo decidido «se cobra», revertir la decisión (con motivo). */}
                              {/* AUD-84: deshabilitado, y lo dice, si después de la decisión hubo pagos o notas (`revertible` del servidor). */}
                              {puede?.cobranza && o.decision_id && (
                                <BotonRevertirDecision onRevertir={setRevertir}
                                  cargo={{ id: o.id, folio: o.folio, order_folio: o.order_folio, customer_id: o.customer_id, name: o.customer_name, balance: o.balance,
                                    decision_id: o.decision_id, cobro_decidido_el: o.cobro_decidido_el, decision_amount: o.decision_amount, revertible: o.revertible }} />
                              )}
                              {puede?.notas && Number(o.balance) > 0 && (
                                <Button variant="outline" size="sm" className="h-7 gap-1 bg-card px-2 text-[11px]" onClick={() => setNota(o)}>
                                  <FileMinus2 className="h-3.5 w-3.5" /> Nota de crédito
                                </Button>
                              )}
                            </div>
                          ))}
                        </Row>
                      );
                    })}
                  </Row>
                );
              })}
            </>
          ))}
        </ApiEstado>
      </div>

      <div className="shrink-0 border-t bg-card px-4 py-2 sm:px-5">
        <p className="text-[11px] text-muted-foreground">
          {arbol.length} cuenta(s) · {(cargos.data?.items || []).length} cargo(s) · saldo mostrado {money(suma(cargos.data?.items || [], 'balance'))} · fecha del laboratorio {cargos.data?.hoy || '—'}
        </p>
      </div>

      <NotaCreditoDialog cargo={nota} onClose={() => setNota(null)} />
      <DecisionPorDecidirDialog cargo={decidir} onClose={() => setDecidir(null)} puedeAcreditar={Boolean(puede?.acreditar)} />
      <RevertirDecisionDialog cargo={revertir} onClose={() => setRevertir(null)} />
    </div>
  );
};

export default CuentasPorCobrar;
