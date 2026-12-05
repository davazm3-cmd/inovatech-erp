import { useMemo, useState } from 'react';
import { Search, RotateCcw, SlidersHorizontal, ArrowRight, Lock, Pencil } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { describeError } from '@/lib/api';
import { ESPECIALIDADES, ESPECIALIDAD_ORDER } from './catalogos';
import { EmptyState, ErrorState, LoadingState, RestrictedState, EspecialidadBadge, CanalBadge, Avatar, useDebounced, useListaPaginada, CargarMas, vinculoPrincipal } from './shared';
import { PreferenciasDialog } from './Dialogos';

const Preferencias = ({ perms, version, onChanged, onOpenDoctor }) => {
  const [search, setSearch] = useState('');
  const [especialidad, setEspecialidad] = useState('all');
  const [editar, setEditar] = useState(null);
  const q = useDebounced(search.trim());
  const path = useMemo(() => {
    const p = new URLSearchParams({ limit: '60' });
    if (q) p.set('q', q);
    if (especialidad !== 'all') p.set('especialidad', especialidad);
    return `/dentistas/doctores?${p}`;
  }, [q, especialidad]);
  const lista = useListaPaginada(path, version);
  const hasFilters = search.trim() !== '' || especialidad !== 'all';
  const clear = () => { setSearch(''); setEspecialidad('all'); };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <div className="relative min-w-[180px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} maxLength={100} placeholder="Buscar doctor…" className="h-8 pl-8 text-xs" aria-label="Buscar doctor" />
        </div>
        <select value={especialidad} onChange={(e) => setEspecialidad(e.target.value)} className="h-8 rounded-md border border-input bg-card px-2 text-xs" aria-label="Filtrar por especialidad">
          <option value="all">Todas las especialidades</option>
          {ESPECIALIDAD_ORDER.map((k) => <option key={k} value={k}>{ESPECIALIDADES[k]}</option>)}
          <option value="sin_especialidad">Sin especialidad</option>
        </select>
        {hasFilters && <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground" onClick={clear}><RotateCcw className="h-3 w-3" /> Quitar filtros</Button>}
      </div>

      <div className="flex shrink-0 items-center gap-2 border-b bg-muted/20 px-4 py-2 sm:px-5">
        <SlidersHorizontal className="h-3.5 w-3.5 text-muted-foreground" />
        <p className="text-[11px] text-muted-foreground">Preferencias por doctor: técnicas frecuentes, entrega y comunicación. Texto del laboratorio; no son reglas de producción.</p>
      </div>

      {lista.error && !lista.meta ? (
        lista.error.status === 403 ? <RestrictedState /> : <ErrorState description={describeError(lista.error)} onRetry={lista.reload} />
      ) : !lista.meta ? (
        <LoadingState label="Cargando preferencias…" />
      ) : lista.items.length === 0 ? (
        <EmptyState icon={SlidersHorizontal} title="Ningún doctor coincide con la búsqueda" description="Ajusta la búsqueda para ver las preferencias operativas de cada doctor."
          action={hasFilters ? <Button variant="outline" size="sm" className="mt-4 gap-1.5 bg-card" onClick={clear}><RotateCcw className="h-3.5 w-3.5" /> Quitar filtros</Button> : null} />
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
          <div className="space-y-3">
            {lista.items.map((d) => {
              const p = d.preferencias ?? {};
              return (
                <div key={d.id} className="rounded-xl border bg-card p-4">
                  <div className="flex items-start gap-3">
                    <Avatar nombre={d.nombre} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-[13px] font-semibold text-foreground">{d.nombre}</p>
                        <EspecialidadBadge especialidad={d.especialidad} />
                      </div>
                      <p className="text-[11px] text-muted-foreground">{vinculoPrincipal(d.vinculos)}</p>
                    </div>
                    {perms.gestionar && (
                      <Button variant="ghost" size="sm" className="h-8 shrink-0 gap-1.5 text-[11px]" onClick={() => setEditar(d)}><Pencil className="h-3 w-3" /> Editar</Button>
                    )}
                    <Button variant="ghost" size="sm" className="h-8 shrink-0 gap-1.5 text-[11px] text-primary" onClick={() => onOpenDoctor(d.id)}>Ver ficha <ArrowRight className="h-3 w-3" /></Button>
                  </div>
                  <div className="mt-3 grid gap-3 lg:grid-cols-3">
                    <div className="rounded-lg border bg-muted/20 p-3">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Técnicas frecuentes</p>
                      <ul className="mt-2 space-y-1.5">
                        {(p.tecnicas ?? []).map((t, i) => (
                          <li key={`${i}-${t}`} className="flex items-start gap-1.5 text-[11px] text-foreground"><span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" /><span>{t}</span></li>
                        ))}
                        {(p.tecnicas ?? []).length === 0 && <li className="text-[11px] text-muted-foreground">Sin registrar.</li>}
                      </ul>
                    </div>
                    <div className="rounded-lg border bg-muted/20 p-3">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Entrega</p>
                      <dl className="mt-2 space-y-1.5 text-[11px]">
                        <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Horario</dt><dd className="text-right text-foreground">{p.entrega?.horario || '—'}</dd></div>
                        <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Frecuencia</dt><dd className="text-right text-foreground">{p.entrega?.frecuencia || '—'}</dd></div>
                        <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Vía</dt><dd className="text-right text-foreground">{p.entrega?.via || '—'}</dd></div>
                      </dl>
                      {p.entrega?.observaciones && <p className="mt-2 text-[11px] text-muted-foreground">{p.entrega.observaciones}</p>}
                    </div>
                    <div className="rounded-lg border bg-muted/20 p-3">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Comunicación</p>
                      <div className="mt-2 flex items-center gap-1.5"><CanalBadge canal={d.canal} /><span className="text-[11px] text-muted-foreground">{p.comunicacion?.horario || ''}</span></div>
                      <p className="mt-2 text-[11px] text-foreground">{p.comunicacion?.reportes || 'Sin preferencia de reportes'}</p>
                      <p className="mt-1 text-[11px] text-muted-foreground">Copia: {p.comunicacion?.copia || '—'}</p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          <CargarMas lista={lista} />
        </div>
      )}

      <div className="flex shrink-0 items-center justify-between border-t bg-card px-4 py-2.5 sm:px-5">
        <p className="text-[11px] text-muted-foreground">Envíos por WhatsApp, correo o llamada: no disponibles en este entorno.</p>
        {!perms.gestionar && <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground"><Lock className="h-3 w-3" /> Solo lectura</span>}
      </div>
      {editar && <PreferenciasDialog doctor={editar} onClose={() => setEditar(null)} onSaved={() => onChanged?.()} />}
    </div>
  );
};

export default Preferencias;
