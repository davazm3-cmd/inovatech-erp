import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, capturarOrden, aprobarOrden, config, USERS} from './helpers.js';
import {CATALOGO_AVISOS} from '../src/avisos-catalogo.js';
import {ESTADO_EXTERNO, estadoParaClinica} from '../src/dominio/crm.js';

// Seguimiento de la etapa 5 (decisiones de David del 2026-10-08), sobre PostgreSQL real con los comandos reales y datos sintéticos:
//  · AUD-103: el retrabajo de Calidad con su no conformidad y motivo rehace una unidad lista sin produccion.supervisar; sin no
//    conformidad, y desde el tablero de Producción, sigue exigiéndola. La orden que llegó a Terminada sigue sin cancelarse.
//  · AUD-114: solo exime una no conformidad de la misma unidad, abierta y sin retrabajo; la cerrada o la ya usada da 409.
//  · AUD-104: regresar una unidad que está en un bulto abierto la saca del bulto y del envío con el motivo del regreso (custodia del
//    bulto: Logística la ve salir); en un bulto sellado o en ruta sigue el 409 (lo prueba también ordenes-estados.test.js).
//  · AUD-105: «Regresar a revisión» (T19) deja un aviso interno «Orden … regresada a revisión» con el motivo para quien revisa
//    órdenes, con su regla propia; nada a la clínica.
//  · AUD-106: la clínica ve «Devuelta», «Aceptada» y «En revisión» separados (R-188) en la captura (/orders), en su detalle y en la
//    vista previa del portal de Dentistas.
let app, http;
const S = {};
const lab = config.labId;
const L = '/api/v1/logistica';
const sufijo = randomUUID().slice(0, 6).toUpperCase();
let seq = 0;
const paciente = p => `${p} ${sufijo}-${++seq} · SINTÉTICO`;
const DA = 'dddddddd-0000-4000-8000-000000000001';

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'coordinador', 'tecnico', 'calidad', 'logistica', 'recepcion', 'direccion']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await owner.end();});

const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const uno = async (sql, params = []) => (await owner.query(sql, params)).rows[0];
const detalle = async (orderId, who = S.coordinador) => ok(await http.get(who, `/api/v1/tablero/ordenes/${orderId}`));
const unidad = async id => uno('SELECT id,code,status,node_ordinal,revision::text AS revision FROM production_units WHERE laboratory_id=$1 AND id=$2', [lab, id]);
// ¿El usuario tiene el permiso con alcance laboratorio (directo o por rol)?
const tiene = async (userId, permiso) => (await uno(`SELECT EXISTS(SELECT 1 FROM user_grants g WHERE g.laboratory_id=$1 AND g.user_id=$2 AND g.permission=$3 AND g.scope='laboratorio')
  OR EXISTS(SELECT 1 FROM user_roles ur JOIN role_permissions rp ON (rp.laboratory_id,rp.role_id)=(ur.laboratory_id,ur.role_id)
    WHERE ur.laboratory_id=$1 AND ur.user_id=$2 AND rp.permission=$3 AND rp.scope='laboratorio') AS si`, [lab, userId, permiso])).si;

