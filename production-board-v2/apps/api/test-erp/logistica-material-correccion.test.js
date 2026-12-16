import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, capturarOrden, config} from './helpers.js';

// HR-1b (decisión de David, 2026-10-22) · Corregir el resultado del material que deja el dentista (migración 208): cualquiera con
// logistica.operar, solo con el envío abierto, motivo obligatorio y cada corrección guardada (quién, cuándo, anterior y nuevo).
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
const registrar = async (e, items, who = S.logistica, rev) => http.post(who, `${L}/envios/${e.shipmentId}/material-regreso`,
  {expected_revision: rev ?? (await envio(e.shipmentId)).revision, items: items.map(([order_id, item_no, outcome]) => ({order_id, item_no, outcome}))});

const corregir = async (e, items, who = S.logistica, rev) => http.post(who, `${L}/envios/${e.shipmentId}/material-regreso/correccion`,
  {expected_revision: rev ?? (await envio(e.shipmentId)).revision, items: items.map(([order_id, item_no, outcome, reason]) => ({order_id, item_no, outcome, reason}))});
const piezas = async (e) => (await envio(e.shipmentId)).material[0].material_regreso;

test('corrección con motivo: cambia el resultado vigente, la lectura dice corregido y la segunda vuelve al original (correction_no 2)', async () => {
  const e = await envioEmpacado();
  await dejar(e.orderId, ['Modelo SINTÉTICO A']);
  ok(await registrar(e, [[e.orderId, 1, 'regresa']]));
  let p = (await piezas(e))[0];
  assert.equal(p.corregido, false);
  const r = ok(await corregir(e, [[e.orderId, 1, 'va_en_trabajo', '  Se confundió con otro frasco (SINTÉTICO)  ']]));
  assert.equal(r.corrected, 1);
  p = (await piezas(e))[0];
  assert.deepEqual([p.outcome, p.corregido], ['va_en_trabajo', true]);
  ok(await corregir(e, [[e.orderId, 1, 'regresa', 'Vuelve al valor original']]));
  p = (await piezas(e))[0];
  assert.deepEqual([p.outcome, p.corregido], ['regresa', true]);
  const filas = (await owner.query(`SELECT correction_no,previous_outcome,new_outcome,reason,corrected_by,corrected_at FROM logistics_sent_item_outcome_corrections
    WHERE laboratory_id=$1 AND order_id=$2 ORDER BY correction_no`, [config.labId, e.orderId])).rows;
  assert.deepEqual(filas.map(f => [f.correction_no, f.previous_outcome, f.new_outcome]), [[1, 'regresa', 'va_en_trabajo'], [2, 'va_en_trabajo', 'regresa']]);
  assert.equal(filas[0].reason, 'Se confundió con otro frasco (SINTÉTICO)');
  assert.ok(filas.every(f => f.corrected_by && f.corrected_at));
  // El registro original no se toca.
  assert.equal((await owner.query('SELECT outcome FROM logistics_sent_item_outcomes WHERE laboratory_id=$1 AND order_id=$2', [config.labId, e.orderId])).rows[0].outcome, 'regresa');
});

test('sin motivo (vacío, espacios o de más de 500): 422; mismo valor: 409; pieza sin registrar: 409', async () => {
  const e = await envioEmpacado();
  await dejar(e.orderId, ['Modelo SINTÉTICO A', 'Mordida SINTÉTICA B']);
  ok(await registrar(e, [[e.orderId, 1, 'regresa']]));
  for (const motivo of ['', '   ', 'x'.repeat(501)]) {
    const r = await corregir(e, [[e.orderId, 1, 'va_en_trabajo', motivo]]);
    assert.equal(r.status, 422, JSON.stringify(r.body));
  }
  let r = await corregir(e, [[e.orderId, 1, 'regresa', 'Sin cambio']]);
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.equal(r.body.code, 'RESULTADO_SIN_CAMBIO');
  r = await corregir(e, [[e.orderId, 2, 'regresa', 'Aún no registrada']]);
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.equal(r.body.code, 'MATERIAL_SIN_REGISTRO');
  assert.equal((await piezas(e))[0].corregido, false);
});

test('envío ya cargado: 409; pieza registrada en otro envío: 409', async () => {
  const e = await envioEmpacado();
  const otro = await envioEmpacado();
  await dejar(e.orderId, ['Modelo SINTÉTICO A']);
  ok(await registrar(e, [[e.orderId, 1, 'regresa']]));
  const r = await corregir(otro, [[e.orderId, 1, 'va_en_trabajo', 'Otro envío']]);
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.equal(r.body.code, 'MATERIAL_DE_OTRO_ENVIO');
  await enRuta(e);
  ok(await cargar(e));
  const c = await corregir(e, [[e.orderId, 1, 'va_en_trabajo', 'Ya salió']]);
  assert.equal(c.status, 409, JSON.stringify(c.body));
  assert.equal(c.body.code, 'ENVIO_NO_ABIERTO');
  assert.equal((await piezas(e))[0].corregido, false);
});

