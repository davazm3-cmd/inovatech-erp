import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, config, ALMACEN_PRINCIPAL} from './helpers.js';

// AUD-85 y AUD-92 (decisiones de David del 2026-10-08), sobre PostgreSQL real con los comandos reales:
//  · AUD-85: cuando una edición deja la OC en «precios por capturar», y cuando la OC se aprueba o se cancela, sus «OC-… por aprobar»
//    quedan leídos para todos sus destinatarios (mecanismo de AUD-48/AUD-77). Lo que no los toca: una edición sin cambio relevante,
//    una aprobación o una cancelación rechazadas, y los avisos de otra OC.
//  · AUD-92: con «Aprobar solicitudes de compra» apagada, ni la edición ni completar precios mandan «OC-… por aprobar»; encendida,
//    los dos lo mandan como antes.
// Datos sintéticos; la política de compras queda como estaba.
let app, http;
const S = {};
const lab = config.labId;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
const POR_APROBAR = 'inventario.compra';
let politicaOriginal = null;

// Usuario sintético con un rol propio (solo los permisos indicados), como en avisos-oc-anteriores.test.js.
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

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  S.admin = await sesion('admin');
  S.aprobador = await usuarioCon('Aprobador AUD-85', ['inventario.leer', 'inventario.aprobar_compras']);
  S.comprador = await usuarioCon('Compra y aprueba AUD-85', ['inventario.leer', 'inventario.comprar', 'inventario.aprobar_compras']);
  S.compraCostos = await usuarioCon('Compra con costos AUD-85', ['inventario.leer', 'inventario.comprar', 'inventario.costos', 'inventario.aprobar_compras']);
  S.costos = await usuarioCon('Costos AUD-92', ['inventario.leer', 'inventario.costos']);
  politicaOriginal = (await http.get(S.admin, '/api/v1/configuracion/ajustes/inventario.compras')).body.payload;
});
after(async () => {
  await politica({requiere_aprobacion: politicaOriginal.requiere_aprobacion, aprobador_distinto: politicaOriginal.aprobador_distinto});
  await app.close(); await owner.end();
});