// La unidad avanza hasta Calidad y Calidad la libera: queda lista en Entrega.
async function llevarALista(unitId) {
  let revision = (await unidad(unitId)).revision, r;
  for (let i = 0; i < 20; i++) {
    r = await http.post(S.tecnico, `/api/v1/produccion/unidades/${unitId}/avance`, {expected_revision: revision});
    if (r.status === 409 && r.body.code === 'CALIDAD_PENDIENTE') break;
    ok(r);
    revision = r.body.revision;
    if (r.body.station === 'calidad') break;
  }
  const checklist = ok(await http.get(S.calidad, '/api/v1/calidad/checklists')).items[0];
  r = ok(await http.post(S.calidad, `/api/v1/calidad/unidades/${unitId}/inspeccion`, {expected_revision: revision, checklist_id: checklist.id,
    checklist_version: checklist.current_version, results: checklist.items.map(x => ({item_id: x.id, ...(x.type === 'check' ? {checked: true} : {value: 'ok'})})),
    outcome: 'aprobada', materials_justification: 'Prueba de seguimiento (sin materiales)'}));
  assert.equal(r.status, 'lista');
}
// Orden capturada por Recepción, aprobada e incorporada, con `listas` de sus unidades listas y las demás en flujo.
async function ordenEnProduccion({trabajos = 1, listas = 0} = {}) {
  const o = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-003', patient: paciente('Paciente seguimiento'),
    works: Array.from({length: trabajos}, () => ({variant: 'Rebase de prótesis · EJEMPLO'}))});
  await aprobarOrden(http, S.coordinador, o.orderId, {incorporar: true});
  const units = (await owner.query('SELECT id,code FROM production_units WHERE laboratory_id=$1 AND order_id=$2 ORDER BY unit_number', [lab, o.orderId])).rows;
  for (const u of units.slice(0, listas)) await llevarALista(u.id);
  return {orderId: o.orderId, units};
}
const envio = async id => ok(await http.get(S.logistica, `${L}/envios/${id}`));
// Envío con las unidades y su bulto abierto con la receta completa (listo para sellar).
async function enBultoAbierto(unitIds) {
  const cr = ok(await http.post(S.logistica, `${L}/envios`, {unit_ids: unitIds}), 201);
  let pkg = (await envio(cr.shipment_id)).packages[0];
  for (const item of pkg.checklist.filter(x => x.required)) {
    ok(await http.post(S.logistica, `${L}/bultos/${pkg.id}/receta`, {expected_revision: pkg.revision, item_id: item.id, hecho: true}));
    pkg = (await envio(cr.shipment_id)).packages[0];
  }
  return {shipmentId: cr.shipment_id, shipmentCode: cr.shipment_code, pkg};
}
const partida = async unitId => uno(`SELECT su.id,su.removed_at IS NOT NULL AS fuera,su.remove_reason,su.package_id FROM logistics_shipment_units su
  WHERE su.laboratory_id=$1 AND su.unit_id=$2 ORDER BY su.added_at DESC LIMIT 1`, [lab, unitId]);
const custodia = async packageId => (await owner.query(`SELECT type,detail,data FROM logistics_custody_events WHERE laboratory_id=$1 AND package_id=$2 ORDER BY seq`,
  [lab, packageId])).rows;
const unidadesDelEnvio = async shipmentId => (await uno(`SELECT coalesce(array_agg(pu.code ORDER BY pu.unit_number),'{}') AS u FROM logistics_shipment_units su
  JOIN production_units pu ON (pu.laboratory_id,pu.id)=(su.laboratory_id,su.unit_id) WHERE su.laboratory_id=$1 AND su.shipment_id=$2 AND su.removed_at IS NULL`,
[lab, shipmentId])).u;
const revisionEnvio = async id => (await uno('SELECT revision::text AS r FROM logistics_shipments WHERE laboratory_id=$1 AND id=$2', [lab, id])).r;
const regresar = (who, unitId, revision, extra = {}) => http.post(who, `/api/v1/produccion/unidades/${unitId}/regreso`,
  {expected_revision: revision, to_node: 1, tipo: 'retorno-operativo', causa: 'Ajuste de oclusión (prueba)', ...extra});
const registrarNc = async (unitId, description = 'Contacto proximal abierto (prueba) · SINTÉTICO') =>
  ok(await http.post(S.calidad, '/api/v1/calidad/no-conformidades', {unit_id: unitId, severity: 'mayor', description}), 201);
const retrabajo = async (who, unitId, extra = {}) => http.post(who, '/api/v1/calidad/retrabajos', {unit_id: unitId, expected_revision: (await unidad(unitId)).revision,
  origin: 'no-conformidad', reason: 'Rehacer el contacto proximal (prueba)', to_node: 1, ...extra});
