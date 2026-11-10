import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { AlertTriangle, Loader2, Info, Plus, Trash2, Lock } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { command, describeError, newKey, upload } from '@/lib/api';
import { esIncierto } from '@/lib/intentos';
import { useApiQuery } from '@/lib/useApi';
import { cn } from '@/lib/utils';
import { Faltan, useControlAsociado } from '@/components/ui/campo';
import SelectorDentista from './SelectorDentista';
import {
  CLINICA_ESTADO,
  CANALES,
  CANAL_ORDER,
  ESPECIALIDADES,
  ESPECIALIDAD_ORDER,
  DOCTOR_SEGMENTO,
  SEGMENTO_ORDER,
  QUIEN_CREA_ORDENES,
  QUIEN_APRUEBA,
  VIS_OPCIONES,
} from './catalogos';

const NINGUNO = '__ninguno';
const CORREO = /^[^@\s]{1,64}@[^@\s]{1,190}$/;

// Envío de un comando con clave de idempotencia estable mientras el intento puede repetirse (red o 5xx). Un rechazo de
// negocio (4xx) es terminal en el servidor: el siguiente intento usa una clave nueva. Con la clave conservada, el error
// incierto se marca para que el aviso diga que pudo quedar registrado y que reintentar no lo duplica (describeError).
export function useEnvio() {
  const keyRef = useRef(newKey());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const ejecutar = async (fn) => {
    setBusy(true);
    setError(null);
    try {
      const r = await fn(keyRef.current);
      keyRef.current = newKey();
      return r;
    } catch (e) {
      if (!esIncierto(e)) keyRef.current = newKey();
      else if (e && typeof e === 'object') e.incierto = true;
      setError(e);
      return null;
    } finally {
      setBusy(false);
    }
  };
  return {
    busy,
    error,
    setError,
    enviar: (path, body) => ejecutar((key) => command(path, body, { key })),
    subir: (args) => ejecutar((key) => upload({ ...args, key })),
  };
}

export const ErrorEnvio = ({ error }) => (error ? (
  <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[11px] text-red-700" role="alert">
    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
    {/* AUD-123: sin el código técnico a la vista (queda en la respuesta para soporte). */}
    <p>{describeError(error)}</p>
  </div>
) : null);

// Cada Campo asocia su etiqueta con el control (htmlFor/id) para lectores de pantalla y pruebas por etiqueta. H-51: con
// useControlAsociado (ui/campo.jsx) el control lleva además aria-required y la ayuda en aria-describedby; los controles de este
// archivo toman el id del contexto (el Selector de Radix no recibe props sueltas).
const CampoId = createContext(undefined);
export const Campo = ({ label, required, children, hint }) => {
  const { hijos, idControl, idAyuda } = useControlAsociado(children, { required, hint });
  return (
    <div className="space-y-1.5">
      <Label htmlFor={idControl ?? undefined} className="text-[11px] text-muted-foreground">{label}{required && <span className="text-red-700" aria-hidden="true"> *</span>}</Label>
      <CampoId.Provider value={idControl ?? undefined}>{hijos}</CampoId.Provider>
      {hint && <p id={idAyuda} className="text-[10px] text-muted-foreground">{hint}</p>}
    </div>
  );
};

export const Texto = ({ value, onChange, ...props }) => (
  <Input id={useContext(CampoId)} value={value ?? ''} onChange={(e) => onChange(e.target.value)} className="h-9 text-xs" {...props} />
);
export const AreaTexto = ({ value, onChange, ...props }) => (
  <Textarea id={useContext(CampoId)} value={value ?? ''} onChange={(e) => onChange(e.target.value)} className="text-xs" {...props} />
);
export const Numero = ({ value, onChange, ...props }) => (
  <Input id={useContext(CampoId)} type="number" value={value ?? ''} onChange={(e) => onChange(e.target.value)} className="h-9 text-xs" {...props} />
);
export const ArchivoInput = ({ onChange, ...props }) => (
  <Input id={useContext(CampoId)} type="file" className="h-9 text-xs" onChange={(e) => onChange(e.target.files?.[0] ?? null)} {...props} />
);

