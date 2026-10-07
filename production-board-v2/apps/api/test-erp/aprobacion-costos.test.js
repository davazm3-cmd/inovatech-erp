import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {owner, sesion, nuevaApp, cliente, config, capturarOrden, USERS, ALMACEN_PRINCIPAL} from './helpers.js';
import {ROLES} from '../src/roles-propuestos.js';
import {exigirCatalogoDentalPermitido} from '../src/dental-contract.js';

// Etapa 3 (parte B) de la auditoría técnica del 2026-10-06, sobre PostgreSQL real con los comandos reales:
//  · H-06 (REQ-02; TRV-05 y CLI-05): el CSV de órdenes lleva la columna Paciente solo con `ordenes.exportar_pacientes`.
//  · H-24 (REQ-07, FIN-16 d) y DAT-03: el importe manual solo cuando falta un precio, con 2 decimales y mayor que cero.
//  · H-74 (SEG-11, AUD-03): Almacén no ve costos de compra; el precio de una OC lo captura quien tiene el permiso de costos.
//  · H-75 (SEG-12): nadie se pone el nombre visible de otro usuario activo.
//  · H-23 (FUN-12): fuera de desarrollo no se guarda el catálogo dental de prueba.
// H-26 (REQ-12, configuración pendiente al aprobar) se prueba sobre una instalación real: tests/instalacion-aprobacion.e2e.mjs.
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

// ── H-06 · CSV con el nombre del paciente ───────────────────────────────────────────────────────────────────────────
test('H-06: el CSV de órdenes sale sin la columna Paciente a quien solo lee órdenes y con ella a quien tiene ordenes.exportar_pacientes', async () => {
  const paciente = `Paciente CSV ${sufijo} · SINTÉTICO`;
  await capturarOrden(http, S.recepcion, {patient: paciente});
  const csv = async who => {
    const r = await http.raw(who, {url: '/api/v1/tablero/ordenes.csv'});
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.match(String(r.headers['content-type']), /text\/csv/);
    const lineas = String(r.body).replace(/^﻿/, '').split('\r\n');
    return {cabecera: lineas[0].split(','), texto: String(r.body)};
  };
  // Técnico: lee órdenes (ve al paciente en pantalla, CLI-05), pero no exporta su nombre.
  const sin = await csv(S.tecnico);
  assert.equal(sin.cabecera[0], 'Folio');
  assert.ok(!sin.cabecera.includes('Paciente'), sin.cabecera.join(','));
  assert.ok(!sin.texto.includes(paciente), 'el nombre del paciente no viaja en el archivo');
  // Con el permiso (Administración lo tiene de fábrica; un rol propio también lo concede): con la columna.
  for (const who of [S.admin, await usuarioCon('Exporta pacientes', ['ordenes.leer', 'ordenes.exportar_pacientes'])]) {
    const con = await csv(who);
    assert.deepEqual(con.cabecera.slice(0, 3), ['Folio', 'Paciente', 'Dentista']);
    assert.ok(con.texto.includes(paciente));
  }
  // El permiso existe y ningún rol propuesto lo trae (nadie decidió quién más lo recibe de fábrica).
  assert.ok(await uno("SELECT 1 FROM permissions WHERE code='ordenes.exportar_pacientes'"));
  assert.deepEqual(Object.entries(ROLES).filter(([, r]) => r.permisos?.includes('ordenes.exportar_pacientes')), []);
  const deFabrica = (await owner.query(`SELECT r.label FROM role_permissions rp JOIN roles r ON (r.laboratory_id,r.id)=(rp.laboratory_id,rp.role_id)
    WHERE rp.laboratory_id=$1 AND rp.permission='ordenes.exportar_pacientes' AND r.label=ANY($2::text[])`, [lab, Object.values(ROLES).map(r => r.label)])).rows.map(r => r.label);
  assert.deepEqual(deFabrica, [ROLES.administracion.label]);
});

