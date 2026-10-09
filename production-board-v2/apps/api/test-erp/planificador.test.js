import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {owner, sesion, nuevaApp, cliente, config, USERS} from './helpers.js';
import {estadoPlanificador, tareasPlanificador} from '../src/planificador.js';

// AUD-100 (David, 2026-10-08; migración 076): planificador de tareas periódicas dentro de la API, sobre PostgreSQL real con el
// runtime (innovatech_api) y los comandos reales. Apagado de fábrica; se enciende en Configuración con una frecuencia sin valor de
// fábrica; corre saldos vencidos y alertas de Equipos y Logística (lo de «Evaluar y avisar») con la misma auditoría; cada
// ejecución queda registrada; una por ventana, también con dos ejecuciones a la vez. La prueba no arranca el temporizador: llama
// a app.planificador.tick() con un instante fijo (`ahora`) para elegir la ventana.
let app, http;
const S = {};
const lab = config.labId;
const URL_P = '/api/v1/configuracion/planificador';
// Instantes de ventanas distintas para una frecuencia de 60 minutos (la ventana empieza en la hora en punto del laboratorio).
const T1 = '2026-10-08T15:05:00Z', T1_MAS = '2026-10-08T15:50:00Z', T2 = '2026-10-08T16:10:00Z';
before(async () => {
  app = await nuevaApp({planificador: {iniciar: false}});
  http = cliente(app);
  for (const u of ['admin', 'direccion', 'tecnico', 'finanzas']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await owner.end();});

const ejecuciones = async () => (await owner.query('SELECT id,status,tasks,actor_id,settings_revision::text AS revision,frequency_minutes FROM scheduler_runs WHERE laboratory_id=$1 ORDER BY started_at', [lab])).rows;
const leer = async () => {const r = await http.get(S.admin, URL_P); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body;};
async function guardar(payload, quien = S.admin) {
  const actual = await leer();
  return http.post(quien, URL_P, {expected_revision: actual.revision, reason: 'Prueba del planificador · SINTÉTICO', ...payload});
}
const avisosDesde = async t0 => (await owner.query(`SELECT kind,entity_id,(created_at AT TIME ZONE $3)::date::text AS dia FROM notifications
  WHERE laboratory_id=$1 AND created_at>$2 ORDER BY created_at`, [lab, t0, config.laboratoryTimezone])).rows;
const sumaAvisos = r => r.tareas.reduce((n, t) => n + Number(t.resultado?.notificados ?? t.resultado?.nuevas ?? t.resultado?.notificadas ?? 0), 0);

test('estado derivado del ajuste: solo corre encendido, con frecuencia y con quien lo encendió activo', () => {
  assert.equal(estadoPlanificador(null), 'apagado', 'sin ajuste: apagado de fábrica');
  assert.equal(estadoPlanificador({enabled: false, frequency_minutes: 60, actor_activo: true}), 'apagado');
  assert.equal(estadoPlanificador({enabled: true, frequency_minutes: null, actor_activo: true}), 'sin_frecuencia');
  assert.equal(estadoPlanificador({enabled: true, frequency_minutes: 60, actor_activo: false}), 'actor_inactivo');
  assert.equal(estadoPlanificador({enabled: true, frequency_minutes: 60, actor_activo: true}), 'encendido');
  assert.deepEqual(tareasPlanificador(app).map(t => [t.id, t.comando]),
    [['equipos.alertas', 'notificarAlertasEquipos'], ['finanzas.vencidos', 'evaluarSaldosVencidos'], ['logistica.alertas', 'evaluarAlertasLogistica']],
    'las tres tareas de «Evaluar y avisar», con su comando');
});

test('apagado de fábrica: sin ajuste no corre ni registra; leer exige configuracion.leer y guardar configuracion.gestionar', async () => {
  const d = await leer();
  assert.deepEqual([d.revision, d.encendido, d.frecuencia_minutos, d.estado], ['0', false, null, 'apagado']);
  assert.deepEqual(d.ejecuciones, []);
  assert.deepEqual(d.tareas.map(t => t.id), ['equipos.alertas', 'finanzas.vencidos', 'logistica.alertas']);
  assert.equal(d.puede_gestionar, true);
  assert.deepEqual(await app.planificador.tick({ahora: T1}), {estado: 'apagado'});
  assert.equal((await ejecuciones()).length, 0);

  assert.equal((await http.get(S.tecnico, URL_P)).status, 403, 'sin configuracion.leer no lo ve');
  const dir = await http.get(S.direccion, URL_P);
  assert.equal(dir.status, 200);
  assert.equal(dir.body.puede_gestionar, false, 'Dirección lo ve en solo lectura');
  const r = await guardar({encendido: true, frecuencia_minutos: 60}, S.direccion);
  assert.equal(r.status, 403, 'sin configuracion.gestionar no lo enciende');
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM scheduler_settings_versions WHERE laboratory_id=$1', [lab])).rows[0].n, 0);
});

test('encendido sin frecuencia no corre; la frecuencia fuera de 5 a 10080 minutos se rechaza; revisión vencida → 409', async () => {
  let r = await guardar({encendido: true, frecuencia_minutos: null});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.revision, r.body.estado], ['1', 'sin_frecuencia']);
  assert.equal((await leer()).estado, 'sin_frecuencia');
  assert.deepEqual(await app.planificador.tick({ahora: T1}), {estado: 'sin_frecuencia'});
  assert.equal((await ejecuciones()).length, 0);

  for (const f of [4, 10081, 7.5]) {
    r = await guardar({encendido: true, frecuencia_minutos: f});
    assert.equal(r.status, 400, `frecuencia ${f}: ${JSON.stringify(r.body)}`);
  }
  r = await http.post(S.admin, URL_P, {expected_revision: '0', encendido: true, frecuencia_minutos: 60, reason: 'Revisión vencida · SINTÉTICO'});
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.equal(r.body.code, 'REVISION_CAMBIO');
  const [aud] = (await owner.query("SELECT actor_id,data FROM audit_entries WHERE laboratory_id=$1 AND action='planificador_guardado' ORDER BY occurred_at DESC LIMIT 1", [lab])).rows;
  assert.equal(aud.actor_id, USERS.admin);
  assert.deepEqual(aud.data, {revision: '1', encendido: true, frecuencia_minutos: null, estado: 'sin_frecuencia', reason: 'Prueba del planificador · SINTÉTICO'});
});

