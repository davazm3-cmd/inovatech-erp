import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import pg from 'pg';
import {owner, sesion, nuevaApp, cliente, config, pagosYCostos, USERS} from './helpers.js';
import {ROLES} from '../src/roles-propuestos.js';
import {AMBITOS, CUATRO_OJOS} from '../src/ajustes/destajo.js';
import {runtimePrivilegeDrift} from '../src/database-identity.js';
import {operacion} from '../src/semillas/_util.js';

// AUD-23 (David, 2026-10-06; revisión de la etapa 3, hallazgos R22 y R23; migración 065), sobre PostgreSQL real con los comandos
// reales:
//  · apagar una regla de cuatro ojos de la política de nómina exige el permiso propio «Política de nómina» (nomina.politica), que
//    de fábrica no tiene ningún rol que ajuste, apruebe o pague; lo asigna Administración. Encenderla o editar otro campo no lo exige.
//    Una regla ausente de la versión vigente (política guardada antes de la 065) cuenta como encendida;
//  · cancelar un periodo abierto con ajustes de otra persona (o en la ficha de quien cancela) lo pide una persona y lo autoriza otra
//    (regla separar_cancelacion_con_ajustes, encendida de fábrica); quien la pidió la retira; mientras tanto el periodo está en
//    pausa. Sin esos ajustes, o con la regla apagada (excepción en la auditoría), la cancelación es directa;
//  · al cancelarse, aviso dirigido a cada persona que registró ajustes descartados (menos a quien cancela), sin montos.
// Datos sintéticos. Cada prueba trabaja en un periodo nuevo (cancela el que esté en curso) y deja la política como estaba.
let app, http;
const S = {};
const P = {};
const N = {};
const lab = config.labId;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
const CON_PAGOS = ['finanzas', 'coordinador'];
const staff = code => owner.query('SELECT id FROM staff_members WHERE laboratory_id=$1 AND employee_code=$2', [lab, code]).then(r => r.rows[0].id);
const nombre = async id => (await owner.query('SELECT display_name FROM users WHERE laboratory_id=$1 AND id=$2', [lab, id])).rows[0].display_name;

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'recepcion', 'finanzas', 'coordinador', 'direccion']) S[u] = await sesion(u);
  for (const code of ['EMP-01', 'EMP-05', 'EMP-06', 'EMP-07']) P[code] = await staff(code);
  for (const u of ['admin', 'recepcion', 'finanzas', 'coordinador']) N[u] = await nombre(USERS[u]);
  // Tres personas que preparan la nómina (nomina.aprobar): Recepción de fábrica; Finanzas y Coordinación con «Pagos y costos», como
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
const avisosDe = async periodId => (await owner.query(`SELECT kind,severity,module,title,body,audience_permission,audience_user_id FROM notifications
  WHERE laboratory_id=$1 AND entity_id=$2 AND kind='nomina.ajustes_descartados' ORDER BY audience_user_id`, [lab, periodId])).rows;
