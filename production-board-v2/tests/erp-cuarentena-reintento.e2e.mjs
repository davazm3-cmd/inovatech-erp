// Reintento de un evento en cuarentena desde la bandeja (/inventario/cuarentena) del perfil erp: H-14 de la auditoría técnica del
// 2026-10-06 (TRX-06 y FUN-22; migración 056). Un evento que agotó sus intentos por un error que no se resuelve con una resolución
// de demanda se reintenta con motivo: vuelve a la cola del procesador con el contador en cero y queda en la bitácora.
// Inicio de sesión REAL en Keycloak (usuarios sintéticos); verificación en la base con el pool del dueño. Fixtures del dueño, solo
// sobre datos de la prueba: eventos orden_enviada adicionales de una orden capturada por la API, insertados ya en cuarentena (el
// despachador del arnés tardaría minutos en agotar cinco intentos reales). Lo demás, por la interfaz.
// MODIFICA datos: solo contra una base de PRUEBA, con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso e2_reintento --web 3026 --api 3126 -- node --test --test-concurrency=1 tests/erp-cuarentena-reintento.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {chromium} from 'playwright';
import {demandSnapshot} from '../apps/api/src/inventory.js';
import {almacenPredeterminado} from '../apps/api/src/almacen.js';

const env = process.env;
const DB = env.ERP_DB_NAME || '';
if (!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(DB)) {
  throw new Error('Esta suite modifica datos: exige ERP_DB_NAME=innovatech_erp_local_test_<caso> (nunca la base de trabajo).');
}
if (!/^302[1-9]$/.test(env.ERP_WEB_PORT ?? '')) {
  throw new Error('Esta suite escribe datos: exige ERP_WEB_PORT 3021–3029 (la web del arnés aislado). 3020 es la aplicación de trabajo.');
}
const BASE = `http://127.0.0.1:${env.ERP_WEB_PORT}`;
const OIDC_PORT = String(env.ERP_OIDC_PORT || 58091);
const PASSWORD = 'Sintetico-local-123!';
const db = new pg.Pool({host: '127.0.0.1', port: Number(env.ERP_DB_PORT || 55441), database: DB, user: 'innovatech_owner', password: 'innovatech_local_owner', max: 4});
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
// Decisión 35 (David, 2026-10-21): la alta de la orden ya no emite `orden_enviada` (la demanda nace al aprobar). Estas pruebas parten
// del estado previo (demanda emitida al capturar): se registra el evento con la misma forma y la demanda congelada que emitía la ruta
// heredada, como emitirDemandaLegada de apps/api/test-erp/helpers.js.
async function emitirDemandaLegada(orderId, operationId, actorId) {
  const [o] = await q('SELECT laboratory_id,customer_id,capture_context_id AS context_id FROM orders WHERE id=$1', [orderId]);
  const cfg = {labId: o.laboratory_id};
  const ws = await q(`SELECT w.id,v.catalog_item_id,v.catalog_item_version::text AS catalog_item_version,v.quantity::text AS quantity,v.work_revision::text AS work_revision,
    (SELECT i.category FROM catalog_items i WHERE i.laboratory_id=w.laboratory_id AND i.id=v.catalog_item_id) AS category
    FROM works w JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
    WHERE w.laboratory_id=$1 AND w.order_id=$2 AND w.retired_at IS NULL ORDER BY w.position`, [o.laboratory_id, orderId]);
  const demand = await demandSnapshot(db, cfg, ws.map(w => ({client_work_key: randomUUID(), work_id: w.id, work_revision: w.work_revision, category: w.category,
    catalog_item_id: w.catalog_item_id, catalog_item_version: w.catalog_item_version, quantity: w.quantity})));
  const id = randomUUID();
  await db.query("INSERT INTO business_events(laboratory_id,id,order_id,actor_id,operation_id,type,revision,schema_version,content) VALUES($1,$2,$3,$4,$5,'orden_enviada',1,'2',$6)",
    [o.laboratory_id, id, orderId, actorId, operationId, {work_ids: ws.map(w => w.id), demand, warehouse_id: await almacenPredeterminado(db, cfg, {requerido: true}),
      contract_version: '2', customer_id: o.customer_id, context_id: o.context_id}]);
  return id;
}
const TAG = randomUUID().slice(0, 6).toUpperCase();
const U = {almacen: 'a0000000-0000-4000-8000-000000000005', recepcion: 'a0000000-0000-4000-8000-000000000009'};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, what, ms = 20000) => {
  const end = Date.now() + ms;
  for (;;) {const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('tiempo agotado: ' + what); await sleep(50);}
};
let browser, L;
const contexts = [];

