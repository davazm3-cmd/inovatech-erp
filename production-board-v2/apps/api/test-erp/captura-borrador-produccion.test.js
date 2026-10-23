import {randomUUID} from 'node:crypto';
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {owner, config, USERS, sesion, nuevaApp, cliente} from './helpers.js';

let app, http, admin;

before(async () => {
  app = await nuevaApp({dispatcher: false});
  http = cliente(app);
  admin = await sesion('admin');
});

after(async () => {
  await app?.close();
  await owner.end();
});

// CA-002: el tablero de Producción no recibe borradores privados de Captura.
// Usa dos órdenes sintéticas con la misma posición de trabajo para detectar también
// la colisión de identificadores visibles cuando ambas carecen de folio.
test('CA-002: dos borradores sin enviar no aparecen en consultas de Producción', async () => {
  const marker = `Borrador privado Produccion ${randomUUID()}`;
  const ids = [randomUUID(), randomUUID()];
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    const source = (await c.query(`SELECT oc.id AS context_id,cd.customer_id,cd.dentist_id,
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

  const drafts = (await owner.query(`SELECT o.id,o.submitted_at,a.review_status,a.folio
    FROM orders o JOIN order_admin a ON (a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)
    WHERE o.laboratory_id=$1 AND o.id=ANY($2::uuid[])`, [config.labId, ids])).rows;
  assert.equal(drafts.length, 2);
  assert.ok(drafts.every(row => row.submitted_at === null && row.review_status === 'borrador' && row.folio === null));

  const cut = await http.post(admin, '/api/v1/produccion/tablero/consultas', {q: marker});
  assert.equal(cut.status, 201, JSON.stringify(cut.body));
  const page = await http.get(admin, `/api/v1/produccion/tablero?consulta_id=${cut.body.consulta_id}&limit=5`);
  assert.equal(page.status, 200, JSON.stringify(page.body));
  assert.equal(page.body.total, 0, 'los borradores privados no cuentan como trabajos por incorporar');
  assert.deepEqual(page.body.items, []);
  assert.equal(page.body.next_cursor, null);
});
