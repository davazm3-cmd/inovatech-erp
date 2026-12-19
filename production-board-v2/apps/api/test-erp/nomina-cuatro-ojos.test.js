import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {owner, sesion, nuevaApp, cliente, config, pagosYCostos, USERS} from './helpers.js';
import {ROLES} from '../src/roles-propuestos.js';
import {AMBITOS, CUATRO_OJOS} from '../src/ajustes/destajo.js';
import {runtimePrivilegeDrift} from '../src/database-identity.js';
import {RUNTIME_PRIVILEGES_BY_MIGRATION} from '../src/runtime-privileges.js';
import {operacion} from '../src/semillas/_util.js';
import {poolRuntime} from '../src/conexiones.js';

// AUD-23 (David, 2026-10-06; revisión de la etapa 3, hallazgos R22 y R23; migración 065), sobre PostgreSQL real con los comandos
// reales:
//  · apagar una regla de cuatro ojos de la política de nómina exige el permiso propio «Política de nómina» (nomina.politica), que
//    de fábrica no tiene ningún rol que ajuste, apruebe o pague; lo asigna Administración. Encenderla o editar otro campo no lo exige.
//    Una regla ausente de la versión vigente (política guardada antes de la 065) cuenta como encendida;
//  · cancelar un periodo abierto con ajustes de otra persona (o en la ficha de quien cancela) lo pide una persona y lo autoriza otra
//    (regla separar_cancelacion_con_ajustes, encendida de fábrica); quien la pidió la retira; mientras tanto el periodo está en
//    pausa. Sin esos ajustes, o con la regla apagada (excepción en la auditoría), la cancelación es directa;
//  · al cancelarse, aviso dirigido a cada persona que registró ajustes descartados (menos a quien cancela), sin montos.
// Decisiones de David del 2026-10-07 (migración 066):
//  · AUD-29: otra persona con permiso de aprobar nómina rechaza la solicitud con motivo; el periodo sale de la pausa y se avisa a
//    quien la pidió (aviso dirigido, sin montos). Quien la pidió no la rechaza: la retira;
//  · AUD-30: no autoriza quien tiene ajustes en su propia ficha en el periodo; sí quien solo registró ajustes de otras personas.
//    Con la regla apagada la autoriza y la auditoría deja la excepción;
//  · AUD-31: al pedirla, aviso en el panel a quienes tienen aprobar nómina (no a quien la pidió), configurable en Avisos;
//  · AUD-32: apagar «Quien calcula no aprueba» exige «Política de nómina»; encenderla, no.
// Decisiones de David del 2026-10-07 por la tarde:
//  · AUD-46: con «Quien calcula no aprueba» apagada, aprobar lo que uno mismo calculó deja la excepción en la auditoría (la versión
//    que la apagó) y Nómina productiva la lista entre las reglas de cuatro ojos apagadas (quién, cuándo, por qué y en qué versión);
//  · AUD-48: al autorizar, rechazar o retirar la solicitud, su aviso queda leído para todos sus destinatarios y sale otro a la misma
//    audiencia, sin quien la resolvió, que dice cómo se resolvió (068: dos personas fuera, quien la pidió y quien la resolvió).
// Datos sintéticos. Cada prueba trabaja en un periodo nuevo (cancela el que esté en curso) y deja la política como estaba.
let app, http;
const S = {};
const P = {};
const N = {};
const lab = config.labId;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
const CON_PAGOS = ['recepcion', 'finanzas', 'coordinador'];
const staff = code => owner.query('SELECT id FROM staff_members WHERE laboratory_id=$1 AND employee_code=$2', [lab, code]).then(r => r.rows[0].id);
const nombre = async id => (await owner.query('SELECT display_name FROM users WHERE laboratory_id=$1 AND id=$2', [lab, id])).rows[0].display_name;

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'recepcion', 'finanzas', 'coordinador', 'lectura']) S[u] = await sesion(u);
  for (const code of ['EMP-01', 'EMP-05', 'EMP-06', 'EMP-07']) P[code] = await staff(code);
  for (const u of ['admin', 'recepcion', 'finanzas', 'coordinador']) N[u] = await nombre(USERS[u]);
  // Tres personas que preparan la nómina (nomina.aprobar): Recepción en la semilla de desarrollo; Finanzas y Coordinación con «Pagos y costos», como
  // lo haría el administrador. Ninguna tiene «Política de nómina».
  await pagosYCostos(http, S.admin, CON_PAGOS);
});
after(async () => {await pagosYCostos(http, S.admin, CON_PAGOS, false); await app.close(); await owner.end();});

