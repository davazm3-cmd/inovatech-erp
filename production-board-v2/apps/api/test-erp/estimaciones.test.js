import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, capturarOrden, config, USERS} from './helpers.js';
import {operacion} from '../src/semillas/_util.js';
import {unidadParaEficiencia, eficienciaMedida, medicionCompleta} from '../../web/src/lib/eficienciaFlujo.js';
import {promedioPrecision} from '../../web/src/lib/precisionPronostico.js';

// Estimaciones e indicadores derivados de Producción e Inteligencia sobre PostgreSQL real (docs/ERP-ESTIMACIONES.md):
//  1. Precisión del pronóstico con HISTORIA SINTÉTICA: instantáneas de semanas pasadas registradas ANTES de cada semana
//     (insertadas con el rol propietario porque el comando solo registra la próxima semana: así lo exige su regla ex ante)
//     contra las UP realmente entregadas por la semilla en esas semanas. Se comprueba contra un cálculo independiente,
//     con sus límites (semana abierta, pronóstico 0, precisión acotada a 0) y permisos.
//  2. Eficiencia de Flujo MEDIDA: UP reales iniciadas y completadas con los comandos del tablero; la medición por UP de
//     GET /produccion/unidades se compara con un recorrido independiente de sus eventos (microsegundos exactos) y el
//     indicador de 7 días (lib/eficienciaFlujo.js de la interfaz) con un agregado independiente.
// Cada prueba crea sus propios datos y no depende del orden; solo se ejecuta contra una base de PRUEBA (helpers.js).
let app, http;
const S = {};
const lab = config.labId, tz = config.laboratoryTimezone;
const q = async (sql, args = []) => (await owner.query(sql, args)).rows;
const uno = async (sql, args = []) => (await q(sql, args))[0];
const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const pausa = ms => new Promise(r => setTimeout(r, ms));
const kpi = (body, id) => body.kpis.find(k => k.id === id);
const diaLocal = new Intl.DateTimeFormat('sv-SE', {timeZone: tz});

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'coordinador', 'tecnico', 'calidad', 'lectura', 'recepcion']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await owner.end();});

async function usuarioCon(permisos) {
  const id = randomUUID();
  await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)', [lab, id, `Prueba estimaciones ${id.slice(0, 6)} · SINTÉTICO`]);
  for (const p of permisos) {
    await owner.query("INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope,dentist_id) VALUES($1,$2,$3,$4,'laboratorio',NULL)", [randomUUID(), lab, id, p]);
  }
  return sesion(id);
}

// ── 1. Precisión del pronóstico ────────────────────────────────────────────────────────────────────

// Cálculo INDEPENDIENTE (otra formulación de la misma definición): días locales con BETWEEN y 100 − 100·|r − p| ÷ p.
async function precisionEsperada() {
  const filas = await q(`WITH s AS (SELECT f.week_start,f.predicted_units AS p,f.week_end<(now() AT TIME ZONE $2)::date AS cerrada,
      (SELECT count(*) FROM production_units pu WHERE pu.laboratory_id=f.laboratory_id
        AND (pu.delivered_at AT TIME ZONE $2)::date BETWEEN f.week_start AND f.week_end)::int AS r
    FROM bi_forecast_snapshots f WHERE f.laboratory_id=$1 ORDER BY f.week_start DESC LIMIT 26)
    SELECT week_start::text AS inicio,cerrada,r,p::text AS p,
      CASE WHEN cerrada AND p>0 THEN greatest(0,round(100-100*abs(r-p)/p,1))::text END AS precision FROM s`, [lab, tz]);
  const con = filas.filter(f => f.precision !== null);
  const promedio = con.length ? (await uno('SELECT round(avg(x::numeric),1)::text AS v FROM unnest($1::text[]) x', [con.map(f => f.precision)])).v : null;
  return {filas, promedio, cerradas: con.length, excluidas: filas.filter(f => f.cerrada && f.precision === null).length};
}

