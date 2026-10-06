import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { h021Fixture, ids } from './h021-fixtures.mjs';
import { localConfig } from '../apps/api/src/config.js';

// Explicitly opt in: this suite requires the isolated local PostgreSQL/OIDC/API stack.
// It never seeds identities, bypasses OIDC, resets data or starts/stops services.
// Adaptada al contrato vigente (contrato de cliente 2 y detalles dentales de la 005): los contextos y clientes
// sintéticos los prepara h021-fixtures.mjs (herramienta de prueba), como en h021. El login sigue siendo OIDC real.
const enabled = process.env.INNOVATECH_BROWSER_TEST === '1';
const origin = process.env.INNOVATECH_TEST_ORIGIN || (enabled ? localConfig().origin : 'http://127.0.0.1:3000');
const api = path => `${origin}/api/v1${path}`;

async function json(response, status) {
  const body = await response.json();
  assert.equal(response.status(), status, JSON.stringify(body));
  return body;
}

async function login(browser, username) {
  const context = await browser.newContext();
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  await page.goto(`${origin}/alta-local`);
  await page.getByRole('link', { name: 'Iniciar sesión' }).click();
  await page.locator('#username').fill(username);
  await page.locator('#password').fill('Sintetico-local-123!');
  await page.locator('#kc-login').click();
  await page.waitForURL(`${origin}/alta-local`);
  const session = await json(await context.request.get(api('/session')), 200);
  assert.ok(session.user_id);
  assert.ok(session.csrf_token);
  return { context, page, session };
}

function headers(session, key = randomUUID(), context = null) {
  return { Origin: origin, 'X-CSRF-Token': session.csrf_token, 'Idempotency-Key': key, ...(context ? { 'X-Order-Context': context } : {}) };
}

// Detalles dentales literales por esquema (sin helpers del producto); synthetic-v1 exige {}.
const noColor = { guide: '', tone: '' };
const colors = () => ({ work: { ...noColor }, substrate: { ...noColor }, gum: { ...noColor } });
const position = (tooth, support, role, absent = null) => ({ tooth, absent, support, role, treatments: [], material: '', component: '', confirmed: false });
const DENTAL = {
  'dental-v1/bridge': () => ({ variant: 'bridge', arch: 'lower', colors: colors(), positions: [position(34, 'natural', 'abutment'), position(35, 'none', 'pontic', true)] }),
  'dental-v1/total': () => ({ variant: 'total', arch: 'upper', colors: colors(), positions: [position(11, 'none', 'removable')] }),
  'dental-v1/mixed': () => ({ variant: 'mixed', arch: 'upper', colors: colors(), positions: [position(11, 'natural', 'crown')] }),
};
function detailsFor(schema) {
  if (schema === 'synthetic-v1') return {};
  assert.ok(DENTAL[schema], `Esquema de detalles sin fixture: ${schema}`);
  return DENTAL[schema]();
}

function payload(items, dentistId, context, customer, marker = randomUUID()) {
  return {
    contract_version: '2', context_id: context, customer_id: customer,
    header: {
      patient_reference: `PACIENTE SINTÉTICO PRUEBA ${marker}`,
      requesting_dentist_id: dentistId,
      origin_channel: 'captura_local_ensayo',
      instructions: 'DATOS SINTÉTICOS — SIN USO CLÍNICO',
    },
    works: items.map(item => ({
      client_work_key: randomUUID(), category: item.category,
      catalog_item_id: item.catalog_item_id, catalog_item_version: item.catalog_item_version,
      description: `TRABAJO SINTÉTICO ${item.category}`, quantity: '1', unit: item.unit,
      instructions: 'SIN USO CLÍNICO', details_schema_version: item.details_schema_version,
      details: detailsFor(item.details_schema_version),
    })),
  };
}

