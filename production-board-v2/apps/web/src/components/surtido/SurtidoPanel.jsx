import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api, csrfVigente } from '@/lib/api';
import { mensajeVisible } from '@/lib/mensajesError';
import { urlInicioSesion } from '@/lib/session';
import { exceeds, isQuantity, sumText } from '@/lib/decimal4';
import { forgetIntent, recalledIntent, rememberIntent } from '@/lib/operations';

// D18: «no caduca» llega como 'infinity'; sin dato, como null.
const caducidad = (x) => (x === 'infinity' ? 'No caduca' : x || 'Sin fecha');

// Flujo de surtido del almacenista dentro de la orden: reservas → lotes → cantidades → resumen →
// confirmación → comprobante. La pantalla orienta; el servidor decide. No calcula E, C ni L: los
// muestra tal como los devuelve la consulta. Las cantidades son texto y los totales usan
// aritmética decimal exacta. Ocultar o deshabilitar un control no autoriza ni prohíbe nada.
//
// Fases de una intención, que nunca se confunden entre sí:
//  A. 'uncertain'  envío sin resultado definitivo. Se conserva la misma clave y, mientras exista
//                  en memoria, el mismo cuerpo exacto. No se libera por tiempo ni por `unknown`:
//                  solo un resultado definitivo (confirmado o rechazado) cierra la recuperación.
//  B. 'confirmed'  surtido confirmado por el POST o por la recuperación. Es definitivo.
//  C. comprobante  disponible o temporalmente no disponible. Un fallo al leerlo no es un rechazo
//                  del comando, no borra la referencia y nunca provoca un reenvío.
const SCOPE = 'surtido';
const PERMISSION = 'inventario.surtir';
const TERMINAL = [400, 403, 404, 409, 422];
const REASONS = {
  LOTE_NO_ELEGIBLE: 'Un lote seleccionado no es elegible: está vencido, no tiene fecha de vencimiento o tiene una retención activa.',
  CANTIDAD_EXCEDE_PENDIENTE: 'La cantidad supera el pendiente actual de la reserva.',
  COBERTURA_INSUFICIENTE: 'La existencia utilizable no cubre este surtido sin afectar reservas protegidas.',
  EXISTENCIA_INSUFICIENTE: 'La existencia física del lote ya no alcanza para la cantidad capturada.',
  RESERVA_NO_SURTIBLE: 'La reserva ya está surtida o cancelada y no admite más entregas.',
  SURTIDO_INCONSISTENTE: 'La solicitud no corresponde a las reservas, lotes o almacén de esta orden.',
  ORIGEN_INCONSISTENTE: 'La reserva no coincide con el origen registrado de la orden.',
  NO_AUTORIZADO: 'El servidor no autoriza esta operación para tu sesión.',
  OPERACION_REUTILIZADA: 'La clave de operación ya se usó con otro contenido.',
  DATOS_INVALIDOS: 'El servidor no aceptó el formato de la solicitud.',
};
const STATES = { reservada: 'Reservada', faltante: 'Faltante', surtida: 'Surtida', cancelada: 'Cancelada' };
const closed = (status) => status === 'surtida' || status === 'cancelada';
const keyOf = (reservation) => `${reservation.warehouse_id}|${reservation.sku_id}`;
const cellOf = (reservationId, lotId) => `${reservationId}|${lotId}`;
const when = (value) => (value ? new Date(value).toLocaleString('es-MX', { timeZone: 'America/Mexico_City' }) : '');

function explain(failure) {
  if (failure?.status === 401) return { kind: 'sesion', text: 'Sesión vencida o ausente. Inicia sesión de nuevo; lo capturado se conserva en esta pantalla.' };
  if (failure?.status === undefined) return { kind: 'conexion', text: 'No se pudo contactar al servidor. Revisa la conexión e intenta de nuevo.' };
  const known = REASONS[failure.code];
  return {
    kind: failure.status === 403 ? 'permiso' : 'rechazo', code: failure.code || null,
    // AUD-123: el código queda en data-code (soporte y pruebas), no en el texto visible.
    text: known || failure.message || 'El servidor rechazó la operación.',
    detail: known ? failure.message : null,
  };
}

