import {randomUUID} from 'node:crypto';
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {owner, config, USERS, sesion, nuevaApp, cliente} from './helpers.js';

let app, http;

before(async () => {
  app = await nuevaApp({dispatcher: false});
  http = cliente(app);
});

after(async () => {
  await app?.close();
  await owner.end();
});

// Pestaña «Borradores» de Órdenes de trabajo (David, 2026-10-19). R-163/DEC-CAP-79: un borrador es privado de quien lo
// capturó; la lista solo trae los de la persona de la sesión, sin folio, con el contexto con el que se abre.
test('Borradores: la lista trae solo los borradores propios, con paciente, dentista y contexto, sin folio', async () => {
  const marker = `Borrador lista ${randomUUID()}`;
  const ids = [randomUUID(), randomUUID()];
  const c = await owner.connect();
  let source;
  try {
    await c.query('BEGIN');
    source = (await c.query(`SELECT oc.id AS context_id,cd.customer_id,cd.dentist_id,
        ci.id AS item_id,ci.current_version,cv.unit,cv.details_schema_version
      FROM order_contexts oc
      JOIN customer_dentists cd ON cd.laboratory_id=oc.laboratory_id
      JOIN catalog_items ci ON ci.laboratory_id=oc.laboratory_id AND ci.category='fija'
      JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(ci.laboratory_id,ci.id,ci.current_version)
      WHERE oc.laboratory_id=$1 AND oc.user_id=$2 AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND oc.customer_id IS NULL AND cd.active AND cv.enabled
      ORDER BY oc.id,cd.dentist_id,ci.id LIMIT 1`, [config.labId, USERS.recepcion])).rows[0];
    assert.ok(source, 'se requieren contexto, dentista vinculado y concepto sintéticos de la semilla');

    for (const id of ids) {
      const work = randomUUID();
      await c.query(`INSERT INTO orders(laboratory_id,id,captured_by,submitted_by,submitted_at,contract_version,customer_id,capture_context_id,capture_schema)
        VALUES($1,$2,$3,NULL,NULL,2,$4,$5,'captura-v1')`,
      [config.labId, id, USERS.recepcion, source.customer_id, source.context_id]);
      await c.query(`INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,patient_reference,requesting_dentist_id)
        VALUES($1,$2,1,$3,$4)`, [config.labId, id, marker, source.dentist_id]);
      await c.query('INSERT INTO works(laboratory_id,id,order_id,position) VALUES($1,$2,$3,1)', [config.labId, work, id]);
      await c.query(`INSERT INTO work_versions(laboratory_id,work_id,work_revision,catalog_item_id,catalog_item_version,description,quantity,unit,instructions,details_schema_version,details)
        VALUES($1,$2,1,$3,$4,'Trabajo de prueba SINTÉTICO',1,$5,NULL,$6,'{}')`,
      [config.labId, work, source.item_id, source.current_version, source.unit, source.details_schema_version]);
    }
    await c.query('SET CONSTRAINTS ALL IMMEDIATE');
    await c.query('COMMIT');
  } catch (error) {
    await c.query('ROLLBACK');
    throw error;
  } finally {
    c.release();
  }

  const recepcion = await sesion('recepcion');
  const propia = await http.get(recepcion, '/api/v1/captura/borradores');
  assert.equal(propia.status, 200, JSON.stringify(propia.body));
  const mias = propia.body.items.filter(item => item.patient_reference === marker);
  assert.deepEqual(mias.map(item => item.order_id).sort(), [...ids].sort());
  assert.ok(propia.body.total >= 2);
  assert.equal(propia.body.total, propia.body.items.length);
  for (const item of mias) {
    assert.equal(item.context_id, source.context_id, 'se abre con la recepción global de quien lo capturó');
    assert.ok(item.dentist_name, 'trae el nombre del dentista');
    assert.ok(item.customer_name, 'trae el nombre del cliente');
    assert.ok(item.created_at);
    assert.equal(item.published, false);
    assert.equal('folio' in item, false, 'un borrador no tiene folio');
  }

  // Otra persona del laboratorio, aun con todos los permisos, no ve borradores ajenos.
  for (const user of ['admin', 'coordinador']) {
    const ajena = await http.get(await sesion(user), '/api/v1/captura/borradores');
    assert.equal(ajena.status, 200, JSON.stringify(ajena.body));
    assert.equal(ajena.body.items.some(item => ids.includes(item.order_id)), false, `${user} no ve borradores ajenos`);
  }

  // Un borrador descartado (comando real de la Captura) sale de la lista.
  const detalle = await app.inject({url: `/api/v1/captura/ordenes/${ids[0]}`, headers: {cookie: `innovatech_session=${recepcion.token}`,
    origin: config.origin, 'x-order-context': source.context_id}});
  assert.equal(detalle.statusCode, 200, detalle.body);
  const descarte = await http.post(recepcion, `/api/v1/captura/ordenes/${ids[0]}/descartar`,
    {context_id: source.context_id, expected_revision: detalle.json().revision});
  assert.equal(descarte.status, 200, JSON.stringify(descarte.body));
  const despues = await http.get(recepcion, '/api/v1/captura/borradores');
  assert.deepEqual(despues.body.items.filter(item => item.patient_reference === marker).map(item => item.order_id), [ids[1]]);

  // Sin sesión no hay lista.
  const anonima = await app.inject({method: 'GET', url: '/api/v1/captura/borradores'});
  assert.equal(anonima.statusCode, 401);
});
