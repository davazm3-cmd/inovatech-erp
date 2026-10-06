import { useEffect, useState } from 'react';
import { AlertCircle, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useCommand } from '@/lib/useApi';
import { describeError } from '@/lib/api';
import { METODO_PAGO, dinero } from './formato';

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const ISO = /^\d{4}-\d{2}-\d{2}$/;
// Propuesta de la siguiente quincena (solo sugerencia de captura: la periodicidad es decisión del laboratorio).
function propuesta(ultimoHasta, hoy) {
  const base = ultimoHasta ? new Date(Date.parse(`${ultimoHasta}T00:00:00Z`) + 86400000) : new Date(Date.parse(`${hoy}T00:00:00Z`));
  const y = base.getUTCFullYear(), m = base.getUTCMonth(), d = base.getUTCDate();
  const ultimoDia = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const pad = (n) => String(n).padStart(2, '0');
  const primera = d <= 15;
  return {
    desde: `${y}-${pad(m + 1)}-${pad(d)}`,
    hasta: `${y}-${pad(m + 1)}-${pad(primera ? 15 : ultimoDia)}`,
    etiqueta: `${primera ? '1ª' : '2ª'} quincena · ${MESES[m]} ${y}`,
  };
}

const ErrorLinea = ({ error }) => (error ? (
  <p className="flex items-start gap-1.5 rounded-md bg-red-50 px-3 py-2 text-xs text-red-700" role="alert">
    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {error}
  </p>
) : null);

