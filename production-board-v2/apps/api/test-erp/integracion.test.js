import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, capturarOrden, config} from './helpers.js';

// Reglas entre módulos: una UP lista que ya está consolidada en un envío logístico vigente no se entrega desde el
// tablero de Órdenes (la entrega, con custodia y acuse, corresponde a Logística); fuera del envío sí se entrega.
let app, http;
const S = {};
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['coordinador', 'tecnico', 'calidad', 'recepcion', 'logistica']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await owner.end();});

async function unidadLista() {
  const {orderId} = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-003', variant: 'Rebase de prótesis · EJEMPLO'});
  const d = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`)).body;
  const q = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cotizacion`)).body;
  const ap = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/aprobacion`,
    {expected_revision: d.revision, priority: 'normal', committed_due_date: q.suggested_committed_due_date, incorporar: true});
  assert.equal(ap.status, 200, JSON.stringify(ap.body));
  let unit = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`)).body.units[0];
  for (let i = 0; i < 20 && unit.station_kind !== 'calidad'; i++) {
    const r = await http.post(S.tecnico, `/api/v1/produccion/unidades/${unit.id}/avance`, {expected_revision: unit.revision});
    assert.equal(r.status, 200, JSON.stringify(r.body));
    unit = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`)).body.units[0];
  }
  const checklist = (await http.get(S.calidad, '/api/v1/calidad/checklists')).body.items[0];
  const results = checklist.items.map(i => ({item_id: i.id, ...(i.type === 'check' ? {checked: true} : {value: 'ok'})}));
  const ins = await http.post(S.calidad, `/api/v1/calidad/unidades/${unit.id}/inspeccion`, {expected_revision: unit.revision, checklist_id: checklist.id,
    checklist_version: checklist.current_version, results, outcome: 'aprobada', materials_justification: 'Sin material pendiente (prueba)'});
  assert.equal(ins.status, 200, JSON.stringify(ins.body));
  assert.equal(ins.body.status, 'lista');
  return {orderId, unitId: unit.id};
}

test('la entrega desde el tablero rechaza UP en un envío logístico vigente', async () => {
  const {orderId, unitId} = await unidadLista();
  const envio = await http.post(S.logistica, '/api/v1/logistica/envios', {unit_ids: [unitId]});
  assert.equal(envio.status, 201, JSON.stringify(envio.body));
  const r = await http.post(S.logistica, `/api/v1/tablero/ordenes/${orderId}/entrega`, {received_by: 'Recepción (prueba)'});
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'UNIDAD_EN_ENVIO_LOGISTICO');
  const sigue = (await owner.query('SELECT status FROM production_units WHERE laboratory_id=$1 AND id=$2', [config.labId, unitId])).rows[0];
  assert.equal(sigue.status, 'lista', 'nada se entregó');
});

test('fuera de un envío logístico la entrega desde el tablero procede', async () => {
  const {orderId, unitId} = await unidadLista();
  const r = await http.post(S.logistica, `/api/v1/tablero/ordenes/${orderId}/entrega`, {received_by: 'Recepción (prueba)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const u = (await owner.query('SELECT status FROM production_units WHERE laboratory_id=$1 AND id=$2', [config.labId, unitId])).rows[0];
  assert.equal(u.status, 'entregada');
});

test('carrera tablero ↔ Logística: si una consolidación confirma mientras el tablero entrega, el tablero espera y responde 409 sin duplicar', async () => {
  const {orderId, unitId} = await unidadLista();
  const {customer_id: customerId} = (await owner.query('SELECT customer_id FROM orders WHERE laboratory_id=$1 AND id=$2', [config.labId, orderId])).rows[0];
  const {id: actor} = (await owner.query('SELECT id FROM users WHERE laboratory_id=$1 ORDER BY id LIMIT 1', [config.labId])).rows[0];
  // Consolidación «en curso» en otra transacción: toma la UP como la consolidación real (FOR SHARE), la agrega a un envío
  // nuevo y todavía no confirma.
  const t1 = await owner.connect();
  try {
    await t1.query('BEGIN');
    await t1.query('SELECT 1 FROM production_units WHERE laboratory_id=$1 AND id=$2 FOR SHARE', [config.labId, unitId]);
    const envio = randomUUID();
    await t1.query(`INSERT INTO logistics_shipments(laboratory_id,id,customer_id,destination_name,created_by) VALUES($1,$2,$3,'Destino (prueba de carrera)',$4)`,
      [config.labId, envio, customerId, actor]);
    await t1.query('INSERT INTO logistics_shipment_units(laboratory_id,id,shipment_id,unit_id,added_by) VALUES($1,$2,$3,$4,$5)', [config.labId, randomUUID(), envio, unitId, actor]);
    // El tablero entrega en paralelo y queda esperando un bloqueo; entonces la consolidación confirma.
    const entrega = http.post(S.logistica, `/api/v1/tablero/ordenes/${orderId}/entrega`, {received_by: 'Recepción (prueba de carrera)'});
    for (let i = 0; i < 100; i++) {
      const {n} = (await owner.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock'")).rows[0];
      if (n > 0) break;
      await new Promise(r => setTimeout(r, 50));
    }
    await t1.query('COMMIT');
    const r = await entrega;
    assert.equal(r.status, 409, `el tablero no debe entregar una UP recién consolidada: ${JSON.stringify(r.body)}`);
    assert.equal(r.body.code, 'UNIDAD_EN_ENVIO_LOGISTICO');
  } finally {
    await t1.query('ROLLBACK').catch(() => {});
    t1.release();
  }
  const u = (await owner.query(`SELECT pu.status,(SELECT count(*)::int FROM order_delivery_units d WHERE d.unit_id=pu.id) AS entregas
    FROM production_units pu WHERE pu.laboratory_id=$1 AND pu.id=$2`, [config.labId, unitId])).rows[0];
  assert.deepEqual(u, {status: 'lista', entregas: 0}, 'la UP sigue lista y sin entrega del tablero');
});