// Instantánea de una semana PASADA, fechada como la habría guardado «Registrar pronóstico» el viernes previo a las 10:00
// (registered_on < week_start, como exige bi_forecast_ex_ante). El comando real solo admite la próxima semana, por eso se
// inserta con el rol propietario, con su operación y marcada como preparación sintética de la prueba.
async function instantaneaSintetica(inicio, predicho) {
  if ((await uno('SELECT count(*)::int AS n FROM bi_forecast_snapshots WHERE laboratory_id=$1 AND week_start=$2::date', [lab, inicio])).n) return false;
  const reg = await uno(`SELECT ($1::date-3)::text AS dia,((($1::date-3)+time '10:00') AT TIME ZONE $2) AS instante`, [inicio, tz]);
  const op = await operacion(owner, config, {actor: USERS.admin, command: 'registrarPronostico', at: reg.instante.toISOString()});
  await owner.query(`INSERT INTO bi_forecast_snapshots(laboratory_id,id,method,week_start,week_end,registered_on,predicted_units,base_weeks,inputs,created_by,operation_id,created_at)
    VALUES($1,$2,'media_semanal_entregas',$3::date,$3::date+6,$4::date,$5,4,$6,$7,$8,$9)`, [lab, randomUUID(), inicio, reg.dia, predicho,
    {sintetico: true, preparacion: 'apps/api/test-erp/estimaciones.test.js', motivo: 'semana pasada: el comando solo registra la próxima semana'},
    USERS.admin, op, reg.instante]);
  return true;
}

