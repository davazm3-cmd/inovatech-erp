// Recorrido de navegador de las estimaciones e indicadores derivados (docs/ERP-ESTIMACIONES.md): precisión del pronóstico,
// eficiencia de flujo (medida y estimación de respaldo) y simulación/recomendaciones de Inteligencia › Operacional.
// Interfaz → API → PostgreSQL con Keycloak real y usuarios sintéticos; cada valor mostrado se compara con un cálculo
// INDEPENDIENTE sobre la base. No forma parte de `npm test` (nombre sin .test.mjs). Requiere una base de prueba RECIÉN
// creada (el primer paso comprueba «sin historia → —»); el arnés aislado la recrea en cada corrida:
//   ERP_COMPOSE_PROJECT=inovatech-erp-dev ERP_DB_PORT=55442 ERP_OIDC_PORT=58092 \
//   node dev/erp/entorno-prueba.mjs --caso estimaciones_f3 --web 3025 --api 3125 -- node tests/estimaciones-browser.mjs [capturas]
// Datos de preparación (todos SINTÉTICOS): instantáneas de pronóstico de semanas pasadas insertadas con el rol propietario
// (el comando solo registra la próxima semana) y UP creadas, iniciadas y completadas con los comandos reales (app en proceso,
// misma base) además de las acciones hechas desde la interfaz.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import { abrirModulo, tieneModulo, abrirVistaInteligencia, esperarVistaInteligencia } from './_modulos.mjs';
import {cargarConfig, LAB_ID} from '../apps/api/src/config.js';
import {nuevaApp, cliente, sesion, owner, capturarOrden, USERS} from '../apps/api/test-erp/helpers.js';
import {operacion} from '../apps/api/src/semillas/_util.js';
import {simular, ESCENARIO_BASE} from '../apps/web/src/lib/simulacion.js';

import {abrirVistaProduccion} from './_produccion.mjs';
// Los ayudantes de la semilla usan el laboratorio de ejemplo (la configuración no trae laboratorio).
const config = {...cargarConfig(), labId: LAB_ID};
if (!/_test_/.test(config.db.database)) throw new Error('Solo contra una base de prueba innovatech_erp_local_test_<caso>.');
const WEB = config.origin;
const SHOTS = process.argv[2] ?? null;
const PASSWORD = 'Sintetico-local-123!';
const lab = LAB_ID, tz = config.laboratoryTimezone;
const q = async (sql, args = []) => (await owner.query(sql, args)).rows;
const uno = async (sql, args = []) => (await q(sql, args))[0];
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const pasos = [];
const paso = (texto) => { pasos.push(texto); console.log(`✓ ${texto}`); };
async function esperar(condicion, descripcion, ms = 15000) {
  const fin = Date.now() + ms;
  let ultimo;
  while (Date.now() < fin) {
    try { if (await condicion()) return; } catch (e) { ultimo = e; }
    await pausa(200);
  }
  throw new Error(`no se cumplió: ${descripcion}${ultimo ? ` (${ultimo.message})` : ''}`);
}
const okApi = (r, status = 200) => { assert.equal(r.status, status, JSON.stringify(r.body)); return r.body; };

// ── Sesiones de preparación con los comandos reales (app en proceso, misma base) ──────────────────────
const app = await nuevaApp();
const http = cliente(app);
const S = {};
for (const u of ['admin', 'coordinador', 'tecnico', 'calidad', 'recepcion']) S[u] = await sesion(u);

