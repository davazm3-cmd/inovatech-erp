import {randomUUID} from 'node:crypto';
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {owner, config, USERS, sesion, nuevaApp, cliente} from './helpers.js';

let app, http, recepcion, admin;
before(async () => {
  app = await nuevaApp({dispatcher: false});
  http = cliente(app);
  recepcion = await sesion('recepcion');
  admin = await sesion('admin');
});
after(async () => {await app?.close(); await owner.end();});

// CA-002: el borrador privado no pertenece a ninguna proyección de Dentistas.
test('CA-002: dos borradores sin enviar no alteran listas ni conteos CRM', async () => {
  const marker = `CRM borrador SINTÉTICO ${randomUUID()}`;
  const ids = [randomUUID(), randomUUID()];
  const source = (await owner.query(`SELECT oc.id AS context_id,cd.customer_id,cd.dentist_id,
      ci.id AS item_id,ci.current_version,cv.unit,cv.details_schema_version
    FROM order_contexts oc JOIN customer_dentists cd ON cd.laboratory_id=oc.laboratory_id
    JOIN catalog_items ci ON ci.laboratory_id=oc.laboratory_id AND ci.category='fija'
    JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(ci.laboratory_id,ci.id,ci.current_version)
    WHERE oc.laboratory_id=$1 AND oc.user_id=$2 AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND oc.customer_id IS NULL AND cd.active AND cv.enabled
    ORDER BY oc.id,cd.dentist_id,ci.id LIMIT 1`, [config.labId, USERS.recepcion])).rows[0];
  assert.ok(source, 'se requieren contexto, dentista vinculado y concepto sintéticos de la semilla');
  const customer = source.customer_id, dentist = source.dentist_id;
  const get = async url => {
    const r = await http.get(recepcion, url);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return r.body;
  };
  const before = {
    history: await get(`/api/v1/dentistas/historial?cliente=${customer}&limit=5`),
    customer: await get(`/api/v1/dentistas/clientes/${customer}`),
    doctor: await get(`/api/v1/dentistas/doctores/${dentist}`),
    summary: await get('/api/v1/dentistas/resumen'),
    stats: await get(`/api/v1/dentistas/estadisticas?periodo=todo&cliente=${customer}&dentista=${dentist}`),
  };
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    for (const id of ids) {
      await c.query(`INSERT INTO orders(laboratory_id,id,captured_by,submitted_by,submitted_at,contract_version,customer_id,capture_context_id,capture_schema)
        VALUES($1,$2,$3,NULL,NULL,2,$4,$5,'captura-v1')`, [config.labId,id,USERS.recepcion,customer,source.context_id]);
      await c.query(`INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,patient_reference,requesting_dentist_id)
        VALUES($1,$2,1,$3,$4)`, [config.labId,id,marker,dentist]);
      const work = randomUUID();
      await c.query('INSERT INTO works(laboratory_id,id,order_id,position) VALUES($1,$2,$3,1)', [config.labId,work,id]);
      await c.query(`INSERT INTO work_versions(laboratory_id,work_id,work_revision,catalog_item_id,catalog_item_version,description,quantity,unit,instructions,details_schema_version,details)
        VALUES($1,$2,1,$3,$4,'Trabajo de prueba SINTÉTICO',1,$5,NULL,$6,'{}')`,
      [config.labId,work,source.item_id,source.current_version,source.unit,source.details_schema_version]);
    }
    await c.query('SET CONSTRAINTS ALL IMMEDIATE');
    await c.query('COMMIT');
  } catch (e) {await c.query('ROLLBACK'); throw e;}
  finally {c.release();}
  const persisted = (await owner.query(`SELECT o.id,o.submitted_at,oa.review_status FROM orders o JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id)
    WHERE o.laboratory_id=$1 AND o.id=ANY($2::uuid[])`, [config.labId, ids])).rows;
  assert.equal(persisted.length, 2);
  assert.ok(persisted.every(x => x.submitted_at === null && x.review_status === 'borrador'));
  const history = await get(`/api/v1/dentistas/historial?cliente=${customer}&limit=5`);
  const customerAfter = await get(`/api/v1/dentistas/clientes/${customer}`);
  const doctorAfter = await get(`/api/v1/dentistas/doctores/${dentist}`);
  const summaryAfter = await get('/api/v1/dentistas/resumen');
  const statsAfter = await get(`/api/v1/dentistas/estadisticas?periodo=todo&cliente=${customer}&dentista=${dentist}`);
  assert.equal(history.total, before.history.total);
  assert.equal(history.filtrados, before.history.filtrados);
  assert.ok(history.items.every(x => !ids.includes(x.order_id)));
  assert.deepEqual(customerAfter.ordenes, before.customer.ordenes);
  assert.deepEqual(doctorAfter.estadisticas, before.doctor.estadisticas);
  assert.ok(doctorAfter.casos.every(x => !ids.includes(x.order_id)));
  assert.equal(summaryAfter.conteos.historial, before.summary.conteos.historial);
  assert.deepEqual(statsAfter.ordenes, before.stats.ordenes);
});