test('encendido con frecuencia: dos ejecuciones a la vez corren una sola vez y no duplican avisos; la ejecución queda registrada con su auditoría', async () => {
  const r = await guardar({encendido: true, frecuencia_minutos: 60});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.estado, 'encendido');
  // Revisión de aud10/plandatos: una alerta NUEVA garantizada (otro archivo de la suite pudo haber avisado ya todo lo de la
  // semilla), para que «no duplica» no pase en vacío: un equipo con un plan preventivo vencido hace dos días.
  const code = `PLN-${Date.now().toString(36).toUpperCase()}`;
  const eq = await http.post(S.admin, '/api/v1/equipos', {code, name: `Equipo del planificador ${code} · SINTÉTICO`, type_code: 'fresadora', station_id: null});
  assert.equal(eq.status, 201, JSON.stringify(eq.body));
  const hace2 = (await owner.query("SELECT ((clock_timestamp() AT TIME ZONE $1)::date-2)::text AS d", [config.laboratoryTimezone])).rows[0].d;
  const plan = await http.post(S.admin, `/api/v1/equipos/${eq.body.equipment_id}/planes`, {name: 'Vencido · SINTÉTICO', frequency_unit: 'dias', frequency_value: 30, checklist: [], next_due_on: hace2});
  assert.equal(plan.status, 201, JSON.stringify(plan.body));
  const t0 = (await owner.query('SELECT clock_timestamp() AS t')).rows[0].t;

  // Dos instancias a la vez sobre la misma ventana: una ejecuta; la otra encuentra el bloqueo consultivo (o la ventana ya registrada).
  const resultados = await Promise.all([app.planificador.tick({ahora: T1}), app.planificador.tick({ahora: T1})]);
  const hechas = resultados.filter(x => x.estado === 'ejecutada');
  assert.equal(hechas.length, 1, JSON.stringify(resultados));
  assert.ok(['ocupado', 'ya_corrio'].includes(resultados.find(x => x.estado !== 'ejecutada').estado));
  const [run] = hechas;
  assert.equal(run.status, 'completa', JSON.stringify(run.tareas));
  assert.deepEqual(run.tareas.map(t => [t.tarea, t.estado]), [['equipos.alertas', 'ok'], ['finanzas.vencidos', 'ok'], ['logistica.alertas', 'ok']]);

  // Avisos: exactamente los que la ejecución dice haber emitido, sin repetir tipo, entidad y día.
  const nuevos = await avisosDesde(t0);
  assert.ok(Number(run.tareas[0].resultado.nuevas) >= 1, `la alerta nueva de Equipos se avisa: ${JSON.stringify(run.tareas[0].resultado)}`);
  assert.deepEqual(nuevos.filter(a => a.entity_id === eq.body.equipment_id).map(a => a.kind), ['equipos.mantenimiento_vencido'],
    'un solo aviso del plan vencido aunque corrieron dos a la vez');
  assert.equal(nuevos.length, sumaAvisos(run));
  assert.equal(new Set(nuevos.map(a => `${a.kind}|${a.entity_id}|${a.dia}`)).size, nuevos.length, 'sin avisos duplicados');

  // Registro: una ejecución con la ventana, la frecuencia, la revisión vigente y quien lo encendió.
  const runs = await ejecuciones();
  assert.equal(runs.length, 1);
  assert.deepEqual([runs[0].id, runs[0].status, runs[0].actor_id, runs[0].revision, runs[0].frequency_minutes], [run.id, 'completa', USERS.admin, '2', 60]);
  const ventana = (await owner.query("SELECT (window_start AT TIME ZONE $2)::text AS v FROM scheduler_runs WHERE laboratory_id=$1", [lab, config.laboratoryTimezone])).rows[0].v;
  assert.match(ventana, /:00:00$/, 'la ventana empieza en la hora en punto del laboratorio');

  // La misma auditoría y operación de cada comando, con origen planificador, a nombre de quien lo encendió.
  for (const t of run.tareas) {
    const op = (await owner.query('SELECT actor_id,command,status,http_status FROM operations WHERE laboratory_id=$1 AND operation_id=$2', [lab, t.operation_id])).rows;
    assert.deepEqual(op, [{actor_id: USERS.admin, command: t.comando, status: 'confirmed', http_status: 200}]);
    const aud = (await owner.query('SELECT module,action,actor_id,data FROM audit_entries WHERE laboratory_id=$1 AND operation_id=$2', [lab, t.operation_id])).rows;
    assert.equal(aud.length, 1, t.tarea);
    assert.equal(aud[0].action, t.tarea === 'finanzas.vencidos' ? 'vencidos_evaluados' : 'alertas_evaluadas');
    assert.equal(aud[0].actor_id, USERS.admin);
    assert.equal(aud[0].data.origen, 'planificador');
    const {origen: _o, ...datos} = aud[0].data;
    assert.deepEqual(datos, t.resultado, `${t.tarea}: la auditoría lleva el mismo resultado`);
  }

  // Visible en Configuración (y para Dirección, en solo lectura).
  const d = (await http.get(S.direccion, URL_P)).body;
  assert.equal(d.estado, 'encendido');
  assert.deepEqual(d.ejecuciones.map(e => [e.id, e.estado, e.frecuencia_minutos, e.revision, e.tareas.length]), [[run.id, 'completa', 60, '2', 3]]);
  assert.ok(d.ejecuciones[0].actor && d.ejecuciones[0].inicio && d.ejecuciones[0].fin);
});

