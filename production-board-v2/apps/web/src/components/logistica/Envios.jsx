import { SEDES_ACTIVAS } from '@/lib/sedes';
import { useCallback, useMemo, useRef, useState } from 'react';
import { useDireccion } from '@/lib/useRegistro';
import { Search, RotateCcw, Layers, Boxes, Banknote, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useApiQuery } from '@/lib/useApi';
import { DotBadge, Badge, VistaApi, EmptyState, FormDialog, Campo, PrioridadBadge, useLogistica, useAccion } from './shared';
import { PREFERIDA, franjaSugerida } from '@/lib/ventanas';
import EnvioDetalle, { ESTADO_ENVIO, estadoDe, VentanaCampos, ventanaBody } from './EnvioDetalle';
import { fecha } from '@/lib/fechas';

const textoVentana = (c) => (c.window_start ? `${fecha(c.window_date, { tabla: true })} ${c.window_start}–${c.window_end}` : 'Sin ventana');

// Envíos: lista de envíos y trabajos listos para armar envío («Armar envío» vive solo aquí). Al abrir un envío
// (`envioAbierto` del contexto) se muestra su página, EnvioDetalle.
const Envios = () => {
  const { envioAbierto, abrirEnvio } = useLogistica();
  if (envioAbierto) return <EnvioDetalle envioCodigo={envioAbierto} />;
  return <ListaEnvios abrirEnvio={abrirEnvio} />;
};

