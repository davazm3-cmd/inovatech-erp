import { useEffect, useMemo, useState } from 'react';
import { Search, RotateCcw, Plus, ClipboardList, Lock, Paperclip, CheckCircle2, Loader2, Send, Save, XCircle, ThumbsUp, ThumbsDown, EyeOff } from 'lucide-react';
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
import { COUNT_STATUS, COUNT_SCOPES, fmtQty, fmtSigned, fmtDateTime, isQty } from './meta';
import { toneBadge } from './shared';
import { QueryState, Vacio, CampoSelect, CampoNota, MotivoDialog, AvisoTotalParcial } from './ui';
import { useDebounced, useInvCommand, useInvQuery, usePermisos } from './useInventario';
import Evidencias from './Evidencias';

function NuevoConteo({ open, onOpenChange, onCreado, ciego }) {
  const catalogos = useInvQuery(open ? '/inventario/catalogos' : null);
  const cat = catalogos.data;
  const [warehouse, setWarehouse] = useState('');
  const [scope, setScope] = useState('almacen');
  const [sku, setSku] = useState('');
  const [pos, setPos] = useState('');
  const [nota, setNota] = useState('');
  const lotes = useInvQuery(open && scope === 'lote' && sku && warehouse ? `/inventario/existencias?sku_id=${sku}&warehouse_id=${warehouse}&limit=200` : null);
  const { run, busy } = useInvCommand();
  useEffect(() => { if (open) { setScope('almacen'); setSku(''); setPos(''); setNota(''); } }, [open]);
  useEffect(() => { if (cat && !warehouse) setWarehouse(cat.default_warehouse_id ?? ''); }, [cat, warehouse]);
  const valido = warehouse && (scope === 'almacen' || (scope === 'articulo' && sku) || (scope === 'lote' && pos));
  const enviar = async () => {
    const body = { warehouse_id: warehouse, scope, notes: nota.trim() || null };
    if (scope === 'articulo') body.sku_id = sku;
    if (scope === 'lote') body.lot_id = pos;
    const r = await run('/inventario/conteos', body, { success: (x) => `${x.folio} iniciado` });
    if (r) { onOpenChange(false); onCreado(r.count_id); }
  };
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle className="text-base">Iniciar conteo cíclico</SheetTitle>
        </SheetHeader>
        <div className="grid gap-3 px-4 py-4">
          <CampoSelect label="Almacén" value={warehouse} onChange={(v) => { setWarehouse(v); setPos(''); }} testId="inv-conteo-almacen"
            options={(cat?.almacenes ?? []).filter((w) => w.active).map((w) => ({ value: w.id, label: w.name }))} />
          <CampoSelect label="Alcance" value={scope} onChange={setScope} testId="inv-conteo-alcance"
            options={['almacen', 'articulo', 'lote'].map((k) => ({ value: k, label: COUNT_SCOPES[k] }))} />
          {scope !== 'almacen' && (
            <CampoSelect label="Artículo" value={sku} onChange={(v) => { setSku(v); setPos(''); }} testId="inv-conteo-sku"
              options={(cat?.articulos ?? []).filter((a) => a.active).map((a) => ({ value: a.id, label: `${a.code} · ${a.name}` }))} />
          )}
          {scope === 'lote' && (
            <>
              {/* D-9: si la lista sale vacía porque quien abre el conteo cuenta ese artículo a ciegas, no se dice «sin existencias»
                  (sería falso); sale el aviso único de total parcial, sin decir cuál artículo. */}
              <CampoSelect label="Lote en el almacén" value={pos} onChange={setPos} disabled={!sku} testId="inv-conteo-lote"
                placeholder={lotes.data && !lotes.data.items.length ? (lotes.data.partial_total ? 'Sin lotes para mostrar' : 'Sin existencias en ese almacén') : 'Selecciona…'}
                options={(lotes.data?.items ?? []).map((p) => ({ value: p.lot.id, label: ciego ? p.lot.code : `${p.lot.code} · ${fmtQty(p.on_hand, p.sku.unit)}` }))} />
              <AvisoTotalParcial parcial={lotes.data?.partial_total && !lotes.data.items.length} />
            </>
          )}
          <CampoNota label="Notas" value={nota} onChange={setNota} placeholder="Motivo del conteo, zona…" />
        </div>
        <SheetFooter className="px-4 pb-6">
          <Button className="gap-1.5" disabled={!valido || busy} onClick={enviar} data-testid="inv-conteo-crear">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Iniciar conteo
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

function ConteoDetalle({ id, onOpenChange }) {
  const permisos = usePermisos();
  const query = useInvQuery(id ? `/inventario/conteos/${id}` : null);
  const [capturas, setCapturas] = useState({});
  const [dialogo, setDialogo] = useState(null); // 'cancelar' | 'aprobar' | 'rechazar'
  const { run, busy } = useInvCommand();
  const k = query.data;
  useEffect(() => { setCapturas({}); }, [id, k?.revision]);
  const editable = k && k.status === 'abierto' && permisos.ajustar;
  const cambios = useMemo(() => Object.entries(capturas).filter(([, v]) => v.qty !== undefined && v.qty !== ''), [capturas]);
  const invalidas = cambios.some(([, v]) => !isQty(v.qty, { positive: false }));
  const pendientes = k ? k.lines.filter((l) => l.counted_qty === null).length : 0;

  const guardar = async () => {
    const lines = cambios.map(([line, v]) => ({ line: Number(line), counted_qty: v.qty.trim(), note: v.note?.trim() || null }));
    await run(`/inventario/conteos/${k.id}/lineas`, { expected_revision: k.revision, lines }, { success: () => `${lines.length} línea(s) contada(s) en ${k.folio}` });
  };
  const enviar = () => run(`/inventario/conteos/${k.id}/envio`, { expected_revision: k.revision },
    { success: (x) => (x.status === 'en_revision' ? `${x.folio} enviado: ${x.differences} diferencia(s) por aprobar` : `${x.folio} aprobado${x.adjustments ? ` · ${x.adjustments} ajuste(s) aplicados` : ' · conciliado'}`) });
  const decidir = async (motivo) => {
    const path = dialogo === 'cancelar' ? `/inventario/conteos/${k.id}/cancelacion` : `/inventario/conteos/${k.id}/decision`;
    const body = dialogo === 'cancelar' ? { expected_revision: k.revision, reason: motivo } : { expected_revision: k.revision, decision: dialogo, note: motivo };
    const r = await run(path, body, { success: (x) => `${x.folio}: ${COUNT_STATUS[x.status]?.label ?? x.status}${x.adjustments ? ` · ${x.adjustments} ajuste(s)` : ''}` });
    if (r) setDialogo(null);
    return !!r;
  };

  return (
    <Sheet open={!!id} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-3xl">
        <QueryState query={query}>
          {() => (
            <>
              <SheetHeader>
                <SheetTitle className="flex flex-wrap items-center gap-2 text-base">
                  {k.folio}
                  <span className={cn('whitespace-nowrap rounded-full border px-1.5 py-0.5 text-xs font-medium', toneBadge(COUNT_STATUS[k.status]?.tone))}>{COUNT_STATUS[k.status]?.label}</span>
                  {k.blind && <span className="inline-flex items-center gap-1 text-xs text-muted-foreground"><EyeOff className="h-3 w-3" /> ciego</span>}
                </SheetTitle>
                <SheetDescription className="text-xs">
                  {COUNT_SCOPES[k.scope]} · {k.warehouse_name} · creado {fmtDateTime(k.created_at)} por {k.created_by}
                  {k.submitted_at ? ` · enviado por ${k.submitted_by}` : ''}{k.decided_at ? (k.decided_auto ? ' · conciliado automáticamente por el sistema' : ` · decidido por ${k.decided_by}`) : ''}
                </SheetDescription>
              </SheetHeader>
              <div className="grid gap-3 px-4 py-3">
                {k.decision_note && <p className="text-xs text-foreground/80">Resolución: {k.decision_note}</p>}
                {k.blind_hidden && <p className="text-xs text-amber-700">Conteo ciego: el saldo del sistema se muestra cuando el conteo se envía.</p>}
                <div className="overflow-x-auto rounded-lg border">
                  <table className="w-full text-xs">
                    <thead className="bg-muted/40 text-muted-foreground">
                      <tr>
                        <th className="px-2 py-1.5 text-left font-medium">#</th>
                        <th className="px-2 py-1.5 text-left font-medium">Material / Lote</th>
                        <th className="px-2 py-1.5 text-left font-medium">Ubicación</th>
                        <th className="px-2 py-1.5 text-right font-medium">Sistema</th>
                        <th className="px-2 py-1.5 text-right font-medium">Contado</th>
                        <th className="px-2 py-1.5 text-right font-medium">Diferencia</th>
                        <th className="px-2 py-1.5 text-left font-medium">Nota</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {k.lines.map((l) => {
                        const cap = capturas[l.line] ?? {};
                        return (
                          <tr key={l.line} data-testid="inv-conteo-linea">
                            <td className="px-2 py-1.5 font-mono text-muted-foreground">{l.line}</td>
                            <td className="px-2 py-1.5">
                              <div className="text-xs font-medium text-foreground">{l.sku_name}</div>
                              <div className="font-mono text-xs text-muted-foreground">{l.sku_code} · {l.lot_code}</div>
                            </td>
                            <td className="px-2 py-1.5 font-mono text-xs text-muted-foreground">{l.location_code ?? '—'}</td>
                            <td className="px-2 py-1.5 text-right font-mono tabular-nums">
                              {k.blind_hidden ? '—' : fmtQty(l.book_qty_at_count ?? l.expected_qty)}
                              {!k.blind_hidden && l.book_qty_at_count !== null && l.book_qty_at_count !== l.expected_qty && <div className="text-xs text-muted-foreground">al crear {fmtQty(l.expected_qty)}</div>}
                            </td>
                            <td className="px-2 py-1.5 text-right">
                              {editable ? (
                                <Input value={cap.qty ?? (l.counted_qty ? l.counted_qty.replace(/\.?0+$/, '') : '')} onChange={(e) => setCapturas((c) => ({ ...c, [l.line]: { ...c[l.line], qty: e.target.value } }))}
                                  className={cn('ml-auto h-7 w-24 text-right font-mono text-xs', cap.qty !== undefined && cap.qty !== '' && !isQty(cap.qty, { positive: false }) && 'border-red-400')} placeholder="0" inputMode="decimal" data-testid="inv-conteo-cantidad" />
                              ) : <span className="font-mono tabular-nums">{fmtQty(l.counted_qty)}</span>}
                              <div className="text-xs text-muted-foreground">{l.unit}{l.counted_by ? ` · ${l.counted_by}` : ''}</div>
                            </td>
                            <td className={cn('px-2 py-1.5 text-right font-mono tabular-nums', l.diff?.startsWith('-') ? 'text-orange-700' : l.diff && Number(l.diff) > 0 ? 'text-emerald-700' : 'text-muted-foreground')}>
                              {l.diff === null ? '—' : fmtSigned(l.diff)}
                              {l.adjustment_movement_id && <div className="text-xs text-muted-foreground">ajustado</div>}
                            </td>
                            <td className="px-2 py-1.5">
                              {editable ? (
                                <Input value={cap.note ?? l.note ?? ''} onChange={(e) => setCapturas((c) => ({ ...c, [l.line]: { qty: c[l.line]?.qty ?? (l.counted_qty ? l.counted_qty.replace(/\.?0+$/, '') : ''), ...c[l.line], note: e.target.value } }))}
                                  className="h-7 w-32 text-xs" placeholder="Opcional" />
                              ) : <span className="text-xs text-muted-foreground">{l.note ?? ''}</span>}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <Evidencias entidad="conteo" id={k.id} puedeSubir={permisos.ajustar && ['abierto', 'en_revision'].includes(k.status)} />
              </div>
              <SheetFooter className="flex-wrap gap-2 px-4 pb-6">
                {editable && (
                  <>
                    <Button variant="ghost" size="sm" className="gap-1.5 text-red-700" onClick={() => setDialogo('cancelar')}><XCircle className="h-3.5 w-3.5" /> Cancelar conteo</Button>
                    <Button variant="outline" size="sm" className="gap-1.5" disabled={!cambios.length || invalidas || busy} onClick={guardar} data-testid="inv-conteo-guardar">
                      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />} Guardar conteo ({cambios.length})
                    </Button>
                    <Button size="sm" className="gap-1.5" disabled={pendientes > 0 || cambios.length > 0 || busy} onClick={enviar} data-testid="inv-conteo-enviar"
                      title={pendientes ? `${pendientes} línea(s) sin conteo` : cambios.length ? 'Guarda primero lo capturado' : ''}>
                      <Send className="h-3.5 w-3.5" /> Enviar{pendientes ? ` (${pendientes} pendiente(s))` : ''}
                    </Button>
                  </>
                )}
                {k.status === 'en_revision' && permisos.ajustar && k.decide_otra_persona && (
                  <p className="text-xs text-muted-foreground" data-testid="inv-conteo-decide-otra-persona">Lo aprueba o rechaza otra persona: tú contaste o enviaste este conteo.</p>
                )}
                {k.status === 'en_revision' && permisos.ajustar && !k.decide_otra_persona && (
                  <>
                    <Button variant="outline" size="sm" className="gap-1.5 text-red-700" onClick={() => setDialogo('rechazar')} data-testid="inv-conteo-rechazar"><ThumbsDown className="h-3.5 w-3.5" /> Rechazar</Button>
                    <Button size="sm" className="gap-1.5" onClick={() => setDialogo('aprobar')} data-testid="inv-conteo-aprobar"><ThumbsUp className="h-3.5 w-3.5" /> Aprobar y ajustar</Button>
                  </>
                )}
              </SheetFooter>
              <MotivoDialog open={!!dialogo} onOpenChange={(o) => !o && setDialogo(null)} busy={busy} destructive={dialogo !== 'aprobar'}
                title={dialogo === 'cancelar' ? `Cancelar ${k.folio}` : dialogo === 'aprobar' ? `Aprobar ${k.folio}` : `Rechazar ${k.folio}`}
                label={dialogo === 'cancelar' ? 'Motivo' : 'Nota de la decisión'}
                confirmLabel={dialogo === 'cancelar' ? 'Cancelar conteo' : dialogo === 'aprobar' ? 'Aprobar y aplicar ajustes' : 'Rechazar'}
                description={dialogo === 'aprobar' ? 'Se registra un movimiento «ajuste» por cada línea con diferencia.' : dialogo === 'rechazar' ? 'No se aplica ningún ajuste; el conteo queda rechazado.' : 'El conteo se descarta sin ajustes.'}
                onConfirm={decidir} />
            </>
          )}
        </QueryState>
      </SheetContent>
    </Sheet>
  );
}

const Conteos = () => {
  const permisos = usePermisos();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [scope, setScope] = useState('all');
  const [nuevo, setNuevo] = useState(false);
  const [abierto, setAbierto] = useState(null);
  const q = useDebounced(search.trim());
  const params = new URLSearchParams();
  if (q) params.set('q', q);
  if (status !== 'all') params.set('estado', status);
  if (scope !== 'all') params.set('scope', scope);
  const query = useInvQuery(`/inventario/conteos?${params}`);
  const hasFilters = search.trim() !== '' || status !== 'all' || scope !== 'all';
  const clear = () => { setSearch(''); setStatus('all'); setScope('all'); };
  const d = query.data;
  const puedeCrear = permisos.ajustar && d?.configured;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <div className="relative min-w-[180px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar conteo, artículo, lote o almacén…" className="h-8 pl-8 text-xs" />
        </div>
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger aria-label="Filtrar por estado" className="h-8 w-[170px] text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos los estados</SelectItem>
            {Object.entries(COUNT_STATUS).map(([k, v]) => <SelectItem key={k} value={k}>{v.label}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={scope} onValueChange={setScope}>
          <SelectTrigger aria-label="Filtrar por alcance" className="h-8 w-[150px] text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos los alcances</SelectItem>
            {Object.entries(COUNT_SCOPES).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}
          </SelectContent>
        </Select>
        {hasFilters && (
          <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground" onClick={clear}><RotateCcw className="h-3 w-3" /> Quitar filtros</Button>
        )}
        <Button size="sm" className="h-8 gap-1.5" disabled={!puedeCrear} onClick={() => setNuevo(true)} data-testid="inv-conteo-nuevo">
          {puedeCrear ? <Plus className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />} Iniciar conteo
        </Button>
      </div>

      {d && !d.configured && (
        <div className="flex shrink-0 items-center gap-2 border-b bg-muted/20 px-4 py-2 sm:px-5">
          <ClipboardList className="h-3.5 w-3.5 text-muted-foreground" />
          <p className="text-xs text-muted-foreground">Configuración pendiente: define el conteo ciego en Configuración antes de iniciar conteos.</p>
        </div>
      )}

      {!permisos.ajustar && (
        <div className="flex shrink-0 items-center gap-2 border-b bg-amber-50 px-4 py-2 sm:px-5">
          <Lock className="h-3.5 w-3.5 text-amber-700" />
          <p className="text-xs text-amber-700">Perfil de solo lectura: puedes consultar los conteos. Iniciar conteos y ajustes está bloqueado.</p>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-auto">
        <QueryState query={query}>
          {(x) => (x.items.length === 0 ? (
            <Vacio icon={ClipboardList} title={hasFilters ? 'Ningún conteo coincide con los filtros' : 'Sin conteos'}
              description="Los conteos cíclicos comparan el saldo contra el conteo físico y ajustan con aprobación."
              action={hasFilters ? <Button variant="outline" size="sm" className="mt-4 gap-1.5 bg-card" onClick={clear}><RotateCcw className="h-3.5 w-3.5" /> Quitar filtros</Button> : null} />
          ) : (
            <Table>
              <TableHeader className="sticky top-0 bg-card">
                <TableRow>
                  <TableHead className="text-xs">Conteo</TableHead>
                  <TableHead className="text-xs">Fecha</TableHead>
                  <TableHead className="text-xs">Almacén</TableHead>
                  <TableHead className="text-xs">Material / Lote</TableHead>
                  <TableHead className="text-right text-xs">Líneas</TableHead>
                  <TableHead className="text-right text-xs">Diferencias</TableHead>
                  <TableHead className="text-xs">Estado</TableHead>
                  <TableHead className="text-center text-xs">Evidencia</TableHead>
                  <TableHead className="text-xs">Responsable</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {x.items.map((c) => {
                  const meta = COUNT_STATUS[c.status] ?? { label: c.status, tone: 'slate' };
                  const fl = c.first_line;
                  return (
                    <TableRow key={c.id} data-testid="inv-conteo-fila" className="cursor-pointer hover:bg-muted/40" onClick={() => setAbierto(c.id)}>
                      <TableCell>
                        <div className="font-mono text-xs text-foreground">{c.folio}</div>
                        <div className="text-xs text-muted-foreground">{COUNT_SCOPES[c.scope]}{c.blind ? ' · ciego' : ''}</div>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs text-foreground/80">{fmtDateTime(c.created_at)}</TableCell>
                      <TableCell className="text-xs text-foreground/80">{c.warehouse_name}</TableCell>
                      <TableCell>
                        {fl ? (
                          <>
                            <div className="truncate font-mono text-xs text-foreground">{fl.sku_code}{c.lines > 1 ? ` y ${c.lines - 1} más` : ''}</div>
                            <div className="font-mono text-xs text-muted-foreground">{fl.lot_code}</div>
                          </>
                        ) : '—'}
                      </TableCell>
                      <TableCell className="text-right font-mono text-[12px] tabular-nums">{c.counted}/{c.lines}</TableCell>
                      <TableCell className={cn('text-right font-mono text-[12px] tabular-nums', c.differences ? 'text-amber-700' : 'text-muted-foreground')}>
                        {/* Conteo ciego abierto: el servidor no revela diferencias hasta enviarlo (DEF-INV-04). */}
                        {c.differences ?? <span title="Conteo ciego: se conocen al enviarlo">—</span>}{c.adjusted ? <div className="text-xs text-muted-foreground">{c.adjusted} ajustada(s)</div> : null}
                      </TableCell>
                      <TableCell><span className={cn('whitespace-nowrap rounded-full border px-1.5 py-0.5 text-xs font-medium', toneBadge(meta.tone))}>{meta.label}</span></TableCell>
                      <TableCell className="text-center">
                        {c.evidence > 0 ? (
                          <span className="inline-flex items-center gap-1 text-xs text-emerald-700"><Paperclip className="h-3 w-3" /> {c.evidence}</span>
                        ) : c.differences > 0 && ['abierto', 'en_revision'].includes(c.status) ? (
                          <span className="inline-flex items-center gap-1 text-xs text-amber-700"><Paperclip className="h-3 w-3" /> Sugerida</span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground"><CheckCircle2 className="h-3 w-3" /> —</span>
                        )}
                      </TableCell>
                      <TableCell className="text-xs text-foreground/80">{c.created_by}{c.decided_by ? <div className="text-xs text-muted-foreground">{c.decided_auto ? 'conciliado automáticamente por el sistema' : `decidió ${c.decided_by}`}</div> : null}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          ))}
        </QueryState>
      </div>

      <div className="shrink-0 border-t bg-card px-4 py-2 sm:px-5">
        <p className="text-xs text-muted-foreground">{d?.items?.length ?? 0} conteo(s) · abre uno para capturar, enviar o decidir.</p>
      </div>

      <NuevoConteo open={nuevo} onOpenChange={setNuevo} onCreado={setAbierto} ciego={d ? d.settings?.conteo_ciego === true : true} />
      <ConteoDetalle id={abierto} onOpenChange={(o) => !o && setAbierto(null)} />
    </div>
  );
};

export default Conteos;
