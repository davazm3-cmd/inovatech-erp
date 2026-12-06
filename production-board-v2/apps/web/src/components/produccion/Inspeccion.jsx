import { SEDES_ACTIVAS } from '@/lib/sedes';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  ClipboardCheck,
  CheckCircle2,
  XCircle,
  Undo2,
  Plus,
  Paperclip,
  ShieldCheck,
  ArrowLeft,
  ChevronRight,
  AlertCircle,
  Stethoscope,
  Loader2,
  FileText,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { cn } from '@/lib/utils';
import { useApiQuery, useCommand } from '@/lib/useApi';
import { describeError } from '@/lib/api';
import { partidaDesdeUnidad, stationLabel, eventoDeUnidad } from '@/lib/flow';
import { PRODUCTION_STATUS, QUALITY_STATUS, DELIVERY_STATUS, TONE_BADGE, TONE_DOT, SEVERIDAD_NC, fmtFechaHora } from '@/lib/calidad';
import { EmptyState, LoadingState, ErrorState } from './StateViews';
import { hoyLaboratorio, fechaHora as fechaHoraLab } from '@/lib/fechas';

const toneBadge = (tone) => TONE_BADGE[tone] || TONE_BADGE.slate;
const toneDot = (tone) => TONE_DOT[tone] || TONE_DOT.slate;

const PRIORITY_BADGE = {
  normal: 'border-slate-200 bg-slate-50 text-slate-600',
  alta: 'border-red-200 bg-red-50 text-red-700',
};

// ── Pipeline de estados: 3 etapas bien diferenciadas, no se mezclan ──
const StatusPipeline = ({ partida }) => {
  const steps = [
    { label: 'Producción', sub: PRODUCTION_STATUS[partida.productionStatus]?.label, done: partida.productionStatus === 'completada', tone: 'teal' },
    {
      label: 'Calidad', sub: QUALITY_STATUS[partida.qualityStatus]?.label, done: partida.qualityStatus === 'liberada',
      rejected: partida.qualityStatus === 'rechazada', tone: partida.qualityStatus === 'liberada' ? 'emerald' : 'amber',
    },
    { label: 'Entrega', sub: DELIVERY_STATUS[partida.deliveryStatus]?.label, done: partida.deliveryStatus === 'entregada', tone: 'slate' },
  ];
  return (
    <div className="flex items-stretch gap-2">
      {steps.map((s, i) => (
        <div key={s.label} className="flex flex-1 items-stretch gap-2">
          <div className={cn('flex flex-1 flex-col rounded-lg border px-3 py-2', s.rejected ? 'border-red-200 bg-red-50' : s.done ? 'border-emerald-200 bg-emerald-50' : 'border-border bg-muted/40')}>
            <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              <span className={cn('h-1.5 w-1.5 rounded-full', toneDot(s.tone))} />
              {s.label}
            </span>
            <span className={cn('mt-0.5 text-xs font-medium', s.rejected ? 'text-red-700' : s.done ? 'text-emerald-700' : 'text-foreground/80')}>{s.sub}</span>
          </div>
          {i < steps.length - 1 && <ChevronRight className="my-auto h-4 w-4 shrink-0 text-muted-foreground" />}
        </div>
      ))}
    </div>
  );
};

