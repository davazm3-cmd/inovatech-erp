import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {ApiError, digest} from './security.js';
import {canonical} from './contracts.js';
import {receiptFrom, revision, shortText, fail, audit, isoText} from './comun.js';
import {USUARIO_SISTEMA, usuarioSistema} from './usuario-sistema.js';
import {emisorDe} from './cambios.js';

// Planificador de tareas periódicas DENTRO de la API (AUD-100, TRV-03; autorizado por David el 2026-10-08, migración 076).
// Sin cron del sistema ni servicios externos: un temporizador del propio proceso, como el despachador (dispatcher.js), que
// server.js arranca y la API detiene al cerrar. No se despliega nada.
//  · APAGADO de fábrica: sin versión de su ajuste (scheduler_settings_versions) no corre. Se enciende en Configuración con una
//    frecuencia en minutos SIN valor de fábrica; encendido sin frecuencia, tampoco corre. Apagarlo detiene las siguientes.
//  · Corre lo que hoy hace «Evaluar y avisar»: saldos vencidos, alertas de Equipos y alertas de Logística. Cada módulo registra
//    su tarea (registrarTareaPlanificador) con la MISMA función que ejecuta su comando: misma deduplicación de avisos y misma
//    auditoría, con su operación en `operations` (comando de la tarea, clave nueva por tarea y ejecución).
//  · AUD-122 (David, 2026-10-08; 078): también «Órdenes sin avance» y el «pronóstico semanal». Cada tarea tiene su interruptor,
//    APAGADO de fábrica (scheduler_settings_versions.tasks); solo corren las encendidas, con el mismo registro de cada ejecución.
//    Encendido sin ninguna tarea encendida, no corre. Una revisión anterior a la 078 (sin interruptores) sigue corriendo las tres
//    tareas que corría (TAREAS_ANTES_DE_078).
//  · AUD-121 (David, 2026-10-08; 078): corre a nombre de la cuenta «Sistema (planificador)» (usuario-sistema.js): es el actor de
//    sus operaciones, de la bitácora de cada tarea y de la ejecución registrada. La auditoría de cada tarea lleva además
//    `origen: planificador` y quién lo encendió (`encendido_por`: la persona que guardó la revisión vigente del ajuste). Ya no se
//    detiene si esa persona se desactiva. Sin la cuenta del sistema (una base sin migrar después de la 078) no corre.
//  · Una ejecución por ventana: la ventana es el intervalo de la frecuencia (date_bin desde la medianoche del laboratorio). Dos
//    instancias de la API no la duplican: cada intento toma un bloqueo consultivo sin esperar (pg_try_advisory_xact_lock) y la
//    ventana es clave única de scheduler_runs.
//  · Cada ejecución queda registrada (scheduler_runs) con el resultado de cada tarea: ok, omitida (rechazo del comando, p. ej.
//    configuración pendiente: no avisa nada) o error (inesperado; se revierte solo esa tarea).
const LEER = ['configuracion.leer'];
const GESTIONAR = ['configuracion.gestionar'];
const BLOQUEO = "hashtext('planificador.tareas')";
export const FRECUENCIA_MIN = 5;
export const FRECUENCIA_MAX = 10080;

// Tareas por instancia de la API (cada createApp registra las suyas al cargar los módulos).
const tareasPorApp = new WeakMap();
// tarea: {id, etiqueta, comando (nombre en `commands`), ejecutar({client, actor, key, bitacora}) → resultado (objeto de textos)}.
// `bitacora` son los datos que la tarea agrega a su auditoría (origen y quién encendió el planificador, AUD-121).
export function registrarTareaPlanificador(app, tarea) {
  if (!tareasPorApp.has(app)) tareasPorApp.set(app, []);
  const lista = tareasPorApp.get(app);
  if (lista.some(t => t.id === tarea.id)) throw new Error(`Tarea del planificador duplicada: ${tarea.id}`);
  lista.push(Object.freeze({...tarea}));
}
export const tareasPlanificador = app => [...(tareasPorApp.get(app) ?? [])].sort((a, b) => a.id.localeCompare(b.id));

