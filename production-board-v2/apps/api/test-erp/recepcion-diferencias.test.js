import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, config, pagosYCostos, ALMACEN_PRINCIPAL} from './helpers.js';
import {poolRuntime} from '../src/conexiones.js';

// D21 (David, 2026-10-30, opción B; migración 267): al recibir contra una OC, lo dañado que se acepta entra a CUARENTENA para que
// Calidad lo evalúe; lo rechazado y lo que no llegó no entran y siguen pendientes hasta recibirse o cerrar la OC con motivo.
// Sobre PostgreSQL real con los comandos reales y datos sintéticos.
let app, http, runtime;
const S = {};
const lab = config.labId;
const PRINCIPAL = ALMACEN_PRINCIPAL;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
let seq = 0;
let cuarentena;
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  runtime = poolRuntime(config);
  for (const u of ['recepcion', 'almacen', 'admin', 'lectura', 'calidad', 'finanzas']) S[u] = await sesion(u);
  await pagosYCostos(http, S.admin, ['recepcion']);
  cuarentena = (await owner.query(`SELECT w.id FROM warehouses w JOIN inventory_warehouse_profiles wp ON (wp.laboratory_id,wp.warehouse_id)=(w.laboratory_id,w.id)
    WHERE w.laboratory_id=$1 AND wp.kind='cuarentena' ORDER BY w.code LIMIT 1`, [lab])).rows[0].id;
});
after(async () => {
  await owner.query('UPDATE warehouses SET active=true WHERE laboratory_id=$1 AND id=$2', [lab, cuarentena]);
  await pagosYCostos(http, S.admin, ['recepcion'], false); await app.close(); await runtime.end(); await owner.end();
});