test('CA-002: una orden cancelada no aparece en el historial CRM', async () => {
  const id = randomUUID(), contextId = randomUUID(), work = randomUUID(), item = randomUUID(), line = randomUUID();
  const reasonCode = `crm-${randomUUID().slice(0, 8)}`;
  const customer = (await owner.query("SELECT customer_id FROM customer_profiles WHERE laboratory_id=$1 AND code='CLN-001'", [config.labId])).rows[0].customer_id;
  const dentist = (await owner.query('SELECT dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND active LIMIT 1', [config.labId, customer])).rows[0].dentist_id;
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id) VALUES($1,$2,$3,'lab_staff',$4)", [config.labId, contextId, USERS.admin, customer]);
    for (const permission of ['orders.read', 'orders.create'])
      await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,$3)', [config.labId, contextId, permission]);
    await c.query("INSERT INTO orders(laboratory_id,id,captured_by,submitted_by,contract_version,customer_id,capture_context_id,submitted_context_id,capture_schema) VALUES($1,$2,$3,$3,2,$4,$5,$5,'captura-v1')", [config.labId, id, USERS.admin, customer, contextId]);
    await c.query("INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,patient_reference,requesting_dentist_id,dentition) VALUES($1,$2,1,'CRM cancelación SINTÉTICA',$3,'adulta')", [config.labId, id, dentist]);
    await c.query("INSERT INTO catalog_items(laboratory_id,id,category) VALUES($1,$2,'servicios')", [config.labId, item]);
    await c.query("INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days) VALUES($1,$2,1,'Servicio CRM SINTÉTICO','conjunto','sin-detalles-v1',true,true,'principal','servicio crm sintetico','cantidad','no_aplica','no_aplica',0)", [config.labId, item]);
    await c.query('INSERT INTO works(laboratory_id,id,order_id,position) VALUES($1,$2,$3,1)', [config.labId, work, id]);
    await c.query("INSERT INTO work_versions(laboratory_id,work_id,work_revision,catalog_item_id,catalog_item_version,quantity,unit,details_schema_version,details,urgent) VALUES($1,$2,1,$3,1,1,'conjunto','sin-detalles-v1','{}',false)", [config.labId, work, item]);
    await c.query('INSERT INTO work_lines(laboratory_id,order_id,header_revision,work_id,work_revision,line_no,line_key,catalog_item_id,catalog_item_version,quantity) VALUES($1,$2,1,$3,1,1,$4,$5,1,1)', [config.labId, id, work, line, item]);
    await c.query("INSERT INTO order_sent_items(laboratory_id,order_id,header_revision,item_no,kind,label,other_text) VALUES($1,$2,1,1,'otro','Otro','Modelo SINTÉTICO')", [config.labId, id]);
    await c.query('INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes) VALUES($1,$2,\'motivos_cancelacion\',$3,\'Cancelación CRM SINTÉTICA\',$4)', [config.labId, randomUUID(), reasonCode, JSON.stringify({exige_orden_relacionada:false})]);
    await c.query('COMMIT');
  } catch (error) {await c.query('ROLLBACK'); throw error;}
  finally {c.release();}
  const before = (await owner.query('SELECT revision::text FROM order_admin WHERE laboratory_id=$1 AND order_id=$2', [config.labId, id])).rows[0];
  const cancelled = await http.post(admin, `/api/v1/captura/ordenes/${id}/cancelacion`, {
    context_id: contextId, expected_revision: before.revision, reason_code: reasonCode, reason_text: 'Motivo CRM SINTÉTICO',
  });
  assert.equal(cancelled.status, 200, JSON.stringify(cancelled.body));
  const source = (await owner.query(`SELECT o.id,a.folio,o.customer_id,a.cancelled_at
    FROM orders o JOIN order_admin a ON (a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)
    WHERE o.laboratory_id=$1 AND o.id=$2 AND o.submitted_at IS NOT NULL`, [config.labId, id])).rows[0];
  assert.ok(source?.cancelled_at, 'la orden sintética quedó cancelada por el comando');
  const r = await http.get(recepcion, `/api/v1/dentistas/historial?cliente=${source.customer_id}&q=${encodeURIComponent(source.folio)}&limit=100`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(r.body.items.every(item => item.order_id !== source.id));
});