const AJUSTE_SQL = `SELECT v.revision::text AS revision,v.enabled,v.frequency_minutes,v.tasks,v.actor_id,v.reason,${isoText('v.created_at')} AS created_at,
  u.display_name AS actor
  FROM scheduler_settings_versions v JOIN users u ON (u.laboratory_id,u.id)=(v.laboratory_id,v.actor_id)
  WHERE v.laboratory_id=$1 ORDER BY v.revision DESC LIMIT 1`;
// AUD-122: las tres tareas que corría una revisión guardada antes de la 078, que no tiene interruptores.
export const TAREAS_ANTES_DE_078 = Object.freeze(['equipos.alertas', 'finanzas.vencidos', 'logistica.alertas']);
// Interruptor de cada tarea según el ajuste: {id: true|false}. Sin ajuste, o sin la tarea entre sus interruptores: apagada.
export function interruptoresTareas(ajuste, tareas) {
  const m = ajuste?.tasks;
  return Object.fromEntries(tareas.map(t => [t.id, ajuste ? (m == null ? TAREAS_ANTES_DE_078.includes(t.id) : m[t.id] === true) : false]));
}
const encendidasDe = (ajuste, tareas) => {const m = interruptoresTareas(ajuste, tareas); return tareas.filter(t => m[t.id]);};
// Estado que se deriva del ajuste vigente (o de su ausencia), de cuántas tareas tiene encendidas y de si existe la cuenta del
// sistema. Solo 'encendido' corre.
export function estadoPlanificador(ajuste, {encendidas = 0, sistema = true} = {}) {
  if (!ajuste || !ajuste.enabled) return 'apagado';
  if (ajuste.frequency_minutes == null) return 'sin_frecuencia';
  if (!encendidas) return 'sin_tareas';
  if (!sistema) return 'sin_usuario_sistema';
  return 'encendido';
}

// Un intento: corre las tareas si el ajuste lo permite y la ventana actual no tiene ejecución. `ahora` (ISO) fija el instante
// en pruebas; sin él, el reloj de la base.
export async function ejecutarPlanificador(pool, config, tareas, {ahora = null, onError = e => console.error('[planificador]', e)} = {}) {
  const c = await pool.connect();
  let anunciado = false;
  try {
    await c.query('BEGIN');
    await c.query("SET LOCAL lock_timeout='5s'");
    // Como runCommand (AUD-15): la zona del laboratorio para lo que calcula la base.
    await c.query("SELECT set_config('innovatech.zona_laboratorio',$1,true)", [config.laboratoryTimezone]);
    if (!(await c.query(`SELECT pg_try_advisory_xact_lock(${BLOQUEO}) AS ok`)).rows[0].ok) {await c.query('ROLLBACK'); return {estado: 'ocupado'};}
    const ajuste = (await c.query(AJUSTE_SQL, [config.labId])).rows[0] ?? null;
    const encendidas = encendidasDe(ajuste, tareas);
    const sistema = await usuarioSistema(c, config.labId);
    const estado = estadoPlanificador(ajuste, {encendidas: encendidas.length, sistema: Boolean(sistema)});
    if (estado !== 'encendido') {await c.query('ROLLBACK'); return {estado};}
    // AUD-121: lo que agrega cada tarea a su auditoría (su actor es la cuenta del sistema).
    const bitacora = {origen: 'planificador', encendido_por: ajuste.actor, encendido_por_id: ajuste.actor_id, revision_planificador: ajuste.revision};
    const ventana = (await c.query(`SELECT ${isoText(`date_bin(make_interval(mins=>$1::int),coalesce($2::timestamptz,clock_timestamp()),
      ('2000-01-01'::timestamp AT TIME ZONE $3))`)} AS v`, [ajuste.frequency_minutes, ahora, config.laboratoryTimezone])).rows[0].v;
    if ((await c.query('SELECT 1 FROM scheduler_runs WHERE laboratory_id=$1 AND window_start=$2::timestamptz', [config.labId, ventana])).rowCount) {
      await c.query('ROLLBACK');
      return {estado: 'ya_corrio', ventana};
    }
    const inicio = (await c.query('SELECT clock_timestamp() AS t')).rows[0].t;
    const resultados = [];
    for (const t of encendidas) {
      const key = randomUUID();
      await c.query('SAVEPOINT tarea');
      try {
        await c.query('INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash) VALUES($1,$2,$3,$4,$5)',
          [config.labId, sistema, key, t.comando, digest(canonical({command: t.comando, body: {planificador: ventana}}))]);
        const resultado = await t.ejecutar({client: c, actor: sistema, key, bitacora});
        await c.query("UPDATE operations SET status='confirmed',http_status=200,result=$4 WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",
          [config.labId, sistema, key, {operation_id: key, ...resultado}]);
        await c.query('RELEASE SAVEPOINT tarea');
        resultados.push({tarea: t.id, comando: t.comando, estado: 'ok', operation_id: key, resultado});
      } catch (e) {
        await c.query('ROLLBACK TO SAVEPOINT tarea');
        if (e instanceof ApiError) resultados.push({tarea: t.id, comando: t.comando, estado: 'omitida', codigo: e.code, mensaje: String(e.message).slice(0, 300)});
        else {
          resultados.push({tarea: t.id, comando: t.comando, estado: 'error', mensaje: String(e?.message ?? e).slice(0, 300)});
          onError(Object.assign(e instanceof Error ? e : new Error(String(e)), {tarea: t.id}));
        }
      }
    }
    const status = resultados.some(r => r.estado === 'error') ? 'con_errores' : resultados.some(r => r.estado === 'omitida') ? 'con_omisiones' : 'completa';
    const id = randomUUID();
    await c.query(`INSERT INTO scheduler_runs(laboratory_id,id,window_start,frequency_minutes,settings_revision,actor_id,started_at,status,tasks)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)`, [config.labId, id, ventana, ajuste.frequency_minutes, ajuste.revision, sistema, inicio, status,
      JSON.stringify(resultados)]);
    anunciado = true; emisorDe(pool).anunciar();
    await c.query('COMMIT');
    anunciado = false; emisorDe(pool).confirmar();
    return {estado: 'ejecutada', id, ventana, status, tareas: resultados};
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    // Otra instancia registró la misma ventana en paralelo: no es un error, ya corrió.
    if (e?.code === '23505') return {estado: 'ya_corrio'};
    throw e;
  } finally {if (anunciado) emisorDe(pool).cancelar(); c.release();}
}

