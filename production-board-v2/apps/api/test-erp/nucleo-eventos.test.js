import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {pagosYCostos, owner, sesion, nuevaApp, cliente, capturarOrden, aprobarOrden, config, USERS, ALMACEN_PRINCIPAL} from './helpers.js';
import {createDispatcher, defaultConsumers} from '../src/dispatcher.js';
import {stateTokenSql, MAX_RESPONSE_BYTES} from '../src/event-queries.js';
import {poolRuntime} from '../src/conexiones.js';

// Consultas de cuarentena de eventos (Incremento I) sobre PostgreSQL real, portadas de la suite heredada
// (test/event-queries.test.js, pruebas A–H) al perfil erp:
//  · Órdenes reales: alta v2 por Recepción (capturarOrden). D1 (David, 2026-10-04): la reserva nace al APROBAR, así que las
//    órdenes cuyas reservas se consultan se aprueban (Coordinación) antes de que el consumidor dirigido procese su evento.
//  · Actores sin usuarios, roles ni concesiones insertados a mano: quien resuelve (solo inventario.resolver, sin leer ni recibir)
//    y quien lee y recibe sin resolver son usuarios sembrados con un rol de la prueba creado y asignado con los comandos reales
//    de Configuración (definirRol, asignarRol), que se retira al terminar. El actor de nombre máximo es la cuenta de
//    Administración con su nombre propio cambiado por el comando real guardarPerfilPropio (máximo 160 caracteres en erp; se
//    restaura al terminar). El actor con inventario.resolver de alcance no laboratorio no existe en erp: ningún comando concede
//    alcances distintos de laboratorio.
//  · Fixtures del propietario solo sobre datos de la prueba (prefijo IQ-<tag>): eventos adicionales de sus órdenes y artículos
//    con textos fuera de contrato que ningún comando admite. El despachador solo se ejecuta DIRIGIDO a esos eventos.
//  · D18 (perfil erp): la consulta de recepción añade no_expiry por artículo; la comparación con PostgreSQL lo calcula aparte.
let app, appSurtido, http;
const S = {};
const runtime = poolRuntime(config, {max: 4});
const L = config.labId, W = ALMACEN_PRINCIPAL;
const TAG = 'IQ-' + randomUUID().slice(0, 8);
const FIJA = 'fija · EJEMPLO SINTÉTICO', REMOVIBLE = 'removible · EJEMPLO SINTÉTICO';
const FORBIDDEN = ['SELECT * FROM users', 'Object.<anonymous>', 'sintetico-secreto-123', '<img', 'duplicate key value', 'iq_pkey', '/srv/app.js'];
const PAD = ['\u0001', '\u001f', '"', '\\', '€', 'ñ', '\u0007'];
const worst = (prefix, n) => {let s = prefix, i = 0; while (s.length < n) s += PAD[i++ % PAD.length]; return s;};
// Nombre visible máximo que admite erp (guardarPerfilPropio y self_set_display_name: 1 a 160); la proyección admite hasta 200.
const NOMBRE_MAXIMO = 160;
const BYTES = {};
const measure = (section, r) => {BYTES[section] = Math.max(BYTES[section] ?? 0, r.bytes); assert.ok(r.bytes <= MAX_RESPONSE_BYTES, `${section}: ${r.bytes} bytes`);};
let resolver, noPerm, bigActor, plainSku, perfilOriginal = null;
const asignados = [];
const fx = {};

