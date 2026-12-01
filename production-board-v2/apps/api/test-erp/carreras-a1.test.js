import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, capturarOrden, aprobarOrden, procesarEventos, config, esperarBloqueadas, afirmarEsperaEn, ALMACEN_PRINCIPAL, USERS} from './helpers.js';
import {capturarConfiguracion, restaurarConfiguracion, instalarCalendarioSintetico} from './captura-configuracion-fixture.js';
import {reintentosTransitorios} from '../src/commands.js';
import {poolRuntime} from '../src/conexiones.js';

// A1 (auditoría a6d120d): siete comandos que decidían con un estado leído sin bloqueo. Cada prueba es una carrera real: el dueño
// de la base hace (sin COMMIT) el cambio concurrente, el comando llega con su propia sesión (TRX-04), se afirma que espera en el
// candado de negocio nuevo y, al confirmar el dueño, el comando ve el cambio y responde lo que debe. Al final, ningún 40P01
// que el reintento de runCommand ocultaría. Más una prueba del índice de la migración 234.
let app, http, runtime;
const S = {};
const lab = config.labId;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
let seq = 0;
const reintentos = () => reintentosTransitorios.get('40P01') ?? 0;
const q1 = async (sql, p = []) => (await owner.query(sql, p)).rows[0];

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  runtime = poolRuntime(config, {max: 4});
  for (const u of ['recepcion', 'coordinador', 'tecnico', 'almacen', 'logistica', 'admin']) S[u] = await sesion(u);
});
let configuracionPrevia = null; // solo la fija el circuito de captura (últimas pruebas del archivo)
after(async () => {if (configuracionPrevia) await restaurarConfiguracion(owner, lab, USERS.admin, configuracionPrevia); await app.close(); await runtime.end(); await owner.end();});

// Orden aprobada e incorporada con su UP (sin iniciar).
async function ordenConUP() {
  const o = await capturarOrden(http, S.recepcion, {patient: `Paciente A1 ${sufijo}-${++seq} · SINTÉTICO`});
  await aprobarOrden(http, S.coordinador, o.orderId, {incorporar: true});
  await procesarEventos(runtime, o.orderId);
  const u = await q1('SELECT id FROM production_units WHERE laboratory_id=$1 AND order_id=$2 ORDER BY unit_number LIMIT 1', [lab, o.orderId]);
  return {...o, unitId: u.id};
}
// Carrera genérica: el dueño hace `cambio` sin confirmar; `lanzar` arranca la(s) petición(es) sin esperarlas; `espera` afirma dónde
// esperan; luego COMMIT y se devuelven las respuestas.
async function carrera({cambio, lanzar, espera}) {
  const antes = reintentos();
  const x = await owner.connect();
  let ps;
  try {
    await x.query('BEGIN');
    await cambio(x);
    ps = lanzar();
    await espera();
  } finally {await x.query('COMMIT'); x.release();}
  const rs = await Promise.all(ps);
  assert.equal(reintentos() - antes, 0, 'ningún interbloqueo que el reintento ocultaría');
  return rs;
}
const entregarUP = (x, unitId) => x.query(`UPDATE production_units SET status='entregada',quality_status='aprobada',delivered_at=clock_timestamp(),revision=revision+1 WHERE laboratory_id=$1 AND id=$2`, [lab, unitId]);
// Las dos pruebas que entregan la UP por SQL dejan su orden con trabajos entregados y reservas vivas, y la auditoría de inventario
// (consistencia-inventario, TRABAJO_ENTREGADO) la reportaría a los archivos que comparten la base: al terminar se cancelan las
// reservas de ESA orden (propia de la prueba), que es lo que la entrega real habría resuelto.
const liberarReservasDeOrden = orderId => owner.query(`UPDATE stock_reservations SET status='cancelada',updated_at=now() WHERE laboratory_id=$1 AND order_id=$2 AND status IN ('reservada','faltante')`, [lab, orderId]);