// Bucle del proceso: revisa cada `intervalMs` (por defecto, un minuto; la frecuencia mínima es de 5) si toca una ejecución.
export function createPlanificador(pool, config, {tareas, intervalMs = 60000, onError = e => console.error('[planificador]', e)} = {}) {
  let timer = null, inflight = null, stopped = true;
  const tick = (opciones = {}) => ejecutarPlanificador(pool, config, tareas(), {onError, ...opciones});
  async function loop() {
    while (!stopped) {
      inflight = tick().catch(onError); await inflight; inflight = null;
      if (stopped) break;
      await new Promise(resolve => {timer = setTimeout(resolve, intervalMs);});
    }
  }
  return {
    tick,
    start() {if (!stopped) return; stopped = false; loop();},
    async stop() {stopped = true; if (timer) clearTimeout(timer); if (inflight) await inflight;},
    get running() {return !stopped;},
  };
}

// Rutas de Configuración (las registra modulos/configuracion.js): lectura del ajuste, su estado, las tareas y las últimas
// ejecuciones (configuracion.leer); guardar el ajuste (configuracion.gestionar) con revisión esperada y motivo.
export function registrarRutasPlanificador({app, read, command, config}) {
  read('/api/v1/configuracion/planificador', LEER, async (c, req, auth) => {
    const ajuste = (await c.query(AJUSTE_SQL, [config.labId])).rows[0] ?? null;
    // AUD-121: cada ejecución con su actor (la cuenta del sistema; antes de la 078, quien lo había encendido) y quién lo encendió
    // (quien guardó la revisión del ajuste con que corrió).
    const ejecuciones = (await c.query(`SELECT r.id,${isoText('r.window_start')} AS ventana,${isoText('r.started_at')} AS inicio,${isoText('r.finished_at')} AS fin,
      r.frequency_minutes AS frecuencia_minutos,r.settings_revision::text AS revision,r.status AS estado,r.tasks AS tareas,u.display_name AS actor,
      e.display_name AS encendido_por
      FROM scheduler_runs r JOIN users u ON (u.laboratory_id,u.id)=(r.laboratory_id,r.actor_id)
      JOIN scheduler_settings_versions v ON (v.laboratory_id,v.revision)=(r.laboratory_id,r.settings_revision)
      JOIN users e ON (e.laboratory_id,e.id)=(v.laboratory_id,v.actor_id)
      WHERE r.laboratory_id=$1 ORDER BY r.started_at DESC LIMIT 20`, [config.labId])).rows;
    const tareas = tareasPlanificador(app);
    const interruptores = interruptoresTareas(ajuste, tareas);
    const sistema = await usuarioSistema(c, config.labId);
    return {revision: ajuste?.revision ?? '0', encendido: Boolean(ajuste?.enabled), frecuencia_minutos: ajuste?.frequency_minutes ?? null,
      actualizado_por: ajuste?.actor ?? null, actualizado_at: ajuste?.created_at ?? null, motivo: ajuste?.reason ?? null,
      estado: estadoPlanificador(ajuste, {encendidas: tareas.filter(t => interruptores[t.id]).length, sistema: Boolean(sistema)}),
      frecuencia: {min: FRECUENCIA_MIN, max: FRECUENCIA_MAX}, corre_como: USUARIO_SISTEMA.nombre,
      tareas: tareas.map(t => ({id: t.id, etiqueta: t.etiqueta, comando: t.comando, encendida: interruptores[t.id]})),
      ejecuciones, puede_gestionar: GESTIONAR.some(p => auth.grants.some(g => g.permission === p && g.scope === 'laboratorio'))};
  });

  command('/api/v1/configuracion/planificador', {
    name: 'guardarPlanificador', permissions: GESTIONAR,
    // AUD-122: el interruptor de cada tarea se guarda con el ajuste ({id de tarea: true|false}); una tarea que no se manda queda
    // apagada y una que no existe se rechaza.
    schema: z.strictObject({expected_revision: revision, encendido: z.boolean(),
      frecuencia_minutos: z.number().int().min(FRECUENCIA_MIN).max(FRECUENCIA_MAX).nullable(),
      tareas: z.record(z.string().max(60), z.boolean()), reason: shortText(500)}),
    receipt: receiptFrom({operation_id: z.string(), revision: z.string(), estado: z.string()}),
    execute: async ({client: c, auth, key, body}) => {
      // Serializa los guardados; la clave primaria (laboratorio, revisión) lo repetiría.
      await c.query(`SELECT pg_advisory_xact_lock(hashtext('planificador.ajuste'))`);
      const actual = (await c.query('SELECT coalesce(max(revision),0)::text AS r FROM scheduler_settings_versions WHERE laboratory_id=$1', [config.labId])).rows[0].r;
      if (actual !== body.expected_revision) fail(409, 'REVISION_CAMBIO', `el ajuste del planificador cambió (revisión vigente ${actual})`);
      const tareas = tareasPlanificador(app);
      const ajenas = Object.keys(body.tareas).filter(id => !tareas.some(t => t.id === id));
      if (ajenas.length) fail(422, 'DATOS_INVALIDOS', `tarea del planificador inexistente: ${ajenas.join(', ')}`);
      const interruptores = Object.fromEntries(tareas.map(t => [t.id, body.tareas[t.id] === true]));
      const next = String(Number(actual) + 1);
      await c.query(`INSERT INTO scheduler_settings_versions(laboratory_id,revision,enabled,frequency_minutes,tasks,actor_id,operation_id,reason)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8)`, [config.labId, next, body.encendido, body.frecuencia_minutos, interruptores, auth.user_id, key, body.reason]);
      const estado = estadoPlanificador({enabled: body.encendido, frequency_minutes: body.frecuencia_minutos},
        {encendidas: Object.values(interruptores).filter(Boolean).length, sistema: Boolean(await usuarioSistema(c, config.labId))});
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'configuracion', entity: 'planificador', action: 'planificador_guardado',
        data: {revision: next, encendido: body.encendido, frecuencia_minutos: body.frecuencia_minutos == null ? null : String(body.frecuencia_minutos),
          tareas: interruptores, estado, reason: body.reason}});
      return {status: 200, result: {operation_id: key, revision: next, estado}};
    },
  });
}
