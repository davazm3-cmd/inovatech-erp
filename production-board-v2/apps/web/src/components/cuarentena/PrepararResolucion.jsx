import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api, ApiError } from '@/lib/api';
import { rememberResolutionIntent, recalledResolutionIntent, forgetResolutionIntent } from '@/lib/operations';
import { authStatus } from './consultas';
import { PreparationError, allPages, requiresCoverage, draftIssues, contractBody, classifyPostFailure, MAX_LINES } from './resolucion';
import { fechaHora } from '@/lib/fechas';

// Incremento III-B · preparar, revisar y autorizar una resolución (contrato 2); recuperar el
// resultado de la intención propia y cerrarla explícitamente. Estados y transiciones documentados en
// docs/evidence/cuarentena-III-B/02-estados-y-contrato.md. El servidor es la autoridad.
export const CLOSE_TEXT = 'Cerrar esta intención impide que su clave se ejecute posteriormente. No resuelve el evento ni cancela la orden. Si la autorización ya terminó, se mostrará su resultado.';
export const PROCESSING = {
  pendiente: 'Evento pendiente de procesamiento.', backoff: 'Evento en reintento: el procesador lo tomará en un ciclo posterior.',
  procesado: 'Evento procesado con la versión seleccionada. Qué reservó está en «Entregas» y «Reservas del evento»: una orden sin aprobar no reserva hasta aprobarse (D1).', cuarentena: 'El evento volvió a cuarentena tras la autorización.',
  diferido: 'Tipo diferido: espera consumidor.',
};
const json = { 'Content-Type': 'application/json' };