const uno = async (sql, params = []) => (await owner.query(sql, params)).rows[0];
const hoyMas = async d => (await uno("SELECT ((clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date+$1::int)::text AS d", [d])).d;
const saldo = async (lot, wh) => (await uno('SELECT coalesce(sum(on_hand),0)::numeric(14,4)::text AS q FROM stock_balances WHERE laboratory_id=$1 AND lot_id=$2 AND warehouse_id=$3', [lab, lot, wh])).q;
const rechazo = r => [r.status, r.body.code];
async function articulo(extra = {}) {
  const r = await http.post(S.almacen, '/api/v1/inventario/articulos', {code: `D21-${sufijo}-${++seq}`, name: `Artículo D21 ${sufijo} · SINTÉTICO`, unit: 'unidad', ...extra});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.sku_id;
}
async function ocNueva(skuId, quantity) {
  const prv = (await uno('SELECT id FROM inventory_suppliers WHERE laboratory_id=$1 AND active ORDER BY code LIMIT 1', [lab])).id;
  let r = await http.post(S.almacen, '/api/v1/inventario/compras/ordenes', {supplier_id: prv, warehouse_id: PRINCIPAL, lines: [{sku_id: skuId, quantity}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const id = r.body.purchase_order_id;
  r = await http.post(S.recepcion, `/api/v1/inventario/compras/ordenes/${id}/precios`, {expected_revision: r.body.revision, lines: [{line: 1, unit_cost: '10'}]});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await http.post(S.admin, `/api/v1/inventario/compras/ordenes/${id}/aprobacion`, {expected_revision: r.body.revision, note: 'Aprobada (prueba D21)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${id}/envio`, {expected_revision: r.body.revision});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return {id, folio: r.body.folio, revision: r.body.revision};
}
const detalle = async id => (await http.get(S.almacen, `/api/v1/inventario/compras/ordenes/${id}`)).body;
const recibir = (oc, lines, who = S.almacen, revision = oc.revision) =>
  http.post(who, `/api/v1/inventario/compras/ordenes/${oc.id}/recepcion`, {expected_revision: revision, lines});
const dif = (quantity, reason) => ({quantity, reason});

test('bueno + dañado + rechazado + faltante: solo lo bueno al almacén de la OC, lo dañado a cuarentena con su registro abierto y lo recibido cuenta bueno + dañado', async () => {
  const sku = await articulo();
  const oc = await ocNueva(sku, '100');
  const lote = `D21-${sufijo}-A`;
  const r = await recibir(oc, [{line: 1, new_lot: {code: lote, expires_at: await hoyMas(400)}, quantity: '60',
    damaged_accepted: {...dif('10', 'Caja golpeada'), note: 'Empaque abierto'}, rejected: dif('5', 'Lote equivocado'), missing: dif('8', 'La remisión lo trae y no llegó')}]);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.status, 'parcial');
  const lotId = r.body.lines[0].lot_id;
  assert.equal(r.body.lines.length, 2);
  assert.equal(r.body.lines.filter(l => l.quarantine).length, 1);
  assert.deepEqual(r.body.differences.map(d => d.kind).sort(), ['danado_aceptado', 'faltante', 'rechazado']);
  assert.equal(await saldo(lotId, PRINCIPAL), '60.0000', 'solo lo bueno al almacén de la OC');
  assert.equal(await saldo(lotId, cuarentena), '10.0000', 'lo dañado a cuarentena');
  const cu = await uno(`SELECT q.pending::text AS pending,q.quantity::text AS quantity,q.origin,q.warehouse_id FROM inventory_quarantine_items q
    JOIN inventory_receipt_differences d ON (d.laboratory_id,d.movement_id)=(q.laboratory_id,q.movement_id) WHERE d.laboratory_id=$1 AND d.operation_id=$2`, [lab, r.body.operation_id]);
  assert.deepEqual([cu.quantity, cu.pending, cu.origin, cu.warehouse_id], ['10.0000', '10.0000', 'recepcion', cuarentena]);
  const d = await detalle(oc.id);
  assert.equal(d.status, 'parcial');
  assert.deepEqual([d.lines_list[0].received_qty, d.lines_list[0].pending], ['70.0000', '30.0000'], 'recibido = bueno + dañado; pendiente incluye rechazado y faltante');
  const ds = d.receipts[0].differences;
  assert.deepEqual(ds.map(x => [x.kind, x.quantity, x.reason]).sort(), [['danado_aceptado', '10.0000', 'Caja golpeada'], ['faltante', '8.0000', 'La remisión lo trae y no llegó'], ['rechazado', '5.0000', 'Lote equivocado']]);
  const danado = ds.find(x => x.kind === 'danado_aceptado');
  assert.equal(danado.note, 'Empaque abierto');
  assert.ok(danado.by && danado.created_at && danado.quarantine_folio?.startsWith('CU'), JSON.stringify(danado));
  assert.equal((await uno("SELECT count(*)::int AS n FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2 AND action='orden_compra_recibida' AND data ? 'differences'", [lab, oc.id])).n, 1);
});

test('las diferencias son inmutables para el rol de la API y la recepción avisa a Calidad y a Compras', async () => {
  const sku = await articulo();
  const oc = await ocNueva(sku, '20');
  const r = await recibir(oc, [{line: 1, new_lot: {code: `D21-${sufijo}-B`, expires_at: await hoyMas(400)}, damaged_accepted: dif('2', 'Dañado en transporte'), missing: dif('3', 'No llegó')}]);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const id = r.body.differences[0].id;
  const c = await runtime.connect();
  try {
    await c.query('BEGIN');
    await c.query("SELECT set_config('app.laboratory_id',$1,true)", [lab]);
    for (const sql of ['UPDATE inventory_receipt_differences SET reason=\'x\' WHERE id=$1', 'DELETE FROM inventory_receipt_differences WHERE id=$1']) {
      await c.query('SAVEPOINT s');
      await assert.rejects(c.query(sql, [id]), /./, sql);
      await c.query('ROLLBACK TO SAVEPOINT s');
    }
    await c.query('ROLLBACK');
  } finally {c.release();}
  assert.equal((await uno('SELECT count(*)::int AS n FROM inventory_receipt_differences WHERE laboratory_id=$1 AND id=$2', [lab, id])).n, 1);
  const kinds = (await owner.query("SELECT kind FROM notifications WHERE laboratory_id=$1 AND (title LIKE $2 OR title LIKE $3)", [lab, `%${oc.folio}%`, '%en evaluación%'])).rows;
  assert.ok(kinds.some(k => k.kind === 'inventario.recepcion_diferencia'), JSON.stringify(kinds));
  assert.ok(kinds.some(k => k.kind === 'inventario.en_evaluacion'), JSON.stringify(kinds));
});

test('sin almacén de cuarentena activo, lo dañado se rechaza con 409 y nada se registra', async () => {
  const sku = await articulo();
  const oc = await ocNueva(sku, '10');
  await owner.query('UPDATE warehouses SET active=false WHERE laboratory_id=$1 AND id=$2', [lab, cuarentena]);
  try {
    const r = await recibir(oc, [{line: 1, new_lot: {code: `D21-${sufijo}-C`, expires_at: await hoyMas(400)}, quantity: '4', damaged_accepted: dif('1', 'Dañado')}]);
    assert.deepEqual(rechazo(r), [409, 'ALMACEN_CUARENTENA_PENDIENTE'], JSON.stringify(r.body));
    // Lo que no es dañado sigue recibiéndose sin cuarentena.
    const ok = await recibir(oc, [{line: 1, new_lot: {code: `D21-${sufijo}-C`, expires_at: await hoyMas(400)}, quantity: '4', rejected: dif('1', 'Rechazado')}]);
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
  } finally {await owner.query('UPDATE warehouses SET active=true WHERE laboratory_id=$1 AND id=$2', [lab, cuarentena]);}
  assert.equal((await uno('SELECT count(*)::int AS n FROM inventory_receipt_differences WHERE laboratory_id=$1 AND purchase_order_id=$2 AND kind=$3', [lab, oc.id, 'danado_aceptado'])).n, 0);
});

test('el motivo es obligatorio en cada diferencia y la línea debe traer algo', async () => {
  const sku = await articulo();
  const oc = await ocNueva(sku, '10');
  const lot = {code: `D21-${sufijo}-D`, expires_at: await hoyMas(400)};
  for (const campo of ['damaged_accepted', 'rejected', 'missing']) {
    for (const malo of [{quantity: '1'}, {quantity: '1', reason: '   '}]) {
      const r = await recibir(oc, [{line: 1, new_lot: lot, quantity: '2', [campo]: malo}]);
      assert.ok([400, 422].includes(r.status), `${campo} ${JSON.stringify(malo)} → ${r.status}`);
    }
  }
  assert.ok([400, 422].includes((await recibir(oc, [{line: 1}])).status), 'línea vacía');
  assert.ok([400, 422].includes((await recibir(oc, [{line: 1, rejected: dif('1', 'x'), new_lot: lot}])).status), 'sin entrada no lleva lote');
  assert.ok([400, 422].includes((await recibir(oc, [{line: 1, damaged_accepted: dif('1', 'x')}])).status), 'lo que entra necesita lote');
});

test('403 para quien no tiene permiso de recibir', async () => {
  const sku = await articulo();
  const oc = await ocNueva(sku, '10');
  const r = await recibir(oc, [{line: 1, rejected: dif('1', 'Rechazado')}], S.lectura);
  assert.equal(r.status, 403, JSON.stringify(r.body));
});

test('recepción toda rechazada: nada entra, la OC conserva su estado y su pendiente, y la diferencia queda anotada', async () => {
  const sku = await articulo();
  const oc = await ocNueva(sku, '12');
  const r = await recibir(oc, [{line: 1, rejected: dif('12', 'Todo con el sello roto')}]);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.status, 'enviada');
  assert.deepEqual(r.body.lines, []);
  const d = await detalle(oc.id);
  assert.deepEqual([d.status, d.lines_list[0].received_qty, d.lines_list[0].pending], ['enviada', '0.0000', '12.0000']);
  assert.equal(d.receipts[0].differences[0].kind, 'rechazado');
  assert.equal((await uno('SELECT count(*)::int AS n FROM stock_movements WHERE laboratory_id=$1 AND operation_id=$2', [lab, r.body.operation_id])).n, 0);
  // Se recibe después lo que sí llegó y la OC avanza.
  const bien = await recibir({id: oc.id}, [{line: 1, new_lot: {code: `D21-${sufijo}-E`, expires_at: await hoyMas(400)}, quantity: '12'}], S.almacen, d.revision);
  assert.equal(bien.status, 201, JSON.stringify(bien.body));
  assert.equal(bien.body.status, 'recibida');
});

test('cerrar la OC con motivo deja de mostrarla como pendiente de recibir', async () => {
  const sku = await articulo();
  const oc = await ocNueva(sku, '30');
  const r = await recibir(oc, [{line: 1, new_lot: {code: `D21-${sufijo}-F`, expires_at: await hoyMas(400)}, quantity: '20', missing: dif('10', 'No llegó')}]);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const abierta = async () => (await uno(`SELECT count(*)::int AS n FROM inventory_purchase_orders o JOIN inventory_purchase_order_lines l ON (l.laboratory_id,l.purchase_order_id)=(o.laboratory_id,o.id)
    WHERE o.laboratory_id=$1 AND o.id=$2 AND o.status IN ('borrador','enviada','parcial') AND l.received_qty<l.quantity`, [lab, oc.id])).n;
  assert.equal(await abierta(), 1);
  const c = await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${oc.id}/cierre`, {expected_revision: r.body.revision, reason: 'El proveedor no surtirá el faltante'});
  assert.equal(c.status, 200, JSON.stringify(c.body));
  assert.equal(await abierta(), 0);
  assert.equal((await detalle(oc.id)).receipts[0].differences[0].kind, 'faltante', 'la diferencia sigue anotada');
});

test('D5: un dañado fraccionario de una pieza entera se rechaza con 409', async () => {
  const sku = await articulo({whole_units: true});
  const oc = await ocNueva(sku, '10');
  const r = await recibir(oc, [{line: 1, new_lot: {code: `D21-${sufijo}-G`, expires_at: await hoyMas(400)}, quantity: '2', damaged_accepted: dif('1.5', 'Dañado')}]);
  assert.equal(r.status, 409, JSON.stringify(r.body));
  const r2 = await recibir(oc, [{line: 1, rejected: dif('0.5', 'Medio')}]);
  assert.equal(r2.status, 409, JSON.stringify(r2.body));
});

test('la tolerancia de sobre-recepción cuenta bueno + dañado aceptado', async () => {
  const sku = await articulo();
  const oc = await ocNueva(sku, '10');
  const r = await recibir(oc, [{line: 1, new_lot: {code: `D21-${sufijo}-H`, expires_at: await hoyMas(400)}, quantity: '10', damaged_accepted: dif('10', 'Dañado')}]);
  assert.deepEqual(rechazo(r), [409, 'RECEPCION_EXCEDE_OC'], JSON.stringify(r.body));
});

const avisosDe = async (entityId, kind) => (await owner.query('SELECT title,body,audience_permission FROM notifications WHERE laboratory_id=$1 AND entity_id=$2 AND kind=$3', [lab, entityId, kind])).rows;
const cerrar = (oc, revision, reason = 'El proveedor no surtirá lo pendiente') => http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${oc.id}/cierre`, {expected_revision: revision, reason});

test('corrección de una recepción con dañado: el movimiento de cuarentena no se corrige desde Almacén y lo bueno sí, sin tocar lo dañado recibido', async () => {
  const sku = await articulo();
  const oc = await ocNueva(sku, '50');
  const r = await recibir(oc, [{line: 1, new_lot: {code: `D21-${sufijo}-I`, expires_at: await hoyMas(400)}, quantity: '20', damaged_accepted: dif('5', 'Dañado')}]);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const movs = (await owner.query('SELECT m.id,m.warehouse_id FROM stock_movements m WHERE m.laboratory_id=$1 AND m.operation_id=$2 AND m.movement_type=\'recepcion\'', [lab, r.body.operation_id])).rows;
  assert.equal(movs.length, 2);
  const mCu = movs.find(m => m.warehouse_id === cuarentena), mBueno = movs.find(m => m.warehouse_id === PRINCIPAL);
  const vCu = await http.get(S.almacen, `/api/v1/inventario/movimientos/${mCu.id}/correccion`);
  assert.equal(vCu.status, 200, JSON.stringify(vCu.body));
  assert.equal(vCu.body.correctable, false, 'lo que está en cuarentena lo resuelve Calidad');
  const cCu = await http.post(S.almacen, `/api/v1/inventario/movimientos/${mCu.id}/correccion`, {quantity: '1', reason: 'Intento sobre cuarentena'});
  assert.deepEqual(rechazo(cCu), [409, 'CAPTURA_NO_CORREGIBLE'], JSON.stringify(cCu.body));
  const cOk = await http.post(S.almacen, `/api/v1/inventario/movimientos/${mBueno.id}/correccion`, {quantity: '4', reason: 'Se capturaron 4 de más'});
  assert.equal(cOk.status, 201, JSON.stringify(cOk.body));
  const d = await detalle(oc.id);
  assert.equal(d.lines_list[0].received_qty, '21.0000', '25 recibidas (20 buenas + 5 dañadas) menos las 4 corregidas');
  assert.equal(d.status, 'parcial');
});

test('factura de proveedor sobre una recepción con dañado: lo dañado aceptado cuenta como recibido; sobre una de solo diferencias no hay valor recibido', async () => {
  const sku = await articulo();
  const oc = await ocNueva(sku, '30');
  const r = await recibir(oc, [{line: 1, new_lot: {code: `D21-${sufijo}-J`, expires_at: await hoyMas(400)}, quantity: '10', damaged_accepted: dif('5', 'Dañado'), rejected: dif('3', 'Rechazado')}]);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const cxp = async () => (await http.get(S.finanzas, `/api/v1/finanzas/cxp/compras/${oc.id}`));
  let det = await cxp();
  assert.equal(det.status, 200, JSON.stringify(det.body));
  const factura = async (amount, ids) => http.post(S.finanzas, '/api/v1/finanzas/cxp/facturas', {purchase_order_id: oc.id, receipt_ids: ids, supplier_folio: `D21F-${sufijo}-${++seq}`,
    invoice_date: await hoyMas(0), amount, expected_supplier_revision: (await cxp()).body.supplier_revision});
  const f = await factura('150.00', det.body.receipts.map(x => x.id));
  assert.equal(f.status, 201, JSON.stringify(f.body));
  assert.equal(f.body.received_value, '150.00', '10 buenas + 5 dañadas aceptadas a 10 cada una; lo rechazado no se cobra');
  assert.equal(f.body.requires_authorization, false);
  // Una recepción de solo diferencias (nada entró) no suma valor recibido: facturarla pide autorización.
  const oc2 = await ocNueva(await articulo(), '10');
  const r2 = await recibir(oc2, [{line: 1, rejected: dif('10', 'Todo rechazado')}]);
  assert.equal(r2.status, 201, JSON.stringify(r2.body));
  const det2 = (await http.get(S.finanzas, `/api/v1/finanzas/cxp/compras/${oc2.id}`)).body;
  const f2 = await http.post(S.finanzas, '/api/v1/finanzas/cxp/facturas', {purchase_order_id: oc2.id, receipt_ids: det2.receipts.map(x => x.id), supplier_folio: `D21F-${sufijo}-${++seq}`,
    invoice_date: await hoyMas(0), amount: '100.00', expected_supplier_revision: det2.supplier_revision});
  assert.equal(f2.status, 201, JSON.stringify(f2.body));
  assert.equal(Number(f2.body.received_value ?? 0), 0);
  assert.equal(f2.body.requires_authorization, true, 'se factura lo que no se recibió');
});

test('avisos: lo rechazado o faltante avisa a Compras; lo dañado a Calidad; con solo dañado no se dice que algo siga pendiente', async () => {
  const sku = await articulo();
  const oc = await ocNueva(sku, '40');
  const r = await recibir(oc, [{line: 1, new_lot: {code: `D21-${sufijo}-K`, expires_at: await hoyMas(400)}, quantity: '10', damaged_accepted: dif('2', 'Dañado'), rejected: dif('1', 'Rechazado')}]);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const compras = await avisosDe(oc.id, 'inventario.recepcion_diferencia');
  assert.equal(compras.length, 1);
  assert.equal(compras[0].audience_permission, 'inventario.comprar');
  assert.match(compras[0].body, /pendiente/);
  const calidad = (await owner.query(`SELECT audience_permission FROM notifications WHERE laboratory_id=$1 AND kind='inventario.en_evaluacion' AND title LIKE $2`, [lab, `%recepción ${oc.folio})`])).rows;
  assert.ok(calidad.length >= 1 && calidad.every(a => a.audience_permission === 'calidad.liberar_material'), JSON.stringify(calidad));
  const oc2 = await ocNueva(await articulo(), '10');
  const r2 = await recibir(oc2, [{line: 1, new_lot: {code: `D21-${sufijo}-L`, expires_at: await hoyMas(400)}, quantity: '5', damaged_accepted: dif('1', 'Dañado')}]);
  assert.equal(r2.status, 201, JSON.stringify(r2.body));
  assert.equal((await avisosDe(oc2.id, 'inventario.recepcion_diferencia')).length, 0, 'solo dañado: lo dañado ya entró; avisa a Calidad, no a Compras');
});

test('dos almacenes de cuarentena activos: sin elegir 422; eligiendo, lo dañado entra al elegido', async () => {
  const alta = await http.post(S.almacen, '/api/v1/inventario/almacenes', {code: `CU2-${sufijo}`, name: `Cuarentena 2 ${sufijo} · SINTÉTICO`, kind: 'cuarentena'});
  assert.equal(alta.status, 201, JSON.stringify(alta.body));
  const otra = alta.body.warehouse_id;
  try {
    const sku = await articulo();
    const oc = await ocNueva(sku, '20');
    // El detalle de la OC (que también lee quien solo recibe) trae las cuarentenas para elegir.
    const det = (await http.get(S.almacen, `/api/v1/inventario/compras/ordenes/${oc.id}`)).body;
    assert.ok([cuarentena, otra].every(id => det.quarantine_warehouses.some(w => w.id === id)), JSON.stringify(det.quarantine_warehouses));
    const linea = async () => [{line: 1, new_lot: {code: `D21-${sufijo}-M`, expires_at: await hoyMas(400)}, quantity: '5', damaged_accepted: dif('2', 'Dañado')}];
    const sin = await recibir(oc, await linea());
    assert.deepEqual(rechazo(sin), [422, 'DATOS_INVALIDOS'], JSON.stringify(sin.body));
    assert.match(sin.body.message ?? '', /elige uno|varios/);
    const con = await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${oc.id}/recepcion`, {expected_revision: oc.revision, quarantine_warehouse_id: otra, lines: await linea()});
    assert.equal(con.status, 201, JSON.stringify(con.body));
    const lotId = con.body.lines.find(l => l.quarantine).lot_id;
    assert.equal(await saldo(lotId, otra), '2.0000');
    assert.equal(await saldo(lotId, cuarentena), '0.0000');
    const raro = await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${oc.id}/recepcion`, {expected_revision: con.body.revision, quarantine_warehouse_id: otra,
      lines: [{line: 1, rejected: dif('1', 'Sin dañado')}]});
    assert.equal(raro.status, 422, 'un almacén de cuarentena sin dañado aceptado es un error');
  } finally {await owner.query('UPDATE warehouses SET active=false WHERE laboratory_id=$1 AND id=$2', [lab, otra]);}
});

test('tope por línea: bueno + dañado + rechazado + faltante no excede lo pendiente más la tolerancia, y nada se registra', async () => {
  const sku = await articulo();
  const oc = await ocNueva(sku, '10');
  const antes = (await uno('SELECT count(*)::int AS n FROM inventory_receipt_differences WHERE laboratory_id=$1 AND purchase_order_id=$2', [lab, oc.id])).n;
  const lote = async () => ({code: `D21-${sufijo}-N${++seq}`, expires_at: await hoyMas(400)});
  const r1 = await recibir(oc, [{line: 1, new_lot: await lote(), quantity: '6', rejected: dif('3', 'Rechazado'), missing: dif('3', 'No llegó')}]);
  assert.deepEqual(rechazo(r1), [409, 'RECEPCION_EXCEDE_OC'], JSON.stringify(r1.body));
  const r2 = await recibir(oc, [{line: 1, rejected: dif('6', 'Rechazado'), missing: dif('6', 'No llegó')}]);
  assert.equal(r2.status, 409, JSON.stringify(r2.body));
  assert.ok(['DIFERENCIA_EXCEDE_PENDIENTE', 'RECEPCION_EXCEDE_OC'].includes(r2.body.code), JSON.stringify(r2.body));
  const r3 = await recibir(oc, [{line: 1, rejected: dif('11', 'Más de lo pendiente')}]);
  assert.deepEqual(rechazo(r3), [409, 'DIFERENCIA_EXCEDE_PENDIENTE'], JSON.stringify(r3.body));
  assert.equal((await uno('SELECT count(*)::int AS n FROM inventory_receipt_differences WHERE laboratory_id=$1 AND purchase_order_id=$2', [lab, oc.id])).n, antes);
  const ok = await recibir(oc, [{line: 1, new_lot: await lote(), quantity: '4', rejected: dif('3', 'Rechazado'), missing: dif('3', 'No llegó')}]);
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
});

test('una OC enviada que solo recibió diferencias se cierra con motivo; sin recepción no se cierra desde enviada y con recepción no se cancela', async () => {
  const sku = await articulo();
  const sinRecibir = await ocNueva(sku, '10');
  const c0 = await cerrar(sinRecibir, sinRecibir.revision);
  assert.deepEqual(rechazo(c0), [409, 'TRANSICION_INVALIDA'], JSON.stringify(c0.body));
  const oc = await ocNueva(sku, '10');
  const r = await recibir(oc, [{line: 1, rejected: dif('10', 'Todo rechazado')}]);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.status, 'enviada');
  const d = await detalle(oc.id);
  const cancel = await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${oc.id}/cancelacion`, {expected_revision: d.revision, reason: 'Intento de cancelar'});
  assert.deepEqual(rechazo(cancel), [409, 'TRANSICION_INVALIDA'], JSON.stringify(cancel.body));
  // Sin permiso de comprar, ni el cierre ni la cancelación de la OC con recepciones.
  for (const ruta of ['cierre', 'cancelacion']) {
    const x = await http.post(S.lectura, `/api/v1/inventario/compras/ordenes/${oc.id}/${ruta}`, {expected_revision: d.revision, reason: 'Sin permiso'});
    assert.equal(x.status, 403, `${ruta}: ${JSON.stringify(x.body)}`);
  }
  // La base repite la regla: ni por fuera de la ruta se cancela una OC con recepciones.
  await assert.rejects(owner.query("UPDATE inventory_purchase_orders SET status='cancelada',revision=revision+1 WHERE laboratory_id=$1 AND id=$2",
    [config.labId, oc.id]), /purchase order transition not allowed/);
  const c = await cerrar(oc, d.revision);
  assert.equal(c.status, 200, JSON.stringify(c.body));
  assert.equal(c.body.status, 'cerrada');
  assert.equal((await detalle(oc.id)).receipts[0].differences[0].kind, 'rechazado');
  // Sin recepción sigue pudiendo cancelarse.
  const cancela = await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${sinRecibir.id}/cancelacion`, {expected_revision: sinRecibir.revision, reason: 'No se necesita'});
  assert.equal(cancela.status, 200, JSON.stringify(cancela.body));
});
