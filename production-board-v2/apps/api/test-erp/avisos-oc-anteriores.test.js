import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, config, ALMACEN_PRINCIPAL} from './helpers.js';

// AUD-77 (decisión de David del 2026-10-08), sobre PostgreSQL real con los comandos reales: cada aviso «OC-… por aprobar» nuevo
// marca leídos los anteriores de la misma orden de compra, para todos sus destinatarios, con el mecanismo de AUD-48
// (marcarLeidoParaTodos): nadie ve sin leer un aviso viejo de algo que ya no puede aprobar. Lo comprueba con:
//  · dos ediciones seguidas: el primer aviso queda leído para todos (quien hoy aprueba compras, menos a quien dejaba fuera) y el
//    nuevo nace sin leer; la captura de precios hace lo mismo;
//  · «aprobador distinto»: quien recibió el anterior y hizo el último cambio ya no puede aprobarla, y no le queda ese aviso sin leer;
//  · lo que no cambia: una edición sin cambio relevante (sin aviso nuevo), los avisos de otra OC, los «precios por capturar» y las
//    solicitudes; la marca es de cada persona (puede volver a «no leído») y repetir el comando no emite ni marca otra vez;
//  · AUD-85 (2026-10-08) cambió una expectativa de aquí: la edición que deja la OC en «precios por capturar» ya no deja intacto el
//    «por aprobar» anterior, lo deja leído para todos (sus demás casos, en avisos-oc-por-aprobar.test.js);
//  · como en AUD-48, con «Compra por aprobar» apagada en Configuración › Avisos el aviso nuevo no sale y el anterior igual queda leído.
// Datos sintéticos; la política de compras y la regla de aviso quedan como estaban.
let app, http;
const S = {};
const lab = config.labId;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
const POR_APROBAR = 'inventario.compra';
let politicaOriginal = null;

// Usuario sintético con un rol propio (solo los permisos indicados), como en avisos-compras.test.js.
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
  // Quien solo aprueba; quien compra y aprueba (edita la OC); quien compra con costos y aprueba (crea la OC con precio) y quien
  // captura precios y aprueba. Todos recibirían el aviso «por aprobar» si la política no los dejara fuera.
  S.aprobador = await usuarioCon('Aprobador AUD-77', ['inventario.leer', 'inventario.aprobar_compras']);
  S.comprador = await usuarioCon('Compra y aprueba AUD-77', ['inventario.leer', 'inventario.comprar', 'inventario.aprobar_compras']);
  S.compraCostos = await usuarioCon('Compra con costos AUD-77', ['inventario.leer', 'inventario.comprar', 'inventario.costos', 'inventario.aprobar_compras']);
  S.costosAprueba = await usuarioCon('Costos y aprueba AUD-77', ['inventario.leer', 'inventario.costos', 'inventario.aprobar_compras']);
  politicaOriginal = (await http.get(S.admin, '/api/v1/configuracion/ajustes/inventario.compras')).body.payload;
});
after(async () => {
  await politica({requiere_aprobacion: politicaOriginal.requiere_aprobacion, aprobador_distinto: politicaOriginal.aprobador_distinto});
  await app.close(); await owner.end();
});

