import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, capturarOrden, config, ALMACEN_PRINCIPAL} from './helpers.js';
import {createDispatcher} from '../src/dispatcher.js';
import {auditarInventario} from '../src/dominio/consistencia-inventario.js';
import {poolRuntime} from '../src/conexiones.js';

// AUD-109 (David, 2026-10-08; AUD-14 a frente a D20) sobre PostgreSQL real con los comandos reales. La devolución por excedente:
//  · con consumo registrado en la línea (> 0) se acepta y cierra lo devuelto (como la 074), aunque haya requisito técnico;
//  · con consumo cero y requisito técnico registrado o material no medible va a revisión técnica antes de cerrar (D20): la
//    diferencia «no fue necesario» queda en revisión, con sus razones, requisitos y aviso a Calidad, y la revisión la confirma o no;
//  · con consumo cero sin eso se acepta (como la 074).
// AUD-118: la devolución parcial (menos que el pendiente) con requisito o no medible registra la diferencia por lo devuelto, ligada
// a la devolución y en revisión (077). AUD-119: Calidad confirma debajo de un requisito «mínimo» solo con motivo, que queda como marca.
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
  runtime = poolRuntime(config);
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

// ── AUD-118 ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
// La devolución parcial por excedente sin consumo con requisito técnico o material no medible registra la diferencia por lo
// devuelto, ligada a la devolución, en revisión técnica (D20); lo que sigue pendiente queda como hoy (migración 077).
const reservaAbierta = async o => uno(`SELECT r.status,(r.quantity-r.fulfilled)::numeric(14,4)::text AS pendiente FROM stock_reservations r
  JOIN skus s ON (s.laboratory_id,s.id)=(r.laboratory_id,r.sku_id) WHERE r.laboratory_id=$1 AND r.work_id=$2 AND s.code=$3 AND r.status IN ('reservada','faltante')`,
[lab, o.workId, DISCO]);
const resolverDevolucion = async (entrega, quantity) => http.post(S.almacen, `/api/v1/inventario/material-entregado/${entrega}/resolucion`,
  {expected_revision: (await custodia(entrega)).revision, origen: 'asignado', motivo: 'excedente', lines: [{kind: 'devolucion', quantity}],
    note: 'Sobró parte (prueba AUD-118 · SINTÉTICO)'});

test('AUD-118: sin consumo y con requisito técnico, la devolución parcial (por UP) registra la diferencia por lo devuelto, ligada y en revisión; confirmada, cierra solo eso', async () => {
  await condiciones({requisito: true});
  const lote = await recibirLote('3');
  const o = await ordenEnProduccion('2');
  const entrega = await surtir(o, lote, '2');
  const r = ok(await devolverPorUp(o, lote, '1'), 201);
  assert.deepEqual([r.difference.status, r.difference.quantity], ['en_revision', '1.0000'], JSON.stringify(r));
  const [d] = await diferencias(o);
  assert.deepEqual([d.cause, d.status, d.q, d.consumido, d.razones, d.requirements.map(x => x.codigo), d.entrada],
    ['no_necesario', 'en_revision', '1.0000', '0.0000', ['consumo_cero', 'requisito_tecnico'], ['disco-cert-aud109'], 'devuelto_up']);
  assert.match(d.reason, new RegExp(`Devolución parcial ${r.returns[0].folio} por excedente sin consumo registrado`));
  assert.deepEqual(await linea(o), {e: '2.0000', c: '0.0000', a: '0.0000', p: '2.0000'}, 'no cierra antes de la revisión');
  const bitacora = await uno("SELECT data FROM audit_entries WHERE laboratory_id=$1 AND action='diferencia_en_revision' AND data->>'folio'=$2", [lab, r.difference.folio]);
  assert.deepEqual([bitacora.data.origen, bitacora.data.return, bitacora.data.partial], ['devolucion_excedente', r.returns[0].folio, true]);
  const aviso = await uno(`SELECT audience_permission,body FROM notifications WHERE laboratory_id=$1 AND kind='inventario.diferencia_revision' AND entity_id=$2
    ORDER BY created_at DESC LIMIT 1`, [lab, o.orderId]);
  assert.equal(aviso.audience_permission, 'calidad.revisar_diferencias');
  assert.match(aviso.body, /devolución parcial/);
  // La revisión la confirma aunque el trabajo conserve material asignado en su custodia (es el resto de la línea, que sigue
  // pendiente): cierra solo lo devuelto.
  assert.equal((await custodia(entrega)).assigned, '1.0000');
  const c = ok(await revisar(d.id, {result: 'confirmada', note: 'Certificado revisado (prueba · SINTÉTICO)', requirements_confirmed: ['disco-cert-aud109']}));
  assert.deepEqual([c.status, c.reservation_released], ['aceptada', null]);
  assert.deepEqual(await linea(o), {e: '2.0000', c: '0.0000', a: '1.0000', p: '1.0000'});
  await sinFallasDeAuditoria();
});

