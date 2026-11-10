import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, capturarOrden, config} from './helpers.js';

// HR-1 (decisión de David, 2026-10-22) · Material que deja el dentista: Logística registra «se regresa» o «va en el trabajo» por pieza
// (migración 202); sin registro no se carga ni se entrega el envío. Solo constancia: sin inventario ni custodia.
let app, http;
const S = {};
const L = '/api/v1/logistica';

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'coordinador', 'tecnico', 'calidad', 'recepcion', 'logistica', 'lectura']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await owner.end();});

const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const hoy = async () => (await owner.query('SELECT (now() AT TIME ZONE $1)::date::text AS d', [config.laboratoryTimezone])).rows[0].d;
async function envio(id, who = S.logistica) {return ok(await http.get(who, `${L}/envios/${id}`));}

async function ordenLista(customerCode = 'CLN-003') {
  const {orderId, customerId} = await capturarOrden(http, S.recepcion, {customerCode, variant: 'Rebase de prótesis · EJEMPLO'});
  let d = ok(await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`));
  const q = ok(await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cotizacion`));
  ok(await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: d.revision, priority: 'normal',
    committed_due_date: q.suggested_committed_due_date, incorporar: true}));
  d = ok(await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`));
  const unitId = d.units[0].id;
  let revision = d.units[0].revision, r;
  for (let i = 0; i < 20; i++) {
    r = await http.post(S.tecnico, `/api/v1/produccion/unidades/${unitId}/avance`, {expected_revision: revision});
    if (r.status === 409 && r.body.code === 'CALIDAD_PENDIENTE') break;
    ok(r);
    revision = r.body.revision;
    if (r.body.station === 'calidad') break;
  }
  const checklist = ok(await http.get(S.calidad, '/api/v1/calidad/checklists')).items[0];
  r = ok(await http.post(S.calidad, `/api/v1/calidad/unidades/${unitId}/inspeccion`, {expected_revision: revision, checklist_id: checklist.id,
    checklist_version: checklist.current_version, results: checklist.items.map(i => ({item_id: i.id, ...(i.type === 'check' ? {checked: true} : {value: 'ok'})})),
    outcome: 'aprobada', materials_justification: 'Prueba de logística externa (sin materiales)'}));
  assert.equal(r.status, 'lista');
  d = ok(await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`));
  return {orderId, customerId, unitId, folio: d.folio, unitCode: d.units[0].code};
}
async function celdaLibre() {
  const a = ok(await http.get(S.logistica, `${L}/almacen`));
  return a.celdas.find(c => !c.blocked && c.packages.length < c.capacity);
}
// Envío empacado, sellado y ubicado (listo para salir por cualquier método).
async function envioEmpacado(customerCode = 'CLN-003') {
  const o = await ordenLista(customerCode);
  const today = await hoy();
  const cr = ok(await http.post(S.logistica, `${L}/envios`, {unit_ids: [o.unitId], window_date: today, window_start: '16:00', window_end: '18:00'}), 201);
  let s = await envio(cr.shipment_id);
  let pkg = s.packages[0];
  for (const item of pkg.checklist.filter(i => i.required)) {
    ok(await http.post(S.logistica, `${L}/bultos/${pkg.id}/receta`, {expected_revision: pkg.revision, item_id: item.id, hecho: true}));
    pkg = (await envio(cr.shipment_id)).packages[0];
  }
  ok(await http.post(S.logistica, `${L}/bultos/${pkg.id}/sello`, {expected_revision: pkg.revision, seal_number: `T-${randomUUID().slice(0, 6)}`}));
  pkg = (await envio(cr.shipment_id)).packages[0];
  const cell = await celdaLibre();
  ok(await http.post(S.logistica, `${L}/bultos/${pkg.id}/ubicacion`, {expected_revision: pkg.revision, cell_id: cell.id}));
  return {...o, shipmentId: cr.shipment_id, code: cr.shipment_code, packageId: pkg.id};
}


