import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, config, USERS, capturarOrden, aprobarOrden} from './helpers.js';

let app, http, admin, coordinador, recepcion, logistica, direccion, customer, draftId, submitted;
const lab = config.labId;
const sql = (query, args = []) => owner.query(query, args);

before(async () => {
  app = await nuevaApp({dispatcher: false});
  http = cliente(app);
  [admin, coordinador, recepcion, logistica, direccion] = await Promise.all(['admin', 'coordinador', 'recepcion', 'logistica', 'direccion'].map(sesion));
  customer = (await sql("SELECT customer_id FROM customer_profiles WHERE laboratory_id=$1 AND code='CLN-001'", [lab])).rows[0].customer_id;
  const context = (await sql("SELECT id FROM order_contexts WHERE laboratory_id=$1 AND user_id=$2 AND customer_id IS NULL AND capture_duty='reception' AND kind='lab_staff' LIMIT 1",
    [lab, USERS.recepcion])).rows[0].id;
  const dentist = (await sql('SELECT dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND active LIMIT 1', [lab, customer])).rows[0].dentist_id;
  const item = (await sql(`SELECT ci.id,ci.current_version,cv.unit,cv.details_schema_version FROM catalog_items ci
    JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(ci.laboratory_id,ci.id,ci.current_version)
    WHERE ci.laboratory_id=$1 AND ci.category='fija' AND cv.enabled LIMIT 1`, [lab])).rows[0];
  draftId = randomUUID();
  const workId = randomUUID();
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    await c.query(`INSERT INTO orders(laboratory_id,id,captured_by,submitted_by,submitted_at,contract_version,customer_id,capture_context_id,capture_schema)
      VALUES($1,$2,$3,NULL,NULL,2,$4,$5,'captura-v1')`, [lab, draftId, USERS.recepcion, customer, context]);
    await c.query(`INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,patient_reference,requesting_dentist_id)
      VALUES($1,$2,1,'Borrador CA002 SINTÉTICO',$3)`, [lab, draftId, dentist]);
    await c.query('INSERT INTO works(laboratory_id,id,order_id,position) VALUES($1,$2,$3,1)', [lab, workId, draftId]);
    await c.query(`INSERT INTO work_versions(laboratory_id,work_id,work_revision,catalog_item_id,catalog_item_version,description,quantity,unit,details_schema_version,details)
      VALUES($1,$2,1,$3,$4,'Trabajo CA002 SINTÉTICO',1,$5,$6,'{}')`, [lab, workId, item.id, item.current_version, item.unit, item.details_schema_version]);
    await c.query('SET CONSTRAINTS ALL IMMEDIATE');
    await c.query('COMMIT');
  } catch (error) { await c.query('ROLLBACK'); throw error; }
  finally { c.release(); }
  submitted = await capturarOrden(http, recepcion, {patient: 'Enviada CA002 SINTÉTICO'});
});
after(async () => { await app?.close(); await owner.end(); });

test('CA-002: el borrador privado no entra a la lista ni al corte del tablero', async () => {
  const list = await http.get(admin, '/api/v1/tablero/ordenes');
  assert.equal(list.status, 200, JSON.stringify(list.body));
  assert.ok(list.body.items.some(x => x.order_id === submitted.orderId));
  assert.ok(!list.body.items.some(x => x.order_id === draftId));
  const cut = await http.post(admin, '/api/v1/tablero/ordenes/consultas', {});
  assert.equal(cut.status, 201, JSON.stringify(cut.body));
  const page = await http.get(admin, `/api/v1/tablero/ordenes?consulta_id=${cut.body.consulta_id}`);
  assert.equal(page.status, 200, JSON.stringify(page.body));
  assert.ok(!page.body.items.some(x => x.order_id === draftId));
});

