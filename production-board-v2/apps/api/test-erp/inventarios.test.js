import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, capturarOrden, config, pagosYCostos, ALMACEN_PRINCIPAL, esperarBloqueadas, afirmarEsperaEn} from './helpers.js';
import {createDispatcher} from '../src/dispatcher.js';
import {poolRuntime} from '../src/conexiones.js';

// Módulo Inventarios (026) sobre PostgreSQL real: permisos por rol, comandos con sus rechazos, idempotencia y las
// invariantes del libro mayor (el saldo solo cambia por movimientos). Cada prueba crea sus propios datos (sufijo único),
// así se puede repetir sobre la misma base de prueba.
let app, http, runtime;
const S = {}, W = {}, SKU = {}, CAT = {};
const lab = config.labId;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
let seq = 0;
const codigo = prefijo => `${prefijo}-${sufijo}-${++seq}`;

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  runtime = poolRuntime(config);
  for (const u of ['admin', 'almacen', 'tecnico', 'lectura', 'recepcion', 'coordinador', 'finanzas', 'calidad', 'logistica']) S[u] = await sesion(u);
  S.almacen2 = await sesion('almacen');   // segunda sesión del mismo usuario para las carreras (TRX-04)
  // DEC-5: en la semilla de desarrollo solo el usuario recepcion tiene el rol «Pagos y costos»; estas pruebas usan los perfiles a los que el administrador del laboratorio
  // se lo daría (comando real). Los valores de fábrica se prueban en pagos-costos.test.js.
  await pagosYCostos(http, S.admin, CON_PAGOS);
  // Usuario de prueba con inventario.leer + inventario.configurar (sin costos ni órdenes) para probar visibilidad.
  const uid = randomUUID(), rid = randomUUID();
  await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)', [lab, uid, `Configurador de prueba ${sufijo} · SINTÉTICO`]);
  await owner.query('INSERT INTO roles(laboratory_id,id,label) VALUES($1,$2,$3)', [lab, rid, `Prueba inventario ${sufijo}`]);
  for (const p of ['inventario.leer', 'inventario.configurar']) {
    await owner.query("INSERT INTO role_permissions(id,laboratory_id,role_id,permission,scope,dentist_id) VALUES($1,$2,$3,$4,'laboratorio',NULL)", [randomUUID(), lab, rid, p]);
  }
  await owner.query('INSERT INTO user_roles(laboratory_id,user_id,role_id) VALUES($1,$2,$3)', [lab, uid, rid]);
  S.configurador = await sesion(uid);
  const cat = (await http.get(S.almacen, '/api/v1/inventario/catalogos')).body;
  W.principal = ALMACEN_PRINCIPAL;
  W.produccion = cat.almacenes.find(w => w.code === 'PRODUCCION').id;
  for (const s of cat.articulos) SKU[s.code] = s;
  CAT.estacion = cat.estaciones.find(s => s.code === 'produccion').id;
  CAT.personal = cat.personal[0].id;
});
after(async () => {await pagosYCostos(http, S.admin, CON_PAGOS, false); await app.close(); await runtime.end(); await owner.end();});
const CON_PAGOS = ['admin', 'almacen', 'lectura', 'finanzas'];

// ── Utilidades ─────────────────────────────────────────────────────────────────────────────────────────────────────
const fecha = async (dias = 0) => (await owner.query("SELECT ((clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date+$1::int)::text AS d", [dias])).rows[0].d;
const saldo = async (lotId, wh) => (await owner.query('SELECT coalesce((SELECT on_hand FROM stock_balances WHERE laboratory_id=$1 AND lot_id=$2 AND warehouse_id=$3),0)::text AS q',
  [lab, lotId, wh])).rows[0].q;
