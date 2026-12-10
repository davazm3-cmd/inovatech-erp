import {test, before, after, afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {owner, sesion, nuevaApp, cliente, capturarOrden, config} from './helpers.js';

// Ninguna orden llega a Entrega sin inspección de Calidad aprobada: ni por el tablero de Órdenes ni por Logística.
// Cinco capas: el avance (CALIDAD_PENDIENTE), la entrega del tablero (SIN_UNIDADES_LISTAS), el envío logístico
// (UNIDAD_NO_LISTA), el regreso (vuelve a pendiente) y la guarda de la base (CHECK de 022 para lista y de 200 para entregada).
// Cada caso captura su propia orden con datos SINTÉTICOS.
let app, http;
const S = {};
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['coordinador', 'tecnico', 'calidad', 'recepcion', 'logistica']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await owner.end();});
// LIS-30 sprint 4 (264): después de cada caso (avances, entregas, regresos, cancelaciones reales) el historial por días se
// compara con la lectura de una pieza (ERP_HISTORIAL_VERIFICAR: una diferencia hace fallar la lectura).
process.env.ERP_HISTORIAL_VERIFICAR = '1';
afterEach(async () => {
  const r = await http.get(S.coordinador, '/api/v1/produccion/historial?dias=30');
  assert.equal(r.status, 200, JSON.stringify(r.body));
});
after(() => {delete process.env.ERP_HISTORIAL_VERIFICAR;});