// ── Tarjeta de UP en la lista ──
const PartidaCard = ({ partida, active, onClick }) => (
  <button
    onClick={onClick}
    className={cn('w-full rounded-lg border bg-card p-3 text-left transition-colors', active ? 'border-primary ring-1 ring-primary/30' : 'border-border hover:border-primary/40')}
  >
    <div className="flex items-center justify-between gap-2">
      <span className="font-mono text-xs font-semibold text-foreground">{partida.id} · {partida.ordenCode}</span>
      <span className={cn('rounded-full border px-1.5 py-0.5 text-[10px] font-medium', PRIORITY_BADGE[partida.priority])}>
        {partida.priority === 'alta' ? 'Alta' : 'Normal'}
      </span>
    </div>
    <p className="mt-1 text-[11px] text-muted-foreground">{partida.partidaLabel}</p>
    <p className="mt-1.5 line-clamp-1 text-[13px] font-medium text-foreground">{partida.work}</p>
    <p className="mt-0.5 line-clamp-1 text-[11px] text-muted-foreground">{partida.patient} · {partida.doctor}</p>
    <div className="mt-2 flex items-center gap-2 text-[10px] text-muted-foreground">
      <span className={cn('rounded-full border px-1.5 py-0.5 font-medium', toneBadge(QUALITY_STATUS[partida.qualityStatus]?.tone))}>
        {QUALITY_STATUS[partida.qualityStatus]?.label}
      </span>
      {!partida.materialsComplete && (
        <span className="inline-flex items-center gap-1 text-amber-700"><AlertCircle className="h-3 w-3" /> {partida.materialsStatus === 'surtido' ? 'Material sin consumo registrado'
          : partida.materialsStatus === 'demanda-pendiente' ? 'Demanda de material en proceso' : 'Material sin surtir'}</span>
      )}
    </div>
  </button>
);

// ── Checklist: criterios de la versión vigente (configuración del laboratorio) + criterios adicionales del intento ──
const Checklist = ({ criteria, setCriteria, extra, setExtra, disabled, version }) => {
  const toggle = (id) => !disabled && setCriteria((prev) => prev.map((c) => (c.id === id ? { ...c, checked: !c.checked } : c)));
  const setText = (id, value) => setCriteria((prev) => prev.map((c) => (c.id === id ? { ...c, value } : c)));
  const requiredPending = criteria.filter((c) => c.required && (c.type === 'check' ? !c.checked : !c.value?.trim())).length;
  return (
    <div>
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold">Checklist de inspección</h3>
          <p className="text-[11px] text-muted-foreground">Criterios configurados por el laboratorio (versión {version}). No son criterios clínicos predefinidos.</p>
        </div>
        <Button variant="ghost" size="sm" className="h-7 gap-1.5 px-2 text-xs" disabled={disabled || extra.length >= 20}
          onClick={() => setExtra((prev) => [...prev, { key: `x-${Date.now()}`, label: '', checked: false }])}>
          <Plus className="h-3.5 w-3.5" /> Agregar
        </Button>
      </div>
      <div className="mt-3 divide-y rounded-lg border bg-card">
        {criteria.map((c) => (
          <div key={c.id} className="flex items-start gap-3 px-3 py-2.5">
            {c.type === 'check' ? (
              <Checkbox checked={!!c.checked} onCheckedChange={() => toggle(c.id)} disabled={disabled} className="mt-0.5" aria-label={c.label} />
            ) : (
              <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-muted-foreground/40" />
            )}
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-1.5 text-[13px] text-foreground">
                {c.label}
                {c.required && <span className="text-[10px] font-medium text-muted-foreground">(obligatorio)</span>}
              </p>
              {c.type === 'text' && (
                <Textarea value={c.value || ''} onChange={(e) => setText(c.id, e.target.value)} disabled={disabled} maxLength={500} placeholder="Observaciones…" className="mt-1.5 min-h-[52px] text-xs" />
              )}
            </div>
          </div>
        ))}
        {extra.map((x) => (
          <div key={x.key} className="flex items-start gap-3 px-3 py-2.5">
            <Checkbox checked={x.checked} onCheckedChange={() => setExtra((prev) => prev.map((y) => (y.key === x.key ? { ...y, checked: !y.checked } : y)))} disabled={disabled} className="mt-0.5" aria-label="Criterio adicional" />
            <Input value={x.label} maxLength={200} onChange={(e) => setExtra((prev) => prev.map((y) => (y.key === x.key ? { ...y, label: e.target.value } : y)))}
              disabled={disabled} placeholder="Criterio adicional de este intento" className="h-7 flex-1 border-none bg-transparent px-0 text-[13px] focus-visible:ring-0" />
            <Button variant="ghost" size="sm" className="h-6 shrink-0 px-1.5 text-muted-foreground" onClick={() => setExtra((prev) => prev.filter((y) => y.key !== x.key))} disabled={disabled} aria-label="Quitar criterio">
              <XCircle className="h-3.5 w-3.5" />
            </Button>
          </div>
        ))}
      </div>
      {requiredPending > 0 && (
        <p className="mt-2 flex items-center gap-1.5 text-[11px] text-amber-700">
          <AlertCircle className="h-3.5 w-3.5" /> {requiredPending} criterio(s) obligatorio(s) sin verificar antes de liberar.
        </p>
      )}
    </div>
  );
};

