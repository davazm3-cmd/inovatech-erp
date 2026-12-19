import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {pagosYCostos, owner, sesion, nuevaApp, cliente, config, ALMACEN_PRINCIPAL, sesionAdminSinCostos, cerrarAdminSinCostos} from './helpers.js';
import {poolRuntime} from '../src/conexiones.js';

// AUD-33 y AUD-34 (David, 2026-10-07) sobre PostgreSQL real con los comandos reales:
//  · AUD-33: con «aprobador distinto» encendido, no aprueba la solicitud ni quien la pidió ni quien eligió la cotización, así el
//    precio que se compromete lo ven dos personas. La solicitud guarda quién eligió la cotización (selected_by, 067) y devolverla
//    a cotización lo borra; la guarda de la solicitud lo repite. Con la política apagada todo sigue como antes.
//  · AUD-34: quien aprueba compras (Administración de fábrica, sin el permiso de costos) ve precios y totales en Compras (listas,
//    detalle y aprobación); en Inteligencia › Inventario los totales de compras siguen exigiendo el permiso de costos.
let app, http, runtime;
const S = {};
const lab = config.labId;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
let seq = 0;
const codigo = p => `${p}-${sufijo}-${++seq}`;
const uno = async (sql, params = []) => (await owner.query(sql, params)).rows[0];
const ops = async key => (await uno('SELECT count(*)::int AS n FROM operations WHERE laboratory_id=$1 AND operation_id=$2', [lab, key])).n;
let politicaOriginal = null;

// Usuario sintético con un rol propio (solo los permisos indicados).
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
  runtime = poolRuntime(config);
  for (const u of ['admin', 'almacen', 'recepcion']) S[u] = await sesion(u);
  // Quien aprueba compras sin ver costos: desde el 2026-12-18 Administración de fábrica sí los ve (David), así que es un rol propio.
  S.adminSC = await sesionAdminSinCostos();
  // Recepción ya no trae «Pagos y costos» de fábrica (David, 2026-12-08): esta prueba se lo da como lo haría el administrador.
  await pagosYCostos(http, S.admin, ['recepcion']);
  // Otra persona que aprueba (sin costos ni comprar) y alguien que compra y además aprueba.
  S.aprobador = await usuarioCon('Aprobador AUD-33', ['inventario.leer', 'inventario.aprobar_compras']);
  S.comprador = await usuarioCon('Compra y aprueba AUD-33', ['inventario.leer', 'inventario.comprar', 'inventario.aprobar_compras']);
  politicaOriginal = (await http.get(S.admin, '/api/v1/configuracion/ajustes/inventario.compras')).body.payload;
});
after(async () => {await cerrarAdminSinCostos(); 
  await pagosYCostos(http, S.admin, ['recepcion'], false);
  await politica({requiere_aprobacion: politicaOriginal.requiere_aprobacion, aprobador_distinto: politicaOriginal.aprobador_distinto});
  await app.close(); await runtime.end(); await owner.end();
});

