import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, config, pagosYCostos, ALMACEN_PRINCIPAL} from './helpers.js';
import {auditarInventario} from '../src/dominio/consistencia-inventario.js';
import {operacion} from '../src/semillas/_util.js';

// D15 (David, 2026-10-04; migración 046): los errores de captura se corrigen después de capturados, por alguien con privilegio
// (inventario.ajustar). Nada se borra: un contramovimiento ligado deshace la parte equivocada, solo sobre lo que queda, al
// costo del movimiento que deshace. Recepción general, carga inicial, merma y traspaso; lo demás se rechaza con su motivo.
let app, http;
const S = {};
const lab = config.labId;
const PRINCIPAL = ALMACEN_PRINCIPAL;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
let seq = 0;
const codigo = p => `${p}-${sufijo}-${++seq}`;

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'almacen', 'tecnico']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await owner.end();});

const skuDe = async code => (await owner.query('SELECT id FROM skus WHERE laboratory_id=$1 AND code=$2', [lab, code])).rows[0].id;
const almacen = async code => (await owner.query('SELECT id FROM warehouses WHERE laboratory_id=$1 AND code=$2', [lab, code])).rows[0].id;
const fecha = async dias => (await owner.query("SELECT ((clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date+$1::int)::text AS d", [dias])).rows[0].d;
const saldo = async (lot, wh = PRINCIPAL) => (await owner.query('SELECT coalesce(sum(on_hand),0)::text AS q FROM stock_balances WHERE laboratory_id=$1 AND lot_id=$2 AND warehouse_id=$3',
  [lab, lot, wh])).rows[0].q;
