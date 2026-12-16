import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {pagosYCostos, owner, sesion, nuevaApp, cliente, capturarOrden, aprobarOrden, procesarEventos, config, USERS, ALMACEN_PRINCIPAL, esperarBloqueadas, afirmarEsperaEn, almacenHeredado} from './helpers.js';
import {poolRuntime} from '../src/conexiones.js';

// Núcleo de la recepción de materiales (fase 3.3) en el perfil erp, sobre PostgreSQL real. Reúne las suites heredadas
// test/recepcion.test.js (R01–R18, Q1–Q5), test/recepcion-consultas.test.js (H2–H4) y test/recepcion-catalogo-cursor.test.js
// (D1-*), con el mismo identificador al inicio de cada título.
//  · Datos propios por prueba: artículos y almacenes por los comandos reales (guardarArticulo, guardarAlmacen); lotes CON
//    existencia por la recepción real. Fixtures del propietario solo donde ningún comando produce el estado: la fila de un
//    lote existente sin existencia (incluido el lote sin fecha, que el runtime nunca crea, 016/D18), movimientos con un
//    instante explícito (H3: fronteras del día del laboratorio) y códigos de SKU de más de 40 caracteres o multibyte (D1,
//    skus.code es text sin máximo). Ninguno salta el libro mayor: los saldos y los costos congelados los ponen sus disparadores.
//  · Órdenes: alta v2 por Recepción, aprobación por Coordinación y procesamiento del evento (D1: la reserva nace al aprobar).
//    La demanda sobre el artículo propio sale de la receta de la variante de ensayo «removible · EJEMPLO SINTÉTICO», que se
//    publica con el comando real (produccion.recetas) y se restaura al terminar.
//  · Perfiles: sesiones de usuarios sembrados. Las combinaciones que ningún rol sembrado tiene (solo recibir, solo surtir, solo
//    resolver) se dan como lo haría el administrador del laboratorio: un rol propio (definirRol) asignado por el comando real
//    (asignarRol) a un usuario sembrado sin permisos de inventario, y retirado al terminar.
//  · Carreras con conexiones reales: la primera petición se detiene con sus bloqueos tomados y publica el pid de su conexión;
//    se verifica en pg_stat_activity (solo esta base) que la segunda espera un bloqueo de ESE pid.
let app, http, runtime;
const S = {};
const lab = config.labId, W = ALMACEN_PRINCIPAL;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
let seq = 0;
// Códigos únicos que no son prefijo unos de otros (el catálogo busca con ILIKE %q%).
const codigo = p => `${p}-${randomUUID().slice(0, 8)}`;
const hooks = {after: null, clock: null, issue: null};
const VARIANTE = 'removible · EJEMPLO SINTÉTICO';
const variante = {id: null, original: null};
const membresias = [];
const TAG = 'D1' + randomUUID().slice(0, 8);
const fx = {codes: []};

// Rol propio con los permisos indicados, asignado a un usuario sembrado por el comando real del administrador.
async function rolDePrueba(label, permisos, userId) {
  let r = await http.post(S.admin, '/api/v1/configuracion/roles', {label, permisos});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const roleId = r.body.role_id;
  r = await http.post(S.admin, `/api/v1/configuracion/usuarios/${userId}/roles`, {role_id: roleId, miembro: true});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  membresias.push({userId, roleId});
}
const usuarioSembrado = async nombre => (await owner.query('SELECT id FROM users WHERE laboratory_id=$1 AND display_name=$2', [lab, nombre])).rows[0].id;
const nombreDe = async id => (await owner.query('SELECT display_name FROM users WHERE laboratory_id=$1 AND id=$2', [lab, id])).rows[0].display_name;

before(async () => {
  app = await nuevaApp({afterReceptionMovement: ctx => hooks.after?.(ctx), afterMovement: ctx => hooks.issue?.(ctx), clock: () => hooks.clock?.()});
  http = cliente(app);
  runtime = poolRuntime(config);
  for (const u of ['admin', 'almacen', 'tecnico', 'recepcion', 'coordinador', 'logistica']) S[u] = await sesion(u);
  // Recepción ya no trae «Pagos y costos» de fábrica (David, 2026-12-08): esta prueba se lo da como lo haría el administrador.
  await pagosYCostos(http, S.admin, ['recepcion']);
  // rec: recibe, lee y surte (Almacén). bob: segundo receptor (Administración). reader: solo lee inventario (Técnico).
  S.rec = {...S.almacen, name: await nombreDe(USERS.almacen)};
  // Otra sesión del mismo usuario para las carreras (TRX-04): dos peticiones de una misma sesión corren en serie.
  S.rec2 = {...(await sesion('almacen')), name: S.rec.name};
  S.bob = S.admin;
  S.reader = S.tecnico;
  // noPerm: crea órdenes sin ningún permiso de inventario (Atención a clientes).
  S.noPerm = S.recepcion;
  // recOnly: solo inventario.recibir (sin inventario.leer). plain: crea órdenes y surte, sin recibir ni leer. resolverOnly: solo
  // inventario.resolver. Ningún rol sembrado tiene esas combinaciones: rol propio asignado por el administrador.
  const capturista = await usuarioSembrado('Capturista SINTÉTICO'), sinVinculo = await usuarioSembrado('Sin vínculo SINTÉTICO');
  await rolDePrueba(`Solo recibir material ${sufijo}`, ['inventario.recibir'], USERS.logistica);
  await rolDePrueba(`Solo surtir material ${sufijo}`, ['inventario.surtir'], capturista);
  await rolDePrueba(`Solo resolver cuarentena ${sufijo}`, ['inventario.resolver'], sinVinculo);
  S.recOnly = S.logistica;
  S.plain = await sesion(capturista);
  S.resolverOnly = await sesion(sinVinculo);
  // Receta vigente de la variante de ensayo (se restaura en after).
  variante.id = (await owner.query(`SELECT i.id FROM catalog_items i JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version)
    WHERE i.laboratory_id=$1 AND v.display_name=$2`, [lab, VARIANTE])).rows[0].id;
  variante.original = (await http.get(S.coordinador, `/api/v1/produccion/recetas/${variante.id}`)).body;
  assert.ok(variante.original.lines.length > 0, 'la variante de ensayo tiene receta');
  // D1: orden controlado por el segmento numérico; los especiales (60, 61 y 100 caracteres; multibyte y escapables) quedan en las
  // posiciones 6–9. El comando de artículos admite hasta 40 caracteres [A-Za-z0-9._-]: los especiales son fixture del propietario.
  for (let n = 0; n < 16; n++) {
    const base = `${TAG}-${String(n).padStart(2, '0')}-`;
    if (n === 6) fx.codes.push(await skuPropietario(pad(base, 60, ['x'])));
    else if (n === 7) fx.codes.push(await skuPropietario(pad(base, 61, ['y'])));
    else if (n === 8) fx.codes.push(await skuPropietario(pad(base, 100, ['z'])));
    else if (n === 9) fx.codes.push(await skuPropietario(pad(base, 100, ['ñ', '€', '&', '?', '#', '%', '+', ' ', '/', '"', '\\', '漢'])));
    else fx.codes.push(await skuComando(base + 'corto'));
  }
});
after(async () => {
  await pagosYCostos(http, S.admin, ['recepcion'], false);
  try {
    // Restaura la receta de la variante de ensayo: versión nueva con las mismas líneas y el MISMO origen que tenía (la semilla la
    // deja «sintética», que el runtime no puede publicar; la restaura el propietario con la función controlada, como
    // recetas-referencia). Después retira los roles propios.
    if (variante.original) {
      const o = variante.original;
      const actual = (await owner.query('SELECT current_recipe_version::text AS v FROM recipes WHERE laboratory_id=$1 AND catalog_item_id=$2 AND catalog_item_version=$3',
        [lab, variante.id, o.catalog_item_version])).rows[0].v;
      if (actual !== o.recipe_version) {
        await owner.query('SELECT public.publish_recipe_version($1,$2,$3,$4,NULL,NULL,$5,$6,$7::jsonb,$8)', [lab, variante.id, o.catalog_item_version, actual,
          `Restaurar la receta de la variante de ensayo (prueba de recepción ${sufijo})`, o.versions[0]?.notes ?? null,
          JSON.stringify(o.lines.map(l => ({sku_id: l.sku_id, quantity: l.yield_pieces ? null : l.quantity, yield_pieces: l.yield_pieces, route_node: l.route_node, note: l.note}))),
          o.versions[0].source]);
      }
    }
    for (const m of membresias) {
      const r = await http.post(S.admin, `/api/v1/configuracion/usuarios/${m.userId}/roles`, {role_id: m.roleId, miembro: false});
      assert.equal(r.status, 200, JSON.stringify(r.body));
    }
  } finally {await app?.close(); await runtime?.end(); await owner.end();}
});

