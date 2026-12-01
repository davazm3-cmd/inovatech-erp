import {test, describe, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID, createHash} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, capturarOrden, config, ALMACEN_PRINCIPAL} from './helpers.js';
import {createDispatcher} from '../src/dispatcher.js';
import {inventoryReservationConsumer, RESERVATION_CONSUMER} from '../src/inventory.js';
import {digest} from '../src/security.js';
import {canonical} from '../src/contracts.js';
import {poolRuntime} from '../src/conexiones.js';

// Porte al perfil erp de las pruebas heredadas de resoluciones de eventos en cuarentena (autorizarYReanudar, contrato 2) sobre
// PostgreSQL REAL, en cuatro bloques con el identificador de su archivo de origen:
//  · CI4 · test/resolution-closure.test.js: cierre persistente de intenciones de autorización (incremento IV).
//  · D2  · test/resolution-rejection-association.test.js: asociación verificable rechazo ↔ evento solicitado.
//  · H1  · test/resolution-sql-contract.test.js: contrato de validación de authorize_and_resume_v2 por SQL directo del runtime.
//  · AP  · test/resolution-v2.test.js: autorización protegida (contrato 2, T1-B).
// Dispatcher siempre DIRIGIDO por eventIds; carreras con conexiones independientes y barreras por bloqueos reales verificados en
// pg_stat_activity (solo de esta base: datname=current_database()); oráculos leídos desde otra conexión (owner).
// Adaptaciones al perfil erp:
//  · Alta v2 por Recepción (helpers.capturarOrden), variantes por su nombre visible: la «fija» heredada es «fija · EJEMPLO
//    SINTÉTICO» y la «removible», «removible · EJEMPLO SINTÉTICO» (mismas recetas sintéticas; la fija suma colorante).
//  · Quien resuelve: Administración y Almacén (roles sembrados con inventario.resolver de alcance laboratorio). «Sin permiso» es
//    Recepción; el «alcance incorrecto» heredado no es reproducible sin concesiones a mano (en erp los roles solo conceden alcance
//    laboratorio, migración 020): se sustituye por Coordinación, que tiene otros permisos de inventario pero no inventario.resolver.
//  · «Clave de otro comando»: el heredado usaba un alta de orden del mismo actor; aquí, una recepción real (recibirMaterial).
//  · D1: el consumidor detecta DEMANDA_CRITICA_VACIA antes de mirar la aprobación (src/inventory.js); donde la prueba exige que el
//    consumidor RESERVE se usa la costura reservarAlCapturar (estado previo a D1).
//  · Contrato 1 retirado (decisión de David, 2026-10-05): no se porta lo que solo reproducía o aceptaba el contrato 1 (AP-E en su
//    objeto). El cuerpo de cierre contract_version:'1' (resolutions.js) es vigente y se prueba.
let app, http, runtime, recepcion, a1, a2, sinPermiso, otroPermiso, sku;
const L = config.labId, W = ALMACEN_PRINCIPAL;
const TAG = 'NR-' + randomUUID().slice(0, 8);
const FIJA = 'fija · EJEMPLO SINTÉTICO', REMOVIBLE = 'removible · EJEMPLO SINTÉTICO';
// Estado previo a D1 (costura de prueba): el consumidor reserva al procesar aunque la orden no esté aprobada.
const RESERVA_AL_PROCESAR = {...config, reservarAlCapturar: true};
const MICRO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;

// ── Utilidades comunes ─────────────────────────────────────────────────────────────────────────────────────────────
const actor = async u => {const s = await sesion(u); return {...s, id: s.user};};
// Segunda sesión del MISMO actor: el hook onRequest renueva last_seen_at de la sesión usada, y esa fila la bloquea FOR SHARE la
// operación en curso; con otra sesión, la única espera posible es el bloqueo de intención (advisory).
const secondSession = u => actor(u.id);
const headers = (u, {csrf} = {}) => u ? {cookie: `innovatech_session=${u.token}`, origin: config.origin, 'x-csrf-token': csrf ?? u.csrf} : {origin: config.origin};
// Respuestas crudas: las comprobaciones de texto prohibido se hacen sobre el cuerpo tal como sale.
const res = r => ({status: r.statusCode, body: r.body, json: () => JSON.parse(r.body)});
const post = async (u, key, payload) => res(await app.inject({method: 'POST', url: '/api/v1/inventario/resoluciones', headers: {...headers(u), 'idempotency-key': key}, payload}));
const closeRaw = async (u, key, payload, opts) => res(await app.inject({method: 'POST', url: `/api/v1/inventario/resoluciones/operaciones/${key}/cerrar`, headers: headers(u, opts), payload}));
const recover = async (u, key) => res(await app.inject({url: `/api/v1/inventario/resoluciones/operaciones/${key}`, headers: {cookie: `innovatech_session=${u.token}`}}));
const get = async (u, url) => res(await app.inject({url, headers: {cookie: `innovatech_session=${u.token}`}}));
// Orden real (alta v2 por Recepción) y su evento orden_enviada.
async function order(variants) {
  const o = await capturarOrden(http, recepcion, {works: variants.map(variant => ({variant}))});
  return (await owner.query("SELECT * FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND type='orden_enviada'", [L, o.orderId])).rows[0];
}
async function dispatch(ids, opts = {}, cfg = config) {
  const errors = [];
  const summary = await createDispatcher(runtime, cfg, {eventIds: ids, batch: ids.length, onError: e => errors.push(e), ...opts}).tick();
  return {summary, errors};
}
const failing = (name, text) => ({orden_enviada: [{name, handle: async () => {throw new Error(text);}}]});
// Evento con un trabajo crítico sin demanda sobre una orden real (copia del evento de la orden con la fija vacía). `text`: error
// del fixture; sin él, el consumidor REAL produce DEMANDA_CRITICA_VACIA. `quarantine:false` lo deja pendiente.
async function criticalEvent({text, name = 'fixture_fail', quarantine = true} = {}) {
  const base = await order([FIJA]);
  {const d = await dispatch([base.id]); assert.equal(d.summary.published, 1, JSON.stringify(d.errors.map(e => e.message)));}
  const fija = {...base.content.demand[0], lines: [], recipe_version: null, warnings: ['empty_recipe_detected']};
  const id = randomUUID();
  await owner.query("INSERT INTO business_events(laboratory_id,id,order_id,actor_id,operation_id,type,revision,schema_version,content) VALUES($1,$2,$3,$4,$5,'orden_enviada',2,'2',$6)",
    [L, id, base.order_id, base.actor_id, base.operation_id, {...base.content, demand: [fija]}]);
  if (quarantine) assert.equal((await dispatch([id], {maxAttempts: 1, ...(text ? {consumers: failing(name, text)} : {})})).summary.quarantined, 1);
  return {id, workId: fija.work_id, order_id: base.order_id};
}
const tokenOf = async id => (await owner.query(`SELECT public.event_state_token(laboratory_id,id,published_at,quarantined_at,next_attempt_at,attempt_count,
  selected_resolution_version,last_error) t FROM business_events WHERE laboratory_id=$1 AND id=$2`, [L, id])).rows[0].t;
const op = async (u, key) => (await owner.query('SELECT command,status,http_status,result,request_hash FROM operations WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3',
  [L, u.id, key])).rows[0] ?? null;
const waitFor = async (fn, what, ms = 8000) => {
  const end = Date.now() + ms;
  for (;;) {const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('tiempo agotado: ' + what); await new Promise(r => setTimeout(r, 15));}
};
// Sesiones del runtime de ESTA base esperando un bloqueo.
const waiters = async () => (await owner.query(`SELECT pid,pg_blocking_pids(pid) AS by,wait_event_type AS wt,wait_event AS we FROM pg_stat_activity
  WHERE datname=current_database() AND usename='innovatech_api' AND wait_event_type='Lock'`)).rows;
// Operación real de otro comando (recibirMaterial) del actor con la clave indicada.
let lotes = 0;
async function recepcionCon(u, key) {
  const vence = (await owner.query("SELECT ((clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date+300)::text AS d")).rows[0].d;
  const r = await app.inject({method: 'POST', url: '/api/v1/inventario/recepciones', headers: {...headers(u), 'idempotency-key': key},
    payload: {contract_version: '1', warehouse_id: W, reference: `Otro comando ${TAG}`, lines: [{sku_id: sku['SKU-YESO-IV'].id,
      new_lot: {code: `LOTE-${TAG}-${++lotes}`, expires_at: vence}, quantity: '1'}]}});
  assert.equal(r.statusCode, 201, r.body);
  assert.equal((await op(u, key)).command, 'recibirMaterial');
}

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  runtime = poolRuntime(config, {max: 6});
  recepcion = await sesion('recepcion');
  a1 = await actor('admin'); a2 = await actor('almacen'); sinPermiso = await actor('recepcion'); otroPermiso = await actor('coordinador');
  sku = Object.fromEntries((await owner.query('SELECT code,id,unit FROM skus WHERE laboratory_id=$1', [L])).rows.map(r => [r.code, r]));
});
after(async () => {await app?.close(); await runtime?.end(); await owner.end();});

// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// CI4 · Cierre persistente de intenciones de autorización (incremento IV). Ninguna respuesta de negocio se fabrica: las
// operaciones pasan por el endpoint real y su COMMIT real; liberación de bloqueos en finally.
// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
describe('CI4 · cierre persistente de intenciones de autorización', () => {
  const shared = {};
  const close = closeRaw;
  const body = (ev, reason = 'cierre ' + TAG) => ({contract_version: '1', event_id: ev.id, reason});
  const QUARANTINE_TEXT = 'DEMANDA_CRITICA_VACIA: fixture CI4 (preparación de cuarentena)';
  const quarantine = async id => assert.equal((await dispatch([id], {maxAttempts: 1, consumers: failing('ci4_fail', QUARANTINE_TEXT)})).summary.quarantined, 1);
  const crit = () => criticalEvent({text: QUARANTINE_TEXT, name: 'ci4_fail'});
  const v2 = (ev, token, reason = 'autorización ' + TAG) => ({contract_version: '2', event_id: ev.id, expected_state_token: token,
    authorized_demand: [{work_id: ev.workId, lines: [{sku_id: sku['SKU-RESINA'].id, quantity: '1', unit: 'g'}]}], reason});
  async function authorize(u, ev) {
    if (!(await owner.query('SELECT quarantined_at FROM business_events WHERE laboratory_id=$1 AND id=$2', [L, ev.id])).rows[0].quarantined_at) await quarantine(ev.id);
    const r = await post(u, randomUUID(), v2(ev, await tokenOf(ev.id))); assert.equal(r.status, 200, r.body); return r.json();
  }
  const effects = async id => (await owner.query(`SELECT (SELECT count(*)::int FROM event_resolutions WHERE laboratory_id=$2 AND event_id=$1) resolutions,
    (SELECT count(*)::int FROM resume_audit WHERE laboratory_id=$2 AND event_id=$1) audits,
    (SELECT count(*)::int FROM stock_reservations WHERE laboratory_id=$2 AND source_event_id=$1) reservations,
    public.event_state_token(laboratory_id,id,published_at,quarantined_at,next_attempt_at,attempt_count,selected_resolution_version,last_error) token
    FROM business_events WHERE laboratory_id=$2 AND id=$1`, [id, L])).rows[0];
  const closures = async key => (await owner.query(`SELECT actor_id,event_id,reason,to_char(closed_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') closed_at
    FROM resolucion_intent_closures WHERE laboratory_id=$1 AND operation_id=$2 ORDER BY actor_id`, [L, key])).rows;
  const operation = op;

  test('CI4-01 cierre sin operación y recuperación como closed; el evento no cambia', async () => {
    const ev = await crit(); const antes = await effects(ev.id); const key = randomUUID();
    const r = await close(a1, key, body(ev, 'motivo original'));
    assert.equal(r.status, 200, r.body);
    const j = r.json(); assert.deepEqual(Object.keys(j).sort(), ['closed_at', 'event_id', 'operation_id', 'reason', 'status']);
    assert.deepEqual([j.status, j.operation_id, j.event_id, j.reason], ['closed', key, ev.id, 'motivo original']); assert.match(j.closed_at, MICRO);
    const g = await recover(a1, key); assert.equal(g.status, 200); assert.deepEqual(g.json(), j);
    assert.deepEqual(await closures(key), [{actor_id: a1.id, event_id: ev.id, reason: 'motivo original', closed_at: j.closed_at}]);
    assert.deepEqual(await effects(ev.id), antes, 'no modifica evento, selección, intentos, backoff, reservas ni auditorías');
    assert.equal(await operation(a1, key), null);
    shared.t1 = {ev, key, closed: j};
  });

  test('CI4-02 petición retenida antes del backend, cierre confirmado y entrega tardía: OPERACION_CERRADA estable y cero resoluciones', async () => {
    const ev = await crit(); const key = randomUUID();
    // Retención de transporte: la petición se construye con su token vigente y NO se envía hasta después del cierre.
    const held = v2(ev, await tokenOf(ev.id));
    assert.equal((await close(a1, key, body(ev))).json().status, 'closed');
    const late = await post(a1, key, held); assert.equal(late.status, 409, late.body); assert.equal(late.json().code, 'OPERACION_CERRADA');
    const again = await post(a1, key, held); assert.deepEqual([again.status, again.json().code], [409, 'OPERACION_CERRADA']);
    assert.equal(await operation(a1, key), null);
    const e = await effects(ev.id); assert.deepEqual([e.resolutions, e.audits], [0, 0]);
    console.log('CI4-02 retenido: cuerpo del POST v2 en el cliente; entregado tras el cierre →', late.json().code);
  });

  test('CI4-03 carrera: la operación gana el bloqueo y confirma; el cierre devuelve su resultado sin insertar cierre', async () => {
    const ev = await crit(); const key = randomUUID(); const payload = v2(ev, await tokenOf(ev.id));
    const holder = await owner.connect(); let pPost, pClose, chain;
    try {
      await holder.query('BEGIN'); await holder.query('SELECT 1 FROM business_events WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [L, ev.id]);
      const holderPid = (await holder.query('SELECT pg_backend_pid() p')).rows[0].p;
      pPost = post(a1, key, payload);
      const postPid = (await waitFor(async () => (await waiters()).find(w => w.by.includes(holderPid)), 'POST esperando al holder')).pid;
      pClose = close(await secondSession(a1), key, body(ev, 'cierre en carrera'));
      const closeW = await waitFor(async () => (await waiters()).find(w => w.by.includes(postPid)), 'cierre esperando a la operación');
      assert.equal(closeW.we, 'advisory', 'el cierre espera el bloqueo de intención de la operación');
      chain = {holder: holderPid, post: {pid: postPid, bloqueado_por: [holderPid]}, cierre: {pid: closeW.pid, bloqueado_por: closeW.by, espera: closeW.we}};
    } finally {await holder.query('ROLLBACK'); holder.release();}
    const [p, c] = await Promise.all([pPost, pClose]);
    assert.equal(p.status, 200, p.body); assert.equal(c.status, 200, c.body);
    assert.deepEqual(c.json(), {status: 'confirmed', http_status: 200, receipt: p.json()});
    assert.deepEqual(await closures(key), [], 'no se insertó cierre');
    const o = await operation(a1, key); assert.deepEqual([o.status, o.result.resolution_version], ['confirmed', 1]);
    assert.equal((await effects(ev.id)).resolutions, 1);
    console.log('CI4-03 carrera', JSON.stringify(chain), '→ operación confirmada, cierre devolvió confirmed; filas de cierre: 0');
    shared.t3 = {ev, key};
  });

  test('CI4-04 carrera: la operación toma el bloqueo pero revierte; el cierre gana después y la clave queda cerrada', async () => {
    const ev = await crit(); const key = randomUUID(); const payload = v2(ev, await tokenOf(ev.id)); const antes = await effects(ev.id);
    const holder = await owner.connect(); let pPost, pClose, chain;
    try {
      await holder.query('BEGIN'); await holder.query('SELECT 1 FROM business_events WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [L, ev.id]);
      const holderPid = (await holder.query('SELECT pg_backend_pid() p')).rows[0].p;
      pPost = post(a1, key, payload);
      const postPid = (await waitFor(async () => (await waiters()).find(w => w.by.includes(holderPid)), 'POST esperando al holder')).pid;
      pClose = close(await secondSession(a1), key, body(ev, 'cierre tras reversión'));
      const closeW = await waitFor(async () => (await waiters()).find(w => w.by.includes(postPid)), 'cierre esperando a la operación');
      assert.equal(closeW.we, 'advisory', 'el cierre espera el bloqueo de intención de la operación');
      chain = {holder: holderPid, post: {pid: postPid}, cierre: {pid: closeW.pid, bloqueado_por: closeW.by, espera: closeW.we}};
      // Reversión real de la operación: se cancela su sentencia en curso (PID concreto de esta base); runCommand revierte todo.
      assert.equal((await owner.query('SELECT pg_cancel_backend(pid) ok FROM pg_stat_activity WHERE pid=$1 AND datname=current_database()', [postPid])).rows[0].ok, true);
      const p = await pPost; assert.equal(p.status, 503, p.body); chain.post.respuesta = p.json().code;
    } finally {await holder.query('ROLLBACK'); holder.release();}   // la FK del cierre necesita la fila del evento libre
    const c = await pClose; assert.equal(c.status, 200, c.body); assert.equal(c.json().status, 'closed'); chain.cierre.respuesta = 'closed';
    assert.equal(await operation(a1, key), null, 'la operación revertida no dejó fila');
    assert.equal((await closures(key)).length, 1);
    assert.deepEqual(await effects(ev.id), antes, 'sin resolución, auditoría ni cambio de estado');
    const late = await post(a1, key, payload); assert.deepEqual([late.status, late.json().code], [409, 'OPERACION_CERRADA']);
    console.log('CI4-04 carrera', JSON.stringify(chain), '→ sin operación; 1 cierre; reintento de la clave: OPERACION_CERRADA');
  });

  test('CI4-05 dos cierres concurrentes de la misma intención: una fila y el mismo resultado persistido', async () => {
    const ev = await crit(); const key = randomUUID();
    const holder = await runtime.connect(); let pa, pb, chain;
    try {
      await holder.query('BEGIN'); await holder.query('SELECT public.intent_key_lock($1,$2,$3)', [L, a1.id, key]);
      const holderPid = (await holder.query('SELECT pg_backend_pid() p')).rows[0].p;
      pa = close(a1, key, body(ev, 'motivo A')); pb = close(a1, key, body(ev, 'motivo B'));
      const w = await waitFor(async () => {const r = (await waiters()).filter(x => x.pid !== holderPid); return r.length === 2 && r;}, 'dos cierres esperando el bloqueo de intención');
      chain = {holder: holderPid, cierres: w.map(x => ({pid: x.pid, bloqueado_por: x.by, espera: x.we}))};
      assert.ok(w.every(x => x.by.includes(holderPid) || w.some(y => x.by.includes(y.pid))), 'cadena enraizada en el holder');
    } finally {await holder.query('ROLLBACK'); holder.release();}
    const [a, b] = await Promise.all([pa, pb]);
    assert.equal(a.status, 200); assert.equal(b.status, 200); assert.deepEqual(a.json(), b.json());
    const rows = await closures(key); assert.equal(rows.length, 1); assert.equal(rows[0].reason, a.json().reason); assert.equal(rows[0].closed_at, a.json().closed_at);
    console.log('CI4-05 carrera', JSON.stringify(chain), '→ 1 fila; motivo persistido:', rows[0].reason);
  });

  test('CI4-06 repetición con motivo distinto conserva el primer motivo y la primera fecha; 10 respuesta perdida recuperada sin duplicar', async () => {
    const {ev, key, closed} = shared.t1;
    const again = await close(a1, key, body(ev, 'otro motivo')); assert.equal(again.status, 200); assert.deepEqual(again.json(), closed);
    assert.equal((await closures(key)).length, 1);
    // 10: respuesta del cierre perdida (no se lee) y consulta posterior.
    const ev2 = await crit(); const k = randomUUID();
    await close(a1, k, body(ev2, 'respuesta perdida'));
    const g = await recover(a1, k); assert.equal(g.json().status, 'closed');
    const r = await close(a1, k, body(ev2, 'repetido')); assert.deepEqual(r.json(), g.json()); assert.equal((await closures(k)).length, 1);
  });

  // Adaptada: la clave de «otro comando» es una recepción real del mismo actor (el heredado usaba un alta de orden).
  test('CI4-07 identidad: otro actor aislado; otro comando, otro evento y cierres de otra clase en conflicto estable', async () => {
    const {ev, key} = shared.t1;
    assert.deepEqual((await recover(a2, key)).json(), {status: 'unknown', operation_id: key, code: 'DESCONOCIDA_O_EN_CURSO'});
    const own2 = await close(a2, key, body(ev, 'motivo del actor 2')); assert.equal(own2.json().reason, 'motivo del actor 2');
    assert.deepEqual((await closures(key)).map(r => r.actor_id).sort(), [a1.id, a2.id].sort());
    assert.equal((await recover(a1, key)).json().reason, 'motivo original', 'el cierre del actor 1 no cambia');
    const k3 = randomUUID(); await recepcionCon(a1, k3);
    const oc = await close(a1, k3, body(ev)); assert.deepEqual([oc.status, oc.json().code], [409, 'OPERACION_REUTILIZADA']); assert.deepEqual(await closures(k3), []);
    const other = await crit();
    const oe = await close(a1, key, body(other)); assert.deepEqual([oe.status, oe.json().code], [409, 'EVENTO_INCONSISTENTE']);
    assert.equal((await closures(key)).find(r => r.actor_id === a1.id).event_id, ev.id);
    const ce = await close(a1, shared.t3.key, body(other)); assert.deepEqual([ce.status, ce.json().code], [409, 'EVENTO_INCONSISTENTE']);
    // Cierre de recepción y cierre de resolución sobre la misma clave: conflicto en ambos sentidos.
    const k4 = randomUUID();
    const rc = await app.inject({method: 'POST', url: `/api/v1/inventario/recepciones/intenciones/${k4}/cerrar`, headers: headers(a1), payload: {contract_version: '1', reason: 'recepción ' + TAG}});
    assert.equal(rc.statusCode, 200, rc.body); assert.equal(rc.json().status, 'closed');
    const x1 = await close(a1, k4, body(ev)); assert.deepEqual([x1.status, x1.json().code], [409, 'OPERACION_REUTILIZADA']);
    assert.deepEqual([(await recover(a1, k4)).status, (await recover(a1, k4)).json().code], [409, 'OPERACION_REUTILIZADA']);
    const x2 = await app.inject({method: 'POST', url: `/api/v1/inventario/recepciones/intenciones/${key}/cerrar`, headers: headers(a1), payload: {contract_version: '1', reason: 'x'}});
    assert.deepEqual([x2.statusCode, x2.json().code], [409, 'OPERACION_REUTILIZADA']);
    const x3 = await app.inject({method: 'POST', url: `/api/v1/inventario/surtidos/${key}/cerrar`, headers: headers(a1), payload: {contract_version: '1', order_id: ev.order_id, reason: 'x'}});
    assert.deepEqual([x3.statusCode, x3.json().code], [409, 'OPERACION_REUTILIZADA']);
    const counts = (await owner.query(`SELECT (SELECT count(*)::int FROM recepcion_intent_closures WHERE actor_id=$1 AND operation_id=$2) r,
      (SELECT count(*)::int FROM surtido_intent_closures WHERE actor_id=$1 AND operation_id=$2) s`, [a1.id, key])).rows[0];
    assert.deepEqual(counts, {r: 0, s: 0}, 'sin auditorías contradictorias');
  });

  // Adaptada: «sin permiso» es Recepción y el «alcance incorrecto» heredado (no reproducible en erp sin concesiones a mano) es
  // Coordinación, con permisos de inventario pero sin inventario.resolver.
  test('CI4-08 sin sesión, sin permiso, sin inventario.resolver (en lugar del alcance incorrecto), CSRF inválido, cuerpo inválido y evento inexistente: sin efectos', async () => {
    const ev = await crit(); const key = randomUUID(); const antes = await effects(ev.id);
    const cases = [['sin sesión', await close(null, key, body(ev)), 401, 'SESION_REQUERIDA'], ['sin permiso', await close(sinPermiso, key, body(ev)), 403, 'NO_AUTORIZADO'],
      ['otro permiso de inventario sin inventario.resolver', await close(otroPermiso, key, body(ev)), 403, 'NO_AUTORIZADO'],
      ['CSRF inválido', await close(a1, key, body(ev), {csrf: 'x'}), 403, 'CSRF_INVALIDO'],
      ['campo extra', await close(a1, key, {...body(ev), actor_id: a2.id}), 400, 'DATOS_INVALIDOS'],
      ['evento inexistente', await close(a1, key, {...body(ev), event_id: randomUUID()}), 404, 'EVENTO_INEXISTENTE']];
    for (const [name, r, status, code] of cases) {assert.equal(r.status, status, name + ': ' + r.body); assert.equal(r.json().code, code, name);}
    assert.equal((await recover(sinPermiso, key)).status, 403);
    assert.deepEqual(await closures(key), []); assert.deepEqual(await effects(ev.id), antes);
  });

  test('CI4-09 SQL directo como runtime: operación tras cierre, cierre con operación y cierre de otra clase rechazados; UPDATE y DELETE denegados; ACL', async () => {
    const acl = (await owner.query(`SELECT has_table_privilege('innovatech_api','public.resolucion_intent_closures','SELECT') sel,
      has_table_privilege('innovatech_api','public.resolucion_intent_closures','INSERT') ins,
      has_table_privilege('innovatech_api','public.resolucion_intent_closures','UPDATE') upd,has_table_privilege('innovatech_api','public.resolucion_intent_closures','DELETE') del,
      has_table_privilege('innovatech_api','public.resolucion_intent_closures','TRUNCATE') trunc,
      coalesce((SELECT bool_or(a.grantee=0) FROM pg_class k,aclexplode(k.relacl) a WHERE k.oid='public.resolucion_intent_closures'::regclass),false) table_public,
      coalesce((SELECT bool_or(a.grantee=0) FROM pg_proc p,aclexplode(p.proacl) a WHERE p.oid='public.guard_intent_exclusion()'::regprocedure),false) guard_public,
      has_function_privilege('innovatech_api','public.authorize_and_resume(uuid,uuid,uuid,uuid,jsonb,text)','EXECUTE') old_api,
      (SELECT count(*)::int FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.member WHERE r.rolname='innovatech_api') memberships`)).rows[0];
    assert.deepEqual(acl, {sel: true, ins: true, upd: false, del: false, trunc: false, table_public: false, guard_public: false, old_api: false, memberships: 0});
    console.log('CI4-09 ACL', JSON.stringify(acl));
    const {ev, key} = shared.t1;
    const attempt = async (sql, args) => {
      const c = await runtime.connect();
      try {await c.query('BEGIN'); await c.query(sql, args); return null;} catch (e) {return e.code;} finally {await c.query('ROLLBACK'); c.release();}
    };
    assert.equal(await attempt("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash) VALUES($1,$2,$3,'autorizarYReanudar','sql')", [L, a1.id, key]), 'P0C01');
    assert.equal(await attempt("INSERT INTO resolucion_intent_closures(laboratory_id,actor_id,operation_id,event_id,reason) VALUES($1,$2,$3,$4,'sql')", [L, a1.id, shared.t3.key, shared.t3.ev.id]), 'P0C02');
    const k = randomUUID(); await owner.query("INSERT INTO recepcion_intent_closures(laboratory_id,actor_id,operation_id,reason) VALUES($1,$2,$3,'recepción fixture CI4')", [L, a1.id, k]);
    assert.equal(await attempt("INSERT INTO resolucion_intent_closures(laboratory_id,actor_id,operation_id,event_id,reason) VALUES($1,$2,$3,$4,'sql')", [L, a1.id, k, ev.id]), 'P0C03');
    assert.equal(await attempt("UPDATE resolucion_intent_closures SET reason='x' WHERE operation_id=$1", [key]), '42501');
    assert.equal(await attempt('DELETE FROM resolucion_intent_closures WHERE operation_id=$1', [key]), '42501');
    await assert.rejects(owner.query("UPDATE resolucion_intent_closures SET reason='x' WHERE operation_id=$1", [key]), /immutable historical record/);
    assert.equal((await closures(key)).find(r => r.actor_id === a1.id).reason, 'motivo original');
  });

  test('CI4-11 fallo antes del COMMIT: otra conexión no ve el cierre y no queda nada tras el fallo', async () => {
    const ev = await crit(); const key = randomUUID();
    const c = await runtime.connect();
    try {
      await c.query('BEGIN'); await c.query('SELECT public.intent_key_lock($1,$2,$3)', [L, a1.id, key]);
      await c.query("INSERT INTO resolucion_intent_closures(laboratory_id,actor_id,operation_id,event_id,reason) VALUES($1,$2,$3,$4,'sin confirmar')", [L, a1.id, key, ev.id]);
      assert.deepEqual(await closures(key), [], 'otra conexión no ve la fila no confirmada');
      await assert.rejects(c.query('SELECT 1/0'), e => e.code === '22012');
    } finally {await c.query('ROLLBACK'); c.release();}
    assert.deepEqual(await closures(key), []); assert.equal((await recover(a1, key)).status, 202);
  });

  test('CI4-12 auditoría paginada con autorizaciones y cierres: tipos, identidades y orden contra PostgreSQL; cursor anterior rechazado', async () => {
    const ev = await crit();
    await authorize(a1, ev); await close(a1, randomUUID(), body(ev, 'cierre 1')); await close(a2, randomUUID(), body(ev, 'cierre 2'));
    await authorize(a2, ev); await close(a1, randomUUID(), body(ev, 'cierre 3')); await authorize(a1, ev); await close(a2, randomUUID(), body(ev, 'cierre 4'));
    const expected = (await owner.query(`SELECT kind,entry_id,actor_id::text FROM (
        SELECT 'autorizacion'::text kind,created_at at,id::text entry_id,actor_id FROM resume_audit WHERE laboratory_id=$1 AND event_id=$2
        UNION ALL SELECT 'cierre_intencion',closed_at,operation_id::text,actor_id FROM resolucion_intent_closures WHERE laboratory_id=$1 AND event_id=$2) x
      ORDER BY at DESC,kind COLLATE "C" DESC,entry_id COLLATE "C" DESC,actor_id DESC`, [L, ev.id])).rows.map(r => [r.kind, r.entry_id, r.actor_id]);
    const seen = []; let cursor = null, pages = 0;
    do {
      const r = await get(a1, `/api/v1/inventario/eventos/${ev.id}/auditoria?limit=3${cursor ? `&cursor=${cursor}` : ''}`); assert.equal(r.status, 200, r.body);
      const j = r.json(); seen.push(...j.items); cursor = j.next_cursor; pages++;
    } while (cursor);
    assert.deepEqual(seen.map(i => [i.kind, i.entry_id, i.actor.user_id]), expected);
    assert.equal(expected.filter(x => x[0] === 'cierre_intencion').length, 4); assert.equal(pages, 3);
    for (const i of seen.filter(x => x.kind === 'cierre_intencion')) {
      assert.deepEqual(Object.keys(i).sort(), ['actor', 'created_at', 'entry_id', 'kind', 'operation_id', 'out_of_contract_fields', 'reason']);
    }
    const h = (await get(a1, `/api/v1/inventario/eventos/${ev.id}`)).json(); assert.deepEqual([h.totals.audits, h.totals.closures], [3, 4]);
    const oldBind = createHash('sha256').update(JSON.stringify([L, 'auditoria', ev.id])).digest('base64url').slice(0, 32);
    const oldCursor = Buffer.from(JSON.stringify({v: 1, f: oldBind, p: {t: seen[0].created_at, i: seen[0].entry_id}})).toString('base64url');
    const old = await get(a1, `/api/v1/inventario/eventos/${ev.id}/auditoria?cursor=${oldCursor}`); assert.deepEqual([old.status, old.json().code], [400, 'CURSOR_INCOMPATIBLE']);
    console.log('CI4-12 auditoría', JSON.stringify({entradas: expected.length, paginas: pages, orden: expected.map(x => x[0])}));
  });

  test('CI4-13 cierres de recepción y surtido siguen bloqueando sus peticiones tardías', async () => {
    const k = randomUUID();
    const rc = await app.inject({method: 'POST', url: `/api/v1/inventario/recepciones/intenciones/${k}/cerrar`, headers: headers(a1), payload: {contract_version: '1', reason: 'cierre de recepción ' + TAG}});
    assert.equal(rc.json().status, 'closed');
    const late = await app.inject({method: 'POST', url: '/api/v1/inventario/recepciones', headers: {...headers(a1), 'idempotency-key': k},
      payload: {contract_version: '1', warehouse_id: W, reference: 'tardía ' + TAG, lines: [{sku_id: randomUUID(), lot_id: randomUUID(), quantity: '1'}]}});
    assert.deepEqual([late.statusCode, late.json().code], [409, 'OPERACION_CERRADA']);
    const ev = await crit(); const ks = randomUUID();
    const sc = await app.inject({method: 'POST', url: `/api/v1/inventario/surtidos/${ks}/cerrar`, headers: headers(a1), payload: {contract_version: '1', order_id: ev.order_id, reason: 'cierre de surtido ' + TAG}});
    assert.equal(sc.statusCode, 200, sc.body); assert.equal(sc.json().status, 'closed');
    const c = await runtime.connect();
    try {
      await c.query('BEGIN');
      await assert.rejects(c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash) VALUES($1,$2,$3,'surtirMaterial','x')", [L, a1.id, ks]), e => e.code === 'P0C01');
    } finally {await c.query('ROLLBACK'); c.release();}
  });

  test('CI4-14 autorización v2 y recuperación siguen conservando resultados y proyecciones', async () => {
    const ev = await crit(); const key = randomUUID(); const payload = v2(ev, await tokenOf(ev.id));
    const r = await post(a1, key, payload); assert.equal(r.status, 200, r.body); assert.ok(!r.body.includes('last_error'));
    assert.deepEqual((await post(a1, key, payload)).json(), r.json());
    assert.deepEqual((await recover(a1, key)).json(), {status: 'confirmed', http_status: 200, receipt: r.json()});
    const c = await close(a1, key, body(ev)); assert.deepEqual(c.json(), {status: 'confirmed', http_status: 200, receipt: r.json()});
    const stale = await post(a1, randomUUID(), payload); assert.equal(stale.json().code, 'ESTADO_CAMBIADO');
    const sc = await close(a1, stale.json().operation_id, body(ev)); assert.deepEqual([sc.json().status, sc.json().rejection.code], ['rejected', 'ESTADO_CAMBIADO']);
  });
});

// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// D2 · Asociación verificable entre un rechazo persistido de autorizarYReanudar y el evento solicitado. Los oráculos se leen
// directamente de PostgreSQL (operations, resolucion_intent_closures, event_resolutions), no de la proyección.
// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
describe('D2 · asociación rechazo ↔ evento solicitado', () => {
  const FORBIDDEN = ['DROP TABLE', 'SELECT * FROM users', 'sintetico-secreto-123', 'Object.<anonymous>'];
  const fx = {};
  let startedAt;
  const close = (u, key, eventId) => closeRaw(u, key, {contract_version: '1', event_id: eventId, reason: 'cierre ' + TAG});
  const clean = (body, where) => {for (const f of FORBIDDEN) assert.ok(!body.includes(f), `${where}: contiene «${f}»`);};
  const crit = () => criticalEvent({text: 'DEMANDA_CRITICA_VACIA: fixture D2', name: 'd2_fail'});
  // Cuerpo que el servidor rechaza por negocio (demanda inválida) y persiste como rechazo terminal.
  const badBody = async (ev, quantity = 'x;DROP TABLE users') => ({contract_version: '2', event_id: ev.id, expected_state_token: await tokenOf(ev.id),
    authorized_demand: [{work_id: ev.workId, lines: [{sku_id: sku['SKU-RESINA'].id, quantity, unit: 'g'}]}], reason: 'rechazo ' + TAG});
  const stored = op;
  const effects = async (id, key) => (await owner.query(`SELECT (SELECT count(*)::int FROM event_resolutions WHERE laboratory_id=$3 AND event_id=$1) r,
    (SELECT count(*)::int FROM resume_audit WHERE laboratory_id=$3 AND event_id=$1) a,
    (SELECT count(*)::int FROM resolucion_intent_closures WHERE laboratory_id=$3 AND operation_id=$2) c`, [id, key, L])).rows[0];
  const historicDigest = async () => (await owner.query(`SELECT count(*)::int n,md5(string_agg(operation_id::text||request_hash||result::text,'|' ORDER BY laboratory_id,actor_id,operation_id)) h
    FROM operations WHERE command='autorizarYReanudar' AND status='rejected' AND created_at<$1`, [startedAt])).rows[0];

  before(async () => {
    startedAt = (await owner.query('SELECT now() t')).rows[0].t;
    fx.historic = await historicDigest();
    fx.A = await crit(); fx.B = await crit();
  });

  test('D2-R reproducción: rechazo para A, recuperación y cierre de esa clave indicando B', async () => {
    const key = randomUUID(); const r = await post(a1, key, await badBody(fx.A));
    const row = await stored(a1, key), rec = await recover(a1, key), c = await close(a1, key, fx.B.id), eff = await effects(fx.B.id, key), effA = await effects(fx.A.id, key);
    const observed = {post: r.status, claves_guardadas: Object.keys(row.result).sort(), recuperacion: rec.json(), cierre_con_B: {status: c.status, body: c.json()}, cierres: eff.c,
      resoluciones_A: effA.r, resoluciones_B: eff.r};
    console.log('D2 observado', JSON.stringify(observed));
    assert.deepEqual([eff.c, effA.r, eff.r], [0, 0, 0], 'nunca hay cierre ni resolución: no es una autorización cruzada');
    assert.deepEqual([c.status, c.json().code], [409, 'EVENTO_INCONSISTENTE'], 'contrato D2: el cierre con otro evento es inconsistente');
  });

  test('D2-A nuevo rechazo persistido para A: event_id en base, POST, recuperación y replay', async () => {
    const key = randomUUID(), body = await badBody(fx.A);
    const r = await post(a1, key, body); assert.equal(r.status, 422, r.body);
    const row = await stored(a1, key);
    assert.deepEqual([row.status, row.http_status, row.result.code, row.result.event_id], ['rejected', 422, 'RESOLUCION_INCONSISTENTE', fx.A.id], 'asociación persistida desde el cuerpo validado');
    const expectedDto = {operation_id: key, code: 'RESOLUCION_INCONSISTENTE', message: 'La demanda autorizada no es válida para este evento.', requested_event_id: fx.A.id,
      event_association: 'registrada'};
    assert.deepEqual(r.json(), expectedDto);
    assert.deepEqual((await recover(a1, key)).json(), {status: 'rejected', http_status: 422, rejection: expectedDto});
    assert.deepEqual((await post(a1, key, body)).json(), expectedDto, 'replay');
    fx.rejected = {key, body, expectedDto};
  });

  test('D2-B cierre con el mismo evento: el rechazo original, cero cierres y operación intacta', async () => {
    const {key, expectedDto} = fx.rejected; const antes = await stored(a1, key);
    const c = await close(a1, key, fx.A.id); assert.equal(c.status, 200, c.body);
    assert.deepEqual(c.json(), {status: 'rejected', http_status: 422, rejection: expectedDto});
    assert.deepEqual(await stored(a1, key), antes); assert.deepEqual(await effects(fx.A.id, key), {r: 0, a: 0, c: 0});
  });

  test('D2-C cierre indicando otro evento: 409 EVENTO_INCONSISTENTE sin efectos', async () => {
    const {key} = fx.rejected; const antes = await stored(a1, key);
    const c = await close(a1, key, fx.B.id);
    assert.deepEqual([c.status, c.json().code], [409, 'EVENTO_INCONSISTENTE'], c.body);
    assert.deepEqual(await stored(a1, key), antes); assert.deepEqual(await effects(fx.B.id, key), {r: 0, a: 0, c: 0}); assert.deepEqual(await effects(fx.A.id, key), {r: 0, a: 0, c: 0});
  });

  test('D2-D replay concurrente: una operación y asociación estable', async () => {
    const key = randomUUID(), body = await badBody(fx.A);
    const [x, y] = await Promise.all([post(a1, key, body), post(a1, key, body)]);
    assert.deepEqual([x.status, y.status], [422, 422]); assert.deepEqual(x.json(), y.json());
    assert.equal((await owner.query('SELECT count(*)::int n FROM operations WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3', [L, a1.id, key])).rows[0].n, 1);
    assert.equal((await stored(a1, key)).result.event_id, fx.A.id);
  });

  test('D2-E misma clave con otro payload o evento: OPERACION_REUTILIZADA sin sustituir asociación ni resultado', async () => {
    const {key, body} = fx.rejected; const antes = await stored(a1, key);
    for (const other of [{...body, reason: 'otro motivo'}, {...(await badBody(fx.B))}]) {
      const r = await post(a1, key, other); assert.deepEqual([r.status, r.json().code], [409, 'OPERACION_REUTILIZADA']);
    }
    assert.deepEqual(await stored(a1, key), antes);
  });

  test('D2-F otro actor con la misma clave: aislamiento, no revela el rechazo ajeno', async () => {
    const {key} = fx.rejected;
    const g = await recover(a2, key); assert.deepEqual([g.status, g.json()], [202, {status: 'unknown', operation_id: key, code: 'DESCONOCIDA_O_EN_CURSO'}]);
    assert.ok(!g.body.includes('RESOLUCION_INCONSISTENTE'));
    assert.equal(await stored(a2, key), null);
  });

  test('D2-G rechazo histórico sin event_id: marcado no verificable; resultado y huella idénticos tras consultar, reproducir y pedir cierre', async () => {
    // Preparación owner con el formato EXACTO anterior a D2 (contrato 2): {code,message,operation_id}, sin event_id.
    const key = randomUUID(), body = {contract_version: '2', event_id: fx.A.id, expected_state_token: await tokenOf(fx.A.id), authorized_demand: [{work_id: fx.A.workId, lines: []}],
      reason: 'histórico ' + TAG};
    await owner.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result) VALUES($1,$2,$3,'autorizarYReanudar',$4,'rejected',422,$5)",
      [L, a1.id, key, digest(canonical({command: 'autorizarYReanudar', body})), {code: 'RESOLUCION_INCONSISTENTE', message: 'RESOLUCION_INCONSISTENTE: histórico', operation_id: key}]);
    const antes = await stored(a1, key);
    const dto = {operation_id: key, code: 'RESOLUCION_INCONSISTENTE', message: 'La demanda autorizada no es válida para este evento.', requested_event_id: null, event_association: 'no_verificable'};
    assert.deepEqual((await recover(a1, key)).json(), {status: 'rejected', http_status: 422, rejection: dto});
    assert.deepEqual((await post(a1, key, body)).json(), dto, 'replay histórico');
    for (const ev of [fx.A.id, fx.B.id]) {
      const c = await close(a1, key, ev); assert.deepEqual([c.status, c.json()], [200, {status: 'rejected', http_status: 422, rejection: dto}], 'no inventa ni toma el evento del cierre');
    }
    assert.deepEqual(await stored(a1, key), antes, 'resultado y huella intactos');
    assert.equal((await effects(fx.A.id, key)).c, 0, 'no se inserta un cierre para suplir el dato');
  });

  test('D2-H fallo técnico: ninguna operación ni asociación parcial visible desde otra conexión', async () => {
    const key = randomUUID(), body = await badBody(fx.A);
    const holder = await owner.connect(); let pending, pid;
    try {
      await holder.query('BEGIN'); await holder.query('SELECT 1 FROM business_events WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [L, fx.A.id]);
      const hp = (await holder.query('SELECT pg_backend_pid() p')).rows[0].p;
      pending = post(a1, key, body);
      pid = (await waitFor(async () => (await owner.query(`SELECT pid FROM pg_stat_activity WHERE datname=current_database() AND usename='innovatech_api'
        AND $1=ANY(pg_blocking_pids(pid))`, [hp])).rows[0]?.pid, 'POST bloqueado', 5000));
      assert.equal(await stored(a1, key), null, 'nada visible mientras la transacción está abierta');
      assert.equal((await owner.query('SELECT pg_cancel_backend(pid) ok FROM pg_stat_activity WHERE pid=$1 AND datname=current_database()', [pid])).rows[0].ok, true);
      const r = await pending; assert.equal(r.status, 503, r.body);
    } finally {await holder.query('ROLLBACK'); holder.release();}
    assert.equal(await stored(a1, key), null, 'sin operación rechazada ficticia');
    assert.deepEqual((await recover(a1, key)).json().status, 'unknown');
  });

  test('D2-I error crudo: nunca en POST, replay, recuperación ni cierre; evidencia almacenada intacta', async () => {
    const key = randomUUID(), body = await badBody(fx.A, 'x;DROP TABLE users');
    const bodies = [(await post(a1, key, body)).body, (await post(a1, key, body)).body, (await recover(a1, key)).body, (await close(a1, key, fx.A.id)).body,
      (await close(a1, key, fx.B.id)).body];
    bodies.forEach((b, i) => clean(b, 'respuesta ' + i));
    assert.ok((await stored(a1, key)).result.message.includes('DROP TABLE'), 'el mensaje original se conserva como evidencia');
  });

  test('D2-J confirmadas, unknown y closed conservan sus contratos', async () => {
    const ev = await crit(); const key = randomUUID();
    const body = {contract_version: '2', event_id: ev.id, expected_state_token: await tokenOf(ev.id),
      authorized_demand: [{work_id: ev.workId, lines: [{sku_id: sku['SKU-RESINA'].id, quantity: '1', unit: 'g'}]}], reason: 'confirmada ' + TAG};
    const ok = await post(a1, key, body); assert.equal(ok.status, 200, ok.body); assert.deepEqual(Object.keys(ok.json()).sort(), ['event_id', 'operation_id', 'previous', 'resolution_version']);
    assert.deepEqual((await close(a1, key, ev.id)).json(), {status: 'confirmed', http_status: 200, receipt: ok.json()});
    assert.deepEqual([(await close(a1, key, fx.B.id)).status], [409]);
    const unknown = randomUUID(); assert.equal((await recover(a1, unknown)).status, 202);
    const cl = await close(a1, unknown, fx.B.id); assert.equal(cl.json().status, 'closed'); assert.equal((await recover(a1, unknown)).json().status, 'closed');
  });

  test('D2-Z evidencia histórica anterior a la prueba intacta (rechazos de autorizarYReanudar)', async () => {
    assert.deepEqual(await historicDigest(), fx.historic);
    console.log('D2 históricos', JSON.stringify(fx.historic));
  });
});

// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// H1 · Contrato de validación de la ruta SQL accesible al runtime (authorize_and_resume_v2, 017), ejercido DIRECTAMENTE por SQL
// como rol runtime, sin pasar por JavaScript. Cada evento se prepara en cuarentena (consumidor de fixture dirigido) antes de
// validar. Cada rechazo se comprueba por código estable y por estado persistido leído desde otra conexión tras el ROLLBACK.
// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
describe('H1 · contrato SQL de authorize_and_resume_v2', () => {
  let otherOrderWork;
  async function quarantine(id) {
    const d = await dispatch([id], {maxAttempts: 1, consumers: failing('h1_fixture', 'DEMANDA_CRITICA_VACIA: fixture H1 (preparación de cuarentena)')});
    assert.equal(d.summary.quarantined, 1, 'preparación de cuarentena');
  }
  async function createEvent(variants, {prepare = true} = {}) {
    let ev = await order(variants);
    if (prepare) {await quarantine(ev.id); ev = (await owner.query('SELECT * FROM business_events WHERE laboratory_id=$1 AND id=$2', [L, ev.id])).rows[0];}
    return {...ev, byCategory: Object.fromEntries(ev.content.demand.map(w => [w.category, w]))};
  }
  // Evento adicional de una orden real con contenido manipulado (owner): ejercita la validación del snapshot en la función SQL
  // sin tocar el catálogo compartido.
  async function craftedEvent(base, content) {
    const id = randomUUID();
    await owner.query("INSERT INTO business_events(laboratory_id,id,order_id,actor_id,operation_id,type,revision,schema_version,content) VALUES($1,$2,$3,$4,$5,'orden_enviada',2,'2',$6)",
      [L, id, base.order_id, base.actor_id, base.operation_id, content]);
    await quarantine(id);
    return (await owner.query('SELECT * FROM business_events WHERE laboratory_id=$1 AND id=$2', [L, id])).rows[0];
  }
  const state = async id => (await owner.query(`SELECT (SELECT count(*)::int FROM event_resolutions WHERE laboratory_id=$2 AND event_id=$1) AS resolutions,
    (SELECT count(*)::int FROM resume_audit WHERE laboratory_id=$2 AND event_id=$1) AS audits,
    selected_resolution_version,attempt_count,last_error,quarantined_at,next_attempt_at,published_at FROM business_events WHERE laboratory_id=$2 AND id=$1`, [id, L])).rows[0];
  // Llamada SQL directa como runtime, con operación reservada por el propio runtime. Devuelve {ok,row} o {ok:false,error}; nunca
  // confirma un rechazo. `commit` confirma los aceptados.
  async function callSql(event, demand, {commit = false, actor: who = a1.id, reason = 'sql directo'} = {}) {
    const c = await runtime.connect();
    try {
      await c.query('BEGIN');
      const opId = randomUUID();
      await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash) VALUES($1,$2,$3,'autorizarYReanudar','x')", [L, who, opId]);
      try {
        const row = (await c.query('SELECT * FROM public.authorize_and_resume_v2($1,$2,$3,$4,$5::jsonb,$6)',
          [event.id, who, opId, await tokenOf(event.id), demand === undefined ? null : JSON.stringify(demand), reason])).rows[0];
        if (commit) {
          await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3", [L, who, opId]);
          await c.query('COMMIT');
        } else await c.query('ROLLBACK');
        return {ok: true, row};
      } catch (error) {await c.query('ROLLBACK'); return {ok: false, error};}
    } finally {c.release();}
  }
  async function expectReject(event, demand, code, detail, opts) {
    const antes = await state(event.id);
    const r = await callSql(event, demand, opts);
    assert.equal(r.ok, false, `debía rechazar: ${detail}`);
    assert.ok(r.error.message.startsWith(code + ':'), `${detail}: código esperado ${code}, obtenido "${r.error.message}"`);
    if (detail) assert.match(r.error.message, detail);
    assert.deepEqual(await state(event.id), antes, 'estado alterado tras rechazo');
  }
  const line = (over = {}) => ({sku_id: sku['SKU-ZIR-DISCO'].id, quantity: '1', unit: 'disco', ...over});
  const without = (obj, key) => {const o = {...obj}; delete o[key]; return o;};

  before(async () => {
    otherOrderWork = (await createEvent([FIJA], {prepare: false})).byCategory.fija.work_id;
  });

  test('H1-C1 una línea sin quantity se rechaza por SQL directo sin dejar efectos', async () => {
    const ev = await createEvent([FIJA]); const wid = ev.byCategory.fija.work_id;
    await expectReject(ev, [{work_id: wid, lines: [without(line(), 'quantity')]}], 'RESOLUCION_INCONSISTENTE', /quantity/);
  });

  test('H1 contenedor: SQL NULL, JSON null, objeto, array vacío', async () => {
    const ev = await createEvent([FIJA]);
    await expectReject(ev, undefined, 'RESOLUCION_INCONSISTENTE', /lista no vacía/);
    await expectReject(ev, null, 'RESOLUCION_INCONSISTENTE', /lista no vacía/);
    await expectReject(ev, {}, 'RESOLUCION_INCONSISTENTE', /lista no vacía/);
    await expectReject(ev, [], 'RESOLUCION_INCONSISTENTE', /lista no vacía/);
    await expectReject(ev, [null], 'RESOLUCION_INCONSISTENTE', /solo work_id .*y lines/);
    await expectReject(ev, ['x'], 'RESOLUCION_INCONSISTENTE', /solo work_id .*y lines/);
  });

  test('H1 trabajo: work_id ausente o nulo, lines ausente o nulo, repetido, ajeno, campo extra', async () => {
    const ev = await createEvent([FIJA]); const w = ev.byCategory.fija.work_id;
    await expectReject(ev, [{lines: [line()]}], 'RESOLUCION_INCONSISTENTE', /work_id/);
    await expectReject(ev, [{work_id: null, lines: [line()]}], 'RESOLUCION_INCONSISTENTE', /work_id/);
    await expectReject(ev, [{work_id: w}], 'RESOLUCION_INCONSISTENTE', /lines/);
    await expectReject(ev, [{work_id: w, lines: null}], 'RESOLUCION_INCONSISTENTE', /lines/);
    await expectReject(ev, [{work_id: w, lines: {}}], 'RESOLUCION_INCONSISTENTE', /lines/);
    await expectReject(ev, [{work_id: w, lines: [line()]}, {work_id: w, lines: [line()]}], 'RESOLUCION_INCONSISTENTE', /repetido/);
    await expectReject(ev, [{work_id: otherOrderWork, lines: [line()]}], 'RESOLUCION_INCONSISTENTE', /ajeno al evento/);
    await expectReject(ev, [{work_id: 'no-uuid', lines: [line()]}], 'RESOLUCION_INCONSISTENTE', /work_id inválido/);
    await expectReject(ev, [{work_id: w, category: 'servicios', lines: [line()]}], 'RESOLUCION_INCONSISTENTE', /solo work_id .*y lines/);
  });

  test('H1 línea: sku_id, quantity y unit ausentes o nulos; tipos incorrectos; campo extra', async () => {
    const ev = await createEvent([FIJA]); const w = ev.byCategory.fija.work_id;
    for (const key of ['sku_id', 'quantity', 'unit']) {
      await expectReject(ev, [{work_id: w, lines: [without(line(), key)]}], 'RESOLUCION_INCONSISTENTE', new RegExp(key));
      await expectReject(ev, [{work_id: w, lines: [line({[key]: null})]}], 'RESOLUCION_INCONSISTENTE', new RegExp(key));
    }
    await expectReject(ev, [{work_id: w, lines: [line({quantity: 1})]}], 'RESOLUCION_INCONSISTENTE', /quantity/);
    await expectReject(ev, [{work_id: w, lines: [line({unit: ''})]}], 'RESOLUCION_INCONSISTENTE', /unit/);
    await expectReject(ev, [{work_id: w, lines: [null]}], 'RESOLUCION_INCONSISTENTE', /línea/);
    await expectReject(ev, [{work_id: w, lines: [line({warehouse_id: randomUUID()})]}], 'RESOLUCION_INCONSISTENTE', /solo sku_id, quantity y unit/);
  });

  test('H1 decimal: cero, negativo, exponente, once enteros, cinco decimales, formatos ajenos', async () => {
    const ev = await createEvent([FIJA]); const w = ev.byCategory.fija.work_id;
    for (const q of ['0', '0.0000', '-1', '1e3', '1E3', '12345678901', '1.00001', '.5', '5.', '01', 'Infinity', 'NaN', '1,5', ' 1', '']) {
      await expectReject(ev, [{work_id: w, lines: [line({quantity: q})]}], 'RESOLUCION_INCONSISTENTE', /cantidad/);
    }
  });

  test('H1 identidad: SKU duplicado, inexistente o inactivo, unidad incompatible', async () => {
    const ev = await createEvent([FIJA]); const w = ev.byCategory.fija.work_id;
    await expectReject(ev, [{work_id: w, lines: [line(), line({quantity: '2'})]}], 'RESOLUCION_INCONSISTENTE', /repetido/);
    await expectReject(ev, [{work_id: w, lines: [line({sku_id: randomUUID()})]}], 'RESOLUCION_INCONSISTENTE', /inexistente/);
    await expectReject(ev, [{work_id: w, lines: [line({unit: 'g'})]}], 'RESOLUCION_INCONSISTENTE', /incompatible/);
  });

  test('H1 snapshot: conjuntos distintos, trabajo repetido, trabajo de otra orden, categoría inválida, almacén inválido, líneas sin cantidad', async () => {
    const base = await createEvent([FIJA]); const w = base.byCategory.fija;
    const ok = [{work_id: w.work_id, lines: [line()]}];
    const cases = [
      ['work_ids con un id de más', {...base.content, work_ids: [w.work_id, randomUUID()]}, /work_ids|demand/],
      ['demand con trabajo repetido', {...base.content, demand: [w, w]}, /repetido/],
      ['trabajo de otra orden', {...base.content, work_ids: [otherOrderWork], demand: [{...w, work_id: otherOrderWork}]}, /pertenec|orden/],
      ['categoría inválida', {...base.content, demand: [{...w, category: 'otra'}]}, /categor/],
      ['almacén inexistente', {...base.content, warehouse_id: randomUUID()}, /almac/i],
      ['almacén ausente', without(base.content, 'warehouse_id'), /warehouse_id|almac/i],
      ['línea del snapshot sin cantidad', {...base.content, demand: [{...w, lines: [without(w.lines[0], 'quantity')]}]}, /cantidad|quantity/],
      ['SKU repetido en el snapshot', {...base.content, demand: [{...w, lines: [w.lines[0], w.lines[0]]}]}, /repetido/],
      ['demand sin lines', {...base.content, demand: [without(w, 'lines')]}, /lines/],
    ];
    for (const [name, content, re] of cases) {
      const ev = await craftedEvent(base, content);
      const wanted = name === 'trabajo de otra orden' ? [{work_id: otherOrderWork, lines: [line()]}] : ok;
      await expectReject(ev, wanted, 'SNAPSHOT_INCONSISTENTE', re);
    }
  });

  // Adaptada (D1): el procesamiento de la versión reparada usa la costura reservarAlCapturar para que el consumidor reserve.
  test('H1 cobertura: crítico vacío sin reparación se rechaza; reparación válida y resolución parcial se aceptan y procesan', async () => {
    const base = await createEvent([FIJA, REMOVIBLE], {prepare: false});
    const fija = base.byCategory.fija, rem = base.byCategory.removible;
    const emptyFija = {...fija, lines: [], recipe_version: null, warnings: ['empty_recipe_detected']};
    const ev = await craftedEvent(base, {...base.content, demand: [emptyFija, rem]});
    await owner.query('UPDATE business_events SET published_at=now() WHERE laboratory_id=$1 AND id=$2', [L, base.id]);
    await expectReject(ev, [{work_id: rem.work_id, lines: [{sku_id: sku['SKU-RESINA'].id, quantity: '5', unit: 'g'}]}], 'RESOLUCION_INCONSISTENTE', /sigue sin demanda efectiva/);
    const repaired = await callSql(ev, [{work_id: fija.work_id, lines: [line({quantity: '2'})]}], {commit: true, reason: 'reparación'});
    assert.equal(repaired.ok, true, String(repaired.error?.message)); assert.equal(repaired.row.version, 1);
    const s = await state(ev.id); assert.equal(s.resolutions, 1); assert.equal(s.audits, 1); assert.equal(s.selected_resolution_version, 1);
    const d = await dispatch([ev.id], {batch: 1}, RESERVA_AL_PROCESAR);
    assert.equal(d.summary.published, 1, JSON.stringify(d.errors.map(e => e.message)));
    const rows = (await owner.query(`SELECT s.code,r.quantity::text AS quantity,r.work_id FROM stock_reservations r JOIN skus s ON (s.laboratory_id,s.id)=(r.laboratory_id,r.sku_id)
      WHERE r.laboratory_id=$1 AND r.source_event_id=$2 ORDER BY s.code`, [L, ev.id])).rows;
    assert.deepEqual(rows.map(x => [x.code, x.quantity, x.work_id]), [['SKU-RESINA', '20.0000', rem.work_id], ['SKU-ZIR-DISCO', '2.0000', fija.work_id]]);
  });

  test('H1 controles positivos de cantidad: "2", "2.0000", "0.0001", "9999999999.9999"', async () => {
    for (const q of ['2', '2.0000', '0.0001', '9999999999.9999']) {
      const ev = await createEvent([FIJA]);
      const r = await callSql(ev, [{work_id: ev.byCategory.fija.work_id, lines: [line({quantity: q})]}], {commit: true, reason: 'q=' + q});
      assert.equal(r.ok, true, q + ': ' + String(r.error?.message));
      const stored = (await owner.query("SELECT authorized_demand->0->'lines'->0->>'quantity' AS q FROM event_resolutions WHERE laboratory_id=$1 AND event_id=$2 AND version=1",
        [L, ev.id])).rows[0].q;
      assert.equal(stored, q);
    }
  });

  test('H1 ACL (017): el runtime no ejecuta la función 014 ni la ejecuta PUBLIC; solo authorize_and_resume_v2 y el token', async () => {
    const acl = (await owner.query(`SELECT has_function_privilege('innovatech_api','public.authorize_and_resume(uuid,uuid,uuid,uuid,jsonb,text)','EXECUTE') old_api,
      has_function_privilege('innovatech_api','public.authorize_and_resume_v2(uuid,uuid,uuid,text,jsonb,text)','EXECUTE') v2_api,
      has_function_privilege('innovatech_api','public.event_state_token(uuid,uuid,timestamptz,timestamptz,timestamptz,integer,integer,text)','EXECUTE') token_api,
      has_function_privilege('innovatech_api','public.validate_demand_line(uuid,jsonb,text,text,boolean)','EXECUTE') validator_api,
      coalesce((SELECT bool_or(a.grantee=0) FROM pg_proc p,aclexplode(p.proacl) a WHERE p.proname IN ('authorize_and_resume','authorize_and_resume_v2','validate_demand_line','event_state_token')
        AND p.pronamespace='public'::regnamespace),false) any_public`)).rows[0];
    assert.deepEqual(acl, {old_api: false, v2_api: true, token_api: true, validator_api: false, any_public: false});
    const ev = await createEvent([FIJA]);
    const c = await runtime.connect();
    try {
      await c.query('BEGIN'); const opId = randomUUID();
      await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash) VALUES($1,$2,$3,'autorizarYReanudar','x')", [L, a1.id, opId]);
      await assert.rejects(c.query('SELECT * FROM public.authorize_and_resume($1,$2,$3,$4,$5::jsonb,$6)', [L, ev.id, a1.id, opId, JSON.stringify([{work_id: ev.byCategory.fija.work_id,
        lines: [line()]}]), 'x']), e => e.code === '42501');
    } finally {await c.query('ROLLBACK'); c.release();}
    assert.equal((await state(ev.id)).resolutions, 0);
  });
});

// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// AP · Autorización protegida (contrato 2, T1-B). Sincronización por estado observado (pg_stat_activity, pg_blocking_pids),
// nunca por sleeps como evidencia.
// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
describe('AP · autorización protegida (contrato 2)', () => {
  const FORBIDDEN = ['SELECT * FROM users', 'sintetico-secreto-123', 'Object.<anonymous>', '/srv/app.js', 'DROP TABLE', 'last_error'];
  const DANGEROUS = "DEMANDA_CRITICA_VACIA: x'; SELECT * FROM users; -- password=sintetico-secreto-123 at Object.<anonymous> (/srv/app.js:1:1)";
  const clean = (body, where) => {for (const f of FORBIDDEN) assert.ok(!body.includes(f), `${where}: contiene «${f}»`);};
  const crit = (opts = {}) => criticalEvent({name: 'ap_fail', ...opts});
  // SKU distinto de los de la receta fija (SKU-ZIR-DISCO y SKU-COLORANTE): una reserva es única por (trabajo, SKU).
  const demand = (workId, q = '1') => [{work_id: workId, lines: [{sku_id: sku['SKU-RESINA'].id, quantity: q, unit: 'g'}]}];
  const v2 = (ev, token, d, reason) => ({contract_version: '2', event_id: ev.id, expected_state_token: token, authorized_demand: d ?? demand(ev.workId), reason: reason ?? 'motivo ' + TAG});
  const effects = async id => (await owner.query(`SELECT (SELECT count(*)::int FROM event_resolutions WHERE laboratory_id=$1 AND event_id=$2) resolutions,
    (SELECT count(*)::int FROM resume_audit WHERE laboratory_id=$1 AND event_id=$2) audits,e.selected_resolution_version sel,e.attempt_count,e.quarantined_at IS NOT NULL quarantined,
    public.event_state_token(e.laboratory_id,e.id,e.published_at,e.quarantined_at,e.next_attempt_at,e.attempt_count,e.selected_resolution_version,e.last_error) token
    FROM business_events e WHERE e.laboratory_id=$1 AND e.id=$2`, [L, id])).rows[0];

  test('AP-A dos administradores con el mismo token: bloqueo verificado por PID, una resolución y una auditoría, el otro ESTADO_CAMBIADO', async () => {
    const ev = await crit(); const token = await tokenOf(ev.id);
    const holder = await owner.connect(); let holderPid;
    const k1 = randomUUID(), k2 = randomUUID(); let p1, p2;
    try {
      await holder.query('BEGIN');
      await holder.query('SELECT 1 FROM business_events WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [L, ev.id]);
      holderPid = (await holder.query('SELECT pg_backend_pid() p')).rows[0].p;
      p1 = post(a1, k1, v2(ev, token, demand(ev.workId, '1'), 'admin 1')); p2 = post(a2, k2, v2(ev, token, demand(ev.workId, '3'), 'admin 2'));
      // Cadena de espera del bloqueo de fila: una sesión espera directamente al holder y la otra al holder o a la primera (cola del
      // mismo bloqueo de tupla). Ambas deben estar en esa cadena.
      const blocked = await waitFor(async () => {
        const r = (await waiters()).filter(x => x.by.length > 0);
        const direct = r.filter(x => x.by.includes(holderPid));
        const chained = r.filter(x => !x.by.includes(holderPid) && direct.some(d => x.by.includes(d.pid)));
        return direct.length >= 1 && direct.length + chained.length === 2 && r;
      }, 'dos autorizaciones en la cadena de bloqueo del holder');
      console.log('AP-A holder', holderPid, 'esperas', JSON.stringify(blocked.map(b => ({pid: b.pid, bloqueada_por: b.by}))));
    } finally {await holder.query('ROLLBACK'); holder.release();}
    const [r1, r2] = await Promise.all([p1, p2]);
    const results = [[a1, k1, r1, 'admin 1'], [a2, k2, r2, 'admin 2']];
    const winner = results.find(x => x[2].status === 200), loser = results.find(x => x[2].status !== 200);
    assert.ok(winner && loser, `${r1.status} ${r2.status}`);
    assert.equal(loser[2].status, 409); assert.equal(loser[2].json().code, 'ESTADO_CAMBIADO');
    assert.equal(winner[2].json().resolution_version, 1);
    const resolutions = (await owner.query('SELECT version,authorized_by,reason FROM event_resolutions WHERE laboratory_id=$1 AND event_id=$2', [L, ev.id])).rows;
    assert.deepEqual(resolutions, [{version: 1, authorized_by: winner[0].id, reason: winner[3]}], 'una sola resolución, del ganador');
    const aud = (await owner.query('SELECT actor_id,operation_id,new_selected_version,previous_selected_version FROM resume_audit WHERE laboratory_id=$1 AND event_id=$2', [L, ev.id])).rows;
    assert.deepEqual(aud, [{actor_id: winner[0].id, operation_id: winner[1], new_selected_version: 1, previous_selected_version: null}]);
    const lost = await op(loser[0], loser[1]); assert.deepEqual([lost.status, lost.http_status, lost.result.code], ['rejected', 409, 'ESTADO_CAMBIADO']);
    assert.equal((await effects(ev.id)).sel, 1);
    console.log('AP-A identidades', JSON.stringify({winner: {actor: winner[0].id, key: winner[1]}, loser: {actor: loser[0].id, key: loser[1], code: lost.result.code}}));
  });

  // Adaptada (D1): ambos procesamientos usan la costura reservarAlCapturar para que el consumidor real reserve (la barrera de (1)
  // está en su afterReservation y (2) compara las reservas de la versión autorizada).
  test('AP-B dispatcher y autorización: publicado prevalece aunque cambie el token; si la autorización confirma primero, se procesa esa versión', async () => {
    // (1) El dispatcher bloquea y publica primero.
    const base = await order([FIJA]); const token = await tokenOf(base.id);
    let reach, open; const arrived = new Promise(r => reach = r), opened = new Promise(r => open = r);
    const consumers = {orden_enviada: [{name: RESERVATION_CONSUMER, handle: (c, cfg, e) => inventoryReservationConsumer(c, cfg, e, {afterReservation: async ({index}) => {
      if (index === 1) {reach(); await opened;}
    }})}]};
    const ticking = dispatch([base.id], {consumers}, RESERVA_AL_PROCESAR);
    await arrived;
    const key = randomUUID();
    const authorizing = post(a1, key, v2({id: base.id}, token, demand(base.content.demand[0].work_id), 'carrera'));
    // La barrera se libera también si la espera falla (sin tick colgado).
    try {
      await waitFor(async () => (await owner.query(`SELECT count(*)::int n FROM pg_stat_activity WHERE datname=current_database() AND usename='innovatech_api'
        AND cardinality(pg_blocking_pids(pid))>0`)).rows[0].n >= 1, 'autorización esperando el bloqueo del dispatcher');
    } finally {open();}
    assert.equal((await ticking).summary.published, 1);
    const r = await authorizing; assert.equal(r.status, 409, r.body); assert.equal(r.json().code, 'EVENTO_PUBLICADO');
    assert.notEqual(await tokenOf(base.id), token, 'el token también cambió; prevalece EVENTO_PUBLICADO');
    assert.deepEqual([(await effects(base.id)).resolutions, (await effects(base.id)).audits], [0, 0]);
    assert.equal((await op(a1, key)).result.code, 'EVENTO_PUBLICADO');
    // (2) La autorización confirma primero; el dispatcher usa exactamente esa versión.
    const ev = await crit();
    const ok = await post(a1, randomUUID(), v2(ev, await tokenOf(ev.id), demand(ev.workId, '2'), 'primero')); assert.equal(ok.status, 200, ok.body);
    assert.equal((await dispatch([ev.id], {}, RESERVA_AL_PROCESAR)).summary.published, 1);
    const delivery = (await owner.query('SELECT outcome FROM event_deliveries WHERE laboratory_id=$1 AND event_id=$2', [L, ev.id])).rows[0].outcome;
    assert.equal(delivery.resolution_version, 1);
    const rows = (await owner.query(`SELECT s.code,r.quantity::text q,r.work_id FROM stock_reservations r JOIN skus s ON (s.laboratory_id,s.id)=(r.laboratory_id,r.sku_id)
      WHERE r.laboratory_id=$1 AND r.source_event_id=$2`, [L, ev.id])).rows;
    assert.deepEqual(rows, [{code: 'SKU-RESINA', q: '2.0000', work_id: ev.workId}]);
  });

  test('AP-C SQL directo como runtime: función antigua inaccesible, token, cuarentena, error, permiso; positivo; ACL', async () => {
    const acl = (await owner.query(`SELECT has_function_privilege('innovatech_api','public.authorize_and_resume(uuid,uuid,uuid,uuid,jsonb,text)','EXECUTE') old_api,
      has_function_privilege('innovatech_api','public.authorize_and_resume_v2(uuid,uuid,uuid,text,jsonb,text)','EXECUTE') v2_api,
      coalesce((SELECT bool_or(a.grantee=0) FROM pg_proc p,aclexplode(p.proacl) a WHERE p.oid='public.authorize_and_resume(uuid,uuid,uuid,uuid,jsonb,text)'::regprocedure),false) old_public,
      coalesce((SELECT bool_or(a.grantee=0) FROM pg_proc p,aclexplode(p.proacl) a WHERE p.oid='public.authorize_and_resume_v2(uuid,uuid,uuid,text,jsonb,text)'::regprocedure),false) v2_public,
      (SELECT count(*)::int FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.member WHERE r.rolname='innovatech_api') memberships`)).rows[0];
    assert.deepEqual(acl, {old_api: false, v2_api: true, old_public: false, v2_public: false, memberships: 0});
    const q = await crit(), pending = await crit({quarantine: false}), other = await crit({text: 'fallo libre ' + TAG});
    async function call(ev, who, token, {fn = 'v2', commit = false, d} = {}) {
      const c = await runtime.connect();
      try {
        await c.query('BEGIN'); const key = randomUUID();
        await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash) VALUES($1,$2,$3,'autorizarYReanudar','sql')", [L, who.id, key]);
        const payload = JSON.stringify(d ?? demand(ev.workId));
        const row = fn === 'old' ? (await c.query('SELECT * FROM public.authorize_and_resume($1,$2,$3,$4,$5::jsonb,$6)', [L, ev.id, who.id, key, payload, 'sql'])).rows[0]
          : (await c.query('SELECT * FROM public.authorize_and_resume_v2($1,$2,$3,$4,$5::jsonb,$6)', [ev.id, who.id, key, token, payload, 'sql'])).rows[0];
        if (commit) {
          await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3", [L, who.id, key]);
          await c.query('COMMIT');
        } else await c.query('ROLLBACK');
        return {ok: true, row};
      } catch (error) {await c.query('ROLLBACK'); return {ok: false, error};} finally {c.release();}
    }
    const reject = async (label, ev, args, expected) => {
      const antes = await effects(ev.id); const r = await call(ev, ...args);
      assert.equal(r.ok, false, label);
      if (expected === '42501') assert.equal(r.error.code, '42501', label);
      else {assert.equal(r.error.code, 'P0001', label); assert.ok(r.error.message.startsWith(expected + ':'), `${label}: ${r.error.message}`);}
      assert.deepEqual(await effects(ev.id), antes, `${label}: sin efectos`);
    };
    await reject('función antigua', q, [a1, null, {fn: 'old'}], '42501');
    await reject('token ausente', q, [a1, null], 'TOKEN_INVALIDO');
    await reject('token inválido', q, [a1, 'v1.nohex'], 'TOKEN_INVALIDO');
    await reject('token obsoleto', q, [a1, 'v1.' + 'a'.repeat(64)], 'ESTADO_CAMBIADO');
    await reject('sin cuarentena', pending, [a1, await tokenOf(pending.id)], 'EVENTO_NO_EN_CUARENTENA');
    await reject('error no admitido', other, [a1, await tokenOf(other.id)], 'ERROR_NO_RESOLUBLE');
    await reject('sin permiso', q, [sinPermiso, await tokenOf(q.id)], 'NO_AUTORIZADO');
    await reject('demanda inválida', q, [a1, await tokenOf(q.id), {d: [{work_id: q.workId, lines: []}]}], 'RESOLUCION_INCONSISTENTE');
    const stale = await tokenOf(q.id);
    const good = await call(q, a1, stale, {commit: true}); assert.equal(good.ok, true, String(good.error?.message)); assert.equal(good.row.version, 1);
    const e = await effects(q.id); assert.deepEqual([e.resolutions, e.audits, e.sel, e.attempt_count, e.quarantined], [1, 1, 1, 0, false]);
    await reject('token de un estado anterior', q, [a1, stale], 'ESTADO_CAMBIADO');
  });

  test('AP-D idempotencia del contrato 2: replay secuencial y concurrente con un solo efecto; misma clave con otro payload rechazada', async () => {
    const ev = await crit(); const body = v2(ev, await tokenOf(ev.id)); const key = randomUUID();
    const [c1, c2] = await Promise.all([post(a1, key, body), post(a1, key, body)]);
    assert.equal(c1.status, 200, c1.body); assert.equal(c2.status, 200, c2.body); assert.deepEqual(c1.json(), c2.json());
    const again = await post(a1, key, body); assert.equal(again.status, 200); assert.deepEqual(again.json(), c1.json());
    const e = await effects(ev.id); assert.deepEqual([e.resolutions, e.audits], [1, 1]);
    assert.equal((await owner.query('SELECT count(*)::int n FROM operations WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3', [L, a1.id, key])).rows[0].n, 1);
    const other = await post(a1, key, {...body, reason: 'otro payload'}); assert.equal(other.status, 409); assert.equal(other.json().code, 'OPERACION_REUTILIZADA');
    assert.deepEqual(await effects(ev.id), e);
  });

  // AP-E heredada (contrato 1 histórico: replay confirmado y rechazado sin ejecutar, CONTRATO_RETIRADO) no se porta: el contrato 1
  // está retirado (decisión de David del 2026-10-05). Se conservan, con el contrato 2, sus dos comprobaciones generales que ninguna
  // otra prueba cubre: el replay exige la autorización vigente y la clave de otro comando no se reutiliza.
  test('AP-E (solo lo vigente, contrato 2) clave de otro comando: OPERACION_REUTILIZADA; permiso revocado: el replay responde 403 sin efectos', async () => {
    const id = randomUUID();
    await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)', [L, id, `Resolutor AP-E ${TAG} · SINTÉTICO`]);
    const rol = (await owner.query("SELECT id FROM roles WHERE laboratory_id=$1 AND label='Almacén'", [L])).rows[0].id;
    let r = await http.post(a1, `/api/v1/configuracion/usuarios/${id}/roles`, {role_id: rol, miembro: true}); assert.equal(r.status, 200, JSON.stringify(r.body));
    const h = await actor(id);
    const ev = await crit({text: DANGEROUS});
    const key = randomUUID(), body = v2(ev, await tokenOf(ev.id));
    const conf = await post(h, key, body); assert.equal(conf.status, 200, conf.body); clean(conf.body, 'autorización');
    const opsOf = async () => (await owner.query('SELECT operation_id,command,status,http_status,request_hash,result FROM operations WHERE laboratory_id=$1 AND actor_id=$2 ORDER BY operation_id',
      [L, h.id])).rows;
    // Clave de otro comando (recepción real del mismo actor).
    const otherKey = randomUUID(); await recepcionCon(h, otherKey);
    assert.equal((await post(h, otherKey, body)).json().code, 'OPERACION_REUTILIZADA');
    const effBefore = await effects(ev.id);
    assert.equal((await post(h, key, body)).status, 200, 'control: replay con el permiso vigente');
    // Permiso revocado (Administración retira el rol con el comando real): el replay exige autorización vigente.
    r = await http.post(a1, `/api/v1/configuracion/usuarios/${id}/roles`, {role_id: rol, miembro: false}); assert.equal(r.status, 200, JSON.stringify(r.body));
    const opsBefore403 = await opsOf();
    assert.equal((await post(h, key, body)).status, 403);
    assert.deepEqual(await effects(ev.id), effBefore, 'sin efectos tras el 403'); assert.deepEqual(await opsOf(), opsBefore403, 'operaciones intactas tras el 403');
  });

  test('AP-F proyección: POST, replay y recuperación sin texto crudo; rechazos con mensaje de catálogo; evidencia intacta', async () => {
    const ev = await crit({text: DANGEROUS}); const key = randomUUID(); const body = v2(ev, await tokenOf(ev.id));
    const r = await post(a1, key, body); assert.equal(r.status, 200, r.body); clean(r.body, 'POST');
    assert.deepEqual(r.json().previous.error, {code: 'DEMANDA_CRITICA_VACIA', message: 'Un trabajo crítico no tiene demanda de material; requiere una resolución autorizada.'});
    assert.match(r.json().previous.quarantined_at, MICRO, 'microsegundos conservados');
    const replay = await post(a1, key, body); clean(replay.body, 'replay'); assert.deepEqual(replay.json(), r.json());
    const rec = await recover(a1, key); clean(rec.body, 'recuperación');
    assert.deepEqual(rec.json(), {status: 'confirmed', http_status: 200, receipt: r.json()});
    assert.ok((await op(a1, key)).result.previous.last_error.includes('sintetico-secreto-123'), 'evidencia almacenada intacta');
    const bad = await crit({text: DANGEROUS}); const bk = randomUUID();
    const rb = await post(a1, bk, v2(bad, await tokenOf(bad.id), demand(bad.workId, 'x;DROP TABLE users')));
    assert.equal(rb.status, 422, rb.body); clean(rb.body, 'rechazo');
    assert.deepEqual(rb.json(), {operation_id: bk, code: 'RESOLUCION_INCONSISTENTE', message: 'La demanda autorizada no es válida para este evento.', requested_event_id: bad.id,
      event_association: 'registrada'});
    assert.ok((await op(a1, bk)).result.message.includes('DROP TABLE'), 'el mensaje original se conserva como evidencia');
    const rbRec = await recover(a1, bk); clean(rbRec.body, 'recuperación de rechazo');
    assert.deepEqual(rbRec.json(), {status: 'rejected', http_status: 422, rejection: rb.json()});
  });

  // Adaptada: la clave de «otro comando» es una recepción real del mismo actor (el heredado usaba un alta de orden).
  test('AP-G recuperación de la operación propia: confirmada, rechazada, unknown, otro actor, otro comando y respuesta perdida', async () => {
    const ev = await crit(); const key = randomUUID(); const body = v2(ev, await tokenOf(ev.id));
    await post(a1, key, body);                                                    // respuesta «perdida»: no se lee
    const rec = await recover(a1, key); assert.equal(rec.status, 200); assert.equal(rec.json().status, 'confirmed');
    const replay = await post(a1, key, body); assert.deepEqual(replay.json(), rec.json().receipt);
    assert.equal((await effects(ev.id)).resolutions, 1, 'sin segunda versión');
    const other = await recover(a2, key); assert.equal(other.status, 202);
    assert.deepEqual(other.json(), {status: 'unknown', operation_id: key, code: 'DESCONOCIDA_O_EN_CURSO'});
    assert.equal((await recover(a1, randomUUID())).status, 202);
    const stale = await post(a1, randomUUID(), body); assert.equal(stale.json().code, 'ESTADO_CAMBIADO');
    const sr = await recover(a1, stale.json().operation_id); assert.deepEqual([sr.json().status, sr.json().rejection.code], ['rejected', 'ESTADO_CAMBIADO']);
    const otherKey = randomUUID(); await recepcionCon(a1, otherKey);
    const oc = await recover(a1, otherKey); assert.equal(oc.status, 409); assert.equal(oc.json().code, 'OPERACION_REUTILIZADA');
    assert.equal((await recover(sinPermiso, key)).status, 403);
  });

  test('AP-H rollback: un fallo antes de completar no deja resolución, auditoría ni selección parciales (verificado desde otra conexión)', async () => {
    const ev = await crit(); const antes = await effects(ev.id);
    const c = await runtime.connect();
    try {
      await c.query('BEGIN'); const key = randomUUID();
      await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash) VALUES($1,$2,$3,'autorizarYReanudar','sql')", [L, a1.id, key]);
      const row = (await c.query('SELECT * FROM public.authorize_and_resume_v2($1,$2,$3,$4,$5::jsonb,$6)', [ev.id, a1.id, key, antes.token, JSON.stringify(demand(ev.workId)), 'rollback'])).rows[0];
      assert.equal(row.version, 1);
      assert.deepEqual(await effects(ev.id), antes, 'otra conexión no ve efectos no confirmados');
      await assert.rejects(c.query('SELECT 1/0'), e => e.code === '22012');
    } finally {await c.query('ROLLBACK'); c.release();}
    assert.deepEqual(await effects(ev.id), antes, 'sin efectos parciales tras el fallo');
  });
});

describe('Contrato 1 retirado', () => {
  test('una resolución con el contrato 1 (sin expected_state_token) se rechaza al validar y no deja operación', async () => {
    const ev = await criticalEvent({text: `Contrato 1 ${TAG}`});
    const key = randomUUID();
    const r = await post(a1, key, {contract_version: '1', event_id: ev.id, authorized_demand: [{work_id: randomUUID(), lines: []}], reason: 'Contrato retirado'});
    assert.deepEqual([r.status, r.json().code], [400, 'DATOS_INVALIDOS']);
    assert.equal(await op(a1, key) ?? null, null, 'sin fila en operations');
  });
});
