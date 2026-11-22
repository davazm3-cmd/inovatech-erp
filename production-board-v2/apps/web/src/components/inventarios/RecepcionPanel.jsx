import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api, csrfVigente } from '@/lib/api';
import { mensajeVisible } from '@/lib/mensajesError';
import { urlInicioSesion } from '@/lib/session';
import Evidencias from './Evidencias';
import { useInventarios } from './InventariosContext';
import { isQuantity, sumText } from '@/lib/decimal4';
import { forgetReceptionIntent, recalledReceptionIntent, rememberReceptionIntent } from '@/lib/operations';

// Recepción de materiales persistente (Fase 3.3): consultar material → almacén → lote existente o
// nuevo → cantidad y referencia → resumen → confirmación → comprobante → historial. La pantalla
// orienta; el servidor decide permisos, vencimiento, identidad de lotes y capacidad. Cantidades
// como texto; los totales por SKU usan aritmética decimal exacta y nunca mezclan SKU ni unidades.
//
// Fases de una intención, que nunca se confunden:
//  A. 'uncertain'  envío sin resultado definitivo: misma clave y, si sigue en memoria, mismo cuerpo.
//                  Sin payload solo se consulta o se cierra la clave en el servidor; nunca se
//                  libera localmente ni por tiempo.
//  B. 'confirmed'  recepción confirmada por el POST o por la recuperación: definitiva.
//  C. comprobante  disponible o no disponible; un fallo al leerlo no es rechazo ni provoca reenvío.
const RECEIVE = 'inventario.recibir';
const READ = 'inventario.leer';
const TERMINAL = [400, 403, 404, 409, 422];
const LOT_CODE = /^[A-Za-z0-9][A-Za-z0-9._\-/]{0,59}$/;
// D18: «no caduca» llega como 'infinity'; sin dato, como null.
const NO_CADUCA = 'infinity';
const caducidad = (x) => (x === NO_CADUCA ? 'no caduca' : x || 'sin fecha');
const REASONS = {
  LOTE_NO_ELEGIBLE: 'Solo se reciben lotes vigentes con fecha de vencimiento conocida.',
  LOTE_INCOMPATIBLE: 'Ese código de lote ya existe para el material con otro vencimiento. No se corrige automáticamente: revisa el código o la fecha.',
  CAPACIDAD_EXCEDIDA: 'El saldo del lote superaría la capacidad registrable. Revisa la cantidad.',
  RECEPCION_INCONSISTENTE: 'El material, lote, almacén o las líneas no son válidos para esta recepción.',
  NO_AUTORIZADO: 'El servidor no autoriza esta operación para tu sesión.',
  OPERACION_REUTILIZADA: 'La clave de operación ya se usó con otro contenido.',
  OPERACION_CERRADA: 'La clave de esta operación fue cerrada sin recibir.',
  DATOS_INVALIDOS: 'El servidor no aceptó el formato de la solicitud.',
};
const when = (value) => (value ? new Date(value).toLocaleString('es-MX', { timeZone: 'America/Mexico_City' }) : '');

function explain(failure) {
  if (failure?.status === 401) return { kind: 'sesion', text: 'Sesión vencida o ausente. Inicia sesión de nuevo; lo capturado se conserva en esta pantalla.' };
  if (failure?.status === undefined) return { kind: 'conexion', text: 'No se pudo contactar al servidor. Revisa la conexión e intenta de nuevo.' };
  return {
    kind: failure.status === 403 ? 'permiso' : failure.code === 'LOTE_INCOMPATIBLE' ? 'lote' : failure.code === 'CAPACIDAD_EXCEDIDA' ? 'capacidad' : 'rechazo',
    // AUD-123: el código queda en data-code (soporte y pruebas), no en el texto visible.
    code: failure.code || null, text: REASONS[failure.code] || failure.message || 'El servidor rechazó la operación.', detail: REASONS[failure.code] ? failure.message : null,
  };
}

export default function RecepcionPanel({ session: given }) {
  const [session, setSession] = useState(given || null);
  const [loaded, setLoaded] = useState(Boolean(given));
  useEffect(() => {
    if (given) return undefined;
    let active = true;
    api('/session').then((value) => { if (active) setSession(value); }).catch(() => {}).finally(() => { if (active) setLoaded(true); });
    return () => { active = false; };
  }, [given]);
  if (!loaded) return <p>Cargando sesión…</p>;
  if (!session) return <section aria-label="Recepción de materiales" className="rounded-md border p-4 space-y-2"><h2 className="text-xl font-semibold">Recepción de materiales</h2><p>Sesión vencida o ausente.</p><a className="underline" href={urlInicioSesion()}>Iniciar sesión</a></section>;
  return <Reception session={session} />;
}

