import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, config, pagosYCostos, ALMACEN_PRINCIPAL} from './helpers.js';

// Hallazgos de la auditoría del 2026-12-15 en Inventarios, sobre PostgreSQL real con los comandos reales y datos sintéticos.
let app, http;
const S = {};
const lab = config.labId, PRINCIPAL = ALMACEN_PRINCIPAL;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
const CON_PAGOS = ['almacen', 'admin'];
let seq = 0;
const codigo = p => `${p}-${sufijo}-${++seq}`;
const ok = (r, status) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const rechazo = r => [r.status, r.body.code];

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'almacen', 'coordinador']) S[u] = await sesion(u);
  await pagosYCostos(http, S.admin, CON_PAGOS);
});
after(async () => {await pagosYCostos(http, S.admin, CON_PAGOS, false); await app.close(); await owner.end();});

const articulo = async (extra = {}) => ok(await http.post(S.almacen, '/api/v1/inventario/articulos', {code: codigo('AUI'), name: `Artículo de auditoría ${sufijo} · SINTÉTICO`,
  unit: 'unidad', ...extra}), 201).sku_id;
const enUnAnio = async () => (await owner.query("SELECT ((clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date+365)::text AS d")).rows[0].d;
const hoy = async () => (await owner.query("SELECT (clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date::text AS d")).rows[0].d;
const recibir = async (sku, quantity) => ok(await http.post(S.almacen, '/api/v1/inventario/recepciones', {contract_version: '1', warehouse_id: PRINCIPAL, reference: `AUI ${sufijo}`,
  lines: [{sku_id: sku, new_lot: {code: codigo('L'), expires_at: await enUnAnio()}, quantity}]}), 201).lines[0].lot_id;
let prv;
const proveedor = async () => (prv ??= ok(await http.post(S.almacen, '/api/v1/inventario/proveedores', {code: codigo('PRV'), name: `Proveedor ${sufijo} · EJEMPLO`}), 201).supplier_id);
const reorden = async sku => ok(await http.post(S.almacen, '/api/v1/inventario/reorden', {sku_id: sku, warehouse_id: PRINCIPAL, min_qty: '2', max_qty: '5', expected_revision: '0'}), 200);
const sugerir = sku => http.post(S.almacen, '/api/v1/inventario/reorden/solicitudes', {sku_id: sku, warehouse_id: PRINCIPAL});
const oc = async id => (await http.get(S.almacen, `/api/v1/inventario/compras/ordenes/${id}`)).body;
async function ajuste(scope, cambios) {
  const cur = (await http.get(S.admin, `/api/v1/configuracion/ajustes/${scope}`)).body;
  ok(await http.post(S.admin, `/api/v1/configuracion/ajustes/${scope}`, {expected_revision: cur.revision, payload: {...cur.payload, ...cambios}, reason: 'Prueba automatizada (sintético)'}), 200);
  return cur.payload;
}
async function ocAprobada(lines, warehouse_id = PRINCIPAL) {
  const r = ok(await http.post(S.almacen, '/api/v1/inventario/compras/ordenes', {supplier_id: await proveedor(), warehouse_id, lines}), 201);
  if ((await oc(r.purchase_order_id)).approval_status !== 'aprobada') {
    ok(await http.post(S.admin, `/api/v1/inventario/compras/ordenes/${r.purchase_order_id}/aprobacion`, {expected_revision: r.revision, note: 'Compra conforme (prueba)'}), 200);
  }
  return r.purchase_order_id;
}
const enviar = async id => http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${id}/envio`, {expected_revision: (await oc(id)).revision});

test('una solicitud cuya OC se canceló sale como cancelada, no en la etapa «OC», y lo que falta se vuelve a sugerir', async () => {
  const sku = await articulo();
  await reorden(sku);
  const sol = ok(await sugerir(sku), 201).request_id;
  const ruta = `/api/v1/inventario/compras/solicitudes/${sol}`;
  const cot = ok(await http.post(S.almacen, `${ruta}/cotizaciones`, {expected_revision: '1', supplier_id: await proveedor(), unit_cost: '11'}), 201);
  const sel = ok(await http.post(S.almacen, `${ruta}/seleccion`, {expected_revision: '2', quote_id: cot.quote_id}), 200);
  if (sel.status !== 'aprobada') ok(await http.post(S.admin, `${ruta}/decision`, {expected_revision: sel.revision, decision: 'aprobar', note: 'Conforme (prueba)'}), 200);
  const orden = ok(await http.post(S.almacen, '/api/v1/inventario/compras/ordenes', {request_ids: [sol]}), 201);
  const etapa = async () => (await http.get(S.almacen, '/api/v1/inventario/compras/solicitudes')).body.items.find(x => x.id === sol).stage;
  assert.equal(await etapa(), 'oc');
  ok(await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${orden.purchase_order_id}/cancelacion`, {expected_revision: orden.revision, reason: 'Prueba (sintético)'}), 200);
  assert.equal(await etapa(), 'cancelada');
  assert.ok((await http.get(S.almacen, '/api/v1/inventario/compras/solicitudes?etapa=cancelada')).body.items.some(x => x.id === sol));
  ok(await sugerir(sku), 201);
});