const cancelar = async orderId => http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cancelacion`,
  {expected_revision: (await detalle(orderId)).revision, reason: 'El dentista canceló el caso (prueba)'});

// ── AUD-103 ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
test('AUD-103: Calidad rehace una unidad lista con su no conformidad y motivo sin produccion.supervisar; la orden que llegó a Terminada sigue sin cancelarse', async () => {
  assert.equal(await tiene(USERS.calidad, 'produccion.supervisar'), false, 'Calidad no supervisa producción');
  const o = await ordenEnProduccion({listas: 1});
  const u = o.units[0];
  assert.ok((await detalle(o.orderId)).terminated_at, 'la orden llegó a Terminada');
  const nc = await registrarNc(u.id);
  const r = ok(await retrabajo(S.calidad, u.id, {nonconformity_id: nc.nc_id}), 201);
  assert.match(r.rework_code, /\S/);
  assert.deepEqual(r.shipments, [], 'no estaba en ningún envío');
  const x = await unidad(u.id);
  assert.deepEqual([x.status, x.node_ordinal], ['en_flujo', 1]);
  const rw = await uno('SELECT nonconformity_id,origin,reason,status FROM reworks WHERE laboratory_id=$1 AND unit_id=$2', [lab, u.id]);
  assert.deepEqual(rw, {nonconformity_id: nc.nc_id, origin: 'no-conformidad', reason: 'Rehacer el contacto proximal (prueba)', status: 'en_proceso'});
  const bit = await uno("SELECT data FROM audit_entries WHERE laboratory_id=$1 AND action='retrabajo_creado' AND operation_id=(SELECT operation_id FROM reworks WHERE laboratory_id=$1 AND unit_id=$2)",
    [lab, u.id]);
  assert.equal(bit.data.nonconformity_id, nc.nc_id, 'la bitácora nombra la no conformidad que lo justifica');
  // La marca de Terminada (072) se mantiene: la orden no se cancela aunque vuelva a producción.
  const d = await detalle(o.orderId);
  assert.deepEqual([d.estado_general, d.puede.cancelar], ['en-proceso', false]);
  assert.ok(d.terminated_at);
  const c = await cancelar(o.orderId);
  assert.deepEqual([c.status, c.body.code], [409, 'ORDEN_TERMINADA'], JSON.stringify(c.body));
});

test('AUD-103 (negativos): sin no conformidad Calidad no rehace una unidad lista; con la de otra unidad, 422; desde el tablero sigue exigiéndose supervisión', async () => {
  const o = await ordenEnProduccion({trabajos: 2, listas: 2});
  const [u, otra] = o.units;
  const antes = await unidad(u.id);
  // Sin no conformidad: 403, con el mensaje que dice qué falta; nada cambia.
  let r = await retrabajo(S.calidad, u.id, {origin: 'inspeccion'});
  assert.deepEqual([r.status, r.body.code], [403, 'NO_AUTORIZADO'], JSON.stringify(r.body));
  assert.match(r.body.message, /no conformidad o supervisión de producción/);
  assert.deepEqual(await unidad(u.id), antes);
  // La no conformidad de otra unidad no sirve: 422 y nada cambia.
  const ncOtra = await registrarNc(otra.id);
  r = await retrabajo(S.calidad, u.id, {nonconformity_id: ncOtra.nc_id});
  assert.deepEqual([r.status, r.body.code], [422, 'DATOS_INVALIDOS'], JSON.stringify(r.body));
  assert.deepEqual(await unidad(u.id), antes);
  // Desde el tablero de Producción: sin supervisión (técnico), 403 aunque la unidad tenga no conformidad; con supervisión, pasa.
  await registrarNc(u.id);
  r = await regresar(S.tecnico, u.id, antes.revision, {tipo: 'retrabajo'});
  assert.deepEqual([r.status, r.body.code], [403, 'NO_AUTORIZADO'], JSON.stringify(r.body));
  assert.match(r.body.message, /regresar UP-\d+ a una estación anterior exige supervisión de producción/);
  assert.deepEqual(await unidad(u.id), antes);
  ok(await regresar(S.coordinador, u.id, antes.revision));
  assert.equal((await unidad(u.id)).status, 'en_flujo');
  assert.equal((await uno('SELECT count(*)::int AS n FROM reworks WHERE laboratory_id=$1 AND unit_id=$2', [lab, u.id])).n, 0, 'los rechazos no abren retrabajos');
});

// ── AUD-114 ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Solo exime de supervisión una no conformidad de la misma unidad, abierta (abierta o en revisión) y sin retrabajo; la cerrada o
// la que ya tiene su retrabajo da 409 con la explicación, también a quien supervisa producción.
const ncRevision = async id => (await uno('SELECT revision::text AS r FROM nonconformities WHERE laboratory_id=$1 AND id=$2', [lab, id])).r;
const estadoNc = async (id, status, extra = {}) => ok(await http.post(S.calidad, `/api/v1/calidad/no-conformidades/${id}/estado`,
  {expected_revision: await ncRevision(id), status, ...extra}));
const retrabajosDe = async unitId => (await uno('SELECT count(*)::int AS n FROM reworks WHERE laboratory_id=$1 AND unit_id=$2', [lab, unitId])).n;

test('AUD-114: una no conformidad en revisión (no cerrada) y sin retrabajo también exime de supervisión', async () => {
  const o = await ordenEnProduccion({listas: 1});
  const u = o.units[0];
  const nc = await registrarNc(u.id);
  await estadoNc(nc.nc_id, 'en_revision');
  const r = ok(await retrabajo(S.calidad, u.id, {nonconformity_id: nc.nc_id}), 201);
  assert.match(r.rework_code, /\S/);
  assert.equal((await unidad(u.id)).status, 'en_flujo');
});

test('AUD-114 (negativos): reusar una no conformidad cerrada o que ya tiene retrabajo da 409 con la explicación y nada cambia', async () => {
  assert.equal(await tiene(USERS.admin, 'produccion.supervisar'), true, 'Administración supervisa producción y crea retrabajos');
  const o = await ordenEnProduccion({trabajos: 2, listas: 2});
  const [u, v] = o.units;
  // Cerrada: 409 NC_CERRADA, a Calidad y también a quien supervisa producción; la unidad no se mueve ni se abre retrabajo.
  const cerrada = await registrarNc(u.id);
  await estadoNc(cerrada.nc_id, 'cerrada', {resolution: 'Se ajustó en Calidad (prueba) · SINTÉTICO'});
  const antes = await unidad(u.id);
  for (const who of [S.calidad, S.admin]) {
    const r = await retrabajo(who, u.id, {nonconformity_id: cerrada.nc_id});
    assert.deepEqual([r.status, r.body.code], [409, 'NC_CERRADA'], JSON.stringify(r.body));
    assert.match(r.body.message, new RegExp(`${cerrada.nc_code} está cerrada: no ampara un retrabajo nuevo`));
  }
  assert.deepEqual(await unidad(u.id), antes);
  assert.equal(await retrabajosDe(u.id), 0);
  // Ya usada: el primer retrabajo con la NC abierta pasa; la unidad vuelve a estar lista y la misma NC ya no sirve (409).
  const usada = await registrarNc(v.id);
  const primero = ok(await retrabajo(S.calidad, v.id, {nonconformity_id: usada.nc_id}), 201);
  await llevarALista(v.id);
  const lista = await unidad(v.id);
  for (const who of [S.calidad, S.admin]) {
    const r = await retrabajo(who, v.id, {nonconformity_id: usada.nc_id});
    assert.deepEqual([r.status, r.body.code], [409, 'NC_CON_RETRABAJO'], JSON.stringify(r.body));
    assert.match(r.body.message, new RegExp(`${usada.nc_code} ya tiene el retrabajo ${primero.rework_code}`));
  }
  assert.deepEqual(await unidad(v.id), lista);
  assert.equal(await retrabajosDe(v.id), 1);
  // Sin no conformidad sigue pidiendo supervisar producción (AUD-120): Calidad, 403; quien supervisa, pasa.
  let r = await retrabajo(S.calidad, v.id, {origin: 'inspeccion'});
  assert.deepEqual([r.status, r.body.code], [403, 'NO_AUTORIZADO'], JSON.stringify(r.body));
  r = ok(await retrabajo(S.admin, v.id, {origin: 'solicitud-clinica'}), 201);
  // Con una no conformidad nueva, abierta y sin retrabajo, Calidad vuelve a poder rehacerla sin supervisión.
  await llevarALista(v.id);
  const nueva = await registrarNc(v.id, 'Margen corto tras el retrabajo (prueba) · SINTÉTICO');
  ok(await retrabajo(S.calidad, v.id, {nonconformity_id: nueva.nc_id}), 201);
  assert.equal(await retrabajosDe(v.id), 3);
});

// ── AUD-104 ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
test('AUD-104: regresada desde un bulto abierto, la unidad sale del bulto y del envío con el motivo del regreso; Logística la ve salir; la otra partida se queda', async () => {
  const o = await ordenEnProduccion({trabajos: 2, listas: 2});
  const [u, queda] = o.units;
  const e = await enBultoAbierto([u.id, queda.id]);
  assert.deepEqual(await unidadesDelEnvio(e.shipmentId), [u.code, queda.code]);
  const revAntes = await revisionEnvio(e.shipmentId);
  const r = ok(await regresar(S.coordinador, u.id, (await unidad(u.id)).revision, {causa: 'Ajuste de oclusión pedido por el dentista (prueba)'}));
  assert.equal(r.status, 'en_flujo');
  assert.deepEqual(r.shipments, [{unit: u.code, shipment: e.shipmentCode, package: e.pkg.code}], 'el acuse dice de qué envío y bulto salió');
  // La partida sale con el motivo del regreso, entero; el envío cambia de revisión y conserva la otra partida.
  const p = await partida(u.id);
  assert.deepEqual([p.fuera, p.remove_reason], [true, 'Ajuste de oclusión pedido por el dentista (prueba)']);
  assert.deepEqual(await unidadesDelEnvio(e.shipmentId), [queda.code]);
  assert.notEqual(await revisionEnvio(e.shipmentId), revAntes);
  assert.equal((await partida(queda.id)).fuera, false);
  // Logística la ve salir: evento «unidad_retirada» en la custodia del bulto, con la unidad, a dónde regresó y el motivo; y el envío
  // que lee Logística ya no la lista.
  const ev = (await custodia(e.pkg.id)).filter(x => x.type === 'unidad_retirada');
  assert.equal(ev.length, 1);
  assert.match(ev[0].detail, new RegExp(`^${u.code} · regresada a .+: Ajuste de oclusión pedido por el dentista \\(prueba\\)$`));
  assert.equal(ev[0].data.unit_id, u.id);
  const vista = ok(await http.get(S.logistica, `${L}/custodia/bultos/${e.pkg.id}/eventos`)).items.filter(x => x.type === 'unidad_retirada');
  assert.equal(vista.length, 1, 'la cadena de custodia de Logística muestra la salida');
  const leido = await envio(e.shipmentId);
  assert.ok(!JSON.stringify(leido.packages).includes(u.code) && JSON.stringify(leido).includes(queda.code), 'el envío de Logística ya no la lista');
  // La orden lo cuenta en su actividad.
  const act = await uno("SELECT title,detail FROM order_events WHERE laboratory_id=$1 AND order_id=$2 AND type='logistica_retirada' AND unit_id=$3", [lab, o.orderId, u.id]);
  assert.deepEqual(act, {title: `${u.code} retirada de ${e.shipmentCode}`, detail: 'Ajuste de oclusión pedido por el dentista (prueba)'});
  // Cuando vuelve a estar lista, Logística la puede consolidar otra vez (ya no está en ningún envío).
  await llevarALista(u.id);
  const nuevo = ok(await http.post(S.logistica, `${L}/envios/${e.shipmentId}/unidades`, {expected_revision: await revisionEnvio(e.shipmentId), agregar: [u.id]}));
  assert.deepEqual(nuevo.agregadas, [u.code]);
});

test('AUD-104: el retrabajo de Calidad (con su no conformidad) también saca la unidad del bulto abierto con su motivo', async () => {
  const o = await ordenEnProduccion({trabajos: 2, listas: 1});
  const u = o.units[0];
  const e = await enBultoAbierto([u.id]);
  const nc = await registrarNc(u.id);
  const r = ok(await retrabajo(S.calidad, u.id, {nonconformity_id: nc.nc_id}), 201);
  assert.deepEqual(r.shipments, [{unit: u.code, shipment: e.shipmentCode, package: e.pkg.code}]);
  const p = await partida(u.id);
  assert.deepEqual([p.fuera, p.remove_reason], [true, 'Rehacer el contacto proximal (prueba)']);
  assert.ok((await custodia(e.pkg.id)).some(x => x.type === 'unidad_retirada' && x.detail.startsWith(`${u.code} · regresada a `)));
  assert.deepEqual(await unidadesDelEnvio(e.shipmentId), []);
});

test('AUD-104 (negativo): en un bulto sellado sigue el 409 y la partida no sale; una unidad en flujo sin envío se regresa sin tocar Logística', async () => {
  const o = await ordenEnProduccion({trabajos: 2, listas: 1});
  const [u, enFlujo] = o.units;
  const e = await enBultoAbierto([u.id]);
  ok(await http.post(S.logistica, `${L}/bultos/${e.pkg.id}/sello`, {expected_revision: e.pkg.revision, seal_number: `S104-${randomUUID().slice(0, 6)}`}));
  const antes = await unidad(u.id);
  const revAntes = await revisionEnvio(e.shipmentId);
  let r = await regresar(S.coordinador, u.id, antes.revision);
  assert.deepEqual([r.status, r.body.code], [409, 'BULTO_SELLADO'], JSON.stringify(r.body));
  const nc = await registrarNc(u.id);
  r = await retrabajo(S.calidad, u.id, {nonconformity_id: nc.nc_id});
  assert.deepEqual([r.status, r.body.code], [409, 'BULTO_SELLADO'], JSON.stringify(r.body));
  assert.deepEqual(await unidad(u.id), antes);
  assert.equal((await partida(u.id)).fuera, false, 'la partida sigue en el bulto sellado');
  assert.equal(await revisionEnvio(e.shipmentId), revAntes);
  assert.ok(!(await custodia(e.pkg.id)).some(x => x.type === 'unidad_retirada'));
  // Sin envío: el regreso de siempre, sin partidas ni eventos de Logística.
  let x = await unidad(enFlujo.id);
  ok(await http.post(S.tecnico, `/api/v1/produccion/unidades/${enFlujo.id}/avance`, {expected_revision: x.revision}));
  x = await unidad(enFlujo.id);
  const rr = ok(await regresar(S.coordinador, enFlujo.id, x.revision)); // CX-04: todo regreso exige supervisar
  assert.deepEqual(rr.shipments, []);
  assert.equal(await uno("SELECT 1 AS si FROM order_events WHERE laboratory_id=$1 AND unit_id=$2 AND type='logistica_retirada'", [lab, enFlujo.id]), undefined);
});

// ── AUD-105 ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
const devolver = async orderId => ok(await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/revision`, {expected_revision: (await detalle(orderId)).revision,
  observations: 'Falta el color (prueba) · SINTÉTICO'}));
