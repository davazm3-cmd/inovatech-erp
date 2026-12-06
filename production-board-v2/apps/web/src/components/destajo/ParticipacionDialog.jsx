import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useCommand } from '@/lib/useApi';
import { describeError } from '@/lib/api';
import { COMPLEJIDAD_LABEL, MARCA_LABEL, cambioDeCompletitud, cantidad, editable } from './formato';

import { fecha as fechaLab } from '@/lib/fechas';
// Registro posterior o corrección de la participación de UNA visita (salida de la UP de un nodo). Todo cambio es una
// versión nueva con motivo; una sola persona cobra la estación (sin responsable ni colaborador); el servidor valida personal activo, reglas por empleado y que
// la participación no esté liquidada en un periodo aprobado.
const UNIDADES = /^(0|[1-9][0-9]{0,7})(\.[0-9]{1,4})?$/;
const AUTO = '__auto__';

function inicial({ modo, participacion }) {
  if (modo === 'registrar' || !participacion) {
    return { persona: '', complejidad: AUTO, evidencia: false, completitud: 'completa', unidades: '', avisoUnidades: false, tiempo: '', marcas: [], motivo: '',
      anulada: false };
  }
  const p = participacion;
  const base = {
    persona: p.persona.staff_id,
    complejidad: p.complejidad ?? AUTO,
    evidencia: !!p.evidencia,
    completitud: p.completitud,
    unidades: editable(p.unidades),
    avisoUnidades: false,
    tiempo: p.tiempo_min ?? '',
    marcas: p.marcas ?? [],
    motivo: '',
    anulada: modo === 'anular' ? true : modo === 'restaurar' ? false : !!p.anulada,
  };
  return base;
}

const TITULOS = {
  registrar: 'Registrar participación',
  corregir: 'Corregir participación',
  anular: 'Anular participación',
  restaurar: 'Restaurar participación',
};

