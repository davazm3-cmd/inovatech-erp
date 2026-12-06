import { useEffect, useMemo, useRef, useState } from 'react';
import { useDireccion } from '@/lib/useRegistro';
import { Search, RotateCcw, Building2, ArrowRight, MapPin, Plus, LayoutDashboard, AlertTriangle } from 'lucide-react';
import AltaClinica from './AltaClinica';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { describeError } from '@/lib/api';
import { AvisoDatosLaboratorio } from '@/components/shared/AvisoDatosLaboratorio';
import { CLINICA_ESTADO, CLINICA_ESTADO_ORDER } from './catalogos';
import { fecha as fechaLab } from '@/lib/fechas';
import {
  EmptyState, ErrorState, LoadingState, RestrictedState, ClinicaEstadoBadge, CanalBadge, ClinicaIcon, Field, money, useDebounced, useListaPaginada, CargarMas,
  Restringido, EstadoCobroBadge, Badge,
} from './shared';

const DirectorioClinicas = ({ perms, opciones, version, onChanged, onOpenClinica, onOpenPortal }) => {
  const { parametros, escribir } = useDireccion();
  const direccionRef = useRef({ parametros, escribir });
  direccionRef.current = { parametros, escribir };
  const [search, setSearch] = useState(parametros.q ?? '');
  const [estado, setEstado] = useState('all');
  const [tipo, setTipo] = useState('clinica');
  const [altaOpen, setAltaOpen] = useState(false);
  const q = useDebounced(search.trim());
  // La búsqueda ya retrasada pasa a la dirección (una sola palabra; con espacios, lib/navegacion.js la quita).
  useEffect(() => {
    const { parametros: p, escribir: e } = direccionRef.current;
    if ((p.q ?? '') !== q) e({ q: q || null });
  }, [q]);
  const path = useMemo(() => {
    const p = new URLSearchParams({ tipo, limit: '60' });
    if (q) p.set('q', q);
    if (estado !== 'all') p.set('estado', estado);
    return `/dentistas/clientes?${p}`;
  }, [q, estado, tipo]);
  const lista = useListaPaginada(path, version);
  const hasFilters = search.trim() !== '' || estado !== 'all' || tipo !== 'clinica';
  const clear = () => { setSearch(''); setEstado('all'); setTipo('clinica'); };
  const meta = lista.meta;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <div className="relative min-w-[180px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} maxLength={100} placeholder="Buscar clínica por nombre, código, razón social, dirección o correo…" className="h-8 pl-8 text-xs" aria-label="Buscar clínica" />
        </div>
        <Select value={tipo} onValueChange={setTipo}>
          <SelectTrigger className="h-8 w-[190px] text-xs" aria-label="Filtrar por tipo de cliente"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="clinica">Clínicas</SelectItem>
            <SelectItem value="independiente">Doctores independientes</SelectItem>
            <SelectItem value="laboratorio">Laboratorios</SelectItem>
            <SelectItem value="todos">Todos los tipos</SelectItem>
          </SelectContent>
        </Select>
        <Select value={estado} onValueChange={setEstado}>
          <SelectTrigger className="h-8 w-[170px] text-xs" aria-label="Filtrar por estado"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos los estados</SelectItem>
            {CLINICA_ESTADO_ORDER.map((k) => <SelectItem key={k} value={k}>{CLINICA_ESTADO[k].label}</SelectItem>)}
          </SelectContent>
        </Select>
        {hasFilters && <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground" onClick={clear}><RotateCcw className="h-3 w-3" /> Quitar filtros</Button>}
        {perms.gestionar && <Button size="sm" className="h-8 gap-1.5" onClick={() => setAltaOpen(true)}><Plus className="h-3.5 w-3.5" /> Nueva clínica</Button>}
      </div>

      <div className="flex shrink-0 items-center gap-2 border-b bg-muted/20 px-4 py-2 sm:px-5">
        <Building2 className="h-3.5 w-3.5 text-muted-foreground" />
        <p className="text-[11px] text-muted-foreground">
          {meta ? `Mostrando ${meta.filtrados} de ${meta.total} clínicas` : 'Clínicas'} · elige una para ver su ficha.
        </p>
      </div>

      {lista.error && !lista.meta ? (
        lista.error.status === 403 ? <RestrictedState /> : <ErrorState description={describeError(lista.error)} onRetry={lista.reload} />
      ) : !lista.meta ? (
        <LoadingState label="Cargando clínicas…" />
      ) : lista.items.length === 0 ? (
        <div className="min-h-0 flex-1 overflow-y-auto">
          {/* H-48 (AUD-19): el directorio vacío de una instalación nueva dice que las clínicas las da el laboratorio. */}
          {!hasFilters && (
            <AvisoDatosLaboratorio className="mx-4 mt-4 sm:mx-6" testId="aviso-datos-clinicas"
              mientras="no se pueden capturar órdenes: cada orden pertenece a una clínica o a un doctor registrado.">
              Las clínicas con las que trabaja el laboratorio (nombre, contacto, condiciones de crédito y lista de precios) las da el laboratorio.
            </AvisoDatosLaboratorio>
          )}
          <EmptyState icon={Building2} title={hasFilters ? 'Ninguna clínica coincide con los filtros' : 'Sin clínicas registradas'}
            description={hasFilters ? 'Ajusta la búsqueda o limpia los filtros para ver el directorio completo de clínicas.' : 'Registra la primera clínica con «Nueva clínica».'}
            action={hasFilters ? <Button variant="outline" size="sm" className="mt-4 gap-1.5 bg-card" onClick={clear}><RotateCcw className="h-3.5 w-3.5" /> Quitar filtros</Button> : null} />
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {lista.items.map((c) => (
              <div key={c.id} role="button" tabIndex={0} onClick={() => onOpenClinica(c.id)} onKeyDown={(e) => { if (e.key === 'Enter') onOpenClinica(c.id); }}
                className="group flex cursor-pointer flex-col rounded-xl border bg-card p-4 text-left transition-colors hover:border-primary/40" aria-label={`Abrir ficha de ${c.nombre}`}>
                <div className="flex items-start gap-3">
                  <ClinicaIcon />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[11px] text-muted-foreground">{c.codigo || 'Sin código'}</span>
                      <ClinicaEstadoBadge estado={c.estado} />
                      {c.alertas > 0 && (
                        <span className="inline-flex items-center gap-0.5 rounded-full border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700"><AlertTriangle className="h-2.5 w-2.5" /> {c.alertas}</span>
                      )}
                    </div>
                    <p className="mt-1 line-clamp-1 text-[13px] font-semibold text-foreground">{c.nombre}</p>
                    <p className="line-clamp-1 text-[11px] text-muted-foreground">{c.razon_social || 'Sin razón social'}</p>
                  </div>
                  <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground transition-colors group-hover:text-primary" />
                </div>
                <div className="mt-3 flex items-center gap-1.5 text-[11px] text-muted-foreground"><MapPin className="h-3 w-3 shrink-0" /><span className="line-clamp-1">{c.direccion || 'Sin dirección'}</span></div>
                <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 border-t pt-3">
                  <Field label="Doctores" value={`${c.doctores}`} />
                  <Field label="Órdenes activas" value={`${c.ordenes_activas}`} />
                  <Field label="Última orden" value={fechaLab(c.ultima_orden)} />
                  <Field label="Saldo por cobrar" value={c.economia.visible ? money(c.economia.saldo) : <Restringido />} />
                </dl>
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  {c.canales.map((ch) => <CanalBadge key={ch} canal={ch} />)}
                  {c.economia.visible && <EstadoCobroBadge estado={c.economia.estado_cobro} />}
                  {/* AUD-73: lo por decidir no cuenta en el estado de cobro: se dice aparte. */}
                  {c.economia.visible && Number(c.economia.por_decidir) > 0 && <Badge tone="amber">Por decidir {money(c.economia.por_decidir)}</Badge>}
                </div>
                <div className="mt-3 flex items-center gap-2 border-t pt-3">
                  <Button size="sm" variant="outline" className="h-7 flex-1 gap-1.5 text-[11px]" onClick={(e) => { e.stopPropagation(); onOpenPortal(c.id); }}>
                    <LayoutDashboard className="h-3 w-3" /> Abrir portal
                  </Button>
                  <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground"><Building2 className="h-3 w-3" /> Cuenta matriz</span>
                </div>
              </div>
            ))}
          </div>
          <CargarMas lista={lista} />
        </div>
      )}

      <AltaClinica open={altaOpen} onOpenChange={setAltaOpen} perms={perms} opciones={opciones}
        onCreated={(id) => { lista.reload(); onChanged?.(); onOpenClinica(id); }} />
    </div>
  );
};

export default DirectorioClinicas;