// ── H-24 y DAT-03 · Importe manual ──────────────────────────────────────────────────────────────────────────────────
async function paraAprobar(orderId) {
  const d = (await http.get(S.admin, `/api/v1/tablero/ordenes/${orderId}`)).body;
  const q = (await http.get(S.admin, `/api/v1/tablero/ordenes/${orderId}/cotizacion`)).body;
  return {d, q, aprobar: (extra, who = S.admin) => http.post(who, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: d.revision, priority: 'normal',
    committed_due_date: q.suggested_committed_due_date, ...extra})};
}

test('H-24: con todos los precios de lista el importe manual se rechaza (409) y la orden se aprueba con la lista', async () => {
  const o = await capturarOrden(http, S.recepcion, {patient: `Paciente con precio ${sufijo} · SINTÉTICO`});
  const {q, aprobar} = await paraAprobar(o.orderId);
  assert.deepEqual([q.pricing.missing_prices, q.manual_amount_allowed, q.pending_settings], [[], false, []]);
  let r = await aprobar({manual_amount: '100.00', manual_reason: 'Intento con todos los precios (prueba)'});
  assert.deepEqual([r.status, r.body.code], [409, 'IMPORTE_MANUAL_NO_PERMITIDO'], JSON.stringify(r.body));
  r = await aprobar({});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.amount, q.pricing.total);
  const oa = await uno('SELECT amount::text,amount_source FROM order_admin WHERE laboratory_id=$1 AND order_id=$2', [lab, o.orderId]);
  assert.deepEqual(oa, {amount: q.pricing.total, amount_source: 'lista'});
  const desglose = await uno('SELECT count(*) FILTER (WHERE unit_price IS NOT NULL)::int AS con_precio FROM order_price_lines WHERE laboratory_id=$1 AND order_id=$2', [lab, o.orderId]);
  assert.equal(desglose.con_precio, 1, 'se conserva el desglose de la lista');
});

// Toda variante sembrada tiene precio: el faltante se obtiene retirando el precio de la lista del cliente con el comando real
// (como retiro-precios.test.js) y se restituye al terminar.
async function sinPrecio(fn) {
  const variante = 'Corona de zirconio · EJEMPLO';
  const o = await capturarOrden(http, S.recepcion, {variant: variante, patient: `Paciente sin precio ${sufijo}-${++seq} · SINTÉTICO`});
  const listId = (await http.get(S.admin, `/api/v1/tablero/ordenes/${o.orderId}/cotizacion`)).body.pricing.price_list_id;
  const item = (await uno(`SELECT i.id FROM catalog_items i JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version)
    WHERE i.laboratory_id=$1 AND v.display_name=$2`, [lab, variante])).id;
  const fila = async () => uno('SELECT price::text AS price,revision::text AS revision FROM price_list_items WHERE laboratory_id=$1 AND price_list_id=$2 AND catalog_item_id=$3',
    [lab, listId, item]);
  const antes = await fila();
  const r = await http.post(S.admin, '/api/v1/configuracion/precios/retiro', {reason: `Faltante para probar el importe manual (${sufijo})`,
    retiros: [{price_list_id: listId, catalog_item_id: item, expected_revision: antes.revision}]});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  try {
    await fn(o);
  } finally {
    const r2 = await http.post(S.admin, '/api/v1/configuracion/precios', {reason: `Restituye el precio (${sufijo})`,
      cambios: [{price_list_id: listId, catalog_item_id: item, expected_revision: (await fila()).revision, price: antes.price}]});
    assert.equal(r2.status, 200, JSON.stringify(r2.body));
  }
}

