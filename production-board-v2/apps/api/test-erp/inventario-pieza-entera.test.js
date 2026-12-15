import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, capturarOrden, config, pagosYCostos, ALMACEN_PRINCIPAL} from './helpers.js';
import {createDispatcher} from '../src/dispatcher.js';
import {poolRuntime} from '../src/conexiones.js';
import {auditarInventario} from '../src/dominio/consistencia-inventario.js';

// D5 (David, 2026-10-30, opción B; migración 266): el perfil del artículo marca «pieza entera»; una cantidad fraccionaria solo se
// mueve mediante una unidad abierta. Sobre PostgreSQL real con los comandos reales y datos sintéticos.
let app, http, runtime;
const S = {};
const lab = config.labId;
const PRINCIPAL = ALMACEN_PRINCIPAL;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
let seq = 0;
const codigo = p => `${p}-${sufijo}-${++seq}`;
const CON_PAGOS = ['admin', 'almacen', 'finanzas', 'recepcion'];
let produccion, entera, libre, ordenUP;

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  runtime = poolRuntime(config);
  for (const u of ['admin', 'almacen', 'tecnico', 'recepcion', 'coordinador', 'finanzas', 'calidad']) S[u] = await sesion(u);
  await pagosYCostos(http, S.admin, CON_PAGOS);
  produccion = (await owner.query("SELECT id FROM warehouses WHERE laboratory_id=$1 AND code='PRODUCCION'", [lab])).rows[0].id;
  entera = await articulo({whole_units: true, yield_per_unit: '8', yield_label: 'restauraciones'});
  libre = await articulo({});
  // Una orden con su unidad de producción para consumir y devolver.
  const {orderId} = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-001', variant: 'Corona de zirconio · EJEMPLO', quantity: '1'});
  const d = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`)).body;
  const q = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cotizacion`)).body;
  const r = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: d.revision, priority: 'normal',
    committed_due_date: q.suggested_committed_due_date, incorporar: true});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  ordenUP = (await owner.query('SELECT id FROM production_units WHERE laboratory_id=$1 AND order_id=$2', [lab, orderId])).rows[0].id;
});
after(async () => {await pagosYCostos(http, S.admin, CON_PAGOS, false); await app.close(); await runtime.end(); await owner.end();});