test('precisión del pronóstico: semanas pasadas registradas antes de empezar, entregas reales y límites (abierta, pronóstico 0, acotada a 0)', async () => {
  // Estado inicial = cálculo independiente. En una base recién sembrada no hay historia: valor null («—»).
  let op = ok(await http.get(S.coordinador, '/api/v1/inteligencia/operacional'));
  let esp = await precisionEsperada();
  assert.equal(op.precision.promedio, esp.promedio);
  assert.equal(op.precision.semanas_cerradas, esp.cerradas);
  if (!esp.cerradas) {
    const k = kpi(op, 'operacional.precision_pronostico');
    assert.equal(k.valor, null);
    assert.equal(k.estado, 'sin_datos');
  }
  // Semanas con inicio en lunes (laboratorio.operacion de la semilla), calculadas aparte.
  const base = await uno('SELECT d::text AS hoy,(d-(extract(isodow FROM d)::int-1))::text AS actual FROM (SELECT (now() AT TIME ZONE $1)::date AS d) x', [tz]);
  assert.equal(op.pronostico.semana_actual, base.actual);
  const W = {};
  for (const k of [0, 1, 2, 3, 4]) {
    const inicio = (await uno('SELECT ($1::date-7*$2::int)::text AS s', [base.actual, k])).s;
    const real = (await uno(`SELECT count(*)::int AS n FROM production_units WHERE laboratory_id=$1 AND (delivered_at AT TIME ZONE $2)::date BETWEEN $3::date AND $3::date+6`,
      [lab, tz, inicio])).n;
    W[k] = {inicio, real};
  }
  // La semilla entrega UP entre 2 y 31 días atrás: la semana anterior siempre tiene entregas reales (no se inventan conteos).
  assert.ok(W[1].real >= 1, `la semilla debe dejar entregas en la semana ${W[1].inicio}`);
  const pronosticos = {
    1: (W[1].real + 2).toFixed(2), // desvío 2 → (1 − 2 ÷ (real + 2)) × 100
    2: '0.00', // pronóstico 0 → sin precisión: no cuenta
    3: W[3].real > 0 ? (W[3].real / 4).toFixed(2) : '1.50', // real ≥ 2 × pronóstico → acotada a 0
    4: W[4].real > 0 ? W[4].real.toFixed(2) : '2.00', // exacto → 100 (con entregas)
    0: '3.00', // semana en curso, registrada antes de empezar: abierta, no cuenta
  };
  const insertadas = new Set();
  for (const [k, p] of Object.entries(pronosticos)) if (await instantaneaSintetica(W[k].inicio, p)) insertadas.add(Number(k));
  // El comando real no fecha semanas ya empezadas (por eso la historia se prepara con el propietario) y registra la próxima ex ante.
  assert.equal((await http.post(S.admin, '/api/v1/inteligencia/pronosticos', {semana_inicio: W[0].inicio})).body.code, 'SEMANA_CAMBIO');
  const prox = op.pronostico.proxima.inicio;
  const existia = (await uno('SELECT count(*)::int AS n FROM bi_forecast_snapshots WHERE laboratory_id=$1 AND week_start=$2::date', [lab, prox])).n;
  const reg = await http.post(S.admin, '/api/v1/inteligencia/pronosticos', {semana_inicio: prox});
  if (existia) assert.equal(reg.body.code, 'PRONOSTICO_YA_REGISTRADO');
  else assert.equal(reg.status, 201, JSON.stringify(reg.body));
  assert.equal((await uno('SELECT registered_on<week_start AS ex_ante FROM bi_forecast_snapshots WHERE laboratory_id=$1 AND week_start=$2::date', [lab, prox])).ex_ante, true);

  op = ok(await http.get(S.coordinador, '/api/v1/inteligencia/operacional'));
  esp = await precisionEsperada();
  const numOrNull = v => (v === null ? null : Number(v));
  for (const f of esp.filas) {
    const fila = op.precision.historial.find(x => x.inicio === f.inicio);
    assert.ok(fila, `semana ${f.inicio} en el historial`);
    assert.equal(fila.cerrada, f.cerrada, f.inicio);
    assert.equal(numOrNull(fila.precision), numOrNull(f.precision), f.inicio);
    if (fila.precision !== null) assert.match(fila.precision, /^(0|\d{1,3}\.\d)$/, 'precisión con un decimal (acotada: «0», texto de greatest)');
    assert.equal(fila.pronostico, f.p, f.inicio);
    if (f.cerrada) assert.equal(fila.real, f.r, f.inicio);
  }
  const fila = k => op.precision.historial.find(x => x.inicio === W[k].inicio);
  if (insertadas.has(0)) assert.deepEqual([fila(0).cerrada, fila(0).precision, fila(0).motivo, fila(0).real], [false, null, 'abierta', null], 'semana en curso');
  if (insertadas.has(1)) {
    assert.equal(fila(1).real, W[1].real);
    assert.equal(fila(1).desvio, (-2).toFixed(2));
    assert.equal(fila(1).precision, (await uno('SELECT round((1-2/$1::numeric)*100,1)::text AS p', [pronosticos[1]])).p);
  }
  if (insertadas.has(2)) assert.deepEqual([fila(2).cerrada, fila(2).precision, fila(2).motivo], [true, null, 'pronostico_cero'], 'pronóstico 0');
  if (insertadas.has(3) && W[3].real > 0) assert.equal(Number(fila(3).precision), 0, 'desvío ≥ 2 × pronóstico: acotada a 0');
  if (insertadas.has(4) && W[4].real > 0) assert.equal(fila(4).precision, '100.0');
  const proxima = op.precision.historial.find(x => x.inicio === prox);
  assert.deepEqual([proxima.cerrada, proxima.precision], [false, null], 'la próxima semana no cuenta');
  assert.equal(op.precision.promedio, esp.promedio);
  assert.equal(op.precision.semanas_cerradas, esp.cerradas);
  assert.equal(op.precision.semanas_excluidas, esp.excluidas);
  assert.ok(esp.cerradas >= 1);
  // La barra ejecutiva / Producción promedian con lib/precisionPronostico.js: mismo valor que el servidor.
  assert.equal(promedioPrecision(op.precision.historial.map(x => x.precision)), Number(op.precision.promedio));
  const k = kpi(op, 'operacional.precision_pronostico');
  assert.equal(k.estado, 'ok');
  assert.equal(k.valor, esp.promedio);
  if (insertadas.has(2)) assert.match(k.cobertura, /excluida\(s\) por pronóstico 0/);
  // Hechos autorizados del indicador: solo semanas cerradas, con la misma precisión.
  const hechos = ok(await http.get(S.coordinador, '/api/v1/inteligencia/hechos?kpi=operacional.precision_pronostico'));
  for (const h of hechos.filas) assert.equal(numOrNull(h.precision), numOrNull(esp.filas.find(f => f.inicio === h.inicio).precision), h.inicio);
  assert.ok(!hechos.filas.some(h => h.inicio === W[0].inicio), 'la semana abierta no es un hecho de precisión');
  // Permisos: lectura con inteligencia.leer; registro con inteligencia.gestionar.
  for (const s of [S.tecnico, S.recepcion]) assert.equal((await http.get(s, '/api/v1/inteligencia/operacional')).status, 403);
  for (const s of [S.coordinador, S.lectura, S.tecnico]) assert.equal((await http.post(s, '/api/v1/inteligencia/pronosticos', {semana_inicio: prox})).status, 403);
  // La base sostiene las reglas: instantánea inmutable y siempre ex ante.
  await assert.rejects(owner.query('UPDATE bi_forecast_snapshots SET predicted_units=1 WHERE laboratory_id=$1 AND week_start=$2::date', [lab, W[1].inicio]));
  const opId = await operacion(owner, config, {actor: USERS.admin, command: 'registrarPronostico'});
  await assert.rejects(owner.query(`INSERT INTO bi_forecast_snapshots(laboratory_id,id,method,week_start,week_end,registered_on,predicted_units,base_weeks,inputs,created_by,operation_id)
    VALUES($1,$2,'media_semanal_entregas',$3::date-364,$3::date-358,$3::date-364,1,4,'{}',$4,$5)`, [lab, randomUUID(), base.actual, USERS.admin, opId]), /bi_forecast_ex_ante/);
});