test('CA-002: Caja no acepta asociar efectivo nuevo a un borrador y conserva órdenes enviadas', async () => {
  const courier = (await sql("SELECT id FROM staff_members WHERE laboratory_id=$1 AND employee_code='MEN-01'", [lab])).rows[0].id;
  const body = {customer_id: customer, courier_staff_id: courier, amount: '1.00', order_id: draftId};
  const rejected = await http.post(logistica, '/api/v1/logistica/caja', body);
  assert.equal(rejected.status, 409, JSON.stringify(rejected.body));
  assert.equal(rejected.body.code, 'ORDEN_NO_OPERATIVA');
  const accepted = await http.post(logistica, '/api/v1/logistica/caja', {...body, order_id: submitted.orderId});
  assert.equal(accepted.status, 201, JSON.stringify(accepted.body));
});

test('CA-002: salud excluye orden cancelada de cobertura y no la marca como cargo distinto', async () => {
  await aprobarOrden(http, coordinador, submitted.orderId);
  const beforeHealth = await http.get(direccion, '/api/v1/inteligencia/salud?actualizar=1');
  assert.equal(beforeHealth.status, 200, JSON.stringify(beforeHealth.body));
  // Denominador de «órdenes aprobadas no canceladas»: SQL directo y la cobertura finanzas_cargo (mismo criterio, con importe > 0).
  const aprobadasNoCanceladas = async (soloConImporte = false) => (await sql(`SELECT count(*)::int AS n FROM order_admin WHERE laboratory_id=$1
    AND review_status='revisada_conforme' AND cancelled_at IS NULL${soloConImporte ? ' AND amount>0' : ''}`, [lab])).rows[0].n;
  const denAntes = await aprobadasNoCanceladas(), denFinanzasAntes = await aprobadasNoCanceladas(true);
  assert.equal(beforeHealth.body.coberturas.find(x => x.id === 'finanzas_cargo').den, denFinanzasAntes);
  const revision = (await sql('SELECT revision::text FROM order_admin WHERE laboratory_id=$1 AND order_id=$2', [lab, submitted.orderId])).rows[0].revision;
  const canceled = await http.post(coordinador, `/api/v1/tablero/ordenes/${submitted.orderId}/cancelacion`,
    {expected_revision: revision, reason: 'Cambio de cliente CA002 SINTÉTICO'});
  assert.equal(canceled.status, 200, JSON.stringify(canceled.body));
  const health = await http.get(direccion, '/api/v1/inteligencia/salud?actualizar=1');
  assert.equal(health.status, 200, JSON.stringify(health.body));
  assert.equal(await aprobadasNoCanceladas(), denAntes - 1, 'la orden cancelada sale del denominador de órdenes aprobadas');
  assert.equal(health.body.coberturas.find(x => x.id === 'finanzas_cargo').den, await aprobadasNoCanceladas(true));
  const folio = (await sql('SELECT folio FROM order_admin WHERE laboratory_id=$1 AND order_id=$2', [lab, submitted.orderId])).rows[0].folio;
  assert.ok(!health.body.conflictos.find(x => x.id === 'cargo_distinto_importe').ejemplos.includes(folio));
  const courier = (await sql("SELECT id FROM staff_members WHERE laboratory_id=$1 AND employee_code='MEN-01'", [lab])).rows[0].id;
  const rejected = await http.post(logistica, '/api/v1/logistica/caja',
    {customer_id: customer, courier_staff_id: courier, amount: '1.00', order_id: submitted.orderId});
  assert.equal(rejected.status, 409, JSON.stringify(rejected.body));
  assert.equal(rejected.body.code, 'ORDEN_NO_OPERATIVA');
});

test('Sedes apagadas: salud no publica las coberturas de sede', async () => {
  const health = await http.get(direccion, '/api/v1/inteligencia/salud?actualizar=1');
  assert.equal(health.status, 200, JSON.stringify(health.body));
  for (const id of ['ordenes_sede', 'ordenes_sin_sede']) assert.equal(health.body.coberturas.find(x => x.id === id), undefined, id);
});