test('dos «Sugerir compra» a la vez crean una sola solicitud', async () => {
  for (let i = 0; i < 3; i++) {
    const sku = await articulo();
    await reorden(sku);
    const r = await Promise.all([sugerir(sku), sugerir(sku), sugerir(sku)]);
    assert.deepEqual(r.map(x => x.status).sort(), [201, 409, 409], JSON.stringify(r.map(x => x.body)));
    assert.ok(r.filter(x => x.status === 409).every(x => x.body.code === 'SOLICITUD_EXISTENTE'));
  }
});

test('altas simultáneas de punto de reorden, proveedor y recall: la segunda recibe un rechazo claro, no un error del servidor', async () => {
  for (let i = 0; i < 3; i++) {
    const sku = await articulo(), code = codigo('PRVS');
    const punto = () => http.post(S.almacen, '/api/v1/inventario/reorden', {sku_id: sku, warehouse_id: PRINCIPAL, min_qty: '1', max_qty: '2', expected_revision: '0'});
    let r = await Promise.all([punto(), punto(), punto()]);
    assert.deepEqual(r.map(x => x.status).sort(), [200, 409, 409], JSON.stringify(r.map(x => x.body)));
    const alta = () => http.post(S.almacen, '/api/v1/inventario/proveedores', {code, name: `Proveedor simultáneo ${sufijo} · EJEMPLO`});
    r = await Promise.all([alta(), alta(), alta()]);
    assert.deepEqual(r.map(x => x.body.code ?? 'ok').sort(), ['CODIGO_DUPLICADO', 'CODIGO_DUPLICADO', 'ok'], JSON.stringify(r.map(x => x.body)));
    // Un lote sin existencia no tiene clave que bloquear.
    const lot = randomUUID();
    await owner.query("INSERT INTO stock_lots(laboratory_id,id,sku_id,code,expires_at) VALUES($1,$2,$3,$4,current_date+300)", [lab, lot, sku, codigo('LSS')]);
    const recall = () => http.post(S.almacen, '/api/v1/inventario/recalls', {lot_id: lot, reason: 'Aviso del fabricante (prueba)', severity: 'baja'});
    r = await Promise.all([recall(), recall(), recall()]);
    assert.deepEqual(r.map(x => x.body.code ?? 'ok').sort(), ['RECALL_ABIERTO', 'RECALL_ABIERTO', 'ok'], JSON.stringify(r.map(x => x.body)));
  }
});

test('una OC no se envía si su almacén se desactivó', async () => {
  // El almacén predeterminado nunca se desactiva: el caso es una OC de uno de los almacenes que la Bodega única retiró (270).
  const otro = randomUUID(), activo = v => owner.query('UPDATE warehouses SET active=$3 WHERE laboratory_id=$1 AND id=$2', [lab, otro, v]);
  await owner.query("INSERT INTO warehouses(laboratory_id,id,code,display_name) VALUES($1,$2,$3,'Almacén retirado · SINTÉTICO')", [lab, otro, codigo('ALM')]);
  const id = await ocAprobada([{sku_id: await articulo(), quantity: '3', unit_cost: '10'}], otro);
  await activo(false);
  assert.equal((await enviar(id)).status, 409);
  await activo(true);
  ok(await enviar(id), 200);
  await activo(false);
});

