import test, {before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, config, USERS, nuevaApp, cliente, sesion} from './helpers.js';

let app, http, actor, reception, context, customer, dentist, item, branch, user;
const payload = contextId => ({
  contract_version: '2', context_id: contextId, customer_id: customer,
  header: {patient_reference: 'Paciente CA027 CA033 SINTÉTICO', requesting_dentist_id: dentist},
  works: [{client_work_key: randomUUID(), category: item.category, catalog_item_id: item.id,
    catalog_item_version: String(item.current_version), quantity: '1', unit: item.unit,
    details_schema_version: item.details_schema_version, details: {}}],
});
const countOrders = async () => Number((await owner.query(
  'SELECT count(*) AS n FROM orders WHERE laboratory_id=$1', [config.labId])).rows[0].n);

before(async () => {
  user = randomUUID(); context = randomUUID(); branch = randomUUID();
  const relation = (await owner.query(`SELECT cd.customer_id, cd.dentist_id FROM customer_dentists cd
    JOIN customers cu ON (cu.laboratory_id,cu.id)=(cd.laboratory_id,cd.customer_id)
    JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(cu.laboratory_id,cu.id)
    JOIN dentists d ON (d.laboratory_id,d.id)=(cd.laboratory_id,cd.dentist_id)
    WHERE cd.laboratory_id=$1 AND cp.code='CLN-001' AND cu.active AND cd.active AND d.active
    ORDER BY cd.dentist_id LIMIT 1`, [config.labId])).rows[0];
  assert.ok(relation); customer = relation.customer_id; dentist = relation.dentist_id;
  item = (await owner.query(`SELECT i.id,i.category,i.current_version,v.unit,v.details_schema_version
    FROM catalog_items i JOIN catalog_item_versions v
      ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version)
    WHERE i.laboratory_id=$1 AND v.display_name='Corona de zirconio · EJEMPLO'`, [config.labId])).rows[0];
  assert.ok(item);
  await owner.query("INSERT INTO users(laboratory_id,id,display_name,active) VALUES($1,$2,'CA027 Legacy SINTÉTICO',true)", [config.labId,user]);
  await owner.query(`INSERT INTO order_contexts(laboratory_id,id,user_id,kind,capture_duty,active)
    VALUES($1,$2,$3,'lab_staff','reception',true)`, [config.labId,context,user]);
  await owner.query(`INSERT INTO order_context_grants(laboratory_id,context_id,permission)
    VALUES($1,$2,'orders.create'),($1,$2,'orders.read')`, [config.labId,context]);
  app = await nuevaApp({dispatcher:false}); http = cliente(app);
  actor = await sesion(user); reception = await sesion('recepcion');
});
after(async () => {await app?.close(); await owner.end();});

test('CA-027: POST legado exige ordenes.crear además de contexto de recepción', async () => {
  const beforeCount = await countOrders();
  const result = await http.post(actor, '/api/v1/orders', payload(context),
    {extraHeaders:{'x-order-context':context}});
  assert.equal(result.status, 403, JSON.stringify(result.body));
  assert.equal(await countOrders(), beforeCount);
  const grant = randomUUID();
  await owner.query(`INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope)
    VALUES($1,$2,$3,'ordenes.crear','laboratorio')`, [grant,config.labId,user]);
  const validBody = payload(context);
  const created = await http.post(actor, '/api/v1/orders', validBody,
    {extraHeaders:{'x-order-context':context}});
  assert.equal(created.status,201,JSON.stringify(created.body));
  await owner.query('DELETE FROM user_grants WHERE laboratory_id=$1 AND id=$2', [config.labId,grant]);
  const deniedReplay = await http.post(actor, '/api/v1/orders', validBody,
    {key:created.key,extraHeaders:{'x-order-context':context}});
  assert.equal(deniedReplay.status,403,JSON.stringify(deniedReplay.body));
  assert.equal(await countOrders(),beforeCount+1);
});

test('CA-033: POST legado valida sucursal obligatoria y copia la del vínculo', async () => {
  const global = (await owner.query(`SELECT id FROM order_contexts WHERE laboratory_id=$1 AND user_id=$2
    AND kind='lab_staff' AND customer_id IS NULL AND capture_duty='reception' AND active LIMIT 1`,
    [config.labId,USERS.recepcion])).rows[0]?.id;
  assert.ok(global);
  await owner.query(`INSERT INTO customer_branches(laboratory_id,id,customer_id,name,active,revision)
    VALUES($1,$2,$3,'Sucursal CA033 SINTÉTICA',true,1)`, [config.labId,branch,customer]);
  await owner.query('UPDATE customer_profiles SET branch_required=true,revision=revision+1 WHERE laboratory_id=$1 AND customer_id=$2',
    [config.labId,customer]);
  const beforeCount = await countOrders();
  const missing = await http.post(reception, '/api/v1/orders', payload(global),
    {extraHeaders:{'x-order-context':global}});
  assert.equal(missing.status,409,JSON.stringify(missing.body));
  assert.equal(missing.body.code,'CONFIGURACION_PENDIENTE');
  assert.equal(await countOrders(),beforeCount);
  await owner.query(`UPDATE customer_dentists SET customer_branch_id=$4
    WHERE laboratory_id=$1 AND customer_id=$2 AND dentist_id=$3`, [config.labId,customer,dentist,branch]);
  const validBody = payload(global);
  const created = await http.post(reception, '/api/v1/orders', validBody,
    {extraHeaders:{'x-order-context':global}});
  assert.equal(created.status,201,JSON.stringify(created.body));
  const saved = (await owner.query(`SELECT h.customer_branch_id FROM order_header_versions h
    WHERE h.laboratory_id=$1 AND h.order_id=$2`, [config.labId,created.body.order_id])).rows[0];
  assert.equal(saved.customer_branch_id,branch);
  const replay = await http.post(reception, '/api/v1/orders', validBody,
    {key:created.key,extraHeaders:{'x-order-context':global}});
  assert.equal(replay.status,201,JSON.stringify(replay.body));
  assert.deepEqual(replay.body,created.body);
  assert.equal(await countOrders(),beforeCount+1);
  await owner.query(`UPDATE customer_branches SET active=false,revision=revision+1
    WHERE laboratory_id=$1 AND id=$2`, [config.labId,branch]);
  const inactive = await http.post(reception, '/api/v1/orders', payload(global),
    {extraHeaders:{'x-order-context':global}});
  assert.equal(inactive.status,422,JSON.stringify(inactive.body));
  assert.equal(inactive.body.code,'SUCURSAL_INVALIDA');
  assert.equal(await countOrders(),beforeCount+1);
  const historicalReplay = await http.post(reception, '/api/v1/orders', validBody,
    {key:created.key,extraHeaders:{'x-order-context':global}});
  assert.equal(historicalReplay.status,201,JSON.stringify(historicalReplay.body));
  assert.deepEqual(historicalReplay.body,created.body);
  assert.equal(await countOrders(),beforeCount+1);
});
