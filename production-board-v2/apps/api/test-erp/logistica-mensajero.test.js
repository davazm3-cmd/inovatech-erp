import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, capturarOrden, config, USERS} from './helpers.js';

// LOG-03 (David, 2026-11-30 DV-1130-06 y 2026-12-01 P-3): el rol «Mensajero» tiene cuenta propia y, con solo `logistica.mensajero`,
// ve únicamente su ruta (la del personal ligado a su cuenta), confirma la entrega o marca «no entregado» con evidencia, registra
// el efectivo que cobra (queda en custodia hasta que Caja lo recibe) y no entra a ningún otro módulo ni a la ruta de otro mensajero.
let app, http;
const S = {};
const L = '/api/v1/logistica';
// PNG mínimo válido (firma correcta) para la evidencia de entrega.
const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000' + '1f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'coordinador', 'tecnico', 'calidad', 'finanzas', 'recepcion', 'logistica', 'mensajero']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await owner.end();});

const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const hoy = async () => (await owner.query('SELECT (now() AT TIME ZONE $1)::date::text AS d', [config.laboratoryTimezone])).rows[0].d;

// Orden nueva hasta que su UP queda lista (liberada por Calidad, en Entrega).
async function ordenLista(customerCode = 'CLN-003', variant = 'Rebase de prótesis · EJEMPLO') {
  const {orderId, customerId} = await capturarOrden(http, S.recepcion, {customerCode, variant});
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
    outcome: 'aprobada', materials_justification: 'Prueba de logística (sin materiales)'}));
  assert.equal(r.status, 'lista');
  d = ok(await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`));
  return {orderId, customerId, unitId, folio: d.folio, unitCode: d.units[0].code};
}
async function envio(id, who = S.logistica) {return ok(await http.get(who, `${L}/envios/${id}`));}
async function celdaLibre() {
  const a = ok(await http.get(S.logistica, `${L}/almacen`));
  return a.celdas.find(c => !c.blocked && c.packages.length < c.capacity);
}
// Envío listo para ruta: consolidado, receta completa, sellado, ubicado y con ventana confirmada (hoy 16:00–18:00).
async function envioListo(customerCode = 'CLN-003') {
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
  s = await envio(cr.shipment_id);
  assert.equal(s.etapa, 'rutear');
  return {...o, shipmentId: cr.shipment_id, code: cr.shipment_code, packageId: pkg.id, cellId: cell.id};
}
async function rutaPublicada(shipmentIds, {capacity, empleado = 'MEN-02'} = {}) {
  const today = await hoy();
  const courier = (await owner.query("SELECT id FROM staff_members WHERE laboratory_id=$1 AND employee_code=$2", [config.labId, empleado])).rows[0].id;
  const ru = ok(await http.post(S.logistica, `${L}/rutas`, {route_date: today, courier_staff_id: courier, zone_code: 'sur', ...(capacity ? {capacity_bultos: capacity} : {})}), 201);
  for (const id of shipmentIds) {
    const s = await envio(id);
    ok(await http.post(S.logistica, `${L}/envios/${id}/ruta`, {expected_revision: s.revision, route_id: ru.route_id}));
  }
  const rutas = ok(await http.get(S.logistica, `${L}/rutas`)).rutas;
  const route = rutas.find(x => x.id === ru.route_id);
  ok(await http.post(S.logistica, `${L}/rutas/${ru.route_id}/publicacion`, {expected_revision: route.revision}));
  return {routeId: ru.route_id, code: ru.route_code, courier};
}
async function subirEvidencia(shipmentId, who = S.logistica) {
  const params = new URLSearchParams({entidad: 'envio', id: shipmentId, nombre: 'firma-recibe.png', visibilidad: 'interna', categoria: 'evidencia_entrega'});
  const r = await http.raw(who, {method: 'POST', url: `/api/v1/archivos?${params}`, payload: PNG,
    headers: {'content-type': 'application/octet-stream', 'idempotency-key': randomUUID()}});
  return r;
}


async function cargar(shipmentId) {
  const s = await envio(shipmentId);
  return ok(await http.post(S.logistica, `${L}/envios/${shipmentId}/carga`, {expected_revision: s.revision}));
}

test('el rol «Mensajero» es de fábrica, con solo logistica.mensajero, y su cuenta está ligada al personal MEN-02', async () => {
  const rol = (await owner.query("SELECT array_agg(rp.permission ORDER BY rp.permission) AS p FROM roles r JOIN role_permissions rp ON (rp.laboratory_id,rp.role_id)=(r.laboratory_id,r.id) WHERE r.laboratory_id=$1 AND r.label='Mensajero'", [config.labId])).rows[0];
  assert.deepEqual(rol.p, ['logistica.mensajero']);
  const ses = ok(await http.get(S.mensajero, '/api/v1/session'));
  assert.deepEqual([...ses.lab_capabilities].sort(), ['logistica.mensajero']);
  const staff = (await owner.query("SELECT user_id FROM staff_members WHERE laboratory_id=$1 AND employee_code='MEN-02'", [config.labId])).rows[0];
  assert.equal(staff.user_id, USERS.mensajero);
});

test('el mensajero ve solo su ruta; la de otro mensajero es 404 y no aparece en su lista', async () => {
  const propio = await envioListo('CLN-003');
  const ajeno = await envioListo('CLN-003');
  const rutaPropia = await rutaPublicada([propio.shipmentId], {empleado: 'MEN-02'});
  const rutaAjena = await rutaPublicada([ajeno.shipmentId], {empleado: 'MEN-01'});
  const men01 = (await owner.query("SELECT id FROM staff_members WHERE laboratory_id=$1 AND employee_code='MEN-01'", [config.labId])).rows[0].id;
  const v = ok(await http.get(S.mensajero, `${L}/mensajero`));
  assert.equal(v.solo_propio, true);
  assert.deepEqual(v.couriers.map(x => x.id), [rutaPropia.courier]);
  assert.equal(v.courier.id, rutaPropia.courier);
  assert.ok(v.rutas.some(r => r.id === rutaPropia.routeId));
  assert.ok(!v.rutas.some(r => r.id === rutaAjena.routeId));
  assert.deepEqual(v.recolecciones, []);
  assert.ok(v.rutas.find(r => r.id === rutaPropia.routeId).paradas.some(p => p.shipment_id === propio.shipmentId));
  // Pedir la ruta de otro mensajero: 404, igual que un mensajero inexistente.
  assert.equal((await http.get(S.mensajero, `${L}/mensajero?staff_id=${men01}`)).status, 404);
  assert.equal((await http.get(S.mensajero, `${L}/mensajero?staff_id=${randomUUID()}`)).status, 404);
  // Quien opera Logística sigue viendo a todos.
  const todos = ok(await http.get(S.logistica, `${L}/mensajero?staff_id=${men01}`));
  assert.equal(todos.solo_propio, false);
  assert.ok(todos.rutas.some(r => r.id === rutaAjena.routeId));
  // El envío de otro mensajero (entrega, devolución y evidencia) también es 404, sin cambiar nada.
  await cargar(ajeno.shipmentId);
  const sAjeno = await envio(ajeno.shipmentId);
  assert.equal((await http.post(S.mensajero, `${L}/envios/${ajeno.shipmentId}/entrega`, {expected_revision: sAjeno.revision, received_by: 'Intruso'})).status, 404);
  assert.equal((await http.post(S.mensajero, `${L}/envios/${ajeno.shipmentId}/devolucion`, {expected_revision: sAjeno.revision, motivo: 'no es mío'})).status, 404);
  assert.equal((await subirEvidencia(ajeno.shipmentId, S.mensajero)).status, 404);
  assert.equal((await envio(ajeno.shipmentId)).status, 'en_ruta');
  assert.equal((await http.post(S.mensajero, `${L}/envios/${randomUUID()}/entrega`, {expected_revision: '1', received_by: 'X'})).status, 404);
});

test('el mensajero entrega con evidencia y registra el cobro, que queda en custodia hasta que Caja lo recibe', async () => {
  // Pagos ya existentes (otras suites de la base común dejan los suyos): se compara el conteo, no una ventana de tiempo.
  const pagosAntes = (await owner.query('SELECT count(*)::int AS n FROM payments WHERE laboratory_id=$1', [config.labId])).rows[0].n;
  const e = await envioListo('CLN-003');
  const ru = await rutaPublicada([e.shipmentId], {empleado: 'MEN-02'});
  // Cargar el bulto sigue siendo de Logística: el mensajero no escanea.
  const s0 = await envio(e.shipmentId);
  assert.equal((await http.post(S.mensajero, `${L}/envios/${e.shipmentId}/carga`, {expected_revision: s0.revision})).status, 403);
  await cargar(e.shipmentId);
  const s = await envio(e.shipmentId);
  // Subir la evidencia (foto o firma como imagen) a SU envío.
  const sube = await subirEvidencia(e.shipmentId, S.mensajero);
  assert.equal(sube.status, 201, sube.body);
  const parada = ok(await http.get(S.mensajero, `${L}/mensajero`)).rutas.find(r => r.id === ru.routeId).paradas.find(p => p.shipment_id === e.shipmentId);
  assert.equal(parada.evidencias, 1);
  // La evidencia no la lee ni la retira: no tiene logistica.leer ni configurar.
  assert.equal((await http.get(S.mensajero, `/api/v1/archivos?entidad=envio&id=${e.shipmentId}`)).status, 403);
  // Entrega con cobro: el servidor lo acepta sin logistica.caja porque la ruta es suya.
  const r = ok(await http.post(S.mensajero, `${L}/envios/${e.shipmentId}/entrega`, {expected_revision: parada.revision, received_by: 'Recepción de la clínica (prueba)',
    cobro: {amount: '350.00', receipt_reference: 'REC-L03'}}));
  assert.equal(r.shipment_status, 'entregada');
  assert.match(r.cash_folio, /\S/);
  const cash = (await owner.query('SELECT status,amount::text,recorded_by,courier_staff_id,shipment_id FROM logistics_cash_custody WHERE laboratory_id=$1 AND folio=$2', [config.labId, r.cash_folio])).rows[0];
  assert.equal(cash.status, 'en_custodia', 'pendiente hasta que Caja lo recibe');
  assert.equal(cash.amount, '350.00');
  assert.equal(cash.recorded_by, USERS.mensajero);
  assert.equal(cash.courier_staff_id, ru.courier);
  assert.equal(cash.shipment_id, e.shipmentId);
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM payments WHERE laboratory_id=$1', [config.labId])).rows[0].n, pagosAntes, 'el cobro no es un pago');
  // El flujo de Caja que ya existe: la custodia la entrega Logística y la recibe Finanzas; el mensajero no toca la caja.
  assert.equal((await http.get(S.mensajero, `${L}/caja`)).status, 403);
  assert.ok(!JSON.stringify(ok(await http.get(S.mensajero, `${L}/mensajero`))).includes('saldo'), 'el mensajero no ve el saldo esperado de la orden');
  const custodia = (await owner.query('SELECT id,revision::text FROM logistics_cash_custody WHERE laboratory_id=$1 AND folio=$2', [config.labId, r.cash_folio])).rows[0];
  assert.equal((await http.post(S.mensajero, `${L}/caja/${custodia.id}/entrega`, {expected_revision: custodia.revision})).status, 403);
  ok(await http.post(S.logistica, `${L}/caja/${custodia.id}/entrega`, {expected_revision: custodia.revision}));
  const entregado = (await owner.query('SELECT revision::text FROM logistics_cash_custody WHERE laboratory_id=$1 AND id=$2', [config.labId, custodia.id])).rows[0];
  const rec = ok(await http.post(S.finanzas, `${L}/caja/${custodia.id}/recepcion`, {expected_revision: entregado.revision, counted_amount: '350.00'}));
  assert.equal(rec.status, 'recibido');
  void s;
});

test('el mensajero marca «no entregado» (devolución con motivo) en su ruta y Calidad recibe el pendiente', async () => {
  const e = await envioListo('CLN-003');
  await rutaPublicada([e.shipmentId], {empleado: 'MEN-02'});
  await cargar(e.shipmentId);
  let s = await envio(e.shipmentId);
  assert.equal((await http.post(S.mensajero, `${L}/envios/${e.shipmentId}/devolucion`, {expected_revision: s.revision})).status, 400, 'el motivo es obligatorio');
  // DV-1201-08 (David, 2026-12-01): sin la foto de la parada no se marca «no entregado».
  const sinFoto = await http.post(S.mensajero, `${L}/envios/${e.shipmentId}/devolucion`, {expected_revision: s.revision, motivo: 'Clínica cerrada (prueba)'});
  assert.deepEqual([sinFoto.status, sinFoto.body.code], [409, 'EVIDENCIA_REQUERIDA']);
  ok(await subirEvidencia(e.shipmentId, S.mensajero), 201);
  s = await envio(e.shipmentId);
  const r = ok(await http.post(S.mensajero, `${L}/envios/${e.shipmentId}/devolucion`, {expected_revision: s.revision, motivo: 'Clínica cerrada (prueba)'}));
  assert.equal(r.dispatch_status, 'devuelto');
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM logistics_return_reviews WHERE laboratory_id=$1 AND shipment_id=$2 AND status=\'pendiente\'', [config.labId, e.shipmentId])).rows[0].n, 1);
  const en = (await owner.query('SELECT status,return_attempts,resguardo_reason FROM logistics_shipments WHERE laboratory_id=$1 AND id=$2', [config.labId, e.shipmentId])).rows[0];
  assert.deepEqual(en, {status: 'resguardo', return_attempts: 1, resguardo_reason: 'Clínica cerrada (prueba)'}, 'DV-1201-07: la devolución del mensajero deja el envío en resguardo');
});

test('el mensajero recibe 403 en cualquier otro módulo y en lo demás de Logística', async () => {
  const anon = await app.inject({url: `${L}/mensajero`});
  assert.equal(anon.statusCode, 401);
  for (const url of ['/centro', '/flujo', '/envios', '/almacen', '/rutas', '/acuses', '/recolecciones', '/custodia', '/alertas', '/caja', '/resumen', '/opciones']) {
    assert.equal((await http.get(S.mensajero, `${L}${url}`)).status, 403, url);
  }
  for (const url of ['/api/v1/calidad/checklists', '/api/v1/produccion/escaneo/estado', '/api/v1/finanzas/contadores',
    '/api/v1/configuracion/auditoria', '/api/v1/dentistas/resumen', '/api/v1/equipos/alertas']) {
    assert.equal((await http.get(S.mensajero, url)).status, 403, url);
  }
  // Lecturas que antes pedían «algún permiso» o logistica.leer: lista de usuarios, detalle de envío, bultos (custodia), manifiesto y caja.
  assert.equal((await http.get(S.mensajero, '/api/v1/usuarios-activos')).status, 403, '/usuarios-activos');
  for (const url of [`/envios/${randomUUID()}`, `/custodia/bultos/${randomUUID()}/eventos`, '/manifiesto', `/caja/${randomUUID()}/pagos-candidatos`, `/recolecciones/${randomUUID()}/ordenes-candidatas`]) {
    assert.equal((await http.get(S.mensajero, `${L}${url}`)).status, 403, url);
  }
  const customer = (await owner.query("SELECT customer_id FROM customer_profiles WHERE laboratory_id=$1 AND code='CLN-001'", [config.labId])).rows[0].customer_id;
  assert.equal((await http.post(S.mensajero, `${L}/caja`, {customer_id: customer, courier_staff_id: randomUUID(), amount: '10.00'})).status, 403);
  assert.equal((await http.post(S.mensajero, `${L}/envios`, {unit_ids: [randomUUID()]})).status, 403);
  assert.equal((await http.post(S.mensajero, `${L}/rutas`, {route_date: await hoy(), courier_staff_id: randomUUID()})).status, 403);
  assert.equal((await http.post(S.mensajero, `${L}/incidencias`, {stage: 'entrega', shipment_id: randomUUID(), expected_revision: '1', type_code: 'x', description: 'x'})).status, 403);
  // Subir archivos: solo evidencia de su propio envío; cualquier otra entidad es 403.
  const e = await envioListo('CLN-003');
  const params = new URLSearchParams({entidad: 'recoleccion', id: e.shipmentId, nombre: 'f.png', visibilidad: 'interna'});
  const r = await http.raw(S.mensajero, {method: 'POST', url: `/api/v1/archivos?${params}`, payload: PNG, headers: {'content-type': 'application/octet-stream', 'idempotency-key': randomUUID()}});
  assert.equal(r.status, 403);
});

// ── Cuentas de prueba con permisos a la medida (sin tocar las de fábrica) ──────────────────────────────────────────
async function cuentaConPermisos(etiqueta, permisos, {mensajeria = false, activo = true} = {}) {
  const userId = randomUUID(), roleId = randomUUID();
  await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)', [config.labId, userId, `${etiqueta} (prueba)`]);
  await owner.query('INSERT INTO roles(laboratory_id,id,label) VALUES($1,$2,$3)', [config.labId, roleId, `${etiqueta} ${userId.slice(0, 8)} (prueba)`]);
  for (const p of permisos) {
    await owner.query("INSERT INTO role_permissions(id,laboratory_id,role_id,permission,scope,dentist_id) VALUES($1,$2,$3,$4,'laboratorio',NULL)", [randomUUID(), config.labId, roleId, p]);
  }
  await owner.query('INSERT INTO user_roles(laboratory_id,user_id,role_id) VALUES($1,$2,$3)', [config.labId, userId, roleId]);
  let staffId = null;
  if (mensajeria) {
    staffId = randomUUID();
    await owner.query(`INSERT INTO staff_members(laboratory_id,id,user_id,employee_code,display_name,operational_roles,active) VALUES($1,$2,$3,$4,$5,ARRAY['mensajero'],$6)`,
      [config.labId, staffId, userId, `T${userId.slice(0, 6)}`, `${etiqueta} (prueba)`, activo]);
  }
  return {sesion: await sesion(userId), userId, staffId};
}
async function archivoDeEvidencia(shipmentId) {
  const r = await subirEvidencia(shipmentId, S.logistica);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.attachment_id;
}

test('mensajero sin personal ligado: lista vacía y 404 al operar; con el personal dado de baja, 404', async () => {
  const sin = await cuentaConPermisos('Mensajero sin personal', ['logistica.mensajero']);
  const v = ok(await http.get(sin.sesion, `${L}/mensajero`));
  assert.equal(v.solo_propio, true);
  assert.equal(v.courier ?? null, null);
  assert.deepEqual(v.rutas, []);
  const e = await envioListo('CLN-003');
  await rutaPublicada([e.shipmentId], {empleado: 'MEN-02'});
  await cargar(e.shipmentId);
  const s = await envio(e.shipmentId);
  assert.equal((await http.post(sin.sesion, `${L}/envios/${e.shipmentId}/entrega`, {expected_revision: s.revision, received_by: 'X'})).status, 404);
  assert.equal((await http.post(sin.sesion, `${L}/envios/${e.shipmentId}/devolucion`, {expected_revision: s.revision, motivo: 'x'})).status, 404);
  assert.equal((await subirEvidencia(e.shipmentId, sin.sesion)).status, 404);

  // Personal ligado que luego se da de baja: su ruta ya no es suya (404), aunque la ruta siga publicada.
  const baja = await cuentaConPermisos('Mensajero de baja', ['logistica.mensajero'], {mensajeria: true});
  const e2 = await envioListo('CLN-003');
  const ru = await rutaPublicada([e2.shipmentId], {empleado: `T${baja.userId.slice(0, 6)}`});
  assert.equal(ru.courier, baja.staffId);
  await cargar(e2.shipmentId);
  const s2 = await envio(e2.shipmentId);
  assert.equal((await subirEvidencia(e2.shipmentId, baja.sesion)).status, 201, 'activo: sí es su ruta');
  await owner.query('UPDATE staff_members SET active=false,revision=revision+1 WHERE laboratory_id=$1 AND id=$2', [config.labId, baja.staffId]);
  assert.equal((await http.post(baja.sesion, `${L}/envios/${e2.shipmentId}/entrega`, {expected_revision: s2.revision, received_by: 'X'})).status, 404);
  assert.equal((await http.post(baja.sesion, `${L}/envios/${e2.shipmentId}/devolucion`, {expected_revision: s2.revision, motivo: 'x'})).status, 404);
  assert.equal((await subirEvidencia(e2.shipmentId, baja.sesion)).status, 404);
});

test('el cobro exige caja, o ser mensajero de un envío propio; operar solo no basta', async () => {
  const e = await envioListo('CLN-003');
  await rutaPublicada([e.shipmentId], {empleado: 'MEN-02'});
  await cargar(e.shipmentId);
  const s = await envio(e.shipmentId);
  const cuerpo = {expected_revision: s.revision, received_by: 'Recepción (prueba)', cobro: {amount: '120.00'}};
  // Operar + mensajero, sin caja y sin ser el mensajero de esta ruta: 403.
  const mixto = await cuentaConPermisos('Operar y mensajero', ['logistica.operar', 'logistica.mensajero'], {mensajeria: true});
  assert.equal((await http.post(mixto.sesion, `${L}/envios/${e.shipmentId}/entrega`, cuerpo)).status, 403);
  // Operar, sin caja ni mensajero: 403.
  const operador = await cuentaConPermisos('Solo operar', ['logistica.operar']);
  assert.equal((await http.post(operador.sesion, `${L}/envios/${e.shipmentId}/entrega`, cuerpo)).status, 403);
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM logistics_cash_custody WHERE laboratory_id=$1 AND shipment_id=$2', [config.labId, e.shipmentId])).rows[0].n, 0);
});

test('evidencia: envío entregado o inexistente se rechaza; el mensajero no la retira ni descarga; «no entregado» la exige', async () => {
  const e = await envioListo('CLN-003');
  await rutaPublicada([e.shipmentId], {empleado: 'MEN-02'});
  await cargar(e.shipmentId);
  const id = await archivoDeEvidencia(e.shipmentId);
  // Retiro y descarga del contenido: no son del mensajero.
  assert.equal((await http.post(S.mensajero, `/api/v1/archivos/${id}/retiro`, {reason: 'No me corresponde'})).status, 403);
  assert.equal((await http.get(S.mensajero, `/api/v1/archivos/${id}/contenido`)).status, 403);
  assert.equal((await http.post(S.mensajero, `/api/v1/archivos/${id}/descarga`, {})).status, 403);
  // Evidencia en un envío inexistente: 404.
  assert.equal((await subirEvidencia(randomUUID(), S.mensajero)).status, 404);
  // «No entregado» con evidencia (obligatoria, DV-1201-08): la constancia la cuenta.
  const s = await envio(e.shipmentId);
  const dev = ok(await http.post(S.mensajero, `${L}/envios/${e.shipmentId}/devolucion`, {expected_revision: s.revision, motivo: 'Clínica cerrada (prueba)'}));
  assert.equal(dev.dispatch_status, 'devuelto');
  const evento = (await owner.query("SELECT detail FROM logistics_custody_events WHERE laboratory_id=$1 AND package_id=$2 AND type='devuelto'", [config.labId, e.packageId])).rows[0];
  assert.match(evento.detail, /1 evidencia\(s\) adjunta\(s\)/);
  // El envío devuelto quedó sin ruta: ya no es del mensajero y el servidor no le revela su existencia (404, no 409).
  const tarde = await subirEvidencia(e.shipmentId, S.mensajero);
  assert.deepEqual([tarde.status, tarde.body?.code], [404, 'NO_ENCONTRADO']);

  // Envío ya entregado: la evidencia se rechaza (409), no se agrega al expediente.
  const e2 = await envioListo('CLN-003');
  await rutaPublicada([e2.shipmentId], {empleado: 'MEN-02'});
  await cargar(e2.shipmentId);
  assert.equal((await subirEvidencia(e2.shipmentId, S.mensajero)).status, 201);
  const s2 = await envio(e2.shipmentId);
  ok(await http.post(S.mensajero, `${L}/envios/${e2.shipmentId}/entrega`, {expected_revision: s2.revision, received_by: 'Recepción (prueba)'}));
  assert.equal((await envio(e2.shipmentId)).status, 'entregada');
  assert.equal((await subirEvidencia(e2.shipmentId, S.mensajero)).status, 409);
  // Ruta aún no cargada (envío «abierta»): tampoco.
  const e3 = await envioListo('CLN-003');
  await rutaPublicada([e3.shipmentId], {empleado: 'MEN-02'});
  assert.equal((await subirEvidencia(e3.shipmentId, S.mensajero)).status, 409);
});

// Seguridad (revisor-seguridad, PR #290): la propiedad y el estado del envío se comprueban ANTES de leer el cuerpo de la subida.
// Un cuerpo de 71 MiB supera el tope de 70 MiB: si el servidor lo leyera, respondería 413; recibe 404 o 409 sin procesarlo.
test('subida del mensajero: el envío ajeno o fuera de ruta se rechaza antes de leer el cuerpo y no crea nada', async () => {
  const grande = Buffer.alloc(71 * 1048576, 1);
  const subir = (id, payload) => http.raw(S.mensajero, {method: 'POST', url: `/api/v1/archivos?${new URLSearchParams({entidad: 'envio', id, nombre: 'f.png', visibilidad: 'interna', categoria: 'evidencia_entrega'})}`,
    payload, headers: {'content-type': 'application/octet-stream', 'idempotency-key': randomUUID()}});
  const cuenta = async id => (await owner.query("SELECT count(*)::int AS n FROM attachments WHERE laboratory_id=$1 AND entity='envio' AND entity_id=$2", [config.labId, id])).rows[0].n;
  const ajeno = await envioListo('CLN-003');
  await rutaPublicada([ajeno.shipmentId], {empleado: 'MEN-01'});
  await cargar(ajeno.shipmentId);
  const r1 = await subir(ajeno.shipmentId, grande);
  assert.deepEqual([r1.status, r1.body?.code], [404, 'NO_ENCONTRADO']);
  assert.equal(await cuenta(ajeno.shipmentId), 0);
  // Propio, pero sin cargar (no está en ruta): 409 antes de leer el cuerpo.
  const propio = await envioListo('CLN-003');
  await rutaPublicada([propio.shipmentId], {empleado: 'MEN-02'});
  const r2 = await subir(propio.shipmentId, grande);
  assert.deepEqual([r2.status, r2.body?.code], [409, 'ENVIO_NO_EN_RUTA']);
  assert.equal(await cuenta(propio.shipmentId), 0);
  // Control: el mismo cuerpo grande sobre un envío propio en ruta sí llega a leerse (413 por el tope), así que el 404 anterior no es por tamaño.
  await cargar(propio.shipmentId);
  assert.equal((await subir(propio.shipmentId, grande)).status, 413);
  assert.equal(await cuenta(propio.shipmentId), 0);
});

// Seguridad (revisor-seguridad, PR #290): la foto es de la parada (el envío) a la que se subió; no sirve para marcar otra parada.
test('la foto de evidencia subida a la parada A no sirve para marcar «no entregado» ni entregar la parada B', async () => {
  const a = await envioListo('CLN-003'), b = await envioListo('CLN-003');
  await rutaPublicada([a.shipmentId, b.shipmentId], {empleado: 'MEN-02'});
  await cargar(a.shipmentId);
  await cargar(b.shipmentId);
  assert.equal((await subirEvidencia(a.shipmentId, S.mensajero)).status, 201);
  const sb = await envio(b.shipmentId);
  const dev = await http.post(S.mensajero, `${L}/envios/${b.shipmentId}/devolucion`, {expected_revision: sb.revision, motivo: 'Clínica cerrada (prueba)'});
  assert.deepEqual([dev.status, dev.body?.code], [409, 'EVIDENCIA_REQUERIDA']);
  const ent = await http.post(S.mensajero, `${L}/envios/${b.shipmentId}/entrega`, {expected_revision: sb.revision, received_by: 'Recepción (prueba)'});
  assert.deepEqual([ent.status, ent.body?.code], [409, 'EVIDENCIA_REQUERIDA']);
  assert.equal((await envio(b.shipmentId)).status, 'en_ruta');
  // Con su propia foto, la parada B sí se marca; la de A no se tocó.
  assert.equal((await subirEvidencia(b.shipmentId, S.mensajero)).status, 201);
  ok(await http.post(S.mensajero, `${L}/envios/${b.shipmentId}/devolucion`, {expected_revision: sb.revision, motivo: 'Clínica cerrada (prueba)'}));
  assert.equal((await envio(a.shipmentId)).status, 'en_ruta');
});

// David, 2026-12-02: «una foto no sirve para dos marcas». Dentro del mismo envío, cada marca (entrega parcial, entrega, «no entregado»)
// consume una foto propia, subida después de la marca anterior.
test('una foto no sirve para dos marcas del mismo envío: la segunda marca pide una foto nueva (409 EVIDENCIA_REQUERIDA)', async () => {
  const o = await ordenLista('CLN-003'), o2 = await ordenLista('CLN-003');
  const cr = ok(await http.post(S.logistica, `${L}/envios`, {unit_ids: [o.unitId, o2.unitId], window_date: await hoy(), window_start: '16:00', window_end: '18:00'}), 201);
  let s = await envio(cr.shipment_id);
  const nb = ok(await http.post(S.logistica, `${L}/envios/${s.id}/bultos`, {expected_revision: s.revision, unit_ids: [o2.unitId], description: 'Segundo bulto (prueba)'}), 201);
  s = await envio(s.id);
  assert.equal(s.packages.length, 2);
  for (let pkg of s.packages) {
    for (const item of pkg.checklist.filter(i => i.required)) {
      ok(await http.post(S.logistica, `${L}/bultos/${pkg.id}/receta`, {expected_revision: pkg.revision, item_id: item.id, hecho: true}));
      pkg = (await envio(s.id)).packages.find(p => p.id === pkg.id);
    }
    ok(await http.post(S.logistica, `${L}/bultos/${pkg.id}/sello`, {expected_revision: pkg.revision, seal_number: `T-${randomUUID().slice(0, 6)}`}));
    pkg = (await envio(s.id)).packages.find(p => p.id === pkg.id);
    ok(await http.post(S.logistica, `${L}/bultos/${pkg.id}/ubicacion`, {expected_revision: pkg.revision, cell_id: (await celdaLibre()).id}));
  }
  await rutaPublicada([s.id], {empleado: 'MEN-02'});
  await cargar(s.id);
  const parada = async () => (ok(await http.get(S.mensajero, `${L}/mensajero`)).rutas.flatMap(r => r.paradas).find(p => p.shipment_id === s.id));
  const falla = (r) => assert.deepEqual([r.status, r.body?.code], [409, 'EVIDENCIA_REQUERIDA']);
  // Foto F: sirve para la entrega parcial del primer bulto.
  assert.equal((await subirEvidencia(s.id, S.mensajero)).status, 201);
  assert.equal((await parada()).evidencias_sin_usar, 1);
  s = await envio(s.id);
  const primero = s.packages.find(p => p.id !== nb.package_id).id;
  ok(await http.post(S.mensajero, `${L}/envios/${s.id}/entrega`, {expected_revision: s.revision, received_by: 'Recepción (prueba)', package_ids: [primero]}));
  // Con F ya usada, ni la entrega del resto ni «no entregado» pasan, aunque F siga en el expediente.
  s = await envio(s.id);
  const pa = await parada();
  assert.deepEqual([pa.evidencias, pa.evidencias_sin_usar], [1, 0]);
  falla(await http.post(S.mensajero, `${L}/envios/${s.id}/devolucion`, {expected_revision: s.revision, motivo: 'Clínica cerrada (prueba)'}));
  falla(await http.post(S.mensajero, `${L}/envios/${s.id}/entrega`, {expected_revision: s.revision, received_by: 'Recepción (prueba)'}));
  assert.equal((await envio(s.id)).status, 'en_ruta');
  // La lectura de acuses (Recepción) cuenta también las fotos sin usar: tras la parcial, 0.
  const acuse = async () => ok(await http.get(S.logistica, `${L}/acuses`)).items.find(x => x.shipment_id === s.id);
  assert.equal((await acuse()).evidencias_sin_usar, 0);
  // La devolución por acuse (Recepción, Logística) es el mismo comando: sin foto nueva, 409.
  falla(await http.post(S.logistica, `${L}/envios/${s.id}/devolucion`, {expected_revision: s.revision, motivo: 'Devolución por acuse (prueba)'}));
  // Con una foto nueva, la segunda marca pasa.
  assert.equal((await subirEvidencia(s.id, S.mensajero)).status, 201);
  assert.equal((await acuse()).evidencias_sin_usar, 1);
  s = await envio(s.id);
  ok(await http.post(S.mensajero, `${L}/envios/${s.id}/devolucion`, {expected_revision: s.revision, motivo: 'Clínica cerrada (prueba)'}));
  s = await envio(s.id);
  assert.equal(s.status, 'resguardo');
  // Recarga: Calidad libera lo devuelto, el envío sale de nuevo y la regla empieza de cero (las fotos anteriores no valen).
  const pendientes = ok(await http.get(S.calidad, '/api/v1/calidad/devoluciones?estado=activo')).items.filter(x => x.shipment_code === s.code);
  assert.ok(pendientes.length > 0);
  for (const x of pendientes) ok(await http.post(S.calidad, `/api/v1/calidad/devoluciones/${x.id}/revision`, {expected_revision: x.revision, outcome: 'liberar', resolution: 'Liberado (prueba)'}));
  s = await envio(s.id);
  const pkg = s.packages.find(x => x.status === 'sellado');
  ok(await http.post(S.logistica, `${L}/bultos/${pkg.id}/ubicacion`, {expected_revision: pkg.revision, cell_id: (await celdaLibre()).id}));
  await rutaPublicada([s.id], {empleado: 'MEN-02'});
  await cargar(s.id);
  assert.equal((await parada()).evidencias_sin_usar, 0, 'las fotos de la salida anterior no sirven en la nueva');
  s = await envio(s.id);
  falla(await http.post(S.mensajero, `${L}/envios/${s.id}/devolucion`, {expected_revision: s.revision, motivo: 'Clínica cerrada otra vez (prueba)'}));
  assert.equal((await subirEvidencia(s.id, S.mensajero)).status, 201);
  ok(await http.post(S.mensajero, `${L}/envios/${s.id}/devolucion`, {expected_revision: s.revision, motivo: 'Clínica cerrada otra vez (prueba)'}));
  assert.equal((await envio(s.id)).status, 'resguardo');
});