test('una vez por ventana: la misma ventana no repite; la siguiente corre y no repite los avisos del día', async () => {
  assert.equal((await app.planificador.tick({ahora: T1_MAS})).estado, 'ya_corrio', 'misma hora: misma ventana');
  assert.equal((await ejecuciones()).length, 1);
  const t0 = (await owner.query('SELECT clock_timestamp() AS t')).rows[0].t;
  const r = await app.planificador.tick({ahora: T2});
  assert.equal(r.estado, 'ejecutada');
  assert.equal(sumaAvisos(r), 0, 'los avisos ya emitidos hoy no se repiten (la deduplicación de cada comando)');
  assert.deepEqual(await avisosDesde(t0), []);
  assert.equal((await ejecuciones()).length, 2);
  // El botón sigue igual: su auditoría no lleva origen.
  const b = await http.post(S.finanzas, '/api/v1/finanzas/avisos-vencidos/evaluacion', {});
  assert.equal(b.status, 200, JSON.stringify(b.body));
  const [aud] = (await owner.query("SELECT actor_id,data FROM audit_entries WHERE laboratory_id=$1 AND operation_id=$2", [lab, b.key])).rows;
  assert.equal(aud.actor_id, USERS.finanzas);
  assert.equal(aud.data.origen, undefined);
});

test('quien lo encendió ya no está activo: no corre ni registra, aunque la ventana sea nueva', async () => {
  // Revisión de aud10/plandatos: el caso negativo del actor de la ejecución (estado actor_inactivo), sobre la base real.
  await owner.query('UPDATE users SET active=false WHERE laboratory_id=$1 AND id=$2', [lab, USERS.admin]);
  try {
    assert.deepEqual(await app.planificador.tick({ahora: '2026-10-08T17:10:00Z'}), {estado: 'actor_inactivo'});
    assert.equal((await ejecuciones()).length, 2);
  } finally {
    await owner.query('UPDATE users SET active=true WHERE laboratory_id=$1 AND id=$2', [lab, USERS.admin]);
  }
  assert.equal((await leer()).estado, 'encendido');
});

test('se puede apagar: apagado no corre aunque la ventana sea nueva', async () => {
  const r = await guardar({encendido: false, frecuencia_minutos: 60});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.estado, 'apagado');
  assert.deepEqual(await app.planificador.tick({ahora: '2026-10-08T18:10:00Z'}), {estado: 'apagado'});
  assert.equal((await ejecuciones()).length, 2);
  assert.equal((await leer()).estado, 'apagado');
});
