import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Plus, Trash2, Paperclip, Upload, ExternalLink, Download, X, Info, ShieldAlert, Loader2, CheckCircle2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { useApiQuery, useCommand } from '@/lib/useApi';
import { download, describeError, newKey } from '@/lib/api';
import { cn } from '@/lib/utils';
import { useControlAsociado, ErrorCampo } from '@/components/ui/campo';
import { useEquipos, useComandoEquipos, personalActivo } from './datos';
import { CONCEPTO_COSTO, FRECUENCIA_UNIDAD, ORDEN_KIND, money } from './meta';

// ── Primitivas de formulario ──────────────────────────────────────────────────────────────────────
const NONE = '__ninguno__';
const vacioANull = (v) => (typeof v === 'string' && v.trim() === '' ? null : typeof v === 'string' ? v.trim() : v);

// H-51: `required` marca el campo (asterisco y aria-required) y `error` muestra debajo del control por qué no se puede
// guardar, con aria-invalid para que el formulario lleve el foco ahí (useErroresForm). Antes el motivo salía en un aviso
// flotante sin decir qué campo era.
export const Campo = ({ label, required, hint, children, className, error }) => {
  const { hijos, idAyuda, idError } = useControlAsociado(children, { required, error, hint });
  return (
    <label className={cn('grid gap-1.5', className)}>
      <span className="text-[11px] font-medium text-foreground">{label}{required && <span aria-hidden="true" className="text-red-700"> *</span>}</span>
      {hijos}
      <ErrorCampo id={idError}>{error}</ErrorCampo>
      {hint && <span id={idAyuda} className="text-[10px] leading-snug text-muted-foreground">{hint}</span>}
    </label>
  );
};

// Errores por campo de un formulario (H-51): `marcar({campo: motivo})` los muestra junto a cada campo y lleva el foco al
// primero marcado; devuelve true si hay alguno. `limpiar` los borra (al abrir el formulario).
export function useErroresForm() {
  const [errores, setErrores] = useState({});
  const [pulso, setPulso] = useState(0);
  const ref = useRef(null);
  useEffect(() => { if (pulso) ref.current?.querySelector('[aria-invalid="true"]')?.focus(); }, [pulso]);
  const marcar = (nuevos) => {
    const limpios = Object.fromEntries(Object.entries(nuevos).filter(([, v]) => v));
    setErrores(limpios);
    const hay = Object.keys(limpios).length > 0;
    if (hay) setPulso((n) => n + 1);
    return hay;
  };
  const limpiar = useCallback(() => setErrores({}), []);
  return { errores, marcar, limpiar, ref };
}