// Browser helpers intentionally use labels exposed to users, not component internals.
async function fillOrder(page, patient, items, dentistId, context) {
  await page.getByLabel('Cliente y contexto autorizado', { exact: true }).selectOption(context);
  await page.getByLabel('Paciente (referencia sintética)').fill(patient);
  await page.getByLabel('Dentista solicitante', { exact: true }).selectOption(dentistId);
  const categories = ['fija', 'removible', 'implante', 'ortodoncia', 'guardas', 'servicios'];
  for (let i = 0; i < categories.length; i += 1) {
    if (i) await page.getByRole('button', { name: 'Agregar trabajo' }).click();
    // Explícito: la variante synthetic-v1 de cada categoría. La captura de variantes dentales en la
    // interfaz la cubren las suites dentales; aquí el criterio es enviar las seis categorías.
    const item = items.find(entry => entry.category === categories[i] && entry.details_schema_version === 'synthetic-v1');
    assert.ok(item, `Falta variante sintética ${categories[i]}`);
    await page.getByLabel(`Variante sintética del trabajo ${i + 1}`, { exact: true }).selectOption(item.catalog_item_id);
  }
}

test('alta local con PostgreSQL y OIDC reales: navegador, autorización e idempotencia',
  { skip: !enabled, timeout: 180000 }, async t => {
    assert.equal(new URL(origin).hostname, '127.0.0.1', 'Solo servicios locales aislados');
    const { chromium } = await import('playwright');
    const browser = await chromium.launch({ headless: true });
    const accounts = [];
    t.after(async () => {
      await Promise.all(accounts.map(account => account.context.close()));
      await browser.close();
    });
    const { db, config } = await h021Fixture(); t.after(() => db.end());
    const anon = await browser.newContext();
    await json(await anon.request.get(api('/session')), 401);
    await anon.close();
    const a = await login(browser, 'dentista-a'); accounts.push(a);
    const b = await login(browser, 'dentista-b'); accounts.push(b);
    const ctxGet = (actor, path, context) => actor.context.request.get(api(path), { headers: { 'X-Order-Context': context } });
    const ownA = await json(await ctxGet(a, '/alta/solicitantes', ids.own), 200);
    const ownB = await json(await ctxGet(b, '/alta/solicitantes', ids.dentistClinicB), 200);
    assert.equal(ownA.items.length, 1);
    assert.equal(ownB.items.length, 1);
    assert.deepEqual(ownA.items[0].capture_contexts, ['propia']);
    assert.ok(a.session.linked_dentist_ids.includes(ownA.items[0].requesting_dentist_id));
    assert.notEqual(ownA.items[0].requesting_dentist_id, ownB.items[0].requesting_dentist_id);
    const catalog = await json(await ctxGet(a, '/alta/catalogo', ids.own), 200);
    assert.deepEqual([...new Set(catalog.items.map(i => i.category))].sort(),
      ['fija', 'guardas', 'implante', 'ortodoncia', 'removible', 'servicios']);
    // El alta cubre todo el catálogo activo, contrastado por SQL; incluye las variantes dentales.
    const sqlCatalog = (await db.query('SELECT i.id FROM catalog_items i JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version) WHERE i.laboratory_id=$1 AND v.enabled', [config.labId])).rows.map(r => r.id);
    assert.deepEqual(catalog.items.map(i => i.catalog_item_id).sort(), sqlCatalog.sort());
    for (const schema of ['synthetic-v1', ...Object.keys(DENTAL)]) assert.ok(catalog.items.some(i => i.details_schema_version === schema), `catálogo sin ${schema}`);
    const command = payload(catalog.items, ownA.items[0].requesting_dentist_id, ids.own, ids.independent);
    const expectedWorks = catalog.items.length;
    let created;

    await t.test('misma clave concurrente confirma una identidad; contenido distinto se rechaza', async () => {
      const key = randomUUID();
      const send = () => a.context.request.post(api('/orders'), { headers: headers(a.session, key, ids.own), data: command });
      const responses = await Promise.all([send(), send()]);
      created = await json(responses[0], 201);
      assert.deepEqual(await json(responses[1], 201), created);
      assert.equal(created.works.length, expectedWorks);
      assert.equal(new Set(created.works.map(w => w.work_id)).size, expectedWorks);
      const operation = await json(await ctxGet(a, `/operations/${key}`, ids.own), 200);
      assert.equal(operation.status, 'confirmed');
      assert.deepEqual(operation.result, created);
      const changed = structuredClone(command);
      changed.header.patient_reference += ' CAMBIO';
      const conflict = await json(await a.context.request.post(api('/orders'), {
        headers: headers(a.session, key, ids.own), data: changed,
      }), 409);
      assert.equal(conflict.code, 'OPERACION_REUTILIZADA');
      assert.equal((await json(await ctxGet(b, `/operations/${key}`, ids.dentistClinicB), 202)).code,
        'DESCONOCIDA_O_EN_CURSO');
    });

    await t.test('detalle propio preserva seis trabajos; lectura ajena y actor del navegador denegados', async () => {
      const detail = await json(await ctxGet(a, `/orders/${created.order_id}`, ids.own), 200);
      assert.equal(detail.header.patient_reference, command.header.patient_reference);
      assert.equal(detail.header.requesting_dentist_id, ownA.items[0].requesting_dentist_id);
      assert.equal(detail.works.length, expectedWorks);
      assert.equal(detail.aggregate_state, 'en_revision');
      assert.ok(detail.works.every(work => work.execution === null));
      await json(await ctxGet(b, `/orders/${created.order_id}`, ids.dentistClinicB), 404);
      const bad = structuredClone(command);
      bad.header.requesting_dentist_id = ownB.items[0].requesting_dentist_id;
      await json(await a.context.request.post(api('/orders'), { headers: headers(a.session, randomUUID(), ids.own), data: bad }), 403);
      await json(await a.context.request.post(api('/orders'), {
        headers: headers(a.session, randomUUID(), ids.own), data: { ...command, captured_by: b.session.user_id },
      }), 400);
      await json(await a.context.request.post(api('/orders'), {
        headers: { Origin: origin, 'Idempotency-Key': randomUUID(), 'X-Order-Context': ids.own }, data: command,
      }), 403);
    });

    await t.test('sin vínculo no inventa solicitante; captura por cuenta ajena requiere concesión explícita', async () => {
      const unlinked = await login(browser, 'sin-vinculo'); accounts.push(unlinked);
      const empty = await json(await unlinked.context.request.get(api('/alta/solicitantes')), 200);
      assert.deepEqual(empty.items, []);
      assert.equal(empty.unavailable_reason, 'SIN_SOLICITANTES_AUTORIZADOS');
      // Su contexto clinic_admin no concede orders.create; el contexto ajeno de dentista-a tampoco le pertenece.
      await json(await ctxGet(unlinked, '/alta/solicitantes', ids.adminA), 403);
      await json(await unlinked.context.request.post(api('/orders'), {
        headers: headers(unlinked.session, randomUUID(), ids.adminA), data: { ...command, context_id: ids.adminA, customer_id: ids.clinicA },
      }), 403);
      await json(await unlinked.context.request.post(api('/orders'), {
        headers: headers(unlinked.session, randomUUID(), ids.own), data: command,
      }), 403);
      const delegated = await login(browser, 'capturista'); accounts.push(delegated);
      const allowed = await json(await ctxGet(delegated, '/alta/solicitantes', ids.receptionA), 200);
      assert.ok(allowed.items.length > 0);
      assert.ok(allowed.items.every(item => item.capture_contexts.includes('por_cuenta_ajena')));
      assert.deepEqual(delegated.session.linked_dentist_ids, []);
    });

    await t.test('formulario envía seis categorías y detalle confirmado sobrevive recarga', async () => {
      await a.page.goto(`${origin}/alta-local`);
      const patient = `PACIENTE SINTÉTICO NAVEGADOR ${randomUUID()}`;
      await fillOrder(a.page, patient, catalog.items, ownA.items[0].requesting_dentist_id, ids.own);
      await a.page.getByRole('button', { name: 'Enviar orden al laboratorio', exact: true }).click();
      await a.page.waitForURL(url => /^\/alta-local\/orders\/[a-f0-9-]+$/.test(url.pathname) && url.searchParams.get('context') === ids.own);
      const id = new URL(a.page.url()).pathname.split('/').at(-1);
      await a.page.reload();
      await a.page.getByText(patient, { exact: true }).waitFor();
      const detail = await json(await ctxGet(a, `/orders/${id}`, ids.own), 200);
      assert.equal(detail.works.length, 6);
      assert.equal(new Set(detail.works.map(w => w.category)).size, 6, 'seis categorías distintas');
      assert.equal(detail.header.patient_reference, patient);
    });

    await t.test('respuesta perdida después de commit se recupera tras recarga sin repetir POST', async () => {
      await a.page.goto(`${origin}/alta-local`);
      const patient = `PACIENTE SINTÉTICO RESPUESTA PERDIDA ${randomUUID()}`;
      await fillOrder(a.page, patient, catalog.items, ownA.items[0].requesting_dentist_id, ids.own);
      let persisted;
      let sentKey;
      let finishLoss;
      let failLoss;
      const replyLost = new Promise((resolve, reject) => { finishLoss = resolve; failLoss = reject; });
      const recoveryStorageKey = `innovatech.local-order-operation:${a.session.user_id}`;
      let postCount = 0;
      await a.page.route('**/api/v1/orders', async route => {
        if (route.request().method() !== 'POST') return route.continue();
        try {
          postCount += 1;
          sentKey = route.request().headers()['idempotency-key'];
          assert.match(sentKey, /^[a-f0-9-]{36}$/);
          const recovery = await a.page.evaluate(key => JSON.parse(localStorage.getItem(key)), recoveryStorageKey);
          assert.equal(recovery.operation_id, sentKey, 'Clave durable antes del primer envío');
          assert.equal(recovery.actor_id, a.session.user_id);
          // Contrato vigente: la referencia incluye el contexto elegido; sigue sin datos de la orden.
          assert.equal(recovery.context_id, ids.own);
          assert.deepEqual(Object.keys(recovery).sort(), ['actor_id', 'context_id', 'operation_id']);
          const response = await route.fetch();
          persisted = await json(response, 201);
          await route.abort('failed');
          finishLoss();
        } catch (error) {
          failLoss(error);
          await route.abort('failed').catch(() => {});
        }
      });
      // Observe rejection before dispatching the click; handler assertions report as test failures.
      await Promise.all([
        replyLost,
        a.page.getByRole('button', { name: 'Enviar orden al laboratorio', exact: true }).click(),
      ]);
      await a.page.getByRole('button', { name: 'Consultar resultado del envío', exact: true }).waitFor();
      await a.page.reload();
      await a.page.getByRole('button', { name: 'Consultar resultado del envío', exact: true }).click();
      // Contrato H02.1: con contexto, la recuperación muestra un acuse mínimo y no navega; el detalle se abre explícitamente.
      await a.page.getByText(`Envío confirmado. Orden: ${persisted.order_id}. Operación: ${sentKey}.`, { exact: true }).waitFor();
      await a.page.goto(`${origin}/alta-local/orders/${persisted.order_id}?context=${ids.own}`);
      await a.page.getByText(patient, { exact: true }).waitFor();
      assert.equal(postCount, 1);
      const recovered = await json(await ctxGet(a, `/operations/${sentKey}`, ids.own), 200);
      assert.equal(recovered.result.order_id, persisted.order_id);
      assert.equal(await a.page.evaluate(key => localStorage.getItem(key), recoveryStorageKey), null);
      await a.page.unroute('**/api/v1/orders');
    });
  });
