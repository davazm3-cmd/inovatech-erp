import { useState } from 'react';
import { ChevronDown, Filter, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { ErrorState, LoadingState, NativeSelect, RestrictedState, fechaHora, mensajeError, usePaginado } from './shared';

// Registro de auditoría (append-only, auditoria.leer): filtros por módulo, entidad, acción, usuario y fechas (zona del
// laboratorio) con paginación por cursor. El detalle es el resumen cerrado que guarda cada comando.
const VACIO = { modulo: '', entidad: '', accion: '', actor: '', desde: '', hasta: '' };
export const humano = (t) => (t ? t.charAt(0).toUpperCase() + t.slice(1).replace(/_/g, ' ') : '—');
const MODULOS = {
  configuracion: 'Configuración', calidad: 'Calidad', produccion: 'Producción', orden: 'Órdenes', ordenes: 'Órdenes', finanzas: 'Finanzas',
  dentistas: 'Dentistas', inventario: 'Inventario', inventarios: 'Inventarios', logistica: 'Logística', equipos: 'Equipos', destajo: 'Destajo',
  nomina: 'Nómina', inteligencia: 'Inteligencia', archivos: 'Archivos',
};
export const modulo = (m) => MODULOS[m] ?? humano(m);

export function AuditoriaView() {
  const [filtros, setFiltros] = useState(VACIO);
  const [aplicados, setAplicados] = useState(VACIO);
  const [abierto, setAbierto] = useState(null);
  const params = new URLSearchParams(Object.entries(aplicados).filter(([, v]) => v));
  params.set('limit', '50');
  const lista = usePaginado(`/configuracion/auditoria?${params}`);
  const opciones = lista.extra?.opciones ?? { modulos: [], entidades: [], acciones: [], actores: [] };
  const tz = lista.extra?.laboratory_timezone;
  const rangoInvalido = filtros.desde && filtros.hasta && filtros.desde > filtros.hasta;
  const set = (k) => (e) => setFiltros((f) => ({ ...f, [k]: e.target.value }));

  if (lista.error && !lista.items.length) {
    if (lista.error.status === 403) return <RestrictedState compact description="Consultar la auditoría requiere el permiso de auditoría." />;
    return <ErrorState compact description={mensajeError(lista.error)} onRetry={lista.recargar} />;
  }
  return (
    <div className="pb-3">
      <form
        className="grid gap-2 px-1 pb-3 pt-2 sm:grid-cols-3 lg:grid-cols-6"
        onSubmit={(e) => { e.preventDefault(); if (!rangoInvalido) { setAbierto(null); setAplicados(filtros); } }}
        aria-label="Filtros de auditoría"
      >
        <NativeSelect value={filtros.modulo} onChange={set('modulo')} aria-label="Módulo">
          <option value="">Todos los módulos</option>
          {opciones.modulos.map((m) => <option key={m} value={m}>{modulo(m)}</option>)}
        </NativeSelect>
        <NativeSelect value={filtros.entidad} onChange={set('entidad')} aria-label="Entidad">
          <option value="">Todas las entidades</option>
          {opciones.entidades.map((m) => <option key={m} value={m}>{humano(m)}</option>)}
        </NativeSelect>
        <NativeSelect value={filtros.accion} onChange={set('accion')} aria-label="Acción">
          <option value="">Todas las acciones</option>
          {opciones.acciones.map((m) => <option key={m} value={m}>{humano(m)}</option>)}
        </NativeSelect>
        <NativeSelect value={filtros.actor} onChange={set('actor')} aria-label="Usuario">
          <option value="">Todos los usuarios</option>
          {opciones.actores.map((a) => <option key={a.id} value={a.id}>{a.display_name}</option>)}
        </NativeSelect>
        <Input type="date" value={filtros.desde} onChange={set('desde')} aria-label="Desde" className="h-8 text-xs" />
        <Input type="date" value={filtros.hasta} onChange={set('hasta')} aria-label="Hasta" className={cn('h-8 text-xs', rangoInvalido && 'border-red-400')} />
        <div className="flex items-center gap-2 sm:col-span-3 lg:col-span-6">
          <Button type="submit" size="sm" className="h-7 gap-1.5 text-[11px]" disabled={rangoInvalido}><Filter className="h-3 w-3" /> Aplicar filtros</Button>
          <Button type="button" size="sm" variant="ghost" className="h-7 gap-1.5 text-[11px]" onClick={() => { setFiltros(VACIO); setAplicados(VACIO); setAbierto(null); }}>
            <RotateCcw className="h-3 w-3" /> Quitar filtros
          </Button>
          {rangoInvalido && <span className="text-[10px] text-red-700">La fecha inicial es posterior a la final.</span>}
          <span className="ml-auto text-[10px] text-muted-foreground">Registro de solo lectura · horas en {tz ?? 'la zona del laboratorio'}</span>
        </div>
      </form>
      {lista.loading && !lista.items.length ? <LoadingState compact label="Cargando auditoría…" /> : !lista.items.length ? (
        <p className="py-6 text-center text-[11px] text-muted-foreground">Sin registros para estos filtros.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-[12px]">
            <thead>
              <tr className="border-b text-[10px] uppercase tracking-wide text-muted-foreground">
                <th className="px-3 py-2 font-semibold">Fecha y hora</th><th className="px-3 py-2 font-semibold">Usuario</th>
                <th className="px-3 py-2 font-semibold">Acción</th><th className="px-3 py-2 font-semibold">Módulo</th><th className="w-8" />
              </tr>
            </thead>
            <tbody className="divide-y">
              {lista.items.map((r) => (
                <FilaAuditoria key={r.id} r={r} tz={tz} abierto={abierto === r.id} onToggle={() => setAbierto((a) => (a === r.id ? null : r.id))} />
              ))}
            </tbody>
          </table>
        </div>
      )}
      {lista.next && (
        <div className="flex justify-center pt-2">
          <Button size="sm" variant="outline" className="h-7 text-[11px]" disabled={lista.loading} onClick={lista.cargarMas}>{lista.loading ? 'Cargando…' : 'Cargar más'}</Button>
        </div>
      )}
    </div>
  );
}

function FilaAuditoria({ r, tz, abierto, onToggle }) {
  return (
    <>
      <tr className="transition-colors hover:bg-muted/20">
        <td className="whitespace-nowrap px-3 py-2 align-top font-mono text-[11px] text-muted-foreground">{fechaHora(r.occurred_at, tz)}</td>
        <td className="px-3 py-2 align-top font-medium text-foreground">{r.actor_name}</td>
        <td className="px-3 py-2 align-top text-foreground/80">{humano(r.action)}<span className="ml-1 text-[10px] text-muted-foreground">· {humano(r.entity)}</span></td>
        <td className="px-3 py-2 align-top">
          <span className="inline-flex rounded-full border border-border bg-muted/40 px-2 py-0.5 text-[10px] text-muted-foreground">{modulo(r.module)}</span>
        </td>
        <td className="px-1 py-2 align-top">
          <button type="button" onClick={onToggle} aria-expanded={abierto} aria-label={`Detalle de ${humano(r.action)}`} className="flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-muted">
            <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', abierto && 'rotate-180')} />
          </button>
        </td>
      </tr>
      {abierto && (
        <tr className="bg-muted/20">
          <td colSpan={5} className="px-3 py-2">
            <dl className="grid gap-x-4 gap-y-1 text-[11px] sm:grid-cols-[8rem_1fr]">
              <dt className="text-muted-foreground">Registro</dt><dd className="font-mono">{r.entity}{r.entity_id ? ` · ${r.entity_id}` : ''}</dd>
              <dt className="text-muted-foreground">Operación</dt><dd className="font-mono">{r.operation_id ?? '—'}</dd>
              <dt className="text-muted-foreground">Detalle</dt>
              <dd><pre className="max-h-48 overflow-auto rounded bg-background p-2 font-mono text-[10px] leading-relaxed">{JSON.stringify(r.data, null, 2)}</pre></dd>
            </dl>
          </td>
        </tr>
      )}
    </>
  );
}
