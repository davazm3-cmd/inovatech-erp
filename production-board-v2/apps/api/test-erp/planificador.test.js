import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {owner, sesion, nuevaApp, cliente, config, USERS, capturarOrden, aprobarOrden, esperarBloqueadas} from './helpers.js';
import {clinicaNueva, cargoDe, atrasar} from './vencidos-comun.js';
import {estadoPlanificador, tareasPlanificador, interruptoresTareas, TAREAS_ANTES_DE_078} from '../src/planificador.js';
import {USUARIO_SISTEMA} from '../src/usuario-sistema.js';

// AUD-100 (David, 2026-10-08; migración 076): planificador de tareas periódicas dentro de la API, sobre PostgreSQL real con el
// runtime (innovatech_api) y los comandos reales. Apagado de fábrica; se enciende en Configuración con una frecuencia sin valor de
// fábrica; corre lo de «Evaluar y avisar» con la misma auditoría; cada ejecución queda registrada; una por ventana, también con dos
// ejecuciones a la vez. La prueba no arranca el temporizador: llama a app.planificador.tick() con un instante fijo (`ahora`) para
// elegir la ventana.
// AUD-121 y AUD-122 (David, 2026-10-08; migración 078): corre a nombre de la cuenta «Sistema (planificador)» y la bitácora dice
// quién lo encendió (ya no se detiene si esa persona se desactiva); «Órdenes sin avance» y «pronóstico semanal» entran al
// planificador; cada tarea con su interruptor, apagado de fábrica, y el mismo registro de cada ejecución. Verificador de la etapa 6:
// «Evaluar y avisar» a la vez que el planificador no repite el aviso (el bloqueo que ya usaba Equipos).
let app, http, SISTEMA, semanaPronostico;
const S = {};
const lab = config.labId;
const URL_P = '/api/v1/configuracion/planificador';
const TRES = Object.fromEntries(TAREAS_ANTES_DE_078.map(id => [id, true]));
// Instantes de ventanas distintas para una frecuencia de 60 minutos (la ventana empieza en la hora en punto del laboratorio).
const T1 = '2026-10-08T15:05:00Z', T1_MAS = '2026-10-08T15:50:00Z', T2 = '2026-10-08T16:10:00Z';
before(async () => {
  app = await nuevaApp({planificador: {iniciar: false}});
  http = cliente(app);
  for (const u of ['admin', 'direccion', 'tecnico', 'finanzas', 'recepcion', 'coordinador']) S[u] = await sesion(u);
  SISTEMA = (await owner.query("SELECT id FROM users WHERE laboratory_id=$1 AND system_kind='planificador'", [lab])).rows[0]?.id;
});
after(async () => {await app.close(); await owner.end();});

const ejecuciones = async () => (await owner.query('SELECT id,status,tasks,actor_id,settings_revision::text AS revision,frequency_minutes FROM scheduler_runs WHERE laboratory_id=$1 ORDER BY started_at', [lab])).rows;
const leer = async () => {const r = await http.get(S.admin, URL_P); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body;};
async function guardar(payload, quien = S.admin) {
  const actual = await leer();
  return http.post(quien, URL_P, {expected_revision: actual.revision, reason: 'Prueba del planificador · SINTÉTICO', tareas: {}, ...payload});
}
const avisosDesde = async t0 => (await owner.query(`SELECT kind,entity_id,(created_at AT TIME ZONE $3)::date::text AS dia FROM notifications
  WHERE laboratory_id=$1 AND created_at>$2 ORDER BY created_at`, [lab, t0, config.laboratoryTimezone])).rows;
const sumaAvisos = r => r.tareas.reduce((n, t) => n + Number(t.resultado?.notificados ?? t.resultado?.nuevas ?? t.resultado?.notificadas ?? 0), 0);
const BITACORA = ['origen', 'encendido_por', 'encendido_por_id', 'revision_planificador'];
const sinBitacora = data => Object.fromEntries(Object.entries(data).filter(([k]) => !BITACORA.includes(k)));
const nombre = async id => (await owner.query('SELECT display_name FROM users WHERE laboratory_id=$1 AND id=$2', [lab, id])).rows[0].display_name;

