import { useEffect, useMemo, useState } from 'react';
import { Plus, Trash2, AlertCircle, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useCommand } from '@/lib/useApi';
import { describeError } from '@/lib/api';
import { COMPLEJIDAD_LABEL, MARCA_LABEL, cambioDeCompletitud, cantidad, editable, sumaPorcentajes } from './formato';

// Registro posterior o corrección de la participación de UNA visita (salida de la UP de un nodo). Todo cambio es una
// versión nueva con motivo; el servidor valida personal activo, porcentajes (suma ≤ 100), reglas por empleado y que
// la participación no esté liquidada en un periodo aprobado.
const PCT = /^(100(\.0{1,4})?|[1-9]?[0-9](\.[0-9]{1,4})?)$/;
const UNIDADES = /^(0|[1-9][0-9]{0,7})(\.[0-9]{1,4})?$/;
const AUTO = '__auto__';

function inicial({ modo, participacion, ajuste }) {
  if (modo === 'registrar' || !participacion) {
    return { responsable: '', colaboradores: [], complejidad: AUTO, evidencia: false, completitud: 'completa', unidades: '', avisoUnidades: false, tiempo: '', marcas: [], motivo: '',
      anulada: false };
  }
  const p = participacion;
  const base = {
    responsable: p.responsable.staff_id,
    colaboradores: p.colaboradores.map((c) => ({ staff_id: c.staff_id, porcentaje: editable(c.porcentaje) })),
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
  if (ajuste?.agregar) base.colaboradores = [...base.colaboradores, { staff_id: '', porcentaje: '' }];
  if (ajuste?.quitar) base.colaboradores = base.colaboradores.filter((c) => c.staff_id !== ajuste.quitar);
  return base;
}

const TITULOS = {
  registrar: 'Registrar participación',
  corregir: 'Corregir participación',
  anular: 'Anular participación',
  restaurar: 'Restaurar participación',
};

export default function ParticipacionDialog({ open, onOpenChange, modo = 'registrar', visita, participacion, ajuste, personal = [], onSaved, onConflict }) {
  const [form, setForm] = useState(() => inicial({ modo, participacion, ajuste }));
  const [error, setError] = useState('');
  const { run, busy } = useCommand();

  useEffect(() => {
    if (open) { setForm(inicial({ modo, participacion, ajuste })); setError(''); }
  }, [open, modo, participacion, ajuste]);

  const activos = useMemo(() => personal.filter((s) => s.active || s.id === form.responsable || form.colaboradores.some((c) => c.staff_id === s.id)), [personal, form]);
  const nombre = (id) => personal.find((s) => s.id === id)?.display_name ?? '—';
  const reglaResp = personal.find((s) => s.id === form.responsable)?.regla;
  const destino = participacion ? participacion : visita;
  const cantidadTrabajo = destino?.cantidad_trabajo ?? null;
  const set = (patch) => setForm((prev) => ({ ...prev, ...patch }));
  const setColab = (i, patch) => set({ colaboradores: form.colaboradores.map((c, j) => (j === i ? { ...c, ...patch } : c)) });

  const validar = () => {
    if (!form.responsable) return 'Selecciona al responsable que ejecutó el trabajo.';
    const ids = [form.responsable, ...form.colaboradores.map((c) => c.staff_id)];
    if (form.colaboradores.some((c) => !c.staff_id)) return 'Selecciona a cada colaborador o quita la fila vacía.';
    if (new Set(ids).size !== ids.length) return 'Una persona aparece dos veces (o el responsable también figura como colaborador).';
    if (form.colaboradores.some((c) => c.porcentaje !== '' && !PCT.test(String(c.porcentaje)))) return 'Cada porcentaje debe estar entre 0 y 100 (hasta 4 decimales).';
    const explicitos = form.colaboradores.filter((c) => c.porcentaje !== '').map((c) => String(c.porcentaje));
    if (sumaPorcentajes(explicitos).excede) return 'La suma de porcentajes de colaboradores excede 100.';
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
      responsable_staff_id: form.responsable,
      colaboradores: form.colaboradores.map((c) => (c.porcentaje === '' ? { staff_id: c.staff_id } : { staff_id: c.staff_id, porcentaje: String(c.porcentaje) })),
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

  const explicitos = form.colaboradores.filter((c) => c.porcentaje !== '').map((c) => String(c.porcentaje));
  const suma = sumaPorcentajes(explicitos);
  const soloAnular = modo === 'anular' || modo === 'restaurar';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="text-base">{TITULOS[modo]}</DialogTitle>
          <DialogDescription className="text-xs">
            {destino?.estacion?.label} · {destino?.nodo?.label}
            {participacion ? ` · ${participacion.participation_code} (versión ${participacion.revision})` : ''}
            {visita?.fecha ? ` · salida ${visita.fecha}` : ''}
          </DialogDescription>
        </DialogHeader>

        {!soloAnular && (
          <div className="grid gap-3 text-xs">
            <div className="grid gap-1.5">
              <Label className="text-xs">Responsable (quien ejecutó el trabajo)</Label>
              <Select value={form.responsable || undefined} onValueChange={(v) => set({ responsable: v })}>
                <SelectTrigger className="h-8 text-xs" aria-label="Responsable"><SelectValue placeholder="Selecciona a la persona" /></SelectTrigger>
                <SelectContent>
                  {activos.map((s) => (
                    <SelectItem key={s.id} value={s.id}>{s.display_name} · {s.employee_code}{s.active ? '' : ' (inactivo)'}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {reglaResp && (
                <p className="text-[10px] text-muted-foreground">
                  Regla: {reglaResp.rol} en {reglaResp.estaciones.join(', ') || 'ninguna estación'}
                  {reglaResp.complejidad_base ? ` · complejidad habitual ${COMPLEJIDAD_LABEL[reglaResp.complejidad_base].toLowerCase()}` : ''}
                </p>
              )}
            </div>

            <div className="grid gap-1.5">
              <div className="flex items-center justify-between">
                <Label className="text-xs">Colaboradores (% del monto de la estación)</Label>
                <Button type="button" variant="ghost" size="sm" className="h-7 gap-1 text-[11px]" onClick={() => set({ colaboradores: [...form.colaboradores, { staff_id: '', porcentaje: '' }] })}
                  disabled={form.colaboradores.length >= 10}>
                  <Plus className="h-3.5 w-3.5" /> Agregar colaborador
                </Button>
              </div>
              {form.colaboradores.length === 0 && <p className="text-[11px] text-muted-foreground">Sin colaboradores: el responsable recibe el 100 %.</p>}
              {form.colaboradores.map((c, i) => (
                <div key={i} className="flex items-center gap-2">
                  <Select value={c.staff_id || undefined} onValueChange={(v) => setColab(i, { staff_id: v })}>
                    <SelectTrigger className="h-8 flex-1 text-xs" aria-label={`Colaborador ${i + 1}`}><SelectValue placeholder="Colaborador" /></SelectTrigger>
                    <SelectContent>
                      {activos.map((s) => <SelectItem key={s.id} value={s.id}>{s.display_name} · {s.employee_code}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  <Input value={c.porcentaje} onChange={(e) => setColab(i, { porcentaje: e.target.value.trim() })} placeholder="% (vacío = por defecto)"
                    className="h-8 w-36 font-mono text-xs" aria-label={`Porcentaje del colaborador ${i + 1}`} inputMode="decimal" />
                  <button type="button" onClick={() => set({ colaboradores: form.colaboradores.filter((_, j) => j !== i) })}
                    className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-red-50 hover:text-red-600" aria-label={`Quitar colaborador ${i + 1}`}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
              {form.colaboradores.length > 0 && (
                <p className={suma.excede ? 'text-[10px] text-red-600' : 'text-[10px] text-muted-foreground'}>
                  Suma capturada: {suma.texto}% · el responsable recibe el resto. Sin porcentaje se aplica el de la configuración vigente.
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
              <Label className="text-xs">Marcas (activan bonos o penalizaciones configurados)</Label>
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
              ? `La participación de ${nombre(form.responsable)} quedará anulada (no genera pago). Es una versión nueva: el historial se conserva.`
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