export default function PrepararResolucion({ session, eventId, header, onAuth }) {
  const actor = session.user_id;
  const h = header.data;
  const [flow, setFlow] = useState(() => {
    const ref = recalledResolutionIntent(actor, eventId);
    return ref ? { phase: 'incierto', key: ref.operation_id, recovered: true } : { phase: 'inactivo' };
  });
  const [draft, setDraft] = useState(null);
  const [note, setNote] = useState('');
  const [closeReason, setCloseReason] = useState('');
  const busy = useRef(false);                 // exclusión síncrona de TODAS las acciones del flujo
  const headerRev = useRef(header.rev);
  headerRev.current = header.rev;
  const flowKey = useRef(flow.key ?? null);   // una respuesta solo se aplica a la intención vigente
  const apply = (key, next) => { if (flowKey.current === key) setFlow(next); };
  const definitive = (key) => forgetResolutionIntent(actor, eventId, key);

  // ── Preparación ──────────────────────────────────────────────────────────────────────────
  const prepare = useCallback(async (previous) => {
    if (busy.current) return;
    busy.current = true; setNote('');
    try {
      if (!h?.resolution_admitted) throw new PreparationError('El evento no admite preparar una resolución en el estado leído.');
      const token = h.state.state_token;
      const { items } = await allPages(`/inventario/eventos/${eventId}/trabajos`, token);
      if (items.some((w) => w.element_status !== 'objeto' || !w.work_id || w.lines_status === 'invalido'))
        throw new PreparationError('El snapshot contiene trabajos inválidos; no se puede preparar una resolución completa.');
      const kept = new Map((previous?.works ?? []).filter((w) => w.included).map((w) => [w.work_id, w]));
      const works = items.map((w) => {
        const required = requiresCoverage(w);
        const old = kept.get(w.work_id);
        return { ordinal: w.ordinal, work_id: w.work_id, category: w.category, lines_total: w.lines_total, required, included: required || Boolean(old), lines: old?.lines ?? [] };
      });
      setDraft({ eventId, orderId: h.event.order_id, token, works, reason: previous?.reason ?? '' });
      setFlow((f) => ({ ...f, phase: 'preparando' }));
    } catch (failure) {
      const status = authStatus(failure);
      if (status) onAuth(status); else setNote(failure instanceof PreparationError ? failure.message : 'No se pudo leer el evento para preparar; puedes reintentar.');
    } finally { busy.current = false; }
  }, [h, eventId, onAuth]);

  async function includeWork(ordinal, include) {
    if (busy.current || !draft) return;
    const w = draft.works.find((x) => x.ordinal === ordinal);
    if (!include) { setDraft((d) => ({ ...d, works: d.works.map((x) => (x.ordinal === ordinal && !x.required ? { ...x, included: false, lines: [] } : x)) })); return; }
    busy.current = true; setNote('');
    try {
      let lines = [];
      if (w.lines_total > 0) {
        if (w.lines_total > MAX_LINES) throw new PreparationError(`El trabajo ${ordinal} tiene ${w.lines_total} líneas; el comando admite ${MAX_LINES}.`);
        const { items, last } = await allPages(`/inventario/eventos/${eventId}/trabajos/${ordinal}/lineas`, draft.token);
        if (last.lines_status !== 'lista' || items.some((l) => l.element_status !== 'objeto' || l.invalid_fields.length || l.out_of_contract_fields.length || !l.sku_id || !l.unit || l.quantity === null))
          throw new PreparationError(`Las líneas del trabajo ${ordinal} no se pueden conservar fielmente; no se incluye.`);
        lines = items.map((l) => ({ sku_id: l.sku_id, sku_code: l.sku_code, unit: l.unit, quantity: l.quantity, existing: true }));
      }
      setDraft((d) => ({ ...d, works: d.works.map((x) => (x.ordinal === ordinal ? { ...x, included: true, lines } : x)) }));
    } catch (failure) {
      const status = authStatus(failure);
      if (status) onAuth(status); else setNote(failure instanceof PreparationError ? failure.message : 'No se pudieron leer las líneas del trabajo; puedes reintentar.');
    } finally { busy.current = false; }
  }
  const editLine = (ordinal, skuId, patch) => setDraft((d) => ({ ...d, works: d.works.map((w) => (w.ordinal === ordinal ? { ...w, lines: patch === null ? w.lines.filter((l) => l.sku_id !== skuId) : w.lines.map((l) => (l.sku_id === skuId ? { ...l, ...patch } : l)) } : w)) }));
  const addSku = (ordinal, sku) => setDraft((d) => ({ ...d, works: d.works.map((w) => (w.ordinal === ordinal && !w.lines.some((l) => l.sku_id === sku.sku_id) ? { ...w, lines: [...w.lines, { sku_id: sku.sku_id, sku_code: sku.code, unit: sku.unit, quantity: '', existing: false }] } : w)) }));

  function review() {
    if (h?.state.state_token !== draft.token) { setFlow({ phase: 'inactivo' }); setNote('El borrador se preparó con un estado anterior del evento; revísalo con el estado actual.'); return; }
    const issues = draftIssues(draft);
    if (issues.length) { setNote(issues.join(' ')); return; }
    setNote('');
    setFlow({ phase: 'revision', body: contractBody(draft) });
  }

  // ── Envío: una clave por intención; referencia persistida ANTES del POST ─────────────────
  async function authorize() {
    if (busy.current || flow.phase !== 'revision') return;
    busy.current = true;
    const body = flow.body, key = crypto.randomUUID();
    try { rememberResolutionIntent(actor, eventId, key); }
    catch { busy.current = false; setNote('No se pudo guardar la referencia de recuperación en este navegador; la autorización no se envió.'); return; }
    flowKey.current = key;
    setFlow({ phase: 'enviando', key, body });
    try {
      const receipt = await api('/inventario/resoluciones', { method: 'POST', headers: { ...json, 'X-CSRF-Token': session.csrf_token, 'Idempotency-Key': key }, body });
      definitive(key); apply(key, { phase: 'confirmada', key, receipt, rev: header.rev });
    } catch (failure) {
      const c = classifyPostFailure(failure);
      if (c.kind === 'rechazo') { definitive(key); apply(key, { phase: 'rechazada', key, rejection: c.rejection, body }); }
      else if (c.kind === 'cerrada_por_clave') { definitive(key); apply(key, { phase: 'cerrada', key, closure: null }); }
      else if (c.kind === 'invalida') { definitive(key); flowKey.current = null; setFlow({ phase: 'preparando' }); setNote('El servidor rechazó el formato de la solicitud; revisa el borrador.'); }
      else { apply(key, { phase: 'incierto', key, body }); if (c.kind === 'acceso') onAuth(c.status); }
    } finally { busy.current = false; }
  }

  // ── Recuperación de la intención propia ─────────────────────────────────────────────────
  const consult = useCallback(async () => {
    const key = flowKey.current;
    if (busy.current || !key) return;
    busy.current = true;
    setFlow((f) => ({ ...f, phase: 'consultando' }));
    try {
      const r = await api(`/inventario/resoluciones/operaciones/${key}`);
      if (r.status === 'confirmed') { definitive(key); apply(key, { phase: 'confirmada', key, receipt: r.receipt, recovered: true, rev: headerRev.current }); }
      else if (r.status === 'rejected') { definitive(key); apply(key, { phase: 'rechazada', key, rejection: r.rejection, recovered: true }); }
      else if (r.status === 'closed') { definitive(key); apply(key, { phase: 'cerrada', key, closure: r }); }
      else if (flowKey.current === key) setFlow((f) => ({ ...f, phase: 'incierto', unknown: true }));
    } catch (failure) {
      const status = authStatus(failure);
      apply(key, { phase: 'fallo_consulta', key, error: status ? 'Sin acceso para consultar el resultado; la referencia se conserva.' : 'No se pudo consultar el resultado; la referencia se conserva y puedes reintentar.' });
      if (status) onAuth(status);
    } finally { busy.current = false; }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actor, eventId, onAuth]);
  useEffect(() => { if (flow.recovered && flow.phase === 'incierto') consult(); }, []);   // eslint-disable-line react-hooks/exhaustive-deps

  // ── Cierre explícito (misma clave, evento y motivo al reintentar) ───────────────────────
  async function closeIntent(reason) {
    const key = flowKey.current;
    if (busy.current || !key || !reason.trim()) return;
    busy.current = true;
    setFlow((f) => ({ ...f, phase: 'cerrando', closeReason: reason }));
    try {
      const r = await api(`/inventario/resoluciones/operaciones/${key}/cerrar`, { method: 'POST', headers: { ...json, 'X-CSRF-Token': session.csrf_token }, body: JSON.stringify({ contract_version: '1', event_id: eventId, reason }) });
      if (r.status === 'confirmed') { definitive(key); apply(key, { phase: 'confirmada', key, receipt: r.receipt, recovered: true, rev: headerRev.current }); }
      else if (r.status === 'rejected') { definitive(key); apply(key, { phase: 'rechazada', key, rejection: r.rejection, recovered: true }); }
      else if (r.status === 'closed') { definitive(key); apply(key, { phase: 'cerrada', key, closure: r }); }
      else apply(key, { phase: 'cierre_incierto', key, closeReason: reason });
    } catch (failure) {
      const status = authStatus(failure);
      if (failure instanceof ApiError && [404, 409].includes(failure.status)) apply(key, { phase: 'fallo_consulta', key, error: `El servidor no aceptó el cierre (${failure.code}); consulta el resultado.` });
      else apply(key, { phase: 'cierre_incierto', key, closeReason: reason });
      if (status) onAuth(status);
    } finally { busy.current = false; }
  }

  function newIntent() {
    if (busy.current) return;
    flowKey.current = null;
    const keep = flow.phase === 'rechazada' && flow.rejection?.code === 'ESTADO_CAMBIADO' ? draft : null;
    setFlow({ phase: 'inactivo' }); setDraft(keep); setCloseReason(''); setNote(keep ? 'Borrador conservado: actualiza el evento y vuelve a revisarlo con el estado actual.' : '');
  }

  // ── Presentación ────────────────────────────────────────────────────────────────────────
  const busyPhase = ['enviando', 'consultando', 'cerrando'].includes(flow.phase);
  const pending = ['incierto', 'fallo_consulta', 'cierre_incierto', 'confirmar_cierre'].includes(flow.phase);
  return <section aria-label="Resolución de demanda" className="space-y-3 rounded-md border p-3">
    <h3 className="font-semibold">Resolución de demanda</h3>
    <p data-flow-phase={flow.phase} className="text-xs text-muted-foreground">Estado de la intención: {flow.phase}{flow.key ? ` · clave ${flow.key}` : ''}</p>
    {note && <p role="alert" className="rounded-md border border-amber-400 bg-amber-50 p-2 text-sm">{note}</p>}

    {flow.phase === 'inactivo' && !draft && (h?.resolution_admitted
      ? <Button onClick={() => prepare(null)}>Preparar resolución</Button>
      : <p className="text-sm">{h ? explainNotAdmitted(h) : 'Consultando el evento…'}</p>)}
    {flow.phase === 'inactivo' && draft && <div className="space-y-2">
      <p className="text-sm">Hay un borrador preparado con un estado anterior del evento. Actualiza el evento y revísalo con el estado actual; no se reenvía automáticamente.</p>
      <Button variant="outline" disabled={!h?.resolution_admitted} onClick={() => prepare(draft)}>Revisar borrador con el estado actual</Button>
    </div>}

    {flow.phase === 'preparando' && draft && <Borrador draft={draft} setDraft={setDraft} includeWork={includeWork} editLine={editLine} addSku={addSku} onAuth={onAuth} onReview={review} onCancel={() => { setDraft(null); setFlow({ phase: 'inactivo' }); }} />}

    {['revision', 'enviando'].includes(flow.phase) && <Resumen body={flow.body} draft={draft}>
      <div className="flex flex-wrap gap-2">
        <Button disabled={flow.phase === 'enviando'} aria-busy={flow.phase === 'enviando'} onClick={authorize}>{flow.phase === 'enviando' ? 'Enviando autorización…' : 'Autorizar resolución'}</Button>
        {flow.phase === 'revision' && <Button variant="outline" onClick={() => setFlow({ phase: 'preparando' })}>Volver a editar</Button>}
      </div>
    </Resumen>}

    {pending && <div role="status" className="space-y-2 rounded-md border border-amber-400 p-2">
      <p>{flow.unknown ? 'El servidor aún no tiene un resultado para esta intención (resultado todavía no determinado).' : flow.phase === 'cierre_incierto' ? 'Resultado del cierre no confirmado. Consulta el resultado o reintenta el mismo cierre.' : flow.error ?? 'Resultado de la autorización desconocido: no se muestra éxito ni rechazo supuesto.'}</p>
      {flow.recovered && !flow.body && <p className="text-sm">Intención recuperada de este navegador sin su contenido: no se reconstruye ni se reenvía.</p>}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={consult}>Consultar resultado</Button>
        {flow.phase === 'cierre_incierto' && <Button variant="outline" onClick={() => closeIntent(flow.closeReason)}>Reintentar el mismo cierre</Button>}
        {flow.phase !== 'confirmar_cierre' && flow.phase !== 'cierre_incierto' && <Button variant="outline" onClick={() => setFlow((f) => ({ ...f, phase: 'confirmar_cierre' }))}>Cerrar intención…</Button>}
      </div>
      {flow.phase === 'confirmar_cierre' && <div className="space-y-2 rounded-md border p-2">
        <p>{CLOSE_TEXT}</p>
        <label className="block text-sm">Motivo del cierre<Input aria-label="Motivo del cierre" maxLength={500} value={closeReason} onChange={(e) => setCloseReason(e.target.value)} /></label>
        <div className="flex gap-2"><Button disabled={!closeReason.trim()} onClick={() => closeIntent(closeReason.trim())}>Confirmar cierre de la intención</Button>
          <Button variant="outline" onClick={() => setFlow((f) => ({ ...f, phase: 'incierto' }))}>Volver</Button></div>
      </div>}
    </div>}
    {busyPhase && flow.phase !== 'enviando' && <p role="status">{flow.phase === 'consultando' ? 'Consultando el resultado…' : 'Solicitando el cierre…'}</p>}

    {flow.phase === 'confirmada' && <div className="space-y-2 rounded-md border border-green-400 p-2" data-outcome="confirmada">
      <p role="status">Resolución autorizada (versión {flow.receipt.resolution_version}); consulta el estado de procesamiento.</p>
      {header.error && <p role="alert" className="text-sm">La información del evento no pudo actualizarse; la autorización sigue confirmada.</p>}
      {h && header.rev > flow.rev
        ? <p className="text-sm" data-processing={h.state.state}>Procesamiento (lectura posterior a la autorización): {PROCESSING[h.state.state] ?? h.state.state}{h.state.selected_resolution_version !== flow.receipt.resolution_version && h.state.state !== 'procesado' ? ' La versión seleccionada leída difiere; actualiza.' : ''}</p>
        : !header.error && <p className="text-sm">Actualiza el estado del evento para consultar el procesamiento.</p>}
      <div className="flex flex-wrap gap-2"><Button variant="outline" onClick={header.load}>Actualizar estado del evento</Button><Button variant="outline" onClick={newIntent}>Preparar otra intención</Button></div>
    </div>}
    {flow.phase === 'rechazada' && (() => {
      // D2: la presentación depende de la asociación que devuelve el servidor, nunca de una suposición.
      const r = flow.rejection ?? {};
      const foreign = r.event_association === 'registrada' && r.requested_event_id !== eventId;
      return <div role="alert" className="space-y-2 rounded-md border border-red-300 p-2" data-outcome="rechazada" data-rejection-code={r.code} data-association={foreign ? 'otro_evento' : r.event_association ?? 'desconocida'}>
        <p>Resultado definitivo de la clave {flow.key}: rechazada ({r.code}). {r.message}</p>
        {r.event_association === 'registrada' && !foreign && <p className="text-sm">Rechazo asociado al evento solicitado {r.requested_event_id}.</p>}
        {r.event_association === 'no_verificable' && <p className="text-sm">Rechazo histórico: su asociación con un evento no pudo verificarse; no se atribuye a este evento.</p>}
        {r.event_association !== 'registrada' && r.event_association !== 'no_verificable' && <p className="text-sm">El servidor no indicó la asociación de este rechazo; no se atribuye a este evento.</p>}
        {foreign && <p className="text-sm font-medium">El resultado de esta clave corresponde a otro evento ({r.requested_event_id}); no pertenece al evento abierto y no se aplica aquí.</p>}
        {!foreign && r.code === 'ESTADO_CAMBIADO' && <p className="text-sm">El borrador se conserva para revisarlo; actualiza el evento antes de preparar una intención nueva.</p>}
        {!foreign && r.code === 'EVENTO_PUBLICADO' && <p className="text-sm">El evento ya fue procesado; consulta su estado. No se intentará otra autorización.</p>}
        <div className="flex flex-wrap gap-2"><Button variant="outline" onClick={header.load}>Actualizar estado del evento</Button>
          <Button variant="outline" onClick={newIntent}>{foreign ? 'Entendido: preparar una intención nueva para este evento' : 'Preparar otra intención'}</Button></div>
      </div>;
    })()}
    {flow.phase === 'cerrada' && <div role="status" className="space-y-2 rounded-md border p-2" data-outcome="cerrada">
      <p>Intención cerrada: la clave {flow.key} no puede ejecutarse posteriormente. El evento no queda resuelto.{flow.closure ? ` Cerrada el ${fechaHora(flow.closure.closed_at)}.` : ''}</p>
      <Button variant="outline" onClick={newIntent}>Preparar otra intención</Button>
    </div>}
  </section>;
}