async function recibir(skuCode, quantity) {
  const cat = (await http.get(S.almacen, '/api/v1/inventario/catalogos')).body;
  const sku = cat.articulos.find(s => s.code === skuCode);
  const hoy = (await q1("SELECT ((clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date+365)::text AS d")).d;
  const r = await http.post(S.almacen, '/api/v1/inventario/recepciones', {contract_version: '1', warehouse_id: ALMACEN_PRINCIPAL, reference: `PRUEBA A1 ${sufijo}`,
    lines: [{sku_id: sku.id, new_lot: {code: `LA1-${sufijo}-${++seq}`, expires_at: hoy}, quantity}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return {lotId: r.body.lines[0].lot_id, skuId: sku.id, cat};
}

test('A1 consumirMaterial: una entrega simultánea de la UP se ve (409 UP_ENTREGADA)', async () => {
  const o = await ordenConUP();
  try {
    const tec = await sesion('tecnico');
    const [r] = await carrera({
      cambio: x => entregarUP(x, o.unitId),
      lanzar: () => [http.post(tec, '/api/v1/inventario/consumos', {unit_id: o.unitId, warehouse_id: null, lines: [{lot_id: randomUUID(), quantity: '1'}]})],
      espera: async () => {
        const [e] = await esperarBloqueadas(w => /FROM production_units pu/.test(w.query), {que: 'el consumo esperando la UP'});
        afirmarEsperaEn(e, {sentencia: /FOR SHARE OF pu/, tabla: 'production_units'}, 'el consumo');
      },
    });
    assert.equal(r.status, 409, JSON.stringify(r.body));
    assert.equal(r.body.code, 'UP_ENTREGADA');
  } finally {
    // Libera las reservas aunque falle una aserción: si no, contaminan la auditoría de inventario del grupo compartido.
    await liberarReservasDeOrden(o.orderId);
  }
});

test('A1 atribuirUnidad: una entrega simultánea de la UP se ve (409 UP_ENTREGADA)', async () => {
  const o = await ordenConUP();
  try {
    const {lotId, cat} = await recibir('SKU-ZIR-DISCO', '2');
    const prod = cat.almacenes.find(w => w.code === 'PRODUCCION').id;
    const ab = await http.post(S.almacen, '/api/v1/inventario/unidades-abiertas', {lot_id: lotId, from_warehouse_id: ALMACEN_PRINCIPAL, to_warehouse_id: prod, machine: 'Fresadora (prueba A1)'});
    assert.equal(ab.status, 201, JSON.stringify(ab.body));
    const tec = await sesion('tecnico');
    const [r] = await carrera({
      cambio: x => entregarUP(x, o.unitId),
      lanzar: () => [http.post(tec, `/api/v1/inventario/unidades-abiertas/${ab.body.open_unit_id}/atribucion`, {unit_id: o.unitId, pieces: '2'})],
      espera: async () => {
        const [e] = await esperarBloqueadas(w => /FROM production_units pu/.test(w.query), {que: 'la atribución esperando la UP'});
        afirmarEsperaEn(e, {sentencia: /FOR SHARE OF pu/, tabla: 'production_units'}, 'la atribución');
      },
    });
    assert.equal(r.status, 409, JSON.stringify(r.body));
    assert.equal(r.body.code, 'UP_ENTREGADA');
  } finally {
    // Libera las reservas aunque falle una aserción: si no, contaminan la auditoría de inventario del grupo compartido.
    await liberarReservasDeOrden(o.orderId);
  }
});

test('A1 retenerLote: dos retenciones idénticas de un lote sin existencias se serializan (un 201, un 409 RETENCION_EXISTENTE, una activa)', async () => {
  const cat = (await http.get(S.almacen, '/api/v1/inventario/catalogos')).body;
  const sku = cat.articulos.find(s => s.code === 'SKU-ZIR-DISCO').id;
  const lotId = randomUUID();
  await owner.query(`INSERT INTO stock_lots(laboratory_id,id,sku_id,code,expires_at) VALUES($1,$2,$3,$4,(now()+interval '1 year')::date)`, [lab, lotId, sku, `LA1R-${sufijo}-${++seq}`]);
  const a = await sesion('almacen'), b = await sesion('almacen');
  const cuerpo = {lot_id: lotId, warehouse_id: null, kind: 'bloqueo', reason: 'Carrera A1 (prueba)'};
  const rs = await carrera({
    cambio: x => x.query('SELECT 1 FROM stock_lots WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [lab, lotId]),
    lanzar: () => [http.post(a, '/api/v1/inventario/retenciones', cuerpo), http.post(b, '/api/v1/inventario/retenciones', cuerpo)],
    espera: async () => {
      const es = await esperarBloqueadas(w => /FROM stock_lots/.test(w.query), {n: 2, que: 'las dos retenciones esperando el lote'});
      for (const e of es) afirmarEsperaEn(e, {sentencia: /FOR NO KEY UPDATE/, tabla: 'stock_lots'}, 'la retención');
    },
  });
  assert.deepEqual(rs.map(r => r.status).sort(), [201, 409], JSON.stringify(rs.map(r => r.body)));
  assert.equal(rs.find(r => r.status === 409).body.code, 'RETENCION_EXISTENTE');
  assert.equal((await q1('SELECT count(*)::int AS n FROM inventory_lot_holds WHERE laboratory_id=$1 AND lot_id=$2 AND released_at IS NULL', [lab, lotId])).n, 1);
});

test('A1 índice 234: una segunda retención manual activa igual falla con 23505; la de un recall convive con la manual', async () => {
  const {lotId} = await recibir('SKU-ZIR-DISCO', '2');
  const h = await http.post(S.almacen, '/api/v1/inventario/retenciones', {lot_id: lotId, warehouse_id: null, kind: 'bloqueo', reason: 'Manual A1 (prueba)'});
  assert.equal(h.status, 201, JSON.stringify(h.body));
  const copia = (recall) => owner.query(`INSERT INTO inventory_lot_holds(laboratory_id,id,lot_id,sku_id,warehouse_id,kind,reason,created_by,operation_id${recall ? ',recall_id' : ''})
    SELECT laboratory_id,$3,lot_id,sku_id,warehouse_id,kind,reason,created_by,$4${recall ? ',$5' : ''} FROM inventory_lot_holds WHERE laboratory_id=$1 AND id=$2`,
    [lab, h.body.hold_id, randomUUID(), randomUUID(), ...(recall ? [recall] : [])]);
  await assert.rejects(copia(false), e => e.code === '23505' && /inventory_lot_holds_activa_unica/.test(e.constraint ?? e.message));
  // Un recall real: su retención (recall_id no nulo, mismo tipo y alcance) queda fuera del índice.
  const lot2 = (await recibir('SKU-ZIR-DISCO', '2')).lotId;
  const rc = await http.post(S.almacen, '/api/v1/inventario/recalls', {lot_id: lot2, reason: 'Aviso A1 (prueba)', severity: 'alta'});
  assert.equal(rc.status, 201, JSON.stringify(rc.body));
  const hr = await q1('SELECT id,kind,warehouse_id FROM inventory_lot_holds WHERE laboratory_id=$1 AND recall_id=$2', [lab, rc.body.recall_id]);
  assert.equal(hr.kind, 'bloqueo');
  assert.equal(hr.warehouse_id, null);
  // La manual no puede crearse por la API mientras el recall retiene igual (el comando lo ve); en la base, el índice las deja convivir.
  await owner.query(`INSERT INTO inventory_lot_holds(laboratory_id,id,lot_id,sku_id,warehouse_id,kind,reason,created_by,operation_id)
    SELECT laboratory_id,$3,lot_id,sku_id,warehouse_id,kind,reason,created_by,operation_id FROM inventory_lot_holds WHERE laboratory_id=$1 AND id=$2`, [lab, hr.id, randomUUID()]);
  assert.equal((await q1('SELECT count(*)::int AS n FROM inventory_lot_holds WHERE laboratory_id=$1 AND lot_id=$2 AND released_at IS NULL', [lab, lot2])).n, 2);
});

test('A1 escanearEstacion: dos lecturas simultáneas de la misma UP dan inicio + duplicada (la UP se avanza una sola vez)', async () => {
  const o = await ordenConUP();
  const u = await q1('SELECT id,code FROM production_units WHERE laboratory_id=$1 AND id=$2', [lab, o.unitId]);
  const est = (await q1('SELECT station_id FROM production_units WHERE laboratory_id=$1 AND id=$2', [lab, o.unitId])).station_id;
  const r0 = await http.raw(S.admin, {method: 'POST', url: `/api/v1/produccion/estaciones/${est}/dispositivos`, payload: {etiqueta: `Tablet A1 ${sufijo}-${++seq}`}, headers: {'idempotency-key': randomUUID()}});
  assert.equal(r0.status, 201, JSON.stringify(r0.body));
  const galleta = [r0.headers['set-cookie']].flat().find(x => x?.startsWith('innovatech_estacion=')).split(';')[0].split('=')[1];
  const lee = (s, codigo) => http.post(s, '/api/v1/produccion/escaneo', {codigo, origen: 'lector'}, {extraHeaders: {cookie: `innovatech_session=${s.token}; innovatech_estacion=${galleta}`}});
  const g = await lee(S.tecnico, 'GAF-EMP-01');
  assert.equal(g.status, 200, JSON.stringify(g.body));
  const t1 = await sesion('tecnico'), t2 = await sesion('tecnico');
  const rs = await carrera({
    cambio: x => x.query('SELECT 1 FROM production_units WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [lab, u.id]),
    lanzar: () => [lee(t1, u.code), lee(t2, u.code)],
    espera: async () => {
      const es = await esperarBloqueadas(w => /FROM production_units pu/.test(w.query), {n: 2, que: 'las dos lecturas esperando la UP'});
      for (const e of es) afirmarEsperaEn(e, {sentencia: /FOR UPDATE OF pu/, tabla: 'production_units'}, 'la lectura');
    },
  });
  for (const r of rs) assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(rs.map(r => r.body.result).sort(), ['duplicada', 'inicio'], JSON.stringify(rs.map(r => r.body)));
});

test('A1 aprobarOrden: un cambio simultáneo del estado del cliente se ve (409 CLIENTE_BLOQUEADO)', async () => {
  const o = await capturarOrden(http, S.recepcion, {patient: `Paciente A1 ${sufijo}-${++seq} · SINTÉTICO`});
  await procesarEventos(runtime, o.orderId);
  const d = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${o.orderId}`)).body;
  const cot = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${o.orderId}/cotizacion`)).body;
  const cli = (await q1('SELECT customer_id FROM orders WHERE laboratory_id=$1 AND id=$2', [lab, o.orderId])).customer_id;
  const ant = (await q1('SELECT status FROM customer_profiles WHERE laboratory_id=$1 AND customer_id=$2', [lab, cli])).status;
  const coord = await sesion('coordinador');
  try {
    const [r] = await carrera({
      cambio: x => x.query(`UPDATE customer_profiles SET status='suspendido',revision=revision+1 WHERE laboratory_id=$1 AND customer_id=$2`, [lab, cli]),
      lanzar: () => [http.post(coord, `/api/v1/tablero/ordenes/${o.orderId}/aprobacion`, {expected_revision: d.revision, priority: 'normal', committed_due_date: cot.suggested_committed_due_date})],
      espera: async () => {
        const [e] = await esperarBloqueadas(w => /FROM customer_profiles/.test(w.query), {que: 'la aprobación esperando el perfil del cliente'});
        afirmarEsperaEn(e, {sentencia: /FOR SHARE/, tabla: 'customer_profiles'}, 'la aprobación');
      },
    });
    assert.equal(r.status, 409, JSON.stringify(r.body));
    assert.equal(r.body.code, 'CLIENTE_BLOQUEADO');
  } finally {
    await owner.query('UPDATE customer_profiles SET status=$3,revision=revision+1 WHERE laboratory_id=$1 AND customer_id=$2', [lab, cli, ant]);
  }
});

test('A1 registrarEfectivo: una cancelación simultánea de la orden se ve (409 ORDEN_NO_OPERATIVA)', async () => {
  const o = await capturarOrden(http, S.recepcion, {patient: `Paciente A1 ${sufijo}-${++seq} · SINTÉTICO`});
  const cli = (await q1('SELECT customer_id FROM orders WHERE laboratory_id=$1 AND id=$2', [lab, o.orderId])).customer_id;
  const courier = (await q1("SELECT id FROM staff_members WHERE laboratory_id=$1 AND employee_code='MEN-01'", [lab])).id;
  const op = await q1('SELECT actor_id,operation_id FROM operations WHERE laboratory_id=$1 LIMIT 1', [lab]);
  const log = await sesion('logistica');
  const [r] = await carrera({
    cambio: x => x.query(`UPDATE order_admin SET cancelled_at=clock_timestamp(),cancelled_by=$3,cancel_reason='Carrera A1 (prueba)',cancel_operation_id=$4,revision=revision+1
      WHERE laboratory_id=$1 AND order_id=$2`, [lab, o.orderId, op.actor_id, op.operation_id]),
    lanzar: () => [http.post(log, '/api/v1/logistica/caja', {customer_id: cli, courier_staff_id: courier, amount: '1.00', order_id: o.orderId})],
    espera: async () => {
      const [e] = await esperarBloqueadas(w => /FROM orders o/.test(w.query), {que: 'la caja esperando la orden'});
      afirmarEsperaEn(e, {sentencia: /FOR SHARE OF oa/, tabla: 'order_admin'}, 'la caja');
    },
  });
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.equal(r.body.code, 'ORDEN_NO_OPERATIVA');
});

test('A1 registrarUsoEquipo: una baja simultánea del equipo se ve (409 EQUIPO_RETIRADO)', async () => {
  const code = `TST-${sufijo}-A1`;
  const st = (await q1("SELECT id FROM stations WHERE laboratory_id=$1 AND code='produccion'", [lab])).id;
  const site = (await q1('SELECT id FROM sites WHERE laboratory_id=$1 ORDER BY code LIMIT 1', [lab])).id;
  const resp = (await q1("SELECT id FROM staff_members WHERE laboratory_id=$1 AND employee_code='MTO-01'", [lab])).id;
  const c = await http.post(S.admin, '/api/v1/equipos', {code, name: `Equipo A1 ${code} · SINTÉTICO`, type_code: 'fresadora', station_id: st, site_id: site, responsible_staff_id: resp});
  assert.equal(c.status, 201, JSON.stringify(c.body));
  const id = c.body.equipment_id;
  const hoy = (await q1("SELECT (now() AT TIME ZONE $1)::date::text AS d", [config.laboratoryTimezone])).d;
  const por = (await q1('SELECT created_by FROM equipment WHERE laboratory_id=$1 AND id=$2', [lab, id])).created_by;
  const alm = await sesion('almacen');
  const [r] = await carrera({
    cambio: x => x.query(`UPDATE equipment SET retired_at=clock_timestamp(),retired_by=$3,retirement_reason='Carrera A1 (prueba)',revision=revision+1 WHERE laboratory_id=$1 AND id=$2`,
      [lab, id, por]),
    lanzar: () => [http.post(alm, `/api/v1/equipos/${id}/uso`, {used_on: hoy, cycles: 3})],
    espera: async () => {
      const [e] = await esperarBloqueadas(w => /FROM equipment/.test(w.query), {que: 'el registro de uso esperando el equipo'});
      afirmarEsperaEn(e, {sentencia: /FOR SHARE/, tabla: 'equipment'}, 'el registro de uso');
    },
  });
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.equal(r.body.code, 'EQUIPO_RETIRADO');
});

// ---- Cancelación de un trabajo con UP contra consumo / atribución de esa UP (orden común UP → trabajo) ----
// El dueño retiene el trabajo; la cancelación llega primero: ya tiene su UP (FOR UPDATE) y espera ese candado; el comando de
// inventario llega después y espera la UP que tiene la cancelación, sin retener nada que ella pida. Con el orden viejo de la
// cancelación (trabajo → UP) el comando tomaba la UP y esperaba el trabajo, y se formaba un ciclo (40P01).
let circuito = null;
async function prepararCircuito() {
  if (circuito) return circuito;
  configuracionPrevia = await capturarConfiguracion(owner, lab, ['comercial.precios', 'clientes.estados', 'finanzas.credito', 'laboratorio.calendario']);
  await instalarCalendarioSintetico(owner, lab, USERS.admin);
  const c = await owner.connect();
  const k = {context: randomUUID()};
  try {
    await c.query('BEGIN');
    const src = (await c.query("SELECT cd.customer_id,cd.dentist_id FROM customer_dentists cd JOIN customer_profiles cp USING(laboratory_id,customer_id) WHERE cd.laboratory_id=$1 AND cd.active AND cp.code='CLN-001' ORDER BY cd.dentist_id LIMIT 1", [lab])).rows[0];
    assert.ok(src);
    k.customer = src.customer_id; k.dentist = src.dentist_id;
    await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty) VALUES($1,$2,$3,'lab_staff',$4,'reception')", [lab, k.context, USERS.admin, k.customer]);
    for (const permission of ['orders.read', 'orders.create', 'orders.economy.read']) await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,$3)', [lab, k.context, permission]);
    k.route = (await c.query("SELECT r.id,r.line_id FROM production_routes r JOIN route_versions v ON(v.laboratory_id,v.route_id)=(r.laboratory_id,r.id) JOIN route_nodes n ON(n.laboratory_id,n.route_id,n.version)=(v.laboratory_id,v.route_id,v.version) JOIN stations s ON(s.laboratory_id,s.id)=(n.laboratory_id,n.station_id) WHERE r.laboratory_id=$1 AND r.active AND v.status='publicada' AND s.active ORDER BY r.id,n.ordinal LIMIT 1", [lab])).rows[0];
    assert.ok(k.route, 'ruta publicada sintética requerida');
    k.list = (await c.query('SELECT coalesce(cp.price_list_id,(SELECT id FROM price_lists WHERE laboratory_id=$1 AND is_default AND active LIMIT 1)) AS id FROM customer_profiles cp WHERE laboratory_id=$1 AND customer_id=$2', [lab, k.customer])).rows[0].id;
    const operation = randomUUID();
    await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash) VALUES($1,$2,$3,'guardarConfiguracion','carreras-a1-SINTETICO')", [lab, USERS.admin, operation]);
    const status = (await c.query('SELECT status FROM customer_profiles WHERE laboratory_id=$1 AND customer_id=$2', [lab, k.customer])).rows[0].status;
    for (const [scope, patch] of [['comercial.precios', {redondeo: 'ninguno', mostrar_iva_incluido: false}], ['ordenes.duplicados', {valor: 24, unidad: 'horas'}],
      ['finanzas.credito', {bloquear_con_vencido: false, dias_credito_default: 30}], ['clientes.estados', {[status]: {bloquea_aprobacion: false, descripcion: 'Estado SINTÉTICO'}}]]) {
      const current = (await c.query('SELECT v.payload FROM settings_current s JOIN settings_versions v ON(v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision) WHERE s.laboratory_id=$1 AND s.scope=$2', [lab, scope])).rows[0]?.payload ?? {};
      const revision = (await c.query('SELECT (coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2', [lab, scope])).rows[0].revision;
      await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason) VALUES($1,$2,$3,$4,$5,$6,$7)', [lab, scope, revision, JSON.stringify({...current, ...patch}), USERS.admin, operation, 'Configuración de prueba SINTÉTICA']);
      await c.query('INSERT INTO settings_current(laboratory_id,scope,revision) VALUES($1,$2,$3) ON CONFLICT(laboratory_id,scope) DO UPDATE SET revision=excluded.revision', [lab, scope, revision]);
    }
    const rev = (await c.query('SELECT coalesce(max(config_revision),0)+1 AS rev FROM incorporation_config_versions WHERE laboratory_id=$1', [lab])).rows[0].rev;
    await c.query("INSERT INTO incorporation_config_versions(laboratory_id,config_revision,mode,reason) VALUES($1,$2,'por_trabajos','Modo SINTÉTICO para incorporación parcial')", [lab, rev]);
    await c.query('INSERT INTO incorporation_config(laboratory_id,config_revision) VALUES($1,$2) ON CONFLICT(laboratory_id) DO UPDATE SET config_revision=excluded.config_revision', [lab, rev]);
    await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3", [lab, USERS.admin, operation]);
    await c.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes) VALUES($1,$2,'motivos_cancelacion','cancelacion-up','Cancelación SINTÉTICA',jsonb_build_object('exige_orden_relacionada',false)) ON CONFLICT(laboratory_id,catalog_key,code) DO NOTHING", [lab, randomUUID()]);
    await c.query('COMMIT');
  } catch (e) {await c.query('ROLLBACK'); throw e;} finally {c.release();}
  circuito = k;
  return k;
}
const adm = (s, path, body) => http.post(s, path, body, {extraHeaders: {'x-order-context': circuito.context}});
async function dtoCaptura(id) {
  const r = await http.raw(S.admin, {url: `/api/v1/captura/ordenes/${id}`, headers: {'x-order-context': circuito.context}});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
}
// Orden de captura con dos trabajos, cada uno incorporado con su UP. Devuelve el trabajo y la UP del primero y lo necesario para cancelarlo.
async function ordenDosTrabajos() {
  const k = await prepararCircuito();
  const items = [];
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    for (let i = 0; i < 2; i++) {
      const item = randomUUID();
      await c.query("INSERT INTO catalog_items(laboratory_id,id,category) VALUES($1,$2,'fija')", [lab, item]);
      await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)
        VALUES($1,$2,1,'Concepto A1 SINTÉTICO','pieza','sin-detalles-v1',true,true,'principal','a1-sintetico','pieza','no_aplica','definitiva',0)`, [lab, item]);
      await c.query("INSERT INTO catalog_item_version_roles(laboratory_id,item_id,version,role,admits_normal,admits_ausente,admits_implante) VALUES($1,$2,1,'unidad',true,false,false)", [lab, item]);
      await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price,zero_declared,zero_reason) VALUES($1,$2,$3,'unico','100.00',false,null)", [lab, k.list, item]);
      await c.query('INSERT INTO catalog_item_routing(laboratory_id,catalog_item_id,line_id,route_id) VALUES($1,$2,$3,$4)', [lab, item, k.route.line_id, k.route.id]);
      items.push(item);
    }
    await c.query('COMMIT');
  } catch (e) {await c.query('ROLLBACK'); throw e;} finally {c.release();}
  const body = {contract_version: '2', context_id: k.context, customer_id: k.customer, header: {patient_reference: `Carrera A1 SINTÉTICO ${randomUUID()}`, requesting_dentist_id: k.dentist, dentition: 'adulta', received_at: null, requested_due_date: null, instructions: null},
    sent_items: [], tooth_states: [], works: items.map((item, i) => ({client_work_key: randomUUID(), catalog_item_id: item, catalog_item_version: '1', quantity: '1', description: `Trabajo A1 ${i}`, instructions: null, urgent: false, requested_due_date: null,
      lines: [{line_no: 1, line_key: randomUUID(), catalog_item_id: item, catalog_item_version: '1', restoration_kind: 'definitiva', arch: 'superior', teeth: [{tooth: 11 + i, role: 'unidad'}], connectors: []}]}))};
  const made = await adm(S.admin, '/api/v1/captura/ordenes', body);
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const id = made.body.order_id;
  const scan = await adm(S.admin, `/api/v1/captura/ordenes/${id}/escaneos`, {context_id: k.context, url: 'https://example.com/escaneo-a1-sintetico', replaces_link_id: null});
  assert.equal(scan.status, 201, JSON.stringify(scan.body));
  let st = await dtoCaptura(id);
  const quote = await adm(S.admin, `/api/v1/captura/ordenes/${id}/cotizacion`, {context_id: k.context, expected_revision: st.admin_revision, kind: 'guardada', reason: null});
  assert.equal(quote.status, 201, JSON.stringify(quote.body));
  st = await dtoCaptura(id);
  const sent = await adm(S.admin, `/api/v1/captura/ordenes/${id}/enviar`, {context_id: k.context, expected_revision: st.revision, attachment_ids: [], scan_link_ids: [scan.body.link_id]});
  assert.equal(sent.status, 200, JSON.stringify(sent.body));
  st = await dtoCaptura(id);
  const fecha = (await q1("SELECT ((clock_timestamp() AT TIME ZONE $1)::date+7)::text AS d", [config.laboratoryTimezone])).d;
  const acc = await adm(S.admin, `/api/v1/captura/ordenes/${id}/aceptacion`, {context_id: k.context, expected_revision: st.admin_revision, expected_order_revision: st.revision, quote_revision: quote.body.quote_revision, priority: 'normal', site_id: null, observations: null,
    commitments: st.works.map(w => ({work_id: w.work_id, committed_due_date: fecha, requested_due_date_response: null, reason_code: 'otro', reason: 'Fecha manual SINTÉTICA sin recepción'}))});
  assert.equal(acc.status, 200, JSON.stringify(acc.body));
  const aceptada = await dtoCaptura(id);
  for (const w of aceptada.works) {
    const e = await dtoCaptura(id);
    const inc = await adm(S.admin, `/api/v1/captura/ordenes/${id}/incorporacion`, {context_id: k.context, expected_revision: e.admin_revision, expected_order_revision: e.revision, quote_revision: quote.body.quote_revision, work_ids: [w.work_id]});
    assert.equal(inc.status, 200, JSON.stringify(inc.body));
  }
  const estado = await dtoCaptura(id);
  const trabajo = estado.works[0];
  const up = await q1('SELECT id FROM production_units WHERE laboratory_id=$1 AND order_id=$2 AND work_id=$3', [lab, id, trabajo.work_id]);
  return {orderId: id, workId: trabajo.work_id, unitId: up.id, cancelacion: {context_id: k.context, expected_revision: estado.admin_revision, expected_order_revision: estado.revision, expected_work_revision: trabajo.work_revision,
    reason_code: 'cancelacion-up', reason_text: 'Cancelación A1 SINTÉTICA', related_order_id: null}};
}
// El comando A llega primero y espera el trabajo que retiene el dueño (con el orden UP → trabajo ya tiene la UP bloqueada); el comando de
// inventario B llega después y espera (en la UP si A la tiene, o en el trabajo). Al confirmar el dueño se cruzan. Con un orden
// distinto en A y B (trabajo → UP contra UP → trabajo) se formaba un ciclo (40P01); con el común A termina y B ve su resultado.
async function cruce(lanzarA, lanzarB) {
  const antes = reintentos();
  const x = await owner.connect();
  let pa, pb;
  try {
    await x.query('BEGIN');
    await x.query('SELECT 1 FROM works WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [lab, lanzarA.workId]);
    pa = lanzarA.enviar();
    const [ea] = await esperarBloqueadas(w => w.tablas.includes('works'), {que: 'el primer comando esperando el trabajo'});
    afirmarEsperaEn(ea, {sentencia: /./, tabla: 'works'}, 'el primer comando');
    pb = lanzarB();
    await esperarBloqueadas(w => w.pid !== ea.pid && (w.tablas.includes('works') || w.tablas.includes('production_units')), {que: 'el comando de inventario esperando'});
  } finally {await x.query('COMMIT'); x.release();}
  const [ra, rb] = await Promise.all([pa, pb]);
  assert.equal(reintentos() - antes, 0, 'ningún interbloqueo que el reintento ocultaría');
  return [ra, rb];
}
async function cancelacionContraComando(o, comando) {
  const adm2 = await sesion('admin');
  const [rc, rk] = await cruce({workId: o.workId, enviar: () => adm(adm2, `/api/v1/captura/ordenes/${o.orderId}/trabajos/${o.workId}/cancelacion`, o.cancelacion)}, comando);
  assert.equal(rc.status, 200, JSON.stringify(rc.body));
  assert.equal((await q1('SELECT status FROM production_units WHERE laboratory_id=$1 AND id=$2', [lab, o.unitId])).status, 'cancelada');
  assert.equal(rk.status, 409, JSON.stringify(rk.body));
  assert.equal(rk.body.code, 'UNIDAD_CANCELADA');
}

test('A1 cancelar un trabajo con UP contra consumirMaterial de esa UP: gana la cancelación, el consumo da 409 UNIDAD_CANCELADA, sin 40P01', async () => {
  const o = await ordenDosTrabajos();
  const {lotId} = await recibir('SKU-ZIR-DISCO', '5');
  const alm = await sesion('almacen');
  await cancelacionContraComando(o, () => http.post(alm, '/api/v1/inventario/consumos', {unit_id: o.unitId, warehouse_id: ALMACEN_PRINCIPAL, lines: [{lot_id: lotId, quantity: '1'}]}));
});

test('A1 cancelar un trabajo con UP contra atribuirUnidad de esa UP: gana la cancelación, la atribución da 409 UNIDAD_CANCELADA, sin 40P01', async () => {
  const o = await ordenDosTrabajos();
  const {lotId, cat} = await recibir('SKU-ZIR-DISCO', '2');
  const prod = cat.almacenes.find(w => w.code === 'PRODUCCION').id;
  const ab = await http.post(S.almacen, '/api/v1/inventario/unidades-abiertas', {lot_id: lotId, from_warehouse_id: ALMACEN_PRINCIPAL, to_warehouse_id: prod, machine: 'Fresadora (prueba A1)'});
  assert.equal(ab.status, 201, JSON.stringify(ab.body));
  const alm = await sesion('almacen');
  await cancelacionContraComando(o, () => http.post(alm, `/api/v1/inventario/unidades-abiertas/${ab.body.open_unit_id}/atribucion`, {unit_id: o.unitId, pieces: '2'}));
});

test('A1 cambiarTrabajoEnProduccion contra consumirMaterial de la misma UP: ambos terminan (200), sin 40P01', async () => {
  const o = await ordenDosTrabajos();
  const {lotId} = await recibir('SKU-ZIR-DISCO', '5');
  const alm = await sesion('tecnico');
  const adm2 = await sesion('admin');
  const e = await dtoCaptura(o.orderId);
  const unit = await q1('SELECT revision::text FROM production_units WHERE laboratory_id=$1 AND id=$2', [lab, o.unitId]);
  const payload = {context_id: circuito.context, expected_order_revision: e.revision, expected_admin_revision: e.admin_revision,
    expected_work_revision: e.works[0].work_revision, expected_unit_revision: unit.revision, reason: 'Cambio A1 SINTÉTICO', instructions: 'Instrucción A1 SINTÉTICA'};
  const [rc, rk] = await cruce({workId: o.workId, enviar: () => adm(adm2, `/api/v1/captura/ordenes/${o.orderId}/trabajos/${o.workId}/cambio-productivo`, payload)},
    () => http.post(alm, '/api/v1/inventario/consumos', {unit_id: o.unitId, warehouse_id: ALMACEN_PRINCIPAL, lines: [{lot_id: lotId, quantity: '1'}], excess_reason_code: 'capa_adicional'}));
  assert.equal(rc.status, 200, JSON.stringify(rc.body));
  assert.equal(rk.status, 201, JSON.stringify(rk.body));
});