async function get(user, url, on = app) {
  const r = await on.inject({url, headers: user ? {cookie: `innovatech_session=${user.token}`} : {}});
  return {status: r.statusCode, body: r.body, bytes: r.rawPayload.length, json: () => JSON.parse(r.body)};
}
const clean = (r, where) => {for (const f of FORBIDDEN) assert.ok(!r.body.includes(f), `${where}: contiene "${f}"`);};
async function pages(user, url, {limit, max = 200} = {}) {
  const all = [], responses = []; let cursor = null, n = 0;
  do {
    const r = await get(user, `${url}${url.includes('?') ? '&' : '?'}limit=${limit}${cursor ? `&cursor=${cursor}` : ''}`);
    assert.equal(r.status, 200, r.body); responses.push(r);
    const j = r.json(); all.push(...j.items); cursor = j.next_cursor;
    if (cursor) assert.ok(j.items.length > 0, 'una página con cursor siguiente nunca está vacía');
    assert.ok(++n <= max, 'demasiadas páginas');
  } while (cursor);
  return {all, responses};
}
// Orden real (alta v2) con los trabajos indicados; aprobada (D1) salvo que se pida lo contrario. Devuelve su evento orden_enviada.
async function createOrder(variants, {aprobar = true} = {}) {
  const {orderId} = await capturarOrden(http, S.recepcion, {patient: 'PACIENTE SINTÉTICO ' + TAG, works: variants.map(variant => ({variant}))});
  if (aprobar) await aprobarOrden(http, S.coordinador, orderId);
  return (await owner.query("SELECT * FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND type='orden_enviada'", [L, orderId])).rows[0];
}
async function insertEvent(from, type, schema, content) {
  const id = randomUUID();
  await owner.query('INSERT INTO business_events(laboratory_id,id,order_id,actor_id,operation_id,type,revision,schema_version,content) VALUES($1,$2,$3,$4,$5,$6,1,$7,$8::jsonb)',
    [L, id, from.order_id, from.actor_id, from.operation_id, type, schema, JSON.stringify(content)]);
  return id;
}
async function dispatch(ids, opts = {}) {
  const errors = [];
  const d = createDispatcher(runtime, config, {eventIds: ids, batch: ids.length, onError: e => errors.push(e), ...opts});
  const summary = await d.tick();
  return {summary, errors};
}
const failing = (text, type = 'orden_enviada') => ({[type]: [{name: 'iq_fail', handle: async () => {throw new Error(text);}}]});
async function quarantine(ids, text, type) {const {summary} = await dispatch(ids, {maxAttempts: 1, ...(text ? {consumers: failing(text, type)} : {})}); assert.equal(summary.quarantined, ids.length, JSON.stringify(summary));}
// III-A: autorización con contrato 2. El fixture pone el evento en cuarentena con un error admitido si no lo está (el
// contrato 2 lo exige) y usa el token vigente de la definición SQL única.
async function authorize(user, eventId, demand, reason) {
  if (!(await eventRow(eventId)).quarantined_at) await quarantine([eventId], 'DEMANDA_CRITICA_VACIA: fixture IQ (preparación de cuarentena)');
  const token = (await owner.query(`SELECT ${stateTokenSql('e')} AS t FROM business_events e WHERE e.laboratory_id=$1 AND e.id=$2`, [L, eventId])).rows[0].t;
  const r = await app.inject({method: 'POST', url: '/api/v1/inventario/resoluciones', headers: {cookie: `innovatech_session=${user.token}`, origin: config.origin, 'x-csrf-token': user.csrf,
    'idempotency-key': randomUUID()}, payload: {contract_version: '2', event_id: eventId, expected_state_token: token, authorized_demand: demand, reason}});
  assert.equal(r.statusCode, 200, r.body); return r.json();
}
const eventRow = async id => (await owner.query('SELECT * FROM business_events WHERE laboratory_id=$1 AND id=$2', [L, id])).rows[0];
async function sku(code, name, unit) {
  const id = randomUUID();
  await owner.query('INSERT INTO skus(laboratory_id,id,code,display_name,unit,synthetic) VALUES($1,$2,$3,$4,$5,true)', [L, id, code, name, unit]);
  return {id, code, name, unit};
}
// Snapshot crítico sin demanda a partir del trabajo fija de una orden real (misma forma que CI14).
const criticalContent = base => ({...base.content, demand: [{...base.content.demand[0], lines: [], recipe_version: null, warnings: ['empty_recipe_detected']}]});
// Rol de la prueba (comando real definirRol) asignado a un usuario sembrado (comando real asignarRol); se retira en after().
async function conRol(userKey, label, permisos) {
  const r = await http.post(S.admin, '/api/v1/configuracion/roles', {label: `${label} · ${TAG}`, permisos});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const a = await http.post(S.admin, `/api/v1/configuracion/usuarios/${USERS[userKey]}/roles`, {role_id: r.body.role_id, miembro: true});
  assert.equal(a.status, 200, JSON.stringify(a.body));
  asignados.push({user: USERS[userKey], role: r.body.role_id});
  return sesion(userKey);
}
async function perfilPropio(s, display_name, actual) {
  const r = await http.post(s, '/api/v1/cuenta/perfil', {expected_revision: actual.revision, display_name, position: actual.position, phone: actual.phone, contact_email: actual.contact_email});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return {...actual, revision: r.body.revision};
}

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  appSurtido = await nuevaApp({eventStates: {consumers: {...defaultConsumers, material_surtido: [{name: 'iq_m', handle: async () => ({})}]}}});
  for (const u of ['admin', 'recepcion', 'coordinador']) S[u] = await sesion(u);
  // Recepción ya no trae «Pagos y costos» de fábrica (David, 2026-12-08): esta prueba se lo da como lo haría el administrador.
  await pagosYCostos(http, S.admin, ['recepcion']);
  // Logística no tiene permisos de Inventarios: con el rol de la prueba solo resuelve. El Técnico ya lee Inventarios: con el rol
  // de la prueba también recibe, y no resuelve.
  resolver = await conRol('logistica', 'Resolver cuarentena (prueba)', ['inventario.resolver']);
  noPerm = await conRol('tecnico', 'Leer y recibir inventario (prueba)', ['inventario.leer', 'inventario.recibir']);
  bigActor = S.admin;
  const cuenta = (await http.get(S.admin, '/api/v1/cuenta')).body;
  perfilOriginal = {display_name: cuenta.display_name, ...cuenta.perfil};
  perfilOriginal.revision = (await perfilPropio(S.admin, worst('ADMIN MÁXIMO ' + TAG + ' ', NOMBRE_MAXIMO), perfilOriginal)).revision;
  plainSku = await sku(`SKU-${TAG}-PLAIN`, 'Material fixture cuarentena · SINTÉTICO', 'g');
  // Procesado: orden real con un trabajo fija, procesada por el consumidor real dirigido.
  fx.base = await createOrder([FIJA]);
  assert.equal((await dispatch([fx.base.id])).summary.published, 1);
  // Orden real con 25 trabajos: 25+ reservas y 25 trabajos para paginar.
  fx.many = await createOrder(Array.from({length: 25}, () => REMOVIBLE));
  assert.equal((await dispatch([fx.many.id])).summary.published, 1);
});
after(async () => {
  await pagosYCostos(http, S.admin, ['recepcion'], false);
  try {
    for (const a of asignados) {
      const r = await http.post(S.admin, `/api/v1/configuracion/usuarios/${a.user}/roles`, {role_id: a.role, miembro: false});
      assert.equal(r.status, 200, JSON.stringify(r.body));
    }
    if (perfilOriginal) await perfilPropio(S.admin, perfilOriginal.display_name, perfilOriginal);
  } finally {
    await app?.close(); await appSurtido?.close(); await owner.end(); await runtime.end();
  }
});