// ── Navegador ───────────────────────────────────────────────────────────────────────────────────────
const browser = await chromium.launch();
async function entrar(usuario) {
  const context = await browser.newContext({ viewport: { width: 1500, height: 1000 }, locale: 'es-MX', timezoneId: tz });
  const page = await context.newPage();
  const errores = [];
  page.on('pageerror', (e) => errores.push(e.message));
  await page.goto(`${WEB}/`);
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  await page.locator('#username').fill(usuario);
  await page.locator('#password').fill(PASSWORD);
  await page.locator('#kc-login').click();
  await page.waitForURL(new RegExp(`^${WEB.replace(/[.]/g, '\\.')}/`));
  await page.waitForSelector('[data-testid="aviso-entorno"]', { timeout: 20000 });
  return { context, page, errores };
}
async function abrirAnalitica(page, { exacta = true } = {}) {
  await abrirModulo(page, 'Producción');
  await abrirVistaProduccion(page, 'analitica');
  await page.locator('[data-kpi-flujo="forecast"]').waitFor();
  // El tablero es una foto con atraso acotado (05a2d22) y la prueba cambia datos por SQL y API justo antes de mirar:
  // «Actualizar» lo relee exacto, como haría el laboratorio.
  if (exacta) {
    const exacto = page.waitForResponse((r) => new URL(r.url()).searchParams.get('actualizar') === '1');
    await page.getByTitle('Volver a leer del servidor').click();
    await exacto;
  }
  // El modelo de flujo terminó de leerse cuando la eficiencia declara su fuente (medida o estimada).
  await page.locator('[data-kpi-flujo="flowEff"][data-fuente]').waitFor({ timeout: 20000 });
}
// Producción › Flujo y pronóstico: pronóstico semanal, su tabla de semanas, botón de registro y simulación.
async function abrirOperacional(page) {
  await abrirModulo(page, /Inteligencia/);
  await abrirVistaInteligencia(page, 'produccion', 'flujo');
  await esperarVistaInteligencia(page, 'produccion', 'flujo');
  await page.locator('[data-pronostico]').waitFor({ timeout: 20000 });
}
// Producción › Producción del periodo: la tarjeta «Precisión del Pronóstico» (RB-12 la movió aquí desde Flujo).
async function abrirPrecision(page) {
  await abrirModulo(page, /Inteligencia/);
  await abrirVistaInteligencia(page, 'produccion', 'periodo');
  await esperarVistaInteligencia(page, 'produccion', 'periodo');
  await page.locator('[data-precision-pronostico]').waitFor({ timeout: 20000 });
}
const attr = (page, sel, a) => page.locator(sel).first().getAttribute(a);
const leer = (page, path) => page.evaluate(async (p) => {
  const r = await fetch(`/api/v1${p}`);
  return { status: r.status, body: r.status === 200 ? await r.json() : null };
}, path);
const comando = (page, path, body) => page.evaluate(async ({ path, body }) => {
  const s = await (await fetch('/api/v1/session')).json();
  const r = await fetch(`/api/v1${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf_token, 'Idempotency-Key': crypto.randomUUID() },
    body: JSON.stringify(body) });
  return r.status;
}, { path, body });
const captura = async (page, nombre) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${nombre}.png`, fullPage: true }); };
const ajuste = async (scope) => (await uno(`SELECT v.payload FROM settings_current s JOIN settings_versions v ON (v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision)
  WHERE s.laboratory_id=$1 AND s.scope=$2`, [lab, scope])).payload;
// Últimos 7 días del laboratorio, incluido hoy (ventana de los indicadores de 7 días).
const diasVentana = async () => (await q('SELECT ((now() AT TIME ZONE $1)::date-g)::text AS d FROM generate_series(0,6) g ORDER BY 1', [tz])).map((r) => r.d);