function explainNotAdmitted(h) {
  if (h.state.state !== 'cuarentena') return 'Solo se prepara una resolución para eventos en cuarentena.';
  if (h.snapshot.status !== 'valido') return 'El snapshot del evento no es utilizable para preparar una resolución; el detalle sigue consultable.';
  return 'El error del evento no admite una resolución de demanda.';
}

function Borrador({ draft, setDraft, includeWork, editLine, addSku, onAuth, onReview, onCancel }) {
  const included = draft.works.filter((w) => w.included);
  const [target, setTarget] = useState(included[0]?.ordinal ?? null);
  useEffect(() => { if (!included.some((w) => w.ordinal === target)) setTarget(included[0]?.ordinal ?? null); }, [included, target]);
  return <div className="space-y-3" aria-label="Borrador de resolución" role="group">
    <p className="text-sm">Evento {draft.eventId} · orden {draft.orderId}. {draft.works.length} trabajos leídos (todas las páginas). Cada trabajo incluido sustituye TODAS sus líneas.</p>
    <table className="w-full text-sm"><thead><tr><th className="text-left">Trabajo</th><th className="text-left">Categoría</th><th className="text-left">Líneas actuales</th><th className="text-left">Incluir</th></tr></thead>
      <tbody>{draft.works.map((w) => <tr key={w.ordinal} data-draft-work={w.work_id} className="border-t">
        <td>{w.ordinal} · {w.work_id}</td><td>{w.category}</td><td>{w.lines_total}</td>
        <td><label><input type="checkbox" aria-label={`Incluir trabajo ${w.ordinal}`} checked={w.included} disabled={w.required} onChange={(e) => includeWork(w.ordinal, e.target.checked)} />{w.required ? ' Requiere cobertura' : ''}</label></td>
      </tr>)}</tbody></table>
    {included.map((w) => <div key={w.ordinal} role="group" aria-label={`Líneas del borrador del trabajo ${w.ordinal}`} className="space-y-1 rounded-md border p-2">
      <p className="text-sm font-medium">Trabajo {w.ordinal}: {w.lines.length} líneas</p>
      {w.lines.map((l) => <div key={l.sku_id} data-draft-line={l.sku_id} className="flex flex-wrap items-center gap-2 text-sm">
        <span>{l.sku_code ?? l.sku_id}</span>
        <Input className="w-40" aria-label={`Cantidad de ${l.sku_code ?? l.sku_id} en trabajo ${w.ordinal}`} value={l.quantity} onChange={(e) => editLine(w.ordinal, l.sku_id, { quantity: e.target.value.trim() })} />
        <span>{l.unit}</span>{l.existing && <span className="text-xs">(línea del snapshot)</span>}
        <Button variant="outline" size="sm" onClick={() => editLine(w.ordinal, l.sku_id, null)}>{`Quitar ${l.sku_code ?? l.sku_id} del trabajo ${w.ordinal}`}</Button>
      </div>)}
    </div>)}
    {included.length > 0 && <BuscarSku target={target} setTarget={setTarget} included={included} addSku={addSku} onAuth={onAuth} />}
    <label className="block text-sm">Motivo de la resolución<textarea aria-label="Motivo de la resolución" maxLength={500} className="mt-1 w-full rounded-md border p-2" value={draft.reason} onChange={(e) => setDraft((d) => ({ ...d, reason: e.target.value }))} /></label>
    <div className="flex gap-2"><Button onClick={onReview}>Revisar resolución</Button><Button variant="outline" onClick={onCancel}>Descartar borrador</Button></div>
  </div>;
}

