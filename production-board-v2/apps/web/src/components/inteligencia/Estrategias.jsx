import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Info, Plus, Pencil, History, Gauge, Target, Lock, MoreHorizontal, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import { useApiQuery, useCommand } from '@/lib/useApi';
import { describeError } from '@/lib/api';
import { Section, VistaConsulta, AvisoSinDatos, LoadingState, ErrorState, valorConUnidad, fechaCorta, instante, periodoTexto } from './shared.jsx';

const ESTADO = {
  en_curso: { label: 'En curso', tone: 'border-sky-200 bg-sky-50 text-sky-700' },
  pausada: { label: 'Pausada', tone: 'border-slate-200 bg-slate-50 text-slate-700' },
  completada: { label: 'Completada', tone: 'border-emerald-200 bg-emerald-50 text-emerald-700' },
  cancelada: { label: 'Cancelada', tone: 'border-red-200 bg-red-50 text-red-700' },
};
// Transiciones declaradas (el servidor y la base las repiten).
const ACCIONES = {
  en_curso: [{ estado: 'pausada', label: 'Pausar' }, { estado: 'completada', label: 'Marcar completada' }, { estado: 'cancelada', label: 'Cancelar' }],
  pausada: [{ estado: 'en_curso', label: 'Reanudar' }, { estado: 'completada', label: 'Marcar completada' }, { estado: 'cancelada', label: 'Cancelar' }],
};
const DECIMAL = /^-?(0|[1-9][0-9]{0,13})(\.[0-9]{1,4})?$/;
const AVANCE = /^(100(\.0{1,2})?|[1-9]?[0-9](\.[0-9]{1,2})?)$/;
const normal = (v) => String(v ?? '').trim().replace(',', '.');
const hoyLocal = () => new Date().toLocaleDateString('sv-SE');