// Piezas que dejó la clínica (tipo «otro», sintéticas) en la revisión vigente de la orden.
async function dejar(orderId, textos) {
  const rev = (await owner.query('SELECT header_revision FROM orders WHERE laboratory_id=$1 AND id=$2', [config.labId, orderId])).rows[0].header_revision;
  const base = (await owner.query('SELECT coalesce(max(item_no),0)::int AS n FROM order_sent_items WHERE laboratory_id=$1 AND order_id=$2 AND header_revision=$3', [config.labId, orderId, rev])).rows[0].n;
  for (const [k, t] of textos.entries()) {
    await owner.query("INSERT INTO order_sent_items(laboratory_id,order_id,header_revision,item_no,kind,label,other_text) VALUES($1,$2,$3,$4,'otro','Otro',$5)", [config.labId, orderId, rev, base + k + 1, t]);
  }
  return rev;
}
async function enRuta(e) {
  const today = await hoy();
  const courier = (await owner.query("SELECT id FROM staff_members WHERE laboratory_id=$1 AND employee_code='MEN-02'", [config.labId])).rows[0].id;
  const ru = ok(await http.post(S.logistica, `${L}/rutas`, {route_date: today, courier_staff_id: courier, zone_code: 'sur'}), 201);
  ok(await http.post(S.logistica, `${L}/envios/${e.shipmentId}/ruta`, {expected_revision: (await envio(e.shipmentId)).revision, route_id: ru.route_id}));
  const rutas = ok(await http.get(S.logistica, `${L}/rutas`)).rutas;
  ok(await http.post(S.logistica, `${L}/rutas/${ru.route_id}/publicacion`, {expected_revision: rutas.find(x => x.id === ru.route_id).revision}));
  return ru;
}
const cargar = async (e) => http.post(S.logistica, `${L}/envios/${e.shipmentId}/carga`, {expected_revision: (await envio(e.shipmentId)).revision});
const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000' + '1f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');
const subirEvidencia = async (shipmentId) => http.raw(S.logistica, {method: 'POST', url: `/api/v1/archivos?${new URLSearchParams({entidad: 'envio', id: shipmentId, nombre: 'firma-recibe.png', visibilidad: 'operacional', categoria: 'evidencia_entrega'})}`,
  payload: PNG, headers: {'content-type': 'application/octet-stream', 'idempotency-key': randomUUID()}});
const entregar = async (e) => http.post(S.logistica, `${L}/envios/${e.shipmentId}/entrega`, {expected_revision: (await envio(e.shipmentId)).revision, received_by: 'Recepción de la clínica (prueba)'});
const registrar = async (e, items, who = S.logistica, rev) => http.post(who, `${L}/envios/${e.shipmentId}/material-regreso`,
  {expected_revision: rev ?? (await envio(e.shipmentId)).revision, items: items.map(([order_id, item_no, outcome]) => ({order_id, item_no, outcome}))});

test('orden sin piezas: material_regreso vacío y carga y entrega como siempre', async () => {
  const e = await envioEmpacado();
  const s = await envio(e.shipmentId);
  assert.equal(s.material_pendiente, false);
  assert.deepEqual(s.material.map(o => o.material_regreso), [[]]);
  await enRuta(e);
  ok(await cargar(e));
  ok(await subirEvidencia(e.shipmentId), 201);
  ok(await entregar(e));
});

test('piezas sin registrar: cargar responde 409 MATERIAL_REGRESO_PENDIENTE con folio y piezas; la lectura lo anuncia', async () => {
  const e = await envioEmpacado();
  await dejar(e.orderId, ['Modelo SINTÉTICO A', 'Mordida SINTÉTICA B']);
  const s = await envio(e.shipmentId);
  assert.equal(s.material_pendiente, true);
  assert.deepEqual(s.material[0].material_regreso.map(p => [p.item_no, p.outcome]), [[1, null], [2, null]]);
  await enRuta(e);
  const r = await cargar(e);
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.equal(r.body.code, 'MATERIAL_REGRESO_PENDIENTE');
  assert.ok(r.body.message.includes(e.folio) && r.body.message.includes('Modelo SINTÉTICO A'), r.body.message);
  assert.equal((await envio(e.shipmentId)).status, 'abierta');
  // La lectura de Despacho trae el mismo aviso.
  const sol = ok(await http.get(S.logistica, `${L}/rutas`)).solicitudes.find(x => x.shipment_id === e.shipmentId);
  assert.equal(sol.material_pendiente, true);
});