// Búsqueda de SKU (O6, inventario.resolver): paginada, con exclusión síncrona por página.
function BuscarSku({ target, setTarget, included, addSku, onAuth }) {
  const [q, setQ] = useState('');
  const [result, setResult] = useState({ query: null, items: [], next: null, error: '' });
  const busy = useRef(false), gen = useRef(0);
  async function load(query, cursor) {
    if (busy.current) return;
    busy.current = true;
    const g = cursor ? gen.current : (gen.current += 1);
    try {
      const page = await api(`/inventario/resoluciones/skus?q=${encodeURIComponent(query)}&limit=20${cursor ? `&cursor=${cursor}` : ''}`);
      if (g !== gen.current) return;
      setResult((old) => (cursor ? (old.query === query && old.next === cursor ? { ...old, items: [...old.items, ...page.items], next: page.next_cursor, error: '' } : old) : { query, items: page.items, next: page.next_cursor, error: '' }));
    } catch (failure) {
      const status = authStatus(failure);
      if (status) onAuth(status); else if (g === gen.current) setResult((old) => ({ ...old, error: 'No se pudo buscar SKU; puedes reintentar.' }));
    } finally { busy.current = false; }
  }
  const workLines = new Map(included.map((w) => [w.ordinal, new Set(w.lines.map((l) => l.sku_id))]));
  return <div role="group" aria-label="Búsqueda de SKU" className="space-y-2 rounded-md border p-2">
    <div className="flex flex-wrap items-end gap-2">
      <label className="text-sm">Buscar SKU<Input aria-label="Buscar SKU" value={q} onChange={(e) => setQ(e.target.value)} /></label>
      <Button variant="outline" onClick={() => load(q, null)}>Buscar</Button>
      <label className="text-sm">Trabajo destino<select aria-label="Trabajo destino" className="ml-2 rounded-md border p-1" value={target ?? ''} onChange={(e) => setTarget(Number(e.target.value))}>
        {included.map((w) => <option key={w.ordinal} value={w.ordinal}>Trabajo {w.ordinal}</option>)}</select></label>
    </div>
    {result.error && <p role="alert" className="text-sm">{result.error}</p>}
    <ul className="space-y-1">{result.items.map((s) => {
      const usable = s.code !== null && s.unit !== null;
      const dup = workLines.get(target)?.has(s.sku_id);
      return <li key={s.sku_id} data-sku-id={s.sku_id} className="flex flex-wrap items-center gap-2 text-sm">
        <span>{s.code ?? 'Fuera de contrato'} · {s.name ?? ''} · {s.unit ?? 'Fuera de contrato'}</span>
        <Button variant="outline" size="sm" disabled={!usable || dup || target === null} onClick={() => addSku(target, s)}>{`Añadir ${s.code ?? s.sku_id}`}</Button>
        {dup && <span className="text-xs">ya está en el trabajo</span>}
      </li>;
    })}</ul>
    {result.next && <Button variant="outline" data-paginator="skus" onClick={() => load(result.query, result.next)}>Cargar más SKU</Button>}
  </div>;
}

function Resumen({ body, draft, children }) {
  const parsed = JSON.parse(body);
  const code = new Map((draft?.works ?? []).flatMap((w) => w.lines.map((l) => [`${w.work_id}|${l.sku_id}`, l.sku_code])));
  return <div role="group" aria-label="Resumen de la resolución" className="space-y-2 rounded-md border p-2">
    <p className="text-sm">Evento {parsed.event_id}{draft ? ` · orden ${draft.orderId}` : ''}. Estado leído al preparar: token {parsed.expected_state_token.slice(0, 15)}…</p>
    <ul className="text-sm">{parsed.authorized_demand.map((w) => <li key={w.work_id} data-summary-work={w.work_id}>Trabajo {w.work_id}: {w.lines.length ? w.lines.map((l) => `${code.get(`${w.work_id}|${l.sku_id}`) ?? l.sku_id} ${l.quantity} ${l.unit}`).join('; ') : 'sin líneas'}</li>)}</ul>
    <p className="text-sm">Motivo: {parsed.reason}</p>
    <p className="text-sm">Autorizar crea una versión de resolución y reanuda el evento; el procesamiento ocurre después y se consulta aparte.</p>
    {children}
  </div>;
}