export const Selector = ({ value, onChange, options, placeholder = 'Selecciona…', ninguno, disabled }) => {
  const id = useContext(CampoId);
  return (
    <Select value={value ?? NINGUNO} onValueChange={(v) => onChange(v === NINGUNO ? null : v)} disabled={disabled}>
      <SelectTrigger id={id} className="h-9 text-xs"><SelectValue placeholder={placeholder} /></SelectTrigger>
      <SelectContent>
        {ninguno && <SelectItem value={NINGUNO}>{ninguno}</SelectItem>}
        {options.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
      </SelectContent>
    </Select>
  );
};

export const Chips = ({ value, onChange, options }) => (
  <div className="flex flex-wrap gap-1.5">
    {options.map((o) => {
      const on = value.includes(o.value);
      return (
        <button key={o.value} type="button" onClick={() => onChange(on ? value.filter((x) => x !== o.value) : [...value, o.value])}
          className={cn('rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors', on ? 'border-primary/40 bg-primary/10 text-primary' : 'border-border bg-card text-muted-foreground hover:text-foreground')}
          aria-pressed={on}>
          {o.label}
        </button>
      );
    })}
  </div>
);

const Pie = ({ onCancel, busy, disabled, label = 'Guardar' }) => (
  <DialogFooter className="gap-2 sm:gap-0">
    <Button type="button" variant="ghost" size="sm" onClick={onCancel} disabled={busy}>Cancelar</Button>
    <Button type="submit" size="sm" disabled={busy || disabled} className="gap-1.5">
      {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />} {label}
    </Button>
  </DialogFooter>
);

const Marco = ({ open, onClose, title, description, children, wide }) => (
  <Dialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
    <DialogContent className={cn('max-h-[90dvh] overflow-y-auto', wide ? 'sm:max-w-2xl' : 'sm:max-w-lg')}>
      <DialogHeader>
        <DialogTitle className="text-sm">{title}</DialogTitle>
        {description && <DialogDescription className="text-[11px]">{description}</DialogDescription>}
      </DialogHeader>
      {children}
    </DialogContent>
  </Dialog>
);

const opcionesEnum = (map) => Object.entries(map).map(([value, label]) => ({ value, label: typeof label === 'string' ? label : label.label }));
const opcionesCanal = CANAL_ORDER.map((k) => ({ value: k, label: CANALES[k].label }));
const opcionesEspecialidad = ESPECIALIDAD_ORDER.map((k) => ({ value: k, label: ESPECIALIDADES[k] }));
const opcionesSegmento = SEGMENTO_ORDER.map((k) => ({ value: k, label: DOCTOR_SEGMENTO[k].label }));

// ── Nota interna o alerta (append-only) ─────────────────────────────────────────────────────────────────
export function NotaDialog({ open, onClose, entidadFija = null, opciones, onSaved }) {
  const envio = useEnvio();
  const [entidad, setEntidad] = useState(entidadFija?.entidad ?? 'cliente');
  const [entidadId, setEntidadId] = useState(entidadFija?.id ?? null);
  const [tipo, setTipo] = useState('nota');
  const [severidad, setSeveridad] = useState('advertencia');
  const [texto, setTexto] = useState('');
  useEffect(() => { if (open) { setTexto(''); setTipo('nota'); envio.setError(null); if (entidadFija) { setEntidad(entidadFija.entidad); setEntidadId(entidadFija.id); } } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const candidatos = entidad === 'cliente'
    ? (opciones?.clientes ?? []).map((c) => ({ value: c.id, label: `${c.nombre}${c.tipo === 'independent_dentist' ? ' (independiente)' : ''}` }))
    : null; // los doctores se buscan en el servidor (ARR-06)
  const submit = async (e) => {
    e.preventDefault();
    const r = await envio.enviar('/dentistas/notas', { entidad, entidad_id: entidadId, tipo, ...(tipo === 'alerta' ? { severidad } : {}), texto });
    if (r) { toast.success(tipo === 'alerta' ? 'Alerta registrada' : 'Nota interna registrada'); onSaved?.(r); onClose(); }
  };
  return (
    <Marco open={open} onClose={onClose} title={tipo === 'alerta' ? 'Nueva alerta' : 'Nueva nota interna'}
      description="Privada del laboratorio: nunca se muestra en el portal de la clínica. Las notas no se editan ni se borran; una alerta se marca resuelta una sola vez.">
      <form onSubmit={submit} className="space-y-3">
        {entidadFija ? (
          <p className="rounded-lg border bg-muted/20 px-3 py-2 text-[12px]">{entidadFija.entidad === 'cliente' ? 'Clínica / cliente' : 'Doctor'}: <strong>{entidadFija.nombre}</strong></p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-[140px_1fr]">
            <Campo label="Origen"><Selector value={entidad} onChange={(v) => { setEntidad(v); setEntidadId(null); }} options={[{ value: 'cliente', label: 'Clínica / cliente' }, { value: 'dentista', label: 'Doctor' }]} /></Campo>
            <Campo label={entidad === 'cliente' ? 'Clínica o cuenta' : 'Doctor'} required>{candidatos ? <Selector value={entidadId} onChange={setEntidadId} options={candidatos} /> : <SelectorDentista ariaLabel="Doctor" vacio="Elegir doctor" value={entidadId ?? ''} onChange={(id) => setEntidadId(id || null)} />}</Campo>
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo label="Tipo"><Selector value={tipo} onChange={setTipo} options={[{ value: 'nota', label: 'Nota interna' }, { value: 'alerta', label: 'Alerta' }]} /></Campo>
          {tipo === 'alerta' && (
            <Campo label="Severidad" required><Selector value={severidad} onChange={setSeveridad} options={[{ value: 'info', label: 'Informativa' }, { value: 'advertencia', label: 'Advertencia' }, { value: 'critica', label: 'Crítica' }]} /></Campo>
          )}
        </div>
        <Campo label="Texto" required hint={`${texto.trim().length}/4000`}>
          <AreaTexto value={texto} onChange={setTexto} rows={4} maxLength={4000} placeholder="Escribe la nota interna…" />
        </Campo>
        <ErrorEnvio error={envio.error} />
        <Pie onCancel={onClose} busy={envio.busy} disabled={!entidadId || !texto.trim()} label="Registrar" />
      </form>
    </Marco>
  );
}

// ── Subir archivo a una clínica o un doctor (contenido validado y guardado por /api/v1/archivos) ─────────
export function SubirArchivoDialog({ open, onClose, entidadFija = null, opciones, economia, onSaved }) {
  const envio = useEnvio();
  const [entidad, setEntidad] = useState(entidadFija?.entidad ?? 'cliente');
  const [entidadId, setEntidadId] = useState(entidadFija?.id ?? null);
  const [file, setFile] = useState(null);
  const [categoria, setCategoria] = useState(null);
  const [visibilidad, setVisibilidad] = useState('interna');
  useEffect(() => { if (open) { setFile(null); setCategoria(null); setVisibilidad('interna'); envio.setError(null); if (entidadFija) { setEntidad(entidadFija.entidad); setEntidadId(entidadFija.id); } } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const candidatos = entidad === 'cliente'
    ? (opciones?.clientes ?? []).map((c) => ({ value: c.id, label: c.nombre }))
    : null; // los doctores se buscan en el servidor (ARR-06)
  const submit = async (e) => {
    e.preventDefault();
    const r = await envio.subir({ entidad, id: entidadId, file, visibilidad, categoria: categoria ?? undefined });
    if (r) { toast.success('Archivo guardado', { description: r.file_name }); onSaved?.(r); onClose(); }
  };
  return (
    <Marco open={open} onClose={onClose} title="Subir archivo" description="Se guarda en el servidor con su huella SHA-256; la descarga siempre vuelve a autorizar. Tipos admitidos y tamaño máximo según la configuración «Archivos adjuntos».">
      <form onSubmit={submit} className="space-y-3">
        {entidadFija ? (
          <p className="rounded-lg border bg-muted/20 px-3 py-2 text-[12px]">{entidadFija.entidad === 'cliente' ? 'Clínica / cliente' : 'Doctor'}: <strong>{entidadFija.nombre}</strong></p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-[140px_1fr]">
            <Campo label="Origen"><Selector value={entidad} onChange={(v) => { setEntidad(v); setEntidadId(null); }} options={[{ value: 'cliente', label: 'Clínica / cliente' }, { value: 'dentista', label: 'Doctor' }]} /></Campo>
            <Campo label={entidad === 'cliente' ? 'Clínica o cuenta' : 'Doctor'} required>{candidatos ? <Selector value={entidadId} onChange={setEntidadId} options={candidatos} /> : <SelectorDentista ariaLabel="Doctor" vacio="Elegir doctor" value={entidadId ?? ''} onChange={(id) => setEntidadId(id || null)} />}</Campo>
          </div>
        )}
        <Campo label="Archivo" required hint="PDF, PNG, JPG, WEBP, STL, PLY o DCM.">
          <ArchivoInput accept=".pdf,.png,.jpg,.jpeg,.webp,.stl,.ply,.dcm" onChange={setFile} />
        </Campo>
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo label="Tipo de documento">
            <Selector value={categoria} onChange={setCategoria} ninguno="Sin clasificar" options={(opciones?.categorias_archivo ?? []).map((c) => ({ value: c.code, label: c.label }))} />
          </Campo>
          <Campo label="Visibilidad" hint={economia ? 'Comercial: solo personal con permiso de economía.' : 'La visibilidad comercial exige permiso de economía.'}>
            <Selector value={visibilidad} onChange={setVisibilidad} options={[{ value: 'interna', label: 'Interna' }, { value: 'operacional', label: 'Operacional' },
              ...(economia ? [{ value: 'comercial', label: 'Comercial (economía)' }] : [])]} />
          </Campo>
        </div>
        <ErrorEnvio error={envio.error} />
        <Pie onCancel={onClose} busy={envio.busy} disabled={!entidadId || !file} label="Subir" />
      </form>
    </Marco>
  );
}

export function RetirarArchivoDialog({ archivo, onClose, onSaved }) {
  const envio = useEnvio();
  const [motivo, setMotivo] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    const r = await envio.enviar(`/archivos/${archivo.id}/retiro`, { reason: motivo });
    if (r) { toast.success('Archivo retirado'); onSaved?.(r); onClose(); }
  };
  return (
    <Marco open={Boolean(archivo)} onClose={onClose} title="Retirar archivo" description="El retiro es irreversible y queda auditado; el contenido no se borra.">
      <form onSubmit={submit} className="space-y-3">
        <p className="truncate rounded-lg border bg-muted/20 px-3 py-2 font-mono text-[12px]">{archivo?.nombre}</p>
        <Campo label="Motivo" required><AreaTexto value={motivo} onChange={setMotivo} rows={3} maxLength={500} /></Campo>
        <ErrorEnvio error={envio.error} />
        <Pie onCancel={onClose} busy={envio.busy} disabled={!motivo.trim()} label="Retirar" />
      </form>
    </Marco>
  );
}

// ── Cambio de estado comercial (transiciones de la configuración versionada) ─────────────────────────────
export function CambiarEstadoDialog({ cliente, opciones, onClose, onSaved }) {
  const envio = useEnvio();
  const [estado, setEstado] = useState(null);
  const [motivo, setMotivo] = useState('');
  const cfg = opciones?.transiciones;
  const destinos = cliente ? cfg?.transiciones?.[cliente.estado] ?? [] : [];
  const submit = async (e) => {
    e.preventDefault();
    const r = await envio.enviar(`/dentistas/clientes/${cliente.id}/estado`, { expected_revision: cliente.revision, estado, motivo });
    if (r) { toast.success(`Estado: ${CLINICA_ESTADO[r.estado_anterior]?.label} → ${CLINICA_ESTADO[r.estado]?.label}`); onSaved?.(r); onClose(); }
  };
  return (
    <Marco open={Boolean(cliente)} onClose={onClose} title="Cambiar estado de la cuenta" description="Las transiciones permitidas vienen de la configuración «Estados de clínica: alta y transiciones»; el cambio queda auditado con su motivo.">
      <form onSubmit={submit} className="space-y-3">
        <p className="text-[12px]">Estado actual: <strong>{CLINICA_ESTADO[cliente?.estado]?.label ?? cliente?.estado ?? '—'}</strong></p>
        {!cfg ? (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-700">Configuración pendiente: el laboratorio no ha definido las transiciones de estado.</p>
        ) : destinos.length === 0 ? (
          <p className="rounded-lg border bg-muted/20 px-3 py-2 text-[11px] text-muted-foreground">La configuración vigente no permite cambiar desde este estado.</p>
        ) : (
          <Campo label="Nuevo estado" required>
            <Selector value={estado} onChange={setEstado} options={destinos.map((k) => ({ value: k, label: CLINICA_ESTADO[k]?.label ?? k }))} />
          </Campo>
        )}
        {estado && opciones?.estados?.[estado] && (
          <p className="flex items-start gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-[11px] text-blue-700">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            {opciones.estados[estado].descripcion}{opciones.estados[estado].bloquea_aprobacion ? ' · Con este estado la configuración bloquea la aprobación de nuevas órdenes.' : ''}
          </p>
        )}
        <Campo label="Motivo" required><AreaTexto value={motivo} onChange={setMotivo} rows={3} maxLength={500} /></Campo>
        <ErrorEnvio error={envio.error} />
        <Pie onCancel={onClose} busy={envio.busy} disabled={!estado || !motivo.trim()} label="Cambiar estado" />
      </form>
    </Marco>
  );
}

// ── Edición de la ficha del cliente (datos generales y, con economía, condiciones comerciales) ──────────
export function ClienteFormDialog({ cliente, opciones, economia, onClose, onSaved }) {
  const envio = useEnvio();
  const [f, setF] = useState(null);
  useEffect(() => {
    if (!cliente) return;
    setF({
      nombre: cliente.nombre ?? '', codigo: cliente.codigo ?? '', razon_social: cliente.razon_social ?? '', direccion: cliente.direccion ?? '', telefono: cliente.telefono ?? '',
      email: cliente.email ?? '', horario: cliente.horario ?? '', canales: cliente.canales ?? [], sede_id: cliente.site_id ?? null, zona: cliente.zone_code ?? null,
      lista_precios_id: cliente.condiciones?.lista_precios?.id ?? null,
      dias_credito: cliente.condiciones?.dias_credito ?? '', limite_credito: cliente.condiciones?.limite_credito ?? '',
    });
    envio.setError(null);
  }, [cliente]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!cliente || !f) return null;
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const correoInvalido = f.email.trim() !== '' && !CORREO.test(f.email.trim());
  const limiteInvalido = f.limite_credito !== '' && !/^(0|[1-9][0-9]{0,11})(\.[0-9]{1,2})?$/.test(String(f.limite_credito));
  const submit = async (e) => {
    e.preventDefault();
    const body = {
      expected_revision: cliente.revision, nombre: f.nombre, codigo: f.codigo || null, razon_social: f.razon_social || null, direccion: f.direccion || null,
      telefono: f.telefono || null, email: f.email || null, horario: f.horario || null, canales: f.canales, sede_id: f.sede_id, zona: f.zona,
      ...(economia ? { condiciones: { lista_precios_id: f.lista_precios_id, dias_credito: f.dias_credito === '' ? null : Number(f.dias_credito),
        limite_credito: f.limite_credito === '' ? null : String(f.limite_credito) } } : {}),
    };
    const r = await envio.enviar(`/dentistas/clientes/${cliente.id}`, body);
    if (r) { toast.success('Ficha actualizada'); onSaved?.(r); onClose(); }
  };
  return (
    <Marco open onClose={onClose} wide title={`Editar ficha · ${cliente.nombre}`} description="Cambio con revisión optimista: si otra persona la modificó, se pedirá recargar.">
      <form onSubmit={submit} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo label="Nombre comercial" required><Texto value={f.nombre} onChange={(v) => set('nombre', v)} maxLength={200} /></Campo>
          <Campo label="Código" hint="Opcional; letras, números, punto, guion."><Texto value={f.codigo} onChange={(v) => set('codigo', v)} maxLength={40} /></Campo>
          <Campo label="Razón social"><Texto value={f.razon_social} onChange={(v) => set('razon_social', v)} maxLength={200} /></Campo>
          <Campo label="Horarios"><Texto value={f.horario} onChange={(v) => set('horario', v)} maxLength={200} /></Campo>
          <Campo label="Teléfono"><Texto value={f.telefono} onChange={(v) => set('telefono', v)} maxLength={40} /></Campo>
          <Campo label="Correo" hint={correoInvalido ? 'Formato de correo inválido.' : undefined}><Texto value={f.email} onChange={(v) => set('email', v)} maxLength={255} /></Campo>
          <div className="sm:col-span-2"><Campo label="Dirección comercial"><Texto value={f.direccion} onChange={(v) => set('direccion', v)} maxLength={500} /></Campo></div>
          <Campo label="Sede"><Selector value={f.sede_id} onChange={(v) => set('sede_id', v)} ninguno="Sin sede" options={(opciones?.sedes ?? []).map((s) => ({ value: s.id, label: s.name }))} /></Campo>
          <Campo label="Zona de reparto"><Selector value={f.zona} onChange={(v) => set('zona', v)} ninguno="Sin zona" options={(opciones?.zonas ?? []).map((z) => ({ value: z.code, label: z.label }))} /></Campo>
        </div>
        <Campo label="Canales preferidos"><Chips value={f.canales} onChange={(v) => set('canales', v)} options={opcionesCanal} /></Campo>
        {economia ? (
          <fieldset className="space-y-3 rounded-lg border p-3">
            <legend className="px-1 text-[11px] font-semibold">Condiciones comerciales (economía)</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              <Campo label="Lista de precios"><Selector value={f.lista_precios_id} onChange={(v) => set('lista_precios_id', v)} ninguno="La general" options={(opciones?.listas_precios ?? []).map((l) => ({ value: l.id, label: l.name }))} /></Campo>
              <Campo label="Días de crédito" hint="Vacío: se usa el valor por defecto de la política de crédito."><Numero min={0} max={365} value={f.dias_credito} onChange={(v) => set('dias_credito', v)} /></Campo>
              <Campo label="Límite de crédito (MXN)" hint={limiteInvalido ? 'Importe inválido (hasta 2 decimales).' : 'Referencia comercial; la ratifica Finanzas.'}><Texto value={f.limite_credito} onChange={(v) => set('limite_credito', v)} inputMode="decimal" /></Campo>
            </div>
          </fieldset>
        ) : (
          <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground"><Lock className="h-3 w-3" /> Las condiciones comerciales (lista de precios y crédito) requieren permiso de economía.</p>
        )}
        <ErrorEnvio error={envio.error} />
        <Pie onCancel={onClose} busy={envio.busy} disabled={!f.nombre.trim() || correoInvalido || limiteInvalido} />
      </form>
    </Marco>
  );
}

// ── Contacto de la clínica ──────────────────────────────────────────────────────────────────────────────
export function ContactoDialog({ clienteId, contacto, open, onClose, onSaved }) {
  const envio = useEnvio();
  const [f, setF] = useState({ nombre: '', rol: '', telefono: '', email: '', es_facturacion: false, es_principal: false, activo: true });
  useEffect(() => {
    if (!open) return;
    setF(contacto ? { nombre: contacto.nombre ?? '', rol: contacto.rol ?? '', telefono: contacto.telefono ?? '', email: contacto.email ?? '', es_facturacion: contacto.es_facturacion,
      es_principal: contacto.es_principal, activo: contacto.activo } : { nombre: '', rol: '', telefono: '', email: '', es_facturacion: false, es_principal: false, activo: true });
    envio.setError(null);
  }, [open, contacto]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const correoInvalido = f.email.trim() !== '' && !CORREO.test(f.email.trim());
  const submit = async (e) => {
    e.preventDefault();
    const base = { nombre: f.nombre, rol: f.rol || null, telefono: f.telefono || null, email: f.email || null, es_facturacion: f.es_facturacion, es_principal: f.es_principal };
    const r = contacto
      ? await envio.enviar(`/dentistas/clientes/${clienteId}/contactos/${contacto.id}`, { ...base, activo: f.activo, expected_revision: contacto.revision })
      : await envio.enviar(`/dentistas/clientes/${clienteId}/contactos`, base);
    if (r) { toast.success(contacto ? 'Contacto actualizado' : 'Contacto agregado'); onSaved?.(r); onClose(); }
  };
  return (
    <Marco open={open} onClose={onClose} title={contacto ? 'Editar contacto' : 'Agregar contacto'}>
      <form onSubmit={submit} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo label="Nombre" required><Texto value={f.nombre} onChange={(v) => set('nombre', v)} maxLength={160} /></Campo>
          <Campo label="Rol"><Texto value={f.rol} onChange={(v) => set('rol', v)} maxLength={120} placeholder="Recepción / coordinación" /></Campo>
          <Campo label="Teléfono"><Texto value={f.telefono} onChange={(v) => set('telefono', v)} maxLength={40} /></Campo>
          <Campo label="Correo" hint={correoInvalido ? 'Formato de correo inválido.' : undefined}><Texto value={f.email} onChange={(v) => set('email', v)} maxLength={255} /></Campo>
        </div>
        <div className="flex flex-wrap gap-4">
          <label className="flex items-center gap-2 text-[12px]"><Switch checked={f.es_principal} onCheckedChange={(v) => set('es_principal', v)} /> Contacto principal</label>
          <label className="flex items-center gap-2 text-[12px]"><Switch checked={f.es_facturacion} onCheckedChange={(v) => set('es_facturacion', v)} /> Pagos y facturación</label>
          {contacto && <label className="flex items-center gap-2 text-[12px]"><Switch checked={f.activo} onCheckedChange={(v) => set('activo', v)} /> Activo</label>}
        </div>
        <ErrorEnvio error={envio.error} />
        <Pie onCancel={onClose} busy={envio.busy} disabled={!f.nombre.trim() || correoInvalido} />
      </form>
    </Marco>
  );
}

// ── Configuración del portal (vista interna; sin acceso externo) ────────────────────────────────────────
export function PortalConfigDialog({ clienteId, open, onClose, onSaved }) {
  const envio = useEnvio();
  const q = useApiQuery(open && clienteId ? `/dentistas/clientes/${clienteId}` : null, { keepPrevious: false });
  const [f, setF] = useState(null);
  useEffect(() => {
    if (!q.data) return;
    const p = q.data.portal;
    setF({ visibilidad: p?.visibilidad ?? ['ordenes'], quien_crea: p?.quien_crea ?? 'dentistas', quien_aprueba: p?.quien_aprueba ?? 'laboratorio', responsable_id: p?.responsable_id ?? null });
    envio.setError(null);
  }, [q.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const submit = async (e) => {
    e.preventDefault();
    const r = await envio.enviar(`/dentistas/clientes/${clienteId}/portal/configuracion`, { expected_revision: q.data.portal?.revision ?? '0', ...f });
    if (r) { toast.success('Permisos del portal guardados'); onSaved?.(r); onClose(); }
  };
  return (
    <Marco open={open} onClose={onClose} wide title="Permisos del portal de la clínica"
      description="Define qué vería la clínica. Esta entrega es solo una vista previa interna: no hay acceso externo ni cuentas de clínica.">
      {!f ? (
        q.error ? <ErrorEnvio error={q.error} /> : <div className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-primary" /></div>
      ) : (
        <form onSubmit={submit} className="space-y-3">
          <div className="space-y-2">
            {VIS_OPCIONES.map((o) => {
              const on = f.visibilidad.includes(o.key);
              return (
                <label key={o.key} className={cn('flex cursor-pointer items-start gap-3 rounded-lg border p-3', on ? 'border-primary/40 bg-primary/5' : 'bg-card')}>
                  <Switch checked={on} onCheckedChange={(v) => setF((x) => ({ ...x, visibilidad: v ? [...x.visibilidad, o.key] : x.visibilidad.filter((k) => k !== o.key) }))} />
                  <span className="min-w-0"><span className="block text-[12px] font-medium">{o.label}</span><span className="block text-[11px] text-muted-foreground">{o.desc}</span></span>
                </label>
              );
            })}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Campo label="¿Quién crea órdenes?"><Selector value={f.quien_crea} onChange={(v) => setF((x) => ({ ...x, quien_crea: v }))} options={opcionesEnum(QUIEN_CREA_ORDENES)} /></Campo>
            <Campo label="¿Quién aprueba órdenes o cargos?"><Selector value={f.quien_aprueba} onChange={(v) => setF((x) => ({ ...x, quien_aprueba: v }))} options={opcionesEnum(QUIEN_APRUEBA)} /></Campo>
          </div>
          <Campo label="Responsable financiero" hint="Contacto activo de la clínica.">
            <Selector value={f.responsable_id} onChange={(v) => setF((x) => ({ ...x, responsable_id: v }))} ninguno="Sin responsable"
              options={(q.data.contactos ?? []).filter((c) => c.activo).map((c) => ({ value: c.id, label: `${c.nombre}${c.rol ? ` · ${c.rol}` : ''}` }))} />
          </Campo>
          <p className="flex items-start gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-[11px] text-blue-700">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" /> «Quién crea» y «quién aprueba» se registran como configuración de la cuenta; sin portal externo no tienen efecto operativo (decisión de negocio pendiente).
          </p>
          <ErrorEnvio error={envio.error} />
          <Pie onCancel={onClose} busy={envio.busy} />
        </form>
      )}
    </Marco>
  );
}

// ── Vínculo dentista ↔ clínica (N:M) ────────────────────────────────────────────────────────────────────
export function VincularDialog({ open, onClose, clienteId, dentistaId, opciones, excluir = [], onSaved }) {
  const envio = useEnvio();
  const [otro, setOtro] = useState(null);
  useEffect(() => { if (open) { setOtro(null); envio.setError(null); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const elegirDentista = Boolean(clienteId);
  const candidatos = elegirDentista
    ? null // los doctores se buscan en el servidor (ARR-06)
    : (opciones?.clientes ?? []).filter((c) => c.tipo === 'clinic' && !excluir.includes(c.id)).map((c) => ({ value: c.id, label: `${c.nombre}${c.codigo ? ` · ${c.codigo}` : ''}` }));
  const submit = async (e) => {
    e.preventDefault();
    const r = await envio.enviar('/dentistas/vinculos', { cliente_id: clienteId ?? otro, dentista_id: dentistaId ?? otro, activo: true });
    if (r) { toast.success(r.cambio ? 'Vínculo activo' : 'El vínculo ya estaba activo'); onSaved?.(r); onClose(); }
  };
  return (
    <Marco open={open} onClose={onClose} title={elegirDentista ? 'Asociar doctor a la clínica' : 'Asociar el doctor a una clínica'}
      description="Un doctor puede trabajar para varias clínicas y además como independiente. Desvincular después no transfiere ni modifica órdenes.">
      <form onSubmit={submit} className="space-y-3">
        <Campo label={elegirDentista ? 'Doctor' : 'Clínica'} required>{elegirDentista ? <SelectorDentista ariaLabel="Doctor" vacio="Elegir doctor" soloActivos excluirCliente={clienteId} excluir={excluir} value={otro ?? ''} onChange={(id) => setOtro(id || null)} /> : <Selector value={otro} onChange={setOtro} options={candidatos} />}</Campo>
        <ErrorEnvio error={envio.error} />
        <Pie onCancel={onClose} busy={envio.busy} disabled={!otro} label="Vincular" />
      </form>
    </Marco>
  );
}

export function ConfirmarDialog({ open, onClose, title, description, confirmar = 'Confirmar', onConfirm, busy, error }) {
  return (
    <Marco open={open} onClose={onClose} title={title} description={description}>
      <form onSubmit={(e) => { e.preventDefault(); onConfirm(); }} className="space-y-3">
        <ErrorEnvio error={error} />
        <Pie onCancel={onClose} busy={busy} label={confirmar} />
      </form>
    </Marco>
  );
}

// ── Alta y edición de doctor ────────────────────────────────────────────────────────────────────────────
export function DoctorFormDialog({ open, doctor = null, opciones, onClose, onSaved }) {
  const envio = useEnvio();
  const [f, setF] = useState(null);
  const indep = opciones?.independientes;
  const iniciales = opciones?.transiciones?.estados_iniciales ?? [];
  useEffect(() => {
    if (!open) return;
    setF({ nombre: doctor?.nombre ?? '', codigo: doctor?.codigo ?? '', especialidad: doctor?.especialidad ?? null, segmento: doctor?.segmento ?? null, telefono: doctor?.telefono ?? '',
      email: doctor?.email ?? '', canal: doctor?.canal ?? null, clinicas: [], independiente: false, cuenta_nombre: '', cuenta_codigo: '', cuenta_estado: iniciales[0] ?? null });
    envio.setError(null);
  }, [open, doctor]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!open || !f) return null;
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const correoInvalido = f.email.trim() !== '' && !CORREO.test(f.email.trim());
  const submit = async (e) => {
    e.preventDefault();
    const datos = { nombre: f.nombre, codigo: f.codigo || null, especialidad: f.especialidad, segmento: f.segmento, telefono: f.telefono || null, email: f.email || null, canal: f.canal };
    const r = doctor
      ? await envio.enviar(`/dentistas/doctores/${doctor.id}`, { ...datos, expected_revision: doctor.revision })
      : await envio.enviar('/dentistas/doctores', { ...datos, clinicas: f.clinicas,
        cuenta_independiente: f.independiente ? { nombre: f.cuenta_nombre.trim() || `Consultorio ${f.nombre.trim()}`, codigo: f.cuenta_codigo || null, estado: f.cuenta_estado } : null });
    if (r) { toast.success(doctor ? 'Ficha del doctor actualizada' : 'Doctor registrado'); onSaved?.(r); onClose(); }
  };
  const clinicas = (opciones?.clientes ?? []).filter((c) => c.tipo === 'clinic');
  // «Aceptar doctores sin clínica» apagado: el alta exige al menos una clínica (el servidor responde 409 si no).
  const exigeClinica = !doctor && indep && !indep.permitir_independientes && f.clinicas.length === 0;
  return (
    <Marco open={open} onClose={onClose} wide title={doctor ? `Editar ficha · ${doctor.nombre}` : 'Nuevo doctor'}
      description={doctor ? 'Cambio con revisión optimista.' : 'El doctor puede trabajar para una o varias clínicas y, si la configuración lo admite, también como independiente con cuenta propia.'}>
      <form onSubmit={submit} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo label="Nombre" required><Texto value={f.nombre} onChange={(v) => set('nombre', v)} maxLength={160} placeholder="Dra. Nombre Apellido" /></Campo>
          <Campo label="Código" hint="Opcional."><Texto value={f.codigo} onChange={(v) => set('codigo', v)} maxLength={40} /></Campo>
          <Campo label="Especialidad"><Selector value={f.especialidad} onChange={(v) => set('especialidad', v)} ninguno="Sin especialidad" options={opcionesEspecialidad} /></Campo>
          <Campo label="Segmento" hint="Clasificación manual; criterios pendientes de definir."><Selector value={f.segmento} onChange={(v) => set('segmento', v)} ninguno="Sin segmento" options={opcionesSegmento} /></Campo>
          <Campo label="Teléfono"><Texto value={f.telefono} onChange={(v) => set('telefono', v)} maxLength={40} /></Campo>
          <Campo label="Correo" hint={correoInvalido ? 'Formato de correo inválido.' : undefined}><Texto value={f.email} onChange={(v) => set('email', v)} maxLength={255} /></Campo>
          <Campo label="Canal preferido"><Selector value={f.canal} onChange={(v) => set('canal', v)} ninguno="Sin preferencia" options={opcionesCanal} /></Campo>
        </div>
        {!doctor && (
          <>
            <Campo label="Clínicas para las que trabaja">
              <div className="max-h-40 divide-y overflow-y-auto rounded-lg border">
                {clinicas.length === 0 && <p className="px-3 py-2 text-[11px] text-muted-foreground">Sin clínicas registradas.</p>}
                {clinicas.map((c) => (
                  <label key={c.id} className="flex cursor-pointer items-center gap-2 px-3 py-2 text-[12px]">
                    <input type="checkbox" checked={f.clinicas.includes(c.id)} onChange={(e) => set('clinicas', e.target.checked ? [...f.clinicas, c.id] : f.clinicas.filter((x) => x !== c.id))} />
                    <span className="min-w-0 flex-1 truncate">{c.nombre}</span>
                    {c.codigo && <span className="font-mono text-[10px] text-muted-foreground">{c.codigo}</span>}
                  </label>
                ))}
              </div>
            </Campo>
            {indep?.permitir_independientes ? (
              <div className="space-y-3 rounded-lg border p-3">
                <label className="flex items-center gap-2 text-[12px] font-medium"><Switch checked={f.independiente} onCheckedChange={(v) => set('independiente', v)} /> También trabaja como independiente (cuenta propia)</label>
                {f.independiente && (
                  <div className="grid gap-3 sm:grid-cols-3">
                    <Campo label="Nombre de la cuenta"><Texto value={f.cuenta_nombre} onChange={(v) => set('cuenta_nombre', v)} maxLength={200} placeholder={`Consultorio ${f.nombre || '…'}`} /></Campo>
                    <Campo label="Código de cuenta"><Texto value={f.cuenta_codigo} onChange={(v) => set('cuenta_codigo', v)} maxLength={40} /></Campo>
                    <Campo label="Estado inicial" required><Selector value={f.cuenta_estado} onChange={(v) => set('cuenta_estado', v)} options={iniciales.map((k) => ({ value: k, label: CLINICA_ESTADO[k]?.label ?? k }))} /></Campo>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-[11px] text-muted-foreground" data-testid="doctor-exige-clinica">{indep ? 'La configuración vigente no admite doctores sin clínica ni independientes: elija al menos una clínica.' : 'Configuración de doctores independientes pendiente.'}</p>
            )}
          </>
        )}
        <ErrorEnvio error={envio.error} />
        {/* H-51: con el botón apagado se dice qué falta. */}
        <Faltan lista={[!f.nombre.trim() && 'el nombre', correoInvalido && 'un correo válido', f.independiente && !f.cuenta_estado && 'el estado inicial de la cuenta',
          exigeClinica && 'al menos una clínica']} />
        <Pie onCancel={onClose} busy={envio.busy} disabled={!f.nombre.trim() || correoInvalido || (f.independiente && !f.cuenta_estado) || exigeClinica} label={doctor ? 'Guardar' : 'Registrar doctor'} />
      </form>
    </Marco>
  );
}

// ── Preferencias del doctor (técnicas, entrega y comunicación) ──────────────────────────────────────────
export function PreferenciasDialog({ doctor, onClose, onSaved }) {
  const envio = useEnvio();
  const [f, setF] = useState(null);
  useEffect(() => {
    if (!doctor) return;
    const p = doctor.preferencias ?? {};
    setF({ tecnicas: [...(p.tecnicas ?? [])], entrega: { horario: p.entrega?.horario ?? '', frecuencia: p.entrega?.frecuencia ?? '', via: p.entrega?.via ?? '', observaciones: p.entrega?.observaciones ?? '' },
      comunicacion: { horario: p.comunicacion?.horario ?? '', reportes: p.comunicacion?.reportes ?? '', copia: p.comunicacion?.copia ?? '' }, canal: doctor.canal ?? null, nueva: '' });
    envio.setError(null);
  }, [doctor]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!doctor || !f) return null;
  const setG = (g, k, v) => setF((x) => ({ ...x, [g]: { ...x[g], [k]: v } }));
  const nulo = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.trim() ? v.trim() : null]));
  const agregar = () => { if (f.nueva.trim() && f.tecnicas.length < 20) setF((x) => ({ ...x, tecnicas: [...x.tecnicas, x.nueva.trim()], nueva: '' })); };
  const submit = async (e) => {
    e.preventDefault();
    const r = await envio.enviar(`/dentistas/doctores/${doctor.id}/preferencias`, { expected_revision: doctor.revision, tecnicas: f.tecnicas,
      entrega: nulo(f.entrega), comunicacion: nulo(f.comunicacion), canal: f.canal });
    if (r) { toast.success('Preferencias guardadas'); onSaved?.(r); onClose(); }
  };
  return (
    <Marco open onClose={onClose} wide title={`Preferencias · ${doctor.nombre}`} description="Texto libre del laboratorio; no se convierten en reglas de producción.">
      <form onSubmit={submit} className="space-y-3">
        <Campo label={`Técnicas frecuentes (${f.tecnicas.length}/20)`}>
          <ul className="space-y-1.5">
            {f.tecnicas.map((t, i) => (
              <li key={`${i}-${t}`} className="flex items-center gap-2 rounded-lg border bg-muted/20 px-3 py-1.5 text-[12px]">
                <span className="min-w-0 flex-1">{t}</span>
                <Button type="button" variant="ghost" size="sm" className="h-6 px-1.5 text-red-700" onClick={() => setF((x) => ({ ...x, tecnicas: x.tecnicas.filter((_, j) => j !== i) }))} aria-label={`Quitar ${t}`}><Trash2 className="h-3 w-3" /></Button>
              </li>
            ))}
          </ul>
          <div className="flex gap-2">
            <Input value={f.nueva} onChange={(e) => setF((x) => ({ ...x, nueva: e.target.value }))} maxLength={200} className="h-8 text-xs" placeholder="Agregar técnica frecuente…"
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); agregar(); } }} />
            <Button type="button" variant="outline" size="sm" className="h-8 gap-1" onClick={agregar}><Plus className="h-3 w-3" /> Agregar</Button>
          </div>
        </Campo>
        <fieldset className="grid gap-3 rounded-lg border p-3 sm:grid-cols-3">
          <legend className="px-1 text-[11px] font-semibold">Entrega</legend>
          <Campo label="Horario"><Texto value={f.entrega.horario} onChange={(v) => setG('entrega', 'horario', v)} maxLength={120} /></Campo>
          <Campo label="Frecuencia"><Texto value={f.entrega.frecuencia} onChange={(v) => setG('entrega', 'frecuencia', v)} maxLength={120} /></Campo>
          <Campo label="Vía"><Texto value={f.entrega.via} onChange={(v) => setG('entrega', 'via', v)} maxLength={120} /></Campo>
          <div className="sm:col-span-3"><Campo label="Observaciones"><Texto value={f.entrega.observaciones} onChange={(v) => setG('entrega', 'observaciones', v)} maxLength={500} /></Campo></div>
        </fieldset>
        <fieldset className="grid gap-3 rounded-lg border p-3 sm:grid-cols-2">
          <legend className="px-1 text-[11px] font-semibold">Comunicación</legend>
          <Campo label="Canal preferido"><Selector value={f.canal} onChange={(v) => setF((x) => ({ ...x, canal: v }))} ninguno="Sin preferencia" options={opcionesCanal} /></Campo>
          <Campo label="Horario"><Texto value={f.comunicacion.horario} onChange={(v) => setG('comunicacion', 'horario', v)} maxLength={120} /></Campo>
          <Campo label="Reportes"><Texto value={f.comunicacion.reportes} onChange={(v) => setG('comunicacion', 'reportes', v)} maxLength={120} /></Campo>
          <Campo label="Copia a"><Texto value={f.comunicacion.copia} onChange={(v) => setG('comunicacion', 'copia', v)} maxLength={200} /></Campo>
        </fieldset>
        <p className="text-[11px] text-muted-foreground">Los envíos por WhatsApp, correo o llamada no están disponibles en este entorno: el canal solo se registra como preferencia.</p>
        <ErrorEnvio error={envio.error} />
        <Pie onCancel={onClose} busy={envio.busy} />
      </form>
    </Marco>
  );
}

export function CuentaIndependienteDialog({ doctor, opciones, onClose, onSaved }) {
  const envio = useEnvio();
  const iniciales = opciones?.transiciones?.estados_iniciales ?? [];
  const [f, setF] = useState({ nombre: '', codigo: '', estado: null });
  useEffect(() => { if (doctor) { setF({ nombre: `Consultorio ${doctor.nombre}`, codigo: '', estado: iniciales[0] ?? null }); envio.setError(null); } }, [doctor]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!doctor) return null;
  const submit = async (e) => {
    e.preventDefault();
    const r = await envio.enviar(`/dentistas/doctores/${doctor.id}/cuenta-independiente`, { nombre: f.nombre, codigo: f.codigo || null, estado: f.estado });
    if (r) { toast.success('Cuenta independiente creada'); onSaved?.(r); onClose(); }
  };
  return (
    <Marco open onClose={onClose} title="Cuenta como doctor independiente" description="Crea el cliente responsable propio del doctor (ACC-01). Sus órdenes de clínica siguen perteneciendo a cada clínica.">
      <form onSubmit={submit} className="space-y-3">
        {!opciones?.independientes?.permitir_independientes && (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-700">La configuración vigente no admite doctores independientes; el servidor rechazará el alta.</p>
        )}
        <Campo label="Nombre de la cuenta" required><Texto value={f.nombre} onChange={(v) => setF((x) => ({ ...x, nombre: v }))} maxLength={200} /></Campo>
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo label="Código"><Texto value={f.codigo} onChange={(v) => setF((x) => ({ ...x, codigo: v }))} maxLength={40} /></Campo>
          <Campo label="Estado inicial" required><Selector value={f.estado} onChange={(v) => setF((x) => ({ ...x, estado: v }))} options={iniciales.map((k) => ({ value: k, label: CLINICA_ESTADO[k]?.label ?? k }))} /></Campo>
        </div>
        <ErrorEnvio error={envio.error} />
        <Pie onCancel={onClose} busy={envio.busy} disabled={!f.nombre.trim() || !f.estado} label="Crear cuenta" />
      </form>
    </Marco>
  );
}

// ── Descuento del dentista (PLA-02, David, 2026-11-09) ────────────────────────────────────────────────────
// Apagado de fábrica en Configuración; encendido, solo lo recibe el doctor al que el laboratorio le da aquí un porcentaje.
// Vacío = sin descuento. Usa guardarDescuentoDentistaCaptura (configuracion.gestionar + economía) con la revisión del perfil.
const PCT = /^(?:0|[1-9][0-9]?)(?:\.[0-9]{1,4})?$|^100(?:\.0{1,4})?$/;
export function DescuentoDoctorDialog({ open, onClose, doctor, onSaved }) {
  const envio = useEnvio();
  const [pct, setPct] = useState('');
  const [motivo, setMotivo] = useState('');
  useEffect(() => { if (open) { setPct(doctor?.descuento?.pct ?? ''); setMotivo(''); envio.setError(null); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const valor = pct.trim();
  const valido = valor === '' || PCT.test(valor);
  const tope = doctor?.descuento?.politica?.tope_pct;
  const excede = valido && valor !== '' && tope != null && Number(valor) > Number(tope);
  const submit = async (e) => {
    e.preventDefault();
    const r = await envio.enviar(`/captura/dentistas/${doctor.id}/descuento`, { expected_revision: doctor.revision, discount_pct: valor === '' ? null : valor, reason: motivo.trim() });
    if (r) { toast.success(valor === '' ? 'El doctor queda sin descuento' : `Descuento del ${valor} % guardado`); onSaved?.(r); onClose(); }
  };
  return (
    <Marco open={open} onClose={onClose} title="Descuento del dentista"
      description="Solo lo recibe este doctor y solo mientras el descuento del dentista esté encendido en Configuración › Captura de órdenes. Déjelo vacío para que no tenga descuento.">
      <form onSubmit={submit} className="space-y-3">
        <p className="rounded-lg border bg-muted/20 px-3 py-2 text-[12px]">Doctor: <strong>{doctor?.nombre}</strong></p>
        <Campo label="Porcentaje de descuento" hint={!valido ? 'De 0 a 100, hasta cuatro decimales.' : excede ? `Pasa el máximo de ${tope} % de Configuración: la cotización lo rechazará.` : 'Vacío = sin descuento.'}>
          <Texto value={pct} onChange={setPct} inputMode="decimal" placeholder="Sin descuento" maxLength={8} />
        </Campo>
        <Campo label="Motivo" required hint={`${motivo.trim().length}/500`}>
          <AreaTexto value={motivo} onChange={setMotivo} rows={2} maxLength={500} placeholder="Por qué se da o se quita el descuento" />
        </Campo>
        <ErrorEnvio error={envio.error} />
        <Pie onCancel={onClose} busy={envio.busy} disabled={!valido || !motivo.trim()} label="Guardar" />
      </form>
    </Marco>
  );
}