// ── Utilidades ───────────────────────────────────────────────────────────────────────────────────────────────────────
const URL_POLITICA = '/api/v1/configuracion/ajustes/nomina.politica';
const politica = async (who = S.admin) => {
  const r = await http.get(who, URL_POLITICA);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
};
const guardarPolitica = async (who, cambiar, reason) => {
  const cur = await politica();
  return http.post(who, URL_POLITICA, {expected_revision: cur.revision, payload: cambiar(structuredClone(cur.payload)), reason});
};
async function politicaOk(who, cambiar, reason) {
  const r = await guardarPolitica(who, cambiar, reason);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
}
const leerPeriodo = async (id, who = S.recepcion) => {
  const r = await http.get(who, `/api/v1/nomina/periodos/${id}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
};
const revisionDe = async id => (await leerPeriodo(id)).periodo.revision;
const url = (id, ruta = '') => `/api/v1/nomina/periodos/${id}${ruta}`;
const diaMas = async (fecha, n) => (await owner.query('SELECT ($1::date+$2::int)::text AS d', [fecha, n])).rows[0].d;
const hoy = async () => (await owner.query('SELECT (now() AT TIME ZONE $1)::date::text AS d', [config.laboratoryTimezone])).rows[0].d;
const auditoria = async (operationId, action) => (await owner.query('SELECT data FROM audit_entries WHERE laboratory_id=$1 AND operation_id=$2 AND action=$3',
  [lab, operationId, action])).rows[0]?.data;
const solicitudes = async periodId => (await owner.query(`SELECT status,reason,requested_by,resolved_by FROM payroll_cancellation_requests
  WHERE laboratory_id=$1 AND period_id=$2 ORDER BY requested_at`, [lab, periodId])).rows;
const avisosDe = async (periodId, kind = 'nomina.ajustes_descartados') => (await owner.query(`SELECT id,kind,severity,module,title,body,audience_permission,
  audience_user_id,audience_except_user_id,audience_except_user_id_2 FROM notifications WHERE laboratory_id=$1 AND entity_id=$2 AND kind=$3
  ORDER BY audience_user_id,created_at`, [lab, periodId, kind])).rows;
// Avisos de un periodo que ve una sesión en su panel (de un tipo).
const panelDe = async (who, periodId, kind) => (await http.get(who, '/api/v1/avisos?tipo=nomina&limit=100')).body.items
  .filter(n => n.entity_id === periodId && n.kind === kind);
async function ajuste(who, periodId, staffId, monto, motivo) {
  const r = await http.post(who, url(periodId, '/ajustes'), {expected_revision: await revisionDe(periodId), staff_id: staffId, monto, motivo: `${motivo} · SINTÉTICO`});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body;
}
const cancelar = async (who, periodId, motivo) => http.post(who, url(periodId, '/cancelacion'), {expected_revision: await revisionDe(periodId), motivo});
const autorizar = async (who, periodId) => http.post(who, url(periodId, '/cancelacion/autorizacion'), {expected_revision: await revisionDe(periodId)});
const retirar = async (who, periodId) => http.post(who, url(periodId, '/cancelacion/retiro'), {expected_revision: await revisionDe(periodId)});
const rechazar = async (who, periodId, motivo, opciones = {}) => http.post(who, url(periodId, '/cancelacion/rechazo'),
  {expected_revision: await revisionDe(periodId), ...(motivo === undefined ? {} : {motivo})}, opciones);
const resueltas = async periodId => (await owner.query(`SELECT status,resolved_by,resolution_reason FROM payroll_cancellation_requests
  WHERE laboratory_id=$1 AND period_id=$2 ORDER BY requested_at`, [lab, periodId])).rows;
// La ficha de EMP-06 queda vinculada a la cuenta de `quien` (como lo haría Personal); `null` la desvincula.
const vincularFicha = async quien => owner.query('UPDATE staff_members SET user_id=$3,revision=revision+1 WHERE laboratory_id=$1 AND id=$2',
  [lab, P['EMP-06'], quien]);

// Cancela el periodo en curso (reabierto si estaba en revisión; con autorización si la hace falta) y abre uno nuevo después del
// último que cuenta: un periodo abierto, sin cálculo, ajustes ni solicitud.
async function periodoNuevo(etiqueta) {
  const lista = (await http.get(S.recepcion, '/api/v1/nomina/periodos')).body;
  const curso = lista.items.find(x => ['abierto', 'en_revision'].includes(x.estado));
  if (curso) {
    let det = await leerPeriodo(curso.id);
    if (det.periodo.estado === 'en_revision') {
      const r = await http.post(S.recepcion, url(curso.id, '/reapertura'), {expected_revision: det.periodo.revision, motivo: 'Preparación de la prueba (AUD-23)'});
      assert.equal(r.status, 200, JSON.stringify(r.body));
      det = await leerPeriodo(curso.id);
    }
    if (!det.cancelacion.solicitud) {
      const r = await cancelar(S.recepcion, curso.id, 'Preparación de la prueba (AUD-23)');
      assert.equal(r.status, 200, JSON.stringify(r.body));
    }
    if ((await leerPeriodo(curso.id)).periodo.estado === 'abierto') {
      // La autoriza quien pueda (no quien la pidió ni, AUD-30, quien tenga ajustes en su propia ficha).
      let quien = null;
      for (const s of [S.recepcion, S.finanzas, S.coordinador]) if (!quien && (await leerPeriodo(curso.id, s)).acciones.autorizar_cancelacion) quien = s;
      assert.ok(quien, 'alguien puede autorizar la cancelación de preparación');
      const r = await autorizar(quien, curso.id);
      assert.equal(r.status, 200, JSON.stringify(r.body));
    }
  }
  const l2 = (await http.get(S.recepcion, '/api/v1/nomina/periodos')).body;
  const desde = l2.ultimo_hasta ? await diaMas(l2.ultimo_hasta, 1) : await hoy();
  const hasta = (await owner.query('SELECT greatest($1::date+14,$2::date)::text AS d', [desde, await hoy()])).rows[0].d;
  const r = await http.post(S.recepcion, '/api/v1/nomina/periodos', {desde, hasta, etiqueta: `${etiqueta} · SINTÉTICO`});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return {id: r.body.period_id, code: r.body.period_code, desde, hasta};
}

// ── 1. Permiso propio «Política de nómina» ───────────────────────────────────────────────────────────────────────────
let rolPolitica;
test('AUD-23: «Política de nómina» existe, de fábrica solo Administración y Dirección lo traen (Dirección es la única que ajusta, aprueba o paga con él; CAP-07, David 2026-11-27), ningún otro rol, y Administración lo asigna desde Configuración', async () => {
  assert.ok((await owner.query("SELECT 1 FROM permissions WHERE code='nomina.politica'")).rowCount, 'el permiso existe');
  // Roles propuestos: ninguno lo trae en su lista; los que ajustan, aprueban o pagan («Pagos y costos») y Finanzas, tampoco.
  assert.deepEqual(Object.entries(ROLES).filter(([, r]) => r.permisos?.includes('nomina.politica')).map(([k]) => k), []);
  for (const k of ['pagos_costos', 'finanzas']) assert.ok(!ROLES[k].permisos.includes('nomina.politica'), k);
  // En la base sembrada: Administración (recibe los permisos que no son protegidos ni de «Pagos y costos») y Dirección (CAP-07).
  const deFabrica = (await owner.query(`SELECT r.label FROM role_permissions rp JOIN roles r ON (r.laboratory_id,r.id)=(rp.laboratory_id,rp.role_id)
    WHERE rp.laboratory_id=$1 AND rp.permission='nomina.politica' AND r.label=ANY($2::text[]) ORDER BY 1`, [lab, Object.values(ROLES).map(r => r.label)])).rows.map(r => r.label);
  // CAP-07 (David, 2026-11-10, reafirmado 2026-11-27): Dirección cambia la política de nómina, así que de fábrica la traen Administración y Dirección.
  assert.deepEqual(deFabrica, [ROLES.administracion.label, ROLES.direccion.label].sort(), 'de fábrica Administración y Dirección');
  const ajustaApruebaOPaga = (await owner.query(`SELECT DISTINCT r.label FROM role_permissions rp JOIN roles r ON (r.laboratory_id,r.id)=(rp.laboratory_id,rp.role_id)
    WHERE rp.laboratory_id=$1 AND rp.permission='nomina.politica' AND EXISTS(SELECT 1 FROM role_permissions o WHERE (o.laboratory_id,o.role_id)=(rp.laboratory_id,rp.role_id)
      AND o.permission IN ('nomina.aprobar','nomina.pagar'))`, [lab])).rows;
  assert.deepEqual(ajustaApruebaOPaga.map(r => r.label), [ROLES.direccion.label], 'solo Dirección (excepción de David, CAP-07) ajusta, aprueba o paga y lo trae');
  // David, 2026-12-18: Administración ve la nómina con montos (nomina.leer), pero no la aprueba ni la paga (AUD-23 sigue).
  const deAdministracion = (await owner.query(`SELECT rp.permission FROM role_permissions rp JOIN roles r ON (r.laboratory_id,r.id)=(rp.laboratory_id,rp.role_id)
    WHERE rp.laboratory_id=$1 AND r.label=$2 AND rp.permission LIKE 'nomina.%' ORDER BY 1`, [lab, ROLES.administracion.label])).rows.map(r => r.permission);
  assert.deepEqual(deAdministracion, ['nomina.leer', 'nomina.politica']);
  // La migración solo declara el permiso: no lo concede a ningún rol ni usuario (en una instalación existente nadie lo tiene).
  const sql = await readFile(new URL('../migrations/065_cuatro_ojos_nomina.sql', import.meta.url), 'utf8');
  assert.match(sql, /INSERT INTO public\.permissions\(code\) VALUES \('nomina\.politica'\)/);
  assert.doesNotMatch(sql, /role_permissions|user_roles|user_grants/);
  // Sesiones: Administración lo tiene; quienes preparan la nómina, no.
  const caps = async who => new Set((await http.get(who, '/api/v1/session')).body.lab_capabilities);
  assert.ok((await caps(S.admin)).has('nomina.politica'));
  for (const u of ['recepcion', 'finanzas', 'coordinador']) assert.ok(!(await caps(S[u])).has('nomina.politica'), u);

  // Administración lo asigna en Configuración › Roles y permisos: un rol propio con el permiso, asignado a otra persona.
  const roles = (await http.get(S.admin, '/api/v1/configuracion/roles')).body;
  assert.deepEqual(roles.permisos.find(x => x.code === 'nomina.politica'), {code: 'nomina.politica', protegido: false});
  let r = await http.post(S.admin, '/api/v1/configuracion/roles', {label: `Política de nómina ${sufijo}`, permisos: ['nomina.politica']});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  rolPolitica = r.body.role_id;
  assert.equal((await http.get(S.admin, '/api/v1/configuracion/roles')).body.items.find(x => x.id === rolPolitica).asignable, true);
  r = await http.post(S.admin, `/api/v1/configuracion/usuarios/${USERS.finanzas}/roles`, {role_id: rolPolitica, miembro: true});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok((await caps(S.finanzas)).has('nomina.politica'), 'Finanzas lo recibe por el rol');
  r = await http.post(S.admin, `/api/v1/configuracion/usuarios/${USERS.finanzas}/roles`, {role_id: rolPolitica, miembro: false});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(!(await caps(S.finanzas)).has('nomina.politica'));
});

// AUD-32: además de las cinco de cuatro ojos, «Quien calcula no aprueba».
const PROTEGIDAS = [...Object.keys(CUATRO_OJOS), 'separar_calculo_y_aprobacion'];
test('D6 (CAP-07): una sesión cuyo único rol es Dirección apaga una regla de cuatro ojos con motivo: 200 y rastro en la bitácora', async () => {
  const original = (await politica()).payload;
  const id = randomUUID();
  await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)', [lab, id, `Dirección nómina · prueba SINTÉTICA ${sufijo}`]);
  const rol = await owner.query("INSERT INTO user_roles(laboratory_id,user_id,role_id) SELECT $1,$2,id FROM roles WHERE laboratory_id=$1 AND label='Dirección'", [lab, id]);
  assert.equal(rol.rowCount, 1);
  const sd = await sesion(id);
  try {
    assert.equal((await politica(sd)).apagar_exige.puede, true);
    const motivo = 'Prueba D6: Dirección apaga una regla';
    const apagada = await politicaOk(sd, x => ({...x, separar_pago_y_reverso: false}), motivo);
    const bitacora = await auditoria(apagada.operation_id, 'configuracion_guardada');
    assert.deepEqual([bitacora.scope, bitacora.reason, bitacora.revision], ['nomina.politica', motivo, apagada.revision]);
    assert.equal((await politica()).payload.separar_pago_y_reverso, false);
    assert.equal((await owner.query('SELECT actor_id FROM audit_entries WHERE laboratory_id=$1 AND operation_id=$2', [lab, apagada.operation_id])).rows[0]?.actor_id, id);
  } finally {
    await politicaOk(S.admin, x => ({...x, separar_pago_y_reverso: original.separar_pago_y_reverso}), 'Restaurar tras la prueba D6');
  }
});

test('AUD-23: apagar una regla de cuatro ojos sin «Política de nómina» responde 403 y no escribe; con el permiso, 200 y queda en la bitácora; encenderla o editar otro campo sin el permiso, 200', async () => {
  const original = (await politica()).payload;
  assert.deepEqual(Object.keys(AMBITOS['nomina.politica'].apagarExige.reglas), PROTEGIDAS);
  // La lectura dice qué reglas exigen el permiso y si la sesión lo tiene.
  const vista = await politica(S.finanzas);
  assert.deepEqual(vista.apagar_exige, {permiso: 'nomina.politica', etiqueta: 'Política de nómina', reglas: PROTEGIDAS, puede: false});
  assert.equal((await politica(S.admin)).apagar_exige.puede, true);
  assert.equal(original.separar_cancelacion_con_ajustes, true, 'la regla nueva viene encendida en la semilla');
  try {
    // Finanzas («Pagos y costos» y finanzas.configurar) escribe la política pero no apaga ninguna regla de cuatro ojos.
    for (const [regla, etiqueta] of Object.entries(CUATRO_OJOS)) {
      const antes = (await politica()).revision;
      const r = await guardarPolitica(S.finanzas, x => ({...x, [regla]: false}), `Apagar ${regla} sin el permiso (prueba AUD-23)`);
      assert.deepEqual([r.status, r.body.code], [403, 'APAGAR_REGLA_NO_AUTORIZADO'], `${regla}: ${JSON.stringify(r.body)}`);
      assert.match(r.body.message, new RegExp(`«${etiqueta.replace(/[()]/g, '\\$&')}» exige el permiso «Política de nómina» \\(nomina\\.politica\\)`));
      assert.equal((await politica()).revision, antes, `${regla}: nada se escribe`);
    }
    // Una clave ausente cuenta como encendida: omitirla no la apaga (el esquema la guarda encendida) y no exige el permiso.
    let r = await guardarPolitica(S.finanzas, x => {delete x.separar_cancelacion_con_ajustes; return {...x, metodos_pago: ['transferencia']};},
      'Solo métodos de pago (prueba AUD-23)');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual([(await politica()).payload.separar_cancelacion_con_ajustes, (await politica()).payload.metodos_pago], [true, ['transferencia']]);
    // AUD-32: «Quien calcula no aprueba» se enciende con el permiso de escritura de hoy; apagarla exige «Política de nómina» (prueba
    // propia más abajo). Aquí la deja como estaba Administración.
    await politicaOk(S.finanzas, x => ({...x, separar_calculo_y_aprobacion: true}), 'Encender «quien calcula no aprueba» (prueba AUD-23)');
    await politicaOk(S.admin, x => ({...x, separar_calculo_y_aprobacion: false}), 'Apagar «quien calcula no aprueba» con el permiso (prueba AUD-23)');

    // Con el permiso (Administración de fábrica) se apaga, con motivo en la bitácora de Configuración.
    const motivo = 'Prueba AUD-23: una sola persona en nómina';
    const apagada = await politicaOk(S.admin, x => ({...x, separar_cancelacion_con_ajustes: false}), motivo);
    const bitacora = await auditoria(apagada.operation_id, 'configuracion_guardada');
    assert.deepEqual([bitacora.scope, bitacora.reason, bitacora.revision], ['nomina.politica', motivo, apagada.revision]);
    assert.equal((await politica()).payload.separar_cancelacion_con_ajustes, false);
    // Ya apagada, Finanzas edita otro campo sin tocarla (no es «apagar»): 200. Y la enciende sin el permiso: 200.
    await politicaOk(S.finanzas, x => ({...x, metodos_pago: ['transferencia', 'efectivo']}), 'Métodos con la regla apagada (prueba AUD-23)');
    r = await guardarPolitica(S.finanzas, x => ({...x, separar_cancelacion_con_ajustes: true}), 'Encender sin el permiso (prueba AUD-23)');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal((await politica()).payload.separar_cancelacion_con_ajustes, true);

    // Con el rol propio que asigna Administración, Finanzas también la apaga.
    r = await http.post(S.admin, `/api/v1/configuracion/usuarios/${USERS.finanzas}/roles`, {role_id: rolPolitica, miembro: true});
    assert.equal(r.status, 200, JSON.stringify(r.body));
    try {
      assert.equal((await politica(S.finanzas)).apagar_exige.puede, true);
      await politicaOk(S.finanzas, x => ({...x, separar_pago_y_reverso: false}), 'Con «Política de nómina» (prueba AUD-23)');
      await politicaOk(S.finanzas, x => ({...x, separar_pago_y_reverso: true}), 'Fin: encendida (prueba AUD-23)');
    } finally {
      await http.post(S.admin, `/api/v1/configuracion/usuarios/${USERS.finanzas}/roles`, {role_id: rolPolitica, miembro: false});
    }
    // Sin permiso de escritura del ámbito (Recepción solo la lee), 403 como antes.
    r = await guardarPolitica(S.recepcion, x => ({...x, separar_pago_y_reverso: true}), 'Sin escritura');
    assert.deepEqual([r.status, r.body.code], [403, 'NO_AUTORIZADO']);
  } finally {
    await politicaOk(S.admin, () => structuredClone(original), 'Fin de la prueba AUD-23 (política original)');
  }
});

// Una versión de la política guardada antes de la 065, sin la regla nueva, como la de una instalación existente. La escribe el
// dueño como lo haría runCommand (operación, versión y puntero que avanza uno): por la API, el esquema ya la completaría encendida.
async function politicaSinReglaNueva(reason) {
  const cur = await politica();
  const payload = structuredClone(cur.payload);
  delete payload.separar_cancelacion_con_ajustes;
  const next = String(Number(cur.revision) + 1);
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    const op = await operacion(c, config, {actor: USERS.admin, command: 'guardarConfiguracion'});
    await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason) VALUES($1,$2,$3,$4,$5,$6,$7)',
      [lab, 'nomina.politica', next, payload, USERS.admin, op, reason]);
    await c.query('UPDATE settings_current SET revision=$3 WHERE laboratory_id=$1 AND scope=$2', [lab, 'nomina.politica', next]);
    await c.query('COMMIT');
  } catch (e) {await c.query('ROLLBACK'); throw e;} finally {c.release();}
  return next;
}
test('AUD-23: en una política guardada antes de la 065 (sin la regla nueva) la regla cuenta como encendida: apagarla sin «Política de nómina», 403; cancelar con ajustes de otra persona deja la solicitud', async () => {
  const original = (await politica()).payload;
  try {
    const rev = await politicaSinReglaNueva('Política anterior a la 065 (prueba AUD-23)');
    const vista = await politica(S.finanzas);
    assert.deepEqual([vista.revision, Object.hasOwn(vista.payload, 'separar_cancelacion_con_ajustes')], [rev, false], 'la versión vigente no trae la regla');
    // Sin el permiso, pasarla a apagada es apagarla (ausente = encendida): 403 y nada se escribe.
    let r = await http.post(S.finanzas, URL_POLITICA, {expected_revision: rev, payload: {...vista.payload, separar_cancelacion_con_ajustes: false},
      reason: 'Apagar la regla nueva sin el permiso (prueba AUD-23)'});
    assert.deepEqual([r.status, r.body.code], [403, 'APAGAR_REGLA_NO_AUTORIZADO'], JSON.stringify(r.body));
    assert.equal((await politica()).revision, rev, 'nada se escribe');
    // El periodo la aplica encendida: no la da por apagada y cancelar con ajustes de otra persona deja la solicitud.
    const p = await periodoNuevo('Cuatro ojos I');
    await ajuste(S.coordinador, p.id, P['EMP-05'], '9.00', 'Ajuste de otra persona');
    const det = await leerPeriodo(p.id, S.finanzas);
    assert.equal(det.cancelacion.requiere_autorizacion, true);
    assert.ok(!det.cuatro_ojos.apagadas.some(x => x.regla === 'separar_cancelacion_con_ajustes'), 'no aparece como apagada');
    r = await cancelar(S.finanzas, p.id, 'Con la política anterior a la 065 (prueba AUD-23)');
    assert.deepEqual([r.status, r.body.cancelacion], [200, 'solicitada'], JSON.stringify(r.body));
    r = await retirar(S.finanzas, p.id);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    // Editar otro campo sin el permiso no la apaga (el esquema la guarda encendida) ni exige el permiso.
    r = await http.post(S.finanzas, URL_POLITICA, {expected_revision: rev, payload: {...vista.payload, metodos_pago: ['efectivo']},
      reason: 'Solo métodos con la política anterior (prueba AUD-23)'});
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual([(await politica()).payload.separar_cancelacion_con_ajustes, (await politica()).payload.metodos_pago], [true, ['efectivo']]);
  } finally {
    await politicaOk(S.admin, () => structuredClone(original), 'Fin de la prueba AUD-23 (política original)');
  }
});

// ── 2. Cancelación con ajustes de otra persona ───────────────────────────────────────────────────────────────────────
test('AUD-23: con ajustes de otra persona, cancelar deja una solicitud y el periodo en pausa; quien la pidió no la autoriza (409); otra persona la autoriza y se avisa solo a quien registró los ajustes', async () => {
  const p = await periodoNuevo('Cuatro ojos A');
  await ajuste(S.coordinador, p.id, P['EMP-05'], '100.00', 'Bono de cobertura');
  await ajuste(S.coordinador, p.id, P['EMP-01'], '-30.00', 'Descuento por material');
  await ajuste(S.finanzas, p.id, P['EMP-01'], '45.50', 'Bono de calidad');
  await ajuste(S.recepcion, p.id, P['EMP-07'], '12.00', 'Ajuste de Recepción');
  // Lo que ve cada quien antes de cancelar: para Finanzas, 3 ajustes de otras personas; cancelarlo lo autoriza otra persona.
  let det = await leerPeriodo(p.id, S.finanzas);
  assert.deepEqual(det.cancelacion, {requiere_autorizacion: true, ajustes: {total: 4, de_otros: 3, en_ficha_propia: 0}, solicitud: null,
    autorizacion_bloqueada: null, rechazada: null});
  assert.equal(det.acciones.cancelar, true);

  // Finanzas cancela: queda la solicitud (pendiente) y el periodo abierto, en pausa.
  const motivo = 'Se abrió con fechas equivocadas (prueba AUD-23)';
  const key = randomUUID();
  const body = {expected_revision: det.periodo.revision, motivo};
  let r = await http.post(S.finanzas, url(p.id, '/cancelacion'), body, {key});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.status, r.body.cancelacion], ['abierto', 'solicitada']);
  const replay = await http.post(S.finanzas, url(p.id, '/cancelacion'), body, {key});
  assert.deepEqual([replay.status, replay.body], [200, r.body], 'la misma operación reproduce su resultado');
  assert.deepEqual(await solicitudes(p.id), [{status: 'pendiente', reason: motivo, requested_by: USERS.finanzas, resolved_by: null}]);
  const pedida = await auditoria(r.key, 'cancelacion_solicitada');
  assert.deepEqual({...pedida, solicitud: undefined}, {code: p.code, motivo, solicitud: undefined, ajustes: '4', ajustes_de_otros: '3', ajustes_en_ficha_propia: '0'});
  assert.match(pedida.solicitud, /^[0-9a-f-]{36}$/);

  // Pausa: ni cálculo, ni ajustes, ni envío a revisión, ni otra cancelación. La lectura lo dice y apaga esas acciones.
  for (const [ruta, extra] of [['/calculo', {}], ['/ajustes', {staff_id: P['EMP-05'], monto: '1.00', motivo: 'En pausa'}], ['/revision', {}],
    ['/cancelacion', {motivo: 'Otra vez'}]]) {
    const x = await http.post(S.recepcion, url(p.id, ruta), {expected_revision: await revisionDe(p.id), ...extra});
    assert.deepEqual([x.status, x.body.code], [409, 'CANCELACION_PENDIENTE'], `${ruta}: ${JSON.stringify(x.body)}`);
    assert.match(x.body.message, new RegExp(`${N.finanzas}.*pidió cancelar ${p.code}`));
  }
  det = await leerPeriodo(p.id, S.recepcion);
  const pausa = a => [a.calcular, a.ajustar, a.enviar_revision, a.cancelar];
  assert.deepEqual(pausa(det.acciones), [false, false, false, false]);
  assert.deepEqual([det.acciones.autorizar_cancelacion, det.acciones.retirar_cancelacion], [true, false], 'Recepción autoriza; no retira');
  assert.deepEqual({...det.cancelacion.solicitud, id: undefined, en: undefined}, {id: undefined, por: N.finanzas, en: undefined, motivo, propia: false});
  assert.equal(det.cancelacion.requiere_autorizacion, false, 'con la solicitud pendiente ya no se pide otra');
  const propia = await leerPeriodo(p.id, S.finanzas);
  assert.deepEqual([propia.acciones.autorizar_cancelacion, propia.acciones.retirar_cancelacion, propia.cancelacion.solicitud.propia], [false, true, true]);
  const enLista = (await http.get(S.recepcion, '/api/v1/nomina/periodos')).body.items.find(x => x.id === p.id);
  assert.deepEqual({...enLista.cancelacion_solicitada, en: undefined}, {por: N.finanzas, en: undefined, motivo});
  const corte = (await http.get(S.recepcion, url(p.id, `/empleados/${P['EMP-05']}`))).body;
  assert.deepEqual([corte.periodo.cancelacion_pendiente, corte.acciones.ajustar], [true, false]);

  // Quien la pidió no la autoriza; sin permiso de preparar la nómina, 403; con una revisión vieja, 409.
  r = await autorizar(S.finanzas, p.id);
  assert.deepEqual([r.status, r.body.code], [409, 'SEGREGACION_FUNCIONES']);
  assert.match(r.body.message, /la autoriza otra persona/);
  assert.equal((await autorizar(S.lectura, p.id)).status, 403);
  r = await http.post(S.recepcion, url(p.id, '/cancelacion/autorizacion'), {expected_revision: String(Number(await revisionDe(p.id)) - 1)});
  assert.deepEqual([r.status, r.body.code], [409, 'REVISION_CAMBIO']);
  assert.equal((await solicitudes(p.id))[0].status, 'pendiente', 'sigue pendiente');
  assert.deepEqual(await avisosDe(p.id), [], 'aún no se avisa a nadie');

  // Otra persona (Recepción) la autoriza: el periodo queda cancelado con el motivo de la solicitud.
  r = await autorizar(S.recepcion, p.id);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.status, 'cancelado');
  const enBase = (await owner.query('SELECT status,cancel_reason,cancelled_by FROM payroll_periods WHERE laboratory_id=$1 AND id=$2', [lab, p.id])).rows[0];
  assert.deepEqual(enBase, {status: 'cancelado', cancel_reason: motivo, cancelled_by: USERS.recepcion});
  assert.deepEqual(await solicitudes(p.id), [{status: 'autorizada', reason: motivo, requested_by: USERS.finanzas, resolved_by: USERS.recepcion}]);
  const cancelada = await auditoria(r.key, 'periodo_cancelado');
  assert.deepEqual({...cancelada, solicitud: undefined}, {code: p.code, desde: p.desde, hasta: p.hasta, motivo, ajustes_descartados: '4', solicitud: undefined,
    solicitada_por: N.finanzas, avisados: '2'});
  assert.equal(cancelada.solicitud, pedida.solicitud);
  det = await leerPeriodo(p.id);
  assert.deepEqual([det.periodo.cancelado_por, det.periodo.cancelado_a_solicitud_de, det.periodo.motivo_cancelacion, det.cancelacion.solicitud],
    [N.recepcion, N.finanzas, motivo, null]);

  // Avisos dirigidos a quienes registraron los ajustes (Coordinación: 2; Finanzas, que la pidió: 1), no a quien canceló
  // (Recepción, que también registró uno), con el código y cuántos, sin montos.
  const avisos = await avisosDe(p.id);
  assert.deepEqual(avisos.map(a => a.audience_user_id).sort(), [USERS.coordinador, USERS.finanzas].sort());
  for (const a of avisos) {
    assert.deepEqual([a.severity, a.module, a.audience_permission, a.title], ['advertencia', 'nomina', null, `Nómina ${p.code} cancelada`]);
    assert.doesNotMatch(`${a.title} ${a.body}`, /\$|100\.00|30\.00|45\.50|12\.00/, 'sin montos');
  }
  assert.equal(avisos.find(a => a.audience_user_id === USERS.coordinador).body,
    `Se descartaron 2 ajustes que registraste en ${p.code}. Si siguen vigentes, regístralos en el periodo correcto.`);
  assert.equal(avisos.find(a => a.audience_user_id === USERS.finanzas).body,
    `Se descartó 1 ajuste que registraste en ${p.code}. Si sigue vigente, regístralo en el periodo correcto.`);
  // En el panel: solo su destinatario lo ve (dirigido) y lo marca; otro no lo ve ni lo puede marcar.
  const panel = async who => (await http.get(who, '/api/v1/avisos?tipo=nomina&limit=100')).body.items.filter(n => n.entity_id === p.id && n.kind === 'nomina.ajustes_descartados');
  const delCoordinador = await panel(S.coordinador);
  assert.deepEqual(delCoordinador.map(n => [n.dirigido, n.read, n.title]), [[true, false, `Nómina ${p.code} cancelada`]]);
  for (const who of ['recepcion', 'admin', 'lectura']) assert.deepEqual(await panel(S[who]), [], who);
  assert.equal((await panel(S.finanzas)).length, 1);
  let m = await http.post(S.recepcion, '/api/v1/avisos/lectura', {ids: [delCoordinador[0].id], leido: true});
  assert.deepEqual([m.status, m.body.changed], [200, '0'], 'un aviso ajeno no se marca');
  m = await http.post(S.coordinador, '/api/v1/avisos/lectura', {ids: [delCoordinador[0].id], leido: true});
  assert.deepEqual([m.status, m.body.changed], [200, '1']);
  assert.equal((await panel(S.coordinador))[0].read, true);
  // Ya cancelado: autorizar o retirar no tienen solicitud.
  for (const accion of [autorizar, retirar]) {
    r = await accion(S.coordinador, p.id);
    assert.deepEqual([r.status, r.body.code], [409, 'SIN_SOLICITUD']);
  }
});

test('AUD-23: quien pidió la cancelación la retira (otra persona no) y el periodo sale de la pausa', async () => {
  const p = await periodoNuevo('Cuatro ojos B');
  await ajuste(S.coordinador, p.id, P['EMP-05'], '20.00', 'Bono de otra persona');
  let r = await cancelar(S.finanzas, p.id, 'Fechas equivocadas (prueba de retiro AUD-23)');
  assert.deepEqual([r.status, r.body.cancelacion], [200, 'solicitada'], JSON.stringify(r.body));
  r = await retirar(S.recepcion, p.id);
  assert.deepEqual([r.status, r.body.code], [409, 'RETIRO_NO_PERMITIDO']);
  assert.match(r.body.message, new RegExp(`solo quien pidió cancelar ${p.code} \\(${N.finanzas}\\)`));
  assert.equal((await retirar(S.lectura, p.id)).status, 403);
  r = await http.post(S.finanzas, url(p.id, '/cancelacion/retiro'), {expected_revision: String(Number(await revisionDe(p.id)) - 1)});
  assert.deepEqual([r.status, r.body.code], [409, 'REVISION_CAMBIO']);
  r = await retirar(S.finanzas, p.id);
  assert.deepEqual([r.status, r.body.status], [200, 'abierto'], JSON.stringify(r.body));
  assert.deepEqual(await solicitudes(p.id), [{status: 'retirada', reason: 'Fechas equivocadas (prueba de retiro AUD-23)', requested_by: USERS.finanzas,
    resolved_by: USERS.finanzas}]);
  const retiro = await auditoria(r.key, 'cancelacion_retirada');
  assert.deepEqual([retiro.code, retiro.motivo], [p.code, 'Fechas equivocadas (prueba de retiro AUD-23)']);
  r = await retirar(S.finanzas, p.id);
  assert.deepEqual([r.status, r.body.code], [409, 'SIN_SOLICITUD']);
  // Fuera de la pausa: se calcula, se ajusta y la lectura vuelve a ofrecer la cancelación (con autorización).
  const det = await leerPeriodo(p.id, S.finanzas);
  assert.deepEqual([det.cancelacion.solicitud, det.cancelacion.requiere_autorizacion, det.acciones.calcular, det.acciones.ajustar, det.acciones.cancelar],
    [null, true, true, true, true]);
  r = await http.post(S.recepcion, url(p.id, '/calculo'), {expected_revision: det.periodo.revision});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  await ajuste(S.recepcion, p.id, P['EMP-01'], '5.00', 'Tras el retiro');
  // Retirar no descarta ajustes: nadie recibe ese aviso (el de cómo se resolvió la solicitud, AUD-48, tiene su propia prueba).
  assert.deepEqual(await avisosDe(p.id), [], 'retirar no avisa de ajustes descartados');
  // Se puede volver a pedir (una sola pendiente por periodo).
  r = await cancelar(S.finanzas, p.id, 'Segunda solicitud (prueba AUD-23)');
  assert.deepEqual([r.status, r.body.cancelacion], [200, 'solicitada']);
  assert.deepEqual((await solicitudes(p.id)).map(s => s.status), ['retirada', 'pendiente']);
});

// ── 3. Cancelación directa ───────────────────────────────────────────────────────────────────────────────────────────
test('AUD-23: sin ajustes de otra persona ni en la ficha propia la cancelación es directa, como antes; con la regla apagada también, y la auditoría deja la excepción', async () => {
  // Solo ajustes propios (en fichas ajenas): directa, sin solicitud ni avisos; la auditoría, como antes.
  let p = await periodoNuevo('Cuatro ojos C');
  await ajuste(S.finanzas, p.id, P['EMP-05'], '10.00', 'Ajuste propio');
  let det = await leerPeriodo(p.id, S.finanzas);
  assert.deepEqual(det.cancelacion, {requiere_autorizacion: false, ajustes: {total: 1, de_otros: 0, en_ficha_propia: 0}, solicitud: null,
    autorizacion_bloqueada: null, rechazada: null});
  let r = await cancelar(S.finanzas, p.id, 'Sin ajustes de otra persona (prueba AUD-23)');
  assert.deepEqual([r.status, r.body.status, r.body.cancelacion], [200, 'cancelado', 'efectuada'], JSON.stringify(r.body));
  assert.deepEqual(await auditoria(r.key, 'periodo_cancelado'), {code: p.code, desde: p.desde, hasta: p.hasta, motivo: 'Sin ajustes de otra persona (prueba AUD-23)',
    ajustes_descartados: '1'});
  assert.deepEqual([await solicitudes(p.id), await avisosDe(p.id)], [[], []]);
  // Sin ajustes: directa.
  p = await periodoNuevo('Cuatro ojos D');
  r = await cancelar(S.coordinador, p.id, 'Periodo vacío (prueba AUD-23)');
  assert.deepEqual([r.status, r.body.cancelacion], [200, 'efectuada']);

  const original = (await politica()).payload;
  const M = 'Prueba AUD-23: una sola persona cancela';
  try {
    // Con la regla apagada (Administración, con «Política de nómina»): directa aunque haya ajustes de otra persona; la auditoría
    // cita la versión que la apagó y se avisa a quien los registró.
    const apagada = await politicaOk(S.admin, x => ({...x, separar_cancelacion_con_ajustes: false}), M);
    p = await periodoNuevo('Cuatro ojos E');
    await ajuste(S.coordinador, p.id, P['EMP-05'], '15.00', 'Ajuste de otra persona');
    det = await leerPeriodo(p.id, S.finanzas);
    assert.deepEqual([det.cancelacion.requiere_autorizacion, det.cancelacion.ajustes.de_otros], [false, 1]);
    assert.ok(det.cuatro_ojos.apagadas.some(x => x.regla === 'separar_cancelacion_con_ajustes' && x.motivo === M && x.revision === apagada.revision));
    r = await cancelar(S.finanzas, p.id, 'Directa con la regla apagada (prueba AUD-23)');
    assert.deepEqual([r.status, r.body.cancelacion], [200, 'efectuada'], JSON.stringify(r.body));
    const datos = await auditoria(r.key, 'periodo_cancelado');
    assert.match(datos.excepciones_cuatro_ojos, new RegExp(`^separar_cancelacion_con_ajustes \\(política rev\\. ${apagada.revision}, apagada por ${N.admin} el .+: ${M}\\)$`));
    assert.equal(datos.avisados, '1');
    assert.deepEqual((await avisosDe(p.id)).map(a => a.audience_user_id), [USERS.coordinador]);
    assert.deepEqual(await solicitudes(p.id), []);

    // Una solicitud pendiente de antes de apagarla: con la regla apagada, quien la pidió también la autoriza (con excepción).
    await politicaOk(S.finanzas, x => ({...x, separar_cancelacion_con_ajustes: true}), 'Encender sin el permiso (prueba AUD-23)');
    p = await periodoNuevo('Cuatro ojos F');
    await ajuste(S.coordinador, p.id, P['EMP-01'], '8.00', 'Ajuste de otra persona');
    r = await cancelar(S.finanzas, p.id, 'Pendiente antes de apagar (prueba AUD-23)');
    assert.deepEqual([r.status, r.body.cancelacion], [200, 'solicitada']);
    assert.deepEqual([(await autorizar(S.finanzas, p.id)).body.code], ['SEGREGACION_FUNCIONES']);
    // La lectura del periodo y la del corte de un empleado dicen lo mismo: con la regla encendida, quien la pidió no la autoriza.
    const corte = async () => (await http.get(S.finanzas, url(p.id, `/empleados/${P['EMP-01']}`))).body.acciones;
    assert.deepEqual([(await leerPeriodo(p.id, S.finanzas)).acciones.autorizar_cancelacion, (await corte()).autorizar_cancelacion], [false, false]);
    const otra = await politicaOk(S.admin, x => ({...x, separar_cancelacion_con_ajustes: false}), `${M} (segunda vez)`);
    assert.deepEqual([(await leerPeriodo(p.id, S.finanzas)).acciones.autorizar_cancelacion, (await corte()).autorizar_cancelacion], [true, true]);
    r = await autorizar(S.finanzas, p.id);
    assert.deepEqual([r.status, r.body.status], [200, 'cancelado'], JSON.stringify(r.body));
    assert.match((await auditoria(r.key, 'periodo_cancelado')).excepciones_cuatro_ojos, new RegExp(`separar_cancelacion_con_ajustes \\(política rev\\. ${otra.revision}`));
    assert.deepEqual((await solicitudes(p.id)).map(s => [s.status, s.resolved_by]), [['autorizada', USERS.finanzas]]);
  } finally {
    await politicaOk(S.admin, () => structuredClone(original), 'Fin de la prueba AUD-23 (política original)');
  }
});

// ── 4. Ajuste en la ficha de quien cancela ───────────────────────────────────────────────────────────────────────────
test('AUD-23: un ajuste en la ficha de quien cancela también exige que otra persona autorice la cancelación', async () => {
  const p = await periodoNuevo('Cuatro ojos G');
  // Finanzas registra un ajuste a EMP-06 y después la ficha queda vinculada a su cuenta: el ajuste está en su propia ficha.
  await ajuste(S.finanzas, p.id, P['EMP-06'], '-40.00', 'Descuento registrado antes del vínculo');
  await owner.query('UPDATE staff_members SET user_id=$3,revision=revision+1 WHERE laboratory_id=$1 AND id=$2', [lab, P['EMP-06'], USERS.finanzas]);
  try {
    const det = await leerPeriodo(p.id, S.finanzas);
    assert.deepEqual(det.cancelacion, {requiere_autorizacion: true, ajustes: {total: 1, de_otros: 0, en_ficha_propia: 1}, solicitud: null,
      autorizacion_bloqueada: null, rechazada: null});
    let r = await cancelar(S.finanzas, p.id, 'Quitar un descuento propio (prueba AUD-23)');
    assert.deepEqual([r.status, r.body.cancelacion], [200, 'solicitada'], JSON.stringify(r.body));
    assert.deepEqual((await auditoria(r.key, 'cancelacion_solicitada')).ajustes_en_ficha_propia, '1');
    r = await autorizar(S.finanzas, p.id);
    assert.deepEqual([r.status, r.body.code], [409, 'SEGREGACION_FUNCIONES']);
    r = await autorizar(S.coordinador, p.id);
    assert.deepEqual([r.status, r.body.status], [200, 'cancelado'], JSON.stringify(r.body));
    // Se avisa a quien registró el ajuste (Finanzas), que no fue quien canceló.
    assert.deepEqual((await avisosDe(p.id)).map(a => [a.audience_user_id, a.body.startsWith('Se descartó 1 ajuste')]), [[USERS.finanzas, true]]);
  } finally {
    await owner.query('UPDATE staff_members SET user_id=NULL,revision=revision+1 WHERE laboratory_id=$1 AND id=$2', [lab, P['EMP-06']]);
  }
});

// ── 5. La base ───────────────────────────────────────────────────────────────────────────────────────────────────────
// Una transacción que siempre se deshace.
async function enTransaccion(pool, fn) {
  const c = await pool.connect();
  try {await c.query('BEGIN'); return await fn(c);} finally {await c.query('ROLLBACK').catch(() => {}); c.release();}
}
test('AUD-23 (065): la base repite las reglas aunque el código fallara: solicitud sobre un periodo abierto, resuelta una vez, retiro solo de quien la pidió, pausa del periodo y aviso a un permiso o a una persona', async () => {
  const cerrado = (await owner.query("SELECT id FROM payroll_periods WHERE laboratory_id=$1 AND status='cancelado' LIMIT 1", [lab])).rows[0].id;
  const p = await periodoNuevo('Cuatro ojos H');
  const api = poolRuntime(config);
  const pedir = async (c, periodId, actor = USERS.finanzas, extra = '') => {
    const op = await operacion(c, config, {actor, command: 'cancelarPeriodoNomina'});
    const id = randomUUID();
    await c.query(`INSERT INTO payroll_cancellation_requests(laboratory_id,id,period_id,reason,requested_by,operation_id${extra ? ',status,resolved_by,resolved_at,resolved_operation_id' : ''})
      VALUES($1,$2,$3,'Prueba en la base (AUD-23)',$4,$5${extra})`, [lab, id, periodId, actor, op]);
    return id;
  };
  try {
    // El runtime registra la solicitud solo pendiente y sobre un periodo abierto (las operaciones las escribe el dueño, como runCommand).
    await enTransaccion(owner, async c => {await assert.rejects(pedir(c, cerrado), /TRANSICION_INVALIDA/);});
    await enTransaccion(owner, async c => {
      await assert.rejects(pedir(c, p.id, USERS.finanzas, ",'retirada',$4,clock_timestamp(),$5"), /SOLICITUD_NACE_PENDIENTE/);
    });
    await enTransaccion(owner, async c => {
      const id = await pedir(c, p.id);
      await assert.rejects(c.query('SAVEPOINT a').then(() => pedir(c, p.id, USERS.recepcion)), /payroll_cancellation_requests_pendiente/);
      await c.query('ROLLBACK TO SAVEPOINT a');
      // Pausa: ni ajustes, ni corridas, ni cambio de estado o de corrida; la revisión sí avanza.
      const op = await operacion(c, config, {actor: USERS.recepcion, command: 'registrarAjusteNomina'});
      for (const [sql, params] of [
        ['INSERT INTO payroll_adjustments(laboratory_id,id,period_id,staff_id,amount,reason,created_by,operation_id) VALUES($1,gen_random_uuid(),$2,$3,1,$4,$5,$6)',
          [lab, p.id, P['EMP-05'], 'En pausa (prueba)', USERS.recepcion, op]],
        ["INSERT INTO payroll_runs(laboratory_id,period_id,run,settings,participations,payable,excluded,incidents,lines,total,calculated_by,operation_id) VALUES($1,$2,1,'{}',0,0,0,0,0,0,$3,$4)",
          [lab, p.id, USERS.recepcion, op]],
        ["UPDATE payroll_periods SET status='cancelado',cancelled_at=clock_timestamp(),cancelled_by=$3,cancel_reason='x',cancel_operation_id=$4,revision=revision+1 WHERE laboratory_id=$1 AND id=$2",
          [lab, p.id, USERS.recepcion, op]],
      ]) {
        await c.query('SAVEPOINT b');
        await assert.rejects(c.query(sql, params), /CANCELACION_PENDIENTE/, sql.slice(0, 40));
        await c.query('ROLLBACK TO SAVEPOINT b');
      }
      await c.query('UPDATE payroll_periods SET revision=revision+1 WHERE laboratory_id=$1 AND id=$2', [lab, p.id]);
      // Se resuelve una vez; la retira solo quien la pidió; no cambia su motivo ni se borra.
      const op2 = await operacion(c, config, {actor: USERS.recepcion, command: 'retirarCancelacionNomina'});
      for (const [sql, re] of [
        ["UPDATE payroll_cancellation_requests SET status='retirada',resolved_by=$3,resolved_at=clock_timestamp(),resolved_operation_id=$4 WHERE laboratory_id=$1 AND id=$2", /RETIRO_NO_PERMITIDO/],
        ["UPDATE payroll_cancellation_requests SET reason='Otro motivo' WHERE laboratory_id=$1 AND id=$2 AND $3::uuid IS NOT NULL AND $4::uuid IS NOT NULL", /SOLICITUD_RESUELTA/],
        ['DELETE FROM payroll_cancellation_requests WHERE laboratory_id=$1 AND id=$2 AND $3::uuid IS NOT NULL AND $4::uuid IS NOT NULL', /not deleted/],
      ]) {
        await c.query('SAVEPOINT d');
        await assert.rejects(c.query(sql, [lab, id, USERS.recepcion, op2]), re);
        await c.query('ROLLBACK TO SAVEPOINT d');
      }
      // Sin la solicitud resuelta, el periodo no se cancela; resuelta (autorizada) en la misma operación, sí.
      const op3 = await operacion(c, config, {actor: USERS.recepcion, command: 'autorizarCancelacionNomina'});
      await c.query(`UPDATE payroll_cancellation_requests SET status='autorizada',resolved_by=$3,resolved_at=clock_timestamp(),resolved_operation_id=$4
        WHERE laboratory_id=$1 AND id=$2`, [lab, id, USERS.recepcion, op3]);
      await c.query(`UPDATE payroll_periods SET status='cancelado',cancelled_at=clock_timestamp(),cancelled_by=$3,cancel_reason='Prueba en la base (AUD-23)',
        cancel_operation_id=$4,revision=revision+1 WHERE laboratory_id=$1 AND id=$2`, [lab, p.id, USERS.recepcion, op3]);
      await c.query('SET CONSTRAINTS check_payroll_cancellation_authorized IMMEDIATE');
    });
    // Una solicitud autorizada sin cancelar su periodo en la misma operación no se confirma.
    const c = await owner.connect();
    try {
      await c.query('BEGIN');
      const id = await pedir(c, p.id);
      const op = await operacion(c, config, {actor: USERS.recepcion, command: 'autorizarCancelacionNomina'});
      await c.query(`UPDATE payroll_cancellation_requests SET status='autorizada',resolved_by=$3,resolved_at=clock_timestamp(),resolved_operation_id=$4
        WHERE laboratory_id=$1 AND id=$2`, [lab, id, USERS.recepcion, op]);
      await assert.rejects(c.query('COMMIT'), /SOLICITUD_SIN_CANCELACION/);
    } finally {await c.query('ROLLBACK').catch(() => {}); c.release();}
    assert.deepEqual(await solicitudes(p.id), [], 'nada quedó en la base');

    // El runtime no borra solicitudes ni cambia sus datos fuera de la resolución.
    await assert.rejects(api.query('DELETE FROM payroll_cancellation_requests WHERE laboratory_id=$1', [lab]), /permission denied/);
    await assert.rejects(api.query('UPDATE payroll_cancellation_requests SET reason=reason WHERE laboratory_id=$1', [lab]), /permission denied/);
    // Un aviso va a un permiso o a una persona, nunca a los dos ni a ninguno.
    for (const [permiso, usuario] of [[null, null], ['nomina.leer', USERS.coordinador]]) {
      await enTransaccion(api, async x => {
        await assert.rejects(x.query(`INSERT INTO notifications(laboratory_id,id,kind,severity,module,title,audience_permission,audience_user_id)
          VALUES($1,gen_random_uuid(),'nomina.ajustes_descartados','info','nomina','Prueba',$2,$3)`, [lab, permiso, usuario]), /notifications_audiencia/);
      });
    }
  } finally {await api.end();}
  // El contrato de privilegios (src/privilegios/065) exige las guardas nuevas: sin ellas, migrar, sembrar y arrancar se detienen.
  await enTransaccion(owner, async c => {
    const role = (await c.query('SELECT oid FROM pg_roles WHERE rolname=$1', [config.db.user])).rows[0].oid;
    assert.deepEqual(await runtimePrivilegeDrift(c, role), {extra: [], missing: [], triggers: []});
    await c.query('ALTER TABLE public.payroll_cancellation_requests DISABLE TRIGGER guard_payroll_cancellation_request');
    await c.query('ALTER TABLE public.payroll_adjustments DISABLE TRIGGER guard_payroll_cancellation_pending');
    assert.deepEqual((await runtimePrivilegeDrift(c, role)).triggers,
      ['payroll_adjustments:guard_payroll_cancellation_pending', 'payroll_cancellation_requests:guard_payroll_cancellation_request']);
  });
  // El periodo de esta prueba queda abierto, sin ajustes ni solicitud, para las pruebas siguientes.
  assert.deepEqual([(await leerPeriodo(p.id)).periodo.estado, (await leerPeriodo(p.id)).cancelacion.solicitud], ['abierto', null]);
});

// ── 6. AUD-29 · Rechazar la solicitud ────────────────────────────────────────────────────────────────────────────────
test('AUD-29: otra persona con permiso de aprobar nómina rechaza la solicitud con motivo (obligatorio) y quien la pidió no (la retira); el periodo sale de la pausa y se avisa solo a quien la pidió', async () => {
  const p = await periodoNuevo('Cuatro ojos R');
  await ajuste(S.coordinador, p.id, P['EMP-05'], '25.00', 'Bono de otra persona');
  const motivoSolicitud = 'Fechas equivocadas (prueba de rechazo AUD-29)';
  let r = await cancelar(S.finanzas, p.id, motivoSolicitud);
  assert.deepEqual([r.status, r.body.cancelacion], [200, 'solicitada'], JSON.stringify(r.body));

  // Quién la rechaza lo dice la lectura: Recepción (otra persona que prepara la nómina) la rechaza o la autoriza; Finanzas, que la
  // pidió, solo la retira. La lectura del corte de un empleado dice lo mismo.
  const opciones = d => [d.acciones.rechazar_cancelacion, d.acciones.autorizar_cancelacion, d.acciones.retirar_cancelacion];
  assert.deepEqual(opciones(await leerPeriodo(p.id, S.recepcion)), [true, true, false]);
  assert.deepEqual(opciones(await leerPeriodo(p.id, S.finanzas)), [false, false, true]);
  assert.deepEqual(opciones((await http.get(S.recepcion, url(p.id, `/empleados/${P['EMP-05']}`))).body), [true, true, false]);

  // Quien la pidió no la rechaza (409: la retira). Sin aprobar nómina, 403. Sin motivo o en blanco, 400. Con una revisión vieja, 409.
  r = await rechazar(S.finanzas, p.id, 'Me arrepentí (prueba AUD-29)');
  assert.deepEqual([r.status, r.body.code], [409, 'RECHAZO_NO_PERMITIDO'], JSON.stringify(r.body));
  assert.match(r.body.message, new RegExp(`tú pediste cancelar ${p.code}: no la rechazas, la retiras`));
  assert.equal((await rechazar(S.lectura, p.id, 'Sin permiso (prueba AUD-29)')).status, 403);
  for (const motivo of [undefined, '', '   ']) {
    r = await rechazar(S.recepcion, p.id, motivo);
    assert.equal(r.status, 400, `motivo ${JSON.stringify(motivo)}: ${JSON.stringify(r.body)}`);
  }
  r = await http.post(S.recepcion, url(p.id, '/cancelacion/rechazo'), {expected_revision: String(Number(await revisionDe(p.id)) - 1), motivo: 'Revisión vieja'});
  assert.deepEqual([r.status, r.body.code], [409, 'REVISION_CAMBIO']);
  assert.deepEqual(await resueltas(p.id), [{status: 'pendiente', resolved_by: null, resolution_reason: null}], 'sigue pendiente');
  assert.deepEqual(await avisosDe(p.id, 'nomina.cancelacion_rechazada'), []);

  // Recepción la rechaza con motivo: queda rechazada y el periodo sale de la pausa (la revisión avanza) y sigue abierto. La misma
  // operación reproduce su resultado.
  const motivo = 'Las fechas son las correctas: el periodo sigue (prueba AUD-29)';
  const revAntes = await revisionDe(p.id);
  const key = randomUUID();
  const body = {expected_revision: revAntes, motivo};
  r = await http.post(S.recepcion, url(p.id, '/cancelacion/rechazo'), body, {key});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.status, r.body.period_code, r.body.revision], ['abierto', p.code, String(Number(revAntes) + 1)]);
  const replay = await http.post(S.recepcion, url(p.id, '/cancelacion/rechazo'), body, {key});
  assert.deepEqual([replay.status, replay.body], [200, r.body], 'la misma operación reproduce su resultado');
  assert.deepEqual(await resueltas(p.id), [{status: 'rechazada', resolved_by: USERS.recepcion, resolution_reason: motivo}]);
  assert.equal((await owner.query('SELECT status FROM payroll_periods WHERE laboratory_id=$1 AND id=$2', [lab, p.id])).rows[0].status, 'abierto');
  const solicitud = (await owner.query('SELECT id FROM payroll_cancellation_requests WHERE laboratory_id=$1 AND period_id=$2', [lab, p.id])).rows[0].id;
  assert.deepEqual(await auditoria(r.key, 'cancelacion_rechazada'), {code: p.code, solicitud, motivo, motivo_solicitud: motivoSolicitud, solicitada_por: N.finanzas,
    avisados: '1'});

  // Fuera de la pausa: la lectura muestra el rechazo (quién, cuándo y por qué, y la solicitud que rechazó) y vuelve a ofrecer
  // calcular, ajustar y cancelar; se calcula y se ajusta.
  let det = await leerPeriodo(p.id, S.finanzas);
  assert.equal(det.cancelacion.solicitud, null);
  assert.deepEqual({...det.cancelacion.rechazada, en: undefined, solicitada_en: undefined}, {id: solicitud, por: N.recepcion, en: undefined, motivo,
    solicitada_por: N.finanzas, solicitada_en: undefined, motivo_solicitud: motivoSolicitud});
  assert.match(det.cancelacion.rechazada.en, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/);
  assert.deepEqual([det.acciones.calcular, det.acciones.ajustar, det.acciones.cancelar, det.acciones.rechazar_cancelacion, det.acciones.autorizar_cancelacion,
    det.cancelacion.autorizacion_bloqueada], [true, true, true, false, false, null]);
  r = await http.post(S.recepcion, url(p.id, '/calculo'), {expected_revision: det.periodo.revision});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  await ajuste(S.recepcion, p.id, P['EMP-01'], '6.00', 'Tras el rechazo');

  // Aviso dirigido solo a quien la pidió (Finanzas), sin montos ni el motivo; nadie más lo ve.
  const avisos = await avisosDe(p.id, 'nomina.cancelacion_rechazada');
  assert.deepEqual(avisos.map(a => [a.audience_user_id, a.audience_permission, a.audience_except_user_id, a.module, a.title]),
    [[USERS.finanzas, null, null, 'nomina', `Cancelación de la nómina ${p.code} rechazada`]]);
  assert.equal(avisos[0].body, `${N.recepcion} rechazó tu solicitud de cancelar ${p.code}: el periodo sigue abierto. El motivo está en Finanzas › Nómina productiva.`);
  assert.doesNotMatch(`${avisos[0].title} ${avisos[0].body}`, /\$|25\.00|6\.00|las correctas/, 'sin montos ni el motivo');
  assert.deepEqual((await panelDe(S.finanzas, p.id, 'nomina.cancelacion_rechazada')).map(n => [n.dirigido, n.read]), [[true, false]]);
  for (const who of ['recepcion', 'coordinador', 'admin', 'lectura']) assert.deepEqual(await panelDe(S[who], p.id, 'nomina.cancelacion_rechazada'), [], who);

  // Ya resuelta: rechazar, autorizar o retirar no tienen solicitud. Se puede volver a pedir: mientras está pendiente, la lectura ya no
  // muestra el rechazo anterior; retirada la nueva, tampoco (la última solicitud ya no es una rechazada).
  for (const accion of [who => rechazar(who, p.id, 'Otra vez (prueba)'), who => autorizar(who, p.id), who => retirar(who, p.id)]) {
    r = await accion(S.coordinador);
    assert.deepEqual([r.status, r.body.code], [409, 'SIN_SOLICITUD']);
  }
  r = await cancelar(S.finanzas, p.id, 'Segunda solicitud (prueba AUD-29)');
  assert.deepEqual([r.status, r.body.cancelacion], [200, 'solicitada'], JSON.stringify(r.body));
  assert.deepEqual((await resueltas(p.id)).map(s => s.status), ['rechazada', 'pendiente']);
  det = await leerPeriodo(p.id, S.recepcion);
  assert.deepEqual([det.cancelacion.rechazada, det.cancelacion.solicitud.por], [null, N.finanzas]);
  r = await retirar(S.finanzas, p.id);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await leerPeriodo(p.id, S.recepcion)).cancelacion.rechazada, null);
});

// ── 7. AUD-30 · Quién autoriza ───────────────────────────────────────────────────────────────────────────────────────
test('AUD-30: con un ajuste en su propia ficha no autoriza aunque no la pidió (409 SEGREGACION_FUNCIONES, con la explicación) pero sí la rechaza; quien solo registró ajustes de otras personas la autoriza', async () => {
  const p = await periodoNuevo('Cuatro ojos S');
  // Recepción registra un ajuste a EMP-06 y Coordinación uno a EMP-05; después la ficha de EMP-06 queda vinculada a la cuenta de
  // Finanzas: Finanzas tiene un ajuste en su propia ficha (lo registró otra persona) y Recepción solo registró ajustes de otras personas.
  await ajuste(S.recepcion, p.id, P['EMP-06'], '-12.00', 'Descuento registrado antes del vínculo');
  await ajuste(S.coordinador, p.id, P['EMP-05'], '18.00', 'Bono de otra persona');
  await vincularFicha(USERS.finanzas);
  try {
    let r = await cancelar(S.coordinador, p.id, 'Fechas equivocadas (prueba AUD-30)');
    assert.deepEqual([r.status, r.body.cancelacion], [200, 'solicitada'], JSON.stringify(r.body));
    // Lo que ve Finanzas: no la autoriza (y cuántos ajustes tiene en su ficha, para explicarlo), sí la rechaza. El corte dice lo mismo.
    let det = await leerPeriodo(p.id, S.finanzas);
    assert.deepEqual([det.acciones.autorizar_cancelacion, det.acciones.rechazar_cancelacion, det.acciones.retirar_cancelacion], [false, true, false]);
    assert.deepEqual([det.cancelacion.autorizacion_bloqueada, det.cancelacion.ajustes.en_ficha_propia], [{ajustes_en_ficha_propia: 1}, 1]);
    const corte = (await http.get(S.finanzas, url(p.id, `/empleados/${P['EMP-06']}`))).body.acciones;
    assert.deepEqual([corte.autorizar_cancelacion, corte.rechazar_cancelacion], [false, true]);
    r = await autorizar(S.finanzas, p.id);
    assert.deepEqual([r.status, r.body.code], [409, 'SEGREGACION_FUNCIONES'], JSON.stringify(r.body));
    assert.match(r.body.message, new RegExp(`tienes 1 ajuste\\(s\\) en tu propia ficha en ${p.code} y la cancelación los descartaría: la autoriza otra persona`));
    assert.deepEqual((await resueltas(p.id)).map(s => s.status), ['pendiente'], 'sigue pendiente');
    // Rechazar no descarta nada: Finanzas, con el ajuste en su ficha, la rechaza.
    r = await rechazar(S.finanzas, p.id, 'No se cancela: el periodo está bien (prueba AUD-30)');
    assert.deepEqual([r.status, r.body.status], [200, 'abierto'], JSON.stringify(r.body));

    // Coordinación la vuelve a pedir. Recepción registró un ajuste en una ficha ajena (EMP-06) y no tiene ajustes en la suya: la autoriza.
    r = await cancelar(S.coordinador, p.id, 'Fechas equivocadas, otra vez (prueba AUD-30)');
    assert.deepEqual([r.status, r.body.cancelacion], [200, 'solicitada'], JSON.stringify(r.body));
    det = await leerPeriodo(p.id, S.recepcion);
    assert.deepEqual([det.acciones.autorizar_cancelacion, det.cancelacion.autorizacion_bloqueada, det.cancelacion.ajustes.en_ficha_propia], [true, null, 0]);
    r = await autorizar(S.recepcion, p.id);
    assert.deepEqual([r.status, r.body.status], [200, 'cancelado'], JSON.stringify(r.body));
    assert.deepEqual((await resueltas(p.id)).map(s => [s.status, s.resolved_by]), [['rechazada', USERS.finanzas], ['autorizada', USERS.recepcion]]);
    assert.equal((await auditoria(r.key, 'periodo_cancelado')).excepciones_cuatro_ojos, undefined, 'con la regla encendida no hay excepción');
  } finally {
    await vincularFicha(null);
  }
});

test('AUD-30: con la regla apagada, quien tiene ajustes en su propia ficha autoriza la cancelación y la auditoría deja la excepción (una sola)', async () => {
  const original = (await politica()).payload;
  const p = await periodoNuevo('Cuatro ojos T');
  await ajuste(S.recepcion, p.id, P['EMP-06'], '-9.00', 'Descuento registrado antes del vínculo');
  await vincularFicha(USERS.finanzas);
  try {
    // Coordinación la pide con la regla encendida (queda la solicitud); después Administración apaga la regla.
    let r = await cancelar(S.coordinador, p.id, 'Pendiente antes de apagar (prueba AUD-30)');
    assert.deepEqual([r.status, r.body.cancelacion], [200, 'solicitada'], JSON.stringify(r.body));
    assert.equal((await leerPeriodo(p.id, S.finanzas)).acciones.autorizar_cancelacion, false);
    const M = 'Prueba AUD-30: una sola persona autoriza';
    const apagada = await politicaOk(S.admin, x => ({...x, separar_cancelacion_con_ajustes: false}), M);
    const det = await leerPeriodo(p.id, S.finanzas);
    assert.deepEqual([det.acciones.autorizar_cancelacion, det.cancelacion.autorizacion_bloqueada], [true, null]);
    r = await autorizar(S.finanzas, p.id);
    assert.deepEqual([r.status, r.body.status], [200, 'cancelado'], JSON.stringify(r.body));
    const datos = await auditoria(r.key, 'periodo_cancelado');
    assert.match(datos.excepciones_cuatro_ojos, new RegExp(`^separar_cancelacion_con_ajustes \\(política rev\\. ${apagada.revision}, apagada por ${N.admin} el .+: ${M}\\)$`));
    assert.deepEqual((await resueltas(p.id)).map(s => [s.status, s.resolved_by]), [['autorizada', USERS.finanzas]]);
  } finally {
    await vincularFicha(null);
    await politicaOk(S.admin, () => structuredClone(original), 'Fin de la prueba AUD-30 (política original)');
  }
});

// Revisión de aud2/nomina2: la prueba anterior tiene una sola causa (Finanzas no la pidió), y su expresión (`.+` anclada) aceptaría
// también dos excepciones unidas con «; ». Aquí concurren las dos causas: quien la pidió y además tiene un ajuste en su propia ficha.
test('AUD-30: con la regla apagada, quien la pidió y además tiene un ajuste en su propia ficha la autoriza; la auditoría deja una sola excepción', async () => {
  const original = (await politica()).payload;
  const p = await periodoNuevo('Cuatro ojos W');
  await ajuste(S.recepcion, p.id, P['EMP-06'], '-7.00', 'Descuento registrado antes del vínculo');
  await vincularFicha(USERS.finanzas);
  try {
    // Con la regla encendida, Finanzas (un ajuste en su ficha, que registró otra persona) deja la solicitud y no la autoriza.
    let r = await cancelar(S.finanzas, p.id, 'Las dos causas a la vez (prueba AUD-30)');
    assert.deepEqual([r.status, r.body.cancelacion], [200, 'solicitada'], JSON.stringify(r.body));
    r = await autorizar(S.finanzas, p.id);
    assert.deepEqual([r.status, r.body.code], [409, 'SEGREGACION_FUNCIONES'], JSON.stringify(r.body));
    const M = 'Prueba AUD-30: las dos causas a la vez';
    const apagada = await politicaOk(S.admin, x => ({...x, separar_cancelacion_con_ajustes: false}), M);
    r = await autorizar(S.finanzas, p.id);
    assert.deepEqual([r.status, r.body.status], [200, 'cancelado'], JSON.stringify(r.body));
    const datos = await auditoria(r.key, 'periodo_cancelado');
    assert.match(datos.excepciones_cuatro_ojos, new RegExp(`^separar_cancelacion_con_ajustes \\(política rev\\. ${apagada.revision}, apagada por ${N.admin} el [^;]+: ${M}\\)$`),
      'una sola excepción');
    assert.equal(datos.solicitada_por, N.finanzas);
    assert.deepEqual((await resueltas(p.id)).map(s => [s.status, s.resolved_by]), [['autorizada', USERS.finanzas]]);
  } finally {
    await vincularFicha(null);
    await politicaOk(S.admin, () => structuredClone(original), 'Fin de la prueba AUD-30 (política original)');
  }
});

// ── 8. AUD-31 · Aviso al pedir la cancelación ───────────────────────────────────────────────────────────────────────
test('AUD-31: al pedir la cancelación, aviso en el panel a quienes pueden aprobar la nómina (no a quien la pidió ni a quien no tiene el permiso), sin montos; su regla se configura en Avisos', async () => {
  const KIND = 'nomina.cancelacion_solicitada';
  const p = await periodoNuevo('Cuatro ojos U');
  await ajuste(S.coordinador, p.id, P['EMP-05'], '33.00', 'Bono de otra persona');
  // La regla del aviso (semilla): en el panel, para aprobar nómina; se cambia como las demás.
  const regla = async () => (await http.get(S.admin, '/api/v1/configuracion/avisos/reglas')).body.items.find(x => x.kind === KIND);
  const inicial = await regla();
  assert.deepEqual([inicial.panel, inicial.email, inicial.audience_permission], [true, false, 'nomina.aprobar']);
  const sinLeer = async who => Number((await http.get(who, '/api/v1/avisos?limit=1')).body.counts.no_leidos);
  const antes = {finanzas: await sinLeer(S.finanzas), recepcion: await sinLeer(S.recepcion)};

  let r = await cancelar(S.finanzas, p.id, 'Fechas equivocadas (prueba AUD-31)');
  assert.deepEqual([r.status, r.body.cancelacion], [200, 'solicitada'], JSON.stringify(r.body));
  const avisos = await avisosDe(p.id, KIND);
  assert.deepEqual(avisos.map(a => [a.severity, a.module, a.audience_permission, a.audience_user_id, a.audience_except_user_id, a.title]),
    [['advertencia', 'nomina', 'nomina.aprobar', null, USERS.finanzas, `Cancelación de la nómina ${p.code} solicitada`]]);
  assert.match(avisos[0].body, new RegExp(`^${N.finanzas} pidió cancelar .+ \\(${p.code}\\)\\. El periodo queda en pausa hasta que otra persona con permiso de aprobar `
    + 'la nómina autorice o rechace la solicitud, o quien la pidió la retire\\.$'));
  assert.doesNotMatch(`${avisos[0].title} ${avisos[0].body}`, /\$|33\.00|Fechas equivocadas/, 'sin montos ni el motivo');
  // En el panel: Recepción y Coordinación (aprobar nómina) lo ven y lo cuentan; Finanzas, que la pidió, no lo ve, no lo cuenta ni lo
  // marca; Dirección y Administración (sin aprobar nómina) no lo ven.
  for (const who of ['recepcion', 'coordinador']) {
    assert.deepEqual((await panelDe(S[who], p.id, KIND)).map(n => [n.dirigido, n.read, n.severity]), [[false, false, 'advertencia']], who);
  }
  for (const who of ['finanzas', 'lectura', 'admin']) assert.deepEqual(await panelDe(S[who], p.id, KIND), [], who);
  assert.deepEqual([await sinLeer(S.finanzas), await sinLeer(S.recepcion)], [antes.finanzas, antes.recepcion + 1]);
  const id = (await panelDe(S.recepcion, p.id, KIND))[0].id;
  let m = await http.post(S.finanzas, '/api/v1/avisos/lectura', {ids: [id], leido: true});
  assert.deepEqual([m.status, m.body.changed], [200, '0'], 'quien la pidió no lo marca');
  m = await http.post(S.finanzas, '/api/v1/avisos/lectura', {todos: true, leido: true});
  assert.equal(m.status, 200);
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM notification_reads WHERE laboratory_id=$1 AND notification_id=$2 AND user_id=$3',
    [lab, id, USERS.finanzas])).rows[0].n, 0, '«marcar todos» tampoco lo marca');
  m = await http.post(S.recepcion, '/api/v1/avisos/lectura', {ids: [id], leido: true});
  assert.deepEqual([m.status, m.body.changed], [200, '1']);

  // Configurable: con el panel apagado no se avisa; con otra audiencia le llega a ese permiso, y sigue sin llegar a quien la pide.
  const guardarRegla = async cambio => {
    const cur = await regla();
    const w = await http.post(S.admin, `/api/v1/configuracion/avisos/reglas/${KIND}`, {expected_revision: cur.revision, panel: cur.panel, email: cur.email,
      audience_permission: cur.audience_permission, ...cambio});
    assert.equal(w.status, 200, JSON.stringify(w.body));
  };
  try {
    assert.equal((await retirar(S.finanzas, p.id)).status, 200);
    await guardarRegla({panel: false});
    r = await cancelar(S.finanzas, p.id, 'Con el aviso apagado (prueba AUD-31)');
    assert.deepEqual([r.status, r.body.cancelacion], [200, 'solicitada'], JSON.stringify(r.body));
    assert.equal((await avisosDe(p.id, KIND)).length, 1, 'con el panel apagado no hay aviso nuevo');
    assert.equal((await retirar(S.finanzas, p.id)).status, 200);
    // Otra audiencia que también tiene quien la pide (Finanzas y Dirección leen Finanzas): la ve Dirección y no quien la pidió.
    await guardarRegla({panel: true, audience_permission: 'finanzas.leer'});
    r = await cancelar(S.finanzas, p.id, 'Con otra audiencia (prueba AUD-31)');
    assert.deepEqual([r.status, r.body.cancelacion], [200, 'solicitada'], JSON.stringify(r.body));
    const ultimo = (await avisosDe(p.id, KIND)).at(-1);
    assert.deepEqual([ultimo.audience_permission, ultimo.audience_except_user_id], ['finanzas.leer', USERS.finanzas]);
    assert.equal((await panelDe(S.lectura, p.id, KIND)).length, 1, 'Dirección (finanzas.leer) lo ve');
    assert.equal((await panelDe(S.finanzas, p.id, KIND)).length, 0, 'quien la pidió sigue sin verlo');
  } finally {
    await guardarRegla({panel: inicial.panel, email: inicial.email, audience_permission: inicial.audience_permission});
  }
});

// ── 9. AUD-32 · «Quien calcula no aprueba» ──────────────────────────────────────────────────────────────────────────
test('AUD-32: apagar «Quien calcula no aprueba» sin «Política de nómina» responde 403 y no escribe; encenderla, 200; con el permiso se apaga y queda en la bitácora', async () => {
  const original = (await politica()).payload;
  assert.equal(original.separar_calculo_y_aprobacion, false, 'la semilla la trae apagada');
  try {
    // Encenderla no exige el permiso (Finanzas, con «Pagos y costos» y finanzas.configurar).
    const encendida = await politicaOk(S.finanzas, x => ({...x, separar_calculo_y_aprobacion: true}), 'Encender sin el permiso (prueba AUD-32)');
    assert.equal((await politica()).payload.separar_calculo_y_aprobacion, true);
    // Apagarla sin el permiso: 403 con su nombre, y nada se escribe; tampoco junto con un cambio permitido.
    for (const cambiar of [x => ({...x, separar_calculo_y_aprobacion: false}), x => ({...x, separar_calculo_y_aprobacion: false, metodos_pago: ['efectivo']})]) {
      const r = await guardarPolitica(S.finanzas, cambiar, 'Apagar sin el permiso (prueba AUD-32)');
      assert.deepEqual([r.status, r.body.code], [403, 'APAGAR_REGLA_NO_AUTORIZADO'], JSON.stringify(r.body));
      assert.match(r.body.message, /apagar «Quien calcula no aprueba» exige el permiso «Política de nómina» \(nomina\.politica\)/);
      assert.equal((await politica()).revision, encendida.revision, 'nada se escribe');
    }
    // Editar otro campo con ella encendida no es apagarla: 200.
    await politicaOk(S.finanzas, x => ({...x, metodos_pago: ['transferencia']}), 'Solo métodos con la regla encendida (prueba AUD-32)');
    // Con el permiso (Administración) se apaga, con motivo en la bitácora de Configuración.
    const motivo = 'Prueba AUD-32: una sola persona calcula y aprueba';
    const apagada = await politicaOk(S.admin, x => ({...x, separar_calculo_y_aprobacion: false}), motivo);
    const bitacora = await auditoria(apagada.operation_id, 'configuracion_guardada');
    assert.deepEqual([bitacora.scope, bitacora.reason, bitacora.revision], ['nomina.politica', motivo, apagada.revision]);
    assert.equal((await politica()).payload.separar_calculo_y_aprobacion, false);
    // Ya apagada, guardarla apagada (con otro cambio) no es apagarla: Finanzas edita sin el permiso.
    await politicaOk(S.finanzas, x => ({...x, metodos_pago: ['transferencia', 'efectivo']}), 'Métodos con la regla apagada (prueba AUD-32)');
  } finally {
    await politicaOk(S.admin, () => structuredClone(original), 'Fin de la prueba AUD-32 (política original)');
  }
});

// ── 10. La base (066) ────────────────────────────────────────────────────────────────────────────────────────────────
test('AUD-29 y AUD-31 (066): la base repite el rechazo (otra persona, una sola vez, con motivo; sin pausa después) y un aviso que excluye a una persona va a un permiso', async () => {
  const p = await periodoNuevo('Cuatro ojos V');
  const api = poolRuntime(config);
  const resolver = (c, id, actor, op, motivo, status = 'rechazada') => c.query(`UPDATE payroll_cancellation_requests SET status=$5,resolved_by=$3,
    resolved_at=clock_timestamp(),resolved_operation_id=$4,resolution_reason=$6 WHERE laboratory_id=$1 AND id=$2`, [lab, id, actor, op, status, motivo]);
  try {
    await enTransaccion(owner, async c => {
      const op = await operacion(c, config, {actor: USERS.finanzas, command: 'cancelarPeriodoNomina'});
      // Nace sin motivo de rechazo.
      await c.query('SAVEPOINT a');
      await assert.rejects(c.query(`INSERT INTO payroll_cancellation_requests(laboratory_id,id,period_id,reason,requested_by,operation_id,resolution_reason)
        VALUES($1,gen_random_uuid(),$2,'Prueba en la base (AUD-29)',$3,$4,'Motivo al nacer')`, [lab, p.id, USERS.finanzas, op]), /SOLICITUD_NACE_PENDIENTE/);
      await c.query('ROLLBACK TO SAVEPOINT a');
      const id = randomUUID();
      await c.query(`INSERT INTO payroll_cancellation_requests(laboratory_id,id,period_id,reason,requested_by,operation_id)
        VALUES($1,$2,$3,'Prueba en la base (AUD-29)',$4,$5)`, [lab, id, p.id, USERS.finanzas, op]);
      const opF = await operacion(c, config, {actor: USERS.finanzas, command: 'rechazarCancelacionNomina'});
      const opR = await operacion(c, config, {actor: USERS.recepcion, command: 'rechazarCancelacionNomina'});
      // Quien la pidió no la rechaza; una rechazada lleva motivo (no en blanco) y el motivo es solo del rechazo.
      for (const [actor, operacionId, motivo, status, re] of [
        [USERS.finanzas, opF, 'La rechazo yo (prueba)', 'rechazada', /RECHAZO_NO_PERMITIDO/],
        [USERS.recepcion, opR, null, 'rechazada', /payroll_cancellation_requests_rechazo/],
        [USERS.recepcion, opR, '   ', 'rechazada', /payroll_cancellation_requests_resolution_reason_check/],
        [USERS.finanzas, opF, 'Motivo en un retiro (prueba)', 'retirada', /payroll_cancellation_requests_rechazo/],
      ]) {
        await c.query('SAVEPOINT b');
        await assert.rejects(resolver(c, id, actor, operacionId, motivo, status), re, `${status} por ${actor} con ${JSON.stringify(motivo)}`);
        await c.query('ROLLBACK TO SAVEPOINT b');
      }
      // Otra persona la rechaza con motivo; ya resuelta no cambia (ni su motivo) y el periodo ya no está en pausa (admite un ajuste).
      await resolver(c, id, USERS.recepcion, opR, 'Rechazo en la base (prueba AUD-29)');
      await c.query('SAVEPOINT d');
      await assert.rejects(c.query("UPDATE payroll_cancellation_requests SET resolution_reason='Otro motivo' WHERE laboratory_id=$1 AND id=$2", [lab, id]),
        /SOLICITUD_RESUELTA/);
      await c.query('ROLLBACK TO SAVEPOINT d');
      const opA = await operacion(c, config, {actor: USERS.recepcion, command: 'registrarAjusteNomina'});
      await c.query(`INSERT INTO payroll_adjustments(laboratory_id,id,period_id,staff_id,amount,reason,created_by,operation_id)
        VALUES($1,gen_random_uuid(),$2,$3,1,'Tras el rechazo (prueba)',$4,$5)`, [lab, p.id, P['EMP-05'], USERS.recepcion, opA]);
    });
    // Un aviso dirigido no excluye a nadie (ya es de una persona); uno por permiso, sí puede.
    await enTransaccion(api, async x => {
      await assert.rejects(x.query(`INSERT INTO notifications(laboratory_id,id,kind,severity,module,title,audience_user_id,audience_except_user_id)
        VALUES($1,gen_random_uuid(),'nomina.cancelacion_rechazada','info','nomina','Prueba',$2,$3)`, [lab, USERS.finanzas, USERS.recepcion]), /notifications_excepcion/);
    });
    await enTransaccion(api, async x => {
      await x.query(`INSERT INTO notifications(laboratory_id,id,kind,severity,module,title,audience_permission,audience_except_user_id)
        VALUES($1,gen_random_uuid(),'nomina.cancelacion_solicitada','info','nomina','Prueba',$2,$3)`, [lab, 'nomina.aprobar', USERS.finanzas]);
    });
  } finally {await api.end();}
  // El runtime escribe el motivo del rechazo (y nada más de la solicitud fuera de su resolución); el contrato de 066 lo declara.
  const priv = (await owner.query(`SELECT has_column_privilege($1,'public.payroll_cancellation_requests','resolution_reason','UPDATE') AS motivo,
    has_column_privilege($1,'public.payroll_cancellation_requests','reason','UPDATE') AS solicitud`, [config.db.user])).rows[0];
  assert.deepEqual(priv, {motivo: true, solicitud: false});
  assert.deepEqual(RUNTIME_PRIVILEGES_BY_MIGRATION['066_rechazo_y_aviso_cancelacion_nomina.sql'], {columns: {payroll_cancellation_requests: {UPDATE: ['resolution_reason']}}});
  await enTransaccion(owner, async c => {
    const role = (await c.query('SELECT oid FROM pg_roles WHERE rolname=$1', [config.db.user])).rows[0].oid;
    assert.deepEqual(await runtimePrivilegeDrift(c, role), {extra: [], missing: [], triggers: []});
  });
  assert.deepEqual(await solicitudes(p.id), [], 'nada quedó en la base');
});

// ── 11. AUD-48 · Aviso de una solicitud ya resuelta ────────────────────────────────────────────────────────────────────
const SOLICITADA = 'nomina.cancelacion_solicitada', RESUELTA = 'nomina.cancelacion_resuelta';
// Marcas de lectura de un aviso (de quién) y lo que ve una sesión de los avisos de un tipo del periodo (leído o no).
const lecturasDe = async notificationId => (await owner.query('SELECT user_id FROM notification_reads WHERE laboratory_id=$1 AND notification_id=$2 ORDER BY user_id',
  [lab, notificationId])).rows.map(r => r.user_id);
const leidos = async (who, periodId, kind) => (await panelDe(who, periodId, kind)).map(n => n.read);
const sinLeerDe = async who => Number((await http.get(who, '/api/v1/avisos?limit=1')).body.counts.no_leidos);
// Usuarios activos que hoy pueden aprobar la nómina (alcance laboratorio, directo o por rol): los destinatarios del aviso.
const conAprobarNomina = async () => (await owner.query(`SELECT u.id FROM users u WHERE u.laboratory_id=$1 AND u.active AND (
    EXISTS(SELECT 1 FROM user_grants g WHERE g.laboratory_id=u.laboratory_id AND g.user_id=u.id AND g.permission='nomina.aprobar' AND g.scope='laboratorio')
    OR EXISTS(SELECT 1 FROM user_roles ur JOIN role_permissions rp ON (rp.laboratory_id,rp.role_id)=(ur.laboratory_id,ur.role_id)
      WHERE ur.laboratory_id=u.laboratory_id AND ur.user_id=u.id AND rp.permission='nomina.aprobar' AND rp.scope='laboratorio')) ORDER BY u.id`, [lab])).rows.map(r => r.id);

test('AUD-48: al rechazar la solicitud, su aviso queda leído para todos sus destinatarios y sale otro a la misma audiencia que dice cómo se resolvió, sin quien la pidió ni quien la rechazó', async () => {
  const p = await periodoNuevo('Cuatro ojos Z');
  await ajuste(S.coordinador, p.id, P['EMP-05'], '18.00', 'Bono de otra persona');
  let r = await cancelar(S.finanzas, p.id, 'Fechas equivocadas (prueba AUD-48)');
  assert.deepEqual([r.status, r.body.cancelacion], [200, 'solicitada'], JSON.stringify(r.body));
  const [solicitada] = await avisosDe(p.id, SOLICITADA);
  for (const who of ['recepcion', 'coordinador']) assert.deepEqual(await leidos(S[who], p.id, SOLICITADA), [false], who);
  assert.deepEqual(await lecturasDe(solicitada.id), []);
  const antes = {recepcion: await sinLeerDe(S.recepcion), coordinador: await sinLeerDe(S.coordinador), finanzas: await sinLeerDe(S.finanzas)};

  const key = randomUUID(), cuerpo = {expected_revision: await revisionDe(p.id), motivo: 'Las fechas son correctas (prueba AUD-48)'};
  r = await http.post(S.recepcion, url(p.id, '/cancelacion/rechazo'), cuerpo, {key});
  assert.deepEqual([r.status, r.body.status], [200, 'abierto'], JSON.stringify(r.body));
  // 1. El aviso de la solicitud queda leído para todos sus destinatarios: quien hoy puede aprobar la nómina, menos quien la pidió.
  assert.deepEqual(await lecturasDe(solicitada.id), (await conAprobarNomina()).filter(u => u !== USERS.finanzas));
  for (const who of ['recepcion', 'coordinador']) assert.deepEqual(await leidos(S[who], p.id, SOLICITADA), [true], who);
  // 2. Sale el aviso de cómo se resolvió, a la misma audiencia (aprobar nómina, sin quien la pidió) y sin quien la rechazó.
  const res = await avisosDe(p.id, RESUELTA);
  assert.deepEqual(res.map(a => [a.severity, a.module, a.audience_permission, a.audience_user_id, a.audience_except_user_id, a.audience_except_user_id_2, a.title]),
    [['info', 'nomina', 'nomina.aprobar', null, USERS.finanzas, USERS.recepcion, `La cancelación de ${p.code} se rechazó`]]);
  assert.match(res[0].body, new RegExp(`^${N.recepcion} rechazó la solicitud de ${N.finanzas} para cancelar .+ \\(${p.code}\\): el periodo sigue abierto\\.$`));
  assert.doesNotMatch(`${res[0].title} ${res[0].body}`, /\$|18\.00|Fechas equivocadas|correctas/, 'sin montos ni motivos');
  // En el panel: Coordinación lo ve sin leer; quien la pidió, quien la rechazó y quien no aprueba la nómina, no.
  assert.deepEqual(await leidos(S.coordinador, p.id, RESUELTA), [false]);
  for (const who of ['finanzas', 'recepcion', 'lectura', 'admin']) assert.deepEqual(await panelDe(S[who], p.id, RESUELTA), [], who);
  // Contadores: Recepción tiene uno menos sin leer (la solicitud); Coordinación, igual (la solicitud leída, la resolución nueva);
  // Finanzas, uno más (el aviso dirigido de AUD-29, que sigue saliendo).
  assert.deepEqual([await sinLeerDe(S.recepcion), await sinLeerDe(S.coordinador), await sinLeerDe(S.finanzas)],
    [antes.recepcion - 1, antes.coordinador, antes.finanzas + 1]);
  assert.equal((await avisosDe(p.id, 'nomina.cancelacion_rechazada')).length, 1);
  // La misma operación reproduce su resultado sin otro aviso.
  const replay = await http.post(S.recepcion, url(p.id, '/cancelacion/rechazo'), cuerpo, {key});
  assert.deepEqual([replay.status, replay.body], [200, r.body]);
  assert.equal((await avisosDe(p.id, RESUELTA)).length, 1);
  // 3. La marca es de cada persona: Coordinación lo deja «no leído» y para los demás sigue leído.
  const m = await http.post(S.coordinador, '/api/v1/avisos/lectura', {ids: [solicitada.id], leido: false});
  assert.deepEqual([m.status, m.body.changed], [200, '1']);
  assert.deepEqual([await leidos(S.coordinador, p.id, SOLICITADA), await leidos(S.recepcion, p.id, SOLICITADA)], [[false], [true]]);
});

test('AUD-48: al retirarla, «se retiró» va a quienes aprueban la nómina menos quien la pidió (que la retiró); al autorizar otra, «se autorizó», sin quien la pidió ni quien la autorizó, y los dos avisos de solicitud quedan leídos', async () => {
  const p = await periodoNuevo('Cuatro ojos AA');
  await ajuste(S.coordinador, p.id, P['EMP-05'], '21.00', 'Bono de otra persona');
  let r = await cancelar(S.finanzas, p.id, 'Primera solicitud (prueba AUD-48)');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await retirar(S.finanzas, p.id);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  let res = await avisosDe(p.id, RESUELTA);
  assert.deepEqual(res.map(a => [a.title, a.audience_permission, a.audience_except_user_id, a.audience_except_user_id_2]),
    [[`La cancelación de ${p.code} se retiró`, 'nomina.aprobar', USERS.finanzas, null]], 'quien la retiró es quien la pidió: una sola persona fuera');
  assert.match(res[0].body, new RegExp(`^${N.finanzas} retiró su solicitud de cancelar .+ \\(${p.code}\\): el periodo sigue abierto\\.$`));
  for (const who of ['recepcion', 'coordinador']) {
    assert.deepEqual([await leidos(S[who], p.id, SOLICITADA), await leidos(S[who], p.id, RESUELTA)], [[true], [false]], who);
  }
  assert.deepEqual(await panelDe(S.finanzas, p.id, RESUELTA), []);

  // Otra solicitud: su aviso nace sin leer; Recepción la autoriza y quedan leídos los dos avisos de solicitud del periodo.
  r = await cancelar(S.finanzas, p.id, 'Segunda solicitud (prueba AUD-48)');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  for (const who of ['recepcion', 'coordinador']) assert.deepEqual((await leidos(S[who], p.id, SOLICITADA)).sort(), [false, true], who);
  r = await autorizar(S.recepcion, p.id);
  assert.deepEqual([r.status, r.body.status], [200, 'cancelado'], JSON.stringify(r.body));
  for (const who of ['recepcion', 'coordinador']) assert.deepEqual(await leidos(S[who], p.id, SOLICITADA), [true, true], who);
  res = await avisosDe(p.id, RESUELTA);
  const autorizada = res.find(a => a.title.endsWith('se autorizó'));
  assert.deepEqual([res.length, autorizada.title, autorizada.audience_permission, autorizada.audience_except_user_id, autorizada.audience_except_user_id_2],
    [2, `La cancelación de ${p.code} se autorizó`, 'nomina.aprobar', USERS.finanzas, USERS.recepcion]);
  assert.match(autorizada.body, new RegExp(`^${N.recepcion} autorizó la cancelación de .+ \\(${p.code}\\) que pidió ${N.finanzas}: el periodo quedó cancelado\\.$`));
  assert.doesNotMatch(`${autorizada.title} ${autorizada.body}`, /\$|21\.00|Segunda solicitud/, 'sin montos ni motivos');
  assert.deepEqual((await panelDe(S.coordinador, p.id, RESUELTA)).map(n => n.title).sort(),
    [`La cancelación de ${p.code} se autorizó`, `La cancelación de ${p.code} se retiró`]);
  assert.deepEqual((await panelDe(S.recepcion, p.id, RESUELTA)).map(n => n.title), [`La cancelación de ${p.code} se retiró`], 'quien autorizó no recibe «se autorizó»');
  assert.deepEqual(await panelDe(S.finanzas, p.id, RESUELTA), []);
});

test('AUD-48: el aviso de la resolución se configura en Configuración › Avisos: con el panel apagado no sale (el de la solicitud igual queda leído); con otra audiencia llega a ese permiso, sin las dos personas', async () => {
  const regla = async () => (await http.get(S.admin, '/api/v1/configuracion/avisos/reglas')).body.items.find(x => x.kind === RESUELTA);
  const inicial = await regla();
  assert.deepEqual([inicial.panel, inicial.email, inicial.audience_permission], [true, false, 'nomina.aprobar'], 'regla de fábrica del catálogo de avisos');
  const guardarRegla = async cambio => {
    const cur = await regla();
    const w = await http.post(S.admin, `/api/v1/configuracion/avisos/reglas/${RESUELTA}`, {expected_revision: cur.revision, panel: cur.panel, email: cur.email,
      audience_permission: cur.audience_permission, ...cambio});
    assert.equal(w.status, 200, JSON.stringify(w.body));
  };
  const p = await periodoNuevo('Cuatro ojos AB');
  await ajuste(S.coordinador, p.id, P['EMP-05'], '9.00', 'Bono de otra persona');
  try {
    await guardarRegla({panel: false});
    let r = await cancelar(S.finanzas, p.id, 'Con el aviso de resolución apagado (prueba AUD-48)');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    r = await rechazar(S.recepcion, p.id, 'Sigue abierto (prueba AUD-48)');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(await avisosDe(p.id, RESUELTA), [], 'con el panel apagado no hay aviso de resolución');
    for (const who of ['recepcion', 'coordinador']) assert.deepEqual(await leidos(S[who], p.id, SOLICITADA), [true], who);
    // Otra audiencia que también tiene quien la pide (Finanzas y Dirección leen Finanzas): la ve Dirección, no quien la pidió y la retiró.
    await guardarRegla({panel: true, audience_permission: 'finanzas.leer'});
    r = await cancelar(S.finanzas, p.id, 'Con otra audiencia (prueba AUD-48)');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    r = await retirar(S.finanzas, p.id);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const [res] = await avisosDe(p.id, RESUELTA);
    assert.deepEqual([res.audience_permission, res.audience_except_user_id, res.audience_except_user_id_2], ['finanzas.leer', USERS.finanzas, null]);
    assert.equal((await panelDe(S.lectura, p.id, RESUELTA)).length, 1, 'Dirección (finanzas.leer) lo ve');
    assert.deepEqual(await panelDe(S.finanzas, p.id, RESUELTA), [], 'quien la pidió y la retiró, no');
  } finally {
    await guardarRegla({panel: inicial.panel, email: inicial.email, audience_permission: inicial.audience_permission});
  }
});

// ── 12. AUD-46 · Rastro con «Quien calcula no aprueba» apagada ─────────────────────────────────────────────────────────
// Calcula con `calcula` y envía a revisión con `envia` (sin incidencias); devuelve la revisión del periodo en revisión.
async function calcularYEnviar(p, calcula, envia = calcula) {
  let r = await http.post(calcula, url(p.id, '/calculo'), {expected_revision: await revisionDe(p.id)});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.incidents, 0, 'sin incidencias');
  r = await http.post(envia, url(p.id, '/revision'), {expected_revision: await revisionDe(p.id)});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.revision;
}
const REGLA_CALCULO = 'separar_calculo_y_aprobacion';

test('AUD-46: con «Quien calcula no aprueba» apagada, aprobar lo que uno mismo calculó deja la excepción en la auditoría (la versión que la apagó) y el periodo la lista con quién, cuándo y por qué', async () => {
  const original = (await politica()).payload;
  const M = 'Prueba AUD-46: una sola persona calcula y aprueba';
  try {
    // Encendida (Finanzas la enciende sin «Política de nómina») y apagada por Administración con motivo: el tramo apagado empieza en
    // esa versión. Una edición posterior de otro campo no cambia a quién ni a qué motivo se atribuye (R21).
    await politicaOk(S.finanzas, x => ({...x, [REGLA_CALCULO]: true}), 'Encender (prueba AUD-46)');
    const apagada = await politicaOk(S.admin, x => ({...x, [REGLA_CALCULO]: false}), M);
    const fecha = (await politica()).versiones.find(v => v.revision === apagada.revision).created_at;
    await politicaOk(S.finanzas, x => ({...x, metodos_pago: ['transferencia']}), 'Solo métodos de pago (prueba AUD-46)');
    const p = await periodoNuevo('Cuatro ojos W');
    const esperada = {regla: REGLA_CALCULO, etiqueta: 'Quien calcula no aprueba', revision: apagada.revision, desde: fecha, por: N.admin, motivo: M};
    let det = await leerPeriodo(p.id);
    assert.deepEqual(det.cuatro_ojos.apagadas.filter(x => x.regla === REGLA_CALCULO), [esperada], 'la lista de reglas apagadas la nombra');
    assert.equal(det.cuatro_ojos.configurada, true);
    // Recepción calcula, envía a revisión y aprueba: se aprueba y la auditoría deja la excepción con la versión que la apagó.
    const rev = await calcularYEnviar(p, S.recepcion);
    const r = await http.post(S.recepcion, url(p.id, '/aprobacion'), {expected_revision: rev});
    assert.deepEqual([r.status, r.body.status], [200, 'aprobado'], JSON.stringify(r.body));
    const datos = await auditoria(r.key, 'periodo_aprobado');
    assert.deepEqual(datos, {code: p.code, excepciones_cuatro_ojos: `${REGLA_CALCULO} (política rev. ${apagada.revision}, apagada por ${N.admin} el ${fecha}: ${M})`});
    // También en el periodo ya aprobado la lista sigue diciendo quién la apagó, cuándo y por qué.
    det = await leerPeriodo(p.id);
    assert.deepEqual(det.cuatro_ojos.apagadas.filter(x => x.regla === REGLA_CALCULO), [esperada]);
  } finally {
    await politicaOk(S.admin, () => structuredClone(original), 'Fin de la prueba AUD-46 (política original)');
  }
});

test('AUD-46: si aprueba otra persona no hay excepción; con la regla encendida no aprueba quien calculó ni quien envió a revisión (409) y la regla no se lista', async () => {
  const original = (await politica()).payload;
  try {
    // Apagada, aprueba otra persona que no calculó ni envió a revisión: sin excepción.
    await politicaOk(S.admin, x => ({...x, [REGLA_CALCULO]: false}), 'Apagada (prueba AUD-46)');
    let p = await periodoNuevo('Cuatro ojos X');
    let rev = await calcularYEnviar(p, S.finanzas);
    let r = await http.post(S.recepcion, url(p.id, '/aprobacion'), {expected_revision: rev});
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(await auditoria(r.key, 'periodo_aprobado'), {code: p.code}, 'aprobó otra persona: la auditoría no deja excepción');
    // Revisión de aud3/avisos: apagada, aprueba quien solo envió a revisión (calculó otra persona). Encendida, la regla también lo
    // impide, así que la auditoría deja la excepción, con la versión que la apagó (la misma que lista el periodo).
    p = await periodoNuevo('Cuatro ojos X2');
    rev = await calcularYEnviar(p, S.finanzas, S.recepcion);
    const listada = (await leerPeriodo(p.id)).cuatro_ojos.apagadas.find(x => x.regla === REGLA_CALCULO);
    assert.ok(listada, 'apagada: el periodo la lista');
    r = await http.post(S.recepcion, url(p.id, '/aprobacion'), {expected_revision: rev});
    assert.deepEqual([r.status, r.body.status], [200, 'aprobado'], JSON.stringify(r.body));
    assert.deepEqual(await auditoria(r.key, 'periodo_aprobado'), {code: p.code,
      excepciones_cuatro_ojos: `${REGLA_CALCULO} (política rev. ${listada.revision}, apagada por ${listada.por} el ${listada.desde}: ${listada.motivo})`});
    // Encendida: no se lista; ni quien calculó (Finanzas) ni quien solo envió a revisión (Recepción) aprueban; Coordinación sí, sin excepción.
    await politicaOk(S.finanzas, x => ({...x, [REGLA_CALCULO]: true}), 'Encendida (prueba AUD-46)');
    p = await periodoNuevo('Cuatro ojos Y');
    rev = await calcularYEnviar(p, S.finanzas, S.recepcion);
    assert.ok(!(await leerPeriodo(p.id)).cuatro_ojos.apagadas.some(x => x.regla === REGLA_CALCULO), 'encendida: no aparece entre las apagadas');
    for (const who of [S.finanzas, S.recepcion]) {
      r = await http.post(who, url(p.id, '/aprobacion'), {expected_revision: rev});
      assert.deepEqual([r.status, r.body.code], [409, 'SEGREGACION_FUNCIONES'], JSON.stringify(r.body));
      assert.match(r.body.message, /apruebe una persona distinta de quien calculó y envió a revisión/);
    }
    r = await http.post(S.coordinador, url(p.id, '/aprobacion'), {expected_revision: rev});
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(await auditoria(r.key, 'periodo_aprobado'), {code: p.code});
  } finally {
    await politicaOk(S.admin, () => structuredClone(original), 'Fin de la prueba AUD-46 (política original)');
  }
});