// Entrada por la recepción HEREDADA (recibirMaterial) con lote nuevo: el módulo trabaja sobre el mismo libro mayor.
async function recibir(skuCode, quantity, {wh = W.principal, dias = 365} = {}) {
  const r = await http.post(S.almacen, '/api/v1/inventario/recepciones', {contract_version: '1', warehouse_id: wh, reference: `PRUEBA ${sufijo}`,
    lines: [{sku_id: SKU[skuCode].id, new_lot: {code: codigo('L'), expires_at: await fecha(dias)}, quantity}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.lines[0].lot_id;
}
// Espera (hasta 3 s) a que n sesiones de esta base queden esperando un lock del tipo indicado (advisory, transactionid).
async function esperarBloqueo(tipo, n = 1) {
  for (let i = 0; i < 120; i++) {
    const k = (await owner.query(`SELECT count(DISTINCT l.pid)::int AS k FROM pg_locks l JOIN pg_stat_activity a ON a.pid=l.pid
      WHERE NOT l.granted AND l.locktype=$1 AND a.datname=current_database()`, [tipo])).rows[0].k;
    if (k >= n) return;
    await new Promise(res => setTimeout(res, 25));
  }
  assert.fail(`no quedaron ${n} sesiones esperando un lock ${tipo}`);
}
// Lote vencido con existencia: fixture del propietario (el runtime no recibe lotes vencidos, regla 016).
async function loteVencido(skuCode, quantity) {
  const id = randomUUID();
  await owner.query('INSERT INTO stock_lots(laboratory_id,id,sku_id,code,expires_at) VALUES($1,$2,$3,$4,$5::date)', [lab, id, SKU[skuCode].id, codigo('VENC'), await fecha(-3)]);
  await owner.query(`INSERT INTO stock_movements(laboratory_id,id,sku_id,lot_id,warehouse_id,movement_type,quantity,unit,actor_id,reason)
    VALUES($1,$2,$3,$4,$5,'recepcion',$6::numeric,$7,$8,'fixture lote vencido')`, [lab, randomUUID(), SKU[skuCode].id, id, W.principal, quantity, SKU[skuCode].unit, S.almacen.user]);
  return id;
}
// Orden real (alta v2 por Recepción) aprobada e incorporada: devuelve su UP. Las reservas se crean al procesar su evento.
async function ordenConUP(variant = 'Corona de zirconio · EJEMPLO', quantity = '1') {
  const {orderId} = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-001', variant, quantity});
  const d = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`)).body;
  const q = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cotizacion`)).body;
  const r = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: d.revision, priority: 'normal',
    committed_due_date: q.suggested_committed_due_date, incorporar: true});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const unit = (await owner.query('SELECT id,work_id,code FROM production_units WHERE laboratory_id=$1 AND order_id=$2', [lab, orderId])).rows[0];
  const ev = (await owner.query("SELECT id FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND type='orden_enviada'", [lab, orderId])).rows[0].id;
  return {orderId, unitId: unit.id, workId: unit.work_id, unitCode: unit.code, eventId: ev};
}
async function reservar(eventId) {
  const d = createDispatcher(runtime, config, {eventIds: [eventId], onError: e => {throw e;}});
  const s = await d.tick();
  assert.equal(s.published, 1, JSON.stringify(s));
}
async function nuevoArticulo(extra = {}) {
  const r = await http.post(S.almacen, '/api/v1/inventario/articulos', {code: codigo('ART'), name: `Artículo de prueba ${sufijo} · SINTÉTICO`, unit: 'unidad', ...extra});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  SKU[r.body.sku_code] = {id: r.body.sku_id, code: r.body.sku_code, unit: extra.unit ?? 'unidad'};
  return {...r.body, code: r.body.sku_code};
}
async function ajuste(scope, payload) {
  const cur = (await http.get(S.admin, `/api/v1/configuracion/ajustes/${scope}`)).body;
  const r = await http.post(S.admin, `/api/v1/configuracion/ajustes/${scope}`, {expected_revision: cur.revision, payload: {...cur.payload, ...payload}, reason: 'Prueba automatizada (sintético)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return cur.payload;
}
const reservaDe = async (workId, skuCode) => (await owner.query('SELECT id,status,quantity::text AS q,fulfilled::text AS f FROM stock_reservations WHERE laboratory_id=$1 AND work_id=$2 AND sku_id=$3',
  [lab, workId, SKU[skuCode].id])).rows[0];

// ── Pruebas ────────────────────────────────────────────────────────────────────────────────────────────────────────
test('permisos: sesión obligatoria, lectura por rol y costos solo con inventario.costos', async () => {
  const anon = await app.inject({url: '/api/v1/inventario/resumen'});
  assert.equal(anon.statusCode, 401);
  assert.equal((await http.get(S.recepcion, '/api/v1/inventario/resumen')).status, 403);
  assert.equal((await http.get(S.recepcion, '/api/v1/inventario/existencias')).status, 403);
  assert.equal((await http.post(S.recepcion, '/api/v1/inventario/mermas', {kind: 'merma', lot_id: randomUUID(), warehouse_id: W.principal, quantity: '1', reason_code: 'manipulacion'})).status, 403);
  // Técnico: lee existencias (inventario.leer) sin costos; no ve el valor.
  const tec = await http.get(S.tecnico, '/api/v1/inventario/existencias');
  assert.equal(tec.status, 200);
  assert.equal(tec.body.costs.visible, false);
  assert.ok(tec.body.items.length > 0);
  assert.ok(tec.body.items.every(i => !('value' in i) && !('unit_cost' in i)));
  assert.equal(tec.body.value_total, null);
  assert.equal((await http.get(S.tecnico, '/api/v1/inventario/valor')).status, 403);
  const art = (await http.get(S.tecnico, '/api/v1/inventario/articulos')).body.items.find(a => a.code === 'SKU-ZIR-DISCO');
  assert.equal(art.reference_cost, null, 'sin inventario.costos no se proyecta el costo de referencia');
  // Dirección: lee con costos (método vigente) pero no ejecuta comandos.
  const dir = await http.get(S.lectura, '/api/v1/inventario/existencias');
  assert.equal(dir.body.costs.visible, true);
  assert.ok(dir.body.costs.method);
  assert.ok(dir.body.items.some(i => i.value !== null));
  assert.equal((await http.get(S.lectura, '/api/v1/inventario/valor')).status, 200);
  assert.equal((await http.post(S.lectura, '/api/v1/inventario/transferencias', {lot_id: randomUUID(), from_warehouse_id: W.principal, to_warehouse_id: W.produccion, quantity: '1'})).status, 403);
  // CX-02 (D6 opción B): el traspaso entre almacenes es solo de Almacén; Coordinación (que surte y devuelve) y el técnico no traspasan.
  for (const u of ['coordinador', 'tecnico']) {
    assert.equal((await http.post(S[u], '/api/v1/inventario/transferencias', {lot_id: randomUUID(), from_warehouse_id: W.principal, to_warehouse_id: W.produccion, quantity: '1'})).status, 403, `${u} no traspasa`);
  }
  assert.equal((await http.post(S.coordinador, '/api/v1/inventario/almacenes', {code: 'X', name: 'X', kind: 'otro'})).status, 403);
  // Compras: solo comprar o costos.
  assert.equal((await http.get(S.tecnico, '/api/v1/inventario/compras/ordenes')).status, 403);
  assert.equal((await http.get(S.finanzas, '/api/v1/inventario/compras/ordenes')).status, 200);
  // Cuerpo inválido: 400 antes de tocar la base.
  assert.equal((await http.post(S.almacen, '/api/v1/inventario/mermas', {kind: 'merma'})).status, 400);
});

test('almacenes: alta idempotente, edición con revisión, ubicaciones y desactivación con reglas', async () => {
  const code = codigo('ALM');
  const body = {code, name: `Almacén de prueba ${sufijo}`, kind: 'otro', address: 'Dirección de ensayo'};
  const r = await http.post(S.almacen, '/api/v1/inventario/almacenes', body);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const replay = await http.post(S.almacen, '/api/v1/inventario/almacenes', body, {key: r.key});
  assert.deepEqual(replay.body, r.body);
  assert.equal((await http.post(S.almacen, '/api/v1/inventario/almacenes', {...body, name: 'otro'}, {key: r.key})).body.code, 'OPERACION_REUTILIZADA');
  const dup = await http.post(S.almacen, '/api/v1/inventario/almacenes', body);
  assert.equal(dup.status, 409);
  assert.equal(dup.body.code, 'CODIGO_DUPLICADO');
  const id = r.body.warehouse_id;
  let w = (await http.get(S.almacen, `/api/v1/inventario/almacenes/${id}`)).body;
  assert.equal(w.revision, '1');
  assert.equal(w.kind, 'otro');
  let e = await http.post(S.admin, `/api/v1/inventario/almacenes/${id}`, {expected_revision: '1', name: 'Almacén editado (prueba)', kind: 'salida'});
  assert.equal(e.status, 200, JSON.stringify(e.body));
  assert.equal(e.body.revision, '2');
  e = await http.post(S.admin, `/api/v1/inventario/almacenes/${id}`, {expected_revision: '1', name: 'otra', kind: 'salida'});
  assert.equal(e.body.code, 'REVISION_CAMBIO');
  assert.equal((await owner.query('SELECT display_name FROM warehouses WHERE laboratory_id=$1 AND id=$2', [lab, id])).rows[0].display_name, 'Almacén editado (prueba)');
  // La tabla protegida sigue cerrada al runtime: solo la función controlada la cambia.
  await assert.rejects(runtime.query("UPDATE warehouses SET display_name='x' WHERE laboratory_id=$1 AND id=$2", [lab, id]), /runtime cannot edit/);
  // Ubicaciones.
  const u = await http.post(S.almacen, `/api/v1/inventario/almacenes/${id}/ubicaciones`, {code: 'L-1', label: 'Estante de prueba'});
  assert.equal(u.status, 201);
  assert.equal((await http.post(S.almacen, `/api/v1/inventario/almacenes/${id}/ubicaciones`, {code: 'L-1', label: 'Repetida'})).body.code, 'CODIGO_DUPLICADO');
  // Desactivación: no con existencia, nunca el predeterminado; sí vacío.
  await recibir('SKU-YESO-IV', '10', {wh: id});
  const des = await http.post(S.almacen, `/api/v1/inventario/almacenes/${id}/estado`, {expected_revision: '2', active: false, reason: 'Prueba'});
  assert.equal(des.status, 409);
  assert.equal(des.body.code, 'ALMACEN_CON_EXISTENCIA');
  const pred = (await http.get(S.almacen, `/api/v1/inventario/almacenes/${W.principal}`)).body;
  assert.equal((await http.post(S.almacen, `/api/v1/inventario/almacenes/${W.principal}/estado`, {expected_revision: pred.revision, active: false, reason: 'Prueba'})).body.code, 'ALMACEN_PREDETERMINADO');
  const vacio = await http.post(S.almacen, '/api/v1/inventario/almacenes', {code: codigo('ALM'), name: 'Vacío (prueba)', kind: 'otro'});
  const off = await http.post(S.almacen, `/api/v1/inventario/almacenes/${vacio.body.warehouse_id}/estado`, {expected_revision: '1', active: false, reason: 'Ya no se usa (prueba)'});
  assert.equal(off.status, 200, JSON.stringify(off.body));
  assert.equal(off.body.active, false);
  assert.equal((await owner.query('SELECT active FROM warehouses WHERE laboratory_id=$1 AND id=$2', [lab, vacio.body.warehouse_id])).rows[0].active, false);
  const audit = (await owner.query("SELECT action FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2 ORDER BY occurred_at", [lab, vacio.body.warehouse_id])).rows.map(a => a.action);
  assert.deepEqual(audit, ['almacen_creado', 'almacen_desactivado']);
});

test('catálogo: alta y edición de artículo con unidad, presentación, rendimiento y costo protegido', async () => {
  const a = await nuevoArticulo({unit: 'g', category_code: 'consumibles', presentation: 'Bolsa x 1 kg', purchase_unit: 'bolsa', purchase_factor: '1000', reference_cost: '0.5'});
  assert.equal(a.revision, '1');
  const sku = (await owner.query('SELECT unit,synthetic,active FROM skus WHERE laboratory_id=$1 AND id=$2', [lab, a.sku_id])).rows[0];
  // Un artículo creado con el comando es dato real: no lleva la marca de ensayo.
  assert.deepEqual(sku, {unit: 'g', synthetic: false, active: true});
  let r = await http.post(S.almacen, '/api/v1/inventario/articulos', {code: codigo('ART'), name: 'Unidad inválida', unit: 'kg'});
  assert.equal(r.status, 422);
  assert.equal(r.body.code, 'UNIDAD_INVALIDA');
  r = await http.post(S.almacen, '/api/v1/inventario/articulos', {code: codigo('ART'), name: 'Sin factor', unit: 'g', purchase_unit: 'bolsa'});
  assert.equal(r.status, 400);
  assert.equal((await http.post(S.almacen, '/api/v1/inventario/articulos', {code: a.code, name: 'Repetido', unit: 'g'})).body.code, 'CODIGO_DUPLICADO');
  assert.equal((await http.post(S.tecnico, '/api/v1/inventario/articulos', {code: codigo('ART'), name: 'x', unit: 'g'})).status, 403);
  r = await http.post(S.almacen, `/api/v1/inventario/articulos/${a.sku_id}`, {expected_revision: '1', name: 'Artículo editado (prueba)', category_code: 'consumibles',
    presentation: 'Bolsa x 500 g', purchase_unit: 'bolsa', purchase_factor: '500', yield_per_unit: '4', yield_label: 'piezas'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.revision, '2');
  let p = (await owner.query('SELECT presentation,purchase_factor::text AS f,yield_per_unit::text AS y,reference_cost::text AS c FROM inventory_sku_profiles WHERE laboratory_id=$1 AND sku_id=$2',
    [lab, a.sku_id])).rows[0];
  assert.deepEqual(p, {presentation: 'Bolsa x 500 g', f: '500.0000', y: '4.0000', c: '0.5000'}, 'sin enviar costo se conserva el vigente');
  // Quien configura sin inventario.costos no puede tocar el costo de referencia; el resto del perfil sí.
  r = await http.post(S.configurador, `/api/v1/inventario/articulos/${a.sku_id}`, {expected_revision: '2', name: 'Editado', reference_cost: '9'});
  assert.equal(r.status, 403);
  r = await http.post(S.configurador, `/api/v1/inventario/articulos/${a.sku_id}`, {expected_revision: '2', name: 'Editado sin costo', storage: 'Seco'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  p = (await owner.query('SELECT reference_cost::text AS c FROM inventory_sku_profiles WHERE laboratory_id=$1 AND sku_id=$2', [lab, a.sku_id])).rows[0];
  assert.equal(p.c, '0.5000');
  // Desactivación: no con existencia ni en receta; sí sin uso.
  const zir = (await http.get(S.almacen, `/api/v1/inventario/articulos/${SKU['SKU-ZIR-DISCO'].id}`)).body;
  r = await http.post(S.almacen, `/api/v1/inventario/articulos/${SKU['SKU-ZIR-DISCO'].id}/estado`, {expected_revision: zir.sku.profile_revision, active: false, reason: 'Prueba'});
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'ARTICULO_CON_EXISTENCIA');
  r = await http.post(S.almacen, `/api/v1/inventario/articulos/${a.sku_id}/estado`, {expected_revision: '3', active: false, reason: 'Descontinuado (prueba)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await owner.query('SELECT active FROM skus WHERE laboratory_id=$1 AND id=$2', [lab, a.sku_id])).rows[0].active, false);
  r = await http.post(S.almacen, `/api/v1/inventario/articulos/${a.sku_id}/estado`, {expected_revision: '4', active: true, reason: 'Se reactiva (prueba)'});
  assert.equal(r.status, 200);
});

test('transferencia: par de movimientos ligados, sin saldo negativo, cobertura de reservas y retenciones', async () => {
  const lot = await recibir('SKU-COCR', '50');
  const r = await http.post(S.almacen, '/api/v1/inventario/transferencias', {lot_id: lot, from_warehouse_id: W.principal, to_warehouse_id: W.produccion, quantity: '20', reason: 'Surtido a colado (prueba)'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.match(r.body.folio, /^TR-\d{5}$/);
  assert.equal(await saldo(lot, W.principal), '30.0000');
  assert.equal(await saldo(lot, W.produccion), '20.0000');
  const movs = (await owner.query(`SELECT m.movement_type,m.quantity::text AS q,m.warehouse_id FROM inventory_transfers t JOIN stock_movements m ON m.laboratory_id=t.laboratory_id
    AND m.id IN (t.out_movement_id,t.in_movement_id) WHERE t.laboratory_id=$1 AND t.id=$2 ORDER BY m.quantity`, [lab, r.body.transfer_id])).rows;
  assert.deepEqual(movs.map(m => [m.movement_type, m.q]), [['ajuste', '-20.0000'], ['ajuste', '20.0000']]);
  const k = (await http.get(S.tecnico, `/api/v1/inventario/kardex?lot_id=${lot}`)).body.items;
  assert.deepEqual(k.map(x => x.kind).sort(), ['recepcion', 'transferencia', 'transferencia']);
  assert.equal(k.find(x => x.quantity === '-20.0000').origin.transfer.counterpart_code, 'PRODUCCION');
  let e = await http.post(S.almacen, '/api/v1/inventario/transferencias', {lot_id: lot, from_warehouse_id: W.principal, to_warehouse_id: W.produccion, quantity: '100'});
  assert.equal(e.body.code, 'EXISTENCIA_INSUFICIENTE');
  e = await http.post(S.almacen, '/api/v1/inventario/transferencias', {lot_id: lot, from_warehouse_id: W.principal, to_warehouse_id: W.principal, quantity: '1'});
  assert.equal(e.status, 422);
  // Retención: el lote retenido no se transfiere; aparece como cuarentena en existencias; se libera una sola vez.
  const h = await http.post(S.almacen, '/api/v1/inventario/retenciones', {lot_id: lot, warehouse_id: null, kind: 'cuarentena', reason: 'Inspección (prueba)'});
  assert.equal(h.status, 201, JSON.stringify(h.body));
  assert.equal((await http.post(S.almacen, '/api/v1/inventario/retenciones', {lot_id: lot, warehouse_id: null, kind: 'cuarentena', reason: 'otra'})).body.code, 'RETENCION_EXISTENTE');
  e = await http.post(S.almacen, '/api/v1/inventario/transferencias', {lot_id: lot, from_warehouse_id: W.principal, to_warehouse_id: W.produccion, quantity: '1'});
  assert.equal(e.body.code, 'LOTE_RETENIDO');
  const ex = (await http.get(S.tecnico, `/api/v1/inventario/existencias?lot_id=${lot}`)).body.items;
  assert.ok(ex.length === 2 && ex.every(i => i.state === 'cuarentena' && i.eligible === false));
  assert.equal((await http.post(S.tecnico, `/api/v1/inventario/retenciones/${h.body.hold_id}/liberacion`, {reason: 'x'})).status, 403);
  assert.equal((await http.post(S.almacen, `/api/v1/inventario/retenciones/${h.body.hold_id}/liberacion`, {reason: 'Inspección conforme (prueba)'})).status, 200);
  assert.equal((await http.post(S.almacen, `/api/v1/inventario/retenciones/${h.body.hold_id}/liberacion`, {reason: 'de nuevo'})).body.code, 'RETENCION_LIBERADA');
  // Cobertura: la salida de un lote elegible no puede tomar existencia protegida por una reserva del mismo almacén.
  const a = await nuevoArticulo();
  const loteA = await recibir(a.code, '5');
  const o = await ordenConUP('Rebase de prótesis · EJEMPLO');
  // El evento de la orden se procesa antes de agregar la reserva de prueba: así su postcondición (reservas = demanda del
  // evento) no ve filas ajenas si otro proceso publica el evento después.
  await reservar(o.eventId);
  await owner.query(`INSERT INTO stock_reservations(laboratory_id,id,order_id,work_id,sku_id,warehouse_id,quantity,unit,status,source_event_id)
    VALUES($1,$2,$3,$4,$5,$6,4,'unidad','reservada',$7)`, [lab, randomUUID(), o.orderId, o.workId, a.sku_id, W.principal, o.eventId]);
  e = await http.post(S.almacen, '/api/v1/inventario/transferencias', {lot_id: loteA, from_warehouse_id: W.principal, to_warehouse_id: W.produccion, quantity: '2'});
  assert.equal(e.status, 409);
  assert.equal(e.body.code, 'COBERTURA_INSUFICIENTE');
  e = await http.post(S.almacen, '/api/v1/inventario/transferencias', {lot_id: loteA, from_warehouse_id: W.principal, to_warehouse_id: W.produccion, quantity: '1'});
  assert.equal(e.status, 201, JSON.stringify(e.body));
});

test('merma y baja: motivo del catálogo, referencias estructuradas y nunca saldo negativo', async () => {
  const lot = await recibir('SKU-RESINA', '100');
  const r = await http.post(S.almacen, '/api/v1/inventario/mermas', {kind: 'merma', lot_id: lot, warehouse_id: W.principal, quantity: '10', reason_code: 'manipulacion',
    station_id: CAT.estacion, staff_id: CAT.personal, note: 'Derrame al mezclar (prueba)'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.match(r.body.folio, /^MER-\d{5}$/);
  assert.equal(await saldo(lot, W.principal), '90.0000');
  const row = (await owner.query(`SELECT lo.reason_code,lo.station_id,m.movement_type,m.quantity::text AS q FROM inventory_losses lo JOIN stock_movements m
    ON (m.laboratory_id,m.id)=(lo.laboratory_id,lo.movement_id) WHERE lo.laboratory_id=$1 AND lo.id=$2`, [lab, r.body.loss_id])).rows[0];
  assert.deepEqual(row, {reason_code: 'manipulacion', station_id: CAT.estacion, movement_type: 'merma', q: '-10.0000'});
  assert.equal((await http.post(S.almacen, '/api/v1/inventario/mermas', {kind: 'merma', lot_id: lot, warehouse_id: W.principal, quantity: '1', reason_code: 'inexistente'})).status, 422);
  const sobre = await http.post(S.almacen, '/api/v1/inventario/mermas', {kind: 'merma', lot_id: lot, warehouse_id: W.principal, quantity: '1000', reason_code: 'manipulacion'});
  assert.equal(sobre.body.code, 'EXISTENCIA_INSUFICIENTE');
  assert.equal(await saldo(lot, W.principal), '90.0000');
  assert.equal((await http.post(S.tecnico, '/api/v1/inventario/mermas', {kind: 'merma', lot_id: lot, warehouse_id: W.principal, quantity: '1', reason_code: 'manipulacion'})).status, 403);
  // Baja de un lote vencido (la merma sí puede salir de un lote no elegible).
  const venc = await loteVencido('SKU-COLORANTE', '3');
  const b = await http.post(S.almacen, '/api/v1/inventario/mermas', {kind: 'baja', lot_id: venc, warehouse_id: W.principal, quantity: '3', reason_code: 'caducidad'});
  assert.equal(b.status, 201, JSON.stringify(b.body));
  assert.equal(await saldo(venc, W.principal), '0.0000');
  const lista = (await http.get(S.lectura, '/api/v1/inventario/mermas?motivo=manipulacion')).body;
  assert.ok(lista.items.some(i => i.id === r.body.loss_id && i.value !== null && i.station === 'Producción'));
  assert.ok(lista.by_reason.some(x => x.key === 'manipulacion'));
  const sinCostos = (await http.get(S.tecnico, '/api/v1/inventario/mermas')).body;
  assert.ok(sinCostos.items.length > 0 && sinCostos.items.every(i => i.value === null) && sinCostos.total.valor === null);
});

test('consumo por UP: aplica a la reserva del trabajo, exige lote elegible y cobertura; devolución acotada', async () => {
  const o = await ordenConUP('Corona de zirconio · EJEMPLO');
  await reservar(o.eventId);
  assert.equal((await reservaDe(o.workId, 'SKU-ZIR-DISCO')).status, 'reservada');
  const lotZ = await recibir('SKU-ZIR-DISCO', '3'), lotC = await recibir('SKU-COLORANTE', '5');
  // El técnico (produccion.operar) registra el consumo de su estación con lote y cantidad.
  const r = await http.post(S.tecnico, '/api/v1/inventario/consumos', {unit_id: o.unitId, warehouse_id: W.principal,
    lines: [{lot_id: lotZ, quantity: '1'}, {lot_id: lotC, quantity: '0.2'}], station_id: CAT.estacion, staff_id: CAT.personal, note: 'Fresado (prueba)'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.deepEqual(r.body.lines.map(l => l.applied_to_reservation).sort(), ['0.2000', '1.0000']);
  assert.ok(r.body.reservations.length === 2 && r.body.reservations.every(x => x.status === 'surtida'), JSON.stringify(r.body.reservations));
  const z = await reservaDe(o.workId, 'SKU-ZIR-DISCO');
  assert.deepEqual([z.status, z.f], ['surtida', '1.0000']);
  assert.equal(await saldo(lotZ, W.principal), '2.0000');
  const mov = (await owner.query("SELECT order_id,work_id,quantity::text AS q FROM stock_movements WHERE laboratory_id=$1 AND lot_id=$2 AND movement_type='consumo'", [lab, lotZ])).rows[0];
  assert.deepEqual(mov, {order_id: o.orderId, work_id: o.workId, q: '-1.0000'});
  // La lectura del núcleo (Producción) ve el material de la UP como consumido: el consumo directo satisface la demanda (040).
  const up = (await http.get(S.coordinador, '/api/v1/produccion/unidades')).body.items.find(u => u.unit_id === o.unitId);
  assert.equal(up.materials_status, 'consumido');
  const det = (await http.get(S.tecnico, `/api/v1/inventario/consumo-up/${o.unitId}`)).body;
  assert.equal(det.materials.find(m => m.sku_code === 'SKU-ZIR-DISCO').neto, '1.0000');
  // Consumo adicional (sin reserva pendiente) sobre existencia libre: supera lo estimado, así que exige un motivo del catálogo
  // (D20); sin él no se registra nada.
  const sinMotivo = await http.post(S.tecnico, '/api/v1/inventario/consumos', {unit_id: o.unitId, warehouse_id: W.principal, lines: [{lot_id: lotZ, quantity: '0.5'}]});
  assert.deepEqual([sinMotivo.status, sinMotivo.body.code], [422, 'MOTIVO_EXCESO_REQUERIDO']);
  assert.equal(await saldo(lotZ, W.principal), '2.0000');
  const extra = await http.post(S.tecnico, '/api/v1/inventario/consumos', {unit_id: o.unitId, warehouse_id: W.principal, lines: [{lot_id: lotZ, quantity: '0.5'}],
    excess_reason_code: 'repeticion'});
  assert.equal(extra.status, 201, JSON.stringify(extra.body));
  assert.deepEqual([extra.body.lines[0].applied_to_reservation, extra.body.lines[0].excess_quantity, extra.body.lines[0].excess_reason_code], ['0.0000', '0.5000', 'repeticion']);
  // Lote retenido, lote vencido y lote en recall: rechazados.
  const h = await http.post(S.almacen, '/api/v1/inventario/retenciones', {lot_id: lotZ, warehouse_id: W.principal, kind: 'danado', reason: 'Golpe (prueba)'});
  let e = await http.post(S.tecnico, '/api/v1/inventario/consumos', {unit_id: o.unitId, warehouse_id: W.principal, lines: [{lot_id: lotZ, quantity: '0.1'}]});
  assert.equal(e.body.code, 'LOTE_RETENIDO');
  await http.post(S.almacen, `/api/v1/inventario/retenciones/${h.body.hold_id}/liberacion`, {reason: 'Revisado sin daño (prueba)'});
  const venc = await loteVencido('SKU-ZIR-DISCO', '2');
  e = await http.post(S.tecnico, '/api/v1/inventario/consumos', {unit_id: o.unitId, warehouse_id: W.principal, lines: [{lot_id: venc, quantity: '1'}]});
  assert.equal(e.body.code, 'LOTE_NO_ELEGIBLE');
  const recallLot = (await owner.query("SELECT id FROM stock_lots WHERE laboratory_id=$1 AND code='ZR-2026-0790'", [lab])).rows[0]?.id;
  if (recallLot) {
    e = await http.post(S.tecnico, '/api/v1/inventario/consumos', {unit_id: o.unitId, warehouse_id: W.principal, lines: [{lot_id: recallLot, quantity: '1'}]});
    assert.equal(e.body.code, 'LOTE_RETENIDO');
  }
  assert.equal((await http.post(S.recepcion, '/api/v1/inventario/consumos', {unit_id: o.unitId, warehouse_id: W.principal, lines: [{lot_id: lotZ, quantity: '0.1'}]})).status, 403);
  // Devolución por UP: solo lo entregado al trabajo y aún sin consumir (su custodia), por quien surte. Lo consumido directo del
  // almacén no vuelve: una devolución no borra consumo real ni crea existencia.
  assert.equal((await http.post(S.tecnico, '/api/v1/inventario/devoluciones', {unit_id: o.unitId, lot_id: lotZ, warehouse_id: W.principal, quantity: '0.5'})).status, 403);
  e = await http.post(S.almacen, '/api/v1/inventario/devoluciones', {unit_id: o.unitId, lot_id: lotZ, warehouse_id: W.principal, quantity: '0.5', note: 'Sobrante (prueba)'});
  assert.equal(e.body.code, 'DEVOLUCION_EXCEDE');
  assert.equal(await saldo(lotZ, W.principal), '1.5000', 'consumido 1.5 de 3: nada vuelve');
});

test('retención: el surtido heredado rechaza el lote retenido (409) y un INSERT directo tampoco lo saca', async () => {
  const o = await ordenConUP('Corona de zirconio · EJEMPLO');
  await reservar(o.eventId);
  const lot = await recibir('SKU-ZIR-DISCO', '2');
  const h = await http.post(S.almacen, '/api/v1/inventario/retenciones', {lot_id: lot, warehouse_id: null, kind: 'bloqueo', reason: 'Prueba de defensa en la base'});
  assert.equal(h.status, 201);
  const res = await reservaDe(o.workId, 'SKU-ZIR-DISCO');
  // Surtido heredado: la elegibilidad compartida (stock-availability.js) excluye el lote retenido, en la consulta de lotes
  // y en el comando (409 LOTE_NO_ELEGIBLE, rechazo limpio); el disparador de 026 queda como defensa en la base.
  const lotes = await http.get(S.almacen, `/api/v1/inventario/ordenes/${o.orderId}/lotes?sku_id=${SKU['SKU-ZIR-DISCO'].id}&warehouse_id=${W.principal}`);
  assert.equal(lotes.status, 200, JSON.stringify(lotes.body));
  const retenido = lotes.body.lots.find(x => x.lot_id === lot);
  assert.equal(retenido.eligible, false);
  assert.match(retenido.ineligible_reason, /retenido/);
  const s = await http.post(S.almacen, '/api/v1/inventario/surtidos', {contract_version: '1', order_id: o.orderId, warehouse_id: W.principal,
    lines: [{reservation_id: res.id, lot_id: lot, quantity: '1'}]});
  assert.equal(s.status, 409, JSON.stringify(s.body));
  assert.equal(s.body.code, 'LOTE_NO_ELEGIBLE');
  assert.equal(await saldo(lot, W.principal), '2.0000');
  assert.equal((await reservaDe(o.workId, 'SKU-ZIR-DISCO')).f, '0.0000');
  await assert.rejects(runtime.query(`INSERT INTO stock_movements(laboratory_id,id,sku_id,lot_id,warehouse_id,movement_type,quantity,unit,order_id,work_id,actor_id,reason)
    VALUES($1,$2,$3,$4,$5,'consumo',-1,'disco',$6,$7,$8,'directo')`, [lab, randomUUID(), SKU['SKU-ZIR-DISCO'].id, lot, W.principal, o.orderId, o.workId, S.almacen.user]),
  e => e.code === 'P0I01');
  // Liberado, el surtido heredado vuelve a funcionar con el mismo lote.
  await http.post(S.almacen, `/api/v1/inventario/retenciones/${h.body.hold_id}/liberacion`, {reason: 'Fin de prueba'});
  const ok = await http.post(S.almacen, '/api/v1/inventario/surtidos', {contract_version: '1', order_id: o.orderId, warehouse_id: W.principal,
    lines: [{reservation_id: res.id, lot_id: lot, quantity: '1'}]});
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  assert.equal(await saldo(lot, W.principal), '1.0000');
});

test('unidad abierta: apertura con traspaso, atribución por piezas, remanente como merma al cerrar', async () => {
  const o = await ordenConUP('Corona de zirconio · EJEMPLO');
  const lot = await recibir('SKU-ZIR-DISCO', '2');
  const r = await http.post(S.almacen, '/api/v1/inventario/unidades-abiertas', {lot_id: lot, from_warehouse_id: W.principal, to_warehouse_id: W.produccion, machine: 'Fresadora (prueba)'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.match(r.body.transfer_folio, /^TR-/);
  assert.equal(r.body.capacity, '8.0000');
  assert.equal(await saldo(lot, W.principal), '1.0000');
  assert.equal(await saldo(lot, W.produccion), '1.0000');
  const a = await http.post(S.tecnico, `/api/v1/inventario/unidades-abiertas/${r.body.open_unit_id}/atribucion`, {unit_id: o.unitId, pieces: '2'});
  assert.equal(a.status, 201, JSON.stringify(a.body));
  assert.equal(a.body.lines[0].quantity, '0.2500');
  assert.equal(a.body.remaining, '0.7500');
  let e = await http.post(S.tecnico, `/api/v1/inventario/unidades-abiertas/${r.body.open_unit_id}/atribucion`, {unit_id: o.unitId, quantity: '0.8'});
  assert.equal(e.body.code, 'FRACCION_EXCEDE');
  e = await http.post(S.tecnico, `/api/v1/inventario/unidades-abiertas/${r.body.open_unit_id}/atribucion`, {unit_id: o.unitId, pieces: '1', quantity: '0.1'});
  assert.equal(e.status, 400);
  const c = await http.post(S.almacen, `/api/v1/inventario/unidades-abiertas/${r.body.open_unit_id}/cierre`, {expected_revision: '1', reason_code: 'remanente', note: 'Disco agotado (prueba)'});
  assert.equal(c.status, 200, JSON.stringify(c.body));
  assert.equal(c.body.waste, '0.7500');
  assert.match(c.body.loss_folio, /^MER-/);
  assert.equal(await saldo(lot, W.produccion), '0.0000');
  e = await http.post(S.tecnico, `/api/v1/inventario/unidades-abiertas/${r.body.open_unit_id}/atribucion`, {unit_id: o.unitId, pieces: '1'});
  assert.equal(e.body.code, 'UNIDAD_CERRADA');
  const cocr = await recibir('SKU-COCR', '5');
  e = await http.post(S.almacen, '/api/v1/inventario/unidades-abiertas', {lot_id: cocr, from_warehouse_id: W.principal, to_warehouse_id: W.produccion});
  assert.equal(e.body.code, 'SIN_RENDIMIENTO');
  const lista = (await http.get(S.tecnico, '/api/v1/inventario/unidades-abiertas?estado=todas')).body.items.find(u => u.id === r.body.open_unit_id);
  assert.deepEqual([lista.status, lista.used, lista.waste, lista.remaining], ['cerrada', '0.2500', '0.7500', '0.0000']);
});

test('unidad abierta: cerrar con remanente registra merma y exige inventario.ajustar (403 sin efectos); sin remanente basta consumir', async () => {
  const o = await ordenConUP('Corona de zirconio · EJEMPLO');
  const lot = await recibir('SKU-ZIR-DISCO', '2');
  const r = await http.post(S.almacen, '/api/v1/inventario/unidades-abiertas', {lot_id: lot, from_warehouse_id: W.principal, to_warehouse_id: W.produccion, machine: 'Fresadora (prueba de permisos)'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const id = r.body.open_unit_id;
  const a = await http.post(S.tecnico, `/api/v1/inventario/unidades-abiertas/${id}/atribucion`, {unit_id: o.unitId, pieces: '2'});
  assert.equal(a.body.remaining, '0.7500');
  const huella = async () => (await owner.query(`SELECT ou.status,ou.revision::text AS revision,ou.closed_at IS NOT NULL AS cerrada,
      (SELECT count(*)::int FROM inventory_losses l WHERE l.laboratory_id=ou.laboratory_id AND l.open_unit_id=ou.id) AS mermas,
      (SELECT count(*)::int FROM stock_movements m WHERE m.laboratory_id=ou.laboratory_id AND m.lot_id=ou.lot_id) AS movimientos,
      (SELECT count(*)::int FROM audit_entries x WHERE x.laboratory_id=ou.laboratory_id AND x.entity_id=ou.id) AS auditoria
    FROM inventory_open_units ou WHERE ou.laboratory_id=$1 AND ou.id=$2`, [config.labId, id])).rows[0];
  const operaciones = async key => (await owner.query('SELECT count(*)::int AS n FROM operations WHERE laboratory_id=$1 AND operation_id=$2', [config.labId, key])).rows[0].n;
  const antes = await huella();
  const existencia = await saldo(lot, W.produccion);
  // El técnico consume, pero no ajusta inventario: con remanente, 403 y nada cambia (ni la unidad, ni merma, ni existencias).
  let c = await http.post(S.tecnico, `/api/v1/inventario/unidades-abiertas/${id}/cierre`, {expected_revision: antes.revision, reason_code: 'remanente', note: 'Sin permiso de ajuste (prueba)'});
  assert.equal(c.status, 403, JSON.stringify(c.body));
  assert.equal(c.body.code, 'NO_AUTORIZADO');
  assert.deepEqual(await huella(), antes, 'el rechazo no deja escrituras parciales');
  assert.equal(await saldo(lot, W.produccion), existencia);
  assert.equal(await operaciones(c.key), 0, 'ni siquiera el registro de la operación');
  // Sin remanente: el técnico atribuye el resto y cierra sin merma con su permiso vigente de consumir.
  const resto = await http.post(S.tecnico, `/api/v1/inventario/unidades-abiertas/${id}/atribucion`, {unit_id: o.unitId, quantity: '0.75'});
  assert.equal(resto.status, 201, JSON.stringify(resto.body));
  assert.equal(resto.body.remaining, '0.0000');
  c = await http.post(S.tecnico, `/api/v1/inventario/unidades-abiertas/${id}/cierre`, {expected_revision: (await huella()).revision, reason_code: 'remanente', note: 'Disco consumido (prueba)'});
  assert.equal(c.status, 200, JSON.stringify(c.body));
  assert.deepEqual([c.body.waste, c.body.loss_folio], ['0.0000', null]);
  const despues = await huella();
  assert.deepEqual([despues.status, despues.mermas], ['cerrada', 0], 'cerrada sin merma');
});

test('conteo cíclico: sistema desde el saldo, aprobación con ajuste, segregación y tolerancia configurables', async () => {
  const lot = await recibir('SKU-YESO-IV', '500');
  const r = await http.post(S.almacen, '/api/v1/inventario/conteos', {warehouse_id: W.principal, scope: 'lote', lot_id: lot, notes: 'Prueba'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal((await http.post(S.almacen, '/api/v1/inventario/conteos', {warehouse_id: W.principal, scope: 'lote', lot_id: lot})).body.code, 'CONTEO_EN_CURSO');
  assert.equal((await http.post(S.tecnico, '/api/v1/inventario/conteos', {warehouse_id: W.principal, scope: 'lote', lot_id: lot})).status, 403);
  let k = (await http.get(S.almacen, `/api/v1/inventario/conteos/${r.body.count_id}`)).body;
  assert.equal(k.lines[0].expected_qty, '500.0000');
  let x = await http.post(S.almacen, `/api/v1/inventario/conteos/${r.body.count_id}/lineas`, {expected_revision: '1', lines: [{line: 1, counted_qty: '490', note: 'Saco húmedo'}]});
  assert.equal(x.status, 200, JSON.stringify(x.body));
  assert.equal((await http.post(S.almacen, `/api/v1/inventario/conteos/${r.body.count_id}/envio`, {expected_revision: '1'})).body.code, 'REVISION_CAMBIO');
  x = await http.post(S.almacen, `/api/v1/inventario/conteos/${r.body.count_id}/envio`, {expected_revision: '2'});
  assert.equal(x.status, 200, JSON.stringify(x.body));
  assert.equal(x.body.status, 'en_revision');
  assert.equal(await saldo(lot, W.principal), '500.0000', 'nada se ajusta antes de aprobar');
  x = await http.post(S.almacen, `/api/v1/inventario/conteos/${r.body.count_id}/decision`, {expected_revision: '3', decision: 'aprobar', note: 'Diferencia justificada (prueba)'});
  assert.equal(x.status, 200, JSON.stringify(x.body));
  assert.deepEqual([x.body.status, x.body.adjustments], ['aprobado', 1]);
  assert.equal(await saldo(lot, W.principal), '490.0000');
  const adj = (await owner.query(`SELECT m.movement_type,m.quantity::text AS q FROM inventory_count_lines l JOIN stock_movements m ON (m.laboratory_id,m.id)=(l.laboratory_id,l.adjustment_movement_id)
    WHERE l.laboratory_id=$1 AND l.count_id=$2`, [lab, r.body.count_id])).rows[0];
  assert.deepEqual(adj, {movement_type: 'ajuste', q: '-10.0000'});
  // Conteo móvil sin diferencia: conciliado sin movimientos.
  const m = await http.post(S.almacen, '/api/v1/inventario/conteos/movil', {lot_id: lot, warehouse_id: W.principal, counted_qty: '490'});
  assert.equal(m.status, 201, JSON.stringify(m.body));
  assert.deepEqual([m.body.status, m.body.differences, m.body.adjustments], ['aprobado', 0, 0]);
  // Segregación: con aprobador_distinto, quien contó no aprueba; Administración sí.
  const previo = await ajuste('inventario.conteos', {aprobador_distinto: true});
  try {
    const c2 = await http.post(S.almacen, '/api/v1/inventario/conteos/movil', {lot_id: lot, warehouse_id: W.principal, counted_qty: '480'});
    assert.equal(c2.body.status, 'en_revision');
    const det = (await http.get(S.almacen, `/api/v1/inventario/conteos/${c2.body.count_id}`)).body;
    x = await http.post(S.almacen, `/api/v1/inventario/conteos/${c2.body.count_id}/decision`, {expected_revision: det.revision, decision: 'aprobar', note: 'Yo mismo'});
    assert.equal(x.body.code, 'APROBADOR_DISTINTO');
    x = await http.post(S.admin, `/api/v1/inventario/conteos/${c2.body.count_id}/decision`, {expected_revision: det.revision, decision: 'rechazar', note: 'Repetir conteo (prueba)'});
    assert.equal(x.body.status, 'rechazado');
    assert.equal(await saldo(lot, W.principal), '490.0000');
  } finally {await ajuste('inventario.conteos', previo);}
  // Tolerancia: una diferencia dentro del porcentaje configurado se aplica al enviar.
  const antes = await ajuste('inventario.conteos', {tolerancia_pct: 5});
  try {
    const c3 = await http.post(S.almacen, '/api/v1/inventario/conteos/movil', {lot_id: lot, warehouse_id: W.principal, counted_qty: '485'});
    assert.deepEqual([c3.body.status, c3.body.adjustments], ['aprobado', 1]);
    assert.equal(await saldo(lot, W.principal), '485.0000');
  } finally {await ajuste('inventario.conteos', antes);}
  // INV-11 (David, 2026-10-06): el conteo móvil sigue el ajuste «Conteo ciego», como el de Inventarios. Antes siempre se
  // guardaba como no ciego. Se envía en el mismo paso, así que el resultado ya trae el esperado.
  const blind = async id => (await owner.query('SELECT blind FROM inventory_counts WHERE laboratory_id=$1 AND id=$2', [lab, id])).rows[0].blind;
  const sinCiego = await http.post(S.almacen, '/api/v1/inventario/conteos/movil', {lot_id: lot, warehouse_id: W.principal, counted_qty: '485'});
  assert.equal(await blind(sinCiego.body.count_id), false);
  const conCiego = await ajuste('inventario.conteos', {conteo_ciego: true});
  try {
    const lista = (await http.get(S.almacen, '/api/v1/inventario/conteos?scope=movil&mios=1')).body;
    assert.equal(lista.settings.conteo_ciego, true, 'la pantalla móvil conoce el ajuste por su lista');
    const c4 = await http.post(S.almacen, '/api/v1/inventario/conteos/movil', {lot_id: lot, warehouse_id: W.principal, counted_qty: '485'});
    assert.equal(c4.status, 201, JSON.stringify(c4.body));
    assert.equal(await blind(c4.body.count_id), true);
    const det = (await http.get(S.almacen, `/api/v1/inventario/conteos/${c4.body.count_id}`)).body;
    assert.deepEqual([det.status, det.blind_hidden, det.lines[0].expected_qty], ['aprobado', false, '485.0000'], 'enviado: el esperado ya se ve');
  } finally {await ajuste('inventario.conteos', conCiego);}
});

test('D6 (c) conteo ciego real: mientras el conteo está abierto, quien cuenta no ve la existencia del artículo en ninguna consulta', async () => {
  // Decisión de David (2026-10-06, opción 1). Un artículo nuevo, para no ocultar lotes que usan otras pruebas.
  const a = await nuevoArticulo();
  const lot = await recibir(a.code, '7');
  const lote = (await owner.query('SELECT code FROM stock_lots WHERE laboratory_id=$1 AND id=$2', [lab, lot])).rows[0].code;
  const hoy = await fecha(0);
  const listas = {
    existencias: `/api/v1/inventario/existencias?sku_id=${a.sku_id}`,
    lotes: `/api/v1/inventario/lotes?codigo=${lote}`,
    kardex: `/api/v1/inventario/kardex?sku_id=${a.sku_id}`,
    saldos: `/api/v1/inventario/saldos?fecha=${hoy}&sku_id=${a.sku_id}`,
  };
  const loVe = async (s) => {
    const vistas = {};
    for (const [n, url] of Object.entries(listas)) {
      const r = await http.get(s, url);
      assert.equal(r.status, 200, `${n}: ${JSON.stringify(r.body)}`);
      vistas[n] = r.body.items.length > 0;
    }
    vistas.lote = (await http.get(s, `/api/v1/inventario/lotes/${lot}`)).status;
    vistas.articulo = (await http.get(s, `/api/v1/inventario/articulos/${a.sku_id}`)).status;
    vistas.catalogo = (await http.get(s, `/api/v1/inventario/articulos?q=${a.code}`)).body.items.find(i => i.id === a.sku_id).on_hand;
    vistas.csv = String((await http.get(s, `/api/v1/inventario/existencias.csv?sku_id=${a.sku_id}`)).body).includes(lote);
    vistas.kardexCsv = String((await http.get(s, `/api/v1/inventario/kardex.csv?sku_id=${a.sku_id}`)).body).includes(lote);
    vistas.recepcion = (await http.get(s, `/api/v1/inventario/recepcion/lotes?sku_id=${a.sku_id}&warehouse_id=${W.principal}`)).body.lots.find(l => l.lot_id === lot).on_hand;
    return vistas;
  };
  const visible = {existencias: true, lotes: true, kardex: true, saldos: true, lote: 200, articulo: 200, catalogo: '7.0000', csv: true, kardexCsv: true, recepcion: '7.0000'};
  const oculto = {existencias: false, lotes: false, kardex: false, saldos: false, lote: 409, articulo: 409, catalogo: null, csv: false, kardexCsv: false, recepcion: null};
  assert.deepEqual(await loVe(S.almacen), visible, 'sin conteo, Almacén lo ve');
  const filaLista = async s => (await http.get(s, `/api/v1/inventario/articulos?q=${a.code}`)).body.items.find(i => i.id === a.sku_id);
  const antes = await filaLista(S.almacen);
  assert.equal(antes.stock_hidden, undefined);
  assert.equal(antes.available, '7.0000');
  assert.ok(antes.by_state && antes.by_state.disponible === '7.0000', 'sin conteo, la lista trae el desglose');

  // Conteo ciego abierto por Almacén (el ajuste se fija al crear el conteo).
  const previo = await ajuste('inventario.conteos', {conteo_ciego: true});
  let k;
  try {
    k = await http.post(S.almacen, '/api/v1/inventario/conteos', {warehouse_id: W.principal, scope: 'lote', lot_id: lot, notes: 'D6 c'});
    assert.equal(k.status, 201, JSON.stringify(k.body));
  } finally {await ajuste('inventario.conteos', previo);}
  assert.deepEqual(await loVe(S.almacen), oculto, 'quien abrió el conteo ciego no ve la existencia');
  const ciega = await filaLista(S.almacen);
  assert.deepEqual([ciega.available, ciega.by_state, ciega.reorder_status, ciega.stock_hidden], [null, null, null, true], 'conteo ciego: disponible, desglose y reorden van en null');
  const aviso = (await http.get(S.almacen, listas.existencias)).body.blind_count;
  assert.deepEqual([aviso.hidden_skus, aviso.counts], [1, [k.body.folio]]);
  const detalle = await http.get(S.almacen, `/api/v1/inventario/lotes/${lot}`);
  assert.equal(detalle.body.code, 'CONTEO_CIEGO_EN_CURSO');
  assert.deepEqual(await loVe(S.coordinador), visible, 'quien no cuenta lo sigue viendo');

  // Quien captura una línea del conteo también deja de verlo.
  let det = (await http.get(S.admin, `/api/v1/inventario/conteos/${k.body.count_id}`)).body;
  const linea = await http.post(S.admin, `/api/v1/inventario/conteos/${k.body.count_id}/lineas`, {expected_revision: det.revision, lines: [{line: 1, counted_qty: '7'}]});
  assert.equal(linea.status, 200, JSON.stringify(linea.body));
  assert.deepEqual(await loVe(S.admin), oculto, 'quien capturó una línea no ve la existencia');

  // Al enviar el conteo vuelve a verse.
  det = (await http.get(S.almacen, `/api/v1/inventario/conteos/${k.body.count_id}`)).body;
  const envio = await http.post(S.almacen, `/api/v1/inventario/conteos/${k.body.count_id}/envio`, {expected_revision: det.revision});
  assert.equal(envio.status, 200, JSON.stringify(envio.body));
  assert.deepEqual(await loVe(S.almacen), visible, 'enviado, Almacén lo vuelve a ver');
  assert.deepEqual(await loVe(S.admin), visible);
});

test('lista de artículos: available, by_state y reorder_status coinciden con la ficha del artículo', async () => {
  const a = await nuevoArticulo();
  await recibir(a.code, '12');
  await loteVencido(a.code, '3');
  const fila = (await http.get(S.almacen, `/api/v1/inventario/articulos?q=${a.code}`)).body.items.find(i => i.id === a.sku_id);
  const ficha = (await http.get(S.almacen, `/api/v1/inventario/articulos/${a.sku_id}`)).body;
  assert.ok(fila.by_state && Array.isArray(ficha.by_state), 'lista y ficha traen by_state');
  // La ficha lo entrega como lista [{state, qty, valor}]; la lista de artículos, como objeto estado → cantidad.
  assert.deepEqual(fila.by_state, Object.fromEntries(ficha.by_state.map(e => [e.state, e.qty])), 'el desglose de la lista es el de la ficha');
  assert.deepEqual(Object.keys(fila.by_state).sort(), ['bloqueado', 'caducado', 'cuarentena', 'danado', 'disponible', 'reservado']);
  assert.equal(fila.available, fila.by_state.disponible);
  assert.equal(fila.available, '12.0000');
  assert.equal(fila.by_state.caducado, '3.0000');
  assert.ok(['critico', 'reorden', 'ok', null].includes(fila.reorder_status), `reorder_status inesperado: ${fila.reorder_status}`);
});

test('reorden: punto configurable, clasificación crítica y sugerencia que crea la solicitud de compra', async () => {
  const a = await nuevoArticulo({purchase_unit: 'caja', purchase_factor: '10'});
  let r = await http.post(S.almacen, '/api/v1/inventario/reorden', {sku_id: a.sku_id, warehouse_id: W.principal, min_qty: '10', max_qty: '45', expected_revision: '0'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await http.post(S.almacen, '/api/v1/inventario/reorden', {sku_id: a.sku_id, warehouse_id: W.principal, min_qty: '10', max_qty: '45', expected_revision: '0'})).body.code, 'REVISION_CAMBIO');
  assert.equal((await http.post(S.almacen, '/api/v1/inventario/reorden', {sku_id: a.sku_id, warehouse_id: W.principal, min_qty: '50', max_qty: '45', expected_revision: '1'})).status, 422);
  const p = (await http.get(S.tecnico, '/api/v1/inventario/reorden')).body.items.find(i => i.sku_id === a.sku_id);
  assert.deepEqual([p.status, p.l, p.suggestion, p.suggestion_purchase_units], ['critico', '0', '45.0000', '5']);
  r = await http.post(S.almacen, '/api/v1/inventario/reorden/solicitudes', {sku_id: a.sku_id, warehouse_id: W.principal});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.match(r.body.folio, /^SOL-\d{5}$/);
  const sol = (await owner.query('SELECT quantity::text AS q,origin,status FROM inventory_purchase_requests WHERE laboratory_id=$1 AND id=$2', [lab, r.body.request_id])).rows[0];
  assert.deepEqual(sol, {q: '50.0000', origin: 'reorden', status: 'abierta'}, 'redondeada a cajas completas de 10');
  assert.equal((await http.post(S.almacen, '/api/v1/inventario/reorden/solicitudes', {sku_id: a.sku_id, warehouse_id: W.principal})).body.code, 'SOLICITUD_EXISTENTE');
  assert.equal((await http.post(S.tecnico, '/api/v1/inventario/reorden/solicitudes', {sku_id: a.sku_id, warehouse_id: W.principal})).status, 403);
});

test('reorden: cobertura del artículo en todos los almacenes y tiempo de entrega del proveedor habitual (DEF-INV-10 d–e, solo informa)', async () => {
  const prv = await http.post(S.almacen, '/api/v1/inventario/proveedores', {code: codigo('PRV'), name: `Proveedor con entrega larga ${sufijo} · EJEMPLO`, lead_time_days: 365});
  assert.equal(prv.status, 201, JSON.stringify(prv.body));
  const a = await nuevoArticulo({default_supplier_id: prv.body.supplier_id});
  // 30 recibidos en PRINCIPAL, 10 trasladados a PRODUCCION y 6 consumidos allí: PRINCIPAL abastece, PRODUCCION consume.
  const lot = await recibir(a.code, '30');
  let r = await http.post(S.almacen, '/api/v1/inventario/transferencias', {lot_id: lot, from_warehouse_id: W.principal, to_warehouse_id: W.produccion, quantity: '10'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const o = await ordenConUP();
  r = await http.post(S.tecnico, '/api/v1/inventario/consumos', {unit_id: o.unitId, warehouse_id: W.produccion, lines: [{lot_id: lot, quantity: '6'}],
    excess_reason_code: 'fuera_de_receta'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  r = await http.post(S.almacen, '/api/v1/inventario/reorden', {sku_id: a.sku_id, warehouse_id: W.principal, min_qty: '5', max_qty: '50', expected_revision: '0'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const lista = (await http.get(S.tecnico, '/api/v1/inventario/reorden')).body;
  const n = lista.settings.dias_historial_consumo;
  const p = lista.items.find(i => i.sku_id === a.sku_id && i.warehouse_id === W.principal);
  assert.equal(p.coverage_days, null, 'PRINCIPAL solo traspasa: su consumo propio es cero');
  // Libre del artículo: 20 en PRINCIPAL + 4 en PRODUCCION; consumo: 6 en los últimos n días.
  assert.equal(p.article_coverage_days, (24 / (6 / n)).toFixed(1));
  assert.deepEqual([p.lead_time_days, p.coverage_below_lead_time], [365, 24 / (6 / n) < 365]);
  assert.deepEqual([p.status, p.suggestion], ['ok', '30.0000'], 'la regla de sugerencia no cambia (máximo − posición)');
});

test('compras: cotizaciones, aprobación, OC y recepción parcial/total contra OC con costo de compra', async () => {
  const prv = await http.post(S.almacen, '/api/v1/inventario/proveedores', {code: codigo('PRV'), name: `Proveedor de prueba ${sufijo} · EJEMPLO`, email: 'compras@example.invalid', lead_time_days: 5, rating: 'B'});
  assert.equal(prv.status, 201, JSON.stringify(prv.body));
  assert.equal((await http.post(S.almacen, '/api/v1/inventario/proveedores', {code: prv.body.supplier_code, name: 'Repetido'})).body.code, 'CODIGO_DUPLICADO');
  const a = await nuevoArticulo();
  let r = await http.post(S.almacen, '/api/v1/inventario/compras/solicitudes', {sku_id: a.sku_id, warehouse_id: W.principal, quantity: '30', reason: 'Prueba'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const sol = r.body.request_id;
  r = await http.post(S.almacen, `/api/v1/inventario/compras/solicitudes/${sol}/cotizaciones`, {expected_revision: '1', supplier_id: prv.body.supplier_id, unit_cost: '90.5', lead_time_days: 5});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const quote = r.body.quote_id;
  assert.equal((await http.post(S.almacen, `/api/v1/inventario/compras/solicitudes/${sol}/cotizaciones`, {expected_revision: '2', supplier_id: prv.body.supplier_id, unit_cost: '80'})).body.code, 'COTIZACION_EXISTENTE');
  r = await http.post(S.almacen, `/api/v1/inventario/compras/solicitudes/${sol}/seleccion`, {expected_revision: '2', quote_id: quote});
  assert.equal(r.body.status, 'en_aprobacion');
  const etapa = (await http.get(S.almacen, '/api/v1/inventario/compras/solicitudes')).body.items.find(i => i.id === sol);
  assert.equal(etapa.stage, 'aprobacion');
  // Aprobar exige inventario.aprobar_compras (043): comprar no basta.
  assert.equal((await http.post(S.almacen, `/api/v1/inventario/compras/solicitudes/${sol}/decision`, {expected_revision: '3', decision: 'aprobar', note: 'Sin permiso'})).status, 403);
  r = await http.post(S.admin, `/api/v1/inventario/compras/solicitudes/${sol}/decision`, {expected_revision: '3', decision: 'aprobar', note: 'Precio conforme (prueba)'});
  assert.equal(r.body.status, 'aprobada');
  r = await http.post(S.almacen, '/api/v1/inventario/compras/ordenes', {request_ids: [sol], expected_date: await fecha(5)});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.deepEqual([r.body.approval_status, r.body.revision], ['aprobada', '2'], 'hereda la aprobación explícita de la solicitud');
  const oc = r.body.purchase_order_id;
  assert.equal((await owner.query('SELECT status FROM inventory_purchase_requests WHERE laboratory_id=$1 AND id=$2', [lab, sol])).rows[0].status, 'convertida');
  const lote = codigo('LOC');
  r = await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${oc}/recepcion`, {expected_revision: '2', lines: [{line: 1, new_lot: {code: lote, expires_at: await fecha(300)}, quantity: '10'}]});
  assert.equal(r.body.code, 'TRANSICION_INVALIDA', 'una OC en borrador no se recibe');
  r = await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${oc}/envio`, {expected_revision: '2'});
  assert.equal(r.body.status, 'enviada');
  assert.equal((await http.post(S.tecnico, `/api/v1/inventario/compras/ordenes/${oc}/recepcion`, {expected_revision: '3', lines: [{line: 1, lot_id: randomUUID(), quantity: '1'}]})).status, 403);
  r = await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${oc}/recepcion`, {expected_revision: '3', lines: [{line: 1, new_lot: {code: lote, expires_at: await fecha(300)}, quantity: '10'}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.status, 'parcial');
  const lotId = r.body.lines[0].lot_id;
  // Misma cabecera y movimientos de la recepción heredada (comprobante heredado legible) y costo de la línea de OC.
  const comp = await http.get(S.almacen, `/api/v1/inventario/recepciones/${r.body.reception_id}`);
  assert.equal(comp.status, 200);
  assert.equal(comp.body.receipt.lines[0].quantity, '10.0000');
  assert.equal((await owner.query('SELECT unit_cost::text AS c FROM inventory_purchase_receipt_lines WHERE laboratory_id=$1 AND lot_id=$2', [lab, lotId])).rows[0].c, '90.5000');
  assert.equal((await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${oc}/recepcion`, {expected_revision: '4', lines: [{line: 1, lot_id: lotId, quantity: '25'}]})).body.code, 'RECEPCION_EXCEDE_OC');
  assert.equal((await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${oc}/recepcion`, {expected_revision: '4', lines: [{line: 1, new_lot: {code: codigo('LOC'), expires_at: await fecha(-1)}, quantity: '1'}]})).body.code, 'LOTE_NO_ELEGIBLE');
  r = await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${oc}/recepcion`, {expected_revision: '4', reference: 'Remisión 2 (prueba)', lines: [{line: 1, lot_id: lotId, quantity: '20'}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.status, 'recibida');
  assert.equal(await saldo(lotId, W.principal), '30.0000');
  assert.equal((await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${oc}/cancelacion`, {expected_revision: '5', reason: 'x'})).body.code, 'TRANSICION_INVALIDA');
  const det = (await http.get(S.lectura, `/api/v1/inventario/compras/ordenes/${oc}`)).body;
  assert.deepEqual([det.status, det.lines_list[0].received_qty, det.receipts.length, det.total], ['recibida', '30.0000', 2, '2715.00']);
  // El costo de compra entra al costeo: con identificación por lote, el valor del lote es 30 × 90.5.
  const previo = await ajuste('inventario.costeo', {metodo: 'identificado_por_lote'});
  try {
    const l = (await http.get(S.lectura, `/api/v1/inventario/lotes/${lotId}`)).body;
    assert.equal(l.value, '2715.00');
  } finally {await ajuste('inventario.costeo', previo);}
});

test('recall de lote: bloquea en todos los almacenes, lista afectados y se cierra con baja', async () => {
  const o = await ordenConUP('Corona de zirconio · EJEMPLO');
  const lot = await recibir('SKU-COLORANTE', '3');
  await http.post(S.almacen, '/api/v1/inventario/transferencias', {lot_id: lot, from_warehouse_id: W.principal, to_warehouse_id: W.produccion, quantity: '1'});
  const c = await http.post(S.tecnico, '/api/v1/inventario/consumos', {unit_id: o.unitId, warehouse_id: W.principal, lines: [{lot_id: lot, quantity: '0.2'}]});
  assert.equal(c.status, 201, JSON.stringify(c.body));
  const r = await http.post(S.almacen, '/api/v1/inventario/recalls', {lot_id: lot, reason: 'Aviso del proveedor (prueba)', severity: 'alta'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.affected_orders, 1);
  assert.equal((await http.post(S.almacen, '/api/v1/inventario/recalls', {lot_id: lot, reason: 'otra', severity: 'baja'})).body.code, 'RECALL_ABIERTO');
  const ex = (await http.get(S.tecnico, `/api/v1/inventario/existencias?lot_id=${lot}`)).body.items;
  assert.ok(ex.length === 2 && ex.every(i => i.state === 'bloqueado'));
  const hold = (await owner.query('SELECT id FROM inventory_lot_holds WHERE laboratory_id=$1 AND recall_id=$2', [lab, r.body.recall_id])).rows[0].id;
  assert.equal((await http.post(S.almacen, `/api/v1/inventario/retenciones/${hold}/liberacion`, {reason: 'x'})).body.code, 'RECALL_ABIERTO');
  assert.equal((await http.post(S.tecnico, '/api/v1/inventario/consumos', {unit_id: o.unitId, warehouse_id: W.principal, lines: [{lot_id: lot, quantity: '0.1'}]})).body.code, 'LOTE_RETENIDO');
  const aviso = (await owner.query("SELECT severity FROM notifications WHERE laboratory_id=$1 AND kind='inventario.recall' AND entity_id=$2", [lab, lot])).rows[0];
  assert.equal(aviso.severity, 'critica');
  // Trazabilidad: el paciente solo se proyecta a quien lee órdenes.
  const t1 = (await http.get(S.almacen, `/api/v1/inventario/recalls/lote/${lot}`)).body;
  assert.equal(t1.summary.ordenes, 1);
  assert.equal(t1.summary.pacientes, 1);
  assert.equal(t1.patients_visible, true);
  assert.equal(t1.uses[0].consumo, '0.2000');
  assert.ok(t1.uses[0].patient);
  const t2 = (await http.get(S.configurador, `/api/v1/inventario/recalls/lote/${lot}`)).body;
  assert.equal(t2.uses[0].patient, null);
  // Tampoco el número de pacientes afectados: se deduce de la referencia del paciente.
  assert.deepEqual([t2.summary.pacientes, t2.summary.ordenes, t2.patients_visible], [null, 1, false]);
  assert.equal((await http.get(S.configurador, `/api/v1/inventario/lotes/${lot}`)).body.uses_summary.pacientes, null);
  const cierre = await http.post(S.almacen, `/api/v1/inventario/recalls/${r.body.recall_id}/cierre`, {expected_revision: '1', resolution: 'baja', reason_code: 'contaminacion', note: 'Lote descartado (prueba)'});
  assert.equal(cierre.status, 200, JSON.stringify(cierre.body));
  assert.equal(cierre.body.losses.length, 2);
  assert.equal(cierre.body.released_holds, 1);
  assert.equal(await saldo(lot, W.principal), '0.0000');
  assert.equal(await saldo(lot, W.produccion), '0.0000');
  assert.equal((await http.post(S.almacen, `/api/v1/inventario/recalls/${r.body.recall_id}/cierre`, {expected_revision: '2', resolution: 'liberado', note: 'x'})).body.code, 'TRANSICION_INVALIDA');
});

test('recall: el cierre con baja espera a una entrada simultánea del lote a otro almacén y también la da de baja (observación 1)', async () => {
  const lot = await recibir('SKU-COLORANTE', '3');
  const r = await http.post(S.almacen, '/api/v1/inventario/recalls', {lot_id: lot, reason: 'Aviso del proveedor (prueba de concurrencia)', severity: 'alta'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  // Una entrada del lote a PRODUCCION (donde no tenía saldo) queda en curso: su transacción tiene la clave (almacén, artículo).
  const c = await owner.connect();
  let cierre;
  try {
    await c.query('BEGIN');
    await c.query(`INSERT INTO stock_movements(laboratory_id,id,sku_id,lot_id,warehouse_id,movement_type,quantity,unit,actor_id,reason)
      VALUES($1,$2,$3,$4,$5,'recepcion',2,$6,$7,'entrada simultánea (prueba de recall)')`,
    [lab, randomUUID(), SKU['SKU-COLORANTE'].id, lot, W.produccion, SKU['SKU-COLORANTE'].unit, S.almacen.user]);
    cierre = http.post(S.almacen, `/api/v1/inventario/recalls/${r.body.recall_id}/cierre`, {expected_revision: '1', resolution: 'baja', reason_code: 'contaminacion',
      note: 'Baja con una entrada simultánea (prueba)'});
    await esperarBloqueo('advisory');
    await c.query('COMMIT');
  } catch (e) {await c.query('ROLLBACK'); throw e;} finally {c.release();}
  const res = await cierre;
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.losses.length, 2, 'la baja incluye el almacén al que entró el lote mientras se cerraba el recall');
  assert.equal(await saldo(lot, W.principal), '0.0000');
  assert.equal(await saldo(lot, W.produccion), '0.0000');
});

test('adjuntos del artículo y de la recepción general (C1.12, C3.09): adjunta quien configura o recibe; los consulta quien lee inventario', async () => {
  const PDF = Buffer.from('%PDF-1.4\n% ficha de prueba SINTETICA\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n', 'latin1');
  const subir = (who, entidad, id) => http.raw(who, {method: 'POST', url: `/api/v1/archivos?entidad=${entidad}&id=${id}&nombre=ficha-${entidad}.pdf&visibilidad=interna`,
    payload: PDF, headers: {'content-type': 'application/octet-stream', 'idempotency-key': randomUUID()}});
  const listar = (who, entidad, id) => http.get(who, `/api/v1/archivos?entidad=${entidad}&id=${id}`);
  const a = await nuevoArticulo();
  assert.equal((await subir(S.tecnico, 'articulo', a.sku_id)).status, 403, 'consultar el inventario no basta para adjuntar');
  let r = await subir(S.almacen, 'articulo', a.sku_id);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  r = await listar(S.tecnico, 'articulo', a.sku_id);
  assert.deepEqual([r.status, r.body.items.map(i => i.file_name)], [200, ['ficha-articulo.pdf']]);
  assert.equal((await listar(S.recepcion, 'articulo', a.sku_id)).status, 403);
  assert.equal((await subir(S.almacen, 'articulo', randomUUID())).status, 404);
  // Recepción general (contrato heredado): la remisión o las fotos de la llegada quedan con la recepción.
  const rec = await http.post(S.almacen, '/api/v1/inventario/recepciones', {contract_version: '1', warehouse_id: W.principal, reference: `REMISION ${sufijo}`,
    lines: [{sku_id: a.sku_id, new_lot: {code: codigo('LADJ'), expires_at: await fecha(200)}, quantity: '3'}]});
  assert.equal(rec.status, 201, JSON.stringify(rec.body));
  assert.equal((await subir(S.tecnico, 'recepcion', rec.body.reception_id)).status, 403);
  r = await subir(S.almacen, 'recepcion', rec.body.reception_id);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  r = await listar(S.tecnico, 'recepcion', rec.body.reception_id);
  assert.deepEqual([r.status, r.body.items.map(i => i.file_name)], [200, ['ficha-recepcion.pdf']]);
  assert.equal((await listar(S.recepcion, 'recepcion', rec.body.reception_id)).status, 403);
});

test('reservas: cancelación con motivo y protección de faltantes cuando ya hay existencia libre', async () => {
  const a = await nuevoArticulo();
  const o = await ordenConUP('Rebase de prótesis · EJEMPLO');
  await reservar(o.eventId);
  const rid = randomUUID();
  await owner.query(`INSERT INTO stock_reservations(laboratory_id,id,order_id,work_id,sku_id,warehouse_id,quantity,unit,status,source_event_id)
    VALUES($1,$2,$3,$4,$5,$6,3,'unidad','faltante',$7)`, [lab, rid, o.orderId, o.workId, a.sku_id, W.principal, o.eventId]);
  let r = await http.post(S.almacen, '/api/v1/inventario/reservas/proteccion', {sku_id: a.sku_id});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.protected, 0, 'sin existencia libre la faltante sigue sin protección');
  // David (2026-12-07): al entrar el material la faltante pasa sola a reservada; la protección manual ya no encuentra nada que hacer.
  await recibir(a.code, '5');
  r = await http.post(S.almacen, '/api/v1/inventario/reservas/proteccion', {sku_id: a.sku_id});
  assert.deepEqual([r.body.evaluated, r.body.protected], [0, 0]);
  const lista = (await http.get(S.tecnico, `/api/v1/inventario/reservas?q=${encodeURIComponent(a.code)}`)).body.items;
  assert.equal(lista[0].status, 'reservada');
  assert.equal(lista[0].last_action.action, 'protegida');
  assert.equal((await http.post(S.tecnico, `/api/v1/inventario/reservas/${rid}/cancelacion`, {reason: 'x'})).status, 403);
  r = await http.post(S.almacen, `/api/v1/inventario/reservas/${rid}/cancelacion`, {reason: 'El trabajo cambió de material (prueba)'});
  assert.deepEqual([r.status, r.body.status, r.body.previous_status], [200, 'cancelada', 'reservada']);
  assert.equal((await http.post(S.almacen, `/api/v1/inventario/reservas/${rid}/cancelacion`, {reason: 'otra vez'})).body.code, 'TRANSICION_INVALIDA');
  // La protección manual conserva su efecto sobre una faltante que no pasó por la entrada de material (insertada con existencia ya libre).
  const rid2 = randomUUID();
  await owner.query(`INSERT INTO stock_reservations(laboratory_id,id,order_id,work_id,sku_id,warehouse_id,quantity,unit,status,source_event_id)
    VALUES($1,$2,$3,$4,$5,$6,2,'unidad','faltante',$7)`, [lab, rid2, o.orderId, o.workId, a.sku_id, W.principal, o.eventId]);
  r = await http.post(S.almacen, '/api/v1/inventario/reservas/proteccion', {sku_id: a.sku_id});
  assert.deepEqual([r.body.evaluated, r.body.protected, r.body.reservations], [1, 1, [rid2]]);
});

test('valor e informes: método de costeo configurable, totales exactos y economía solo con permiso', async () => {
  const previo = await ajuste('inventario.costeo', {metodo: 'estandar'});
  try {
    const v = (await http.get(S.lectura, '/api/v1/inventario/valor')).body;
    assert.equal(v.method, 'estandar');
    const esperado = (await owner.query(`SELECT sum(round(b.on_hand*p.reference_cost,2))::text AS v FROM stock_balances b JOIN inventory_sku_profiles p
      ON (p.laboratory_id,p.sku_id)=(b.laboratory_id,b.sku_id) WHERE b.laboratory_id=$1 AND b.on_hand>0`, [lab])).rows[0].v;
    assert.equal(v.totals.total, esperado);
    const sumaEstados = v.by_state.reduce((acc, s) => acc + BigInt(s.valor.replace('.', '')), 0n);
    assert.equal(sumaEstados, BigInt(v.totals.total.replace('.', '')), 'el valor por estado reparte el total sin perder centavos (posiciones a centavos)');
  } finally {await ajuste('inventario.costeo', previo);}
  const prom = (await http.get(S.lectura, '/api/v1/inventario/valor')).body;
  const esperado = (await owner.query(`SELECT sum(round(b.on_hand*lc.unit_cost,2))::text AS v FROM stock_balances b JOIN inventory_lot_costs($1,'promedio_ponderado') lc ON lc.lot_id=b.lot_id
    WHERE b.laboratory_id=$1 AND b.on_hand>0`, [lab])).rows[0].v;
  assert.equal(prom.totals.total, esperado);
  const tec = (await http.get(S.tecnico, '/api/v1/inventario/reportes')).body;
  assert.equal(tec.costo_por_orden, null);
  assert.equal(tec.valor, null);
  assert.ok(tec.consumo_por_articulo.length > 0 && tec.consumo_por_articulo.every(x => !('valor' in x)));
  const dir = (await http.get(S.lectura, '/api/v1/inventario/reportes')).body;
  assert.equal(dir.economy_visible, true);
  assert.ok(Array.isArray(dir.costo_por_orden));
  const res = (await http.get(S.tecnico, '/api/v1/inventario/resumen')).body;
  assert.equal(res.totals.valor_apto, null);
  assert.ok(res.by_state.length > 0 && res.by_state.every(s => s.valor === null));
});

test('kardex del lote e invariante del libro mayor: el saldo es la suma de sus movimientos', async () => {
  const lot = await recibir('SKU-PORC-OPACA', '40');
  await http.post(S.almacen, '/api/v1/inventario/transferencias', {lot_id: lot, from_warehouse_id: W.principal, to_warehouse_id: W.produccion, quantity: '15'});
  await http.post(S.almacen, '/api/v1/inventario/mermas', {kind: 'merma', lot_id: lot, warehouse_id: W.produccion, quantity: '2.5', reason_code: 'contaminacion'});
  const d = (await http.get(S.lectura, `/api/v1/inventario/lotes/${lot}`)).body;
  assert.equal(d.total, '37.5000');
  // El saldo de cada línea del kardex es el del lote EN ESE ALMACÉN (DEF-INV-12): la última es la merma en Producción (15 − 2.5).
  assert.deepEqual([d.kardex[0].warehouse_code, d.kardex[0].saldo_anterior, d.kardex[0].saldo_posterior], ['PRODUCCION', '15.0000', '12.5000']);
  assert.equal(d.kardex.at(-1).saldo_anterior, '0.0000');
  assert.equal(d.kardex.length, 4);
  assert.ok(d.positions.length > 0 && d.positions.every(p => p.state === 'disponible'), JSON.stringify(d.positions));
  const desc = (await owner.query(`SELECT count(*)::int AS n FROM stock_balances b WHERE b.laboratory_id=$1 AND b.on_hand<>(SELECT coalesce(sum(m.quantity),0) FROM stock_movements m
    WHERE (m.laboratory_id,m.sku_id,m.lot_id,m.warehouse_id)=(b.laboratory_id,b.sku_id,b.lot_id,b.warehouse_id))`, [lab])).rows[0].n;
  assert.equal(desc, 0);
  // Cada movimiento creado por el módulo queda ligado a su hecho (ningún 'ajuste' huérfano de este módulo): traspaso, conteo o
  // corrección de una captura (D15, migración 046) o devolución al proveedor (D16, migración 268).
  const huerfanos = (await owner.query(`SELECT count(*)::int AS n FROM stock_movements m WHERE m.laboratory_id=$1 AND m.movement_type='ajuste' AND m.actor_id=$2
    AND NOT EXISTS(SELECT 1 FROM inventory_transfers t WHERE t.laboratory_id=m.laboratory_id AND m.id IN (t.out_movement_id,t.in_movement_id))
    AND NOT EXISTS(SELECT 1 FROM inventory_count_lines l WHERE l.laboratory_id=m.laboratory_id AND l.adjustment_movement_id=m.id)
    AND NOT EXISTS(SELECT 1 FROM inventory_capture_corrections cc WHERE cc.laboratory_id=m.laboratory_id AND m.id IN (cc.out_movement_id,cc.in_movement_id))
    AND NOT EXISTS(SELECT 1 FROM inventory_supplier_returns sr WHERE sr.laboratory_id=m.laboratory_id AND sr.movement_id=m.id)`,
  [lab, S.almacen.user])).rows[0].n;
  assert.equal(huerfanos, 0);
});

test('lecturas del módulo: 200 con inventario.leer (con o sin costos), 403 sin él, 404 y cursores ligados a sus filtros', async () => {
  const rutas = ['resumen', 'existencias', 'kardex', 'lotes?q=L', 'articulos', 'almacenes', 'catalogos', 'reorden', 'reservas', 'consumo-up',
    'surtido-consumo', 'ordenes-surtido', 'mermas', 'conteos', 'proveedores', 'recalls', 'unidades-abiertas', 'reportes', 'retenciones', 'transferencias'];
  for (const ruta of rutas) {
    for (const u of ['almacen', 'tecnico', 'lectura', 'admin']) assert.equal((await http.get(S[u], `/api/v1/inventario/${ruta}`)).status, 200, `${u} ${ruta}`);
    assert.equal((await http.get(S.recepcion, `/api/v1/inventario/${ruta}`)).status, 403, `recepcion ${ruta}`);
  }
  const lote = (await http.get(S.tecnico, '/api/v1/inventario/lotes?con_existencia=1')).body.items[0];
  assert.equal((await http.get(S.tecnico, `/api/v1/inventario/lotes/${lote.id}`)).status, 200);
  assert.equal((await http.get(S.tecnico, `/api/v1/inventario/articulos/${lote.sku_id}`)).status, 200);
  const eleg = await http.get(S.tecnico, `/api/v1/inventario/lotes-elegibles?sku_id=${lote.sku_id}&warehouse_id=${W.principal}`);
  assert.equal(eleg.status, 200);
  assert.ok('l' in eleg.body.availability);
  assert.equal((await http.get(S.recepcion, `/api/v1/inventario/lotes/${lote.id}`)).status, 403, '403 antes de revelar si existe');
  assert.equal((await http.get(S.tecnico, `/api/v1/inventario/lotes/${randomUUID()}`)).status, 404);
  assert.equal((await http.get(S.tecnico, '/api/v1/inventario/lotes/no-es-uuid')).status, 400);
  // Paginación por cursor opaco: la segunda página continúa sin repetir; reutilizarlo con otro filtro es 400.
  const p1 = (await http.get(S.tecnico, '/api/v1/inventario/kardex?limit=2')).body;
  assert.ok(p1.next_cursor);
  const p2 = (await http.get(S.tecnico, `/api/v1/inventario/kardex?limit=2&cursor=${p1.next_cursor}`)).body;
  assert.ok(p2.items.length > 0 && p2.items.every(i => !p1.items.some(j => j.id === i.id)));
  const otro = await http.get(S.tecnico, `/api/v1/inventario/kardex?limit=2&tipo=consumo&cursor=${p1.next_cursor}`);
  assert.deepEqual([otro.status, otro.body.code], [400, 'CURSOR_INCOMPATIBLE']);
  const e1 = (await http.get(S.tecnico, '/api/v1/inventario/existencias?limit=3')).body;
  const e2 = (await http.get(S.tecnico, `/api/v1/inventario/existencias?limit=3&cursor=${e1.next_cursor}`)).body;
  assert.equal(e1.total, e2.total);
  assert.ok(e2.items.length > 0 && e2.items.every(i => !e1.items.some(j => j.lot.id === i.lot.id && j.warehouse.id === i.warehouse.id)));
});

test('comandos restantes: ubicaciones, OC manual/cancelada/cerrada, cancelaciones y referencias inactivas', async () => {
  // Ubicación de un lote (puntero informativo, con revisión).
  const ub = await http.post(S.almacen, `/api/v1/inventario/almacenes/${W.principal}/ubicaciones`, {code: codigo('U'), label: 'Estante de prueba'});
  assert.equal(ub.status, 201, JSON.stringify(ub.body));
  const lot = await recibir('SKU-YESO-IV', '5');
  let r = await http.post(S.almacen, '/api/v1/inventario/existencias/ubicacion', {lot_id: lot, warehouse_id: W.principal, location_id: ub.body.location_id, expected_revision: '0'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await http.post(S.almacen, '/api/v1/inventario/existencias/ubicacion', {lot_id: lot, warehouse_id: W.principal, location_id: null, expected_revision: '0'})).body.code, 'REVISION_CAMBIO');
  const ex = (await http.get(S.tecnico, `/api/v1/inventario/existencias?lot_id=${lot}`)).body.items[0];
  assert.equal(ex.location.code, ub.body.location_code);
  r = await http.post(S.almacen, `/api/v1/inventario/ubicaciones/${ub.body.location_id}`, {expected_revision: '1', label: 'Estante renombrado', active: false});
  assert.equal(r.status, 200);
  assert.equal((await http.post(S.almacen, '/api/v1/inventario/existencias/ubicacion', {lot_id: lot, warehouse_id: W.principal, location_id: ub.body.location_id, expected_revision: '1'})).body.code, 'REFERENCIA_INACTIVA');
  // OC manual: borrador → cancelada; otra enviada, recibida en parte y cerrada con faltante.
  const prv = (await http.post(S.almacen, '/api/v1/inventario/proveedores', {code: codigo('PRV'), name: 'Proveedor manual (prueba)'})).body;
  const a = await nuevoArticulo();
  r = await http.post(S.almacen, '/api/v1/inventario/compras/ordenes', {supplier_id: prv.supplier_id, warehouse_id: W.principal, lines: [{sku_id: a.sku_id, quantity: '10', unit_cost: '12.5'}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  r = await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${r.body.purchase_order_id}/cancelacion`, {expected_revision: '1', reason: 'Proveedor sin existencia (prueba)'});
  assert.equal(r.body.status, 'cancelada');
  r = await http.post(S.almacen, '/api/v1/inventario/compras/ordenes', {supplier_id: prv.supplier_id, warehouse_id: W.principal, lines: [{sku_id: a.sku_id, quantity: '10', unit_cost: '12.5'}]});
  const oc = r.body.purchase_order_id;
  // Con aprobación obligatoria (semilla), la OC manual no se envía sin aprobación vigente (043).
  assert.equal((await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${oc}/envio`, {expected_revision: '1'})).body.code, 'APROBACION_REQUERIDA');
  assert.equal((await http.post(S.admin, `/api/v1/inventario/compras/ordenes/${oc}/aprobacion`, {expected_revision: '1', note: 'Compra conforme (prueba)'})).status, 200);
  assert.equal((await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${oc}/envio`, {expected_revision: '2'})).status, 200);
  assert.equal((await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${oc}/cierre`, {expected_revision: '3', reason: 'x'})).body.code, 'TRANSICION_INVALIDA');
  r = await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${oc}/recepcion`, {expected_revision: '3', lines: [{line: 1, new_lot: {code: codigo('LOC'), expires_at: await fecha(200)}, quantity: '4'}]});
  assert.equal(r.body.status, 'parcial');
  r = await http.post(S.almacen, `/api/v1/inventario/compras/ordenes/${oc}/cierre`, {expected_revision: '4', reason: 'El proveedor no surtirá el resto (prueba)'});
  assert.equal(r.body.status, 'cerrada');
  // Solicitud: devolver a cotización, cancelar; nada se cotiza en una cancelada; proveedor inactivo no cotiza.
  r = await http.post(S.almacen, '/api/v1/inventario/compras/solicitudes', {sku_id: a.sku_id, warehouse_id: W.principal, quantity: '5'});
  const sol = r.body.request_id;
  const q = await http.post(S.almacen, `/api/v1/inventario/compras/solicitudes/${sol}/cotizaciones`, {expected_revision: '1', supplier_id: prv.supplier_id, unit_cost: '12'});
  await http.post(S.almacen, `/api/v1/inventario/compras/solicitudes/${sol}/seleccion`, {expected_revision: '2', quote_id: q.body.quote_id});
  r = await http.post(S.admin, `/api/v1/inventario/compras/solicitudes/${sol}/decision`, {expected_revision: '3', decision: 'devolver', note: 'Buscar otra cotización (prueba)'});
  assert.equal(r.body.status, 'abierta');
  const prvInfo = (await http.get(S.almacen, '/api/v1/inventario/proveedores')).body.items.find(p => p.id === prv.supplier_id);
  r = await http.post(S.almacen, `/api/v1/inventario/proveedores/${prv.supplier_id}`, {expected_revision: prvInfo.revision, name: prvInfo.name, active: false});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const prv2 = (await http.post(S.almacen, '/api/v1/inventario/proveedores', {code: codigo('PRV'), name: 'Inactivo (prueba)', active: false})).body;
  assert.equal((await http.post(S.almacen, `/api/v1/inventario/compras/solicitudes/${sol}/cotizaciones`, {expected_revision: '4', supplier_id: prv2.supplier_id, unit_cost: '1'})).body.code, 'REFERENCIA_INACTIVA');
  r = await http.post(S.almacen, `/api/v1/inventario/compras/solicitudes/${sol}/cancelacion`, {expected_revision: '4', reason: 'Ya no se requiere (prueba)'});
  assert.equal(r.body.status, 'cancelada');
  // Conteo cancelado: no admite registros.
  const k = await http.post(S.almacen, '/api/v1/inventario/conteos', {warehouse_id: W.principal, scope: 'lote', lot_id: lot});
  r = await http.post(S.almacen, `/api/v1/inventario/conteos/${k.body.count_id}/cancelacion`, {expected_revision: '1', reason: 'Se reprograma (prueba)'});
  assert.equal(r.body.status, 'cancelado');
  assert.equal((await http.post(S.almacen, `/api/v1/inventario/conteos/${k.body.count_id}/lineas`, {expected_revision: '2', lines: [{line: 1, counted_qty: '5'}]})).body.code, 'CONTEO_CERRADO');
});

// ── Auditoría de Inventarios (docs/ERP-AUDITORIA-INVENTARIOS.md): defectos con comportamiento definido, corregidos en 041 ──
const comprometido = async (skuCode, wh = W.principal) => (await owner.query(`SELECT coalesce(sum(quantity-fulfilled),0)::numeric(14,4)::text AS c FROM stock_reservations
  WHERE laboratory_id=$1 AND sku_id=$2 AND warehouse_id=$3 AND status='reservada'`, [lab, SKU[skuCode].id, wh])).rows[0].c;

// La UP recorre su ruta hasta Calidad (devuelve su revisión) y Calidad la aprueba (con o sin justificación de materiales).
async function hastaCalidad(unitId) {
  let revision = (await owner.query('SELECT revision::text AS r FROM production_units WHERE laboratory_id=$1 AND id=$2', [lab, unitId])).rows[0].r;
  for (let i = 0; i < 15; i++) {
    const r = await http.post(S.tecnico, `/api/v1/produccion/unidades/${unitId}/avance`, {expected_revision: revision});
    if (r.status === 409 && r.body.code === 'CALIDAD_PENDIENTE') break;
    assert.equal(r.status, 200, JSON.stringify(r.body));
    revision = r.body.revision;
    if (r.body.station === 'calidad') break;
  }
  return revision;
}
async function aprobarCalidad(unitId, revision, materials_justification) {
  const checklist = (await http.get(S.calidad, '/api/v1/calidad/checklists')).body.items[0];
  const todos = checklist.items.map(i => ({item_id: i.id, ...(i.type === 'check' ? {checked: true} : {value: 'ok'})}));
  return http.post(S.calidad, `/api/v1/calidad/unidades/${unitId}/inspeccion`, {expected_revision: revision, checklist_id: checklist.id,
    checklist_version: checklist.current_version, results: todos, outcome: 'aprobada', ...(materials_justification ? {materials_justification} : {})});
}

test('DEF-INV-03 y DEF-INV-11: entregar el trabajo cancela su reserva pendiente con acción registrada; el surtido heredado ya no surte a un trabajo entregado', async () => {
  await recibir('SKU-ZIR-DISCO', '5');
  const o = await ordenConUP();
  await reservar(o.eventId);
  const antes = await reservaDe(o.workId, 'SKU-ZIR-DISCO');
  assert.ok(['reservada', 'faltante'].includes(antes.status));
  const cAntes = await comprometido('SKU-ZIR-DISCO');
  // La UP recorre su ruta hasta Calidad, se libera (con justificación de materiales: no se surtió) y Logística la entrega.
  let r = await aprobarCalidad(o.unitId, await hastaCalidad(o.unitId), 'Material fuera del sistema (prueba)');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await http.post(S.logistica, `/api/v1/tablero/ordenes/${o.orderId}/entrega`, {received_by: 'Clínica (prueba)', evidence: 'Firma (prueba)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(r.body.reservations_released >= 1);
  const tras = await reservaDe(o.workId, 'SKU-ZIR-DISCO');
  assert.equal(tras.status, 'cancelada');
  const accion = (await owner.query("SELECT reason FROM inventory_reservation_actions WHERE laboratory_id=$1 AND reservation_id=$2 AND action='cancelada'", [lab, tras.id])).rows[0];
  assert.match(accion.reason, /^Entrega del trabajo 1/);
  if (antes.status === 'reservada') assert.equal(await comprometido('SKU-ZIR-DISCO'), (await owner.query('SELECT ($1::numeric-$2::numeric)::numeric(14,4)::text AS c', [cAntes, antes.q])).rows[0].c);
  // DEF-INV-11: aun con una reserva pendiente (fixture del propietario), el surtido heredado no surte a un trabajo entregado.
  const rid = randomUUID();
  await owner.query(`INSERT INTO stock_reservations(laboratory_id,id,order_id,work_id,sku_id,warehouse_id,quantity,unit,status,source_event_id)
    VALUES($1,$2,$3,$4,$5,$6,1,'disco','reservada',$7)`, [lab, rid, o.orderId, o.workId, SKU['SKU-ZIR-DISCO'].id, W.principal, o.eventId]);
  const lot = await recibir('SKU-ZIR-DISCO', '2');
  r = await http.post(S.almacen, '/api/v1/inventario/surtidos', {contract_version: '1', order_id: o.orderId, warehouse_id: W.principal,
    lines: [{reservation_id: rid, lot_id: lot, quantity: '1'}]});
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.match(r.body.message, /ya se entregó/);
  // La reserva de prueba no debe quedar como compromiso de un trabajo entregado: se cancela con el comando real.
  r = await http.post(S.almacen, `/api/v1/inventario/reservas/${rid}/cancelacion`, {reason: 'Reserva de prueba de DEF-INV-11'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
});

test('DEF-INV-04: con conteo ciego abierto, la lista no revela diferencias ni lo esperado; al enviarlo, sí', async () => {
  const previo = await ajuste('inventario.conteos', {conteo_ciego: true});
  try {
    const lot = await recibir('SKU-YESO-IV', '500');
    const r = await http.post(S.almacen, '/api/v1/inventario/conteos', {warehouse_id: W.principal, scope: 'lote', lot_id: lot, notes: 'Ciego (prueba)'});
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const x = await http.post(S.almacen, `/api/v1/inventario/conteos/${r.body.count_id}/lineas`, {expected_revision: '1', lines: [{line: 1, counted_qty: '490'}]});
    assert.equal(x.status, 200, JSON.stringify(x.body));
    let item = (await http.get(S.almacen, '/api/v1/inventario/conteos')).body.items.find(i => i.id === r.body.count_id);
    assert.equal(item.blind, true);
    assert.deepEqual([item.differences, item.first_line.diff, item.first_line.expected], [null, null, null]);
    const e = await http.post(S.almacen, `/api/v1/inventario/conteos/${r.body.count_id}/envio`, {expected_revision: '2'});
    assert.equal(e.status, 200, JSON.stringify(e.body));
    item = (await http.get(S.almacen, '/api/v1/inventario/conteos')).body.items.find(i => i.id === r.body.count_id);
    assert.equal(item.differences, 1);
  } finally {await ajuste('inventario.conteos', previo);}
});

test('DEF-INV-05: el costo de lo ya registrado no cambia al editar el costo de referencia (costo estándar)', async () => {
  const previo = await ajuste('inventario.costeo', {metodo: 'estandar'});
  try {
    const a = await nuevoArticulo({reference_cost: '10.0000'});
    const lot = await recibir(a.code, '10');
    const costo = async id => (await owner.query(`SELECT unit_cost::numeric(14,4)::text AS c FROM inventory_movement_costs($1,'estandar') WHERE movement_id=$2`, [lab, id])).rows[0].c;
    const m1 = await http.post(S.almacen, '/api/v1/inventario/mermas', {kind: 'merma', lot_id: lot, warehouse_id: W.principal, quantity: '1', reason_code: 'manipulacion'});
    assert.equal(m1.status, 201, JSON.stringify(m1.body));
    assert.equal(await costo(m1.body.movement_id), '10.0000');
    const rev = (await owner.query('SELECT revision::text AS r FROM inventory_sku_profiles WHERE laboratory_id=$1 AND sku_id=$2', [lab, a.sku_id])).rows[0].r;
    const ed = await http.post(S.almacen, `/api/v1/inventario/articulos/${a.sku_id}`, {expected_revision: rev, name: `Artículo de prueba ${sufijo} · SINTÉTICO`, reference_cost: '20.0000'});
    assert.equal(ed.status, 200, JSON.stringify(ed.body));
    assert.equal(await costo(m1.body.movement_id), '10.0000', 'congelado al registrarse');
    const m2 = await http.post(S.almacen, '/api/v1/inventario/mermas', {kind: 'merma', lot_id: lot, warehouse_id: W.principal, quantity: '1', reason_code: 'manipulacion'});
    assert.equal(await costo(m2.body.movement_id), '20.0000', 'lo nuevo toma la referencia vigente');
  } finally {await ajuste('inventario.costeo', previo);}
});

test('DEF-INV-06: tres atribuciones de una pieza (rendimiento 3) suman la unidad exacta y cierran sin merma; lo atribuido de una unidad abierta no vuelve al almacén', async () => {
  const a = await nuevoArticulo({unit: 'disco', yield_per_unit: '3', yield_label: 'piezas'});
  const lot = await recibir(a.code, '2');
  const o = await ordenConUP();
  let r = await http.post(S.almacen, '/api/v1/inventario/unidades-abiertas', {lot_id: lot, from_warehouse_id: W.principal, to_warehouse_id: W.produccion});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const ua = r.body.open_unit_id;
  const fracciones = [];
  for (let i = 0; i < 3; i++) {
    r = await http.post(S.tecnico, `/api/v1/inventario/unidades-abiertas/${ua}/atribucion`, {unit_id: o.unitId, pieces: '1'});
    assert.equal(r.status, 201, JSON.stringify(r.body));
    fracciones.push(r.body.lines[0].quantity);
  }
  assert.deepEqual(fracciones, ['0.3333', '0.3334', '0.3333']);
  assert.equal(r.body.remaining, '0.0000');
  // Sin remanente, el técnico cierra sin merma (no necesita inventario.ajustar).
  r = await http.post(S.tecnico, `/api/v1/inventario/unidades-abiertas/${ua}/cierre`, {expected_revision: '1', reason_code: 'manipulacion'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.waste, r.body.loss_folio], ['0.0000', null]);
  // Una fracción atribuida desde la unidad abierta no vuelve al almacén como existencia.
  r = await http.post(S.almacen, '/api/v1/inventario/devoluciones', {unit_id: o.unitId, lot_id: lot, warehouse_id: W.principal, quantity: '0.3333'});
  assert.deepEqual([r.status, r.body.code], [409, 'DEVOLUCION_EXCEDE']);
});

test('DEF-INV-10: el reorden cuenta las OC en borrador como «en pedido» y descuenta los faltantes de la posición', async () => {
  const a = await nuevoArticulo();
  let r = await http.post(S.almacen, '/api/v1/inventario/reorden', {sku_id: a.sku_id, warehouse_id: W.principal, min_qty: '10', max_qty: '50', expected_revision: '0'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const prv = (await owner.query('SELECT id FROM inventory_suppliers WHERE laboratory_id=$1 AND active ORDER BY code LIMIT 1', [lab])).rows[0].id;
  r = await http.post(S.almacen, '/api/v1/inventario/compras/ordenes', {supplier_id: prv, warehouse_id: W.principal, lines: [{sku_id: a.sku_id, quantity: '20', unit_cost: '1'}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.status, 'borrador');
  // Faltante (demanda sin protección) del artículo: fixture del propietario sobre una orden real, cuya demanda ya procesó
  // Inventarios (una reserva nace de un evento procesado).
  const o = await ordenConUP();
  await reservar(o.eventId);
  await owner.query(`INSERT INTO stock_reservations(laboratory_id,id,order_id,work_id,sku_id,warehouse_id,quantity,unit,status,source_event_id)
    VALUES($1,$2,$3,$4,$5,$6,5,'unidad','faltante',$7)`, [lab, randomUUID(), o.orderId, o.workId, a.sku_id, W.principal, o.eventId]);
  const p = (await http.get(S.almacen, '/api/v1/inventario/reorden')).body.items.find(i => i.sku_id === a.sku_id);
  assert.deepEqual([p.on_order, p.shortages, p.position, p.suggestion], ['20.0000', '5.0000', '15.0000', '35.0000']);
});

test('DEF-INV-12: no se desactiva un artículo con una solicitud de compra en proceso; el reporte declara que su valor es el de hoy', async () => {
  const a = await nuevoArticulo();
  let r = await http.post(S.almacen, '/api/v1/inventario/compras/solicitudes', {sku_id: a.sku_id, warehouse_id: W.principal, quantity: '5', reason: 'Prueba'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const rev = (await owner.query('SELECT coalesce((SELECT revision FROM inventory_sku_profiles WHERE laboratory_id=$1 AND sku_id=$2),0)::text AS r', [lab, a.sku_id])).rows[0].r;
  r = await http.post(S.almacen, `/api/v1/inventario/articulos/${a.sku_id}/estado`, {expected_revision: rev, active: false, reason: 'Prueba'});
  assert.deepEqual([r.status, r.body.code], [409, 'ARTICULO_EN_COMPRA']);
  // Defensa en la OC desde solicitudes: un artículo inactivo (fixture del propietario) no se compra.
  const sol = (await owner.query("SELECT id FROM inventory_purchase_requests WHERE laboratory_id=$1 AND sku_id=$2 AND status='abierta'", [lab, a.sku_id])).rows[0].id;
  const prv = (await owner.query('SELECT id FROM inventory_suppliers WHERE laboratory_id=$1 AND active ORDER BY code LIMIT 1', [lab])).rows[0].id;
  r = await http.post(S.almacen, `/api/v1/inventario/compras/solicitudes/${sol}/cotizaciones`, {expected_revision: '1', supplier_id: prv, unit_cost: '10', lead_time_days: 3});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  r = await http.post(S.almacen, `/api/v1/inventario/compras/solicitudes/${sol}/seleccion`, {expected_revision: '2', quote_id: r.body.quote_id});
  r = await http.post(S.admin, `/api/v1/inventario/compras/solicitudes/${sol}/decision`, {expected_revision: '3', decision: 'aprobar', note: 'Prueba'});
  assert.equal(r.body.status, 'aprobada', JSON.stringify(r.body));
  await owner.query('UPDATE skus SET active=false WHERE laboratory_id=$1 AND id=$2', [lab, a.sku_id]);
  r = await http.post(S.almacen, '/api/v1/inventario/compras/ordenes', {request_ids: [sol], expected_date: await fecha(5)});
  assert.deepEqual([r.status, r.body.code], [409, 'ARTICULO_INACTIVO']);
  await owner.query('UPDATE skus SET active=true WHERE laboratory_id=$1 AND id=$2', [lab, a.sku_id]);
  const rep = (await http.get(S.almacen, `/api/v1/inventario/reportes?dia_desde=${await fecha(-60)}&dia_hasta=${await fecha(-30)}`)).body;
  assert.deepEqual([rep.valor.al, rep.valor.alcance], [await fecha(0), 'existencia_actual']);
});

test('«Baja» solo para material no apto (caducado, dañado o bloqueado): la regla de la interfaz ahora también la aplica la API', async () => {
  const lot = await recibir('SKU-YESO-IV', '50');
  let r = await http.post(S.almacen, '/api/v1/inventario/mermas', {kind: 'baja', lot_id: lot, warehouse_id: W.principal, quantity: '1', reason_code: 'manipulacion'});
  assert.deepEqual([r.status, r.body.code], [409, 'BAJA_NO_APLICA']);
  const venc = await loteVencido('SKU-YESO-IV', '5');
  r = await http.post(S.almacen, '/api/v1/inventario/mermas', {kind: 'baja', lot_id: venc, warehouse_id: W.principal, quantity: '1', reason_code: 'caducidad'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  r = await http.post(S.almacen, '/api/v1/inventario/mermas', {kind: 'merma', lot_id: lot, warehouse_id: W.principal, quantity: '1', reason_code: 'manipulacion'});
  assert.equal(r.status, 201, 'la merma de proceso no cambia');
});

test('DEF-INV-01: dos devoluciones simultáneas de lo mismo hacia almacenes distintos nunca superan lo entregado (20 repeticiones, 0 excesos)', async () => {
  const lot = await recibir('SKU-ZIR-DISCO', '25');
  const o = await ordenConUP('Corona de zirconio · EJEMPLO', '20');
  await reservar(o.eventId);
  const res = await reservaDe(o.workId, 'SKU-ZIR-DISCO');
  assert.equal(res.q, '20.0000');
  // TRX-04: cada devolución lleva su propia sesión de Almacén (con la misma, la segunda esperaba en `sessions` y corría en
  // serie). El propietario retiene la fila del trabajo para que las dos se solapen de verdad: las dos deben esperar ESA fila
  // (el trabajo serializa sus devoluciones), la primera bloqueada por el propietario y la segunda por la primera.
  const EN_TRABAJO = {sentencia: /^SELECT 1 FROM works WHERE .*FOR UPDATE/, tabla: 'works'};
  const devolver = (s, wh, i) => http.post(s, '/api/v1/inventario/devoluciones', {unit_id: o.unitId, lot_id: lot, warehouse_id: wh, quantity: '1',
    note: `Carrera ${i + 1} (prueba)`});
  const resultados = [];
  for (let i = 0; i < 20; i++) {
    const s = await http.post(S.almacen, '/api/v1/inventario/surtidos', {contract_version: '1', order_id: o.orderId, warehouse_id: W.principal,
      lines: [{reservation_id: res.id, lot_id: lot, quantity: '1'}]});
    assert.equal(s.status, 201, JSON.stringify(s.body));
    const c = await owner.connect();
    let a, b;
    try {
      await c.query('BEGIN');
      const duenio = (await c.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
      await c.query('SELECT 1 FROM works WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [lab, o.workId]);
      a = devolver(S.almacen, W.principal, i);
      const [wa] = await esperarBloqueadas(e => e.por.includes(duenio), {que: 'primera devolución esperando el trabajo retenido'});
      afirmarEsperaEn(wa, EN_TRABAJO, 'la primera devolución');
      b = devolver(S.almacen2, W.produccion, i);
      const [wb] = await esperarBloqueadas(e => e.pid !== wa.pid && e.por.includes(wa.pid), {que: 'segunda devolución bloqueada por la primera'});
      afirmarEsperaEn(wb, EN_TRABAJO, 'la segunda devolución');
    } finally {await c.query('COMMIT'); c.release();}
    const par = await Promise.all([a, b]);
    resultados.push(par.map(x => (x.status === 201 ? 'ok' : x.body.code)).join(','));
  }
  assert.deepEqual([...new Set(resultados)], ['ok,DEVOLUCION_EXCEDE'], 'en cada carrera aplica exactamente una devolución: la primera en tomar el trabajo');
  const neto = (await owner.query(`SELECT (-coalesce(sum(quantity),0))::numeric(14,4)::text AS n FROM stock_movements WHERE laboratory_id=$1 AND work_id=$2 AND lot_id=$3
    AND movement_type IN ('surtido','devolucion')`, [lab, o.workId, lot])).rows[0].n;
  assert.equal(neto, '0.0000', 'lo devuelto nunca supera lo entregado: 0 excesos');
});

test('DEF-INV-08: la compuerta de Calidad reconoce la reserva atendida por una unidad abierta; al entregar, su pendiente se libera con acción registrada', async () => {
  const disco = await recibir('SKU-ZIR-DISCO', '3');
  const colorante = await recibir('SKU-COLORANTE', '5');
  const o = await ordenConUP();
  await reservar(o.eventId);
  const rc = await reservaDe(o.workId, 'SKU-COLORANTE');
  let r = await http.post(S.almacen, '/api/v1/inventario/surtidos', {contract_version: '1', order_id: o.orderId, warehouse_id: W.principal,
    lines: [{reservation_id: rc.id, lot_id: colorante, quantity: rc.q}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  // Surtir solo entrega a la custodia (040): la compuerta exige el consumo registrado, que el técnico toma de la custodia.
  r = await http.post(S.tecnico, '/api/v1/inventario/consumos', {unit_id: o.unitId, warehouse_id: null, lines: [{lot_id: colorante, quantity: rc.q}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  // Disco: unidad abierta y una pieza atribuida a la UP (rendimiento 8: aplica 0.125 a la reserva de 1 disco).
  r = await http.post(S.almacen, '/api/v1/inventario/unidades-abiertas', {lot_id: disco, from_warehouse_id: W.principal, to_warehouse_id: W.produccion});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  r = await http.post(S.tecnico, `/api/v1/inventario/unidades-abiertas/${r.body.open_unit_id}/atribucion`, {unit_id: o.unitId, pieces: '1'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal((await reservaDe(o.workId, 'SKU-ZIR-DISCO')).f, '0.1250');
  // Aprobar en Calidad no exige justificación: la reserva del disco está atendida por la unidad abierta.
  r = await aprobarCalidad(o.unitId, await hastaCalidad(o.unitId));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const insp = (await owner.query('SELECT materials_complete FROM quality_inspections WHERE laboratory_id=$1 AND unit_id=$2 ORDER BY attempt DESC LIMIT 1', [lab, o.unitId])).rows[0];
  assert.equal(insp.materials_complete, true);
  // Al entregar, lo no consumido de la reserva (0.875) deja de protegerse, con su acción registrada.
  r = await http.post(S.logistica, `/api/v1/tablero/ordenes/${o.orderId}/entrega`, {received_by: 'Clínica (prueba)', evidence: 'Firma (prueba)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const tras = await reservaDe(o.workId, 'SKU-ZIR-DISCO');
  assert.equal(tras.status, 'cancelada');
  assert.equal((await owner.query("SELECT count(*)::int AS n FROM inventory_reservation_actions WHERE laboratory_id=$1 AND reservation_id=$2 AND action='cancelada'",
    [lab, tras.id])).rows[0].n, 1);
});

test('B3: el aviso de reorden crítico es advertencia con existencia y crítico sin existencia', async () => {
  const a = await nuevoArticulo();
  const r = await http.post(S.almacen, '/api/v1/inventario/reorden', {sku_id: a.sku_id, warehouse_id: W.principal, min_qty: '10', max_qty: '45', expected_revision: '0'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const pct = Number((await http.get(S.admin, '/api/v1/configuracion/ajustes/inventario.reorden')).body.payload.critico_pct_minimo);
  const critico = 10 * pct / 100;   // «crítico» si libre <= mínimo × pct/100
  assert.ok(critico >= 2, `el umbral crítico (${critico}) debe dejar margen para dos mermas`);
  const avisos = async () => (await owner.query("SELECT severity FROM notifications WHERE laboratory_id=$1 AND kind='inventario.reorden' AND entity='articulo' AND entity_id=$2 ORDER BY created_at,id",
    [lab, a.sku_id])).rows.map(x => x.severity);
  const estado = async () => (await http.get(S.tecnico, '/api/v1/inventario/reorden')).body.items.find(i => i.sku_id === a.sku_id);
  // Existencia = umbral crítico + 1: por encima del umbral, en reorden (libre 10 no, 'reorden' es libre <= mínimo) → advertencia.
  const inicial = critico + 1;
  const lot = await recibir(a.code, String(inicial));
  let p = await estado();
  assert.deepEqual([p.status, Number(p.l)], ['reorden', inicial]);
  const mermar = async q => {
    const m = await http.post(S.almacen, '/api/v1/inventario/mermas', {kind: 'merma', lot_id: lot, warehouse_id: W.principal, quantity: String(q), reason_code: 'manipulacion'});
    assert.equal(m.status, 201, JSON.stringify(m.body));
  };
  // Crítico con libre > 0: advertencia (naranja).
  await mermar(1);
  p = await estado();
  assert.deepEqual([p.status, Number(p.l)], ['critico', critico]);
  assert.ok(Number(p.l) > 0);
  let sev = await avisos();
  assert.deepEqual(sev.slice(-1), ['advertencia'], `avisos: ${sev}`);
  // Crítico sin existencia (libre 0): crítica (roja), aviso nuevo.
  const antes = sev.length;
  await mermar(critico);
  p = await estado();
  assert.deepEqual([p.status, Number(p.l)], ['critico', 0]);
  sev = await avisos();
  assert.equal(sev.length, antes + 1, 'el aviso no se deduplica: cada comando emite el suyo');
  assert.deepEqual(sev.slice(-1), ['critica'], `avisos: ${sev}`);
  assert.ok(sev.slice(0, antes).every(s => s === 'advertencia'), `solo el último es crítico: ${sev}`);
});
