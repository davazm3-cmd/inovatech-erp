import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Lock, Plus, StickyNote, Loader2, CalendarClock, AtSign, Pencil } from 'lucide-react';
import { Button } from '@/components/ui/button';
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
import { cn } from '@/lib/utils';
import { useApiQuery, useCommand } from '@/lib/useApi';
import { useConfirmar } from '@/components/ui/confirmar';
import { describeError } from '@/lib/api';
import { useSession } from '@/lib/session';
import { TONE_BADGE, fmtFecha, fmtFechaHora } from '@/lib/calidad';
import { LoadingState, ErrorState, EmptyState } from '../StateViews';
import { longitudTexto } from '../../../../../../shared/captura-textos.mjs';
import { hoyLaboratorio } from '@/lib/fechas';

const CATEGORIAS = { operativa: 'Operativa', calidad: 'Calidad', logistica: 'Logística', inventarios: 'Inventarios', coordinacion: 'Coordinación' };
const TIPOS = { aviso: 'Aviso', tarea: 'Tarea', recordatorio: 'Recordatorio', incidencia: 'Incidencia' };
const PRIORIDADES = { baja: { label: 'Baja', tone: 'slate' }, normal: { label: 'Normal', tone: 'blue' }, alta: { label: 'Alta', tone: 'orange' }, critica: { label: 'Crítica', tone: 'red' } };
const ESTADOS = { abierta: { label: 'Abierta', tone: 'blue' }, resuelta: { label: 'Resuelta', tone: 'emerald' }, cancelada: { label: 'Cancelada', tone: 'slate' }, archivada: { label: 'Archivada', tone: 'slate' } };
const tone = (t) => TONE_BADGE[t] || TONE_BADGE.slate;
const VACIA = { body: '', category: 'operativa', type: 'aviso', priority: 'normal', responsible_user_id: 'none', due_date: '', mentions: [] };

