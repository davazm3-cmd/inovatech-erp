import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, config, USERS} from './helpers.js';
import {CATALOGO_AVISOS} from '../src/avisos-catalogo.js';

// AUD-108 (decisión de David del 2026-10-08; AUD-02, AUD-47, H-16): «aviso "Conciliación de CJ-… reabierta" para quien concilia
// efectivo en Caja, con el motivo y quién la reabrió; con su regla propia en el catálogo de avisos; sin montos para quien no los
// ve». Sobre PostgreSQL real con los comandos reales de Logística › Caja y de Finanzas; efectivo y pagos SINTÉTICOS de la clínica de
// ejemplo CLN-004. Cada prueba deja el pago reversado (sin anticipos que otras pruebas aplicarían) y la regla como estaba.
let app, http;
const S = {};
const L = '/api/v1/logistica';
const lab = config.labId;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
const TIPO = 'logistica.conciliacion_reabierta';
const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const uno = async (sql, args = []) => (await owner.query(sql, args)).rows[0];

async function usuarioCon(nombre, permisos) {
  const uid = randomUUID(), rid = randomUUID();
  await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)', [lab, uid, `${nombre} ${sufijo} · SINTÉTICO`]);
  await owner.query('INSERT INTO roles(laboratory_id,id,label) VALUES($1,$2,$3)', [lab, rid, `${nombre} ${sufijo}`]);
  for (const p of permisos) {
    await owner.query("INSERT INTO role_permissions(id,laboratory_id,role_id,permission,scope,dentist_id) VALUES($1,$2,$3,$4,'laboratorio',NULL)", [randomUUID(), lab, rid, p]);
  }
  await owner.query('INSERT INTO user_roles(laboratory_id,user_id,role_id) VALUES($1,$2,$3)', [lab, uid, rid]);
  return sesion(uid);
}
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'finanzas', 'logistica', 'direccion']) S[u] = await sesion(u);
  // Otra persona que concilia efectivo en Caja (cobranza) y lee Finanzas, sin ver importes de órdenes ni costos.
  S.cobranza = await usuarioCon('Cobranza en Caja', ['finanzas.leer', 'finanzas.cobranza', 'logistica.leer']);
});
// Sin remanentes: la persona de cobranza de esta prueba deja de tener su rol (otras pruebas listan quién tiene cobranza).
after(async () => {
  await owner.query('DELETE FROM user_roles WHERE laboratory_id=$1 AND user_id=$2', [lab, S.cobranza.user]);
  await app.close(); await owner.end();
});

let CLIENTE, MENSAJERO, CTX;
async function datos() {
  CLIENTE ??= (await uno("SELECT customer_id FROM customer_profiles WHERE laboratory_id=$1 AND code='CLN-004'", [lab])).customer_id;
  MENSAJERO ??= (await uno("SELECT id FROM staff_members WHERE laboratory_id=$1 AND employee_code='MEN-01'", [lab])).id;
  CTX ??= (await uno("SELECT id FROM order_contexts WHERE laboratory_id=$1 AND user_id=$2 AND kind='lab_admin'", [lab, USERS.finanzas])).id;
}
const cuenta = async () => ok(await http.get(S.finanzas, `/api/v1/finanzas/cuentas/${CLIENTE}`));
const fila = async id => ok(await http.get(S.finanzas, `${L}/caja`)).items.find(i => i.id === id);
// Efectivo registrado por Logística, entregado, contado y conciliado por Finanzas con un pago en efectivo del mismo importe.
async function conciliado(amount) {
  await datos();
  const x = ok(await http.post(S.logistica, `${L}/caja`, {customer_id: CLIENTE, courier_staff_id: MENSAJERO, amount, note: `Cobro AUD-108 ${sufijo} · SINTÉTICO`}), 201);
  let it = await fila(x.custody_id);
  ok(await http.post(S.logistica, `${L}/caja/${it.id}/entrega`, {expected_revision: it.revision}));
  it = await fila(x.custody_id);
  ok(await http.post(S.finanzas, `${L}/caja/${it.id}/recepcion`, {expected_revision: it.revision, counted_amount: amount}));
  it = await fila(x.custody_id);
  const c = await cuenta();
  const p = ok(await http.post(S.finanzas, '/api/v1/finanzas/pagos', {context_id: CTX, customer_id: CLIENTE, amount, method: 'efectivo', received_on: c.hoy,
    expected_account_revision: c.revision}), 201);
  ok(await http.post(S.finanzas, `${L}/caja/${it.id}/conciliacion`, {expected_revision: it.revision, payment_id: p.payment_id}));
  return {custody: await fila(it.id), pago: p};
}
const reversar = async paymentId => ok(await http.post(S.finanzas, `/api/v1/finanzas/pagos/${paymentId}/reverso`,
  {expected_account_revision: (await cuenta()).revision, reason: `Cierre de la prueba AUD-108 ${sufijo} · SINTÉTICO`}));
// Avisos de la custodia que ve una sesión en su panel (lectura real).
const avisos = async (who, custodyId) => {
  const r = await http.get(who, '/api/v1/avisos?limit=100');
  if (r.status === 403) return [];
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.items.filter(n => n.kind === TIPO && n.entity_id === custodyId);
};

test('AUD-108: el aviso tiene su regla propia en el catálogo, para quien concilia efectivo en Caja (finanzas.cobranza), encendida de fábrica', async () => {
  assert.deepEqual(CATALOGO_AVISOS[TIPO], {audiencia: 'finanzas.cobranza'});
  const regla = await uno('SELECT panel,email,audience_permission FROM notification_rules WHERE laboratory_id=$1 AND kind=$2', [lab, TIPO]);
  assert.deepEqual(regla, {panel: true, email: false, audience_permission: 'finanzas.cobranza'});
  const listadas = ok(await http.get(S.admin, '/api/v1/configuracion/avisos/reglas')).items.map(x => x.kind);
  assert.ok(listadas.includes(TIPO), 'Configuración › Avisos la lista');
});