const regresarRevision = async (orderId, reason = 'Se devolvió por error (prueba) · SINTÉTICO') =>
  http.post(S.admin, `/api/v1/tablero/ordenes/${orderId}/regreso-revision`, {expected_revision: (await detalle(orderId)).revision, reason});
const avisosDe = async orderId => (await owner.query(`SELECT kind,module,severity,title,body,audience_permission,audience_user_id FROM notifications
  WHERE laboratory_id=$1 AND entity='orden' AND entity_id=$2 AND kind='orden.regresada_revision'`, [lab, orderId])).rows;
const panel = async (who, orderId) => {
  const r = await http.get(who, '/api/v1/avisos?limit=100');
  if (r.status === 403) return [];
  return ok(r).items.filter(x => x.entity_id === orderId && x.kind === 'orden.regresada_revision');
};

test('AUD-105: «Regresar a revisión» avisa a quien revisa órdenes «Orden … regresada a revisión» con el motivo; regla propia de fábrica; nada a la clínica', async () => {
  assert.deepEqual(CATALOGO_AVISOS['orden.regresada_revision'], {audiencia: 'ordenes.revisar'});
  const regla = await uno("SELECT panel,email,audience_permission FROM notification_rules WHERE laboratory_id=$1 AND kind='orden.regresada_revision'", [lab]);
  assert.deepEqual(regla, {panel: true, email: false, audience_permission: 'ordenes.revisar'}, 'su regla de fábrica (semilla desde el catálogo)');
  const A = await uno("SELECT user_id,id AS context_id,customer_id FROM order_contexts WHERE laboratory_id=$1 AND kind='independent_dentist' AND dentist_id=$2 AND active",
    [lab, DA]);
  S.dA = await sesion(A.user_id);
  const o = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-001', patient: paciente('Paciente aviso T19')});
  const folio = (await detalle(o.orderId)).folio;
  await devolver(o.orderId);
  ok(await regresarRevision(o.orderId, 'Las observaciones eran de otra orden (prueba) · SINTÉTICO'));
  assert.deepEqual(await avisosDe(o.orderId), [{kind: 'orden.regresada_revision', module: 'orden', severity: 'info', title: `Orden ${folio} regresada a revisión`,
    body: 'Las observaciones eran de otra orden (prueba) · SINTÉTICO', audience_permission: 'ordenes.revisar', audience_user_id: null}]);
  // Lo ve en su panel quien revisa órdenes (Coordinación); no quien no las revisa (Técnico) ni la clínica (dentista independiente).
  assert.equal(await tiene(USERS.coordinador, 'ordenes.revisar'), true);
  assert.equal((await panel(S.coordinador, o.orderId)).length, 1);
  assert.equal(await tiene(USERS.tecnico, 'ordenes.revisar'), false);
  assert.deepEqual(await panel(S.tecnico, o.orderId), []);
  assert.deepEqual(await panel(S.dA, o.orderId), [], 'nada a la clínica');
});

