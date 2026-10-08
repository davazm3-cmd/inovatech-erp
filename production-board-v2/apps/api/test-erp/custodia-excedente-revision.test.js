import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {owner, sesion, nuevaApp, cliente, capturarOrden, config, ALMACEN_PRINCIPAL} from './helpers.js';
import {createDispatcher} from '../src/dispatcher.js';
import {auditarInventario} from '../src/dominio/consistencia-inventario.js';

// AUD-109 (David, 2026-10-08; AUD-14 a frente a D20) sobre PostgreSQL real con los comandos reales. La devolución por excedente:
//  · con consumo registrado en la línea (> 0) se acepta y cierra lo devuelto (como la 074), aunque haya requisito técnico;
//  · con consumo cero y requisito técnico registrado o material no medible va a revisión técnica antes de cerrar (D20): la
//    diferencia «no fue necesario» queda en revisión, con sus razones, requisitos y aviso a Calidad, y la revisión la confirma o no;
//  · con consumo cero sin eso se acepta (como la 074).
// Los requisitos y criterios son SINTÉTICOS y se restauran al terminar.
let app, http, runtime;
const S = {};
const lab = config.labId;
const PRINCIPAL = ALMACEN_PRINCIPAL;
const DISCO = 'SKU-ZIR-DISCO';
const sufijo = randomUUID().slice(0, 6).toUpperCase();
let seq = 0;
const previos = {};
const uno = async (sql, params = []) => (await owner.query(sql, params)).rows[0];
const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  runtime = new pg.Pool(config.db);
  for (const u of ['admin', 'recepcion', 'coordinador', 'tecnico', 'almacen', 'calidad']) S[u] = await sesion(u);
  for (const scope of ['calidad.requisitos_tecnicos', 'inventario.reutilizacion']) previos[scope] = (await http.get(S.admin, `/api/v1/configuracion/ajustes/${scope}`)).body.payload;
});
after(async () => {
  try {for (const [scope, payload] of Object.entries(previos)) if (payload) await ajuste(scope, payload);}
  finally {await app.close(); await runtime.end(); await owner.end();}
});

async function ajuste(scope, payload) {
  const cur = (await http.get(S.admin, `/api/v1/configuracion/ajustes/${scope}`)).body;
  ok(await http.post(S.admin, `/api/v1/configuracion/ajustes/${scope}`, {expected_revision: cur.revision ?? '0', payload: {...(cur.payload ?? {}), ...payload},
    reason: 'Prueba automatizada AUD-109 (SINTÉTICO)'}));
}
const REQUISITO = {codigo: 'disco-cert-aud109', categoria: null, articulo: DISCO, producto: null, tipo: 'condicion', minimo_por_unidad: null,
  descripcion: 'Disco con certificado del lote · SINTÉTICO', referencia: null};
const NO_MEDIBLE = {categoria: null, articulo: DISCO, criterio: 'Prueba AUD-109 · SINTÉTICO', requiere_evaluacion: false, metodo_medicion: 'no_soportado'};
async function condiciones({requisito = false, noMedible = false}) {
  await ajuste('calidad.requisitos_tecnicos', {requisitos: requisito ? [REQUISITO] : []});
  await ajuste('inventario.reutilizacion', {criterios: noMedible ? [NO_MEDIBLE] : []});
}

const hoyMas = async dias => (await uno("SELECT ((clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date+$1::int)::text AS d", [dias])).d;
async function recibirLote(quantity) {
  const sku = await uno('SELECT id FROM skus WHERE laboratory_id=$1 AND code=$2', [lab, DISCO]);
  const r = ok(await http.post(S.almacen, '/api/v1/inventario/recepciones', {contract_version: '1', warehouse_id: PRINCIPAL, reference: `A109 ${sufijo}-${++seq}`,
    lines: [{sku_id: sku.id, new_lot: {code: `A109-${sufijo}-${seq}`, expires_at: await hoyMas(400)}, quantity}]}), 201);
  return r.lines[0].lot_id;
}
// Como en custodia-excedente: la demanda se procesa con el consumidor sin el corte de D1 (reserva al procesar el evento).
const PREVIO_D1 = {...config, reservarAlCapturar: true};
async function procesar(orderId) {
  const ids = (await owner.query("SELECT id FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND published_at IS NULL AND type='orden_enviada'",
    [lab, orderId])).rows.map(r => r.id);
  if (!ids.length) return;
  const s = await createDispatcher(runtime, PREVIO_D1, {eventIds: ids, batch: ids.length + 1}).tick();
  assert.equal(s.published, ids.length, JSON.stringify(s));
}
async function ordenEnProduccion(cantidad) {
  const {orderId} = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-001', variant: 'Corona de zirconio · EJEMPLO', quantity: cantidad});
  const d = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`)).body;
  const q = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cotizacion`)).body;
  ok(await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: d.revision, priority: 'normal',
    committed_due_date: q.suggested_committed_due_date, incorporar: true}));
  await procesar(orderId);
  const u = await uno('SELECT id,work_id,code FROM production_units WHERE laboratory_id=$1 AND order_id=$2', [lab, orderId]);
  return {orderId, unitId: u.id, workId: u.work_id, unitCode: u.code};
}
async function surtir(o, lotId, quantity) {
  const res = await uno(`SELECT r.id,r.warehouse_id FROM stock_reservations r JOIN skus s ON (s.laboratory_id,s.id)=(r.laboratory_id,r.sku_id)
    WHERE r.laboratory_id=$1 AND r.work_id=$2 AND s.code=$3 AND r.status IN ('reservada','faltante') ORDER BY r.created_at DESC`, [lab, o.workId, DISCO]);
  const r = ok(await http.post(S.almacen, '/api/v1/inventario/surtidos', {contract_version: '1', order_id: o.orderId, warehouse_id: res.warehouse_id,
    lines: [{reservation_id: res.id, lot_id: lotId, quantity}]}), 201);
  return r.movements[0].movement_id;
}
const skuDisco = async () => (await uno('SELECT id FROM skus WHERE laboratory_id=$1 AND code=$2', [lab, DISCO])).id;
const linea = async o => uno('SELECT estimated::text AS e,consumed::text AS c,accepted::text AS a,pending::text AS p FROM inventory_material_line($1,$2,$3)',
  [lab, o.workId, await skuDisco()]);
