import { useEffect, useMemo, useState } from 'react';
import { FileMinus2, FilePlus2, Search, RotateCcw, Lock, FileText } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useApiQuery } from '@/lib/useApi';
import { money, ApiEstado, EmptyState, Badge, EstadoCargoBadge, useAlCambiarFinanzas } from './shared';
import { aCentavos, esMonto } from './dinero';
import { useComando } from './useComando';
import { Faltan } from '@/components/ui/campo';

// Notas de crédito (reducen el saldo de un cargo) y notas de cargo (cargo sin orden). Documentos INTERNOS: no son
// CFDI ni tienen efecto fiscal (sin facturación fiscal en este sistema). Permiso: finanzas.facturar.
// AUD-15 (David, 2026-10-06): las notas de crédito llevan el prefijo propio NCR- (073), distinto del NC- de Calidad, y se
// aceptan los huecos de los folios internos; la ayuda de la lista lo explica.

// Nota de crédito sobre un cargo. `cargo` preseleccionado (desde Cuentas por cobrar) o selección libre (open).
export function NotaCreditoDialog({ cargo = null, open = Boolean(cargo), onClose }) {
  const [customerId, setCustomerId] = useState('');
  const [chargeId, setChargeId] = useState('');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [conflicto, setConflicto] = useState(false);
  const { run, busy } = useComando();
  useEffect(() => {
    if (!open) return;
    setCustomerId(cargo?.customer_id || ''); setChargeId(cargo?.id || ''); setAmount(''); setReason(''); setConflicto(false);
  }, [open, cargo]);
  const clientes = useApiQuery(open && !cargo ? '/finanzas/cuentas' : null);
  const cuenta = useApiQuery(open && customerId ? `/finanzas/cuentas/${customerId}` : null, { keepPrevious: false });
  const sel = cuenta.data?.cargos_abiertos.find((x) => x.id === chargeId) || null;
  const excede = sel && esMonto(amount) && aCentavos(amount) > aCentavos(sel.balance);
  const valido = sel && esMonto(amount) && !excede && reason.trim().length > 0;

  const enviar = async () => {
    const res = await run('/finanzas/notas-credito', { charge_id: chargeId, amount: amount.trim(), reason: reason.trim(), expected_account_revision: cuenta.data.revision }, {
      exito: (r) => `${r.folio} registrada sobre ${r.charge_folio} · saldo ${money(r.charge_balance)}`,
      onError: (e) => { if (e.code === 'SALDO_CAMBIO') { setConflicto(true); cuenta.reload(); } },
    });
    if (res.ok) onClose();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Nota de crédito</DialogTitle>
          <DialogDescription className="text-xs">Reduce el saldo de un cargo. Documento interno: no es una factura ni un CFDI. El motivo queda en la bitácora.</DialogDescription>
        </DialogHeader>
        <div className="grid min-w-0 grid-cols-1 gap-3">
          {!cargo && (
            <div className="grid gap-1.5">
              <Label className="text-xs">Cliente</Label>
              <Select value={customerId} onValueChange={(v) => { setCustomerId(v); setChargeId(''); }}>
                <SelectTrigger className="h-9 text-xs" aria-label="Cliente de la nota de crédito"><SelectValue placeholder="Selecciona el cliente" /></SelectTrigger>
                <SelectContent>{(clientes.data?.items || []).filter((x) => Number(x.saldo) > 0).map((x) => <SelectItem key={x.customer_id} value={x.customer_id}>{x.name} · saldo {money(x.saldo)}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          )}
          {customerId && (
            <div className="grid gap-1.5">
              <Label className="text-xs">Cargo</Label>
              <Select value={chargeId} onValueChange={setChargeId} disabled={Boolean(cargo)}>
                <SelectTrigger className="h-9 text-xs" aria-label="Cargo de la nota de crédito"><SelectValue placeholder={cuenta.loading ? 'Cargando cargos…' : 'Selecciona el cargo'} /></SelectTrigger>
                <SelectContent>{(cuenta.data?.cargos_abiertos || []).map((x) => <SelectItem key={x.id} value={x.id}>{x.folio}{x.order_folio ? ` · ${x.order_folio}` : ''} · saldo {money(x.balance)}</SelectItem>)}</SelectContent>
              </Select>
              {sel && <p className="text-[11px] text-muted-foreground">{sel.concept} · importe {money(sel.amount)} · saldo vigente <span className="font-mono text-foreground">{money(sel.balance)}</span></p>}
              {cargo && !cuenta.loading && !sel && <p className="text-[11px] text-amber-700">El cargo ya no tiene saldo vigente.</p>}
            </div>
          )}
          <div className="grid gap-1.5">
            <Label className="text-xs" htmlFor="nc-importe">Importe</Label>
            <Input id="nc-importe" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" inputMode="decimal" className="h-9 text-xs" />
            {amount && !esMonto(amount) && <p className="text-[11px] text-red-700">Importe positivo con hasta 2 decimales.</p>}
            {excede && <p className="text-[11px] text-red-700">Excede el saldo del cargo ({money(sel.balance)}).</p>}
          </div>
          <div className="grid gap-1.5">
            <Label className="text-xs" htmlFor="nc-motivo">Motivo</Label>
            <Textarea id="nc-motivo" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Motivo de la nota de crédito (obligatorio)" className="min-h-[60px] text-xs" maxLength={500} />
          </div>
          {conflicto && <p className="rounded-md border border-orange-200 bg-orange-50 px-3 py-2 text-[11px] text-orange-800">La cuenta cambió mientras capturabas; se recargaron los saldos. Revisa y confirma de nuevo.</p>}
          {/* H-51: con el botón apagado se dice qué falta. */}
          {!valido && <Faltan lista={[!customerId && 'el cliente', customerId && !sel && 'el cargo', !amount.trim() ? 'el importe' : (!esMonto(amount) || excede) && 'un importe válido', !reason.trim() && 'el motivo']} />}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button onClick={enviar} disabled={!valido || busy || !cuenta.data}>Registrar nota de crédito</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// Nota de cargo: cargo sin orden. Vence hoy + días de crédito del cliente (o la política del laboratorio).
export function NotaCargoDialog({ open, onClose }) {
  const [customerId, setCustomerId] = useState('');
  const [concept, setConcept] = useState('');
  const [amount, setAmount] = useState('');
  const { run, busy } = useComando();
  useEffect(() => { if (open) { setCustomerId(''); setConcept(''); setAmount(''); } }, [open]);
  const clientes = useApiQuery(open ? '/finanzas/cuentas?todas=1' : null);
  const cuenta = useApiQuery(open && customerId ? `/finanzas/cuentas/${customerId}` : null, { keepPrevious: false });
  const politica = clientes.data?.credit_policy;
  const valido = customerId && concept.trim() && esMonto(amount) && cuenta.data;
  const enviar = async () => {
    const res = await run('/finanzas/notas-cargo', { customer_id: customerId, concept: concept.trim(), amount: amount.trim(), expected_account_revision: cuenta.data.revision }, {
      exito: (r) => `${r.folio} registrada · vence ${r.due_date}`,
      onError: (e) => { if (e.code === 'SALDO_CAMBIO') cuenta.reload(); },
    });
    if (res.ok) onClose();
  };
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Nota de cargo</DialogTitle>
          <DialogDescription className="text-xs">Cargo interno sin orden (no es una factura ni un CFDI). No aplica anticipos automáticamente: se aplican desde Pagos.</DialogDescription>
        </DialogHeader>
        <div className="grid min-w-0 grid-cols-1 gap-3">
          <div className="grid gap-1.5">
            <Label className="text-xs">Cliente</Label>
            <Select value={customerId} onValueChange={setCustomerId}>
              <SelectTrigger className="h-9 text-xs" aria-label="Cliente de la nota de cargo"><SelectValue placeholder="Selecciona el cliente" /></SelectTrigger>
              <SelectContent>{(clientes.data?.items || []).map((x) => <SelectItem key={x.customer_id} value={x.customer_id}>{x.name}{x.code ? ` · ${x.code}` : ''}</SelectItem>)}</SelectContent>
            </Select>
            {cuenta.data && (
              <p className="text-[11px] text-muted-foreground">
                Vencimiento: hoy + {cuenta.data.credit_days ?? politica?.dias_credito_default ?? '—'} días
                {cuenta.data.credit_days == null ? ' (días de crédito por defecto de la política)' : ' (días de crédito del cliente)'} · saldo actual {money(cuenta.data.saldo)}
              </p>
            )}
          </div>
          <div className="grid gap-1.5">
            <Label className="text-xs" htmlFor="nca-concepto">Concepto</Label>
            <Input id="nca-concepto" value={concept} onChange={(e) => setConcept(e.target.value)} maxLength={300} placeholder="Concepto del cargo" className="h-9 text-xs" />
          </div>
          <div className="grid gap-1.5">
            <Label className="text-xs" htmlFor="nca-importe">Importe</Label>
            <Input id="nca-importe" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" inputMode="decimal" className="h-9 text-xs" />
            {amount && !esMonto(amount) && <p className="text-[11px] text-red-700">Importe positivo con hasta 2 decimales.</p>}
          </div>
          {/* H-51: con el botón apagado se dice qué falta. */}
          {!valido && <Faltan lista={[!customerId && 'el cliente', !concept.trim() && 'el concepto', !amount.trim() ? 'el importe' : !esMonto(amount) && 'un importe válido']} />}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button onClick={enviar} disabled={!valido || busy}>Registrar nota de cargo</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const Notas = ({ puede }) => {
  const [tipo, setTipo] = useState('todas');
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [dialogo, setDialogo] = useState(null);
  useEffect(() => { const t = setTimeout(() => setQ(search.trim()), 300); return () => clearTimeout(t); }, [search]);
  const notas = useApiQuery(`/finanzas/notas?tipo=${tipo}${q ? `&q=${encodeURIComponent(q)}` : ''}`);
  useAlCambiarFinanzas(notas.reload);
  const items = useMemo(() => notas.data?.items || [], [notas.data]);
  const hasFilters = tipo !== 'todas' || search.trim() !== '';

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <div className="relative min-w-[180px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar folio, cliente, cargo o motivo…" className="h-8 pl-8 text-xs" aria-label="Buscar notas" />
        </div>
        <span className="text-[11px] text-muted-foreground">Tipo:</span>
        <Select value={tipo} onValueChange={setTipo}>
          <SelectTrigger className="h-8 w-[190px] text-xs" aria-label="Tipo de nota"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="todas">Todas las notas</SelectItem>
            <SelectItem value="credito">Notas de crédito</SelectItem>
            <SelectItem value="cargo">Notas de cargo</SelectItem>
          </SelectContent>
        </Select>
        {hasFilters && <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground" onClick={() => { setTipo('todas'); setSearch(''); }}><RotateCcw className="h-3 w-3" /> Quitar filtros</Button>}
        {puede?.notas && (
          <>
            <Button size="sm" variant="outline" className="h-8 gap-1.5 bg-card" onClick={() => setDialogo('credito')}><FileMinus2 className="h-3.5 w-3.5" /> Nueva nota de crédito</Button>
            <Button size="sm" className="h-8 gap-1.5" onClick={() => setDialogo('cargo')}><FilePlus2 className="h-3.5 w-3.5" /> Nueva nota de cargo</Button>
          </>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2 border-b bg-muted/20 px-4 py-2 sm:px-5">
        <Lock className="h-3.5 w-3.5 text-muted-foreground" />
        <p className="text-[11px] text-muted-foreground">Documentos internos del laboratorio, inmutables (una corrección es otra nota). Sin efecto fiscal: el sistema no emite CFDI ni timbra. Las notas de crédito llevan el folio NCR- (las anteriores conservan su NC-) y las de cargo NCA-; como los cargos (CAR-) y los pagos (PAG-), sus folios pueden saltarse números cuando una operación se rechaza o se reintenta: son internos, no fiscales.</p>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <ApiEstado query={notas} loadingLabel="Cargando notas…">
          {(data) => (items.length === 0 ? (
            <EmptyState icon={FileText} title={hasFilters ? 'Ninguna nota coincide con los filtros' : 'Sin notas registradas'} description="Las notas de crédito y de cargo registradas aparecerán aquí." />
          ) : (
            <Table>
              <TableHeader className="sticky top-0 bg-card">
                <TableRow>
                  <TableHead className="text-xs">Folio</TableHead>
                  <TableHead className="text-xs">Fecha</TableHead>
                  <TableHead className="text-xs">Tipo</TableHead>
                  <TableHead className="text-xs">Cliente</TableHead>
                  <TableHead className="text-xs">Cargo</TableHead>
                  <TableHead className="text-xs">Concepto / motivo</TableHead>
                  <TableHead className="text-right text-xs">Importe</TableHead>
                  <TableHead className="text-xs">Saldo · estado</TableHead>
                  <TableHead className="text-xs">Registró</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((n) => (
                  <TableRow key={n.id} data-testid={`fin-nota-${n.folio}`}>
                    <TableCell className="whitespace-nowrap font-mono text-[11px]">{n.folio}</TableCell>
                    <TableCell className="whitespace-nowrap text-[11px]">{n.fecha}</TableCell>
                    <TableCell className="whitespace-nowrap">{n.tipo === 'credito' ? <Badge tone="violet">− Nota de crédito</Badge> : <Badge tone="blue">+ Nota de cargo</Badge>}</TableCell>
                    <TableCell className="text-[12px] font-medium">{n.customer_name}</TableCell>
                    <TableCell className="whitespace-nowrap font-mono text-[11px] text-muted-foreground">{n.cargo_folio || '—'}</TableCell>
                    <TableCell className="max-w-[280px] truncate text-[11px]" title={n.concepto}>{n.concepto}</TableCell>
                    <TableCell className="whitespace-nowrap text-right font-mono text-[12px] tabular-nums">{money(n.amount)}</TableCell>
                    <TableCell className="whitespace-nowrap text-[11px]">{n.tipo === 'cargo' ? <span className="inline-flex items-center gap-1.5"><span className="font-mono">{money(n.balance)}</span><EstadoCargoBadge estado={n.estado} /></span> : '—'}</TableCell>
                    <TableCell className="text-[11px] text-muted-foreground">{n.created_by}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ))}
        </ApiEstado>
      </div>
      <div className="shrink-0 border-t bg-card px-4 py-2 sm:px-5">
        <p className="text-[11px] text-muted-foreground">Mostrando {items.length} nota(s){notas.data?.truncated ? ' (las 500 más recientes)' : ''}</p>
      </div>
      <NotaCreditoDialog open={dialogo === 'credito'} onClose={() => setDialogo(null)} />
      <NotaCargoDialog open={dialogo === 'cargo'} onClose={() => setDialogo(null)} />
    </div>
  );
};

export default Notas;
