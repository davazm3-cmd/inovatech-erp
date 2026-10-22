import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, capturarOrden, config} from './helpers.js';

// Paso 7 · Envío por paquetería o recogida, guía y manifiesto por clínica (migración 201). Corre en una base propia: para probar
// «sin ámbito» quita y restaura el puntero de logistica.paqueterias (única forma de tener el ámbito ausente en una base sembrada).
let app, http;
const S = {};
const L = '/api/v1/logistica';
const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000' + '1f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');
const CARRIER = 'paqueteria-ejemplo';

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'coordinador', 'tecnico', 'calidad', 'recepcion', 'logistica', 'direccion']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await owner.end();});

const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const hoy = async () => (await owner.query('SELECT (now() AT TIME ZONE $1)::date::text AS d', [config.laboratoryTimezone])).rows[0].d;
async function envio(id, who = S.logistica) {return ok(await http.get(who, `${L}/envios/${id}`));}

async function ordenLista(customerCode = 'CLN-003') {
  const {orderId, customerId} = await capturarOrden(http, S.recepcion, {customerCode, variant: 'Modelo de trabajo · EJEMPLO'});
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
const metodo = async (id, body, who = S.logistica) => {
  const s = await envio(id);
  return http.post(who, `${L}/envios/${id}/metodo`, {expected_revision: s.revision, ...body});
};
async function evidencia(shipmentId) {
  const params = new URLSearchParams({entidad: 'envio', id: shipmentId, nombre: 'firma-recibe.png', visibilidad: 'operacional', categoria: 'evidencia_entrega'});
  ok(await http.raw(S.logistica, {method: 'POST', url: `/api/v1/archivos?${params}`, payload: PNG, headers: {'content-type': 'application/octet-stream', 'idempotency-key': randomUUID()}}), 201);
}

test('permisos: sin logistica.operar los comandos nuevos dan 403 y sin logistica.leer el manifiesto también', async () => {
  const id = randomUUID();
  for (const u of ['metodo', 'salida-paqueteria', 'entrega-externa']) {
    const r = await http.post(S.tecnico, `${L}/envios/${id}/${u}`, {expected_revision: '1'});
    assert.equal(r.status, 403, u);
  }
  assert.equal((await http.get(S.tecnico, `${L}/manifiesto`)).status, 403);
  assert.equal((await app.inject({url: `${L}/manifiesto`})).statusCode, 401);
  assert.equal((await http.get(S.direccion, `${L}/manifiesto`)).status, 200);
  assert.equal((await http.post(S.direccion, `${L}/envios/${id}/metodo`, {expected_revision: '1', delivery_method: 'recoge_cliente'})).status, 403);
});

test('sin el ámbito logistica.paqueterias el método paquetería responde 409 CONFIGURACION_PENDIENTE; con él, una paquetería desconocida 422', async () => {
  const e = await envioEmpacado();
  const unknown = await metodo(e.shipmentId, {delivery_method: 'paqueteria', carrier_code: 'no-existe'});
  assert.equal(unknown.status, 422, JSON.stringify(unknown.body));
  assert.equal(unknown.body.code, 'PAQUETERIA_DESCONOCIDA');
  assert.equal((await metodo(e.shipmentId, {delivery_method: 'paqueteria'})).status, 400);
  const c = await owner.connect();
  try {
    await c.query('ALTER TABLE settings_current DISABLE TRIGGER guard_settings_pointer');
    const row = (await c.query("DELETE FROM settings_current WHERE laboratory_id=$1 AND scope='logistica.paqueterias' RETURNING revision", [config.labId])).rows[0];
    try {
      const r = await metodo(e.shipmentId, {delivery_method: 'paqueteria', carrier_code: CARRIER});
      assert.equal(r.status, 409, JSON.stringify(r.body));
      assert.equal(r.body.code, 'CONFIGURACION_PENDIENTE');
    } finally {
      await c.query("INSERT INTO settings_current(laboratory_id,scope,revision) VALUES($1,'logistica.paqueterias',$2)", [config.labId, row.revision]);
      await c.query('ALTER TABLE settings_current ENABLE TRIGGER guard_settings_pointer');
    }
  } finally {c.release();}
  ok(await metodo(e.shipmentId, {delivery_method: 'paqueteria', carrier_code: CARRIER}));
});

test('flujo por paquetería: método → salida sin guía rechazada → salida con guía → entrega externa → UP y orden entregadas, envío con received_by', async () => {
  const e = await envioEmpacado();
  // Entrega externa sin salida previa: 409. Salida de un envío «ruta»: 409.
  let s = await envio(e.shipmentId);
  assert.equal(s.delivery_method, 'ruta');
  assert.equal((await http.post(S.logistica, `${L}/envios/${e.shipmentId}/salida-paqueteria`, {expected_revision: s.revision, tracking_number: 'G-1'})).status, 409);
  const m = ok(await metodo(e.shipmentId, {delivery_method: 'paqueteria', carrier_code: CARRIER}));
  assert.equal(m.carrier_code, CARRIER);
  s = await envio(e.shipmentId);
  assert.equal(s.delivery_method, 'paqueteria');
  assert.equal(s.carrier_name, 'Paquetería de ejemplo · SINTÉTICA');
  assert.equal(s.tracking_number, null);
  assert.equal(s.tracking_url, null);
  const sinSalida = await http.post(S.logistica, `${L}/envios/${e.shipmentId}/entrega-externa`, {expected_revision: s.revision, recibe: 'Clínica (prueba)'});
  assert.equal(sinSalida.status, 409);
  assert.equal(sinSalida.body.code, 'SALIDA_PENDIENTE');
  // No acepta ruta ni carga a ruta.
  const today = await hoy();
  const courier = (await owner.query("SELECT id FROM staff_members WHERE laboratory_id=$1 AND employee_code='MEN-02'", [config.labId])).rows[0].id;
  const ru = ok(await http.post(S.logistica, `${L}/rutas`, {route_date: today, courier_staff_id: courier, zone_code: 'sur'}), 201);
  const rr = await http.post(S.logistica, `${L}/envios/${e.shipmentId}/ruta`, {expected_revision: s.revision, route_id: ru.route_id});
  assert.equal(rr.status, 409);
  assert.equal(rr.body.code, 'ENVIO_NO_ES_RUTA');
  const cg = await http.post(S.logistica, `${L}/envios/${e.shipmentId}/carga`, {expected_revision: s.revision});
  assert.equal(cg.status, 409);
  assert.equal(cg.body.code, 'ENVIO_NO_ES_RUTA');
  // Salida sin guía: 400.
  assert.equal((await http.post(S.logistica, `${L}/envios/${e.shipmentId}/salida-paqueteria`, {expected_revision: s.revision})).status, 400);
  // Salida con guía.
  const guia = `GUIA-${randomUUID().slice(0, 8)}`;
  const sal = ok(await http.post(S.logistica, `${L}/envios/${e.shipmentId}/salida-paqueteria`, {expected_revision: s.revision, tracking_number: guia}));
  assert.equal(sal.tracking_number, guia);
  s = await envio(e.shipmentId);
  assert.equal(s.status, 'abierta');
  assert.ok(s.handed_over_at);
  assert.equal(s.tracking_url, `https://paqueteria.ejemplo.invalid/rastreo?guia=${guia}`);
  assert.equal(s.packages[0].status, 'en_ruta');
  // Ya salió: no cambia método ni se cancela.
  assert.equal((await metodo(e.shipmentId, {delivery_method: 'recoge_cliente'})).status, 409);
  assert.equal((await http.post(S.logistica, `${L}/envios/${e.shipmentId}/salida-paqueteria`, {expected_revision: s.revision, tracking_number: 'OTRA'})).status, 409);
  // Entrega externa: exige evidencia (configuración) y luego entrega.
  const sinEv = await http.post(S.logistica, `${L}/envios/${e.shipmentId}/entrega-externa`, {expected_revision: s.revision, recibe: 'Recepción de la clínica (prueba)'});
  assert.equal(sinEv.status, 409);
  assert.equal(sinEv.body.code, 'EVIDENCIA_REQUERIDA');
  await evidencia(e.shipmentId);
  const ent = ok(await http.post(S.logistica, `${L}/envios/${e.shipmentId}/entrega-externa`, {expected_revision: s.revision, recibe: 'Recepción de la clínica (prueba)'}));
  assert.deepEqual(ent.delivered_units, [e.unitCode]);
  assert.deepEqual(ent.orders_delivered, [e.folio]);
  s = await envio(e.shipmentId);
  assert.equal(s.status, 'entregada');
  assert.equal(s.received_by, 'Recepción de la clínica (prueba)');
  assert.ok(s.delivered_at);
  assert.equal(s.packages[0].status, 'entregado');
  const unit = (await owner.query('SELECT status FROM production_units WHERE laboratory_id=$1 AND id=$2', [config.labId, e.unitId])).rows[0];
  assert.equal(unit.status, 'entregada');
  const ev = (await owner.query(`SELECT type,custodian_kind FROM logistics_custody_events WHERE laboratory_id=$1 AND package_id=$2 ORDER BY seq`, [config.labId, e.packageId])).rows;
  assert.deepEqual(ev.slice(-2).map(x => [x.type, x.custodian_kind]), [['cargado', 'ninguno'], ['entregado', 'cliente']]);
  const dispatches = Number((await owner.query('SELECT count(*) FROM logistics_dispatches WHERE laboratory_id=$1 AND shipment_id=$2', [config.labId, e.shipmentId])).rows[0].count);
  assert.equal(dispatches, 0);
});

test('recoge_cliente: sale y se entrega directo desde abierta; limpia paquetería y guía al cambiar de método', async () => {
  const e = await envioEmpacado();
  ok(await metodo(e.shipmentId, {delivery_method: 'paqueteria', carrier_code: CARRIER, tracking_number: 'PREVIA-1'}));
  let s = await envio(e.shipmentId);
  assert.equal(s.tracking_number, 'PREVIA-1');
  ok(await metodo(e.shipmentId, {delivery_method: 'recoge_cliente'}));
  s = await envio(e.shipmentId);
  assert.equal(s.delivery_method, 'recoge_cliente');
  assert.equal(s.carrier_code, null);
  assert.equal(s.tracking_number, null);
  // La salida por paquetería no aplica a quien recoge.
  assert.equal((await http.post(S.logistica, `${L}/envios/${e.shipmentId}/salida-paqueteria`, {expected_revision: s.revision, tracking_number: 'X'})).status, 409);
  await evidencia(e.shipmentId);
  const ent = ok(await http.post(S.logistica, `${L}/envios/${e.shipmentId}/entrega-externa`, {expected_revision: s.revision, recibe: 'Dra. Ejemplo (prueba)'}));
  assert.deepEqual(ent.orders_delivered, [e.folio]);
  s = await envio(e.shipmentId);
  assert.equal(s.status, 'entregada');
  assert.equal(s.received_by, 'Dra. Ejemplo (prueba)');
  assert.equal(s.packages[0].status, 'entregado');
  assert.equal((await owner.query('SELECT status FROM production_units WHERE laboratory_id=$1 AND id=$2', [config.labId, e.unitId])).rows[0].status, 'entregada');
});

test('regresión: un envío por ruta no admite entrega externa y su método no cambia con ruta asignada; la base impide abierta → entregada', async () => {
  const e = await envioEmpacado();
  let s = await envio(e.shipmentId);
  const ext = await http.post(S.logistica, `${L}/envios/${e.shipmentId}/entrega-externa`, {expected_revision: s.revision, recibe: 'Nadie (prueba)'});
  assert.equal(ext.status, 409);
  assert.equal(ext.body.code, 'ENVIO_NO_EXTERNO');
  const today = await hoy();
  const courier = (await owner.query("SELECT id FROM staff_members WHERE laboratory_id=$1 AND employee_code='MEN-02'", [config.labId])).rows[0].id;
  const ru = ok(await http.post(S.logistica, `${L}/rutas`, {route_date: today, courier_staff_id: courier, zone_code: 'sur'}), 201);
  ok(await http.post(S.logistica, `${L}/envios/${e.shipmentId}/ruta`, {expected_revision: s.revision, route_id: ru.route_id}));
  const cm = await metodo(e.shipmentId, {delivery_method: 'recoge_cliente'});
  assert.equal(cm.status, 409);
  assert.equal(cm.body.code, 'ENVIO_CON_RUTA');
  // Guard de base: ningún UPDATE directo lleva un envío «ruta» de abierta a entregada.
  s = await envio(e.shipmentId);
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    await assert.rejects(() => c.query("UPDATE logistics_shipments SET status='entregada',delivered_at=clock_timestamp() WHERE laboratory_id=$1 AND id=$2", [config.labId, e.shipmentId]));
    await c.query('ROLLBACK');
  } finally {c.release();}
  // El camino por ruta sigue igual: publicar, cargar.
  const rutas = ok(await http.get(S.logistica, `${L}/rutas`)).rutas;
  ok(await http.post(S.logistica, `${L}/rutas/${ru.route_id}/publicacion`, {expected_revision: rutas.find(x => x.id === ru.route_id).revision}));
  ok(await http.post(S.logistica, `${L}/envios/${e.shipmentId}/carga`, {expected_revision: (await envio(e.shipmentId)).revision}));
  assert.equal((await envio(e.shipmentId)).status, 'en_ruta');
});

