import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  Building2, Users, MapPin, Stethoscope, Eye, Wallet, Settings2, CheckCircle2, ChevronLeft, ChevronRight, Plus, Trash2, ShieldCheck, Lock, Info, Loader2,
} from 'lucide-react';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription, SheetFooter } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import { CLINICA_ESTADO, ESPECIALIDADES, QUIEN_CREA_ORDENES, QUIEN_APRUEBA, VIS_OPCIONES, CANALES, CANAL_ORDER } from './catalogos';
import { useEnvio, ErrorEnvio, Selector, Chips, Campo } from './Dialogos';
import { money } from './shared';

const STEPS = [
  { id: 'generales', label: 'Datos generales', icon: Building2 },
  { id: 'contactos', label: 'Contactos administrativos', icon: Users },
  { id: 'direccion', label: 'Dirección comercial', icon: MapPin },
  { id: 'dentistas', label: 'Dentistas asociados', icon: Stethoscope },
  { id: 'visualizacion', label: 'Permisos de visualización', icon: Eye },
  { id: 'financiero', label: 'Responsable financiero', icon: Wallet },
  { id: 'config', label: 'Creación y aprobación', icon: Settings2 },
  { id: 'revision', label: 'Revisión', icon: CheckCircle2 },
];
const CORREO = /^[^@\s]{1,64}@[^@\s]{1,190}$/;
const MONTO = /^(0|[1-9][0-9]{0,11})(\.[0-9]{1,2})?$/;
const emptyContacto = () => ({ nombre: '', rol: '', telefono: '', email: '', es_principal: false });
// La visibilidad por defecto es la mínima (solo «Órdenes»), igual que el valor por defecto de la base (021).
const inicial = (estado) => ({
  nombreComercial: '', codigo: '', razonSocial: '', estado, telefono: '', email: '', horarios: '', canales: [],
  direccion: '', sede: null, zona: null, contactos: [emptyContacto()], dentistasAsociados: [], visualizacion: ['ordenes'],
  respNombre: '', respRol: '', respEmail: '', respTelefono: '',
  segmento: null, lista: null, diasCredito: '', limiteCredito: '', quienCreaOrdenes: 'dentistas', quienApruebaCargos: 'laboratorio',
});