function Reception({ session }) {
  // Dentro del módulo Inventarios, una recepción confirmada refresca las demás vistas (existencias, lotes, compras).
  const { invalidate } = useInventarios();
  const canReceive = Boolean(session.capabilities?.includes(RECEIVE));
  const canRead = Boolean(session.capabilities?.includes(READ));
  const [catalog, setCatalog] = useState(null);
  const [warehouseId, setWarehouseId] = useState('');
  const [query, setQuery] = useState('');
  // D1: resultados del catálogo con su identidad de consulta (q) y el cursor emitido por el servidor.
  const [matPage, setMatPage] = useState(null);
  const results = matPage?.items ?? null;
  const matGen = useRef(0);
  const matPending = useRef(null);
  const [matLoading, setMatLoading] = useState(false);
  const [sku, setSku] = useState(null);
  const [lotInfo, setLotInfo] = useState(null);
  const [choice, setChoice] = useState('');
  const [newCode, setNewCode] = useState('');
  const [newExpires, setNewExpires] = useState('');
  const [newNoExpiry, setNewNoExpiry] = useState(false);
  const [quantity, setQuantity] = useState('');
  const [lines, setLines] = useState([]);
  const [reference, setReference] = useState('');
  const [stage, setStage] = useState('edit');
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const [notice, setNotice] = useState(null);
  const [readFailure, setReadFailure] = useState(null);
  const [receipt, setReceipt] = useState(null);
  const [intentRef, setIntentRef] = useState(null);
  const [receptions, setReceptions] = useState({ items: [], next_cursor: null });
  const [history, setHistory] = useState(null);
  const [histWh, setHistWh] = useState('');
  const [range, setRange] = useState({ desde: '', hasta: '' });
  const intent = useRef(null);
  const sending = useRef(false);
  // Identidad de consulta (H2/H4): cada resultado y cursor pertenece a un conjunto exacto de filtros.
  // Un contador de generación descarta respuestas de consultas anteriores aunque lleguen tarde.
  const histFilters = { sku_id: sku?.sku_id, warehouse_id: histWh || undefined, dia_desde: range.desde || undefined, dia_hasta: range.hasta || undefined };
  const histKey = JSON.stringify(histFilters);
  const lotKey = sku && warehouseId ? `${sku.sku_id}|${warehouseId}` : null;
  const histGen = useRef(0);
  const lotGen = useRef(0);
  // Exclusión síncrona por paginador (independientes entre sí): a lo sumo UNA página siguiente en
  // vuelo por identidad de consulta. Se toma antes del primer await; cada solicitud libera solo su
  // propio testigo, así una respuesta antigua no libera la exclusión de una solicitud nueva.
  const lotPending = useRef(null);
  const histPending = useRef(null);
  const [lotLoadingKey, setLotLoadingKey] = useState(null);
  const [histLoadingKey, setHistLoadingKey] = useState(null);
  const current = useRef({ histKey, lotKey });
  current.current = { histKey, lotKey };
  useEffect(() => { histGen.current += 1; setHistory(null); }, [histKey]);
  // La generación de lotes la avanza quien inicia la carga (pick, almacén); aquí solo se descarta lo de otra clave.
  useEffect(() => { setLotInfo((old) => (old && old.key !== lotKey ? null : old)); }, [lotKey]);

  const loadReceptions = useCallback(async () => { if (canRead) setReceptions(await api('/inventario/recepciones?limit=5')); }, [canRead]);
  // Primera página de lotes de (SKU, almacén). Una respuesta de otra combinación o de una carga
  // anterior se descarta.
  const loadLots = useCallback(async (skuId, whId) => {
    const key = `${skuId}|${whId}`, gen = (lotGen.current += 1);
    const value = await api(`/inventario/recepcion/lotes?sku_id=${skuId}&warehouse_id=${whId}&limit=50`);
    if (gen === lotGen.current && current.current.lotKey === key) setLotInfo({ ...value, key });
  }, []);
  const quiet = async (fn) => { try { await fn(); return true; } catch { return false; } };

  const close = useCallback(() => { forgetReceptionIntent(session.user_id); intent.current = null; setIntentRef(null); setReadFailure(null); }, [session.user_id]);

  const readReceipt = useCallback(async (ref, message) => {
    setBusy(true); setReading(true);
    try {
      const value = await api(`/inventario/recepciones/intenciones/${ref.operation_id}`);
      if (value.status !== 'confirmed') throw Object.assign(new Error('Resultado inesperado'), { status: 409, code: value.status });
      setReceipt(value.receipt); close(); setStage('edit');
      setNotice({ kind: 'exito', text: message });
      await quiet(loadReceptions);
    } catch (failure) { setReadFailure(explain(failure)); setStage('confirmed'); }
    finally { setBusy(false); setReading(false); }
  }, [close, loadReceptions]);

  useEffect(() => {
    if (!canReceive && !canRead) return undefined;
    let active = true;
    api('/inventario/recepcion/catalogo?limit=20').then((value) => { if (active) { setCatalog(value); setMatPage({ key: '', items: value.skus, next: value.next_cursor }); } }).catch((failure) => { if (active) setNotice(explain(failure)); });
    loadReceptions().catch(() => {});
    const saved = canReceive ? recalledReceptionIntent(session.user_id) : null;
    if (saved) { setIntentRef(saved); setStage(saved.confirmed ? 'confirmed' : 'uncertain'); if (saved.confirmed) readReceipt(saved, 'Recepción confirmada. Se muestra el comprobante persistido.'); }
    return () => { active = false; };
  }, [canReceive, canRead, session.user_id, loadReceptions, readReceipt]);

  if (!canReceive && !canRead) {
    return <section aria-label="Recepción de materiales" className="rounded-md border p-4 space-y-2">
      <h2 className="text-xl font-semibold">Recepción de materiales</h2>
      <p role="status">Tu sesión no incluye permisos de recepción ({RECEIVE}) ni de consulta ({READ}). Esta pantalla no concede permisos: el servidor decide el acceso.</p>
    </section>;
  }
  const editable = canReceive && stage === 'edit' && !busy;
  const warehouse = catalog?.warehouses.find((w) => w.warehouse_id === warehouseId);

  async function search(event) {
    event.preventDefault();
    const key = query, gen = (matGen.current += 1);
    matPending.current = null; setMatLoading(false);
    try { const value = await api(`/inventario/recepcion/catalogo?limit=20&q=${encodeURIComponent(key)}`); if (gen === matGen.current) setMatPage({ key, items: value.skus, next: value.next_cursor }); }
    catch (failure) { if (gen === matGen.current) setNotice(explain(failure)); }
  }
  // Página siguiente del catálogo: exclusión síncrona por consulta, token propio y aplicación única
  // (misma consulta, generación y cursor vigente); una respuesta antigua no libera una exclusión nueva.
  async function moreMaterials() {
    if (!matPage?.next) return;
    const { key, next: cursor } = matPage, gen = matGen.current;
    if (matPending.current?.key === key) return;
    const token = { key, cursor };
    matPending.current = token; setMatLoading(true);
    try {
      const value = await api(`/inventario/recepcion/catalogo?limit=20&q=${encodeURIComponent(key)}&cursor=${encodeURIComponent(cursor)}`);
      setMatPage((old) => (gen === matGen.current && old?.key === key && old.next === cursor ? { key, items: [...old.items, ...value.skus], next: value.next_cursor } : old));
    } catch (failure) { if (gen === matGen.current) setNotice(explain(failure)); }
    finally { if (matPending.current === token) { matPending.current = null; setMatLoading(false); } }
  }
  async function pick(item) {
    setSku(item); setChoice(''); setNewCode(''); setNewExpires(''); setNewNoExpiry(false); setQuantity(''); setNotice(null);
    current.current = { ...current.current, lotKey: warehouseId ? `${item.sku_id}|${warehouseId}` : null };
    if (canReceive && warehouseId) { try { await loadLots(item.sku_id, warehouseId); } catch (failure) { setNotice(explain(failure)); } } else lotGen.current += 1;
  }
  async function pickWarehouse(value) {
    setWarehouseId(value); setChoice('');
    current.current = { ...current.current, lotKey: value && sku ? `${sku.sku_id}|${value}` : null };
    if (value && sku) { try { await loadLots(sku.sku_id, value); } catch (failure) { setNotice(explain(failure)); } } else lotGen.current += 1;
  }
  async function moreLots() {
    if (!lotInfo?.next_cursor || lotInfo.key !== lotKey) return;
    const { key, next_cursor: cursor } = lotInfo, gen = lotGen.current, [skuId, whId] = key.split('|');
    if (lotPending.current?.key === key) return;            // ya hay una página siguiente en vuelo para esta consulta
    const token = { key, cursor, gen };
    lotPending.current = token; setLotLoadingKey(key);
    try {
      const page = await api(`/inventario/recepcion/lotes?sku_id=${skuId}&warehouse_id=${whId}&limit=50&cursor=${cursor}`);
      // Aplicación única sobre el estado actual: misma consulta y generación, y el cursor pendiente
      // del resultado sigue siendo el de origen (una página ya incorporada lo habría avanzado).
      setLotInfo((old) => (gen === lotGen.current && old?.key === key && old.next_cursor === cursor
        ? { ...old, lots: [...old.lots, ...page.lots], next_cursor: page.next_cursor } : old));
    } catch (failure) {
      // Filas y cursor se conservan para reintentar; un error de otra consulta no se muestra.
      if (gen === lotGen.current && current.current.lotKey === key) setNotice(explain(failure));
    } finally {
      if (lotPending.current === token) { lotPending.current = null; setLotLoadingKey(null); }
    }
  }
  function addLine() {
    setNotice(null);
    if (!warehouseId || !sku) { setNotice({ kind: 'cantidad', text: 'Elige almacén y material.' }); return; }
    if (!isQuantity(quantity.trim())) { setNotice({ kind: 'cantidad', text: `Cantidad inválida "${quantity}": usa un número mayor que cero con hasta 10 enteros y 4 decimales.` }); return; }
    let line;
    if (choice === 'nuevo') {
      if (!LOT_CODE.test(newCode.trim()) || newCode !== newCode.trim()) { setNotice({ kind: 'cantidad', text: 'Código de lote inválido: letras, números, punto, guion o diagonal, sin espacios.' }); return; }
      const noCaduca = newNoExpiry && sku.no_expiry === true;
      if (!noCaduca && !/^\d{4}-\d{2}-\d{2}$/.test(newExpires)) { setNotice({ kind: 'cantidad', text: 'Captura la fecha de vencimiento del lote nuevo.' }); return; }
      const expires = noCaduca ? NO_CADUCA : newExpires;
      const known = lotInfo?.lots.find((l) => l.code === newCode);
      if (known && known.expires_at !== expires) { setNotice({ kind: 'lote', text: `El lote ${newCode} ya existe con vencimiento ${caducidad(known.expires_at)}. No se corrige automáticamente.` }); return; }
      line = { key: `${sku.sku_id}|code:${newCode}`, sku, lot_code: newCode, expires_at: expires, isNew: !known, payload: known ? { sku_id: sku.sku_id, lot_id: known.lot_id, quantity: quantity.trim() } : { sku_id: sku.sku_id, new_lot: { code: newCode, expires_at: noCaduca ? null : newExpires }, quantity: quantity.trim() } };
    } else {
      const lot = lotInfo?.lots.find((l) => l.lot_id === choice);
      if (!lot) { setNotice({ kind: 'cantidad', text: 'Elige un lote o captura uno nuevo.' }); return; }
      if (!lot.receivable) { setNotice({ kind: 'lote', text: `El lote ${lot.code} no se puede recibir: ${lot.not_receivable_reason}.` }); return; }
      line = { key: `${sku.sku_id}|code:${lot.code}`, sku, lot_code: lot.code, expires_at: lot.expires_at, isNew: false, payload: { sku_id: sku.sku_id, lot_id: lot.lot_id, quantity: quantity.trim() } };
    }
    if (lines.some((l) => l.key === line.key)) { setNotice({ kind: 'cantidad', text: `El lote ${line.lot_code} ya está en la recepción; edita esa línea en lugar de repetirla.` }); return; }
    setLines([...lines, { ...line, quantity: quantity.trim() }]);
    setQuantity(''); setChoice(''); setNewCode(''); setNewExpires(''); setNewNoExpiry(false);
  }
  function review() {
    setNotice(null);
    if (!lines.length) { setNotice({ kind: 'cantidad', text: 'Agrega al menos una línea.' }); return; }
    if (!reference.trim()) { setNotice({ kind: 'cantidad', text: 'La referencia del documento de entrada es obligatoria.' }); return; }
    setStage('review');
  }
  async function rejected(failureNotice) {
    close(); setStage('edit');
    if (sku && warehouseId) await quiet(() => loadLots(sku.sku_id, warehouseId));
    setNotice({ ...failureNotice, kept: true });
  }
  function confirmedBy(operationId, receptionId) {
    const next = { operation_id: operationId, reception_id: receptionId, confirmed: true, created_at: intentRef?.created_at || new Date().toISOString() };
    try { rememberReceptionIntent(session.user_id, next); } catch { /* sin almacenamiento: la confirmación sigue siendo cierta aquí */ }
    intent.current = null; setIntentRef(next); setLines([]); setReference(''); setStage('confirmed');
    return next;
  }
  async function transmit() {
    if (sending.current || !intent.current) return;
    sending.current = true; setBusy(true); setNotice(null);
    let result = null;
    try {
      result = await api('/inventario/recepciones', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': await csrfVigente(session.csrf_token), 'Idempotency-Key': intent.current.operationId }, body: intent.current.body });
    } catch (failure) {
      if (TERMINAL.includes(failure.status)) await rejected(explain(failure));
      else { setStage('uncertain'); setNotice(failure.status === 401 ? explain(failure) : { kind: 'conexion', text: 'No se confirmó la respuesta del servidor. La recepción pudo haberse registrado o no: consulta su resultado antes de hacer cualquier otra cosa.' }); }
    } finally { sending.current = false; setBusy(false); }
    if (result) {
      invalidate();
      const ref = confirmedBy(result.operation_id, result.reception_id);
      if (sku && warehouseId) await quiet(() => loadLots(sku.sku_id, warehouseId));
      await readReceipt(ref, 'Recepción confirmada por el servidor. Se muestra el comprobante persistido.');
    }
  }
  async function confirm() {
    if (sending.current) return;
    if (!intent.current) {
      const operationId = crypto.randomUUID();
      const body = JSON.stringify({ contract_version: '1', warehouse_id: warehouseId, reference: reference.trim(), lines: lines.map((l) => l.payload) });
      const saved = { operation_id: operationId, created_at: new Date().toISOString() };
      try { rememberReceptionIntent(session.user_id, saved); } catch { setNotice({ kind: 'rechazo', text: 'No se pudo guardar la referencia de recuperación en este navegador; no se envió la recepción.' }); return; }
      intent.current = { operationId, body }; setIntentRef(saved);
    }
    await transmit();
  }
  async function consult(thenRetry = false) {
    if (sending.current || !intentRef) return;
    setBusy(true); setNotice(null);
    let value = null;
    try { value = await api(`/inventario/recepciones/intenciones/${intentRef.operation_id}`); } catch (failure) { setNotice({ ...explain(failure), kind: 'consulta' }); } finally { setBusy(false); }
    if (!value) return;
    if (value.status === 'confirmed') { invalidate(); setReceipt(value.receipt); close(); setStage('edit'); setLines([]); setReference(''); setNotice({ kind: 'exito', text: 'La recepción sí se registró. Se muestra el comprobante persistido; no se envió de nuevo.' }); await quiet(loadReceptions); }
    else if (value.status === 'rejected') await rejected({ kind: 'rechazo', code: value.code, text: REASONS[value.code] || mensajeVisible(422, value), detail: REASONS[value.code] ? mensajeVisible(422, value) : null });
    else if (value.status === 'closed') await rejected({ kind: 'exito', text: 'La clave quedó cerrada sin recibir. Ninguna petición tardía con esa clave podrá ejecutarse.' });
    else if (thenRetry && intent.current) await transmit();
    else setNotice({ kind: 'incierto', text: 'El servidor todavía no tiene un resultado para esta operación. Eso no demuestra que no vaya a registrarse: la referencia se conserva.' });
  }
  async function closeKey() {
    if (sending.current || !intentRef) return;
    setBusy(true); setNotice(null);
    let value = null;
    try {
      value = await api(`/inventario/recepciones/intenciones/${intentRef.operation_id}/cerrar`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': await csrfVigente(session.csrf_token) }, body: JSON.stringify({ contract_version: '1', reason: 'Resultado desconocido sin solicitud en memoria; se cierra la clave sin recibir.' }) });
    } catch (failure) { setNotice({ ...explain(failure), kind: 'consulta' }); } finally { setBusy(false); }
    if (!value) return;
    if (value.status === 'closed') await rejected({ kind: 'exito', text: 'La clave quedó cerrada sin recibir. Ninguna petición tardía con esa clave podrá ejecutarse; puedes capturar una recepción nueva.' });
    else await consult(false);
  }
  async function showReceipt(id) {
    setBusy(true);
    try { setReceipt((await api(`/inventario/recepciones/${id}`)).receipt); } catch (failure) { setNotice({ ...explain(failure), kind: 'consulta' }); } finally { setBusy(false); }
  }
  async function moreReceptions() {
    setBusy(true);
    try { const page = await api(`/inventario/recepciones?limit=5&cursor=${receptions.next_cursor}`); setReceptions({ items: [...receptions.items, ...page.items], next_cursor: page.next_cursor }); } catch (failure) { setNotice({ ...explain(failure), kind: 'consulta' }); } finally { setBusy(false); }
  }
  async function loadHistory(more = false) {
    if (!sku) { setNotice({ kind: 'cantidad', text: 'Elige un material para consultar su historial.' }); return; }
    if (more && (!history?.next_cursor || history.key !== histKey)) return;
    const key = histKey, cursor = more ? history.next_cursor : null;
    if (more && histPending.current?.key === key) return;   // ya hay una página siguiente en vuelo para esta consulta
    const gen = more ? histGen.current : (histGen.current += 1);
    const token = more ? { key, cursor, gen } : null;
    if (token) { histPending.current = token; setHistLoadingKey(key); }
    const params = new URLSearchParams({ limit: '10' });
    for (const [name, value] of Object.entries(histFilters)) if (value) params.set(name, value);
    if (more) params.set('cursor', cursor);
    try {
      const page = await api(`/inventario/movimientos?${params}`);
      if (gen !== histGen.current || current.current.histKey !== key) return;
      setHistory((old) => (more
        ? (gen === histGen.current && old?.key === key && old.next_cursor === cursor ? { ...old, items: [...old.items, ...page.items], next_cursor: page.next_cursor } : old)
        : { key, label: { code: sku.code, warehouse: catalog?.warehouses.find((w) => w.warehouse_id === histWh)?.code || 'todos los almacenes', desde: range.desde, hasta: range.hasta }, items: page.items, next_cursor: page.next_cursor }));
    } catch (failure) { if (gen === histGen.current && current.current.histKey === key) setNotice({ ...explain(failure), kind: 'consulta' }); }
    finally { if (token && histPending.current === token) { histPending.current = null; setHistLoadingKey(null); } }
  }

  const calm = notice?.kind === 'exito' || notice?.kind === 'incierto';
  const tone = notice?.kind === 'exito' ? 'border-green-300 text-green-800' : notice?.kind === 'incierto' ? 'border-amber-300 text-amber-900' : 'border-red-300 text-red-700';
  const skuTotals = [...new Set(lines.map((l) => l.sku.sku_id))].map((id) => { const mine = lines.filter((l) => l.sku.sku_id === id); return { id, code: mine[0].sku.code, unit: mine[0].sku.unit, total: sumText(mine.map((l) => l.quantity)) }; });

  return <section aria-label="Recepción de materiales" className="rounded-md border p-4 space-y-4">
    <h2 className="text-xl font-semibold">Recepción de materiales</h2>
    <p className="text-sm">Entrada general al inventario: no se asigna a una orden ni cambia reservas. Solo se reciben lotes vigentes con vencimiento conocido; el servidor valida todo al confirmar.</p>
    {notice && <div role={calm ? 'status' : 'alert'} data-kind={notice.kind} data-code={notice.code || ''} className={`rounded-md border p-3 ${tone}`}>
      <p>{notice.text}</p>
      {notice.detail && <p className="text-sm break-words">Detalle del servidor: {notice.detail}</p>}
      {notice.kept && lines.length > 0 && <p className="text-sm">Las líneas capturadas se conservan sin cambios para que las revises.</p>}
      {/* H-112: el reingreso se abre en otra pestaña y regresa a esta ruta; lo capturado aquí no se pierde. */}
      {notice.kind === 'sesion' && <a className="underline" href={urlInicioSesion()} target="_blank" rel="noopener noreferrer">Iniciar sesión (se abre en otra pestaña)</a>}
    </div>}
    {!canReceive && <p role="status">Tu sesión puede consultar recepciones, pero no registrarlas ({RECEIVE}).</p>}

    {stage === 'uncertain' && intentRef && <section aria-label="Recepción pendiente de confirmar" className="rounded-md border border-amber-400 p-3 space-y-2">
      <h3 className="font-semibold">Recepción pendiente de confirmar</h3>
      <p className="text-sm break-all">Operación: {intentRef.operation_id}</p>
      <p className="text-sm">El resultado de este envío no se conoce. Mientras no se conozca no se captura otra recepción desde esta pantalla. Solo se conserva la referencia; no se guardan cantidades ni datos de sesión en el navegador.</p>
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy} onClick={() => consult(false)}>Consultar resultado</Button>
        {intent.current && <Button variant="outline" disabled={busy} onClick={() => consult(true)}>Reintentar el mismo envío</Button>}
        {!intent.current && <Button variant="outline" disabled={busy} onClick={closeKey}>Cerrar esta clave sin recibir</Button>}
      </div>
      {!intent.current && <p className="text-sm">La solicitud original ya no está en memoria: no se reenvía ni se reconstruye. Cerrar la clave en el servidor impide que una petición tardía se registre; si ya se había registrado, se muestra su comprobante.</p>}
    </section>}

    {stage === 'confirmed' && intentRef && <section aria-label="Recepción confirmada" className="rounded-md border border-green-400 p-3 space-y-2">
      <h3 className="font-semibold">Recepción confirmada</h3>
      <p role="status" data-kind="confirmado" data-reading={reading ? 'si' : 'no'}>{reading ? 'Recepción confirmada. Leyendo el comprobante…' : 'Recepción confirmada; comprobante no disponible por ahora.'} El material ya quedó registrado: no se reenvía.</p>
      <p className="text-sm break-all">Operación: {intentRef.operation_id}</p>
      {readFailure && !reading && <p className="text-sm break-words">Motivo de la lectura fallida: {readFailure.text}</p>}
      <Button disabled={busy} onClick={() => readReceipt(intentRef, 'Recepción confirmada. Se muestra el comprobante persistido.')}>Reintentar lectura del comprobante</Button>
    </section>}

    {!catalog ? <p>Cargando catálogo…</p> : <section aria-label="Consultar material" className="space-y-2">
      <form onSubmit={search} className="flex gap-2"><Input aria-label="Buscar material" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Código o nombre" /><Button type="submit" variant="outline">Buscar</Button></form>
      {results && !results.length && <p>No hay materiales que coincidan.</p>}
      {results?.length > 0 && <ul className="text-sm space-y-1" aria-label="Materiales">{results.map((r) => <li key={r.sku_id} data-sku-id={r.sku_id}><Button variant="outline" aria-label={`Elegir ${r.code}`} onClick={() => pick(r)}>Elegir</Button> {r.code} · {r.name} ({r.unit})</li>)}</ul>}
      {matPage?.next && <Button variant="outline" data-paginator="materiales" disabled={matLoading} aria-busy={matLoading} onClick={moreMaterials}>{matLoading ? 'Cargando materiales…' : 'Cargar más materiales'}</Button>}
      {sku && <p className="text-sm" data-field="material">Material en consulta: {sku.code} · {sku.name} ({sku.unit})</p>}
    </section>}

    {canReceive && catalog && <section aria-label="Registrar recepción" className="space-y-3">
      <h3 className="font-semibold">Registrar recepción</h3>
      <label className="block text-sm">Almacén<select aria-label="Almacén de recepción" className="w-full rounded-md border px-3 py-2" value={warehouseId} disabled={!editable || lines.length > 0} onChange={(e) => pickWarehouse(e.target.value)}>
        <option value="">Selecciona un almacén</option>{catalog.warehouses.map((w) => <option key={w.warehouse_id} value={w.warehouse_id}>{w.code} · {w.name}</option>)}
      </select></label>
      {lines.length > 0 && <p className="text-xs">El almacén queda fijo mientras haya líneas capturadas.</p>}
      {sku && <section aria-label={`Lotes de ${sku.code}`} className="rounded-md border p-3 space-y-2">
        <h3 className="font-semibold">{sku.code} · {sku.name} ({sku.unit})</h3>
        {!warehouseId ? <p>Elige el almacén para ver lotes y existencias.</p> : !lotInfo || lotInfo.key !== lotKey ? <p>Cargando lotes…</p> : <>
          <p className="text-sm">Fecha del laboratorio {lotInfo.lab_date} ({lotInfo.timezone}). Existencia física en {warehouse?.code}. {lotInfo.lots.length} lote(s) mostrados{lotInfo.next_cursor ? '; hay más' : ''}.</p>
          {!lotInfo.lots.length && <p>Este material no tiene lotes: captura uno nuevo.</p>}
          <table className="w-full text-sm"><thead><tr className="text-left"><th>Elegir</th><th>Lote</th><th>Vencimiento</th><th>Existencia</th><th>Recepción</th></tr></thead>
            <tbody>{lotInfo.lots.map((l) => <tr key={l.lot_id} className="border-t" data-lot-id={l.lot_id}><td><input type="radio" name="lote" aria-label={`Lote ${l.code}`} disabled={!editable || !l.receivable} checked={choice === l.lot_id} onChange={() => setChoice(l.lot_id)} /></td>
              <td>{l.code}</td><td>{caducidad(l.expires_at)}</td><td>{l.on_hand === null ? <span title="Conteo ciego en curso: su existencia se ve al enviar el conteo">—</span> : `${l.on_hand} ${sku.unit}`}</td><td>{l.receivable ? 'Se puede recibir' : `No se puede recibir: ${l.not_receivable_reason}`}</td></tr>)}</tbody></table>
          {lotInfo.next_cursor && <Button variant="outline" data-paginator="lotes" disabled={lotLoadingKey === lotKey} aria-busy={lotLoadingKey === lotKey} onClick={moreLots}>{lotLoadingKey === lotKey ? 'Cargando lotes…' : 'Cargar más lotes'}</Button>}
          <label className="flex items-center gap-2 text-sm"><input type="radio" name="lote" aria-label="Lote nuevo" disabled={!editable} checked={choice === 'nuevo'} onChange={() => setChoice('nuevo')} />Lote nuevo</label>
          {choice === 'nuevo' && <div className="grid gap-2 sm:grid-cols-2">
            <label className="text-sm">Código del lote nuevo<Input aria-label="Código del lote nuevo" value={newCode} disabled={!editable} onChange={(e) => setNewCode(e.target.value)} /></label>
            <label className="text-sm">Vencimiento del lote nuevo<Input type="date" aria-label="Vencimiento del lote nuevo" value={newNoExpiry ? '' : newExpires} disabled={!editable || newNoExpiry} onChange={(e) => setNewExpires(e.target.value)} /></label>
            {sku.no_expiry && <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" aria-label="El lote no caduca" disabled={!editable} checked={newNoExpiry} onChange={(e) => setNewNoExpiry(e.target.checked)} />No caduca (la categoría del material está configurada así)</label>}
          </div>}
          <label className="block text-sm">Cantidad recibida ({sku.unit})<Input inputMode="decimal" aria-label="Cantidad recibida" value={quantity} disabled={!editable} onChange={(e) => setQuantity(e.target.value)} /></label>
          <Button variant="outline" disabled={!editable} onClick={addLine}>Agregar línea</Button>
        </>}
      </section>}
      {lines.length > 0 && <section aria-label="Líneas de la recepción" className="space-y-2">
        <ul className="text-sm space-y-1">{lines.map((l) => <li key={l.key}>{l.sku.code} · lote {l.lot_code}{l.isNew ? ' (nuevo)' : ''} · {l.expires_at === NO_CADUCA ? 'no caduca' : `vence ${l.expires_at}`}: {l.quantity} {l.sku.unit} <Button variant="outline" disabled={!editable} aria-label={`Quitar ${l.lot_code}`} onClick={() => setLines(lines.filter((x) => x.key !== l.key))}>Quitar</Button></li>)}</ul>
        <label className="block text-sm">Referencia del documento de entrada (obligatoria)<Input aria-label="Referencia de la recepción" value={reference} disabled={!editable} onChange={(e) => setReference(e.target.value)} /></label>
        {stage === 'edit' && <Button disabled={busy} onClick={review}>Revisar resumen</Button>}
      </section>}
      {stage === 'review' && <section aria-label="Resumen de la recepción" className="rounded-md border p-3 space-y-2">
        <h3 className="font-semibold">Resumen de la recepción</h3>
        <p className="text-sm">Almacén {warehouse?.code} · referencia {reference.trim()}</p>
        <ul className="text-sm space-y-1">{lines.map((l) => <li key={l.key}>{l.sku.code} · lote {l.lot_code}{l.isNew ? ' (nuevo)' : ''} · {l.expires_at === NO_CADUCA ? 'no caduca' : `vence ${l.expires_at}`}: {l.quantity} {l.sku.unit}</li>)}</ul>
        <ul className="text-sm space-y-1">{skuTotals.map((t) => <li key={t.id} data-total="sku">Total {t.code}: {t.total} {t.unit}</li>)}</ul>
        <p className="text-sm">Los totales son por material; no se suman materiales ni unidades distintas.</p>
        <div className="flex flex-wrap gap-2"><Button disabled={busy} onClick={confirm}>Confirmar recepción</Button><Button variant="outline" disabled={busy} onClick={() => setStage('edit')}>Volver a editar</Button></div>
      </section>}
    </section>}

    {receipt && <section aria-label="Comprobante de recepción" className="rounded-md border p-3 space-y-2">
      <h3 className="font-semibold">Comprobante de recepción</h3>
      <dl className="grid gap-1 sm:grid-cols-2 text-sm">
        <div><dt>Recepción</dt><dd className="break-all" data-field="reception">{receipt.reception_id}</dd></div>
        <div><dt>Operación</dt><dd className="break-all">{receipt.operation_id}</dd></div>
        <div><dt>Recibió</dt><dd>{receipt.actor.display_name}</dd></div>
        <div><dt>Fecha e instante</dt><dd>{when(receipt.received_at)} · fecha del laboratorio {receipt.lab_date}</dd></div>
        <div><dt>Almacén</dt><dd>{receipt.warehouse.code} · {receipt.warehouse.display_name}</dd></div>
        <div><dt>Referencia</dt><dd>{receipt.reference}</dd></div>
      </dl>
      <table className="w-full text-sm" aria-label="Líneas del comprobante de recepción"><thead><tr className="text-left"><th>Material</th><th>Lote</th><th>Vence</th><th>Cantidad</th><th>Movimiento</th></tr></thead>
        <tbody>{receipt.lines.map((l) => <tr key={l.movement_id} className="border-t"><td>{l.sku_code}</td><td>{l.lot_code}{l.lot_created ? ' (creado)' : ''}</td><td>{caducidad(l.lot_expires_at)}</td><td>{l.quantity} {l.unit}</td><td className="break-all text-xs">{l.movement_id}</td></tr>)}</tbody></table>
      <Evidencias entidad="recepcion" id={receipt.reception_id} puedeSubir={canReceive} />
      <Button variant="outline" onClick={() => setReceipt(null)}>Cerrar comprobante</Button>
    </section>}

    {canRead && <section aria-label="Recepciones registradas" className="space-y-2">
      <h3 className="font-semibold">Recepciones registradas</h3>
      {!receptions.items.length ? <p>No hay recepciones registradas.</p> : <ul className="text-sm space-y-1">{receptions.items.map((r) => <li key={r.reception_id}>
        <Button variant="outline" disabled={busy} aria-label={`Ver recepción ${r.reference}`} onClick={() => showReceipt(r.reception_id)}>Ver</Button> {when(r.received_at)} · {r.reference} · {r.warehouse_code} · {r.actor_name} · {r.lines} línea(s)</li>)}</ul>}
      {receptions.next_cursor && <Button variant="outline" disabled={busy} onClick={moreReceptions}>Cargar recepciones anteriores</Button>}
    </section>}

    {canRead && <section aria-label="Historial de movimientos" className="space-y-2">
      <h3 className="font-semibold">Historial de movimientos {sku ? `de ${sku.code}` : ''}</h3>
      <div className="flex flex-wrap items-end gap-2 text-sm">
        <label>Almacén<select aria-label="Almacén del historial" className="rounded-md border px-3 py-2" value={histWh} onChange={(e) => setHistWh(e.target.value)}>
          <option value="">Todos los almacenes</option>{(catalog?.warehouses || []).map((w) => <option key={w.warehouse_id} value={w.warehouse_id}>{w.code}</option>)}
        </select></label>
        <label>Desde<Input type="date" aria-label="Historial desde" value={range.desde} onChange={(e) => setRange({ ...range, desde: e.target.value })} /></label>
        <label>Hasta<Input type="date" aria-label="Historial hasta" value={range.hasta} onChange={(e) => setRange({ ...range, hasta: e.target.value })} /></label>
        <Button variant="outline" disabled={!sku} onClick={() => loadHistory(false)}>Consultar historial</Button>
      </div>
      <p className="text-xs">Los días se interpretan en la zona del laboratorio (America/Mexico_City) e incluyen el día completo de Hasta.</p>
      {history && history.key === histKey && <>
        <p className="text-sm" data-field="history-filters">Mostrando: {history.label.code} · {history.label.warehouse}{history.label.desde || history.label.hasta ? ` · días ${history.label.desde || 'inicio'} a ${history.label.hasta || 'hoy'}` : ''}</p>
        {!history.items.length ? <p>Sin movimientos en este filtro.</p> : <table className="w-full text-sm" aria-label="Movimientos"><thead><tr className="text-left"><th>Fecha</th><th>Tipo</th><th>Sentido</th><th>Lote</th><th>Almacén</th><th>Cantidad</th><th>Referencia u orden</th></tr></thead>
          <tbody>{history.items.map((m) => <tr key={m.movement_id} className="border-t" data-direction={m.direction} data-movement-id={m.movement_id}><td>{when(m.occurred_at)}</td><td>{m.movement_type}</td><td>{m.direction === 'entrada' ? 'Entrada' : 'Salida'}</td><td>{m.lot_code}</td><td>{m.warehouse_code}</td><td>{m.quantity} {m.unit}</td><td className="break-all text-xs">{m.reference || m.order_id || ''}</td></tr>)}</tbody></table>}
        {history.next_cursor && <Button variant="outline" data-paginator="historial" disabled={histLoadingKey === histKey} aria-busy={histLoadingKey === histKey} onClick={() => loadHistory(true)}>{histLoadingKey === histKey ? 'Cargando movimientos…' : 'Cargar movimientos anteriores'}</Button>}
      </>}
    </section>}
  </section>;
}