async function politica(cambios) {
  const cur = (await http.get(S.admin, '/api/v1/configuracion/ajustes/inventario.compras')).body;
  const r = await http.post(S.admin, '/api/v1/configuracion/ajustes/inventario.compras', {expected_revision: cur.revision, payload: {...cur.payload, ...cambios},
    reason: 'Prueba automatizada AUD-85/AUD-92 (sintético)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
}

const sku = async () => (await owner.query("SELECT id FROM skus WHERE laboratory_id=$1 AND code='SKU-TORNILLO'", [lab])).rows[0].id;
const proveedores = [];
async function prv(n = 0) {
  while (proveedores.length <= n) {
    const i = proveedores.length;
    const r = await http.post(S.admin, '/api/v1/inventario/proveedores', {code: `PRV85${i}-${sufijo}`, name: `Proveedor AUD-85 ${i} ${sufijo} · EJEMPLO`});
    assert.equal(r.status, 201, JSON.stringify(r.body));
    proveedores.push(r.body.supplier_id);
  }
  return proveedores[n];
}
const OC = id => `/api/v1/inventario/compras/ordenes/${id}`;
async function ocNueva(quien, {conPrecio = true} = {}) {
  const r = await http.post(quien, '/api/v1/inventario/compras/ordenes', {supplier_id: await prv(), warehouse_id: ALMACEN_PRINCIPAL,
    lines: [{sku_id: await sku(), quantity: '4', ...(conPrecio ? {unit_cost: '12.5'} : {})}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body;
}
const revisionOc = async id => (await http.get(S.aprobador, OC(id))).body.revision;
const editar = async (quien, id, cambios) => http.post(quien, OC(id), {expected_revision: await revisionOc(id), ...cambios});
const cantidad = async (quien, id, q) => {
  const r = await editar(quien, id, {lines: [{sku_id: await sku(), quantity: q}]});
  assert.equal(r.status, 200, JSON.stringify(r.body));
};
const aprobar = async (quien, id) => http.post(quien, `${OC(id)}/aprobacion`, {expected_revision: await revisionOc(id), note: 'AUD-85 (prueba)'});
const avisos = async (entityId, kind = POR_APROBAR) => (await owner.query(`SELECT id,title,audience_permission,audience_except_user_id AS fuera_1,
  audience_except_user_id_2 AS fuera_2 FROM notifications WHERE laboratory_id=$1 AND entity_id=$2 AND kind=$3 ORDER BY created_at,id`, [lab, entityId, kind])).rows;
const lecturasDe = async id => (await owner.query('SELECT user_id FROM notification_reads WHERE laboratory_id=$1 AND notification_id=$2 ORDER BY user_id',
  [lab, id])).rows.map(r => r.user_id);
// Destinatarios de hoy de un aviso por permiso (como marcarLeidoParaTodos, AUD-48).
const destinatarios = async aviso => (await owner.query(`SELECT u.id FROM users u WHERE u.laboratory_id=$1 AND u.active AND (
    EXISTS(SELECT 1 FROM user_grants g WHERE g.laboratory_id=u.laboratory_id AND g.user_id=u.id AND g.permission=$2 AND g.scope='laboratorio')
    OR EXISTS(SELECT 1 FROM user_roles ur JOIN role_permissions rp ON (rp.laboratory_id,rp.role_id)=(ur.laboratory_id,ur.role_id)
      WHERE ur.laboratory_id=u.laboratory_id AND ur.user_id=u.id AND rp.permission=$2 AND rp.scope='laboratorio'))
    AND u.id IS DISTINCT FROM $3 AND u.id IS DISTINCT FROM $4 ORDER BY u.id`, [lab, aviso.audience_permission, aviso.fuera_1, aviso.fuera_2])).rows.map(r => r.id);
// Lo que ve una sesión en su panel (lectura real): leído o no, por id de aviso.
async function panel(who, entityId) {
  const r = await http.get(who, '/api/v1/avisos?tipo=inventarios&limit=100');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return Object.fromEntries(r.body.items.filter(n => n.entity_id === entityId && n.kind === POR_APROBAR).map(n => [n.id, n.read]));
}

// ── AUD-85 ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
test('AUD-85: la edición que deja la OC en «precios por capturar» deja leídos para todos sus «por aprobar»; sin cambio relevante no los toca', async () => {
  await politica({requiere_aprobacion: true, aprobador_distinto: false});
  const o = await ocNueva(S.compraCostos), otra = await ocNueva(S.compraCostos);
  const id = o.purchase_order_id;
  const [a1] = await avisos(id), [b1] = await avisos(otra.purchase_order_id);
  // Negativo: solo notas (sin cambio relevante) no marca nada.
  let r = await editar(S.comprador, id, {notes: `Nota AUD-85 ${sufijo} (prueba)`});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(await lecturasDe(a1.id), []);
  assert.deepEqual(await panel(S.aprobador, id), {[a1.id]: false});
  // Positivo: cambiar el proveedor deja pendientes los precios (R16/R25): sale «precios por capturar», no «por aprobar», y el
  // anterior queda leído para todos sus destinatarios.
  r = await editar(S.comprador, id, {supplier_id: await prv(1)});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await avisos(id, 'inventario.compra_precios')).length, 1, 'aviso de precios por capturar');
  assert.equal((await avisos(id)).length, 1, 'sin «por aprobar» nuevo');
  const todos = await destinatarios(a1);
  assert.ok([S.aprobador, S.comprador, S.compraCostos, S.admin].every(s => todos.includes(s.user)));
  assert.deepEqual(await lecturasDe(a1.id), todos);
  for (const who of ['aprobador', 'comprador', 'admin']) assert.deepEqual(await panel(S[who], id), {[a1.id]: true}, who);
  // El de otra OC no cambia, y aprobar esta con precios pendientes sigue rechazado.
  assert.deepEqual(await lecturasDe(b1.id), []);
  assert.deepEqual((await aprobar(S.aprobador, id)).body.code, 'PRECIOS_INCOMPLETOS');
});

test('AUD-85: al aprobar la OC, sus «por aprobar» quedan leídos para todos; una aprobación rechazada no los toca', async () => {
  await politica({requiere_aprobacion: true, aprobador_distinto: true});
  const o = await ocNueva(S.compraCostos), otra = await ocNueva(S.compraCostos);
  const id = o.purchase_order_id;
  await cantidad(S.comprador, id, '6');
  const [a1, a2] = await avisos(id), [b1] = await avisos(otra.purchase_order_id);
  assert.deepEqual(await lecturasDe(a1.id), await destinatarios(a1), 'AUD-77: el primero ya quedó leído');
  assert.deepEqual(await lecturasDe(a2.id), []);
  // Negativo: quien hizo el último cambio no puede aprobarla (APROBADOR_DISTINTO) y el vigente sigue sin leer.
  let r = await aprobar(S.comprador, id);
  assert.deepEqual([r.status, r.body.code], [409, 'APROBADOR_DISTINTO']);
  assert.deepEqual(await lecturasDe(a2.id), []);
  assert.deepEqual(await panel(S.aprobador, id), {[a1.id]: true, [a2.id]: false});
  // Positivo: otra persona la aprueba y el vigente queda leído para todos sus destinatarios (sin quien la creó ni quien la editó).
  r = await aprobar(S.aprobador, id);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const todos = await destinatarios(a2);
  assert.ok(todos.includes(S.admin.user) && !todos.includes(S.comprador.user) && !todos.includes(S.compraCostos.user));
  assert.deepEqual(await lecturasDe(a2.id), todos);
  for (const who of ['aprobador', 'admin']) assert.deepEqual(await panel(S[who], id), {[a1.id]: true, [a2.id]: true}, who);
  assert.equal((await avisos(id)).length, 2, 'aprobar no emite otro «por aprobar»');
  assert.deepEqual(await lecturasDe(b1.id), [], 'el de otra OC no cambia');
});

test('AUD-85: al cancelar la OC, sus «por aprobar» quedan leídos para todos; una cancelación rechazada no los toca', async () => {
  await politica({requiere_aprobacion: true, aprobador_distinto: false});
  const o = await ocNueva(S.compraCostos), otra = await ocNueva(S.compraCostos);
  const id = o.purchase_order_id;
  const [a1] = await avisos(id), [b1] = await avisos(otra.purchase_order_id);
  // Negativo: con una revisión vieja la cancelación se rechaza y el aviso sigue sin leer.
  let r = await http.post(S.comprador, `${OC(id)}/cancelacion`, {expected_revision: String(Number(await revisionOc(id)) + 5), reason: 'AUD-85 (prueba)'});
  assert.deepEqual([r.status, r.body.code], [409, 'REVISION_CAMBIO']);
  assert.deepEqual(await lecturasDe(a1.id), []);
  // Positivo: cancelada, queda leído para todos.
  r = await http.post(S.comprador, `${OC(id)}/cancelacion`, {expected_revision: await revisionOc(id), reason: 'AUD-85 (prueba)'});
  assert.deepEqual([r.status, r.body.status], [200, 'cancelada'], JSON.stringify(r.body));
  assert.deepEqual(await lecturasDe(a1.id), await destinatarios(a1));
  for (const who of ['aprobador', 'comprador', 'admin']) assert.deepEqual(await panel(S[who], id), {[a1.id]: true}, who);
  assert.deepEqual(await lecturasDe(b1.id), [], 'el de otra OC no cambia');
  // La marca sigue siendo de cada persona (AUD-48).
  const m = await http.post(S.aprobador, '/api/v1/avisos/lectura', {ids: [a1.id], leido: false});
  assert.deepEqual([m.status, m.body.changed], [200, '1']);
  assert.deepEqual(await panel(S.admin, id), {[a1.id]: true});
});

// ── AUD-92 ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
test('AUD-92: con «Aprobar solicitudes de compra» apagada, ni crear, ni editar, ni completar precios mandan «OC-… por aprobar»; la OC se envía sin aprobar', async () => {
  await politica({requiere_aprobacion: false, aprobador_distinto: false});
  // Edición con cambio relevante y precios completos.
  const o = await ocNueva(S.compraCostos);
  const id = o.purchase_order_id;
  assert.deepEqual(await avisos(id), [], 'al crearla (ya era así)');
  await cantidad(S.comprador, id, '7');
  assert.deepEqual(await avisos(id), [], 'al editarla');
  // Completar precios de una OC creada sin precio: avisa «precios por capturar» (R14) y, completos, no «por aprobar».
  const p = await ocNueva(S.comprador, {conPrecio: false});
  assert.equal((await avisos(p.purchase_order_id, 'inventario.compra_precios')).length, 1);
  let r = await http.post(S.costos, `${OC(p.purchase_order_id)}/precios`, {expected_revision: p.revision, lines: [{line: 1, unit_cost: '10'}]});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(await avisos(p.purchase_order_id), [], 'al completar precios');
  for (const who of ['aprobador', 'admin']) {
    assert.deepEqual(await panel(S[who], id), {}, who);
    assert.deepEqual(await panel(S[who], p.purchase_order_id), {}, who);
  }
  // Sin aprobación obligatoria se envía sin aprobar (como antes).
  r = await http.post(S.comprador, `${OC(id)}/envio`, {expected_revision: await revisionOc(id)});
  assert.deepEqual([r.status, r.body.approval_status], [200, 'no_requerida'], JSON.stringify(r.body));
});

test('AUD-92: con la política encendida, editar y completar precios mandan «OC-… por aprobar» como antes', async () => {
  await politica({requiere_aprobacion: true, aprobador_distinto: false});
  const o = await ocNueva(S.compraCostos);
  const id = o.purchase_order_id;
  await cantidad(S.comprador, id, '7');
  assert.deepEqual((await avisos(id)).map(a => a.title), [`${o.folio} por aprobar`, `${o.folio} por aprobar`]);
  const p = await ocNueva(S.comprador, {conPrecio: false});
  assert.deepEqual(await avisos(p.purchase_order_id), [], 'con precios pendientes no avisa «por aprobar» (R14)');
  const r = await http.post(S.costos, `${OC(p.purchase_order_id)}/precios`, {expected_revision: p.revision, lines: [{line: 1, unit_cost: '10'}]});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const [a] = await avisos(p.purchase_order_id);
  assert.equal(a.title, `${p.folio} con precios: por aprobar`);
  assert.deepEqual(await panel(S.aprobador, p.purchase_order_id), {[a.id]: false});
});

test('AUD-92: si la política se apaga con un «por aprobar» pendiente, la edición siguiente no manda otro y el anterior queda leído (AUD-77/AUD-85)', async () => {
  await politica({requiere_aprobacion: true, aprobador_distinto: false});
  const o = await ocNueva(S.compraCostos);
  const id = o.purchase_order_id;
  const [a1] = await avisos(id);
  assert.deepEqual(await lecturasDe(a1.id), []);
  await politica({requiere_aprobacion: false});
  await cantidad(S.comprador, id, '9');
  assert.equal((await avisos(id)).length, 1, 'sin aviso nuevo');
  assert.deepEqual(await lecturasDe(a1.id), await destinatarios(a1));
  assert.deepEqual(await panel(S.aprobador, id), {[a1.id]: true});
});
