import { useEffect, useMemo, useState } from 'react';
import { Search, RotateCcw, Gauge, PackageOpen, Cog, AlertTriangle, Plus, Loader2, Link2, Lock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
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
import {
  Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle,
} from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import { fmtQty, fmtMoney, fmtDateTime, isQty } from './meta';
import { SkuPhoto, toneBadge } from './shared';
import { QueryState, Vacio, CampoSelect, CampoTexto, CampoNota, MotivoDialog } from './ui';
import { useDebounced, useInvCommand, useInvQuery, usePermisos } from './useInventario';
import PosicionSelect from './PosicionSelect';
import CorregirConsumo from './CorregirConsumo';

const ESTADO_UNIDAD = {
  abierta: { label: 'Abierta', tone: 'blue' },
  cerrada: { label: 'Cerrada', tone: 'emerald' },
};

// Abrir: mueve UNA unidad física del lote al almacén de producción (transferencia ligada) y registra su rendimiento
// configurado en el catálogo. Atribuir: consumo de la fracción usada por una UP (piezas ÷ rendimiento, o fracción).
// Cerrar: el remanente se registra como merma con motivo. Nunca se suman unidades distintas.
function AbrirSheet({ open, onOpenChange }) {
  const catalogos = useInvQuery(open ? '/inventario/catalogos' : null);
  const cat = catalogos.data;
  const [sku, setSku] = useState('');
  const [pos, setPos] = useState('');
  const [destino, setDestino] = useState('');
  const [maquina, setMaquina] = useState('');
  const [nota, setNota] = useState('');
  const { run, busy } = useInvCommand();
  const articulos = useMemo(() => (cat?.articulos ?? []).filter((a) => a.active && a.yield_per_unit), [cat]);
  const almacenes = useMemo(() => (cat?.almacenes ?? []).filter((w) => w.active), [cat]);
  useEffect(() => {
    if (!open) return;
    setSku(''); setPos(''); setMaquina(''); setNota('');
  }, [open]);
  useEffect(() => {
    if (cat && !destino) setDestino(almacenes.find((w) => w.kind === 'produccion')?.id ?? cat.default_warehouse_id);
  }, [cat, destino, almacenes]);
  const articulo = articulos.find((a) => a.id === sku);
  const [lotId, whId] = pos ? pos.split('|') : [null, null];
  const enviar = async () => {
    const r = await run('/inventario/unidades-abiertas', { lot_id: lotId, from_warehouse_id: whId, to_warehouse_id: destino, machine: maquina.trim() || null, note: nota.trim() || null },
      { success: (x) => `${x.folio} abierta (rinde ${fmtQty(x.capacity)})${x.transfer_folio ? ` · ${x.transfer_folio}` : ''}` });
    if (r) onOpenChange(false);
  };
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle className="text-base">Abrir unidad física</SheetTitle>
          <SheetDescription className="text-xs">Solo artículos con rendimiento por unidad configurado en el catálogo. Si el almacén de origen es distinto del de uso, se registra la transferencia de 1 unidad.</SheetDescription>
        </SheetHeader>
        <div className="grid gap-3 px-4 py-4">
          <CampoSelect label="Artículo con rendimiento" value={sku} onChange={(v) => { setSku(v); setPos(''); }} testId="inv-ua-sku"
            placeholder={articulos.length ? 'Selecciona…' : 'Ningún artículo tiene rendimiento configurado'}
            options={articulos.map((a) => ({ value: a.id, label: `${a.code} · ${a.name} · 1 ${a.unit} → ${fmtQty(a.yield_per_unit)} ${a.yield_label ?? ''}` }))} />
          <PosicionSelect skuId={sku} value={pos} onChange={(v) => setPos(v)} soloElegibles fefo label="Lote y almacén de origen" testId="inv-ua-posicion" />
          <CampoSelect label="Almacén de uso (donde queda abierta)" value={destino} onChange={setDestino} options={almacenes.map((w) => ({ value: w.id, label: w.name }))} />
          <CampoTexto label="Máquina / estrategia (opcional)" value={maquina} onChange={setMaquina} placeholder="Fresadora, horno…" />
          <CampoNota value={nota} onChange={setNota} placeholder="Observaciones…" />
          {articulo && <p className="text-[10px] text-muted-foreground">Rendimiento configurado: 1 {articulo.unit} = {fmtQty(articulo.yield_per_unit)} {articulo.yield_label ?? 'piezas'}.</p>}
        </div>
        <SheetFooter className="px-4 pb-6">
          <Button className="gap-1.5" disabled={!lotId || !destino || busy} onClick={enviar} data-testid="inv-ua-abrir-confirmar">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <PackageOpen className="h-4 w-4" />} Abrir unidad
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

function AtribuirSheet({ unidad, onOpenChange }) {
  const open = !!unidad;
  const catalogos = useInvQuery(open ? '/inventario/catalogos' : null);
  const ups = useInvQuery(open ? '/inventario/consumo-up?estado=activas' : null);
  const cat = catalogos.data;
  const [unitId, setUnitId] = useState('');
  const [modo, setModo] = useState('piezas');
  const [valor, setValor] = useState('');
  const [station, setStation] = useState('');
  const [staff, setStaff] = useState('');
  const [nota, setNota] = useState('');
  const { run, busy } = useInvCommand();
  useEffect(() => {
    if (!open) return;
    setUnitId(''); setModo('piezas'); setValor(''); setStation(''); setStaff(''); setNota('');
  }, [open, unidad?.id]);
  const enviar = async () => {
    const body = { unit_id: unitId, station_id: station || null, staff_id: staff || null, note: nota.trim() || null };
    body[modo === 'piezas' ? 'pieces' : 'quantity'] = valor.trim();
    const r = await run(`/inventario/unidades-abiertas/${unidad.id}/atribucion`, body,
      { success: (x) => `${x.lines.map((l) => l.folio).join(', ')} · ${unidad.folio} atribuida a ${x.unit_code}; restante ${fmtQty(x.remaining)}` });
    if (r) onOpenChange(false);
  };
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle className="text-base">Atribuir uso de {unidad?.folio}</SheetTitle>
          <SheetDescription className="text-xs">
            {unidad ? `${unidad.sku_name} · lote ${unidad.lot_code} · restante ${fmtQty(unidad.remaining, unidad.unit)} · rinde ${fmtQty(unidad.capacity)} ${unidad.yield_label ?? ''}` : ''}. Se registra como consumo del trabajo (primero cubre su reserva).
          </SheetDescription>
        </SheetHeader>
        <div className="grid gap-3 px-4 py-4">
          <CampoSelect label="Trabajo" value={unitId} onChange={setUnitId} testId="inv-ua-up"
            options={(ups.data?.items ?? []).map((u) => ({ value: u.id, label: `${u.code} · ${u.folio} · ${u.work_name}` }))} />
          <div className="grid grid-cols-2 gap-2">
            <Button type="button" size="sm" variant={modo === 'piezas' ? 'default' : 'outline'} onClick={() => setModo('piezas')}>Por piezas</Button>
            <Button type="button" size="sm" variant={modo === 'fraccion' ? 'default' : 'outline'} onClick={() => setModo('fraccion')}>Por fracción</Button>
          </div>
          <CampoTexto label={modo === 'piezas' ? `Piezas obtenidas (${unidad?.yield_label ?? 'piezas'})` : `Fracción de la unidad (${unidad?.unit ?? ''})`} value={valor} onChange={setValor}
            placeholder={modo === 'piezas' ? '1' : '0.25'} data-testid="inv-ua-valor"
            hint={modo === 'piezas' ? 'El servidor calcula la fracción = piezas ÷ rendimiento (4 decimales).' : 'Fracción directa de la unidad física.'} />
          <div className="grid grid-cols-2 gap-3">
            <CampoSelect label="Estación" value={station} onChange={setStation} ninguno="Estación actual del trabajo" options={(cat?.estaciones ?? []).map((s) => ({ value: s.id, label: s.label }))} />
            <CampoSelect label="Responsable" value={staff} onChange={setStaff} ninguno="Sin responsable" options={(cat?.personal ?? []).map((p) => ({ value: p.id, label: p.name }))} />
          </div>
          <CampoNota value={nota} onChange={setNota} placeholder="Observaciones…" />
        </div>
        <SheetFooter className="px-4 pb-6">
          <Button className="gap-1.5" disabled={!unitId || !isQty(valor) || busy} onClick={enviar} data-testid="inv-ua-atribuir-confirmar">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Link2 className="h-4 w-4" />} Atribuir
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

// Remanente cero (texto decimal de numeric, p. ej. '0.0000'): cerrar no registra merma.
const sinRemanente = (u) => /^0+(\.0+)?$/.test(String(u?.remaining ?? ''));
const BASE_REMANENTE = { estimacion: 'estimación', medicion: 'medición' };

// D8 (David, 2026-10-04): remanente reutilizable de la unidad abierta. Es una estimación (o medición) de las piezas que aún
// salen del remanente; no es existencia: la unidad sigue abierta y al cerrarla solo lo no usado pasa a merma.
function RemanenteSheet({ unidad, onOpenChange }) {
  const { run, busy } = useInvCommand();
  const [piezas, setPiezas] = useState('');
  const [base, setBase] = useState('estimacion');
  const [nota, setNota] = useState('');
  useEffect(() => { if (unidad) { setPiezas(unidad.reusable_pieces ? unidad.reusable_pieces.replace(/\.?0+$/, '') : ''); setBase(unidad.reusable_basis ?? 'estimacion'); setNota(''); } }, [unidad]);
  const enviar = async () => {
    const r = await run(`/inventario/unidades-abiertas/${unidad.id}/remanente`, { expected_revision: unidad.revision, pieces: piezas.trim(), basis: base, note: nota.trim() || null },
      { success: (x) => `${x.folio}: remanente reutilizable de ${fmtQty(x.reusable_pieces)} piezas registrado` });
    if (r) onOpenChange(false);
  };
  return (
    <Sheet open={!!unidad} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle className="text-base">Remanente reutilizable {unidad?.folio ?? ''}</SheetTitle>
          <SheetDescription className="text-xs">
            Cuántas piezas estima (o midió) que aún salen del remanente de esta unidad. Queda rotulado como estimación y no es existencia: la unidad sigue abierta,
            se puede seguir atribuyendo y al cerrarla solo lo no usado pasa a merma.
          </SheetDescription>
        </SheetHeader>
        <div className="grid gap-3 px-4 py-4">
          <CampoTexto label="Piezas posibles" value={piezas} onChange={setPiezas} placeholder="0" data-testid="inv-ua-remanente-piezas" />
          <CampoSelect label="Base" value={base} onChange={setBase} options={[{ value: 'estimacion', label: 'Estimación del técnico' }, { value: 'medicion', label: 'Medición' }]} />
          <CampoNota value={nota} onChange={setNota} placeholder="Cómo se estimó…" />
        </div>
        <SheetFooter className="px-4 pb-4">
          <Button size="sm" disabled={busy || !isQty(piezas.trim())} onClick={enviar} data-testid="inv-ua-remanente-enviar">{busy && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}Registrar</Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

const UnidadesRendimiento = ({ onSelectLot }) => {
  const permisos = usePermisos();
  const [search, setSearch] = useState('');
  const [estado, setEstado] = useState('abiertas');
  const [abrir, setAbrir] = useState(false);
  const [atribuir, setAtribuir] = useState(null);
  const [cerrar, setCerrar] = useState(null);
  const [remanente, setRemanente] = useState(null);
  const [corregir, setCorregir] = useState(null); // atribución (consumo) a corregir completa (D15)
  const [motivo, setMotivo] = useState('remanente');
  const q = useDebounced(search.trim());
  const params = new URLSearchParams({ estado });
  if (q) params.set('q', q);
  const query = useInvQuery(`/inventario/unidades-abiertas?${params}`);
  const catalogos = useInvQuery(cerrar ? '/inventario/catalogos' : null);
  const { run, busy } = useInvCommand();
  const hasFilters = search.trim() !== '' || estado !== 'abiertas';
  const clear = () => { setSearch(''); setEstado('abiertas'); };

  const confirmarCierre = async (note) => {
    const r = await run(`/inventario/unidades-abiertas/${cerrar.id}/cierre`, { expected_revision: cerrar.revision, reason_code: motivo, note },
      { success: (x) => `${x.folio} cerrada${x.loss_folio ? ` · remanente ${fmtQty(x.waste)} como ${x.loss_folio}` : ''}` });
    if (r) setCerrar(null);
    return !!r;
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <div className="relative min-w-[180px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar artículo, lote o máquina…" className="h-8 pl-8 text-xs" />
        </div>
        <Select value={estado} onValueChange={setEstado}>
          <SelectTrigger aria-label="Filtrar por estado" className="h-8 w-[150px] text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="abiertas">Abiertas</SelectItem>
            <SelectItem value="cerradas">Cerradas</SelectItem>
            <SelectItem value="todas">Todas</SelectItem>
          </SelectContent>
        </Select>
        {hasFilters && (
          <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground" onClick={clear}><RotateCcw className="h-3 w-3" /> Quitar filtros</Button>
        )}
        <Button size="sm" className="h-8 gap-1.5" disabled={!permisos.consumir} onClick={() => setAbrir(true)} data-testid="inv-ua-abrir">
          {permisos.consumir ? <Plus className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />} Abrir unidad
        </Button>
      </div>

      <div className="flex shrink-0 items-start gap-2 border-b bg-muted/20 px-4 py-2 sm:px-5">
        <Gauge className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        <p className="text-[11px] text-muted-foreground">
          Unidades <b>físicas</b> abiertas que se consumen por fracción (p. ej. un disco). Cada atribución es un consumo del trabajo con su lote; al cerrar, el remanente se registra como merma. <b>No se suman dimensiones incompatibles</b>: cada unidad se reporta en su propia unidad física. El rendimiento es una <b>estimación</b> del catálogo y lo atribuido se calcula por piezas: ninguno es una medición física. El remanente contable (1 − atribuido) no indica cuánto del disco es realmente aprovechable; eso solo lo establece una revisión física.
        </p>
      </div>

      <div className="min-h-0 flex-1 overflow-auto">
        <QueryState query={query}>
          {(d) => (d.items.length === 0 ? (
            <Vacio icon={Gauge} title={hasFilters ? 'Ninguna unidad coincide con los filtros' : 'Sin unidades abiertas'}
              description="Abre una unidad física (disco, bloque) para atribuir su rendimiento a los trabajos."
              action={hasFilters ? <Button variant="outline" size="sm" className="mt-4 gap-1.5 bg-card" onClick={clear}><RotateCcw className="h-3.5 w-3.5" /> Quitar filtros</Button> : null} />
          ) : (
            <Table>
              <TableHeader className="sticky top-0 bg-card">
                <TableRow>
                  <TableHead className="text-xs">Unidad abierta</TableHead>
                  <TableHead className="text-xs">Lote / Almacén</TableHead>
                  <TableHead className="text-xs">Máquina</TableHead>
                  <TableHead className="text-xs">Atribuciones (trabajos)</TableHead>
                  <TableHead className="text-right text-xs">Rendimiento estimado</TableHead>
                  <TableHead className="text-right text-xs">Piezas</TableHead>
                  <TableHead className="text-right text-xs">Atribuido (estimado)</TableHead>
                  <TableHead className="text-right text-xs" title="1 − lo atribuido: cifra calculada, no medida">Remanente contable</TableHead>
                  <TableHead className="text-right text-xs" title="Remanente reutilizable: piezas que aún salen, estimadas o medidas (no es existencia)">Remanente reutilizable</TableHead>
                  <TableHead className="text-right text-xs">Merma</TableHead>
                  {d.costs.method && <TableHead className="text-right text-xs">Costo atribuido</TableHead>}
                  <TableHead className="text-xs">Estado</TableHead>
                  {permisos.consumir && <TableHead className="w-28" />}
                </TableRow>
              </TableHeader>
              <TableBody>
                {d.items.map((r) => {
                  const meta = ESTADO_UNIDAD[r.status] || ESTADO_UNIDAD.abierta;
                  return (
                    <TableRow key={r.id} data-testid="inv-ua-fila" className="align-top">
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <SkuPhoto photo={r.photo_key} name={r.sku_name} size="sm" />
                          <div className="min-w-0">
                            <div className="font-mono text-[11px] text-muted-foreground">{r.folio} · {r.sku_code}</div>
                            <div className="truncate text-[12px] font-medium text-foreground">{r.sku_name}</div>
                            <div className="text-[10px] text-muted-foreground">{fmtDateTime(r.opened_at)} · {r.opened_by}</div>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell>
                        <button className="font-mono text-[11px] text-primary hover:underline" onClick={() => onSelectLot && onSelectLot(r.lot_id)}>{r.lot_code}</button>
                        <div className="text-[10px] text-muted-foreground">{r.warehouse_name}</div>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1 text-[11px] text-foreground/80"><Cog className="h-3 w-3 text-muted-foreground" /> {r.machine ?? '—'}</div>
                        {r.note && <div className="max-w-[180px] truncate text-[10px] text-muted-foreground" title={r.note}>{r.note}</div>}
                      </TableCell>
                      <TableCell>
                        {(r.attributions ?? []).length === 0 ? <span className="text-[11px] text-muted-foreground">—</span> : (
                          <ul className="space-y-0.5">
                            {r.attributions.map((a) => (
                              <li key={a.folio} className="flex items-center gap-1 font-mono text-[10px] text-foreground/80" data-testid="inv-ua-atribucion">
                                <span className={cn(Number(a.corrected) > 0 && 'text-muted-foreground line-through')}>
                                  {a.unit_code ?? '—'} · {a.order_folio} · {fmtQty(a.quantity)}{a.pieces ? ` (${fmtQty(a.pieces)} pza)` : ''}
                                </span>
                                {Number(a.corrected) > 0 && <span className="text-amber-700">corregida</span>}
                                {permisos.ajustar && r.status === 'abierta' && !(Number(a.corrected) > 0) && (
                                  <Button size="sm" variant="ghost" className="h-5 px-1.5 text-[10px]" data-testid="inv-ua-corregir" onClick={() => setCorregir(a.id)}>Corregir</Button>
                                )}
                              </li>
                            ))}
                          </ul>
                        )}
                      </TableCell>
                      <TableCell className="text-right font-mono text-[11px] tabular-nums text-foreground/80">1 {r.unit} → {fmtQty(r.capacity)} {r.yield_label ?? ''}</TableCell>
                      <TableCell className="text-right font-mono text-[12px] tabular-nums text-foreground">{fmtQty(r.pieces)}</TableCell>
                      <TableCell className="text-right font-mono text-[12px] tabular-nums text-orange-700">{fmtQty(r.used, r.unit)}</TableCell>
                      <TableCell className="text-right font-mono text-[12px] tabular-nums text-emerald-700">{fmtQty(r.remaining, r.unit)}</TableCell>
                      <TableCell className="text-right text-[11px] text-muted-foreground" data-testid="inv-ua-aprovechable">
                        {r.reusable_pieces !== null && r.reusable_pieces !== undefined
                          ? <span className="text-foreground">{fmtQty(r.reusable_pieces)} pza <span className="text-muted-foreground">({BASE_REMANENTE[r.reusable_basis] ?? r.reusable_basis})</span></span>
                          : 'sin estimar'}
                      </TableCell>
                      <TableCell className="text-right font-mono text-[12px] tabular-nums">
                        {Number(r.waste) > 0 ? <span className="text-red-700">{fmtQty(r.waste, r.unit)}</span> : <span className="text-muted-foreground">—</span>}
                      </TableCell>
                      {d.costs.method && (
                        <TableCell className="text-right font-mono text-[12px] tabular-nums text-foreground">
                          {fmtMoney(r.used_value ?? '0')}
                          {r.waste_value && <div className="text-[10px] text-red-700">merma {fmtMoney(r.waste_value)}</div>}
                        </TableCell>
                      )}
                      <TableCell><span className={cn('rounded-full border px-1.5 py-0.5 text-[10px] font-medium', toneBadge(meta.tone))}>{meta.label}</span></TableCell>
                      {permisos.consumir && (
                        <TableCell>
                          {r.status === 'abierta' && (
                            <div className="flex flex-col gap-1">
                              <Button size="sm" variant="outline" className="h-6 px-2 text-[10px]" onClick={() => setAtribuir(r)} data-testid="inv-ua-atribuir">Atribuir</Button>
                              <Button size="sm" variant="ghost" className="h-6 px-2 text-[10px]" onClick={() => setRemanente(r)} data-testid="inv-ua-remanente">Remanente</Button>
                              {/* Con remanente, cerrar registra una merma: exige inventario.ajustar (el servidor lo repite). Sin
                                  remanente basta poder consumir. */}
                              {permisos.ajustar || sinRemanente(r) ? (
                                <Button size="sm" variant="ghost" className="h-6 px-2 text-[10px]" onClick={() => { setMotivo('remanente'); setCerrar(r); }} data-testid="inv-ua-cerrar">Cerrar</Button>
                              ) : (
                                <span className="text-[10px] leading-tight text-muted-foreground" data-testid="inv-ua-cerrar-requiere">Cerrar con merma: requiere ajustar inventario</span>
                              )}
                            </div>
                          )}
                        </TableCell>
                      )}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          ))}
        </QueryState>
      </div>

      <div className="flex shrink-0 items-start gap-2 border-t bg-amber-50 px-4 py-2 sm:px-5">
        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
        <p className="text-[11px] text-amber-700">
          El costo atribuido es la fracción consumida por los trabajos (no la unidad completa), valorada con el método de costeo configurado. El rendimiento no sustituye al cálculo de destajo.
        </p>
      </div>

      <AbrirSheet open={abrir} onOpenChange={setAbrir} />
      <AtribuirSheet unidad={atribuir} onOpenChange={(o) => !o && setAtribuir(null)} />
      {corregir && <CorregirConsumo consumptionId={corregir} onClose={() => setCorregir(null)} />}
      <RemanenteSheet unidad={remanente} onOpenChange={(o) => !o && setRemanente(null)} />
      <MotivoDialog open={!!cerrar} onOpenChange={(o) => !o && setCerrar(null)} busy={busy} disabled={!motivo} title={`Cerrar ${cerrar?.folio ?? ''}`} label="Nota de cierre"
        confirmLabel="Cerrar unidad" description={!cerrar ? '' : sinRemanente(cerrar) ? 'Sin remanente: la unidad se cierra sin registrar merma.'
          : `Remanente contable ${fmtQty(cerrar.remaining, cerrar.unit)} (calculado por piezas, no medido). Cerrar declara que la unidad ya no es aprovechable: el remanente contable se registra como merma del lote ${cerrar.lot_code} en ${cerrar.warehouse_code}. Si aún sirve, no la cierre.`}
        onConfirm={confirmarCierre}>
        <CampoSelect label="Motivo del remanente (catálogo de merma)" value={motivo} onChange={setMotivo}
          options={(catalogos.data?.motivos_merma ?? []).filter((m) => m.active).map((m) => ({ value: m.code, label: m.label }))} />
      </MotivoDialog>
    </div>
  );
};

export default UnidadesRendimiento;