async function login(usuario) {
  const context = await browser.newContext({viewport: {width: 1500, height: 950}, locale: 'es-MX'});
  contexts.push(context);
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  const errores = [];
  page.on('pageerror', e => errores.push(String(e)));
  await page.goto(`${BASE}/`);
  await page.getByRole('button', {name: 'Iniciar sesión'}).click();
  await page.waitForURL(u => new URL(u).port === OIDC_PORT);
  await page.fill('#username', usuario);
  await page.fill('#password', PASSWORD);
  await page.click('#kc-login');
  await page.waitForURL(u => u.toString().startsWith(BASE));
  await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
  return {page, errores};
}
const comando = (page, path, body, headers = {}) => page.evaluate(async ({path, body, headers}) => {
  const s = await (await fetch('/api/v1/session')).json();
  const r = await fetch(`/api/v1${path}`, {method: 'POST', headers: {'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf_token, 'Idempotency-Key': crypto.randomUUID(), ...headers},
    body: JSON.stringify(body)});
  return {status: r.status, body: await r.json().catch(() => null)};
}, {path, body, headers});

// Orden real (alta v2 por Recepción, sin aprobar: su demanda se publica sin reservar) y eventos adicionales en cuarentena.
async function ordenCapturada(rec) {
  const [ctx] = await q(`SELECT oc.id AS context_id,cp.customer_id FROM order_contexts oc JOIN customer_profiles cp ON cp.laboratory_id=oc.laboratory_id
    WHERE oc.laboratory_id=$1 AND oc.user_id=$2 AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND cp.code='CLN-001'`, [L, U.recepcion]);
  const [d] = await q('SELECT dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND active ORDER BY dentist_id LIMIT 1', [L, ctx.customer_id]);
  const [it] = await q(`SELECT i.id,i.category,i.current_version::text AS version,v.unit,v.details_schema_version FROM catalog_items i
    JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version) WHERE i.laboratory_id=$1 AND v.display_name='Corona de zirconio · EJEMPLO'`, [L]);
  const r = await comando(rec.page, '/orders', {contract_version: '2', customer_id: ctx.customer_id, context_id: ctx.context_id,
    header: {patient_reference: `Paciente reintento e2e ${TAG} · SINTÉTICO`, requesting_dentist_id: d.dentist_id},
    works: [{client_work_key: randomUUID(), category: it.category, catalog_item_id: it.id, catalog_item_version: it.version, quantity: '1.5', unit: it.unit,
      details_schema_version: it.details_schema_version, details: {}}]}, {'X-Order-Context': ctx.context_id});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  await emitirDemandaLegada(r.body.order_id, r.body.operation_id, U.recepcion);
  const [ev] = await q("SELECT * FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND type='orden_enviada'", [L, r.body.order_id]);
  return ev;
}
async function enCuarentena(base, error) {
  const id = randomUUID();
  await db.query(`INSERT INTO business_events(laboratory_id,id,order_id,actor_id,operation_id,type,revision,schema_version,content,attempt_count,last_error,quarantined_at)
    VALUES($1,$2,$3,$4,$5,'orden_enviada',1,'2',$6,5,$7,clock_timestamp())`, [L, id, base.order_id, base.actor_id, base.operation_id, base.content, error]);
  return id;
}
const fila = (page, id) => page.locator(`tr[data-event-id="${id}"]`);

before(async () => {
  browser = await chromium.launch();
  [{laboratory_id: L}] = await q('SELECT laboratory_id FROM users WHERE id=$1', [U.almacen]);
});
after(async () => {
  await Promise.all(contexts.map(c => c.close().catch(() => {})));
  await browser?.close();
  await db.end();
});

test('almacén reintenta desde la bandeja un evento en cuarentena por un error no resoluble: exige motivo, queda en la bitácora y vuelve a la cola', async () => {
  const rec = await login('recepcion');
  const base = await ordenCapturada(rec);
  assert.deepEqual(base.content.demand[0].lines.map(l => l.quantity).sort(), ['0.3000', '1.5000'], 'H-04: la cantidad 1.5 congela su demanda a escala 4');
  const reintentable = await enCuarentena(base, `ALMACEN_INEXISTENTE ${randomUUID()} (fixture e2e ${TAG})`);
  const cambiara = await enCuarentena(base, `ALMACEN_INEXISTENTE ${randomUUID()} (fixture e2e ${TAG}, cambia)`);
  const critico = await enCuarentena(base, `DEMANDA_CRITICA_VACIA: trabajo ${base.content.demand[0].work_id} (fixture e2e ${TAG})`);
  const alm = await login('almacen');
  const {page} = alm;
  await page.goto(`${BASE}/inventario/cuarentena`);
  await fila(page, reintentable).waitFor();
  // Un evento con DEMANDA_CRITICA_VACIA no ofrece reintento: se libera con una resolución.
  await fila(page, critico).getByText('Se libera con una resolución').waitFor();
  assert.equal(await fila(page, critico).getByRole('button', {name: /Reintentar evento/}).count(), 0);
  // Sin motivo, la interfaz no envía.
  const r = fila(page, reintentable);
  await r.getByRole('button', {name: `Reintentar evento ${reintentable}`}).click();
  await r.getByText(/Reintentar devuelve el evento a la cola del procesador/).waitFor();
  await r.getByRole('button', {name: 'Confirmar reintento'}).click();
  await r.getByText('Escribe el motivo del reintento.').waitFor();
  assert.equal((await q('SELECT count(*)::int AS n FROM event_retries WHERE laboratory_id=$1 AND event_id=$2', [L, reintentable]))[0].n, 0);
  // Con motivo: el evento vuelve a la cola y la bitácora registra quién y por qué.
  await r.getByLabel('Motivo del reintento').fill(`Almacén reactivado (e2e ${TAG})`);
  await r.getByRole('button', {name: 'Confirmar reintento'}).click();
  await page.getByText('Evento reintentado: volvió a la cola del procesador. Si la causa sigue, regresará a cuarentena.').waitFor();
  const [bit] = await q('SELECT actor_id,reason,previous_attempt_count FROM event_retries WHERE laboratory_id=$1 AND event_id=$2', [L, reintentable]);
  assert.deepEqual([bit.actor_id, bit.reason, bit.previous_attempt_count], [U.almacen, `Almacén reactivado (e2e ${TAG})`, 5]);
  const [e] = await q('SELECT attempt_count,quarantined_at FROM business_events WHERE laboratory_id=$1 AND id=$2', [L, reintentable]);
  assert.deepEqual([e.attempt_count, e.quarantined_at], [0, null]);
  // El despachador del arnés lo procesa: la orden sin aprobar publica sin reservar (D1).
  await until(async () => (await q('SELECT published_at FROM business_events WHERE laboratory_id=$1 AND id=$2', [L, reintentable]))[0].published_at, 'el evento reintentado se publica');
  // La bandeja ya no lo lista; el detalle muestra el reintento en la auditoría del evento.
  await until(async () => (await fila(page, reintentable).count()) === 0, 'la bandeja actualizada ya no lista el evento reintentado');
  await page.goto(`${BASE}/inventario/cuarentena/${reintentable}`);
  await page.getByRole('button', {name: 'Consultar auditoría'}).click();
  const au = page.locator(`tr[data-retry-id]`);
  await au.first().waitFor();
  assert.match(await au.first().innerText(), /Reintento \(sin resolución de demanda; el evento volvió a la cola\)[\s\S]*Almacén reactivado/);
  // Token viejo: el estado del evento cambió después de leer la bandeja.
  await page.goto(`${BASE}/inventario/cuarentena`);
  const r2 = fila(page, cambiara);
  await r2.waitFor();
  await db.query("UPDATE business_events SET last_error=last_error||' (cambió)' WHERE laboratory_id=$1 AND id=$2", [L, cambiara]);
  await r2.getByRole('button', {name: `Reintentar evento ${cambiara}`}).click();
  await r2.getByLabel('Motivo del reintento').fill('Prueba de token viejo (e2e)');
  await r2.getByRole('button', {name: 'Confirmar reintento'}).click();
  await r2.getByText('El estado del evento cambió desde la consulta. Actualiza la bandeja y vuelve a intentarlo.').waitFor();
  assert.equal((await q('SELECT count(*)::int AS n FROM event_retries WHERE laboratory_id=$1 AND event_id=$2', [L, cambiara]))[0].n, 0);
  assert.deepEqual([...rec.errores, ...alm.errores], []);
});