test('AUD-118: lo que sigue pendiente queda como hoy: con entrega parcial, la reserva de lo que falta entregar no se toca al registrar ni al confirmar', async () => {
  await condiciones({requisito: true});
  const lote = await recibirLote('4');
  const o = await ordenEnProduccion('3');
  await surtir(o, lote, '2');
  const reserva = await reservaAbierta(o);
  assert.ok(reserva, 'falta entregar parte de la línea');
  const r = ok(await devolverPorUp(o, lote, '1'), 201);
  assert.equal(r.difference.status, 'en_revision', JSON.stringify(r));
  assert.deepEqual(await reservaAbierta(o), reserva);
  const [d] = await diferencias(o);
  ok(await revisar(d.id, {result: 'confirmada', note: 'Certificado revisado (prueba · SINTÉTICO)', requirements_confirmed: ['disco-cert-aud109']}));
  assert.deepEqual(await linea(o), {e: '3.0000', c: '0.0000', a: '1.0000', p: '2.0000'});
  assert.deepEqual(await reservaAbierta(o), reserva);
  await sinFallasDeAuditoria();
});

test('AUD-118: con material no medible, dos devoluciones parciales al resolver lo asignado quedan cada una en revisión por lo suyo; no confirmada, la línea sigue pendiente', async () => {
  await condiciones({noMedible: true});
  const lote = await recibirLote('4');
  const o = await ordenEnProduccion('3');
  const entrega = await surtir(o, lote, '3');
  const r1 = ok(await resolverDevolucion(entrega, '1'));
  assert.equal(r1.difference.status, 'en_revision', JSON.stringify(r1));
  const r2 = ok(await resolverDevolucion(entrega, '1'));
  assert.deepEqual([r2.difference.status, r2.difference.quantity], ['en_revision', '1.0000'], 'la segunda no se pierde aunque la primera espere revisión');
  const ds = await diferencias(o);
  assert.deepEqual(ds.map(d => [d.status, d.q, d.razones, d.entrada]),
    [['en_revision', '1.0000', ['consumo_cero', 'no_medible'], 'devolucion_registrada'], ['en_revision', '1.0000', ['consumo_cero', 'no_medible'], 'devolucion_registrada']]);
  ok(await revisar(ds[0].id, {result: 'no_confirmada', reason_code: 'informacion_insuficiente', note: 'Falta evidencia (prueba · SINTÉTICO)'}));
  assert.deepEqual(await linea(o), {e: '3.0000', c: '0.0000', a: '0.0000', p: '3.0000'}, 'sin confirmar, no cierra');
  ok(await revisar(ds[1].id, {result: 'confirmada', note: 'Material no medible revisado (prueba · SINTÉTICO)'}));
  assert.deepEqual(await linea(o), {e: '3.0000', c: '0.0000', a: '1.0000', p: '2.0000'});
  await sinFallasDeAuditoria();
});