export default function SurtidoPanel({ orderId, session }) {
  const capable = Boolean(session?.capabilities?.includes(PERMISSION));
  const base = `/inventario/ordenes/${encodeURIComponent(orderId)}`;
  const [data, setData] = useState(null);
  const [lots, setLots] = useState({});
  const [selected, setSelected] = useState([]);
  const [amounts, setAmounts] = useState({});
  const [stage, setStage] = useState('edit');
  const [lines, setLines] = useState([]);
  const [loading, setLoading] = useState(capable);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const [receipt, setReceipt] = useState(null);
  const [history, setHistory] = useState({ items: [], next_cursor: null });
  const [reference, setReference] = useState(null);
  const [readFailure, setReadFailure] = useState(null);
  const [reading, setReading] = useState(false);
  const [stale, setStale] = useState(false);
  const [closing, setClosing] = useState(false);
  const intent = useRef(null);
  const sending = useRef(false);

  const loadLots = useCallback(async (reservations, ids) => {
    const keys = [...new Map(reservations.filter((r) => ids.includes(r.reservation_id)).map((r) => [keyOf(r), r])).values()];
    const entries = await Promise.all(keys.map(async (r) => [keyOf(r), await api(`${base}/lotes?sku_id=${r.sku_id}&warehouse_id=${r.warehouse_id}`)]));
    setLots(Object.fromEntries(entries));
  }, [base]);

  const refresh = useCallback(async (ids) => {
    const value = await api(`${base}/reservas`);
    const open = ids.filter((id) => value.reservations.some((r) => r.reservation_id === id && !closed(r.status)));
    setData(value);
    setSelected(open);
    await loadLots(value.reservations, open);
    setHistory(await api(`${base}/surtidos?limit=5`));
  }, [base, loadLots]);

  // Un fallo al refrescar nunca cambia el resultado de un surtido ya resuelto.
  const refreshQuietly = useCallback(async (ids) => {
    try { await refresh(ids); return true; } catch { return false; }
  }, [refresh]);

  // Cierra la recuperación de ESTA orden. Solo se llama con un resultado definitivo y legible.
  const close = useCallback(() => {
    forgetIntent(SCOPE, session.user_id, orderId);
    intent.current = null;
    setReference(null);
    setReadFailure(null);
    setClosing(false);
  }, [orderId, session.user_id]);

  // Fase C: leer el comprobante de un surtido YA confirmado. Nunca reenvía el POST.
  const readReceipt = useCallback(async (confirmed, message) => {
    setBusy(true);
    setReading(true);
    try {
      const value = await api(`/inventario/comprobantes/${confirmed.event_id}`);
      setReceipt(value.receipt);
      close();
      setStage('edit');
      const refreshed = await refreshQuietly([]);
      setNotice({ kind: 'exito', text: refreshed ? message : `${message} No se pudieron actualizar las reservas; usa "Actualizar disponibilidad".` });
    } catch (failure) {
      setReadFailure(explain(failure));
      setStage('confirmed');
      // El surtido ya está aplicado: se intenta mostrar el estado real de las reservas aunque el
      // comprobante no se pueda leer. Si tampoco se puede, se advierte que la tabla es anterior.
      setStale(!(await refreshQuietly([])));
    } finally { setBusy(false); setReading(false); }
  }, [close, refreshQuietly]);

  useEffect(() => {
    if (!capable) return undefined;
    let active = true;
    const saved = recalledIntent(SCOPE, session.user_id, orderId);
    if (saved) { setReference(saved); setStage(saved.confirmed ? 'confirmed' : 'uncertain'); }
    setLoading(true);
    refresh([]).catch((failure) => { if (active) setNotice(explain(failure)); }).finally(() => {
      if (!active) return;
      setLoading(false);
      if (saved?.confirmed) readReceipt(saved, 'Surtido confirmado. Se muestra el comprobante persistido.');
    });
    return () => { active = false; };
  }, [capable, orderId, refresh, readReceipt, session.user_id]);

  if (!capable) {
    return <section aria-label="Surtido de materiales" className="rounded-md border p-4 space-y-2">
      <h2 className="text-xl font-semibold">Surtido de materiales</h2>
      <p role="status">Tu sesión no incluye el permiso de surtido ({PERMISSION}). Esta pantalla no concede ni sustituye permisos: el servidor decide el acceso.</p>
    </section>;
  }

  const reservations = data?.reservations || [];
  const chosen = reservations.filter((r) => selected.includes(r.reservation_id));
  const editable = stage === 'edit' && !busy;

  async function toggle(reservation) {
    const next = selected.includes(reservation.reservation_id) ? selected.filter((id) => id !== reservation.reservation_id) : [...selected, reservation.reservation_id];
    setSelected(next);
    setNotice(null);
    try { await loadLots(reservations, next); } catch (failure) { setNotice(explain(failure)); }
  }

  function review() {
    setNotice(null);
    const collected = [];
    for (const r of chosen) {
      for (const lot of lots[keyOf(r)]?.lots || []) {
        const text = (amounts[cellOf(r.reservation_id, lot.lot_id)] || '').trim();
        if (!text) continue;
        if (!lot.eligible) { setNotice({ kind: 'lote', text: `El lote ${lot.code} no es elegible (${lot.ineligible_reason}). Retira esa cantidad.` }); return; }
        if (!isQuantity(text)) { setNotice({ kind: 'cantidad', text: `Cantidad inválida "${text}" en el lote ${lot.code}: usa un número mayor que cero con hasta 10 enteros y 4 decimales.` }); return; }
        collected.push({ reservation_id: r.reservation_id, lot_id: lot.lot_id, quantity: text, lot_code: lot.code, on_hand: lot.on_hand, work_position: r.work_position, sku_code: r.sku_code, unit: r.unit, pending: r.pending, key: keyOf(r) });
      }
    }
    if (!collected.length) { setNotice({ kind: 'cantidad', text: 'Captura al menos una cantidad en un lote elegible.' }); return; }
    if (new Set(chosen.map((r) => r.warehouse_id)).size > 1) { setNotice({ kind: 'rechazo', text: 'Cada surtido corresponde a un solo almacén. Selecciona reservas del mismo almacén.' }); return; }
    for (const r of chosen) {
      const mine = collected.filter((l) => l.reservation_id === r.reservation_id);
      if (mine.length && exceeds(sumText(mine.map((l) => l.quantity)), r.pending)) {
        setNotice({ kind: 'pendiente', text: `Pendiente insuficiente: capturó ${sumText(mine.map((l) => l.quantity))} ${r.unit} para el trabajo ${r.work_position} y el pendiente es ${r.pending}.` });
        return;
      }
    }
    for (const lotId of new Set(collected.map((l) => l.lot_id))) {
      const mine = collected.filter((l) => l.lot_id === lotId);
      if (exceeds(sumText(mine.map((l) => l.quantity)), mine[0].on_hand)) {
        setNotice({ kind: 'existencia', text: `La suma capturada en el lote ${mine[0].lot_code} (${sumText(mine.map((l) => l.quantity))}) supera su existencia física (${mine[0].on_hand}).` });
        return;
      }
    }
    setLines(collected);
    setStage('review');
  }

  // Rechazo DEFINITIVO del comando (respuesta del POST o resultado persistido): cierra la intención.
  async function rejected(failureNotice) {
    close();
    setStage('edit');
    const refreshed = await refreshQuietly(selected);
    setNotice({ ...failureNotice, changed: refreshed });
  }

  // Fase B: el surtido está confirmado. La referencia pasa a ser la de un surtido confirmado.
  function confirmedBy(operationId, eventId) {
    const next = { operation_id: operationId, order_id: orderId, event_id: eventId, confirmed: true, created_at: reference?.created_at || new Date().toISOString() };
    // Si el navegador no puede guardar, la confirmación sigue siendo cierta en esta pantalla.
    try { rememberIntent(SCOPE, session.user_id, next); } catch { /* sin almacenamiento */ }
    intent.current = null;
    setReference(next);
    setAmounts({});
    setLines([]);
    setStage('confirmed');
    return next;
  }

  async function transmit() {
    if (sending.current || !intent.current) return;
    sending.current = true;
    setBusy(true);
    setNotice(null);
    let result = null;
    try {
      // Fase A: solo el POST. Su fallo es el único que puede significar "no se surtió".
      result = await api('/inventario/surtidos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': await csrfVigente(session.csrf_token), 'Idempotency-Key': intent.current.operationId },
        body: intent.current.body,
      });
    } catch (failure) {
      if (TERMINAL.includes(failure.status)) await rejected(explain(failure));
      else {
        setStage('uncertain');
        setNotice(failure.status === 401 ? explain(failure) : { kind: 'conexion', text: 'No se confirmó la respuesta del servidor. El surtido pudo haberse aplicado o no: consulta su resultado antes de hacer cualquier otra cosa.' });
      }
    } finally { sending.current = false; setBusy(false); }
    if (result) await readReceipt(confirmedBy(result.operation_id, result.event_id), 'Surtido confirmado por el servidor. Se muestra el comprobante persistido.');
  }

  async function confirm() {
    if (sending.current) return;
    if (!intent.current) {
      const operationId = crypto.randomUUID();
      const body = JSON.stringify({ contract_version: '1', order_id: orderId, warehouse_id: chosen[0].warehouse_id, lines: lines.map(({ reservation_id, lot_id, quantity }) => ({ reservation_id, lot_id, quantity })) });
      const saved = { operation_id: operationId, order_id: orderId, created_at: new Date().toISOString() };
      // Si no se puede guardar la referencia de recuperación, no se envía.
      try { rememberIntent(SCOPE, session.user_id, saved); } catch (failure) { setNotice({ kind: 'rechazo', text: 'No se pudo guardar la referencia de recuperación en este navegador; no se envió el surtido.' }); return; }
      intent.current = { operationId, body };
      setReference(saved);
    }
    await transmit();
  }

  // Recuperación de una intención incierta PROPIA (clave de esta sesión). Un error de la consulta
  // o un `unknown` conservan la referencia: solo confirmado o rechazado la cierran.
  async function consult(thenRetry = false) {
    if (sending.current || !reference) return;
    setBusy(true);
    setNotice(null);
    let value = null;
    try { value = await api(`/inventario/surtidos/${reference.operation_id}`); }
    catch (failure) { setNotice({ ...explain(failure), kind: 'consulta' }); }
    finally { setBusy(false); }
    if (!value) return;
    if (value.status === 'confirmed') {
      setReceipt(value.receipt);
      close();
      setStage('edit');
      const refreshed = await refreshQuietly([]);
      setNotice({ kind: 'exito', text: `El surtido sí se aplicó. Se muestra el comprobante persistido; no se envió de nuevo.${refreshed ? '' : ' No se pudieron actualizar las reservas; usa "Actualizar disponibilidad".'}` });
    } else if (value.status === 'closed') {
      await rejected({ kind: 'exito', text: 'La clave quedó cerrada sin surtir. Ninguna petición tardía con esa clave podrá ejecutarse; puedes capturar una nueva solicitud.' });
    } else if (value.status === 'rejected') {
      await rejected({ kind: 'rechazo', code: value.code, text: REASONS[value.code] || mensajeVisible(422, value), detail: REASONS[value.code] ? mensajeVisible(422, value) : null });
    } else if (thenRetry && intent.current) await transmit();
    else setNotice({ kind: 'incierto', text: 'El servidor todavía no tiene un resultado para esta operación. Eso no demuestra que no vaya a aplicarse: la referencia se conserva.' });
  }

  // No se abandona localmente: solo un cierre persistido por el servidor permite recapturar.
  async function closeOnServer() {
    if (busy || sending.current || !reference) return;
    setBusy(true);
    setNotice(null);
    let value;
    try {
      value = await api(`/inventario/surtidos/${reference.operation_id}/cerrar`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': await csrfVigente(session.csrf_token) },
        body: JSON.stringify({ contract_version: '1', order_id: orderId, reason: 'Cierre explícito de intención incierta solicitado por su actor desde la orden.' }),
      });
    } catch (failure) {
      setNotice({ ...explain(failure), kind: 'incierto', text: 'No se confirmó el cierre. La referencia se conserva: consulta el resultado o reintenta el cierre.' });
    } finally { setBusy(false); }
    if (value?.status === 'confirmed') await readReceipt(confirmedBy(value.operation_id, value.event_id), 'El surtido ya estaba confirmado. Se recuperó su comprobante; no se canceló ni se reenvió.');
    else if (value?.status === 'closed') await rejected({ kind: 'exito', text: 'Clave cerrada sin surtir. Las peticiones tardías quedan bloqueadas; puedes capturar una nueva solicitud.' });
    else if (value?.status === 'rejected') await rejected({ kind: 'rechazo', code: value.code, text: mensajeVisible(422, value) });
  }

  async function show(eventId) {
    setBusy(true);
    try { const value = await api(`/inventario/comprobantes/${eventId}`); setReceipt(value.receipt); }
    catch (failure) { setNotice({ ...explain(failure), kind: 'consulta' }); }
    finally { setBusy(false); }
  }

  async function more() {
    setBusy(true);
    try { const page = await api(`${base}/surtidos?limit=5&cursor=${history.next_cursor}`); setHistory({ items: [...history.items, ...page.items], next_cursor: page.next_cursor }); }
    catch (failure) { setNotice({ ...explain(failure), kind: 'consulta' }); }
    finally { setBusy(false); }
  }

  const calm = notice?.kind === 'exito' || notice?.kind === 'incierto';
  const tone = notice?.kind === 'exito' ? 'border-green-300 text-green-800' : notice?.kind === 'incierto' ? 'border-amber-300 text-amber-900' : 'border-red-300 text-red-700';

  return <section aria-label="Surtido de materiales" className="rounded-md border p-4 space-y-4">
    <h2 className="text-xl font-semibold">Surtido de materiales</h2>
    <p className="text-sm">La disponibilidad mostrada es la de la última consulta y puede cambiar; el servidor valida cada surtido al confirmarlo.</p>
    {notice && <div role={calm ? 'status' : 'alert'} data-kind={notice.kind} data-code={notice.code || ''} className={`rounded-md border p-3 ${tone}`}>
      <p>{notice.text}</p>
      {notice.detail && <p className="text-sm break-words">Detalle del servidor: {notice.detail}</p>}
      {notice.changed && <p className="text-sm">Los datos se actualizaron con el estado actual. Lo capturado se conserva sin cambios para que lo revises.</p>}
      {/* H-112: el reingreso se abre en otra pestaña y regresa a esta ruta; lo capturado aquí no se pierde. */}
      {notice.kind === 'sesion' && <a className="underline" href={urlInicioSesion()} target="_blank" rel="noopener noreferrer">Iniciar sesión (se abre en otra pestaña)</a>}
    </div>}

    {stage === 'uncertain' && reference && <section aria-label="Surtido pendiente de confirmar" className="rounded-md border border-amber-400 p-3 space-y-2">
      <h3 className="font-semibold">Surtido pendiente de confirmar</h3>
      <p className="text-sm break-all">Operación: {reference.operation_id}</p>
      <p className="text-sm">El resultado de este envío no se conoce. Mientras no se conozca, esta orden no admite otro surtido desde esta pantalla. Solo se conserva la referencia; no se guardan cantidades ni datos de sesión en el navegador.</p>
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy} onClick={() => consult(false)}>Consultar resultado</Button>
        {intent.current && <Button variant="outline" disabled={busy} onClick={() => consult(true)}>Reintentar el mismo envío</Button>}
        <Button variant="outline" disabled={busy} onClick={() => setClosing(true)}>Resolver cerrando la clave</Button>
      </div>
      {!intent.current && <p className="text-sm">La solicitud original ya no está en memoria y no se reconstruye. Consulta el resultado o solicita al servidor cerrar la clave antes de volver a capturar.</p>}
      {closing && <div role="group" aria-label="Confirmar cierre de clave" className="space-y-2 border-t pt-2">
        <p>Si el surtido ya se aplicó, se recuperará su comprobante. Si no se aplicó, esta clave quedará cerrada permanentemente y cualquier envío tardío será rechazado. Esto no cancela material ya surtido.</p>
        <Button disabled={busy} onClick={closeOnServer}>Confirmar cierre en servidor</Button>
        <Button variant="outline" disabled={busy} onClick={() => setClosing(false)}>Volver sin cerrar</Button>
      </div>}
    </section>}

    {stage === 'confirmed' && reference && <section aria-label="Surtido confirmado" className="rounded-md border border-green-400 p-3 space-y-2">
      <h3 className="font-semibold">Surtido confirmado</h3>
      <p role="status" data-kind="confirmado" data-reading={reading ? 'si' : 'no'}>{reading ? 'Surtido confirmado. Leyendo el comprobante…' : 'Surtido confirmado; comprobante no disponible por ahora.'} El material ya quedó surtido: no se reenvía.</p>
      <p className="text-sm break-all">Operación: {reference.operation_id}</p>
      {readFailure && !reading && <p className="text-sm break-words" data-code={readFailure.code || ''}>Motivo de la lectura fallida: {readFailure.text}</p>}
      {stale && !reading && <p className="text-sm" data-field="stale">Las reservas y existencias mostradas abajo son anteriores a este surtido: no se pudieron actualizar.</p>}
      <Button disabled={busy} onClick={() => readReceipt(reference, 'Surtido confirmado. Se muestra el comprobante persistido.')}>Reintentar lectura del comprobante</Button>
    </section>}

    {loading ? <p>Cargando reservas…</p> : !data ? null : !reservations.length ? <p>Esta orden no tiene reservas de material.</p> : <>
      <p className="text-sm">Consulta del {when(data.evaluated_at)} · fecha del laboratorio {data.lab_date} ({data.timezone}).</p>
      <div className="overflow-x-auto"><table className="w-full text-sm" aria-label="Reservas de la orden">
        <thead><tr className="text-left"><th>Surtir</th><th>Trabajo</th><th>Material</th><th>Almacén</th><th>Requerido</th><th>Surtido</th><th>Pendiente</th><th>Estado</th></tr></thead>
        <tbody>{reservations.map((r) => <tr key={r.reservation_id} className="border-t">
          <td><input type="checkbox" aria-label={`Surtir trabajo ${r.work_position} · ${r.sku_code}`} checked={selected.includes(r.reservation_id)} disabled={!editable || closed(r.status)} onChange={() => toggle(r)} /></td>
          <td>{r.work_position}</td><td>{r.sku_code} · {r.sku_name}</td><td>{r.warehouse_code}</td>
          <td>{r.quantity} {r.unit}</td><td>{r.fulfilled} {r.unit}</td><td>{r.pending} {r.unit}</td><td>{STATES[r.status] || r.status}</td>
        </tr>)}</tbody>
      </table></div>

      {[...new Set(chosen.map(keyOf))].map((key) => {
        const block = lots[key];
        if (!block) return <p key={key}>Cargando lotes…</p>;
        const mine = chosen.filter((r) => keyOf(r) === key);
        return <section key={key} aria-label={`Lotes de ${block.key.sku_code}`} className="rounded-md border p-3 space-y-2">
          <h3 className="font-semibold">{block.key.sku_code} · {block.key.sku_name}</h3>
          <dl className="grid gap-1 sm:grid-cols-4 text-sm">
            <div><dt>Existencia utilizable (E)</dt><dd data-field="usable">{block.key.usable} {block.key.unit}</dd></div>
            <div><dt>Compromiso protegido (C)</dt><dd data-field="committed">{block.key.committed} {block.key.unit}</dd></div>
            <div><dt>Existencia libre (L)</dt><dd data-field="free">{block.key.free} {block.key.unit}</dd></div>
            <div><dt>Fecha de evaluación</dt><dd>{block.lab_date}</dd></div>
          </dl>
          <p className="text-sm">E, C y L son del material en el almacén y se comparten entre todas las reservas y lotes de esta solicitud. No son límites por lote ni se suman por línea.</p>
          {!block.lots.length ? <p>No hay lotes de este material.</p> : <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead><tr className="text-left"><th>Lote</th><th>Vencimiento</th><th>Existencia física</th><th>Elegibilidad</th>{mine.map((r) => <th key={r.reservation_id}>Cantidad · trabajo {r.work_position}</th>)}</tr></thead>
            <tbody>{block.lots.map((lot) => <tr key={lot.lot_id} className="border-t">
              <td>{lot.code}</td><td>{caducidad(lot.expires_at)}</td><td>{lot.on_hand} {block.key.unit}</td>
              <td>{lot.eligible ? 'Elegible' : `No elegible: ${lot.ineligible_reason}`}</td>
              {mine.map((r) => <td key={r.reservation_id}><Input inputMode="decimal" aria-label={`Cantidad del lote ${lot.code} para trabajo ${r.work_position}`} disabled={!editable || !lot.eligible}
                value={amounts[cellOf(r.reservation_id, lot.lot_id)] || ''} onChange={(event) => setAmounts((current) => ({ ...current, [cellOf(r.reservation_id, lot.lot_id)]: event.target.value }))} /></td>)}
            </tr>)}</tbody>
          </table></div>}
        </section>;
      })}

      {stage === 'edit' && <div className="flex flex-wrap gap-2">
        <Button disabled={busy || !chosen.length} onClick={review}>Revisar resumen</Button>
        <Button variant="outline" disabled={busy} onClick={() => { setBusy(true); refresh(selected).catch((failure) => setNotice({ ...explain(failure), kind: 'consulta' })).finally(() => setBusy(false)); }}>Actualizar disponibilidad</Button>
      </div>}

      {stage === 'review' && <section aria-label="Resumen del surtido" className="rounded-md border p-3 space-y-2">
        <h3 className="font-semibold">Resumen del surtido</h3>
        <ul className="text-sm space-y-1">{lines.map((l) => <li key={cellOf(l.reservation_id, l.lot_id)}>Trabajo {l.work_position} · {l.sku_code} · lote {l.lot_code}: {l.quantity} {l.unit}</li>)}</ul>
        <ul className="text-sm space-y-1">{[...new Set(lines.map((l) => l.reservation_id))].map((id) => { const mine = lines.filter((l) => l.reservation_id === id); return <li key={id} data-total="reserva">Total trabajo {mine[0].work_position} · {mine[0].sku_code}: {sumText(mine.map((l) => l.quantity))} {mine[0].unit} de {mine[0].pending} pendientes</li>; })}</ul>
        <ul className="text-sm space-y-1">{[...new Set(lines.map((l) => l.key))].map((key) => { const mine = lines.filter((l) => l.key === key); return <li key={key} data-total="material">Total {mine[0].sku_code}: {sumText(mine.map((l) => l.quantity))} {mine[0].unit}</li>; })}</ul>
        <p className="text-sm">El servidor volverá a validar pendiente, existencia, elegibilidad y cobertura al confirmar.</p>
        <div className="flex flex-wrap gap-2"><Button disabled={busy} onClick={confirm}>Confirmar surtido</Button><Button variant="outline" disabled={busy} onClick={() => setStage('edit')}>Volver a editar</Button></div>
      </section>}
    </>}

    {receipt && <section aria-label="Comprobante de surtido" className="rounded-md border p-3 space-y-2">
      <h3 className="font-semibold">Comprobante de surtido</h3>
      <dl className="grid gap-1 sm:grid-cols-2 text-sm">
        <div><dt>Operación</dt><dd className="break-all" data-field="operation">{receipt.operation_id}</dd></div>
        <div><dt>Orden</dt><dd className="break-all">{receipt.order_id}</dd></div>
        <div><dt>Surtió</dt><dd>{receipt.actor.display_name}</dd></div>
        <div><dt>Fecha e instante</dt><dd>{when(receipt.issued_at)} · fecha del laboratorio {receipt.lab_date}</dd></div>
        <div><dt>Almacén</dt><dd>{receipt.warehouse ? `${receipt.warehouse.code} · ${receipt.warehouse.display_name}` : 'Sin registro'}</dd></div>
      </dl>
      <div className="overflow-x-auto"><table className="w-full text-sm" aria-label="Líneas del comprobante">
        <thead><tr className="text-left"><th>Trabajo</th><th>Material</th><th>Lote</th><th>Vence</th><th>Cantidad</th><th>Movimiento</th></tr></thead>
        <tbody>{receipt.lines.map((l) => <tr key={l.movement_id} className="border-t"><td>{l.work_position}</td><td>{l.sku_code}</td><td>{l.lot_code}</td><td>{caducidad(l.lot_expires_at)}</td><td>{l.quantity} {l.unit}</td><td className="break-all text-xs">{l.movement_id}</td></tr>)}</tbody>
      </table></div>
      <ul className="text-sm space-y-1">{receipt.reservations.map((r) => <li key={r.reservation_id} data-receipt="reserva">{r.sku_code}: surtido {r.issued} {r.unit}; acumulado tras el surtido {r.fulfilled_after} de {r.quantity}; estado {STATES[r.status_after] || r.status_after}</li>)}</ul>
      <Button variant="outline" onClick={() => setReceipt(null)}>Cerrar comprobante</Button>
    </section>}

    {history.items.length > 0 && <section aria-label="Comprobantes de la orden" className="space-y-2">
      <h3 className="font-semibold">Comprobantes de la orden</h3>
      <ul className="space-y-1 text-sm">{history.items.map((item, index) => <li key={item.event_id}>
        <Button variant="outline" disabled={busy} aria-label={`Ver comprobante ${index + 1}`} onClick={() => show(item.event_id)}>Ver comprobante {index + 1}</Button> {when(item.issued_at)} · {item.actor_name} · {item.lines} línea(s)
      </li>)}</ul>
      {history.next_cursor && <Button variant="outline" disabled={busy} onClick={more}>Cargar comprobantes anteriores</Button>}
    </section>}
  </section>;
}
