import { useMemo, useState } from 'react';
import { StickyNote, Lock, Building2, Stethoscope, Search, RotateCcw, Plus, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { describeError } from '@/lib/api';
import { EmptyState, ErrorState, LoadingState, RestrictedState, Avatar, ClinicaIcon, Badge, fechaHora, useDebounced, useListaPaginada, CargarMas } from './shared';
import { severidadMeta, useResolverAlerta } from './Secciones';
import { NotaDialog } from './Dialogos';

const Segmentado = ({ value, onChange, options, label }) => (
  <div className="inline-flex rounded-lg border bg-muted/30 p-0.5" role="group" aria-label={label}>
    {options.map((o) => (
      <button key={o.value} type="button" onClick={() => onChange(o.value)} aria-pressed={value === o.value}
        className={cn('inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors', value === o.value ? 'bg-card text-primary shadow-sm' : 'text-muted-foreground')}>
        {o.icon && <o.icon className="h-3 w-3" />} {o.label}
      </button>
    ))}
  </div>
);

// Notas internas privadas y alertas CRM de clínicas y doctores (append-only; nunca visibles en el portal).
const Notas = ({ perms, opciones, version, onChanged, onOpenClinica, onOpenDoctor }) => {
  const [search, setSearch] = useState('');
  const [origen, setOrigen] = useState('all');
  const [tipo, setTipo] = useState('all');
  const [nueva, setNueva] = useState(false);
  const q = useDebounced(search.trim());
  const path = useMemo(() => {
    const p = new URLSearchParams({ limit: '50' });
    if (q) p.set('q', q);
    if (origen !== 'all') p.set('entidad', origen);
    if (tipo === 'nota' || tipo === 'alerta') p.set('tipo', tipo);
    if (tipo === 'abiertas' || tipo === 'resueltas') p.set('estado', tipo);
    return `/dentistas/notas?${p}`;
  }, [q, origen, tipo]);
  const lista = useListaPaginada(path, version);
  const { resolver, dialog } = useResolverAlerta(() => { onChanged?.(); });
  const hasFilters = search.trim() !== '' || origen !== 'all' || tipo !== 'all';
  const clear = () => { setSearch(''); setOrigen('all'); setTipo('all'); };
  const meta = lista.meta;
  const abrir = (n) => (n.entidad === 'cliente' ? onOpenClinica?.(n.entidad_id) : onOpenDoctor?.(n.entidad_id));

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <div className="relative min-w-[180px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} maxLength={100} placeholder="Buscar en notas internas (texto, clínica, doctor o autor)…" className="h-8 pl-8 text-xs" aria-label="Buscar en notas" />
        </div>
        <Segmentado label="Origen" value={origen} onChange={setOrigen} options={[{ value: 'all', label: 'Todas' }, { value: 'cliente', label: 'Clínicas', icon: Building2 }, { value: 'dentista', label: 'Doctores', icon: Stethoscope }]} />
        <Segmentado label="Tipo" value={tipo} onChange={setTipo} options={[{ value: 'all', label: 'Todo' }, { value: 'nota', label: 'Notas' }, { value: 'alerta', label: 'Alertas' },
          { value: 'abiertas', label: 'Abiertas' }, { value: 'resueltas', label: 'Resueltas' }]} />
        {hasFilters && <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground" onClick={clear}><RotateCcw className="h-3 w-3" /> Limpiar</Button>}
      </div>

      <div className="flex shrink-0 items-center gap-2 border-b bg-muted/20 px-4 py-2 sm:px-5">
        <Lock className="h-3.5 w-3.5 text-amber-700" />
        <p className="text-[11px] text-muted-foreground">Notas internas privadas del laboratorio · {meta ? `${meta.filtrados} de ${meta.total}` : '…'} · visibles solo para el personal interno; nunca en el portal de la clínica.</p>
      </div>

      {lista.error && !lista.meta ? (
        lista.error.status === 403 ? <RestrictedState /> : <ErrorState description={describeError(lista.error)} onRetry={lista.reload} />
      ) : !lista.meta ? (
        <LoadingState label="Cargando notas…" />
      ) : lista.items.length === 0 ? (
        <EmptyState icon={StickyNote} title="Sin notas internas" description="No hay notas que coincidan con los filtros. Las notas internas son privadas y solo las ve el equipo del laboratorio."
          action={perms.notas ? <Button variant="outline" size="sm" className="mt-4 gap-1.5 bg-card" onClick={() => setNueva(true)}><Plus className="h-3.5 w-3.5" /> Nueva nota</Button> : null} />
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
          <ul className="space-y-2.5">
            {lista.items.map((n) => {
              const sev = n.tipo === 'alerta' ? severidadMeta(n.severidad) : null;
              return (
                <li key={n.id} className={cn('rounded-xl border bg-card p-3.5', sev && !n.resuelta && 'border-amber-200')}>
                  <div className="flex items-start gap-3">
                    {n.entidad === 'cliente' ? <ClinicaIcon size="sm" /> : <Avatar nombre={n.entidad_nombre} size="sm" />}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <button type="button" className="text-[12px] font-semibold text-foreground hover:underline" onClick={() => abrir(n)}>{n.entidad_nombre}</button>
                        <span className={cn('rounded-full border px-1.5 py-0.5 text-[10px] font-medium', n.entidad === 'cliente' ? 'border-sky-200 bg-sky-50 text-sky-700' : 'border-violet-200 bg-violet-50 text-violet-700')}>
                          {n.entidad === 'cliente' ? (n.cliente_tipo === 'independent_dentist' ? 'Cuenta independiente' : 'Clínica') : 'Doctor'}
                        </span>
                        {sev && <Badge tone={n.resuelta ? 'slate' : sev.tone}><AlertTriangle className="h-2.5 w-2.5" /> Alerta {sev.label.toLowerCase()}</Badge>}
                        {n.resuelta && <Badge tone="emerald"><CheckCircle2 className="h-2.5 w-2.5" /> Resuelta</Badge>}
                      </div>
                      <p className="mt-1.5 whitespace-pre-line text-[12px] leading-relaxed text-foreground">{n.texto}</p>
                      <p className="mt-1.5 text-[10px] text-muted-foreground">{n.autor} · {fechaHora(n.creada, perms.zona)}{n.resuelta ? ` · resuelta por ${n.resuelta_por} el ${fechaHora(n.resuelta, perms.zona)}` : ''}</p>
                    </div>
                    {sev && !n.resuelta && perms.notas && (
                      <Button variant="ghost" size="sm" className="h-7 shrink-0 gap-1 px-2 text-[11px] text-primary" onClick={() => resolver(n)}><CheckCircle2 className="h-3 w-3" /> Resolver</Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          <CargarMas lista={lista} />
        </div>
      )}

      <div className="flex shrink-0 items-center justify-between border-t bg-card px-4 py-2.5 sm:px-5">
        <p className="inline-flex items-center gap-1 text-[11px] text-muted-foreground"><Lock className="h-3 w-3" /> Privado · solo equipo interno · no se editan ni se borran</p>
        {perms.notas ? (
          <Button size="sm" className="gap-1.5" onClick={() => setNueva(true)}><Plus className="h-3.5 w-3.5" /> Nueva nota</Button>
        ) : (
          <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground"><Lock className="h-3 w-3" /> Solo lectura</span>
        )}
      </div>
      <NotaDialog open={nueva} onClose={() => setNueva(false)} opciones={opciones} onSaved={() => onChanged?.()} />
      {dialog}
    </div>
  );
};

export default Notas;