const eventRoutes = id => [`/api/v1/inventario/eventos/${id}`, `/api/v1/inventario/eventos/${id}/trabajos`, `/api/v1/inventario/eventos/${id}/trabajos/1/lineas`,
  `/api/v1/inventario/eventos/${id}/resoluciones`, `/api/v1/inventario/eventos/${id}/resoluciones/1/lineas`, `/api/v1/inventario/eventos/${id}/auditoria`, `/api/v1/inventario/eventos/${id}/reservas`];

test('A autorización: 401 sin sesión, 403 sin permiso sin revelar existencia, 404 con permiso; sin escrituras de negocio', async () => {
  const counts = async () => (await owner.query(`SELECT (SELECT count(*) FROM operations)::int o,(SELECT count(*) FROM event_resolutions)::int r,(SELECT count(*) FROM resume_audit)::int a,
    (SELECT count(*) FROM stock_reservations)::int s,(SELECT count(*) FROM event_deliveries)::int d,(SELECT count(*) FROM business_events)::int e,(SELECT count(*) FROM stock_movements)::int m,
    (SELECT ${stateTokenSql('b')} FROM business_events b WHERE b.laboratory_id=$1 AND b.id=$2) t`, [L, fx.base.id])).rows[0];
  const antes = await counts();
  const missing = randomUUID();
  const all = [...eventRoutes(fx.base.id), ...eventRoutes(missing), '/api/v1/inventario/eventos/cuarentena', '/api/v1/inventario/resoluciones/skus'];
  for (const url of all) {
    assert.equal((await get(null, url)).status, 401, url);
    // Sin el actor de alcance incorrecto (no constructible en erp): quien lee y recibe pero no resuelve.
    const r = await get(noPerm, url); assert.equal(r.status, 403, url); assert.equal(r.json().code, 'NO_AUTORIZADO');
  }
  // Mismo cuerpo (salvo request_id) exista o no el evento.
  const strip = r => {const j = r.json(); delete j.request_id; return j;};
  assert.deepEqual(strip(await get(noPerm, eventRoutes(fx.base.id)[0])), strip(await get(noPerm, eventRoutes(missing)[0])));
  for (const url of eventRoutes(missing)) {const r = await get(resolver, url); assert.equal(r.status, 404, url); assert.equal(r.json().code, 'EVENTO_INEXISTENTE');}
  assert.equal((await get(resolver, eventRoutes(fx.base.id)[0])).status, 200);
  assert.equal((await get(resolver, `/api/v1/inventario/eventos/${fx.base.id}?extra=1`)).status, 400);
  assert.equal((await get(resolver, '/api/v1/inventario/eventos/cuarentena?limit=51')).status, 400);
  assert.equal((await get(resolver, '/api/v1/inventario/eventos/no-uuid')).status, 400);
  assert.deepEqual(await counts(), antes, 'las consultas no escriben datos de negocio');
});

test('B estados: procesado, pendiente, reintento vencido, backoff, cuarentena, diferido según configuración y tipo desconocido', async () => {
  const copy = fx.base.content;
  const pending = await insertEvent(fx.base, 'orden_enviada', '2', copy);
  const backoff = await insertEvent(fx.base, 'orden_enviada', '2', copy);
  await dispatch([backoff], {consumers: failing('fallo IQ backoff'), maxAttempts: 5, backoffSeconds: 3600});
  const due = await insertEvent(fx.base, 'orden_enviada', '2', copy);
  await dispatch([due], {consumers: failing('fallo IQ vencido'), maxAttempts: 5, backoffSeconds: 0});
  const quarantined = await insertEvent(fx.base, 'orden_enviada', '2', copy);
  await quarantine([quarantined], 'fallo IQ cuarentena');
  const deferred = await insertEvent(fx.base, 'material_surtido', '1', {});
  const unknown = await insertEvent(fx.base, 'tipo_desconocido_iq', '1', {});
  const state = async (id, on = app) => {const r = await get(resolver, `/api/v1/inventario/eventos/${id}`, on); assert.equal(r.status, 200, r.body); return r.json().state;};
  assert.equal((await state(fx.base.id)).state, 'procesado');
  assert.equal((await state(pending)).state, 'pendiente');
  const d = await state(due); assert.equal(d.state, 'pendiente'); assert.equal(d.attempt_count, 1);
  const b = await state(backoff); assert.equal(b.state, 'backoff'); assert.match(b.next_attempt_at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/);
  const q = await state(quarantined); assert.equal(q.state, 'cuarentena'); assert.equal(q.next_attempt_at, null);
  assert.deepEqual(await state(deferred), {...(await state(deferred)), state: 'diferido', processor: {registered: false, deferred: true}});
  const withConsumer = await state(deferred, appSurtido); assert.equal(withConsumer.state, 'pendiente'); assert.deepEqual(withConsumer.processor, {registered: true, deferred: true});
  const u = await state(unknown); assert.equal(u.state, 'pendiente'); assert.deepEqual(u.processor, {registered: false, deferred: false});
  // Coherencia con las columnas en PostgreSQL.
  const row = await eventRow(quarantined); assert.ok(row.quarantined_at); assert.equal(row.published_at, null);
});