const ListaEnvios = ({ abrirEnvio }) => {
  const { opciones, permisos, today } = useLogistica();
  const query = useApiQuery('/logistica/envios');
  const { ejecutar, busy } = useAccion(query.reload);
  const { parametros, escribir } = useDireccion();
  const escribirRef = useRef(escribir);
  escribirRef.current = escribir;
  const [search, setSearchLocal] = useState(parametros.q ?? '');
  const setSearch = useCallback((v) => { setSearchLocal(v); escribirRef.current({ q: v.trim() || null }); }, []);
  const [estado, setEstado] = useState('all');
  const [clinica, setClinica] = useState('all');
  const [dialog, setDialog] = useState(null); // {grupo}
  const [form, setForm] = useState({});
  const ventanas = opciones?.settings?.['logistica.despacho']?.ventanas ?? [];
  const preferida = opciones?.settings?.['logistica.despacho']?.ventana_preferida ?? null;
  const sugerida = franjaSugerida(preferida, ventanas);
  const textoSugerencia = preferida ? `Ventana preferida del laboratorio: ${PREFERIDA[preferida]}${sugerida ? ` (se sugiere ${sugerida.etiqueta})` : ''}. Puedes cambiarla.` : undefined;
  const operar = Boolean(permisos.operar);

  const items = useMemo(() => query.data?.items ?? [], [query.data]);
  const clinicas = useMemo(() => [...new Set(items.map((c) => c.destination_name))].sort((a, b) => a.localeCompare(b)), [items]);
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((c) => (estado === 'all' || estadoDe(c) === estado) && (clinica === 'all' || c.destination_name === clinica)
      && (!q || [c.code, c.destination_name, ...(SEDES_ACTIVAS ? [c.site_name] : []), ...c.units.map((u) => `${u.folio} ${u.unit_code}`)].join(' ').toLowerCase().includes(q)));
  }, [items, search, estado, clinica]);
  const hasFilters = Boolean(search.trim()) || estado !== 'all' || clinica !== 'all';
  const clear = () => { setSearch(''); setEstado('all'); setClinica('all'); };

  const abrir = (grupo) => {
    setDialog({ grupo });
    setForm({ units: grupo.units.map((u) => u.unit_id), ventana: { date: today, start: sugerida?.inicio ?? '', end: sugerida?.fin ?? '' }, cobro: false });
  };
  const cerrar = () => { setDialog(null); setForm({}); };

  const crearEnvio = async () => {
    const r = await ejecutar('/logistica/envios', { unit_ids: form.units, ...ventanaBody(form.ventana), collect_on_delivery: Boolean(form.cobro), notes: form.notas?.trim() || null },
      { success: (x) => `${x.shipment_code} creado con ${x.units.length} trabajo(s) · ${x.package_code}` });
    if (r) cerrar();
  };

  return (
    <VistaApi query={query} label="Cargando envíos…" restrictedTitle="Envíos restringidos">
      {(d) => (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b bg-card px-4 py-2.5 sm:px-5">
            <h1 className="text-base font-semibold">Envíos</h1>
            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar envío, clínica o folio…" aria-label="Buscar envío" className="h-8 pl-8 text-xs" />
            </div>
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              Estado:
              <Select value={estado} onValueChange={setEstado}>
                <SelectTrigger className="h-8 w-[150px] text-xs" aria-label="Filtrar por estado"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todos</SelectItem>
                  {Object.entries(ESTADO_ENVIO).map(([k, v]) => <SelectItem key={k} value={k}>{v.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </label>
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              Clínica:
              <Select value={clinica} onValueChange={setClinica}>
                <SelectTrigger className="h-8 w-[190px] text-xs" aria-label="Filtrar por clínica"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todas</SelectItem>
                  {clinicas.map((n) => <SelectItem key={n} value={n}>{n}</SelectItem>)}
                </SelectContent>
              </Select>
            </label>
            {hasFilters && (
              <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground" onClick={clear}>
                <RotateCcw className="h-3 w-3" /> Quitar filtros
              </Button>
            )}
            <span className="ml-auto text-xs text-muted-foreground">Mostrando {filtered.length} de {items.length}</span>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
            {/* B8 (David, 2026-12-05): sin trabajos listos y sin envíos, un solo mensaje en vez de dos cajas vacías. */}
            {d.candidatos.length === 0 && items.length === 0 ? (
              <EmptyState icon={Boxes} title="Sin envíos" description="No hay trabajos listos para armar un envío." />
            ) : <>
            {/* Trabajos liberados por Calidad y en Entrega, sin envío */}
            <div className="mb-4 rounded-xl border bg-card" data-testid="candidatos">
              <div className="flex items-center gap-2 border-b px-4 py-2.5">
                <Layers className="h-4 w-4 text-primary" />
                <h2 className="text-sm font-semibold">Trabajos listos para armar envío</h2>
                <span className="text-[11px] text-muted-foreground">Cada clínica arma sus envíos por separado.</span>
              </div>
              {d.candidatos.length === 0 ? (
                <p className="px-4 py-4 text-xs text-muted-foreground">No hay trabajos listos sin envío.</p>
              ) : (
                <div className="grid gap-2 p-3 lg:grid-cols-2">
                  {d.candidatos.map((g) => (
                    <div key={g.customer_id ?? 'sin'} className="rounded-lg border p-3">
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-[13px] font-semibold">{g.customer_name}</p>
                        <span className="text-[11px] text-muted-foreground">{SEDES_ACTIVAS ? `${g.site_name ?? 'Sin sede'} · ` : ''}{g.zone_code ? `zona ${g.zone_code}` : 'sin zona'}</span>
                      </div>
                      <ul className="mt-1.5 space-y-1">
                        {g.units.map((u) => (
                          <li key={u.unit_id} className="flex items-center justify-between gap-2 text-[12px]">
                            <span><span className="font-mono font-semibold">{u.unit_code}</span> · <span className="font-mono">{u.folio}</span> · {u.work_name}</span>
                            <PrioridadBadge prioridad={u.priority} />
                          </li>
                        ))}
                      </ul>
                      <Button size="sm" className="mt-2 h-9 gap-1.5 text-xs" disabled={!operar || !g.customer_id} data-testid={`crear-envio-${g.units[0].folio}`}
                        title={operar ? undefined : 'Tu rol no puede armar envíos'} onClick={() => abrir(g)}>
                        <Boxes className="h-3.5 w-3.5" /> Armar envío
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {filtered.length === 0 ? (
              <EmptyState icon={Boxes} title="Sin envíos"
                description={items.length ? 'Ningún envío coincide con los filtros.' : 'Arma un envío con los trabajos listos de una clínica.'}
                action={hasFilters && <Button variant="outline" size="sm" className="mt-4 gap-1.5 bg-card" onClick={clear}><RotateCcw className="h-3.5 w-3.5" /> Quitar filtros</Button>} />
            ) : (
              <div className="space-y-2">
                {filtered.map((c) => {
                  const meta = ESTADO_ENVIO[estadoDe(c)];
                  const abiertos = c.packages.filter((p) => p.status === 'abierto').length;
                  return (
                    <button key={c.id} type="button" onClick={() => abrirEnvio?.(c.code)} data-testid={`fila-envio-${c.code}`}
                      className="flex min-h-14 w-full flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border bg-card p-3.5 text-left transition-colors hover:border-primary/40">
                      <span className="font-mono text-[13px] font-semibold text-foreground">{c.code}</span>
                      <span className="min-w-[160px] flex-1 truncate text-[13px] text-foreground">{c.destination_name}</span>
                      <span className="text-[12px] text-muted-foreground">{c.units.length} {c.units.length === 1 ? 'trabajo' : 'trabajos'}</span>
                      <span className="text-[12px] text-muted-foreground">
                        {c.packages.length} {c.packages.length === 1 ? 'bulto' : 'bultos'}{abiertos ? ` · ${abiertos} ${abiertos === 1 ? 'abierto' : 'abiertos'}` : ''}
                      </span>
                      <DotBadge tone={meta.tone}>{meta.label}</DotBadge>
                      {c.collect_on_delivery && <Badge tone="amber"><Banknote className="h-3 w-3" /> Cobro</Badge>}
                      <span className="text-[12px] text-muted-foreground">{textoVentana(c)}</span>
                      <ChevronRight className="ml-auto h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    </button>
                  );
                })}
              </div>
            )}
            </>}
          </div>

          <FormDialog open={Boolean(dialog)} onOpenChange={(o) => !o && cerrar()} title="Crear envío" busy={busy} submitLabel="Armar envío" onSubmit={crearEnvio}
            description={dialog?.grupo ? `${dialog.grupo.customer_name}: se crea un bulto abierto con la lista de empaque vigente.` : ''}
            disabled={!form.units?.length}>
            {dialog?.grupo && (
              <>
                <Campo label="Trabajos listos">
                  <div className="space-y-1 rounded-md border p-2">
                    {dialog.grupo.units.map((u) => (
                      <label key={u.unit_id} className="flex items-center gap-2 text-[12px]">
                        <Checkbox checked={form.units?.includes(u.unit_id)} onCheckedChange={(v) => setForm((f) => ({ ...f, units: v ? [...f.units, u.unit_id] : f.units.filter((x) => x !== u.unit_id) }))} />
                        <span className="font-mono">{u.unit_code}</span> · {u.folio} · {u.work_name}
                      </label>
                    ))}
                  </div>
                </Campo>
                <VentanaCampos value={form.ventana} onChange={(ventana) => setForm((f) => ({ ...f, ventana }))} ventanas={ventanas} sugerencia={textoSugerencia} />
                <label className="flex items-center gap-2 text-[12px]"><Checkbox checked={Boolean(form.cobro)} onCheckedChange={(v) => setForm((f) => ({ ...f, cobro: Boolean(v) }))} /> Cobro en entrega (el mensajero registra el efectivo recibido)</label>
                <Campo label="Notas"><Textarea value={form.notas ?? ''} onChange={(e) => setForm((f) => ({ ...f, notas: e.target.value }))} className="min-h-[60px] text-xs" /></Campo>
              </>
            )}
          </FormDialog>
        </div>
      )}
    </VistaApi>
  );
};

export default Envios;