test('manifiesto: JSON y CSV por fecha y por clínica con guía; excluye otras fechas y clínicas; formato inválido 400', async () => {
  const a = await envioEmpacado('CLN-003');
  ok(await metodo(a.shipmentId, {delivery_method: 'paqueteria', carrier_code: CARRIER}));
  const guia = `MAN-${randomUUID().slice(0, 8)}`;
  ok(await http.post(S.logistica, `${L}/envios/${a.shipmentId}/salida-paqueteria`, {expected_revision: (await envio(a.shipmentId)).revision, tracking_number: guia}));
  const b = await envioEmpacado('CLN-001');
  ok(await metodo(b.shipmentId, {delivery_method: 'paqueteria', carrier_code: CARRIER}));
  const guiaB = `MAN-${randomUUID().slice(0, 8)}`;
  ok(await http.post(S.logistica, `${L}/envios/${b.shipmentId}/salida-paqueteria`, {expected_revision: (await envio(b.shipmentId)).revision, tracking_number: guiaB}));
  const today = await hoy();
  const dia = ok(await http.get(S.logistica, `${L}/manifiesto?fecha=${today}`));
  assert.equal(dia.fecha, today);
  const ia = dia.items.find(i => i.shipment_id === a.shipmentId);
  assert.ok(ia && dia.items.find(i => i.shipment_id === b.shipmentId));
  assert.equal(ia.guia, guia);
  assert.equal(ia.metodo, 'paqueteria');
  assert.equal(ia.paqueteria, 'Paquetería de ejemplo · SINTÉTICA');
  assert.deepEqual(ia.ordenes, [a.folio]);
  assert.deepEqual(ia.unidades, [a.unitCode]);
  assert.equal(ia.bultos, 1);
  assert.equal(ia.tracking_url, `https://paqueteria.ejemplo.invalid/rastreo?guia=${guia}`);
  assert.ok(dia.clinicas.length >= 2);
  // Por clínica.
  const soloA = ok(await http.get(S.logistica, `${L}/manifiesto?fecha=${today}&cliente=${a.customerId}`));
  assert.ok(soloA.items.every(i => i.customer_id === a.customerId));
  assert.ok(soloA.items.some(i => i.shipment_id === a.shipmentId) && !soloA.items.some(i => i.shipment_id === b.shipmentId));
  // Otra fecha: vacío.
  const otra = ok(await http.get(S.logistica, `${L}/manifiesto?fecha=2001-01-01`));
  assert.equal(otra.total, 0);
  // CSV.
  const csv = await http.get(S.logistica, `${L}/manifiesto?fecha=${today}&cliente=${a.customerId}&formato=csv`);
  assert.equal(csv.status, 200);
  const raw = typeof csv.body === 'string' ? csv.body : csv.raw ?? String(csv.body);
  assert.ok(raw.includes('Clínica') && raw.includes('Guía'), raw.slice(0, 200));
  assert.ok(raw.includes(guia));
  assert.ok(!raw.includes(guiaB));
  assert.equal((await http.get(S.logistica, `${L}/manifiesto?formato=xml`)).status, 400);
  assert.equal((await http.get(S.logistica, `${L}/manifiesto?fecha=ayer`)).status, 400);
});