test('H-24 y DAT-03: si falta un precio, el importe manual se acepta solo con 2 decimales y mayor que cero; acuse, bitácora, orden y cargo coinciden', () => sinPrecio(async o => {
  const {q, aprobar} = await paraAprobar(o.orderId);
  assert.equal(q.manual_amount_allowed, true);
  assert.ok(q.pricing.missing_prices.length > 0, JSON.stringify(q.pricing));
  for (const monto of ['1234.565', '0.004', '0', '0.00']) {
    const r = await aprobar({manual_amount: monto, manual_reason: 'Formato inválido (prueba)'});
    assert.deepEqual([r.status, r.body.code], [422, 'DATOS_INVALIDOS'], `${monto}: ${JSON.stringify(r.body)}`);
  }
  // Coordinación revisa pero no ve la economía: no fija importes.
  assert.equal((await aprobar({manual_amount: '1234.56', manual_reason: 'Sin economía (prueba)'}, S.coordinador)).status, 403);
  const r = await aprobar({manual_amount: '1234.56', manual_reason: 'Falta el precio de la variante (prueba)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.amount, '1234.56');
  const oa = await uno('SELECT amount::text,amount_source FROM order_admin WHERE laboratory_id=$1 AND order_id=$2', [lab, o.orderId]);
  assert.deepEqual(oa, {amount: '1234.56', amount_source: 'manual'});
  const cargo = await uno("SELECT amount::text FROM charges WHERE laboratory_id=$1 AND order_id=$2 AND kind='orden'", [lab, o.orderId]);
  assert.equal(cargo.amount, '1234.56');
  const bitacora = await uno("SELECT data FROM audit_entries WHERE laboratory_id=$1 AND operation_id=$2 AND action='orden_aprobada'", [lab, r.key]);
  assert.equal(bitacora.data.amount, '1234.56');
}));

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

// ── H-75 · Nombre visible propio ───────────────────────────────────────────────────────────────────────────────────
test('H-75: nadie se pone el nombre visible de otro usuario activo (sin distinguir mayúsculas ni espacios); el suyo y uno libre sí', async () => {
  const a = await usuarioCon('Nombre A', ['ordenes.leer']), b = await usuarioCon('Nombre B', ['ordenes.leer']);
  const nombreA = (await uno('SELECT display_name FROM users WHERE laboratory_id=$1 AND id=$2', [lab, a.user])).display_name;
  const perfil = (who, display_name, expected_revision = '0') => http.post(who, '/api/v1/cuenta/perfil', {expected_revision, display_name});
  for (const intento of [nombreA, `  ${nombreA.toUpperCase()} `, nombreA.replace(/ /g, '   ')]) {
    const r = await perfil(b, intento);
    assert.deepEqual([r.status, r.body.code], [409, 'NOMBRE_EN_USO'], `${intento}: ${JSON.stringify(r.body)}`);
  }
  assert.notEqual((await uno('SELECT display_name FROM users WHERE laboratory_id=$1 AND id=$2', [lab, b.user])).display_name, nombreA);
  // El nombre de una cuenta seeded (Recepción) tampoco.
  const recepcion = (await uno('SELECT display_name FROM users WHERE laboratory_id=$1 AND id=$2', [lab, USERS.recepcion])).display_name;
  assert.equal((await perfil(b, recepcion)).body.code, 'NOMBRE_EN_USO');
  // Volver a guardar el nombre propio, o uno libre, sí.
  let r = await perfil(a, nombreA);
  assert.deepEqual([r.status, r.body.changed], [200, false], JSON.stringify(r.body));
  r = await perfil(b, `Nombre libre ${sufijo} · SINTÉTICO`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  // El de una cuenta desactivada queda libre.
  await owner.query('UPDATE users SET active=false WHERE laboratory_id=$1 AND id=$2', [lab, a.user]);
  r = await perfil(b, nombreA, r.body.revision);
  assert.equal(r.status, 200, JSON.stringify(r.body));
});

// ── H-23 · Catálogo dental de prueba ───────────────────────────────────────────────────────────────────────────────
test('H-23: fuera de desarrollo una orden no se captura ni corrige con el catálogo dental de prueba; en desarrollo sí', () => {
  const dental = {details_schema_version: 'dental-v1/bridge'}, simple = {details_schema_version: 'sin-detalles-v1'};
  assert.throws(() => exigirCatalogoDentalPermitido({environment: 'produccion'}, [simple, dental]),
    e => e.status === 422 && e.code === 'CATALOGO_DENTAL_DE_PRUEBA' && /trabajo 2/.test(e.message));
  assert.doesNotThrow(() => exigirCatalogoDentalPermitido({environment: 'produccion'}, [simple]));
  assert.doesNotThrow(() => exigirCatalogoDentalPermitido({environment: 'desarrollo'}, [dental]));
});