const diferencias = async o => (await owner.query(`SELECT d.id,d.cause,d.status,d.quantity::text AS q,d.consumed::text AS consumido,d.review_reasons AS razones,
    d.requirements,d.requested_by,e.kind AS entrada,d.reason FROM inventory_demand_differences d
    LEFT JOIN inventory_custody_entries e ON (e.laboratory_id,e.id)=(d.laboratory_id,d.return_entry_id)
  WHERE d.laboratory_id=$1 AND d.work_id=$2 AND d.sku_id=$3 ORDER BY d.number`, [lab, o.workId, await skuDisco()])).rows;
const custodia = async entrega => uno('SELECT revision::text AS revision,assigned::text AS assigned FROM inventory_delivery_custody WHERE laboratory_id=$1 AND delivery_movement_id=$2',
  [lab, entrega]);
const devolverPorUp = (o, lote, quantity) => http.post(S.almacen, '/api/v1/inventario/devoluciones', {unit_id: o.unitId, lot_id: lote, warehouse_id: PRINCIPAL, quantity,
  motivo: 'excedente', note: 'Sobró material (prueba AUD-109 · SINTÉTICO)'});
const revisar = (id, body) => http.post(S.calidad, `/api/v1/inventario/diferencias/${id}/revision`, body, {key: randomUUID()});
async function sinFallasDeAuditoria() {
  const c = await owner.connect();
  try {assert.deepEqual((await auditarInventario(c, config)).checks.filter(k => k.level === 'error' && k.failures).map(k => `${k.code}: ${JSON.stringify(k.examples)}`), []);}
  finally {c.release();}
}

test('AUD-109: sin consumo y con requisito técnico, la devolución por excedente (por UP) deja la diferencia en revisión técnica; Calidad la confirma y cierra', async () => {
  await condiciones({requisito: true});
  const lote = await recibirLote('2');
  const o = await ordenEnProduccion('1');
  await surtir(o, lote, '1');
  const r = ok(await devolverPorUp(o, lote, '1'), 201);
  assert.equal(r.difference.status, 'en_revision', JSON.stringify(r));
  assert.equal(r.difference.quantity, '1.0000');
  assert.equal(r.additional_reservation, null);
  const [d] = await diferencias(o);
  assert.deepEqual([d.cause, d.status, d.q, d.consumido, d.razones, d.requirements.map(x => x.codigo), d.entrada],
    ['no_necesario', 'en_revision', '1.0000', '0.0000', ['consumo_cero', 'requisito_tecnico'], ['disco-cert-aud109'], null]);
  assert.match(d.reason, new RegExp(`Devolución ${r.returns[0].folio} por excedente sin consumo registrado: revisión técnica`));
  assert.deepEqual(await linea(o), {e: '1.0000', c: '0.0000', a: '0.0000', p: '1.0000'}, 'no cierra antes de la revisión');
  const aviso = await uno(`SELECT audience_permission,title FROM notifications WHERE laboratory_id=$1 AND kind='inventario.diferencia_revision' AND entity_id=$2
    ORDER BY created_at DESC LIMIT 1`, [lab, o.orderId]);
  assert.equal(aviso.audience_permission, 'calidad.revisar_diferencias');
  assert.match(aviso.title, new RegExp(r.difference.folio));
  const bitacora = await uno("SELECT data FROM audit_entries WHERE laboratory_id=$1 AND action='diferencia_en_revision' AND data->>'folio'=$2", [lab, r.difference.folio]);
  assert.deepEqual([bitacora.data.origen, bitacora.data.return], ['devolucion_excedente', r.returns[0].folio]);
  // La revisión técnica de D20: exige confirmar el requisito; al confirmarla, la línea cierra.
  assert.equal((await revisar(d.id, {result: 'confirmada', note: 'Sin requisitos (prueba · SINTÉTICO)'})).body.code, 'REQUISITOS_SIN_CONFIRMAR');
  const c = ok(await revisar(d.id, {result: 'confirmada', note: 'Certificado revisado (prueba · SINTÉTICO)', requirements_confirmed: ['disco-cert-aud109']}));
  assert.equal(c.status, 'aceptada');
  assert.deepEqual(await linea(o), {e: '1.0000', c: '0.0000', a: '1.0000', p: '0.0000'});
  await sinFallasDeAuditoria();
});