// ── 2. Eficiencia de Flujo medida ──────────────────────────────────────────────────────────────────

// Texto decimal de numeric (segundos) → microsegundos exactos.
const micros = s => {
  if (s === null || s === undefined) return null;
  const [entero, dec = ''] = String(s).split('.');
  return BigInt(entero) * 1000000n + BigInt((dec + '000000').slice(0, 6));
};
// Recorrido INDEPENDIENTE de los eventos de una UP (microsegundos de PostgreSQL): una visita termina en «salida»; tiene inicio
// si hubo «inicio» después de su «entrada»; un «regreso» o la entrega cierran el tramo sin ser visita.
async function medicionIndependiente(unitId) {
  const ev = await q(`SELECT type,(extract(epoch FROM at)*1000000)::bigint::text AS us FROM production_unit_events WHERE laboratory_id=$1 AND unit_id=$2 ORDER BY seq`, [lab, unitId]);
  const u = await uno(`SELECT (extract(epoch FROM created_at)*1000000)::bigint::text AS c,(extract(epoch FROM delivered_at)*1000000)::bigint::text AS d,
    delivered_at FROM production_units WHERE laboratory_id=$1 AND id=$2`, [lab, unitId]);
  let inicio = null, visitas = 0, conInicio = 0, procesoUs = 0n, devueltosConInicio = 0;
  for (const e of ev) {
    if (e.type === 'entrada') inicio = null;
    else if (e.type === 'inicio') inicio = BigInt(e.us);
    else if (e.type === 'salida') {
      visitas += 1;
      if (inicio !== null) {conInicio += 1; procesoUs += BigInt(e.us) - inicio;}
      inicio = null;
    } else if (e.type === 'regreso' || e.type === 'entregada') {
      if (e.type === 'regreso' && inicio !== null) devueltosConInicio += 1;
      inicio = null;
    }
  }
  return {visitas, conInicio, procesoUs, devueltosConInicio, cicloUs: u.d ? BigInt(u.d) - BigInt(u.c) : null, dia: u.delivered_at ? diaLocal.format(u.delivered_at) : null};
}