// Política de compras con el comando real (Administración tiene «Política de compras»).
async function politica(cambios) {
  const cur = (await http.get(S.admin, '/api/v1/configuracion/ajustes/inventario.compras')).body;
  const r = await http.post(S.admin, '/api/v1/configuracion/ajustes/inventario.compras', {expected_revision: cur.revision, payload: {...cur.payload, ...cambios},
    reason: 'Prueba automatizada AUD-33 (sintético)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
}
const skuDe = async code => (await uno('SELECT id FROM skus WHERE laboratory_id=$1 AND code=$2', [lab, code])).id;
const proveedores = [];
async function prv(i = 0) {
  while (proveedores.length <= i) {
    const r = await http.post(S.almacen, '/api/v1/inventario/proveedores', {code: codigo('PRVE'), name: `Proveedor AUD-33 ${sufijo}-${proveedores.length} · EJEMPLO`});
    assert.equal(r.status, 201, JSON.stringify(r.body));
    proveedores.push(r.body.supplier_id);
  }
  return proveedores[i];
}
const SOL = id => `/api/v1/inventario/compras/solicitudes/${id}`;
// Solicitud que pide `quien` con dos cotizaciones registradas por «Pagos y costos» (Recepción, en la semilla de desarrollo).
async function solicitudCotizada(quien = S.almacen) {
  let r = await http.post(quien, '/api/v1/inventario/compras/solicitudes', {sku_id: await skuDe('SKU-TORNILLO'), warehouse_id: ALMACEN_PRINCIPAL, quantity: '3',
    reason: `AUD-33 ${sufijo} (prueba)`});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const {request_id: id, folio} = r.body;
  const quotes = [];
  let revision = '1';
  for (const [i, costo] of [[0, '15.5'], [1, '14.25']]) {
    r = await http.post(S.recepcion, `${SOL(id)}/cotizaciones`, {expected_revision: revision, supplier_id: await prv(i), unit_cost: costo});
    assert.equal(r.status, 201, JSON.stringify(r.body));
    quotes.push(r.body.quote_id);
    revision = r.body.revision;
  }
  return {id, folio, quotes, revision};
}
const vista = async (who, folio, id) => {
  const r = await http.get(who, `/api/v1/inventario/compras/solicitudes?q=${encodeURIComponent(folio)}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.items.find(x => x.id === id);
};
const fila = id => uno('SELECT status,selected_quote_id,selected_by,decided_by,revision::text AS revision FROM inventory_purchase_requests WHERE laboratory_id=$1 AND id=$2', [lab, id]);
const elegir = (who, s, quote, revision) => http.post(who, `${SOL(s.id)}/seleccion`, {expected_revision: revision, quote_id: quote});
const decidir = (who, id, revision, decision, opts) => http.post(who, `${SOL(id)}/decision`, {expected_revision: revision, decision, note: `Decisión AUD-33 (prueba)`}, opts);

test('AUD-33: con «aprobador distinto», quien eligió la cotización no aprueba la solicitud (409 APROBADOR_DISTINTO, la solicitud no cambia); otra persona con «Aprobar compras» sí; la lista dice quién la eligió y por qué no aprueba', async () => {
  await politica({requiere_aprobacion: true, aprobador_distinto: true});
  const s = await solicitudCotizada();
  // Administración (aprueba compras, sin el permiso de costos) elige la cotización: queda quién la eligió.
  let r = await elegir(S.admin, s, s.quotes[1], s.revision);
  assert.deepEqual([r.status, r.body.status], [200, 'en_aprobacion'], JSON.stringify(r.body));
  let f = await fila(s.id);
  assert.deepEqual([f.status, f.selected_quote_id, f.selected_by, f.decided_by], ['en_aprobacion', s.quotes[1], S.admin.user, null]);
  const v = await vista(S.admin, s.folio, s.id);
  assert.deepEqual([v.selected_by_id, v.approval_blocked], [S.admin.user, 'eligio_cotizacion']);
  assert.match(v.selected_by, /Admin/);
  assert.equal((await vista(S.aprobador, s.folio, s.id)).approval_blocked, null, 'otra persona que aprueba no tiene impedimento');
  assert.equal((await vista(S.almacen, s.folio, s.id)).approval_blocked, 'solicitante', 'quien pidió tampoco aprobaría');
  // Quien eligió no aprueba: 409 con el código de «aprobador distinto»; el rechazo queda registrado y se reproduce con la misma clave.
  const key = randomUUID();
  r = await decidir(S.admin, s.id, v.revision, 'aprobar', {key});
  assert.deepEqual([r.status, r.body.code], [409, 'APROBADOR_DISTINTO'], JSON.stringify(r.body));
  assert.match(r.body.message, /distinta de quien eligió la cotización/);
  assert.deepEqual((await decidir(S.admin, s.id, v.revision, 'aprobar', {key})).body, r.body, 'reintento: el mismo rechazo');
  assert.equal(await ops(key), 1);
  f = await fila(s.id);
  assert.deepEqual([f.status, f.decided_by, f.revision], ['en_aprobacion', null, v.revision], 'la solicitud no cambió');
  // Otra persona con «Aprobar compras» la aprueba; queda quién eligió y quién aprobó.
  r = await decidir(S.aprobador, s.id, v.revision, 'aprobar');
  assert.deepEqual([r.status, r.body.status], [200, 'aprobada'], JSON.stringify(r.body));
  f = await fila(s.id);
  assert.deepEqual([f.status, f.selected_by, f.decided_by], ['aprobada', S.admin.user, S.aprobador.user]);
  assert.equal((await vista(S.admin, s.folio, s.id)).approval_blocked, null, 'aprobada: ya no hay nada que aprobar');
});

test('AUD-33: quien pidió la solicitud tampoco la aprueba; devolver la deja sin cotización ni quien la eligió, quien la eligió puede devolverla y, si otra persona elige después, ya puede aprobarla', async () => {
  await politica({requiere_aprobacion: true, aprobador_distinto: true});
  // Pide quien compra y además aprueba; elige «Pagos y costos» (Recepción).
  const s = await solicitudCotizada(S.comprador);
  let r = await elegir(S.recepcion, s, s.quotes[0], s.revision);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  let v = await vista(S.comprador, s.folio, s.id);
  assert.deepEqual([v.approval_blocked, v.selected_by_id], ['solicitante', S.recepcion.user]);
  r = await decidir(S.comprador, s.id, v.revision, 'aprobar');
  assert.deepEqual([r.status, r.body.code], [409, 'APROBADOR_DISTINTO'], JSON.stringify(r.body));
  assert.match(r.body.message, /distinta de quien solicitó/);
  // Administración la devuelve a cotización: sin cotización elegida ni quien la eligió.
  r = await decidir(S.admin, s.id, v.revision, 'devolver');
  assert.deepEqual([r.status, r.body.status], [200, 'abierta'], JSON.stringify(r.body));
  let f = await fila(s.id);
  assert.deepEqual([f.status, f.selected_quote_id, f.selected_by], ['abierta', null, null]);
  // Administración elige ahora la otra cotización: no la aprueba, pero sí puede devolverla (devolver y rechazar no cambian).
  r = await elegir(S.admin, s, s.quotes[1], r.body.revision);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await decidir(S.admin, s.id, r.body.revision, 'aprobar');
  assert.deepEqual([r.status, r.body.code], [409, 'APROBADOR_DISTINTO'], JSON.stringify(r.body));
  v = await vista(S.admin, s.folio, s.id);
  r = await decidir(S.admin, s.id, v.revision, 'devolver');
  assert.deepEqual([r.status, r.body.status], [200, 'abierta'], JSON.stringify(r.body));
  // Recepción vuelve a elegir: Administración ya no es quien eligió y la aprueba.
  r = await elegir(S.recepcion, s, s.quotes[0], r.body.revision);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await vista(S.admin, s.folio, s.id)).approval_blocked, null);
  r = await decidir(S.admin, s.id, r.body.revision, 'aprobar');
  assert.deepEqual([r.status, r.body.status], [200, 'aprobada'], JSON.stringify(r.body));
  f = await fila(s.id);
  assert.deepEqual([f.selected_quote_id, f.selected_by, f.decided_by], [s.quotes[0], S.recepcion.user, S.admin.user]);
  // La bitácora dice quién eligió cada vez.
  const elecciones = (await owner.query(`SELECT actor_id FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2 AND action='cotizacion_seleccionada'
    ORDER BY occurred_at`, [lab, s.id])).rows.map(x => x.actor_id);
  assert.deepEqual(elecciones, [S.recepcion.user, S.admin.user, S.recepcion.user]);
});

test('AUD-33: con «aprobador distinto» apagado, quien eligió la cotización la aprueba como antes', async () => {
  await politica({requiere_aprobacion: true, aprobador_distinto: false});
  const s = await solicitudCotizada();
  let r = await elegir(S.admin, s, s.quotes[0], s.revision);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const v = await vista(S.admin, s.folio, s.id);
  assert.deepEqual([v.selected_by_id, v.approval_blocked], [S.admin.user, null]);
  r = await decidir(S.admin, s.id, v.revision, 'aprobar');
  assert.deepEqual([r.status, r.body.status], [200, 'aprobada'], JSON.stringify(r.body));
  const f = await fila(s.id);
  assert.deepEqual([f.selected_by, f.decided_by], [S.admin.user, S.admin.user]);
});

test('AUD-33 en la base: elegir una cotización registra quién la eligió, sin cotización elegida no hay quien la eligiera y quien la eligió no cambia por separado', async () => {
  await politica({requiere_aprobacion: true, aprobador_distinto: false});
  const abierta = await solicitudCotizada();
  const elegida = await solicitudCotizada();
  const r = await elegir(S.recepcion, elegida, elegida.quotes[0], elegida.revision);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const intento = async (sql, params, patron = /purchase request transition not allowed/) => {
    const c = await runtime.connect();
    try {
      await c.query('BEGIN');
      if (patron) await assert.rejects(c.query(sql, params), patron);
      else await c.query(sql, params);
    } finally {await c.query('ROLLBACK').catch(() => {}); c.release();}
  };
  const seleccion = `UPDATE inventory_purchase_requests SET status='en_aprobacion',selected_quote_id=$3,selected_by=$4,revision=revision+1 WHERE laboratory_id=$1 AND id=$2`;
  // Elegir sin decir quién: la base lo rechaza (también para el runtime, que tiene el privilegio de la columna).
  await intento(seleccion, [lab, abierta.id, abierta.quotes[0], null]);
  await intento(seleccion, [lab, abierta.id, abierta.quotes[0], S.recepcion.user], null);
  // Quien eligió no cambia sin cambiar la cotización, ni queda al devolverla.
  await intento('UPDATE inventory_purchase_requests SET selected_by=$3,revision=revision+1 WHERE laboratory_id=$1 AND id=$2', [lab, elegida.id, S.admin.user]);
  await intento(`UPDATE inventory_purchase_requests SET status='abierta',selected_quote_id=NULL,revision=revision+1 WHERE laboratory_id=$1 AND id=$2`, [lab, elegida.id]);
  await intento(`UPDATE inventory_purchase_requests SET status='abierta',selected_quote_id=NULL,selected_by=NULL,revision=revision+1 WHERE laboratory_id=$1 AND id=$2`,
    [lab, elegida.id], null);
});

// ── AUD-34 ───────────────────────────────────────────────────────────────────────────────────────────────────────────
// OC en borrador que Almacén arma sin precio y «Pagos y costos» completa: 4 × 308.6425 = 1234.57 (un total que no aparece en
// otra parte de la respuesta).
async function ocConPrecio() {
  let r = await http.post(S.almacen, '/api/v1/inventario/compras/ordenes', {supplier_id: await prv(0), warehouse_id: ALMACEN_PRINCIPAL,
    notes: `AUD-34 ${sufijo} (prueba)`, lines: [{sku_id: await skuDe('SKU-TORNILLO'), quantity: '4'}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const oc = r.body;
  r = await http.post(S.recepcion, `/api/v1/inventario/compras/ordenes/${oc.purchase_order_id}/precios`, {expected_revision: oc.revision, lines: [{line: 1, unit_cost: '308.6425'}]});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return {id: oc.purchase_order_id, folio: oc.folio};
}
const TOTAL = '1234.57';

test('AUD-34: quien aprueba compras ve el total en Compras (lista y detalle), pero en Inteligencia › Inventario los totales de compras llegan vacíos sin el permiso de costos; con él, son los de Compras', async () => {
  const oc = await ocConPrecio();
  const aprobadorBi = await usuarioCon('Aprueba y consulta BI', ['inteligencia.leer', 'inventario.leer', 'inventario.aprobar_compras']);
  for (const who of [S.adminSC, aprobadorBi]) {
    const caps = new Set((await http.get(who, '/api/v1/session')).body.lab_capabilities);
    assert.ok(caps.has('inventario.aprobar_compras') && !caps.has('inventario.costos'));
    // Compras conserva la excepción de AUD-21: lista y detalle con el total.
    const lista = (await http.get(who, '/api/v1/inventario/compras/ordenes')).body;
    assert.equal(lista.prices_visible, true);
    assert.equal(lista.items.find(o => o.id === oc.id).total, TOTAL);
    const det = (await http.get(who, `/api/v1/inventario/compras/ordenes/${oc.id}`)).body;
    assert.deepEqual([det.prices_visible, det.total, det.lines_list[0].unit_cost], [true, TOTAL, '308.6425']);
    // Inteligencia › Inventario: las mismas OC abiertas, sin total.
    const bi = (await http.get(who, '/api/v1/inteligencia/inventario?periodo=30d')).body;
    assert.equal(bi.costos_visibles, false);
    assert.equal(bi.compras.estado, 'ok');
    assert.ok(bi.compras.items.some(o => o.folio === oc.folio), 'la OC abierta está en la sección');
    assert.ok(bi.compras.items.every(o => o.total === null), JSON.stringify(bi.compras.items.map(o => o.total)));
    assert.ok(!JSON.stringify(bi).includes(TOTAL), 'el total no llega por ninguna parte de la respuesta');
  }
  // Con el permiso de costos (sin aprobar compras), Inteligencia muestra los totales de Compras.
  const conCostos = await usuarioCon('Costos y BI', ['inteligencia.leer', 'inventario.leer', 'inventario.costos']);
  const bi = (await http.get(conCostos, '/api/v1/inteligencia/inventario?periodo=30d')).body;
  assert.equal(bi.costos_visibles, true);
  const compras = (await http.get(conCostos, '/api/v1/inventario/compras/ordenes')).body.items;
  assert.equal(bi.compras.items.find(o => o.folio === oc.folio).total, TOTAL);
  for (const o of bi.compras.items) assert.equal(o.total, compras.find(x => x.folio === o.folio).total ?? null, o.folio);
  // Quien solo aprueba sigue viendo en Compras el precio de la solicitud que aprueba (lista con precios y total de cotizaciones).
  const s = await solicitudCotizada();
  const v = await vista(S.adminSC, s.folio, s.id);
  assert.deepEqual(v.quotes.map(q => [q.unit_cost, q.total]), [['14.2500', '42.75'], ['15.5000', '46.50']]);
});