const vista = (mov, who = S.almacen) => http.get(who, `/api/v1/inventario/movimientos/${mov}/correccion`);
const corregir = (mov, quantity, who = S.almacen, reason = 'Error de captura (prueba)') => http.post(who, `/api/v1/inventario/movimientos/${mov}/correccion`, {quantity, reason});
async function recibir(code, quantity) {
  const r = await http.post(S.almacen, '/api/v1/inventario/recepciones', {contract_version: '1', warehouse_id: PRINCIPAL, reference: `D15 ${sufijo}`,
    lines: [{sku_id: await skuDe(code), new_lot: {code: codigo('LC'), expires_at: await fecha(300)}, quantity}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.lines[0];
}
async function merma(lot, quantity, wh = PRINCIPAL) {
  const r = await http.post(S.almacen, '/api/v1/inventario/mermas', {kind: 'merma', lot_id: lot, warehouse_id: wh, quantity, reason_code: 'remanente'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body;
}
const costo = async mov => (await owner.query(`SELECT cost_promedio::text AS c,source_promedio AS f FROM inventory_movement_cost_snapshots WHERE laboratory_id=$1 AND movement_id=$2`,
  [lab, mov])).rows[0];
const promedio = async code => (await owner.query('SELECT round(avg,4)::text AS a,qty::text AS q FROM inventory_cost_running WHERE laboratory_id=$1 AND sku_id=$2',
  [lab, await skuDe(code)])).rows[0];
async function auditoria() {
  const c = await owner.connect();
  try {return (await auditarInventario(c, config)).checks.filter(x => x.level === 'error' && x.failures).map(x => `${x.code}: ${JSON.stringify(x.examples)}`);}
  finally {c.release();}
}

test('D15: una recepción se corrige solo sobre lo que queda, con un contramovimiento ligado al costo de la entrada; el promedio vuelve a ser el de antes', async () => {
  const antes = await promedio('SKU-RESINA');
  const rec = await recibir('SKU-RESINA', '10');
  let v = (await vista(rec.movement_id)).body;
  assert.deepEqual([v.kind, v.correctable, v.max, v.corrected], ['recepcion', true, '10.0000', '0.0000']);
  let r = await corregir(rec.movement_id, '4');
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.match(r.body.folio, /^COR-\d{5}$/);
  assert.equal(await saldo(rec.lot_id), '6.0000');
  const leg = (await owner.query('SELECT out_movement_id FROM inventory_capture_corrections WHERE laboratory_id=$1 AND id=$2', [lab, r.body.correction_id])).rows[0].out_movement_id;
  const [cOrig, cLeg] = [await costo(rec.movement_id), await costo(leg)];
  assert.deepEqual([cLeg.c, cLeg.f], [cOrig.c, 'correccion'], 'el contramovimiento toma el costo de la entrada que deshace');
  const k = (await http.get(S.almacen, `/api/v1/inventario/kardex?lot_id=${rec.lot_id}`)).body.items;
  assert.ok(k.some(m => m.kind === 'correccion' && m.quantity === '-4.0000' && m.origin.correction.folio === r.body.folio), JSON.stringify(k));
  // Se usa parte de lo que queda (merma de 5): solo el resto (1) se puede corregir.
  await merma(rec.lot_id, '5');
  v = (await vista(rec.movement_id)).body;
  assert.deepEqual([v.max, v.corrected, v.on_hand], ['1.0000', '4.0000', '1.0000']);
  r = await corregir(rec.movement_id, '2');
  assert.deepEqual([r.status, r.body.code], [409, 'CORRECCION_EXCEDE']);
  assert.match(r.body.message, /se pueden corregir 1\.0000/);
  assert.equal((await corregir(rec.movement_id, '1')).status, 201);
  assert.equal(await saldo(rec.lot_id), '0.0000');
  // Lo recibido se deshizo (4 + 1) o salió por merma (5): el acumulado del promedio vuelve al de antes, con el mismo promedio.
  const despues = await promedio('SKU-RESINA');
  assert.deepEqual([despues.q, despues.a], [antes.q, antes.a]);
  // Una corrección no se corrige; sin privilegio no se corrige nada.
  assert.equal((await corregir(leg, '1')).body.code, 'CAPTURA_NO_CORREGIBLE');
  assert.equal((await corregir(rec.movement_id, '1', S.tecnico)).status, 403);
  assert.equal((await vista(rec.movement_id, S.tecnico)).status, 403);
  assert.deepEqual(await auditoria(), []);
});

test('D15: una merma se corrige devolviendo la cantidad al lote y al almacén, al costo con que salió, y nunca más de lo registrado', async () => {
  const rec = await recibir('SKU-PORC-OPACA', '20');
  const m = await merma(rec.lot_id, '3');
  let r = await corregir(m.movement_id, '2');
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.kind, 'merma');
  assert.equal(await saldo(rec.lot_id), '19.0000');
  const leg = (await owner.query('SELECT in_movement_id FROM inventory_capture_corrections WHERE laboratory_id=$1 AND id=$2', [lab, r.body.correction_id])).rows[0].in_movement_id;
  assert.deepEqual([(await costo(leg)).c, (await costo(leg)).f], [(await costo(m.movement_id)).c, 'correccion']);
  r = await corregir(m.movement_id, '2');
  assert.deepEqual([r.status, r.body.code], [409, 'CORRECCION_EXCEDE']);
  assert.equal((await corregir(m.movement_id, '1')).status, 201);
  assert.equal(await saldo(rec.lot_id), '20.0000');
  assert.deepEqual(await auditoria(), []);
});

test('D15: la merma del remanente de una unidad abierta no se corrige aquí (devolvería una fracción como existencia normal)', async () => {
  const {lot_id: lot} = await recibir('SKU-ZIR-DISCO', '1');
  const r = await http.post(S.almacen, '/api/v1/inventario/unidades-abiertas', {lot_id: lot,
    machine: 'Fresadora (prueba D15)'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const c = await http.post(S.almacen, `/api/v1/inventario/unidades-abiertas/${r.body.open_unit_id}/cierre`, {expected_revision: '1', reason_code: 'remanente', note: null});
  assert.equal(c.status, 200, JSON.stringify(c.body));
  const mov = (await owner.query('SELECT movement_id FROM inventory_losses WHERE laboratory_id=$1 AND open_unit_id=$2', [lab, r.body.open_unit_id])).rows[0].movement_id;
  const v = await vista(mov);
  assert.deepEqual([v.status, v.body.kind, v.body.correctable], [200, 'merma', false], JSON.stringify(v.body));
  assert.match(v.body.reason, /Unidades y rendimiento/);
  const x = await corregir(mov, '0.5');
  assert.deepEqual([x.status, x.body.code], [409, 'CAPTURA_NO_CORREGIBLE'], JSON.stringify(x.body));
  assert.deepEqual(await auditoria(), []);
});

test('bodega única: un traspaso anterior queda solo para consulta (no se corrige desde ninguno de sus movimientos)', async () => {
  const rec = await recibir('SKU-COLORANTE', '10');
  const prod = await almacen('PRODUCCION');
  // Un traspaso registrado antes de la bodega única (David, 2026-12-15): se arma directo en la base, como lo dejó el comando retirado.
  const c = await owner.connect();
  let t;
  try {
    await c.query('BEGIN');
    const sku = (await c.query('SELECT sku_id,unit FROM stock_lots l JOIN skus s ON (s.laboratory_id,s.id)=(l.laboratory_id,l.sku_id) WHERE l.laboratory_id=$1 AND l.id=$2', [lab, rec.lot_id])).rows[0];
    const mov = async (wh, q) => (await c.query(`INSERT INTO stock_movements(laboratory_id,id,sku_id,lot_id,warehouse_id,movement_type,quantity,unit,actor_id,reason)
      VALUES($1,gen_random_uuid(),$2,$3,$4,'ajuste',$5,$6,$7,'traspaso anterior (prueba)') RETURNING id`, [lab, sku.sku_id, rec.lot_id, wh, q, sku.unit, S.almacen.user])).rows[0].id;
    const out = await mov(PRINCIPAL, -6), inn = await mov(prod, 6);
    const op = await operacion(c, config, {actor: S.almacen.user, command: 'transferirMaterial'});
    t = (await c.query(`INSERT INTO inventory_transfers(laboratory_id,id,sku_id,lot_id,unit,from_warehouse_id,to_warehouse_id,quantity,out_movement_id,in_movement_id,purpose,created_by,operation_id)
      VALUES($1,gen_random_uuid(),$2,$3,$4,$5,$6,6,$7,$8,'traspaso',$9,$10) RETURNING id,out_movement_id,in_movement_id`,
    [lab, sku.sku_id, rec.lot_id, sku.unit, PRINCIPAL, prod, out, inn, S.almacen.user, op])).rows[0];
    await c.query('COMMIT');
  } catch (e) {await c.query('ROLLBACK'); throw e;} finally {c.release();}
  for (const m of [t.in_movement_id, t.out_movement_id]) {
    const v = (await vista(m)).body;
    assert.deepEqual([v.kind, v.correctable], ['traspaso', false], JSON.stringify(v));
    assert.match(v.reason, /solo para consulta/);
    const r = await corregir(m, '1');
    assert.deepEqual([r.status, r.body.code], [409, 'CAPTURA_NO_CORREGIBLE'], JSON.stringify(r.body));
  }
  assert.deepEqual([await saldo(rec.lot_id), await saldo(rec.lot_id, prod)], ['4.0000', '6.0000']);
  assert.deepEqual(await auditoria(), []);
});

test('D15: una carga inicial se corrige; desde aquí el consumo y el conteo se rechazan con su motivo y la recepción contra OC es corregible (051)', async () => {
  const code = codigo('ART');
  assert.equal((await http.post(S.almacen, '/api/v1/inventario/articulos', {code, name: `Artículo D15 ${code} · SINTÉTICO`, unit: 'g', category_code: 'consumibles'})).status, 201);
  // Dos líneas a costos distintos: 8 g a 10 y 2 g a 20 → promedio 12. Deshacer la segunda devuelve exactamente el promedio 10.
  const csv = `articulo,almacen,lote,caducidad,cantidad,costo_unitario,documento\r\n${code},ALMACEN-PRINCIPAL,${codigo('L')},${await fecha(200)},8,10,`
    + `\r\n${code},PRODUCCION,${codigo('L')},${await fecha(200)},2,20,`;
  // AUD-22: el costo de cada lote lo captura quien tiene el permiso de costos. Almacén recibe «Pagos y costos» para esta carga
  // (comando real asignarRol) y se le retira enseguida; sin él, una carga con costos es 403.
  await pagosYCostos(http, S.admin, ['almacen']);
  let carga;
  try {carga = await http.post(S.almacen, '/api/v1/inventario/carga-inicial', {csv, reference: `D15 ${sufijo}`});}
  finally {await pagosYCostos(http, S.admin, ['almacen'], false);}
  assert.equal(carga.status, 201, JSON.stringify(carga.body));
  const [l1, l2] = (await owner.query('SELECT movement_id,lot_id FROM inventory_initial_load_lines WHERE laboratory_id=$1 AND load_id=$2 ORDER BY line',
    [lab, carga.body.load_id])).rows;
  assert.deepEqual(await promedio(code), {a: '12.0000', q: '10.0000'});
  let r = await corregir(l2.movement_id, '2');
  assert.deepEqual([r.status, r.body.kind], [201, 'carga_inicial'], JSON.stringify(r.body));
  assert.deepEqual(await promedio(code), {a: '10.0000', q: '8.0000'}, 'la corrección quita lo que entró, a su costo');
  r = await corregir(l1.movement_id, '3');
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.deepEqual([await saldo(l1.lot_id), (await promedio(code)).a], ['5.0000', '10.0000']);
  // La recepción contra OC se corrige desde 051 (su prueba completa está en correccion-oc-consumos.test.js).
  const oc = (await owner.query(`SELECT rl.movement_id FROM inventory_purchase_receipt_lines rl WHERE rl.laboratory_id=$1 LIMIT 1`, [lab])).rows[0];
  if (oc) assert.deepEqual([(await vista(oc.movement_id)).body.kind, (await vista(oc.movement_id)).body.correctable], ['recepcion_oc', true]);
  // No corregibles desde aquí, con su motivo. Consumo directo: se corrige en «Surtido y consumo» (los de la custodia no tienen
  // movimiento propio: descargan su entrega).
  const co = (await owner.query(`SELECT movement_id FROM inventory_consumptions WHERE laboratory_id=$1 AND movement_id IS NOT NULL LIMIT 1`, [lab])).rows[0];
  if (co) {
    const x = await corregir(co.movement_id, '1');
    assert.deepEqual([x.status, x.body.code], [409, 'CAPTURA_NO_CORREGIBLE'], JSON.stringify(x.body));
    assert.match(x.body.message, /consumos/);
  }
  const cl = (await owner.query(`SELECT adjustment_movement_id AS m FROM inventory_count_lines WHERE laboratory_id=$1 AND adjustment_movement_id IS NOT NULL LIMIT 1`, [lab])).rows[0];
  if (cl) assert.match((await corregir(cl.m, '1')).body.message, /otro conteo/);
  assert.deepEqual(await auditoria(), []);
});