async function politica(cambios) {
  const cur = (await http.get(S.admin, '/api/v1/configuracion/ajustes/inventario.compras')).body;
  const r = await http.post(S.admin, '/api/v1/configuracion/ajustes/inventario.compras', {expected_revision: cur.revision, payload: {...cur.payload, ...cambios},
    reason: 'Prueba automatizada AUD-77 (sintético)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
}
const regla = async kind => (await http.get(S.admin, '/api/v1/configuracion/avisos/reglas')).body.items.find(x => x.kind === kind);
async function guardarRegla(kind, cambio) {
  const cur = await regla(kind);
  const r = await http.post(S.admin, `/api/v1/configuracion/avisos/reglas/${kind}`, {expected_revision: cur.revision, panel: cur.panel, email: cur.email,
    audience_permission: cur.audience_permission, ...cambio});
  assert.equal(r.status, 200, JSON.stringify(r.body));
}

const sku = async () => (await owner.query("SELECT id FROM skus WHERE laboratory_id=$1 AND code='SKU-TORNILLO'", [lab])).rows[0].id;
let proveedor = null;
async function prv() {
  if (!proveedor) {
    const r = await http.post(S.admin, '/api/v1/inventario/proveedores', {code: `PRV77-${sufijo}`, name: `Proveedor AUD-77 ${sufijo} · EJEMPLO`});
    assert.equal(r.status, 201, JSON.stringify(r.body));
    proveedor = r.body.supplier_id;
  }
  return proveedor;
}
const OC = id => `/api/v1/inventario/compras/ordenes/${id}`;
// OC manual de un artículo: con precio (exige el permiso de costos) avisa «por aprobar»; sin precio, «precios por capturar» (R14).
async function ocNueva(quien, {conPrecio = true} = {}) {
  const r = await http.post(quien, '/api/v1/inventario/compras/ordenes', {supplier_id: await prv(), warehouse_id: ALMACEN_PRINCIPAL,
    lines: [{sku_id: await sku(), quantity: '4', ...(conPrecio ? {unit_cost: '12.5'} : {})}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body;
}
const revisionOc = async id => (await http.get(S.aprobador, OC(id))).body.revision;
// Edición con cambio relevante (la cantidad de su única línea; el precio se conserva). Devuelve el acuse y el cuerpo enviado.
async function editar(quien, id, cantidad) {
  const cuerpo = {expected_revision: await revisionOc(id), lines: [{sku_id: await sku(), quantity: cantidad}]};
  const r = await http.post(quien, OC(id), cuerpo);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return {...r, cuerpo};
}
// Avisos de un tipo sobre una entidad, en orden de emisión.
const avisos = async (entityId, kind = POR_APROBAR) => (await owner.query(`SELECT id,title,audience_permission,audience_except_user_id AS fuera_1,
  audience_except_user_id_2 AS fuera_2 FROM notifications WHERE laboratory_id=$1 AND entity_id=$2 AND kind=$3 ORDER BY created_at,id`, [lab, entityId, kind])).rows;
// Marcas de lectura de un aviso (de quién).
const lecturasDe = async id => (await owner.query('SELECT user_id FROM notification_reads WHERE laboratory_id=$1 AND notification_id=$2 ORDER BY user_id',
  [lab, id])).rows.map(r => r.user_id);
// Destinatarios de hoy de un aviso por permiso: usuarios activos con ese permiso con alcance laboratorio (directo o por rol), menos
// las personas que deja fuera (como marcarLeidoParaTodos, AUD-48).
const destinatarios = async aviso => (await owner.query(`SELECT u.id FROM users u WHERE u.laboratory_id=$1 AND u.active AND (
    EXISTS(SELECT 1 FROM user_grants g WHERE g.laboratory_id=u.laboratory_id AND g.user_id=u.id AND g.permission=$2 AND g.scope='laboratorio')
    OR EXISTS(SELECT 1 FROM user_roles ur JOIN role_permissions rp ON (rp.laboratory_id,rp.role_id)=(ur.laboratory_id,ur.role_id)
      WHERE ur.laboratory_id=u.laboratory_id AND ur.user_id=u.id AND rp.permission=$2 AND rp.scope='laboratorio'))
    AND u.id IS DISTINCT FROM $3 AND u.id IS DISTINCT FROM $4 ORDER BY u.id`, [lab, aviso.audience_permission, aviso.fuera_1, aviso.fuera_2])).rows.map(r => r.id);
// Lo que ve una sesión en su panel (lectura real): leído o no, por id de aviso; y su contador de no leídos.
async function panel(who, entityId) {
  const r = await http.get(who, '/api/v1/avisos?tipo=inventarios&limit=100');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return Object.fromEntries(r.body.items.filter(n => n.entity_id === entityId).map(n => [n.id, n.read]));
}
const sinLeer = async who => Number((await http.get(who, '/api/v1/avisos?limit=1')).body.counts.no_leidos);

test('AUD-77: dos ediciones seguidas: cada «OC-… por aprobar» nuevo deja leído el anterior para todos sus destinatarios y nace sin leer', async () => {
  await politica({requiere_aprobacion: true, aprobador_distinto: false});
  const o = await ocNueva(S.compraCostos);
  const id = o.purchase_order_id;
  let [a1] = await avisos(id);
  assert.equal(a1.title, `${o.folio} por aprobar`);
  // El primer aviso nace sin leer: marcar los anteriores ocurre antes de registrar el nuevo.
  assert.deepEqual(await lecturasDe(a1.id), []);
  for (const who of ['aprobador', 'comprador', 'admin']) assert.deepEqual(await panel(S[who], id), {[a1.id]: false}, who);
  const antes = {aprobador: await sinLeer(S.aprobador), admin: await sinLeer(S.admin)};

  // 1.ª edición: sale el segundo aviso; el primero queda leído para todos sus destinatarios (quien hoy aprueba compras; la política
  // apagada no deja fuera a nadie) y el segundo, sin marcas.
  await editar(S.comprador, id, '6');
  let [, a2, ...otros] = await avisos(id);
  assert.deepEqual(otros, [], 'un aviso nuevo por edición');
  assert.equal(a2.title, `${o.folio} por aprobar`);
  [a1] = await avisos(id);
  const todos1 = await destinatarios(a1);
  assert.ok(todos1.length >= 5 && [S.aprobador, S.comprador, S.compraCostos, S.costosAprueba, S.admin].every(s => todos1.includes(s.user)), 'destinatarios del primer aviso');
  assert.deepEqual(await lecturasDe(a1.id), todos1, 'el primer aviso, leído para todos sus destinatarios');
  assert.deepEqual(await lecturasDe(a2.id), [], 'el nuevo, sin leer');
  for (const who of ['aprobador', 'comprador', 'compraCostos', 'admin']) assert.deepEqual(await panel(S[who], id), {[a1.id]: true, [a2.id]: false}, who);
  // Contadores: uno leído y uno nuevo, el mismo número sin leer.
  assert.deepEqual([await sinLeer(S.aprobador), await sinLeer(S.admin)], [antes.aprobador, antes.admin]);

  // 2.ª edición: el segundo queda leído para todos; el primero sigue leído; el tercero nace sin leer.
  await editar(S.compraCostos, id, '8');
  const [, , a3] = await avisos(id);
  assert.deepEqual(await lecturasDe(a2.id), todos1);
  assert.deepEqual(await lecturasDe(a1.id), todos1);
  assert.deepEqual(await lecturasDe(a3.id), []);
  assert.deepEqual(await panel(S.aprobador, id), {[a1.id]: true, [a2.id]: true, [a3.id]: false});
  assert.deepEqual(await sinLeer(S.aprobador), antes.aprobador, 'solo el último cuenta como no leído');
  // Sigue pudiéndose aprobar: el aviso vigente es el último.
  const r = await http.post(S.aprobador, `${OC(id)}/aprobacion`, {expected_revision: await revisionOc(id), note: 'AUD-77 (prueba)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
});

test('AUD-77: con «aprobador distinto», quien recibió el aviso y luego hizo el último cambio ya no puede aprobar la OC y no le queda ese aviso sin leer', async () => {
  await politica({requiere_aprobacion: true, aprobador_distinto: true});
  const o = await ocNueva(S.compraCostos);
  const id = o.purchase_order_id;
  const [a1] = await avisos(id);
  // AUD-62: fuera quien la creó. Quien compra y aprueba lo ve sin leer: hoy podría aprobarla.
  assert.deepEqual([a1.fuera_1, a1.fuera_2], [S.compraCostos.user, null]);
  assert.deepEqual(await panel(S.comprador, id), {[a1.id]: false});
  const antes = await sinLeer(S.comprador);
  // Quien compra y aprueba edita: ya no puede aprobarla (último cambio relevante) y el aviso nuevo lo deja fuera.
  await editar(S.comprador, id, '5');
  const [, a2] = await avisos(id);
  assert.deepEqual([a2.fuera_1, a2.fuera_2], [S.compraCostos.user, S.comprador.user]);
  // El anterior queda leído para todos sus destinatarios, también para él: no ve sin leer algo que ya no puede aprobar.
  const todos1 = await destinatarios(a1);
  assert.ok(todos1.includes(S.comprador.user) && !todos1.includes(S.compraCostos.user));
  assert.deepEqual(await lecturasDe(a1.id), todos1);
  assert.deepEqual(await panel(S.comprador, id), {[a1.id]: true}, 'del aviso nuevo queda fuera; el viejo, leído');
  assert.equal(await sinLeer(S.comprador), antes - 1);
  let r = await http.post(S.comprador, `${OC(id)}/aprobacion`, {expected_revision: await revisionOc(id), note: 'AUD-77 (prueba)'});
  assert.deepEqual([r.status, r.body.code], [409, 'APROBADOR_DISTINTO']);
  // Quien la creó nunca vio ninguno de los dos; otra persona que aprueba ve el viejo leído y el nuevo sin leer, y la aprueba.
  assert.deepEqual(await panel(S.compraCostos, id), {});
  assert.deepEqual(await panel(S.aprobador, id), {[a1.id]: true, [a2.id]: false});
  r = await http.post(S.aprobador, `${OC(id)}/aprobacion`, {expected_revision: await revisionOc(id), note: 'AUD-77 (prueba)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
});

test('AUD-77: la captura de precios que emite «con precios: por aprobar» también deja leídos los anteriores de esa OC; los «precios por capturar» no cambian', async () => {
  await politica({requiere_aprobacion: true, aprobador_distinto: false});
  // Con precio: «por aprobar». Al cambiar el proveedor (R16/R25) los precios quedan pendientes: «precios por capturar», sin aviso
  // «por aprobar» nuevo. AUD-85: el anterior ya no puede aprobarse y queda leído para todos (antes de AUD-85 seguía sin leer).
  const o = await ocNueva(S.compraCostos);
  const id = o.purchase_order_id;
  const [a1] = await avisos(id);
  const otro = await http.post(S.admin, '/api/v1/inventario/proveedores', {code: `PRV77B-${sufijo}`, name: `Proveedor AUD-77 B ${sufijo} · EJEMPLO`});
  assert.equal(otro.status, 201, JSON.stringify(otro.body));
  let r = await http.post(S.comprador, OC(id), {expected_revision: await revisionOc(id), supplier_id: otro.body.supplier_id});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const [p1] = await avisos(id, 'inventario.compra_precios');
  assert.ok(p1, 'aviso de precios por capturar');
  assert.equal((await avisos(id)).length, 1, 'sin «por aprobar» nuevo');
  assert.deepEqual(await lecturasDe(a1.id), await destinatarios(a1), 'AUD-85: con precios por capturar, el anterior queda leído para todos');
  // Quien tiene el permiso de costos captura el precio: sale «con precios: por aprobar» y el anterior queda leído para todos.
  r = await http.post(S.costosAprueba, `${OC(id)}/precios`, {expected_revision: await revisionOc(id), lines: [{line: 1, unit_cost: '11'}]});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const [, a2] = await avisos(id);
  assert.equal(a2.title, `${o.folio} con precios: por aprobar`);
  assert.deepEqual(await lecturasDe(a1.id), await destinatarios(a1));
  assert.deepEqual(await lecturasDe(a2.id), []);
  // El de precios por capturar es otro tipo de aviso: sigue sin leer.
  assert.deepEqual(await lecturasDe(p1.id), []);
  assert.deepEqual(await panel(S.costosAprueba, id), {[a1.id]: true, [p1.id]: false, [a2.id]: false});
});

test('AUD-77: lo demás queda como estaba: una edición sin cambio relevante no marca nada, los avisos de otra OC y de las solicitudes no se tocan, la marca es de cada persona y repetir el comando no vuelve a avisar', async () => {
  await politica({requiere_aprobacion: true, aprobador_distinto: false});
  const a = await ocNueva(S.compraCostos), b = await ocNueva(S.compraCostos);
  const [b1] = await avisos(b.purchase_order_id);
  // Una solicitud por aprobar (mismo tipo de aviso, otra entidad).
  let r = await http.post(S.comprador, '/api/v1/inventario/compras/solicitudes', {sku_id: await sku(), warehouse_id: ALMACEN_PRINCIPAL, quantity: '2', reason: `AUD-77 ${sufijo} (prueba)`});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const sol = r.body;
  r = await http.post(S.costosAprueba, `/api/v1/inventario/compras/solicitudes/${sol.request_id}/cotizaciones`, {expected_revision: '1', supplier_id: await prv(), unit_cost: '9.5'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  r = await http.post(S.costosAprueba, `/api/v1/inventario/compras/solicitudes/${sol.request_id}/seleccion`, {expected_revision: r.body.revision, quote_id: r.body.quote_id});
  assert.deepEqual([r.status, r.body.status], [200, 'en_aprobacion'], JSON.stringify(r.body));
  const [s1] = await avisos(sol.request_id);
  assert.equal(s1.title, `Solicitud ${sol.folio} por aprobar`);

  // Sin cambio relevante (solo notas): no hay aviso nuevo y el vigente sigue sin leer.
  const [a1] = await avisos(a.purchase_order_id);
  r = await http.post(S.comprador, OC(a.purchase_order_id), {expected_revision: await revisionOc(a.purchase_order_id), notes: `Nota AUD-77 ${sufijo} (prueba)`});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await avisos(a.purchase_order_id)).length, 1);
  assert.deepEqual(await lecturasDe(a1.id), []);

  // Con cambio relevante en la OC «a»: solo su aviso anterior queda leído; el de la OC «b» y el de la solicitud, no.
  const primera = await editar(S.comprador, a.purchase_order_id, '9');
  const [, a2] = await avisos(a.purchase_order_id);
  assert.deepEqual(await lecturasDe(a1.id), await destinatarios(a1));
  assert.deepEqual(await lecturasDe(b1.id), [], 'el aviso de otra OC no cambia');
  assert.deepEqual(await lecturasDe(s1.id), [], 'el aviso de la solicitud no cambia');
  assert.deepEqual(await panel(S.aprobador, b.purchase_order_id), {[b1.id]: false});

  // Repetir la misma operación (misma clave y mismo cuerpo) reproduce su acuse: ni otro aviso ni otras marcas.
  const marcas = await lecturasDe(a1.id);
  const replay = await http.post(S.comprador, OC(a.purchase_order_id), primera.cuerpo, {key: primera.key});
  assert.deepEqual([replay.status, replay.body], [200, primera.body]);
  assert.equal((await avisos(a.purchase_order_id)).length, 2);
  assert.deepEqual(await lecturasDe(a1.id), marcas);
  assert.deepEqual(await lecturasDe(a2.id), []);

  // La marca es de cada persona (AUD-48): quien aprueba deja el viejo «no leído» y para los demás sigue leído.
  const m = await http.post(S.aprobador, '/api/v1/avisos/lectura', {ids: [a1.id], leido: false});
  assert.deepEqual([m.status, m.body.changed], [200, '1']);
  assert.deepEqual((await panel(S.aprobador, a.purchase_order_id))[a1.id], false);
  assert.deepEqual((await panel(S.admin, a.purchase_order_id))[a1.id], true);
});

test('AUD-77: como en AUD-48, con «Compra por aprobar» apagada el aviso nuevo no sale y el anterior de la OC igual queda leído para todos', async () => {
  await politica({requiere_aprobacion: true, aprobador_distinto: false});
  const inicial = await regla(POR_APROBAR);
  const o = await ocNueva(S.compraCostos);
  const id = o.purchase_order_id;
  const [a1] = await avisos(id);
  try {
    await guardarRegla(POR_APROBAR, {panel: false});
    await editar(S.comprador, id, '3');
    assert.equal((await avisos(id)).length, 1, 'con el panel apagado, el aviso nuevo no se registra');
    assert.deepEqual(await lecturasDe(a1.id), await destinatarios(a1), 'el anterior, leído para todos');
    assert.deepEqual(await panel(S.aprobador, id), {[a1.id]: true});
  } finally {
    await guardarRegla(POR_APROBAR, {panel: inicial.panel, email: inicial.email, audience_permission: inicial.audience_permission});
  }
  assert.deepEqual(await regla(POR_APROBAR).then(x => [x.panel, x.email, x.audience_permission]), [true, false, 'inventario.aprobar_compras']);
});
