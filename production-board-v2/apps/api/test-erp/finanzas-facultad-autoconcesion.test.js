import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, config, USERS} from './helpers.js';

// AUD-09 (decisión de David del 2026-10-06; hallazgo H-101), facultades: «nadie se concede a sí mismo la facultad de pago manual,
// igual que con los roles; cada regla viene encendida. Si el laboratorio no tiene dos personas, apagarla pide motivo y queda en la
// bitácora». Delegación real (POST /api/v1/manual-payment-grants/:contextId, contexto lab_admin con payments.manual.delegate) y
// regla real (POST /api/v1/configuracion/facultades/pago-manual, guardarReglaAutoconcesionPago) sobre PostgreSQL real; la base la
// repite (073: guard_manual_grant_self). Cada prueba deja la facultad y la regla como las encontró.
let app, http;
const S = {};
const lab = config.labId;
const PERMISO = 'payments.manual.record';
const REGLA = '/api/v1/configuracion/facultades/pago-manual';
let CTX_ADMIN, REC;
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'finanzas', 'direccion']) S[u] = await sesion(u);
  CTX_ADMIN = (await owner.query("SELECT id FROM order_contexts WHERE laboratory_id=$1 AND user_id=$2 AND kind='lab_admin'", [lab, USERS.admin])).rows[0].id;
  REC = (await owner.query(`SELECT oc.id FROM order_contexts oc JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(oc.laboratory_id,oc.customer_id)
    WHERE oc.laboratory_id=$1 AND oc.user_id=$2 AND oc.kind='lab_staff' AND cp.code='CLN-002'`, [lab, USERS.recepcion])).rows[0].id;
});
after(async () => {await app.close(); await owner.end();});

const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const conCtx = () => ({extraHeaders: {'x-order-context': CTX_ADMIN}});
const lista = async () => {
  const r = await http.raw(S.admin, {method: 'GET', url: '/api/v1/manual-payment-grants', headers: {'x-order-context': CTX_ADMIN}});
  return ok(r);
};
const estado = async id => (await lista()).items.find(i => i.context_id === id);
const cambiar = async (id, enabled, opciones = {}) => {
  const e = await estado(id);
  return http.post(S.admin, `/api/v1/manual-payment-grants/${id}`, {contract_version: '1', permission: PERMISO, enabled, expected_revision: e.revision},
    {...conCtx(), ...opciones});
};
const eventos = async id => (await owner.query('SELECT count(*)::int AS n FROM manual_payment_grant_events WHERE laboratory_id=$1 AND target_context_id=$2', [lab, id])).rows[0].n;
const concedida = async id => (await owner.query('SELECT 1 FROM order_context_grants WHERE laboratory_id=$1 AND context_id=$2 AND permission=$3', [lab, id, PERMISO])).rowCount === 1;
const regla = async (who = S.admin) => ok(await http.get(who, REGLA));
const guardarRegla = async (activa, reason, who = S.admin, extra = {}) => http.post(who, REGLA, {expected_revision: (await regla()).revision, activa, reason, ...extra});

test('AUD-09: con la regla encendida (de fábrica), quien delega no se concede ni se retira su propia facultad; a otra persona sí', async () => {
  const r0 = await regla();
  assert.deepEqual([r0.activa, r0.revision], [true, '0'], 'sin versión guardada la regla está encendida');
  const l = await lista();
  assert.equal(l.self_grant_rule.active, true);
  const propia = l.items.find(i => i.context_id === CTX_ADMIN);
  assert.equal(propia.own, true);
  assert.equal(l.items.find(i => i.context_id === REC).own, false);
  const antes = [await eventos(CTX_ADMIN), await concedida(CTX_ADMIN), propia.revision];
  // Retirarse y concederse (las dos direcciones) se rechazan sin escribir nada.
  for (const enabled of [false, true]) {
    const r = await cambiar(CTX_ADMIN, enabled);
    assert.deepEqual([r.status, r.body.code], [403, 'AUTOCONCESION_NO_PERMITIDA'], JSON.stringify(r.body));
  }
  assert.deepEqual([await eventos(CTX_ADMIN), await concedida(CTX_ADMIN), (await estado(CTX_ADMIN)).revision], antes);
  assert.equal((await owner.query('SELECT 1 FROM manual_payment_grant_operations WHERE laboratory_id=$1 AND target_context_id=$2', [lab, CTX_ADMIN])).rowCount, 0);
  // A otra persona sí (y se deja como estaba).
  const otra = ok(await cambiar(REC, true));
  assert.equal(otra.current.enabled, true);
  ok(await cambiar(REC, false));
  // La base lo repite aunque un error futuro se saltara la revisión del comando.
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    const op = randomUUID();
    await c.query(`INSERT INTO manual_payment_grant_operations(laboratory_id,actor_id,operation_id,context_id,target_context_id,request_hash) VALUES($1,$2,$3,$4,$4,'x')`,
      [lab, USERS.admin, op, CTX_ADMIN]);
    await assert.rejects(c.query(`INSERT INTO manual_payment_grant_events(laboratory_id,actor_id,operation_id,target_context_id,before_enabled,after_enabled,revision)
      VALUES($1,$2,$3,$4,true,false,999)`, [lab, USERS.admin, op, CTX_ADMIN]), /AUTOCONCESION_NO_PERMITIDA/);
  } finally {await c.query('ROLLBACK'); c.release();}
});