// ── Cálculos INDEPENDIENTES ─────────────────────────────────────────────────────────────────────────
async function precisionEsperada() {
  const filas = await q(`WITH s AS (SELECT f.week_start,f.predicted_units AS p,f.week_end<(now() AT TIME ZONE $2)::date AS cerrada,
      (SELECT count(*) FROM production_units pu WHERE pu.laboratory_id=f.laboratory_id
        AND (pu.delivered_at AT TIME ZONE $2)::date BETWEEN f.week_start AND f.week_end)::int AS r
    FROM bi_forecast_snapshots f WHERE f.laboratory_id=$1 ORDER BY f.week_start DESC LIMIT 26)
    SELECT week_start::text AS inicio,cerrada,r,p::text AS p,
      CASE WHEN cerrada AND p>0 THEN greatest(0,round(100-100*abs(r-p)/p,1))::text END AS precision FROM s`, [lab, tz]);
  const con = filas.filter((f) => f.precision !== null);
  const promedio = con.length ? (await uno('SELECT round(avg(x::numeric),1)::text AS v FROM unnest($1::text[]) x', [con.map((f) => f.precision)])).v : null;
  return { filas, promedio, cerradas: con.length };
}
async function instantaneaSintetica(inicio, predicho) {
  if ((await uno('SELECT count(*)::int AS n FROM bi_forecast_snapshots WHERE laboratory_id=$1 AND week_start=$2::date', [lab, inicio])).n) return false;
  const reg = await uno(`SELECT ($1::date-3)::text AS dia,((($1::date-3)+time '10:00') AT TIME ZONE $2) AS instante`, [inicio, tz]);
  const op = await operacion(owner, config, { actor: USERS.admin, command: 'registrarPronostico', at: reg.instante.toISOString() });
  await owner.query(`INSERT INTO bi_forecast_snapshots(laboratory_id,id,method,week_start,week_end,registered_on,predicted_units,base_weeks,inputs,created_by,operation_id,created_at)
    VALUES($1,$2,'media_semanal_entregas',$3::date,$3::date+6,$4::date,$5,4,$6,$7,$8,$9)`, [lab, randomUUID(), inicio, reg.dia, predicho,
    { sintetico: true, preparacion: 'tests/estimaciones-browser.mjs', motivo: 'semana pasada: el comando solo registra la próxima semana' }, USERS.admin, op, reg.instante]);
  return true;
}
// Recorrido de eventos de una UP en microsegundos (misma definición de visita, otra implementación).
async function medicion(unitId) {
  const ev = await q('SELECT type,(extract(epoch FROM at)*1000000)::bigint::text AS us FROM production_unit_events WHERE laboratory_id=$1 AND unit_id=$2 ORDER BY seq', [lab, unitId]);
  const u = await uno(`SELECT (extract(epoch FROM created_at)*1000000)::bigint::text AS c,(extract(epoch FROM delivered_at)*1000000)::bigint::text AS d
    FROM production_units WHERE laboratory_id=$1 AND id=$2`, [lab, unitId]);
  let inicio = null, visitas = 0, conInicio = 0, procesoUs = 0n;
  for (const e of ev) {
    if (e.type === 'entrada' || e.type === 'regreso' || e.type === 'entregada') inicio = null;
    else if (e.type === 'inicio') inicio = BigInt(e.us);
    else if (e.type === 'salida') {
      visitas += 1;
      if (inicio !== null) { conInicio += 1; procesoUs += BigInt(e.us) - inicio; }
      inicio = null;
    }
  }
  return { visitas, conInicio, procesoUs, cicloUs: u.d ? BigInt(u.d) - BigInt(u.c) : null };
}
async function eficienciaMedidaEsperada(dias) {
  const ids = await q('SELECT id FROM production_units WHERE laboratory_id=$1 AND (delivered_at AT TIME ZONE $2)::date=ANY($3::date[])', [lab, tz, dias]);
  let P = 0n, C = 0n, completas = 0, visitas = 0, conInicio = 0;
  for (const { id } of ids) {
    const m = await medicion(id);
    visitas += m.visitas;
    conInicio += m.conInicio;
    if (m.visitas > 0 && m.conInicio === m.visitas && m.cicloUs > 0n) { completas += 1; P += m.procesoUs; C += m.cicloUs; }
  }
  return { valor: completas ? Number((200n * P + C) / (2n * C)) : null, completas, entregadas: ids.length, visitas, conInicio };
}
// Estimación de respaldo con entradas leídas de la base: minutos estándar de la ruta (nodo o estación configurada) ÷
// (días desde el ingreso × jornada configurada, mínimo 1 h), tope 100; promedio diario redondeado y promedio del periodo.
async function eficienciaEstimadaEsperada(dias) {
  const cap = (await ajuste('produccion.capacidad')).estaciones;
  const jornada = Number((await ajuste('produccion.plazos')).jornada_horas);
  const ups = await q(`SELECT (pu.delivered_at AT TIME ZONE $2)::date::text AS dia,(extract(epoch FROM pu.delivered_at-o.submitted_at)/3600)::text AS horas,
      (SELECT json_agg(json_build_object('m',n.estimated_minutes,'s',s.code)) FROM route_nodes n JOIN stations s ON (s.laboratory_id,s.id)=(n.laboratory_id,n.station_id)
        WHERE n.laboratory_id=pu.laboratory_id AND n.route_id=pu.route_id AND n.version=pu.route_version) AS nodos
    FROM production_units pu JOIN orders o ON (o.laboratory_id,o.id)=(pu.laboratory_id,pu.order_id)
    WHERE pu.laboratory_id=$1 AND (pu.delivered_at AT TIME ZONE $2)::date=ANY($3::date[])`, [lab, tz, dias]);
  const porDia = [];
  for (const d of dias) {
    const xs = ups.filter((u) => u.dia === d).map((u) => {
      const std = u.nodos.reduce((a, n) => a + (n.m ?? cap[n.s]?.minutos_estandar ?? 0), 0);
      return Math.min(100, (std / 60 / Math.max(1, (Number(u.horas) / 24) * jornada)) * 100);
    });
    if (xs.length) porDia.push(Math.round(xs.reduce((a, x) => a + x, 0) / xs.length));
  }
  return porDia.length ? Math.round(porDia.reduce((a, x) => a + x, 0) / porDia.length) : null;
}