test('estado derivado del ajuste: solo corre encendido, con frecuencia, con alguna tarea encendida y con la cuenta del sistema', () => {
  assert.equal(estadoPlanificador(null), 'apagado', 'sin ajuste: apagado de fábrica');
  assert.equal(estadoPlanificador({enabled: false, frequency_minutes: 60}, {encendidas: 3}), 'apagado');
  assert.equal(estadoPlanificador({enabled: true, frequency_minutes: null}, {encendidas: 3}), 'sin_frecuencia');
  assert.equal(estadoPlanificador({enabled: true, frequency_minutes: 60}, {encendidas: 0}), 'sin_tareas', 'AUD-122: sin tareas encendidas no corre');
  assert.equal(estadoPlanificador({enabled: true, frequency_minutes: 60}, {encendidas: 1, sistema: false}), 'sin_usuario_sistema');
  assert.equal(estadoPlanificador({enabled: true, frequency_minutes: 60}, {encendidas: 1}), 'encendido');
  const tareas = tareasPlanificador(app);
  assert.deepEqual(tareas.map(t => [t.id, t.comando]),
    [['equipos.alertas', 'notificarAlertasEquipos'], ['finanzas.vencidos', 'evaluarSaldosVencidos'], ['inteligencia.pronostico', 'registrarPronostico'],
      ['logistica.alertas', 'evaluarAlertasLogistica'], ['ordenes.sin_avance', 'evaluarOrdenesSinAvance']],
    'AUD-122: las tres de «Evaluar y avisar», «Órdenes sin avance» y «pronóstico semanal», con su comando');
  // AUD-122: interruptores apagados de fábrica; una revisión anterior a la 078 (sin interruptores) sigue con sus tres tareas.
  assert.deepEqual(Object.values(interruptoresTareas(null, tareas)), [false, false, false, false, false]);
  assert.deepEqual(interruptoresTareas({enabled: true, tasks: null}, tareas),
    {'equipos.alertas': true, 'finanzas.vencidos': true, 'inteligencia.pronostico': false, 'logistica.alertas': true, 'ordenes.sin_avance': false});
  assert.deepEqual(Object.values(interruptoresTareas({enabled: true, tasks: {'ordenes.sin_avance': true}}, tareas)), [false, false, false, false, true]);
});

test('apagado de fábrica: sin ajuste no corre ni registra, con todas las tareas apagadas; leer exige configuracion.leer y guardar configuracion.gestionar', async () => {
  const d = await leer();
  assert.deepEqual([d.revision, d.encendido, d.frecuencia_minutos, d.estado], ['0', false, null, 'apagado']);
  assert.deepEqual(d.ejecuciones, []);
  assert.deepEqual(d.tareas.map(t => [t.id, t.encendida]), [['equipos.alertas', false], ['finanzas.vencidos', false], ['inteligencia.pronostico', false],
    ['logistica.alertas', false], ['ordenes.sin_avance', false]], 'AUD-122: cada tarea con su interruptor, apagado de fábrica');
  assert.equal(d.corre_como, USUARIO_SISTEMA.nombre);
  assert.equal(d.puede_gestionar, true);
  assert.deepEqual(await app.planificador.tick({ahora: T1}), {estado: 'apagado'});
  assert.equal((await ejecuciones()).length, 0);

  assert.equal((await http.get(S.tecnico, URL_P)).status, 403, 'sin configuracion.leer no lo ve');
  const dir = await http.get(S.direccion, URL_P);
  assert.equal(dir.status, 200);
  assert.equal(dir.body.puede_gestionar, false, 'Dirección lo ve en solo lectura');
  const r = await guardar({encendido: true, frecuencia_minutos: 60, tareas: TRES}, S.direccion);
  assert.equal(r.status, 403, 'sin configuracion.gestionar no lo enciende');
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM scheduler_settings_versions WHERE laboratory_id=$1', [lab])).rows[0].n, 0);
});

