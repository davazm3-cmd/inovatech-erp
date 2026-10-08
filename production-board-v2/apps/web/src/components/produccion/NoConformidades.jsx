import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { SearchX, FileWarning, Filter, Plus, XCircle, ArrowUpRight, MoreHorizontal, Wrench } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { useApiQuery, useCommand } from '@/lib/useApi';
import { describeError } from '@/lib/api';
import { SEVERIDAD_NC, ESTADO_NC, TONE_BADGE, fmtFecha } from '@/lib/calidad';
import { EmptyState, LoadingState, ErrorState } from './StateViews';
import { RegistrarNcDialog, CrearRetrabajoDialog } from './CalidadDialogs';

const toneBadge = (tone) => TONE_BADGE[tone] || TONE_BADGE.slate;

// No conformidades reales (registradas al rechazar una inspección o de forma explícita). Transiciones:
// abierta ⇄ en revisión → cerrada (con resolución). El contador de la barra = UP activas con NC pendiente.
// AUD-10 (David, 2026-10-06; H-98): al cancelar una orden sus no conformidades se cierran solas con «Orden cancelada»; Calidad
// reabre una cerrada con motivo (cerrada → abierta), y la fila dice quién, cuándo y por qué la reabrió.
const NoConformidades = ({ model, externalStatus, onClearFilter, contador, canRegister, canManage, canRework, onChanged }) => {
  const { enviarComando } = useCommand();
  const ncs = useApiQuery('/calidad/no-conformidades');
  const personal = useApiQuery(canRework ? '/produccion/personal' : null);
  const [status, setStatus] = useState('pendientes');
  const [severity, setSeverity] = useState('all');
  const [q, setQ] = useState('');
  const [nueva, setNueva] = useState(false);
  const [cerrar, setCerrar] = useState(null);
  const [resolucion, setResolucion] = useState('');
  const [retrabajo, setRetrabajo] = useState(null);
  const [reabrir, setReabrir] = useState(null);
  const [motivo, setMotivo] = useState('');
  const lista = useMemo(() => ncs.data?.items || [], [ncs.data]);
  const activas = useMemo(() => (model?.units || []).filter((u) => u.uuid && !u.delivered), [model]);

  const filtered = useMemo(() => {
    const query = q.trim().toLowerCase();
    return lista.filter((nc) => {
      if (externalStatus === 'abierta' && nc.status === 'cerrada') return false;
      if (status === 'pendientes' && nc.status === 'cerrada') return false;
      if (status !== 'all' && status !== 'pendientes' && nc.status !== status) return false;
      if (severity !== 'all' && nc.severity !== severity) return false;
      if (query) return [nc.code, nc.folio, nc.unit_code, nc.description].some((v) => String(v || '').toLowerCase().includes(query));
      return true;
    });
  }, [lista, status, severity, q, externalStatus]);

  const recargar = () => { ncs.reload(); onChanged?.(); };
  const cambiar = async (nc, nuevoEstado, resolution = null) => {
    try {
      await enviarComando(`/calidad/no-conformidades/${nc.id}/estado`, { expected_revision: nc.revision, status: nuevoEstado, resolution });
      toast.success(`${nc.code}: ${ESTADO_NC[nuevoEstado].label.toLowerCase()}`);
      recargar();
      return true;
    } catch (e) {
      toast.error(describeError(e));
      if (e.code === 'REVISION_CAMBIO') recargar();
      return false;
    }
  };

  const reabrirNc = async () => {
    try {
      await enviarComando(`/calidad/no-conformidades/${reabrir.id}/reapertura`, { expected_revision: reabrir.revision, reason: motivo.trim() });
      toast.success(`${reabrir.code}: reabierta`);
      setReabrir(null);
      recargar();
    } catch (e) {
      toast.error(describeError(e));
      if (e.code === 'REVISION_CAMBIO') recargar();
    }
  };

  if (ncs.loading && !ncs.data) return <LoadingState label="Cargando no conformidades…" />;
  if (ncs.error) return <ErrorState description={describeError(ncs.error)} onRetry={ncs.reload} />;

  const pendientes = lista.filter((nc) => nc.status !== 'cerrada');
  const upConPendiente = new Set(pendientes.filter((nc) => activas.some((u) => u.uuid === nc.unit_id)).map((nc) => nc.unit_id)).size;
  const cuadra = contador == null || contador === upConPendiente;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <div className="flex items-center gap-2">
          <XCircle className="h-4 w-4 text-red-500" />
          <h2 className="text-sm font-semibold">No conformidades</h2>
          <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">{filtered.length}</span>
          {externalStatus === 'abierta' && (
            <span className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-accent px-2 py-0.5 text-[10px] font-medium text-primary">
              Abiertas
              {onClearFilter && <button type="button" onClick={onClearFilter} className="transition-colors hover:text-primary/70" aria-label="Quitar filtro del resumen">×</button>}
            </span>
          )}
        </div>
        {canRegister && (
          <Button variant="outline" size="sm" className="h-7 gap-1.5 text-xs" onClick={() => setNueva(true)}>
            <Plus className="h-3.5 w-3.5" /> Registrar
          </Button>
        )}
      </div>

      <div className={cn('shrink-0 border-b px-4 py-1.5 text-[11px] sm:px-5', cuadra ? 'bg-emerald-50/50 text-emerald-800' : 'bg-amber-50 text-amber-900')}>
        <span className="font-mono font-semibold">{upConPendiente}</span> UP en flujo con no conformidad pendiente ·
        <span className="ml-1 font-mono font-semibold">{pendientes.length}</span> registro(s) pendientes (abiertas + en revisión).
        {!cuadra && ` El indicador del tablero (${contador}) se actualizará con la próxima lectura.`}
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-muted/20 px-4 py-2.5 sm:px-5">
        <Filter className="h-3.5 w-3.5 text-muted-foreground" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por NC, orden, UP o descripción…" className="h-8 w-full max-w-xs text-xs" />
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger className="h-8 w-[170px] text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="pendientes">Pendientes de resolver</SelectItem>
            <SelectItem value="all">Todos los estados (incluye cerradas)</SelectItem>
            {Object.entries(ESTADO_NC).map(([k, v]) => <SelectItem key={k} value={k}>{v.label}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={severity} onValueChange={setSeverity}>
          <SelectTrigger className="h-8 w-[140px] text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Toda severidad</SelectItem>
            {Object.entries(SEVERIDAD_NC).map(([k, v]) => <SelectItem key={k} value={k}>{v.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={lista.length === 0 ? FileWarning : SearchX}
          title={lista.length === 0 ? 'Sin no conformidades registradas' : 'Ninguna NC coincide con los filtros'}
          description={lista.length === 0 ? 'Los rechazos de inspección aparecerán aquí como no conformidades, sin iniciar retrabajo automáticamente.' : 'Ajusta la búsqueda o los filtros para ver más registros.'}
        />
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:px-5">
          <div className="divide-y rounded-lg border bg-card">
            {filtered.map((nc) => {
              const unit = activas.find((u) => u.uuid === nc.unit_id);
              const acciones = [
                canManage && nc.status === 'abierta' && { label: 'Pasar a revisión', run: () => cambiar(nc, 'en_revision') },
                canManage && nc.status === 'en_revision' && { label: 'Reabrir', run: () => cambiar(nc, 'abierta') },
                canManage && nc.status !== 'cerrada' && { label: 'Cerrar con resolución…', run: () => { setCerrar(nc); setResolucion(''); } },
                canManage && nc.status === 'cerrada' && { label: 'Reabrir con motivo…', run: () => { setReabrir(nc); setMotivo(''); } },
                canRework && nc.status !== 'cerrada' && !nc.rework_code && unit && { label: 'Crear retrabajo…', icon: Wrench, run: () => setRetrabajo({ unitId: nc.unit_id, ncId: nc.id, reason: nc.description }) },
              ].filter(Boolean);
              return (
                <div key={nc.id} className="px-4 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-foreground">{nc.code}</span>
                    <span className="text-[11px] text-muted-foreground">·</span>
                    <span className="font-mono text-[11px] text-muted-foreground">{nc.folio}</span>
                    <span className="text-[11px] text-muted-foreground">· {nc.unit_code}</span>
                    <div className="ml-auto flex items-center gap-1.5">
                      <span className={cn('rounded-full border px-2 py-0.5 text-[10px] font-medium', toneBadge(SEVERIDAD_NC[nc.severity]?.tone))}>{SEVERIDAD_NC[nc.severity]?.label}</span>
                      <span className={cn('rounded-full border px-2 py-0.5 text-[10px] font-medium', toneBadge(ESTADO_NC[nc.status]?.tone))}>{ESTADO_NC[nc.status]?.label}</span>
                      {acciones.length > 0 && (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button className="flex h-7 w-7 items-center justify-center rounded-md border bg-card text-muted-foreground hover:bg-muted" aria-label={`Acciones para ${nc.code}`}><MoreHorizontal className="h-4 w-4" /></button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            {acciones.map((a) => <DropdownMenuItem key={a.label} onSelect={a.run}>{a.icon && <a.icon className="h-4 w-4" />}{a.label}</DropdownMenuItem>)}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}
                    </div>
                  </div>
                  <p className="mt-1.5 text-[13px] text-foreground/90">{nc.description}</p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                    <span>Detectada por {nc.detected_by}</span>
                    <span>· Estación {nc.station_label}</span>
                    <span>· {fmtFecha(nc.created_at)}</span>
                    {nc.category_code && <span>· Categoría {nc.category_code}</span>}
                    {nc.rework_code ? (
                      <span className="inline-flex items-center gap-1 text-blue-600"><ArrowUpRight className="h-3 w-3" /> Retrabajo {nc.rework_code}</span>
                    ) : (
                      <span className="text-muted-foreground/70">Sin retrabajo asociado</span>
                    )}
                    {nc.status === 'cerrada' && <span>· Cerrada por {nc.closed_by} el {fmtFecha(nc.closed_at)}</span>}
                    {nc.order_cancelled && <span className="font-medium text-slate-700" data-testid={`nc-orden-cancelada-${nc.code}`}>· Orden cancelada</span>}
                  </div>
                  {nc.resolution && <p className="mt-1 text-[11px] text-emerald-800">Resolución: {nc.resolution}</p>}
                  {nc.reopened_at && (
                    <p className="mt-1 text-[11px] text-amber-800" data-testid={`nc-reabierta-${nc.code}`}>
                      Reabierta por {nc.reopened_by} el {fmtFecha(nc.reopened_at)}: {nc.reopen_reason}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      <RegistrarNcDialog open={nueva} onOpenChange={setNueva} units={activas} onDone={recargar} />
      <CrearRetrabajoDialog open={!!retrabajo} onOpenChange={(o) => !o && setRetrabajo(null)} units={activas} preset={retrabajo} staff={personal.data?.items || []} onDone={recargar} />
      <Dialog open={!!cerrar} onOpenChange={(o) => !o && setCerrar(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Cerrar {cerrar?.code}</DialogTitle>
            <DialogDescription>Registra cómo se resolvió. El cierre queda firmado con tu usuario y no se puede editar.</DialogDescription>
          </DialogHeader>
          <Textarea value={resolucion} maxLength={4000} onChange={(e) => setResolucion(e.target.value)} className="min-h-[90px] text-xs" placeholder="Resolución" />
          <DialogFooter>
            <Button variant="outline" onClick={() => setCerrar(null)}>Cancelar</Button>
            <Button disabled={!resolucion.trim()} onClick={async () => { if (await cambiar(cerrar, 'cerrada', resolucion.trim())) setCerrar(null); }}>Cerrar no conformidad</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={!!reabrir} onOpenChange={(o) => !o && setReabrir(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Reabrir {reabrir?.code}</DialogTitle>
            <DialogDescription>
              La no conformidad vuelve a quedar abierta, sin resolución. Su resolución anterior{reabrir?.resolution ? ` («${reabrir.resolution}»)` : ''} queda
              en la bitácora junto con tu motivo.
            </DialogDescription>
          </DialogHeader>
          <Textarea value={motivo} maxLength={1000} onChange={(e) => setMotivo(e.target.value)} className="min-h-[90px] text-xs" placeholder="Motivo (obligatorio)"
            aria-label="Motivo de la reapertura" />
          <DialogFooter>
            <Button variant="outline" onClick={() => setReabrir(null)}>Cancelar</Button>
            <Button disabled={!motivo.trim()} onClick={reabrirNc}>Reabrir no conformidad</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default NoConformidades;