test('C proyección: catálogo por código, desconocido genérico, sufijos peligrosos nunca expuestos (bandeja, cabecera, auditoría) y evidencia intacta', async () => {
  const known = await insertEvent(fx.base, 'orden_enviada', '2', criticalContent(fx.base));
  await quarantine([known]);                                                     // consumidor REAL: DEMANDA_CRITICA_VACIA
  const unknown = await insertEvent(fx.base, 'orden_enviada', '2', criticalContent(fx.base));
  await quarantine([unknown], 'fallo libre IQ sin código');
  const texts = [`DEMANDA_CRITICA_VACIA: x'; SELECT * FROM users; --`, 'DEMANDA_CRITICA_VACIA: at Object.<anonymous> (/srv/app.js:1:1)', 'DEMANDA_CRITICA_VACIA: password=sintetico-secreto-123',
    '<img src=x onerror=alert(1)>', 'duplicate key value violates unique constraint "iq_pkey"'];
  const dangerous = [];
  for (const text of texts) {const id = await insertEvent(fx.base, 'orden_enviada', '2', criticalContent(fx.base)); await quarantine([id], text); dangerous.push(id);}
  const header = async id => {const r = await get(resolver, `/api/v1/inventario/eventos/${id}`); assert.equal(r.status, 200, r.body); clean(r, id); return r.json();};
  const k = await header(known);
  assert.deepEqual(k.error, {code: 'DEMANDA_CRITICA_VACIA', message: 'Un trabajo crítico no tiene demanda de material; requiere una resolución autorizada.'});
  assert.equal(k.snapshot.status, 'valido'); assert.equal(k.resolution_admitted, true);
  assert.equal((await header(unknown)).error.code, 'ERROR_NO_CLASIFICADO'); assert.equal((await header(unknown)).resolution_admitted, false);
  const codes = []; for (const id of dangerous) codes.push((await header(id)).error.code);
  assert.deepEqual(codes, ['DEMANDA_CRITICA_VACIA', 'DEMANDA_CRITICA_VACIA', 'DEMANDA_CRITICA_VACIA', 'ERROR_NO_CLASIFICADO', 'ERROR_NO_CLASIFICADO']);
  // Auditoría histórica con error crudo: autorización real (comando existente) sobre el evento peligroso.
  const target = dangerous[0];
  await authorize(resolver, target, [{work_id: fx.base.content.demand[0].work_id, lines: [{sku_id: plainSku.id, quantity: '1', unit: 'g'}]}], 'motivo IQ auditoría');
  const stored = (await owner.query('SELECT previous_last_error FROM resume_audit WHERE laboratory_id=$1 AND event_id=$2', [L, target])).rows[0].previous_last_error;
  assert.ok(stored.includes('SELECT * FROM users'), 'la evidencia almacenada conserva el texto original');
  const audit = await get(resolver, `/api/v1/inventario/eventos/${target}/auditoria`); clean(audit, 'auditoría');
  const [row] = audit.json().items; assert.equal(row.previous_error.code, 'DEMANDA_CRITICA_VACIA'); assert.ok(!('previous_last_error' in row));
  for (const id of dangerous.slice(1)) assert.ok((await eventRow(id)).last_error.length > 0, 'last_error no se reescribe');
  const {responses} = await pages(resolver, '/api/v1/inventario/eventos/cuarentena', {limit: 50});
  for (const r of responses) clean(r, 'bandeja');
  for (const id of [target, known]) for (const url of eventRoutes(id)) {const r = await get(resolver, url); assert.ok([200, 404].includes(r.status), `${url}: ${r.status}`); clean(r, url);}
});