test('encendido sin frecuencia no corre; la frecuencia fuera de 5 a 10080 minutos se rechaza; revisión vencida → 409; los interruptores son obligatorios y de tareas que existen', async () => {
  let r = await guardar({encendido: true, frecuencia_minutos: null, tareas: TRES});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.revision, r.body.estado], ['1', 'sin_frecuencia']);
  assert.equal((await leer()).estado, 'sin_frecuencia');
  assert.deepEqual(await app.planificador.tick({ahora: T1}), {estado: 'sin_frecuencia'});
  assert.equal((await ejecuciones()).length, 0);

  for (const f of [4, 10081, 7.5]) {
    r = await guardar({encendido: true, frecuencia_minutos: f, tareas: TRES});
    assert.equal(r.status, 400, `frecuencia ${f}: ${JSON.stringify(r.body)}`);
  }
  r = await http.post(S.admin, URL_P, {expected_revision: '0', encendido: true, frecuencia_minutos: 60, tareas: TRES, reason: 'Revisión vencida · SINTÉTICO'});
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.equal(r.body.code, 'REVISION_CAMBIO');
  // AUD-122: sin interruptores, con un valor que no es sí o no, o con una tarea que no existe, no se guarda.
  const sinTareas = await http.post(S.admin, URL_P, {expected_revision: '1', encendido: true, frecuencia_minutos: 60, reason: 'Sin tareas · SINTÉTICO'});
  assert.equal(sinTareas.status, 400, JSON.stringify(sinTareas.body));
  assert.equal((await guardar({encendido: true, frecuencia_minutos: 60, tareas: {'finanzas.vencidos': 'si'}})).status, 400);
  r = await guardar({encendido: true, frecuencia_minutos: 60, tareas: {'finanzas.vencidos': true, 'otra.tarea': true}});
  assert.deepEqual([r.status, r.body.code], [422, 'DATOS_INVALIDOS'], JSON.stringify(r.body));
  assert.equal((await leer()).revision, '1', 'nada se guardó');
  const [aud] = (await owner.query("SELECT actor_id,data FROM audit_entries WHERE laboratory_id=$1 AND action='planificador_guardado' ORDER BY occurred_at DESC LIMIT 1", [lab])).rows;
  assert.equal(aud.actor_id, USERS.admin);
  assert.deepEqual(aud.data, {revision: '1', encendido: true, frecuencia_minutos: null, estado: 'sin_frecuencia', reason: 'Prueba del planificador · SINTÉTICO',
    tareas: {'equipos.alertas': true, 'finanzas.vencidos': true, 'inteligencia.pronostico': false, 'logistica.alertas': true, 'ordenes.sin_avance': false}});
});

test('AUD-122: encendido con frecuencia pero sin ninguna tarea encendida, no corre ni registra', async () => {
  const r = await guardar({encendido: true, frecuencia_minutos: 60, tareas: {}});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.estado, 'sin_tareas');
  assert.deepEqual(await app.planificador.tick({ahora: T1}), {estado: 'sin_tareas'});
  assert.equal((await ejecuciones()).length, 0);
  assert.equal((await leer()).estado, 'sin_tareas');
});

