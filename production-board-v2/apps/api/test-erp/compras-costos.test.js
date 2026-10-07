import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {owner, sesion, nuevaApp, cliente, config, ALMACEN_PRINCIPAL} from './helpers.js';
import {ROLES} from '../src/roles-propuestos.js';

// Costos de compra (AUD-03) sobre PostgreSQL real con los comandos reales. Viene de aprobacion-costos.test.js (etapa 3,
// parte B, y su revisión del 2026-10-06), separado para que compras y la aprobación de órdenes se trabajen por separado:
//  · H-74 (SEG-11, AUD-03): Almacén no ve costos de compra; el precio de una OC lo captura quien tiene el permiso de costos.
//  · R16/R25, R17 y R14: cambio de proveedor, huella de la aprobación y aviso de precios por capturar.
let app, http, runtime;
const S = {};
const lab = config.labId;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
let seq = 0;
const codigo = p => `${p}-${sufijo}-${++seq}`;
const uno = async (sql, params = []) => (await owner.query(sql, params)).rows[0];

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  runtime = new pg.Pool(config.db);
  for (const u of ['admin', 'almacen', 'recepcion', 'tecnico', 'coordinador', 'direccion']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await runtime.end(); await owner.end();});

// Usuario sintético con un rol propio (solo los permisos indicados).
async function usuarioCon(nombre, permisos) {
  const uid = randomUUID(), rid = randomUUID();
  await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)', [lab, uid, `${nombre} ${sufijo} · SINTÉTICO`]);
  await owner.query('INSERT INTO roles(laboratory_id,id,label) VALUES($1,$2,$3)', [lab, rid, `${nombre} ${sufijo}`]);
  for (const p of permisos) {
    await owner.query("INSERT INTO role_permissions(id,laboratory_id,role_id,permission,scope,dentist_id) VALUES($1,$2,$3,$4,'laboratorio',NULL)", [randomUUID(), lab, rid, p]);
  }
  await owner.query('INSERT INTO user_roles(laboratory_id,user_id,role_id) VALUES($1,$2,$3)', [lab, uid, rid]);
  return sesion(uid);
}

