import { useMemo, useState } from 'react';
import {
  Package,
  CheckCircle2,
  Circle,
  Stamp,
  Tag,
  Search,
  RotateCcw,
  Undo2,
  Printer,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useApiQuery } from '@/lib/useApi';
import { cn } from '@/lib/utils';
import { DotBadge, VistaApi, Field, ReglasAviso, EmptyState, FormDialog, Campo, useLogistica, useAccion } from './shared';
import { imprimirEtiquetasBulto, marcasReparto } from './etiquetaBulto';

// ESC-C4: marca de color (día de entrega o zona) en la tarjeta, igual que en la etiqueta impresa.
const Marca = ({ titulo, marca, vacia }) => (
  <span
    className={cn('inline-flex items-center rounded px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide', !marca?.color && 'border border-dashed text-muted-foreground')}
    style={marca?.color ? { background: marca.color.fondo, color: marca.color.texto } : undefined}
    title={titulo}
  >
    {marca ? marca.nombre : vacia}
  </span>
);

const SELLADO = {
  abierto: { label: 'Pendiente', tone: 'amber' },
  sellado: { label: 'Sellado', tone: 'emerald' },
};

// Empaque: receta copiada de `logistica.empaque` al crear el bulto. Marcar pasos NO sella; sellar exige los pasos
// obligatorios (y número de sello si la configuración lo exige). Reabrir un bulto sellado exige motivo.
const Empaque = () => {
  const { permisos, opciones } = useLogistica();
  const query = useApiQuery('/logistica/envios');
  const { ejecutar, busy } = useAccion(query.reload);
  const [search, setSearch] = useState('');
  const [sellos, setSellos] = useState({});
  const [reabrir, setReabrir] = useState(null);
  const [motivo, setMotivo] = useState('');
  const exigeSello = Boolean(opciones?.settings?.['logistica.empaque']?.exigir_numero_sello);
  const operar = Boolean(permisos.operar);

  const bultos = useMemo(() => (query.data?.items ?? []).filter((s) => ['abierta', 'resguardo'].includes(s.status)).flatMap((s) => s.packages
    .filter((p) => p.status === 'abierto' || p.status === 'sellado')
    .map((p) => ({ ...p, envio: s, units: s.units.filter((u) => u.package_id === p.id) }))), [query.data]);
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return bultos;
    return bultos.filter((e) => [e.code, e.envio.code, e.envio.destination_name, ...e.units.map((u) => u.folio)].join(' ').toLowerCase().includes(q));
  }, [bultos, search]);

  return (
    <VistaApi query={query} label="Cargando empaque…" restrictedTitle="Empaque restringido">
      {() => (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar bulto, envío, folio o destino…" className="h-8 pl-8 text-xs" />
            </div>
            {search && (
              <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground" onClick={() => setSearch('')}>
                <RotateCcw className="h-3 w-3" /> Limpiar
              </Button>
            )}
          </div>

          <ReglasAviso reglas={['Receta completa antes de sellar', 'Etiqueta con color del día de entrega, color de la zona, folio, destino y ventana', 'Reabrir un bulto sellado exige motivo']} />

          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
            {filtered.length === 0 ? (
              <EmptyState icon={Package} title="Sin bultos por empacar" description="Los bultos nacen al consolidar un envío en el Consolidador." />
            ) : (
              <div className="grid gap-3 lg:grid-cols-2">
                {filtered.map((emp) => {
                  const meta = SELLADO[emp.status];
                  const hechos = emp.checklist.filter((r) => r.done).length;
                  const completo = emp.checklist.filter((r) => r.required).every((r) => r.done);
                  const abierto = emp.status === 'abierto';
                  return (
                    <div key={emp.id} className="rounded-xl border bg-card" data-testid={`bulto-${emp.code}`}>
                      <div className="flex items-center justify-between gap-2 border-b p-3.5">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-[12px] font-semibold text-foreground">{emp.code}</span>
                            <DotBadge tone={meta.tone}>{meta.label}</DotBadge>
                          </div>
                          <p className="mt-1 truncate text-[11px] text-muted-foreground">{emp.envio.destination_name} · {emp.envio.code}{emp.cell_code ? ` · celda ${emp.cell_code}` : ''}</p>
                        </div>
                        <Package className="h-5 w-5 shrink-0 text-muted-foreground" strokeWidth={1.7} />
                      </div>

                      <div className="border-b px-3.5 py-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground"><Tag className="h-3 w-3" /> Etiqueta</p>
                          <Button variant="outline" size="sm" className="h-7 gap-1.5 bg-card px-2 text-[11px]" data-testid={`etiqueta-${emp.code}`}
                            onClick={() => imprimirEtiquetasBulto([{ bulto: emp, envio: emp.envio, folios: [...new Set(emp.units.map((u) => u.folio))] }], opciones?.zones ?? [])}>
                            <Printer className="h-3.5 w-3.5" /> Imprimir etiqueta
                          </Button>
                        </div>
                        <div className="mt-1.5 flex flex-wrap gap-1.5" data-testid={`marcas-${emp.code}`}>
                          <Marca titulo="Color del día de entrega" marca={marcasReparto(emp.envio, opciones?.zones ?? []).dia} vacia="Sin día de entrega" />
                          <Marca titulo="Color de la zona" marca={marcasReparto(emp.envio, opciones?.zones ?? []).zona} vacia="Sin zona" />
                        </div>
                        <div className="mt-1.5 grid grid-cols-3 gap-2 rounded-md border border-dashed bg-muted/20 px-2.5 py-2">
                          <Field label="Folio" value={[...new Set(emp.units.map((u) => u.folio))].join(', ') || '—'} />
                          <Field label="Destino" value={emp.envio.destination_name} />
                          <Field label="Ventana" value={emp.envio.window_start ? `${emp.envio.window_start}–${emp.envio.window_end}` : 'Sin confirmar'} />
                        </div>
                        <p className="mt-1 text-[10px] text-muted-foreground">Partidas: {emp.units.map((u) => u.unit_code).join(', ') || 'ninguna (mueve partidas desde el Consolidador)'}</p>
                      </div>

                      <div className="px-3.5 py-3">
                        <div className="flex items-center justify-between">
                          <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Receta de empaque</p>
                          <span className="font-mono text-[10px] text-muted-foreground">{hechos}/{emp.checklist.length}</span>
                        </div>
                        <div className="mt-2 space-y-1">
                          {emp.checklist.map((r) => (
                            <button
                              key={r.id}
                              disabled={!abierto || !operar || busy}
                              data-testid={`receta-${emp.code}-${r.id}`}
                              onClick={() => ejecutar(`/logistica/bultos/${emp.id}/receta`, { expected_revision: emp.revision, item_id: r.id, hecho: !r.done })}
                              className="flex w-full items-center gap-2 rounded-md border px-2.5 py-2 text-left text-[12px] transition-colors hover:border-primary/40 disabled:cursor-not-allowed disabled:opacity-70"
                            >
                              {r.done ? <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" /> : <Circle className="h-4 w-4 shrink-0 text-muted-foreground" />}
                              <span className={cn(r.done ? 'text-foreground' : 'text-foreground/80')}>{r.label}</span>
                              {r.required && <span className="ml-auto text-[10px] uppercase tracking-wide text-muted-foreground">obligatorio</span>}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 border-t px-3.5 py-2.5">
                        {abierto ? (
                          <>
                            <Input value={sellos[emp.id] ?? ''} onChange={(e) => setSellos((x) => ({ ...x, [emp.id]: e.target.value }))}
                              placeholder={exigeSello ? 'Número de sello (obligatorio)' : 'Número de sello (opcional)'} className="h-8 flex-1 text-xs" disabled={!operar}
                              data-testid={`sello-${emp.code}`} />
                            <Button size="sm" className="gap-1.5" disabled={!completo || !operar || busy || !emp.units.length || (exigeSello && !sellos[emp.id]?.trim())}
                              data-testid={`sellar-${emp.code}`}
                              onClick={() => ejecutar(`/logistica/bultos/${emp.id}/sello`, { expected_revision: emp.revision, ...(sellos[emp.id]?.trim() ? { seal_number: sellos[emp.id].trim() } : {}) },
                                { success: (x) => `${x.package_code} sellado` })}>
                              <Stamp className="h-3.5 w-3.5" /> Sellar bulto
                            </Button>
                          </>
                        ) : (
                          <>
                            <span className="flex-1 text-[11px] text-muted-foreground">Sellado{emp.seal_number ? ` · sello ${emp.seal_number}` : ''}</span>
                            <Button variant="outline" size="sm" className="gap-1.5 bg-card" disabled={!operar} onClick={() => { setReabrir(emp); setMotivo(''); }}>
                              <Undo2 className="h-3.5 w-3.5" /> Reabrir
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            <p className="mt-4 text-center text-[11px] text-muted-foreground">{filtered.length} bultos en empaque o sellados sin salir</p>
          </div>

          <FormDialog open={!!reabrir} onOpenChange={(o) => !o && setReabrir(null)} title={`Reabrir ${reabrir?.code ?? ''}`} busy={busy} submitLabel="Reabrir" destructive
            description="El bulto sale de su celda y vuelve a empaque; su contenido podrá modificarse." disabled={!motivo.trim()}
            onSubmit={async () => { const r = await ejecutar(`/logistica/bultos/${reabrir.id}/reapertura`, { expected_revision: reabrir.revision, motivo: motivo.trim() }, { success: `${reabrir.code} reabierto` }); if (r) setReabrir(null); }}>
            <Campo label="Motivo (obligatorio)"><Textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} className="min-h-[60px] text-xs" /></Campo>
          </FormDialog>
        </div>
      )}
    </VistaApi>
  );
};

export default Empaque;