test('AUD-108: reabrir avisa «Conciliación de CJ-… reabierta» a quien concilia, con motivo y quién la reabrió, sin montos; no a quien la reabrió ni a quien no concilia', async () => {
  const importe = '487.35';
  const {custody, pago} = await conciliado(importe);
  const motivo = `El pago ${sufijo} se registró al cliente equivocado · SINTÉTICO`;
  const antes = (await uno('SELECT count(*)::int AS n FROM notifications WHERE laboratory_id=$1 AND kind=$2', [lab, TIPO])).n;
  const r = await http.post(S.finanzas, `${L}/caja/${custody.id}/reapertura`, {expected_revision: custody.revision, reason: motivo});
  const acuse = ok(r);
  // Idempotencia: repetir la misma operación (misma clave y cuerpo) devuelve el mismo acuse y no avisa otra vez.
  assert.deepEqual(ok(await http.post(S.finanzas, `${L}/caja/${custody.id}/reapertura`, {expected_revision: custody.revision, reason: motivo}, {key: r.key})), acuse);
  assert.equal((await uno('SELECT count(*)::int AS n FROM notifications WHERE laboratory_id=$1 AND kind=$2', [lab, TIPO])).n, antes + 1, 'un solo aviso');
  const quien = (await uno('SELECT display_name FROM users WHERE laboratory_id=$1 AND id=$2', [lab, USERS.finanzas])).display_name;
  // Otra persona con cobranza lo ve, con el folio CJ-…, el motivo, quién la reabrió y el pago desvinculado.
  const [n] = await avisos(S.cobranza, custody.id);
  assert.ok(n, 'quien concilia efectivo lo ve');
  assert.match(custody.folio, /^CJ-\d{5,}$/);
  assert.equal(n.title, `Conciliación de ${custody.folio} reabierta`);
  assert.equal(n.module, 'finanzas');
  for (const parte of [motivo, quien, pago.folio]) assert.ok(n.body.includes(parte), `el aviso dice «${parte}»: ${n.body}`);
  // Sin montos: ni el importe del efectivo ni del pago, ni signos de pesos.
  assert.ok(!n.body.includes(importe) && !n.title.includes(importe) && !/\$/.test(`${n.title} ${n.body}`), `sin montos: ${n.title} · ${n.body}`);
  // Administración (tiene cobranza) también; quien la reabrió no (ya lo sabe); Logística y Dirección (sin cobranza) no.
  assert.equal((await avisos(S.admin, custody.id)).length, 1);
  for (const who of [S.finanzas, S.logistica, S.direccion]) assert.deepEqual(await avisos(who, custody.id), []);
  await reversar(pago.payment_id);
});

test('AUD-108: con la regla apagada en Configuración › Avisos, reabrir no avisa (la bitácora sí registra la reapertura); encendida, avisa otra vez', async () => {
  const inicial = ok(await http.get(S.admin, '/api/v1/configuracion/avisos/reglas')).items.find(x => x.kind === TIPO);
  const {custody, pago} = await conciliado('12.50');
  try {
    ok(await http.post(S.admin, `/api/v1/configuracion/avisos/reglas/${TIPO}`, {expected_revision: inicial.revision, panel: false, email: false,
      audience_permission: inicial.audience_permission}));
    ok(await http.post(S.finanzas, `${L}/caja/${custody.id}/reapertura`, {expected_revision: custody.revision, reason: `Sin aviso ${sufijo} · SINTÉTICO`}));
    assert.deepEqual(await avisos(S.cobranza, custody.id), [], 'sin aviso con la regla apagada');
    assert.equal((await uno(`SELECT count(*)::int AS n FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2 AND action='conciliacion_reabierta'`, [lab, custody.id])).n, 1);
  } finally {
    const cur = ok(await http.get(S.admin, '/api/v1/configuracion/avisos/reglas')).items.find(x => x.kind === TIPO);
    ok(await http.post(S.admin, `/api/v1/configuracion/avisos/reglas/${TIPO}`, {expected_revision: cur.revision, panel: inicial.panel, email: inicial.email,
      audience_permission: inicial.audience_permission}));
  }
  await reversar(pago.payment_id);
  // Encendida otra vez: una reapertura nueva avisa.
  const otra = await conciliado('13.75');
  ok(await http.post(S.finanzas, `${L}/caja/${otra.custody.id}/reapertura`, {expected_revision: otra.custody.revision, reason: `Con aviso ${sufijo} · SINTÉTICO`}));
  assert.equal((await avisos(S.cobranza, otra.custody.id)).length, 1);
  await reversar(otra.pago.payment_id);
});

test('AUD-108: una reapertura rechazada (sin motivo o sin cobranza) no avisa', async () => {
  const {custody, pago} = await conciliado('21.00');
  assert.equal((await http.post(S.finanzas, `${L}/caja/${custody.id}/reapertura`, {expected_revision: custody.revision, reason: ' '})).status, 400);
  assert.equal((await http.post(S.logistica, `${L}/caja/${custody.id}/reapertura`, {expected_revision: custody.revision, reason: 'x'})).status, 403);
  assert.equal((await uno('SELECT count(*)::int AS n FROM notifications WHERE laboratory_id=$1 AND kind=$2 AND entity_id=$3', [lab, TIPO, custody.id])).n, 0);
  ok(await http.post(S.finanzas, `${L}/caja/${custody.id}/reapertura`, {expected_revision: custody.revision, reason: `Cierre ${sufijo} · SINTÉTICO`}));
  await reversar(pago.payment_id);
});