test('D snapshots inválidos: cabecera consultable, secciones controladas, nunca 500 ni contenido crudo', async () => {
  const u = () => randomUUID();
  const contents = [null, [], 'texto', {}, {demand: null}, {demand: 'x'}, {demand: {}}, {demand: [1, 'a', null, [], {}], work_ids: []},
    {demand: [{work_id: 'no-uuid', category: 'otra', lines: null, warnings: 'x'}, {work_id: u(), category: 'fija', lines: 'x'}, {work_id: u(), category: 'fija'},
      {work_id: u(), category: 'fija', warnings: ['empty_recipe_detected', 'raro'], lines: [1, 's', null, [], {sku_id: 'bad', quantity: '1e5', unit: '', sku_code: 5, route_node: {}}, {sku_id: u(), quantity: '1', unit: 'g', sku_code: '<img src=x>'}]}]}];
  const ids = []; for (const c of contents) ids.push(await insertEvent(fx.base, 'orden_enviada', '2', c));
  await quarantine(ids);                                                           // consumidor REAL: SNAPSHOT_INCONSISTENTE
  const statuses = [];
  for (const [i, id] of ids.entries()) {
    const h = await get(resolver, `/api/v1/inventario/eventos/${id}`); statuses.push(h.status);
    assert.equal(h.status, 200, h.body); const j = h.json();
    assert.equal(j.snapshot.status, 'invalido', `contenido ${i}`); assert.equal(j.error.code, 'SNAPSHOT_INCONSISTENTE'); assert.equal(j.resolution_admitted, false);
    const w = await get(resolver, `/api/v1/inventario/eventos/${id}/trabajos`); statuses.push(w.status); assert.equal(w.status, 200, w.body);
    const wj = w.json();
    if (wj.demand_status === 'invalido') {assert.deepEqual(wj.items, []); assert.equal(wj.next_cursor, null); assert.equal(j.snapshot.works_total, null);}
    for (let o = 1; o <= (wj.works_total ?? 0) + 1; o++) {
      const l = await get(resolver, `/api/v1/inventario/eventos/${id}/trabajos/${o}/lineas`); statuses.push(l.status);
      assert.equal(l.status, o <= (wj.works_total ?? 0) ? 200 : 404, l.body);
    }
  }
  assert.ok(!statuses.includes(500));
  const last = ids.at(-1);
  const works = (await get(resolver, `/api/v1/inventario/eventos/${last}/trabajos`)).json();
  assert.equal(works.works_total, 4);
  assert.deepEqual(works.items.map(w => [w.work_id === null, w.category, w.lines_status, w.invalid_fields]), [
    [true, null, 'invalido', ['work_id', 'category', 'warnings', 'lines']], [false, 'fija', 'invalido', ['lines']], [false, 'fija', 'ausente', ['lines']], [false, 'fija', 'lista', []]]);
  assert.deepEqual([works.items[3].warnings, works.items[3].warnings_unrecognized], [['empty_recipe_detected'], 1]);
  const lines = (await get(resolver, `/api/v1/inventario/eventos/${last}/trabajos/4/lineas`)).json();
  assert.equal(lines.lines_total, 6);
  assert.deepEqual(lines.items.map(l => [l.element_status, l.invalid_fields]), [['invalido', ['elemento']], ['invalido', ['elemento']], ['invalido', ['elemento']], ['invalido', ['elemento']],
    ['objeto', ['sku_id', 'sku_code', 'quantity', 'route_node']], ['objeto', []]]);
  assert.equal(lines.items[4].unit, '', 'texto vacío permitido se devuelve tal cual, no se inventa');
  assert.equal(lines.items[5].sku_code, '<img src=x>', 'texto histórico dentro de contrato: dato literal (la interfaz lo mostrará como texto)');
  const odd = (await get(resolver, `/api/v1/inventario/eventos/${ids[7]}/trabajos`)).json();
  assert.deepEqual(odd.items.map(w => w.element_status), ['invalido', 'invalido', 'invalido', 'invalido', 'objeto']);
  const nullLines = (await get(resolver, `/api/v1/inventario/eventos/${last}/trabajos/1/lineas`)).json();
  assert.deepEqual([nullLines.lines_status, nullLines.items, nullLines.next_cursor], ['invalido', [], null]);
  assert.equal((await get(resolver, `/api/v1/inventario/eventos/${fx.base.id}/trabajos/1/lineas?limit=1`)).status, 200);
});

