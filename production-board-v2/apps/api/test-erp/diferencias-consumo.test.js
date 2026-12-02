import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, capturarOrden, config, USERS, ALMACEN_PRINCIPAL} from './helpers.js';
import {createDispatcher} from '../src/dispatcher.js';
import {auditarInventario} from '../src/dominio/consistencia-inventario.js';
import {poolRuntime} from '../src/conexiones.js';

// D20 (aprobada por David el 2026-10-04 con E1-2, E2-1, E3-2, E4-2 y E5-2; migración 045): diferencias entre lo estimado
// por la receta y lo consumido, sobre PostgreSQL real con los comandos reales. Cada prueba crea sus órdenes y lotes.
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
async function devolver(o, lotId, quantity) {
  const r = await http.post(S.almacen, '/api/v1/inventario/devoluciones', {unit_id: o.unitId, lot_id: lotId, warehouse_id: PRINCIPAL, quantity, motivo: 'excedente'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
}
const linea = async (o, code) => {
  const r = await http.get(S.coordinador, `/api/v1/inventario/diferencias/linea?work_id=${o.workId}&sku_id=${await sku(code)}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
};
const revisionDe = async workId => (await owner.query('SELECT work_revision::text AS r FROM works WHERE laboratory_id=$1 AND id=$2', [lab, workId])).rows[0].r;
// Acepta con la versión vigente del trabajo, salvo que la prueba indique la que vio quien acepta.
const aceptar = async (who, o, code, body, opts = {}) => http.post(who, '/api/v1/inventario/diferencias',
  {work_id: o.workId, sku_id: await sku(code), expected_work_revision: await revisionDe(o.workId), ...body}, {key: opts.key ?? randomUUID()});
const revisar = (who, id, body, opts = {}) => http.post(who, `/api/v1/inventario/diferencias/${id}/revision`, body, {key: opts.key ?? randomUUID()});
const estadoMateriales = async o => (await http.get(S.coordinador, '/api/v1/produccion/unidades')).body.items.find(u => u.unit_id === o.unitId).materials_status;
// Lo que una aceptación NO debe tocar: movimientos, consumos, custodia, cargos de material (cantidad y costo) del trabajo.
const huella = async o => (await owner.query(`SELECT
    (SELECT count(*)::int FROM stock_movements WHERE laboratory_id=$1 AND work_id=$2) AS movimientos,
    (SELECT count(*)::int FROM inventory_consumptions WHERE laboratory_id=$1 AND work_id=$2) AS consumos,
    (SELECT coalesce(json_agg(json_build_object('d',delivery_movement_id,'r',revision,'a',assigned,'c',consumed,'ret',returned) ORDER BY delivery_movement_id),'[]')
      FROM inventory_delivery_custody WHERE laboratory_id=$1 AND work_id=$2) AS custodia,
    (SELECT coalesce(sum(quantity),0)::text FROM inventory_material_charges($1,NULL,$2)) AS cargado,
    (SELECT coalesce(sum(quantity*unit_cost),0)::numeric(14,2)::text FROM inventory_material_charges($1,'promedio_ponderado',$2)) AS costo`, [lab, o.workId])).rows[0];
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
// Bloque de diferencias de Reportes (periodo por omisión) como conteos: solicitudes por causa y estado, y consumo superior por
// motivo y artículo. `delta` deja solo lo que cambió entre dos lecturas.
async function reporteDiferencias() {
  const r = await http.get(S.coordinador, '/api/v1/inventario/reportes');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return {causas: Object.fromEntries(r.body.diferencias.por_causa.map(x => [`${x.cause}|${x.status}`, x.registros])),
    superior: Object.fromEntries(r.body.diferencias.consumo_superior.map(x => [`${x.reason_code}|${x.sku_code}`, Number(x.quantity)]))};
}
const delta = (despues, antes) => Object.fromEntries(Object.entries(despues).map(([k, v]) => [k, Math.round((v - (antes[k] ?? 0)) * 1e4) / 1e4])
  .filter(([, v]) => v !== 0));
// Espera (hasta 3 s) a que n sesiones de esta base queden esperando un lock de alguno de los tipos indicados (la primera espera
// de una fila queda en la transacción que la tiene, las siguientes en la tupla).
async function esperarBloqueo(tipos, n) {
  for (let i = 0; i < 120; i++) {
    const k = (await owner.query(`SELECT count(DISTINCT l.pid)::int AS k FROM pg_locks l JOIN pg_stat_activity a ON a.pid=l.pid
      WHERE NOT l.granted AND l.locktype=ANY($1::text[]) AND a.datname=current_database()`, [tipos])).rows[0].k;
    if (k >= n) return;
    await new Promise(res => setTimeout(res, 25));
  }
  assert.fail(`no quedaron ${n} sesiones esperando un lock ${tipos.join(' o ')}`);
}
// Fija el orden de dos operaciones sobre el mismo trabajo: con la fila del trabajo retenida, lanza `primero`, espera a que quede
// esperándola, lanza `segundo` y suelta el bloqueo (la primera en esperar es la primera en seguir).
async function enOrden(workId, primero, segundo) {
  const c = await owner.connect();
  let a, b;
  try {
    await c.query('BEGIN');
    await c.query('SELECT 1 FROM works WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [lab, workId]);
    a = primero();
    await esperarBloqueo(['transactionid', 'tuple'], 1);
    b = segundo();
    await esperarBloqueo(['transactionid', 'tuple'], 2);
  } finally {await c.query('COMMIT'); c.release();}
  return Promise.all([a, b]);
}
// Orden capturada y procesada, devuelta por Coordinación para corregirla (aún sin producción).
async function devueltaParaCorregir(variant, paciente, {previoAD1 = false} = {}) {
  const {orderId} = await capturarOrden(http, S.recepcion, {variant, patient: `${paciente} ${sufijo} · SINTÉTICO`});
  await procesar(orderId, {previoAD1});
  const w = (await owner.query('SELECT id FROM works WHERE laboratory_id=$1 AND order_id=$2', [lab, orderId])).rows[0];
  const d = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`)).body;
  const r = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/revision`, {expected_revision: d.revision, observations: 'Cantidad por corregir (prueba)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return {orderId, workId: w.id, variant};
}
// Recepción corrige la cantidad del trabajo: versión nueva del trabajo y demanda nueva (sin procesar).
async function corregirCantidad(o, quantity) {
  const ctx = (await owner.query(`SELECT oc.id AS context_id,cp.customer_id FROM order_contexts oc JOIN customer_profiles cp ON cp.laboratory_id=oc.laboratory_id
    WHERE oc.laboratory_id=$1 AND oc.user_id=$2 AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND oc.customer_id IS NULL AND cp.code='CLN-001'`, [lab, S.recepcion.user])).rows[0];
  const it = (await owner.query(`SELECT i.id,i.category,i.current_version::text AS version,v.unit,v.details_schema_version FROM catalog_items i
    JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version) WHERE i.laboratory_id=$1 AND v.display_name=$2`,
  [lab, o.variant])).rows[0];
  const d = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${o.orderId}`)).body;
  return http.raw(S.recepcion, {method: 'PATCH', url: `/api/v1/orders/${o.orderId}`, headers: {'idempotency-key': randomUUID(), 'x-order-context': ctx.context_id},
    payload: {contract_version: '2', customer_id: ctx.customer_id, context_id: ctx.context_id, expected_revision: d.revision, reason: 'Corrección de cantidad (prueba)',
      works: [{work_id: o.workId, category: it.category, catalog_item_id: it.id, catalog_item_version: it.version, quantity, unit: it.unit,
        details_schema_version: it.details_schema_version}]}});
}
async function ajuste(scope, payload) {
  const cur = (await http.get(S.admin, `/api/v1/configuracion/ajustes/${scope}`)).body;
  const r = await http.post(S.admin, `/api/v1/configuracion/ajustes/${scope}`, {expected_revision: cur.revision, payload: {...cur.payload, ...payload},
    reason: 'Prueba automatizada D20 (sintético)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return cur.payload;
}
const PORC = 'SKU-PORC-OPACA', RESINA = 'SKU-RESINA';
const CARILLA = 'Carilla de porcelana · EJEMPLO', INLAY = 'Inlay de composite · EJEMPLO', CORONA_MC = 'Corona metal-cerámica · EJEMPLO';

// ── Casos ──────────────────────────────────────────────────────────────────────────────────────────────────────────
test('menor consumo: el sobrante se resuelve antes; la aceptación cierra el pendiente sin consumo, movimientos, custodia ni cargos', async () => {
  const o = await enProduccion(CARILLA);
  const lot = await recibir(PORC, '10');
  await surtir(o, PORC, lot, '2');
  let r = await consumir(S.tecnico, o, lot, '1.5');
  assert.equal(r.status, 201, JSON.stringify(r.body));
  let l = await linea(o, PORC);
  assert.deepEqual([l.line.estimated, l.line.real, l.line.accepted, l.line.pending, l.line.status], ['2.0000', '1.5000', '0.0000', '0.5000', 'por_cerrar']);
  // El sobrante sigue asignado al trabajo: primero se resuelve (aceptar no lo libera ni lo vuelve disponible).
  r = await aceptar(S.coordinador, o, PORC, {cause: 'menor_consumo', reason: 'Capa más delgada (prueba)', expected_pending: '0.5'});
  assert.deepEqual([r.status, r.body.code], [409, 'CUSTODIA_POR_RESOLVER']);
  // AUD-14 (a) (migración 074): devolver el sobrante como excedente registra en el mismo paso la diferencia aceptada «no fue
  // necesario» por lo devuelto; la línea queda cerrada y ya no hay diferencia que aceptar.
  await devolver(o, lot, '0.5');
  l = await linea(o, PORC);
  assert.deepEqual([l.line.real, l.line.accepted, l.line.pending, l.line.status, l.differences[0].cause], ['1.5000', '0.5000', '0.0000', 'aceptada', 'no_necesario']);
  assert.equal((await aceptar(S.coordinador, o, PORC, {cause: 'menor_consumo', reason: 'Capa más delgada (prueba)', expected_pending: '0.5'})).body.code, 'SIN_DIFERENCIA');
  assert.equal(await estadoMateriales(o), 'consumido', 'la línea queda cerrada para la planificación');
  // Menor consumo sin sobrante entregado: se entregó y consumió 1.5 de 2; la aceptación cierra el pendiente y libera la reserva.
  const o2 = await enProduccion(CARILLA);
  await surtir(o2, PORC, lot, '1.5');
  r = await consumir(S.tecnico, o2, lot, '1.5');
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const antes = await huella(o2);
  r = await aceptar(S.coordinador, o2, PORC, {cause: 'menor_consumo', reason: 'Capa más delgada (prueba)', expected_pending: '0.4'});
  assert.deepEqual([r.status, r.body.code], [409, 'PENDIENTE_CAMBIO'], 'lo que vio quien acepta ya no es el pendiente');
  r = await aceptar(S.coordinador, o2, PORC, {cause: 'menor_consumo', reason: 'Capa más delgada (prueba)', expected_pending: '0.5'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.deepEqual([r.body.status, r.body.quantity, r.body.review_reasons, r.body.reservation_released?.quantity], ['aceptada', '0.5000', [], '0.5000']);
  assert.match(r.body.folio, /^DIF-\d{5}$/);
  assert.deepEqual(await huella(o2), antes, 'sin consumo, merma, movimientos, custodia ni cargos ficticios');
  l = await linea(o2, PORC);
  assert.deepEqual([l.line.estimated, l.line.real, l.line.accepted, l.line.pending, l.line.status], ['2.0000', '1.5000', '0.5000', '0.0000', 'aceptada'],
    'estimado, real y aceptado se conservan separados');
  assert.equal(l.differences[0].requested_by_id, USERS.coordinador);
  assert.deepEqual((await aceptar(S.coordinador, o2, PORC, {cause: 'menor_consumo', reason: 'otra', expected_pending: '0.5'})).body.code, 'SIN_DIFERENCIA');
});

test('consumo exacto: no hay diferencia que aceptar', async () => {
  const o = await enProduccion(CARILLA);
  const lot = await recibir(PORC, '5');
  await surtir(o, PORC, lot, '2');
  assert.equal((await consumir(S.tecnico, o, lot, '2')).status, 201);
  const l = await linea(o, PORC);
  assert.deepEqual([l.line.pending, l.line.excess, l.line.status], ['0.0000', '0.0000', 'completa']);
  const r = await aceptar(S.coordinador, o, PORC, {cause: 'menor_consumo', reason: 'x', expected_pending: '0.1'});
  assert.deepEqual([r.status, r.body.code], [409, 'SIN_DIFERENCIA']);
});

test('consumo superior: exige un motivo del catálogo y los permisos de consumo; respeta la custodia; el exceso queda con su motivo', async () => {
  const repAntes = await reporteDiferencias();
  const o = await enProduccion(CARILLA);
  const lot = await recibir(PORC, '10');
  await surtir(o, PORC, lot, '2');
  assert.equal((await consumir(S.tecnico, o, lot, '2')).status, 201);
  // Desde la custodia no se consume más de lo entregado.
  assert.equal((await consumir(S.tecnico, o, lot, '0.5')).body.code, 'CUSTODIA_INSUFICIENTE');
  // Directo de un almacén: sin motivo, con uno inexistente o sin permiso de consumo, nada se registra.
  const antes = await huella(o);
  let r = await consumir(S.tecnico, o, lot, '0.5', {}, {warehouse: PRINCIPAL});
  assert.deepEqual([r.status, r.body.code], [422, 'MOTIVO_EXCESO_REQUERIDO']);
  r = await consumir(S.tecnico, o, lot, '0.5', {excess_reason_code: 'no-existe'}, {warehouse: PRINCIPAL});
  assert.deepEqual([r.status, r.body.code], [422, 'DATOS_INVALIDOS']);
  assert.equal((await consumir(S.calidad, o, lot, '0.5', {excess_reason_code: 'capa_adicional'}, {warehouse: PRINCIPAL})).status, 403);
  assert.deepEqual(await huella(o), antes);
  r = await consumir(S.tecnico, o, lot, '0.5', {excess_reason_code: 'capa_adicional'}, {warehouse: PRINCIPAL});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.deepEqual([r.body.lines[0].excess_quantity, r.body.lines[0].excess_reason_code], ['0.5000', 'capa_adicional']);
  const l = await linea(o, PORC);
  assert.deepEqual([l.line.real, l.line.excess, l.line.pending], ['2.5000', '0.5000', '0.0000']);
  assert.equal(l.consumptions.at(-1).excess_reason_label, 'Capa o aplicación adicional');
  // Un artículo que la receta no prevé: todo su consumo excede lo estimado.
  const lotR = await recibir(RESINA, '5');
  r = await consumir(S.tecnico, o, lotR, '1', {}, {warehouse: PRINCIPAL});
  assert.equal(r.body.code, 'MOTIVO_EXCESO_REQUERIDO');
  r = await consumir(S.tecnico, o, lotR, '1', {excess_reason_code: 'fuera_de_receta'}, {warehouse: PRINCIPAL});
  assert.equal(r.body.lines[0].excess_quantity, '1.0000');
  // Reportes: el consumo superior del periodo por motivo y artículo; ninguna solicitud de diferencia.
  const rep = await reporteDiferencias();
  assert.deepEqual(delta(rep.superior, repAntes.superior), {[`capa_adicional|${PORC}`]: 0.5, [`fuera_de_receta|${RESINA}`]: 1});
  assert.deepEqual(delta(rep.causas, repAntes.causas), {});
  assert.deepEqual(await auditoria(), []);
});

test('consumo cero: «no fue necesario» pasa por revisión técnica; «pendiente de registrar» no cierra; las causas son tres', async () => {
  const repAntes = await reporteDiferencias();
  // No fue necesario, sin consumo: la diferencia espera la revisión técnica. (Lo entregado que vuelve como excedente ya registra su
  // diferencia aceptada en el mismo paso, AUD-14 a; aquí no se entregó nada.)
  const o = await enProduccion(CARILLA);
  const lot = await recibir(PORC, '10');
  let r = await aceptar(S.coordinador, o, PORC, {cause: 'menor_consumo', reason: 'x', expected_pending: '2'});
  assert.deepEqual([r.status, r.body.code], [422, 'CAUSA_NO_APLICA'], 'sin consumo no hay menor consumo');
  r = await aceptar(S.coordinador, o, PORC, {cause: 'pendiente_registro', reason: 'x', expected_pending: '2'});
  assert.equal(r.status, 400, '«pendiente de registrar» no es una causa que cierre');
  r = await aceptar(S.coordinador, o, PORC, {cause: 'no_necesario', reason: 'El color se logró sin opaco (prueba)', expected_pending: '2'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.deepEqual([r.body.status, r.body.review_reasons, r.body.reservation_released], ['en_revision', ['consumo_cero'], null]);
  const dif = r.body.difference_id;
  let l = await linea(o, PORC);
  assert.deepEqual([l.line.pending, l.line.status, l.line.in_review], ['2.0000', 'en_revision', 1], 'en revisión no cierra nada');
  assert.notEqual(await estadoMateriales(o), 'consumido');
  assert.equal((await aceptar(S.coordinador, o, PORC, {cause: 'no_necesario', reason: 'x', expected_pending: '2'})).body.code, 'DIFERENCIA_EN_REVISION');
  // Aceptar no concede la revisión técnica; Calidad no la confirma: «consumo pendiente de registrar». No confirmar regresa la
  // solicitud: no es una devolución de material, no mueve existencias, custodia, reservas ni cargos, y no cierra la línea.
  assert.equal((await revisar(S.coordinador, dif, {result: 'confirmada', note: 'x'})).status, 403);
  assert.equal((await revisar(S.calidad, dif, {result: 'no_confirmada', note: 'x'})).status, 400, 'no confirmar exige motivo');
  assert.equal((await revisar(S.calidad, dif, {result: 'rechazada', reason_code: 'otro', note: 'x'})).status, 400, 'el resultado ya no se llama «rechazada»');
  const antesNoConfirmar = await huella(o);
  const reservaAntes = (await owner.query(`SELECT string_agg(id::text||':'||status,',' ORDER BY id) AS r FROM stock_reservations WHERE laboratory_id=$1 AND work_id=$2`,
    [lab, o.workId])).rows[0].r;
  r = await revisar(S.calidad, dif, {result: 'no_confirmada', reason_code: 'pendiente_registro', note: 'El opaco se aplicó: falta registrar su consumo (prueba)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.status, r.body.reservation_released, r.body.additional_reservation], ['no_confirmada', null, null]);
  assert.deepEqual(await huella(o), antesNoConfirmar, 'no confirmar no mueve material, custodia ni cargos');
  assert.equal((await owner.query(`SELECT string_agg(id::text||':'||status,',' ORDER BY id) AS r FROM stock_reservations WHERE laboratory_id=$1 AND work_id=$2`,
    [lab, o.workId])).rows[0].r, reservaAntes, 'ni reservas');
  l = await linea(o, PORC);
  assert.deepEqual([l.line.pending, l.line.status, l.differences[0].status, l.differences[0].review.reason, l.differences[0].review.reason_label],
    ['2.0000', 'no_confirmada', 'no_confirmada', 'pendiente_registro', 'Consumo pendiente de registrar']);
  assert.deepEqual(Object.keys(l.no_confirmation_reasons).sort(), ['causa_incorrecta', 'informacion_insuficiente', 'otro', 'pendiente_registro', 'requisito_no_cumplido']);
  const audNo = (await owner.query(`SELECT action FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2 ORDER BY occurred_at`, [lab, dif])).rows.map(x => x.action);
  assert.deepEqual(audNo, ['diferencia_en_revision', 'diferencia_no_confirmada']);
  assert.equal((await revisar(S.calidad, dif, {result: 'confirmada', note: 'x'})).body.code, 'TRANSICION_INVALIDA', 'una revisión no se repite');
  // Se registra el consumo que faltaba: la línea se cierra por consumo y la diferencia no confirmada queda como historia.
  assert.equal((await consumir(S.tecnico, o, lot, '2', {}, {warehouse: PRINCIPAL})).status, 201);
  l = await linea(o, PORC);
  assert.deepEqual([l.line.pending, l.line.accepted, l.line.status, l.differences.length], ['0.0000', '0.0000', 'completa', 1]);

  // No fue necesario, confirmado: cierra el pendiente y libera la reserva que sobra.
  const o2 = await enProduccion(CARILLA);
  r = await aceptar(S.coordinador, o2, PORC, {cause: 'no_necesario', reason: 'El trabajo no lo requirió (prueba)', expected_pending: '2'});
  assert.equal(r.body.status, 'en_revision');
  r = await revisar(S.revisor, r.body.difference_id, {result: 'confirmada', note: 'Revisado con el técnico: no se requirió (prueba)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.status, r.body.reservation_released.quantity, r.body.reservation_released.previous_status, r.body.additional_reservation],
    ['aceptada', '2.0000', 'reservada', null]);
  const accion = (await owner.query(`SELECT a.reason FROM inventory_reservation_actions a WHERE a.laboratory_id=$1 AND a.reservation_id=$2`,
    [lab, r.body.reservation_released.reservation_id])).rows[0];
  assert.match(accion.reason, /^Diferencia DIF-\d{5} aceptada \(no fue necesario\)/);
  l = await linea(o2, PORC);
  assert.deepEqual([l.line.pending, l.line.accepted, l.line.status, l.reservation], ['0.0000', '2.0000', 'aceptada', null]);
  assert.equal(l.differences[0].review.by_id, S.revisor.user, 'lo revisó el responsable técnico designado por rol');
  const folioO2 = l.differences[0].folio;

  // Las causas son exactamente tres; el registro (CSV) lleva causa, revisión, responsables y sustitución.
  assert.deepEqual(Object.keys(l.causes).sort(), ['menor_consumo', 'no_necesario', 'sustitucion']);
  const csv = await app.inject({url: '/api/v1/inventario/diferencias.csv', headers: {cookie: `innovatech_session=${S.coordinador.token}`, origin: config.origin}});
  assert.equal(csv.statusCode, 200);
  const [cabecera, ...filas] = csv.body.replace(/^\uFEFF/, '').split('\r\n');
  assert.deepEqual(cabecera.split(','), ['Folio', 'Orden', 'Trabajo', 'Versión', 'Vigente', 'Artículo', 'Unidad', 'Estimado', 'Consumido al solicitar',
    'Cantidad cerrada', 'Causa', 'Motivo', 'Solicitó', 'Fecha', 'Estado', 'Revisión requerida por', 'Revisó', 'Fecha de revisión', 'Resultado',
    'Motivo de no confirmación', 'Nota de revisión', 'Material utilizado', 'Consumos del material utilizado', 'Requisito sustituido', 'Requisitos técnicos',
    'Reevalúa a', 'Cobertura duplicada de la línea (versión vigente)', 'Debajo del requisito técnico (motivo)']);
  const fila = filas.find(x => x.startsWith(`${folioO2},`));
  assert.ok(fila && fila.includes('No fue necesario') && fila.includes('confirmada'), fila);
  // Reportes: las dos solicitudes del periodo por causa y estado; el consumo que faltaba registrar no es consumo superior.
  const rep = await reporteDiferencias();
  assert.deepEqual(delta(rep.causas, repAntes.causas), {'no_necesario|no_confirmada': 1, 'no_necesario|aceptada': 1});
  assert.deepEqual(delta(rep.superior, repAntes.superior), {});
  assert.deepEqual(await auditoria(), []);
});

test('sustitución: autorización técnica explícita, consumo real del material utilizado y cantidad sustituida; la parcial no cierra toda la línea', async () => {
  const o = await enProduccion(INLAY);
  const lotP = await recibir(PORC, '10');
  // Material utilizado (otro artículo): su consumo excede su estimado (cero) y lleva motivo.
  let r = await consumir(S.tecnico, o, lotP, '1.5', {excess_reason_code: 'sustitucion'}, {warehouse: PRINCIPAL});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const usado = r.body.lines[0].consumption_id;
  const base = {cause: 'sustitucion', reason: 'Sustitución indicada por el técnico responsable (prueba)', expected_pending: '2'};
  r = await aceptar(S.coordinador, o, RESINA, base);
  assert.equal(r.status, 400, 'la sustitución lleva material, consumo y cantidad');
  r = await aceptar(S.coordinador, o, RESINA, {...base, substitution: {sku_id: await sku(PORC), quantity: '3', consumption_ids: [usado]}});
  assert.deepEqual([r.status, r.body.code], [409, 'CANTIDAD_EXCEDE_PENDIENTE']);
  r = await aceptar(S.coordinador, o, RESINA, {...base, substitution: {sku_id: await sku(RESINA), quantity: '1', consumption_ids: [usado]}});
  assert.equal(r.body.code, 'DATOS_INVALIDOS', 'el material utilizado es otro artículo');
  // Parcial: sustituye 1 de los 2 g previstos.
  r = await aceptar(S.coordinador, o, RESINA, {...base, substitution: {sku_id: await sku(PORC), quantity: '1', consumption_ids: [usado],
    requirement_note: 'Capa de margen (prueba)'}});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.deepEqual([r.body.status, r.body.review_reasons.sort()], ['en_revision', ['consumo_cero', 'sustitucion']]);
  // Un consumo justifica una sola sustitución vigente.
  assert.equal((await aceptar(S.coordinador, o, RESINA, {...base, substitution: {sku_id: await sku(PORC), quantity: '1', consumption_ids: [usado]}})).body.code,
    'DIFERENCIA_EN_REVISION');
  r = await revisar(S.calidad, r.body.difference_id, {result: 'confirmada', note: 'Sustitución autorizada (prueba)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.reservation_released.quantity, r.body.additional_reservation?.additional], ['2.0000', '1.0000'],
    'se libera la reserva y lo que la línea aún necesita se reserva por la vía normal');
  await procesar(o.orderId);
  let l = await linea(o, RESINA);
  assert.deepEqual([l.line.accepted, l.line.pending, l.line.status], ['1.0000', '1.0000', 'en_curso'], 'la parcial no cierra toda la línea');
  assert.equal(l.reservation.pending, '1.0000');
  assert.deepEqual(l.differences[0].substitution.consumptions.map(x => x.consumption_id), [usado]);
  assert.equal(l.differences[0].substitution.sku_code, PORC);
  // Total: otra orden, todo lo previsto sustituido.
  const o2 = await enProduccion(INLAY);
  r = await consumir(S.tecnico, o2, lotP, '2.5', {excess_reason_code: 'sustitucion'}, {warehouse: PRINCIPAL});
  const usado2 = r.body.lines[0].consumption_id;
  assert.equal((await aceptar(S.coordinador, o2, RESINA, {...base, substitution: {sku_id: await sku(PORC), quantity: '1', consumption_ids: [usado]}})).body.code,
    'DATOS_INVALIDOS', 'el consumo ligado es del mismo trabajo');
  r = await aceptar(S.coordinador, o2, RESINA, {...base, substitution: {sku_id: await sku(PORC), quantity: '2', consumption_ids: [usado2]}});
  r = await revisar(S.calidad, r.body.difference_id, {result: 'confirmada', note: 'Sustitución total autorizada (prueba)'});
  assert.deepEqual([r.body.status, r.body.additional_reservation], ['aceptada', null]);
  l = await linea(o2, RESINA);
  assert.deepEqual([l.line.accepted, l.line.pending, l.line.status], ['2.0000', '0.0000', 'aceptada']);
  assert.deepEqual(await auditoria(), []);
});

test('permisos: acepta quien tiene el permiso, también su propia diferencia; la revisión técnica es otra autoridad; Administración no los recibe por omisión', async () => {
  const o = await enProduccion(CARILLA);
  const lot = await recibir(PORC, '10');
  await surtir(o, PORC, lot, '1.6');
  // Coordinación registra el consumo (produccion.operar) y acepta su propia diferencia.
  assert.equal((await consumir(S.coordinador, o, lot, '1.6')).status, 201);
  const body = {cause: 'menor_consumo', reason: 'Menor consumo (prueba)', expected_pending: '0.4'};
  for (const who of [S.tecnico, S.calidad, S.admin, S.revisor]) {
    const r = await aceptar(who, o, PORC, body);
    assert.equal(r.status, 403, 'sin produccion.aceptar_diferencias');
  }
  const r = await aceptar(S.coordinador, o, PORC, body);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const fila = (await owner.query(`SELECT d.requested_by,(SELECT created_by FROM inventory_consumptions c WHERE c.laboratory_id=d.laboratory_id AND c.work_id=d.work_id LIMIT 1) AS consumio
    FROM inventory_demand_differences d WHERE d.laboratory_id=$1 AND d.id=$2`, [lab, r.body.difference_id])).rows[0];
  assert.deepEqual(fila, {requested_by: USERS.coordinador, consumio: USERS.coordinador}, 'consta quién consumió y quién aceptó');
  // Un rol con el permiso, asignado por roles, también acepta.
  const o2 = await enProduccion(CARILLA);
  await surtir(o2, PORC, lot, '1.5');
  assert.equal((await consumir(S.lider, o2, lot, '1.5')).status, 201);
  assert.equal((await aceptar(S.lider, o2, PORC, {...body, expected_pending: '0.5'})).status, 201);
  // Administración: sin ninguno de los dos permisos por omisión.
  const adm = (await owner.query(`SELECT array_agg(rp.permission ORDER BY rp.permission) AS p FROM role_permissions rp JOIN roles ro ON (ro.laboratory_id,ro.id)=(rp.laboratory_id,rp.role_id)
    WHERE rp.laboratory_id=$1 AND ro.label='Administración del laboratorio' AND rp.permission IN ('produccion.aceptar_diferencias','calidad.revisar_diferencias')`, [lab])).rows[0].p;
  assert.equal(adm, null);
});

test('requisitos técnicos: un mínimo registrado no se omite al aceptar; toda línea con requisito se revisa y la revisión confirma cada uno; lo no medible también', async () => {
  const carilla = (await owner.query(`SELECT i.id FROM catalog_items i JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version)
    WHERE i.laboratory_id=$1 AND v.display_name=$2`, [lab, CARILLA])).rows[0].id;
  const previo = await ajuste('calidad.requisitos_tecnicos', {requisitos: [
    {codigo: 'opaco-minimo', categoria: null, articulo: PORC, producto: carilla, tipo: 'minimo', minimo_por_unidad: '1.8', descripcion: 'Mínimo de opaco (SINTÉTICO)', referencia: null},
    {codigo: 'resina-lote', categoria: null, articulo: RESINA, producto: null, tipo: 'condicion', minimo_por_unidad: null,
      descripcion: 'Lote con certificado del fabricante (SINTÉTICO)', referencia: 'Doc. de prueba'},
  ]});
  const criterios = await ajuste('inventario.reutilizacion', {criterios: [{categoria: null, articulo: 'SKU-COCR', criterio: 'Prueba D20 (SINTÉTICO)',
    requiere_evaluacion: false, metodo_medicion: 'no_soportado'}]});
  try {
    const lot = await recibir(PORC, '10');
    // Por debajo del mínimo: no se acepta.
    const o = await enProduccion(CARILLA);
    await surtir(o, PORC, lot, '1.5');
    assert.equal((await consumir(S.tecnico, o, lot, '1.5')).status, 201);
    let r = await aceptar(S.coordinador, o, PORC, {cause: 'menor_consumo', reason: 'Menor consumo (prueba)', expected_pending: '0.5'});
    assert.deepEqual([r.status, r.body.code], [409, 'REQUISITO_TECNICO']);
    // Sobre el mínimo: revisión técnica que confirma el requisito.
    const o2 = await enProduccion(CARILLA);
    await surtir(o2, PORC, lot, '1.9');
    assert.equal((await consumir(S.tecnico, o2, lot, '1.9')).status, 201);
    r = await aceptar(S.coordinador, o2, PORC, {cause: 'menor_consumo', reason: 'Menor consumo (prueba)', expected_pending: '0.1'});
    assert.deepEqual([r.status, r.body.status, r.body.review_reasons], [201, 'en_revision', ['requisito_tecnico']]);
    const l2 = await linea(o2, PORC);
    assert.deepEqual(l2.requirements.map(x => [x.codigo, x.minimo]), [['opaco-minimo', '1.8000']]);
    assert.equal((await revisar(S.calidad, r.body.difference_id, {result: 'confirmada', note: 'x'})).body.code, 'REQUISITOS_SIN_CONFIRMAR');
    const ok = await revisar(S.calidad, r.body.difference_id, {result: 'confirmada', note: 'Espesor verificado (prueba)', requirements_confirmed: ['opaco-minimo']});
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    // Condición registrada: información insuficiente la deja pendiente.
    const o3 = await enProduccion(INLAY);
    const lotR = await recibir(RESINA, '5');
    await surtir(o3, RESINA, lotR, '1.5');
    assert.equal((await consumir(S.tecnico, o3, lotR, '1.5')).status, 201);
    r = await aceptar(S.coordinador, o3, RESINA, {cause: 'menor_consumo', reason: 'Menor consumo (prueba)', expected_pending: '0.5'});
    assert.deepEqual(r.body.review_reasons, ['requisito_tecnico']);
    r = await revisar(S.calidad, r.body.difference_id, {result: 'no_confirmada', reason_code: 'informacion_insuficiente', note: 'Falta el certificado del lote (prueba)'});
    assert.equal(r.body.status, 'no_confirmada');
    assert.equal((await linea(o3, RESINA)).line.pending, '0.5000', 'sin información indispensable, el caso sigue pendiente');
    // Material que no puede medirse (criterio «no soportado»): revisión.
    const o4 = await enProduccion('Esquelético · EJEMPLO');
    const lotC = await recibir('SKU-COCR', '20');
    await surtir(o4, 'SKU-COCR', lotC, '7');
    assert.equal((await consumir(S.tecnico, o4, lotC, '7')).status, 201);
    r = await aceptar(S.coordinador, o4, 'SKU-COCR', {cause: 'menor_consumo', reason: 'Menor consumo (prueba)', expected_pending: '1'});
    assert.deepEqual([r.body.status, r.body.review_reasons], ['en_revision', ['no_medible']]);
  } finally {
    await ajuste('calidad.requisitos_tecnicos', previo);
    await ajuste('inventario.reutilizacion', criterios);
  }
});

test('reintentos y concurrencia: misma clave, mismo acuse; aceptaciones simultáneas, una sola; aceptación y consumo, en cualquier orden, sin contradicción', async () => {
  const lot = await recibir(PORC, '20');
  const o = await enProduccion(CARILLA);
  await surtir(o, PORC, lot, '1.5');
  assert.equal((await consumir(S.tecnico, o, lot, '1.5')).status, 201);
  const body = {cause: 'menor_consumo', reason: 'Menor consumo (prueba)', expected_pending: '0.5'};
  const key = randomUUID();
  const a = await aceptar(S.coordinador, o, PORC, body, {key});
  const b = await aceptar(S.coordinador, o, PORC, body, {key});
  assert.equal(a.status, 201, JSON.stringify(a.body));
  assert.deepEqual(b.body, a.body, 'reintento: mismo acuse');
  const n = async w => (await owner.query('SELECT count(*)::int AS n FROM inventory_demand_differences WHERE laboratory_id=$1 AND work_id=$2', [lab, w])).rows[0].n;
  assert.equal(await n(o.workId), 1);
  // Dos aceptaciones distintas a la vez: una sola cierra.
  const o2 = await enProduccion(CARILLA);
  await surtir(o2, PORC, lot, '1.5');
  await consumir(S.tecnico, o2, lot, '1.5');
  const par = await Promise.all([aceptar(S.coordinador, o2, PORC, body), aceptar(S.lider, o2, PORC, body)]);
  assert.deepEqual(par.map(x => x.status).sort(), [201, 409], JSON.stringify(par.map(x => x.body)));
  assert.equal(await n(o2.workId), 1);
  // Aceptación y consumo del mismo trabajo a la vez: el bloqueo del trabajo los ordena; se prueba cada orden. Nunca quedan los
  // dos en contradicción silenciosa (regla 8).
  const preparar = async () => {
    const o = await enProduccion(CARILLA);
    await surtir(o, PORC, lot, '1.5');
    assert.equal((await consumir(S.tecnico, o, lot, '1.5')).status, 201);
    return o;
  };
  // Primero la aceptación: cierra el pendiente; el consumo que llega después cubre lo aceptado y no se registra sin la constancia
  // de quien consume (no es un exceso: el real no supera el estimado).
  const o3 = await preparar();
  let [acepto, consumio] = await enOrden(o3.workId, () => aceptar(S.coordinador, o3, PORC, body),
    () => consumir(S.tecnico, o3, lot, '0.5', {}, {warehouse: PRINCIPAL}));
  assert.deepEqual([acepto.status, acepto.body.status], [201, 'aceptada'], JSON.stringify(acepto.body));
  assert.deepEqual([consumio.status, consumio.body.code], [409, 'CUBRE_DIFERENCIA_ACEPTADA'], JSON.stringify(consumio.body));
  assert.match(consumio.body.message, /0\.5000 g aceptados como diferencia \(DIF-\d{5}\); este consumo cubre 0\.5000 g/);
  let l = await linea(o3, PORC);
  assert.deepEqual([l.line.real, l.line.accepted, l.line.duplicated, l.line.pending], ['1.5000', '0.5000', '0.0000', '0.0000'], 'el consumo rechazado no dejó rastro');
  assert.equal((await consumir(S.tecnico, o3, lot, '0.5', {excess_reason_code: 'repeticion'}, {warehouse: PRINCIPAL})).body.code, 'CUBRE_DIFERENCIA_ACEPTADA',
    'un motivo de exceso no sustituye la constancia: no hay exceso');
  consumio = await consumir(S.tecnico, o3, lot, '0.5', {acknowledge_accepted_difference: true}, {warehouse: PRINCIPAL});
  assert.equal(consumio.status, 201, JSON.stringify(consumio.body));
  assert.deepEqual([consumio.body.lines[0].excess_quantity, consumio.body.lines[0].excess_reason_code, consumio.body.lines[0].covered_accepted_quantity],
    ['0.0000', null, '0.5000']);
  l = await linea(o3, PORC);
  assert.deepEqual([l.line.estimated, l.line.real, l.line.accepted, l.line.accepted_effective, l.line.duplicated, l.line.pending, l.line.excess, l.line.status],
    ['2.0000', '2.0000', '0.5000', '0.0000', '0.5000', '0.0000', '0.0000', 'cobertura_duplicada'],
    'la aceptación sigue registrada (historia); su parte vigente es 0 y la contradicción queda visible como cobertura duplicada');
  // Primero el consumo: completa la línea; la aceptación que llega después ya no tiene pendiente que cerrar.
  const o4 = await preparar();
  [consumio, acepto] = await enOrden(o4.workId, () => consumir(S.tecnico, o4, lot, '0.5', {}, {warehouse: PRINCIPAL}),
    () => aceptar(S.coordinador, o4, PORC, body));
  assert.equal(consumio.status, 201, JSON.stringify(consumio.body));
  assert.equal(consumio.body.lines[0].excess_quantity, '0.0000', 'el consumo completa la línea');
  assert.deepEqual([acepto.status, acepto.body.code], [409, 'SIN_DIFERENCIA'], JSON.stringify(acepto.body));
  l = await linea(o4, PORC);
  assert.deepEqual([l.line.real, l.line.accepted, l.line.pending, l.line.excess, l.differences.length], ['2.0000', '0.0000', '0.0000', '0.0000', 0]);
  assert.deepEqual(await auditoria(), [], 'sin errores; la cobertura duplicada es un aviso');
  assert.ok((await avisos()).some(x => x.startsWith('COBERTURA_DUPLICADA:')), 'la auditoría la avisa');
});

test('concurrencia con la corrección: la aceptación lleva la versión que vio; una corrección anterior la rechaza y una posterior la deja como historia', async () => {
  const body = {cause: 'no_necesario', reason: 'No hará falta (prueba)', expected_pending: '2', expected_work_revision: '1'};
  const n = async w => (await owner.query('SELECT count(*)::int AS n FROM inventory_demand_differences WHERE laboratory_id=$1 AND work_id=$2', [lab, w])).rows[0].n;
  // Primero la corrección: la aceptación vio la versión 1 y el trabajo ya está en la 2.
  const o = await devueltaParaCorregir(CARILLA, 'Paciente carrera corrección D20');
  let [corrigio, acepto] = await enOrden(o.workId, () => corregirCantidad(o, '2'), () => aceptar(S.coordinador, o, PORC, body));
  assert.equal(corrigio.status, 200, JSON.stringify(corrigio.body));
  assert.deepEqual([acepto.status, acepto.body.code], [409, 'VERSION_DISTINTA'], JSON.stringify(acepto.body));
  await procesar(o.orderId);
  acepto = await aceptar(S.coordinador, o, PORC, body);
  assert.deepEqual([acepto.status, acepto.body.code], [409, 'VERSION_DISTINTA'], 'con la demanda corregida procesada, lo visto en la versión 1 sigue sin aplicar');
  assert.equal(await n(o.workId), 0);
  let l = await linea(o, PORC);
  assert.deepEqual([l.line.work_revision, l.line.estimated, l.line.pending], ['2', '4.0000', '4.0000']);
  // Primero la aceptación: queda registrada en la versión 1 (en revisión por consumo cero); la corrección sigue y la deja como
  // historia, sin trasladarla ni cerrar nada en la versión 2.
  const o2 = await devueltaParaCorregir(CARILLA, 'Paciente carrera corrección D20 b');
  [acepto, corrigio] = await enOrden(o2.workId, () => aceptar(S.coordinador, o2, PORC, body), () => corregirCantidad(o2, '2'));
  assert.deepEqual([acepto.status, acepto.body.status], [201, 'en_revision'], JSON.stringify(acepto.body));
  assert.equal(corrigio.status, 200, JSON.stringify(corrigio.body));
  await procesar(o2.orderId);
  l = await linea(o2, PORC);
  assert.deepEqual([l.line.work_revision, l.line.accepted, l.line.pending], ['2', '0.0000', '4.0000']);
  assert.deepEqual([l.differences.length, l.differences[0].work_revision, l.differences[0].vigente], [1, '1', false]);
  const r = await revisar(S.calidad, acepto.body.difference_id, {result: 'confirmada', note: 'x'});
  assert.deepEqual([r.status, r.body.code], [409, 'VERSION_DISTINTA']);
  assert.deepEqual(await auditoria(), []);
});

test('corrección: la diferencia queda como historia de su versión; no se confirma en otra ni se traslada sola; se reevalúa en la vigente', async () => {
  const {orderId} = await capturarOrden(http, S.recepcion, {variant: CARILLA, patient: `Paciente corrección D20 ${sufijo} · SINTÉTICO`});
  await procesar(orderId);
  const w = (await owner.query('SELECT id FROM works WHERE laboratory_id=$1 AND order_id=$2', [lab, orderId])).rows[0];
  const o = {orderId, workId: w.id, variant: CARILLA};
  // Antes de producción se registra un consumo cero «no fue necesario» (→ revisión técnica).
  let r = await aceptar(S.coordinador, o, PORC, {cause: 'no_necesario', reason: 'No se requerirá opaco (prueba)', expected_pending: '2'});
  assert.equal(r.body.status, 'en_revision', JSON.stringify(r.body));
  const dif = r.body.difference_id;
  // La orden se devuelve y se corrige (cantidad 2): versión nueva del trabajo y demanda nueva.
  const d = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`)).body;
  r = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/revision`, {expected_revision: d.revision, observations: 'Cantidad por corregir (prueba)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await corregirCantidad(o, '2');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await aceptar(S.coordinador, o, PORC, {cause: 'no_necesario', reason: 'x', expected_pending: '4'});
  assert.equal(r.body.code, 'DEMANDA_PENDIENTE', 'con la demanda corregida sin procesar no se acepta');
  await procesar(orderId);
  // La de la versión anterior no se confirma en la vigente ni cuenta en ella.
  r = await revisar(S.calidad, dif, {result: 'confirmada', note: 'x'});
  assert.deepEqual([r.status, r.body.code], [409, 'VERSION_DISTINTA']);
  let l = await linea(o, PORC);
  assert.deepEqual([l.line.estimated, l.line.accepted, l.line.pending, l.line.work_revision], ['4.0000', '0.0000', '4.0000', '2']);
  assert.deepEqual([l.differences[0].vigente, l.differences[0].status, l.differences[0].work_revision], [false, 'en_revision', '1']);
  r = await revisar(S.calidad, dif, {result: 'no_confirmada', reason_code: 'otro', note: 'Corresponde a la versión anterior (prueba)'});
  assert.equal(r.status, 200);
  // Reevaluada en la versión vigente: registro nuevo ligado al anterior.
  r = await aceptar(S.coordinador, o, PORC, {cause: 'no_necesario', reason: 'Tampoco se requiere en la cantidad corregida (prueba)', expected_pending: '4',
    previous_difference_id: dif});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  l = await linea(o, PORC);
  assert.deepEqual([l.differences[0].work_revision, l.differences[0].previous?.id], ['2', dif]);
});

test('coherencia: libera solo la reserva que sobra y la disponibilidad vuelve una vez; la auditoría queda limpia', async () => {
  const lot = await recibir(PORC, '10');
  const o = await enProduccion(CARILLA);
  // Consumo directo sin surtir: aplica a la reserva del trabajo (1.5 de 2); queda 0.5 reservado.
  let r = await consumir(S.tecnico, o, lot, '1.5', {}, {warehouse: PRINCIPAL});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const reservado = async () => (await owner.query(`SELECT coalesce(sum(quantity-fulfilled),0)::numeric(14,4)::text AS q FROM stock_reservations WHERE laboratory_id=$1 AND sku_id=$2
    AND warehouse_id=$3 AND status='reservada'`, [lab, await sku(PORC), PRINCIPAL])).rows[0].q;
  const antes = await reservado();
  r = await aceptar(S.coordinador, o, PORC, {cause: 'menor_consumo', reason: 'Menor consumo (prueba)', expected_pending: '0.5'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.deepEqual([r.body.reservation_released.quantity, r.body.reservation_released.previous_status], ['0.5000', 'reservada']);
  const despues = await reservado();
  assert.equal((Number(antes) - Number(despues)).toFixed(4), '0.5000', 'deja de comprometer exactamente lo que sobraba');
  assert.equal((await owner.query("SELECT status FROM stock_reservations WHERE laboratory_id=$1 AND id=$2", [lab, r.body.reservation_released.reservation_id])).rows[0].status,
    'cancelada');
  // La lista de diferencias y su CSV ven la línea con sus tres cantidades.
  const lista = (await http.get(S.tecnico, `/api/v1/inventario/diferencias?estado=aceptadas&work_id=${o.workId}`)).body;
  assert.deepEqual(lista.items.map(x => [x.sku.code, x.estimated, x.real, x.accepted, x.pending]), [[PORC, '2.0000', '1.5000', '0.5000', '0.0000']]);
  assert.deepEqual(lista.permissions, {aceptar: false, revisar: false});
  assert.deepEqual(await auditoria(), []);
});

// ── Fase 15: consumo posterior a una aceptación, custodia por línea, límites de D20 y correcciones ──────────────────────────
const PUENTE = 'Puente metal-cerámica · EJEMPLO';
const reservasDe = async (o, code) => (await owner.query(`SELECT status,quantity::text AS quantity,fulfilled::text AS fulfilled FROM stock_reservations
  WHERE laboratory_id=$1 AND work_id=$2 AND sku_id=$3 ORDER BY created_at,id`, [lab, o.workId, await sku(code)])).rows;
const cargos = async o => (await owner.query(`SELECT coalesce(sum(quantity),0)::numeric(14,4)::text AS cantidad,coalesce(sum(quantity*unit_cost),0)::numeric(14,2)::text AS costo
  FROM inventory_material_charges($1,'promedio_ponderado',$2)`, [lab, o.workId])).rows[0];

test('consumo posterior a una aceptación (estimado 10, consumido 8, aceptado 2, después 1): aceptado vigente y cobertura duplicada visibles en la línea, reservas, costos, reportes y auditoría', async () => {
  const o = await enProduccion(PUENTE);
  const lot = await recibir(PORC, '30');
  await surtir(o, PORC, lot, '8');
  assert.equal((await consumir(S.tecnico, o, lot, '8')).status, 201);
  let r = await aceptar(S.coordinador, o, PORC, {cause: 'menor_consumo', reason: 'Capas más delgadas que lo estimado (prueba)', expected_pending: '2'});
  assert.deepEqual([r.status, r.body.status], [201, 'aceptada'], JSON.stringify(r.body));
  const folioDif = r.body.folio;
  let l = await linea(o, PORC);
  assert.deepEqual([l.line.estimated, l.line.real, l.line.accepted, l.line.accepted_effective, l.line.duplicated, l.line.pending, l.line.excess, l.line.status],
    ['10.0000', '8.0000', '2.0000', '2.0000', '0.0000', '0.0000', '0.0000', 'aceptada']);
  const reservasAntes = await reservasDe(o, PORC);
  const cargosAntes = await cargos(o);
  assert.equal(cargosAntes.cantidad, '8.0000', 'la aceptación no carga nada: solo los 8 consumidos');
  // Consumo posterior de 1 g: no supera el estimado (9 de 10), pero cubre lo aceptado. Sin constancia no se registra.
  r = await consumir(S.tecnico, o, lot, '1', {}, {warehouse: PRINCIPAL});
  assert.deepEqual([r.status, r.body.code], [409, 'CUBRE_DIFERENCIA_ACEPTADA'], JSON.stringify(r.body));
  assert.ok(r.body.message.includes(folioDif));
  r = await consumir(S.tecnico, o, lot, '1', {acknowledge_accepted_difference: true}, {warehouse: PRINCIPAL});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.deepEqual([r.body.lines[0].excess_quantity, r.body.lines[0].covered_accepted_quantity, r.body.lines[0].applied_to_reservation], ['0.0000', '1.0000', '0.0000'],
    'no es exceso; cubre 1 g de lo aceptado; no toma reserva (salió de existencia libre)');
  l = await linea(o, PORC);
  assert.deepEqual([l.line.estimated, l.line.real, l.line.accepted, l.line.accepted_effective, l.line.duplicated, l.line.pending, l.line.excess, l.line.status],
    ['10.0000', '9.0000', '2.0000', '1.0000', '1.0000', '0.0000', '0.0000', 'cobertura_duplicada']);
  assert.equal(l.differences[0].status, 'aceptada', 'la diferencia no cambia: es historia');
  assert.equal(l.differences[0].quantity, '2.0000');
  assert.deepEqual(l.consumptions.map(co => [co.quantity, co.covered_accepted_quantity]), [['8.0000', '0.0000'], ['1.0000', '1.0000']]);
  // Reservas: ninguna se reabre ni se crea; costos: el real (9 g), sin cargos ficticios.
  assert.deepEqual(await reservasDe(o, PORC), reservasAntes);
  assert.equal((await cargos(o)).cantidad, '9.0000');
  // Reportes: la cobertura duplicada se lista con su aceptado y su parte vigente; el consumo no aparece como superior.
  const rep = (await http.get(S.coordinador, '/api/v1/inventario/reportes')).body;
  const fila = rep.diferencias.cobertura_duplicada.find(x => x.folio === l.line.folio && x.sku_code === PORC);
  assert.deepEqual([fila.accepted, fila.accepted_effective, fila.duplicated], ['2.0000', '1.0000', '1.0000']);
  // Un consumo que además supera el estimado exige las dos cosas: el motivo del exceso y la constancia de lo aceptado que cubre.
  r = await consumir(S.tecnico, o, lot, '2', {acknowledge_accepted_difference: true}, {warehouse: PRINCIPAL});
  assert.deepEqual([r.status, r.body.code], [422, 'MOTIVO_EXCESO_REQUERIDO']);
  r = await consumir(S.tecnico, o, lot, '2', {excess_reason_code: 'repeticion'}, {warehouse: PRINCIPAL});
  assert.deepEqual([r.status, r.body.code], [409, 'CUBRE_DIFERENCIA_ACEPTADA'], 'el motivo del exceso no oculta la cobertura duplicada');
  r = await consumir(S.tecnico, o, lot, '2', {excess_reason_code: 'repeticion', acknowledge_accepted_difference: true}, {warehouse: PRINCIPAL});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.deepEqual([r.body.lines[0].excess_quantity, r.body.lines[0].excess_reason_code, r.body.lines[0].covered_accepted_quantity], ['1.0000', 'repeticion', '1.0000']);
  l = await linea(o, PORC);
  assert.deepEqual([l.line.real, l.line.accepted, l.line.accepted_effective, l.line.duplicated, l.line.pending, l.line.excess], ['11.0000', '2.0000', '0.0000', '2.0000', '0.0000', '1.0000']);
  assert.deepEqual(await auditoria(), [], 'exceso con motivo y cobertura con constancia: sin errores');
  assert.ok((await avisos()).some(x => x.startsWith('COBERTURA_DUPLICADA:') && x.includes(l.line.folio)));
});

test('custodia por línea: la de otra línea del trabajo no impide aceptar; la del material sustituto sí; el control del trabajo no cambia', async () => {
  const COCR = 'SKU-COCR';
  const porc = await recibir(PORC, '20'), cocr = await recibir(COCR, '20');
  // La porcelana se resolvió (5 entregados y consumidos); el CoCr de la misma corona sigue entregado sin consumir.
  const o = await enProduccion(CORONA_MC);
  await surtir(o, PORC, porc, '5');
  await surtir(o, COCR, cocr, '3');
  assert.equal((await consumir(S.tecnico, o, porc, '5')).status, 201);
  let r = await aceptar(S.coordinador, o, PORC, {cause: 'menor_consumo', reason: 'Capa de opaco más delgada (prueba)', expected_pending: '1'});
  assert.deepEqual([r.status, r.body.status], [201, 'aceptada'], `el CoCr asignado es de otra línea: ${JSON.stringify(r.body)}`);
  const lc = await linea(o, COCR);
  assert.deepEqual([lc.line.pending, lc.line.custody.assigned], ['3.0000', '3.0000'], 'la línea del CoCr sigue con su pendiente y su custodia');
  assert.notEqual(await estadoMateriales(o), 'consumido', 'el estado de materiales del trabajo (compuerta) sigue incompleto');
  // Sustitución de la porcelana por CoCr (pareja de prueba, sin valor técnico): mientras quede CoCr entregado sin resolver en
  // el trabajo, el consumo real del material utilizado no está completo y la sustitución no se acepta.
  const o2 = await enProduccion(CORONA_MC);
  await surtir(o2, COCR, cocr, '3');
  assert.equal((await consumir(S.tecnico, o2, cocr, '1')).status, 201);
  const directo = await consumir(S.tecnico, o2, cocr, '2', {}, {warehouse: PRINCIPAL});
  assert.equal(directo.status, 201, JSON.stringify(directo.body));
  const cuerpo = {cause: 'sustitucion', reason: 'Indicación técnica (prueba)', expected_pending: '6',
    substitution: {sku_id: await sku(COCR), quantity: '2', consumption_ids: [directo.body.lines[0].consumption_id]}};
  r = await aceptar(S.coordinador, o2, PORC, cuerpo);
  assert.deepEqual([r.status, r.body.code], [409, 'CUSTODIA_POR_RESOLVER'], JSON.stringify(r.body));
  assert.match(r.body.message, /^CUSTODIA_POR_RESOLVER: SKU-COCR \(material utilizado en la sustitución\): el trabajo 1 tiene 2\.0000 g asignados/);
  assert.equal((await consumir(S.tecnico, o2, cocr, '2', {excess_reason_code: 'sustitucion'})).status, 201);
  r = await aceptar(S.coordinador, o2, PORC, cuerpo);
  assert.deepEqual([r.status, r.body.status], [201, 'en_revision'], JSON.stringify(r.body));
  assert.deepEqual(await auditoria(), []);
});

test('límites de D20: una línea atendida por una unidad abierta queda fuera (D7) y no se presenta como conciliada; la aceptación ordinaria cierra todo el pendiente', async () => {
  const ZIR = 'SKU-ZIR-DISCO', COLORANTE = 'SKU-COLORANTE';
  const o = await enProduccion('Corona de zirconio · EJEMPLO');
  const lot = await recibir(ZIR, '2');
  const produccion = (await owner.query("SELECT id FROM warehouses WHERE laboratory_id=$1 AND code='PRODUCCION'", [lab])).rows[0].id;
  const u = await http.post(S.almacen, '/api/v1/inventario/unidades-abiertas', {lot_id: lot, from_warehouse_id: PRINCIPAL, to_warehouse_id: produccion,
    machine: 'Fresadora (prueba D20)'});
  assert.equal(u.status, 201, JSON.stringify(u.body));
  const a = await http.post(S.tecnico, `/api/v1/inventario/unidades-abiertas/${u.body.open_unit_id}/atribucion`, {unit_id: o.unitId, pieces: '1'});
  assert.equal(a.status, 201, JSON.stringify(a.body));
  let l = await linea(o, ZIR);
  assert.deepEqual([l.line.open_unit, l.line.status, l.line.pending, l.line.accepted, l.line.excess, l.line.duplicated], [true, 'unidad_abierta', '0.0000', '0.0000', '0.0000', '0.0000'],
    'fuera de D20: ni pendiente, ni aceptado, ni exceso, ni cobertura; su estado no es «completa» ni «aceptada»');
  const r = await aceptar(S.coordinador, o, ZIR, {cause: 'menor_consumo', reason: 'x', expected_pending: '1'});
  assert.deepEqual([r.status, r.body.code], [409, 'LINEA_UNIDAD_ABIERTA']);
  const fuera = (await http.get(S.coordinador, `/api/v1/inventario/diferencias?estado=fuera_d20&q=${encodeURIComponent(l.line.folio)}`)).body;
  assert.ok(fuera.items.some(x => x.sku.code === ZIR && x.status === 'unidad_abierta'));
  assert.ok(fuera.excluded_lines >= 1);
  const todas = (await http.get(S.coordinador, `/api/v1/inventario/diferencias?estado=todas&q=${encodeURIComponent(l.line.folio)}`)).body;
  assert.ok(!todas.items.some(x => x.sku.code === ZIR && ['completa', 'aceptada'].includes(x.status)));
  // Aceptación ordinaria: todo el pendiente de la línea del colorante (no admite una cantidad parcial).
  l = await linea(o, COLORANTE);
  assert.equal(l.line.pending, '0.2000');
  const parcial = await aceptar(S.coordinador, o, COLORANTE, {cause: 'no_necesario', reason: 'x', expected_pending: '0.1'});
  assert.deepEqual([parcial.status, parcial.body.code], [409, 'PENDIENTE_CAMBIO'], 'el pendiente esperado es el de toda la línea');
  const total = await aceptar(S.coordinador, o, COLORANTE, {cause: 'no_necesario', reason: 'Color logrado sin caracterización (prueba)', expected_pending: '0.2'});
  assert.deepEqual([total.status, total.body.quantity], [201, '0.2000']);
});

test('corrección después de una aceptación confirmada: la administrativa la conserva; la técnica o de cantidad la reevalúa, con reserva, trazabilidad y concurrencia', async () => {
  const confirmada = async paciente => {
    const o = await devueltaParaCorregir(CARILLA, paciente, {previoAD1: true});
    let r = await aceptar(S.coordinador, o, PORC, {cause: 'no_necesario', reason: 'No se requiere opaco (prueba)', expected_pending: '2'});
    assert.equal(r.body.status, 'en_revision', JSON.stringify(r.body));
    r = await revisar(S.calidad, r.body.difference_id, {result: 'confirmada', note: 'Verificado (prueba)'});
    assert.deepEqual([r.status, r.body.status, r.body.reservation_released?.quantity], [200, 'aceptada', '2.0000'], JSON.stringify(r.body));
    return {...o, difId: r.body.difference_id};
  };
  const abiertas = async o => (await reservasDe(o, PORC)).filter(x => ['reservada', 'faltante'].includes(x.status)).map(x => x.quantity);
  const contexto = async () => (await owner.query(`SELECT oc.id AS context_id,cp.customer_id FROM order_contexts oc JOIN customer_profiles cp ON cp.laboratory_id=oc.laboratory_id
    WHERE oc.laboratory_id=$1 AND oc.user_id=$2 AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND oc.customer_id IS NULL AND cp.code='CLN-001'`, [lab, S.recepcion.user])).rows[0];
  const parche = async (o, cambio) => {
    const ctx = await contexto();
    const d = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${o.orderId}`)).body;
    return http.raw(S.recepcion, {method: 'PATCH', url: `/api/v1/orders/${o.orderId}`, headers: {'idempotency-key': randomUUID(), 'x-order-context': ctx.context_id},
      payload: {contract_version: '2', customer_id: ctx.customer_id, context_id: ctx.context_id, expected_revision: d.revision, reason: 'Corrección (prueba)', ...cambio}});
  };
  const trabajo = async (o, extra) => {
    const it = (await owner.query(`SELECT i.id,i.category,i.current_version::text AS version,v.unit,v.details_schema_version FROM catalog_items i
      JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version) WHERE i.laboratory_id=$1 AND v.display_name=$2`,
    [lab, CARILLA])).rows[0];
    return {works: [{work_id: o.workId, category: it.category, catalog_item_id: it.id, catalog_item_version: it.version, quantity: '1', unit: it.unit,
      details_schema_version: it.details_schema_version, ...extra}]};
  };
  const devolverOrden = async o => {
    const d = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${o.orderId}`)).body;
    const r = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${o.orderId}/revision`, {expected_revision: d.revision, observations: 'Otra corrección (prueba)'});
    assert.equal(r.status, 200, JSON.stringify(r.body));
  };
  // a) Administrativa: cabecera y fechas. La versión del trabajo no cambia y lo aceptado sigue aplicando.
  const o = await confirmada('Paciente corrección administrativa D20');
  let r = await parche(o, {header: {patient_reference: `Paciente corregido ${sufijo} · SINTÉTICO`}});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.works, [], 'sin versión nueva de trabajo');
  const d = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${o.orderId}`)).body;
  const fecha = (await owner.query("SELECT ((clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date+40)::text AS d")).rows[0].d;
  r = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${o.orderId}/cabecera`, {expected_revision: d.revision, requested_due_date: fecha, reason: 'Cambio de fecha (prueba)',
    coverage: [{work_id: o.workId, affected: false, justification: 'Solo cambia la fecha solicitada (prueba)'}]});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  let l = await linea(o, PORC);
  assert.deepEqual([l.line.work_revision, l.line.accepted, l.line.pending, l.line.status, l.differences[0].vigente], ['1', '2.0000', '0.0000', 'aceptada', true]);
  assert.deepEqual(await abiertas(o), [], 'no se reserva de nuevo');
  // b) Técnica sin demanda nueva (instrucciones): versión 2; lo aceptado queda como historia y lo que había liberado se reserva otra vez.
  await devolverOrden(o);
  r = await parche(o, await trabajo(o, {instructions: 'Usar opaco extra en el margen (prueba)'}));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  await procesar(o.orderId, {previoAD1: true});
  l = await linea(o, PORC);
  assert.deepEqual([l.line.work_revision, l.line.accepted, l.line.pending, l.line.status], ['2', '0.0000', '2.0000', 'reevaluar']);
  assert.deepEqual([l.differences[0].vigente, l.differences[0].status], [false, 'aceptada'], 'la diferencia confirmada es historia de la versión 1');
  assert.deepEqual(await abiertas(o), ['2.0000'], 'cobertura: el pendiente reabierto vuelve a estar reservado');
  const corr = (await owner.query(`SELECT data FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2 AND action='orden_corregida' ORDER BY occurred_at DESC LIMIT 1`,
    [lab, o.orderId])).rows[0].data;
  assert.deepEqual(corr.differences_to_reevaluate.map(x => [x.sku_code, x.previous_revision, x.via, x.reserved_again]), [[PORC, '1', 'material_adicional', '2.0000']],
    'trazabilidad: la corrección registra qué diferencias se reevalúan y qué se reservó de nuevo');
  r = await aceptar(S.coordinador, o, PORC, {cause: 'no_necesario', reason: 'Se reevalúa con las instrucciones nuevas (prueba)', expected_pending: '2',
    previous_difference_id: o.difId});
  assert.deepEqual([r.status, r.body.status], [201, 'en_revision'], 'la reevaluación es una diferencia nueva ligada a la anterior');
  // c) De cantidad: demanda nueva; la reserva la hace su evento (no material adicional).
  const o2 = await confirmada('Paciente corrección de cantidad D20');
  r = await parche(o2, await trabajo(o2, {quantity: '2'}));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  await procesar(o2.orderId, {previoAD1: true});
  l = await linea(o2, PORC);
  assert.deepEqual([l.line.work_revision, l.line.estimated, l.line.accepted, l.line.pending, l.line.status], ['2', '4.0000', '0.0000', '4.0000', 'reevaluar']);
  assert.deepEqual(await abiertas(o2), ['4.0000']);
  // d) Concurrencia entre la confirmación técnica y una corrección técnica: cada orden de llegada.
  const enRevision = async paciente => {
    const x = await devueltaParaCorregir(CARILLA, paciente, {previoAD1: true});
    const a = await aceptar(S.coordinador, x, PORC, {cause: 'no_necesario', reason: 'No se requiere (prueba)', expected_pending: '2'});
    return {...x, difId: a.body.difference_id};
  };
  const o3 = await enRevision('Paciente carrera revisión 1 D20');
  const cambio3 = await trabajo(o3, {instructions: 'Instrucción nueva (prueba)'});
  let [rev, cor] = await enOrden(o3.workId, () => revisar(S.calidad, o3.difId, {result: 'confirmada', note: 'Verificado (prueba)'}), () => parche(o3, cambio3));
  assert.deepEqual([rev.status, rev.body.status, cor.status], [200, 'aceptada', 200], JSON.stringify([rev.body, cor.body]));
  await procesar(o3.orderId, {previoAD1: true});
  l = await linea(o3, PORC);
  assert.deepEqual([l.line.work_revision, l.line.accepted, l.line.pending, l.line.status], ['2', '0.0000', '2.0000', 'reevaluar']);
  assert.deepEqual(await abiertas(o3), ['2.0000']);
  const o4 = await enRevision('Paciente carrera revisión 2 D20');
  const cambio4 = await trabajo(o4, {instructions: 'Instrucción nueva (prueba)'});
  [cor, rev] = await enOrden(o4.workId, () => parche(o4, cambio4), () => revisar(S.calidad, o4.difId, {result: 'confirmada', note: 'Verificado (prueba)'}));
  assert.equal(cor.status, 200, JSON.stringify(cor.body));
  assert.deepEqual([rev.status, rev.body.code], [409, 'VERSION_DISTINTA'], JSON.stringify(rev.body));
  assert.deepEqual(await auditoria(), []);
});

test('D26 (opción 1, decidida por David el 2026-10-04): corregir solo la descripción del trabajo también reevalúa lo aceptado, con reserva y trazabilidad', async () => {
  const o = await devueltaParaCorregir(CARILLA, `Paciente D26 ${sufijo}`);
  let r = await aceptar(S.coordinador, o, PORC, {cause: 'no_necesario', reason: 'No se requiere opaco (prueba D26)', expected_pending: '2'});
  r = await revisar(S.calidad, r.body.difference_id, {result: 'confirmada', note: 'Verificado (prueba D26)'});
  assert.deepEqual([r.status, r.body.status], [200, 'aceptada'], JSON.stringify(r.body));
  const ctx = (await owner.query(`SELECT oc.id AS context_id,cp.customer_id FROM order_contexts oc JOIN customer_profiles cp ON cp.laboratory_id=oc.laboratory_id
    WHERE oc.laboratory_id=$1 AND oc.user_id=$2 AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND oc.customer_id IS NULL AND cp.code='CLN-001'`, [lab, S.recepcion.user])).rows[0];
  // AUD-06 (David, 2026-10-06): devueltaParaCorregir ya la devolvió; una orden devuelta no se devuelve otra vez (409 TRANSICION_INVALIDA).
  let d;
  const it = (await owner.query(`SELECT i.id,i.category,i.current_version::text AS version,v.unit,v.details_schema_version FROM catalog_items i
    JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version) WHERE i.laboratory_id=$1 AND v.display_name=$2`,
  [lab, CARILLA])).rows[0];
  d = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${o.orderId}`)).body;
  r = await http.raw(S.recepcion, {method: 'PATCH', url: `/api/v1/orders/${o.orderId}`, headers: {'idempotency-key': randomUUID(), 'x-order-context': ctx.context_id},
    payload: {contract_version: '2', customer_id: ctx.customer_id, context_id: ctx.context_id, expected_revision: d.revision, reason: 'Solo cambia la descripción (prueba D26)',
      works: [{work_id: o.workId, category: it.category, catalog_item_id: it.id, catalog_item_version: it.version, quantity: '1', unit: it.unit,
        details_schema_version: it.details_schema_version, description: 'Carilla de porcelana, descripción corregida (prueba D26)'}]}});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.works.length, 1, 'versión nueva del trabajo');
  await procesar(o.orderId);
  const l = await linea(o, PORC);
  assert.deepEqual([l.line.work_revision, l.line.accepted, l.line.pending, l.line.status], ['2', '0.0000', '2.0000', 'reevaluar']);
  assert.deepEqual([l.differences[0].vigente, l.differences[0].status], [false, 'aceptada'], 'la diferencia confirmada queda como historia de la versión 1');
  const abiertasD26 = async () => (await reservasDe(o, PORC)).filter(x => ['reservada', 'faltante'].includes(x.status)).map(x => x.quantity);
  assert.deepEqual(await abiertasD26(), [], 'D1: en revisión aún no compromete existencia');
  const corr = (await owner.query(`SELECT data FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2 AND action='orden_corregida' ORDER BY occurred_at DESC LIMIT 1`,
    [lab, o.orderId])).rows[0].data;
  assert.deepEqual(corr.differences_to_reevaluate.map(x => [x.sku_code, x.previous_revision]), [[PORC, '1']]);
  // D1: al aprobar se reserva lo reevaluado (lo aceptado en la versión 1 ya no descuenta).
  d = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${o.orderId}`)).body;
  const q = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${o.orderId}/cotizacion`)).body;
  r = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${o.orderId}/aprobacion`, {expected_revision: d.revision, priority: 'normal',
    committed_due_date: q.suggested_committed_due_date});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(await abiertasD26(), ['2.0000'], 'se reserva otra vez al aprobar');
  assert.deepEqual(await auditoria(), []);
});