// El selector recibe del Campo el id y los atributos de accesibilidad (aria-required, aria-invalid, aria-describedby).
export const Selector = ({ value, onChange, options, placeholder = 'Selecciona…', disabled, ninguno, ariaLabel, id, ...aria }) => (
  <Select value={value ?? (ninguno ? NONE : undefined)} onValueChange={(v) => onChange(v === NONE ? null : v)} disabled={disabled}>
    <SelectTrigger className="h-9 text-xs" aria-label={ariaLabel} id={id} aria-required={aria['aria-required']} aria-invalid={aria['aria-invalid']} aria-describedby={aria['aria-describedby']}><SelectValue placeholder={placeholder} /></SelectTrigger>
    <SelectContent>
      {ninguno && <SelectItem value={NONE}>{ninguno}</SelectItem>}
      {options.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
    </SelectContent>
  </Select>
);

const opcionesPersonal = (personal, actual) => personalActivo(personal).concat(personal.filter((p) => !p.active && p.id === actual))
  .map((p) => ({ value: p.id, label: `${p.display_name}${p.position ? ` · ${p.position}` : ''}${p.active ? '' : ' (inactivo)'}` }));

export const EquipoSelect = ({ value, onChange, incluirRetirados = false, disabled, ...aria }) => {
  const { lista } = useEquipos();
  const opciones = lista.filter((e) => incluirRetirados || e.status !== 'retirado').map((e) => ({ value: e.id, label: `${e.code} · ${e.name}` }));
  return <Selector value={value} onChange={onChange} options={opciones} placeholder="Selecciona un equipo…" disabled={disabled} ariaLabel="Equipo" {...aria} />;
};

const Pie = ({ busy, onCancel, submitLabel, disabled }) => (
  <>
    <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>Cancelar</Button>
    <Button type="submit" disabled={busy || disabled} className="gap-1.5">
      {busy && <Loader2 className="h-4 w-4 animate-spin" />}{submitLabel}
    </Button>
  </>
);

// ── Motivo (baja, reactivación, cancelación, liberación, anulación…) ────────────────────────────────
export const MotivoDialog = ({ open, onOpenChange, title, description, label = 'Motivo', confirmLabel = 'Confirmar', onConfirm, busy, destructive }) => {
  const [texto, setTexto] = useState('');
  const { errores, marcar, limpiar, ref } = useErroresForm();
  useEffect(() => { if (open) { setTexto(''); limpiar(); } }, [open, limpiar]);
  const submit = async (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    if (marcar({ texto: !texto.trim() && `Escribe el ${label.toLowerCase()}.` })) return;
    const ok = await onConfirm(texto.trim());
    if (ok) onOpenChange(false);
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <form onSubmit={submit} className="grid gap-4" ref={ref} noValidate>
          <DialogHeader>
            <DialogTitle className="text-base">{title}</DialogTitle>
            {description && <DialogDescription className="text-xs">{description}</DialogDescription>}
          </DialogHeader>
          <Campo label={label} required error={errores.texto}>
            <Textarea value={texto} onChange={(e) => setTexto(e.target.value)} maxLength={500} className="min-h-[80px] text-xs" autoFocus />
          </Campo>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>Cancelar</Button>
            <Button type="submit" variant={destructive ? 'destructive' : 'default'} disabled={busy}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}{confirmLabel}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

// ── Alta / edición de equipo (ficha técnica) ──────────────────────────────────────────────────────
const CAMPOS_TEXTO = ['code', 'name', 'location', 'brand', 'model', 'serial_number', 'supplier', 'purchase_date', 'installation_date', 'warranty_end', 'notes'];
const CAMPOS_SELECCION = ['type_code', 'site_id', 'station_id', 'responsible_staff_id'];
const valoresFicha = (equipo) => ({
  ...Object.fromEntries(CAMPOS_TEXTO.map((k) => [k, equipo?.[k] ?? ''])),
  ...Object.fromEntries(CAMPOS_SELECCION.map((k) => [k, equipo?.[k] ?? null])),
  useful_life_years: equipo?.useful_life_years ?? '', acquisition_cost: equipo?.acquisition_cost ?? '',
});
const igual = (a, b) => String(a ?? '') === String(b ?? '');
// H-111: el formulario se llena al abrirlo (o al cambiar de equipo), no cada vez que se recargan los datos del equipo. Si al
// guardar el servidor responde que la ficha cambió en otra sesión (409 REVISION_CAMBIO), lo tecleado se conserva: se adopta
// la revisión vigente y se marcan los campos que la otra persona cambió. Un campo que esta persona no tocó toma el valor
// nuevo (así no se deshace en silencio el cambio de la otra); uno que sí tocó conserva lo escrito y muestra el valor vigente,
// para que decida y vuelve a guardar. Antes el formulario se reiniciaba en silencio con lo del servidor.
export const EquipoFormSheet = ({ open, onOpenChange, equipo, onSaved }) => {
  const { tipos, sedes, estaciones, personal, verEconomia, tipoLabel } = useEquipos();
  const { ejecutar, busy } = useComandoEquipos();
  const [f, setF] = useState({});
  const [base, setBase] = useState(null); // { revision, valores } con que se llenó (o se reconcilió) el formulario
  const [cambiados, setCambiados] = useState({}); // campo → { valor vigente, conservado: si se mantuvo lo escrito } tras un 409
  const conflicto = useRef(false);
  const { errores, marcar, limpiar, ref } = useErroresForm();
  useEffect(() => {
    if (!open) return;
    const v = valoresFicha(equipo);
    setF(v); setBase({ revision: equipo?.revision ?? null, valores: v }); setCambiados({}); limpiar(); conflicto.current = false;
  }, [open, equipo?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open || !equipo || !base || !conflicto.current || equipo.revision === base.revision) return;
    conflicto.current = false;
    const vigentes = valoresFicha(equipo);
    const otros = Object.keys(vigentes).filter((k) => !igual(vigentes[k], base.valores[k]));
    const marcas = Object.fromEntries(otros.map((k) => [k, { valor: vigentes[k], conservado: !igual(f[k], base.valores[k]) }]));
    setF((actual) => ({ ...actual, ...Object.fromEntries(otros.filter((k) => !marcas[k].conservado).map((k) => [k, vigentes[k]])) }));
    setCambiados(marcas);
    setBase({ revision: equipo.revision, valores: vigentes });
  }, [open, equipo, base, f]);
  const set = (k) => (v) => setF((p) => ({ ...p, [k]: v?.target ? v.target.value : v }));
  const submit = async (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    const costo = String(f.acquisition_cost ?? '').trim();
    if (marcar({
      code: !/^[A-Za-z0-9][A-Za-z0-9-]{1,39}$/.test((f.code ?? '').trim()) && 'De 2 a 40 letras, números o guiones; empieza con letra o número.',
      type_code: !f.type_code && 'Elige el tipo de equipo.',
      name: !f.name?.trim() && 'Escribe el nombre del equipo.',
      acquisition_cost: verEconomia && costo && !/^(0|[1-9][0-9]{0,11})(\.[0-9]{1,2})?$/.test(costo)
        && (costo.includes(',') ? 'Sin comas ni separadores de miles, con punto decimal (por ejemplo 15000.00).' : 'Solo números, hasta 2 decimales con punto.'),
    })) return;
    const body = Object.fromEntries(CAMPOS_TEXTO.map((k) => [k, vacioANull(f[k])]));
    Object.assign(body, { type_code: f.type_code, site_id: f.site_id, station_id: f.station_id, responsible_staff_id: f.responsible_staff_id,
      useful_life_years: f.useful_life_years === '' || f.useful_life_years === null ? null : Number(f.useful_life_years) });
    if (verEconomia) body.acquisition_cost = vacioANull(String(f.acquisition_cost ?? ''));
    const r = equipo
      ? await ejecutar(`/equipos/${equipo.id}`, { ...body, expected_revision: base?.revision ?? equipo.revision },
        { success: (x) => (x.changed?.length ? `Ficha actualizada (${x.changed.length} campo(s))` : 'Sin cambios'), onConflicto: () => { conflicto.current = true; } })
      : await ejecutar('/equipos', body, { success: (x) => `Equipo ${x.equipment_code} registrado` });
    if (r) { onOpenChange(false); onSaved?.(r); }
  };
  // Valor vigente legible de un campo que cambió en otra sesión.
  const legible = (k, v) => {
    if (v === null || v === '') return 'vacío';
    if (k === 'type_code') return tipoLabel(v);
    if (k === 'site_id') return sedes.find((x) => x.id === v)?.display_name ?? v;
    if (k === 'station_id') return estaciones.find((x) => x.id === v)?.label ?? v;
    if (k === 'responsible_staff_id') return personal.find((x) => x.id === v)?.display_name ?? v;
    return String(v);
  };
  const aviso = (k) => {
    const c = cambiados[k];
    if (!c) return undefined;
    return c.conservado ? `Otra persona lo cambió a «${legible(k, c.valor)}»; se conserva lo que escribiste.` : `Actualizado con el cambio de otra persona: «${legible(k, c.valor)}».`;
  };
  const tiposOpc = tipos.filter((t) => t.active || t.code === equipo?.type_code).map((t) => ({ value: t.code, label: t.label }));
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-lg">
        <form onSubmit={submit} className="grid gap-4" ref={ref} noValidate>
          <SheetHeader>
            <SheetTitle className="text-base">{equipo ? `Editar ficha · ${equipo.code}` : 'Nuevo equipo'}</SheetTitle>
            <SheetDescription className="text-xs">Datos técnicos del equipo. Los cambios quedan en el historial con el usuario que los hizo.</SheetDescription>
          </SheetHeader>
          {Object.keys(cambiados).length > 0 && (
            <p className="rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900" role="status" data-testid="equipo-conflicto">
              Otra persona guardó esta ficha mientras la editabas. Se conservó lo que escribiste; revisa los campos marcados y vuelve a guardar.
            </p>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Campo label="Código" required hint={aviso('code') ?? 'Único; se guarda en mayúsculas.'} error={errores.code}><Input value={f.code ?? ''} onChange={set('code')} className="h-9 text-xs uppercase" maxLength={40} /></Campo>
            <Campo label="Tipo" required hint={aviso('type_code')} error={errores.type_code}><Selector value={f.type_code} onChange={set('type_code')} options={tiposOpc} ariaLabel="Tipo de equipo" /></Campo>
            <Campo label="Nombre" required className="col-span-2" hint={aviso('name')} error={errores.name}><Input value={f.name ?? ''} onChange={set('name')} className="h-9 text-xs" maxLength={160} /></Campo>
            <Campo label="Sede" hint={aviso('site_id')}><Selector value={f.site_id} onChange={set('site_id')} ninguno="Sin sede" options={sedes.filter((s) => s.active || s.id === f.site_id).map((s) => ({ value: s.id, label: s.display_name }))} ariaLabel="Sede" /></Campo>
            <Campo label="Estación productiva" hint={aviso('station_id')}><Selector value={f.station_id} onChange={set('station_id')} ninguno="Sin estación" options={estaciones.filter((s) => s.active || s.id === f.station_id).map((s) => ({ value: s.id, label: s.label }))} ariaLabel="Estación" /></Campo>
            <Campo label="Responsable" className="col-span-2" hint={aviso('responsible_staff_id')}><Selector value={f.responsible_staff_id} onChange={set('responsible_staff_id')} ninguno="Sin responsable" options={opcionesPersonal(personal, f.responsible_staff_id)} ariaLabel="Responsable" /></Campo>
            <Campo label="Ubicación" className="col-span-2" hint={aviso('location')}><Input value={f.location ?? ''} onChange={set('location')} className="h-9 text-xs" maxLength={200} /></Campo>
            <Campo label="Marca" hint={aviso('brand')}><Input value={f.brand ?? ''} onChange={set('brand')} className="h-9 text-xs" maxLength={120} /></Campo>
            <Campo label="Modelo" hint={aviso('model')}><Input value={f.model ?? ''} onChange={set('model')} className="h-9 text-xs" maxLength={120} /></Campo>
            <Campo label="Número de serie" hint={aviso('serial_number')}><Input value={f.serial_number ?? ''} onChange={set('serial_number')} className="h-9 text-xs" maxLength={120} /></Campo>
            <Campo label="Proveedor" hint={aviso('supplier')}><Input value={f.supplier ?? ''} onChange={set('supplier')} className="h-9 text-xs" maxLength={160} /></Campo>
            <Campo label="Fecha de compra" hint={aviso('purchase_date')}><Input type="date" value={f.purchase_date ?? ''} onChange={set('purchase_date')} className="h-9 text-xs" /></Campo>
            <Campo label="Instalación" hint={aviso('installation_date')}><Input type="date" value={f.installation_date ?? ''} onChange={set('installation_date')} className="h-9 text-xs" /></Campo>
            <Campo label="Fin de garantía" hint={aviso('warranty_end')}><Input type="date" value={f.warranty_end ?? ''} onChange={set('warranty_end')} className="h-9 text-xs" /></Campo>
            <Campo label="Vida útil estimada (años)" hint={aviso('useful_life_years') ?? 'Vacío: usa el valor configurado.'}><Input type="number" min={1} max={50} value={f.useful_life_years ?? ''} onChange={set('useful_life_years')} className="h-9 text-xs" /></Campo>
            {verEconomia && (
              <Campo label="Costo de adquisición (MXN)" className="col-span-2" hint={aviso('acquisition_cost') ?? 'Visible solo con permiso de Finanzas.'} error={errores.acquisition_cost}>
                <Input inputMode="decimal" value={f.acquisition_cost ?? ''} onChange={set('acquisition_cost')} className="h-9 text-xs" placeholder="0.00" />
              </Campo>
            )}
            <Campo label="Notas" className="col-span-2" hint={aviso('notes')}><Textarea value={f.notes ?? ''} onChange={set('notes')} className="min-h-[60px] text-xs" maxLength={2000} /></Campo>
          </div>
          <SheetFooter className="gap-2 pb-4"><Pie busy={busy} onCancel={() => onOpenChange(false)} submitLabel={equipo ? 'Guardar cambios' : 'Registrar equipo'} /></SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
};

// ── Plan preventivo (alta / edición) ─────────────────────────────────────────────────────────────
export const PlanSheet = ({ open, onOpenChange, equipo, plan, onSaved }) => {
  const { ejecutar, busy } = useComandoEquipos();
  const { today } = useEquipos();
  const [f, setF] = useState({});
  const [items, setItems] = useState([]);
  const { errores: erroresPlan, marcar: marcarPlan, limpiar: limpiarPlan, ref: refPlan } = useErroresForm();
  useEffect(() => {
    if (!open) return;
    limpiarPlan();
    setF({ name: plan?.name ?? 'Preventivo', frequency_value: plan?.frequency_value ?? 3, frequency_unit: plan?.frequency_unit ?? 'meses',
      cycles_threshold: plan?.cycles_threshold ?? '', hours_threshold: plan?.hours_threshold ?? '', next_due_on: today ?? '', last_done_on: '', active: plan?.active ?? true });
    setItems((plan?.checklist ?? []).map((i) => ({ ...i })));
  }, [open, plan, today, limpiarPlan]);
  const set = (k) => (v) => setF((p) => ({ ...p, [k]: v?.target ? v.target.value : v }));
  const submit = async (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    const checklist = items.filter((i) => i.label.trim()).map((i) => ({ id: i.id, label: i.label.trim() }));
    const body = { name: f.name?.trim(), frequency_unit: f.frequency_unit, frequency_value: Number(f.frequency_value),
      cycles_threshold: f.cycles_threshold === '' ? null : Number(f.cycles_threshold), hours_threshold: vacioANull(String(f.hours_threshold ?? '')), checklist };
    if (marcarPlan({ name: !body.name && 'Escribe el nombre del plan.',
      frequency_value: (!Number.isInteger(body.frequency_value) || body.frequency_value < 1) && 'Escribe cada cuánto, un número entero desde 1.' })) return;
    const r = plan
      ? await ejecutar(`/equipos/planes/${plan.id}`, { ...body, expected_revision: plan.revision, active: f.active }, { success: 'Plan actualizado' })
      : await ejecutar(`/equipos/${equipo.id}/planes`, { ...body, next_due_on: f.next_due_on, last_done_on: vacioANull(f.last_done_on) }, { success: 'Plan preventivo creado' });
    if (r) { onOpenChange(false); onSaved?.(r); }
  };
  const agregar = () => {
    const usados = new Set(items.map((i) => i.id));
    let n = items.length + 1;
    while (usados.has(`c${n}`)) n += 1;
    setItems((p) => [...p, { id: `c${n}`, label: '' }]);
  };
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-md">
        <form onSubmit={submit} className="grid gap-4" ref={refPlan} noValidate>
          <SheetHeader>
            <SheetTitle className="text-base">{plan ? `Editar plan · ${plan.name}` : 'Nuevo plan preventivo'}</SheetTitle>
            <SheetDescription className="text-xs">{equipo?.code} · {equipo?.name}. La periodicidad y los umbrales son de este equipo.</SheetDescription>
          </SheetHeader>
          <Campo label="Nombre del plan" required error={erroresPlan.name}><Input value={f.name ?? ''} onChange={set('name')} className="h-9 text-xs" maxLength={120} /></Campo>
          <div className="grid grid-cols-2 gap-3">
            <Campo label="Cada" required error={erroresPlan.frequency_value}><Input type="number" min={1} max={1000} value={f.frequency_value ?? ''} onChange={set('frequency_value')} className="h-9 text-xs" /></Campo>
            <Campo label="Unidad" required><Selector value={f.frequency_unit} onChange={set('frequency_unit')} options={Object.entries(FRECUENCIA_UNIDAD).map(([v, l]) => ({ value: v, label: l }))} ariaLabel="Unidad de periodicidad" /></Campo>
            <Campo label="Umbral de ciclos" hint="Opcional."><Input type="number" min={1} value={f.cycles_threshold ?? ''} onChange={set('cycles_threshold')} className="h-9 text-xs" /></Campo>
            <Campo label="Umbral de horas" hint="Opcional, hasta 2 decimales."><Input inputMode="decimal" value={f.hours_threshold ?? ''} onChange={set('hours_threshold')} className="h-9 text-xs" /></Campo>
            {!plan && <Campo label="Próximo servicio" required><Input type="date" value={f.next_due_on ?? ''} onChange={set('next_due_on')} className="h-9 text-xs" /></Campo>}
            {!plan && <Campo label="Último servicio" hint="Opcional."><Input type="date" value={f.last_done_on ?? ''} onChange={set('last_done_on')} className="h-9 text-xs" /></Campo>}
          </div>
          {plan && (
            <label className="flex items-center justify-between rounded-lg border px-3 py-2 text-xs">
              <span>Plan activo <span className="text-muted-foreground">(un plan inactivo no genera alertas)</span></span>
              <Switch checked={Boolean(f.active)} onCheckedChange={set('active')} />
            </label>
          )}
          <div className="grid gap-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium">Checklist preventivo</span>
              <Button type="button" variant="ghost" size="sm" className="h-7 gap-1 text-[11px]" onClick={agregar}><Plus className="h-3 w-3" /> Agregar punto</Button>
            </div>
            {items.length === 0 && <p className="text-[11px] text-muted-foreground">Sin puntos de checklist.</p>}
            {items.map((it, i) => (
              <div key={it.id} className="flex items-center gap-2">
                <Input value={it.label} onChange={(e) => setItems((p) => p.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} className="h-8 text-xs" maxLength={200} aria-label={`Punto ${i + 1}`} />
                <Button type="button" variant="ghost" size="icon" className="h-8 w-8" onClick={() => setItems((p) => p.filter((_, j) => j !== i))} aria-label="Quitar punto"><Trash2 className="h-3.5 w-3.5" /></Button>
              </div>
            ))}
          </div>
          <SheetFooter className="gap-2 pb-4"><Pie busy={busy} onCancel={() => onOpenChange(false)} submitLabel={plan ? 'Guardar plan' : 'Crear plan'} /></SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
};

export const ReprogramarDialog = ({ open, onOpenChange, plan }) => {
  const { ejecutar, busy } = useComandoEquipos();
  const [fechaNueva, setFechaNueva] = useState('');
  const [motivo, setMotivo] = useState('');
  const { errores, marcar, limpiar, ref } = useErroresForm();
  useEffect(() => { if (open) { setFechaNueva(plan?.next_due_on ?? ''); setMotivo(''); limpiar(); } }, [open, plan, limpiar]);
  const submit = async (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    if (marcar({ fecha: !fechaNueva && 'Elige la nueva fecha.', motivo: !motivo.trim() && 'Escribe el motivo.' })) return;
    const r = await ejecutar(`/equipos/planes/${plan.id}/reprogramacion`, { expected_revision: plan.revision, next_due_on: fechaNueva, reason: motivo.trim() },
      { success: (x) => `Servicio reprogramado para ${x.next_due_on}` });
    if (r) onOpenChange(false);
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <form onSubmit={submit} className="grid gap-4" ref={ref} noValidate>
          <DialogHeader>
            <DialogTitle className="text-base">Reprogramar servicio</DialogTitle>
            <DialogDescription className="text-xs">{plan?.name} · próximo actual {plan?.next_due_on}</DialogDescription>
          </DialogHeader>
          <Campo label="Nueva fecha" required error={errores.fecha}><Input type="date" value={fechaNueva} onChange={(e) => setFechaNueva(e.target.value)} className="h-9 text-xs" /></Campo>
          <Campo label="Motivo" required error={errores.motivo}><Textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} className="min-h-[70px] text-xs" maxLength={500} /></Campo>
          <DialogFooter className="gap-2"><Pie busy={busy} onCancel={() => onOpenChange(false)} submitLabel="Reprogramar" /></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

// ── Programar mantenimiento (orden de trabajo) ───────────────────────────────────────────────────
export const OrdenDialog = ({ open, onOpenChange, equipoId, planId, kind = 'preventivo', onCreated }) => {
  const { personal } = useEquipos();
  const { ejecutar, busy } = useComandoEquipos();
  const [f, setF] = useState({});
  const { errores, marcar, limpiar, ref } = useErroresForm();
  useEffect(() => { if (open) { setF({ equipo: equipoId ?? null, kind, plan: planId ?? null, title: '', description: '', scheduled_for: '', assigned: null }); limpiar(); } }, [open, equipoId, planId, kind, limpiar]);
  const planes = useApiQuery(open && f.equipo ? `/equipos/planes?equipo_id=${f.equipo}` : null);
  const activos = (planes.data?.items ?? []).filter((p) => p.active);
  const set = (k) => (v) => setF((p) => ({ ...p, [k]: v?.target ? v.target.value : v }));
  useEffect(() => {
    // Título sugerido con el nombre del plan elegido (editable).
    const p = activos.find((x) => x.id === f.plan);
    if (p && !f.title) setF((x) => ({ ...x, title: p.name }));
  }, [f.plan, activos, f.title]);
  const submit = async (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    if (marcar({ equipo: !f.equipo && 'Elige el equipo.', title: !f.title?.trim() && 'Escribe el título.' })) return;
    const r = await ejecutar(`/equipos/${f.equipo}/ordenes`, { kind: f.kind, plan_id: f.kind === 'preventivo' ? f.plan : null, title: f.title.trim(),
      description: vacioANull(f.description), scheduled_for: vacioANull(f.scheduled_for), assigned_staff_id: f.assigned }, { success: (x) => `Orden ${x.work_order_code} programada` });
    if (r) { onOpenChange(false); onCreated?.(r); }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <form onSubmit={submit} className="grid gap-4" ref={ref} noValidate>
          <DialogHeader>
            <DialogTitle className="text-base">Programar mantenimiento</DialogTitle>
            <DialogDescription className="text-xs">Crea una orden de trabajo de mantenimiento. Al cerrarla se exige resolución (y evidencia si la configuración lo pide).</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <Campo label="Equipo" required className="col-span-2" error={errores.equipo}><EquipoSelect value={f.equipo} onChange={(v) => setF((p) => ({ ...p, equipo: v, plan: null, title: '' }))} disabled={Boolean(equipoId)} /></Campo>
            <Campo label="Tipo" required><Selector value={f.kind} onChange={set('kind')} options={Object.entries(ORDEN_KIND).map(([v, l]) => ({ value: v, label: l }))} ariaLabel="Tipo de orden" /></Campo>
            {f.kind === 'preventivo' && (
              <Campo label="Plan preventivo" hint={planes.loading ? 'Cargando planes…' : activos.length ? 'Sin plan = preventivo manual.' : 'El equipo no tiene planes activos.'}>
                <Selector value={f.plan} onChange={set('plan')} ninguno="Sin plan" options={activos.map((p) => ({ value: p.id, label: `${p.name} · próximo ${p.next_due_on}${p.open_work_order ? ` (ya tiene ${p.open_work_order.code})` : ''}` }))} ariaLabel="Plan" />
              </Campo>
            )}
            <Campo label="Título" required className="col-span-2" error={errores.title}><Input value={f.title ?? ''} onChange={set('title')} className="h-9 text-xs" maxLength={200} /></Campo>
            <Campo label="Fecha programada"><Input type="date" value={f.scheduled_for ?? ''} onChange={set('scheduled_for')} className="h-9 text-xs" /></Campo>
            <Campo label="Asignada a"><Selector value={f.assigned} onChange={set('assigned')} ninguno="Sin asignar" options={opcionesPersonal(personal, f.assigned)} ariaLabel="Asignada a" /></Campo>
            <Campo label="Descripción" className="col-span-2"><Textarea value={f.description ?? ''} onChange={set('description')} className="min-h-[60px] text-xs" maxLength={4000} /></Campo>
          </div>
          <DialogFooter className="gap-2"><Pie busy={busy} onCancel={() => onOpenChange(false)} submitLabel="Programar" /></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

// ── Registrar falla / incidencia (abre una orden correctiva; puede bloquear la estación) ──────────────
export const FallaDialog = ({ open, onOpenChange, equipoId, onCreated }) => {
  const { personal, ajustes } = useEquipos();
  const { ejecutar, busy } = useComandoEquipos();
  const [f, setF] = useState({});
  const { errores, marcar, limpiar, ref } = useErroresForm();
  useEffect(() => { if (open) { setF({ equipo: equipoId ?? null, origin: 'falla', severity: 'media', title: '', description: '', reported: null, assigned: null, bloquear: false, motivo: '', fin: '' }); limpiar(); } }, [open, equipoId, limpiar]);
  const set = (k) => (v) => setF((p) => ({ ...p, [k]: v?.target ? v.target.value : v }));
  const cfg = ajustes['equipos.mantenimiento']?.payload;
  const automatico = Boolean(cfg?.bloquear_en_falla_critica && f.origin === 'falla' && f.severity === 'alta');
  const submit = async (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    if (marcar({ equipo: !f.equipo && 'Elige el equipo.', title: !f.title?.trim() && 'Escribe el título.' })) return;
    const r = await ejecutar(`/equipos/${f.equipo}/fallas`, { origin: f.origin, severity: f.severity, title: f.title.trim(), description: vacioANull(f.description),
      reported_by_staff_id: f.reported, assigned_staff_id: f.assigned, bloquear: f.bloquear, motivo_bloqueo: vacioANull(f.motivo),
      fin_bloqueo: f.fin ? new Date(f.fin).toISOString() : null },
    { success: (x) => `${f.origin === 'falla' ? 'Falla' : 'Incidencia'} registrada · orden ${x.work_order_code}${x.block_code ? ` · bloqueo ${x.block_code}` : ''}` });
    if (r) { onOpenChange(false); onCreated?.(r); }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <form onSubmit={submit} className="grid gap-4" ref={ref} noValidate>
          <DialogHeader>
            <DialogTitle className="text-base">Registrar falla o incidencia</DialogTitle>
            <DialogDescription className="text-xs">Abre una orden de trabajo correctiva, deja el registro en el historial y avisa a quienes consultan Equipos.</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <Campo label="Equipo" required className="col-span-2" error={errores.equipo}><EquipoSelect value={f.equipo} onChange={set('equipo')} disabled={Boolean(equipoId)} /></Campo>
            <Campo label="Tipo" required><Selector value={f.origin} onChange={set('origin')} options={[{ value: 'falla', label: 'Falla (equipo no opera bien)' }, { value: 'incidencia', label: 'Incidencia' }]} ariaLabel="Tipo de registro" /></Campo>
            <Campo label="Severidad" required><Selector value={f.severity} onChange={set('severity')} options={[{ value: 'alta', label: 'Alta (crítica)' }, { value: 'media', label: 'Media' }, { value: 'baja', label: 'Baja' }]} ariaLabel="Severidad" /></Campo>
            <Campo label="Título" required className="col-span-2" error={errores.title}><Input value={f.title ?? ''} onChange={set('title')} className="h-9 text-xs" maxLength={200} /></Campo>
            <Campo label="Descripción" className="col-span-2"><Textarea value={f.description ?? ''} onChange={set('description')} className="min-h-[60px] text-xs" maxLength={4000} /></Campo>
            <Campo label="Reportado por"><Selector value={f.reported} onChange={set('reported')} ninguno="No indicado" options={opcionesPersonal(personal, f.reported)} ariaLabel="Reportado por" /></Campo>
            <Campo label="Asignada a"><Selector value={f.assigned} onChange={set('assigned')} ninguno="Sin asignar" options={opcionesPersonal(personal, f.assigned)} ariaLabel="Asignada a" /></Campo>
          </div>
          <div className="rounded-lg border p-3">
            <label className="flex items-center justify-between gap-3 text-xs">
              <span className="font-medium">Bloquear la estación del equipo mientras se resuelve</span>
              <Switch checked={f.bloquear || automatico} onCheckedChange={set('bloquear')} disabled={automatico} />
            </label>
            {automatico && <p className="mt-1.5 text-[11px] text-orange-700">La configuración del laboratorio bloquea automáticamente ante una falla de severidad alta.</p>}
            {(f.bloquear || automatico) && (
              <div className="mt-3 grid grid-cols-2 gap-3">
                <Campo label="Motivo del bloqueo" className="col-span-2" hint="Vacío: se usa el título."><Input value={f.motivo ?? ''} onChange={set('motivo')} className="h-9 text-xs" maxLength={1000} /></Campo>
                <Campo label="Vigente hasta" hint="Vacío: hasta liberarlo."><Input type="datetime-local" value={f.fin ?? ''} onChange={set('fin')} className="h-9 text-xs" /></Campo>
              </div>
            )}
            <p className="mt-2 text-[10px] text-muted-foreground">Si la estación está configurada como «Detiene», no entran piezas hasta que un supervisor fuerce con motivo; si solo avisa o aún no se elige, las piezas siguen entrando.</p>
          </div>
          <DialogFooter className="gap-2"><Pie busy={busy} onCancel={() => onOpenChange(false)} submitLabel="Registrar" /></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

// ── Bloqueo productivo manual ─────────────────────────────────────────────────────────────────────
export const BloqueoDialog = ({ open, onOpenChange, equipoId }) => {
  const { personal } = useEquipos();
  const { ejecutar, busy } = useComandoEquipos();
  const [f, setF] = useState({});
  const { errores, marcar, limpiar, ref } = useErroresForm();
  useEffect(() => { if (open) { setF({ equipo: equipoId ?? null, reason: '', inicio: '', fin: '', reported: null, orden: null }); limpiar(); } }, [open, equipoId, limpiar]);
  const ordenes = useApiQuery(open && f.equipo ? `/equipos/ordenes?equipo_id=${f.equipo}&estado=abiertas` : null);
  const set = (k) => (v) => setF((p) => ({ ...p, [k]: v?.target ? v.target.value : v }));
  const submit = async (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    if (marcar({ equipo: !f.equipo && 'Elige el equipo.', reason: !f.reason?.trim() && 'Escribe el motivo del bloqueo.' })) return;
    const r = await ejecutar(`/equipos/${f.equipo}/bloqueos`, { reason: f.reason.trim(), starts_at: f.inicio ? new Date(f.inicio).toISOString() : null,
      ends_at: f.fin ? new Date(f.fin).toISOString() : null, reported_by_staff_id: f.reported, work_order_id: f.orden },
    { success: (x) => `Bloqueo ${x.block_code} registrado · ${x.unidades_afectadas} UP en la estación` });
    if (r) onOpenChange(false);
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <form onSubmit={submit} className="grid gap-4" ref={ref} noValidate>
          <DialogHeader>
            <DialogTitle className="text-base">Registrar bloqueo productivo</DialogTitle>
            <DialogDescription className="text-xs">El equipo queda fuera de servicio y se marca bloqueada su estación asignada durante la vigencia indicada.</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <Campo label="Equipo" required className="col-span-2" error={errores.equipo}><EquipoSelect value={f.equipo} onChange={(v) => setF((p) => ({ ...p, equipo: v, orden: null }))} disabled={Boolean(equipoId)} /></Campo>
            <Campo label="Motivo" required className="col-span-2" error={errores.reason}><Textarea value={f.reason ?? ''} onChange={set('reason')} className="min-h-[60px] text-xs" maxLength={1000} /></Campo>
            <Campo label="Inicio" hint="Vacío: ahora."><Input type="datetime-local" value={f.inicio ?? ''} onChange={set('inicio')} className="h-9 text-xs" /></Campo>
            <Campo label="Vigente hasta" hint="Vacío: hasta liberarlo."><Input type="datetime-local" value={f.fin ?? ''} onChange={set('fin')} className="h-9 text-xs" /></Campo>
            <Campo label="Reportado por"><Selector value={f.reported} onChange={set('reported')} ninguno="No indicado" options={opcionesPersonal(personal, f.reported)} ariaLabel="Reportado por" /></Campo>
            <Campo label="Orden relacionada"><Selector value={f.orden} onChange={set('orden')} ninguno="Ninguna" options={(ordenes.data?.items ?? []).map((w) => ({ value: w.id, label: `${w.code} · ${w.title}` }))} ariaLabel="Orden relacionada" /></Campo>
          </div>
          <p className="flex items-start gap-1.5 text-[11px] text-muted-foreground"><Info className="mt-0.5 h-3.5 w-3.5 shrink-0" /> Si la estación está configurada como «Detiene», no entran piezas hasta que un supervisor fuerce con motivo; si solo avisa o aún no se elige, siguen entrando.</p>
          <DialogFooter className="gap-2"><Pie busy={busy} onCancel={() => onOpenChange(false)} submitLabel="Bloquear" /></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

// ── Registro de uso (horas y ciclos) ──────────────────────────────────────────────────────────────
export const UsoDialog = ({ open, onOpenChange, equipoId }) => {
  const { personal, today } = useEquipos();
  const { ejecutar, busy } = useComandoEquipos();
  const [f, setF] = useState({});
  const { errores, marcar, limpiar, ref } = useErroresForm();
  useEffect(() => { if (open) { setF({ equipo: equipoId ?? null, kind: 'registro', used_on: today ?? '', hours: '', cycles: '', operator: null, note: '' }); limpiar(); } }, [open, equipoId, today, limpiar]);
  const set = (k) => (v) => setF((p) => ({ ...p, [k]: v?.target ? v.target.value : v }));
  const submit = async (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    const hours = (f.hours ?? '').trim() || '0', cycles = f.cycles === '' ? 0 : Number(f.cycles);
    if (marcar({ equipo: !f.equipo && 'Elige el equipo.', used_on: !f.used_on && 'Elige la fecha de uso.',
      hours: !/^-?(0|[1-9][0-9]{0,8})(\.[0-9]{1,2})?$/.test(hours) && 'Horas con punto decimal, hasta 2 decimales (sin separadores de miles).',
      cycles: !Number.isInteger(cycles) && 'Ciclos: un número entero.' })) return;
    const r = await ejecutar(`/equipos/${f.equipo}/uso`, { kind: f.kind, used_on: f.used_on, hours, cycles, operator_staff_id: f.operator, note: vacioANull(f.note) },
      { success: (x) => (Number(x.avisos) ? `Uso registrado · ${x.avisos} aviso(s) de umbral emitido(s)` : 'Uso registrado') });
    if (r) onOpenChange(false);
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <form onSubmit={submit} className="grid gap-4" ref={ref} noValidate>
          <DialogHeader>
            <DialogTitle className="text-base">Registrar uso del equipo</DialogTitle>
            <DialogDescription className="text-xs">Horas activas y ciclos de un día. Los registros no se editan: un error se corrige con un ajuste con motivo.</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <Campo label="Equipo" required className="col-span-2" error={errores.equipo}><EquipoSelect value={f.equipo} onChange={set('equipo')} disabled={Boolean(equipoId)} /></Campo>
            <Campo label="Tipo"><Selector value={f.kind} onChange={set('kind')} options={[{ value: 'registro', label: 'Registro' }, { value: 'ajuste', label: 'Ajuste (corrección)' }]} ariaLabel="Tipo de registro de uso" /></Campo>
            <Campo label="Fecha de uso" required error={errores.used_on}><Input type="date" value={f.used_on ?? ''} max={today ?? undefined} onChange={set('used_on')} className="h-9 text-xs" /></Campo>
            <Campo label="Horas" hint={f.kind === 'ajuste' ? 'Admite negativos.' : 'Hasta 2 decimales.'} error={errores.hours}><Input inputMode="decimal" value={f.hours ?? ''} onChange={set('hours')} className="h-9 text-xs" placeholder="0" /></Campo>
            <Campo label="Ciclos" error={errores.cycles}><Input type="number" value={f.cycles ?? ''} onChange={set('cycles')} className="h-9 text-xs" placeholder="0" /></Campo>
            <Campo label="Operador" className="col-span-2"><Selector value={f.operator} onChange={set('operator')} ninguno="No indicado" options={opcionesPersonal(personal, f.operator)} ariaLabel="Operador" /></Campo>
            <Campo label={f.kind === 'ajuste' ? 'Motivo del ajuste' : 'Nota'} required={f.kind === 'ajuste'} className="col-span-2"><Textarea value={f.note ?? ''} onChange={set('note')} className="min-h-[50px] text-xs" maxLength={1000} /></Campo>
          </div>
          <DialogFooter className="gap-2"><Pie busy={busy} onCancel={() => onOpenChange(false)} submitLabel="Registrar uso" /></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

// ── Vida útil: evaluación de desgaste y reposición planificada ─────────────────────────────────────
export const VidaUtilDialog = ({ open, onOpenChange, item }) => {
  const { ejecutar, busy } = useComandoEquipos();
  const [f, setF] = useState({});
  useEffect(() => { if (open) setF({ wear: item?.wear_level ?? 'moderado', note: item?.wear_note ?? '', fechaRep: item?.replacement_target_date ?? '', notaRep: item?.replacement_note ?? '' }); }, [open, item]);
  const set = (k) => (v) => setF((p) => ({ ...p, [k]: v?.target ? v.target.value : v }));
  const submit = async (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    const r = await ejecutar(`/equipos/${item.id}/vida-util`, { expected_revision: item.revision, wear_level: f.wear, wear_note: vacioANull(f.note),
      replacement_target_date: vacioANull(f.fechaRep), replacement_note: vacioANull(f.notaRep) }, { success: 'Evaluación de vida útil registrada' });
    if (r) onOpenChange(false);
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle className="text-base">Planificar reposición</DialogTitle>
            <DialogDescription className="text-xs">{item?.code} · {item?.name}. Estimación operativa; la depreciación contable la gobierna Finanzas.</DialogDescription>
          </DialogHeader>
          <Campo label="Desgaste evaluado" required><Selector value={f.wear} onChange={set('wear')} options={[{ value: 'bajo', label: 'Bajo' }, { value: 'moderado', label: 'Moderado' }, { value: 'alto', label: 'Alto' }]} ariaLabel="Desgaste" /></Campo>
          <Campo label="Observación del desgaste"><Textarea value={f.note ?? ''} onChange={set('note')} className="min-h-[50px] text-xs" maxLength={1000} /></Campo>
          <Campo label="Reposición planificada para"><Input type="date" value={f.fechaRep ?? ''} onChange={set('fechaRep')} className="h-9 text-xs" /></Campo>
          <Campo label="Nota de reposición"><Textarea value={f.notaRep ?? ''} onChange={set('notaRep')} className="min-h-[50px] text-xs" maxLength={1000} /></Campo>
          <DialogFooter className="gap-2"><Pie busy={busy} onCancel={() => onOpenChange(false)} submitLabel="Guardar evaluación" /></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

// ── Archivos adjuntos (manuales, fotos, certificados, evidencias) ───────────────────────────────────
export const Adjuntos = ({ entidad, id, puedeGestionar, categoria, visibilidad = 'interna', titulo, vacio = 'Sin archivos.', filtrar, onCount, compacto }) => {
  const { enviarComando, subirArchivo } = useCommand();
  const q = useApiQuery(id ? `/archivos?entidad=${entidad}&id=${id}` : null);
  const input = useRef(null);
  const [subiendo, setSubiendo] = useState(false);
  const [retirar, setRetirar] = useState(null);
  const [retirando, setRetirando] = useState(false);
  const items = useMemo(() => (q.data?.items ?? []).filter((a) => !filtrar || filtrar(a)), [q.data, filtrar]);
  useEffect(() => { if (q.data) onCount?.(items.length); }, [q.data, items.length, onCount]);
  const elegir = async (ev) => {
    const file = ev.target.files?.[0];
    ev.target.value = '';
    if (!file) return;
    setSubiendo(true);
    try {
      await subirArchivo({ entidad, id, file, visibilidad, categoria });
      toast.success(`Archivo ${file.name} adjuntado`);
      q.reload();
    } catch (error) {
      toast.error(describeError(error));
    } finally { setSubiendo(false); }
  };
  const confirmarRetiro = async (reason) => {
    setRetirando(true);
    try {
      await enviarComando(`/archivos/${retirar.id}/retiro`, { reason });
      toast.success('Archivo retirado');
      q.reload();
      return true;
    } catch (error) { toast.error(describeError(error)); return false; } finally { setRetirando(false); }
  };
  return (
    <div className={cn('rounded-lg border bg-card', compacto ? 'p-2.5' : 'p-3')}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-foreground">{titulo}</span>
        {puedeGestionar && (
          <>
            <input ref={input} type="file" accept=".pdf,.png,.jpg,.jpeg,.webp" className="hidden" onChange={elegir} aria-label={`Adjuntar a ${titulo}`} />
            <Button type="button" variant="ghost" size="sm" className="h-7 gap-1 px-2 text-[11px] text-primary" disabled={subiendo} onClick={() => input.current?.click()}>
              {subiendo ? <Loader2 className="h-3 w-3 animate-spin" /> : <Upload className="h-3 w-3" />} Adjuntar
            </Button>
          </>
        )}
      </div>
      {q.loading && !q.data ? <p className="mt-2 text-[11px] text-muted-foreground">Cargando archivos…</p>
        : q.error ? <p className="mt-2 text-[11px] text-red-700">{describeError(q.error)}</p>
          : items.length === 0 ? <p className="mt-2 text-[11px] text-muted-foreground">{vacio}</p>
            : (
              <ul className="mt-2 space-y-1.5">
                {items.map((a) => (
                  <li key={a.id} className="flex items-center gap-2 text-[12px]">
                    <Paperclip className="h-3.5 w-3.5 shrink-0 text-primary" />
                    <span className="min-w-0 flex-1 truncate font-mono text-[11px]" title={`${a.file_name} · ${a.uploaded_by}`}>{a.file_name}</span>
                    {['application/pdf', 'image/png', 'image/jpeg', 'image/webp'].includes(a.media_type) && (
                      <Button type="button" variant="ghost" size="sm" className="h-6 gap-1 px-1.5 text-[11px] text-primary" onClick={() => window.open(`/api/v1/archivos/${a.id}/contenido?ver=1`, '_blank', 'noopener')}>
                        <ExternalLink className="h-3 w-3" /> Abrir
                      </Button>
                    )}
                    <Button type="button" variant="ghost" size="icon" className="h-6 w-6" aria-label={`Descargar ${a.file_name}`}
                      onClick={() => download(`/archivos/${a.id}/contenido`, a.file_name).catch((e) => toast.error(describeError(e)))}><Download className="h-3 w-3" /></Button>
                    {puedeGestionar && <Button type="button" variant="ghost" size="icon" className="h-6 w-6" aria-label={`Retirar ${a.file_name}`} onClick={() => setRetirar(a)}><X className="h-3 w-3" /></Button>}
                  </li>
                ))}
              </ul>
            )}
      <MotivoDialog open={Boolean(retirar)} onOpenChange={(o) => !o && setRetirar(null)} title="Retirar archivo" description={retirar?.file_name}
        confirmLabel="Retirar" destructive busy={retirando} onConfirm={confirmarRetiro} />
    </div>
  );
};

// ── Costos de la orden (refacciones como texto/costo) ─────────────────────────────────────────────
// Cada línea lleva su clave de idempotencia desde que se crea: si se reintenta, el servidor reconoce lo ya registrado.
const nuevaLinea = () => ({ key: newKey(), concept: 'refaccion', description: '', quantity: '', amount: '' });
const LineasEditor = ({ lineas, setLineas, verEconomia }) => (
  <div className="grid gap-2">
    {lineas.map((l, i) => (
      <div key={l.key ?? i} className="grid grid-cols-12 items-start gap-1.5">
        <div className="col-span-4"><Selector value={l.concept} onChange={(v) => setLineas((p) => p.map((x, j) => (j === i ? { ...x, concept: v } : x)))}
          options={Object.entries(CONCEPTO_COSTO).map(([v, label]) => ({ value: v, label }))} ariaLabel="Concepto" /></div>
        <Input className={cn('h-9 text-xs', verEconomia ? 'col-span-4' : 'col-span-5')} placeholder="Descripción" value={l.description} maxLength={200}
          onChange={(e) => setLineas((p) => p.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)))} aria-label="Descripción" />
        <Input className={cn('h-9 text-xs', verEconomia ? 'col-span-1' : 'col-span-2')} placeholder="Cant." inputMode="decimal" value={l.quantity}
          onChange={(e) => setLineas((p) => p.map((x, j) => (j === i ? { ...x, quantity: e.target.value } : x)))} aria-label="Cantidad" />
        {verEconomia && <Input className="col-span-2 h-9 text-xs" placeholder="Importe" inputMode="decimal" value={l.amount}
          onChange={(e) => setLineas((p) => p.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))} aria-label="Importe" />}
        <Button type="button" variant="ghost" size="icon" className="col-span-1 h-9 w-9" onClick={() => setLineas((p) => p.filter((_, j) => j !== i))} aria-label="Quitar línea"><Trash2 className="h-3.5 w-3.5" /></Button>
      </div>
    ))}
    <Button type="button" variant="ghost" size="sm" className="h-7 w-fit gap-1 text-[11px]" onClick={() => setLineas((p) => [...p, nuevaLinea()])}>
      <Plus className="h-3 w-3" /> Agregar refacción o costo
    </Button>
    {!verEconomia && <p className="text-[10px] text-muted-foreground">Los importes los registra Finanzas o Administración (permiso económico).</p>}
  </div>
);
const lineasBody = (lineas) => {
  const out = [];
  for (const l of lineas) {
    if (!l.description.trim()) continue;
    const q = l.quantity.trim(), a = l.amount?.trim?.() ?? '';
    if (q && !/^(0|[1-9][0-9]{0,9})(\.[0-9]{1,4})?$/.test(q)) throw new Error(`Cantidad inválida en «${l.description}»`);
    if (a && !/^(0|[1-9][0-9]{0,11})(\.[0-9]{1,2})?$/.test(a)) throw new Error(`Importe inválido en «${l.description}»`);
    if (l.concept !== 'refaccion' && !a) throw new Error(`«${l.description}» requiere importe`);
    out.push({ concept: l.concept, description: l.description.trim(), quantity: q || null, amount: a || null });
  }
  return out;
};

export const CostoDialog = ({ open, onOpenChange, orden }) => {
  const { verEconomia } = useEquipos();
  const { ejecutar, busy } = useComandoEquipos();
  const [lineas, setLineas] = useState([]);
  useEffect(() => { if (open) setLineas([nuevaLinea()]); }, [open]);
  const submit = async (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    let pendientes;
    try { pendientes = lineas.filter((l) => l.description.trim()).map((l) => ({ key: l.key, body: lineasBody([l])[0] })); } catch (e) { toast.error(e.message); return; }
    if (!pendientes.length) { toast.error('Agrega al menos una línea'); return; }
    // Un comando por línea, cada uno con su clave: la registrada sale de la lista y un reintento solo envía las pendientes.
    for (const { key, body } of pendientes) {
      const r = await ejecutar(`/equipos/ordenes/${orden.id}/costos`, body, { success: `Registrado: ${body.description}`, key });
      if (!r) return;
      setLineas((p) => p.filter((x) => x.key !== key));
    }
    onOpenChange(false);
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle className="text-base">Refacciones y costos · {orden?.code}</DialogTitle>
            <DialogDescription className="text-xs">Las líneas no se editan; un error se corrige anulándolo (contramovimiento). Equipos no descuenta existencias de Inventarios.</DialogDescription>
          </DialogHeader>
          <LineasEditor lineas={lineas} setLineas={setLineas} verEconomia={verEconomia} />
          <DialogFooter className="gap-2"><Pie busy={busy} onCancel={() => onOpenChange(false)} submitLabel="Registrar" /></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

// ── Cierre de orden (resolución, checklist, evidencia, refacciones y costos) ───────────────────────────
export const CierreSheet = ({ open, onOpenChange, orden, liberarPorDefecto = false, onClosed }) => {
  const { verEconomia, puedeGestionar, ajustes } = useEquipos();
  const { ejecutar, busy } = useComandoEquipos();
  const [resolucion, setResolucion] = useState('');
  const [checks, setChecks] = useState({});
  const [lineas, setLineas] = useState([]);
  const [liberar, setLiberar] = useState(false);
  const [evidencias, setEvidencias] = useState(0);
  useEffect(() => {
    if (!open) return;
    setResolucion(''); setChecks({}); setLineas([]); setLiberar(liberarPorDefecto || Boolean(orden?.open_blocks?.length)); setEvidencias(orden?.evidence_count ?? 0);
  }, [open, orden, liberarPorDefecto]);
  const exigeEvidencia = Boolean(ajustes['equipos.mantenimiento']?.payload?.exigir_evidencia_cierre);
  const submit = async (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    if (!resolucion.trim()) { toast.error('La resolución es obligatoria'); return; }
    let body;
    try { body = lineasBody(lineas); } catch (e) { toast.error(e.message); return; }
    const r = await ejecutar(`/equipos/ordenes/${orden.id}/cierre`, { expected_revision: orden.revision, resolution: resolucion.trim(),
      checklist_results: (orden.checklist ?? []).map((i) => ({ id: i.id, checked: Boolean(checks[i.id]) })), lineas: body, liberar_bloqueos: liberar },
    { success: (x) => `Orden ${x.work_order_code} cerrada${x.next_due_on ? ` · próximo servicio ${x.next_due_on}` : ''}${Number(x.blocks_released) ? ` · ${x.blocks_released} bloqueo(s) liberado(s)` : ''}` });
    if (r) { onOpenChange(false); onClosed?.(r); }
  };
  if (!orden) return null;
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-xl">
        <form onSubmit={submit} className="grid gap-4">
          <SheetHeader>
            <SheetTitle className="text-base">Cerrar orden {orden.code}</SheetTitle>
            <SheetDescription className="text-xs">{orden.equipment_code} · {orden.title}</SheetDescription>
          </SheetHeader>
          {(orden.checklist ?? []).length > 0 && (
            <div className="grid gap-1.5">
              <span className="text-[11px] font-medium">Checklist del plan</span>
              {orden.checklist.map((i) => (
                <label key={i.id} className="flex items-center gap-2.5 rounded-lg border bg-card px-3 py-2 text-[12px]">
                  <Checkbox checked={Boolean(checks[i.id])} onCheckedChange={(v) => setChecks((p) => ({ ...p, [i.id]: v === true }))} />
                  {i.label}
                </label>
              ))}
            </div>
          )}
          <Campo label="Resolución / trabajo realizado" required><Textarea value={resolucion} onChange={(e) => setResolucion(e.target.value)} className="min-h-[80px] text-xs" maxLength={4000} /></Campo>
          <Adjuntos entidad="equipo_ot" id={orden.id} puedeGestionar={puedeGestionar} categoria="evidencia" visibilidad="interna" onCount={setEvidencias}
            titulo={`Evidencia${exigeEvidencia ? ' (obligatoria para cerrar)' : ''}`} vacio="Sin evidencia adjunta (PDF o imagen)." />
          <div className="grid gap-1.5">
            <span className="text-[11px] font-medium">Refacciones y costos</span>
            <LineasEditor lineas={lineas} setLineas={setLineas} verEconomia={verEconomia} />
          </div>
          {orden.open_blocks?.length > 0 && (
            <label className="flex items-center justify-between gap-3 rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-xs text-orange-800">
              <span className="flex items-center gap-1.5"><ShieldAlert className="h-3.5 w-3.5" /> Liberar {orden.open_blocks.map((b) => b.code).join(', ')} al cerrar</span>
              <Switch checked={liberar} onCheckedChange={setLiberar} />
            </label>
          )}
          {exigeEvidencia && evidencias === 0 && <p className="text-[11px] text-amber-700">Adjunta al menos un archivo de evidencia antes de cerrar.</p>}
          <SheetFooter className="gap-2 pb-4"><Pie busy={busy} onCancel={() => onOpenChange(false)} submitLabel={<><CheckCircle2 className="h-4 w-4" /> Cerrar orden</>} disabled={exigeEvidencia && evidencias === 0} /></SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
};

// Línea de costo con su anulación (contramovimiento).
export const LineaCosto = ({ l, verEconomia, puedeAnular, onAnular }) => (
  <div className={cn('flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px]', (l.reversed || l.reverses_line_id) && 'text-muted-foreground')}>
    <span className="min-w-0 truncate">
      <span className="font-medium text-foreground/80">{CONCEPTO_COSTO[l.concept]}</span> · {l.description}
      {l.quantity && <span> × {Number(l.quantity)}</span>}
      {l.reverses_line_id && <span className="ml-1 italic">(anulación: {l.reason})</span>}
      {l.reversed && <span className="ml-1 italic">(anulada)</span>}
    </span>
    <span className="flex shrink-0 items-center gap-2">
      {verEconomia && <span className="font-mono tabular-nums">{l.amount === null ? 'sin costo' : money(l.amount)}</span>}
      {puedeAnular && !l.reversed && !l.reverses_line_id && (
        <Button type="button" variant="ghost" size="sm" className="h-6 px-1.5 text-[10px]" onClick={() => onAnular(l)}>Anular</Button>
      )}
    </span>
  </div>
);
