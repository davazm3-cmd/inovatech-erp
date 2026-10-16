import {useConsultaLista} from '@/lib/useConsultaLista';
import Paginacion from './Paginacion';
import RetrabajosResumen from './RetrabajosResumen';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Wrench, SearchX, Filter, Plus, ArrowUpRight, Undo2, MoreHorizontal } from 'lucide-react';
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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { describeError } from '@/lib/api';
import { useApiQuery, useCommand } from '@/lib/useApi';
import { ESTADO_RETRABAJO, ORIGEN_RETRABAJO, TONE_BADGE, fmtFechaHora } from '@/lib/calidad';
import { EmptyState, LoadingState, ErrorState } from './StateViews';
import { CrearRetrabajoDialog } from './CalidadDialogs';

const toneBadge = (tone) => TONE_BADGE[tone] || TONE_BADGE.slate;

// Retrabajos reales. Crear uno regresa la UP a un paso anterior de su ruta; se completa solo al salir de la estación
// del retrabajo (o manualmente aquí). El consumo de material de cada retrabajo se registra en Inventarios.
const Retrabajos = ({ model, externalStatus, onClearFilter, canCreate, canUpdate, onChanged }) => {
  const { enviarComando } = useCommand();
  const [status, setStatus] = useState('all');
  const [origin, setOrigin] = useState('all');
  const [q, setQ] = useState('');
  const pagina = useConsultaLista('/calidad/retrabajos', {estado: status, origen: origin, q, solo_pendientes: externalStatus === 'activos'});
  const reworks = {...pagina, reload: pagina.refresh};
  const [nuevo, setNuevo] = useState(false);
  const personal = useApiQuery(canCreate ? '/produccion/personal' : null);
  const lista = useMemo(() => reworks.data?.items || [], [reworks.data]);
  const activas = useMemo(() => (model?.units || []).filter((u) => u.uuid && !u.delivered), [model]);

  const filtered = lista;

  const cambiar = async (r, nuevoEstado) => {
    try {
      await enviarComando(`/calidad/retrabajos/${r.id}/estado`, { expected_revision: r.revision, status: nuevoEstado });
      toast.success(`${r.code}: ${ESTADO_RETRABAJO[nuevoEstado].label.toLowerCase()}`);
    } catch (e) {
      toast.error(describeError(e));
    } finally {
      reworks.reload();
      onChanged?.();
    }
  };

  if (reworks.loading && !reworks.data) return <LoadingState label="Cargando retrabajos…" />;
  if (reworks.error) return <ErrorState description={describeError(reworks.error)} onRetry={reworks.reload} />;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <RetrabajosResumen resumen={reworks.data?.retrabajos} repeticiones={reworks.data?.repeticiones} model={model} />
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <div className="flex items-center gap-2">
          <Wrench className="h-4 w-4 text-primary" />
          <h2 className="text-sm font-semibold">Retrabajos</h2>
          <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">{reworks.data?.total ?? 0}</span>
          {externalStatus === 'activos' && (
            <span className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-accent px-2 py-0.5 text-[10px] font-medium text-primary">
              Activos
              {onClearFilter && <button type="button" onClick={onClearFilter} className="transition-colors hover:text-primary/70" aria-label="Quitar filtro del resumen">×</button>}
            </span>
          )}
        </div>
        {canCreate && (
          <Button variant="outline" size="sm" className="h-7 gap-1.5 text-xs" onClick={() => setNuevo(true)}>
            <Plus className="h-3.5 w-3.5" /> Crear retrabajo
          </Button>
        )}
      </div>

      <div className="flex shrink-0 items-start gap-2 border-b bg-muted/20 px-4 py-2 text-[11px] text-muted-foreground sm:px-5">
        <Undo2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <p>
          Los retrabajos son una decisión independiente. Rechazar una inspección <strong>no</strong> crea un retrabajo; un regreso de tipo
          «Retrabajo» desde el tablero sí lo registra (origen «Regreso desde el tablero»).
        </p>
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-muted/20 px-4 py-2.5 sm:px-5">
        <Filter className="h-3.5 w-3.5 text-muted-foreground" />
        <Input aria-label="Buscar retrabajos" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por RT, orden, UP o motivo…" className="h-8 w-full max-w-xs text-xs" />
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger className="h-8 w-[150px] text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos los estados</SelectItem>
            {Object.entries(ESTADO_RETRABAJO).map(([k, v]) => <SelectItem key={k} value={k}>{v.label}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={origin} onValueChange={setOrigin}>
          <SelectTrigger className="h-8 w-[180px] text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todo origen</SelectItem>
            {Object.entries(ORIGEN_RETRABAJO).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={reworks.data?.retrabajos?.total === 0 ? Wrench : SearchX}
          title={reworks.data?.retrabajos?.total === 0 ? 'Sin retrabajos registrados' : 'Ningún retrabajo coincide con los filtros'}
          description={reworks.data?.retrabajos?.total === 0 ? 'Los retrabajos se crean de forma explícita, desde una no conformidad, una inspección o una solicitud clínica.' : 'Ajusta la búsqueda o los filtros para ver más registros.'}
        />
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:px-5">
          <div className="divide-y rounded-lg border bg-card">
            {filtered.map((r) => (
              <div key={r.id} className="px-4 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-semibold text-foreground">{r.code}</span>
                  <span className="text-[11px] text-muted-foreground">·</span>
                  <span className="font-mono text-[11px] text-muted-foreground">{r.folio}</span>
                  <span className="text-[11px] text-muted-foreground">· {r.unit_code}</span>
                  <div className="ml-auto flex items-center gap-1.5">
                    <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-medium text-slate-600">{ORIGEN_RETRABAJO[r.origin] || r.origin}</span>
                    <span className={cn('rounded-full border px-2 py-0.5 text-[10px] font-medium', toneBadge(ESTADO_RETRABAJO[r.status]?.tone))}>{ESTADO_RETRABAJO[r.status]?.label}</span>
                    {canUpdate && r.status !== 'completado' && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button className="flex h-7 w-7 items-center justify-center rounded-md border bg-card text-muted-foreground hover:bg-muted" aria-label={`Acciones para ${r.code}`}><MoreHorizontal className="h-4 w-4" /></button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          {r.status === 'pendiente' && <DropdownMenuItem onSelect={() => cambiar(r, 'en_proceso')}>Iniciar</DropdownMenuItem>}
                          <DropdownMenuItem onSelect={() => cambiar(r, 'completado')}>Marcar completado</DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </div>
                </div>
                <p className="mt-1.5 text-[13px] text-foreground/90">{r.reason}</p>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                  <span>Estación {r.station_label}</span>
                  <span>· Asignado a {r.assigned_to || 'sin asignar'}</span>
                  <span>· Creado {fmtFechaHora(r.created_at)} por {r.created_by}</span>
                  {r.nc_code && <span className="inline-flex items-center gap-1 text-red-700"><ArrowUpRight className="h-3 w-3" /> Desde {r.nc_code}</span>}
                  {r.completed_at && <span>· Completado {fmtFechaHora(r.completed_at)}</span>}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      <Paginacion pagina={pagina} />
      <CrearRetrabajoDialog open={nuevo} onOpenChange={setNuevo} units={activas} preset={null} staff={personal.data?.items || []} onDone={() => { reworks.reload(); onChanged?.(); }} />
    </div>
  );
};

export default Retrabajos;