export default function ParticipacionDialog({ open, onOpenChange, modo = 'registrar', visita, participacion, personal = [], onSaved, onConflict }) {
  const [form, setForm] = useState(() => inicial({ modo, participacion }));
  const [error, setError] = useState('');
  const { run, busy } = useCommand();

  useEffect(() => {
    if (open) { setForm(inicial({ modo, participacion })); setError(''); }
  }, [open, modo, participacion]);

  const activos = useMemo(() => personal.filter((s) => s.active || s.id === form.persona), [personal, form]);
  const nombre = (id) => personal.find((s) => s.id === id)?.display_name ?? '—';
  const reglaPersona = personal.find((s) => s.id === form.persona)?.regla;
  const destino = participacion ? participacion : visita;
  const cantidadTrabajo = destino?.cantidad_trabajo ?? null;
  const set = (patch) => setForm((prev) => ({ ...prev, ...patch }));

  const validar = () => {
    if (!form.persona) return 'Selecciona a la persona que ejecutó el trabajo.';
    // H-08: un trabajo parcial se paga por las unidades hechas (sin ellas se pagaría completo); el servidor lo vuelve a exigir.
    if (form.completitud === 'parcial' && !form.anulada && form.unidades === '') return 'Un trabajo parcial se paga por las unidades hechas: captura las unidades.';
    if (form.unidades !== '' && (!UNIDADES.test(String(form.unidades)) || !/[1-9]/.test(String(form.unidades)))) return 'Las unidades deben ser un número positivo (hasta 4 decimales).';
    if (form.tiempo !== '' && !/^[0-9]{1,5}$/.test(String(form.tiempo))) return 'El tiempo de trabajo debe ser un número entero de minutos.';
    if (!form.motivo.trim()) return 'El motivo es obligatorio: queda en la auditoría de la participación.';
    return '';
  };

  const guardar = async () => {
    const msg = validar();
    if (msg) { setError(msg); return; }
    setError('');
    const cuerpo = {
      staff_id: form.persona,
      complejidad: form.complejidad === AUTO ? null : form.complejidad,
      evidencia: form.evidencia,
      completitud: form.completitud,
      ...(form.unidades !== '' ? { unidades: String(form.unidades) } : {}),
      tiempo_min: form.tiempo === '' ? null : Number(form.tiempo),
      marcas: form.marcas,
      motivo: form.motivo.trim(),
    };
    const esRegistro = modo === 'registrar';
    const result = await run(
      esRegistro ? '/destajo/participaciones' : `/destajo/participaciones/${participacion.id}/correccion`,
      esRegistro ? { visita_id: visita.visita_id, ...cuerpo } : { expected_revision: participacion.revision, anulada: form.anulada, ...cuerpo },
      {
        success: (r) => (esRegistro ? `Participación ${r.participation_code} registrada` : form.anulada ? `${r.participation_code} anulada` : `${r.participation_code} corregida (versión ${r.revision})`),
        onError: (e) => {
          setError(describeError(e));
          if (e.code === 'REVISION_CAMBIO' || e.code === 'PARTICIPACION_EXISTENTE') onConflict?.();
        },
      },
    );
    if (result) { onOpenChange(false); onSaved?.(result); }
  };

  const soloAnular = modo === 'anular' || modo === 'restaurar';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="text-base">{TITULOS[modo]}</DialogTitle>
          <DialogDescription className="text-xs">
            {destino?.estacion?.label} · {destino?.nodo?.label}
            {participacion ? ` · ${participacion.participation_code} (versión ${participacion.revision})` : ''}
            {visita?.fecha ? ` · salida ${fechaLab(visita.fecha)}` : ''}
          </DialogDescription>
        </DialogHeader>

        {!soloAnular && (
          <div className="grid gap-3 text-xs">
            <div className="grid gap-1.5">
              <Label className="text-xs">Persona (quien ejecutó el trabajo)</Label>
              <Select value={form.persona || undefined} onValueChange={(v) => set({ persona: v })}>
                <SelectTrigger className="h-8 text-xs" aria-label="Persona"><SelectValue placeholder="Selecciona a la persona" /></SelectTrigger>
                <SelectContent>
                  {activos.map((s) => (
                    <SelectItem key={s.id} value={s.id}>{s.display_name} · {s.employee_code}{s.active ? '' : ' (inactivo)'}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {reglaPersona && (
                <p className="text-[10px] text-muted-foreground">
                  Regla: estaciones {reglaPersona.estaciones.join(', ') || 'ninguna'}
                  {reglaPersona.complejidad_base ? ` · complejidad habitual ${COMPLEJIDAD_LABEL[reglaPersona.complejidad_base].toLowerCase()}` : ''}
                </p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="grid gap-1.5">
                <Label className="text-xs">Complejidad</Label>
                <Select value={form.complejidad} onValueChange={(v) => set({ complejidad: v })}>
                  <SelectTrigger className="h-8 text-xs" aria-label="Complejidad"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={AUTO}>Por defecto</SelectItem>
                    {Object.entries(COMPLEJIDAD_LABEL).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-1.5">
                <Label className="text-xs">Completitud</Label>
                {/* Cambiar la completitud vacía las unidades: las de un parcial se capturan (H-08) y no pasan a la completa (R20). */}
                <Select value={form.completitud} onValueChange={(v) => set(cambioDeCompletitud(form, v))}>
                  <SelectTrigger className="h-8 text-xs" aria-label="Completitud"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="completa">Completa</SelectItem>
                    <SelectItem value="parcial">Parcial</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-1.5">
                <Label className="text-xs">{form.completitud === 'parcial' ? 'Unidades hechas' : 'Unidades'}</Label>
                <Input value={form.unidades} onChange={(e) => set({ unidades: e.target.value.trim() })}
                  placeholder={form.completitud === 'parcial' ? 'Obligatorio' : 'Cantidad del trabajo'}
                  className="h-8 font-mono text-xs" aria-label="Unidades" inputMode="decimal" />
              </div>
              <div className="grid gap-1.5">
                <Label className="text-xs">Tiempo (min)</Label>
                <Input value={form.tiempo} onChange={(e) => set({ tiempo: e.target.value.trim() })} placeholder="—" className="h-8 font-mono text-xs"
                  aria-label="Tiempo de trabajo en minutos" inputMode="numeric" />
              </div>
            </div>
            {form.completitud === 'parcial' && (
              <p className="text-[10px] text-muted-foreground">
                Parcial: se paga por las unidades hechas que captures (si la regla de destajo paga el trabajo parcial). Sin unidades no se paga.
              </p>
            )}
            {form.completitud === 'completa' && form.avisoUnidades && form.unidades === '' && (
              <p className="rounded-md bg-amber-50 px-2 py-1.5 text-[10px] text-amber-800" role="status" data-testid="aviso-unidades-completa">
                Se vaciaron las unidades del parcial: sin unidades, una participación completa se paga por la cantidad del trabajo
                {cantidadTrabajo ? ` (${cantidad(cantidadTrabajo)})` : ''}.
              </p>
            )}

            <label className="flex items-center gap-2 text-xs">
              <Checkbox checked={form.evidencia} onCheckedChange={(v) => set({ evidencia: v === true })} aria-label="Evidencia registrada" />
              Hay evidencia del trabajo (además puedes adjuntar archivos desde la tarjeta)
            </label>

            <div className="grid gap-1.5">
              <Label className="text-xs">Marcas (activan las penalizaciones configuradas)</Label>
              <div className="flex flex-wrap gap-3">
                {Object.entries(MARCA_LABEL).map(([k, v]) => (
                  <label key={k} className="flex items-center gap-1.5 text-xs">
                    <Checkbox checked={form.marcas.includes(k)} aria-label={v}
                      onCheckedChange={(on) => set({ marcas: on === true ? [...form.marcas, k] : form.marcas.filter((m) => m !== k) })} />
                    {v}
                  </label>
                ))}
              </div>
            </div>
          </div>
        )}

        {soloAnular && (
          <p className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800">
            {modo === 'anular'
              ? `La participación de ${nombre(form.persona)} quedará anulada (no genera pago). Es una versión nueva: el historial se conserva.`
              : 'La participación vuelve a considerarse para el cálculo con su contenido actual.'}
          </p>
        )}

        <div className="grid gap-1.5">
          <Label className="text-xs">Motivo (obligatorio)</Label>
          <Textarea value={form.motivo} onChange={(e) => set({ motivo: e.target.value })} maxLength={500} rows={2} className="text-xs"
            placeholder="Por qué se registra o corrige" aria-label="Motivo" />
        </div>

        {error && (
          <p className="flex items-start gap-1.5 rounded-md bg-red-50 px-3 py-2 text-xs text-red-700" role="alert">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {error}
          </p>
        )}

        <DialogFooter>
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)} disabled={busy}>Cancelar</Button>
          <Button size="sm" onClick={guardar} disabled={busy} className="gap-1.5">
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {modo === 'registrar' ? 'Registrar' : modo === 'anular' ? 'Anular' : modo === 'restaurar' ? 'Restaurar' : 'Guardar corrección'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
