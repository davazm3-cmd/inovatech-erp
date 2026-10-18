import {randomUUID} from 'node:crypto';
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {owner, config, USERS, sesion, nuevaApp, cliente} from './helpers.js';

let app, http, logistica, direccion, admin;
const path = '/api/v1/logistica/recolecciones';
before(async () => {
  app = await nuevaApp({dispatcher: false});
  http = cliente(app);
  [logistica, direccion, admin] = await Promise.all([sesion('logistica'), sesion('direccion'), sesion('admin')]);
});
after(async () => {await app?.close(); await owner.end();});

async function ordenSintetica(customer, dentist, submitted) {
  const id = randomUUID(), context = randomUUID(), item = randomUUID(), work = randomUUID(), line = randomUUID();
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id) VALUES($1,$2,$3,'lab_staff',$4)",
      [config.labId, context, USERS.admin, customer]);
    for (const permission of ['orders.read', 'orders.create'])
      await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,$3)', [config.labId, context, permission]);
    await c.query(`INSERT INTO orders(laboratory_id,id,captured_by,submitted_by,submitted_at,contract_version,customer_id,capture_context_id,submitted_context_id,capture_schema)
      VALUES($1,$2,$3,$4,$5,2,$6,$7,$8,'captura-v1')`,
    [config.labId, id, USERS.admin, submitted ? USERS.admin : null, submitted ? new Date() : null, customer, context, submitted ? context : null]);
    await c.query("INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,patient_reference,requesting_dentist_id,dentition) VALUES($1,$2,1,'Logística CA002 SINTÉTICA',$3,'adulta')",
      [config.labId, id, dentist]);
    await c.query("INSERT INTO catalog_items(laboratory_id,id,category) VALUES($1,$2,'servicios')", [config.labId, item]);
    await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)
      VALUES($1,$2,1,'Servicio Logística CA002 SINTÉTICO','conjunto','sin-detalles-v1',true,true,'principal','servicio logistica ca002 sintetico','cantidad','no_aplica','no_aplica',0)`, [config.labId, item]);
    await c.query('INSERT INTO works(laboratory_id,id,order_id,position) VALUES($1,$2,$3,1)', [config.labId, work, id]);
    await c.query("INSERT INTO work_versions(laboratory_id,work_id,work_revision,catalog_item_id,catalog_item_version,quantity,unit,details_schema_version,details,urgent) VALUES($1,$2,1,$3,1,1,'conjunto','sin-detalles-v1','{}',false)",
      [config.labId, work, item]);
    await c.query('INSERT INTO work_lines(laboratory_id,order_id,header_revision,work_id,work_revision,line_no,line_key,catalog_item_id,catalog_item_version,quantity) VALUES($1,$2,1,$3,1,1,$4,$5,1,1)',
      [config.labId, id, work, line, item]);
    if (submitted) await c.query("INSERT INTO order_sent_items(laboratory_id,order_id,header_revision,item_no,kind,label,other_text) VALUES($1,$2,1,1,'otro','Otro','Modelo SINTÉTICO')", [config.labId, id]);
    await c.query('SET CONSTRAINTS ALL IMMEDIATE');
    await c.query('COMMIT');
  } catch (error) {await c.query('ROLLBACK'); throw error;}
  finally {c.release();}
  return {id, context};
}

test('CA-002: vincular por UUID no acepta borrador privado ni orden cancelada', async () => {
  const customer = (await owner.query("SELECT customer_id FROM customer_profiles WHERE laboratory_id=$1 AND code='CLN-001'", [config.labId])).rows[0].customer_id;
  const dentist = (await owner.query('SELECT dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND active LIMIT 1', [config.labId, customer])).rows[0].dentist_id;
  const draft = await ordenSintetica(customer, dentist, false);
  const cancelled = await ordenSintetica(customer, dentist, true);
  const reasonCode = `log-${randomUUID().slice(0, 8)}`;
  await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes) VALUES($1,$2,'motivos_cancelacion',$3,'Cancelación Logística SINTÉTICA',$4)",
    [config.labId, randomUUID(), reasonCode, JSON.stringify({exige_orden_relacionada:false})]);
  const revision = (await owner.query('SELECT revision::text FROM order_admin WHERE laboratory_id=$1 AND order_id=$2', [config.labId, cancelled.id])).rows[0].revision;
  const cancel = await http.post(admin, `/api/v1/captura/ordenes/${cancelled.id}/cancelacion`, {
    context_id: cancelled.context, expected_revision: revision, reason_code: reasonCode, reason_text: 'Cancelación de prueba SINTÉTICA',
  });
  assert.equal(cancel.status, 200, JSON.stringify(cancel.body));
  const status = (await owner.query(`SELECT o.id,o.submitted_at,a.cancelled_at,a.review_status FROM orders o JOIN order_admin a ON (a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)
    WHERE o.laboratory_id=$1 AND o.id=ANY($2::uuid[])`, [config.labId, [draft.id, cancelled.id]])).rows;
  assert.ok(status.find(x => x.id === draft.id)?.submitted_at === null && status.find(x => x.id === draft.id)?.review_status === 'borrador');
  assert.ok(status.find(x => x.id === cancelled.id)?.cancelled_at);

  const today = (await owner.query('SELECT (now() AT TIME ZONE $1)::date::text AS d', [config.laboratoryTimezone])).rows[0].d;
  const created = await http.post(logistica, path, {customer_id: customer, pickup_date: today});
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const url = `${path}/${created.body.pickup_id}`;
  const pickup = (await http.get(logistica, `${path}?fecha=${today}`)).body.items.find(x => x.id === created.body.pickup_id);
  assert.ok(pickup);
  const candidates = await http.get(logistica, `${url}/ordenes-candidatas`);
  assert.equal(candidates.status, 200, JSON.stringify(candidates.body));
  assert.ok(candidates.body.items.every(x => x.order_id !== draft.id && x.order_id !== cancelled.id));
  for (const id of [draft.id, cancelled.id]) {
    const body = {expected_revision: pickup.revision, order_id: id, accion: 'vincular'};
    assert.equal((await http.post(direccion, `${url}/ordenes`, body)).status, 403);
    const denied = await http.post(logistica, `${url}/ordenes`, body);
    assert.equal(denied.status, 422, JSON.stringify(denied.body));
    assert.equal(denied.body.code, 'DATOS_INVALIDOS');
    assert.ok(!JSON.stringify(denied.body).includes(id));
  }
  const links = (await owner.query('SELECT order_id FROM logistics_pickup_orders WHERE laboratory_id=$1 AND pickup_id=$2 AND unlinked_at IS NULL', [config.labId, created.body.pickup_id])).rows;
  assert.deepEqual(links, []);
  const unchanged = (await http.get(logistica, `${path}?fecha=${today}`)).body.items.find(x => x.id === created.body.pickup_id);
  assert.equal(unchanged.revision, pickup.revision);
});