test('AUD-109: sin consumo y con material no medible, la devolución al resolver lo asignado va a revisión; no confirmada, la línea sigue pendiente', async () => {
  await condiciones({noMedible: true});
  const lote = await recibirLote('2');
  const o = await ordenEnProduccion('1');
  const entrega = await surtir(o, lote, '1');
  const k = await custodia(entrega);
  const r = ok(await http.post(S.almacen, `/api/v1/inventario/material-entregado/${entrega}/resolucion`, {expected_revision: k.revision, origen: 'asignado',
    motivo: 'excedente', lines: [{kind: 'devolucion', quantity: '1'}], note: 'No se necesitó (prueba AUD-109 · SINTÉTICO)'}));
  assert.equal(r.difference.status, 'en_revision', JSON.stringify(r));
  const [d] = await diferencias(o);
  assert.deepEqual([d.status, d.razones, d.requirements, d.requested_by], ['en_revision', ['consumo_cero', 'no_medible'], [], S.almacen.user]);
  const n = ok(await revisar(d.id, {result: 'no_confirmada', reason_code: 'informacion_insuficiente', note: 'Falta evidencia (prueba · SINTÉTICO)'}));
  assert.equal(n.status, 'no_confirmada');
  assert.deepEqual(await linea(o), {e: '1.0000', c: '0.0000', a: '0.0000', p: '1.0000'}, 'sin confirmar, no cierra');
  await sinFallasDeAuditoria();
});

test('AUD-109, negativo: con consumo registrado se acepta como hoy aunque haya requisito técnico y material no medible', async () => {
  await condiciones({requisito: true, noMedible: true});
  const lote = await recibirLote('4');
  const o = await ordenEnProduccion('3');
  await surtir(o, lote, '3');
  ok(await http.post(S.tecnico, '/api/v1/inventario/consumos', {unit_id: o.unitId, warehouse_id: null, lines: [{lot_id: lote, quantity: '1'}]}), 201);
  const r = ok(await devolverPorUp(o, lote, '1'), 201);
  assert.equal(r.difference.status, 'aceptada', JSON.stringify(r));
  assert.deepEqual((await diferencias(o)).map(d => [d.cause, d.status, d.q, d.consumido, d.razones, d.entrada]),
    [['no_necesario', 'aceptada', '1.0000', '1.0000', [], 'devuelto_up']]);
  assert.deepEqual(await linea(o), {e: '3.0000', c: '1.0000', a: '1.0000', p: '1.0000'});
  await sinFallasDeAuditoria();
});

test('AUD-109, negativo: con consumo cero sin requisito técnico ni material no medible se acepta como hoy (un requisito de otro artículo no cuenta)', async () => {
  await condiciones({});
  await ajuste('calidad.requisitos_tecnicos', {requisitos: [{...REQUISITO, codigo: 'otro-aud109', articulo: 'SKU-COCR'}]});
  await ajuste('inventario.reutilizacion', {criterios: [{...NO_MEDIBLE, articulo: 'SKU-COCR'}]});
  const lote = await recibirLote('2');
  const o = await ordenEnProduccion('1');
  await surtir(o, lote, '1');
  const r = ok(await devolverPorUp(o, lote, '1'), 201);
  assert.equal(r.difference.status, 'aceptada', JSON.stringify(r));
  assert.deepEqual((await diferencias(o)).map(d => [d.status, d.consumido, d.razones, d.entrada]), [['aceptada', '0.0000', [], 'devuelto_up']]);
  assert.deepEqual(await linea(o), {e: '1.0000', c: '0.0000', a: '1.0000', p: '0.0000'});
  await sinFallasDeAuditoria();
});

test('AUD-109, límite: sin consumo, con requisito, devolver menos que el pendiente no registra diferencia ni cierra (la base solo liga aceptadas sin revisión)', async () => {
  await condiciones({requisito: true});
  const lote = await recibirLote('3');
  const o = await ordenEnProduccion('2');
  await surtir(o, lote, '2');
  const r = ok(await devolverPorUp(o, lote, '1'), 201);
  assert.equal(r.difference, null, JSON.stringify(r));
  assert.deepEqual(await diferencias(o), []);
  assert.deepEqual(await linea(o), {e: '2.0000', c: '0.0000', a: '0.0000', p: '2.0000'}, 'la línea sigue pendiente: se cierra solo por D20, con revisión');
  await condiciones({});
  await sinFallasDeAuditoria();
});