// ── Formulario inline de no conformidad (rechazo) ──
const NoConformidadForm = ({ onSubmit, onCancel, busy, categorias }) => {
  const [severity, setSeverity] = useState('menor');
  const [category, setCategory] = useState('');
  const [description, setDescription] = useState('');
  const submit = () => {
    if (!description.trim()) {
      toast.error('Describe la no conformidad antes de registrarla.');
      return;
    }
    onSubmit({ severity, category_code: category || undefined, description: description.trim() });
  };
  return (
    <div className="rounded-lg border border-red-200 bg-red-50/50 p-3">
      <div className="flex items-center gap-2 text-sm font-semibold text-red-700"><XCircle className="h-4 w-4" /> Registrar no conformidad</div>
      <p className="mt-1 text-[11px] text-red-700">El rechazo registra una no conformidad y deja la UP rechazada en Calidad. El retrabajo se crea desde Retrabajos.</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label className="text-xs">Severidad</Label>
          <Select value={severity} onValueChange={setSeverity}>
            <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>{Object.entries(SEVERIDAD_NC).map(([k, v]) => <SelectItem key={k} value={k}>{v.label}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="grid gap-1.5">
          <Label className="text-xs">Categoría</Label>
          <Select value={category} onValueChange={setCategory}>
            <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Sin categoría" /></SelectTrigger>
            <SelectContent>{categorias.map((c) => <SelectItem key={c.code} value={c.code}>{c.label}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="grid gap-1.5 sm:col-span-2">
          <Label className="text-xs">Descripción</Label>
          <Textarea value={description} maxLength={4000} onChange={(e) => setDescription(e.target.value)} placeholder="Describe la no conformidad detectada…" className="min-h-[64px] text-xs" />
        </div>
        <div className="flex justify-end gap-2 sm:col-span-2">
          <Button variant="ghost" size="sm" className="h-8" onClick={onCancel} disabled={busy}>Cancelar</Button>
          <Button variant="destructive" size="sm" className="h-8 gap-1.5" onClick={submit} disabled={busy}>
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <XCircle className="h-3.5 w-3.5" />} Registrar no conformidad
          </Button>
        </div>
      </div>
    </div>
  );
};

const Field = ({ label, value }) => (
  <div className="min-w-0">
    <dt className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{label}</dt>
    <dd className="mt-0.5 truncate text-[13px] text-foreground">{value || '—'}</dd>
  </div>
);

// ── Evidencias de la UP (archivos reales con política de tipos/tamaño del laboratorio) ──
const Evidencias = ({ partida, canUpload, onUploaded }) => {
  const { subirArchivo } = useCommand();
  const files = useApiQuery(`/archivos?entidad=unidad&id=${partida.uuid}`);
  const input = useRef(null);
  const [subiendo, setSubiendo] = useState(false);
  const elegir = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setSubiendo(true);
    try {
      await subirArchivo({ entidad: 'unidad', id: partida.uuid, file, visibilidad: 'interna', categoria: 'evidencia' });
      toast.success(`Evidencia adjuntada a ${partida.id}`, { description: file.name });
      files.reload();
      onUploaded?.();
    } catch (err) {
      toast.error(describeError(err));
    } finally {
      setSubiendo(false);
    }
  };
  const items = files.data?.items || [];
  return (
    <div>
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold">Evidencias</h3>
          <p className="text-[11px] text-muted-foreground">Fotos o documentos de respaldo (PNG, JPG, WEBP, PDF, STL, PLY, DCM según la política de archivos).</p>
        </div>
        <input ref={input} type="file" className="hidden" onChange={elegir} accept=".png,.jpg,.jpeg,.webp,.pdf,.stl,.ply,.dcm" />
        <Button variant="ghost" size="sm" className="h-7 gap-1.5 px-2 text-xs" disabled={!canUpload || subiendo} onClick={() => input.current?.click()}>
          {subiendo ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Paperclip className="h-3.5 w-3.5" />} Adjuntar
        </Button>
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        {files.loading && !files.data && <p className="text-[11px] text-muted-foreground">Cargando…</p>}
        {files.error && <p className="text-[11px] text-destructive">{describeError(files.error)}</p>}
        {items.map((f) => (
          <a key={f.id} href={`/api/v1/archivos/${f.id}/contenido`} target="_blank" rel="noreferrer"
            className="flex max-w-[12rem] items-center gap-1.5 rounded-md border bg-muted/40 px-2 py-1.5 text-[11px] hover:bg-muted" title={`${f.file_name} · ${f.uploaded_by}`}>
            <FileText className="h-3.5 w-3.5 shrink-0" /> <span className="truncate">{f.file_name}</span>
          </a>
        ))}
        {files.data && items.length === 0 && <p className="text-[11px] text-muted-foreground">Sin evidencias adjuntas.</p>}
      </div>
    </div>
  );
};

// ── Panel de detalle de inspección ──
const InspeccionDetalle = ({ partida, checklist, categorias, onBack, canInspect, canReturn, onChanged }) => {
  const { enviarComando } = useCommand();
  const enCalidad = partida.enCalidad;
  const pendiente = enCalidad && partida.qualityStatus !== 'liberada' && partida.qualityStatus !== 'rechazada';
  const readOnly = !pendiente;
  const items = checklist?.items || [];
  const [criteria, setCriteria] = useState(() => items.map((c) => ({ ...c, checked: false, value: '' })));
  const [extra, setExtra] = useState([]);
  const [notes, setNotes] = useState('');
  const [justificacion, setJustificacion] = useState('');
  const [showNC, setShowNC] = useState(false);
  const [showReturn, setShowReturn] = useState(false);
  const anteriores = (partida.nodes || []).filter((n) => n.ordinal < partida.nodeOrdinal);
  const [returnNode, setReturnNode] = useState(String(anteriores.at(-1)?.ordinal ?? ''));
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setCriteria(items.map((c) => ({ ...c, checked: false, value: '' })));
    setExtra([]);
    setNotes('');
    setJustificacion('');
    setShowNC(false);
    setShowReturn(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [partida.id, checklist?.id, checklist?.current_version]);

  const intentos = useApiQuery(`/calidad/unidades/${partida.uuid}/inspecciones`);
  const eventos = useApiQuery(`/produccion/unidades/${partida.uuid}/eventos`);
  const requiredPending = criteria.filter((c) => c.required && (c.type === 'check' ? !c.checked : !c.value?.trim())).length;

  const inspeccionar = async (outcome, nc) => {
    if (!checklist) return;
    setBusy(true);
    try {
      const r = await enviarComando(`/calidad/unidades/${partida.uuid}/inspeccion`, {
        expected_revision: partida.revision,
        checklist_id: checklist.id,
        checklist_version: checklist.current_version,
        results: criteria.map((c) => (c.type === 'check' ? { item_id: c.id, checked: !!c.checked } : { item_id: c.id, value: c.value || '' })),
        extra_items: extra.filter((x) => x.label.trim()).map((x) => ({ label: x.label.trim(), checked: x.checked })),
        outcome,
        notes: notes.trim() || null,
        materials_justification: justificacion.trim() || null,
        ...(nc ? { nc } : {}),
      });
      if (outcome === 'aprobada') toast.success(`${partida.id} liberada (intento ${r.attempt})`, { description: r.status === 'lista' ? `Pasó a ${stationLabel(r.station)}: lista para entrega.` : partida.work });
      else toast.message(`No conformidad ${r.nc_code} registrada`, { description: 'La UP queda rechazada. Crea el retrabajo desde Retrabajos.' });
      onChanged?.();
      onBack();
    } catch (e) {
      toast.error(describeError(e), { description: e.code === 'JUSTIFICACION_REQUERIDA' ? 'Escribe la justificación de materiales incompletos.' : undefined });
      if (e.code === 'REVISION_CAMBIO' || e.code === 'INSPECCION_YA_DECIDIDA' || e.code === 'CHECKLIST_CAMBIO') onChanged?.();
    } finally {
      setBusy(false);
    }
  };

  const devolver = async () => {
    setBusy(true);
    try {
      const r = await enviarComando(`/produccion/unidades/${partida.uuid}/regreso`, {
        expected_revision: partida.revision, to_node: Number(returnNode), tipo: 'retorno-operativo', causa: 'Devuelta desde inspección', nota: notes.trim() || null,
      });
      toast.info(`${partida.id} devuelta a ${stationLabel(r.station)}`, { description: 'No es un retrabajo ni una no conformidad.' });
      onChanged?.();
      onBack();
    } catch (e) {
      toast.error(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  const historial = useMemo(() => {
    const out = [];
    for (const i of intentos.data?.items || []) {
      out.push({ id: `i-${i.id}`, ts: new Date(i.at).getTime(), titulo: `Inspección intento ${i.attempt}: ${i.outcome === 'aprobada' ? 'liberada' : 'rechazada'}`,
        detalle: [i.notes, i.materials_justification ? `Materiales: ${i.materials_justification}` : null].filter(Boolean).join(' · ') || null,
        actor: i.inspector, tipo: 'decisión' });
    }
    for (const e of eventos.data?.items || []) {
      if (['calidad_aprobada', 'calidad_rechazada'].includes(e.type)) continue;
      const ev = eventoDeUnidad(e, partida.id);
      out.push({ id: ev.id, ts: ev.ts, titulo: ev.label, detalle: ev.causa ? `Causa: ${ev.causa}` : ev.detail, actor: ev.user, tipo: 'evento' });
    }
    return out.sort((a, b) => b.ts - a.ts);
  }, [intentos.data, eventos.data, partida.id]);

  return (
    <div className="flex h-full min-h-0 w-full flex-col">
      <div className="shrink-0 border-b bg-card px-4 py-3 sm:px-5">
        <button onClick={onBack} className="mb-1 inline-flex items-center gap-1 text-[11px] text-muted-foreground transition-colors hover:text-foreground lg:hidden">
          <ArrowLeft className="h-3.5 w-3.5" /> Volver a la lista
        </button>
        <div className="flex items-center gap-2">
          <span className="font-mono text-base font-bold text-foreground">{partida.id}</span>
          <span className="font-mono text-xs text-muted-foreground">{partida.ordenCode}</span>
          <span className={cn('rounded-full border px-2 py-0.5 text-[10px] font-medium', toneBadge(QUALITY_STATUS[partida.qualityStatus]?.tone))}>{QUALITY_STATUS[partida.qualityStatus]?.label}</span>
        </div>
        <p className="mt-0.5 text-xs text-muted-foreground">{partida.partidaLabel}{SEDES_ACTIVAS && partida.sede ? ` · Sede ${partida.sede}` : ''}</p>
        <div className="mt-3"><StatusPipeline partida={partida} /></div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
        <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs sm:grid-cols-3">
          <Field label="Trabajo" value={partida.work} />
          <Field label="Paciente" value={partida.patient} />
          <Field label="Doctor" value={partida.doctor} />
          <Field label="Último técnico" value={partida.operator} />
          <Field label="Estación anterior" value={partida.lastStation} />
          <Field label="Llegó a Calidad" value={partida.completedAt ? fechaHoraLab(partida.completedAt) : null} />
        </div>

        {!partida.materialsComplete && (
          <div className="mt-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-700">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="flex-1">
              <p className="font-semibold">{partida.materialsShortage ? 'Material faltante para este trabajo'
                : partida.materialsStatus === 'surtido' ? 'Material entregado sin consumo registrado (o con material entregado por resolver)'
                  : partida.materialsStatus === 'demanda-pendiente' ? 'Inventarios aún no procesa la demanda de material de este trabajo (en curso, en reintento o en cuarentena)'
                    : 'Material reservado sin surtir'}</p>
              <p className="mt-0.5 text-amber-700">La trazabilidad de materiales está incompleta: entregar a producción no es consumir. Según la política del laboratorio, liberar exige una justificación o queda bloqueado hasta registrar el consumo.</p>
              {pendiente && canInspect && (
                <Input value={justificacion} maxLength={500} onChange={(e) => setJustificacion(e.target.value)} placeholder="Justificación para liberar con materiales incompletos" className="mt-2 h-8 bg-white text-xs" />
              )}
            </div>
          </div>
        )}

        <Separator className="my-4" />
        {checklist ? (
          <Checklist criteria={criteria} setCriteria={setCriteria} extra={extra} setExtra={setExtra} disabled={!canInspect || readOnly} version={checklist.current_version} />
        ) : (
          <p className="text-xs text-amber-700">No hay checklist de calidad activo: configúralo en Configuración → Calidad.</p>
        )}
        {pendiente && canInspect && (
          <div className="mt-3 grid gap-1.5">
            <Label className="text-xs">Notas de la inspección</Label>
            <Textarea value={notes} maxLength={4000} onChange={(e) => setNotes(e.target.value)} className="min-h-[52px] text-xs" placeholder="Opcional" />
          </div>
        )}

        <Separator className="my-4" />
        <Evidencias partida={partida} canUpload={canInspect} onUploaded={onChanged} />

        <Separator className="my-4" />
        <div>
          <h3 className="text-sm font-semibold">Historial de la unidad</h3>
          {(intentos.loading || eventos.loading) && !historial.length && <p className="mt-2 text-[11px] text-muted-foreground">Cargando…</p>}
          <ol className="mt-2 space-y-2.5">
            {!intentos.loading && !eventos.loading && historial.length === 0 && <li className="text-[11px] text-muted-foreground">Sin eventos registrados.</li>}
            {historial.map((h) => (
              <li key={h.id} className="flex gap-2.5">
                <span className={cn('mt-1 h-2 w-2 shrink-0 rounded-full', h.tipo === 'decisión' ? 'bg-primary' : 'bg-slate-400')} />
                <div className="min-w-0">
                  <p className="text-xs font-medium text-foreground">{h.titulo}</p>
                  {h.detalle && <p className="text-[11px] text-muted-foreground">{h.detalle}</p>}
                  <p className="text-[10px] text-muted-foreground">{h.actor} · {fmtFechaHora(new Date(h.ts).toISOString())}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </div>

      {canInspect && pendiente && checklist && (
        <div className="shrink-0 border-t bg-card px-4 py-3 sm:px-5">
          {showNC ? (
            <NoConformidadForm busy={busy} categorias={categorias} onCancel={() => setShowNC(false)} onSubmit={(nc) => inspeccionar('rechazada', nc)} />
          ) : showReturn ? (
            <div className="rounded-lg border bg-muted/40 p-3">
              <div className="flex items-center gap-2 text-sm font-semibold"><Undo2 className="h-4 w-4" /> Devolver a estación</div>
              <p className="mt-1 text-[11px] text-muted-foreground">La UP vuelve a un paso anterior de su ruta. No es un retrabajo ni una no conformidad.</p>
              <div className="mt-3 flex flex-wrap items-end gap-2">
                <div className="grid gap-1.5">
                  <Label className="text-xs">Paso de destino</Label>
                  <Select value={returnNode} onValueChange={setReturnNode}>
                    <SelectTrigger className="h-8 w-56 text-xs"><SelectValue placeholder="Selecciona" /></SelectTrigger>
                    <SelectContent>
                      {anteriores.map((n) => <SelectItem key={n.ordinal} value={String(n.ordinal)}>{n.ordinal}. {n.label} · {stationLabel(n.station_code)}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="ml-auto flex gap-2">
                  <Button variant="ghost" size="sm" className="h-8" onClick={() => setShowReturn(false)} disabled={busy}>Cancelar</Button>
                  <Button variant="outline" size="sm" className="h-8 gap-1.5" onClick={devolver} disabled={busy || !returnNode || !canReturn}>
                    <Undo2 className="h-3.5 w-3.5" /> Devolver
                  </Button>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" className="gap-1.5" disabled={busy} onClick={() => {
                if (requiredPending > 0) { toast.error('Completa los criterios obligatorios antes de liberar.'); return; }
                inspeccionar('aprobada');
              }}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />} Liberar calidad
              </Button>
              <Button variant="outline" size="sm" className="gap-1.5 border-red-200 text-red-700 hover:bg-red-50" disabled={busy} onClick={() => setShowNC(true)}>
                <XCircle className="h-4 w-4" /> Registrar no conformidad
              </Button>
              {canReturn && anteriores.length > 0 && (
                <Button variant="ghost" size="sm" className="ml-auto gap-1.5 text-muted-foreground" disabled={busy} onClick={() => setShowReturn(true)}>
                  <Undo2 className="h-4 w-4" /> Devolver a estación
                </Button>
              )}
            </div>
          )}
        </div>
      )}

      {readOnly && (
        <div className="shrink-0 border-t bg-muted/30 px-4 py-2.5 sm:px-5">
          <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-700" />
            {enCalidad
              ? `UP ${QUALITY_STATUS[partida.qualityStatus]?.label?.toLowerCase()}. Para volver a inspeccionarla, primero debe pasar por su retrabajo.`
              : 'Consulta de solo lectura: las decisiones de calidad aplican a UP en la estación de Calidad.'}
          </p>
        </div>
      )}
      {!canInspect && pendiente && (
        <div className="shrink-0 border-t bg-muted/30 px-4 py-2.5 text-[11px] text-muted-foreground sm:px-5">Tu perfil puede consultar, pero no inspeccionar (permiso calidad.inspeccionar).</div>
      )}
    </div>
  );
};

// ── Vista principal de Inspección ──
const Inspeccion = ({ model, canInspect, canReturn, listFilter = 'pendiente', filterLabel, onClearFilter, onChanged, focusUnitId, total }) => {
  const [selectedId, setSelectedId] = useState(focusUnitId || null);
  useEffect(() => { if (focusUnitId) setSelectedId(focusUnitId); }, [focusUnitId]);
  const checklists = useApiQuery('/calidad/checklists');
  const cats = useApiQuery('/catalogos-tecnicos/categorias_nc');
  const partidas = useMemo(() => (model?.units || []).filter((u) => !u.pendiente && !u.delivered).map(partidaDesdeUnidad), [model]);
  const hoy = hoyLaboratorio();

  const list = useMemo(() => {
    switch (listFilter) {
      case 'hoy':
        return partidas.filter((p) => p.enCalidad && (() => { const ts = model.units.find((u) => u.id === p.id)?.enteredTs; return ts != null && !Number.isNaN(new Date(ts).getTime()) && hoyLaboratorio(new Date(ts)) === hoy; })());
      case 'alta':
        return partidas.filter((p) => p.enCalidad && p.qualityStatus !== 'liberada' && p.qualityStatus !== 'rechazada' && p.priority === 'alta');
      case 'bloqueados':
        return partidas.filter((p) => (p.enCalidad && !p.materialsComplete) || p.qualityStatus === 'rechazada');
      case 'liberadas':
        return partidas.filter((p) => p.qualityStatus === 'liberada');
      case 'logistica':
        return partidas.filter((p) => p.qualityStatus === 'liberada' && p.deliveryStatus === 'pendiente' && p.estadoCodigo === 'COMPLETADA');
      case 'pendiente':
      default:
        return partidas.filter((p) => p.enCalidad && p.qualityStatus !== 'liberada' && p.qualityStatus !== 'rechazada');
    }
  }, [partidas, listFilter, hoy, model]);

  const selected = partidas.find((p) => p.id === selectedId) || null;
  // Checklist aplicable: el activo de la línea de la UP o, si no hay, el general (sin línea).
  const checklist = useMemo(() => {
    const activos = (checklists.data?.items || []).filter((c) => c.active);
    const unidad = selected && model.units.find((u) => u.id === selected.id);
    return activos.find((c) => c.line_code && c.line_code === unidad?.line) || activos.find((c) => !c.line_code) || activos[0] || null;
  }, [checklists.data, selected, model]);

  if (checklists.loading && !checklists.data) return <LoadingState label="Cargando checklist de calidad…" />;
  if (checklists.error) return <ErrorState description={describeError(checklists.error)} onRetry={checklists.reload} />;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b bg-card px-4 py-2.5 sm:px-5">
        <div className="flex items-center gap-2">
          <ClipboardCheck className="h-4 w-4 text-primary" />
          <h2 className="text-sm font-semibold">{listFilter === 'pendiente' ? 'Pendientes de inspección' : 'Inspección'}</h2>
          <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">{total ?? list.length}</span>
          {filterLabel && (
            <span className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-accent px-2 py-0.5 text-[10px] font-medium text-primary">
              {filterLabel}
              {onClearFilter && <button type="button" onClick={onClearFilter} className="transition-colors hover:text-primary/70" aria-label="Quitar filtro del resumen">×</button>}
            </span>
          )}
        </div>
        {!canInspect && <span className="text-[11px] text-muted-foreground">Solo lectura</span>}
      </div>

      {list.length === 0 && !selected ? (
        <EmptyState icon={CheckCircle2} title="No hay unidades para este filtro" description="Cuando una UP llega a la estación de Calidad aparece aquí para su inspección." />
      ) : (
        <div className="flex min-h-0 flex-1">
          <div className={cn('min-h-0 flex-col gap-2 overflow-y-auto border-r bg-muted/20 p-3 lg:flex', selected ? 'hidden lg:flex' : 'flex', 'w-full lg:w-80')}>
            {list.map((p) => <PartidaCard key={p.id} partida={p} active={p.id === selectedId} onClick={() => setSelectedId(p.id)} />)}
          </div>
          <div className={cn('min-h-0 flex-1', selected ? 'flex' : 'hidden lg:flex')}>
            {selected ? (
              <InspeccionDetalle key={selected.id} partida={selected} checklist={checklist} categorias={cats.data?.items || []} onBack={() => setSelectedId(null)}
                canInspect={canInspect} canReturn={canReturn} onChanged={onChanged} />
            ) : (
              <EmptyState icon={Stethoscope} title="Selecciona una unidad" description="Elige una UP de la lista para revisar su checklist, evidencias e historial." />
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default Inspeccion;