// ── Utilidades ─────────────────────────────────────────────────────────────────────────────────────────────────────
const cabeceras = s => ({cookie: `innovatech_session=${s.token}`, origin: config.origin, 'x-csrf-token': s.csrf});
const gate = () => {
  let open, reached;
  const opened = new Promise(r => open = r), arrived = new Promise(r => reached = r);
  return {opened, arrived, reach: () => reached(), open: () => open()};
};
// Respuesta cruda (inject) para comparar replays byte a byte, como el contrato heredado.
const recibir = (s, key, payload) => app.inject({method: 'POST', url: '/api/v1/inventario/recepciones', headers: {...cabeceras(s), 'idempotency-key': key},
  payload: {contract_version: '1', warehouse_id: W, reference: 'REMISIÓN SINTÉTICA 001', ...payload}});
const get = (s, url) => app.inject({method: 'GET', url, headers: s ? cabeceras(s) : {}});
const cerrar = (s, key, reason = 'Respuesta perdida; se cierra la clave sin recibir') => app.inject({method: 'POST', url: `/api/v1/inventario/recepciones/intenciones/${key}/cerrar`,
  headers: cabeceras(s), payload: {contract_version: '1', reason}});
const surtir = (key, payload, s = S.rec) => app.inject({method: 'POST', url: '/api/v1/inventario/surtidos', headers: {...cabeceras(s), 'idempotency-key': key},
  payload: {contract_version: '1', warehouse_id: W, ...payload}});
const newLot = (sku, code, expires_at = '2099-12-31', quantity = '10') => ({sku_id: sku.skuId ?? sku, new_lot: {code, expires_at}, quantity});
const oldLot = (sku, lot, quantity = '10') => ({sku_id: sku.skuId ?? sku, lot_id: lot.id, quantity});
const onHand = async (lotId, warehouse = W) => (await owner.query("SELECT coalesce((SELECT on_hand::text FROM stock_balances WHERE laboratory_id=$1 AND lot_id=$2 AND warehouse_id=$3),'none') AS v",
  [lab, lotId, warehouse])).rows[0].v;
const movementsOf = async (actor, key) => (await owner.query(`SELECT lot_id,quantity::text AS q,movement_type,order_id FROM stock_movements
  WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3 ORDER BY lot_id`, [lab, actor.user, key])).rows;
const operationOf = async (actor, key) => (await owner.query('SELECT status,result FROM operations WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3', [lab, actor.user, key])).rows[0];
const receptionOf = async (actor, key) => (await owner.query('SELECT id,reference FROM stock_receptions WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3', [lab, actor.user, key])).rows[0];
const lotByCode = async (skuId, code) => (await owner.query('SELECT id,expires_at::text AS expires_at FROM stock_lots WHERE laboratory_id=$1 AND sku_id=$2 AND code=$3', [lab, skuId, code])).rows;
const reservaDe = async id => (await owner.query('SELECT status,fulfilled::text AS f FROM stock_reservations WHERE laboratory_id=$1 AND id=$2', [lab, id])).rows[0];