// ── Formulario de alta / edición ───────────────────────────────────────────────────────────────────────
const vacia = () => ({ titulo: '', descripcion: '', kpi_id: '', modo_avance: 'manual', linea_base: '', meta: '', responsable_id: '', fecha_inicio: hoyLocal(), fecha_limite: '' });
const EstrategiaDialog = ({ open, onOpenChange, estrategia, kpis, onSaved }) => {
  const { enviarComando } = useCommand();
  const usuarios = useApiQuery(open ? '/usuarios-activos' : null);
  const [f, setF] = useState(vacia);
  const [nota, setNota] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    setError(null);
    setNota('');
    setF(estrategia ? {
      titulo: estrategia.titulo, descripcion: estrategia.descripcion ?? '', kpi_id: estrategia.kpi_id ?? '', modo_avance: estrategia.modo_avance,
      linea_base: estrategia.linea_base ?? '', meta: estrategia.meta ?? '', responsable_id: estrategia.responsable_id, fecha_inicio: estrategia.fecha_inicio,
      fecha_limite: estrategia.fecha_limite,
    } : vacia());
  }, [open, estrategia]);
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const kpi = kpis.find((k) => k.id === f.kpi_id);

  const validar = () => {
    if (!f.titulo.trim()) return 'Escribe el título.';
    if (!f.responsable_id) return 'Elige el responsable.';
    if (!f.fecha_inicio || !f.fecha_limite) return 'Indica las fechas de inicio y límite.';
    if (f.fecha_limite < f.fecha_inicio) return 'La fecha límite no puede ser anterior al inicio.';
    if (f.modo_avance === 'kpi' && !f.kpi_id) return 'El avance por indicador exige elegir un indicador.';
    const base = normal(f.linea_base), meta = normal(f.meta);
    if (f.modo_avance === 'kpi' && (!base || !meta)) return 'El avance por indicador exige línea base y meta.';
    if ((base && !DECIMAL.test(base)) || (meta && !DECIMAL.test(meta))) return 'Línea base y meta deben ser números (hasta 4 decimales).';
    if ((base || meta) && !f.kpi_id) return 'La línea base y la meta requieren un indicador vinculado.';
    return null;
  };
  const guardar = async () => {
    const e = validar();
    if (e) { setError(e); return; }
    const base = normal(f.linea_base), meta = normal(f.meta);
    const body = {
      titulo: f.titulo.trim(), descripcion: f.descripcion.trim() || null, kpi_id: f.kpi_id || null, modo_avance: f.modo_avance,
      linea_base: f.kpi_id && base ? base : null, meta: f.kpi_id && meta ? meta : null, responsable_id: f.responsable_id, fecha_inicio: f.fecha_inicio, fecha_limite: f.fecha_limite,
    };
    setBusy(true);
    try {
      const r = estrategia
        ? await enviarComando(`/inteligencia/estrategias/${estrategia.id}`, { ...body, expected_revision: estrategia.revision, nota: nota.trim() || null })
        : await enviarComando('/inteligencia/estrategias', body);
      toast.success(estrategia ? `${estrategia.codigo} actualizada` : `Estrategia ${r.codigo} creada`);
      onOpenChange(false);
      onSaved();
    } catch (err) {
      setError(describeError(err));
      if (err.code === 'REVISION_CAMBIO') onSaved();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{estrategia ? `Editar ${estrategia.codigo}` : 'Nueva estrategia'}</DialogTitle>
          <DialogDescription>Iniciativa con responsable, plazo y avance medible. BI da seguimiento; la ejecución ocurre en los módulos operativos.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-sm">
          <div className="space-y-1.5">
            <Label htmlFor="est-titulo">Título</Label>
            <Input id="est-titulo" value={f.titulo} onChange={(e) => set('titulo')(e.target.value)} maxLength={200} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="est-desc">Descripción (opcional)</Label>
            <Textarea id="est-desc" value={f.descripcion} onChange={(e) => set('descripcion')(e.target.value)} maxLength={2000} rows={2} />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Indicador vinculado</Label>
              <Select value={f.kpi_id || 'ninguno'} onValueChange={(v) => setF((x) => ({ ...x, kpi_id: v === 'ninguno' ? '' : v, ...(v === 'ninguno' ? { modo_avance: 'manual', linea_base: '', meta: '' } : {}) }))}>
                <SelectTrigger aria-label="Indicador vinculado"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="ninguno">Sin indicador</SelectItem>
                  {kpis.map((k) => <SelectItem key={k.id} value={k.id}>{k.label} ({k.unidad})</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Avance</Label>
              <Select value={f.modo_avance} onValueChange={set('modo_avance')}>
                <SelectTrigger aria-label="Modo de avance"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="manual">Manual (se registra)</SelectItem>
                  <SelectItem value="kpi" disabled={!f.kpi_id}>Derivado del indicador</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          {f.kpi_id && (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="est-base">Línea base {kpi ? `(${kpi.unidad})` : ''}</Label>
                <Input id="est-base" inputMode="decimal" value={f.linea_base} onChange={(e) => set('linea_base')(e.target.value)} placeholder={f.modo_avance === 'kpi' ? 'Obligatoria' : 'Opcional'} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="est-meta">Meta {kpi ? `(${kpi.unidad})` : ''}</Label>
                <Input id="est-meta" inputMode="decimal" value={f.meta} onChange={(e) => set('meta')(e.target.value)} placeholder={f.modo_avance === 'kpi' ? 'Obligatoria' : 'Opcional'} />
              </div>
              {f.modo_avance === 'kpi' && (
                <p className="col-span-2 text-[11px] text-muted-foreground">Avance = (valor actual − línea base) ÷ (meta − línea base) × 100, acotado a 0–100, con el valor del periodo de seguimiento.</p>
              )}
            </div>
          )}
          <div className="space-y-1.5">
            <Label>Responsable</Label>
            <Select value={f.responsable_id || ''} onValueChange={set('responsable_id')}>
              <SelectTrigger aria-label="Responsable"><SelectValue placeholder={usuarios.loading ? 'Cargando usuarios…' : 'Elige un usuario'} /></SelectTrigger>
              <SelectContent>
                {(usuarios.data?.items || []).map((u) => <SelectItem key={u.id} value={u.id}>{u.display_name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="est-inicio">Inicio</Label>
              <Input id="est-inicio" type="date" value={f.fecha_inicio} onChange={(e) => set('fecha_inicio')(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="est-limite">Fecha límite</Label>
              <Input id="est-limite" type="date" value={f.fecha_limite} onChange={(e) => set('fecha_limite')(e.target.value)} />
            </div>
          </div>
          {estrategia && (
            <div className="space-y-1.5">
              <Label htmlFor="est-nota">Nota del cambio (opcional)</Label>
              <Input id="est-nota" value={nota} onChange={(e) => setNota(e.target.value)} maxLength={2000} />
            </div>
          )}
          {error && <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-[12px] text-red-700" role="alert">{error}</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>Cancelar</Button>
          <Button onClick={guardar} disabled={busy}>{busy ? 'Guardando…' : estrategia ? 'Guardar cambios' : 'Crear estrategia'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

// ── Avance manual y cambio de estado ───────────────────────────────────────────────────────────────────
const AccionDialog = ({ accion, onOpenChange, onSaved }) => {
  const { enviarComando } = useCommand();
  const [valor, setValor] = useState('');
  const [nota, setNota] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (accion) { setValor(accion.tipo === 'avance' ? String(Number(accion.estrategia.avance ?? 0)) : ''); setNota(''); setError(null); } }, [accion]);
  if (!accion) return null;
  const { estrategia: e, tipo, estado } = accion;
  const enviar = async () => {
    let path, body;
    if (tipo === 'avance') {
      const v = normal(valor);
      if (!AVANCE.test(v)) { setError('El avance es un porcentaje entre 0 y 100 (hasta 2 decimales).'); return; }
      path = `/inteligencia/estrategias/${e.id}/avance`;
      body = { expected_revision: e.revision, avance: v, nota: nota.trim() || null };
    } else {
      if (estado === 'cancelada' && !nota.trim()) { setError('Cancelar exige un motivo.'); return; }
      path = `/inteligencia/estrategias/${e.id}/estado`;
      body = { expected_revision: e.revision, estado, nota: nota.trim() || null };
    }
    setBusy(true);
    try {
      await enviarComando(path, body);
      toast.success(tipo === 'avance' ? `${e.codigo}: avance registrado` : `${e.codigo}: ${ESTADO[estado].label.toLowerCase()}`);
      onOpenChange(false);
      onSaved();
    } catch (err) {
      setError(describeError(err));
      if (err.code === 'REVISION_CAMBIO') onSaved();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={Boolean(accion)} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{tipo === 'avance' ? `Registrar avance · ${e.codigo}` : `${ACCIONES[e.estado]?.find((a) => a.estado === estado)?.label ?? 'Cambiar estado'} · ${e.codigo}`}</DialogTitle>
          <DialogDescription>{e.titulo}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-sm">
          {tipo === 'avance' && (
            <div className="space-y-1.5">
              <Label htmlFor="acc-avance">Avance (%)</Label>
              <Input id="acc-avance" inputMode="decimal" value={valor} onChange={(ev) => setValor(ev.target.value)} />
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="acc-nota">{estado === 'cancelada' ? 'Motivo (obligatorio)' : 'Nota (opcional)'}</Label>
            <Textarea id="acc-nota" value={nota} onChange={(ev) => setNota(ev.target.value)} rows={2} maxLength={2000} />
          </div>
          {error && <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-[12px] text-red-700" role="alert">{error}</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>Cancelar</Button>
          <Button onClick={enviar} disabled={busy}>{busy ? 'Guardando…' : 'Confirmar'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

const TIPO_EVENTO = { creada: 'Creada', editada: 'Editada', avance: 'Avance', estado: 'Cambio de estado' };
const resumenEvento = (ev, unidad) => {
  const d = ev.data || {};
  if (ev.tipo === 'avance') return `Avance ${Number(d.de)}% → ${Number(d.a)}%`;
  if (ev.tipo === 'estado') return `${ESTADO[d.de]?.label ?? d.de} → ${ESTADO[d.a]?.label ?? d.a}`;
  const partes = [];
  if (d.modo_avance) partes.push(d.modo_avance === 'kpi' ? 'avance derivado del indicador' : 'avance manual');
  if (d.linea_base != null) partes.push(`base ${valorConUnidad(d.linea_base, unidad)}`);
  if (d.meta != null) partes.push(`meta ${valorConUnidad(d.meta, unidad)}`);
  if (d.fecha_limite) partes.push(`límite ${fechaCorta(d.fecha_limite)}`);
  return partes.join(' · ');
};
const HistorialSheet = ({ estrategia, onOpenChange }) => {
  const q = useApiQuery(estrategia ? `/inteligencia/estrategias/${estrategia.id}/historial` : null, { keepPrevious: false });
  return (
    <Sheet open={Boolean(estrategia)} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-md">
        <SheetHeader className="border-b px-5 py-4 text-left">
          <SheetTitle className="text-base font-semibold">Historial · {estrategia?.codigo}</SheetTitle>
          <SheetDescription className="text-[12px]">{estrategia?.titulo}</SheetDescription>
        </SheetHeader>
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {q.loading && !q.data ? <LoadingState label="Leyendo historial…" /> : q.error ? <ErrorState description={describeError(q.error)} onRetry={q.reload} /> : (
            <ol className="space-y-3" data-historial={estrategia?.id}>
              {(q.data?.items || []).map((ev) => (
                <li key={ev.id} className="rounded-lg border bg-card p-3 text-[12px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-foreground">{TIPO_EVENTO[ev.tipo] ?? ev.tipo}</span>
                    <span className="text-[10px] text-muted-foreground">{instante(ev.at)}</span>
                  </div>
                  <p className="mt-0.5 text-muted-foreground">{resumenEvento(ev, estrategia?.kpi?.unidad)}</p>
                  {ev.nota && <p className="mt-1 text-foreground">“{ev.nota}”</p>}
                  <p className="mt-1 text-[10px] text-muted-foreground">{ev.actor}</p>
                </li>
              ))}
              {q.data?.economia_oculta && <p className="text-[10px] text-muted-foreground">Los valores del indicador económico se ocultan para tu perfil.</p>}
            </ol>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
};

// ── Metas de indicadores (configuración versionada `inteligencia.metas`) ───────────────────────────────
const MetasEditor = ({ gestionar }) => {
  const { enviarComando } = useCommand();
  const q = useApiQuery('/inteligencia/metas');
  const [edit, setEdit] = useState({});
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const cambios = useMemo(() => {
    const out = {};
    for (const it of q.data?.items || []) {
      if (!(it.kpi_id in edit)) continue;
      const v = normal(edit[it.kpi_id]);
      const actual = it.valor == null ? '' : String(Number(it.valor));
      if ((v === '' ? '' : String(Number(v))) !== actual) out[it.kpi_id] = v === '' ? null : v;
    }
    return out;
  }, [edit, q.data]);
  const guardar = async () => {
    if (!Object.keys(cambios).length) { setError('No hay cambios que guardar.'); return; }
    if (Object.values(cambios).some((v) => v !== null && !DECIMAL.test(v))) { setError('Las metas deben ser números (hasta 4 decimales).'); return; }
    if (!motivo.trim()) { setError('Indica el motivo del cambio (queda en el historial de configuración).'); return; }
    setBusy(true);
    try {
      const r = await enviarComando('/inteligencia/metas', { expected_revision: q.data.revision, metas: cambios, motivo: motivo.trim() });
      toast.success(`Metas guardadas (versión ${r.revision})`);
      setEdit({}); setMotivo(''); setError(null);
      q.reload();
    } catch (err) {
      setError(describeError(err));
      if (err.code === 'REVISION_CAMBIO') q.reload();
    } finally {
      setBusy(false);
    }
  };
  return (
    <VistaConsulta consulta={q}>
      {(data) => (
        <div className="space-y-3">
          <div className="overflow-x-auto rounded-xl border bg-card">
            <table className="w-full min-w-[640px] text-[12px]" data-tabla="metas">
              <thead className="bg-muted/40 text-[10px] uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 text-left">Indicador</th>
                  <th className="px-3 py-2 text-left">Dirección</th>
                  <th className="px-3 py-2 text-right">Valor actual</th>
                  <th className="px-3 py-2 text-right">Meta vigente</th>
                  {gestionar && <th className="px-3 py-2 text-right">Nueva meta</th>}
                </tr>
              </thead>
              <tbody className="divide-y">
                {data.items.map((it) => (
                  <tr key={it.kpi_id} data-meta={it.kpi_id}>
                    <td className="px-3 py-2">
                      <p className="font-medium text-foreground">{it.label}</p>
                      <p className="text-[10px] text-muted-foreground">{it.unidad}{it.economico ? ' · económico' : ''}{it.pendiente ? ' · indicador pendiente de módulo' : ''}</p>
                    </td>
                    <td className="px-3 py-2 text-muted-foreground">{it.bueno === 'down' ? 'Máximo (menor es mejor)' : 'Mínimo (mayor es mejor)'}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">
                      {it.restringido ? <Lock className="ml-auto h-3.5 w-3.5" /> : it.actual == null ? (it.actual_estado === 'pendiente_modulo' ? 'fase 2' : 'sin datos') : valorConUnidad(it.actual, it.unidad)}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-foreground">{it.restringido ? 'Restringido' : it.valor == null ? '—' : valorConUnidad(it.valor, it.unidad)}</td>
                    {gestionar && (
                      <td className="px-3 py-2 text-right">
                        {it.restringido ? <span className="text-[10px] text-muted-foreground">Requiere economía</span> : (
                          <Input aria-label={`Nueva meta: ${it.label}`} inputMode="decimal" className="ml-auto h-7 w-28 text-right text-xs"
                            value={it.kpi_id in edit ? edit[it.kpi_id] : (it.valor == null ? '' : String(Number(it.valor)))}
                            onChange={(e) => setEdit((x) => ({ ...x, [it.kpi_id]: e.target.value }))} placeholder="sin meta" />
                        )}
                      </td>
                    )}
                  </tr>
                ))}
                <tr className="bg-muted/20">
                  <td className="px-3 py-2"><p className="font-medium text-foreground">Entregas a tiempo</p><p className="text-[10px] text-muted-foreground">%</p></td>
                  <td className="px-3 py-2 text-muted-foreground">Mínimo (mayor es mejor)</td>
                  <td className="px-3 py-2 text-right text-muted-foreground">—</td>
                  <td className="px-3 py-2 text-right tabular-nums">{data.otd.valor == null ? '—' : `${data.otd.valor}%`}</td>
                  {gestionar && <td className="px-3 py-2 text-right text-[10px] text-muted-foreground" title={data.otd.detalle}>Se edita en Producción</td>}
                </tr>
              </tbody>
            </table>
          </div>
          <p className="text-[10px] text-muted-foreground">
            Versión {data.revision}{data.actualizado_at ? ` · ${instante(data.actualizado_at)} por ${data.actualizado_por}` : ''}{data.motivo ? ` · «${data.motivo}»` : ''}
            {' '}· valor actual con el periodo de seguimiento ({periodoTexto(data.periodo)}).
          </p>
          {gestionar && (
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-[240px] flex-1 space-y-1">
                <Label htmlFor="metas-motivo" className="text-[11px]">Motivo del cambio</Label>
                <Input id="metas-motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={500} className="h-8 text-xs" placeholder="Ej.: acuerdo de dirección del trimestre" />
              </div>
              <Button size="sm" className="h-8 gap-1.5" onClick={guardar} disabled={busy || !Object.keys(cambios).length}>
                <Save className="h-3.5 w-3.5" /> {busy ? 'Guardando…' : `Guardar metas${Object.keys(cambios).length ? ` (${Object.keys(cambios).length})` : ''}`}
              </Button>
            </div>
          )}
          {error && <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-[12px] text-red-700" role="alert">{error}</p>}
        </div>
      )}
    </VistaConsulta>
  );
};

// ── Vista ──────────────────────────────────────────────────────────────────────────────────────────────
const Estrategias = ({ gestionar }) => {
  const q = useApiQuery('/inteligencia/estrategias');
  const [dialogo, setDialogo] = useState({ open: false, estrategia: null });
  const [accion, setAccion] = useState(null);
  const [historial, setHistorial] = useState(null);
  return (
    <div className="flex flex-col gap-6 px-4 py-5 sm:px-6">
      <div className="flex items-start gap-2 rounded-lg border border-slate-200 bg-muted/40 p-3 text-[11px] leading-relaxed text-muted-foreground">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <p>
          BI <span className="font-medium text-foreground">no ejecuta decisiones automáticas</span>. Esta vista da seguimiento a iniciativas con avance medible y
          a las metas de los indicadores. La ejecución ocurre en los módulos operativos.
          {!gestionar && ' Tu perfil puede consultar; crear o actualizar requiere el permiso de gestión de Inteligencia.'}
        </p>
      </div>

      <VistaConsulta consulta={q}>
        {(data) => (
          <Section
            title="Estrategias"
            description={`Iniciativas con avance medible · valor del indicador vinculado: ${periodoTexto(data.periodo_kpi)}`}
            action={gestionar && (
              <Button size="sm" className="h-8 gap-1.5" onClick={() => setDialogo({ open: true, estrategia: null })}>
                <Plus className="h-3.5 w-3.5" /> Nueva estrategia
              </Button>
            )}
          >
            {!data.items.length ? <AvisoSinDatos>Aún no hay estrategias registradas.</AvisoSinDatos> : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {data.items.map((e) => {
                  const abierta = ['en_curso', 'pausada'].includes(e.estado);
                  return (
                    <div key={e.id} className="flex flex-col rounded-xl border bg-card p-4" data-estrategia={e.codigo}>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{e.codigo}</p>
                          <p className="mt-0.5 text-[13px] font-semibold leading-tight text-foreground">{e.titulo}</p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          {e.vencida && <span className="rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-[10px] font-medium text-red-700">Plazo vencido</span>}
                          <span className={cn('rounded-full border px-2 py-0.5 text-[10px] font-medium', ESTADO[e.estado]?.tone)} data-estado-estrategia={e.estado}>{ESTADO[e.estado]?.label}</span>
                          {gestionar && (
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button variant="ghost" size="sm" className="h-7 w-7 p-0" aria-label={`Acciones de ${e.codigo}`}><MoreHorizontal className="h-4 w-4" /></Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                {abierta && <DropdownMenuItem onClick={() => setDialogo({ open: true, estrategia: e })}><Pencil className="mr-2 h-3.5 w-3.5" /> Editar</DropdownMenuItem>}
                                {abierta && e.modo_avance === 'manual' && (
                                  <DropdownMenuItem onClick={() => setAccion({ tipo: 'avance', estrategia: e })}><Gauge className="mr-2 h-3.5 w-3.5" /> Registrar avance</DropdownMenuItem>
                                )}
                                {(ACCIONES[e.estado] || []).map((a) => (
                                  <DropdownMenuItem key={a.estado} onClick={() => setAccion({ tipo: 'estado', estado: a.estado, estrategia: e })}>{a.label}</DropdownMenuItem>
                                ))}
                                <DropdownMenuItem onClick={() => setHistorial(e)}><History className="mr-2 h-3.5 w-3.5" /> Historial</DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          )}
                        </div>
                      </div>
                      {e.descripcion && <p className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">{e.descripcion}</p>}

                      <dl className="mt-3 grid grid-cols-2 gap-3 text-[11px]">
                        <div>
                          <dt className="text-muted-foreground">Indicador vinculado</dt>
                          <dd className="mt-0.5 font-medium text-foreground">{e.kpi ? e.kpi.label : 'Sin indicador'}</dd>
                          {e.kpi && (
                            <dd className="text-[10px] text-muted-foreground">
                              {e.economia_oculta ? 'Valor restringido (económico)' : `Actual ${valorConUnidad(e.valor_actual, e.kpi.unidad)}${e.meta != null ? ` · meta ${valorConUnidad(e.meta, e.kpi.unidad)}` : ''}`}
                            </dd>
                          )}
                        </div>
                        <div>
                          <dt className="text-muted-foreground">Responsable</dt>
                          <dd className="mt-0.5 text-foreground">{e.responsable}</dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground">Plazo</dt>
                          <dd className="mt-0.5 text-foreground">{fechaCorta(e.fecha_inicio)} → {fechaCorta(e.fecha_limite)}</dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground">Última actualización</dt>
                          <dd className="mt-0.5 text-foreground">{instante(e.actualizada_at)}</dd>
                        </div>
                      </dl>

                      <div className="mt-3">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-muted-foreground">Avance {e.modo_avance === 'kpi' ? '(derivado del indicador)' : '(registrado)'}</span>
                          <span className="font-medium tabular-nums text-foreground" data-avance={e.avance ?? ''}>{e.avance == null ? (e.economia_oculta ? 'Restringido' : 'Sin dato') : `${Number(e.avance)}%`}</span>
                        </div>
                        <div className="mt-1 h-2 overflow-hidden rounded-full bg-muted">
                          <div className="h-full rounded-full bg-primary/70" style={{ width: `${Number(e.avance ?? 0)}%` }} />
                        </div>
                      </div>
                      {!gestionar && (
                        <button type="button" onClick={() => setHistorial(e)} className="mt-3 inline-flex items-center gap-1 self-start text-[11px] font-medium text-primary hover:underline">
                          <History className="h-3 w-3" /> Ver historial
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
            <EstrategiaDialog open={dialogo.open} estrategia={dialogo.estrategia} kpis={data.kpis_disponibles}
              onOpenChange={(o) => setDialogo((d) => ({ ...d, open: o }))} onSaved={q.reload} />
          </Section>
        )}
      </VistaConsulta>

      <Section title="Metas de indicadores" description="Configuración versionada del laboratorio · cada cambio guarda una versión con motivo">
        <div className="flex items-start gap-2 text-[11px] text-muted-foreground">
          <Target className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <p>Las metas se muestran en las tarjetas de los indicadores y generan las observaciones de la vista Hoy. Las metas económicas solo las ve y edita un perfil con economía.</p>
        </div>
        <MetasEditor gestionar={gestionar} />
      </Section>

      <AccionDialog accion={accion} onOpenChange={(o) => !o && setAccion(null)} onSaved={q.reload} />
      <HistorialSheet estrategia={historial} onOpenChange={(o) => !o && setHistorial(null)} />
    </div>
  );
};

export default Estrategias;