test('encendido con frecuencia: dos ejecuciones a la vez corren una sola vez y no duplican avisos; la ejecución queda registrada a nombre de «Sistema (planificador)» con quien lo encendió', async () => {
  assert.ok(SISTEMA, 'AUD-121: la semilla crea la cuenta del sistema');
  const r = await guardar({encendido: true, frecuencia_minutos: 60, tareas: TRES});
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
  assert.deepEqual(run.tareas.map(t => [t.tarea, t.estado]), [['equipos.alertas', 'ok'], ['finanzas.vencidos', 'ok'], ['logistica.alertas', 'ok']],
    'solo las tareas encendidas');

  // Avisos: exactamente los que la ejecución dice haber emitido, sin repetir tipo, entidad y día.
  const nuevos = await avisosDesde(t0);
  assert.ok(Number(run.tareas[0].resultado.nuevas) >= 1, `la alerta nueva de Equipos se avisa: ${JSON.stringify(run.tareas[0].resultado)}`);
  assert.deepEqual(nuevos.filter(a => a.entity_id === eq.body.equipment_id).map(a => a.kind), ['equipos.mantenimiento_vencido'],
    'un solo aviso del plan vencido aunque corrieron dos a la vez');
  assert.equal(nuevos.length, sumaAvisos(run));
  assert.equal(new Set(nuevos.map(a => `${a.kind}|${a.entity_id}|${a.dia}`)).size, nuevos.length, 'sin avisos duplicados');

  // Registro: una ejecución con la ventana, la frecuencia, la revisión vigente y, de actor, la cuenta del sistema (AUD-121).
  const runs = await ejecuciones();
  assert.equal(runs.length, 1);
  assert.deepEqual([runs[0].id, runs[0].status, runs[0].actor_id, runs[0].revision, runs[0].frequency_minutes], [run.id, 'completa', SISTEMA, r.body.revision, 60]);
  const ventana = (await owner.query("SELECT (window_start AT TIME ZONE $2)::text AS v FROM scheduler_runs WHERE laboratory_id=$1", [lab, config.laboratoryTimezone])).rows[0].v;
  assert.match(ventana, /:00:00$/, 'la ventana empieza en la hora en punto del laboratorio');

  // La misma auditoría y operación de cada comando, a nombre de «Sistema (planificador)», con origen planificador y quién lo encendió.
  const admin = await nombre(USERS.admin);
  for (const t of run.tareas) {
    const op = (await owner.query('SELECT actor_id,command,status,http_status FROM operations WHERE laboratory_id=$1 AND operation_id=$2', [lab, t.operation_id])).rows;
    assert.deepEqual(op, [{actor_id: SISTEMA, command: t.comando, status: 'confirmed', http_status: 200}]);
    const aud = (await owner.query('SELECT module,action,actor_id,data FROM audit_entries WHERE laboratory_id=$1 AND operation_id=$2', [lab, t.operation_id])).rows;
    assert.equal(aud.length, 1, t.tarea);
    assert.equal(aud[0].action, t.tarea === 'finanzas.vencidos' ? 'vencidos_evaluados' : 'alertas_evaluadas');
    assert.equal(aud[0].actor_id, SISTEMA);
    assert.equal(aud[0].data.origen, 'planificador');
    // Equipos (fuera de este grupo) solo anota el origen; las demás, también quién encendió el planificador y con qué revisión.
    if (t.tarea !== 'equipos.alertas') {
      assert.deepEqual([aud[0].data.encendido_por, aud[0].data.encendido_por_id, aud[0].data.revision_planificador], [admin, USERS.admin, r.body.revision]);
    }
    assert.deepEqual(sinBitacora(aud[0].data), t.resultado, `${t.tarea}: la auditoría lleva el mismo resultado`);
  }

  // Visible en Configuración (y para Dirección, en solo lectura): actor «Sistema (planificador)» y quién lo encendió.
  const d = (await http.get(S.direccion, URL_P)).body;
  assert.equal(d.estado, 'encendido');
  assert.deepEqual(d.ejecuciones.map(e => [e.id, e.estado, e.frecuencia_minutos, e.revision, e.tareas.length, e.actor, e.encendido_por]),
    [[run.id, 'completa', 60, r.body.revision, 3, USUARIO_SISTEMA.nombre, admin]]);
  assert.ok(d.ejecuciones[0].inicio && d.ejecuciones[0].fin);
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
  // El botón sigue igual: su auditoría no lleva origen y su actor es quien lo pulsa.
  const b = await http.post(S.finanzas, '/api/v1/finanzas/avisos-vencidos/evaluacion', {});
  assert.equal(b.status, 200, JSON.stringify(b.body));
  const [aud] = (await owner.query("SELECT actor_id,data FROM audit_entries WHERE laboratory_id=$1 AND operation_id=$2", [lab, b.key])).rows;
  assert.equal(aud.actor_id, USERS.finanzas);
  assert.equal(aud.data.origen, undefined);
});

test('AUD-121: quien lo encendió ya no está activo y el planificador sigue corriendo a nombre de «Sistema (planificador)»', async () => {
  await owner.query('UPDATE users SET active=false WHERE laboratory_id=$1 AND id=$2', [lab, USERS.admin]);
  try {
    const r = await app.planificador.tick({ahora: '2026-10-08T17:10:00Z'});
    assert.equal(r.estado, 'ejecutada', JSON.stringify(r));
    const runs = await ejecuciones();
    assert.equal(runs.length, 3);
    assert.equal(runs[2].actor_id, SISTEMA);
  } finally {
    await owner.query('UPDATE users SET active=true WHERE laboratory_id=$1 AND id=$2', [lab, USERS.admin]);
  }
  assert.equal((await leer()).estado, 'encendido');
});