test('sin logistica.operar: 403; sin sesión: 401', async () => {
  const e = await envioEmpacado();
  await dejar(e.orderId, ['Modelo SINTÉTICO A']);
  ok(await registrar(e, [[e.orderId, 1, 'regresa']]));
  for (const who of [S.tecnico, S.recepcion, S.lectura]) {
    assert.equal((await corregir(e, [[e.orderId, 1, 'va_en_trabajo', 'Sin permiso']], who)).status, 403);
  }
  assert.equal((await app.inject({method: 'POST', url: `${L}/envios/${e.shipmentId}/material-regreso/correccion`, payload: {}})).statusCode, 401);
});

test('el candado sigue: corregir no deja la pieza pendiente y el envío carga', async () => {
  const e = await envioEmpacado();
  await dejar(e.orderId, ['Modelo SINTÉTICO A']);
  await enRuta(e);
  ok(await registrar(e, [[e.orderId, 1, 'regresa']]));
  ok(await corregir(e, [[e.orderId, 1, 'va_en_trabajo', 'Corrección previa a la carga']]));
  const s = await envio(e.shipmentId);
  assert.equal(s.material_pendiente, false);
  ok(await cargar(e));
});

test('guarda de base: las correcciones son inmutables (UPDATE y DELETE fallan)', async () => {
  const e = await envioEmpacado();
  await dejar(e.orderId, ['Modelo SINTÉTICO A']);
  ok(await registrar(e, [[e.orderId, 1, 'regresa']]));
  ok(await corregir(e, [[e.orderId, 1, 'va_en_trabajo', 'Para probar inmutabilidad']]));
  await assert.rejects(() => owner.query("UPDATE logistics_sent_item_outcome_corrections SET reason='otro' WHERE laboratory_id=$1 AND order_id=$2", [config.labId, e.orderId]), /immutable|inmutable/i);
  await assert.rejects(() => owner.query('DELETE FROM logistics_sent_item_outcome_corrections WHERE laboratory_id=$1 AND order_id=$2', [config.labId, e.orderId]), /immutable|inmutable/i);
});

test('auditoría 2026-12-15: cambiar una fecha de la orden con el envío ya cargado conserva lo registrado del material y no impide entregar', async () => {
  const e = await envioEmpacado();
  await dejar(e.orderId, ['Modelo SINTÉTICO F', 'Mordida SINTÉTICA F']);
  const registrarF = items => envio(e.shipmentId).then(s => http.post(S.logistica, `${L}/envios/${e.shipmentId}/material-regreso`, {expected_revision: s.revision, items}));
  ok(await registrarF([{order_id: e.orderId, item_no: 1, outcome: 'regresa'}, {order_id: e.orderId, item_no: 2, outcome: 'va_en_trabajo'}]));
  // Revisión nueva de la orden con las mismas piezas, como la deja un cambio de fecha del tablero.
  const nuevaRevision = async () => {
    const c = await owner.connect();
    try {
      await c.query('BEGIN');
      const h = (await c.query('SELECT header_revision::text AS r FROM orders WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [config.labId, e.orderId])).rows[0].r;
      const cols = 'patient_reference,requesting_dentist_id,origin_channel,origin_reference,received_at,requested_due_date,requested_due_time,instructions,dentition,customer_branch_id';
      await c.query(`INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,${cols}) SELECT laboratory_id,order_id,header_revision+1,${cols} FROM order_header_versions
        WHERE laboratory_id=$1 AND order_id=$2 AND header_revision=$3`, [config.labId, e.orderId, h]);
      const {copiarElementosCaptura} = await import('../src/dominio/captura-elementos.js');
      await copiarElementosCaptura(c, config, {orderId: e.orderId, fromHeader: h, toHeader: String(BigInt(h) + 1n)});
      await c.query('UPDATE orders SET revision=revision+1,header_revision=header_revision+1 WHERE laboratory_id=$1 AND id=$2', [config.labId, e.orderId]);
      await c.query('COMMIT');
    } catch (x) {await c.query('ROLLBACK'); throw x;} finally {c.release();}
  };
  await nuevaRevision();
  let s = await envio(e.shipmentId);
  assert.deepEqual([s.material_pendiente, s.material[0].material_regreso.map(p => p.outcome)], [false, ['regresa', 'va_en_trabajo']]);
  // Se corrige sobre el registro original y la corrección también se conserva.
  ok(await http.post(S.logistica, `${L}/envios/${e.shipmentId}/material-regreso/correccion`, {expected_revision: s.revision, items: [{order_id: e.orderId, item_no: 1, outcome: 'va_en_trabajo', reason: 'Va adentro (prueba)'}]}));
  await enRuta(e);
  ok(await cargar(e));
  await nuevaRevision();
  s = await envio(e.shipmentId);
  assert.deepEqual([s.material_pendiente, s.material[0].material_regreso.map(p => [p.outcome, p.corregido])], [false, [['va_en_trabajo', true], ['va_en_trabajo', false]]]);
});