async function ajuste(who, periodId, staffId, monto, motivo) {
  const r = await http.post(who, url(periodId, '/ajustes'), {expected_revision: await revisionDe(periodId), staff_id: staffId, monto, motivo: `${motivo} · SINTÉTICO`});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body;
}
const cancelar = async (who, periodId, motivo) => http.post(who, url(periodId, '/cancelacion'), {expected_revision: await revisionDe(periodId), motivo});
const autorizar = async (who, periodId) => http.post(who, url(periodId, '/cancelacion/autorizacion'), {expected_revision: await revisionDe(periodId)});
const retirar = async (who, periodId) => http.post(who, url(periodId, '/cancelacion/retiro'), {expected_revision: await revisionDe(periodId)});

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
      const quien = (await leerPeriodo(curso.id, S.recepcion)).acciones.autorizar_cancelacion ? S.recepcion : S.finanzas;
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
test('AUD-23: «Política de nómina» existe, ningún rol de fábrica que ajuste, apruebe o pague lo trae (de fábrica solo Administración) y Administración lo asigna desde Configuración', async () => {
  assert.ok((await owner.query("SELECT 1 FROM permissions WHERE code='nomina.politica'")).rowCount, 'el permiso existe');
  // Roles propuestos: ninguno lo trae en su lista; los que ajustan, aprueban o pagan («Pagos y costos») y Finanzas, tampoco.
  assert.deepEqual(Object.entries(ROLES).filter(([, r]) => r.permisos?.includes('nomina.politica')).map(([k]) => k), []);
  for (const k of ['pagos_costos', 'finanzas']) assert.ok(!ROLES[k].permisos.includes('nomina.politica'), k);
  // En la base sembrada: de fábrica solo Administración (recibe los permisos que no son protegidos ni de «Pagos y costos»).
  const deFabrica = (await owner.query(`SELECT r.label FROM role_permissions rp JOIN roles r ON (r.laboratory_id,r.id)=(rp.laboratory_id,rp.role_id)
    WHERE rp.laboratory_id=$1 AND rp.permission='nomina.politica' AND r.label=ANY($2::text[]) ORDER BY 1`, [lab, Object.values(ROLES).map(r => r.label)])).rows.map(r => r.label);
  assert.deepEqual(deFabrica, [ROLES.administracion.label]);
  const ajustaApruebaOPaga = (await owner.query(`SELECT DISTINCT r.label FROM role_permissions rp JOIN roles r ON (r.laboratory_id,r.id)=(rp.laboratory_id,rp.role_id)
    WHERE rp.laboratory_id=$1 AND rp.permission='nomina.politica' AND EXISTS(SELECT 1 FROM role_permissions o WHERE (o.laboratory_id,o.role_id)=(rp.laboratory_id,rp.role_id)
      AND o.permission IN ('nomina.aprobar','nomina.pagar'))`, [lab])).rows;
  assert.deepEqual(ajustaApruebaOPaga, [], 'ningún rol que ajusta, aprueba o paga lo trae');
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

test('AUD-23: apagar una regla de cuatro ojos sin «Política de nómina» responde 403 y no escribe; con el permiso, 200 y queda en la bitácora; encenderla o editar otro campo sin el permiso, 200', async () => {
  const original = (await politica()).payload;
  assert.deepEqual(Object.keys(AMBITOS['nomina.politica'].apagarExige.reglas), Object.keys(CUATRO_OJOS));
  // La lectura dice qué reglas exigen el permiso y si la sesión lo tiene.
  const vista = await politica(S.finanzas);
  assert.deepEqual(vista.apagar_exige, {permiso: 'nomina.politica', etiqueta: 'Política de nómina', reglas: Object.keys(CUATRO_OJOS), puede: false});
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
    // «Quien calcula no aprueba» no es de cuatro ojos: se enciende y se apaga con el permiso de escritura de hoy.
    await politicaOk(S.finanzas, x => ({...x, separar_calculo_y_aprobacion: true}), 'Encender «quien calcula no aprueba» (prueba AUD-23)');
    await politicaOk(S.finanzas, x => ({...x, separar_calculo_y_aprobacion: false}), 'Apagar «quien calcula no aprueba» (prueba AUD-23)');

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
  assert.deepEqual(det.cancelacion, {requiere_autorizacion: true, ajustes: {total: 4, de_otros: 3, en_ficha_propia: 0}, solicitud: null});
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
  assert.equal((await autorizar(S.direccion, p.id)).status, 403);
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
  for (const who of ['recepcion', 'admin', 'direccion']) assert.deepEqual(await panel(S[who]), [], who);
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
  assert.equal((await retirar(S.direccion, p.id)).status, 403);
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
  assert.deepEqual(await avisosDe(p.id), [], 'retirar no avisa a nadie');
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
  assert.deepEqual(det.cancelacion, {requiere_autorizacion: false, ajustes: {total: 1, de_otros: 0, en_ficha_propia: 0}, solicitud: null});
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
    assert.deepEqual(det.cancelacion, {requiere_autorizacion: true, ajustes: {total: 1, de_otros: 0, en_ficha_propia: 1}, solicitud: null});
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
  const api = new pg.Pool(config.db);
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
