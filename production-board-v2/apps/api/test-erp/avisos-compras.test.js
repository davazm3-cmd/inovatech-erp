import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, config, ALMACEN_PRINCIPAL} from './helpers.js';

// Avisos de Compras (decisiones de David del 2026-10-07), sobre PostgreSQL real con los comandos reales:
//  · AUD-50: al crear una solicitud de compra (manual o sugerida por reorden), aviso en el panel para quien tiene el permiso de costos
//    (inventario.costos; de fábrica «Pagos y costos», Recepción): «SOL-… espera cotizaciones». Almacén, que la pide, no lo recibe;
//    sin precios. Configurable en Configuración › Avisos (regla propia, inventario.solicitud_por_cotizar);
//  · AUD-51: con «aprobador distinto» encendido, el aviso «Solicitud … por aprobar» deja fuera a quien pidió la solicitud y a quien
//    eligió la cotización, que no pueden aprobarla (AUD-33), como el de la cancelación de nómina (AUD-31; 068: dos personas fuera).
//    Con la política apagada llega, como antes, a todos los que aprueban compras.
// Datos sintéticos; la política de compras y las reglas de aviso quedan como estaban.
let app, http;
const S = {};
const lab = config.labId;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
let seq = 0;
const codigo = p => `${p}-${sufijo}-${++seq}`;
const uno = async (sql, params = []) => (await owner.query(sql, params)).rows[0];
let politicaOriginal = null;

// Usuario sintético con un rol propio (solo los permisos indicados), como en compras-eleccion.test.js.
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
  for (const u of ['admin', 'almacen', 'recepcion']) S[u] = await sesion(u);
  // Otra persona que aprueba (sin costos ni comprar) y alguien que compra y además aprueba (así puede pedir la solicitud y recibir
  // el aviso «por aprobar» si la política no lo deja fuera).
  S.aprobador = await usuarioCon('Aprobador AUD-51', ['inventario.leer', 'inventario.aprobar_compras']);
  S.comprador = await usuarioCon('Compra y aprueba AUD-51', ['inventario.leer', 'inventario.comprar', 'inventario.aprobar_compras']);
  politicaOriginal = (await http.get(S.admin, '/api/v1/configuracion/ajustes/inventario.compras')).body.payload;
});
after(async () => {
  await politica({requiere_aprobacion: politicaOriginal.requiere_aprobacion, aprobador_distinto: politicaOriginal.aprobador_distinto});
  await app.close(); await owner.end();
});