test('se registran ambos resultados y entonces carga y entrega; el registro queda en la lectura', async () => {
  const e = await envioEmpacado();
  await dejar(e.orderId, ['Modelo SINTÉTICO A', 'Mordida SINTÉTICA B']);
  await enRuta(e);
  ok(await registrar(e, [[e.orderId, 1, 'regresa']]));
  assert.equal((await cargar(e)).body.code, 'MATERIAL_REGRESO_PENDIENTE');
  ok(await registrar(e, [[e.orderId, 2, 'va_en_trabajo']]));
  const s = await envio(e.shipmentId);
  assert.equal(s.material_pendiente, false);
  assert.deepEqual(s.material[0].material_regreso.map(p => p.outcome), ['regresa', 'va_en_trabajo']);
  ok(await cargar(e));
  ok(await subirEvidencia(e.shipmentId), 201);
  ok(await entregar(e));
  const n = (await owner.query("SELECT count(*)::int AS n FROM logistics_sent_item_outcomes WHERE laboratory_id=$1 AND shipment_id=$2 AND recorded_by IS NOT NULL", [config.labId, e.shipmentId])).rows[0].n;
  assert.equal(n, 2);
});

test('entregar también exige el registro (pieza que aparece tras la carga): 409 MATERIAL_REGRESO_PENDIENTE', async () => {
  const e = await envioEmpacado();
  await enRuta(e);
  ok(await cargar(e));
  await dejar(e.orderId, ['Pieza SINTÉTICA tardía']);
  const r = await entregar(e);
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.equal(r.body.code, 'MATERIAL_REGRESO_PENDIENTE');
});

test('registro duplicado: 409; pieza inexistente, de otra orden o fuera del envío: rechazada', async () => {
  const e = await envioEmpacado();
  const otra = await envioEmpacado();
  await dejar(e.orderId, ['Modelo SINTÉTICO A']);
  await dejar(otra.orderId, ['Modelo SINTÉTICO de otra orden']);
  ok(await registrar(e, [[e.orderId, 1, 'regresa']]));
  let r = await registrar(e, [[e.orderId, 1, 'va_en_trabajo']]);
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.equal(r.body.code, 'MATERIAL_YA_REGISTRADO');
  r = await registrar(e, [[e.orderId, 9, 'regresa']]);
  assert.equal(r.status, 422, JSON.stringify(r.body));
  assert.equal(r.body.code, 'PIEZA_NO_VIGENTE');
  r = await registrar(e, [[otra.orderId, 1, 'regresa']]);
  assert.equal(r.status, 422, JSON.stringify(r.body));
  assert.equal(r.body.code, 'ORDEN_FUERA_DEL_ENVIO');
  r = await registrar(e, [[e.orderId, 1, 'otro_resultado']]);
  assert.equal(r.status, 400, JSON.stringify(r.body));
  // La pieza de la otra orden sigue sin registro.
  assert.equal((await envio(otra.shipmentId)).material_pendiente, true);
});

test('envío no abierto: el registro se rechaza (409 ENVIO_NO_ABIERTO)', async () => {
  const e = await envioEmpacado();
  await enRuta(e);
  ok(await cargar(e));
  await dejar(e.orderId, ['Pieza SINTÉTICA tardía']);
  const r = await registrar(e, [[e.orderId, 1, 'regresa']]);
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.equal(r.body.code, 'ENVIO_NO_ABIERTO');
});