test('AUD-09: apagar o encender la regla exige configuracion.gestionar, motivo y la revisión vigente', async () => {
  // Finanzas (no gestiona la configuración) y Dirección reciben 403; Finanzas tampoco la lee si no tiene configuracion.leer.
  for (const who of [S.finanzas, S.direccion]) assert.equal((await guardarRegla(false, 'Prueba AUD-09 · SINTÉTICO', who)).status, 403);
  for (const body of [{reason: ''}, {reason: '   '}, {reason: 'x'.repeat(501)}]) {
    assert.equal((await http.post(S.admin, REGLA, {expected_revision: '0', activa: false, ...body})).status, 400, JSON.stringify(body));
  }
  assert.equal((await http.post(S.admin, REGLA, {expected_revision: '0', activa: false})).status, 400, 'sin motivo');
  assert.equal((await http.post(S.admin, REGLA, {expected_revision: '0', activa: false, reason: 'x', otro: 1})).status, 400, 'sin campos extra');
  const vieja = await http.post(S.admin, REGLA, {expected_revision: '7', activa: false, reason: 'Prueba AUD-09 · SINTÉTICO'});
  assert.deepEqual([vieja.status, vieja.body.code], [409, 'REVISION_CAMBIO']);
  assert.deepEqual([(await regla()).activa, (await regla()).revision], [true, '0'], 'nada cambió');
});

test('AUD-09: apagada con motivo (bitácora), quien delega cambia su propia facultad y queda como excepción; encendida otra vez, se rechaza', async () => {
  const motivo = 'Prueba AUD-09: el laboratorio solo tiene una persona que administra · SINTÉTICO';
  const g = ok(await guardarRegla(false, motivo));
  assert.equal(g.activa, false);
  const r = await regla();
  assert.deepEqual([r.activa, r.versiones[0].reason, r.versiones[0].activa], [false, motivo, false]);
  const bit = (await owner.query(`SELECT data FROM audit_entries WHERE laboratory_id=$1 AND action='configuracion_guardada' AND data->>'scope'='facultades.pago_manual'
    ORDER BY occurred_at DESC LIMIT 1`, [lab])).rows[0];
  assert.deepEqual([bit.data.activa, bit.data.reason], [false, motivo]);
  assert.equal((await lista()).self_grant_rule.active, false);
  try {
    const original = await concedida(CTX_ADMIN);
    const cambio = ok(await cambiar(CTX_ADMIN, !original));
    assert.equal(cambio.current.enabled, !original);
    const exc = (await owner.query(`SELECT actor_id,entity_id,data FROM audit_entries WHERE laboratory_id=$1 AND action='autoconcesion_con_regla_apagada'
      ORDER BY occurred_at DESC LIMIT 1`, [lab])).rows[0];
    assert.deepEqual([exc.actor_id, exc.entity_id, exc.data.antes, exc.data.despues, exc.data.revision_regla], [USERS.admin, CTX_ADMIN, original, !original, g.revision]);
    ok(await cambiar(CTX_ADMIN, original));
    assert.equal(await concedida(CTX_ADMIN), original, 'queda como estaba');
  } finally {
    ok(await guardarRegla(true, 'Cierre de la prueba AUD-09: se vuelve a encender · SINTÉTICO'));
  }
  const final = await regla();
  assert.equal(final.activa, true);
  const r2 = await cambiar(CTX_ADMIN, false);
  assert.deepEqual([r2.status, r2.body.code], [403, 'AUTOCONCESION_NO_PERMITIDA']);
});