test('AUD-118, negativos: sin requisito ni material no medible la devolución parcial se acepta como hoy; la base no liga una diferencia en revisión sin esas razones', async () => {
  await condiciones({});
  const lote = await recibirLote('3');
  const o = await ordenEnProduccion('2');
  await surtir(o, lote, '2');
  const r = ok(await devolverPorUp(o, lote, '1'), 201);
  assert.deepEqual([r.difference.status, r.difference.quantity], ['aceptada', '1.0000'], JSON.stringify(r));
  assert.deepEqual((await diferencias(o)).map(d => [d.status, d.razones, d.entrada]), [['aceptada', [], 'devuelto_up']]);
  assert.deepEqual(await linea(o), {e: '2.0000', c: '0.0000', a: '1.0000', p: '1.0000'});
  // La restricción de la 077: una diferencia ligada a una devolución en revisión lleva «consumo cero» y requisito técnico o
  // material no medible; con solo «consumo cero» se rechaza.
  const [d] = await diferencias(o);
  await assert.rejects(owner.query(`INSERT INTO inventory_demand_differences(laboratory_id,id,order_id,work_id,sku_id,unit,cause,quantity,estimated,consumed,
      pending_before,reason,requested_by,request_operation_id,review_reasons,requirements,status,return_entry_id)
    SELECT laboratory_id,gen_random_uuid(),order_id,work_id,sku_id,unit,cause,quantity,estimated,consumed,pending_before,reason,requested_by,request_operation_id,
      '{consumo_cero}','[]','en_revision',return_entry_id FROM inventory_demand_differences WHERE laboratory_id=$1 AND id=$2`, [lab, d.id]),
  e => e.constraint === 'inventory_demand_differences_excedente');
  await sinFallasDeAuditoria();
});

test('AUD-109, límite: sin consumo, con requisito, devolver todo el pendiente sigue sin ligarse a la devolución (solicitud de D20, como hoy)', async () => {
  await condiciones({requisito: true});
  const lote = await recibirLote('3');
  const o = await ordenEnProduccion('2');
  await surtir(o, lote, '2');
  const r = ok(await devolverPorUp(o, lote, '2'), 201);
  assert.deepEqual([r.difference.status, r.difference.quantity], ['en_revision', '2.0000'], JSON.stringify(r));
  assert.deepEqual((await diferencias(o)).map(d => [d.status, d.q, d.entrada]), [['en_revision', '2.0000', null]]);
  assert.deepEqual(await linea(o), {e: '2.0000', c: '0.0000', a: '0.0000', p: '2.0000'});
  await condiciones({});
  await sinFallasDeAuditoria();
});

// ── AUD-119 ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Requisito técnico «mínimo» con consumo cero: Calidad confirma con motivo obligatorio aunque quede debajo del mínimo; la
// diferencia y la bitácora guardan la marca «debajo del requisito técnico». Sin motivo, el rechazo de hoy.
const MINIMO = {codigo: 'disco-min-aud119', categoria: null, articulo: DISCO, producto: null, tipo: 'minimo', minimo_por_unidad: '1',
  descripcion: 'Al menos un disco por unidad · SINTÉTICO', referencia: null};

