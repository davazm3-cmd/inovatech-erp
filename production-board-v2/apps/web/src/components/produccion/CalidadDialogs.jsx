import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Loader2, Wrench, XCircle } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { describeError } from '@/lib/api';
import { useApiQuery, useCommand } from '@/lib/useApi';
import {useConsultaLista} from '@/lib/useConsultaLista';
import {Input} from '@/components/ui/input';
import Paginacion from './Paginacion';
import ForzarBloqueoDialog from './ForzarBloqueoDialog';
import { stationLabel } from '@/lib/flow';
import { useSession } from '@/lib/session';
import { SEVERIDAD_NC, ORIGEN_RETRABAJO } from '@/lib/calidad';

// Se consulta al abrir el diálogo; una selección conserva su detalle al pasar de página.
function useUnidades(open, unitId) {
  const [q,setQ] = useState('');
  const pagina = useConsultaLista(open ? '/produccion/tablero' : null, {q,solo_incorporadas:true});
  const detalle = useApiQuery(open && unitId ? `/produccion/tablero/unidades/${unitId}` : null);
  return {pagina,q,setQ,units: (pagina.data?.items ?? []).filter(u => u.uuid && !u.delivered), unit: detalle.data?.unit ?? null,
    error: pagina.error ?? detalle.error};
}
const UnidadSelect = ({ selection, value, onChange, id }) => <div className="space-y-2">
  <Input aria-label="Buscar unidad de producción" placeholder="Buscar por UP, orden o paciente…" value={selection.q} onChange={e=>selection.setQ(e.target.value)} />
  <Select value={value} onValueChange={onChange}>
    <SelectTrigger id={id} className="h-9 text-xs"><SelectValue placeholder="Selecciona la unidad de producción" /></SelectTrigger>
    <SelectContent className="max-h-72">
      {[...selection.units, ...(selection.unit && !selection.units.some(u=>u.uuid===selection.unit.uuid) ? [selection.unit] : [])].map(u =>
        <SelectItem key={u.uuid} value={u.uuid}>{u.id} · {u.orderCode} · {u.tipo} · {stationLabel(u.station)}</SelectItem>)}
    </SelectContent>
  </Select>
  {selection.error && <p role="alert" className="text-xs text-red-700">{describeError(selection.error)}</p>}
  <Paginacion pagina={selection.pagina} />
</div>;

