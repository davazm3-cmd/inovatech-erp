import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, config, USERS} from './helpers.js';
import {ROLES} from '../src/roles-propuestos.js';

// AUD-09 (decisión de David del 2026-10-06; hallazgo H-101), facultades: «nadie se concede a sí mismo la facultad de pago manual,
// igual que con los roles; cada regla viene encendida. Si el laboratorio no tiene dos personas, apagarla pide motivo y queda en la
// bitácora». Delegación real (POST /api/v1/manual-payment-grants/:contextId, contexto lab_admin con payments.manual.delegate) y
// regla real (POST /api/v1/configuracion/facultades/pago-manual, guardarReglaAutoconcesionPago) sobre PostgreSQL real; la base la
// repite (073: guard_manual_grant_self). Cada prueba deja la facultad y la regla como las encontró.
// AUD-107 (David, 2026-10-08; migración 075): «permiso nuevo "Política de pagos manuales", como "Política de nómina" (AUD-23); solo
// con él se apaga la regla, con motivo y bitácora; de fábrica lo tiene el mismo rol que tiene "Política de nómina"; dar a una
// segunda persona la facultad de delegar sigue siendo del propietario».
let app, http;
const S = {};
const lab = config.labId;
const PERMISO = 'payments.manual.record';
const REGLA = '/api/v1/configuracion/facultades/pago-manual';
const POLITICA = 'finanzas.politica_pagos_manuales';
const sufijo = randomUUID().slice(0, 6).toUpperCase();
let CTX_ADMIN, REC;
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
  for (const u of ['admin', 'finanzas', 'lectura']) S[u] = await sesion(u);
  // AUD-107: quien gestiona la configuración sin el permiso propio, quien tiene solo el permiso propio y quien tiene los dos.
  S.gestor = await usuarioCon('Gestiona la configuración', ['configuracion.leer', 'configuracion.gestionar']);
  S.soloPolitica = await usuarioCon('Solo política de pagos manuales', ['configuracion.leer', POLITICA]);
  S.ambos = await usuarioCon('Gestiona y política de pagos manuales', ['configuracion.leer', 'configuracion.gestionar', POLITICA]);
  CTX_ADMIN = (await owner.query("SELECT id FROM order_contexts WHERE laboratory_id=$1 AND user_id=$2 AND kind='lab_admin'", [lab, USERS.admin])).rows[0].id;
  REC = (await owner.query(`SELECT oc.id FROM order_contexts oc JOIN customer_profiles cp ON cp.laboratory_id=oc.laboratory_id
    WHERE oc.laboratory_id=$1 AND oc.user_id=$2 AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND oc.customer_id IS NULL AND cp.code='CLN-002'`, [lab, USERS.recepcion])).rows[0].id;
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
  for (const who of [S.finanzas, S.lectura]) assert.equal((await guardarRegla(false, 'Prueba AUD-09 · SINTÉTICO', who)).status, 403);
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

const caps = async who => new Set((await http.get(who, '/api/v1/session')).body.lab_capabilities);

test('AUD-107: el permiso «Política de pagos manuales» existe y de fábrica lo tiene el mismo rol que «Política de nómina» (Administración); ningún rol propuesto lo trae', async () => {
  assert.ok((await owner.query('SELECT 1 FROM permissions WHERE code=$1', [POLITICA])).rowCount, 'el permiso existe');
  assert.deepEqual(Object.entries(ROLES).filter(([, r]) => r.permisos?.includes(POLITICA)).map(([k]) => k), [], 'ningún rol propuesto lo trae');
  const conPermiso = async code => (await owner.query(`SELECT r.label FROM role_permissions rp JOIN roles r ON (r.laboratory_id,r.id)=(rp.laboratory_id,rp.role_id)
    WHERE rp.laboratory_id=$1 AND rp.permission=$2 AND r.label=ANY($3::text[]) ORDER BY 1`, [lab, code, Object.values(ROLES).map(r => r.label)])).rows.map(r => r.label);
  const nomina = await conPermiso('nomina.politica');
  assert.deepEqual(nomina, [ROLES.administracion.label, ROLES.direccion.label].sort(), 'Administración y Dirección (CAP-07, David 2026-11-27)');
  // Pendiente de David: si «Política de pagos manuales» también va a Dirección; mientras tanto solo Administración.
  assert.deepEqual(await conPermiso(POLITICA), [ROLES.administracion.label], 'Política de pagos manuales: solo Administración, a la espera de David');
  assert.ok((await caps(S.admin)).has(POLITICA), 'Administración lo tiene');
  for (const who of [S.finanzas, S.lectura, S.gestor]) assert.ok(!(await caps(who)).has(POLITICA));
  // Configuración › Roles lo ofrece como permiso asignable (no protegido).
  const roles = ok(await http.get(S.admin, '/api/v1/configuracion/roles'));
  assert.deepEqual(roles.permisos.find(x => x.code === POLITICA), {code: POLITICA, protegido: false});
});

