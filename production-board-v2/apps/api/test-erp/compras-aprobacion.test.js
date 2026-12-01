import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, config, pagosYCostos, ALMACEN_PRINCIPAL} from './helpers.js';
import {reintentosTransitorios} from '../src/commands.js';
import {poolRuntime} from '../src/conexiones.js';

// Aprobación obligatoria de toda orden de compra y permisos separados de compras (decisión de David del 2026-10-04,
// migración 043; corrige DEF-INV-07 de la auditoría de Inventarios), sobre PostgreSQL real con los comandos reales.
// AUD-03 (061): el precio de una OC lo captura quien tiene el permiso de costos. Esta suite prueba la aprobación con OC que
// ya llevan precio, así que Almacén y Administración reciben «Pagos y costos» como lo haría el administrador (y se les
// retira al terminar); Almacén sin ese permiso lo prueba compras-costos.test.js. AUD-21: quien solo aprueba compras ve el
// precio y el total de lo que aprueba y elige la cotización.
const CON_PAGOS = ['almacen', 'admin'];
let app, http, runtime;
const S = {};
const lab = config.labId;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
let seq = 0;
const codigo = p => `${p}-${sufijo}-${++seq}`;
// Inicio de esta suite: el aviso «por aprobar» se revisa en los que emitieron sus propias pruebas (otras suites cambian la regla).
let inicio;

before(async () => {
  inicio = (await owner.query('SELECT clock_timestamp() AS t')).rows[0].t;
  app = await nuevaApp();
  http = cliente(app);
  runtime = poolRuntime(config);
  for (const u of ['admin', 'almacen', 'finanzas', 'lectura', 'tecnico']) S[u] = await sesion(u);
  // Aprobador sintético: solo consulta inventario y aprueba compras (ni compra ni administra la política).
  const uid = randomUUID(), rid = randomUUID();
  await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)', [lab, uid, `Aprobador de compras ${sufijo} · SINTÉTICO`]);
  await owner.query('INSERT INTO roles(laboratory_id,id,label) VALUES($1,$2,$3)', [lab, rid, `Aprobación de compras ${sufijo}`]);
  for (const p of ['inventario.leer', 'inventario.aprobar_compras']) {
    await owner.query("INSERT INTO role_permissions(id,laboratory_id,role_id,permission,scope,dentist_id) VALUES($1,$2,$3,$4,'laboratorio',NULL)", [randomUUID(), lab, rid, p]);
  }
  await owner.query('INSERT INTO user_roles(laboratory_id,user_id,role_id) VALUES($1,$2,$3)', [lab, uid, rid]);
  S.aprobador = await sesion(uid);
  await pagosYCostos(http, S.admin, CON_PAGOS);
});
after(async () => {
  await politica({requiere_aprobacion: true, aprobador_distinto: false});
  await pagosYCostos(http, S.admin, CON_PAGOS, false);
  await app.close(); await runtime.end(); await owner.end();
});