async function politica(cambios) {
  const cur = (await http.get(S.admin, '/api/v1/configuracion/ajustes/inventario.compras')).body;
  const r = await http.post(S.admin, '/api/v1/configuracion/ajustes/inventario.compras', {expected_revision: cur.revision, payload: {...cur.payload, ...cambios},
    reason: 'Prueba automatizada AUD-51 (sintético)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
}
const regla = async kind => (await http.get(S.admin, '/api/v1/configuracion/avisos/reglas')).body.items.find(x => x.kind === kind);
async function guardarRegla(kind, cambio) {
  const cur = await regla(kind);
  const r = await http.post(S.admin, `/api/v1/configuracion/avisos/reglas/${kind}`, {expected_revision: cur.revision, panel: cur.panel, email: cur.email,
    audience_permission: cur.audience_permission, ...cambio});
  assert.equal(r.status, 200, JSON.stringify(r.body));
}
const skuDe = async code => (await uno('SELECT id,code,display_name FROM skus WHERE laboratory_id=$1 AND code=$2', [lab, code]));
const SOL = id => `/api/v1/inventario/compras/solicitudes/${id}`;
async function solicitud(quien, reason = `AUD-50 ${sufijo} (prueba)`) {
  const r = await http.post(quien, '/api/v1/inventario/compras/solicitudes', {sku_id: (await skuDe('SKU-TORNILLO')).id, warehouse_id: ALMACEN_PRINCIPAL, quantity: '3', reason});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body;
}
const avisos = async (entityId, kind) => (await owner.query(`SELECT kind,severity,module,title,body,entity,audience_permission,audience_user_id,audience_except_user_id,
  audience_except_user_id_2 FROM notifications WHERE laboratory_id=$1 AND entity_id=$2 AND kind=$3 ORDER BY created_at,id`, [lab, entityId, kind])).rows;
// Avisos de una entidad que ve una sesión en su panel (lectura real), y su contador de no leídos.
const panel = async (who, entityId) => {
  const r = await http.get(who, '/api/v1/avisos?tipo=inventarios&limit=100');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.items.filter(n => n.entity_id === entityId).map(n => n.kind);
};
const sinLeer = async who => Number((await http.get(who, '/api/v1/avisos?limit=1')).body.counts.no_leidos);
const proveedores = [];
async function prv(i = 0) {
  while (proveedores.length <= i) {
    const r = await http.post(S.almacen, '/api/v1/inventario/proveedores', {code: codigo('PRVA'), name: `Proveedor AUD-51 ${sufijo}-${proveedores.length} · EJEMPLO`});
    assert.equal(r.status, 201, JSON.stringify(r.body));
    proveedores.push(r.body.supplier_id);
  }
  return proveedores[i];
}
// Solicitud que pide `quien`, cotizada por «Pagos y costos» (Recepción) y elegida por `elige`: queda en aprobación y avisa.
async function enAprobacion(quien, elige) {
  const s = await solicitud(quien, `AUD-51 ${sufijo} (prueba)`);
  let r = await http.post(S.recepcion, `${SOL(s.request_id)}/cotizaciones`, {expected_revision: '1', supplier_id: await prv(0), unit_cost: '12.5'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  r = await http.post(elige, `${SOL(s.request_id)}/seleccion`, {expected_revision: r.body.revision, quote_id: r.body.quote_id});
  assert.deepEqual([r.status, r.body.status], [200, 'en_aprobacion'], JSON.stringify(r.body));
  return s;
}

// ── AUD-50 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
test('AUD-50: una solicitud de compra nueva avisa en el panel a quien tiene el permiso de costos («SOL-… espera cotizaciones»), no a Almacén ni a quien aprueba; sin precios', async () => {
  const KIND = 'inventario.solicitud_por_cotizar';
  // La regla de fábrica (catálogo de avisos): en el panel, para el permiso de costos, sin correo.
  assert.deepEqual(await regla(KIND).then(x => [x.panel, x.email, x.audience_permission]), [true, false, 'inventario.costos']);
  const antes = {recepcion: await sinLeer(S.recepcion), almacen: await sinLeer(S.almacen)};
  const s = await solicitud(S.almacen);
  const sku = await skuDe('SKU-TORNILLO');
  const [a, ...otros] = await avisos(s.request_id, KIND);
  assert.deepEqual(otros, [], 'un solo aviso');
  assert.deepEqual([a.severity, a.module, a.entity, a.audience_permission, a.audience_user_id, a.audience_except_user_id, a.audience_except_user_id_2, a.title],
    ['info', 'inventarios', 'solicitud_compra', 'inventario.costos', null, null, null, `${s.folio} espera cotizaciones`]);
  assert.equal(a.body, `Solicitud de compra de ${sku.code} · ${sku.display_name}: quien tiene el permiso de costos registra las cotizaciones en Inventarios › Compras › `
    + 'Solicitudes y cotizaciones.');
  assert.doesNotMatch(`${a.title} ${a.body}`, /\$|\d+\.\d{2}/, 'sin precios ni importes');
  // Recepción («Pagos y costos») lo ve y lo cuenta; Almacén (comprar, sin costos), Administración y quien solo aprueba, no.
  assert.deepEqual(await panel(S.recepcion, s.request_id), [KIND]);
  for (const who of ['almacen', 'admin', 'aprobador', 'comprador']) assert.deepEqual(await panel(S[who], s.request_id), [], who);
  assert.deepEqual([await sinLeer(S.recepcion), await sinLeer(S.almacen)], [antes.recepcion + 1, antes.almacen]);
  // Otro camino: «Sugerir compra» desde el reorden también crea la solicitud y avisa igual.
  const art = await http.post(S.almacen, '/api/v1/inventario/articulos', {code: codigo('ARTA'), name: `Artículo AUD-50 ${sufijo} · SINTÉTICO`, unit: 'unidad'});
  assert.equal(art.status, 201, JSON.stringify(art.body));
  let r = await http.post(S.almacen, '/api/v1/inventario/reorden', {sku_id: art.body.sku_id, warehouse_id: ALMACEN_PRINCIPAL, min_qty: '5', max_qty: '20', expected_revision: '0'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await http.post(S.almacen, '/api/v1/inventario/reorden/solicitudes', {sku_id: art.body.sku_id, warehouse_id: ALMACEN_PRINCIPAL});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.deepEqual((await avisos(r.body.request_id, KIND)).map(x => [x.title, x.audience_permission]), [[`${r.body.folio} espera cotizaciones`, 'inventario.costos']]);
  assert.deepEqual(await panel(S.recepcion, r.body.request_id), [KIND]);
  assert.deepEqual(await panel(S.almacen, r.body.request_id), []);
});

test('AUD-50: el aviso se configura en Configuración › Avisos como los demás: con el panel apagado no sale; con otra audiencia llega a ese permiso', async () => {
  const KIND = 'inventario.solicitud_por_cotizar';
  const inicial = await regla(KIND);
  try {
    await guardarRegla(KIND, {panel: false});
    let s = await solicitud(S.almacen);
    assert.deepEqual(await avisos(s.request_id, KIND), [], 'con el panel apagado no hay aviso');
    assert.deepEqual(await panel(S.recepcion, s.request_id), []);
    // Otra audiencia: quien aprueba compras (Administración la tiene de fábrica); Recepción ya no lo recibe.
    await guardarRegla(KIND, {panel: true, audience_permission: 'inventario.aprobar_compras'});
    s = await solicitud(S.almacen);
    assert.deepEqual((await avisos(s.request_id, KIND)).map(x => x.audience_permission), ['inventario.aprobar_compras']);
    assert.deepEqual(await panel(S.admin, s.request_id), [KIND]);
    assert.deepEqual(await panel(S.recepcion, s.request_id), []);
  } finally {
    await guardarRegla(KIND, {panel: inicial.panel, email: inicial.email, audience_permission: inicial.audience_permission});
  }
  assert.deepEqual(await regla(KIND).then(x => [x.panel, x.email, x.audience_permission]), [true, false, 'inventario.costos']);
});

// ── AUD-51 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
test('AUD-51: con «aprobador distinto», el aviso «Solicitud … por aprobar» deja fuera a quien la pidió y a quien eligió la cotización; otra persona que aprueba lo ve', async () => {
  await politica({requiere_aprobacion: true, aprobador_distinto: true});
  // Pide quien compra y aprueba; elige Administración (aprueba compras): ninguno de los dos puede aprobarla.
  const s = await enAprobacion(S.comprador, S.admin);
  const [a, ...otros] = await avisos(s.request_id, 'inventario.compra');
  assert.deepEqual(otros, [], 'un solo aviso «por aprobar»');
  assert.deepEqual([a.title, a.audience_permission, a.audience_user_id], [`Solicitud ${s.folio} por aprobar`, 'inventario.aprobar_compras', null]);
  assert.deepEqual([a.audience_except_user_id, a.audience_except_user_id_2], [S.comprador.user, S.admin.user]);
  // En el panel: la otra persona que aprueba lo ve; quien la pidió y quien eligió, no (ni lo cuentan ni lo marcan).
  assert.deepEqual(await panel(S.aprobador, s.request_id), ['inventario.compra']);
  for (const who of ['comprador', 'admin']) assert.deepEqual(await panel(S[who], s.request_id), [], who);
  const id = (await http.get(S.aprobador, '/api/v1/avisos?tipo=inventarios&limit=100')).body.items.find(n => n.entity_id === s.request_id).id;
  for (const who of ['comprador', 'admin']) {
    const m = await http.post(S[who], '/api/v1/avisos/lectura', {ids: [id], leido: true});
    assert.deepEqual([m.status, m.body.changed], [200, '0'], `${who} no lo marca`);
  }
  // Coincide con quién puede aprobarla: la lista lo explica y la otra persona la aprueba.
  const vista = async who => (await http.get(who, `/api/v1/inventario/compras/solicitudes?q=${encodeURIComponent(s.folio)}`)).body.items.find(x => x.id === s.request_id);
  assert.deepEqual([(await vista(S.comprador)).approval_blocked, (await vista(S.admin)).approval_blocked, (await vista(S.aprobador)).approval_blocked],
    ['solicitante', 'eligio_cotizacion', null]);
  const r = await http.post(S.aprobador, `${SOL(s.request_id)}/decision`, {expected_revision: (await vista(S.aprobador)).revision, decision: 'aprobar', note: 'AUD-51 (prueba)'});
  assert.deepEqual([r.status, r.body.status], [200, 'aprobada'], JSON.stringify(r.body));
});

test('AUD-51: si quien pidió la solicitud también eligió la cotización queda fuera una sola persona; con la política apagada el aviso llega a todos los que aprueban', async () => {
  await politica({requiere_aprobacion: true, aprobador_distinto: true});
  // La misma persona pide y elige (Administración compra y aprueba de fábrica): una sola persona fuera.
  let s = await enAprobacion(S.admin, S.admin);
  let [a] = await avisos(s.request_id, 'inventario.compra');
  assert.deepEqual([a.audience_except_user_id, a.audience_except_user_id_2], [S.admin.user, null]);
  assert.deepEqual(await panel(S.admin, s.request_id), []);
  for (const who of ['aprobador', 'comprador']) assert.deepEqual(await panel(S[who], s.request_id), ['inventario.compra'], who);
  // Política apagada: como antes, sin nadie fuera; lo ven quien la pidió, quien eligió y la otra persona que aprueba.
  await politica({requiere_aprobacion: true, aprobador_distinto: false});
  s = await enAprobacion(S.comprador, S.admin);
  [a] = await avisos(s.request_id, 'inventario.compra');
  assert.deepEqual([a.audience_permission, a.audience_except_user_id, a.audience_except_user_id_2], ['inventario.aprobar_compras', null, null]);
  for (const who of ['comprador', 'admin', 'aprobador']) assert.deepEqual(await panel(S[who], s.request_id), ['inventario.compra'], who);
  // La regla de «inventario.compra» (de fábrica sin audiencia: cada aviso a la suya) no cambia a quién deja fuera: con otra audiencia,
  // siguen fuera quien pidió y quien eligió.
  await politica({requiere_aprobacion: true, aprobador_distinto: true});
  const inicial = await regla('inventario.compra');
  assert.equal(inicial.audience_permission, null);
  try {
    await guardarRegla('inventario.compra', {audience_permission: 'inventario.leer'});
    s = await enAprobacion(S.comprador, S.admin);
    [a] = await avisos(s.request_id, 'inventario.compra');
    assert.deepEqual([a.audience_permission, a.audience_except_user_id, a.audience_except_user_id_2], ['inventario.leer', S.comprador.user, S.admin.user]);
    assert.deepEqual(await panel(S.aprobador, s.request_id), ['inventario.compra'], 'la otra persona lee el inventario');
    for (const who of ['comprador', 'admin']) assert.deepEqual(await panel(S[who], s.request_id), [], who);
  } finally {
    await guardarRegla('inventario.compra', {panel: inicial.panel, email: inicial.email, audience_permission: inicial.audience_permission});
  }
});

test('068: la base admite a lo más dos personas fuera de un aviso por permiso, distintas y en orden; notify() rechaza una tercera', async () => {
  const {notify} = await import('../src/comun.js');
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    const fila = (extra, valores) => c.query(`INSERT INTO notifications(laboratory_id,id,kind,severity,module,title,audience_permission${extra})
      VALUES($1,gen_random_uuid(),'inventario.compra','info','inventarios','Prueba 068 · SINTÉTICO','inventario.aprobar_compras'${valores.map((_, i) => `,$${i + 2}`).join('')})`,
    [lab, ...valores]);
    for (const [extra, valores, re] of [
      [',audience_except_user_id_2', [S.admin.user], /notifications_excepcion_2/],
      [',audience_except_user_id,audience_except_user_id_2', [S.admin.user, S.admin.user], /notifications_excepcion_2/],
      [',audience_except_user_id,audience_except_user_id_2', [S.admin.user, randomUUID()], /foreign key/],
    ]) {
      await c.query('SAVEPOINT x');
      await assert.rejects(fila(extra, valores), re, extra);
      await c.query('ROLLBACK TO SAVEPOINT x');
    }
    await fila(',audience_except_user_id,audience_except_user_id_2', [S.admin.user, S.aprobador.user]);
    await assert.rejects(notify(c, config, {kind: 'inventario.compra', module: 'inventarios', title: 'Prueba 068 · SINTÉTICO', audience: 'inventario.aprobar_compras',
      exceptUserIds: [S.admin.user, S.aprobador.user, S.comprador.user]}), /deja fuera a dos personas como máximo/);
  } finally {
    await c.query('ROLLBACK').catch(() => {});
    c.release();
  }
});
