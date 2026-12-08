import { useEffect, useMemo, useRef, useState } from 'react';
import { useDireccion } from '@/lib/useRegistro';
import { Search, RotateCcw, Stethoscope, ArrowRight, AlertTriangle, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { describeError } from '@/lib/api';
import { fecha as fechaLab } from '@/lib/fechas';
import { AvisoDatosLaboratorio } from '@/components/shared/AvisoDatosLaboratorio';
import { DOCTOR_SEGMENTO, SEGMENTO_ORDER, ESPECIALIDADES, ESPECIALIDAD_ORDER } from './catalogos';
import {
  EmptyState, ErrorState, LoadingState, RestrictedState, SegmentoBadge, EspecialidadBadge, Avatar, Field, money, useDebounced, useListaPaginada, CargarMas,
  Restringido, vinculoPrincipal, Badge,
} from './shared';
import { DoctorFormDialog } from './Dialogos';

const DirectorioDoctores = ({ perms, opciones, version, onChanged, onOpenDoctor }) => {
  const { parametros, escribir } = useDireccion();
  const direccionRef = useRef({ parametros, escribir });
  direccionRef.current = { parametros, escribir };
  const [search, setSearch] = useState(parametros.q ?? '');
  const [especialidad, setEspecialidad] = useState('all');
  const [segmento, setSegmento] = useState('all');
  const [vinculo, setVinculo] = useState('all');
  const [nuevo, setNuevo] = useState(false);
  const q = useDebounced(search.trim());
  // La búsqueda ya retrasada pasa a la dirección (una sola palabra; con espacios, lib/navegacion.js la quita).
  useEffect(() => {
    const { parametros: p, escribir: e } = direccionRef.current;
    if ((p.q ?? '') !== q) e({ q: q || null });
  }, [q]);
  const path = useMemo(() => {
    const p = new URLSearchParams({ limit: '60' });
    if (q) p.set('q', q);
    if (especialidad !== 'all') p.set('especialidad', especialidad);
    if (segmento !== 'all') p.set('segmento', segmento);
    if (vinculo === 'alertas') p.set('con_alertas', '1');
    else if (vinculo !== 'all') p.set('cliente', vinculo);
    return `/dentistas/doctores?${p}`;
  }, [q, especialidad, segmento, vinculo]);
  const lista = useListaPaginada(path, version);
  const hasFilters = search.trim() !== '' || especialidad !== 'all' || segmento !== 'all' || vinculo !== 'all';
  const clear = () => { setSearch(''); setEspecialidad('all'); setSegmento('all'); setVinculo('all'); };
  const meta = lista.meta;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <div className="relative min-w-[180px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} maxLength={100} placeholder="Buscar doctor por nombre, código, correo o teléfono…" className="h-8 pl-8 text-xs" aria-label="Buscar doctor" />
        </div>
        <Select value={especialidad} onValueChange={setEspecialidad}>
          <SelectTrigger className="h-8 w-[180px] text-xs" aria-label="Filtrar por especialidad"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todas las especialidades</SelectItem>
            {ESPECIALIDAD_ORDER.map((k) => <SelectItem key={k} value={k}>{ESPECIALIDADES[k]}</SelectItem>)}
            <SelectItem value="sin_especialidad">Sin especialidad</SelectItem>
          </SelectContent>
        </Select>
        <Select value={segmento} onValueChange={setSegmento}>
          <SelectTrigger className="h-8 w-[160px] text-xs" aria-label="Filtrar por segmento"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos los segmentos</SelectItem>
            {SEGMENTO_ORDER.map((k) => <SelectItem key={k} value={k}>{DOCTOR_SEGMENTO[k].label}</SelectItem>)}
            <SelectItem value="sin_segmento">Sin segmento</SelectItem>
          </SelectContent>
        </Select>
        <Select value={vinculo} onValueChange={setVinculo}>
          <SelectTrigger className="h-8 w-[190px] text-xs" aria-label="Filtrar por clínica o vínculo"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todas las clínicas</SelectItem>
            <SelectItem value="independientes">Independientes (cuenta propia)</SelectItem>
            <SelectItem value="sin_vinculo">Sin vínculo activo</SelectItem>
            <SelectItem value="alertas">Con alertas abiertas</SelectItem>
            {(opciones?.clientes ?? []).filter((c) => c.tipo === 'clinic').map((c) => <SelectItem key={c.id} value={c.id}>{c.nombre}</SelectItem>)}
          </SelectContent>
        </Select>
        {hasFilters && <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground" onClick={clear}><RotateCcw className="h-3 w-3" /> Quitar filtros</Button>}
        {perms.gestionar && <Button size="sm" className="h-8 gap-1.5" onClick={() => setNuevo(true)}><Plus className="h-3.5 w-3.5" /> Nuevo doctor</Button>}
      </div>

      <div className="flex shrink-0 items-center gap-2 border-b bg-muted/20 px-4 py-2 sm:px-5">
        <Stethoscope className="h-3.5 w-3.5 text-muted-foreground" />
        <p className="text-xs text-muted-foreground">{meta ? `Mostrando ${meta.filtrados} de ${meta.total} doctores` : 'Doctores'} · elige uno para ver su ficha.</p>
      </div>

      {lista.error && !lista.meta ? (
        lista.error.status === 403 ? <RestrictedState /> : <ErrorState description={describeError(lista.error)} onRetry={lista.reload} />
      ) : !lista.meta ? (
        <LoadingState label="Cargando doctores…" />
      ) : lista.items.length === 0 ? (
        <div className="min-h-0 flex-1 overflow-y-auto">
          {/* H-48 (AUD-19): el directorio vacío de una instalación nueva dice que los doctores los da el laboratorio. */}
          {!hasFilters && (
            <AvisoDatosLaboratorio className="mx-4 mt-4 sm:mx-6" testId="aviso-datos-doctores"
              mientras="ninguna orden puede indicar el doctor solicitante.">
              Los doctores que envían trabajo (nombre, especialidad, clínica a la que pertenecen y segmento) los da el laboratorio.
            </AvisoDatosLaboratorio>
          )}
          <EmptyState icon={Stethoscope} title={hasFilters ? 'Ningún doctor coincide con los filtros' : 'Sin doctores registrados'}
            description={hasFilters ? 'Ajusta la búsqueda o limpia los filtros para ver el directorio completo de doctores.' : 'Registra el primero con «Nuevo doctor».'}
            action={hasFilters ? <Button variant="outline" size="sm" className="mt-4 gap-1.5 bg-card" onClick={clear}><RotateCcw className="h-3.5 w-3.5" /> Quitar filtros</Button> : null} />
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {lista.items.map((d) => (
              <button key={d.id} type="button" onClick={() => onOpenDoctor(d.id)} className="group flex flex-col rounded-xl border bg-card p-4 text-left transition-colors hover:border-primary/40">
                <div className="flex items-start gap-3">
                  <Avatar nombre={d.nombre} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs text-muted-foreground">{d.codigo || 'Sin código'}</span>
                      {d.alertas > 0 && (
                        <span className="inline-flex items-center gap-0.5 whitespace-nowrap rounded-full border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-xs font-medium text-amber-700"><AlertTriangle className="h-2.5 w-2.5" /> {d.alertas}</span>
                      )}
                      {!d.activo && <Badge tone="slate">Inactivo</Badge>}
                    </div>
                    <p className="mt-1 line-clamp-1 text-[13px] font-semibold text-foreground">{d.nombre}</p>
                    <p className="line-clamp-1 text-xs text-muted-foreground">{vinculoPrincipal(d.vinculos)}</p>
                  </div>
                  <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground transition-colors group-hover:text-primary" />
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  <EspecialidadBadge especialidad={d.especialidad} />
                  <SegmentoBadge segmento={d.segmento} />
                  {d.vinculos.some((v) => v.activo && v.tipo === 'independent_dentist') && d.vinculos.some((v) => v.activo && v.tipo === 'clinic') && <Badge tone="sky">También independiente</Badge>}
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 border-t pt-3">
                  <Field label="Casos activos" value={`${d.casos_activos}`} />
                  <Field label="Última orden" value={fechaLab(d.ultima_orden)} />
                  <Field label="Frecuencia (90 días)" value={`${d.ordenes_90_dias} ${d.ordenes_90_dias === 1 ? 'orden' : 'órdenes'}`} />
                  <Field label="Facturación año" value={d.economia.visible ? money(d.economia.facturado_anio) : <Restringido />} />
                </dl>
              </button>
            ))}
          </div>
          <CargarMas lista={lista} />
        </div>
      )}

      <DoctorFormDialog open={nuevo} opciones={opciones} onClose={() => setNuevo(false)}
        onSaved={(r) => { lista.reload(); onChanged?.(); if (r?.dentist_id) onOpenDoctor(r.dentist_id); }} />
    </div>
  );
};

export default DirectorioDoctores;
