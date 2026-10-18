import {before, after, test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, config, USERS, sesion, nuevaApp, cliente, capturarOrden, aprobarOrden} from './helpers.js';

let app, http, laboratory, clinicOrder, independentOrder;
const actors = {};
const base = '/api/v1/captura/ordenes';
const get = (actor, orderId) => http.raw(actor.session, {
  url: `${base}/${orderId}/archivo-vista`, headers: {'x-order-context': actor.context}
});
const change = (actor, orderId, action) => http.post(actor.session,
  `${base}/${orderId}/archivo-vista/${action}`, {context_id: actor.context});

async function contextFor(name, userId, kind, customerId, dentistId = null) {
  const context = randomUUID();
  await owner.query(`INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id)
    VALUES($1,$2,$3,$4,$5,$6)`, [config.labId, context, userId, kind, customerId, dentistId]);
  await owner.query(`INSERT INTO order_context_grants(laboratory_id,context_id,permission)
    VALUES($1,$2,'orders.read')`, [config.labId, context]);
  actors[name] = {session: await sesion(userId), context};
}

before(async () => {
  app = await nuevaApp({dispatcher:false});
  http = cliente(app);
  laboratory = await sesion('admin');
  const reception = await sesion('recepcion');
  clinicOrder = await capturarOrden(http, reception, {patient:`P7 clínica SINTÉTICA ${randomUUID()}`});
  const dentistId = (await owner.query(`SELECT h.requesting_dentist_id FROM order_header_versions h
    WHERE h.laboratory_id=$1 AND h.order_id=$2 AND h.header_revision=1`,
  [config.labId, clinicOrder.orderId])).rows[0].requesting_dentist_id;
  const independent = (await owner.query(`SELECT cp.code,cp.customer_id,cd.dentist_id FROM customer_profiles cp
    JOIN customers cu ON(cu.laboratory_id,cu.id)=(cp.laboratory_id,cp.customer_id)
    JOIN customer_dentists cd ON(cd.laboratory_id,cd.customer_id)=(cp.laboratory_id,cp.customer_id)
    WHERE cp.laboratory_id=$1 AND cu.kind='independent_dentist' AND cp.code LIKE 'IND-%' AND cd.active
    ORDER BY cp.code LIMIT 1`, [config.labId])).rows[0];
  assert.ok(independent, 'cliente independiente sintético');
  independentOrder = await capturarOrden(http, reception, {
    customerCode:independent.code, patient:`P7 independiente SINTÉTICO ${randomUUID()}`
  });
  const clinicAdminUser = randomUUID(), dentistUser = randomUUID(), independentUser = randomUUID();
  for (const [id, label] of [[clinicAdminUser,'Administración clínica P7'],[dentistUser,'Dentista P7'],[independentUser,'Independiente P7']]) {
    await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)',
      [config.labId,id,`${label} SINTÉTICO`]);
  }
  await contextFor('admin', clinicAdminUser, 'clinic_admin', clinicOrder.customerId);
  await contextFor('staff', USERS.logistica, 'clinic_staff', clinicOrder.customerId);
  await contextFor('dentist', dentistUser, 'clinic_dentist', clinicOrder.customerId, dentistId);
  await contextFor('independent', independentUser, 'independent_dentist', independent.customer_id, independent.dentist_id);
  const revision = (await owner.query(`SELECT revision::text FROM customer_portal_settings
    WHERE laboratory_id=$1 AND customer_id=$2`, [config.labId,clinicOrder.customerId])).rows[0]?.revision ?? '0';
  const policy = await http.post(laboratory, `/api/v1/captura/clientes/${clinicOrder.customerId}/politicas`, {
    who_creates_orders:'ambos', clinic_approves_orders:false, visibility:['ordenes'], budget_visibility:'todos',
    budget_user_id:null, branch_required:false, expected_revision:revision, reason:'Política P7 SINTÉTICA'
  });
  assert.equal(policy.status, 200, JSON.stringify(policy.body));
});
after(async () => {await app?.close(); await owner.end();});

test('CA-015/016 P7: cuatro actores archivan su propia vista antes de la aceptación, sin afectar otra persona', async () => {
  for (const [name, orderId] of [['admin',clinicOrder.orderId],['staff',clinicOrder.orderId],
    ['dentist',clinicOrder.orderId],['independent',independentOrder.orderId]]) {
    const actor = actors[name];
    const before = await get(actor,orderId);
    assert.equal(before.status,200,`${name}: ${JSON.stringify(before.body)}`);
    assert.equal(before.body.capabilities.can_archive,true,name);
    const archived = await change(actor,orderId,'archivar');
    assert.equal(archived.status,200,`${name}: ${JSON.stringify(archived.body)}`);
    assert.equal((await get(actor,orderId)).body.archived,true,name);
  }
  const laboratoryView = await http.get(laboratory,`${base}/${clinicOrder.orderId}/archivo-vista`);
  assert.equal(laboratoryView.status,200,JSON.stringify(laboratoryView.body));
  assert.equal(laboratoryView.body.archived,false,'la vista del laboratorio es independiente');
  for (const [name, orderId] of [['admin',clinicOrder.orderId],['staff',clinicOrder.orderId],
    ['dentist',clinicOrder.orderId],['independent',independentOrder.orderId]]) {
    const restored = await change(actors[name],orderId,'restaurar');
    assert.equal(restored.status,200,`${name}: ${JSON.stringify(restored.body)}`);
    assert.equal((await get(actors[name],orderId)).body.archived,false,name);
  }
});

test('CA-015/016 P7: después de aceptar, el portal no ofrece archivar y la llamada directa no escribe', async () => {
  await aprobarOrden(http,laboratory,clinicOrder.orderId);
  await aprobarOrden(http,laboratory,independentOrder.orderId);
  const count = async orderId => (await owner.query(`SELECT count(*)::int AS n FROM order_archive_events
    WHERE laboratory_id=$1 AND order_id=$2`,[config.labId,orderId])).rows[0].n;
  for (const [name, orderId] of [['admin',clinicOrder.orderId],['staff',clinicOrder.orderId],
    ['dentist',clinicOrder.orderId],['independent',independentOrder.orderId]]) {
    const actor = actors[name], before = await count(orderId);
    const metadata = await get(actor,orderId);
    assert.equal(metadata.status,200,`${name}: ${JSON.stringify(metadata.body)}`);
    assert.equal(metadata.body.capabilities.can_archive,false,name);
    const denied = await change(actor,orderId,'archivar');
    assert.equal(denied.status,409,`${name}: ${JSON.stringify(denied.body)}`);
    assert.equal(denied.body.code,'PEDIDO_ACEPTADO',name);
    assert.equal(await count(orderId),before,`${name}: sin evento nuevo`);
  }
});
