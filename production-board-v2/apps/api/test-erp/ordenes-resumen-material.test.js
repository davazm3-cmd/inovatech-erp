import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, capturarOrden, config} from './helpers.js';

// HR-1 (hoja de ruta, 2026-10-22) · «Lo que deja la clínica» en el detalle de la orden (Órdenes → Resumen). Son piezas logísticas, no
// clínicas: el detalle clínico sigue en `pending_read_policy`, pero `material_dejado` lo leen quienes pueden leer la orden (ordenes.leer).
let app, http;
const S = {};
const L = '/api/v1/logistica';
const T = '/api/v1/tablero/ordenes';

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['coordinador', 'tecnico', 'calidad', 'recepcion', 'logistica']) S[u] = await sesion(u);
  // Usuario sintético sin ningún permiso: no puede leer la orden.
  const sinAcceso = randomUUID();
  await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)', [config.labId, sinAcceso, 'Sin acceso SINTÉTICO']);
  S.sinAcceso = await sesion(sinAcceso);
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

const detalle = (who, id) => http.get(who, `${T}/${id}`);

test('con el detalle clínico oculto, Recepción y Logística reciben las piezas que dejó la clínica', async () => {
  const {orderId} = await capturarOrden(http, S.recepcion);
  await dejar(orderId, ['Modelo SINTÉTICO A', 'Mordida SINTÉTICA B']);
  for (const who of [S.recepcion, S.logistica, S.coordinador]) {
    const d = ok(await detalle(who, orderId));
    assert.deepEqual(d.clinical_details, {status: 'pending_read_policy'});
    assert.deepEqual(d.material_dejado.map(p => [p.item_no, p.label, p.other_text, p.outcome, p.corregido]),
      [[1, 'Otro', 'Modelo SINTÉTICO A', null, false], [2, 'Otro', 'Mordida SINTÉTICA B', null, false]]);
    assert.ok(!JSON.stringify(d.material_dejado).includes('kind'), 'sin campos internos');
  }
});

test('orden sin piezas: lista vacía; usuario sin acceso a la orden: 403; sin sesión: 401', async () => {
  const {orderId} = await capturarOrden(http, S.recepcion);
  assert.deepEqual(ok(await detalle(S.recepcion, orderId)).material_dejado, []);
  await dejar(orderId, ['Modelo SINTÉTICO A']);
  assert.equal((await detalle(S.sinAcceso, orderId)).status, 403);
  assert.equal((await app.inject({method: 'GET', url: `${T}/${orderId}`})).statusCode, 401);
});

test('Logística registra y corrige el destino: el Resumen dice regresa / va_en_trabajo y corregido', async () => {
  const e = await envioEmpacado();
  await dejar(e.orderId, ['Modelo SINTÉTICO A', 'Mordida SINTÉTICA B']);
  let rev = (await envio(e.shipmentId)).revision;
  ok(await http.post(S.logistica, `${L}/envios/${e.shipmentId}/material-regreso`, {expected_revision: rev,
    items: [{order_id: e.orderId, item_no: 1, outcome: 'regresa'}]}));
  let d = ok(await detalle(S.recepcion, e.orderId));
  assert.deepEqual(d.material_dejado.map(p => [p.item_no, p.outcome, p.corregido]), [[1, 'regresa', false], [2, null, false]]);
  rev = (await envio(e.shipmentId)).revision;
  ok(await http.post(S.logistica, `${L}/envios/${e.shipmentId}/material-regreso/correccion`, {expected_revision: rev,
    items: [{order_id: e.orderId, item_no: 1, outcome: 'va_en_trabajo', reason: 'Se confundió (SINTÉTICO)'}]}));
  d = ok(await detalle(S.logistica, e.orderId));
  assert.deepEqual(d.material_dejado.map(p => [p.item_no, p.outcome, p.corregido]), [[1, 'va_en_trabajo', true], [2, null, false]]);
});