// ── H-74 · Costos de compra (AUD-03) ────────────────────────────────────────────────────────────────────────────────
const skuDe = async code => (await uno('SELECT id FROM skus WHERE laboratory_id=$1 AND code=$2', [lab, code])).id;
const hoyMas = async dias => (await uno("SELECT ((clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date+$1::int)::text AS d", [dias])).d;
let proveedor = null;
async function prv() {
  if (proveedor) return proveedor;
  const r = await http.post(S.almacen, '/api/v1/inventario/proveedores', {code: codigo('PRVA'), name: `Proveedor AUD-03 ${sufijo} · EJEMPLO`});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return (proveedor = r.body.supplier_id);
}
const oc = async (who, id) => {
  const r = await http.get(who, `/api/v1/inventario/compras/ordenes/${id}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
};

test('H-74: Almacén no tiene el permiso de costos (roles propuestos y semilla) y comprar ya no muestra precios', async () => {
  assert.ok(!ROLES.almacen.permisos.includes('inventario.costos'));
  assert.ok(ROLES.almacen.permisos.includes('inventario.comprar') && ROLES.almacen.permisos.includes('inventario.recibir'));
  const caps = new Set((await http.get(S.almacen, '/api/v1/session')).body.lab_capabilities);
  assert.ok(caps.has('inventario.comprar') && !caps.has('inventario.costos'));
  // Las OC de la semilla: Almacén ve cantidades y estado, sin costos unitarios, importes ni totales.
  const lista = (await http.get(S.almacen, '/api/v1/inventario/compras/ordenes')).body;
  assert.equal(lista.prices_visible, false);
  assert.ok(lista.items.length > 0 && lista.items.every(o => o.total === null), JSON.stringify(lista.items.map(o => o.total)));
  const conLineas = lista.items.find(o => o.lines > 0);
  const det = await oc(S.almacen, conLineas.id);
  assert.deepEqual([det.prices_visible, det.total, det.can_capture_prices], [false, null, false]);
  assert.ok(det.lines_list.every(l => l.unit_cost === null && l.amount === null && typeof l.priced === 'boolean'));
  // Quien tiene el permiso de costos (Recepción, «Pagos y costos» de fábrica) sí los ve.
  const conCostos = await oc(S.recepcion, conLineas.id);
  assert.equal(conCostos.prices_visible, true);
  assert.ok(conCostos.lines_list.every(l => l.unit_cost !== null));
});

test('H-74: Almacén prepara la OC sin precio y la recibe; el precio lo captura quien tiene el permiso de costos; sin precios no se aprueba ni se envía', async () => {
  const sku = await skuDe('SKU-TORNILLO');
  // Un precio enviado por quien no tiene el permiso se rechaza (crear, editar o capturar).
  let r = await http.post(S.almacen, '/api/v1/inventario/compras/ordenes', {supplier_id: await prv(), warehouse_id: ALMACEN_PRINCIPAL, lines: [{sku_id: sku, quantity: '10', unit_cost: '12.5'}]});
  assert.equal(r.status, 403, JSON.stringify(r.body));
  r = await http.post(S.almacen, '/api/v1/inventario/compras/ordenes', {supplier_id: await prv(), warehouse_id: ALMACEN_PRINCIPAL, lines: [{sku_id: sku, quantity: '10'}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const id = r.body.purchase_order_id;
  let d = await oc(S.almacen, id);
  assert.deepEqual([d.missing_prices, d.lines_list[0].priced, d.lines_list[0].unit_cost, d.total], [1, false, null, null]);
  // Sin todos los precios: ni se aprueba ni se envía.
  r = await http.post(S.admin, `/api/v1/inventario/compras/ordenes/${id}/aprobacion`, {expected_revision: d.revision, note: 'Sin precio (prueba)'});
  assert.deepEqual([r.status, r.body.code], [409, 'PRECIOS_INCOMPLETOS'], JSON.stringify(r.body));
  r = await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${id}/envio`, {expected_revision: d.revision});
  assert.deepEqual([r.status, r.body.code], [409, 'PRECIOS_INCOMPLETOS'], JSON.stringify(r.body));
  assert.equal((await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${id}/precios`, {expected_revision: d.revision, lines: [{line: 1, unit_cost: '12.5'}]})).status, 403);
  assert.equal((await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${id}`, {expected_revision: d.revision,
    lines: [{sku_id: sku, quantity: '10', unit_cost: '12.5'}]})).status, 403);
  // Recepción (permiso de costos, sin comprar) captura el precio.
  r = await http.post(S.recepcion, `/api/v1/inventario/compras/ordenes/${id}/precios`, {expected_revision: d.revision, lines: [{line: 1, unit_cost: '12.5'}]});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await http.post(S.recepcion, `/api/v1/inventario/compras/ordenes/${id}/precios`, {expected_revision: r.body.revision, lines: [{line: 9, unit_cost: '1'}]})).body.code,
    'DATOS_INVALIDOS');
  d = await oc(S.recepcion, id);
  assert.deepEqual([d.missing_prices, d.lines_list[0].unit_cost, d.lines_list[0].amount, d.total, d.can_capture_prices], [0, '12.5000', '125.00', '125.00', true]);
  assert.equal((await oc(S.almacen, id)).lines_list[0].unit_cost, null, 'Almacén sigue sin verlo');
  // Almacén ajusta la cantidad sin ver el precio: el precio capturado se conserva.
  r = await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${id}`, {expected_revision: d.revision, lines: [{sku_id: sku, quantity: '8'}]});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  d = await oc(S.recepcion, id);
  assert.deepEqual([d.lines_list[0].quantity, d.lines_list[0].unit_cost, d.total], ['8.0000', '12.5000', '100.00']);
  // Aprobada con todos los precios; cambiar después un precio la vence (y queda quién lo hizo).
  r = await http.post(S.admin, `/api/v1/inventario/compras/ordenes/${id}/aprobacion`, {expected_revision: d.revision, note: 'Precio conforme (prueba)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await http.post(S.recepcion, `/api/v1/inventario/compras/ordenes/${id}/precios`, {expected_revision: r.body.revision, lines: [{line: 1, unit_cost: '13'}]});
  assert.deepEqual([r.status, r.body.approval_status], [200, 'pendiente'], JSON.stringify(r.body));
  d = await oc(S.admin, id);
  assert.deepEqual([d.approval_status, d.edited_by.includes('Recep')], ['pendiente', true]);
  r = await http.post(S.admin, `/api/v1/inventario/compras/ordenes/${id}/aprobacion`, {expected_revision: d.revision, note: 'Precio nuevo conforme (prueba)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${id}/envio`, {expected_revision: r.body.revision});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  // Ya enviada, el precio no se captura; Almacén recibe sin verlo y la recepción lleva el costo de compra.
  assert.equal((await http.post(S.recepcion, `/api/v1/inventario/compras/ordenes/${id}/precios`, {expected_revision: r.body.revision, lines: [{line: 1, unit_cost: '1'}]})).body.code,
    'TRANSICION_INVALIDA');
  const lote = codigo('LT');
  r = await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${id}/recepcion`, {expected_revision: r.body.revision,
    lines: [{line: 1, new_lot: {code: lote, expires_at: await hoyMas(300)}, quantity: '8'}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const rl = await uno(`SELECT rl.unit_cost::text AS c FROM inventory_purchase_receipt_lines rl JOIN stock_lots l ON (l.laboratory_id,l.id)=(rl.laboratory_id,rl.lot_id)
    WHERE rl.laboratory_id=$1 AND rl.purchase_order_id=$2 AND l.code=$3`, [lab, id, lote]);
  assert.equal(rl.c, '13.0000');
  // La bitácora de la captura guarda el precio, y por la API lo muestra solo a quien tiene el permiso de costos (R27 de la revisión
  // de la etapa 3: se lee por la ruta, con Dirección, que lee la auditoría y no tiene ese permiso).
  const cap = await uno("SELECT id::text AS id,data FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2 AND action='orden_compra_precios_capturados' ORDER BY occurred_at LIMIT 1", [lab, id]);
  assert.deepEqual(cap.data.lines, [{line: '1', unit_cost: '12.5'}]);
  let vista = null;
  for (let cursor = null, i = 0; !vista && i < 500; i++) {
    const r2 = await http.get(S.direccion, `/api/v1/configuracion/auditoria?limit=100${cursor ? `&cursor=${cursor}` : ''}`);
    assert.equal(r2.status, 200, JSON.stringify(r2.body));
    vista = r2.body.items.find(e => String(e.id) === cap.id) ?? null;
    cursor = r2.body.next_cursor;
    if (!cursor) break;
  }
  assert.ok(vista, 'Dirección ve la entrada de la captura de precios');
  assert.ok(!JSON.stringify(vista.data).includes('12.5'), `Dirección no recibe el precio: ${JSON.stringify(vista.data)}`);
});

test('H-74: las cotizaciones las registra quien tiene el permiso de costos; Almacén las ve sin precio y sin el orden por precio', async () => {
  let r = await http.post(S.almacen, '/api/v1/inventario/compras/solicitudes', {sku_id: await skuDe('SKU-TORNILLO'), warehouse_id: ALMACEN_PRINCIPAL, quantity: '5', reason: 'AUD-03 (prueba)'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const {request_id: id, folio} = r.body;
  r = await http.post(S.almacen, `/api/v1/inventario/compras/solicitudes/${id}/cotizaciones`, {expected_revision: '1', supplier_id: await prv(), unit_cost: '11'});
  assert.equal(r.status, 403, JSON.stringify(r.body));
  const otro = await http.post(S.almacen, '/api/v1/inventario/proveedores', {code: codigo('PRVB'), name: `Proveedor barato ${sufijo} · EJEMPLO`});
  r = await http.post(S.recepcion, `/api/v1/inventario/compras/solicitudes/${id}/cotizaciones`, {expected_revision: '1', supplier_id: await prv(), unit_cost: '11', lead_time_days: 3});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  r = await http.post(S.recepcion, `/api/v1/inventario/compras/solicitudes/${id}/cotizaciones`, {expected_revision: r.body.revision, supplier_id: otro.body.supplier_id, unit_cost: '9'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const ver = async who => {
    const b = (await http.get(who, `/api/v1/inventario/compras/solicitudes?q=${encodeURIComponent(folio)}`)).body;
    return {visibles: b.prices_visible, quotes: b.items.find(x => x.id === id).quotes};
  };
  const alm = await ver(S.almacen);
  assert.equal(alm.visibles, false);
  assert.deepEqual(alm.quotes.map(q => [q.unit_cost, q.total]), [[null, null], [null, null]]);
  assert.deepEqual(alm.quotes.map(q => q.supplier_id), [await prv(), otro.body.supplier_id], 'en el orden en que se registraron');
  const rec = await ver(S.recepcion);
  assert.equal(rec.visibles, true);
  assert.deepEqual(rec.quotes.map(q => [q.unit_cost, q.total]), [['9.0000', '45.00'], ['11.0000', '55.00']], 'ordenadas por precio');
  // Almacén selecciona (no envía precios); la OC generada hereda el precio de la cotización.
  r = await http.post(S.almacen, `/api/v1/inventario/compras/solicitudes/${id}/seleccion`, {expected_revision: '3', quote_id: rec.quotes[0].id});
  assert.equal(r.status, 200, JSON.stringify(r.body));
});

test('H-74: la base no deja enviar una OC con algún precio pendiente y la huella distingue el precio pendiente', async () => {
  const r = await http.post(S.almacen, '/api/v1/inventario/compras/ordenes', {supplier_id: await prv(), warehouse_id: ALMACEN_PRINCIPAL,
    lines: [{sku_id: await skuDe('SKU-TORNILLO'), quantity: '2'}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const id = r.body.purchase_order_id;
  const c = await runtime.connect();
  try {
    await c.query('BEGIN');
    await assert.rejects(c.query(`UPDATE inventory_purchase_orders SET status='enviada',sent_by=$3,sent_at=clock_timestamp(),approval_status='no_requerida',
      send_policy='{}'::jsonb,revision=revision+1 WHERE laboratory_id=$1 AND id=$2`, [lab, id, S.almacen.user]), /PRECIOS_INCOMPLETOS/);
  } finally {await c.query('ROLLBACK').catch(() => {}); c.release();}
  const huella = async () => (await uno('SELECT inventory_purchase_order_fingerprint($1,$2) AS h', [lab, id])).h;
  const antes = await huella();
  await owner.query('UPDATE inventory_purchase_order_lines SET quantity=3 WHERE laboratory_id=$1 AND purchase_order_id=$2', [lab, id]);
  assert.notEqual(await huella(), antes, 'cambiar la cantidad de una línea sin precio cambia la huella');
});

// ── Revisión de la etapa 3 (2026-10-06): R16/R25, R17 y R14 sobre AUD-03 ───────────────────────────────────────────
const OC_URL = id => `/api/v1/inventario/compras/ordenes/${id}`;
const aprobarOC = (who, id, revision, note = 'Conforme (prueba)') => http.post(who, `${OC_URL(id)}/aprobacion`, {expected_revision: revision, note});
const enviarOC = (who, id, revision) => http.post(who, `${OC_URL(id)}/envio`, {expected_revision: revision});
const capturar = (who, id, revision, lines) => http.post(who, `${OC_URL(id)}/precios`, {expected_revision: revision, lines});
async function proveedorNuevo(nombre) {
  const r = await http.post(S.almacen, '/api/v1/inventario/proveedores', {code: codigo('PRVR'), name: `${nombre} ${sufijo} · EJEMPLO`});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.supplier_id;
}
// OC preparada por Almacén sin precios (una línea por artículo, 10 unidades cada una).
async function ocSinPrecio(skus, quantity = '10') {
  const r = await http.post(S.almacen, '/api/v1/inventario/compras/ordenes', {supplier_id: await prv(), warehouse_id: ALMACEN_PRINCIPAL,
    lines: skus.map(sku_id => ({sku_id, quantity}))});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body;
}
// Cambia la política de compras con el comando real y devuelve la anterior (para restituirla).
async function politicaCompras(cambios) {
  const cur = (await http.get(S.admin, '/api/v1/configuracion/ajustes/inventario.compras')).body;
  const r = await http.post(S.admin, '/api/v1/configuracion/ajustes/inventario.compras', {expected_revision: cur.revision, payload: {...cur.payload, ...cambios},
    reason: 'Prueba automatizada (sintético)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return Object.fromEntries(Object.keys(cambios).map(k => [k, cur.payload[k]]));
}

test('R16/R25: cambiar el proveedor de una OC deja pendientes los precios de todas sus líneas (los vuelve a capturar quien tiene el permiso de costos); un cambio de cantidad conserva el precio unitario y vence la aprobación', async () => {
  const skus = [await skuDe('SKU-TORNILLO'), await skuDe('SKU-YESO-IV')];
  const caro = await proveedorNuevo('Proveedor caro');
  const c = await ocSinPrecio(skus);
  const id = c.purchase_order_id;
  let r = await capturar(S.recepcion, id, c.revision, [{line: 1, unit_cost: '12.5'}, {line: 2, unit_cost: '30'}]);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await aprobarOC(S.admin, id, r.body.revision);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  // Cantidad (con el mismo proveedor en el cuerpo, como lo manda la interfaz): conserva el precio unitario; la aprobación vence
  // por la huella.
  r = await http.post(S.almacen, OC_URL(id), {expected_revision: r.body.revision, supplier_id: await prv(), warehouse_id: ALMACEN_PRINCIPAL,
    expected_date: null, notes: null, lines: [{sku_id: skus[0], quantity: '12'}, {sku_id: skus[1], quantity: '10'}]});
  assert.deepEqual([r.status, r.body.approval_status], [200, 'pendiente'], JSON.stringify(r.body));
  let d = await oc(S.recepcion, id);
  assert.deepEqual([d.missing_prices, d.lines_list.map(l => [l.quantity, l.unit_cost]), d.total], [0, [['12.0000', '12.5000'], ['10.0000', '30.0000']], '450.00']);
  r = await aprobarOC(S.admin, id, d.revision);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  // Almacén cambia solo el proveedor (sin mandar líneas): ningún precio del proveedor anterior pasa al nuevo.
  r = await http.post(S.almacen, OC_URL(id), {expected_revision: r.body.revision, supplier_id: caro});
  assert.deepEqual([r.status, r.body.approval_status], [200, 'pendiente'], JSON.stringify(r.body));
  for (const who of [S.almacen, S.recepcion]) {
    d = await oc(who, id);
    assert.deepEqual([d.supplier_id, d.lines, d.missing_prices, d.total, d.approval_status], [caro, 2, 2, null, 'pendiente']);
    assert.ok(d.lines_list.every(l => l.priced === false && l.unit_cost === null && l.amount === null), JSON.stringify(d.lines_list));
  }
  assert.deepEqual((await owner.query('SELECT unit_cost FROM inventory_purchase_order_lines WHERE laboratory_id=$1 AND purchase_order_id=$2 ORDER BY line', [lab, id])).rows,
    [{unit_cost: null}, {unit_cost: null}]);
  r = await aprobarOC(S.admin, id, d.revision, 'Con el precio del proveedor anterior (prueba)');
  assert.deepEqual([r.status, r.body.code], [409, 'PRECIOS_INCOMPLETOS'], JSON.stringify(r.body));
  r = await enviarOC(S.almacen, id, d.revision);
  assert.deepEqual([r.status, r.body.code], [409, 'PRECIOS_INCOMPLETOS'], JSON.stringify(r.body));
  // Tampoco sale si la política no exige aprobación (el caso del hallazgo: Almacén la enviaba con los precios del anterior).
  const antes = await politicaCompras({requiere_aprobacion: false});
  try {
    r = await enviarOC(S.almacen, id, d.revision);
    assert.deepEqual([r.status, r.body.code], [409, 'PRECIOS_INCOMPLETOS'], JSON.stringify(r.body));
  } finally {await politicaCompras(antes);}
  const bitacora = await uno("SELECT data FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2 AND action='orden_compra_editada' ORDER BY occurred_at DESC LIMIT 1", [lab, id]);
  assert.deepEqual([bitacora.data.supplier_changed, bitacora.data.missing_prices], [true, '2']);
  // Quien tiene el permiso de costos captura los precios del proveedor nuevo; después se aprueba y se envía.
  r = await capturar(S.recepcion, id, d.revision, [{line: 1, unit_cost: '14'}, {line: 2, unit_cost: '33'}]);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await aprobarOC(S.admin, id, r.body.revision, 'Precios del proveedor nuevo (prueba)');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await enviarOC(S.almacen, id, r.body.revision);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual((await owner.query('SELECT unit_cost::text AS c FROM inventory_purchase_order_lines WHERE laboratory_id=$1 AND purchase_order_id=$2 ORDER BY line', [lab, id])).rows
    .map(x => x.c), ['14.0000', '33.0000']);
});

test('R16/R25: con líneas en el cuerpo también quedan pendientes; solo un precio enviado en el mismo cambio por quien tiene el permiso de costos vale para el proveedor nuevo', async () => {
  const skus = [await skuDe('SKU-TORNILLO'), await skuDe('SKU-YESO-IV')];
  const otro = await proveedorNuevo('Proveedor alterno');
  const c = await ocSinPrecio(skus);
  const id = c.purchase_order_id;
  let r = await capturar(S.recepcion, id, c.revision, [{line: 1, unit_cost: '12.5'}, {line: 2, unit_cost: '30'}]);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  // Almacén cambia proveedor y cantidades sin precios: las dos líneas quedan pendientes.
  r = await http.post(S.almacen, OC_URL(id), {expected_revision: r.body.revision, supplier_id: otro, lines: [{sku_id: skus[0], quantity: '6'}, {sku_id: skus[1], quantity: '4'}]});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  let d = await oc(S.recepcion, id);
  assert.deepEqual([d.supplier_id, d.missing_prices, d.lines_list.map(l => [l.quantity, l.unit_cost])], [otro, 2, [['6.0000', null], ['4.0000', null]]]);
  // Recepción captura los del proveedor nuevo. Alguien que compra y tiene el permiso de costos regresa al proveedor anterior y
  // escribe solo el precio de la línea 1: esa vale; la línea 2 no hereda el precio capturado para el otro proveedor.
  r = await capturar(S.recepcion, id, d.revision, [{line: 1, unit_cost: '13'}, {line: 2, unit_cost: '31'}]);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const compras = await usuarioCon('Compras con costos', ['inventario.leer', 'inventario.comprar', 'inventario.costos']);
  r = await http.post(compras, OC_URL(id), {expected_revision: r.body.revision, supplier_id: await prv(),
    lines: [{sku_id: skus[0], quantity: '6', unit_cost: '11'}, {sku_id: skus[1], quantity: '4'}]});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  d = await oc(compras, id);
  assert.deepEqual([d.missing_prices, d.lines_list.map(l => l.unit_cost)], [1, ['11.0000', null]]);
  r = await aprobarOC(S.admin, id, d.revision);
  assert.deepEqual([r.status, r.body.code], [409, 'PRECIOS_INCOMPLETOS'], JSON.stringify(r.body));
});

test('R17: la bitácora de la aprobación de una OC no guarda la huella (con ella se recuperaba el costo por fuerza bruta)', async () => {
  const c = await ocSinPrecio([await skuDe('SKU-TORNILLO')], '7');
  const id = c.purchase_order_id;
  let r = await capturar(S.recepcion, id, c.revision, [{line: 1, unit_cost: '37.25'}]);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await aprobarOC(S.admin, id, r.body.revision, 'Precio conforme (prueba)');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const huella = (await uno('SELECT approval_fingerprint AS h FROM inventory_purchase_orders WHERE laboratory_id=$1 AND id=$2', [lab, id])).h;
  assert.match(huella, /^[0-9a-f]{32}$/, 'la aprobación sigue amparada por la huella (en la OC, no en la bitácora)');
  const entrada = await uno("SELECT data FROM audit_entries WHERE laboratory_id=$1 AND operation_id=$2 AND action='orden_compra_aprobada'", [lab, r.key]);
  assert.deepEqual(Object.keys(entrada.data).sort(), ['folio', 'note'], JSON.stringify(entrada.data));
  const conHuella = await uno('SELECT count(*)::int AS n FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2 AND strpos(data::text,$3)>0', [lab, id, huella]);
  assert.equal(conHuella.n, 0, 'ninguna entrada de la OC lleva la huella');
  // Administración (auditoria.leer, sin el permiso de costos) lee quién, qué y cuándo; ni la huella ni el costo.
  const api = await http.get(S.admin, `/api/v1/configuracion/auditoria?entidad_id=${id}`);
  assert.equal(api.status, 200, JSON.stringify(api.body));
  const aprobada = api.body.items.find(e => e.action === 'orden_compra_aprobada');
  assert.deepEqual([aprobada.data.folio, aprobada.data.note, aprobada.actor_id], [c.folio, 'Precio conforme (prueba)', S.admin.user]);
  const datos = JSON.stringify(api.body.items.map(e => e.data));
  assert.ok(!datos.includes(huella) && !datos.includes('37.25'), datos);
});

test('R14: una OC que queda con precios pendientes avisa a quien tiene el permiso de costos (no a quien aprueba, que aún no puede aprobarla); con todos los precios avisa a quien aprueba', async () => {
  const avisos = async id => (await owner.query('SELECT kind,audience_permission AS audiencia,title,body FROM notifications WHERE laboratory_id=$1 AND entity_id=$2 ORDER BY created_at,id',
    [lab, id])).rows;
  const panel = async (who, id) => {
    const r = await http.get(who, '/api/v1/avisos?tipo=inventarios&limit=100');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return r.body.items.filter(n => n.entity_id === id).map(n => n.kind);
  };
  const c = await ocSinPrecio([await skuDe('SKU-TORNILLO')]);
  const id = c.purchase_order_id;
  let a = await avisos(id);
  assert.deepEqual(a.map(x => [x.kind, x.audiencia]), [['inventario.compra_precios', 'inventario.costos']], JSON.stringify(a));
  assert.equal(a[0].title, `${c.folio}: precios por capturar`);
  assert.match(a[0].body, /1 línea\(s\) sin precio: .*Inventarios › Compras › Órdenes de compra \(«Capturar precios»\)/);
  // Lo ve quien tiene el permiso de costos (Recepción, «Pagos y costos» de fábrica); Almacén y Administración no.
  assert.deepEqual(await panel(S.recepcion, id), ['inventario.compra_precios']);
  assert.deepEqual(await panel(S.almacen, id), []);
  assert.deepEqual(await panel(S.admin, id), []);
  // Capturados todos los precios, el aviso «por aprobar» va a quien aprueba.
  let r = await capturar(S.recepcion, id, c.revision, [{line: 1, unit_cost: '12.5'}]);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  a = await avisos(id);
  assert.deepEqual(a.map(x => [x.kind, x.audiencia]), [['inventario.compra_precios', 'inventario.costos'], ['inventario.compra', 'inventario.aprobar_compras']]);
  assert.deepEqual(await panel(S.admin, id), ['inventario.compra']);
  // Almacén cambia el proveedor: los precios quedan pendientes y el aviso vuelve a quien tiene el permiso de costos.
  r = await http.post(S.almacen, OC_URL(id), {expected_revision: r.body.revision, supplier_id: await proveedorNuevo('Proveedor nuevo')});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  a = await avisos(id);
  assert.deepEqual(a.map(x => [x.kind, x.audiencia]), [['inventario.compra_precios', 'inventario.costos'], ['inventario.compra', 'inventario.aprobar_compras'],
    ['inventario.compra_precios', 'inventario.costos']]);
  assert.match(a[2].body, /proveedor/);
  // Un cambio sin efecto en el contenido (notas) no avisa.
  r = await http.post(S.almacen, OC_URL(id), {expected_revision: r.body.revision, notes: 'Entregar en recepción (prueba)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await avisos(id)).length, 3);
});
