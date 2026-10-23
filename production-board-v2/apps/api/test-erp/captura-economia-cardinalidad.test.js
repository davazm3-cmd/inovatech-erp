import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {owner, config, nuevaApp, cliente, sesion, capturarOrden, aprobarOrden} from './helpers.js';
import {rentabilidadUnidades} from '../src/dominio/rentabilidad.js';

let app, http, recepcion, coordinador, direccion, clinic, initialPortal;
before(async () => {
  app = await nuevaApp({dispatcher: false});
  http = cliente(app);
  [recepcion, coordinador, direccion] = await Promise.all(['recepcion', 'coordinador', 'direccion'].map(sesion));
  clinic = (await owner.query("SELECT customer_id AS id FROM customer_profiles WHERE laboratory_id=$1 AND code='CLN-001'", [config.labId])).rows[0];
  assert.ok(clinic);
  const r = await http.get(recepcion, `/api/v1/dentistas/clientes/${clinic.id}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  initialPortal = r.body.portal;
});
after(async () => {
  if (initialPortal) {
    const current = (await http.get(recepcion, `/api/v1/dentistas/clientes/${clinic.id}`)).body.portal;
    const r = await http.post(recepcion, `/api/v1/dentistas/clientes/${clinic.id}/portal/configuracion`, {
      expected_revision: current.revision, visibilidad: initialPortal.visibilidad,
      quien_crea: initialPortal.quien_crea, quien_aprueba: initialPortal.quien_aprueba, responsable_id: initialPortal.responsable_id,
    });
    assert.equal(r.status, 200, JSON.stringify(r.body));
  }
  await app?.close();
  await owner.end();
});

test('CA-002: líneas adicionales e historial de cotización no duplican tipos ni rentabilidad de UP', async () => {
  const configured = await http.post(recepcion, `/api/v1/dentistas/clientes/${clinic.id}/portal/configuracion`, {
    expected_revision: initialPortal.revision, visibilidad: ['ordenes', 'estado_cuenta', 'tipos_trabajo'],
    quien_crea: initialPortal.quien_crea, quien_aprueba: initialPortal.quien_aprueba, responsable_id: initialPortal.responsable_id,
  });
  assert.equal(configured.status, 200, JSON.stringify(configured.body));
  const types = async () => {
    const r = await http.get(direccion, `/api/v1/dentistas/clientes/${clinic.id}/portal`);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return r.body.tipos.find(x => x.categoria === 'fija') ?? {trabajos: 0, ordenes: 0, monto: '0.00'};
  };
  const before = await types();
  const order = await capturarOrden(http, recepcion, {customerCode: 'CLN-001', patient: 'Cardinalidad económica SINTÉTICA'});
  const approved = await aprobarOrden(http, coordinador, order.orderId, {incorporar: true});
  assert.equal(approved.units.length, 1);
  const c = await owner.connect();
  let expected;
  try {
    await c.query('BEGIN');
    const q = (await c.query(`SELECT o.revision AS order_revision, coalesce(a.frozen_quote_revision,a.current_quote_revision) AS quote_revision,
        w.id AS work_id, w.work_revision, v.catalog_item_id, qw.subtotal::text AS subtotal, qw.total::text AS total,
        (SELECT coalesce(max(p.line_no),0) FROM order_price_lines p WHERE p.laboratory_id=o.laboratory_id AND p.order_id=o.id
          AND p.quote_revision=coalesce(a.frozen_quote_revision,a.current_quote_revision)) AS last_line
      FROM orders o JOIN order_admin a ON (a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)
      JOIN works w ON (w.laboratory_id,w.order_id)=(o.laboratory_id,o.id)
      JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
      JOIN order_quote_works qw ON (qw.laboratory_id,qw.order_id,qw.quote_revision,qw.work_id)=
        (o.laboratory_id,o.id,coalesce(a.frozen_quote_revision,a.current_quote_revision),w.id)
      WHERE o.laboratory_id=$1 AND o.id=$2`, [config.labId, order.orderId])).rows[0];
    assert.ok(q?.quote_revision && q.subtotal && q.total);
    expected = q;
    // Una segunda línea cotizable del mismo trabajo y una revisión archivada forman un producto cartesiano en la consulta antigua.
    await c.query(`INSERT INTO order_price_lines(laboratory_id,order_id,quote_revision,line_no,work_id,work_revision,catalog_item_id,
        quantity,unit_price,line_amount) VALUES($1,$2,$3,$4,$5,$6,$7,1,0,0)`,
    [config.labId, order.orderId, q.quote_revision, q.last_line + 1, q.work_id, q.work_revision, q.catalog_item_id]);
    const archivedRevision = Number(q.quote_revision) + 1;
    await c.query(`INSERT INTO order_quotes(laboratory_id,order_id,quote_revision,kind,base_order_revision,total,missing_count)
      VALUES($1,$2,$3,'legado',$4,9999,0)`, [config.labId, order.orderId, archivedRevision, q.order_revision]);
    await c.query(`INSERT INTO order_quote_works(laboratory_id,order_id,quote_revision,work_id,work_revision,subtotal,total)
      VALUES($1,$2,$3,$4,$5,9999,9999)`, [config.labId, order.orderId, archivedRevision, q.work_id, q.work_revision]);
    await c.query(`INSERT INTO order_price_lines(laboratory_id,order_id,quote_revision,line_no,work_id,work_revision,catalog_item_id,
        quantity,unit_price,line_amount) VALUES($1,$2,$3,1,$4,$5,$6,1,9999,9999)`,
    [config.labId, order.orderId, archivedRevision, q.work_id, q.work_revision, q.catalog_item_id]);
    await c.query('COMMIT');
  } catch (error) {
    await c.query('ROLLBACK');
    throw error;
  } finally {c.release();}
  const afterTypes = await types();
  assert.equal(afterTypes.trabajos, before.trabajos + 1);
  assert.equal(afterTypes.ordenes, before.ordenes + 1);
  assert.equal(Number(afterTypes.monto) - Number(before.monto), Number(expected.subtotal));
  const unitIds = (await owner.query('SELECT id FROM production_units WHERE laboratory_id=$1 AND order_id=$2',
    [config.labId, order.orderId])).rows.map(row => row.id);
  assert.equal(unitIds.length, 1);
  const units = await rentabilidadUnidades(owner, {lab: config.labId, unitIds, vis: {
    material: false, mano_obra: false, material_motivo: 'sin_permiso', mano_obra_motivo: 'sin_permiso',
  }});
  assert.equal(units.length, 1);
  assert.equal(units[0].ingreso, expected.total);
});