test('AUD-107: con configuracion.gestionar y sin «Política de pagos manuales» la regla no se apaga (403) y nada cambia; con los dos, se apaga con motivo y bitácora', async () => {
  const r0 = await regla(S.gestor);
  assert.deepEqual([r0.activa, r0.puede_editar, r0.apagar_exige], [true, true, {permiso: POLITICA, etiqueta: 'Política de pagos manuales', puede: false}]);
  assert.equal((await regla(S.admin)).apagar_exige.puede, true, 'Administración sí puede apagarla');
  const antes = (await regla()).revision;
  const r = await guardarRegla(false, `Prueba AUD-107 sin el permiso ${sufijo} · SINTÉTICO`, S.gestor);
  assert.deepEqual([r.status, r.body.code], [403, 'APAGAR_REGLA_NO_AUTORIZADO'], JSON.stringify(r.body));
  assert.match(r.body.message, /Política de pagos manuales/);
  // Solo el permiso propio, sin gestionar la configuración, tampoco basta.
  assert.equal((await guardarRegla(false, `Prueba AUD-107 solo política ${sufijo} · SINTÉTICO`, S.soloPolitica)).status, 403);
  assert.deepEqual([(await regla()).activa, (await regla()).revision], [true, antes], 'nada cambió');
  // Con los dos: se apaga, con motivo, versión y bitácora a nombre de quien la apagó.
  const motivo = `Prueba AUD-107: una sola persona administra la concesión ${sufijo} · SINTÉTICO`;
  try {
    const g = ok(await guardarRegla(false, motivo, S.ambos));
    assert.equal(g.activa, false);
    const v = await regla();
    assert.deepEqual([v.activa, v.versiones[0].reason, v.versiones[0].actor], [false, motivo, `Gestiona y política de pagos manuales ${sufijo} · SINTÉTICO`]);
    const bit = (await owner.query(`SELECT actor_id,data FROM audit_entries WHERE laboratory_id=$1 AND action='configuracion_guardada' AND data->>'scope'='facultades.pago_manual'
      AND operation_id=$2`, [lab, g.operation_id])).rows[0];
    assert.deepEqual([bit.actor_id, bit.data.activa, bit.data.reason], [S.ambos.user, false, motivo]);
    // Volver a guardarla apagada no la «apaga»: no exige el permiso (como AUD-23, solo cuenta pasar de encendida a apagada).
    ok(await guardarRegla(false, `Prueba AUD-107: se confirma apagada ${sufijo} · SINTÉTICO`, S.gestor));
  } finally {
    // Encenderla no exige el permiso: la enciende quien solo gestiona la configuración.
    const e = ok(await guardarRegla(true, `Cierre de la prueba AUD-107: se vuelve a encender ${sufijo} · SINTÉTICO`, S.gestor));
    assert.equal(e.activa, true);
  }
  assert.equal((await regla()).activa, true);
});

test('AUD-107: dar la facultad de delegar sigue siendo del propietario: el permiso propio no abre la concesión de pagos manuales', async () => {
  // Quien tiene «Política de pagos manuales» y gestiona la configuración no tiene un contexto con payments.manual.delegate: no lista
  // ni cambia concesiones, ni con el contexto de Administración.
  const lista = await http.raw(S.ambos, {method: 'GET', url: '/api/v1/manual-payment-grants', headers: {'x-order-context': CTX_ADMIN}});
  assert.equal(lista.status, 403, JSON.stringify(lista.body));
  const e = await estado(REC);
  const r = await http.post(S.ambos, `/api/v1/manual-payment-grants/${REC}`, {contract_version: '1', permission: PERMISO, enabled: !e.enabled, expected_revision: e.revision}, conCtx());
  assert.equal(r.status, 403, JSON.stringify(r.body));
  assert.equal(await concedida(REC), e.enabled, 'nada cambió');
  const delegan = (await owner.query(`SELECT DISTINCT c.user_id FROM order_context_grants g JOIN order_contexts c ON (c.laboratory_id,c.id)=(g.laboratory_id,g.context_id)
    WHERE g.laboratory_id=$1 AND g.permission='payments.manual.delegate'`, [lab])).rows.map(x => x.user_id);
  assert.ok(!delegan.includes(S.ambos.user) && !delegan.includes(S.soloPolitica.user), 'el permiso propio no da la facultad de delegar');
});