test('AUD-119: debajo del requisito técnico mínimo, Calidad confirma con motivo; la diferencia y la bitácora llevan la marca', async () => {
  await condiciones({});
  const lote = await recibirLote('2');
  const o = await ordenEnProduccion('1');
  // Un mínimo se define para un producto: el del trabajo de la prueba.
  const producto = (await uno(`SELECT v.catalog_item_id AS id FROM works w JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
    WHERE w.laboratory_id=$1 AND w.id=$2`, [lab, o.workId])).id;
  await ajuste('calidad.requisitos_tecnicos', {requisitos: [{...MINIMO, producto}]});
  await surtir(o, lote, '1');
  const r = ok(await devolverPorUp(o, lote, '1'), 201);
  assert.equal(r.difference.status, 'en_revision', JSON.stringify(r));
  const [d] = await diferencias(o);
  const base = {result: 'confirmada', note: 'Revisado con el técnico (prueba · SINTÉTICO)', requirements_confirmed: ['disco-min-aud119']};
  // Sin motivo (o en blanco): el rechazo de hoy, que ahora dice qué falta; nada cambia.
  for (const extra of [{}, {below_requirement_reason: '   '}]) {
    const x = await revisar(d.id, {...base, ...extra});
    assert.deepEqual([x.status, x.body.code], [409, 'REQUISITO_TECNICO'], JSON.stringify(x.body));
    assert.match(x.body.message, /disco-min-aud119: exige al menos 1\.0000 .*; consumido 0\.0000\. Para confirmarla debajo del requisito técnico, escribe el motivo/);
  }
  assert.equal((await diferencias(o))[0].status, 'en_revision');
  // No confirmar no lleva ese motivo.
  const mal = await revisar(d.id, {result: 'no_confirmada', reason_code: 'otro', note: 'x (prueba)', below_requirement_reason: 'no aplica'});
  assert.equal(mal.status, 400, JSON.stringify(mal.body));
  // Con motivo: confirmada, con la marca en la diferencia, en la bitácora y en el detalle de la línea.
  const motivo = 'El disco no se usó: la unidad se fresó de un bloque ya asignado (prueba · SINTÉTICO)';
  const c = ok(await revisar(d.id, {...base, below_requirement_reason: motivo}));
  assert.deepEqual([c.status, c.below_requirement], ['aceptada', ['disco-min-aud119']]);
  assert.equal((await uno('SELECT below_requirement_reason AS m FROM inventory_demand_differences WHERE laboratory_id=$1 AND id=$2', [lab, d.id])).m, motivo);
  const bit = await uno("SELECT data FROM audit_entries WHERE laboratory_id=$1 AND action='diferencia_confirmada' AND entity_id=$2", [lab, d.id]);
  assert.deepEqual([bit.data.below_requirement, bit.data.below_requirement_codes, bit.data.below_requirement_reason], [true, ['disco-min-aud119'], motivo]);
  assert.deepEqual(await linea(o), {e: '1.0000', c: '0.0000', a: '1.0000', p: '0.0000'});
  const det = ok(await http.get(S.calidad, `/api/v1/inventario/diferencias/linea?work_id=${o.workId}&sku_id=${await skuDisco()}`));
  assert.equal(det.differences.find(x => x.id === d.id).review.below_requirement_reason, motivo);
  await ajuste('calidad.requisitos_tecnicos', {requisitos: []});
  await sinFallasDeAuditoria();
});

test('AUD-119, negativos: el motivo no se acepta si el consumo no queda debajo de un mínimo; confirmar sin él deja la diferencia sin marca', async () => {
  await condiciones({requisito: true});
  const lote = await recibirLote('2');
  const o = await ordenEnProduccion('1');
  await surtir(o, lote, '1');
  ok(await devolverPorUp(o, lote, '1'), 201);
  const [d] = await diferencias(o);
  const base = {result: 'confirmada', note: 'Certificado revisado (prueba · SINTÉTICO)', requirements_confirmed: ['disco-cert-aud109']};
  // La base no admite la marca en una revisión que no confirma (restricción de la 077), aunque la guarda deje revisarla.
  await assert.rejects(owner.query(`UPDATE inventory_demand_differences SET status='no_confirmada',review_result='no_confirmada',review_reason='otro',
      reviewed_by=requested_by,review_operation_id=request_operation_id,reviewed_at=clock_timestamp(),review_note='x (prueba)',below_requirement_reason='x'
    WHERE laboratory_id=$1 AND id=$2`, [lab, d.id]), e => e.constraint === 'inventory_demand_differences_debajo_requisito');
  const x = await revisar(d.id, {...base, below_requirement_reason: 'Sin mínimo (prueba)'});
  assert.deepEqual([x.status, x.body.code], [422, 'DATOS_INVALIDOS'], JSON.stringify(x.body));
  const c = ok(await revisar(d.id, base));
  assert.deepEqual([c.status, c.below_requirement], ['aceptada', []]);
  assert.equal((await uno('SELECT below_requirement_reason AS m FROM inventory_demand_differences WHERE laboratory_id=$1 AND id=$2', [lab, d.id])).m, null);
  const bit = await uno("SELECT data FROM audit_entries WHERE laboratory_id=$1 AND action='diferencia_confirmada' AND entity_id=$2", [lab, d.id]);
  assert.equal(bit.data.below_requirement, undefined);
  // La base tampoco admite la marca en una diferencia confirmada cuyos requisitos no la amparan (ni fuera de la revisión).
  await assert.rejects(owner.query(`UPDATE inventory_demand_differences SET below_requirement_reason='x' WHERE laboratory_id=$1 AND id=$2`, [lab, d.id]));
  await condiciones({});
  await sinFallasDeAuditoria();
});
