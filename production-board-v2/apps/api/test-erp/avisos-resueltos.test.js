import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {owner, sesion, nuevaApp, cliente, config, pagosYCostos, ALMACEN_PRINCIPAL} from './helpers.js';

// AUD-95 y AUD-96 (decisiones de David del 2026-10-08; migración 071), sobre PostgreSQL real con los comandos reales:
//  · AUD-95: enviar una OC con la política de aprobación apagada deja leídos, para todos, sus «OC-… por aprobar» (p. ej., de cuando
//    estaba encendida), como aprobarla o cancelarla (AUD-85). Encendida no cambia nada: no se envía sin aprobar y el envío no toca
//    los avisos;
//  · AUD-96: un aviso que se marca «leído para todos» (marcarLeidoParaTodos: «OC-… por aprobar» de AUD-77/AUD-85/AUD-95 y
//    «Cancelación de la nómina … solicitada» de AUD-48) queda resuelto y se lista y se cuenta como leído también para quien recibe
//    el permiso de su audiencia después. Un aviso sin resolver sigue sin leer para esa persona. Nada se borra: cada quien puede
//    dejar «no leído» un aviso resuelto (su marca propia) y volver a marcarlo leído; una resolución nueva lo deja leído otra vez;
//  · la 071 marca como resueltos los avisos anteriores con las mismas reglas que los comandos.
// Datos sintéticos; la política de compras queda como estaba. El permiso «después» lo da Administración con sus comandos reales
// (rol propio y asignación).
let app, http;
const S = {};
const lab = config.labId;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
const POR_APROBAR = 'inventario.compra', SOLICITADA = 'nomina.cancelacion_solicitada';
const CON_PAGOS = ['recepcion', 'finanzas', 'coordinador'];
let politicaOriginal = null;
const entidades = new Set();

// Usuario sintético con un rol propio (solo los permisos indicados), como en avisos-oc-por-aprobar.test.js.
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
// Administración le da después un permiso a una persona: rol propio con ese permiso y asignación (comandos reales).
async function darPermiso(who, permiso) {
  let r = await http.post(S.admin, '/api/v1/configuracion/roles', {label: `${permiso} después ${randomUUID().slice(0, 6)} ${sufijo}`, permisos: [permiso]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  r = await http.post(S.admin, `/api/v1/configuracion/usuarios/${who.user}/roles`, {role_id: r.body.role_id, miembro: true});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(new Set((await http.get(who, '/api/v1/session')).body.lab_capabilities).has(permiso), `ya tiene ${permiso}`);
}

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'recepcion', 'finanzas', 'coordinador']) S[u] = await sesion(u);
  S.aprobador = await usuarioCon('Aprobador AUD-96', ['inventario.leer', 'inventario.aprobar_compras']);
  S.comprador = await usuarioCon('Compra AUD-95', ['inventario.leer', 'inventario.comprar']);
  S.compraCostos = await usuarioCon('Compra con costos AUD-95', ['inventario.leer', 'inventario.comprar', 'inventario.costos']);
  politicaOriginal = (await http.get(S.admin, '/api/v1/configuracion/ajustes/inventario.compras')).body.payload;
  // Quienes preparan la nómina en la prueba de AUD-48 (como en nomina-cuatro-ojos.test.js).
  await pagosYCostos(http, S.admin, CON_PAGOS);
});
after(async () => {
  await politica({requiere_aprobacion: politicaOriginal.requiere_aprobacion, aprobador_distinto: politicaOriginal.aprobador_distinto});
  await pagosYCostos(http, S.admin, CON_PAGOS, false);
  await app.close(); await owner.end();
});

