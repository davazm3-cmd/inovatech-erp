import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, capturarOrden, config, pagosYCostos, ALMACEN_PRINCIPAL} from './helpers.js';
import {auditarInventario} from '../src/dominio/consistencia-inventario.js';

// D13 (David, 2026-10-30, opción B, y 2026-12-16: «por lo que usó cada uno»; solo la merma, no el remanente reutilizable;
// migración 278): al cerrar una unidad abierta, su merma se reparte entre los trabajos que la usaron, por su fracción atribuida,
// y entra al costo de cada orden como «merma_repartida». Sobre PostgreSQL real con los comandos reales y datos sintéticos.
let app, http;
const S = {};
const lab = config.labId;
const PRINCIPAL = ALMACEN_PRINCIPAL;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
let seq = 0;
const codigo = p => `${p}-${sufijo}-${++seq}`;
let disco;

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'almacen', 'tecnico', 'recepcion', 'coordinador']) S[u] = await sesion(u);
  const r = await http.post(S.almacen, '/api/v1/inventario/articulos', {code: codigo('DI'), name: `Disco de prueba D13 ${sufijo} · SINTÉTICO`, unit: 'disco',
    yield_per_unit: '10', yield_label: 'coronas'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  disco = {id: r.body.sku_id, code: r.body.sku_code};
  await pagosYCostos(http, S.admin, ['admin']);
});
after(async () => {await pagosYCostos(http, S.admin, ['admin'], false); await app.close(); await owner.end();});

