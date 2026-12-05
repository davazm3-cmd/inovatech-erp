import { useEffect, useState } from 'react';
import { ArrowLeft, RotateCcw } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { stationLabel } from '@/lib/flow';
import { useSession } from '@/lib/session';
import { useApiQuery } from '@/lib/useApi';

// Catálogo de regresos (inteligencia de retrabajo). Solo "Retrabajo" cuenta
// como retrabajo en las métricas de flujo; los demás son movimientos de ruta.
export const RETURN_TYPES = [
  { id: 'retorno-operativo', label: 'Retorno operativo', rework: false },
  { id: 'retrabajo', label: 'Retrabajo', rework: true },
  { id: 'correccion-ubicacion', label: 'Corrección de ubicación', rework: false },
  { id: 'movimiento-excepcional', label: 'Movimiento excepcional', rework: false },
];

// Las causas de regreso las define el laboratorio en Configuración › Estaciones y rutas › «Causas de regreso de estación»
// (catálogo técnico `causas_retorno`, decisión de David 2026-12-04: conectar el catálogo). «Otro» permite escribir la causa.
export const CAUSA_OTRO = 'Otro';

// Devolver una Unidad de Producción a un paso anterior de SU ruta registrando tipo y causa. El regreso queda en
// la línea de tiempo y, si es retrabajo, crea el registro de retrabajo en Calidad. «Movimiento excepcional» exige
// permiso de supervisión (el servidor lo vuelve a comprobar).
const ReturnStationDialog = ({ unit, open, onOpenChange, onConfirm }) => {
  const { can } = useSession();
  const [stationId, setStationId] = useState('');
  const [tipo, setTipo] = useState('');
  const [causa, setCausa] = useState('');
  const [nota, setNota] = useState('');
  const causasCatalogo = useApiQuery(open ? '/catalogos-tecnicos/causas_retorno' : null);

  useEffect(() => {
    if (open) {
      setStationId('');
      setTipo('');
      setCausa('');
      setNota('');
    }
  }, [open, unit?.id]);

  if (!unit) return null;
  const earlier = (unit.nodes || []).filter((n) => n.ordinal < unit.nodeOrdinal);
  const tipos = RETURN_TYPES.filter((t) => t.id !== 'movimiento-excepcional' || can('produccion.supervisar'));
  const causas = [...new Set((causasCatalogo.data?.items ?? []).map((c) => c.label).filter((l) => l !== CAUSA_OTRO)), CAUSA_OTRO];
  const sinCausasDelLaboratorio = Boolean(causasCatalogo.data) && causas.length === 1;
  const ready = stationId && tipo && causa && (causa !== CAUSA_OTRO || nota.trim());

  const confirm = () => {
    if (!ready) return;
    onConfirm({ toNode: Number(stationId), tipo, causa: causa === CAUSA_OTRO ? nota.trim().slice(0, 500) : causa, nota: causa === CAUSA_OTRO ? null : nota.trim() });
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <RotateCcw className="h-4 w-4 text-orange-700" />
            Regresar a estación
          </DialogTitle>
          <DialogDescription>
            Devolver <span className="font-mono font-semibold text-foreground">{unit.id}</span> ({unit.tipo} · {unit.paciente})
            a una estación anterior. Se registra la causa del regreso.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="ret-station" className="text-xs">Regresar a:</Label>
            <Select value={stationId} onValueChange={setStationId}>
              <SelectTrigger id="ret-station" className="bg-card">
                <SelectValue placeholder="Pasos anteriores de la ruta" />
              </SelectTrigger>
              <SelectContent>
                {earlier.map((n) => (
                  <SelectItem key={n.ordinal} value={String(n.ordinal)}>
                    {n.ordinal}. {n.label} · {stationLabel(n.station_code)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="ret-type" className="text-xs">Tipo de regreso:</Label>
            <Select value={tipo} onValueChange={setTipo}>
              <SelectTrigger id="ret-type" className="bg-card">
                <SelectValue placeholder="Selecciona el tipo de regreso" />
              </SelectTrigger>
              <SelectContent>
                {tipos.map((t) => (
                  <SelectItem key={t.id} value={t.id}>{t.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="ret-cause" className="text-xs">Causa:</Label>
            <Select value={causa} onValueChange={setCausa}>
              <SelectTrigger id="ret-cause" className="bg-card">
                <SelectValue placeholder="Lista de causas" />
              </SelectTrigger>
              <SelectContent>
                {causas.map((c) => (
                  <SelectItem key={c} value={c}>{c}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {causasCatalogo.error && (
              <p className="text-[11px] text-amber-700" role="status">No se pudieron cargar las causas; elige «Otro» y escribe la causa.</p>
            )}
            {sinCausasDelLaboratorio && (
              <p className="text-[11px] text-amber-700" data-testid="ret-causas-vacias">
                El laboratorio aún no define causas de regreso en Configuración; elige «Otro» y escribe la causa.
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="ret-note" className="text-xs">{causa === CAUSA_OTRO ? 'Causa (obligatoria):' : 'Detalle (opcional):'}</Label>
            <Textarea id="ret-note" value={nota} maxLength={causa === CAUSA_OTRO ? 500 : 2000} onChange={(e) => setNota(e.target.value)} rows={2} placeholder="Describe brevemente" className="bg-card text-sm" />
          </div>

          <p className="rounded-lg border bg-muted/50 px-3 py-2 text-[11px] text-muted-foreground">
            El regreso quedará registrado en la línea de tiempo de la Unidad de Producción.
            {tipo === 'retrabajo' && ' Un retrabajo crea su registro en Calidad y la inspección se repite al volver.'}
          </p>
        </div>

        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button className="gap-1.5 bg-orange-600 hover:bg-orange-700" disabled={!ready} onClick={confirm}>
            <ArrowLeft className="h-4 w-4" /> Confirmar regreso
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default ReturnStationDialog;