async function articulo(extra) {
  const r = await http.post(S.almacen, '/api/v1/inventario/articulos', {code: codigo('PE'), name: `Pieza entera de prueba ${sufijo} · SINTÉTICO`, unit: 'unidad', ...extra});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return {id: r.body.sku_id, code: r.body.sku_code};
}
const fecha = async () => (await owner.query("SELECT ((clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date+365)::text AS d")).rows[0].d;
async function recibir(sku, quantity) {
  const r = await http.post(S.almacen, '/api/v1/inventario/recepciones', {contract_version: '1', warehouse_id: PRINCIPAL, reference: `PRUEBA ${sufijo}`,
    lines: [{sku_id: sku.id, new_lot: {code: codigo('L'), expires_at: await fecha()}, quantity}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.lines[0].lot_id;
}
const saldo = async lot => (await owner.query('SELECT coalesce(sum(on_hand),0)::text AS q FROM stock_balances WHERE laboratory_id=$1 AND lot_id=$2', [lab, lot])).rows[0].q;
const rechazo = r => [r.status, r.body.code];

test('el perfil guarda la marca, la lectura la muestra y la bitácora anota el cambio solo cuando cambia', async () => {
  const det = (await http.get(S.almacen, `/api/v1/inventario/articulos/${entera.id}`)).body;
  assert.equal(det.sku.whole_units, true);
  assert.equal((await http.get(S.almacen, `/api/v1/inventario/articulos/${libre.id}`)).body.sku.whole_units, false, 'sin marca de fábrica');
  const lista = (await http.get(S.almacen, '/api/v1/inventario/articulos')).body.items;
  assert.deepEqual([lista.find(a => a.id === entera.id).whole_units, lista.find(a => a.id === libre.id).whole_units], [true, false]);
  const cambia = await http.post(S.almacen, `/api/v1/inventario/articulos/${libre.id}`, {expected_revision: '1', name: 'Pieza libre editada (prueba)', whole_units: true});
  assert.equal(cambia.status, 200, JSON.stringify(cambia.body));
  const mismo = await http.post(S.almacen, `/api/v1/inventario/articulos/${libre.id}`, {expected_revision: '2', name: 'Pieza libre editada (prueba)', whole_units: true});
  assert.equal(mismo.status, 200, JSON.stringify(mismo.body));
  const vuelve = await http.post(S.almacen, `/api/v1/inventario/articulos/${libre.id}`, {expected_revision: '3', name: 'Pieza libre editada (prueba)', whole_units: false});
  assert.equal(vuelve.status, 200, JSON.stringify(vuelve.body));
  const bitacora = (await owner.query("SELECT data FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2 AND data ? 'whole_units_before' ORDER BY occurred_at", [lab, libre.id])).rows.map(x => x.data);
  assert.deepEqual(bitacora.map(x => [x.whole_units_before, x.whole_units]), [[false, true], [true, false]], 'el segundo guardado sin cambio no deja huella');
});

test('movimientos de una pieza entera: la fracción se rechaza antes de escribir; el entero y el artículo sin marca pasan', async () => {
  const lote = await recibir(entera, '4'), loteLibre = await recibir(libre, '4');
  const antes = await saldo(lote);
  const consumo = q => http.post(S.tecnico, '/api/v1/inventario/consumos', {unit_id: ordenUP, warehouse_id: PRINCIPAL, lines: [{lot_id: lote, quantity: q}], excess_reason_code: 'repeticion'});
  assert.deepEqual(rechazo(await consumo('0.5')), [409, 'PIEZA_ENTERA']);
  assert.deepEqual(rechazo(await http.post(S.almacen, '/api/v1/inventario/transferencias', {lot_id: lote, from_warehouse_id: PRINCIPAL, to_warehouse_id: produccion, quantity: '0.5'})),
    [409, 'PIEZA_ENTERA']);
  assert.deepEqual(rechazo(await http.post(S.almacen, '/api/v1/inventario/mermas', {kind: 'merma', lot_id: lote, warehouse_id: PRINCIPAL, quantity: '0.5', reason_code: 'manipulacion'})),
    [409, 'PIEZA_ENTERA']);
  assert.deepEqual(rechazo(await http.post(S.almacen, '/api/v1/inventario/devoluciones', {unit_id: ordenUP, lot_id: lote, warehouse_id: PRINCIPAL, quantity: '0.5'})),
    [409, 'PIEZA_ENTERA']);
  const fraccion = await http.post(S.almacen, '/api/v1/inventario/recepciones', {contract_version: '1', warehouse_id: PRINCIPAL, reference: `PRUEBA ${sufijo}`,
    lines: [{sku_id: entera.id, lot_id: lote, quantity: '1.5'}]});
  assert.deepEqual(rechazo(fraccion), [409, 'PIEZA_ENTERA'], 'la recepción general tampoco admite fracción');
  assert.equal(await saldo(lote), antes, 'nada se escribió');
  // Los enteros pasan.
  assert.equal((await http.post(S.almacen, '/api/v1/inventario/transferencias', {lot_id: lote, from_warehouse_id: PRINCIPAL, to_warehouse_id: produccion, quantity: '1'})).status, 201);
  assert.equal((await http.post(S.almacen, '/api/v1/inventario/mermas', {kind: 'merma', lot_id: lote, warehouse_id: PRINCIPAL, quantity: '1', reason_code: 'manipulacion'})).status, 201);
  // Sin la marca, la fracción se mueve como siempre.
  assert.equal((await http.post(S.almacen, '/api/v1/inventario/transferencias', {lot_id: loteLibre, from_warehouse_id: PRINCIPAL, to_warehouse_id: produccion, quantity: '0.5'})).status, 201);
  assert.equal((await http.post(S.almacen, '/api/v1/inventario/mermas', {kind: 'merma', lot_id: loteLibre, warehouse_id: PRINCIPAL, quantity: '0.5', reason_code: 'manipulacion'})).status, 201);
});

test('unidad abierta: atribuir una fracción y cerrar con resto funcionan aunque la pieza sea entera', async () => {
  const lote = await recibir(entera, '2');
  let r = await http.post(S.almacen, '/api/v1/inventario/unidades-abiertas', {lot_id: lote, from_warehouse_id: PRINCIPAL, to_warehouse_id: produccion, machine: null, note: 'Prueba D5'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const ua = r.body.open_unit_id;
  r = await http.post(S.tecnico, `/api/v1/inventario/unidades-abiertas/${ua}/atribucion`, {unit_id: ordenUP, quantity: '0.25'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const u = (await http.get(S.almacen, '/api/v1/inventario/unidades-abiertas?estado=todas')).body.items.find(x => x.id === ua);
  r = await http.post(S.almacen, `/api/v1/inventario/unidades-abiertas/${ua}/cierre`, {expected_revision: u.revision, reason_code: 'remanente', note: null});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.waste, '0.7500', 'el resto de la unidad pasa a merma al cerrar');
});

test('recall: el cierre con baja retira todo el saldo, también el resto fraccionario de una unidad abierta (resto 0.75)', async () => {
  const lote = await recibir(entera, '2');
  let r = await http.post(S.almacen, '/api/v1/inventario/unidades-abiertas', {lot_id: lote, from_warehouse_id: PRINCIPAL, to_warehouse_id: produccion, machine: null, note: 'Prueba D5 recall'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  r = await http.post(S.tecnico, `/api/v1/inventario/unidades-abiertas/${r.body.open_unit_id}/atribucion`, {unit_id: ordenUP, quantity: '0.25'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const rc = await http.post(S.almacen, '/api/v1/inventario/recalls', {lot_id: lote, reason: 'Prueba D5 · SINTÉTICO', severity: 'baja'});
  assert.equal(rc.status, 201, JSON.stringify(rc.body));
  const cierre = await http.post(S.almacen, `/api/v1/inventario/recalls/${rc.body.recall_id}/cierre`, {expected_revision: '1', resolution: 'baja', reason_code: 'contaminacion', note: 'Lote descartado (prueba D5)'});
  assert.equal(cierre.status, 200, JSON.stringify(cierre.body));
  assert.equal(Number(await saldo(lote)), 0, 'el recall dio de baja todo, incluido el resto de la unidad abierta');
});

test('compras: la línea de la OC y la recepción piden piezas completas; la corrección de una recepción no deja fracción', async () => {
  const prv = (await owner.query('SELECT id FROM inventory_suppliers WHERE laboratory_id=$1 AND active ORDER BY code LIMIT 1', [lab])).rows[0].id;
  const nueva = lines => http.post(S.almacen, '/api/v1/inventario/compras/ordenes', {supplier_id: prv, warehouse_id: PRINCIPAL, lines});
  assert.deepEqual(rechazo(await nueva([{sku_id: entera.id, quantity: '1.5'}])), [409, 'PIEZA_ENTERA']);
  assert.deepEqual(rechazo(await http.post(S.almacen, '/api/v1/inventario/compras/solicitudes', {sku_id: entera.id, warehouse_id: PRINCIPAL, quantity: '1.5', reason: 'Prueba D5'})),
    [409, 'PIEZA_ENTERA']);
  let r = await nueva([{sku_id: entera.id, quantity: '2'}, {sku_id: libre.id, quantity: '1.5'}]);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const id = r.body.purchase_order_id;
  r = await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${id}`, {expected_revision: r.body.revision, lines: [{sku_id: entera.id, quantity: '2.5'}, {sku_id: libre.id, quantity: '1.5'}]});
  assert.deepEqual(rechazo(r), [409, 'PIEZA_ENTERA'], 'editar la OC tampoco admite la fracción');
  const rev = (await http.get(S.almacen, `/api/v1/inventario/compras/ordenes/${id}`)).body.revision;
  r = await http.post(S.recepcion, `/api/v1/inventario/compras/ordenes/${id}/precios`, {expected_revision: rev, lines: [{line: 1, unit_cost: '10'}, {line: 2, unit_cost: '10'}]});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await http.post(S.admin, `/api/v1/inventario/compras/ordenes/${id}/aprobacion`, {expected_revision: r.body.revision, note: 'Aprobada (prueba D5)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${id}/envio`, {expected_revision: r.body.revision});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const recibe = (line, quantity, rv) => http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${id}/recepcion`, {expected_revision: rv,
    lines: [{line, new_lot: {code: codigo('L'), expires_at: '2099-12-31'}, quantity}]});
  assert.deepEqual(rechazo(await recibe(1, '1.5', r.body.revision)), [409, 'PIEZA_ENTERA']);
  const ok = await recibe(1, '2', r.body.revision);
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  // Corregir 0.5 de esa recepción dejaría media pieza; corregir una pieza completa sí se puede.
  const mov = (await owner.query("SELECT id FROM stock_movements WHERE laboratory_id=$1 AND id=$2", [lab, ok.body.lines[0].movement_id])).rows[0].id;
  const corrige = q => http.post(S.admin, `/api/v1/inventario/movimientos/${mov}/correccion`, {quantity: q, reason: 'Se capturó de más (prueba D5)'});
  const c1 = await corrige('0.5');
  assert.deepEqual(rechazo(c1), [409, 'PIEZA_ENTERA'], JSON.stringify(c1.body));
  const c2 = await corrige('1');
  assert.equal(c2.status, 201, JSON.stringify(c2.body));
});

// Orden real cuya receta usa `sku` por rendimiento (1 trabajo = 1/8 de pieza = 0.125); se procesa su evento con el consumidor de reservas.
async function ordenConFraccion(sku) {
  const variante = 'Corona de zirconio · EJEMPLO';
  const id = (await owner.query(`SELECT ci.id FROM catalog_items ci JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(ci.laboratory_id,ci.id,ci.current_version)
    WHERE ci.laboratory_id=$1 AND v.display_name=$2`, [lab, variante])).rows[0].id;
  const vigente = (await http.get(S.coordinador, `/api/v1/produccion/recetas/${id}`)).body;
  const original = vigente.lines.map(l => ({sku_id: l.sku_id, quantity: l.quantity, route_node: l.route_node}));
  let r = await http.post(S.coordinador, `/api/v1/produccion/recetas/${id}`, {expected_version: vigente.recipe_version, reason: 'Fracción de pieza entera (prueba D5)', notes: null,
    lines: [{sku_id: sku.id, yield_pieces: '8', route_node: vigente.lines[0].route_node}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  try {
    const {orderId} = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-001', variant: variante, quantity: '1', patient: `Paciente D5 ${sufijo}-${++seq} · SINTÉTICO`});
    const d = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`)).body;
    const q = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cotizacion`)).body;
    r = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: d.revision, priority: 'normal',
      committed_due_date: q.suggested_committed_due_date, incorporar: true});
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const ids = (await owner.query("SELECT id FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND published_at IS NULL AND type='orden_enviada'", [lab, orderId])).rows.map(x => x.id);
    const errores = [];
    await createDispatcher(runtime, {...config, reservarAlCapturar: true}, {eventIds: ids, batch: ids.length + 1, onError: e => errores.push(e)}).tick();
    assert.deepEqual(errores.map(e => e.message), []);
    const res = (await owner.query('SELECT id,quantity::text AS quantity,fulfilled::text AS fulfilled,status,warehouse_id FROM stock_reservations WHERE laboratory_id=$1 AND order_id=$2 AND sku_id=$3',
      [lab, orderId, sku.id])).rows[0];
    const up = (await owner.query('SELECT id FROM production_units WHERE laboratory_id=$1 AND order_id=$2', [lab, orderId])).rows[0].id;
    return {orderId, res, up};
  } finally {
    const v2 = (await http.get(S.coordinador, `/api/v1/produccion/recetas/${id}`)).body;
    const b = await http.post(S.coordinador, `/api/v1/produccion/recetas/${id}`, {expected_version: v2.recipe_version, reason: 'Restaurar la receta de la semilla (prueba D5)', notes: null, lines: original});
    assert.equal(b.status, 201, JSON.stringify(b.body));
  }
}

test('surtido: la reserva fraccionaria de una pieza entera se rechaza; la misma fracción atribuida desde una unidad abierta la cubre', async () => {
  const sku = await articulo({whole_units: true, yield_per_unit: '8', yield_label: 'restauraciones'});
  const lote = await recibir(sku, '3');
  const {orderId, res, up} = await ordenConFraccion(sku);
  assert.deepEqual([res.quantity, res.status], ['0.1250', 'reservada'], JSON.stringify(res));
  const r = await http.post(S.almacen, '/api/v1/inventario/surtidos', {contract_version: '1', order_id: orderId, warehouse_id: res.warehouse_id,
    lines: [{reservation_id: res.id, lot_id: lote, quantity: '0.125'}]});
  assert.deepEqual(rechazo(r), [409, 'PIEZA_ENTERA'], JSON.stringify(r.body));
  assert.equal(await saldo(lote), '3.0000', 'nada salió del almacén');
  // Desde una unidad abierta la fracción sí se atribuye y cubre la reserva.
  const ab = await http.post(S.almacen, '/api/v1/inventario/unidades-abiertas', {lot_id: lote, from_warehouse_id: PRINCIPAL, to_warehouse_id: produccion, machine: null, note: 'Prueba D5'});
  assert.equal(ab.status, 201, JSON.stringify(ab.body));
  const at = await http.post(S.tecnico, `/api/v1/inventario/unidades-abiertas/${ab.body.open_unit_id}/atribucion`, {unit_id: up, quantity: '0.125'});
  assert.equal(at.status, 201, JSON.stringify(at.body));
  const despues = (await owner.query('SELECT fulfilled::text AS fulfilled,status FROM stock_reservations WHERE laboratory_id=$1 AND id=$2', [lab, res.id])).rows[0];
  assert.deepEqual([despues.fulfilled, despues.status], ['0.1250', 'surtida'], JSON.stringify(despues));
  // Corregir esa atribución (fracción que vuelve a la unidad) no exige entero.
  const cor = await http.post(S.almacen, `/api/v1/inventario/consumos/${at.body.lines[0].consumption_id}/correccion`, {quantity: at.body.lines[0].quantity, reason: 'Atribución equivocada (prueba D5)'});
  assert.equal(cor.status, 201, JSON.stringify(cor.body));
});

test('carga inicial: una fila fraccionaria de una pieza entera es un error de su línea y la carga se rechaza', async () => {
  const sku = await articulo({whole_units: true});
  const f = await fecha();
  const csv = ['articulo,almacen,lote,caducidad,cantidad,costo_unitario,documento',
    `${sku.code},ALMACEN-PRINCIPAL,${codigo('L')},${f},2,,`, `${sku.code},ALMACEN-PRINCIPAL,${codigo('L')},${f},1.5,,`].join('\r\n');
  const v = await http.post(S.almacen, '/api/v1/inventario/carga-inicial/validacion', {csv, reference: `D5 ${sufijo}`});
  assert.equal(v.status, 200, JSON.stringify(v.body));
  assert.deepEqual(v.body.lines.map(l => l.errors.length > 0), [false, true]);
  assert.match(v.body.lines[1].errors[0], /pieza entera/);
  const c = await http.post(S.almacen, '/api/v1/inventario/carga-inicial', {csv, reference: `D5 ${sufijo}`, file_name: 'existencias.csv'});
  assert.ok(c.status >= 400 && c.status < 500, JSON.stringify(c.body));
});

test('«Sugerir compra»: la cantidad sugerida de una pieza entera sale en piezas completas y la OC derivada no da 409', async () => {
  const sku = await articulo({whole_units: true});
  let r = await http.post(S.almacen, '/api/v1/inventario/reorden', {sku_id: sku.id, warehouse_id: PRINCIPAL, min_qty: '0.5', max_qty: '2.5', expected_revision: '0'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await http.post(S.almacen, '/api/v1/inventario/reorden/solicitudes', {sku_id: sku.id, warehouse_id: PRINCIPAL});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const sol = r.body.request_id;
  assert.equal((await owner.query('SELECT quantity::text AS q FROM inventory_purchase_requests WHERE laboratory_id=$1 AND id=$2', [lab, sol])).rows[0].q, '3.0000', 'la sugerencia 2.5 sube a 3 piezas');
  const prv = (await owner.query('SELECT id FROM inventory_suppliers WHERE laboratory_id=$1 AND active ORDER BY code LIMIT 1', [lab])).rows[0].id;
  r = await http.post(S.almacen, `/api/v1/inventario/compras/solicitudes/${sol}/cotizaciones`, {expected_revision: '1', supplier_id: prv, unit_cost: '11'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  r = await http.post(S.almacen, `/api/v1/inventario/compras/solicitudes/${sol}/seleccion`, {expected_revision: '2', quote_id: r.body.quote_id});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  if (r.body.status !== 'aprobada') {
    r = await http.post(S.admin, `/api/v1/inventario/compras/solicitudes/${sol}/decision`, {expected_revision: '3', decision: 'aprobar', note: 'Conforme (prueba D5)'});
    assert.equal(r.body.status, 'aprobada', JSON.stringify(r.body));
  }
  r = await http.post(S.almacen, '/api/v1/inventario/compras/ordenes', {request_ids: [sol]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
});

// Deja 0.75 en PRODUCCION dentro de una unidad abierta (1 pieza trasladada, 0.25 atribuido).
async function unidadConResto(sku, nota) {
  const lote = await recibir(sku, '2');
  let r = await http.post(S.almacen, '/api/v1/inventario/unidades-abiertas', {lot_id: lote, from_warehouse_id: PRINCIPAL, to_warehouse_id: produccion, machine: null, note: nota});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const ua = r.body.open_unit_id;
  r = await http.post(S.tecnico, `/api/v1/inventario/unidades-abiertas/${ua}/atribucion`, {unit_id: ordenUP, quantity: '0.25'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return {lote, ua};
}
const saldoEn = async (lot, wh) => (await owner.query('SELECT coalesce(sum(on_hand),0)::text AS q FROM stock_balances WHERE laboratory_id=$1 AND lot_id=$2 AND warehouse_id=$3', [lab, lot, wh])).rows[0].q;

test('D5 (2026-12-13): una merma fraccionaria cabe hasta el resto de la unidad abierta y cerrar la unidad acota el remanente al saldo', async () => {
  const {lote, ua} = await unidadConResto(entera, 'Prueba D5 resto');
  const merma = q => http.post(S.almacen, '/api/v1/inventario/mermas', {kind: 'merma', lot_id: lote, warehouse_id: produccion, quantity: q, reason_code: 'contaminacion'});
  const ok = await merma('0.5');
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  assert.equal(Number(await saldoEn(lote, produccion)), 0.25);
  const u = (await http.get(S.almacen, '/api/v1/inventario/unidades-abiertas?estado=todas')).body.items.find(x => x.id === ua);
  const cierre = await http.post(S.almacen, `/api/v1/inventario/unidades-abiertas/${ua}/cierre`, {expected_revision: u.revision, reason_code: 'remanente', note: null});
  assert.equal(cierre.status, 200, JSON.stringify(cierre.body));
  assert.equal(cierre.body.waste, '0.2500', 'el remanente se acota al saldo vigente');
  assert.equal(Number(await saldoEn(lote, produccion)), 0);
  // La auditoría acepta una unidad cerrada que suma menos de 1 cuando su resto salió por merma antes del cierre (D5); nunca más de 1.
  const c = await owner.connect();
  try {
    const x = (await auditarInventario(c, config, {costos: false})).checks.find(k => k.code === 'UNIDAD_ABIERTA');
    assert.equal(x.examples.some(e => e.open_unit_id === ua), false, JSON.stringify(x.examples));
    assert.equal(x.failures, 0, 'ninguna unidad pasa de 1 (la muestra de ejemplos es de 5)');
  } finally {c.release();}
});

test('D5 (2026-12-13): sin unidad abierta, una merma fraccionaria se rechaza aunque sea todo el saldo', async () => {
  const {lote, ua} = await unidadConResto(entera, 'Prueba D5 sin unidad');
  // Se arma el caso: la unidad queda cerrada sin tocar el saldo (0.75 en PRODUCCION, sin unidad abierta).
  await owner.query("UPDATE inventory_open_units SET status='cerrada',revision=revision+1,closed_by=opened_by,closed_at=clock_timestamp(),close_operation_id=operation_id WHERE laboratory_id=$1 AND id=$2", [lab, ua]);
  assert.equal(Number(await saldoEn(lote, produccion)), 0.75);
  const r = await http.post(S.almacen, '/api/v1/inventario/mermas', {kind: 'merma', lot_id: lote, warehouse_id: produccion, quantity: '0.75', reason_code: 'contaminacion'});
  assert.deepEqual(rechazo(r), [409, 'PIEZA_ENTERA'], JSON.stringify(r.body));
  assert.equal(Number(await saldoEn(lote, produccion)), 0.75, 'nada se escribió');
});

test('D5 (2026-12-14): una baja no pasa del resto ni de la parte fraccionaria de la existencia; el mismo resto no se da de baja dos veces', async () => {
  const {lote} = await unidadConResto(entera, 'Prueba D5 tope');
  const tr = await http.post(S.almacen, '/api/v1/inventario/transferencias', {lot_id: lote, from_warehouse_id: PRINCIPAL, to_warehouse_id: produccion, quantity: '1'});
  assert.equal(tr.status, 201, JSON.stringify(tr.body));
  assert.equal(Number(await saldoEn(lote, produccion)), 1.75);
  const merma = q => http.post(S.almacen, '/api/v1/inventario/mermas', {kind: 'merma', lot_id: lote, warehouse_id: produccion, quantity: q, reason_code: 'contaminacion'});
  assert.deepEqual(rechazo(await merma('0.8')), [409, 'PIEZA_ENTERA'], 'mayor que el resto aunque la existencia alcance');
  const ok = await merma('0.75');
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  assert.equal(Number(await saldoEn(lote, produccion)), 1);
  assert.deepEqual(rechazo(await merma('0.75')), [409, 'PIEZA_ENTERA'], 'el resto ya se dio de baja: la existencia es entera');
  assert.equal(Number(await saldoEn(lote, produccion)), 1, 'nada se escribió');
  assert.equal((await merma('1')).status, 201, 'la pieza entera sí');
});

test('D5 (2026-12-13): el conteo acepta la fracción que cabe en el resto de la unidad abierta; sin unidad abierta sigue rechazada', async () => {
  const {lote} = await unidadConResto(entera, 'Prueba D5 conteo');
  const merma = await http.post(S.almacen, '/api/v1/inventario/mermas', {kind: 'merma', lot_id: lote, warehouse_id: produccion, quantity: '0.5', reason_code: 'contaminacion'});
  assert.equal(merma.status, 201, JSON.stringify(merma.body));
  const c = await http.post(S.almacen, '/api/v1/inventario/conteos', {warehouse_id: produccion, scope: 'lote', lot_id: lote});
  assert.equal(c.status, 201, JSON.stringify(c.body));
  const linea = (q, rev) => http.post(S.almacen, `/api/v1/inventario/conteos/${c.body.count_id}/lineas`, {expected_revision: rev, lines: [{line: 1, counted_qty: q}]});
  assert.deepEqual(rechazo(await linea('0.8', c.body.revision)), [409, 'PIEZA_ENTERA'], 'excede el resto');
  const bien = await linea('0.75', c.body.revision);
  assert.equal(bien.status, 200, JSON.stringify(bien.body));
  assert.equal(Number((await owner.query('SELECT counted_qty FROM inventory_count_lines WHERE laboratory_id=$1 AND count_id=$2', [lab, c.body.count_id])).rows[0].counted_qty), 0.75);
  // Aplicar el conteo (diferencia +0.5) también pasa.
  let k = (await http.get(S.almacen, `/api/v1/inventario/conteos/${c.body.count_id}`)).body;
  const envio = await http.post(S.almacen, `/api/v1/inventario/conteos/${c.body.count_id}/envio`, {expected_revision: k.revision});
  assert.equal(envio.status, 200, JSON.stringify(envio.body));
  if (envio.body.status === 'en_revision') {
    const dec = await http.post(S.admin, `/api/v1/inventario/conteos/${c.body.count_id}/decision`, {expected_revision: envio.body.revision, decision: 'aprobar', note: 'Prueba D5'});
    assert.equal(dec.status, 200, JSON.stringify(dec.body));
  }
  assert.equal(Number(await saldoEn(lote, produccion)), 0.75);
  // Sin unidad abierta (otro lote, solo en PRINCIPAL), 0.5 sigue rechazada.
  const lote2 = await recibir(entera, '2');
  assert.deepEqual(rechazo(await http.post(S.almacen, '/api/v1/inventario/conteos/movil', {lot_id: lote2, warehouse_id: PRINCIPAL, counted_qty: '1.5'})), [409, 'PIEZA_ENTERA']);
});

test('correcciones: traspaso, merma y consumo directo de una pieza entera no dejan fracciones; sin configurar no se cambia la marca', async () => {
  const sku = await articulo({whole_units: true});
  const lote = await recibir(sku, '6');
  const tr = await http.post(S.almacen, '/api/v1/inventario/transferencias', {lot_id: lote, from_warehouse_id: PRINCIPAL, to_warehouse_id: produccion, quantity: '2'});
  assert.equal(tr.status, 201, JSON.stringify(tr.body));
  const me = await http.post(S.almacen, '/api/v1/inventario/mermas', {kind: 'merma', lot_id: lote, warehouse_id: PRINCIPAL, quantity: '2', reason_code: 'manipulacion'});
  assert.equal(me.status, 201, JSON.stringify(me.body));
  const corrige = (mov, q) => http.post(S.admin, `/api/v1/inventario/movimientos/${mov}/correccion`, {quantity: q, reason: 'Capturado de más (prueba D5)'});
  const movTr = tr.body.movements?.[0]?.movement_id ?? tr.body.out_movement_id ?? tr.body.movement_id;
  const movMe = me.body.movement_id ?? me.body.movements?.[0]?.movement_id;
  assert.ok(movTr && movMe, JSON.stringify([tr.body, me.body]));
  assert.deepEqual(rechazo(await corrige(movTr, '0.5')), [409, 'PIEZA_ENTERA']);
  assert.deepEqual(rechazo(await corrige(movMe, '0.5')), [409, 'PIEZA_ENTERA']);
  // Consumo directo de 2 piezas desde el almacén: devolver 0.5 dejaría media pieza; devolver 1 sí se puede.
  const con = await http.post(S.tecnico, '/api/v1/inventario/consumos', {unit_id: ordenUP, warehouse_id: PRINCIPAL, lines: [{lot_id: lote, quantity: '2'}], excess_reason_code: 'repeticion'});
  assert.equal(con.status, 201, JSON.stringify(con.body));
  const cid = con.body.lines[0].consumption_id;
  const c1 = await http.post(S.admin, `/api/v1/inventario/consumos/${cid}/correccion`, {quantity: '0.5', reason: 'Se capturó de más (prueba D5)'});
  assert.deepEqual(rechazo(c1), [409, 'PIEZA_ENTERA'], JSON.stringify(c1.body));
  const c2 = await http.post(S.admin, `/api/v1/inventario/consumos/${cid}/correccion`, {quantity: '1', reason: 'Se capturó de más (prueba D5)'});
  assert.equal(c2.status, 201, JSON.stringify(c2.body));
  // La marca la cambia quien configura el inventario, no un técnico.
  const marca = await http.post(S.tecnico, `/api/v1/inventario/articulos/${libre.id}`, {expected_revision: '4', name: 'Pieza libre editada (prueba)', whole_units: true});
  assert.equal(marca.status, 403, JSON.stringify(marca.body));
});

test('conteos: contar una fracción de una pieza entera se rechaza al capturar (lineas y conteo móvil); el entero pasa', async () => {
  const sku = await articulo({whole_units: true});
  const lote = await recibir(sku, '4');
  const c = await http.post(S.almacen, '/api/v1/inventario/conteos', {warehouse_id: PRINCIPAL, scope: 'lote', lot_id: lote});
  assert.equal(c.status, 201, JSON.stringify(c.body));
  const lineas = (cantidad, rev) => http.post(S.almacen, `/api/v1/inventario/conteos/${c.body.count_id}/lineas`, {expected_revision: rev, lines: [{line: 1, counted_qty: cantidad}]});
  assert.deepEqual(rechazo(await lineas('2.5', c.body.revision)), [409, 'PIEZA_ENTERA']);
  assert.equal((await owner.query('SELECT counted_qty FROM inventory_count_lines WHERE laboratory_id=$1 AND count_id=$2', [lab, c.body.count_id])).rows[0].counted_qty, null,
    'la fracción no quedó guardada');
  const bien = await lineas('3', c.body.revision);
  assert.equal(bien.status, 200, JSON.stringify(bien.body));
  // Conteo móvil de otro lote (el primero ya tiene un conteo en curso).
  const lote2 = await recibir(sku, '4');
  assert.deepEqual(rechazo(await http.post(S.almacen, '/api/v1/inventario/conteos/movil', {lot_id: lote2, warehouse_id: PRINCIPAL, counted_qty: '1.5'})), [409, 'PIEZA_ENTERA']);
  // Sin marca, la misma fracción sí se cuenta.
  const sinMarca = await articulo({});
  const lote3 = await recibir(sinMarca, '4');
  const libreConteo = await http.post(S.almacen, '/api/v1/inventario/conteos/movil', {lot_id: lote3, warehouse_id: PRINCIPAL, counted_qty: '3.5'});
  assert.equal(libreConteo.status, 201, JSON.stringify(libreConteo.body));
});

test('editar el artículo sin enviar whole_units conserva la marca; enviar false la quita', async () => {
  const sku = await articulo({whole_units: true});
  const sin = await http.post(S.almacen, `/api/v1/inventario/articulos/${sku.id}`, {expected_revision: '1', name: 'Pieza entera editada sin campo (prueba)'});
  assert.equal(sin.status, 200, JSON.stringify(sin.body));
  assert.equal((await http.get(S.almacen, `/api/v1/inventario/articulos/${sku.id}`)).body.sku.whole_units, true, 'sin el campo la marca se conserva');
  const quita = await http.post(S.almacen, `/api/v1/inventario/articulos/${sku.id}`, {expected_revision: '2', name: 'Pieza entera editada sin campo (prueba)', whole_units: false});
  assert.equal(quita.status, 200, JSON.stringify(quita.body));
  assert.equal((await http.get(S.almacen, `/api/v1/inventario/articulos/${sku.id}`)).body.sku.whole_units, false);
});

test('custodia: la devolución de material entregado en fracción se rechaza al resolver y al recibir; la liberación apta parcial fraccionaria también', async () => {
  const disco = (await owner.query("SELECT id FROM skus WHERE laboratory_id=$1 AND code='SKU-ZIR-DISCO'", [lab])).rows[0].id;
  const marca = async v => {
    const u = await owner.query('UPDATE inventory_sku_profiles SET whole_units=$3,revision=revision+1 WHERE laboratory_id=$1 AND sku_id=$2', [lab, disco, v]);
    if (!u.rowCount) await owner.query('INSERT INTO inventory_sku_profiles(laboratory_id,sku_id,whole_units) VALUES($1,$2,$3)', [lab, disco, v]);
  };
  const unidadDisco = (await owner.query('SELECT unit FROM skus WHERE laboratory_id=$1 AND id=$2', [lab, disco])).rows[0].unit;
  await marca(true);
  try {
    const r1 = await http.post(S.almacen, '/api/v1/inventario/recepciones', {contract_version: '1', warehouse_id: PRINCIPAL, reference: `CUST ${sufijo}`,
      lines: [{sku_id: disco, new_lot: {code: codigo('LD'), expires_at: await fecha()}, quantity: '4'}]});
    assert.equal(r1.status, 201, JSON.stringify(r1.body));
    const lote = r1.body.lines[0].lot_id;
    const {orderId} = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-001', variant: 'Corona de zirconio · EJEMPLO', quantity: '2'});
    const d = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`)).body;
    const q = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cotizacion`)).body;
    const ap = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: d.revision, priority: 'normal',
      committed_due_date: q.suggested_committed_due_date, incorporar: true});
    assert.equal(ap.status, 200, JSON.stringify(ap.body));
    const ids = (await owner.query("SELECT id FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND published_at IS NULL AND type='orden_enviada'", [lab, orderId])).rows.map(x => x.id);
    if (ids.length) await createDispatcher(runtime, {...config, reservarAlCapturar: true}, {eventIds: ids, batch: ids.length + 1}).tick();
    const w = (await owner.query('SELECT work_id FROM production_units WHERE laboratory_id=$1 AND order_id=$2', [lab, orderId])).rows[0].work_id;
    const res = (await owner.query(`SELECT id,warehouse_id FROM stock_reservations WHERE laboratory_id=$1 AND work_id=$2 AND sku_id=$3 AND status IN ('reservada','faltante') ORDER BY created_at DESC`, [lab, w, disco])).rows[0];
    const su = await http.post(S.almacen, '/api/v1/inventario/surtidos', {contract_version: '1', order_id: orderId, warehouse_id: res.warehouse_id, lines: [{reservation_id: res.id, lot_id: lote, quantity: '2'}]});
    assert.equal(su.status, 201, JSON.stringify(su.body));
    const entrega = su.body.movements[0].movement_id;
    const cust = async () => (await owner.query('SELECT revision::text AS revision FROM inventory_delivery_custody WHERE laboratory_id=$1 AND delivery_movement_id=$2', [lab, entrega])).rows[0];
    const resolver = (cantidad, rev) => http.post(S.almacen, `/api/v1/inventario/material-entregado/${entrega}/resolucion`, {expected_revision: rev, origen: 'asignado',
      motivo: 'excedente', lines: [{kind: 'devolucion', quantity: cantidad}]});
    assert.deepEqual(rechazo(await resolver('0.5', (await cust()).revision)), [409, 'PIEZA_ENTERA']);
    const dev = await resolver('1', (await cust()).revision);
    assert.equal(dev.status, 200, JSON.stringify(dev.body));
    // Recepción de esa devolución con una medición fraccionaria: se rechaza; la medición entera pasa.
    const devId = dev.body.returns[0].return_id;
    const recibe = m => http.post(S.almacen, `/api/v1/inventario/material-entregado/devoluciones/${devId}/recepcion`, {measurement: {quantity: m, unit: unidadDisco, method: 'conteo'}});
    assert.deepEqual(rechazo(await recibe('0.5')), [409, 'PIEZA_ENTERA']);
    // La pieza entera recibida queda en evaluación: medir una fracción no vale ni para liberarla ni para darla de baja.
    const rec = await recibe('1');
    assert.equal(rec.status, 200, JSON.stringify(rec.body));
    const item = (await owner.query('SELECT id,revision::text AS revision FROM inventory_quarantine_items WHERE laboratory_id=$1 AND movement_id=$2',
      [lab, rec.body.movement_id])).rows[0];
    assert.ok(item, `la devolución recibida abre su registro de cuarentena: ${JSON.stringify(rec.body)}`);
    for (const result of ['apto', 'no_apto']) {
      const ev = await http.post(S.calidad, `/api/v1/inventario/cuarentena/${item.id}/evaluacion`, {expected_revision: item.revision, result,
        measurement: {quantity: '0.5', unit: unidadDisco, method: 'conteo'}, justification: 'Dictamen SINTÉTICO de prueba', warehouse_id: result === 'apto' ? PRINCIPAL : null});
      assert.deepEqual(rechazo(ev), [409, 'PIEZA_ENTERA'], `${result}: ${JSON.stringify(ev.body)}`);
    }
  } finally {
    await marca(false);
  }
});