// UP real: orden capturada por Recepción, aprobada e incorporada por Coordinación (ruta R-SRV-001: Recepción → Producción
// → Acabado → Calidad → Entrega).
async function nuevaUP() {
  const {orderId} = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-003', variant: 'Rebase de prótesis · EJEMPLO', patient: 'Paciente estimaciones · SINTÉTICO'});
  let d = ok(await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`));
  const cot = ok(await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cotizacion`));
  ok(await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: d.revision, priority: 'normal',
    committed_due_date: cot.suggested_committed_due_date, incorporar: true}));
  d = ok(await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`));
  return {orderId, unitId: d.units[0].id, revision: d.units[0].revision};
}
// Recorre la ruta con los comandos del tablero: en cada paso «Iniciar en estación» (si `iniciar(paso)`), trabajo (pausa) y
// completar; en Calidad, inspección aprobada (avance automático de la semilla). `regresoEnPaso`: en ese paso, tras iniciar,
// regresa al nodo anterior (retorno operativo).
async function recorrer(u, checklist, {iniciar = () => true, regresoEnPaso = null} = {}) {
  let rev = u.revision, regresado = false;
  for (let paso = 0; paso < 12; paso += 1) {
    const x = await uno(`SELECT pu.node_ordinal,s.kind FROM production_units pu JOIN stations s ON (s.laboratory_id,s.id)=(pu.laboratory_id,pu.station_id)
      WHERE pu.laboratory_id=$1 AND pu.id=$2`, [lab, u.unitId]);
    if (x.kind === 'entrega') return;
    await pausa(25); // espera en cola antes de iniciar
    if (iniciar(paso)) rev = ok(await http.post(S.tecnico, `/api/v1/produccion/unidades/${u.unitId}/inicio`, {expected_revision: rev})).revision;
    await pausa(60); // trabajo en la estación
    if (paso === regresoEnPaso && !regresado) {
      // CX-04 (David, 2026-11-30): todo regreso de unidad exige produccion.supervisar (Coordinación).
      rev = ok(await http.post(S.coordinador, `/api/v1/produccion/unidades/${u.unitId}/regreso`, {expected_revision: rev, to_node: x.node_ordinal - 1,
        tipo: 'retorno-operativo', causa: 'Prueba de estimaciones · SINTÉTICA'})).revision;
      regresado = true;
    } else if (x.kind === 'calidad') {
      ok(await http.post(S.calidad, `/api/v1/calidad/unidades/${u.unitId}/inspeccion`, {expected_revision: rev, checklist_id: checklist.id,
        checklist_version: checklist.current_version, results: checklist.items.map(i => ({item_id: i.id, ...(i.type === 'check' ? {checked: true} : {value: 'ok'})})),
        outcome: 'aprobada', materials_justification: 'Prueba de estimaciones (sin materiales)'}));
    } else {
      rev = ok(await http.post(S.tecnico, `/api/v1/produccion/unidades/${u.unitId}/avance`, {expected_revision: rev})).revision;
    }
  }
  throw new Error('la UP no llegó a Entrega');
}
const entregar = async u => ok(await http.post(S.coordinador, `/api/v1/tablero/ordenes/${u.orderId}/entrega`, {received_by: 'Recepción de prueba · SINTÉTICO'}));

test('eficiencia de flujo medida: UP iniciadas y completadas; la medición por UP y el indicador de 7 días = cálculo independiente', async () => {
  const checklist = ok(await http.get(S.calidad, '/api/v1/calidad/checklists')).items[0];
  const A = await nuevaUP(), B = await nuevaUP(), C = await nuevaUP(), D = await nuevaUP();
  await recorrer(A, checklist); // «Iniciar» en todas sus visitas: medición completa
  await recorrer(B, checklist, {iniciar: paso => paso !== 1}); // una visita (Producción) sin inicio: incompleta
  await recorrer(C, checklist, {regresoEnPaso: 2}); // inicia Acabado y regresa: ese tramo no es visita ni proceso
  ok(await http.post(S.tecnico, `/api/v1/produccion/unidades/${D.unitId}/inicio`, {expected_revision: D.revision})); // en flujo, iniciada
  for (const u of [A, B, C]) await entregar(u);

  const items = ok(await http.get(S.coordinador, '/api/v1/produccion/unidades')).items;
  const it = u => items.find(x => x.unit_id === u.unitId);
  const medidas = {};
  for (const [nombre, u] of Object.entries({A, B, C, D})) {
    const esp = await medicionIndependiente(u.unitId);
    const fm = it(u).flow_measure;
    assert.equal(fm.visits, esp.visitas, `${nombre}: visitas`);
    assert.equal(fm.visits_started, esp.conInicio, `${nombre}: visitas con inicio`);
    assert.equal(micros(fm.process_seconds), esp.procesoUs, `${nombre}: segundos de proceso`);
    assert.equal(micros(fm.cycle_seconds), esp.cicloUs, `${nombre}: segundos de ciclo`);
    assert.equal(it(u).delivered_day, esp.dia, `${nombre}: día de entrega en la zona del laboratorio`);
    medidas[nombre] = {esp, n: unidadParaEficiencia(it(u))};
  }
  // Escenarios de la ruta de «Rebase de prótesis» (6 visitas que terminan en salida).
  assert.deepEqual([medidas.A.esp.visitas, medidas.A.esp.conInicio], [6, 6]);
  assert.equal(medicionCompleta(medidas.A.n), true);
  assert.deepEqual([medidas.B.esp.visitas, medidas.B.esp.conInicio], [6, 5]);
  assert.equal(medicionCompleta(medidas.B.n), false, 'una visita sin inicio deja la UP fuera de la medición');
  assert.deepEqual([medidas.C.esp.visitas, medidas.C.esp.conInicio, medidas.C.esp.devueltosConInicio], [7, 7, 1], 'Producción y Acabado se repiten tras el regreso');
  assert.equal(medicionCompleta(medidas.C.n), true);
  assert.deepEqual([medidas.D.esp.visitas, medidas.D.n.entregaDia, medidas.D.n.segundosCiclo], [0, null, null], 'en flujo: sin visitas cerradas ni ciclo');
  for (const x of [medidas.A, medidas.C]) {
    assert.ok(x.esp.procesoUs > 0n && x.esp.procesoUs < x.esp.cicloUs, 'el proceso medido es parte del ciclo');
  }
  // El regreso de C: su tramo iniciado cuenta en el ciclo, no en el proceso (la medición no es la suma de todos los «inicio»).
  const tramos = await uno(`SELECT count(*)::int AS n FROM production_unit_events WHERE laboratory_id=$1 AND unit_id=$2 AND type='inicio'`, [lab, C.unitId]);
  assert.equal(tramos.n, 8, 'C registró 8 inicios: 7 visitas + el tramo que terminó en regreso');

  // Indicador de 7 días (lib/eficienciaFlujo.js con la respuesta del API) = agregado independiente de todas las UP
  // entregadas en esos días (semilla sin inicios, otras pruebas y estas UP).
  const dias = (await q('SELECT ((now() AT TIME ZONE $1)::date-g)::text AS d FROM generate_series(0,6) g ORDER BY 1', [tz])).map(r => r.d);
  const m = eficienciaMedida(items.map(u => unidadParaEficiencia(u)), dias);
  const ids = await q('SELECT id FROM production_units WHERE laboratory_id=$1 AND (delivered_at AT TIME ZONE $2)::date=ANY($3::date[])', [lab, tz, dias]);
  let P = 0n, CI = 0n, completas = 0, visitas = 0, conInicio = 0;
  for (const {id} of ids) {
    const e = await medicionIndependiente(id);
    visitas += e.visitas;
    conInicio += e.conInicio;
    if (e.visitas > 0 && e.conInicio === e.visitas && e.cicloUs > 0n) {completas += 1; P += e.procesoUs; CI += e.cicloUs;}
  }
  assert.equal(m.upEntregadas, ids.length);
  assert.equal(m.upMedidas, completas);
  assert.ok(completas >= 2, 'A y C cuentan');
  assert.equal(m.visitas, visitas);
  assert.equal(m.visitasConInicio, conInicio);
  assert.equal(m.valor, Number((200n * P + CI) / (2n * CI)), 'round(100 · Σ proceso ÷ Σ ciclo)');
  // Las UP entregadas por la semilla no tienen «inicio»: no entran en la medición (por eso, sin UP iniciadas, la interfaz
  // muestra la estimación rotulada).
  const semilla = items.filter(u => u.status === 'entregada' && ![A, B, C].some(x => x.unitId === u.unit_id) && u.flow_measure.visits_started === 0);
  assert.ok(semilla.length >= 1);
  for (const u of semilla) assert.equal(medicionCompleta(unidadParaEficiencia(u)), false);
  // Permisos: la medición acompaña a la lectura de Producción (no es económica); sin permiso de lectura, 403.
  assert.equal((await http.get(S.tecnico, '/api/v1/produccion/unidades')).body.items.find(x => x.unit_id === A.unitId).flow_measure.visits, 6);
  assert.equal((await http.get(await usuarioCon([]), '/api/v1/produccion/unidades')).status, 403);
  assert.equal((await http.get(S.recepcion, '/api/v1/produccion/unidades')).status, 200, 'recepción lee producción con ordenes.leer (regla existente)');
});