const fecha = async () => (await owner.query("SELECT ((clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date+365)::text AS d")).rows[0].d;
async function recibir(quantity) {
  const r = await http.post(S.almacen, '/api/v1/inventario/recepciones', {contract_version: '1', warehouse_id: PRINCIPAL, reference: `PRUEBA D13 ${sufijo}`,
    lines: [{sku_id: disco.id, new_lot: {code: codigo('L'), expires_at: await fecha()}, quantity}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.lines[0].lot_id;
}
// Orden aprobada e incorporada a producción, con su unidad de producción.
async function enProduccion() {
  const {orderId} = await capturarOrden(http, S.recepcion, {variant: 'Corona de zirconio · EJEMPLO', quantity: '1', patient: `Paciente D13 ${sufijo} · SINTÉTICO`});
  const d = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`)).body;
  const q = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cotizacion`)).body;
  const r = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: d.revision, priority: 'normal',
    committed_due_date: q.suggested_committed_due_date, incorporar: true});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const up = (await owner.query('SELECT id,work_id FROM production_units WHERE laboratory_id=$1 AND order_id=$2', [lab, orderId])).rows[0];
  return {orderId, unitId: up.id, workId: up.work_id};
}
const unidad = async id => (await http.get(S.almacen, '/api/v1/inventario/unidades-abiertas?estado=todas')).body.items.find(x => x.id === id);
const abrir = async lote => {
  const r = await http.post(S.almacen, '/api/v1/inventario/unidades-abiertas', {lot_id: lote, machine: null, note: 'Prueba D13'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.open_unit_id;
};
const atribuir = async (ua, o, quantity) => {
  const r = await http.post(S.tecnico, `/api/v1/inventario/unidades-abiertas/${ua}/atribucion`, {unit_id: o.unitId, quantity});
  assert.equal(r.status, 201, JSON.stringify(r.body));
};
const cerrar = async ua => http.post(S.almacen, `/api/v1/inventario/unidades-abiertas/${ua}/cierre`,
  {expected_revision: (await unidad(ua)).revision, reason_code: 'remanente', note: null});
const cargos = async o => (await owner.query(`SELECT kind,quantity::numeric(14,4)::text AS quantity,unit_cost,movement_id FROM inventory_material_charges($1,'promedio_ponderado',$2)
  WHERE sku_id=$3 ORDER BY kind`, [lab, o.workId, disco.id])).rows;
async function errores() {
  const c = await owner.connect();
  try {
    return (await auditarInventario(c, config)).checks.filter(x => x.level === 'error' && x.failures).map(x => `${x.code}: ${JSON.stringify(x.examples)}`);
  } finally {c.release();}
}

test('D13 · al cerrar, la merma se reparte por lo que usó cada trabajo (2:1), suma exacta y entra al costo de cada orden; el remanente reutilizable no se reparte', async () => {
  const a = await enProduccion(), b = await enProduccion();
  const ua = await abrir(await recibir('1'));
  await atribuir(ua, a, '0.6');
  await atribuir(ua, b, '0.3');
  // Un remanente reutilizable registrado no cambia el reparto: solo la merma se reparte.
  const u = await unidad(ua);
  assert.equal((await http.post(S.tecnico, `/api/v1/inventario/unidades-abiertas/${ua}/remanente`,
    {expected_revision: u.revision, pieces: '1', basis: 'estimacion', note: null})).status, 200);
  const linea = async o => (await owner.query('SELECT consumed::text AS c FROM inventory_material_line($1,$2,$3)', [lab, o.workId, disco.id])).rows[0]?.c ?? null;
  const consumidoAntes = await linea(a);
  const marcas = async o => (await owner.query("SELECT count(*)::int AS n FROM unit_changes WHERE laboratory_id=$1 AND scope_kind='work' AND scope_id=$2",
    [lab, o.workId])).rows[0].n;
  const marcasAntes = [await marcas(a), await marcas(b)];
  const r = await cerrar(ua);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.waste, '0.1000');
  // El reparto deja marca por trabajo: Consumo por UP vuelve a leer los materiales de esos trabajos (263).
  assert.deepEqual([await marcas(a) - marcasAntes[0] > 0, await marcas(b) - marcasAntes[1] > 0], [true, true], 'el cierre marca los trabajos repartidos');
  const partes = Object.fromEntries(r.body.allocations.map(x => [x.work_id, [x.attributed, x.quantity]]));
  assert.deepEqual(partes, {[a.workId]: ['0.6000', '0.0667'], [b.workId]: ['0.3000', '0.0333']});
  // Cada orden lleva su parte como cargo de material, al costo del movimiento de la merma.
  const merma = (await owner.query('SELECT movement_id FROM inventory_losses WHERE laboratory_id=$1 AND open_unit_id=$2', [lab, ua])).rows[0].movement_id;
  for (const [o, q] of [[a, '0.0667'], [b, '0.0333']]) {
    const ch = (await cargos(o)).filter(x => x.kind === 'merma_repartida');
    assert.deepEqual(ch.map(x => [x.quantity, x.movement_id]), [[q, merma]]);
    const costo = (await owner.query("SELECT unit_cost FROM inventory_movement_costs($1,'promedio_ponderado') WHERE movement_id=$2", [lab, merma])).rows[0]?.unit_cost ?? null;
    assert.equal(ch[0].unit_cost, costo);
  }
  // La unidad muestra el reparto; los registros son inmutables; la merma sigue siendo merma de almacén.
  assert.deepEqual((await unidad(ua)).waste_allocations.map(x => x.quantity).sort(), ['0.0333', '0.0667']);
  await assert.rejects(owner.query('UPDATE inventory_loss_allocations SET quantity=1 WHERE laboratory_id=$1 AND open_unit_id=$2', [lab, ua]));
  await assert.rejects(owner.query('DELETE FROM inventory_loss_allocations WHERE laboratory_id=$1 AND open_unit_id=$2', [lab, ua]));
  const rep = (await http.get(S.almacen, '/api/v1/inventario/reportes')).body;
  assert.ok(rep.merma_repartida.registros >= 1, JSON.stringify(rep.merma_repartida));
  // La línea de material (D20) no lo cuenta como consumo.
  assert.equal(await linea(a), consumidoAntes, 'el cierre no cambia lo consumido de la línea de material');
  // El desglose de Rentabilidad de la orden trae el cargo, con su id de movimiento y trabajo.
  const det = await http.get(S.admin, `/api/v1/finanzas/rentabilidad/ordenes/${a.orderId}`);
  assert.equal(det.status, 200, JSON.stringify(det.body));
  const fila = det.body.materiales.find(x => x.movement_type === 'merma_repartida');
  assert.ok(fila, JSON.stringify(det.body.materiales));
  assert.deepEqual([fila.id, fila.quantity], [`${merma}:${a.workId}`, '0.0667']);
  assert.deepEqual(await errores(), []);
});

test('D13 · sin atribuciones la merma no se reparte; la base no deja repartir más que la merma ni otra merma', async () => {
  const ua = await abrir(await recibir('1'));
  const r = await cerrar(ua);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.waste, r.body.allocations], ['1.0000', []]);
  const o = await enProduccion();
  const ua2 = await abrir(await recibir('1'));
  await atribuir(ua2, o, '0.5');
  const r2 = await cerrar(ua2);
  assert.deepEqual(r2.body.allocations.map(x => x.quantity), ['0.5000'], 'un solo trabajo se lleva toda la merma');
  // Defensa de la base: una parte de más, o de la merma de otra unidad, se rechaza.
  const lo = (await owner.query('SELECT id,lot_id FROM inventory_losses WHERE laboratory_id=$1 AND open_unit_id=$2', [lab, ua2])).rows[0];
  const otra = (await owner.query('SELECT id FROM inventory_losses WHERE laboratory_id=$1 AND open_unit_id=$2', [lab, ua])).rows[0];
  const op = (await owner.query('SELECT created_by,operation_id,order_id,work_revision FROM inventory_loss_allocations WHERE laboratory_id=$1 AND loss_id=$2', [lab, lo.id])).rows[0];
  const p = await enProduccion();
  const pw = (await owner.query('SELECT work_revision FROM works WHERE laboratory_id=$1 AND id=$2', [lab, p.workId])).rows[0].work_revision;
  const insertar = (lossId, unit, q) => owner.query(`INSERT INTO inventory_loss_allocations(laboratory_id,id,loss_id,open_unit_id,order_id,work_id,work_revision,sku_id,lot_id,attributed,
    quantity,created_by,operation_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,0.1,$10,$11,$12)`, [lab, randomUUID(), lossId, unit, p.orderId, p.workId, pw, disco.id,
    lo.lot_id, q, op.created_by, op.operation_id]);
  await assert.rejects(insertar(lo.id, ua2, '0.0001'), /pasa de la merma/);
  await assert.rejects(insertar(otra.id, ua2, '0.0001'), /de la merma de su unidad/);
  assert.deepEqual(await errores(), []);
});
