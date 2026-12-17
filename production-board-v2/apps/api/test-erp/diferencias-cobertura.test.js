import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, capturarOrden, config, ALMACEN_PRINCIPAL} from './helpers.js';
import {createDispatcher} from '../src/dispatcher.js';
import {auditarInventario} from '../src/dominio/consistencia-inventario.js';
import {poolRuntime} from '../src/conexiones.js';

// D25 (David, 2026-10-30, opción B; migración 272): una diferencia aceptada que un consumo posterior contradice (cobertura
// duplicada) queda «por revisar»; quien tiene produccion.aceptar_diferencias la ratifica o la revoca con motivo, en un registro
// nuevo. Revocar la saca de lo aceptado y reserva lo que la línea vuelva a necesitar. Utilidades de diferencias-consumo.test.js.
let app, http, runtime;
const S = {};
const lab = config.labId;
const PRINCIPAL = ALMACEN_PRINCIPAL;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
let seq = 0;
const codigo = p => `${p}-${sufijo}-${++seq}`;

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  runtime = poolRuntime(config);
  for (const u of ['recepcion', 'coordinador', 'tecnico', 'calidad', 'almacen', 'admin']) S[u] = await sesion(u);
  // Responsable técnico designado: un rol con solo la revisión técnica (y lectura), asignado por roles.
  for (const [k, permisos] of [['revisor', ['inventario.leer', 'calidad.revisar_diferencias']], ['lider', ['inventario.leer', 'produccion.operar', 'produccion.aceptar_diferencias']]]) {
    const uid = randomUUID(), rid = randomUUID();
    await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)', [lab, uid, `${k} D20 ${sufijo} · SINTÉTICO`]);
    await owner.query('INSERT INTO roles(laboratory_id,id,label) VALUES($1,$2,$3)', [lab, rid, `D20 ${k} ${sufijo}`]);
    for (const p of permisos) {
      await owner.query("INSERT INTO role_permissions(id,laboratory_id,role_id,permission,scope,dentist_id) VALUES($1,$2,$3,$4,'laboratorio',NULL)", [randomUUID(), lab, rid, p]);
    }
    await owner.query('INSERT INTO user_roles(laboratory_id,user_id,role_id) VALUES($1,$2,$3)', [lab, uid, rid]);
    S[k] = await sesion(uid);
  }
});
after(async () => {await app.close(); await runtime.end(); await owner.end();});

