import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, capturarOrden, config} from './helpers.js';

// Paso 7 (HR-3, decisión de David del 2026-10-22: solo ruta propia) · Manifiesto del día por clínica, envío por ruta sin cambios y
// guarda de base de la migración 201. No cambia ajustes globales: corre en el grupo común.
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

async function rutaCargada(e) {
  const today = await hoy();
  const courier = (await owner.query("SELECT id FROM staff_members WHERE laboratory_id=$1 AND employee_code='MEN-02'", [config.labId])).rows[0].id;
  const ru = ok(await http.post(S.logistica, `${L}/rutas`, {route_date: today, courier_staff_id: courier, zone_code: 'sur'}), 201);
  ok(await http.post(S.logistica, `${L}/envios/${e.shipmentId}/ruta`, {expected_revision: (await envio(e.shipmentId)).revision, route_id: ru.route_id}));
  const rutas = ok(await http.get(S.logistica, `${L}/rutas`)).rutas;
  ok(await http.post(S.logistica, `${L}/rutas/${ru.route_id}/publicacion`, {expected_revision: rutas.find(x => x.id === ru.route_id).revision}));
  ok(await http.post(S.logistica, `${L}/envios/${e.shipmentId}/carga`, {expected_revision: (await envio(e.shipmentId)).revision}));
  return ru;
}

test('permisos: el manifiesto exige logistica.leer (403 sin permiso, 401 sin sesión)', async () => {
  assert.equal((await http.get(S.tecnico, `${L}/manifiesto`)).status, 403);
  assert.equal((await app.inject({url: `${L}/manifiesto`})).statusCode, 401);
  assert.equal((await http.get(S.lectura, `${L}/manifiesto`)).status, 200);
});

test('los comandos de paquetería y recogida ya no existen (404) y la lectura del envío no trae campos de paquetería', async () => {
  const e = await envioEmpacado();
  const s = await envio(e.shipmentId);
  for (const u of ['metodo', 'salida-paqueteria', 'entrega-externa']) {
    assert.equal((await http.post(S.logistica, `${L}/envios/${e.shipmentId}/${u}`, {expected_revision: s.revision})).status, 404, u);
  }
  assert.equal(s.delivery_method, 'ruta');
  for (const k of ['carrier_code', 'carrier_name', 'tracking_number', 'tracking_url', 'handed_over_at', 'received_by']) assert.ok(!(k in s), k);
});

test('envío por ruta sin cambios: asignar, publicar, cargar; la base impide abierta → entregada por UPDATE directo', async () => {
  const e = await envioEmpacado();
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    await assert.rejects(() => c.query("UPDATE logistics_shipments SET status='entregada',delivered_at=clock_timestamp() WHERE laboratory_id=$1 AND id=$2", [config.labId, e.shipmentId]));
    await c.query('ROLLBACK');
  } finally {c.release();}
  await rutaCargada(e);
  assert.equal((await envio(e.shipmentId)).status, 'en_ruta');
});

test('manifiesto: JSON y CSV por fecha y por clínica (salida = carga a ruta); excluye otras fechas y clínicas; formato inválido 400', async () => {
  const a = await envioEmpacado('CLN-003');
  await rutaCargada(a);
  const b = await envioEmpacado('CLN-001');
  await rutaCargada(b);
  const today = await hoy();
  const dia = ok(await http.get(S.logistica, `${L}/manifiesto?fecha=${today}`));
  assert.equal(dia.fecha, today);
  const ia = dia.items.find(i => i.shipment_id === a.shipmentId);
  assert.ok(ia && dia.items.find(i => i.shipment_id === b.shipmentId));
  assert.equal(ia.metodo, 'ruta');
  assert.equal(ia.estado, 'en_ruta');
  assert.equal(ia.metodo_texto, 'Ruta propia');
  assert.ok(ia.salida);
  for (const k of ['guia', 'paqueteria', 'tracking_url', 'carrier_code']) assert.ok(!(k in ia), k);
  assert.deepEqual(ia.ordenes, [a.folio]);
  assert.deepEqual(ia.unidades, [a.unitCode]);
  assert.equal(ia.bultos, 1);
  assert.ok(dia.clinicas.length >= 2);
  // Por clínica.
  const soloA = ok(await http.get(S.logistica, `${L}/manifiesto?fecha=${today}&cliente=${a.customerId}`));
  assert.ok(soloA.items.every(i => i.customer_id === a.customerId));
  assert.ok(soloA.items.some(i => i.shipment_id === a.shipmentId) && !soloA.items.some(i => i.shipment_id === b.shipmentId));
  // Otra fecha: vacío.
  assert.equal(ok(await http.get(S.logistica, `${L}/manifiesto?fecha=2001-01-01`)).total, 0);
  // CSV.
  const csv = await http.get(S.logistica, `${L}/manifiesto?fecha=${today}&cliente=${a.customerId}&formato=csv`);
  assert.equal(csv.status, 200);
  const raw = typeof csv.body === 'string' ? csv.body : csv.raw ?? String(csv.body);
  assert.ok(raw.includes('Clínica') && raw.includes('Método') && raw.includes('Recibe'), raw.slice(0, 200));
  assert.ok(!raw.includes('Guía') && !raw.includes('Paquetería'));
  assert.ok(raw.includes(a.code) && !raw.includes(b.code));
  assert.ok(raw.includes('En ruta') && !raw.includes('en_ruta'), raw.slice(0, 400));
  assert.equal((await http.get(S.logistica, `${L}/manifiesto?formato=xml`)).status, 400);
  assert.equal((await http.get(S.logistica, `${L}/manifiesto?fecha=ayer`)).status, 400);
});