test('AUD-105 (negativos): un regreso rechazado no avisa; con la regla del tipo apagada no se registra el aviso', async () => {
  const o = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-001', patient: paciente('Paciente aviso T19 negativo')});
  // En revisión (no devuelta): 409 y sin aviso.
  const r = await regresarRevision(o.orderId);
  assert.deepEqual([r.status, r.body.code], [409, 'TRANSICION_INVALIDA'], JSON.stringify(r.body));
  assert.deepEqual(await avisosDe(o.orderId), []);
  // Regla propia: apagada en Configuración › Avisos, el regreso pasa sin aviso; se restituye al terminar.
  const cur = await uno("SELECT revision::text AS revision,panel,email,audience_permission FROM notification_rules WHERE laboratory_id=$1 AND kind='orden.regresada_revision'", [lab]);
  ok(await http.post(S.admin, '/api/v1/configuracion/avisos/reglas/orden.regresada_revision', {expected_revision: cur.revision, panel: false, email: false,
    audience_permission: cur.audience_permission}));
  try {
    await devolver(o.orderId);
    ok(await regresarRevision(o.orderId));
    assert.deepEqual(await avisosDe(o.orderId), []);
    assert.equal((await detalle(o.orderId)).review_status, 'en_revision', 'el regreso sí ocurrió');
  } finally {
    const ahora = await uno("SELECT revision::text AS revision FROM notification_rules WHERE laboratory_id=$1 AND kind='orden.regresada_revision'", [lab]);
    ok(await http.post(S.admin, '/api/v1/configuracion/avisos/reglas/orden.regresada_revision', {expected_revision: ahora.revision, panel: cur.panel, email: cur.email,
      audience_permission: cur.audience_permission}));
  }
});