// UP real lista para recorrerse: capturada, aprobada e incorporada (ruta R-SRV-001).
async function nuevaUP() {
  const { orderId } = await capturarOrden(http, S.recepcion, { customerCode: 'CLN-003', variant: 'Rebase de prótesis · EJEMPLO', patient: 'Paciente estimaciones (navegador) · SINTÉTICO' });
  let d = okApi(await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`));
  const cot = okApi(await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cotizacion`));
  okApi(await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, { expected_revision: d.revision, priority: 'normal',
    committed_due_date: cot.suggested_committed_due_date, incorporar: true }));
  d = okApi(await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`));
  return { orderId, unitId: d.units[0].id, code: d.units[0].code };
}
const estadoUP = (unitId) => uno(`SELECT pu.revision::text AS revision,pu.node_ordinal,s.kind,s.code,pu.status FROM production_units pu
  JOIN stations s ON (s.laboratory_id,s.id)=(pu.laboratory_id,pu.station_id) WHERE pu.laboratory_id=$1 AND pu.id=$2`, [lab, unitId]);

let semanas;
try {
  // ── 1. Precisión del pronóstico ──────────────────────────────────────────────────────────────────
  {
    const { context, page, errores } = await entrar('direccion');
    const api0 = okApi(await leer(page, '/inteligencia/operacional'));
    assert.equal(api0.precision.promedio, null, 'base recién creada: sin semanas cerradas con pronóstico');
    assert.equal(api0.precision.semanas_cerradas, 0);
    await abrirPrecision(page);
    assert.equal(await attr(page, '[data-precision-pronostico]', 'data-precision-pronostico'), '');
    assert.match(await page.locator('[data-precision-pronostico]').innerText(), /—/);
    await abrirAnalitica(page);
    assert.equal(await attr(page, '[data-kpi-flujo="forecast"]', 'data-valor'), '');
    assert.match(await page.locator('[data-kpi-flujo="forecast"]').innerText(), /Precisión del Pronóstico\s+—/);
    assert.match(await page.locator('[data-kpi-flujo="forecast"]').innerText(), /Sin historia/);
    paso('dirección · sin historia: API null, Inteligencia › Operacional «—» y Producción › Analítica (indicador ejecutivo) «—» rotulado «Sin historia»');

    // Historia sintética: semanas pasadas con pronóstico registrado ANTES de empezar, contra entregas reales de la semilla.
    const base = await uno('SELECT (d-(extract(isodow FROM d)::int-1))::text AS actual FROM (SELECT (now() AT TIME ZONE $1)::date AS d) x', [tz]);
    semanas = {};
    for (const k of [0, 1, 2, 3, 4]) {
      const inicio = (await uno('SELECT ($1::date-7*$2::int)::text AS s', [base.actual, k])).s;
      semanas[k] = { inicio, real: (await uno(`SELECT count(*)::int AS n FROM production_units WHERE laboratory_id=$1
        AND (delivered_at AT TIME ZONE $2)::date BETWEEN $3::date AND $3::date+6`, [lab, tz, inicio])).n };
    }
    assert.ok(semanas[1].real >= 1, 'la semilla deja entregas reales en la semana anterior');
    const pronosticos = { 1: (semanas[1].real + 2).toFixed(2), 2: '0.00', 3: semanas[3].real > 0 ? (semanas[3].real / 4).toFixed(2) : '1.50',
      4: semanas[4].real > 0 ? semanas[4].real.toFixed(2) : '2.00', 0: '3.00' };
    for (const [k, p] of Object.entries(pronosticos)) assert.equal(await instantaneaSintetica(semanas[k].inicio, p), true, `semana ${semanas[k].inicio} sin instantánea previa`);
    const esp = await precisionEsperada();
    assert.ok(esp.promedio !== null);
    await page.reload();
    await page.waitForSelector('[data-testid="aviso-entorno"]');
    await abrirPrecision(page);
    await esperar(async () => (await attr(page, '[data-precision-pronostico]', 'data-precision-pronostico')) === esp.promedio, `precisión ${esp.promedio} en Producción del periodo`);
    await abrirOperacional(page);
    const numero = (v) => (v === '' || v === null ? null : Number(v));
    for (const f of esp.filas) {
      const fila = page.locator(`tr[data-semana="${f.inicio}"]`);
      assert.equal(numero(await fila.getAttribute('data-precision')), numero(f.precision), `precisión de la semana ${f.inicio}`);
      assert.equal(await fila.getAttribute('data-cerrada'), f.cerrada ? 'si' : 'no');
    }
    assert.match(await page.locator(`tr[data-semana="${semanas[0].inicio}"]`).innerText(), /por cerrar/);
    assert.match(await page.locator(`tr[data-semana="${semanas[2].inicio}"]`).innerText(), /sin precisión \(pronóstico 0\)/);
    const api1 = okApi(await leer(page, '/inteligencia/operacional'));
    assert.equal(api1.precision.promedio, esp.promedio);
    await captura(page, '01-operacional-precision');
    await abrirAnalitica(page);
    await esperar(async () => numero(await attr(page, '[data-kpi-flujo="forecast"]', 'data-valor')) === Number(esp.promedio), `precisión ${esp.promedio}% en Analítica`);
    assert.match(await page.locator('[data-kpi-flujo="forecast"]').innerText(), new RegExp(`${Number(esp.promedio)}%`));
    await captura(page, '02-analitica-precision');
    paso(`dirección · 5 semanas sintéticas (4 cerradas, 1 abierta; una con pronóstico 0, una acotada a 0): precisión ${esp.promedio}% = cálculo independiente = API = Operacional = Analítica`);
    assert.deepEqual(errores, []);
    await context.close();
  }
  {
    const { context, page, errores } = await entrar('admin-lab');
    await abrirOperacional(page);
    const op = okApi(await leer(page, '/inteligencia/operacional'));
    const prox = op.pronostico.proxima.inicio;
    await page.getByRole('button', { name: 'Guardar pronóstico de la semana' }).click();
    await page.locator(`[data-registrado="${prox}"]`).waitFor({ timeout: 15000 });
    const snap = await uno('SELECT registered_on<week_start AS ex_ante,predicted_units::text AS p FROM bi_forecast_snapshots WHERE laboratory_id=$1 AND week_start=$2::date', [lab, prox]);
    assert.equal(snap.ex_ante, true);
    assert.equal(snap.p, op.pronostico.promedio);
    const despues = okApi(await leer(page, '/inteligencia/operacional'));
    assert.equal(despues.precision.promedio, op.precision.promedio, 'la semana registrada no ha cerrado: no cambia la precisión');
    await page.locator(`tr[data-semana="${prox}"][data-cerrada="no"]`).waitFor();
    paso(`admin · pronóstico de la semana del ${prox} registrado desde la interfaz (${snap.p} UP, ex ante en la base); la precisión no cambia (semana abierta)`);
    assert.deepEqual(errores, []);
    await context.close();
  }
  {
    const { context, page, errores } = await entrar('coordinador');
    await abrirOperacional(page);
    assert.equal(await page.getByRole('button', { name: 'Guardar pronóstico de la semana' }).count(), 0);
    assert.equal(await comando(page, '/inteligencia/pronosticos', { semana_inicio: semanas[0].inicio }), 403);
    paso('coordinación · lee la precisión pero no registra pronósticos: sin botón y 403 del servidor');
    assert.deepEqual(errores, []);
    await context.close();
  }
  {
    const { context, page, errores } = await entrar('tecnico');
    assert.equal(await tieneModulo(page, /Inteligencia/), false, 'técnico sin inteligencia.leer no ve el módulo');
    assert.equal((await leer(page, '/inteligencia/operacional')).status, 403);
    await abrirAnalitica(page);
    assert.equal(await attr(page, '[data-kpi-flujo="forecast"]', 'data-valor'), '');
    // Sin permiso no se presenta como «sin historia»: el indicador dice que falta el permiso.
    assert.match(await attr(page, '[data-kpi-flujo="forecast"]', 'title'), /Requiere permiso de lectura de Inteligencia/);
    assert.match(await page.locator('[data-kpi-flujo="forecast"]').innerText(), /Sin permiso/);
    assert.doesNotMatch(await page.locator('[data-kpi-flujo="forecast"]').innerText(), /Sin historia/);
    paso('técnico · sin inteligencia.leer: módulo oculto, 403 del servidor y la precisión se muestra «—» rotulada «Sin permiso» (no «sin historia»)');
    assert.deepEqual(errores, []);
    await context.close();
  }

  // ── 2. Eficiencia de flujo ───────────────────────────────────────────────────────────────────────
  const dias = await diasVentana();
  {
    const { context, page, errores } = await entrar('coordinador');
    await abrirAnalitica(page);
    const m0 = await eficienciaMedidaEsperada(dias);
    assert.equal(m0.completas, 0, 'la semilla no registra «Iniciar en estación»: ninguna UP medida');
    const est = await eficienciaEstimadaEsperada(dias);
    const k = page.locator('[data-kpi-flujo="flowEff"]');
    assert.equal(await k.getAttribute('data-fuente'), 'estimada');
    assert.equal(Number(await k.getAttribute('data-valor')), est);
    assert.match(await k.innerText(), new RegExp(`Eficiencia de Flujo \\(estimada\\)[\\s\\S]*${est}% est\\.`));
    const cob = await page.locator('[data-cobertura-eficiencia="estimada"]').innerText();
    assert.match(cob, new RegExp(`0 de ${m0.entregadas} UP entregadas \\(7 días\\) con inicio en todas sus visitas · 0 de ${m0.visitas} visitas con inicio`));
    assert.match(cob, /estimación, no medición/);
    await captura(page, '03-analitica-eficiencia-estimada');
    paso(`coordinación · sin UP iniciadas: Eficiencia ${est}% rotulada «est.» = estimación independiente; cobertura 0 de ${m0.entregadas} UP y 0 de ${m0.visitas} visitas`);
    assert.deepEqual(errores, []);
    await context.close();
  }
  // Una UP real: «Iniciar en estación» y «Completar estación» desde la interfaz (técnico); el resto de su ruta con los
  // mismos comandos por API, iniciando cada visita, y entrega registrada.
  const up = await nuevaUP();
  {
    const { context, page, errores } = await entrar('tecnico');
    await abrirModulo(page, 'Producción');
    const card = page.locator(`article[aria-label="Unidad de Producción ${up.code}"]`);
    await card.waitFor({ timeout: 20000 });
    await card.getByRole('button', { name: `Más acciones para ${up.code}` }).click();
    await page.getByRole('menuitem', { name: /Iniciar en/ }).click();
    await page.waitForSelector(`text=${up.code} iniciada`, { timeout: 15000 });
    assert.equal((await uno("SELECT count(*)::int AS n FROM production_unit_events WHERE laboratory_id=$1 AND unit_id=$2 AND type='inicio'", [lab, up.unitId])).n, 1);
    await pausa(1500);
    await card.getByRole('button', { name: 'Completar estación' }).click();
    const dialogo = page.getByRole('dialog').filter({ hasText: 'Material previsto' });
    await Promise.race([page.waitForSelector(`text=${up.code} →`, { timeout: 15000 }).catch(() => {}), dialogo.waitFor({ timeout: 15000 }).catch(() => {})]);
    if (await dialogo.isVisible()) await dialogo.getByRole('button', { name: 'Completar sin registrar' }).click();
    await page.waitForSelector(`text=${up.code} →`, { timeout: 15000 });
    const m = await medicion(up.unitId);
    assert.deepEqual([m.visitas, m.conInicio], [1, 1], 'la visita iniciada y completada desde la interfaz quedó en la base');
    paso(`técnico · ${up.code}: «Iniciar en estación» y «Completar estación» desde la interfaz → eventos inicio y salida en la base`);
    assert.deepEqual(errores, []);
    await context.close();
  }
  const checklist = okApi(await http.get(S.calidad, '/api/v1/calidad/checklists')).items[0];
  for (let i = 0; i < 10; i += 1) {
    const x = await estadoUP(up.unitId);
    if (x.kind === 'entrega') break;
    const inicio = okApi(await http.post(S.tecnico, `/api/v1/produccion/unidades/${up.unitId}/inicio`, { expected_revision: x.revision }));
    await pausa(700);
    if (x.kind === 'calidad') {
      okApi(await http.post(S.calidad, `/api/v1/calidad/unidades/${up.unitId}/inspeccion`, { expected_revision: inicio.revision, checklist_id: checklist.id,
        checklist_version: checklist.current_version, results: checklist.items.map((it) => ({ item_id: it.id, ...(it.type === 'check' ? { checked: true } : { value: 'ok' }) })),
        outcome: 'aprobada', materials_justification: 'Prueba de estimaciones (sin materiales)' }));
    } else {
      okApi(await http.post(S.tecnico, `/api/v1/produccion/unidades/${up.unitId}/avance`, { expected_revision: inicio.revision }));
    }
    await pausa(300);
  }
  okApi(await http.post(S.coordinador, `/api/v1/tablero/ordenes/${up.orderId}/entrega`, { received_by: 'Recepción de prueba · SINTÉTICO' }));
  {
    const { context, page, errores } = await entrar('coordinador');
    await abrirAnalitica(page);
    const m = await eficienciaMedidaEsperada(dias);
    assert.equal(m.completas, 1);
    const k = page.locator('[data-kpi-flujo="flowEff"]');
    await esperar(async () => (await k.getAttribute('data-fuente')) === 'medida', 'eficiencia medida');
    assert.equal(Number(await k.getAttribute('data-valor')), m.valor);
    const texto = await k.innerText();
    assert.match(texto, new RegExp(`${m.valor}%`));
    assert.doesNotMatch(texto, /est\./, 'la medición no lleva el rótulo de estimación');
    const cob = await page.locator('[data-cobertura-eficiencia="medida"]').innerText();
    assert.match(cob, new RegExp(`1 de ${m.entregadas} UP entregadas \\(7 días\\) con inicio en todas sus visitas · ${m.conInicio} de ${m.visitas} visitas con inicio`));
    // Sin resumen lateral (SPEC-PRODUCCION RP-10) ni notas de cálculo bajo la gráfica (D-P7).
    assert.equal(await page.getByText(/^Medida: Σ/).count(), 0, 'sin la fórmula de la eficiencia en pantalla');
    await captura(page, '04-analitica-eficiencia-medida');
    if (SHOTS) {
      const grafica = page.locator('[data-cobertura-eficiencia="medida"]');
      await grafica.scrollIntoViewIfNeeded();
      await pausa(1200);
      await grafica.screenshot({ path: `${SHOTS}/04b-grafica-eficiencia.png` });
    }
    paso(`coordinación · con ${up.code} entregada e iniciada en sus ${m.conInicio} visitas: Eficiencia medida ${m.valor}% = Σ proceso ÷ Σ ciclo independiente; cobertura 1 de ${m.entregadas} UP`);
    assert.deepEqual(errores, []);
    await context.close();
  }

  // ── 3. Simulación y recomendaciones ──────────────────────────────────────────────────────────────
  {
    const { context, page, errores } = await entrar('coordinador');
    // Se compara con Inteligencia › Operacional, que no tiene «Actualizar» y lee la misma foto compartida: aquí no se pide
    // la lectura exacta, para que las dos pantallas miren el mismo corte.
    await abrirAnalitica(page, { exacta: false });
    const kpiValor = async (id) => Number(await attr(page, `[data-kpi-flujo="${id}"]`, 'data-valor'));
    const wipUI = await kpiValor('wip');
    const reworkUI = await kpiValor('rework');
    // «Riesgo de Entrega» vive en la barra ejecutiva fija (no en la fila de Analítica).
    const barra = page.locator('[role="region"][aria-label="Barra ejecutiva de flujo"]');
    const riesgoUI = Number((await barra.getByRole('button', { name: /Riesgo de Entrega/i }).first().innerText()).match(/(\d+)\s*UP/)[1]);
    // Lo que simular o recomendar podría escribir: eventos de producción y entidades propias de BI (pronósticos, estrategias,
    // configuración). El despachador de la API puede escribir reservas en paralelo; por eso no se cuentan aquí.
    const escrituras = async () => (await uno(`SELECT (SELECT count(*) FROM production_unit_events WHERE laboratory_id=$1)
      +(SELECT count(*) FROM bi_forecast_snapshots WHERE laboratory_id=$1)+(SELECT count(*) FROM bi_strategy_events WHERE laboratory_id=$1)
      +(SELECT count(*) FROM settings_versions WHERE laboratory_id=$1) AS n`, [lab])).n;
    const antes = await escrituras();
    await abrirOperacional(page);
    const e = JSON.parse(await attr(page, '[data-sim-entradas]', 'data-sim-entradas'));
    const cuello = await attr(page, '[data-sim-entradas]', 'data-sim-cuello');
    // Entradas reales = cálculos independientes sobre la base.
    const dias7 = await diasVentana();
    const ev = await uno(`SELECT count(*) FILTER (WHERE type='entregada')::int AS entregadas,count(*) FILTER (WHERE type='creada')::int AS creadas
      FROM production_unit_events WHERE laboratory_id=$1 AND (at AT TIME ZONE $2)::date=ANY($3::date[])`, [lab, tz, dias7]);
    assert.equal(e.diasVentana, 7);
    assert.equal(e.produccion, Math.round((ev.entregadas / 7) * 10) / 10, 'producción diaria = UP entregadas ÷ 7');
    assert.ok(Math.abs(e.llegadas - ev.creadas / 7) < 1e-9, 'llegadas = UP incorporadas ÷ 7');
    // TEP: UP en flujo + UP listas que siguen en proceso por material faltante (bloqueada) o retrabajo abierto.
    const tep = (await uno(`SELECT count(*)::int AS n FROM production_units pu WHERE pu.laboratory_id=$1 AND (pu.status='en_flujo' OR (pu.status='lista' AND (
      EXISTS(SELECT 1 FROM stock_reservations sr WHERE sr.laboratory_id=pu.laboratory_id AND sr.work_id=pu.work_id AND sr.status='faltante')
      OR EXISTS(SELECT 1 FROM reworks r WHERE r.laboratory_id=pu.laboratory_id AND r.unit_id=pu.id AND r.status<>'completado'))))`, [lab])).n;
    assert.equal(e.tep, tep, 'trabajo en proceso = consulta independiente');
    assert.equal(e.tep, wipUI);
    assert.equal(e.retrabajoPct, reworkUI);
    assert.equal(e.enRiesgo, riesgoUI);
    const capacidad = (await ajuste('produccion.capacidad')).estaciones;
    const configuradas = Object.entries(capacidad).filter(([, c]) => c.capacidad_dia > 0).map(([id, c]) => [id, c.capacidad_dia]).sort();
    assert.deepEqual(e.capacidades.map((c) => [c.id, c.capacidad]).sort(), configuradas, 'capacidad configurada por estación');
    const menor = configuradas.reduce((m, x) => (m == null || x[1] < m[1] ? x : m), null);
    assert.equal(cuello, menor[0]);
    const costos = await ajuste('produccion.costos');
    const tiles = async () => Object.fromEntries(await Promise.all(['produccion', 'ciclo', 'tep', 'riesgo', 'capacidad', 'costo'].map(async (id) => {
      const t = page.locator(`[data-sim="${id}"]`);
      return [id, { antes: await t.getAttribute('data-antes'), despues: await t.getAttribute('data-despues') }];
    })));
    const comoTexto = (v) => (v === null || v === undefined ? '' : String(v));
    const comparar = async (escenario, motivo) => {
      const r = simular(e, { ...ESCENARIO_BASE, estacion: cuello, ...escenario });
      const t = await tiles();
      const par = { produccion: ['tpBefore', 'tpAfter'], ciclo: ['ltBefore', 'ltAfter'], tep: ['wipBefore', 'wipAfter'], riesgo: ['riskBefore', 'riskAfter'], capacidad: ['capBefore', 'capAfter'] };
      for (const [id, [a, d]] of Object.entries(par)) {
        assert.equal(t[id].antes, comoTexto(r[a]), `${motivo}: ${id} antes`);
        assert.equal(t[id].despues, comoTexto(r[d]), `${motivo}: ${id} después`);
      }
      // Costo de retraso: solo con costos visibles; con los costos de referencia configurados (independiente).
      if (t.costo.antes !== '') assert.equal(Number(t.costo.antes), Math.round(e.enRiesgo * costos.costo_demora_up_dia + e.tep * e.esperaPromedioH * costos.costo_hora_espera_wip));
      // Aviso de régimen: estable (demanda < capacidad efectiva) y si la proyección crece (producción < llegadas).
      assert.equal(await attr(page, '[data-sim-estable]', 'data-sim-estable'), r.estable ? 'si' : 'no', `${motivo}: régimen`);
      assert.equal(await attr(page, '[data-sim-estable]', 'data-sim-crece'), r.creceTep ? 'si' : 'no', `${motivo}: crecimiento del TEP`);
      return { r, t };
    };
    const base = await comparar({}, 'escenario base');
    if (base.r.creceTep) assert.match(await page.locator('[data-sim-estable]').innerText(), /mejor caso/);
    paso(`coordinación · simulación con entradas reales = base: producción ${e.produccion} UP/día, llegadas ${Math.round(e.llegadas * 10) / 10}, TEP ${e.tep}, retrabajo ${e.retrabajoPct} %, menor capacidad ${cuello}; resultado = función pura`);
    // Capacidad extra en una estación que no es la de menor capacidad: el aviso aparece y la proyección no cambia.
    const otra = configuradas.find(([id]) => id !== cuello)[0];
    await page.getByRole('combobox', { name: 'Estación de la capacidad extra' }).click();
    await page.getByRole('option', { name: new RegExp(`^${e.capacidades.find((c) => c.id === otra).label} ·`) }).click();
    const slider = page.locator('[aria-label^="Capacidad extra en"] [role="slider"]');
    await slider.focus();
    for (let i = 0; i < 4; i += 1) await page.keyboard.press('ArrowRight');
    await page.locator('[data-sim-aviso="no-cuello"]').waitFor();
    const noCuello = await comparar({ estacion: otra, extra: 4 }, `+4 UP/día en ${otra}`);
    for (const id of ['produccion', 'ciclo', 'tep', 'riesgo', 'capacidad', 'costo']) assert.deepEqual(noCuello.t[id], base.t[id], `${id}: sin cambio fuera de la menor capacidad`);
    await captura(page, '05-simulacion-no-cuello');
    paso(`coordinación · +4 UP/día en ${otra} (no es la de menor capacidad): aviso visible y proyección idéntica a la base`);
    await page.getByRole('combobox', { name: 'Estación de la capacidad extra' }).click();
    await page.getByRole('option', { name: /\(menor capacidad\)/ }).click();
    const enCuello = await comparar({ estacion: cuello, extra: 4 }, `+4 UP/día en ${cuello}`);
    assert.ok(Number(enCuello.t.capacidad.despues) > Number(enCuello.t.capacidad.antes), 'la capacidad del sistema sube en la estación de menor capacidad');
    paso(`coordinación · +4 UP/día en ${cuello}: capacidad efectiva ${enCuello.t.capacidad.antes} → ${enCuello.t.capacidad.despues} UP/día (sube hasta el siguiente cuello de botella) = función pura`);
    // Recomendaciones por reglas: la lista de reglas ya no se muestra (SPEC-PRODUCCION D-P7); «Simular» carga su escenario.
    assert.equal(await page.locator('[data-regla-doc]').count(), 0, 'sin la lista de reglas en pantalla');
    const recs = page.locator('[data-recomendacion]');
    const n = await recs.count();
    if (n) {
      const primera = recs.first();
      const preset = JSON.parse(await primera.getAttribute('data-preset'));
      assert.match(await primera.innerText(), /Escenario de partida \(editable, no es una estimación del impacto\)/);
      await primera.getByRole('button', { name: 'Simular' }).click();
      await pausa(400);
      await comparar(preset, `Simular «${await primera.getAttribute('data-recomendacion')}»`);
      paso(`coordinación · ${n} recomendación(es) por reglas; «Simular» de «${await primera.getAttribute('data-recomendacion')}» carga ${JSON.stringify(preset)} y el resultado = función pura`);
    } else {
      paso('coordinación · ninguna regla de recomendación se cumple con los datos actuales (se informa así en la interfaz)');
    }
    await captura(page, '06-simulacion-recomendaciones');
    if (SHOTS && n) {
      await recs.first().scrollIntoViewIfNeeded();
      await pausa(500);
      await page.screenshot({ path: `${SHOTS}/06b-recomendaciones.png` });
    }
    assert.equal(await escrituras(), antes, 'simular y recomendar no escriben en la base');
    paso('coordinación · la simulación y las recomendaciones no escriben: eventos de producción, pronósticos, estrategias y configuración sin cambios');
    assert.deepEqual(errores, []);
    await context.close();
  }
  console.log(`\nRECORRIDO OK · ${pasos.length} pasos`);
} finally {
  await browser.close();
  await app.close();
  await owner.end();
}