// Formulario de nota (crear o editar). Las notas internas nunca se exponen al dentista.
const NotaForm = ({ inicial, usuarios, onCancel, onSave, busy }) => {
  const [f, setF] = useState(inicial);
  const set = (k, v) => setF((p) => ({ ...p, [k]: v }));
  const toggleMencion = (id) => set('mentions', f.mentions.includes(id) ? f.mentions.filter((x) => x !== id) : [...f.mentions, id].slice(0, 20));
  return (
    <div data-help-id="captura.notas-internas" className="rounded-lg border bg-card p-3">
      <Textarea data-capture-id="captura.notas-internas.campo-cuerpo" value={f.body} aria-invalid={longitudTexto(f.body)>4000} onChange={(e) => set('body', e.target.value)} className="min-h-[80px] text-sm" placeholder="Escribe la nota interna…" />
      <small data-capture-id="captura.notas-internas.error-contador-cuerpo" data-capture-kind="error" className={longitudTexto(f.body)>4000?'text-red-700':'text-muted-foreground'}>{longitudTexto(f.body)} / 4,000 caracteres{longitudTexto(f.body)>4000?' · Acorte la nota para guardar.':''}</small>
      <div className="mt-2 grid gap-2 sm:grid-cols-3">
        <Select value={f.category} onValueChange={(v) => set('category', v)}>
          <SelectTrigger data-capture-id="captura.notas-internas.campo-categoria" className="h-8 text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>{Object.entries(CATEGORIAS).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
        </Select>
        <Select value={f.type} onValueChange={(v) => set('type', v)}>
          <SelectTrigger data-capture-id="captura.notas-internas.campo-tipo" className="h-8 text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>{Object.entries(TIPOS).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
        </Select>
        <Select value={f.priority} onValueChange={(v) => set('priority', v)}>
          <SelectTrigger data-capture-id="captura.notas-internas.campo-prioridad" className="h-8 text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>{Object.entries(PRIORIDADES).map(([k, v]) => <SelectItem key={k} value={k}>{v.label}</SelectItem>)}</SelectContent>
        </Select>
        <div className="grid gap-1 sm:col-span-2">
          <Label className="text-[11px]">Responsable</Label>
          <Select value={f.responsible_user_id} onValueChange={(v) => set('responsible_user_id', v)}>
            <SelectTrigger data-capture-id="captura.notas-internas.campo-responsable" className="h-8 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent className="max-h-72">
              <SelectItem value="none">Sin responsable</SelectItem>
              {usuarios.map((u) => <SelectItem key={u.id} value={u.id}>{u.display_name}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-1">
          <Label className="text-[11px]">Vence</Label>
          <Input data-capture-id="captura.notas-internas.campo-vencimiento" type="date" value={f.due_date} onChange={(e) => set('due_date', e.target.value)} className="h-8 text-xs" />
        </div>
      </div>
      <div className="mt-2">
        <p className="flex items-center gap-1 text-[11px] text-muted-foreground"><AtSign className="h-3 w-3" /> Mencionar (solo personal del laboratorio)</p>
        <div className="mt-1 flex flex-wrap gap-1">
          {usuarios.map((u) => (
            <button key={u.id} type="button" onClick={() => toggleMencion(u.id)}
              className={cn('rounded-full border px-2 py-0.5 text-[10px]', f.mentions.includes(u.id) ? 'border-primary bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-muted')}>
              {u.display_name}
            </button>
          ))}
        </div>
      </div>
      <div className="mt-3 flex justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={onCancel} disabled={busy}>Cancelar</Button>
        <Button size="sm" disabled={busy || !f.body.trim() || longitudTexto(f.body)>4000} className="gap-1.5" onClick={() => onSave({
          body: f.body.trim(), category: f.category, type: f.type, priority: f.priority,
          responsible_user_id: f.responsible_user_id === 'none' ? null : f.responsible_user_id, due_date: f.due_date || null, mentions: f.mentions,
        })}>
          {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Guardar nota
        </Button>
      </div>
    </div>
  );
};

const NotasInternas = ({ ordenId, onChanged, cerrada = false }) => {
  const { enviarComando } = useCommand();
  // H-116: cancelar o archivar una nota pide confirmación (no se deshace).
  const { pedir, confirmacion } = useConfirmar();
  const { can } = useSession();
  const puedeEscribir = !cerrada && can('ordenes.gestionar', 'produccion.operar', 'calidad.inspeccionar');
  const notas = useApiQuery(`/tablero/ordenes/${ordenId}/notas`);
  const usuarios = useApiQuery(puedeEscribir ? '/usuarios-activos' : null);
  const [filtro, setFiltro] = useState('abierta');
  const [nueva, setNueva] = useState(false);
  const [editando, setEditando] = useState(null);
  const [busy, setBusy] = useState(false);
  const lista = useMemo(() => (notas.data?.items || []).filter((n) => filtro === 'todas' || n.status === filtro), [notas.data, filtro]);
  const nombres = Object.fromEntries((usuarios.data?.items || []).map((u) => [u.id, u.display_name]));
  const hoy = hoyLaboratorio();
  const ejecutar = async (fn, ok) => {
    setBusy(true);
    try {
      await fn();
      toast.success(ok);
      notas.reload();
      onChanged?.();
      return true;
    } catch (e) {
      toast.error(describeError(e));
      if (e.code === 'REVISION_CAMBIO') notas.reload();
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (notas.loading && !notas.data) return <div data-capture-id="captura.notas-internas.estado-carga" data-help-id="captura.notas-internas" role="status"><LoadingState label="Cargando notas…" /></div>;
  if (notas.error) return <div data-capture-id="captura.notas-internas.error-carga" data-help-id="captura.notas-internas" role="alert"><ErrorState description={describeError(notas.error)} onRetry={notas.reload} /></div>;

  return (
    <div data-capture-id="captura.notas-internas.pantalla-01" data-help-id="captura.notas-internas" className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[11px] text-violet-700">
          <Lock className="h-3.5 w-3.5" /> Notas privadas del laboratorio · nunca visibles para el dentista
        </div>
        <div className="flex items-center gap-2">
          <Select value={filtro} onValueChange={setFiltro}>
            <SelectTrigger data-capture-id="captura.notas-internas.campo-filtro" className="h-8 w-[140px] text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="todas">Todas</SelectItem>
              {Object.entries(ESTADOS).map(([k, v]) => <SelectItem key={k} value={k}>{v.label}</SelectItem>)}
            </SelectContent>
          </Select>
          {puedeEscribir && !nueva && <Button size="sm" className="h-8 gap-1.5" onClick={() => setNueva(true)}><Plus className="h-3.5 w-3.5" /> Nueva nota</Button>}
        </div>
      </div>

      {nueva && (
        <div data-capture-instance="nueva" className="mt-3">
          <NotaForm inicial={VACIA} usuarios={usuarios.data?.items || []} busy={busy} onCancel={() => setNueva(false)}
            onSave={async (body) => { if (await ejecutar(() => enviarComando(`/tablero/ordenes/${ordenId}/notas`, body), 'Nota registrada')) setNueva(false); }} />
        </div>
      )}

      {lista.length === 0 ? (
        <EmptyState icon={StickyNote} title="Sin notas en este filtro" description="Registra avisos, tareas o incidencias internas sobre la orden." />
      ) : (
        <ul className="mt-3 space-y-2">
          {lista.map((n) => (
            <li data-capture-instance={n.id} key={n.id} className="rounded-lg border bg-card p-3">
              {editando === n.id ? (
                <NotaForm usuarios={usuarios.data?.items || []} busy={busy} onCancel={() => setEditando(null)}
                  inicial={{ body: n.body, category: n.category, type: n.type, priority: n.priority, responsible_user_id: n.responsible_user_id || 'none', due_date: n.due_date || '', mentions: n.mentions || [] }}
                  onSave={async (body) => { if (await ejecutar(() => enviarComando(`/tablero/ordenes/${ordenId}/notas/${n.id}`, { ...body, expected_revision: n.revision }), 'Nota actualizada')) setEditando(null); }} />
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span data-capture-id="captura.notas-internas.estado-nota" data-capture-kind="estado" className={cn('rounded-full border px-2 py-0.5 text-[10px] font-medium', tone(ESTADOS[n.status]?.tone))}>{ESTADOS[n.status]?.label}</span>
                    <span className={cn('rounded-full border px-2 py-0.5 text-[10px] font-medium', tone(PRIORIDADES[n.priority]?.tone))}>{PRIORIDADES[n.priority]?.label}</span>
                    <span className="text-[10px] text-muted-foreground">{TIPOS[n.type]} · {CATEGORIAS[n.category]}</span>
                    {n.due_date && <span className={cn('inline-flex items-center gap-1 text-[10px]', n.status === 'abierta' && n.due_date < hoy ? 'font-semibold text-orange-700' : 'text-muted-foreground')}><CalendarClock className="h-3 w-3" /> {fmtFecha(n.due_date)}</span>}
                    {puedeEscribir && n.status !== 'archivada' && (
                      <div className="ml-auto flex items-center gap-1">
                        {n.status === 'abierta' && <Button variant="ghost" size="sm" className="h-6 px-2 text-[11px]" onClick={() => setEditando(n.id)}><Pencil className="h-3 w-3" /></Button>}
                        {n.status === 'abierta' && <Button variant="ghost" size="sm" className="h-6 px-2 text-[11px]" disabled={busy} onClick={() => ejecutar(() => enviarComando(`/tablero/ordenes/${ordenId}/notas/${n.id}/estado`, { expected_revision: n.revision, status: 'resuelta' }), 'Nota resuelta')}>Resolver</Button>}
                        {n.status === 'abierta' && <Button variant="ghost" size="sm" className="h-6 px-2 text-[11px]" disabled={busy} onClick={() => pedir({
                          titulo: '¿Cancelar esta nota?', confirmar: 'Cancelar nota', destructiva: true,
                          descripcion: 'La nota queda «Cancelada»: ya no se puede editar ni resolver, solo archivar. Sigue visible en la orden.',
                          accion: () => ejecutar(() => enviarComando(`/tablero/ordenes/${ordenId}/notas/${n.id}/estado`, { expected_revision: n.revision, status: 'cancelada' }), 'Nota cancelada'),
                        })}>Cancelar</Button>}
                        {n.status !== 'abierta' && <Button variant="ghost" size="sm" className="h-6 px-2 text-[11px]" disabled={busy} onClick={() => pedir({
                          titulo: '¿Archivar esta nota?', confirmar: 'Archivar nota',
                          descripcion: 'La nota queda «Archivada» y ya no admite cambios de estado.',
                          accion: () => ejecutar(() => enviarComando(`/tablero/ordenes/${ordenId}/notas/${n.id}/estado`, { expected_revision: n.revision, status: 'archivada' }), 'Nota archivada'),
                        })}>Archivar</Button>}
                      </div>
                    )}
                  </div>
                  <p className="mt-1.5 whitespace-pre-wrap text-[13px] text-foreground">{n.body}</p>
                  <p className="mt-1.5 text-[10px] text-muted-foreground">
                    {n.created_by} · {fmtFechaHora(n.created_at)}{n.updated_at !== n.created_at ? ` · editada por ${n.updated_by}` : ''}
                    {n.responsible && ` · Responsable: ${n.responsible}`}
                    {n.mentions?.length > 0 && ` · Menciona: ${n.mentions.map((m) => nombres[m] || 'usuario').join(', ')}`}
                  </p>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {confirmacion}
    </div>
  );
};

export default NotasInternas;
