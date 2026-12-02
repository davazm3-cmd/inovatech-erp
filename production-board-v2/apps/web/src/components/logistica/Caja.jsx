import { useMemo, useState } from 'react';
import {
  Banknote,
  Search,
  RotateCcw,
  HandCoins,
  AlertTriangle,
  ShieldCheck,
  Plus,
  Scale,
  Link2,
  Unlink,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useApiQuery } from '@/lib/useApi';
import { cn } from '@/lib/utils';
import { VistaApi, CobroBadge, EmptyState, ReglasAviso, FormDialog, Campo, money, fechaHora, useLogistica, useAccion, motivoImporte } from './shared';
import { COBRO_ESTADOS } from './constantes';
import AnticiposCaja from './AnticiposCaja';

// Caja = CUSTODIA DE EFECTIVO recibido por mensajeros y su entrega a Finanzas. No es un pago: Finanzas confirma lo
// contado (finanzas.cobranza) y, cuando registre el pago en su módulo, lo vincula aquí (conciliación). Quien entrega el
// efectivo no puede confirmar su recepción. Importes como texto; el servidor calcula diferencias en numeric.
// AUD-02 (David, 2026-10-06): mientras el efectivo esté conciliado, Finanzas no puede reversar el pago vinculado; primero usa
// «Reabrir conciliación», con motivo, y el efectivo vuelve a «recibido» (o «diferencia»). La fila muestra la última reapertura:
// el pago que se desvinculó, si ya se reversó, el motivo, quién y cuándo.
const Caja = () => {
  const { opciones } = useLogistica();
  const [estadoFiltro, setEstadoFiltro] = useState('all');
  const query = useApiQuery(`/logistica/caja${estadoFiltro !== 'all' ? `?estado=${estadoFiltro}` : ''}`);
  const { ejecutar, busy } = useAccion(query.reload);
  const [search, setSearch] = useState('');
  const [dialog, setDialog] = useState(null);
  const [form, setForm] = useState({});
  const pagos = useApiQuery(dialog?.tipo === 'conciliar' ? `/logistica/caja/${dialog.item.id}/pagos-candidatos` : null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const items = query.data?.items ?? [];
    if (!q) return items;
    return items.filter((m) => [m.folio, m.order_folio, m.shipment_code, m.courier, m.customer_name, m.receipt_reference].join(' ').toLowerCase().includes(q));
  }, [query.data, search]);
  const abrir = (tipo, item, f = {}) => { setDialog({ tipo, item }); setForm(f); };
  const listo = (r) => { if (r) { setDialog(null); setForm({}); } };
  const clear = () => { setSearch(''); setEstadoFiltro('all'); };
  // H-51: el botón de cada formulario sigue apagado mientras falte algo, pero ahora dice qué falta (FormDialog `faltan`) y el
  // importe explica su formato junto al campo en cuanto se escribe.
  const errMonto = form.monto ? motivoImporte(form.monto) : null;
  const errContado = form.contado ? motivoImporte(form.contado, { positivo: false }) : null;

  return (
    <VistaApi query={query} label="Cargando caja…" restrictedTitle="Caja restringida"
      restrictedDescription="La custodia de efectivo la ven Logística con permiso de caja (logistica.caja) y Finanzas (finanzas.leer).">
      {(d) => (
        <div className="flex min-h-0 flex-1 flex-col">
          <AnticiposCaja />
          <div className="grid shrink-0 grid-cols-2 gap-3 border-b bg-card px-4 py-3 sm:px-6 lg:grid-cols-4">
            <div className="rounded-lg border bg-card p-3">
              <p className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground"><Banknote className="h-3.5 w-3.5 text-amber-700" /> Efectivo en custodia</p>
              <p className="mt-1 font-mono text-xl font-bold tabular-nums text-amber-700" data-testid="caja-en-custodia">{money(d.totales.en_custodia)}</p>
              <p className="text-[10px] text-muted-foreground">Con mensajeros · sin entregar a Finanzas</p>
            </div>
            <div className="rounded-lg border bg-card p-3">
              <p className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground"><HandCoins className="h-3.5 w-3.5 text-sky-700" /> Por confirmar</p>
              <p className="mt-1 font-mono text-xl font-bold tabular-nums text-sky-700">{money(d.totales.por_recibir)}</p>
              <p className="text-[10px] text-muted-foreground">Entregado a Finanzas, sin conteo</p>
            </div>
            <div className="rounded-lg border bg-card p-3">
              <p className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground"><AlertTriangle className="h-3.5 w-3.5 text-red-700" /> Diferencias</p>
              <p className={cn('mt-1 font-mono text-xl font-bold tabular-nums', Number(d.totales.diferencias) < 0 ? 'text-red-700' : 'text-foreground')}>{money(d.totales.diferencias)}</p>
              <p className="text-[10px] text-muted-foreground">Contado − declarado (registros con conteo)</p>
            </div>
            <div className="rounded-lg border bg-muted/30 p-3">
              <p className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground"><ShieldCheck className="h-3.5 w-3.5 text-primary" /> Recordatorio</p>
              <p className="mt-1 text-[11px] leading-relaxed text-foreground/80">Custodia ≠ pago. El pago lo registra Finanzas en su módulo; aquí solo se vincula al conciliar.</p>
            </div>
          </div>

          <ReglasAviso reglas={['Entregado no significa pagado', 'Custodia de efectivo ≠ conciliación financiera', 'Quien entrega no confirma la recepción']} />

          <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar folio, orden, mensajero, cliente o recibo…" aria-label="Buscar movimientos de custodia" className="h-8 pl-8 text-xs" />
            </div>
            <Select value={estadoFiltro} onValueChange={setEstadoFiltro}>
              <SelectTrigger className="h-8 w-[200px] text-xs" aria-label="Filtrar por estado"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos los estados</SelectItem>
                {Object.entries(COBRO_ESTADOS).map(([k, v]) => <SelectItem key={k} value={k}>{v.label}</SelectItem>)}
              </SelectContent>
            </Select>
            {(search || estadoFiltro !== 'all') && <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground" onClick={clear}><RotateCcw className="h-3 w-3" /> Limpiar</Button>}
            {d.permisos.registrar && (
              <Button size="sm" className="h-8 gap-1.5 text-xs" data-testid="registrar-efectivo"
                onClick={() => abrir('registrar', null, { cliente: '', mensajero: opciones?.my_courier_id ?? opciones?.couriers?.[0]?.id ?? '', monto: '', recibo: '', nota: '' })}>
                <Plus className="h-3.5 w-3.5" /> Registrar efectivo recibido
              </Button>
            )}
          </div>

          <div className="min-h-0 flex-1 overflow-auto">
            {filtered.length === 0 ? (
              <EmptyState icon={Banknote} title="Sin movimientos de custodia" description="El efectivo se registra al confirmar una entrega con cobro o desde «Registrar efectivo recibido»." />
            ) : (
              <Table>
                <TableHeader className="sticky top-0 bg-card">
                  <TableRow>
                    <TableHead className="text-xs">Movimiento</TableHead>
                    <TableHead className="text-xs">Cliente · orden</TableHead>
                    <TableHead className="text-xs">Mensajero</TableHead>
                    <TableHead className="text-xs">Recibo</TableHead>
                    <TableHead className="text-right text-xs">Monto</TableHead>
                    <TableHead className="text-xs">Estado</TableHead>
                    <TableHead className="text-xs">Entrega a Finanzas</TableHead>
                    <TableHead className="text-right text-xs">Acción</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((m) => (
                    <TableRow key={m.id} data-testid={`caja-${m.folio}`}>
                      <TableCell className="font-mono text-[11px] text-muted-foreground">{m.folio}<p className="font-sans text-[10px]">{fechaHora(m.collected_at)}</p></TableCell>
                      <TableCell className="text-[12px]">{m.customer_name}<p className="font-mono text-[10px] text-muted-foreground">{[m.order_folio, m.shipment_code, m.dispatch_code].filter(Boolean).join(' · ') || '—'}</p></TableCell>
                      <TableCell className="text-[12px] text-foreground/80">{m.courier}</TableCell>
                      <TableCell className="font-mono text-[11px] text-primary">{m.receipt_reference ?? '—'}</TableCell>
                      <TableCell className="text-right font-mono text-[12px] tabular-nums text-amber-700">
                        {money(m.amount)}
                        {/* DV-1201-11 y DV-1201-12: el saldo esperado es el guardado al registrar el cobro y lo ve quien tiene Caja o Finanzas. */}
                        {d.permisos.ver_saldo && (
                          <p className="text-[10px] font-sans text-muted-foreground" data-testid={`caja-saldo-${m.folio}`}>
                            {m.saldo_esperado == null ? 'Sin saldo' : `Saldo esperado ${money(m.saldo_esperado)} · Diferencia ${money(m.diferencia_saldo)}`}
                          </p>
                        )}
                        {m.counted_amount && <p className={cn('text-[10px]', Number(m.difference) !== 0 ? 'text-red-700' : 'text-emerald-700')}>contado {money(m.counted_amount)}</p>}
                      </TableCell>
                      <TableCell>
                        <CobroBadge estado={m.status} />{m.payment_folio && <p className="mt-0.5 font-mono text-[10px] text-emerald-700">{m.payment_folio}</p>}
                        {m.reapertura && (
                          <p className="mt-0.5 max-w-[220px] text-[10px] text-amber-800" data-testid={`caja-reapertura-${m.folio}`}>
                            Conciliación reabierta: <span className="font-mono">{m.reapertura.payment_folio}</span>
                            {m.reapertura.payment_reversed ? ' · pago reversado' : ' · pago vigente'} · {m.reapertura.reason} · {m.reapertura.by} · {fechaHora(m.reapertura.at)}
                          </p>
                        )}
                      </TableCell>
                      <TableCell className="text-[11px] text-muted-foreground">
                        {m.handed_over_at ? `${fechaHora(m.handed_over_at)} · ${m.handed_over_by}` : '—'}
                        {m.received_at && <p>Recibió {m.received_by} · {fechaHora(m.received_at)}</p>}
                        {m.difference_reason && <p className="text-red-700">{m.difference_reason}</p>}
                      </TableCell>
                      <TableCell className="text-right">
                        {m.status === 'en_custodia' && d.permisos.entregar ? (
                          <Button variant="outline" size="sm" className="h-7 gap-1 bg-card px-2 text-[10px]" disabled={busy} data-testid={`handoff-${m.folio}`}
                            onClick={() => abrir('entregar', m, { nota: '' })}>
                            <HandCoins className="h-3 w-3" /> Entregar a Finanzas
                          </Button>
                        ) : m.status === 'entregado' && d.permisos.recibir ? (
                          <Button variant="outline" size="sm" className="h-7 gap-1 bg-card px-2 text-[10px]" disabled={busy || m.es_mio} data-testid={`recibir-${m.folio}`}
                            title={m.es_mio ? 'Tú entregaste este efectivo: otra persona de Finanzas debe confirmarlo' : undefined}
                            onClick={() => abrir('recibir', m, { contado: m.amount, motivo: '' })}>
                            <Scale className="h-3 w-3" /> Confirmar recepción
                          </Button>
                        ) : ['recibido', 'diferencia'].includes(m.status) && d.permisos.conciliar ? (
                          <Button variant="outline" size="sm" className="h-7 gap-1 bg-card px-2 text-[10px]" disabled={busy} onClick={() => abrir('conciliar', m, { pago: '' })}>
                            <Link2 className="h-3 w-3" /> Conciliar
                          </Button>
                        ) : m.status === 'conciliado' && d.permisos.reabrir ? (
                          <Button variant="outline" size="sm" className="h-7 gap-1 bg-card px-2 text-[10px]" disabled={busy} data-testid={`reabrir-${m.folio}`}
                            onClick={() => abrir('reabrir', m, { motivo: '' })}>
                            <Unlink className="h-3 w-3" /> Reabrir conciliación
                          </Button>
                        ) : m.status === 'diferencia' ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-medium text-red-700"><AlertTriangle className="h-3 w-3" /> {money(m.difference)}</span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground"><ShieldCheck className="h-3 w-3" /> {m.status === 'conciliado' ? 'Conciliado' : 'Sin acción'}</span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>
          <div className="shrink-0 border-t bg-card px-4 py-2 sm:px-5">
            <p className="text-[11px] text-muted-foreground">{filtered.length} de {(query.data?.items ?? []).length} movimientos de custodia</p>
          </div>

          <FormDialog open={dialog?.tipo === 'registrar'} onOpenChange={(o) => !o && setDialog(null)} title="Registrar efectivo recibido" busy={busy} submitLabel="Registrar"
            description="El efectivo queda en custodia del mensajero hasta entregarlo a Finanzas. No se registra ningún pago." disabled={!form.cliente || !form.mensajero || Boolean(motivoImporte(form.monto))}
            faltan={[!form.cliente && 'el cliente', !form.mensajero && 'el mensajero que lo recibió', !form.monto?.trim() ? 'el monto' : errMonto && 'un monto válido']}
            onSubmit={async () => listo(await ejecutar('/logistica/caja', { customer_id: form.cliente, courier_staff_id: form.mensajero, amount: form.monto.trim(),
              ...(form.recibo?.trim() ? { receipt_reference: form.recibo.trim() } : {}), note: form.nota?.trim() || null }, { success: (x) => `${x.folio} en custodia` }))}>
            <Campo label="Cliente" required>
              <Select value={form.cliente} onValueChange={(cliente) => setForm((f) => ({ ...f, cliente }))}>
                <SelectTrigger className="h-9 text-xs"><SelectValue placeholder="Selecciona" /></SelectTrigger>
                <SelectContent>{(opciones?.customers ?? []).map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
              </Select>
            </Campo>
            <Campo label="Mensajero que lo recibió" required>
              <Select value={form.mensajero} onValueChange={(mensajero) => setForm((f) => ({ ...f, mensajero }))}>
                <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>{(opciones?.couriers ?? []).map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
              </Select>
            </Campo>
            <div className="grid grid-cols-2 gap-3">
              <Campo label="Monto (MXN, hasta 2 decimales)" required error={errMonto} errorTestId="caja-error-monto"><Input value={form.monto ?? ''} data-testid="caja-monto" onChange={(e) => setForm((f) => ({ ...f, monto: e.target.value }))} inputMode="decimal" placeholder="0.00" className="h-9 text-xs" /></Campo>
              <Campo label="Recibo entregado (ref.)"><Input value={form.recibo ?? ''} onChange={(e) => setForm((f) => ({ ...f, recibo: e.target.value }))} className="h-9 text-xs" /></Campo>
            </div>
            <Campo label="Nota"><Textarea value={form.nota ?? ''} onChange={(e) => setForm((f) => ({ ...f, nota: e.target.value }))} className="min-h-[50px] text-xs" /></Campo>
          </FormDialog>

          <FormDialog open={dialog?.tipo === 'entregar'} onOpenChange={(o) => !o && setDialog(null)} title={`Entregar ${dialog?.item?.folio ?? ''} a Finanzas`} busy={busy} submitLabel="Registrar entrega"
            description={dialog?.item ? `${money(dialog.item.amount)} de ${dialog.item.courier}. Finanzas confirmará el conteo.` : ''}
            onSubmit={async () => listo(await ejecutar(`/logistica/caja/${dialog.item.id}/entrega`, { expected_revision: dialog.item.revision, note: form.nota?.trim() || null },
              { success: `${dialog.item.folio} entregado a Finanzas` }))}>
            <Campo label="Nota de entrega (sobre, firma, etc.)"><Textarea value={form.nota ?? ''} onChange={(e) => setForm((f) => ({ ...f, nota: e.target.value }))} className="min-h-[50px] text-xs" /></Campo>
          </FormDialog>

          <FormDialog open={dialog?.tipo === 'recibir'} onOpenChange={(o) => !o && setDialog(null)} title={`Confirmar recepción de ${dialog?.item?.folio ?? ''}`} busy={busy} submitLabel="Confirmar"
            description={dialog?.item ? `Declarado: ${money(dialog.item.amount)}. ${!d.permisos.ver_saldo ? '' : dialog.item.saldo_esperado == null ? 'Sin saldo. ' : `Saldo esperado de la orden al cobrar ${money(dialog.item.saldo_esperado)} · Diferencia ${money(dialog.item.diferencia_saldo)}. `}Si el conteo difiere, registra el motivo.` : ''} disabled={Boolean(motivoImporte(form.contado, { positivo: false }))}
            faltan={[!form.contado?.trim() ? 'el monto contado' : errContado && 'un monto contado válido']}
            onSubmit={async () => listo(await ejecutar(`/logistica/caja/${dialog.item.id}/recepcion`, { expected_revision: dialog.item.revision, counted_amount: form.contado.trim(),
              ...(form.motivo?.trim() ? { difference_reason: form.motivo.trim() } : {}) }, { success: (x) => (x.status === 'diferencia' ? `Recibido con diferencia ${x.difference}` : 'Recepción confirmada') }))}>
            <Campo label="Monto contado (MXN)" required error={errContado}><Input value={form.contado ?? ''} onChange={(e) => setForm((f) => ({ ...f, contado: e.target.value }))} inputMode="decimal" className="h-9 text-xs" data-testid="caja-contado" /></Campo>
            <Campo label="Motivo de la diferencia (si aplica)"><Textarea value={form.motivo ?? ''} onChange={(e) => setForm((f) => ({ ...f, motivo: e.target.value }))} className="min-h-[50px] text-xs" /></Campo>
          </FormDialog>

          <FormDialog open={dialog?.tipo === 'conciliar'} onOpenChange={(o) => !o && setDialog(null)} title={`Conciliar ${dialog?.item?.folio ?? ''}`} busy={busy} submitLabel="Vincular pago"
            description="Selecciona el pago en efectivo que Finanzas registró por este dinero (mismo cliente, misma fecha o posterior, mismo importe contado)." disabled={!form.pago} faltan={[!form.pago && (pagos.data?.items ?? []).length > 0 && 'el pago registrado por Finanzas']}
            onSubmit={async () => listo(await ejecutar(`/logistica/caja/${dialog.item.id}/conciliacion`, { expected_revision: dialog.item.revision, payment_id: form.pago },
              { success: (x) => `Conciliado con ${x.payment_folio}` }))}>
            {pagos.loading ? <p className="text-xs text-muted-foreground">Cargando pagos…</p> : (pagos.data?.items ?? []).length === 0 ? (
              <p className="text-xs text-muted-foreground">No hay pagos en efectivo de este cliente por vincular. Los pagos los registra Finanzas en su módulo.</p>
            ) : (
              <Campo label="Pago registrado por Finanzas" required>
                <Select value={form.pago} onValueChange={(pago) => setForm((f) => ({ ...f, pago }))}>
                  <SelectTrigger className="h-9 text-xs"><SelectValue placeholder="Selecciona" /></SelectTrigger>
                  <SelectContent>{pagos.data.items.map((p) => <SelectItem key={p.id} value={p.id}>{p.folio} · {money(p.amount)} · {p.received_on}</SelectItem>)}</SelectContent>
                </Select>
              </Campo>
            )}
          </FormDialog>

          <FormDialog open={dialog?.tipo === 'reabrir'} onOpenChange={(o) => !o && setDialog(null)} title={`Reabrir la conciliación de ${dialog?.item?.folio ?? ''}`} busy={busy}
            submitLabel="Reabrir conciliación" destructive disabled={!form.motivo?.trim()} faltan={[!form.motivo?.trim() && 'el motivo']}
            description={dialog?.item ? `Se desvincula el pago ${dialog.item.payment_folio} y el efectivo vuelve a «${Number(dialog.item.difference) === 0 ? 'Recibido' : 'Diferencia'}». Después podrás reversar ese pago en Finanzas › Pagos y, si corresponde, conciliar el efectivo con otro pago. Queda en la bitácora.` : ''}
            onSubmit={async () => listo(await ejecutar(`/logistica/caja/${dialog.item.id}/reapertura`, { expected_revision: dialog.item.revision, reason: form.motivo.trim() },
              { success: (x) => `Conciliación reabierta: ${x.payment_folio} desvinculado` }))}>
            <Campo label="Motivo" required><Textarea value={form.motivo ?? ''} onChange={(e) => setForm((f) => ({ ...f, motivo: e.target.value }))} maxLength={500}
              placeholder="Ej.: el pago se registró por error y se va a reversar" className="min-h-[60px] text-xs" data-testid="caja-reabrir-motivo" /></Campo>
          </FormDialog>
        </div>
      )}
    </VistaApi>
  );
};

export default Caja;