const AltaClinica = ({ open, onOpenChange, perms, opciones, onCreated }) => {
  const estadosIniciales = useMemo(() => opciones?.transiciones?.estados_iniciales ?? [], [opciones]);
  const [step, setStep] = useState(0);
  const [form, setForm] = useState(() => inicial(estadosIniciales[0] ?? 'prospecto'));
  const envio = useEnvio();
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  // Si la configuración llega después (o cambia), el estado inicial propuesto es el primero admitido.
  useEffect(() => {
    if (estadosIniciales.length) setForm((f) => (estadosIniciales.includes(f.estado) ? f : { ...f, estado: estadosIniciales[0] }));
  }, [estadosIniciales]);
  const dentistas = opciones?.dentistas ?? [];

  const toggleDentista = (id) => setForm((f) => ({ ...f, dentistasAsociados: f.dentistasAsociados.includes(id) ? f.dentistasAsociados.filter((x) => x !== id) : [...f.dentistasAsociados, id] }));
  const toggleVis = (key) => setForm((f) => ({ ...f, visualizacion: f.visualizacion.includes(key) ? f.visualizacion.filter((x) => x !== key) : [...f.visualizacion, key] }));
  const updateContacto = (i, k, v) => setForm((f) => ({ ...f, contactos: f.contactos.map((c, idx) => (idx === i ? { ...c, [k]: v } : c)) }));
  const addContacto = () => setForm((f) => ({ ...f, contactos: [...f.contactos, emptyContacto()] }));
  const removeContacto = (i) => setForm((f) => ({ ...f, contactos: f.contactos.filter((_, idx) => idx !== i) }));

  // Validaciones de presentación; el servidor repite todas (y las de negocio) al registrar.
  const errores = useMemo(() => {
    const e = {};
    if (!form.nombreComercial.trim()) e[0] = 'El nombre comercial es obligatorio.';
    else if (!estadosIniciales.includes(form.estado)) e[0] = 'Estado inicial no admitido por la configuración.';
    else if (form.email.trim() && !CORREO.test(form.email.trim())) e[0] = 'Correo de la clínica con formato inválido.';
    const malContacto = form.contactos.find((c) => (c.rol || c.telefono || c.email) && !c.nombre.trim());
    if (malContacto) e[1] = 'Cada contacto con datos necesita nombre.';
    else if (form.contactos.some((c) => c.email.trim() && !CORREO.test(c.email.trim()))) e[1] = 'Algún correo de contacto tiene formato inválido.';
    const conResp = form.respRol || form.respEmail || form.respTelefono;
    if (conResp && !form.respNombre.trim()) e[5] = 'El responsable financiero necesita nombre.';
    else if (form.respEmail.trim() && !CORREO.test(form.respEmail.trim())) e[5] = 'Correo del responsable con formato inválido.';
    else if (form.limiteCredito !== '' && !MONTO.test(form.limiteCredito)) e[5] = 'Límite de crédito inválido (hasta 2 decimales).';
    return e;
  }, [form, estadosIniciales]);
  const canNext = !errores[step];

  const reset = () => { setStep(0); setForm(inicial(estadosIniciales[0] ?? 'prospecto')); envio.setError(null); };

  const guardar = async () => {
    const primerError = Object.keys(errores)[0];
    if (primerError !== undefined) { setStep(Number(primerError)); return; }
    const contactos = form.contactos.filter((c) => c.nombre.trim()).map((c) => ({ nombre: c.nombre, rol: c.rol || null, telefono: c.telefono || null, email: c.email || null,
      es_principal: c.es_principal }));
    const body = {
      nombre: form.nombreComercial, codigo: form.codigo || null, razon_social: form.razonSocial || null, estado: form.estado, telefono: form.telefono || null,
      email: form.email || null, horario: form.horarios || null, direccion: form.direccion || null, canales: form.canales, sede_id: form.sede, zona: form.zona,
      contactos, responsable: form.respNombre.trim() ? { nombre: form.respNombre, rol: form.respRol || null, email: form.respEmail || null, telefono: form.respTelefono || null } : null,
      dentistas: form.dentistasAsociados, portal: { visibilidad: form.visualizacion, quien_crea: form.quienCreaOrdenes, quien_aprueba: form.quienApruebaCargos },
      ...(perms.economia && (form.segmento || form.lista || form.diasCredito !== '' || form.limiteCredito !== '')
        ? { condiciones: { segmento_id: form.segmento, lista_precios_id: form.lista, dias_credito: form.diasCredito === '' ? null : Number(form.diasCredito),
          limite_credito: form.limiteCredito === '' ? null : form.limiteCredito } } : {}),
    };
    const r = await envio.enviar('/dentistas/clientes', body);
    if (r) {
      toast.success('Clínica registrada', { description: `${form.nombreComercial} · ${CLINICA_ESTADO[form.estado].label} · ${r.dentistas_vinculados} dentista(s) asociado(s).` });
      onOpenChange(false);
      reset();
      onCreated?.(r.customer_id);
    }
  };

  const StepIcon = STEPS[step].icon;
  const segmentoNombre = opciones?.segmentos?.find((s) => s.id === form.segmento)?.name;
  const listaNombre = opciones?.listas_precios?.find((l) => l.id === form.lista)?.name;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="flex w-full flex-col gap-0 p-0 sm:max-w-2xl">
        <SheetHeader className="shrink-0 border-b px-5 py-4">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-100 text-sky-700"><Building2 className="h-4 w-4" /></div>
            <div>
              <SheetTitle className="text-sm">Alta de clínica · cuenta matriz</SheetTitle>
              <SheetDescription className="text-[11px]">Registra una clínica (cliente responsable) y los dentistas que trabajan para ella.</SheetDescription>
            </div>
          </div>
          <div className="no-scrollbar mt-3 flex items-center gap-1 overflow-x-auto">
            {STEPS.map((s, i) => {
              const Icon = s.icon;
              const active = i === step;
              const done = i < step && !errores[i];
              return (
                <button key={s.id} type="button" onClick={() => setStep(i)} aria-current={active ? 'step' : undefined}
                  className={cn('flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors',
                    active ? 'border-primary bg-primary/5 text-primary' : errores[i] && i < step ? 'border-red-200 bg-red-50 text-red-700' : done ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-border bg-card text-muted-foreground')}>
                  <Icon className="h-3 w-3" />
                  <span className="hidden sm:inline">{s.label}</span>
                  <span className="sm:hidden">{i + 1}</span>
                </button>
              );
            })}
          </div>
        </SheetHeader>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">
          {!perms.gestionar && (
            <div className="mb-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-700">
              <Lock className="mt-0.5 h-4 w-4 shrink-0" /><p>Tu perfil es de solo lectura: el servidor rechazará el alta.</p>
            </div>
          )}

          {step === 0 && (
            <div className="space-y-4">
              <StepTitle icon={StepIcon} title="Datos generales de la clínica" desc="Identidad comercial y estado inicial de la relación." />
              <div className="grid gap-3 sm:grid-cols-2">
                <FieldInput label="Nombre comercial" required value={form.nombreComercial} onChange={(v) => set('nombreComercial', v)} placeholder="Ej. Clínica Dental Centro" maxLength={200} />
                <FieldInput label="Código (opcional)" value={form.codigo} onChange={(v) => set('codigo', v)} placeholder="Ej. CLN-007" maxLength={40} />
                <FieldInput label="Razón social" value={form.razonSocial} onChange={(v) => set('razonSocial', v)} placeholder="Ej. Clínica Dental (ejemplo) S.C." maxLength={200} />
                <Campo label="Estado inicial" required hint={estadosIniciales.length ? 'Estados admitidos por la configuración vigente.' : 'Configuración de estados pendiente.'}>
                  <Selector value={form.estado} onChange={(v) => set('estado', v)} options={estadosIniciales.map((k) => ({ value: k, label: CLINICA_ESTADO[k]?.label ?? k }))} />
                </Campo>
                <FieldInput label="Teléfono" value={form.telefono} onChange={(v) => set('telefono', v)} placeholder="+52 …" maxLength={40} />
                <FieldInput label="Correo" value={form.email} onChange={(v) => set('email', v)} placeholder="contacto@clinica.example" maxLength={255} />
                <FieldInput label="Horarios" value={form.horarios} onChange={(v) => set('horarios', v)} placeholder="Lun–Vie 09:00–19:00" maxLength={200} />
              </div>
              <div className="space-y-1.5">
                <Label className="text-[11px] text-muted-foreground">Canales preferidos</Label>
                <Chips value={form.canales} onChange={(v) => set('canales', v)} options={CANAL_ORDER.map((k) => ({ value: k, label: CANALES[k].label }))} />
              </div>
            </div>
          )}

          {step === 1 && (
            <div className="space-y-4">
              <StepTitle icon={StepIcon} title="Contactos administrativos" desc="Personas de la clínica para coordinación y recepción. Los contactos sin nombre no se registran." />
              <div className="space-y-3">
                {form.contactos.map((c, i) => (
                  <div key={i} className="rounded-lg border bg-card p-3">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-muted-foreground">Contacto {i + 1}</span>
                      {form.contactos.length > 1 && (
                        <Button variant="ghost" size="sm" className="h-7 gap-1 px-2 text-[11px] text-red-600" onClick={() => removeContacto(i)}><Trash2 className="h-3 w-3" /> Quitar</Button>
                      )}
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <FieldInput label="Nombre" value={c.nombre} onChange={(v) => updateContacto(i, 'nombre', v)} maxLength={160} />
                      <FieldInput label="Rol" value={c.rol} onChange={(v) => updateContacto(i, 'rol', v)} placeholder="Recepción / coordinación" maxLength={120} />
                      <FieldInput label="Teléfono" value={c.telefono} onChange={(v) => updateContacto(i, 'telefono', v)} maxLength={40} />
                      <FieldInput label="Correo" value={c.email} onChange={(v) => updateContacto(i, 'email', v)} maxLength={255} />
                    </div>
                    <label className="mt-2 flex items-center gap-2 text-[11px] text-muted-foreground"><Switch checked={c.es_principal} onCheckedChange={(v) => updateContacto(i, 'es_principal', v)} /> Contacto principal</label>
                  </div>
                ))}
                {form.contactos.length < 20 && <Button variant="outline" size="sm" className="gap-1.5" onClick={addContacto}><Plus className="h-3.5 w-3.5" /> Agregar contacto</Button>}
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <StepTitle icon={StepIcon} title="Dirección comercial" desc="Domicilio de la clínica para entregas y referencia." />
              <FieldInput label="Dirección comercial" value={form.direccion} onChange={(v) => set('direccion', v)} placeholder="Calle, número, colonia, ciudad" maxLength={500} />
              <div className="grid gap-3 sm:grid-cols-2">
                <Campo label="Sede que la atiende">
                  <Selector value={form.sede} onChange={(v) => set('sede', v)} ninguno="Sin sede" options={(opciones?.sedes ?? []).map((s) => ({ value: s.id, label: s.name }))} /></Campo>
                <Campo label="Zona de reparto">
                  <Selector value={form.zona} onChange={(v) => set('zona', v)} ninguno="Sin zona" options={(opciones?.zonas ?? []).map((z) => ({ value: z.code, label: z.label }))} /></Campo>
              </div>
              <p className="flex items-start gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-[11px] text-blue-700">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                Los datos fiscales (domicilio fiscal, RFC, CFDI) no se capturan en este sistema: no hay reglas fiscales confirmadas y los gobierna Finanzas.
              </p>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <StepTitle icon={StepIcon} title="Dentistas asociados" desc="Doctores que trabajan para esta clínica; podrán ser solicitantes de sus órdenes." />
              <p className="text-[11px] text-muted-foreground">Un doctor puede trabajar para varias clínicas y además como independiente: cada orden lleva su cliente responsable explícito. Solo se listan doctores activos.</p>
              <div className="max-h-[50dvh] divide-y overflow-y-auto rounded-lg border">
                {dentistas.filter((d) => d.activo).length === 0 && <p className="px-3 py-2 text-[11px] text-muted-foreground">Sin doctores registrados.</p>}
                {dentistas.filter((d) => d.activo).map((d) => {
                  const checked = form.dentistasAsociados.includes(d.id);
                  return (
                    <button key={d.id} type="button" onClick={() => toggleDentista(d.id)} aria-pressed={checked}
                      className={cn('flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors', checked ? 'bg-primary/5' : 'hover:bg-muted/40')}>
                      <div className={cn('flex h-4 w-4 shrink-0 items-center justify-center rounded border', checked ? 'border-primary bg-primary text-primary-foreground' : 'border-border')}>
                        {checked && <CheckCircle2 className="h-3 w-3" />}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[12px] font-medium text-foreground">{d.nombre}</p>
                        <p className="truncate text-[11px] text-muted-foreground">{ESPECIALIDADES[d.especialidad] ?? 'Sin especialidad'}{d.vinculos.length ? ` · también en: ${d.vinculos.map((v) => v.nombre).join(', ')}` : ''}</p>
                      </div>
                      {d.codigo && <span className="shrink-0 font-mono text-[10px] text-muted-foreground">{d.codigo}</span>}
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] text-muted-foreground">{form.dentistasAsociados.length} dentista(s) seleccionado(s). Puedes asociar más adelante desde la ficha de la clínica.</p>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-4">
              <StepTitle icon={StepIcon} title="Permisos de visualización" desc="Qué vería la clínica en su portal (hoy solo existe la vista previa interna)." />
              <div className="space-y-2">
                {VIS_OPCIONES.map((o) => {
                  const checked = form.visualizacion.includes(o.key);
                  return (
                    <button key={o.key} type="button" onClick={() => toggleVis(o.key)} aria-pressed={checked}
                      className={cn('flex w-full items-start gap-3 rounded-lg border p-3 text-left transition-colors', checked ? 'border-primary/40 bg-primary/5' : 'border-border bg-card hover:bg-muted/40')}>
                      <div className={cn('mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border', checked ? 'border-primary bg-primary text-primary-foreground' : 'border-border')}>
                        {checked && <CheckCircle2 className="h-3 w-3" />}
                      </div>
                      <div className="min-w-0"><p className="text-[12px] font-medium text-foreground">{o.label}</p><p className="mt-0.5 text-[11px] text-muted-foreground">{o.desc}</p></div>
                    </button>
                  );
                })}
              </div>
              <p className="flex items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-700">
                <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                La clínica nunca verá costos de producción, márgenes, compras, inventario, nómina, pagos internos, conciliaciones ni notas privadas del laboratorio. Los dentistas que actúan para la clínica no ven precios ni órdenes de otros dentistas (ACC-03).
              </p>
            </div>
          )}

          {step === 5 && (
            <div className="space-y-4">
              <StepTitle icon={StepIcon} title="Responsable financiero de la clínica" desc="Contacto para pagos y facturación (opcional)." />
              <div className="grid gap-3 sm:grid-cols-2">
                <FieldInput label="Nombre" value={form.respNombre} onChange={(v) => set('respNombre', v)} maxLength={160} />
                <FieldInput label="Rol" value={form.respRol} onChange={(v) => set('respRol', v)} placeholder="Pagos y facturación" maxLength={120} />
                <FieldInput label="Correo" value={form.respEmail} onChange={(v) => set('respEmail', v)} maxLength={255} />
                <FieldInput label="Teléfono" value={form.respTelefono} onChange={(v) => set('respTelefono', v)} maxLength={40} />
              </div>
              {perms.economia ? (
                <fieldset className="space-y-3 rounded-lg border p-3">
                  <legend className="px-1 text-[11px] font-semibold">Condiciones comerciales (economía)</legend>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Campo label="Segmento comercial">
                      <Selector value={form.segmento} onChange={(v) => set('segmento', v)} ninguno="Sin segmento" options={(opciones?.segmentos ?? []).map((s) => ({ value: s.id, label: s.name }))} /></Campo>
                    <Campo label="Lista de precios">
                      <Selector value={form.lista} onChange={(v) => set('lista', v)} ninguno="La del segmento o la general" options={(opciones?.listas_precios ?? []).map((l) => ({ value: l.id, label: l.name }))} /></Campo>
                    <FieldInput label="Días de crédito" value={form.diasCredito} onChange={(v) => set('diasCredito', v.replace(/[^0-9]/g, '').slice(0, 3))} placeholder="Por defecto de la política" />
                    <FieldInput label="Límite de crédito (MXN)" value={form.limiteCredito} onChange={(v) => set('limiteCredito', v)} placeholder="0.00" />
                  </div>
                  <p className="text-[11px] text-muted-foreground">Referencia comercial; la ratifica Finanzas. Sin cálculo de impuestos.</p>
                </fieldset>
              ) : (
                <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground"><Lock className="h-3 w-3" /> Las condiciones comerciales (segmento, lista de precios y crédito) requieren permiso de economía; se pueden registrar después desde la ficha.</p>
              )}
            </div>
          )}

          {step === 6 && (
            <div className="space-y-4">
              <StepTitle icon={StepIcon} title="Creación y aprobación de órdenes" desc="Registro de la cuenta matriz; sin portal externo no tiene efecto operativo todavía." />
              <div className="space-y-3">
                <Campo label="¿Quién puede crear órdenes?">
                  <Selector value={form.quienCreaOrdenes} onChange={(v) => set('quienCreaOrdenes', v)} options={Object.entries(QUIEN_CREA_ORDENES).map(([value, label]) => ({ value, label }))} /></Campo>
                <Campo label="¿Quién aprueba órdenes o cargos?">
                  <Selector value={form.quienApruebaCargos} onChange={(v) => set('quienApruebaCargos', v)} options={Object.entries(QUIEN_APRUEBA).map(([value, label]) => ({ value, label }))} /></Campo>
              </div>
              <p className="flex items-start gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-[11px] text-blue-700">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                Hoy capturan órdenes los dentistas vinculados y Recepción; el laboratorio revisa y aprueba. «Dentistas ven precios» y «ven órdenes de otros» no existen: contradicen ACC-03.
              </p>
            </div>
          )}

          {step === STEPS.length - 1 && (
            <div className="space-y-4">
              <StepTitle icon={StepIcon} title="Revisión del alta" desc="Confirma los datos antes de registrar la clínica." />
              <ReviewBlock title="Datos generales" rows={[['Nombre comercial', form.nombreComercial || '—'], ['Código', form.codigo || '—'], ['Razón social', form.razonSocial || '—'],
                ['Estado inicial', CLINICA_ESTADO[form.estado]?.label || '—'], ['Teléfono', form.telefono || '—'], ['Correo', form.email || '—'], ['Horarios', form.horarios || '—'],
                ['Canales', form.canales.map((k) => CANALES[k].label).join(', ') || '—']]} />
              <ReviewBlock title="Contactos" rows={form.contactos.filter((c) => c.nombre.trim()).map((c) => [c.nombre, `${c.rol || '—'}${c.es_principal ? ' · principal' : ''}`])} empty="Sin contactos con nombre." />
              <ReviewBlock title="Dirección" rows={[['Comercial', form.direccion || '—'], ['Sede', opciones?.sedes?.find((s) => s.id === form.sede)?.name || '—'],
                ['Zona', opciones?.zonas?.find((z) => z.code === form.zona)?.label || '—']]} />
              <ReviewBlock title="Dentistas asociados" rows={form.dentistasAsociados.map((id) => { const d = dentistas.find((x) => x.id === id); return [d?.nombre || id, ESPECIALIDADES[d?.especialidad] || '—']; })} empty="Sin dentistas asociados." />
              <ReviewBlock title="Permisos de visualización" rows={form.visualizacion.map((k) => [VIS_OPCIONES.find((o) => o.key === k)?.label || k, ''])} empty="Sin permisos de visualización." />
              <ReviewBlock title="Responsable financiero" rows={form.respNombre.trim() ? [['Nombre', form.respNombre], ['Rol', form.respRol || '—'], ['Correo', form.respEmail || '—'], ['Teléfono', form.respTelefono || '—']] : []} empty="Sin responsable financiero." />
              {perms.economia && <ReviewBlock title="Condiciones comerciales" rows={[['Segmento', segmentoNombre || '—'], ['Lista de precios', listaNombre || 'La del segmento o la general'],
                ['Días de crédito', form.diasCredito || 'Por defecto'], ['Límite de crédito', form.limiteCredito ? money(form.limiteCredito) : '—']]} />}
              <ReviewBlock title="Creación y aprobación" rows={[['Quién crea órdenes', QUIEN_CREA_ORDENES[form.quienCreaOrdenes]], ['Quién aprueba', QUIEN_APRUEBA[form.quienApruebaCargos]]]} />
              <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-[11px] text-emerald-700">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
                <p>La clínica quedará como cliente responsable de las órdenes de sus dentistas. El laboratorio conserva el control de producción, calidad, logística, inventarios y finanzas internas.</p>
              </div>
              <ErrorEnvio error={envio.error} />
            </div>
          )}
          {errores[step] && step !== STEPS.length - 1 && <p className="mt-4 text-[11px] text-red-600" role="alert">{errores[step]}</p>}
        </div>

        <SheetFooter className="shrink-0 flex-row items-center justify-between border-t px-5 py-3">
          <Button variant="ghost" size="sm" className="gap-1.5" onClick={() => setStep((s) => Math.max(s - 1, 0))} disabled={step === 0}><ChevronLeft className="h-4 w-4" /> Atrás</Button>
          <span className="text-[11px] text-muted-foreground">Paso {step + 1} de {STEPS.length}</span>
          {step < STEPS.length - 1 ? (
            <Button size="sm" className="gap-1.5" onClick={() => setStep((s) => Math.min(s + 1, STEPS.length - 1))} disabled={!canNext}>Siguiente <ChevronRight className="h-4 w-4" /></Button>
          ) : (
            <Button size="sm" className="gap-1.5" onClick={guardar} disabled={!perms.gestionar || envio.busy}>
              {envio.busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />} Registrar clínica
            </Button>
          )}
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
};

const StepTitle = ({ icon: Icon, title, desc }) => (
  <div className="flex items-start gap-2.5">
    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><Icon className="h-4 w-4" /></div>
    <div><h3 className="text-sm font-semibold">{title}</h3><p className="mt-0.5 text-[11px] text-muted-foreground">{desc}</p></div>
  </div>
);

const FieldInput = ({ label, value, onChange, placeholder, required, type = 'text', maxLength }) => (
  <div className="space-y-1.5">
    <Label className="text-[11px] text-muted-foreground">{label}{required && <span className="text-red-500" aria-hidden="true"> *</span>}</Label>
    <Input type={type} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} maxLength={maxLength} className="h-9 text-xs" aria-label={label} />
  </div>
);

const ReviewBlock = ({ title, rows, empty }) => (
  <section className="rounded-lg border bg-card p-3">
    <h4 className="text-[12px] font-semibold text-foreground">{title}</h4>
    {rows.length === 0 ? (
      <p className="mt-1.5 text-[11px] text-muted-foreground">{empty}</p>
    ) : (
      <dl className="mt-2 grid gap-x-4 gap-y-1.5 sm:grid-cols-2">
        {rows.map(([k, v], i) => (
          <div key={i} className="min-w-0"><dt className="text-[10px] uppercase tracking-wide text-muted-foreground">{k}</dt><dd className="truncate text-[12px] text-foreground">{v || '—'}</dd></div>
        ))}
      </dl>
    )}
  </section>
);

export default AltaClinica;