const detalle = async orderId => (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`)).body;

// Orden capturada, aprobada e incorporada; la UP avanza nodo a nodo hasta quedar detenida en Calidad, sin inspección.
async function ordenEnCalidad(etiqueta) {
  const {orderId} = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-003', variant: 'Rebase de prótesis · EJEMPLO', patient: `${etiqueta} · SINTÉTICO`});
  const d = await detalle(orderId);
  const q = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cotizacion`)).body;
  const ap = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/aprobacion`,
    {expected_revision: d.revision, priority: 'normal', committed_due_date: q.suggested_committed_due_date, incorporar: true});
  assert.equal(ap.status, 200, JSON.stringify(ap.body));
  let unit = (await detalle(orderId)).units[0];
  for (let i = 0; i < 20 && unit.station_kind !== 'calidad'; i++) {
    const r = await http.post(S.tecnico, `/api/v1/produccion/unidades/${unit.id}/avance`, {expected_revision: unit.revision});
    assert.equal(r.status, 200, JSON.stringify(r.body));
    unit = (await detalle(orderId)).units[0];
  }
  assert.equal(unit.station_kind, 'calidad', 'la UP llegó a Calidad');
  return {orderId, unit};
}

async function inspeccionar(unit, outcome) {
  const checklist = (await http.get(S.calidad, '/api/v1/calidad/checklists')).body.items[0];
  const results = checklist.items.map(i => ({item_id: i.id, ...(i.type === 'check' ? {checked: true} : {value: 'ok'})}));
  const cuerpo = {expected_revision: unit.revision, checklist_id: checklist.id, checklist_version: checklist.current_version, results, outcome};
  if (outcome === 'aprobada') cuerpo.materials_justification = 'Sin material pendiente (prueba)';
  else cuerpo.nc = {severity: 'mayor', category_code: 'ajuste', description: 'Ajuste insuficiente (prueba)'};
  return http.post(S.calidad, `/api/v1/calidad/unidades/${unit.id}/inspeccion`, cuerpo);
}

const filaUnidad = async id => (await owner.query('SELECT status,quality_status,delivered_at FROM production_units WHERE laboratory_id=$1 AND id=$2', [config.labId, id])).rows[0];
const entregasDe = async orderId => (await owner.query('SELECT count(*)::int AS n FROM order_deliveries WHERE laboratory_id=$1 AND order_id=$2', [config.labId, orderId])).rows[0].n;
const entregarPorTablero = orderId => http.post(S.logistica, `/api/v1/tablero/ordenes/${orderId}/entrega`, {received_by: 'Recepción de la clínica (prueba)'});

// Afirma que, sin aprobación, ni el tablero ni Logística dejan salir la UP y que la base no registra entrega alguna.
async function afirmarSinSalida(orderId, unit, calidadEsperada, envioAbierto = null) {
  const t = await entregarPorTablero(orderId);
  assert.equal(t.status, 409, JSON.stringify(t.body));
  assert.equal(t.body.code, 'SIN_UNIDADES_LISTAS');
  const ex = await http.post(S.logistica, `/api/v1/tablero/ordenes/${orderId}/entrega`, {unit_ids: [unit.id], received_by: 'Recepción de la clínica (prueba)'});
  assert.equal(ex.status, 409, 'entrega explícita de la UP: ' + JSON.stringify(ex.body));
  assert.equal(ex.body.code, 'SIN_UNIDADES_LISTAS');
  const l = await http.post(S.logistica, '/api/v1/logistica/envios', {unit_ids: [unit.id]});
  assert.equal(l.status, 409, JSON.stringify(l.body));
  assert.equal(l.body.code, 'UNIDAD_NO_LISTA');
  if (envioAbierto) {
    // Agregar la UP a un envío abierto (de otra orden del mismo cliente) tampoco procede.
    const a = await http.post(S.logistica, `/api/v1/logistica/envios/${envioAbierto.id}/unidades`, {expected_revision: envioAbierto.revision, agregar: [unit.id]});
    assert.equal(a.status, 409, JSON.stringify(a.body));
    assert.equal(a.body.code, 'UNIDAD_NO_LISTA');
  }
  assert.equal(await entregasDe(orderId), 0, 'order_deliveries sin fila para la orden');
  const f = await filaUnidad(unit.id);
  assert.notEqual(f.status, 'lista');
  assert.notEqual(f.status, 'entregada');
  assert.equal(f.delivered_at, null);
  assert.equal(f.quality_status, calidadEsperada);
  return f;
}

test('UP detenida en Calidad sin inspección: no sale por el tablero ni por Logística', async () => {
  const {orderId, unit} = await ordenEnCalidad('Sin inspección');
  assert.equal(unit.quality_status, 'pendiente');
  // Un envío abierto con una UP de otra orden (sí liberada) para probar también «agregar partida».
  const otra = await ordenEnCalidad('Envío de apoyo');
  const ins = await inspeccionar(otra.unit, 'aprobada');
  assert.equal(ins.status, 200, JSON.stringify(ins.body));
  assert.equal(ins.body.status, 'lista');
  const envio = await http.post(S.logistica, '/api/v1/logistica/envios', {unit_ids: [otra.unit.id]});
  assert.equal(envio.status, 201, JSON.stringify(envio.body));
  const rev = (await http.get(S.logistica, `/api/v1/logistica/envios/${envio.body.shipment_id}`)).body;
  const f = await afirmarSinSalida(orderId, unit, 'pendiente', {id: envio.body.shipment_id, revision: rev.revision ?? envio.body.revision});
  assert.equal(f.status, 'en_flujo');
});

test('inspección rechazada con NC: tampoco sale', async () => {
  const {orderId, unit} = await ordenEnCalidad('Rechazada');
  const ins = await inspeccionar(unit, 'rechazada');
  assert.equal(ins.status, 200, JSON.stringify(ins.body));
  await afirmarSinSalida(orderId, unit, 'rechazada');
  // B3 (David, 2026-12-05): el rechazo bloquea la unidad, así que su aviso es crítico aunque la NC sea «mayor».
  const aviso = (await owner.query("SELECT severity FROM notifications WHERE laboratory_id=$1 AND kind='calidad.rechazo' AND entity_id=$2", [config.labId, unit.id])).rows;
  assert.deepEqual(aviso.map(a => a.severity), ['critica']);
});

test('control positivo: aprobada → lista en Entrega → entrega por el tablero la cierra', async () => {
  const {orderId, unit} = await ordenEnCalidad('Aprobada');
  const ins = await inspeccionar(unit, 'aprobada');
  assert.equal(ins.status, 200, JSON.stringify(ins.body));
  assert.equal(ins.body.station, 'entrega');
  assert.equal(ins.body.status, 'lista');
  const lista = await filaUnidad(unit.id);
  assert.deepEqual({s: lista.status, q: lista.quality_status}, {s: 'lista', q: 'aprobada'});
  const r = await entregarPorTablero(orderId);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.order_delivered, true);
  const f = await filaUnidad(unit.id);
  assert.equal(f.status, 'entregada');
  assert.equal(f.quality_status, 'aprobada');
  assert.ok(f.delivered_at);
  assert.equal(await entregasDe(orderId), 1);
});

test('regreso de una UP lista: vuelve a pendiente y la entrega se rechaza otra vez', async () => {
  const {orderId, unit} = await ordenEnCalidad('Regreso');
  const ins = await inspeccionar(unit, 'aprobada');
  assert.equal(ins.status, 200, JSON.stringify(ins.body));
  assert.equal((await filaUnidad(unit.id)).status, 'lista');
  const u = (await detalle(orderId)).units[0];
  const nodos = (await http.get(S.coordinador, '/api/v1/produccion/estructura')).body.routes.find(x => x.code === u.route_code).nodes;
  const destino = nodos.find(n => n.ordinal < u.node_ordinal && n.station_kind !== 'calidad');
  assert.ok(destino, 'hay un nodo anterior al de Entrega');
  // Una UP (lista o en flujo, CX-04) solo la regresa quien supervisa producción (Coordinación); Técnico recibe 403.
  const sin = await http.post(S.tecnico, `/api/v1/produccion/unidades/${u.id}/regreso`, {expected_revision: u.revision, to_node: destino.ordinal, tipo: 'retorno-operativo', causa: 'Sin permiso (prueba)'});
  assert.equal(sin.status, 403, JSON.stringify(sin.body));
  const r = await http.post(S.coordinador, `/api/v1/produccion/unidades/${u.id}/regreso`, {expected_revision: u.revision, to_node: destino.ordinal, tipo: 'retorno-operativo', causa: 'Revisión de ajuste (prueba)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  await afirmarSinSalida(orderId, u, 'pendiente');
});

test('guarda de base: los CHECK impiden «lista» y «entregada» sin calidad aprobada', async () => {
  const {unit} = await ordenEnCalidad('Guarda de base');
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    let error = null;
    try {await c.query("UPDATE production_units SET status='lista',revision=revision+1 WHERE laboratory_id=$1 AND id=$2", [config.labId, unit.id]);} catch (e) {error = e;}
    assert.ok(error, 'la base rechaza lista sin aprobada');
    assert.equal(error.code, '23514', 'CHECK de 022_flujo: status<>lista o quality_status=aprobada');
    await c.query('ROLLBACK');
    // (Los UPDATE suben revision en 1: sin eso la guarda guard_production_unit, 194, rechaza antes que el CHECK.)
    // Tampoco «entregada» con calidad pendiente: CHECK de 200_up_entregada_calidad.sql (antes la base lo aceptaba).
    await c.query('BEGIN');
    error = null;
    try {
      await c.query("UPDATE production_units SET status='entregada',delivered_at=clock_timestamp(),revision=revision+1 WHERE laboratory_id=$1 AND id=$2", [config.labId, unit.id]);
    } catch (e) {error = e;}
    assert.ok(error, 'la base rechaza entregada sin aprobada');
    assert.equal(error.code, '23514');
    assert.equal(error.constraint, 'production_units_entregada_calidad');
    await c.query('ROLLBACK');
  } finally {
    await c.query('ROLLBACK').catch(() => {});
    c.release();
  }
  const f = await filaUnidad(unit.id);
  assert.equal(f.status, 'en_flujo', 'el ROLLBACK dejó la UP intacta');
});