async function politica(cambios) {
  const cur = (await http.get(S.admin, '/api/v1/configuracion/ajustes/inventario.compras')).body;
  const r = await http.post(S.admin, '/api/v1/configuracion/ajustes/inventario.compras', {expected_revision: cur.revision, payload: {...cur.payload, ...cambios},
    reason: 'Prueba automatizada (sintético)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
}
let proveedor = null;
async function prv() {
  if (proveedor) return proveedor;
  const r = await http.post(S.almacen, '/api/v1/inventario/proveedores', {code: codigo('PRVC'), name: `Proveedor compras ${sufijo} · EJEMPLO`});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return (proveedor = r.body.supplier_id);
}
const skuDe = async code => (await owner.query('SELECT id FROM skus WHERE laboratory_id=$1 AND code=$2', [lab, code])).rows[0].id;
const hoyMas = async dias => (await owner.query("SELECT ((clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date+$1::int)::text AS d", [dias])).rows[0].d;
async function ocManual(who = S.almacen, lines = null) {
  const r = await http.post(who, '/api/v1/inventario/compras/ordenes', {supplier_id: await prv(), warehouse_id: ALMACEN_PRINCIPAL,
    lines: lines ?? [{sku_id: await skuDe('SKU-TORNILLO'), quantity: '10', unit_cost: '12.5'}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body;
}
const oc = async id => (await http.get(S.almacen, `/api/v1/inventario/compras/ordenes/${id}`)).body;
const ops = async key => (await owner.query('SELECT count(*)::int AS n FROM operations WHERE laboratory_id=$1 AND operation_id=$2', [lab, key])).rows[0].n;
const aprobar = (who, id, revision, {key = randomUUID()} = {}) => http.post(who, `/api/v1/inventario/compras/ordenes/${id}/aprobacion`,
  {expected_revision: revision, note: 'Compra conforme (prueba)'}, {key});
const enviar = (who, id, revision) => http.post(who, `/api/v1/inventario/compras/ordenes/${id}/envio`, {expected_revision: revision});
const editar = (who, id, body) => http.post(who, `/api/v1/inventario/compras/ordenes/${id}`, body);

test('OC manual con aprobación obligatoria: el borrador se edita; no se envía ni se recibe sin aprobación vigente; aprueba solo quien tiene el permiso', async () => {
  await politica({requiere_aprobacion: true, aprobador_distinto: false});
  const c = await ocManual();
  assert.deepEqual([c.status, c.approval_status], ['borrador', 'pendiente']);
  let r = await enviar(S.almacen, c.purchase_order_id, '1');
  assert.deepEqual([r.status, r.body.code], [409, 'APROBACION_REQUERIDA']);
  // Comprar no da permiso de aprobar; Finanzas, Dirección y Técnico tampoco aprueban. Nada queda registrado.
  for (const who of [S.almacen, S.finanzas, S.lectura, S.tecnico]) {
    r = await aprobar(who, c.purchase_order_id, '1');
    assert.equal(r.status, 403);
    assert.equal(await ops(r.key), 0);
  }
  const key = randomUUID();
  r = await aprobar(S.aprobador, c.purchase_order_id, '1', {key});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual((await aprobar(S.aprobador, c.purchase_order_id, '1', {key})).body, r.body, 'reintento: mismo acuse');
  let d = await oc(c.purchase_order_id);
  assert.deepEqual([d.approval_status, d.approval_basis, d.approved_by.includes('Aprobador'), d.approval_stale], ['aprobada', 'orden', true, false]);
  // Fecha y notas no invalidan la aprobación; las líneas sí (y queda quién hizo el cambio).
  r = await editar(S.almacen, c.purchase_order_id, {expected_revision: d.revision, notes: 'Entregar en recepción (prueba)', expected_date: await hoyMas(7)});
  assert.deepEqual([r.status, r.body.approval_status], [200, 'aprobada'], JSON.stringify(r.body));
  r = await editar(S.almacen, c.purchase_order_id, {expected_revision: r.body.revision, lines: [{sku_id: await skuDe('SKU-TORNILLO'), quantity: '12', unit_cost: '12.5'}]});
  assert.deepEqual([r.status, r.body.approval_status], [200, 'pendiente'], JSON.stringify(r.body));
  d = await oc(c.purchase_order_id);
  assert.deepEqual([d.edited_by.includes('Almac'), d.approved_by, d.lines_list[0].quantity], [true, null, '12.0000']);
  r = await enviar(S.almacen, c.purchase_order_id, d.revision);
  assert.deepEqual([r.status, r.body.code], [409, 'APROBACION_REQUERIDA']);
  r = await aprobar(S.aprobador, c.purchase_order_id, d.revision);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await enviar(S.almacen, c.purchase_order_id, r.body.revision);
  assert.deepEqual([r.status, r.body.approval_status], [200, 'aprobada'], JSON.stringify(r.body));
  const fila = (await owner.query('SELECT send_policy FROM inventory_purchase_orders WHERE laboratory_id=$1 AND id=$2', [lab, c.purchase_order_id])).rows[0];
  assert.equal(fila.send_policy.requiere_aprobacion, true);
  // Enviada ya no se edita ni se vuelve a aprobar; se recibe.
  assert.equal((await editar(S.almacen, c.purchase_order_id, {expected_revision: r.body.revision, notes: 'tarde'})).body.code, 'TRANSICION_INVALIDA');
  r = await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${c.purchase_order_id}/recepcion`, {expected_revision: r.body.revision,
    lines: [{line: 1, new_lot: {code: codigo('LT'), expires_at: await hoyMas(300)}, quantity: '12'}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
});

test('aprobador distinto: no aprueba quien creó la OC ni quien hizo su último cambio relevante; sí otra persona', async () => {
  await politica({requiere_aprobacion: true, aprobador_distinto: true});
  try {
    const propia = await ocManual(S.admin);
    let r = await aprobar(S.admin, propia.purchase_order_id, '1');
    assert.deepEqual([r.status, r.body.code], [409, 'APROBADOR_DISTINTO']);
    r = await aprobar(S.aprobador, propia.purchase_order_id, '1');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    // Creada por Almacén y modificada por Administración: Administración ya no puede aprobarla.
    const ajena = await ocManual(S.almacen);
    r = await editar(S.admin, ajena.purchase_order_id, {expected_revision: '1', lines: [{sku_id: await skuDe('SKU-TORNILLO'), quantity: '3', unit_cost: '12.5'}]});
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal((await aprobar(S.admin, ajena.purchase_order_id, r.body.revision)).body.code, 'APROBADOR_DISTINTO');
    assert.equal((await aprobar(S.aprobador, ajena.purchase_order_id, r.body.revision)).status, 200);
  } finally {await politica({aprobador_distinto: false});}
});

test('política de compras: ni comprar ni configurar el inventario la modifican; solo inventario.politica_compras', async () => {
  const cur = (await http.get(S.almacen, '/api/v1/configuracion/ajustes/inventario.compras')).body;
  assert.equal(typeof cur.payload.requiere_aprobacion, 'boolean', 'quien compra sí la consulta');
  for (const who of [S.almacen, S.aprobador]) {
    const r = await http.post(who, '/api/v1/configuracion/ajustes/inventario.compras', {expected_revision: cur.revision, payload: {...cur.payload, requiere_aprobacion: false},
      reason: 'Intento sin permiso (prueba)'});
    assert.equal(r.status, 403, JSON.stringify(r.body));
  }
  assert.equal((await owner.query(`SELECT (v.payload->>'requiere_aprobacion')::boolean AS r FROM settings_current s JOIN settings_versions v
    ON (v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision) WHERE s.laboratory_id=$1 AND s.scope='inventario.compras'`, [lab])).rows[0].r, true);
  const permisos = (await owner.query(`SELECT DISTINCT rp.permission FROM user_roles ur JOIN role_permissions rp ON (rp.laboratory_id,rp.role_id)=(ur.laboratory_id,ur.role_id)
    WHERE ur.laboratory_id=$1 AND ur.user_id=$2 AND rp.permission LIKE 'inventario.%compras'`, [lab, S.almacen.user])).rows.map(x => x.permission);
  assert.deepEqual(permisos, [], 'Almacén compra, pero no aprueba ni administra la política');
});

test('solicitudes: decidir exige aprobar; la OC hereda solo una aprobación explícita y la pierde si su contenido cambia', async () => {
  await politica({requiere_aprobacion: true, aprobador_distinto: false});
  const sku = await skuDe('SKU-TORNILLO');
  const solicitud = async () => {
    let r = await http.post(S.almacen, '/api/v1/inventario/compras/solicitudes', {sku_id: sku, warehouse_id: ALMACEN_PRINCIPAL, quantity: '5', reason: 'Prueba'});
    const id = r.body.request_id;
    r = await http.post(S.almacen, `/api/v1/inventario/compras/solicitudes/${id}/cotizaciones`, {expected_revision: '1', supplier_id: await prv(), unit_cost: '11'});
    r = await http.post(S.almacen, `/api/v1/inventario/compras/solicitudes/${id}/seleccion`, {expected_revision: '2', quote_id: r.body.quote_id});
    return {id, status: r.body.status};
  };
  const a = await solicitud();
  assert.equal(a.status, 'en_aprobacion');
  assert.equal((await http.post(S.almacen, `/api/v1/inventario/compras/solicitudes/${a.id}/decision`, {expected_revision: '3', decision: 'aprobar', note: 'x'})).status, 403);
  let r = await http.post(S.aprobador, `/api/v1/inventario/compras/solicitudes/${a.id}/decision`, {expected_revision: '3', decision: 'aprobar', note: 'Conforme (prueba)'});
  assert.equal(r.body.status, 'aprobada');
  r = await http.post(S.almacen, '/api/v1/inventario/compras/ordenes', {request_ids: [a.id]});
  assert.deepEqual([r.status, r.body.approval_status], [201, 'aprobada'], JSON.stringify(r.body));
  const heredada = r.body;
  // Cambiar la cantidad anula la aprobación heredada.
  r = await editar(S.almacen, heredada.purchase_order_id, {expected_revision: heredada.revision, lines: [{sku_id: sku, quantity: '6', unit_cost: '11'}]});
  assert.equal(r.body.approval_status, 'pendiente');
  assert.equal((await enviar(S.almacen, heredada.purchase_order_id, r.body.revision)).body.code, 'APROBACION_REQUERIDA');
  // Una aprobación automática (la política no la exigía al seleccionar) no se hereda cuando la política vuelve a exigirla.
  await politica({requiere_aprobacion: false});
  const b = await solicitud();
  assert.equal(b.status, 'aprobada');
  await politica({requiere_aprobacion: true});
  r = await http.post(S.almacen, '/api/v1/inventario/compras/ordenes', {request_ids: [b.id]});
  assert.deepEqual([r.status, r.body.approval_status], [201, 'pendiente'], JSON.stringify(r.body));
  assert.equal((await enviar(S.almacen, r.body.purchase_order_id, r.body.revision)).body.code, 'APROBACION_REQUERIDA');
  const kinds = (await owner.query('SELECT id,approval_kind FROM inventory_purchase_requests WHERE laboratory_id=$1 AND id=ANY($2::uuid[])', [lab, [a.id, b.id]])).rows;
  assert.deepEqual(Object.fromEntries(kinds.map(k => [k.id, k.approval_kind])), {[a.id]: 'explicita', [b.id]: 'no_requerida'});
});

test('sin aprobación obligatoria se envía sin aprobar y queda registrado que no se requería', async () => {
  await politica({requiere_aprobacion: false});
  try {
    const c = await ocManual();
    const r = await enviar(S.almacen, c.purchase_order_id, c.revision);
    assert.deepEqual([r.status, r.body.approval_status], [200, 'no_requerida'], JSON.stringify(r.body));
  } finally {await politica({requiere_aprobacion: true});}
});

// Espera (hasta 3 s) a que n sesiones de esta base queden esperando un lock del tipo indicado.
async function esperarBloqueo(tipo, n = 1) {
  for (let i = 0; i < 120; i++) {
    const k = (await owner.query(`SELECT count(DISTINCT l.pid)::int AS k FROM pg_locks l JOIN pg_stat_activity a ON a.pid=l.pid
      WHERE NOT l.granted AND l.locktype=$1 AND a.datname=current_database()`, [tipo])).rows[0].k;
    if (k >= n) return;
    await new Promise(res => setTimeout(res, 25));
  }
  assert.fail(`no quedaron ${n} sesiones esperando un lock ${tipo}`);
}

test('recepciones simultáneas contra OC con los mismos lotes nuevos en orden inverso: los crean en un orden único y no se interbloquean (observación 2)', async () => {
  await politica({requiere_aprobacion: false});
  try {
    const skus = [await skuDe('SKU-TORNILLO'), await skuDe('SKU-YESO-IV')];
    const ocs = [];
    for (let i = 0; i < 2; i++) {
      const c = await ocManual(S.almacen, skus.map(sku_id => ({sku_id, quantity: '5', unit_cost: '10'})));
      const r = await enviar(S.almacen, c.purchase_order_id, c.revision);
      assert.equal(r.status, 200, JSON.stringify(r.body));
      ocs.push({id: c.purchase_order_id, revision: r.body.revision});
    }
    const vence = await hoyMas(300), codigos = [codigo('LCC'), codigo('LCC')];
    const linea = i => ({line: i + 1, new_lot: {code: codigos[i], expires_at: vence}, quantity: '5'});
    const antes = reintentosTransitorios.get('40P01') ?? 0;
    // Los dos lotes quedan en curso en otra transacción: ambas recepciones esperan en su primera creación de lote y, al
    // revertirse esa transacción, continúan a la vez. Creándolos en el orden de su cuerpo (una 1→2, la otra 2→1) se
    // interbloqueaban y solo el reintento del comando lo ocultaba.
    const c = await owner.connect();
    let recepciones;
    try {
      await c.query('BEGIN');
      for (const [i, sku] of skus.entries()) {
        await c.query('INSERT INTO stock_lots(laboratory_id,id,sku_id,code,expires_at) VALUES($1,$2,$3,$4,$5::date)', [lab, randomUUID(), sku, codigos[i], vence]);
      }
      recepciones = Promise.all([
        http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${ocs[0].id}/recepcion`, {expected_revision: ocs[0].revision, lines: [linea(0), linea(1)]}),
        http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${ocs[1].id}/recepcion`, {expected_revision: ocs[1].revision, lines: [linea(1), linea(0)]}),
      ]);
      await esperarBloqueo('transactionid', 2);
    } finally {await c.query('ROLLBACK'); c.release();}
    const rs = await recepciones;
    assert.deepEqual(rs.map(x => x.status), [201, 201], JSON.stringify(rs.map(x => x.body)));
    assert.equal(reintentosTransitorios.get('40P01') ?? 0, antes, 'sin interbloqueos');
    for (const [i, sku] of skus.entries()) {
      const l = (await owner.query(`SELECT count(*)::int AS n,sum(b.on_hand)::text AS q FROM stock_lots l
        JOIN stock_balances b ON (b.laboratory_id,b.lot_id)=(l.laboratory_id,l.id) WHERE l.laboratory_id=$1 AND l.sku_id=$2 AND l.code=$3`, [lab, sku, codigos[i]])).rows[0];
      assert.deepEqual(l, {n: 1, q: '10.0000'}, 'un solo lote con lo recibido por ambas');
    }
  } finally {await politica({requiere_aprobacion: true});}
});

test('la base impide enviar sin aprobación vigente, cambiar lo aprobado por fuera y tocar las líneas de una OC enviada', async () => {
  await politica({requiere_aprobacion: true, aprobador_distinto: false});
  const intento = async (sentencias, patron) => {
    const c = await runtime.connect();
    try {
      await c.query('BEGIN');
      await assert.rejects(async () => {for (const [sql, params] of sentencias) await c.query(sql, params); await c.query('COMMIT');}, patron);
    } finally {await c.query('ROLLBACK').catch(() => {}); c.release();}
  };
  const enviarSql = [`UPDATE inventory_purchase_orders SET status='enviada',sent_by=$3,sent_at=clock_timestamp(),approval_status=$4,send_policy='{}'::jsonb,revision=revision+1
    WHERE laboratory_id=$1 AND id=$2`];
  const pendiente = await ocManual();
  await intento([[enviarSql[0], [lab, pendiente.purchase_order_id, S.almacen.user, 'no_requerida']]], /APROBACION_REQUERIDA/);
  const aprobada = await ocManual();
  const r = await aprobar(S.aprobador, aprobada.purchase_order_id, '1');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  await intento([["UPDATE inventory_purchase_order_lines SET quantity=quantity+1 WHERE laboratory_id=$1 AND purchase_order_id=$2", [lab, aprobada.purchase_order_id]],
    [enviarSql[0], [lab, aprobada.purchase_order_id, S.almacen.user, 'aprobada']]], /APROBACION_VENCIDA/);
  const s = await enviar(S.almacen, aprobada.purchase_order_id, r.body.revision);
  assert.equal(s.status, 200, JSON.stringify(s.body));
  await intento([["UPDATE inventory_purchase_order_lines SET unit_cost=1 WHERE laboratory_id=$1 AND purchase_order_id=$2", [lab, aprobada.purchase_order_id]]],
    /only accumulate receptions/);
  await intento([["INSERT INTO inventory_purchase_order_lines(laboratory_id,purchase_order_id,line,sku_id,unit,quantity,unit_cost) SELECT laboratory_id,purchase_order_id,9,sku_id,unit,1,1 FROM inventory_purchase_order_lines WHERE laboratory_id=$1 AND purchase_order_id=$2 AND line=1",
    [lab, aprobada.purchase_order_id]]], /only accumulate receptions|duplicate key/);
  await intento([["UPDATE inventory_purchase_orders SET approval_note='reescrita',revision=revision+1 WHERE laboratory_id=$1 AND id=$2", [lab, aprobada.purchase_order_id]]],
    /transition not allowed/);
});

test('aprobaciones simultáneas de la misma OC: una sola aplica', async () => {
  await politica({requiere_aprobacion: true, aprobador_distinto: false});
  const c = await ocManual();
  const par = await Promise.all([aprobar(S.aprobador, c.purchase_order_id, '1'), aprobar(S.admin, c.purchase_order_id, '1')]);
  assert.deepEqual(par.map(x => x.status).sort(), [200, 409], JSON.stringify(par.map(x => x.body)));
  const n = (await owner.query("SELECT count(*)::int AS n FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2 AND action='orden_compra_aprobada'",
    [lab, c.purchase_order_id])).rows[0].n;
  assert.equal(n, 1);
});

test('AUD-21: el permiso de aprobar compras, sin el de costos ni el de comprar, ve el precio y el total de lo que aprueba y elige la cotización; no captura precios; quien solo consulta el inventario no entra a Compras', async () => {
  await politica({requiere_aprobacion: true, aprobador_distinto: false});
  const caps = new Set((await http.get(S.aprobador, '/api/v1/session')).body.lab_capabilities);
  assert.deepEqual([caps.has('inventario.aprobar_compras'), caps.has('inventario.costos'), caps.has('inventario.comprar')], [true, false, false]);
  // OC con precio (Almacén con «Pagos y costos» en esta suite): quien aprueba ve el precio de la línea y el total, en lista y detalle.
  const c = await ocManual(S.almacen, [{sku_id: await skuDe('SKU-TORNILLO'), quantity: '4', unit_cost: '12.25'}]);
  const lista = (await http.get(S.aprobador, '/api/v1/inventario/compras/ordenes')).body;
  assert.equal(lista.prices_visible, true);
  assert.equal(lista.items.find(o => o.id === c.purchase_order_id).total, '49.00');
  const d = (await http.get(S.aprobador, `/api/v1/inventario/compras/ordenes/${c.purchase_order_id}`)).body;
  assert.deepEqual([d.prices_visible, d.lines_list[0].unit_cost, d.lines_list[0].amount, d.total, d.can_capture_prices], [true, '12.2500', '49.00', '49.00', false]);
  const precio = await http.post(S.aprobador, `/api/v1/inventario/compras/ordenes/${c.purchase_order_id}/precios`, {expected_revision: d.revision, lines: [{line: 1, unit_cost: '1'}]});
  assert.equal(precio.status, 403, 'capturar precios sigue con el permiso de costos');
  assert.equal((await aprobar(S.aprobador, c.purchase_order_id, d.revision)).status, 200);
  // En la solicitud: ve los precios de las cotizaciones y elige.
  let r = await http.post(S.almacen, '/api/v1/inventario/compras/solicitudes', {sku_id: await skuDe('SKU-TORNILLO'), warehouse_id: ALMACEN_PRINCIPAL, quantity: '2', reason: 'AUD-21 (prueba)'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const {request_id: id, folio} = r.body;
  r = await http.post(S.almacen, `/api/v1/inventario/compras/solicitudes/${id}/cotizaciones`, {expected_revision: '1', supplier_id: await prv(), unit_cost: '13.5'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const s = (await http.get(S.aprobador, `/api/v1/inventario/compras/solicitudes?q=${encodeURIComponent(folio)}`)).body;
  assert.equal(s.prices_visible, true);
  assert.deepEqual(s.items.find(x => x.id === id).quotes.map(q => [q.unit_cost, q.total]), [['13.5000', '27.00']]);
  r = await http.post(S.aprobador, `/api/v1/inventario/compras/solicitudes/${id}/seleccion`, {expected_revision: '2', quote_id: r.body.quote_id});
  assert.deepEqual([r.status, r.body.status], [200, 'en_aprobacion'], JSON.stringify(r.body));
  // Quien solo consulta el inventario (Técnico) sigue sin entrar a Compras (AUD-21 no lo cambia).
  for (const url of ['/api/v1/inventario/compras/solicitudes', '/api/v1/inventario/compras/ordenes', '/api/v1/inventario/compras/catalogos']) {
    assert.equal((await http.get(S.tecnico, url)).status, 403, url);
  }
});

// AUD-47 (David, 2026-10-07): las reglas de fábrica salen del catálogo de avisos. AUD-61 (David, 2026-10-07): «Compra por aprobar»
// (inventario.compra) y «OC aprobada» (inventario.oc_aprobada) son dos tipos, cada uno con su regla y su audiencia de fábrica.
test('AUD-61: el aviso «Compra por aprobar» se dirige a quien aprueba, no a quien compra; «OC aprobada» es su propio tipo, a quien compra', async () => {
  const regla = async kind => (await owner.query('SELECT panel,email,audience_permission FROM notification_rules WHERE laboratory_id=$1 AND kind=$2', [lab, kind])).rows[0];
  assert.deepEqual(await regla('inventario.compra'), {panel: true, email: false, audience_permission: 'inventario.aprobar_compras'});
  assert.deepEqual(await regla('inventario.oc_aprobada'), {panel: true, email: false, audience_permission: 'inventario.comprar'});
  // Los avisos que emitieron las pruebas de esta suite: los de «inventario.compra» son todos «por aprobar», a quien aprueba; los de
  // las OC aprobadas, del tipo nuevo, a quien compra.
  const avisos = async kind => (await owner.query(`SELECT DISTINCT (title ~ 'por aprobar') AS por_aprobar,audience_permission FROM notifications
    WHERE laboratory_id=$1 AND kind=$2 AND created_at>=$3`, [lab, kind, inicio])).rows;
  assert.deepEqual(await avisos('inventario.compra'), [{por_aprobar: true, audience_permission: 'inventario.aprobar_compras'}]);
  assert.deepEqual(await avisos('inventario.oc_aprobada'), [{por_aprobar: false, audience_permission: 'inventario.comprar'}]);
});