// Artículo propio por el comando real (Almacén tiene inventario.configurar).
async function articulo({active = true} = {}) {
  const code = codigo('SKU-RC');
  const r = await http.post(S.rec, '/api/v1/inventario/articulos', {code, name: `Material fixture recepción ${sufijo} · SINTÉTICO`, unit: 'g', active});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return {skuId: r.body.sku_id, code};
}
// Bodega única: la API ya no crea almacenes; el fixture es un almacén heredado (como los que deja una instalación anterior).
async function almacen({active = true} = {}) {
  const id = await almacenHeredado(codigo('ALM-RC'));
  if (!active) await owner.query('UPDATE warehouses SET active=false WHERE laboratory_id=$1 AND id=$2', [lab, id]);
  return id;
}
// Lote existente SIN existencia: solo la fila del lote (fixture del propietario, sin movimientos, no toca el libro mayor). La
// recepción real siempre crea el lote con su movimiento y nunca sin fecha.
async function loteSinExistencia(skuId, expiresAt = '2099-12-31', code = null) {
  const id = randomUUID();
  code ??= 'LOTE-RC-' + id.slice(0, 8);
  await owner.query('INSERT INTO stock_lots(laboratory_id,id,sku_id,code,expires_at) VALUES($1,$2,$3,$4,$5::date)', [lab, id, skuId, code, expiresAt]);
  return {id, code};
}
// Lote CON existencia: por la recepción real.
async function loteConExistencia(sku, quantity, {expires = '2099-12-31', warehouse = W} = {}) {
  const code = codigo('LOTE-RC');
  const r = await recibir(S.rec, randomUUID(), {warehouse_id: warehouse, reference: `FIXTURE RECEPCIÓN ${sufijo}`, lines: [newLot(sku, code, expires, quantity)]});
  assert.equal(r.statusCode, 201, r.body);
  return {id: r.json().lines[0].lot_id, code};
}
// Lote vencido con existencia: la recepción real con la fecha del laboratorio anterior al vencimiento (costura clock).
async function loteVencidoConExistencia(sku, expires, quantity, laboratorio) {
  hooks.clock = () => laboratorio;
  try {return await loteConExistencia(sku, quantity, {expires});} finally {hooks.clock = null;}
}
// Orden real con demanda del artículo propio (porPieza por pieza; trabajo de 1 pieza): receta publicada con el comando real,
// alta v2, aprobación (D1) y procesamiento del evento. Devuelve la orden y sus reservas de ese artículo.
async function reservar(sku, porPieza) {
  const actual = (await http.get(S.coordinador, `/api/v1/produccion/recetas/${variante.id}`)).body;
  const p = await http.post(S.coordinador, `/api/v1/produccion/recetas/${variante.id}`, {expected_version: actual.recipe_version,
    reason: `Material de la prueba de recepción ${sufijo}`, notes: null, lines: [{sku_id: sku.skuId, quantity: porPieza}]});
  assert.equal(p.status, 201, JSON.stringify(p.body));
  const o = await capturarOrden(http, S.recepcion, {variant: VARIANTE, quantity: '1', patient: `Paciente recepción ${sufijo}-${++seq} · SINTÉTICO`});
  await aprobarOrden(http, S.coordinador, o.orderId);
  const t = await procesarEventos(runtime, o.orderId);
  assert.ok(t.published >= 1, JSON.stringify(t));
  const rs = (await owner.query('SELECT id,status FROM stock_reservations WHERE laboratory_id=$1 AND order_id=$2 AND sku_id=$3 ORDER BY id', [lab, o.orderId, sku.skuId])).rows;
  assert.equal(rs.length, 1, 'una reserva del artículo propio');
  return {order_id: o.orderId, rs};
}
// Dónde espera la segunda petición de una carrera (TRX-04), según el protocolo de recepcion.js y surtido.js: en la clave de
// inventario del artículo (stock_key_lock, consultivo); quien crea el MISMO lote, en el índice único de stock_lots (a que
// confirme la primera); el cierre de una clave en curso, o un reintento de ella, en el bloqueo de intención de esa clave.
const EN_CLAVE_INVENTARIO = {sentencia: /^SELECT stock_key_lock\(/, tabla: 'advisory'};
const EN_LOTE = {sentencia: /^INSERT INTO stock_lots\(/, evento: 'transactionid'};
const EN_CIERRE = {sentencia: /^SELECT public\.intent_key_lock\(/, tabla: 'advisory'};
const EN_CLAVE_OPERACION = {sentencia: /^INSERT INTO operations\(/, tabla: 'advisory'};
// Carrera: `primera` se detiene tras su primer movimiento (con bloqueos tomados) mediante `slot`; cada una de las `siguientes`,
// siempre con OTRA sesión (con la misma esperaría en `sessions` y correría en serie), debe quedar esperando un bloqueo cuyo
// bloqueador es exactamente el pid de la primera, en el candado de negocio `espera`.
async function carrera(slot, primera, siguientes, espera, que) {
  const g = gate();
  let armed = true, pid = null;
  hooks[slot] = async ({client, index}) => {
    if (armed && index === 1) {armed = false; pid = (await client.query('SELECT pg_backend_pid() AS pid')).rows[0].pid; g.reach(); await g.opened;}
  };
  try {
    const p1 = primera();
    await Promise.race([g.arrived, p1.then(r => {throw new Error(`la primera petición terminó sin detenerse: ${r.statusCode} ${r.body}`);})]);
    const resto = siguientes.map(f => f());
    const esperas = await esperarBloqueadas(e => e.por.includes(pid), {n: resto.length, ms: 5000, que: 'peticiones bloqueadas por la primera'});
    for (const e of esperas) {
      assert.notEqual(e.pid, pid);
      afirmarEsperaEn(e, espera, que);
    }
    g.open();
    return await Promise.all([p1, ...resto]);
  } finally {g.open(); hooks[slot] = null;}
}
const race = (slot, first, second, espera) => carrera(slot, first, [second], espera, 'la segunda petición');
// Reintento concurrente de la MISMA operación: n sesiones del mismo usuario (la clave es por usuario); las n−1 que llegan
// después esperan el bloqueo de intención de la clave mientras la primera está detenida.
async function replayConcurrente(n, enviar) {
  const sesiones = [S.rec, S.rec2];
  while (sesiones.length < n) sesiones.push({...(await sesion('almacen')), name: S.rec.name});
  return carrera('after', () => enviar(sesiones[0]), sesiones.slice(1).map(s => () => enviar(s)), EN_CLAVE_OPERACION, 'el reintento');
}
// D1: SKU por el comando real o, si el código excede lo que admite el comando, fixture del propietario.
async function skuComando(code) {
  const r = await http.post(S.rec, '/api/v1/inventario/articulos', {code, name: 'Material fixture D1 · SINTÉTICO', unit: 'g'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return {id: r.body.sku_id, code};
}
async function skuPropietario(code) {
  const id = randomUUID();
  await owner.query("INSERT INTO skus(laboratory_id,id,code,display_name,unit,synthetic) VALUES($1,$2,$3,'Material fixture D1 · SINTÉTICO','g',true)", [lab, id, code]);
  return {id, code};
}
function pad(prefix, len, fill) {let s = prefix, i = 0; while (s.length < len) s += fill[i++ % fill.length]; return s;}

// ── R01–R18 · Recepción ────────────────────────────────────────────────────────────────────────────────────────────
test('R01 recepción correcta con lote nuevo y lote existente: movimientos positivos, saldos por el libro mayor y comprobante exacto', async () => {
  const s = await articulo();
  const old = await loteSinExistencia(s.skuId, '2099-06-30');
  const key = randomUUID(), code = 'NUEVO-' + key.slice(0, 8);
  const r = await recibir(S.rec, key, {reference: 'REMISIÓN SINTÉTICA R01', lines: [newLot(s, code, '2099-12-31', '12.5'), oldLot(s, old, '7')]});
  assert.equal(r.statusCode, 201, r.body);
  const [created] = await lotByCode(s.skuId, code);
  assert.equal(created.expires_at, '2099-12-31');
  const body = r.json();
  assert.equal(body.operation_id, key); assert.equal(body.reference, 'REMISIÓN SINTÉTICA R01'); assert.equal(body.warehouse_id, W);
  assert.deepEqual(body.lines.map(l => [l.lot_id, l.lot_code, l.lot_created, l.quantity, l.unit]).sort(), [[created.id, code, true, '12.5000', 'g'], [old.id, old.code, false, '7.0000', 'g']].sort());
  assert.deepEqual(await movementsOf(S.rec, key), [{lot_id: created.id, q: '12.5000', movement_type: 'recepcion', order_id: null},
    {lot_id: old.id, q: '7.0000', movement_type: 'recepcion', order_id: null}].sort((a, b) => (a.lot_id < b.lot_id ? -1 : 1)));
  assert.equal(await onHand(created.id), '12.5000'); assert.equal(await onHand(old.id), '7.0000');
  const header = await receptionOf(S.rec, key);
  assert.equal(header.id, body.reception_id);
  // Recuperación propia y comprobante compartido coinciden con lo persistido.
  const own = await get(S.rec, `/api/v1/inventario/recepciones/intenciones/${key}`);
  assert.equal(own.statusCode, 200, own.body); assert.equal(own.json().status, 'confirmed');
  const shared = await get(S.reader, `/api/v1/inventario/recepciones/${body.reception_id}`);
  assert.equal(shared.statusCode, 200, shared.body);
  const receipt = shared.json().receipt;
  assert.deepEqual(own.json().receipt, receipt);
  assert.deepEqual(Object.keys(receipt).sort(), ['actor', 'lab_date', 'lines', 'operation_id', 'received_at', 'reception_id', 'reference', 'warehouse']);
  assert.deepEqual([receipt.reception_id, receipt.operation_id, receipt.actor.user_id, receipt.actor.display_name, receipt.reference, receipt.warehouse.warehouse_id],
    [body.reception_id, key, S.rec.user, S.rec.name, 'REMISIÓN SINTÉTICA R01', W]);
  assert.deepEqual(receipt.lines.map(l => [l.sku_code, l.lot_code, l.lot_expires_at, l.lot_created, l.quantity, l.unit]).sort(),
    [[s.code, code, '2099-12-31', true, '12.5000', 'g'], [s.code, old.code, '2099-06-30', false, '7.0000', 'g']].sort());
  assert.ok(!/request_hash|csrf|token/.test(shared.body));
});

test('R02 sin permiso de recibir (aunque surta o lea) o sin sesión: rechazo sin efectos', async () => {
  const s = await articulo();
  for (const [name, who] of [['crea órdenes y surte', S.plain], ['solo lectura', S.reader]]) {
    const key = randomUUID(), code = 'DENEGADO-' + key.slice(0, 8);
    const r = await recibir(who, key, {lines: [newLot(s, code)]});
    assert.equal(r.statusCode, 403, name + ': ' + r.body); assert.equal(r.json().code, 'NO_AUTORIZADO');
    assert.equal(await operationOf(who, key), undefined); assert.deepEqual(await lotByCode(s.skuId, code), []);
  }
  const anon = await app.inject({method: 'POST', url: '/api/v1/inventario/recepciones', headers: {origin: config.origin, 'idempotency-key': randomUUID()},
    payload: {contract_version: '1', warehouse_id: W, reference: 'X', lines: [newLot(s, 'ANON-1')]}});
  assert.equal(anon.statusCode, 401); assert.deepEqual(await lotByCode(s.skuId, 'ANON-1'), []);
});

test('R03 SKU, lote o almacén incompatibles se rechazan como rechazo terminal sin efectos', async () => {
  const a = await articulo(), b = await articulo(), inactivo = await articulo({active: false});
  const lotB = await loteSinExistencia(b.skuId), lotA = await loteSinExistencia(a.skuId);
  const inactive = await almacen({active: false});
  const cases = [
    ['lote de otro SKU', {lines: [{sku_id: a.skuId, lot_id: lotB.id, quantity: '1'}]}, /no pertenece al SKU/],
    ['lote inexistente', {lines: [{sku_id: a.skuId, lot_id: randomUUID(), quantity: '1'}]}, /inexistente/],
    ['SKU inexistente', {lines: [newLot(randomUUID(), 'X-1')]}, /SKU .* inexistente/],
    ['SKU inactivo', {lines: [newLot(inactivo, 'X-4')]}, /SKU .* inexistente o inactivo/],
    ['almacén inactivo', {warehouse_id: inactive, lines: [newLot(a, 'X-2')]}, /almacén .* inexistente o inactivo/],
    ['almacén inexistente', {warehouse_id: randomUUID(), lines: [newLot(a, 'X-3')]}, /almacén/],
    ['misma posición dos veces', {lines: [oldLot(a, lotA, '1'), newLot(a, lotA.code, '2099-12-31', '1')]}, /aparece dos veces|vencimiento/],
  ];
  for (const [name, payload, re] of cases) {
    const key = randomUUID();
    const r = await recibir(S.rec, key, payload);
    assert.ok([422, 409].includes(r.statusCode), name + ': ' + r.body); assert.match(r.json().message, re, name);
    const op = await operationOf(S.rec, key);
    assert.equal(op.status, 'rejected', name);
    assert.deepEqual(await movementsOf(S.rec, key), [], name); assert.equal(await receptionOf(S.rec, key), undefined, name);
  }
  assert.equal(await onHand(lotA.id), 'none');
});

test('R04 cantidades inválidas y campos no admitidos se rechazan antes de escribir', async () => {
  const s = await articulo();
  for (const q of ['0', '0.0000', '-1', '1e3', '1.00001', '12345678901', '.5', '']) {
    const key = randomUUID();
    const r = await recibir(S.rec, key, {lines: [newLot(s, 'Q-' + key.slice(0, 8), '2099-12-31', q)]});
    assert.equal(r.statusCode, 422, q + ': ' + r.body); assert.equal(r.json().code, 'RECEPCION_INCONSISTENTE'); assert.equal(await operationOf(S.rec, key), undefined);
  }
  const base = {lines: [newLot(s, 'CAMPOS-1')]};
  for (const [name, payload] of [['cantidad numérica', {lines: [{...newLot(s, 'N-1'), quantity: 5}]}], ['actor', {...base, actor_id: S.rec.user}], ['laboratorio', {...base, laboratory_id: lab}],
    ['unidad en línea', {lines: [{...newLot(s, 'U-1'), unit: 'g'}]}], ['orden', {...base, order_id: randomUUID()}], ['saldo', {lines: [{...newLot(s, 'S-1'), on_hand: '10'}]}],
    ['referencia vacía', {...base, reference: '   '}], ['sin referencia', {lines: base.lines, reference: undefined}], ['código con espacios', {lines: [newLot(s, 'CON ESPACIO')]}],
    ['lote y alta a la vez', {lines: [{...newLot(s, 'AMBOS'), lot_id: randomUUID()}]}], ['fecha inválida', {lines: [newLot(s, 'F-1', '2099-02-30')]}],
    ['demasiadas líneas', {lines: Array.from({length: 101}, (_, i) => newLot(s, 'L-' + i))}], ['sin líneas', {lines: []}]]) {
    const key = randomUUID();
    const r = await recibir(S.rec, key, payload);
    assert.equal(r.statusCode, 400, name + ': ' + r.body); assert.equal(await operationOf(S.rec, key), undefined, name);
  }
  const dup = await recibir(S.rec, randomUUID(), {lines: [newLot(s, 'DUP-1'), newLot(s, 'DUP-1')]});
  assert.equal(dup.statusCode, 422); assert.match(dup.json().message, /línea repetida/);
  assert.deepEqual(await lotByCode(s.skuId, 'CAMPOS-1'), []);
});

test('R05 vencimiento: solo lotes vigentes con fecha; reutilización del código y rechazo de un vencimiento distinto', async () => {
  const s = await articulo();
  const expired = await loteSinExistencia(s.skuId, '2020-01-01'), undated = await loteSinExistencia(s.skuId, null);
  for (const [lot, re] of [[expired, /vencido el 1 ene 2020/], [undated, /sin fecha de vencimiento/]]) {
    const r = await recibir(S.rec, randomUUID(), {lines: [oldLot(s, lot, '1')]});
    assert.equal(r.statusCode, 409, r.body); assert.equal(r.json().code, 'LOTE_NO_ELEGIBLE'); assert.match(r.json().message, re); assert.equal(await onHand(lot.id), 'none');
  }
  const past = await recibir(S.rec, randomUUID(), {lines: [newLot(s, 'PASADO-1', '2021-05-05')]});
  assert.equal(past.statusCode, 409); assert.equal(past.json().code, 'LOTE_NO_ELEGIBLE'); assert.deepEqual(await lotByCode(s.skuId, 'PASADO-1'), [], 'el lote vencido no se crea');
  hooks.clock = () => '2026-09-30T18:00:00Z'; // 12:00 en America/Mexico_City → 2026-09-30
  try {
    const today = await recibir(S.rec, randomUUID(), {lines: [newLot(s, 'HOY-1', '2026-09-30', '3')]});
    assert.equal(today.statusCode, 201, today.body);
    hooks.clock = () => '2026-10-01T18:00:00Z';
    const tomorrow = await recibir(S.rec, randomUUID(), {lines: [newLot(s, 'HOY-1', '2026-09-30', '3')]});
    assert.equal(tomorrow.statusCode, 409, tomorrow.body); assert.equal(tomorrow.json().code, 'LOTE_NO_ELEGIBLE');
  } finally {hooks.clock = null;}
  const [hoy] = await lotByCode(s.skuId, 'HOY-1');
  assert.equal(await onHand(hoy.id), '3.0000');
  // Mismo código y mismo vencimiento: reutiliza la identidad. Otro vencimiento: LOTE_INCOMPATIBLE sin cambios.
  assert.equal((await recibir(S.rec, randomUUID(), {lines: [newLot(s, 'REUSO-1', '2099-01-01', '2')]})).statusCode, 201);
  const reuse = await recibir(S.rec, randomUUID(), {lines: [newLot(s, 'REUSO-1', '2099-01-01', '3')]});
  assert.equal(reuse.statusCode, 201); assert.equal(reuse.json().lines[0].lot_created, false);
  const clash = await recibir(S.rec, randomUUID(), {lines: [newLot(s, 'REUSO-1', '2098-01-01', '4')]});
  assert.equal(clash.statusCode, 409); assert.equal(clash.json().code, 'LOTE_INCOMPATIBLE'); assert.match(clash.json().message, /vencimiento 1 ene 2099, no 1 ene 2098/);
  const lots = await lotByCode(s.skuId, 'REUSO-1');
  assert.equal(lots.length, 1); assert.equal(lots[0].expires_at, '2099-01-01'); assert.equal(await onHand(lots[0].id), '5.0000');
});

test('R06 y R07 replay secuencial y ocho concurrentes: un único efecto; misma clave con otro payload se rechaza', async () => {
  const s = await articulo();
  const key = randomUUID(), payload = {lines: [newLot(s, 'REPLAY-' + key.slice(0, 8), '2099-12-31', '4')]};
  // Ocho sesiones del mismo usuario (TRX-04): la primera se detiene con la clave reservada y las otras siete esperan esa clave.
  const rs = await replayConcurrente(8, s2 => recibir(s2, key, payload));
  assert.equal(rs.length, 8);
  for (const r of rs) assert.equal(r.statusCode, 201, r.body);
  assert.equal(new Set(rs.map(r => r.body)).size, 1);
  const again = await recibir(S.rec, key, payload);
  assert.equal(again.body, rs[0].body);
  assert.equal((await movementsOf(S.rec, key)).length, 1);
  const [lot] = await lotByCode(s.skuId, payload.lines[0].new_lot.code);
  assert.equal(await onHand(lot.id), '4.0000');
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM stock_receptions WHERE laboratory_id=$1 AND operation_id=$2', [lab, key])).rows[0].n, 1);
  const other = await recibir(S.rec, key, {lines: [{...payload.lines[0], quantity: '5'}]});
  assert.equal(other.statusCode, 409); assert.equal(other.json().code, 'OPERACION_REUTILIZADA');
  assert.equal(await onHand(lot.id), '4.0000');
});

test('R08 dos actores con la misma clave: operaciones distintas y comprobantes sin confusión', async () => {
  const s = await articulo();
  const key = randomUUID();
  const a = await recibir(S.rec, key, {reference: 'REMISIÓN A', lines: [newLot(s, 'ACTOR-A', '2099-12-31', '1')]});
  const b = await recibir(S.bob, key, {reference: 'REMISIÓN B', lines: [newLot(s, 'ACTOR-B', '2099-12-31', '2')]});
  assert.equal(a.statusCode, 201, a.body); assert.equal(b.statusCode, 201, b.body); assert.notEqual(a.json().reception_id, b.json().reception_id);
  for (let i = 0; i < 2; i++) {
    const ra = (await get(S.rec, `/api/v1/inventario/recepciones/intenciones/${key}`)).json().receipt;
    const rb = (await get(S.bob, `/api/v1/inventario/recepciones/intenciones/${key}`)).json().receipt;
    assert.deepEqual([ra.reception_id, ra.actor.user_id, ra.reference, ra.lines.map(l => l.quantity)], [a.json().reception_id, S.rec.user, 'REMISIÓN A', ['1.0000']]);
    assert.deepEqual([rb.reception_id, rb.actor.user_id, rb.reference, rb.lines.map(l => l.quantity)], [b.json().reception_id, S.bob.user, 'REMISIÓN B', ['2.0000']]);
  }
  const none = await get(S.recOnly, `/api/v1/inventario/recepciones/intenciones/${key}`);
  assert.equal(none.statusCode, 202); assert.equal(none.json().status, 'unknown'); assert.ok(!none.body.includes('REMISIÓN'));
});

test('R09 fallo tras el primer movimiento: rollback de toda la recepción, incluido el lote creado', async () => {
  const s = await articulo();
  const old = await loteConExistencia(s, '5');
  const key = randomUUID(), code = 'ROLLBACK-' + key.slice(0, 8);
  hooks.after = ({index}) => {if (index === 1) throw new Error('fallo sintético tras el primer movimiento');};
  try {assert.equal((await recibir(S.rec, key, {lines: [newLot(s, code, '2099-12-31', '3'), oldLot(s, old, '2')]})).statusCode, 503);} finally {hooks.after = null;}
  assert.deepEqual(await movementsOf(S.rec, key), []); assert.equal(await receptionOf(S.rec, key), undefined); assert.equal(await operationOf(S.rec, key), undefined);
  assert.deepEqual(await lotByCode(s.skuId, code), []); assert.equal(await onHand(old.id), '5.0000');
  const retry = await recibir(S.rec, key, {lines: [newLot(s, code, '2099-12-31', '3'), oldLot(s, old, '2')]});
  assert.equal(retry.statusCode, 201, retry.body); assert.equal(await onHand(old.id), '7.0000');
});

test('R10 dos primeras recepciones concurrentes sobre una posición sin saldo previo', async () => {
  const s = await articulo();
  const lot = await loteSinExistencia(s.skuId);
  assert.equal(await onHand(lot.id), 'none');
  const [r1, r2] = await race('after', () => recibir(S.rec, randomUUID(), {lines: [oldLot(s, lot, '3')]}), () => recibir(S.bob, randomUUID(), {lines: [oldLot(s, lot, '4')]}),
    EN_CLAVE_INVENTARIO);
  assert.equal(r1.statusCode, 201, r1.body); assert.equal(r2.statusCode, 201, r2.body); assert.equal(await onHand(lot.id), '7.0000');
  assert.equal((await owner.query("SELECT count(*)::int AS n FROM stock_movements WHERE laboratory_id=$1 AND lot_id=$2 AND movement_type='recepcion'", [lab, lot.id])).rows[0].n, 2);
});

test('R11 recepciones concurrentes al mismo lote y almacén con saldo previo, y lotes múltiples en orden inverso', async () => {
  const s = await articulo(), t = await articulo();
  const a = await loteConExistencia(s, '10'), b = await loteConExistencia(t, '10');
  const [r1, r2] = await race('after', () => recibir(S.rec, randomUUID(), {lines: [oldLot(s, a, '1')]}), () => recibir(S.bob, randomUUID(), {lines: [oldLot(s, a, '2')]}),
    EN_CLAVE_INVENTARIO);
  assert.equal(r1.statusCode, 201); assert.equal(r2.statusCode, 201); assert.equal(await onHand(a.id), '13.0000');
  const [x, y] = await race('after', () => recibir(S.rec, randomUUID(), {lines: [oldLot(s, a, '1'), oldLot(t, b, '1')]}),
    () => recibir(S.bob, randomUUID(), {lines: [oldLot(t, b, '2'), oldLot(s, a, '2')]}), EN_CLAVE_INVENTARIO);
  assert.equal(x.statusCode, 201, x.body); assert.equal(y.statusCode, 201, y.body); assert.equal(await onHand(a.id), '16.0000'); assert.equal(await onHand(b.id), '13.0000');
});

test('R12 y R18 recepción concurrente con surtido: resultados según el orden de confirmación; la faltante cubierta por la recepción pasa a reservada', async () => {
  // A) La recepción confirma primero: la faltante puede surtirse después con la existencia libre nueva.
  const s = await articulo();
  const lot = await loteSinExistencia(s.skuId);
  const o = await reservar(s, '5');
  assert.equal(o.rs[0].status, 'faltante');
  const [rr, ri] = await race('after', () => recibir(S.rec, randomUUID(), {lines: [oldLot(s, lot, '10')]}),
    () => surtir(randomUUID(), {order_id: o.order_id, lines: [{reservation_id: o.rs[0].id, lot_id: lot.id, quantity: '5'}]}, S.rec2), EN_CLAVE_INVENTARIO);
  assert.equal(rr.statusCode, 201, rr.body); assert.equal(ri.statusCode, 201, ri.body); assert.equal(await onHand(lot.id), '5.0000');
  assert.deepEqual(await reservaDe(o.rs[0].id), {status: 'surtida', f: '5.0000'});
  // B) El surtido confirma primero con existencia previa; la recepción espera y se suma después.
  const t = await articulo();
  const lot2 = await loteConExistencia(t, '5');
  const o2 = await reservar(t, '5');
  assert.equal(o2.rs[0].status, 'reservada');
  const [si, sr] = await race('issue', () => surtir(randomUUID(), {order_id: o2.order_id, lines: [{reservation_id: o2.rs[0].id, lot_id: lot2.id, quantity: '5'}]}),
    () => recibir(S.rec2, randomUUID(), {lines: [oldLot(t, lot2, '10')]}), EN_CLAVE_INVENTARIO);
  assert.equal(si.statusCode, 201, si.body); assert.equal(sr.statusCode, 201, sr.body); assert.equal(await onHand(lot2.id), '10.0000');
  // R18 (cambiada por David, 2026-12-07): una recepción sin surtido que cubre la faltante la pasa sola a reservada.
  const u = await articulo();
  const o3 = await reservar(u, '5');
  assert.equal(o3.rs[0].status, 'faltante');
  assert.equal((await recibir(S.rec, randomUUID(), {lines: [newLot(u, 'R18-' + o3.order_id.slice(0, 8), '2099-12-31', '50')]})).statusCode, 201);
  assert.deepEqual(await reservaDe(o3.rs[0].id), {status: 'reservada', f: '0.0000'}, 'sin surtir, pero ya protegida por la entrada');
});

test('R13 creación concurrente del mismo lote en almacenes distintos: una identidad; un vencimiento discrepante se rechaza', async () => {
  const s = await articulo();
  const w2 = await almacen();
  const code = 'CONC-' + randomUUID().slice(0, 8);
  const [r1, r2] = await race('after', () => recibir(S.rec, randomUUID(), {lines: [newLot(s, code, '2099-12-31', '1')]}),
    () => recibir(S.bob, randomUUID(), {warehouse_id: w2, lines: [newLot(s, code, '2099-12-31', '2')]}), EN_LOTE);
  assert.equal(r1.statusCode, 201, r1.body); assert.equal(r2.statusCode, 201, r2.body);
  const lots = await lotByCode(s.skuId, code);
  assert.equal(lots.length, 1);
  assert.deepEqual([r1.json().lines[0].lot_created, r2.json().lines[0].lot_created], [true, false]);
  assert.deepEqual([r1.json().lines[0].lot_id, r2.json().lines[0].lot_id], [lots[0].id, lots[0].id]);
  assert.equal(await onHand(lots[0].id, W), '1.0000'); assert.equal(await onHand(lots[0].id, w2), '2.0000');
  const code2 = 'CONC-' + randomUUID().slice(0, 8);
  const [c1, c2] = await race('after', () => recibir(S.rec, randomUUID(), {lines: [newLot(s, code2, '2099-12-31', '1')]}),
    () => recibir(S.bob, randomUUID(), {warehouse_id: w2, lines: [newLot(s, code2, '2098-06-30', '2')]}), EN_LOTE);
  assert.equal(c1.statusCode, 201, c1.body); assert.equal(c2.statusCode, 409, c2.body); assert.equal(c2.json().code, 'LOTE_INCOMPATIBLE');
  const l2 = await lotByCode(s.skuId, code2);
  assert.deepEqual(l2.map(l => l.expires_at), ['2099-12-31']); assert.equal(await onHand(l2[0].id, w2), 'none');
});

test('R14 un saldo por encima de numeric(14,4) se rechaza explícitamente sin efectos parciales', async () => {
  const s = await articulo();
  const big = await loteConExistencia(s, '9999999999'), small = await loteConExistencia(s, '1');
  assert.equal(await onHand(big.id), '9999999999.0000');
  const key = randomUUID();
  const r = await recibir(S.rec, key, {lines: [oldLot(s, small, '5'), oldLot(s, big, '1')]});
  assert.equal(r.statusCode, 409, r.body); assert.equal(r.json().code, 'CAPACIDAD_EXCEDIDA'); assert.match(r.json().message, /10000000000\.0000/);
  assert.equal((await operationOf(S.rec, key)).status, 'rejected'); assert.deepEqual(await movementsOf(S.rec, key), []);
  assert.equal(await onHand(big.id), '9999999999.0000'); assert.equal(await onHand(small.id), '1.0000');
  const edge = await recibir(S.rec, randomUUID(), {lines: [oldLot(s, big, '0.9999')]});
  assert.equal(edge.statusCode, 201, edge.body); assert.equal(await onHand(big.id), '9999999999.9999');
});

test('R15 y R16 el comprobante no cambia con movimientos posteriores; historial paginado sin duplicados ni saltos', async () => {
  const s = await articulo();
  const key = randomUUID(), code = 'HIST-' + key.slice(0, 8);
  const first = await recibir(S.rec, key, {reference: 'REMISIÓN HISTORIAL', lines: [newLot(s, code, '2099-12-31', '10')]});
  assert.equal(first.statusCode, 201);
  const id = first.json().reception_id;
  const before = (await get(S.reader, `/api/v1/inventario/recepciones/${id}`)).json();
  const [lot] = await lotByCode(s.skuId, code);
  for (const q of ['1', '2', '3']) assert.equal((await recibir(S.rec, randomUUID(), {lines: [newLot(s, code, '2099-12-31', q)]})).statusCode, 201);
  const o = await reservar(s, '2');
  assert.equal((await surtir(randomUUID(), {order_id: o.order_id, lines: [{reservation_id: o.rs[0].id, lot_id: lot.id, quantity: '2'}]})).statusCode, 201);
  assert.deepEqual((await get(S.reader, `/api/v1/inventario/recepciones/${id}`)).json(), before, 'el comprobante histórico no cambia');
  const seen = [];
  let cursor = null, pages = 0;
  do {
    const r = await get(S.reader, `/api/v1/inventario/movimientos?lot_id=${lot.id}&limit=2${cursor ? `&cursor=${cursor}` : ''}`);
    assert.equal(r.statusCode, 200, r.body);
    seen.push(...r.json().items); cursor = r.json().next_cursor; assert.ok(++pages <= 4);
  } while (cursor);
  assert.equal(seen.length, 5); assert.equal(new Set(seen.map(m => m.movement_id)).size, 5);
  const all = (await owner.query('SELECT id FROM stock_movements WHERE laboratory_id=$1 AND lot_id=$2 ORDER BY created_at DESC,id DESC', [lab, lot.id])).rows.map(r => r.id);
  assert.deepEqual(seen.map(m => m.movement_id), all, 'mismo conjunto y mismo orden que la base');
  assert.deepEqual(seen.map(m => [m.direction, m.movement_type, m.quantity]), [['salida', 'surtido', '-2.0000'], ['entrada', 'recepcion', '3.0000'], ['entrada', 'recepcion', '2.0000'],
    ['entrada', 'recepcion', '1.0000'], ['entrada', 'recepcion', '10.0000']]);
  assert.equal(seen[4].reference, 'REMISIÓN HISTORIAL'); assert.equal(seen[0].order_id, o.order_id);
  const future = await get(S.reader, `/api/v1/inventario/movimientos?lot_id=${lot.id}&desde=2099-01-01T00:00:00Z`);
  assert.deepEqual(future.json().items, []);
});

test('R17 recuperación de respuesta perdida y cierre seguro sin payload, incluida la petición tardía y la carrera cierre-ejecución', async () => {
  const s = await articulo();
  // Confirmada: la recuperación devuelve el comprobante y el cierre no la cancela.
  const done = randomUUID();
  assert.equal((await recibir(S.rec, done, {lines: [newLot(s, 'REC-' + done.slice(0, 8))]})).statusCode, 201);
  const closeDone = await cerrar(S.rec, done);
  assert.equal(closeDone.statusCode, 200); assert.equal(closeDone.json().status, 'confirmed');
  assert.equal((await get(S.rec, `/api/v1/inventario/recepciones/intenciones/${done}`)).json().status, 'confirmed');
  // Desconocida: se cierra; la petición tardía queda rechazada y sin efectos; el cierre es idempotente.
  const lost = randomUUID(), code = 'TARDIA-' + lost.slice(0, 8);
  const unknown = await get(S.rec, `/api/v1/inventario/recepciones/intenciones/${lost}`);
  assert.equal(unknown.statusCode, 202); assert.equal(unknown.json().status, 'unknown');
  const closed = await cerrar(S.rec, lost);
  assert.equal(closed.statusCode, 200, closed.body); assert.equal(closed.json().status, 'closed');
  assert.equal((await cerrar(S.rec, lost)).json().closed_at, closed.json().closed_at);
  const late = await recibir(S.rec, lost, {lines: [newLot(s, code)]});
  assert.equal(late.statusCode, 409, late.body); assert.equal(late.json().code, 'OPERACION_CERRADA');
  assert.deepEqual(await lotByCode(s.skuId, code), []); assert.deepEqual(await movementsOf(S.rec, lost), []);
  assert.equal((await get(S.rec, `/api/v1/inventario/recepciones/intenciones/${lost}`)).json().status, 'closed');
  // El cierre de un actor no afecta la misma clave de otro.
  assert.equal((await recibir(S.bob, lost, {lines: [newLot(s, 'BOB-' + lost.slice(0, 8))]})).statusCode, 201);
  // Sin permiso no se cierra.
  assert.equal((await cerrar(S.reader, randomUUID())).statusCode, 403);
  // Carrera: la recepción en curso tiene la clave; el cierre espera ese bloqueo y encuentra la recepción confirmada.
  const racing = randomUUID();
  // El cierre, con otra sesión del mismo usuario (la clave es por usuario), espera el bloqueo de intención de esa clave.
  const [posted, closing] = await race('after', () => recibir(S.rec, racing, {lines: [newLot(s, 'CARRERA-' + racing.slice(0, 8))]}), () => cerrar(S.rec2, racing),
    EN_CIERRE);
  assert.equal(posted.statusCode, 201, posted.body); assert.equal(closing.statusCode, 200, closing.body); assert.equal(closing.json().status, 'confirmed');
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM recepcion_intent_closures WHERE laboratory_id=$1 AND operation_id=$2', [lab, racing])).rows[0].n, 0);
  // La otra dirección: el cierre confirma primero dentro de su transacción (el mismo SQL del cierre, con el rol del runtime) y la
  // petición espera y se rechaza.
  const second = randomUUID();
  const c = await runtime.connect();
  try {
    await c.query('BEGIN');
    await c.query('SELECT public.intent_key_lock($1,$2,$3)', [lab, S.rec.user, second]);
    await c.query("INSERT INTO recepcion_intent_closures(laboratory_id,actor_id,operation_id,reason) VALUES($1,$2,$3,'cierre manual en transacción')", [lab, S.rec.user, second]);
    const pid = (await c.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
    const posting = recibir(S.rec, second, {lines: [newLot(s, 'ESPERA-' + second.slice(0, 8))]});
    const [espera] = await esperarBloqueadas(e => e.por.includes(pid), {ms: 5000, que: 'recepción bloqueada por el cierre'});
    afirmarEsperaEn(espera, EN_CLAVE_OPERACION, 'la recepción');
    await c.query('COMMIT');
    const r = await posting;
    assert.equal(r.statusCode, 409, r.body); assert.equal(r.json().code, 'OPERACION_CERRADA');
  } finally {await c.query('ROLLBACK').catch(() => {}); c.release();}
  assert.deepEqual(await lotByCode(s.skuId, 'ESPERA-' + second.slice(0, 8)), []);
});

test('Q1-Q5 consultas: autorización, filtros estrictos, lotes recibibles, listado paginado y comprobante compartido', async () => {
  const s = await articulo();
  const old = await loteVencidoConExistencia(s, '2020-01-01', '4', '2019-12-31T18:00:00Z');
  const nodate = await loteSinExistencia(s.skuId, null), good = await loteConExistencia(s, '6');
  const cat = `/api/v1/inventario/recepcion/catalogo?q=${s.code}`;
  for (const who of [S.rec, S.recOnly, S.reader]) {
    const r = await get(who, cat);
    assert.equal(r.statusCode, 200, r.body);
    assert.deepEqual(r.json().skus.map(x => [x.sku_id, x.unit]), [[s.skuId, 'g']]); assert.ok(r.json().warehouses.some(w => w.warehouse_id === W));
  }
  assert.equal((await get(S.plain, cat)).statusCode, 403);
  assert.equal((await get(null, cat)).statusCode, 401);
  const lots = await get(S.recOnly, `/api/v1/inventario/recepcion/lotes?sku_id=${s.skuId}&warehouse_id=${W}`);
  assert.equal(lots.statusCode, 200, lots.body);
  const by = Object.fromEntries(lots.json().lots.map(l => [l.lot_id, l]));
  assert.deepEqual([by[good.id].receivable, by[good.id].on_hand, by[old.id].receivable, by[old.id].not_receivable_reason, by[nodate.id].receivable, by[nodate.id].not_receivable_reason],
    [true, '6.0000', false, 'vencido el 1 ene 2020', false, 'sin fecha de vencimiento']);
  assert.equal(lots.json().timezone, 'America/Mexico_City');
  assert.equal((await get(S.rec, `/api/v1/inventario/recepcion/lotes?sku_id=${s.skuId}&warehouse_id=${randomUUID()}`)).statusCode, 422);
  assert.equal((await get(S.rec, `/api/v1/inventario/recepcion/lotes?sku_id=${s.skuId}&warehouse_id=${W}&laboratory_id=${lab}`)).statusCode, 400);
  // Q3 y Q4 exigen inventario.leer: quien solo recibe no los consulta.
  const keys = [];
  for (let i = 0; i < 3; i++) {
    const k = randomUUID();
    keys.push(k);
    assert.equal((await recibir(S.rec, k, {reference: 'LISTA ' + i, lines: [oldLot(s, good, '1')]})).statusCode, 201);
  }
  const ids = [];
  for (const k of keys) ids.push((await receptionOf(S.rec, k)).id);
  assert.equal((await get(S.recOnly, '/api/v1/inventario/recepciones')).statusCode, 403);
  assert.equal((await get(S.recOnly, `/api/v1/inventario/recepciones/${ids[0]}`)).statusCode, 403);
  assert.equal((await get(S.recOnly, `/api/v1/inventario/movimientos?lot_id=${good.id}`)).statusCode, 403);
  const seen = [];
  let cursor = null;
  for (let i = 0; i < 6 && seen.filter(x => ids.includes(x.reception_id)).length < 3; i++) {
    const r = await get(S.reader, `/api/v1/inventario/recepciones?limit=1${cursor ? `&cursor=${cursor}` : ''}`);
    assert.equal(r.statusCode, 200, r.body);
    seen.push(...r.json().items); cursor = r.json().next_cursor;
  }
  assert.deepEqual(seen.filter(x => ids.includes(x.reception_id)).map(x => x.reception_id), [...ids].reverse());
  assert.equal(new Set(seen.map(x => x.reception_id)).size, seen.length);
  assert.deepEqual(Object.keys(seen[0]).sort(), ['actor_name', 'lab_date', 'lines', 'operation_id', 'received_at', 'reception_id', 'reference', 'warehouse_code']);
  assert.equal((await get(S.reader, `/api/v1/inventario/recepciones/${randomUUID()}`)).statusCode, 404);
  for (const url of ['/api/v1/inventario/recepciones?cursor=abc', '/api/v1/inventario/recepciones?limit=500', '/api/v1/inventario/movimientos', '/api/v1/inventario/movimientos?lot_id=x',
    `/api/v1/inventario/movimientos?lot_id=${good.id}&desde=2026-10-01T00:00:00Z&hasta=2026-09-01T00:00:00Z`, `/api/v1/inventario/movimientos?lot_id=${good.id}&order_id=${randomUUID()}`]) {
    assert.equal((await get(S.reader, url)).statusCode, 400, url);
  }
});

// ── H2–H4 · Consultas de recepción (reparación de cursores y días del laboratorio) ──────────────────────────────────
// Quien consulta lee y recibe (Almacén), como el usuario heredado de estas pruebas.
async function paginas(url, limit) {
  const ids = [];
  let cursor = null, n = 0;
  do {
    const r = await get(S.rec, `${url}&limit=${limit}${cursor ? `&cursor=${cursor}` : ''}`);
    assert.equal(r.statusCode, 200, r.body);
    ids.push(...(r.json().items ?? r.json().lots).map(i => i.movement_id ?? i.lot_id)); cursor = r.json().next_cursor; assert.ok(++n <= 20, 'demasiadas páginas');
  } while (cursor);
  return ids;
}
// Movimiento de entrada con instante explícito (fixture del propietario: el instante de un movimiento real es el del servidor y
// el libro mayor es inmutable). Positivo, en orden cronológico: el saldo y el costo congelado los ponen sus disparadores.
async function mover(skuId, lotId, at) {
  const id = randomUUID();
  await owner.query(`INSERT INTO stock_movements(laboratory_id,id,sku_id,lot_id,warehouse_id,movement_type,quantity,unit,actor_id,reason,created_at)
    VALUES($1,$2,$3,$4,$5,'recepcion',1,'g',$6,'fixture consultas 3.3',$7::timestamptz)`, [lab, id, skuId, lotId, W, S.rec.user, at]);
  return id;
}

test('H2 el cursor del historial pertenece a sus filtros: reutilizarlo con otros filtros se rechaza; la paginación coincide con PostgreSQL', async () => {
  const a = await articulo(), b = await articulo();
  // Doce entradas de a en un mismo lote y tres de b, por recepciones reales (instantes del servidor, con microsegundos).
  const la = await loteConExistencia(a, '1');
  for (let i = 1; i < 12; i++) assert.equal((await recibir(S.rec, randomUUID(), {lines: [oldLot(a, la, '1')]})).statusCode, 201);
  const lb = await loteConExistencia(b, '1');
  for (let i = 1; i < 3; i++) assert.equal((await recibir(S.rec, randomUUID(), {lines: [oldLot(b, lb, '1')]})).statusCode, 201);
  const first = await get(S.rec, `/api/v1/inventario/movimientos?sku_id=${a.skuId}&limit=5`);
  assert.equal(first.statusCode, 200);
  const cursor = first.json().next_cursor;
  assert.ok(cursor);
  for (const other of [`sku_id=${b.skuId}`, `sku_id=${a.skuId}&warehouse_id=${W}`, `sku_id=${a.skuId}&dia_desde=2026-07-01`, `lot_id=${la.id}`]) {
    const r = await get(S.rec, `/api/v1/inventario/movimientos?${other}&limit=5&cursor=${cursor}`);
    assert.equal(r.statusCode, 400, `${other}: ${r.body}`); assert.equal(r.json().code, 'CURSOR_INCOMPATIBLE');
  }
  const ids = await paginas(`/api/v1/inventario/movimientos?sku_id=${a.skuId}`, 5);
  const expected = (await owner.query('SELECT id FROM stock_movements WHERE laboratory_id=$1 AND sku_id=$2 ORDER BY created_at DESC,id DESC', [lab, a.skuId])).rows.map(r => r.id);
  assert.deepEqual(ids, expected); assert.equal(new Set(ids).size, 12);
});

test('H3 días del laboratorio: [inicio de Desde, inicio del día siguiente a Hasta) en America/Mexico_City, con todas las fracciones', async () => {
  const s = await articulo();
  const l = (await loteSinExistencia(s.skuId)).id;
  // 2026-08-15 en America/Mexico_City (UTC−6, sin horario de verano) = [06:00:00Z del 15, 06:00:00Z del 16).
  const beforeStart = await mover(s.skuId, l, '2026-08-15T05:59:59.999999Z');
  const start = await mover(s.skuId, l, '2026-08-15T06:00:00Z');
  const noon = await mover(s.skuId, l, '2026-08-15T18:00:00Z');
  const half = await mover(s.skuId, l, '2026-08-16T05:59:59.500000Z');
  const last = await mover(s.skuId, l, '2026-08-16T05:59:59.999999Z');
  const next = await mover(s.skuId, l, '2026-08-16T06:00:00Z');
  const day = await get(S.rec, `/api/v1/inventario/movimientos?lot_id=${l}&dia_desde=2026-08-15&dia_hasta=2026-08-15&limit=50`);
  assert.equal(day.statusCode, 200, day.body);
  assert.deepEqual(day.json().items.map(i => i.movement_id).sort(), [start, noon, half, last].sort());
  assert.deepEqual(day.json().filters, {lot_id: l, dia_desde: '2026-08-15', dia_hasta: '2026-08-15', timezone: 'America/Mexico_City'});
  const nextDay = await get(S.rec, `/api/v1/inventario/movimientos?lot_id=${l}&dia_desde=2026-08-16&dia_hasta=2026-08-16`);
  assert.deepEqual(nextDay.json().items.map(i => i.movement_id), [next]);
  const prevDay = await get(S.rec, `/api/v1/inventario/movimientos?lot_id=${l}&dia_hasta=2026-08-14`);
  assert.deepEqual(prevDay.json().items.map(i => i.movement_id), [beforeStart]);
  const twoDays = await paginas(`/api/v1/inventario/movimientos?lot_id=${l}&dia_desde=2026-08-15&dia_hasta=2026-08-16`, 2);
  assert.deepEqual(twoDays, [next, last, half, noon, start]);
  for (const bad of ['dia_desde=2026-08-16&dia_hasta=2026-08-15', 'dia_desde=2026-08-15&hasta=2026-08-16T00:00:00Z', 'dia_hasta=2026-02-30', 'dia_desde=15-08-2026']) {
    assert.equal((await get(S.rec, `/api/v1/inventario/movimientos?lot_id=${l}&${bad}`)).statusCode, 400, bad);
  }
  // Los parámetros existentes conservan su significado inclusivo.
  const inclusive = await get(S.rec, `/api/v1/inventario/movimientos?lot_id=${l}&desde=2026-08-15T06:00:00Z&hasta=2026-08-16T06:00:00Z`);
  assert.deepEqual(inclusive.json().items.map(i => i.movement_id).sort(), [start, noon, half, last, next].sort());
});

test('H4 lotes paginados y estables: 200 vencidos no ocultan el vigente; el cursor pertenece a su SKU y almacén', async () => {
  const s = await articulo(), other = await articulo();
  const w2 = await almacen();
  // Lotes sin existencia (fixture del propietario): 200 vencidos, uno vigente y uno sin fecha.
  await owner.query(`INSERT INTO stock_lots(laboratory_id,id,sku_id,code,expires_at)
    SELECT $1,gen_random_uuid(),$2,'VENCIDO-'||lpad(n::text,3,'0'),date '2000-01-01'+n FROM generate_series(1,200) n`, [lab, s.skuId]);
  const valid = (await loteSinExistencia(s.skuId, '2099-12-31', 'VIGENTE-001')).id, undated = (await loteSinExistencia(s.skuId, null, 'SIN-FECHA-001')).id;
  const expected = (await owner.query("SELECT id FROM stock_lots WHERE laboratory_id=$1 AND sku_id=$2 ORDER BY coalesce(expires_at,'infinity'::date),code,id", [lab, s.skuId])).rows.map(r => r.id);
  assert.equal(expected.length, 202);
  // Primera petición con la forma existente (sin limit ni cursor): debe acotar y ofrecer página siguiente.
  const first = await get(S.rec, `/api/v1/inventario/recepcion/lotes?sku_id=${s.skuId}&warehouse_id=${W}`);
  assert.equal(first.statusCode, 200, first.body);
  assert.ok(first.json().lots.length <= 100, 'página acotada');
  assert.ok(first.json().next_cursor || first.json().lots.some(l => l.lot_id === valid), `vigente inalcanzable: ${first.json().lots.length} lotes, sin página siguiente`);
  assert.ok(first.json().next_cursor, 'con más lotes que el límite debe existir una página siguiente');
  const ids = await paginas(`/api/v1/inventario/recepcion/lotes?sku_id=${s.skuId}&warehouse_id=${W}`, 50);
  assert.deepEqual(ids, expected); assert.equal(new Set(ids).size, 202);
  const all = [];
  let cursor = null;
  do {
    const r = (await get(S.rec, `/api/v1/inventario/recepcion/lotes?sku_id=${s.skuId}&warehouse_id=${W}&limit=100${cursor ? `&cursor=${cursor}` : ''}`)).json();
    all.push(...r.lots); cursor = r.next_cursor;
  } while (cursor);
  const byId = Object.fromEntries(all.map(l => [l.lot_id, l]));
  assert.deepEqual([byId[valid].receivable, byId[undated].receivable, byId[undated].not_receivable_reason, all[0].receivable, all[0].not_receivable_reason],
    [true, false, 'sin fecha de vencimiento', false, 'vencido el 2 ene 2000']);
  const cur = first.json().next_cursor;
  for (const q of [`sku_id=${s.skuId}&warehouse_id=${w2}`, `sku_id=${other.skuId}&warehouse_id=${W}`]) {
    const r = await get(S.rec, `/api/v1/inventario/recepcion/lotes?${q}&cursor=${cur}`);
    assert.equal(r.statusCode, 400, r.body); assert.equal(r.json().code, 'CURSOR_INCOMPATIBLE');
  }
  for (const bad of ['limit=0', 'limit=101', 'cursor=@@@']) {
    assert.equal((await get(S.rec, `/api/v1/inventario/recepcion/lotes?sku_id=${s.skuId}&warehouse_id=${W}&${bad}`)).statusCode, 400, bad);
  }
});

// ── D1 · Paginación completa del catálogo de recepción con códigos de SKU de cualquier longitud ──────────────────────
// El next_cursor emitido por el servidor se reutiliza SIN modificar, codificado como lo haría un cliente.
const getQ = async (u, path, params) => {
  const r = await app.inject({url: `${path}?${new URLSearchParams(params)}`, headers: cabeceras(u)});
  return {status: r.statusCode, body: r.body, json: () => JSON.parse(r.body)};
};
const catalog = (u, params) => getQ(u, '/api/v1/inventario/recepcion/catalogo', params);
// Recorrido completo reutilizando el cursor emitido tal cual.
async function traverse(u, q, limit, {path = '/api/v1/inventario/recepcion/catalogo', key = 'skus', onPage} = {}) {
  const ids = [], pages = [];
  let cursor = null;
  for (let n = 0; n < 200; n++) {
    const r = await getQ(u, path, {q, limit: String(limit), ...(cursor ? {cursor} : {})});
    pages.push({status: r.status, cursor});
    if (r.status !== 200) return {ids, pages, failure: {status: r.status, body: r.json(), cursor}};
    const j = r.json();
    ids.push(...j[key].map(x => x.sku_id)); cursor = j.next_cursor;
    if (onPage) await onPage(j, n);
    if (!cursor) return {ids, pages};
  }
  throw new Error('demasiadas páginas');
}
const expectedSkus = async q => (await owner.query('SELECT id,code FROM skus WHERE laboratory_id=$1 AND active AND (code ILIKE $2 OR display_name ILIKE $2) ORDER BY code',
  [lab, `%${q}%`])).rows;

test('D1-M el modelo no limita la longitud del código de SKU', async () => {
  const col = (await owner.query("SELECT data_type,character_maximum_length FROM information_schema.columns WHERE table_schema='public' AND table_name='skus' AND column_name='code'")).rows[0];
  assert.deepEqual(col, {data_type: 'text', character_maximum_length: null});
  const lens = fx.codes.slice(6, 10).map(s => [s.code.length, Buffer.byteLength(s.code)]);
  console.log('D1 longitudes (caracteres, bytes UTF-8) de los especiales:', JSON.stringify(lens));
  assert.deepEqual(lens.map(x => x[0]), [60, 61, 100, 100]);
});

test('D1-A/B/C/D frontera de página en códigos de 60, 61, 100 y multibyte/escapables: recorrido completo con el cursor emitido, igual a PostgreSQL', async () => {
  const all = await expectedSkus(TAG);
  assert.deepEqual(all.map(r => r.id), fx.codes.map(s => s.id), 'orden real de la consulta');
  const results = {};
  for (const k of [6, 7, 8, 9]) {
    const t = await traverse(S.reader, TAG, k + 1);
    results[fx.codes[k].code.length + (k === 9 ? '-multibyte' : '')] = t.failure ? {status: t.failure.status, code: t.failure.body.code, pagina: t.pages.length}
      : {paginas: t.pages.length, filas: t.ids.length};
    assert.equal(t.failure, undefined, `frontera en el código ${k} (${fx.codes[k].code.length} caracteres): ${JSON.stringify(t.failure)}`);
    assert.deepEqual(t.ids, all.map(r => r.id), 'mismos IDs y orden que PostgreSQL');
    assert.equal(new Set(t.ids).size, t.ids.length, 'sin duplicados');
  }
  console.log('D1 fronteras', JSON.stringify(results));
});

test('D1-E primera página, intermedia, última y catálogo vacío', async () => {
  const t = await traverse(S.reader, TAG, 5);
  assert.equal(t.failure, undefined, JSON.stringify(t.failure));
  assert.deepEqual(t.pages.map(p => p.cursor === null), [true, false, false, false], '4 páginas: primera sin cursor');
  const last = await catalog(S.reader, {q: TAG, limit: '5', cursor: t.pages[3].cursor});
  assert.equal(last.json().next_cursor, null); assert.equal(last.json().skus.length, 1);
  const empty = await catalog(S.reader, {q: 'NO-EXISTE-' + TAG, limit: '5'});
  assert.equal(empty.status, 200); assert.deepEqual([empty.json().skus, empty.json().next_cursor], [[], null]);
});

test('D1-F cursores truncados, malformados, excesivos, de formato anterior o de un SKU inexistente: error controlado, nunca 500', async () => {
  const first = (await catalog(S.reader, {q: TAG, limit: '8'})).json();
  const cursor = first.next_cursor;
  assert.ok(cursor);
  const decoded = JSON.parse(Buffer.from(cursor, 'base64url').toString());
  const foreign = Buffer.from(JSON.stringify([randomUUID(), ...decoded.slice(1)])).toString('base64url');
  const cases = {truncado: cursor.slice(0, -5), malformado: '@@@', json_ajeno: Buffer.from('{"a":1}').toString('base64url'), excesivo: 'A'.repeat(401),
    formato_anterior: fx.codes[7].code, sku_inexistente: foreign};
  const out = {};
  for (const [name, value] of Object.entries(cases)) {
    const r = await catalog(S.reader, {q: TAG, limit: '8', cursor: value});
    out[name] = [r.status, r.json().code];
    assert.equal(r.status, 400, `${name}: ${r.body}`);
  }
  console.log('D1 cursores inválidos', JSON.stringify(out));
});

test('D1-G cursor usado con otro filtro: CURSOR_INCOMPATIBLE, sin mezclar resultados', async () => {
  const other = await skuComando(`${TAG}-OTRO-filtro`);
  const cursor = (await catalog(S.reader, {q: TAG, limit: '3'})).json().next_cursor;
  const r = await catalog(S.reader, {q: `${TAG}-OTRO`, limit: '3', cursor});
  assert.deepEqual([r.status, r.json().code], [400, 'CURSOR_INCOMPATIBLE']);
  const alone = (await catalog(S.reader, {q: `${TAG}-OTRO`, limit: '3'})).json();
  assert.deepEqual(alone.skus.map(s => s.sku_id), [other.id]);
});

test('D1-H permisos: sin inventario.leer ni recibir 403; resolver solo no accede a recepción', async () => {
  assert.equal((await catalog(S.noPerm, {q: TAG})).status, 403);
  assert.equal((await catalog(S.resolverOnly, {q: TAG})).status, 403);
  assert.equal((await catalog(S.reader, {q: TAG})).status, 200);
});

test('D1-I catálogo de SKU de cuarentena (misma consulta compartida) sin regresión en las mismas fronteras', async () => {
  const all = (await expectedSkus(TAG)).map(r => r.id);
  for (const k of [6, 7, 8, 9]) {
    const t = await traverse(S.resolverOnly, TAG, k + 1, {path: '/api/v1/inventario/resoluciones/skus', key: 'items'});
    assert.equal(t.failure, undefined, JSON.stringify(t.failure)); assert.deepEqual(t.ids, all);
  }
});

test('D1-K inserciones entre páginas: solo las garantías del orden por código (sin fotografía estable)', async () => {
  // Tras la 1.ª página (posición en el código 04), se insertan un SKU ANTES y otro DESPUÉS de la posición.
  const beforePos = `${TAG}-03-zz-insertado`, afterPos = `${TAG}-12-zz-insertado`;
  const inserted = {};
  const t = await traverse(S.reader, TAG, 5, {onPage: async (j, n) => {if (n === 0) {inserted.before = await skuComando(beforePos); inserted.after = await skuComando(afterPos);}}});
  assert.equal(t.failure, undefined, JSON.stringify(t.failure));
  assert.equal(new Set(t.ids).size, t.ids.length, 'sin duplicados');
  assert.ok(!t.ids.includes(inserted.before.id), 'lo insertado antes de la posición no aparece al continuar');
  assert.ok(t.ids.includes(inserted.after.id), 'lo insertado después de la posición aparece al continuar');
  for (const s of fx.codes) assert.ok(t.ids.includes(s.id), 'ningún elemento preexistente omitido');
});
