import test, {before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, config, USERS, sesion, nuevaApp, cliente} from './helpers.js';
import {customerOrderBody, parse} from '../src/contracts.js';

let app, http, recepcion, base;
before(async () => {
  app = await nuevaApp({dispatcher: false});
  http = cliente(app);
  recepcion = await sesion('recepcion');
  const ctx = (await owner.query(`SELECT oc.id,cp.customer_id FROM order_contexts oc
    JOIN customer_profiles cp ON cp.laboratory_id=oc.laboratory_id
    WHERE oc.laboratory_id=$1 AND oc.user_id=$2 AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND oc.customer_id IS NULL AND cp.code='CLN-001'`,
  [config.labId, USERS.recepcion])).rows[0];
  const dentist = (await owner.query('SELECT dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND active ORDER BY dentist_id LIMIT 1',
    [config.labId, ctx.customer_id])).rows[0].dentist_id;
  const item = (await owner.query(`SELECT i.id,i.category,i.current_version,v.unit,v.details_schema_version
    FROM catalog_items i JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version)
    WHERE i.laboratory_id=$1 AND v.display_name='Corona de zirconio · EJEMPLO'`, [config.labId])).rows[0];
  base = {contract_version: '2', customer_id: ctx.customer_id, context_id: ctx.id,
    header: {patient_reference: 'Paciente SINTÉTICO', requesting_dentist_id: dentist},
    works: [{client_work_key: randomUUID(), category: item.category, catalog_item_id: item.id,
      catalog_item_version: String(item.current_version), quantity: '1', unit: item.unit,
      details_schema_version: item.details_schema_version, details: {}}]};
});
after(async () => {await app?.close(); await owner.end();});
const enviar = body => http.post(recepcion, '/api/v1/orders', body, {extraHeaders: {'x-order-context': base.context_id}});
const conteos = async () => (await owner.query(`SELECT
  (SELECT count(*) FROM orders WHERE laboratory_id=$1)::text AS orders,
  (SELECT count(*) FROM operations WHERE laboratory_id=$1)::text AS operations,
  (SELECT count(*) FROM business_events WHERE laboratory_id=$1)::text AS events`, [config.labId])).rows[0];

test('CA-034/V-030: 301 caracteres se rechazan con mensaje exacto sin persistencia ni truncamiento', async () => {
  const antes = await conteos();
  const nombre = 'X'.repeat(301);
  for (const patient_reference of [nombre, `  ${nombre}  `]) {
    const body = {...base, header: {...base.header, patient_reference}};
    const r = await enviar(body);
    assert.equal(r.status, 400);
    assert.equal(r.body.code, 'DATOS_INVALIDOS');
    assert.equal(r.body.message, 'El nombre del paciente admite hasta 300 caracteres; lleva 301. Acórtelo para guardar.');
    assert.equal(body.header.patient_reference, patient_reference);
    assert.deepEqual(await conteos(), antes);
  }
});

test('CA-034: 300 caracteres se guardan íntegros tras quitar solo espacios de bordes', async () => {
  const nombre = 'P'.repeat(150) + '  ' + 'Q'.repeat(148);
  assert.equal(nombre.length, 300);
  const r = await enviar({...base, header: {...base.header, patient_reference: `  ${nombre}  `}});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const guardado = (await owner.query('SELECT patient_reference FROM order_header_versions WHERE laboratory_id=$1 AND order_id=$2 AND header_revision=1',
    [config.labId, r.body.order_id])).rows[0];
  assert.equal(guardado.patient_reference, nombre);
});

test('La mejora V-030 conserva los rechazos de otros campos y no expone valores', () => {
  const value = {...base, header: {...base.header, requesting_dentist_id: 'NO-ES-UUID'}};
  assert.throws(() => parse(customerOrderBody, value), error => {
    assert.equal(error.status, 400);
    assert.equal(error.code, 'DATOS_INVALIDOS');
    assert.match(error.message, /requesting_dentist_id/);
    assert.ok(!error.message.includes('NO-ES-UUID'));
    return true;
  });
});