export function AbrirPeriodoDialog({ open, onOpenChange, ultimoHasta, hoy, onSaved }) {
  const [form, setForm] = useState(() => propuesta(ultimoHasta, hoy));
  const [error, setError] = useState('');
  const { run, busy } = useCommand();
  useEffect(() => { if (open) { setForm(propuesta(ultimoHasta, hoy)); setError(''); } }, [open, ultimoHasta, hoy]);
  const guardar = async () => {
    if (!ISO.test(form.desde) || !ISO.test(form.hasta)) { setError('Captura las fechas en formato AAAA-MM-DD.'); return; }
    if (form.hasta < form.desde) { setError('La fecha final es anterior a la inicial.'); return; }
    if (!form.etiqueta.trim()) { setError('La etiqueta es obligatoria.'); return; }
    const r = await run('/nomina/periodos', { desde: form.desde, hasta: form.hasta, etiqueta: form.etiqueta.trim() },
      { success: (x) => `Periodo ${x.period_code} abierto`, onError: (e) => setError(describeError(e)) });
    if (r) { onOpenChange(false); onSaved?.(r); }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-base">Abrir periodo de nómina</DialogTitle>
          <DialogDescription className="text-xs">
            Un solo periodo en curso a la vez; empieza después del último registrado. Incluirá toda participación con trabajo
            hasta su fecha final que no esté liquidada (las tardías de periodos anteriores también).
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3 text-xs">
          <div className="grid gap-1.5"><Label className="text-xs">Desde</Label>
            <Input type="date" value={form.desde} onChange={(e) => setForm({ ...form, desde: e.target.value })} className="h-8 text-xs" aria-label="Desde" /></div>
          <div className="grid gap-1.5"><Label className="text-xs">Hasta</Label>
            <Input type="date" value={form.hasta} onChange={(e) => setForm({ ...form, hasta: e.target.value })} className="h-8 text-xs" aria-label="Hasta" /></div>
          <div className="col-span-2 grid gap-1.5"><Label className="text-xs">Etiqueta</Label>
            <Input value={form.etiqueta} maxLength={80} onChange={(e) => setForm({ ...form, etiqueta: e.target.value })} className="h-8 text-xs" aria-label="Etiqueta" /></div>
        </div>
        <ErrorLinea error={error} />
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)} disabled={busy}>Cancelar</Button>
          <Button size="sm" onClick={guardar} disabled={busy} className="gap-1.5">{busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Abrir periodo</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// Registro manual del pago (sin banco ni timbrado): el importe lo fija el servidor con el total aprobado.
export function PagoDialog({ open, onOpenChange, periodo, empleados = [], hoy, onSaved }) {
  const [form, setForm] = useState({ fecha: hoy, metodo: 'transferencia', referencia: '' });
  const [error, setError] = useState('');
  const { run, busy } = useCommand();
  useEffect(() => { if (open) { setForm({ fecha: hoy, metodo: 'transferencia', referencia: '' }); setError(''); } }, [open, hoy]);
  const todos = empleados.length === 0;
  const guardar = async () => {
    if (!ISO.test(form.fecha || '')) { setError('Captura la fecha de pago.'); return; }
    const r = await run(`/nomina/periodos/${periodo.id}/pagos`, {
      expected_revision: periodo.revision, ...(todos ? {} : { staff_ids: empleados.map((e) => e.staff_id) }),
      pagado_el: form.fecha, metodo: form.metodo, referencia: form.referencia.trim() || null,
    }, {
      success: (x) => (x.pagos?.length ? `Pago${x.pagos.length > 1 ? 's' : ''} ${x.pagos.map((p) => p.folio).join(', ')} registrado${x.pagos.length > 1 ? 's' : ''}` : 'Periodo marcado como pagado'),
      onError: (e) => setError(describeError(e)),
    });
    if (r) { onOpenChange(false); onSaved?.(r); }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-base">{todos ? 'Registrar pagos pendientes del periodo' : `Marcar como pagado · ${empleados[0]?.nombre}`}</DialogTitle>
          <DialogDescription className="text-xs">
            {periodo?.period_code} · {periodo?.etiqueta}. Registro manual: este entorno no tiene integración bancaria ni timbrado.
            {!todos && empleados[0] ? ` Importe aprobado: ${dinero(empleados[0].total)}.` : ' Se registra un pago por cada empleado con total positivo sin pago.'}
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3 text-xs">
          <div className="grid gap-1.5"><Label className="text-xs">Fecha de pago</Label>
            <Input type="date" value={form.fecha} max={hoy} onChange={(e) => setForm({ ...form, fecha: e.target.value })} className="h-8 text-xs" aria-label="Fecha de pago" /></div>
          <div className="grid gap-1.5"><Label className="text-xs">Método</Label>
            <Select value={form.metodo} onValueChange={(v) => setForm({ ...form, metodo: v })}>
              <SelectTrigger className="h-8 text-xs" aria-label="Método de pago"><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(METODO_PAGO).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
            </Select></div>
          <div className="col-span-2 grid gap-1.5"><Label className="text-xs">Referencia (opcional)</Label>
            <Input value={form.referencia} maxLength={120} onChange={(e) => setForm({ ...form, referencia: e.target.value })} className="h-8 text-xs" aria-label="Referencia" /></div>
        </div>
        <ErrorLinea error={error} />
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)} disabled={busy}>Cancelar</Button>
          <Button size="sm" onClick={guardar} disabled={busy} className="gap-1.5">{busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Registrar pago</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// Confirmación de una transición del periodo, con motivo cuando se exige (reapertura).
export function TransicionDialog({ open, onOpenChange, titulo, descripcion, accion, conMotivo = false, onConfirm, busy }) {
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState('');
  useEffect(() => { if (open) { setMotivo(''); setError(''); } }, [open]);
  const confirmar = async () => {
    if (conMotivo && !motivo.trim()) { setError('El motivo es obligatorio.'); return; }
    const err = await onConfirm(motivo.trim());
    if (err) setError(err);
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-base">{titulo}</DialogTitle>
          <DialogDescription className="text-xs">{descripcion}</DialogDescription>
        </DialogHeader>
        {conMotivo && (
          <div className="grid gap-1.5"><Label className="text-xs">Motivo</Label>
            <Textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={2} maxLength={500} className="text-xs" aria-label="Motivo" /></div>
        )}
        <ErrorLinea error={error} />
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)} disabled={busy}>Cancelar</Button>
          <Button size="sm" onClick={confirmar} disabled={busy} className="gap-1.5">{busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />} {accion}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