test('auditoría 2026-12-15: un envío devuelto sigue en el manifiesto del día en que salió, como «Devuelto»; una parada entregada no impide reordenar el resto', async () => {
  const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000' + '1f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');
  const foto = async id => ok(await http.raw(S.logistica, {method: 'POST', url: `/api/v1/archivos?${new URLSearchParams({entidad: 'envio', id, nombre: 'foto.png', visibilidad: 'interna', categoria: 'evidencia_entrega'})}`,
    payload: PNG, headers: {'content-type': 'application/octet-stream', 'idempotency-key': randomUUID()}}), 201);
  const es = [await envioEmpacado('CLN-003'), await envioEmpacado('CLN-003'), await envioEmpacado('CLN-003')];
  const courier = (await owner.query("SELECT id FROM staff_members WHERE laboratory_id=$1 AND employee_code='MEN-02'", [config.labId])).rows[0].id;
  const ru = ok(await http.post(S.logistica, `${L}/rutas`, {route_date: await hoy(), courier_staff_id: courier, zone_code: 'sur'}), 201);
  const ruta = async () => ok(await http.get(S.logistica, `${L}/rutas`)).rutas.find(x => x.id === ru.route_id);
  for (const e of es) ok(await http.post(S.logistica, `${L}/envios/${e.shipmentId}/ruta`, {expected_revision: (await envio(e.shipmentId)).revision, route_id: ru.route_id}));
  ok(await http.post(S.logistica, `${L}/rutas/${ru.route_id}/publicacion`, {expected_revision: (await ruta()).revision}));
  for (const e of es) ok(await http.post(S.logistica, `${L}/envios/${e.shipmentId}/carga`, {expected_revision: (await envio(e.shipmentId)).revision}));
  const [a, b, c] = es.map(e => e.shipmentId);
  await foto(a);
  ok(await http.post(S.logistica, `${L}/envios/${a}/entrega`, {expected_revision: (await envio(a)).revision, received_by: 'Recepción (prueba)'}));
  assert.equal((await ruta()).carga_bultos, 2);
  ok(await http.post(S.logistica, `${L}/rutas/${ru.route_id}/secuencia`, {expected_revision: (await ruta()).revision, shipment_ids: [c, a, b]}));
  assert.deepEqual((await ruta()).paradas.map(p => [p.shipment_id, p.stop_sequence]), [[a, 1], [c, 2], [b, 3]], 'la entregada conserva su lugar; el resto queda en el orden pedido');
  await foto(b);
  ok(await http.post(S.logistica, `${L}/envios/${b}/devolucion`, {expected_revision: (await envio(b)).revision, motivo: 'Consultorio cerrado (prueba)'}));
  const dia = ok(await http.get(S.logistica, `${L}/manifiesto?fecha=${await hoy()}`)).items;
  const fila = id => dia.find(i => i.shipment_id === id);
  assert.deepEqual([a, b, c].map(id => fila(id)?.estado), ['entregada', 'devuelta', 'en_ruta']);
  assert.ok(fila(b).salida && fila(a).recibe && !fila(b).recibe);
  const csv = await app.inject({url: `${L}/manifiesto?formato=csv&fecha=${await hoy()}`, headers: {cookie: `innovatech_session=${S.logistica.token}`, origin: config.origin}});
  assert.match(csv.body.split('\r\n').find(l => l.includes(es[1].code)), /Devuelto/);
});