test('AUD-122: «Órdenes sin avance» y «pronóstico semanal» corren con su interruptor encendido, con el mismo registro y la misma auditoría; las apagadas no corren', async () => {
  const r = await guardar({encendido: true, frecuencia_minutos: 60, tareas: {'ordenes.sin_avance': true, 'inteligencia.pronostico': true}});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const pronosticoAntes = (await owner.query('SELECT count(*)::int AS n FROM bi_forecast_snapshots WHERE laboratory_id=$1', [lab])).rows[0].n;
  const run = await app.planificador.tick({ahora: '2026-10-08T18:10:00Z'});
  assert.equal(run.estado, 'ejecutada', JSON.stringify(run));
  assert.deepEqual(run.tareas.map(t => [t.tarea, t.comando, t.estado]),
    [['inteligencia.pronostico', 'registrarPronostico', 'ok'], ['ordenes.sin_avance', 'evaluarOrdenesSinAvance', 'ok']], JSON.stringify(run.tareas));
  const [pron, sin] = run.tareas;
  semanaPronostico = pron.resultado.semana_inicio;
  // Pronóstico: el de la próxima semana (la semilla configura sus semanas base y el inicio de semana), registrado por el sistema.
  const snap = (await owner.query('SELECT week_start::text AS semana,created_by,operation_id FROM bi_forecast_snapshots WHERE laboratory_id=$1 ORDER BY created_at DESC LIMIT 1', [lab])).rows[0];
  if (pron.resultado.registrado === 'si') {
    assert.equal((await owner.query('SELECT count(*)::int AS n FROM bi_forecast_snapshots WHERE laboratory_id=$1', [lab])).rows[0].n, pronosticoAntes + 1);
    assert.deepEqual([snap.semana, snap.created_by, snap.operation_id], [pron.resultado.semana_inicio, SISTEMA, pron.operation_id]);
    const [aud] = (await owner.query("SELECT actor_id,action,data FROM audit_entries WHERE laboratory_id=$1 AND operation_id=$2", [lab, pron.operation_id])).rows;
    assert.deepEqual([aud.actor_id, aud.action, aud.data.origen, aud.data.encendido_por_id], [SISTEMA, 'pronostico_registrado', 'planificador', USERS.admin]);
  } else {
    assert.equal(pron.resultado.registrado, 'no', 'la semana ya tenía pronóstico (otra prueba lo registró)');
  }
  // La siguiente ventana no registra otro de la misma semana: no hace nada y lo dice.
  const otra = await app.planificador.tick({ahora: '2026-10-08T19:10:00Z'});
  assert.deepEqual(otra.tareas.find(t => t.tarea === 'inteligencia.pronostico').resultado, {registrado: 'no', semana_inicio: pron.resultado.semana_inicio, motivo: 'ya registrado'});
  // Órdenes sin avance: la misma evaluación y auditoría del botón, a nombre del sistema, con quién lo encendió.
  const [aud] = (await owner.query("SELECT actor_id,action,data FROM audit_entries WHERE laboratory_id=$1 AND operation_id=$2", [lab, sin.operation_id])).rows;
  assert.deepEqual([aud.actor_id, aud.action, aud.data.origen, aud.data.encendido_por_id], [SISTEMA, 'ordenes_sin_avance_evaluadas', 'planificador', USERS.admin]);
  assert.deepEqual({evaluadas: aud.data.evaluadas, notificadas: aud.data.notificadas}, sin.resultado);
  // Las apagadas no corrieron: ni saldos vencidos ni alertas en esta ejecución.
  const ops = (await owner.query(`SELECT command FROM operations WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=ANY($3::uuid[])`,
    [lab, SISTEMA, run.tareas.map(t => t.operation_id)])).rows.map(x => x.command).sort();
  assert.deepEqual(ops, ['evaluarOrdenesSinAvance', 'registrarPronostico']);
});

