import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, capturarOrden, config, ALMACEN_PRINCIPAL} from './helpers.js';
import {createDispatcher} from '../src/dispatcher.js';
import {poolRuntime} from '../src/conexiones.js';

// David (2026-12-08): «SI vuelve a faltar material el sistema lo vuelve a detener». Camino real de la degradación: una persona libera
// a mano la UP retenida por material, luego una merma deja la existencia por debajo de lo comprometido (la reserva pasa a faltante,
// D3) y la unidad vuelve a «Falta de material». Base propia: cambia la receta de «Prótesis parcial acrílica» y crea operaciones del sistema.
let app, http, runtime;
const S = {};
const lab = config.labId;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
const GUARDA = 'Prótesis parcial acrílica · EJEMPLO';
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  runtime = poolRuntime(config);
  for (const u of ['recepcion', 'coordinador', 'almacen']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await runtime.end(); await owner.end();});

test('liberada a mano, la unidad vuelve a «Falta de material» cuando una merma degrada su reserva; la merma responde igual', async () => {
  let r = await http.post(S.almacen, '/api/v1/inventario/articulos', {code: `DG-${sufijo}`, name: `Material DG ${sufijo} (prueba)`, unit: 'unidad', category_code: 'consumibles'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const sku = r.body.sku_id;
  const guarda = (await owner.query(`SELECT ci.id FROM catalog_items ci JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(ci.laboratory_id,ci.id,ci.current_version)
    WHERE ci.laboratory_id=$1 AND v.display_name=$2`, [lab, GUARDA])).rows[0].id;
  const original = (await http.get(S.coordinador, `/api/v1/produccion/recetas/${guarda}`)).body;
  r = await http.post(S.coordinador, `/api/v1/produccion/recetas/${guarda}`, {expected_version: original.recipe_version, reason: 'Material de prueba DG', notes: null,
    lines: [{sku_id: sku, quantity: '2'}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const fecha = (await owner.query("SELECT ((clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date+300)::text AS d")).rows[0].d;
  const recibir = async q => {
    const x = await http.post(S.almacen, '/api/v1/inventario/recepciones', {contract_version: '1', warehouse_id: ALMACEN_PRINCIPAL, reference: `DG ${sufijo}`,
      lines: [{sku_id: sku, new_lot: {code: `DG-${sufijo}-${randomUUID().slice(0, 4)}`, expires_at: fecha}, quantity: q}]});
    assert.equal(x.status, 201, JSON.stringify(x.body));
    return x.body.lines[0].lot_id;
  };
  const lote = await recibir('3');
  const {orderId} = await capturarOrden(http, S.recepcion, {variant: GUARDA, quantity: '2', patient: `Paciente DG ${sufijo} · SINTÉTICO`});
  const ids = (await owner.query("SELECT id FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND published_at IS NULL AND type='orden_enviada'", [lab, orderId])).rows.map(x => x.id);
  await createDispatcher(runtime, config, {eventIds: ids, batch: ids.length + 1, onError: e => assert.fail(e.message)}).tick();
  const d = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`)).body;
  const q = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cotizacion`)).body;
  r = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: d.revision, priority: 'normal', committed_due_date: q.suggested_committed_due_date, incorporar: true});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const unidad = async () => (await owner.query('SELECT id,revision::text AS revision,on_hold_at,hold_reason FROM production_units WHERE laboratory_id=$1 AND order_id=$2', [lab, orderId])).rows[0];
  const reserva = async () => (await owner.query('SELECT status FROM stock_reservations WHERE laboratory_id=$1 AND order_id=$2 AND sku_id=$3', [lab, orderId, sku])).rows[0].status;
  assert.equal(await reserva(), 'faltante', 'demanda 4, existencia 3');
  let u = await unidad();
  assert.equal(u.hold_reason, 'Falta de material');
  // Una persona la libera a mano.
  r = await http.post(S.coordinador, `/api/v1/produccion/unidades/${u.id}/liberar-espera`, {expected_revision: u.revision});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  // Llega 1 más: la reserva se restablece; la unidad sigue libre.
  await recibir('1');
  assert.equal(await reserva(), 'reservada');
  assert.equal((await unidad()).on_hold_at, null);
  // Merma por el camino real: la existencia utilizable (4 − 1) queda por debajo de lo comprometido (4).
  r = await http.post(S.almacen, '/api/v1/inventario/mermas', {kind: 'merma', lot_id: lote, warehouse_id: ALMACEN_PRINCIPAL, quantity: '1', reason_code: 'manipulacion', note: 'Pieza dañada (prueba DG)'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.deepEqual(Object.keys(r.body).sort(), ['folio', 'kind', 'loss_id', 'movement_id', 'operation_id', 'quantity', 'unit']);
  assert.equal(await reserva(), 'faltante');
  u = await unidad();
  assert.ok(u.on_hold_at, 'el faltante nuevo (degradación) la retiene otra vez');
  assert.equal(u.hold_reason, 'Falta de material');
});