// ── Utilidades ─────────────────────────────────────────────────────────────────────────────────────────────────────
const sku = async code => (await owner.query('SELECT id FROM skus WHERE laboratory_id=$1 AND code=$2', [lab, code])).rows[0].id;
const fecha = async d => (await owner.query("SELECT ((clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date+$1::int)::text AS d", [d])).rows[0].d;
async function recibir(code, quantity) {
  const r = await http.post(S.almacen, '/api/v1/inventario/recepciones', {contract_version: '1', warehouse_id: PRINCIPAL, reference: `D20 ${sufijo}`,
    lines: [{sku_id: await sku(code), new_lot: {code: codigo('LD'), expires_at: await fecha(300)}, quantity}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.lines[0].lot_id;
}
// D1 (David, 2026-10-04): la reserva nace al aprobar. `previoAD1` recrea el estado anterior (reserva al capturar) con el consumidor
// sin el corte de D1, para las pruebas de D20 escritas sobre él; la reserva al aprobar se prueba en reservas-aprobacion.test.js.
const PREVIO_D1 = {...config, reservarAlCapturar: true};
async function procesar(orderId, {previoAD1 = false} = {}) {
  const ids = (await owner.query("SELECT id FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND published_at IS NULL AND type='orden_enviada'", [lab, orderId])).rows.map(r => r.id);
  if (!ids.length) return;
  const s = await createDispatcher(runtime, previoAD1 ? PREVIO_D1 : config, {eventIds: ids, batch: ids.length + 1, onError: e => {throw e;}}).tick();
  assert.equal(s.published, ids.length, JSON.stringify(s));
}
// Orden aprobada e incorporada con su UP y su demanda procesada.
async function enProduccion(variant, quantity = '1') {
  const {orderId} = await capturarOrden(http, S.recepcion, {variant, quantity, patient: `Paciente D20 ${sufijo} · SINTÉTICO`});
  const d = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`)).body;
  const q = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cotizacion`)).body;
  const r = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: d.revision, priority: 'normal',
    committed_due_date: q.suggested_committed_due_date, incorporar: true});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  await procesar(orderId);
  const up = (await owner.query('SELECT id,work_id,code FROM production_units WHERE laboratory_id=$1 AND order_id=$2', [lab, orderId])).rows[0];
  return {orderId, unitId: up.id, workId: up.work_id, unitCode: up.code};
}
async function surtir(o, code, lotId, quantity) {
  const res = (await owner.query("SELECT id,warehouse_id FROM stock_reservations WHERE laboratory_id=$1 AND work_id=$2 AND sku_id=$3 AND status IN ('reservada','faltante')",
    [lab, o.workId, await sku(code)])).rows[0];
  const r = await http.post(S.almacen, '/api/v1/inventario/surtidos', {contract_version: '1', order_id: o.orderId, warehouse_id: res.warehouse_id,
    lines: [{reservation_id: res.id, lot_id: lotId, quantity}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
}
const consumir = (who, o, lotId, quantity, extra = {}, {warehouse = null, key} = {}) => http.post(who, '/api/v1/inventario/consumos',
  {unit_id: o.unitId, warehouse_id: warehouse, lines: [{lot_id: lotId, quantity}], ...extra}, {key: key ?? randomUUID()});
const linea = async (o, code) => {
  const r = await http.get(S.coordinador, `/api/v1/inventario/diferencias/linea?work_id=${o.workId}&sku_id=${await sku(code)}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
};
const revisionDe = async workId => (await owner.query('SELECT work_revision::text AS r FROM works WHERE laboratory_id=$1 AND id=$2', [lab, workId])).rows[0].r;
// Acepta con la versión vigente del trabajo, salvo que la prueba indique la que vio quien acepta.
const aceptar = async (who, o, code, body, opts = {}) => http.post(who, '/api/v1/inventario/diferencias',
  {work_id: o.workId, sku_id: await sku(code), expected_work_revision: await revisionDe(o.workId), ...body}, {key: opts.key ?? randomUUID()});
async function auditoria() {
  const c = await owner.connect();
  try {
    const r = await auditarInventario(c, config);
    return r.checks.filter(x => x.level === 'error' && x.failures).map(x => `${x.code}: ${JSON.stringify(x.examples)}`);
  } finally {c.release();}
}
async function avisos() {
  const c = await owner.connect();
  try {
    const r = await auditarInventario(c, config);
    return r.checks.filter(x => x.level === 'aviso' && x.failures).map(x => `${x.code}: ${JSON.stringify(x.examples)}`);
  } finally {c.release();}
}
const PORC = 'SKU-PORC-OPACA';

const PUENTE = 'Puente metal-cerámica · EJEMPLO';
const reservasDe = async (o, code) => (await owner.query(`SELECT status,quantity::text AS quantity,fulfilled::text AS fulfilled FROM stock_reservations
  WHERE laboratory_id=$1 AND work_id=$2 AND sku_id=$3 ORDER BY created_at,id`, [lab, o.workId, await sku(code)])).rows;
const cobertura = (who, id, body, opts = {}) => http.post(who, `/api/v1/inventario/diferencias/${id}/cobertura`, body, {key: opts.key ?? randomUUID()});
const avisosDe = async (kind, userId, desde) => (await owner.query(`SELECT title,body FROM notifications WHERE laboratory_id=$1 AND kind=$2 AND audience_user_id=$3
  AND created_at>=$4 ORDER BY created_at`, [lab, kind, userId, desde])).rows;
// Estimado 10, consumido 8, aceptado 2 (menor consumo, por Coordinación) y después 1 más con constancia: cobertura duplicada 1.
async function contradicha() {
  const o = await enProduccion(PUENTE);
  const lot = await recibir(PORC, '30');
  await surtir(o, PORC, lot, '8');
  assert.equal((await consumir(S.tecnico, o, lot, '8')).status, 201);
  const a = await aceptar(S.coordinador, o, PORC, {cause: 'menor_consumo', reason: 'Capas más delgadas que lo estimado (prueba D25)', expected_pending: '2'});
  assert.deepEqual([a.status, a.body.status], [201, 'aceptada'], JSON.stringify(a.body));
  const desde = (await owner.query('SELECT clock_timestamp() AS t')).rows[0].t;
  const r = await consumir(S.tecnico, o, lot, '1', {acknowledge_accepted_difference: true}, {warehouse: PRINCIPAL});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return {o, lot, dif: a.body, desde};
}

// ── Casos ──────────────────────────────────────────────────────────────────────────────────────────────────────────
test('D25 · la contradicción deja la línea por revisar y avisa a quien aceptó; ratificar conserva lo vigente y una contradicción nueva se revisa otra vez', async () => {
  const {o, lot, dif, desde} = await contradicha();
  let l = await linea(o, PORC);
  assert.deepEqual([l.line.accepted, l.line.accepted_effective, l.line.duplicated, l.line.pending, l.line.status, l.line.coverage_review],
    ['2.0000', '1.0000', '1.0000', '0.0000', 'cobertura_duplicada', 'por_revisar']);
  const aviso = await avisosDe('inventario.diferencia_contradicha', S.coordinador.user, desde);
  assert.equal(aviso.length, 1, 'quien aceptó recibe un aviso');
  assert.ok(aviso[0].title.includes(dif.folio) && aviso[0].body.includes(PORC));
  // La lista la filtra por revisar y la auditoría la avisa.
  let lista = (await http.get(S.coordinador, `/api/v1/inventario/diferencias?estado=cobertura_por_revisar&q=${encodeURIComponent(l.line.folio)}`)).body;
  assert.ok(lista.items.some(x => x.work_id === o.workId && x.coverage_review === 'por_revisar'));
  assert.ok((await avisos()).some(x => x.startsWith('COBERTURA_DUPLICADA:') && x.includes(l.line.folio)));
  // La cobertura que vio quien revisa debe ser la vigente.
  let r = await cobertura(S.lider, dif.difference_id, {result: 'ratificada', reason: 'El retoque usó lo que se había declarado (prueba)', expected_duplicated: '2'});
  assert.deepEqual([r.status, r.body.code], [409, 'COBERTURA_CAMBIO'], JSON.stringify(r.body));
  r = await cobertura(S.lider, dif.difference_id, {result: 'ratificada', reason: 'El retoque usó lo que se había declarado (prueba)', expected_duplicated: '1'});
  assert.deepEqual([r.status, r.body.result, r.body.duplicated], [201, 'ratificada', '1.0000'], JSON.stringify(r.body));
  l = await linea(o, PORC);
  assert.deepEqual([l.line.accepted, l.line.accepted_effective, l.line.pending, l.line.coverage_review], ['2.0000', '1.0000', '0.0000', 'ratificada']);
  assert.deepEqual(l.differences[0].coverage_reviews.map(v => [v.outcome, v.duplicated]), [['ratificada', '1.0000']]);
  assert.equal(l.differences[0].revoked, false);
  assert.ok(!(await avisos()).some(x => x.startsWith('COBERTURA_DUPLICADA:') && x.includes(l.line.folio)), 'ratificada: ya no se avisa');
  assert.equal((await avisosDe('inventario.diferencia_contradicha', S.coordinador.user, desde)).length, 2, 'quien aceptó sabe que se ratificó');
  r = await cobertura(S.lider, dif.difference_id, {result: 'ratificada', reason: 'Otra vez (prueba)', expected_duplicated: '1'});
  assert.deepEqual([r.status, r.body.code], [409, 'YA_RATIFICADA']);
  // Otro consumo la vuelve a contradecir: por revisar de nuevo.
  assert.equal((await consumir(S.tecnico, o, lot, '0.5', {acknowledge_accepted_difference: true}, {warehouse: PRINCIPAL})).status, 201);
  l = await linea(o, PORC);
  assert.deepEqual([l.line.duplicated, l.line.coverage_review], ['1.5000', 'por_revisar']);
  r = await cobertura(S.lider, dif.difference_id, {result: 'ratificada', reason: 'Segundo retoque (prueba)', expected_duplicated: '1.5'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.deepEqual((await linea(o, PORC)).differences[0].coverage_reviews.map(v => v.duplicated), ['1.0000', '1.5000']);
  assert.deepEqual(await auditoria(), []);
});

test('D25 · revocar saca la diferencia de lo aceptado, reabre el pendiente y lo reserva; la diferencia queda como historia y no se revoca dos veces', async () => {
  const {o, dif} = await contradicha();
  const antes = await reservasDe(o, PORC);
  const r = await cobertura(S.coordinador, dif.difference_id, {result: 'revocada', reason: 'La diferencia se declaró antes de terminar (prueba)', expected_duplicated: '1'});
  assert.deepEqual([r.status, r.body.result], [201, 'revocada'], JSON.stringify(r.body));
  assert.deepEqual([r.body.additional_reservation?.sku_code, r.body.additional_reservation?.quantity], [PORC, '1.0000'], 'falta 1 de 10: se reserva');
  const l = await linea(o, PORC);
  assert.deepEqual([l.line.estimated, l.line.real, l.line.accepted, l.line.accepted_effective, l.line.duplicated, l.line.pending, l.line.coverage_review],
    ['10.0000', '9.0000', '0.0000', '0.0000', '0.0000', '1.0000', null]);
  assert.deepEqual([l.differences[0].status, l.differences[0].quantity, l.differences[0].revoked], ['aceptada', '2.0000', true], 'la diferencia no se edita');
  // La reserva de lo que falta nace al procesar su evento orden_enviada, como la del material adicional.
  await procesar(o.orderId);
  const despues = await reservasDe(o, PORC);
  assert.equal(despues.length, antes.length + 1);
  assert.ok(['reservada', 'faltante'].includes(despues.at(-1).status) && despues.at(-1).quantity === '1.0000', JSON.stringify(despues));
  let x = await cobertura(S.coordinador, dif.difference_id, {result: 'revocada', reason: 'Otra vez (prueba)', expected_duplicated: '1'});
  assert.deepEqual([x.status, x.body.code], [409, 'DIFERENCIA_REVOCADA']);
  // El registro es inmutable y la base exige que la diferencia esté aceptada y sea de su trabajo.
  await assert.rejects(owner.query('UPDATE inventory_difference_reviews SET reason=$2 WHERE laboratory_id=$1', [lab, 'x']));
  await assert.rejects(owner.query('DELETE FROM inventory_difference_reviews WHERE laboratory_id=$1', [lab]));
  // Lo pendiente puede volver a aceptarse por la vía normal.
  x = await aceptar(S.coordinador, o, PORC, {cause: 'menor_consumo', reason: 'Ahora sí terminado (prueba D25)', expected_pending: '1'});
  assert.deepEqual([x.status, x.body.status], [201, 'aceptada'], JSON.stringify(x.body));
  assert.deepEqual(await auditoria(), []);
  assert.ok(!(await avisos()).some(y => y.startsWith('COBERTURA_DUPLICADA:') && y.includes(l.line.folio)));
});

test('D25 · permisos y validación: revisa quien acepta diferencias; sin cobertura duplicada o sin motivo no hay revisión', async () => {
  const {o, dif} = await contradicha();
  let r = await cobertura(S.tecnico, dif.difference_id, {result: 'revocada', reason: 'Sin permiso (prueba)', expected_duplicated: '1'});
  assert.equal(r.status, 403, JSON.stringify(r.body));
  r = await cobertura(S.revisor, dif.difference_id, {result: 'revocada', reason: 'Calidad no la revisa (prueba)', expected_duplicated: '1'});
  assert.equal(r.status, 403, 'la revisión técnica es otra autoridad');
  r = await cobertura(S.lider, dif.difference_id, {result: 'revocada', reason: '', expected_duplicated: '1'});
  assert.equal(r.status, 400, 'el motivo es obligatorio');
  // Una diferencia aceptada sin consumo posterior no tiene contradicción que revisar.
  const o2 = await enProduccion(PUENTE);
  const lot2 = await recibir(PORC, '20');
  await surtir(o2, PORC, lot2, '8');
  assert.equal((await consumir(S.tecnico, o2, lot2, '8')).status, 201);
  const a = await aceptar(S.coordinador, o2, PORC, {cause: 'menor_consumo', reason: 'Sin contradicción (prueba D25)', expected_pending: '2'});
  r = await cobertura(S.lider, a.body.difference_id, {result: 'ratificada', reason: 'Nada que revisar (prueba)', expected_duplicated: '1'});
  assert.deepEqual([r.status, r.body.code], [409, 'SIN_COBERTURA_DUPLICADA']);
  r = await cobertura(S.lider, randomUUID(), {result: 'ratificada', reason: 'No existe (prueba)', expected_duplicated: '1'});
  assert.equal(r.status, 404);
  assert.equal((await linea(o, PORC)).line.coverage_review, 'por_revisar', 'los rechazos no la cambian');
});

test('D25 · quien consume y además aceptó la diferencia no se avisa a sí mismo', async () => {
  const o = await enProduccion(PUENTE);
  const lot = await recibir(PORC, '30');
  await surtir(o, PORC, lot, '8');
  assert.equal((await consumir(S.lider, o, lot, '8')).status, 201);
  const a = await aceptar(S.lider, o, PORC, {cause: 'menor_consumo', reason: 'Acepta quien consume (prueba D25)', expected_pending: '2'});
  assert.equal(a.status, 201, JSON.stringify(a.body));
  const desde = (await owner.query('SELECT clock_timestamp() AS t')).rows[0].t;
  assert.equal((await consumir(S.lider, o, lot, '1', {acknowledge_accepted_difference: true}, {warehouse: PRINCIPAL})).status, 201);
  assert.equal((await avisosDe('inventario.diferencia_contradicha', S.lider.user, desde)).length, 0);
  assert.equal((await linea(o, PORC)).line.coverage_review, 'por_revisar', 'sin aviso, la línea igual queda por revisar');
});