test('E paginación: identidad y orden contra PostgreSQL, cursores ligados, inserciones entre páginas según contrato, sin cortes', async () => {
  // Bandeja completa frente a PostgreSQL, con una cuarentena nueva entre páginas.
  const sqlQueue = async () => (await owner.query('SELECT id FROM business_events WHERE laboratory_id=$1 AND published_at IS NULL AND quarantined_at IS NOT NULL ORDER BY sequence DESC', [L])).rows.map(r => r.id);
  const stable = await sqlQueue();
  const first = (await get(resolver, '/api/v1/inventario/eventos/cuarentena?limit=7')).json();
  const late = await insertEvent(fx.base, 'orden_enviada', '2', fx.base.content); await quarantine([late], 'fallo IQ tardío');
  const seen = [...first.items]; let cursor = first.next_cursor;
  while (cursor) {const j = (await get(resolver, `/api/v1/inventario/eventos/cuarentena?limit=7&cursor=${cursor}`)).json(); seen.push(...j.items); cursor = j.next_cursor;}
  assert.deepEqual(seen.map(i => i.event_id), stable, 'continuación estable: sin duplicados ni saltos; lo nuevo no aparece');
  assert.equal((await get(resolver, '/api/v1/inventario/eventos/cuarentena?limit=1')).json().items[0].event_id, late, 'actualizar muestra lo recién añadido');
  // Trabajos y reservas de una orden real de 25 trabajos.
  const {all: works} = await pages(resolver, `/api/v1/inventario/eventos/${fx.many.id}/trabajos`, {limit: 10});
  assert.deepEqual(works.map(w => w.work_id), fx.many.content.demand.map(w => w.work_id)); assert.deepEqual(works.map(w => w.ordinal), works.map((_, i) => i + 1));
  const {all: reservas} = await pages(resolver, `/api/v1/inventario/eventos/${fx.many.id}/reservas`, {limit: 10});
  const sqlRes = (await owner.query(`SELECT r.id,r.quantity::text AS quantity FROM stock_reservations r JOIN works w ON (w.laboratory_id,w.id)=(r.laboratory_id,r.work_id)
    WHERE r.laboratory_id=$1 AND r.source_event_id=$2 ORDER BY w.position,r.sku_id,r.id`, [L, fx.many.id])).rows;
  assert.ok(sqlRes.length >= 25); assert.deepEqual(reservas.map(r => [r.reservation_id, r.quantity]), sqlRes.map(r => [r.id, r.quantity]));
  // Resoluciones y auditoría con una versión nueva entre páginas.
  const R = await insertEvent(fx.base, 'orden_enviada', '2', criticalContent(fx.base));
  const demand = [{work_id: fx.base.content.demand[0].work_id, lines: [{sku_id: plainSku.id, quantity: '1', unit: 'g'}]}];
  for (let i = 1; i <= 12; i++) await authorize(resolver, R, demand, `motivo IQ ${i}`);
  const v1 = (await get(resolver, `/api/v1/inventario/eventos/${R}/resoluciones?limit=5`)).json();
  const a1 = (await get(resolver, `/api/v1/inventario/eventos/${R}/auditoria?limit=5`)).json();
  const stableAudits = (await owner.query('SELECT id FROM resume_audit WHERE laboratory_id=$1 AND event_id=$2 ORDER BY created_at DESC,id DESC', [L, R])).rows.map(r => r.id);
  await authorize(resolver, R, demand, 'motivo IQ 13');
  const restV = [], restA = []; let cv = v1.next_cursor, ca = a1.next_cursor, tokenChanged = false;
  while (cv) {const j = (await get(resolver, `/api/v1/inventario/eventos/${R}/resoluciones?limit=5&cursor=${cv}`)).json(); restV.push(...j.items); cv = j.next_cursor; tokenChanged ||= j.state_token !== v1.state_token;}
  while (ca) {const j = (await get(resolver, `/api/v1/inventario/eventos/${R}/auditoria?limit=5&cursor=${ca}`)).json(); restA.push(...j.items); ca = j.next_cursor;}
  assert.deepEqual([...v1.items, ...restV].map(v => v.version), [12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
  assert.deepEqual([...a1.items, ...restA].map(a => a.audit_id), stableAudits);
  assert.ok(tokenChanged, 'el token de la página siguiente revela el cambio de estado');
  const fresh = (await get(resolver, `/api/v1/inventario/eventos/${R}/resoluciones?limit=1`)).json();
  assert.deepEqual([fresh.items[0].version, fresh.items[0].selected, fresh.selected_resolution_version], [13, true, 13]);
  // Cursores reutilizados en otro recurso, evento, trabajo, versión o filtro.
  const incompatible = async url => {const r = await get(resolver, url); assert.equal(r.status, 400, url); assert.equal(r.json().code, 'CURSOR_INCOMPATIBLE', url);};
  const queueCursor = (await get(resolver, '/api/v1/inventario/eventos/cuarentena?limit=1')).json().next_cursor;
  const worksCursor = (await get(resolver, `/api/v1/inventario/eventos/${fx.many.id}/trabajos?limit=1`)).json().next_cursor;
  const verCursor = (await get(resolver, `/api/v1/inventario/eventos/${R}/resoluciones?limit=1`)).json().next_cursor;
  await incompatible(`/api/v1/inventario/eventos/${fx.many.id}/trabajos?cursor=${queueCursor}`);
  await incompatible(`/api/v1/inventario/eventos/${R}/trabajos?cursor=${worksCursor}`);
  await incompatible(`/api/v1/inventario/eventos/${R}/auditoria?cursor=${verCursor}`);
  const skuCursor = (await get(resolver, '/api/v1/inventario/resoluciones/skus?q=SKU&limit=1')).json().next_cursor;
  await incompatible(`/api/v1/inventario/resoluciones/skus?q=SKU-${TAG}&cursor=${skuCursor}`);
  assert.equal((await get(resolver, '/api/v1/inventario/eventos/cuarentena?cursor=zzz')).json().code, 'CURSOR_INVALIDO');
  fx.R = R;
});

test('F tamaño real: páginas llenas con texto multibyte y escapable al máximo de contrato; bytes UTF-8 medidos; todo accesible sin truncar', async () => {
  const unit = worst('u', 100);
  const skus = []; for (let i = 0; i < 60; i++) skus.push(await sku(worst(`SKU-${TAG}-${String(i).padStart(2, '0')}-`, 100), worst(`Nombre ${i} `, 200), unit));
  const long = await sku(worst(`SKU-${TAG}-LARGO-`, 150), 'Nombre corto', 'g');
  // Evento con 50 líneas de tamaño máximo, sobre un trabajo real de una orden real (aprobada: D1).
  const bigOrder = await createOrder([REMOVIBLE]);
  assert.equal((await dispatch([bigOrder.id])).summary.published, 1);
  const wid = bigOrder.content.demand[0].work_id;
  const size = await insertEvent(bigOrder, 'orden_enviada', '2', {warehouse_id: W, work_ids: [wid], demand: [{work_id: wid, category: 'removible', warnings: [],
    lines: skus.slice(0, 50).map(s => ({sku_id: s.id, sku_code: s.code, quantity: '9999999999.9999', unit, per_unit: '9999999999.9999', route_node: worst('ruta ', 100)}))}]});
  const demand = [{work_id: wid, lines: skus.slice(0, 50).map(s => ({sku_id: s.id, quantity: '9999999999.9999', unit}))}];
  for (let i = 0; i < 20; i++) await authorize(bigActor, size, demand, worst(`Motivo ${i} `, 500));
  assert.equal((await dispatch([size])).summary.published, 1, 'el consumidor real procesa la versión seleccionada');
  // Tipos de evento al máximo de contrato (y uno fuera de contrato) en cuarentena.
  const typeMax = worst('tipo_iq_', 100), typeLong = worst('tipo_iq_largo_', 150), typed = [];
  for (let i = 0; i < 50; i++) typed.push(await insertEvent(bigOrder, typeMax, '1', {}));
  await quarantine(typed, 'fallo IQ tipo', typeMax);
  const outType = await insertEvent(bigOrder, typeLong, '1', {}); await quarantine([outType], 'fallo IQ tipo largo', typeLong);
  // Medición por sección con páginas llenas.
  const q1 = await get(resolver, '/api/v1/inventario/eventos/cuarentena?limit=50'); measure('bandeja', q1);
  assert.ok(q1.json().items.filter(i => i.type === typeMax).length >= 49);
  const outItem = q1.json().items.find(i => i.event_id === outType); assert.deepEqual([outItem.type, outItem.out_of_contract_fields], [null, ['type']]);
  const h = await get(resolver, `/api/v1/inventario/eventos/${size}`); measure('cabecera', h);
  assert.deepEqual([h.json().state.state, h.json().totals.resolutions, h.json().totals.reservations, h.json().deliveries[0].outcome.resolution_version], ['procesado', 20, 50, 20]);
  measure('trabajos', await get(resolver, `/api/v1/inventario/eventos/${fx.many.id}/trabajos?limit=50`));
  const lines = await pages(resolver, `/api/v1/inventario/eventos/${size}/trabajos/1/lineas`, {limit: 50}); lines.responses.forEach(r => measure('lineas_snapshot', r));
  assert.deepEqual(lines.all.map(l => [l.sku_id, l.sku_code, l.unit, l.route_node]), skus.slice(0, 50).map(s => [s.id, s.code, unit, worst('ruta ', 100)]), 'texto permitido completo, sin truncar');
  const lines20 = await pages(resolver, `/api/v1/inventario/eventos/${size}/trabajos/1/lineas`, {limit: 20});
  assert.equal(lines20.responses.length, 3); assert.deepEqual(lines20.all, lines.all, 'misma secuencia con páginas menores');
  const vers = await pages(resolver, `/api/v1/inventario/eventos/${size}/resoluciones`, {limit: 20}); vers.responses.forEach(r => measure('resoluciones', r));
  assert.equal(vers.all.length, 20); assert.equal(vers.all[0].reason, worst('Motivo 19 ', 500));
  // Nombre del actor al máximo que admite erp, completo (sin truncar) y con el texto exacto guardado en PostgreSQL.
  assert.equal(vers.all[0].authorized_by.display_name.length, NOMBRE_MAXIMO);
  assert.equal(vers.all[0].authorized_by.display_name, (await owner.query('SELECT display_name FROM users WHERE laboratory_id=$1 AND id=$2', [L, USERS.admin])).rows[0].display_name);
  const rl = await pages(resolver, `/api/v1/inventario/eventos/${size}/resoluciones/20/lineas`, {limit: 50}); rl.responses.forEach(r => measure('lineas_resolucion', r));
  assert.deepEqual(rl.all.map(l => [l.sku_id, l.quantity, l.unit]), demand[0].lines.map(l => [l.sku_id, l.quantity, l.unit]));
  const rl20 = await pages(resolver, `/api/v1/inventario/eventos/${size}/resoluciones/20/lineas`, {limit: 20});
  assert.equal(rl20.responses.length, 3); assert.deepEqual(rl20.all, rl.all);
  const au = await pages(resolver, `/api/v1/inventario/eventos/${size}/auditoria`, {limit: 20}); au.responses.forEach(r => measure('auditoria', r));
  assert.equal(au.all.length, 20); assert.equal(au.all.at(-1).previous_error.code, 'DEMANDA_CRITICA_VACIA');   // III-A: cada autorización parte de una cuarentena admitida
  const rs = await pages(resolver, `/api/v1/inventario/eventos/${size}/reservas`, {limit: 50}); rs.responses.forEach(r => measure('reservas', r));
  assert.equal(rs.all.length, 50); assert.ok(rs.all.every(r => r.unit === unit && r.sku_code.length === 100));
  const sk = await pages(resolver, `/api/v1/inventario/resoluciones/skus?q=SKU-${TAG}`, {limit: 50}); sk.responses.forEach(r => measure('skus', r));
  const sqlSkus = (await owner.query('SELECT id FROM skus WHERE laboratory_id=$1 AND active AND (code ILIKE $2 OR display_name ILIKE $2) ORDER BY code', [L, `%SKU-${TAG}%`])).rows.map(r => r.id);
  assert.deepEqual(sk.all.map(s => s.sku_id), sqlSkus, 'todos los SKU accesibles por páginas');
  const longItem = sk.all.find(s => s.sku_id === long.id); assert.deepEqual([longItem.code, longItem.out_of_contract_fields], [null, ['code']]);
  assert.equal((await owner.query('SELECT code FROM skus WHERE id=$1', [long.id])).rows[0].code, long.code, 'el dato histórico no se modifica');
  console.log(`# BYTES ${JSON.stringify(BYTES)}`);
});

test('G búsqueda de SKU: solo inventario.resolver, sin almacenes; la consulta de recepción conserva su contrato', async () => {
  const r = await get(resolver, `/api/v1/inventario/resoluciones/skus?q=SKU-${TAG}-PLAIN`);
  assert.equal(r.status, 200);
  assert.deepEqual(r.json(), {items: [{sku_id: plainSku.id, code: plainSku.code, name: plainSku.name, unit: 'g', out_of_contract_fields: []}], next_cursor: null});
  assert.equal((await get(noPerm, '/api/v1/inventario/resoluciones/skus?q=x')).status, 403, 'leer y recibir no bastan');
  assert.equal((await get(resolver, '/api/v1/inventario/recepcion/catalogo?q=x')).status, 403, 'resolver no obtiene acceso a recepción');
  const rec = await get(noPerm, `/api/v1/inventario/recepcion/catalogo?q=SKU-${TAG}&limit=5`);
  assert.equal(rec.status, 200); const j = rec.json();
  assert.deepEqual(Object.keys(j).sort(), ['next_cursor', 'skus', 'warehouses']);
  // D18: no_expiry = la categoría del artículo está en inventario.caducidad.categorias_sin_caducidad (configuración vigente).
  const catalogoSql = `SELECT s.id AS sku_id,s.code,s.display_name AS name,s.unit,EXISTS(SELECT 1 FROM inventory_sku_profiles p WHERE p.laboratory_id=s.laboratory_id AND p.sku_id=s.id
      AND p.category_code IN (SELECT jsonb_array_elements_text(v.payload->'categorias_sin_caducidad') FROM settings_current sc JOIN settings_versions v
        ON (v.laboratory_id,v.scope,v.revision)=(sc.laboratory_id,sc.scope,sc.revision) WHERE sc.laboratory_id=s.laboratory_id AND sc.scope='inventario.caducidad')) AS no_expiry
    FROM skus s WHERE s.laboratory_id=$1 AND s.active AND (s.code ILIKE $2 OR s.display_name ILIKE $2) ORDER BY s.code`;
  const sql = (await owner.query(`${catalogoSql} LIMIT 5`, [L, `%SKU-${TAG}%`])).rows;
  assert.deepEqual(j.skus, sql);
  // Deuda D1: el cursor de recepción dejó de ser el código en claro (los códigos no tienen máximo). Se exige su nueva
  // garantía: opaco, sin el código, y su continuación entrega exactamente lo siguiente.
  assert.ok(j.next_cursor && j.next_cursor !== sql.at(-1).code && !j.next_cursor.includes(TAG), 'cursor opaco');
  const next = (await get(noPerm, `/api/v1/inventario/recepcion/catalogo?q=SKU-${TAG}&limit=5&cursor=${encodeURIComponent(j.next_cursor)}`)).json();
  const sql2 = (await owner.query(`${catalogoSql} LIMIT 5 OFFSET 5`, [L, `%SKU-${TAG}%`])).rows;
  assert.deepEqual(next.skus, sql2, 'la página siguiente coincide con PostgreSQL');
  const plain = (await get(noPerm, `/api/v1/inventario/recepcion/catalogo?q=SKU-${TAG}-P&limit=5`)).json();
  assert.deepEqual(plain.skus.map(s => s.sku_id), [plainSku.id]);
});

test('H token de estado: estable, sensible a cambios y microsegundos, distinto por evento, independiente de la zona de sesión', async () => {
  const c = await owner.connect();
  try {
    const row = ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', randomUUID(), null, '2026-09-27T10:00:00.000001Z', null, 5, null, 'DEMANDA_CRITICA_VACIA: x'];
    const tok = async r => (await c.query(`SELECT ${stateTokenSql('a')} AS t FROM (VALUES ($1::uuid,$2::uuid,$3::timestamptz,$4::timestamptz,$5::timestamptz,$6::int,$7::int,$8::text))
      AS a(laboratory_id,id,published_at,quarantined_at,next_attempt_at,attempt_count,selected_resolution_version,last_error)`, r)).rows[0].t;
    await c.query("SET TIME ZONE 'UTC'"); const utc = await tok(row);
    await c.query("SET TIME ZONE 'Asia/Tokyo'"); assert.equal(await tok(row), utc, 'independiente de la zona');
    await c.query("SET TIME ZONE 'America/Mexico_City'"); assert.equal(await tok(row), utc);
    assert.match(utc, /^v1\.[0-9a-f]{64}$/);
    const variants = [[3, '2026-09-27T10:00:00Z'], [3, '2026-09-27T10:00:00.000002Z'], [4, '2026-09-27T10:00:00Z'], [5, 6], [6, 1], [7, 'otro'], [7, null], [2, '2026-09-27T10:00:00Z'], [1, randomUUID()]];
    const seen = new Set([utc]);
    for (const [i, v] of variants) {const r = [...row]; r[i] = v; const t = await tok(r); assert.ok(!seen.has(t), `campo ${i} → ${v}`); seen.add(t);}
    await c.query('RESET TIME ZONE');
  } finally {c.release();}
  // Por HTTP: mismo estado, mismo token; un intento nuevo lo cambia; eventos distintos difieren.
  const id = await insertEvent(fx.base, 'orden_enviada', '2', fx.base.content);
  await dispatch([id], {consumers: failing('fallo IQ token'), maxAttempts: 5, backoffSeconds: 0});
  const t1 = (await get(resolver, `/api/v1/inventario/eventos/${id}`)).json().state.state_token;
  assert.equal((await get(resolver, `/api/v1/inventario/eventos/${id}/trabajos`)).json().state_token, t1);
  await dispatch([id], {consumers: failing('fallo IQ token'), maxAttempts: 5, backoffSeconds: 0});
  const t2 = (await get(resolver, `/api/v1/inventario/eventos/${id}`)).json().state.state_token;
  assert.notEqual(t2, t1);
  assert.notEqual((await get(resolver, `/api/v1/inventario/eventos/${fx.base.id}`)).json().state.state_token, t2);
  const sql = (await owner.query(`SELECT ${stateTokenSql('e')} AS t FROM business_events e WHERE laboratory_id=$1 AND id=$2`, [L, id])).rows[0].t;
  assert.equal(sql, t2, 'misma definición en HTTP y en SQL');
});