// ── AUD-106 ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
test('AUD-106: estadoParaClinica separa «Devuelta», «Aceptada» y «En revisión» (R-188); un estado general desconocido es un error', () => {
  assert.equal(estadoParaClinica('en-revision', 'en_revision'), 'en_revision');
  assert.equal(estadoParaClinica('en-revision', 'requiere_correccion'), 'devuelta');
  assert.equal(estadoParaClinica('aprobada', 'revisada_conforme'), 'aceptada');
  assert.equal(estadoParaClinica('en-proceso', 'revisada_conforme'), 'en_produccion');
  assert.equal(estadoParaClinica('cancelada', 'requiere_correccion'), 'cancelada', 'una devuelta cancelada es cancelada');
  assert.equal(ESTADO_EXTERNO.aprobada, 'aceptada');
  assert.throws(() => estadoParaClinica('desconocido', 'en_revision'), /estado general desconocido/);
});

test('AUD-106: la clínica ve «Devuelta», «Aceptada» y «En revisión» separados en la captura, en su detalle y en la vista previa del portal de Dentistas', async () => {
  // Una clínica en la que captura Recepción, con el portal mostrando órdenes e historial (se restituye al terminar).
  const cli = await uno(`SELECT cu.id,cp.code,oc.id AS context_id FROM order_contexts oc JOIN customers cu ON cu.laboratory_id=oc.laboratory_id
    JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(cu.laboratory_id,cu.id)
    JOIN customer_portal_settings ps ON (ps.laboratory_id,ps.customer_id)=(cu.laboratory_id,cu.id)
    WHERE oc.laboratory_id=$1 AND oc.user_id=$2 AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND oc.customer_id IS NULL AND cu.kind='clinic' ORDER BY cp.code LIMIT 1`, [lab, USERS.recepcion]);
  assert.ok(cli, 'la semilla tiene una clínica en la que captura Recepción');
  const det = ok(await http.get(S.recepcion, `/api/v1/dentistas/clientes/${cli.id}`));
  const configurar = async (visibilidad, revision) => ok(await http.post(S.recepcion, `/api/v1/dentistas/clientes/${cli.id}/portal/configuracion`, {expected_revision: revision,
    visibilidad, quien_crea: det.portal.quien_crea, quien_aprueba: det.portal.quien_aprueba, responsable_id: det.portal.responsable_id}));
  await configurar([...new Set([...(det.portal.visibilidad ?? []), 'ordenes', 'historial'])], det.portal.revision);
  const captura = async orderId => ok(await http.raw(S.recepcion, {url: `/api/v1/orders/${orderId}`, headers: {'x-order-context': cli.context_id}})).aggregate_state;
  const lista = async orderId => {
    let cursor = null, item;
    do {
      const b = ok(await http.raw(S.recepcion, {url: `/api/v1/orders?limit=100${cursor ? `&cursor=${cursor}` : ''}`, headers: {'x-order-context': cli.context_id}}));
      item = b.items.find(x => x.order_id === orderId); cursor = b.next_cursor;
    } while (!item && cursor);
    return item?.aggregate_state;
  };
  const portal = async orderId => ok(await http.get(S.direccion, `/api/v1/dentistas/clientes/${cli.id}/portal`)).ordenes.find(x => x.order_id === orderId)?.estado_externo;
  const comparar = async (orderId, esperado, tablero, portalEsperado = esperado) => {
    assert.equal((await detalle(orderId)).estado_general, tablero, 'el tablero no cambia');
    assert.deepEqual({captura: await captura(orderId), lista: await lista(orderId), portal: await portal(orderId)},
      {captura: esperado, lista: esperado, portal: portalEsperado === null ? undefined : portalEsperado}, `${esperado} (tablero ${tablero})`);
  };
  try {
    const o = await capturarOrden(http, S.recepcion, {customerCode: cli.code, patient: paciente('Paciente estados clínica')});
    // En revisión mientras se revisa (negativo de «Devuelta»).
    await comparar(o.orderId, 'en_revision', 'en-revision');
    // Devuelta con observaciones: «Devuelta», no «En revisión».
    await devolver(o.orderId);
    await comparar(o.orderId, 'devuelta', 'en-revision');
    // Regresada a revisión (T19): otra vez «En revisión».
    ok(await regresarRevision(o.orderId));
    await comparar(o.orderId, 'en_revision', 'en-revision');
    // Aprobada sin producción: «Aceptada», no «En revisión»; ya en producción, «En producción».
    await aprobarOrden(http, S.coordinador, o.orderId);
    await comparar(o.orderId, 'aceptada', 'aprobada');
    const inc = await detalle(o.orderId);
    ok(await http.post(S.coordinador, `/api/v1/tablero/ordenes/${o.orderId}/incorporacion`, {expected_revision: inc.revision}));
    await comparar(o.orderId, 'en_produccion', 'en-proceso');
    // Una devuelta que se cancela: «Cancelada», no «Devuelta».
    const b = await capturarOrden(http, S.recepcion, {customerCode: cli.code, patient: paciente('Paciente devuelta cancelada')});
    await devolver(b.orderId);
    await comparar(b.orderId, 'devuelta', 'en-revision');
    ok(await cancelar(b.orderId));
    await comparar(b.orderId, 'cancelada', 'cancelada', null);
  } finally {
    const ahora = ok(await http.get(S.recepcion, `/api/v1/dentistas/clientes/${cli.id}`));
    await configurar(det.portal.visibilidad ?? [], ahora.portal.revision);
  }
});