test('aviso de diferencias a Compras: cuenta líneas y no dice «pendiente» si lo pedido quedó completo', async () => {
  const id = await ocAprobada([{sku_id: await articulo(), quantity: '5', unit_cost: '10'}]);
  ok(await enviar(id), 200);
  const aviso = async () => (await owner.query(`SELECT body FROM notifications WHERE laboratory_id=$1 AND kind='inventario.recepcion_diferencia' AND entity_id=$2 ORDER BY created_at DESC LIMIT 1`, [lab, id])).rows[0].body;
  const recepcion = async linea => ok(await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${id}/recepcion`, {expected_revision: (await oc(id)).revision, lines: [{line: 1, ...linea}]}), 201);
  await recepcion({rejected: {quantity: '1', reason: 'Empaque roto'}, missing: {quantity: '1', reason: 'No llegó'}});
  assert.match(await aviso(), /^1 línea con material rechazado y sin llegar: sigue pendiente/);
  const politica = {requiere_aprobacion: true, aprobador_distinto: false};
  await ajuste('inventario.compras', {...politica, tolerancia_recepcion_pct: 50});
  try {
    await recepcion({new_lot: {code: codigo('LC'), expires_at: await enUnAnio()}, quantity: '5', rejected: {quantity: '1', reason: 'Pieza de más dañada'}});
  } finally {await ajuste('inventario.compras', {...politica, tolerancia_recepcion_pct: 0});}
  assert.match(await aviso(), /^1 línea con material rechazado: lo pedido en esas líneas ya está completo/);
});

test('conteo a ciegas: kardex y saldos paginan solo lo visible; el recall y el resumen no muestran la existencia', async () => {
  const q = codigo('CIEGO');
  const visible = ok(await http.post(S.almacen, '/api/v1/inventario/articulos', {code: `${q}-A`, name: `Visible ${sufijo} · SINTÉTICO`, unit: 'unidad'}), 201).sku_id;
  const contado = ok(await http.post(S.almacen, '/api/v1/inventario/articulos', {code: `${q}-B`, name: `Contado ${sufijo} · SINTÉTICO`, unit: 'unidad'}), 201).sku_id;
  await recibir(visible, '4');
  const lot = await recibir(contado, '7');
  ok(await http.post(S.almacen, '/api/v1/inventario/recalls', {lot_id: lot, reason: 'Aviso del fabricante (prueba)', severity: 'baja'}), 201);
  const previo = await ajuste('inventario.conteos', {conteo_ciego: true});
  let conteo;
  try {conteo = ok(await http.post(S.almacen, '/api/v1/inventario/conteos', {warehouse_id: PRINCIPAL, scope: 'lote', lot_id: lot, notes: 'Auditoría'}), 201);} finally {await ajuste('inventario.conteos', previo);}
  try {
    const ver = async (s, url) => ok(await http.get(s, `/api/v1/inventario/${url}`), 200);
    const saldos = await ver(S.almacen, `saldos?fecha=${await hoy()}&q=${q}&limit=1`);
    assert.deepEqual([saldos.total, saldos.items.length, saldos.next_cursor], [1, 1, null], JSON.stringify(saldos));
    const kardex = await ver(S.almacen, `kardex?q=${q}&limit=1`); // el movimiento más reciente es del artículo contado
    assert.deepEqual([kardex.items.map(x => x.sku_id), kardex.next_cursor], [[visible], null]);
    assert.equal((await ver(S.coordinador, `saldos?fecha=${await hoy()}&q=${q}`)).total, 2, 'quien no cuenta ve los dos');
    const caso = async s => (await ver(s, `recalls?lot_id=${lot}`)).items[0].on_hand;
    assert.deepEqual([await caso(S.almacen), await caso(S.coordinador)], [null, '7.0000']);
    const enResumen = async s => (await ver(s, 'resumen')).recientes.some(x => x.lot_id === lot);
    assert.deepEqual([await enResumen(S.almacen), await enResumen(S.coordinador)], [false, true]);
  } finally {
    const d = (await http.get(S.almacen, `/api/v1/inventario/conteos/${conteo.count_id}`)).body;
    ok(await http.post(S.almacen, `/api/v1/inventario/conteos/${conteo.count_id}/cancelacion`, {expected_revision: d.revision, reason: 'Fin de la prueba'}), 200);
  }
});

test('una pieza solo se abre una vez: lo que queda de una unidad abierta no cuenta como otra completa', async () => {
  const sku = await articulo({yield_per_unit: '8', yield_label: 'restauraciones'});
  const abrir = lot => http.post(S.almacen, '/api/v1/inventario/unidades-abiertas', {lot_id: lot, machine: null, note: 'Prueba'});
  const una = await recibir(sku, '1');
  ok(await abrir(una), 201);
  assert.deepEqual(rechazo(await abrir(una)), [409, 'EXISTENCIA_INSUFICIENTE']);
  const dos = await recibir(sku, '2');
  ok(await abrir(dos), 201);
  ok(await abrir(dos), 201);
  assert.deepEqual(rechazo(await abrir(dos)), [409, 'EXISTENCIA_INSUFICIENTE']);
});
