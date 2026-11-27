import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {owner, sesion, nuevaApp, cliente, capturarOrden, aprobarOrden, procesarEventos, config, esperarBloqueadas, afirmarEsperaEn, ALMACEN_PRINCIPAL} from './helpers.js';
import {reintentosTransitorios} from '../src/commands.js';

// A1 (auditoría a6d120d): siete comandos que decidían con un estado leído sin bloqueo. Cada prueba es una carrera real: el dueño
// de la base hace (sin COMMIT) el cambio concurrente, el comando llega con su propia sesión (TRX-04), se afirma que espera en el
// candado de negocio nuevo y, al confirmar el dueño, el comando ve el cambio y responde lo que debe. Al final, ningún 40P01
// que el reintento de runCommand ocultaría. Más una prueba del índice de la migración 230.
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
  runtime = new pg.Pool({...config.db, max: 4});
  for (const u of ['recepcion', 'coordinador', 'tecnico', 'almacen', 'logistica', 'admin']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await runtime.end(); await owner.end();});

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
});

test('A1 atribuirUnidad: una entrega simultánea de la UP se ve (409 UP_ENTREGADA)', async () => {
  const o = await ordenConUP();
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

test('A1 índice 230: una segunda retención manual activa igual falla con 23505; la de un recall convive con la manual', async () => {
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