async function politica(cambios) {
  const cur = (await http.get(S.admin, '/api/v1/configuracion/ajustes/inventario.compras')).body;
  const r = await http.post(S.admin, '/api/v1/configuracion/ajustes/inventario.compras', {expected_revision: cur.revision, payload: {...cur.payload, ...cambios},
    reason: 'Prueba automatizada AUD-95/AUD-96 (sintético)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
}

// ── Compras ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
const sku = async () => (await owner.query("SELECT id FROM skus WHERE laboratory_id=$1 AND code='SKU-TORNILLO'", [lab])).rows[0].id;
let proveedor = null;
async function prv() {
  if (!proveedor) {
    const r = await http.post(S.admin, '/api/v1/inventario/proveedores', {code: `PRV96-${sufijo}`, name: `Proveedor AUD-96 ${sufijo} · EJEMPLO`});
    assert.equal(r.status, 201, JSON.stringify(r.body));
    proveedor = r.body.supplier_id;
  }
  return proveedor;
}
const OC = id => `/api/v1/inventario/compras/ordenes/${id}`;
// OC manual con precio: con la política encendida avisa «OC-… por aprobar».
async function ocNueva() {
  const r = await http.post(S.compraCostos, '/api/v1/inventario/compras/ordenes', {supplier_id: await prv(), warehouse_id: ALMACEN_PRINCIPAL,
    lines: [{sku_id: await sku(), quantity: '4', unit_cost: '12.5'}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  entidades.add(r.body.purchase_order_id);
  return r.body;
}
const revisionOc = async id => (await http.get(S.aprobador, OC(id))).body.revision;
const aprobar = async id => http.post(S.aprobador, `${OC(id)}/aprobacion`, {expected_revision: await revisionOc(id), note: 'AUD-96 (prueba)'});
const enviar = async (id, revision = null) => http.post(S.comprador, `${OC(id)}/envio`, {expected_revision: revision ?? await revisionOc(id)});
async function cantidad(id, q) {
  const r = await http.post(S.compraCostos, OC(id), {expected_revision: await revisionOc(id), lines: [{sku_id: await sku(), quantity: q}]});
  assert.equal(r.status, 200, JSON.stringify(r.body));
}
const avisos = async (entityId, kind = POR_APROBAR) => (await owner.query(`SELECT id,title,audience_permission,audience_except_user_id AS fuera_1,
  audience_except_user_id_2 AS fuera_2 FROM notifications WHERE laboratory_id=$1 AND entity_id=$2 AND kind=$3 ORDER BY created_at,id`, [lab, entityId, kind])).rows;
const lecturasDe = async id => (await owner.query('SELECT user_id FROM notification_reads WHERE laboratory_id=$1 AND notification_id=$2 ORDER BY user_id',
  [lab, id])).rows.map(r => r.user_id);
// Destinatarios de hoy de un aviso por permiso (como marcarLeidoParaTodos).
const destinatarios = async aviso => (await owner.query(`SELECT u.id FROM users u WHERE u.laboratory_id=$1 AND u.active AND (
    EXISTS(SELECT 1 FROM user_grants g WHERE g.laboratory_id=u.laboratory_id AND g.user_id=u.id AND g.permission=$2 AND g.scope='laboratorio')
    OR EXISTS(SELECT 1 FROM user_roles ur JOIN role_permissions rp ON (rp.laboratory_id,rp.role_id)=(ur.laboratory_id,ur.role_id)
      WHERE ur.laboratory_id=u.laboratory_id AND ur.user_id=u.id AND rp.permission=$2 AND rp.scope='laboratorio'))
    AND u.id IS DISTINCT FROM $3 AND u.id IS DISTINCT FROM $4 ORDER BY u.id`, [lab, aviso.audience_permission, aviso.fuera_1, aviso.fuera_2])).rows.map(r => r.id);
const resuelto = async id => (await owner.query('SELECT resolved_at FROM notification_resolutions WHERE laboratory_id=$1 AND notification_id=$2',
  [lab, id])).rows[0]?.resolved_at ?? null;
const marcasNoLeido = async id => (await owner.query('SELECT user_id FROM notification_unread_marks WHERE laboratory_id=$1 AND notification_id=$2 ORDER BY user_id',
  [lab, id])).rows.map(r => r.user_id);
// Lo que ve una sesión en su panel (lectura real): leído o no, por id de los avisos de la entidad que se resuelven («por aprobar» y
// «… solicitada»; no, p. ej., «OC aprobada»); y sus contadores.
async function panel(who, entityId, tipo = 'inventarios', extra = '') {
  const r = await http.get(who, `/api/v1/avisos?tipo=${tipo}&limit=100${extra}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return Object.fromEntries(r.body.items.filter(n => n.entity_id === entityId && [POR_APROBAR, SOLICITADA].includes(n.kind)).map(n => [n.id, n.read]));
}
const contadores = async who => {
  const c = (await http.get(who, '/api/v1/avisos?limit=1')).body.counts;
  return {total: Number(c.total), no_leidos: Number(c.no_leidos), criticos: Number(c.criticos)};
};
const marcar = async (who, ids, leido) => http.post(who, '/api/v1/avisos/lectura', {ids, leido});

// ── AUD-95 ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
test('AUD-95: enviar la OC con la política apagada deja leídos para todos sus «OC-… por aprobar» de cuando estaba encendida; un envío rechazado no los toca', async () => {
  await politica({requiere_aprobacion: true, aprobador_distinto: false});
  const o = await ocNueva();
  const id = o.purchase_order_id;
  const [a1] = await avisos(id);
  assert.equal(a1.title, `${o.folio} por aprobar`);
  await politica({requiere_aprobacion: false});
  // Apagar la política no cambia el aviso: sigue sin leer hasta que algo lo resuelva.
  for (const who of ['aprobador', 'admin']) assert.deepEqual(await panel(S[who], id), {[a1.id]: false}, who);
  const antes = {aprobador: await contadores(S.aprobador), admin: await contadores(S.admin)};
  // Negativo: con una revisión vieja el envío se rechaza y el aviso sigue sin leer ni resuelto.
  let r = await enviar(id, String(Number(await revisionOc(id)) + 5));
  assert.deepEqual([r.status, r.body.code], [409, 'REVISION_CAMBIO']);
  assert.deepEqual([await lecturasDe(a1.id), await resuelto(a1.id)], [[], null]);
  // Positivo: enviada sin aprobar (no_requerida), su «por aprobar» queda leído para todos sus destinatarios y resuelto.
  r = await enviar(id);
  assert.deepEqual([r.status, r.body.status, r.body.approval_status], [200, 'enviada', 'no_requerida'], JSON.stringify(r.body));
  assert.deepEqual(await lecturasDe(a1.id), await destinatarios(a1));
  assert.ok(await resuelto(a1.id), 'resuelto');
  for (const who of ['aprobador', 'admin']) assert.deepEqual(await panel(S[who], id), {[a1.id]: true}, who);
  assert.deepEqual([await contadores(S.aprobador), await contadores(S.admin)], [
    {...antes.aprobador, no_leidos: antes.aprobador.no_leidos - 1}, {...antes.admin, no_leidos: antes.admin.no_leidos - 1}]);
  assert.equal((await avisos(id)).length, 1, 'el envío no emite avisos «por aprobar»');
});

test('AUD-95: con la política encendida no cambia nada: sin aprobar no se envía, y el envío de una aprobada no toca sus avisos', async () => {
  await politica({requiere_aprobacion: true, aprobador_distinto: false});
  const o = await ocNueva();
  const id = o.purchase_order_id;
  const [a1] = await avisos(id);
  // Sin aprobar: APROBACION_REQUERIDA y el aviso sigue sin leer ni resuelto.
  let r = await enviar(id);
  assert.deepEqual([r.status, r.body.code], [409, 'APROBACION_REQUERIDA']);
  assert.deepEqual([await lecturasDe(a1.id), await resuelto(a1.id)], [[], null]);
  // Aprobada: la aprobación ya lo dejó leído (AUD-85). Administración lo deja «no leído»; el envío no lo vuelve a marcar.
  r = await aprobar(id);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const cuando = await resuelto(a1.id);
  assert.ok(cuando);
  r = await marcar(S.admin, [a1.id], false);
  assert.deepEqual([r.status, r.body.changed], [200, '1']);
  const lecturas = await lecturasDe(a1.id);
  r = await enviar(id);
  assert.deepEqual([r.status, r.body.status, r.body.approval_status], [200, 'enviada', 'aprobada'], JSON.stringify(r.body));
  assert.deepEqual([await panel(S.admin, id), await panel(S.aprobador, id)], [{[a1.id]: false}, {[a1.id]: true}]);
  assert.deepEqual([await lecturasDe(a1.id), await marcasNoLeido(a1.id), (await resuelto(a1.id)).toISOString()],
    [lecturas, [S.admin.user], cuando.toISOString()], 'el envío no tocó lecturas, marcas ni la resolución');
  // Deja el aviso como estaba para Administración.
  assert.equal((await marcar(S.admin, [a1.id], true)).status, 200);
});

// ── AUD-96 · Compras ─────────────────────────────────────────────────────────────────────────────────────────────────────
test('AUD-96: quien recibe el permiso de aprobar compras después ve leídos los «OC-… por aprobar» resueltos (aprobada, cancelada, enviada, en precios por capturar, reemplazado) y sin leer el pendiente, en la lista y en los contadores', async () => {
  await politica({requiere_aprobacion: true, aprobador_distinto: false});
  const aprobada = await ocNueva(), cancelada = await ocNueva(), enviada = await ocNueva(), pendiente = await ocNueva();
  const sinPrecios = await ocNueva(), enviadaApagada = await ocNueva();
  assert.equal((await aprobar(aprobada.purchase_order_id)).status, 200);
  let r = await http.post(S.comprador, `${OC(cancelada.purchase_order_id)}/cancelacion`, {expected_revision: await revisionOc(cancelada.purchase_order_id), reason: 'AUD-96 (prueba)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await aprobar(enviada.purchase_order_id)).status, 200);
  assert.equal((await enviar(enviada.purchase_order_id)).status, 200);
  // La pendiente recibe un «por aprobar» nuevo (AUD-77): el primero queda resuelto y el segundo no.
  await cantidad(pendiente.purchase_order_id, '6');
  // Precios por capturar (AUD-85): al cambiar el proveedor los precios quedan pendientes, sin «por aprobar» nuevo.
  const otro = await http.post(S.admin, '/api/v1/inventario/proveedores', {code: `PRV96B-${sufijo}`, name: `Proveedor AUD-96 B ${sufijo} · EJEMPLO`});
  assert.equal(otro.status, 201, JSON.stringify(otro.body));
  r = await http.post(S.comprador, OC(sinPrecios.purchase_order_id), {expected_revision: await revisionOc(sinPrecios.purchase_order_id), supplier_id: otro.body.supplier_id});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  // Enviada sin aprobar con la política apagada (AUD-95).
  await politica({requiere_aprobacion: false});
  r = await enviar(enviadaApagada.purchase_order_id);
  assert.deepEqual([r.status, r.body.approval_status], [200, 'no_requerida'], JSON.stringify(r.body));
  await politica({requiere_aprobacion: true});
  const [p1, p2] = await avisos(pendiente.purchase_order_id);
  const [ap] = await avisos(aprobada.purchase_order_id), [ca] = await avisos(cancelada.purchase_order_id), [en] = await avisos(enviada.purchase_order_id);
  const [sp] = await avisos(sinPrecios.purchase_order_id), [ea] = await avisos(enviadaApagada.purchase_order_id);
  assert.equal((await avisos(sinPrecios.purchase_order_id)).length, 1, 'sin «por aprobar» nuevo');
  for (const a of [ap, ca, en, p1, sp, ea]) assert.ok(await resuelto(a.id), a.title);
  assert.equal(await resuelto(p2.id), null);

  // Una persona sin el permiso de aprobar compras no los ve; Administración se lo da después.
  S.nuevo = await usuarioCon('Recibe aprobar después AUD-96', ['inventario.leer']);
  const resueltas = [[aprobada, ap], [cancelada, ca], [enviada, en], [sinPrecios, sp], [enviadaApagada, ea]];
  for (const [o] of [...resueltas, [pendiente]]) assert.deepEqual(await panel(S.nuevo, o.purchase_order_id), {});
  const antes = await contadores(S.nuevo);
  await darPermiso(S.nuevo, 'inventario.aprobar_compras');
  // Sin marcas de lectura suyas: los resueltos se ven leídos por estar resueltos; el pendiente, sin leer.
  for (const a of [ap, ca, en, sp, ea, p1, p2]) assert.ok(!(await lecturasDe(a.id)).includes(S.nuevo.user), a.title);
  for (const [o, a] of resueltas) assert.deepEqual(await panel(S.nuevo, o.purchase_order_id), {[a.id]: true}, a.title);
  assert.deepEqual(await panel(S.nuevo, pendiente.purchase_order_id), {[p1.id]: true, [p2.id]: false});
  // «Solo no leídos» trae el pendiente y ninguno resuelto.
  assert.deepEqual(await panel(S.nuevo, pendiente.purchase_order_id, 'inventarios', '&solo_no_leidos=1'), {[p2.id]: false});
  for (const [o] of resueltas) assert.deepEqual(await panel(S.nuevo, o.purchase_order_id, 'inventarios', '&solo_no_leidos=1'), {});
  // Contadores: ve todos los «por aprobar» de su nueva audiencia; sin leer, solo los que siguen sin resolver (como el pendiente).
  const nuevos = (await owner.query(`SELECT count(*)::int AS total,count(*) FILTER (WHERE s.notification_id IS NULL)::int AS sin_resolver,
      count(*) FILTER (WHERE s.notification_id IS NULL AND n.severity='critica')::int AS criticos
    FROM notifications n LEFT JOIN notification_resolutions s ON (s.laboratory_id,s.notification_id)=(n.laboratory_id,n.id)
    WHERE n.laboratory_id=$1 AND n.audience_permission='inventario.aprobar_compras'`, [lab])).rows[0];
  assert.ok(nuevos.total > nuevos.sin_resolver && nuevos.sin_resolver >= 1);
  assert.deepEqual(await contadores(S.nuevo), {total: antes.total + nuevos.total, no_leidos: antes.no_leidos + nuevos.sin_resolver,
    criticos: antes.criticos + nuevos.criticos});
});

test('AUD-96: cada quien puede dejar «no leído» un aviso resuelto y volver a marcarlo leído; una resolución nueva lo deja leído otra vez', async () => {
  assert.ok(S.nuevo, 'depende de la prueba anterior');
  await politica({requiere_aprobacion: true, aprobador_distinto: false});
  const o = await ocNueva();
  const id = o.purchase_order_id;
  assert.equal((await aprobar(id)).status, 200);
  const [a1] = await avisos(id);
  const antes = await contadores(S.nuevo);
  // «No leído»: queda su marca propia (no tenía marca de lectura) y cuenta otra vez como sin leer; los demás lo siguen viendo leído.
  let r = await marcar(S.nuevo, [a1.id], false);
  assert.deepEqual([r.status, r.body.changed], [200, '1']);
  assert.deepEqual(await marcasNoLeido(a1.id), [S.nuevo.user]);
  assert.deepEqual([await panel(S.nuevo, id), await panel(S.aprobador, id)], [{[a1.id]: false}, {[a1.id]: true}]);
  assert.equal((await contadores(S.nuevo)).no_leidos, antes.no_leidos + 1);
  // Repetirlo no cambia nada.
  r = await marcar(S.nuevo, [a1.id], false);
  assert.deepEqual([r.status, r.body.changed], [200, '0']);
  // Leído otra vez: se retira su marca y deja su lectura.
  r = await marcar(S.nuevo, [a1.id], true);
  assert.deepEqual([r.status, r.body.changed], [200, '1']);
  assert.deepEqual([await marcasNoLeido(a1.id), (await lecturasDe(a1.id)).includes(S.nuevo.user)], [[], true]);
  assert.deepEqual(await panel(S.nuevo, id), {[a1.id]: true});
  assert.equal((await contadores(S.nuevo)).no_leidos, antes.no_leidos);
  // Una persona que no ve el aviso no puede marcarlo: el id se ignora sin revelar que existe.
  r = await marcar(S.comprador, [a1.id], false);
  assert.deepEqual([r.status, r.body.changed], [200, '0']);
  assert.deepEqual(await marcasNoLeido(a1.id), []);

  // Resolución nueva del mismo aviso: un «por aprobar» viejo de otra OC, reemplazado (AUD-77) y dejado «no leído» por la persona,
  // vuelve a leído para todos cuando la OC se aprueba (AUD-85).
  const p = await ocNueva();
  await cantidad(p.purchase_order_id, '7');
  const [v1, v2] = await avisos(p.purchase_order_id);
  assert.ok(await resuelto(v1.id));
  assert.equal((await marcar(S.nuevo, [v1.id], false)).body.changed, '1');
  assert.deepEqual(await panel(S.nuevo, p.purchase_order_id), {[v1.id]: false, [v2.id]: false});
  assert.equal((await aprobar(p.purchase_order_id)).status, 200);
  assert.deepEqual(await marcasNoLeido(v1.id), []);
  assert.deepEqual(await panel(S.nuevo, p.purchase_order_id), {[v1.id]: true, [v2.id]: true});
  // Sin marca propia en un aviso sin resolver, «no leído» solo retira la lectura (como antes de la 071).
  const q = await ocNueva();
  const [w1] = await avisos(q.purchase_order_id);
  assert.equal((await marcar(S.nuevo, [w1.id], true)).body.changed, '1');
  assert.equal((await marcar(S.nuevo, [w1.id], false)).body.changed, '1');
  assert.deepEqual([await marcasNoLeido(w1.id), await panel(S.nuevo, q.purchase_order_id)], [[], {[w1.id]: false}]);
});

// ── AUD-96 · Nómina (AUD-48) ─────────────────────────────────────────────────────────────────────────────────────────────────
const leerPeriodo = async (id, who = S.recepcion) => {
  const r = await http.get(who, `/api/v1/nomina/periodos/${id}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
};
const revisionDe = async id => (await leerPeriodo(id)).periodo.revision;
const url = (id, ruta = '') => `/api/v1/nomina/periodos/${id}${ruta}`;
const diaMas = async (fecha, n) => (await owner.query('SELECT ($1::date+$2::int)::text AS d', [fecha, n])).rows[0].d;
const hoy = async () => (await owner.query('SELECT (now() AT TIME ZONE $1)::date::text AS d', [config.laboratoryTimezone])).rows[0].d;
const cancelar = async (who, periodId, motivo) => http.post(who, url(periodId, '/cancelacion'), {expected_revision: await revisionDe(periodId), motivo});
const retirar = async (who, periodId) => http.post(who, url(periodId, '/cancelacion/retiro'), {expected_revision: await revisionDe(periodId)});
const autorizar = async (who, periodId) => http.post(who, url(periodId, '/cancelacion/autorizacion'), {expected_revision: await revisionDe(periodId)});
// Periodo abierto donde pedir y retirar cancelaciones. Usa el que está en curso si está abierto y sin solicitud: la prueba no lo
// cancela ni lo cierra (lo deja abierto, con un ajuste más), así no altera el cálculo sembrado que usan las pruebas que corren
// después (una orden con líneas en un periodo cancelado y en otro descuadra, p. ej., finanzas-fase2.test.js). Si no lo hay, cancela
// el que esté en curso (como nomina-cuatro-ojos.test.js) y abre uno nuevo.
async function periodoAbierto(etiqueta) {
  const curso = (await http.get(S.recepcion, '/api/v1/nomina/periodos')).body.items.find(x => ['abierto', 'en_revision'].includes(x.estado));
  if (curso) {
    const det = await leerPeriodo(curso.id);
    if (det.periodo.estado === 'abierto' && !det.cancelacion.solicitud) {
      entidades.add(curso.id);
      return {id: curso.id};
    }
  }
  if (curso) {
    let det = await leerPeriodo(curso.id);
    if (det.periodo.estado === 'en_revision') {
      const r = await http.post(S.recepcion, url(curso.id, '/reapertura'), {expected_revision: det.periodo.revision, motivo: 'Preparación de la prueba (AUD-96)'});
      assert.equal(r.status, 200, JSON.stringify(r.body));
      det = await leerPeriodo(curso.id);
    }
    if (!det.cancelacion.solicitud) {
      const r = await cancelar(S.recepcion, curso.id, 'Preparación de la prueba (AUD-96)');
      assert.equal(r.status, 200, JSON.stringify(r.body));
    }
    if ((await leerPeriodo(curso.id)).periodo.estado === 'abierto') {
      let quien = null;
      for (const s of [S.recepcion, S.finanzas, S.coordinador]) if (!quien && (await leerPeriodo(curso.id, s)).acciones.autorizar_cancelacion) quien = s;
      assert.ok(quien, 'alguien puede autorizar la cancelación de preparación');
      const r = await autorizar(quien, curso.id);
      assert.equal(r.status, 200, JSON.stringify(r.body));
    }
  }
  const l2 = (await http.get(S.recepcion, '/api/v1/nomina/periodos')).body;
  const desde = l2.ultimo_hasta ? await diaMas(l2.ultimo_hasta, 1) : await hoy();
  const hasta = (await owner.query('SELECT greatest($1::date+14,$2::date)::text AS d', [desde, await hoy()])).rows[0].d;
  const r = await http.post(S.recepcion, '/api/v1/nomina/periodos', {desde, hasta, etiqueta: `${etiqueta} · SINTÉTICO`});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  entidades.add(r.body.period_id);
  return {id: r.body.period_id, code: r.body.period_code};
}

test('AUD-96: quien recibe el permiso de aprobar la nómina después ve leído el aviso de una solicitud de cancelación ya resuelta y sin leer el de la pendiente', async () => {
  const p = await periodoAbierto('Avisos resueltos AUD-96');
  const emp = (await owner.query("SELECT id FROM staff_members WHERE laboratory_id=$1 AND employee_code='EMP-05'", [lab])).rows[0].id;
  let r = await http.post(S.coordinador, url(p.id, '/ajustes'), {expected_revision: await revisionDe(p.id), staff_id: emp, monto: '15.00',
    motivo: 'Bono de otra persona · SINTÉTICO'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  // 1.ª solicitud, retirada por quien la pidió: su aviso queda resuelto (AUD-48).
  r = await cancelar(S.finanzas, p.id, 'Primera solicitud (prueba AUD-96)');
  assert.deepEqual([r.status, r.body.cancelacion], [200, 'solicitada'], JSON.stringify(r.body));
  r = await retirar(S.finanzas, p.id);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  // 2.ª solicitud, pendiente: su aviso no está resuelto.
  r = await cancelar(S.finanzas, p.id, 'Segunda solicitud (prueba AUD-96)');
  assert.deepEqual([r.status, r.body.cancelacion], [200, 'solicitada'], JSON.stringify(r.body));
  const [s1, s2] = await avisos(p.id, SOLICITADA);
  assert.ok(await resuelto(s1.id));
  assert.equal(await resuelto(s2.id), null);

  S.nuevoNomina = await usuarioCon('Recibe aprobar nómina después AUD-96', ['nomina.leer']);
  assert.deepEqual(await panel(S.nuevoNomina, p.id, 'nomina'), {});
  const antes = await contadores(S.nuevoNomina);
  await darPermiso(S.nuevoNomina, 'nomina.aprobar');
  const vistos = await panel(S.nuevoNomina, p.id, 'nomina');
  assert.equal(vistos[s1.id], true, 'la solicitud retirada, leída');
  assert.equal(vistos[s2.id], false, 'la pendiente, sin leer');
  assert.ok(!(await lecturasDe(s1.id)).includes(S.nuevoNomina.user), 'sin marca de lectura suya');
  const despues = await contadores(S.nuevoNomina);
  const deNomina = (await owner.query(`SELECT count(*)::int AS total,count(*) FILTER (WHERE s.notification_id IS NULL)::int AS sin_resolver
    FROM notifications n LEFT JOIN notification_resolutions s ON (s.laboratory_id,s.notification_id)=(n.laboratory_id,n.id)
    WHERE n.laboratory_id=$1 AND n.audience_permission='nomina.aprobar'`, [lab])).rows[0];
  assert.deepEqual([despues.total, despues.no_leidos], [antes.total + deNomina.total, antes.no_leidos + deNomina.sin_resolver]);

  // Al resolverse la pendiente (quien la pidió la retira; el periodo sigue abierto), también la ve leída.
  r = await retirar(S.finanzas, p.id);
  assert.deepEqual([r.status, r.body.status], [200, 'abierto'], JSON.stringify(r.body));
  const fin = await panel(S.nuevoNomina, p.id, 'nomina');
  assert.deepEqual([fin[s1.id], fin[s2.id]], [true, true]);
  assert.ok(await resuelto(s2.id));
});

// ── 071 · Avisos anteriores ──────────────────────────────────────────────────────────────────────────────────────────────────
test('071: la marca de avisos anteriores de la migración resuelve exactamente lo que resolvieron los comandos en estas pruebas', async () => {
  const sql = await readFile(new URL('../migrations/071_avisos_resueltos.sql', import.meta.url), 'utf8');
  const insercion = sql.match(/INSERT INTO public\.notification_resolutions\(laboratory_id,notification_id\)\n(SELECT[\s\S]+?);\n/);
  assert.ok(insercion, 'la migración marca los avisos anteriores');
  const ids = [...entidades];
  assert.ok(ids.length >= 6);
  const deLaMigracion = (await owner.query(`SELECT x.notification_id::text AS id FROM (${insercion[1]}) x(laboratory_id,notification_id)
    JOIN notifications n ON (n.laboratory_id,n.id)=(x.laboratory_id,x.notification_id) WHERE n.entity_id=ANY($1::uuid[]) ORDER BY 1`, [ids])).rows.map(r => r.id);
  const deLosComandos = (await owner.query(`SELECT s.notification_id::text AS id FROM notification_resolutions s
    JOIN notifications n ON (n.laboratory_id,n.id)=(s.laboratory_id,s.notification_id) WHERE n.entity_id=ANY($1::uuid[]) ORDER BY 1`, [ids])).rows.map(r => r.id);
  assert.ok(deLosComandos.length >= 8);
  assert.deepEqual(deLaMigracion, deLosComandos);
  // La resolución es solo de alta: ni el dueño la edita ni la borra.
  await assert.rejects(owner.query('UPDATE notification_resolutions SET resolved_at=resolved_at WHERE laboratory_id=$1 AND notification_id=$2', [lab, deLosComandos[0]]));
  await assert.rejects(owner.query('DELETE FROM notification_resolutions WHERE laboratory_id=$1 AND notification_id=$2', [lab, deLosComandos[0]]));
  // Una marca «no leído» solo existe para un aviso resuelto.
  const sinResolver = (await owner.query(`SELECT n.id FROM notifications n WHERE n.laboratory_id=$1 AND n.entity_id=ANY($2::uuid[])
    AND NOT EXISTS(SELECT 1 FROM notification_resolutions s WHERE (s.laboratory_id,s.notification_id)=(n.laboratory_id,n.id)) LIMIT 1`, [lab, ids])).rows[0];
  await assert.rejects(owner.query('INSERT INTO notification_unread_marks(laboratory_id,notification_id,user_id) VALUES($1,$2,$3)', [lab, sinResolver.id, S.nuevo.user]),
    /foreign key/);
});
