import { useMemo, useState } from 'react';
import { FolderOpen, Search, RotateCcw, Building2, Stethoscope, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { describeError } from '@/lib/api';
import { EmptyState, ErrorState, LoadingState, RestrictedState, Avatar, ClinicaIcon, Badge, fechaHora, useDebounced, useListaPaginada, CargarMas } from './shared';
import { AccionesArchivo, tamano } from './Secciones';
import { SubirArchivoDialog, RetirarArchivoDialog } from './Dialogos';

const TIPO_TONE = { contrato: 'blue', convenio: 'teal', fiscal: 'violet', acuerdo: 'amber', propuesta: 'sky', tarifa: 'emerald', protocolo: 'violet', preferencias: 'slate' };

// Archivos de clínicas y doctores: metadatos del servidor; la descarga vuelve a autorizar por la entidad dueña.
const Archivos = ({ perms, opciones, version, onChanged, onOpenClinica, onOpenDoctor }) => {
  const [search, setSearch] = useState('');
  const [origen, setOrigen] = useState('all');
  const [tipo, setTipo] = useState('all');
  const [subir, setSubir] = useState(false);
  const [retirar, setRetirar] = useState(null);
  const q = useDebounced(search.trim());
  const path = useMemo(() => {
    const p = new URLSearchParams({ limit: '60' });
    if (q) p.set('q', q);
    if (origen !== 'all') p.set('entidad', origen);
    if (tipo !== 'all') p.set('categoria', tipo);
    return `/dentistas/archivos?${p}`;
  }, [q, origen, tipo]);
  const lista = useListaPaginada(path, version);
  const hasFilters = search.trim() !== '' || origen !== 'all' || tipo !== 'all';
  const clear = () => { setSearch(''); setOrigen('all'); setTipo('all'); };
  const abrir = (a) => (a.entidad === 'cliente' ? onOpenClinica?.(a.entidad_id) : onOpenDoctor?.(a.entidad_id));

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <div className="relative min-w-[180px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} maxLength={100} placeholder="Buscar archivo por nombre, tipo o entidad…" className="h-8 pl-8 text-xs" aria-label="Buscar archivo" />
        </div>
        <div className="inline-flex rounded-lg border bg-muted/30 p-0.5" role="group" aria-label="Origen">
          {[['all', 'Todos', null], ['cliente', 'Clínicas', Building2], ['dentista', 'Doctores', Stethoscope]].map(([v, l, Icon]) => (
            <button key={v} type="button" onClick={() => setOrigen(v)} aria-pressed={origen === v}
              className={cn('inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors', origen === v ? 'bg-card text-primary shadow-sm' : 'text-muted-foreground')}>
              {Icon && <Icon className="h-3 w-3" />} {l}
            </button>
          ))}
        </div>
        <select value={tipo} onChange={(e) => setTipo(e.target.value)} className="h-8 rounded-md border border-input bg-card px-2 text-xs" aria-label="Filtrar por tipo de documento">
          <option value="all">Todos los tipos</option>
          {(opciones?.categorias_archivo ?? []).map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
        </select>
        {hasFilters && <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground" onClick={clear}><RotateCcw className="h-3 w-3" /> Limpiar</Button>}
      </div>

      <div className="flex shrink-0 items-center gap-2 border-b bg-muted/20 px-4 py-2 sm:px-5">
        <FolderOpen className="h-3.5 w-3.5 text-muted-foreground" />
        <p className="text-[11px] text-muted-foreground">{lista.meta ? `${lista.meta.filtrados} archivos` : 'Archivos'} relacionados con clínicas y doctores{lista.meta && !lista.meta.economia_visible ? ' · los comerciales requieren permiso de economía' : ''}.</p>
      </div>

      {lista.error && !lista.meta ? (
        lista.error.status === 403 ? <RestrictedState /> : <ErrorState description={describeError(lista.error)} onRetry={lista.reload} />
      ) : !lista.meta ? (
        <LoadingState label="Cargando archivos…" />
      ) : lista.items.length === 0 ? (
        <EmptyState icon={FolderOpen} title="Sin archivos relacionados" description="No hay archivos que coincidan con los filtros. Los documentos se asocian a clínicas y doctores desde sus fichas o con «Subir archivo»."
          action={perms.gestionar ? <Button variant="outline" size="sm" className="mt-4 gap-1.5 bg-card" onClick={() => setSubir(true)}><Upload className="h-3.5 w-3.5" /> Subir archivo</Button> : null} />
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {lista.items.map((f) => (
              <div key={f.id} className="flex flex-col rounded-xl border bg-card p-4">
                <div className="flex items-start gap-3">
                  {f.entidad === 'cliente' ? <ClinicaIcon size="sm" /> : <Avatar nombre={f.entidad_nombre} size="sm" />}
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-mono text-[12px] font-medium text-foreground" title={f.nombre}>{f.nombre}</p>
                    <button type="button" className="truncate text-[11px] text-muted-foreground hover:underline" onClick={() => abrir(f)}>{f.entidad_nombre}</button>
                  </div>
                </div>
                <div className="mt-3 flex items-center justify-between border-t pt-3">
                  <Badge tone={TIPO_TONE[f.categoria] ?? 'slate'}>{f.categoria_label || 'Sin clasificar'}</Badge>
                  <span className="font-mono text-[10px] text-muted-foreground">{fechaHora(f.subido, perms.zona)}</span>
                </div>
                <p className="mt-1 text-[10px] text-muted-foreground">{tamano(f.byte_size)} · {f.visibilidad} · subido por {f.subido_por}</p>
                <div className="mt-2"><AccionesArchivo archivo={f} puedeRetirar={perms.gestionar} onRetirar={setRetirar} /></div>
              </div>
            ))}
          </div>
          <CargarMas lista={lista} />
        </div>
      )}

      <div className="flex shrink-0 items-center justify-between border-t bg-card px-4 py-2.5 sm:px-5">
        <p className="text-[11px] text-muted-foreground">Contenido guardado en el servidor con huella SHA-256; retirar es irreversible y queda auditado.</p>
        {perms.gestionar && <Button size="sm" className="gap-1.5" onClick={() => setSubir(true)}><Upload className="h-3.5 w-3.5" /> Subir archivo</Button>}
      </div>
      <SubirArchivoDialog open={subir} onClose={() => setSubir(false)} opciones={opciones} economia={perms.economia} onSaved={() => onChanged?.()} />
      <RetirarArchivoDialog archivo={retirar} onClose={() => setRetirar(null)} onSaved={() => onChanged?.()} />
    </div>
  );
};

export default Archivos;