// Registrar una no conformidad fuera de una inspección (p. ej. detectada en otra estación).
export function RegistrarNcDialog({ open, onOpenChange, onDone }) {
  const { enviarComando } = useCommand();
  const cats = useApiQuery(open ? '/catalogos-tecnicos/categorias_nc' : null);
  const [unitId, setUnitId] = useState('');
  const selection = useUnidades(open,unitId);
  const [severity, setSeverity] = useState('menor');
  const [category, setCategory] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setUnitId(''); setSeverity('menor'); setCategory(''); setDescription(''); } }, [open]);
  const enviar = async () => {
    setBusy(true);
    try {
      const r = await enviarComando('/calidad/no-conformidades', { unit_id: unitId, severity, ...(category ? { category_code: category } : {}), description: description.trim() });
      toast.success(`No conformidad ${r.nc_code} registrada`);
      onOpenChange(false);
      onDone?.();
    } catch (e) {
      toast.error(describeError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><XCircle className="h-4 w-4 text-red-700" /> Registrar no conformidad</DialogTitle>
          <DialogDescription>Queda ligada a la UP y a su orden. No inicia retrabajo automáticamente.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          {/* H-50: cada etiqueta queda conectada a su control (htmlFor e id). */}
          <div className="grid gap-1.5"><Label className="text-xs" htmlFor="nc-unidad">Unidad de producción</Label><UnidadSelect id="nc-unidad" selection={selection} value={unitId} onChange={setUnitId} /></div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label className="text-xs" htmlFor="nc-severidad">Severidad</Label>
              <Select value={severity} onValueChange={setSeverity}>
                <SelectTrigger id="nc-severidad" className="h-9 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>{Object.entries(SEVERIDAD_NC).map(([k, v]) => <SelectItem key={k} value={k}>{v.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label className="text-xs" htmlFor="nc-categoria">Categoría</Label>
              <Select value={category} onValueChange={setCategory}>
                <SelectTrigger id="nc-categoria" className="h-9 text-xs"><SelectValue placeholder="Sin categoría" /></SelectTrigger>
                <SelectContent>{(cats.data?.items || []).map((c) => <SelectItem key={c.code} value={c.code}>{c.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid gap-1.5"><Label className="text-xs" htmlFor="nc-descripcion">Descripción</Label>
            <Textarea id="nc-descripcion" value={description} maxLength={4000} onChange={(e) => setDescription(e.target.value)} className="min-h-[72px] text-xs" placeholder="Describe la no conformidad detectada…" /></div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>Cancelar</Button>
          <Button variant="destructive" disabled={busy || !unitId || !description.trim()} onClick={enviar} className="gap-1.5">
            {busy && <Loader2 className="h-4 w-4 animate-spin" />} Registrar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// Crear un retrabajo explícito: la UP regresa a un paso anterior de SU ruta y su inspección se reinicia.
// AUD-103 (David, 2026-10-08): rehacer una unidad lista desde Calidad con su no conformidad no pide supervisión; sin no conformidad
// la pide (produccion.supervisar), y el diálogo lo avisa antes de enviar (el servidor lo vuelve a comprobar). AUD-104: si la unidad
// estaba en un envío abierto, el acuse dice de cuál salió.
const SIN_PRESET = {};
export function CrearRetrabajoDialog({ open, onOpenChange, preset, onDone, staff = [] }) {
  const { enviarComando } = useCommand();
  const { can } = useSession();
  const [unitId, setUnitId] = useState('');
  const selection = useUnidades(open,unitId);
  const [origin, setOrigin] = useState('no-conformidad');
  const [reason, setReason] = useState('');
  const [toNode, setToNode] = useState('');
  const [assigned, setAssigned] = useState('');
  const [busy, setBusy] = useState(false);
  // DEC-4: estación con equipo bloqueado; quien tiene produccion.supervisar la fuerza con un motivo desde este mismo diálogo.
  const [pedidoForzar, setPedidoForzar] = useState(null);
  // Al abrir (o cambiar el preset) el estado se ajusta durante el render, no en un efecto: con el efecto, el primer render
  // del diálogo abierto salía con la unidad vacía y mostraba un instante el aviso de «sin no conformidad».
  const apertura = open ? (preset ?? SIN_PRESET) : null;
  const [aperturaPrevia, setAperturaPrevia] = useState(null);
  if (apertura !== aperturaPrevia) {
    setAperturaPrevia(apertura);
    if (open) {
      setUnitId(preset?.unitId || '');
      setOrigin(preset?.ncId ? 'no-conformidad' : 'inspeccion');
      setReason(preset?.reason || '');
      setToNode('');
      setAssigned('');
    }
  }
  const unit = selection.unit;
  const anteriores = useMemo(() => (unit?.nodes || []).filter((n) => n.ordinal < unit.nodeOrdinal), [unit]);
  const conNc = !!preset?.ncId && origin === 'no-conformidad' && preset?.unitId === unitId;
  // CX-04: sin produccion.supervisar solo se crea el retrabajo de su no conformidad, en cualquier estado de la unidad.
  const supervisa = can('produccion.supervisar');
  const listaSinNc = !supervisa && !conNc;
  const origenes = ['no-conformidad', 'inspeccion', 'solicitud-clinica'].filter((k) => (k !== 'no-conformidad' || preset?.ncId) && (supervisa || k === 'no-conformidad'));
  const enviar = async (forzar = null) => {
    setBusy(true);
    try {
      const r = await enviarComando('/calidad/retrabajos', {
        unit_id: unitId, expected_revision: unit.revision, origin, reason: reason.trim(), to_node: Number(toNode),
        ...(preset?.ncId && origin === 'no-conformidad' ? { nonconformity_id: preset.ncId } : {}),
        ...(assigned ? { assigned_staff_id: assigned } : {}),
        ...(forzar ? { forzar_bloqueo: forzar } : {}),
      });
      const salida = (r.shipments || []).map((x) => `${x.shipment}${x.package ? ` (bulto ${x.package})` : ''}`).join(', ');
      toast.success(`Retrabajo ${r.rework_code} creado`, { description: `${unit.id} regresa a ${stationLabel(r.station)}${salida ? ` · sale del envío ${salida}` : ''}` });
      onOpenChange(false);
      onDone?.();
    } catch (e) {
      if (e.code === 'ESTACION_BLOQUEADA' && supervisa) setPedidoForzar({ detalle: describeError(e) });
      else toast.error(describeError(e));
      if (e.code === 'REVISION_CAMBIO') onDone?.();
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Wrench className="h-4 w-4 text-amber-700" /> Crear retrabajo</DialogTitle>
          <DialogDescription>La UP vuelve al paso elegido de su ruta; al regresar a Calidad se inspecciona de nuevo.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1.5"><Label className="text-xs">Unidad de producción</Label>
            <UnidadSelect selection={selection} value={unitId} onChange={(v) => { setUnitId(v); setToNode(''); }} /></div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label className="text-xs">Origen</Label>
              <Select value={origin} onValueChange={setOrigin} disabled={origenes.length < 2}>
                <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {origenes.map((k) => <SelectItem key={k} value={k}>{ORIGEN_RETRABAJO[k]}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label className="text-xs">Regresar al paso</Label>
              <Select value={toNode} onValueChange={setToNode} disabled={!unit}>
                <SelectTrigger className="h-9 text-xs"><SelectValue placeholder="Paso anterior de la ruta" /></SelectTrigger>
                <SelectContent>{anteriores.map((n) => <SelectItem key={n.ordinal} value={String(n.ordinal)}>{n.ordinal}. {n.label} · {stationLabel(n.station_code)}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
          {staff.length > 0 && (
            <div className="grid gap-1.5">
              <Label className="text-xs">Asignar a (opcional)</Label>
              <Select value={assigned} onValueChange={setAssigned}>
                <SelectTrigger className="h-9 text-xs"><SelectValue placeholder="Sin asignar" /></SelectTrigger>
                <SelectContent>{staff.filter((s) => s.active).map((s) => <SelectItem key={s.id} value={s.id}>{s.display_name} · {s.employee_code}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          )}
          <div className="grid gap-1.5"><Label className="text-xs">Motivo</Label>
            <Textarea value={reason} maxLength={2000} onChange={(e) => setReason(e.target.value)} className="min-h-[72px] text-xs" placeholder="Qué se debe corregir" /></div>
          {listaSinNc && (
            <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800" data-testid="retrabajo-lista-sin-nc">
              Sin la supervisión de producción, el retrabajo se crea solo desde la no conformidad de la unidad (Producción › No conformidades › Acciones › Crear retrabajo…; si aún no la tiene, regístrala ahí).
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>Cancelar</Button>
          <Button disabled={busy || !unit || !toNode || !reason.trim() || listaSinNc} onClick={() => enviar()} className="gap-1.5 bg-amber-600 hover:bg-amber-700">
            {busy && <Loader2 className="h-4 w-4 animate-spin" />} Crear retrabajo
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    <ForzarBloqueoDialog pedido={pedidoForzar} onResolver={(motivo) => { setPedidoForzar(null); if (motivo) enviar(motivo); }} />
    </>
  );
}