test('sin logistica.operar: 403; sin sesión: 401; revisión vieja: 409', async () => {
  const e = await envioEmpacado();
  await dejar(e.orderId, ['Modelo SINTÉTICO A']);
  const rev = (await envio(e.shipmentId)).revision;
  for (const who of [S.tecnico, S.recepcion, S.lectura]) {
    assert.equal((await registrar(e, [[e.orderId, 1, 'regresa']], who)).status, 403);
  }
  assert.equal((await app.inject({method: 'POST', url: `${L}/envios/${e.shipmentId}/material-regreso`, payload: {}})).statusCode, 401);
  ok(await registrar(e, [[e.orderId, 1, 'regresa']], S.logistica, rev));
  const otra = await envioEmpacado();
  await dejar(otra.orderId, ['Modelo SINTÉTICO']);
  const r = await registrar(otra, [[otra.orderId, 1, 'regresa']], S.logistica, '999999');
  assert.equal(r.status, 409, JSON.stringify(r.body));
});

test('guarda de base: la tabla de resultados es inmutable (UPDATE y DELETE fallan) y exige pieza vigente', async () => {
  const e = await envioEmpacado();
  await dejar(e.orderId, ['Modelo SINTÉTICO A']);
  ok(await registrar(e, [[e.orderId, 1, 'regresa']]));
  await assert.rejects(() => owner.query("UPDATE logistics_sent_item_outcomes SET outcome='va_en_trabajo' WHERE laboratory_id=$1 AND order_id=$2", [config.labId, e.orderId]), /immutable|inmutable/i);
  await assert.rejects(() => owner.query('DELETE FROM logistics_sent_item_outcomes WHERE laboratory_id=$1 AND order_id=$2', [config.labId, e.orderId]), /immutable|inmutable/i);
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    await assert.rejects(() => c.query("INSERT INTO logistics_sent_item_outcomes(laboratory_id,order_id,header_revision,item_no,outcome,shipment_id,recorded_by,operation_id) SELECT laboratory_id,order_id,header_revision,77,'regresa',shipment_id,recorded_by,operation_id FROM logistics_sent_item_outcomes WHERE laboratory_id=$1 AND order_id=$2", [config.labId, e.orderId]));
    await c.query('ROLLBACK');
  } finally {c.release();}
});

// Decisión de David (2026-10-22): con material del dentista en la revisión vigente, la entrega directa del tablero se rechaza; se entrega por Logística.
const entregaTablero = (orderId, who = S.coordinador) => http.post(who, `/api/v1/tablero/ordenes/${orderId}/entrega`, {received_by: 'Recepción de la clínica (prueba)'});
const estadoUnidad = async (id) => (await owner.query('SELECT status FROM production_units WHERE laboratory_id=$1 AND id=$2', [config.labId, id])).rows[0].status;

test('entrega directa del tablero: con piezas del dentista 409 MATERIAL_DEL_DENTISTA_REQUIERE_ENVIO y la UP sigue lista; sin piezas entrega como siempre', async () => {
  const con = await ordenLista();
  await dejar(con.orderId, ['Modelo SINTÉTICO A']);
  const r = await entregaTablero(con.orderId);
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.equal(r.body.code, 'MATERIAL_DEL_DENTISTA_REQUIERE_ENVIO');
  assert.match(r.body.message, /se entrega por Logística \(envío\) para registrar si se regresa o va en el trabajo/);
  assert.equal(await estadoUnidad(con.unitId), 'lista');
  // Con una UP indicada se rechaza igual.
  assert.equal((await http.post(S.coordinador, `/api/v1/tablero/ordenes/${con.orderId}/entrega`, {unit_ids: [con.unitId], received_by: 'Clínica (prueba)'})).body.code, 'MATERIAL_DEL_DENTISTA_REQUIERE_ENVIO');
  assert.equal(await estadoUnidad(con.unitId), 'lista');
  // Sin piezas: igual que antes.
  const sin = await ordenLista();
  ok(await entregaTablero(sin.orderId));
  assert.equal(await estadoUnidad(sin.unitId), 'entregada');
});