// Verificador de la etapa 6: «Evaluar y avisar» a la vez que el planificador. Las dos evaluaciones esperan el mismo bloqueo
// consultivo (el de Equipos, equipos.alertas, ahora también en Finanzas, Logística, Órdenes sin avance y pronóstico): la segunda
// ve el aviso de la primera y no lo repite. La prueba retiene ese bloqueo desde otra conexión para que las dos lleguen a la vez.
test('etapa 6: el botón de Finanzas y el planificador a la vez esperan el mismo bloqueo y el saldo vencido se avisa una sola vez', async () => {
  // Un saldo vencido NUEVO (clínica sin cargos): una orden aprobada cuyo cargo venció hace 70 días.
  const cli = await clinicaNueva(http, S.recepcion, {etiqueta: 'planificador etapa 6'});
  const o = await capturarOrden(http, S.recepcion, {customerCode: cli.code, patient: 'Paciente del planificador · SINTÉTICO'});
  await aprobarOrden(http, S.coordinador, o.orderId);
  await atrasar((await cargoDe(o.orderId)).id);
  assert.equal((await guardar({encendido: true, frecuencia_minutos: 60, tareas: {'finanzas.vencidos': true}})).status, 200);
  const retiene = await owner.connect();
  try {
    await retiene.query('BEGIN');
    await retiene.query("SELECT pg_advisory_xact_lock(hashtext('finanzas.vencidos'))");
    const plan = app.planificador.tick({ahora: '2026-10-08T21:10:00Z'});
    const boton = http.post(S.finanzas, '/api/v1/finanzas/avisos-vencidos/evaluacion', {});
    await esperarBloqueadas(e => e.evento === 'advisory', {n: 2, que: 'evaluaciones esperando el bloqueo de saldos vencidos'});
    await retiene.query('COMMIT');
    const [rp, rb] = await Promise.all([plan, boton]);
    assert.equal(rp.estado, 'ejecutada', JSON.stringify(rp));
    assert.equal(rb.status, 200, JSON.stringify(rb.body));
    const avisos = (await owner.query("SELECT count(*)::int AS n FROM notifications WHERE laboratory_id=$1 AND kind='finanzas.vencido' AND entity_id=$2", [lab, cli.id])).rows[0].n;
    assert.equal(avisos, 1, 'un solo aviso del saldo vencido aunque evaluaron los dos a la vez');
    assert.equal(Number(rp.tareas[0].resultado.notificados) + Number(rb.body.notificados), 1, 'uno de los dos lo avisó');
  } finally {
    await retiene.query('ROLLBACK').catch(() => {});
    retiene.release();
  }
});

test('etapa 6: «Evaluar y avisar» de Logística, Órdenes sin avance y el pronóstico esperan su bloqueo (el mismo que toma el planificador)', async () => {
  // El pronóstico de la semana ya quedó registrado (caso anterior): después de esperar, el botón responde 409 como siempre.
  for (const [llave, who, url, body, estado] of [
    ['logistica.alertas', 'admin', '/api/v1/logistica/alertas/evaluacion', {}, 200],
    ['ordenes.sin_avance', 'coordinador', '/api/v1/tablero/ordenes/sin-avance/evaluacion', {}, 200],
    ['inteligencia.pronostico', 'admin', '/api/v1/inteligencia/pronosticos', {semana_inicio: semanaPronostico}, 409],
  ]) {
    const retiene = await owner.connect();
    try {
      await retiene.query('BEGIN');
      await retiene.query('SELECT pg_advisory_xact_lock(hashtext($1))', [llave]);
      const p = http.post(S[who], url, body);
      await esperarBloqueadas(e => e.evento === 'advisory', {que: `«Evaluar y avisar» esperando ${llave}`});
      await retiene.query('COMMIT');
      const r = await p;
      assert.equal(r.status, estado, `${llave}: ${JSON.stringify(r.body)}`);
    } finally {
      await retiene.query('ROLLBACK').catch(() => {});
      retiene.release();
    }
  }
});

test('se puede apagar: apagado no corre aunque la ventana sea nueva', async () => {
  const r = await guardar({encendido: false, frecuencia_minutos: 60, tareas: TRES});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.estado, 'apagado');
  const antes = (await ejecuciones()).length;
  assert.deepEqual(await app.planificador.tick({ahora: '2026-10-08T22:10:00Z'}), {estado: 'apagado'});
  assert.equal((await ejecuciones()).length, antes);
  assert.equal((await leer()).estado, 'apagado');
});
