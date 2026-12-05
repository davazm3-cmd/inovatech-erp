// Recorrido de navegador del módulo Inteligencia de Negocios (perfil erp): interfaz → API → PostgreSQL → recarga →
// roles. No forma parte de `npm test` (nombre sin .test.mjs). Requiere la pila erp, el API y Vite en marcha con la
// base de PRUEBA migrada y sembrada. Uso (desde la raíz de la copia):
//   APP_ENV=desarrollo ERP_DB_NAME=innovatech_erp_local_test_inteligencia ERP_DB_PORT=55442 \
//   ERP_OIDC_PORT=58092 ERP_API_PORT=3128 ERP_WEB_PORT=3028 node tests/inteligencia-browser.mjs [directorio-de-capturas]
// Crea datos SINTÉTICOS con una etiqueta única (estrategia, avance, metas, pronóstico de la próxima semana) y, para la
// fase 2, un envío de Logística cargado a una ruta mediante las rutas reales de cada módulo (app en proceso, misma base).
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {chromium, firefox} from 'playwright';
import {cargarConfig, ownerDb, LAB_ID} from '../apps/api/src/config.js';
import {nuevaApp, cliente, sesion, owner as ownerApi} from '../apps/api/test-erp/helpers.js';
import {envioListo, rutaYCarga} from '../apps/api/test-erp/inteligencia-flujos.js';
import {abrirModulo, esperarModulo, tieneModulo, abrirVistaInteligencia, esperarVistaInteligencia} from './_modulos.mjs';

const config = cargarConfig();
if (!/_test_/.test(config.db.database)) throw new Error('Solo contra una base de prueba innovatech_erp_local_test_<caso>.');
const WEB = config.origin;
const SHOTS = process.argv[2] ?? null;
const PASSWORD = 'Sintetico-local-123!';
const db = new pg.Pool(ownerDb(config));
const lab = LAB_ID, tz = config.laboratoryTimezone;
const tag = randomUUID().slice(0, 5);
const q = async (sql, args = []) => (await db.query(sql, args)).rows;
const uno = async (sql, args = []) => (await q(sql, args))[0];
const pasos = [];
const paso = (texto) => { pasos.push(texto); console.log(`✓ ${texto}`); };
async function esperar(condicion, descripcion, ms = 10000) {
  const fin = Date.now() + ms;
  while (Date.now() < fin) { if (await condicion()) return; await new Promise((r) => setTimeout(r, 150)); }
  throw new Error(`no se cumplió: ${descripcion}`);
}

const browser = await (process.env.NAVEGADOR === 'firefox' ? firefox : chromium).launch();
async function entrar(usuario) {
  const context = await browser.newContext({viewport: {width: 1500, height: 1000}, locale: 'es-MX'});
  const page = await context.newPage();
  const errores = [];
  page.on('pageerror', (e) => errores.push(e.message));
  await page.goto(`${WEB}/`);
  await page.getByRole('button', {name: 'Iniciar sesión'}).click();
  await page.locator('#username').fill(usuario);
  await page.locator('#password').fill(PASSWORD);
  await page.locator('#kc-login').click();
  await page.waitForURL(new RegExp(`^${WEB.replace(/[.]/g, '\\.')}/`));
  await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 20000});
  return {context, page, errores};
}
// `restaurada`: vista que debe abrir el módulo. Al abrirlo es Hoy; tras recargar, la dirección guardada (?pestana=, H-45)
// devuelve la vista donde se estaba.
async function abrirBI(page, restaurada = 'hoy') {
  await abrirModulo(page, 'Inteligencia de Negocios');
  await esperarVistaInteligencia(page, restaurada);
}
// Abre una vista (y subvista) por su clave nueva o anterior; ver abrirVistaInteligencia en _modulos.mjs.
async function pestana(page, clave, subvista) {
  await abrirVistaInteligencia(page, clave, subvista);
  await esperarVistaInteligencia(page, clave, subvista);
}
const valorKpi = async (page, id) => {
  const loc = page.locator(`[data-kpi="${id}"] [data-valor]`).first();
  await loc.waitFor({timeout: 15000});
  return loc.getAttribute('data-valor');
};
const captura = async (page, nombre) => { if (SHOTS) await page.screenshot({path: `${SHOTS}/${nombre}.png`, fullPage: true}); };
const toast = (page, texto) => page.locator('[data-sonner-toast]').filter({hasText: texto}).first().waitFor({timeout: 10000});
async function elegir(page, trigger, opcion) {
  await trigger.click();
  await page.getByRole('option', {name: opcion}).first().click();
}
// Comando con la sesión del navegador (CSRF + clave de idempotencia) para comprobar el 403 del servidor.
const comando = (page, path, body) => page.evaluate(async ({path, body}) => {
  const s = await (await fetch('/api/v1/session')).json();
  const r = await fetch(`/api/v1${path}`, {method: 'POST', headers: {'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf_token, 'Idempotency-Key': crypto.randomUUID()},
    body: JSON.stringify(body)});
  return r.status;
}, {path, body});
const lectura = (page, path) => page.evaluate(async (p) => (await fetch(`/api/v1${p}`)).status, path);

try {
  // ── 1. Dirección: lee todo con economía y, desde la respuesta 42 (David, 2026-10-22), también gestiona ─────────────────────────────────────────────
  {
    const {context, page, errores} = await entrar('direccion');
    await abrirBI(page);
    await pestana(page, 'hoy');
    const ingresadas = await valorKpi(page, 'hoy.ordenes_ingresadas');
    const dbIng = await uno(`SELECT count(*)::text AS n FROM orders WHERE laboratory_id=$1 AND (submitted_at AT TIME ZONE $2)::date=(now() AT TIME ZONE $2)::date`, [lab, tz]);
    assert.equal(ingresadas, dbIng.n);
    const cobranza = await valorKpi(page, 'hoy.cobranza_dia');
    const dbCob = await uno(`SELECT coalesce(sum(amount),0)::numeric(14,2)::text AS v FROM payments WHERE laboratory_id=$1 AND reversed_at IS NULL AND received_on=(now() AT TIME ZONE $2)::date`, [lab, tz]);
    assert.equal(cobranza, dbCob.v);
    paso(`dirección · Hoy: órdenes ingresadas ${ingresadas} y cobranza ${cobranza} = consulta a la base`);
    // La bandeja de alertas se titula «Necesita atención».
    await page.getByRole('heading', {name: 'Necesita atención'}).waitFor();
    paso('dirección · Hoy: la bandeja de alertas se titula «Necesita atención»');
    // Hechos autorizados de «OT en producción».
    await page.locator('[data-kpi="hoy.ot_en_produccion"]').getByRole('button', {name: /Ver detalle/}).click();
    const filas = page.locator('table[data-hechos="hoy.ot_en_produccion"] tbody tr');
    await filas.first().waitFor();
    const dbProd = await uno("SELECT count(DISTINCT order_id)::int AS n FROM production_units WHERE laboratory_id=$1 AND status<>'entregada'", [lab]);
    assert.equal(await filas.count(), dbProd.n);
    assert.equal(await valorKpi(page, 'hoy.ot_en_produccion'), String(dbProd.n));
    await captura(page, '01-direccion-hechos');
    await page.getByRole('button', {name: 'Cerrar'}).click();
    paso(`dirección · detalle de «Órdenes en producción»: ${dbProd.n} filas = consulta a la base`);
    // Alerta: hoja de detalle con registros reales.
    const alerta = page.locator('[data-alerta-id="ordenes_vencidas"]');
    if (await alerta.count()) {
      await alerta.click();
      const venc = await uno(`SELECT count(*)::int AS n FROM order_admin WHERE laboratory_id=$1 AND review_status='revisada_conforme' AND delivered_at IS NULL
        AND committed_due_date<(now() AT TIME ZONE $2)::date`, [lab, tz]);
      const rows = page.locator('table[data-alerta="ordenes_vencidas"] tbody tr');
      await rows.first().waitFor();
      assert.equal(await rows.count(), venc.n);
      await captura(page, '02-direccion-alerta');
      await page.keyboard.press('Escape');
      paso(`dirección · alerta de órdenes vencidas: ${venc.n} registros en la hoja = base`);
    }
    // Finanzas (económico): saldo por cobrar.
    await pestana(page, 'areas');
    const saldo = await valorKpi(page, 'finanzas.saldo_por_cobrar') /* tarjeta Finanzas de Áreas */;
    const dbSaldo = await uno(`SELECT coalesce(sum(s),0)::numeric(14,2)::text AS v FROM (SELECT ch.amount-coalesce((SELECT sum(amount) FROM payment_applications WHERE charge_id=ch.id),0)
      -coalesce((SELECT sum(amount) FROM charge_credits WHERE charge_id=ch.id),0) AS s FROM charges ch WHERE ch.laboratory_id=$1) t WHERE s>0`, [lab]);
    assert.equal(saldo, dbSaldo.v);
    await captura(page, '03-direccion-finanzas');
    paso(`dirección · Áreas › Finanzas: saldo por cobrar ${saldo} = consulta a la base`);
    // Calidad con periodo elegido en la interfaz.
    await pestana(page, 'calidad');
    await elegir(page, page.getByRole('combobox', {name: 'Periodo de análisis'}), 'Últimos 90 días');
    await page.waitForTimeout(800);
    const nc = await valorKpi(page, 'calidad.nc');
    const dbNc = await uno(`SELECT count(*)::text AS n FROM nonconformities WHERE laboratory_id=$1 AND (created_at AT TIME ZONE $2)::date>=(now() AT TIME ZONE $2)::date-89`, [lab, tz]);
    assert.equal(nc, dbNc.n);
    await captura(page, '04-direccion-calidad-90d');
    paso(`dirección · Calidad (90 días elegido en la interfaz): ${nc} NC = base`);
    await pestana(page, 'metas');
    await page.locator('[data-estrategia]').first().waitFor();
    // Dirección tiene los permisos de Administración: se le ofrece el alta. La negativa (sin gestión) la cubre Coordinación (paso 3).
    assert.equal(await page.getByRole('button', {name: 'Nueva estrategia'}).count(), 1, 'con gestión se ofrece alta');
    paso('dirección · con inteligencia.gestionar: la interfaz ofrece «Nueva estrategia»');
    assert.deepEqual(errores, []);
    await context.close();
  }

  // ── 2. Administración: gestiona estrategias, metas y pronóstico ──────────────────────────────────
  let estrategiaId;
  {
    const {context, page, errores} = await entrar('admin-lab');
    await abrirBI(page);
    await pestana(page, 'metas');
    await page.getByRole('button', {name: 'Nueva estrategia'}).click();
    const titulo = `Elevar rendimiento a primera pasada ${tag} · SINTÉTICA`;
    await page.locator('#est-titulo').fill(titulo);
    await page.locator('#est-desc').fill('Estrategia creada en el recorrido de navegador (sintética).');
    await elegir(page, page.getByRole('combobox', {name: 'Indicador vinculado'}), 'Rendimiento a primera pasada (%)');
    await elegir(page, page.getByRole('combobox', {name: 'Modo de avance'}), 'Derivado del indicador');
    await page.locator('#est-base').fill('50');
    await page.locator('#est-meta').fill('95');
    await elegir(page, page.getByRole('combobox', {name: 'Responsable'}), /Carlos Díaz/);
    await page.locator('#est-inicio').fill('2026-10-01');
    await page.locator('#est-limite').fill('2026-12-31');
    await page.getByRole('button', {name: 'Crear estrategia'}).click();
    await toast(page, 'creada');
    const st = await uno(`SELECT id,code,progress_mode,baseline::text AS b,target::text AS t,status,kpi_id,(SELECT count(*)::int FROM bi_strategy_events e WHERE e.strategy_id=s.id) AS ev
      FROM bi_strategies s WHERE laboratory_id=$1 AND title=$2`, [lab, titulo]);
    assert.deepEqual({m: st.progress_mode, b: st.b, t: st.t, s: st.status, k: st.kpi_id, ev: st.ev}, {m: 'kpi', b: '50.0000', t: '95.0000', s: 'en_curso', k: 'calidad.fpy', ev: 1});
    estrategiaId = st.id;
    paso(`admin · estrategia ${st.code} creada desde la interfaz (avance derivado de FPY, base 50 → meta 95) y registrada en la base`);
    // Avance manual de una estrategia sembrada.
    await page.getByRole('button', {name: 'Acciones de EST-002'}).click();
    await page.getByRole('menuitem', {name: 'Registrar avance'}).click();
    await page.locator('#acc-avance').fill('45');
    await page.locator('#acc-nota').fill(`Avance del recorrido ${tag}`);
    await page.getByRole('button', {name: 'Confirmar'}).click();
    await toast(page, 'avance registrado');
    const av = await uno(`SELECT s.progress_pct::text AS p,(SELECT note FROM bi_strategy_events e WHERE e.strategy_id=s.id AND e.type='avance' ORDER BY at DESC LIMIT 1) AS nota
      FROM bi_strategies s WHERE laboratory_id=$1 AND code='EST-002'`, [lab]);
    assert.deepEqual(av, {p: '45.00', nota: `Avance del recorrido ${tag}`});
    paso('admin · avance de EST-002 = 45% guardado con su nota en la bitácora');
    // Pausar la nueva estrategia.
    await page.getByRole('button', {name: `Acciones de ${st.code}`}).click();
    await page.getByRole('menuitem', {name: 'Pausar'}).click();
    await page.getByRole('button', {name: 'Confirmar'}).click();
    await toast(page, 'pausada');
    assert.equal((await uno('SELECT status FROM bi_strategies WHERE laboratory_id=$1 AND id=$2', [lab, estrategiaId])).status, 'pausada');
    paso(`admin · ${st.code} pausada (transición registrada)`);
    // Metas: tiempo de ciclo.
    const antes = await uno(`SELECT s.revision::text AS r,v.payload->'metas'->>'rentabilidad.margen_pct' AS margen
      FROM settings_current s JOIN settings_versions v USING (laboratory_id,scope,revision) WHERE s.laboratory_id=$1 AND s.scope='inteligencia.metas'`, [lab]);
    const inputMeta = page.getByRole('textbox', {name: 'Nueva meta: Tiempo de ciclo'});
    // Un valor distinto del vigente (sin cambios la interfaz no permite guardar).
    const meta = (await inputMeta.inputValue()) === '5' ? '6' : '5';
    await inputMeta.fill(meta);
    await page.locator('#metas-motivo').fill(`Meta del recorrido ${tag}`);
    await page.getByRole('button', {name: /Guardar metas/}).click();
    await toast(page, 'Metas guardadas');
    const despues = await uno(`SELECT s.revision::text AS r,v.payload->'metas'->>'produccion.ciclo_promedio' AS ciclo,v.payload->'metas'->>'rentabilidad.margen_pct' AS margen,v.reason
      FROM settings_current s JOIN settings_versions v USING (laboratory_id,scope,revision) WHERE s.laboratory_id=$1 AND s.scope='inteligencia.metas'`, [lab]);
    assert.equal(despues.r, String(Number(antes.r) + 1));
    assert.equal(despues.ciclo, meta);
    assert.equal(despues.margen, antes.margen, 'las demás metas se conservan');
    assert.equal(despues.reason, `Meta del recorrido ${tag}`);
    paso(`admin · meta de tiempo de ciclo = ${meta} días guardada como versión ${despues.r} de inteligencia.metas (con motivo)`);
    await captura(page, '05-admin-estrategias');
    // Recarga: todo persiste.
    await page.reload();
    await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 20000});
    await abrirBI(page, 'metas');
    await pestana(page, 'metas');
    await page.locator(`[data-estrategia="${st.code}"]`).waitFor();
    assert.equal(await page.locator(`[data-estrategia="${st.code}"] [data-estado-estrategia]`).getAttribute('data-estado-estrategia'), 'pausada');
    assert.equal(await page.locator('[data-estrategia="EST-002"] [data-avance]').getAttribute('data-avance'), '45.00');
    assert.equal(await page.getByRole('textbox', {name: 'Nueva meta: Tiempo de ciclo'}).inputValue(), meta);
    paso(`admin · tras recargar: estrategia pausada, avance 45% y meta ${meta} días persisten`);
    // La meta aparece en la tarjeta del indicador.
    await pestana(page, 'produccion', 'periodo');
    await page.locator('[data-kpi="produccion.ciclo_promedio"]').getByText(new RegExp(`Meta ${meta} días`)).waitFor();
    paso('admin · la tarjeta «Tiempo de ciclo» muestra la meta configurada');
    // Pronóstico de la próxima semana (si otra ejecución ya lo registró, solo se verifica que se muestre).
    await pestana(page, 'operacional');
    const proxima = await page.evaluate(async () => (await (await fetch('/api/v1/inteligencia/operacional')).json()).pronostico.proxima.inicio);
    const previo = await uno('SELECT count(*)::int AS n FROM bi_forecast_snapshots WHERE laboratory_id=$1 AND week_start=$2::date', [lab, proxima]);
    if (!previo.n) {
      const registrar = page.getByRole('button', {name: 'Guardar pronóstico de la semana'});
      await registrar.waitFor({timeout: 15000});
      await registrar.click();
      await toast(page, 'Pronóstico registrado');
    }
    const f = await uno(`SELECT week_start::text AS w,predicted_units::text AS p,registered_on<week_start AS ex_ante FROM bi_forecast_snapshots
      WHERE laboratory_id=$1 AND week_start=$2::date`, [lab, proxima]);
    assert.equal(f.ex_ante, true);
    if (previo.n) paso(`admin · el pronóstico de la semana del ${f.w} ya estaba registrado: la interfaz no ofrece registrarlo de nuevo`);
    await page.reload();
    await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 20000});
    await abrirBI(page, 'produccion');
    await page.locator(`[data-registrado="${f.w}"]`).waitFor({timeout: 15000});
    assert.equal(await page.getByRole('button', {name: 'Guardar pronóstico de la semana'}).count(), 0, 'una semana con pronóstico no se vuelve a registrar');
    await captura(page, '06-admin-operacional');
    paso(`admin · pronóstico de la semana del ${f.w} (${f.p} UP) registrado ex ante y visible tras recargar`);
    assert.deepEqual(errores, []);
    await context.close();
  }

  // ── 3. Coordinación: lee sin economía ni gestión ─────────────────────────────────────────────────
  {
    const {context, page, errores} = await entrar('coordinador');
    await abrirBI(page);
    await pestana(page, 'hoy');
    await page.locator('[data-kpi="hoy.cobranza_dia"] [data-estado="restringido"]').waitFor();
    paso('coordinación · «Cobranza del día» se muestra Restringido (el servidor omitió el importe)');
    await pestana(page, 'areas');
    await page.locator('[data-area="finanzas"]').getByText('Tu sesión no puede ver importes.').waitFor();
    assert.equal(await lectura(page, '/inteligencia/finanzas?periodo=30d'), 403);
    paso('coordinación · Áreas › Finanzas: tarjeta restringida y 403 del servidor');
    await pestana(page, 'clientes');
    await page.getByText('Top clientes por órdenes').waitFor();
    await pestana(page, 'metas');
    await page.locator('[data-estrategia]').first().waitFor();
    assert.equal(await page.getByRole('button', {name: 'Nueva estrategia'}).count(), 0);
    // La tabla de metas tiene su propia consulta: se espera a que muestre la meta económica como restringida.
    await page.locator('[data-meta="rentabilidad.margen_pct"]').getByText('Restringido').waitFor({timeout: 15000});
    assert.equal(await comando(page, `/inteligencia/estrategias/${estrategiaId}/estado`, {expected_revision: '3', estado: 'en_curso'}), 403);
    assert.equal(await comando(page, '/inteligencia/metas', {expected_revision: '1', metas: {'calidad.fpy': '90'}, motivo: 'x'}), 403);
    await captura(page, '07-coordinador-estrategias');
    paso('coordinación · sin alta ni edición; meta económica restringida; comandos con 403 del servidor');
    assert.deepEqual(errores, []);
    await context.close();
  }

  // ── 4. Fase 2 · Dirección: Destajo, Inventarios, Logística y Equipos leídos por BI ──────────────
  // DEC-5 (David, 2026-10-05): la productividad por persona y el valor del inventario los ve «Pagos y costos» (en la semilla de desarrollo,
  // Recepción). Para comprobar que BI lee esas cifras, el administrador se lo da a Dirección y se lo quita al terminar.
  const DIRECCION = 'a0000000-0000-4000-8000-000000000008';
  await q("INSERT INTO user_roles(laboratory_id,user_id,role_id) SELECT $1,$2,id FROM roles WHERE laboratory_id=$1 AND label='Pagos y costos' ON CONFLICT DO NOTHING", [lab, DIRECCION]);
  {
    // Preparación por las rutas reales de Órdenes, Producción, Calidad y Logística: un envío cargado a una ruta.
    const appApi = await nuevaApp();
    const http = cliente(appApi);
    const S = {};
    for (const u of ['coordinador', 'tecnico', 'calidad', 'recepcion', 'logistica']) S[u] = await sesion(u);
    let paquete;
    try {
      const e = await envioListo({http, S, owner: ownerApi});
      await rutaYCarga({http, S, owner: ownerApi}, [e.shipmentId]);
      paquete = (await uno('SELECT code FROM logistics_packages WHERE laboratory_id=$1 AND id=$2', [lab, e.packageId])).code;
    } finally {
      await appApi.close();
    }
    const {context, page, errores} = await entrar('direccion');
    await abrirBI(page);
    await pestana(page, 'hoy');
    const enRuta = await uno("SELECT count(*)::text AS n FROM logistics_packages WHERE laboratory_id=$1 AND status='en_ruta'", [lab]);
    assert.equal(await valorKpi(page, 'hoy.bultos_transito'), enRuta.n);
    paso(`dirección · Hoy: bultos en tránsito ${enRuta.n} = consulta a la base (incluye ${paquete}, cargado por Logística)`);
    // Alerta de equipos: la hoja muestra las alertas de Equipos de origen falla o bloqueo; «Ir a Equipos» abre su vista «Por atender» (antes pestaña Alertas).
    const alertasEq = await page.evaluate(async () => (await (await fetch('/api/v1/equipos/alertas')).json()).items);
    const fallas = alertasEq.filter((a) => a.origin === 'falla' || a.origin === 'bloqueo');
    const dbEq = await uno(`SELECT (SELECT count(*) FROM equipment_work_orders w JOIN equipment e ON (e.laboratory_id,e.id)=(w.laboratory_id,w.equipment_id)
        WHERE w.laboratory_id=$1 AND w.kind='correctivo' AND w.origin IN ('falla','incidencia') AND w.status IN ('abierta','en_proceso') AND e.retired_at IS NULL)::int AS fallas,
      (SELECT count(*) FROM equipment_blocks WHERE laboratory_id=$1 AND released_at IS NULL AND starts_at<=now() AND (ends_at IS NULL OR ends_at>now()))::int AS bloqueos`, [lab]);
    assert.equal(fallas.length, dbEq.fallas + dbEq.bloqueos);
    await page.locator('[data-alerta-id="equipos_falla"]').click();
    const filasEq = page.locator('table[data-alerta="equipos_falla"] tbody tr');
    await filasEq.first().waitFor();
    assert.equal(await filasEq.count(), fallas.length);
    await page.waitForTimeout(500); // la hoja termina de deslizarse antes de la captura
    await captura(page, '08-direccion-alerta-equipos');
    await filasEq.first().click();
    await page.getByRole('button', {name: 'Ir a Equipos'}).click();
    await page.locator('nav[aria-label="Vistas de Equipos"] button[data-tab="atender"][aria-current="page"]').waitFor({timeout: 15000});
    paso(`dirección · alerta de equipos: ${fallas.length} registro(s) = ${dbEq.fallas} falla(s) abiertas + ${dbEq.bloqueos} bloqueo(s) vigentes en la base; «Ir a Equipos» abre su vista «Por atender»`);
    // Logística/Activos (periodo por defecto: mes en curso).
    await abrirBI(page);
    await pestana(page, 'areas');
    const desp = await uno(`SELECT count(*)::text AS n FROM logistics_dispatches WHERE laboratory_id=$1
      AND loaded_at>=(date_trunc('month',(now() AT TIME ZONE $2)) AT TIME ZONE $2)`, [lab, tz]);
    assert.equal(await valorKpi(page, 'logistica.despachos'), desp.n);
    const bloq = await uno(`SELECT count(*)::text AS n FROM equipment_blocks WHERE laboratory_id=$1 AND released_at IS NULL AND starts_at<=now() AND (ends_at IS NULL OR ends_at>now())`, [lab]);
    assert.equal(await valorKpi(page, 'equipos.bloqueos_vigentes'), bloq.n);
    const res = await page.evaluate(async () => (await fetch('/api/v1/equipos/resumen')).json());
    assert.equal(await valorKpi(page, 'equipos.fuera_de_operacion'), String(res.en_mantenimiento + res.con_falla + res.bloqueados));
    await captura(page, '09-direccion-logistica');
    paso(`dirección · Áreas › Logística y Equipos: despachos del mes ${desp.n} y bloqueos vigentes ${bloq.n} = base; fuera de operación = estado de Equipos`);
    // Productividad por empleado con 90 días elegidos en la interfaz.
    await pestana(page, 'productividad');
    await elegir(page, page.getByRole('combobox', {name: 'Periodo de análisis'}), 'Últimos 90 días');
    const filasP = page.locator('table[data-tabla="por-persona"] tbody tr');
    await filasP.first().waitFor({timeout: 15000});
    const VIG = `WITH v AS (SELECT p.id,v.responsible_staff_id,v.collaborators FROM piecework_participations p
        JOIN piecework_participation_versions v ON (v.laboratory_id,v.participation_id,v.revision)=(p.laboratory_id,p.id,p.revision)
        WHERE p.laboratory_id=$1 AND NOT v.voided AND p.work_at>=((((now() AT TIME ZONE $2)::date)-89)::timestamp AT TIME ZONE $2))`;
    const personasDb = await uno(`${VIG} SELECT count(DISTINCT s)::int AS n FROM (SELECT responsible_staff_id AS s FROM v
      UNION SELECT (c->>'staff_id')::uuid FROM v,jsonb_array_elements(v.collaborators) c) t`, [lab, tz]);
    await esperar(async () => (await filasP.count()) === personasDb.n, 'filas por persona = base');
    const sel = page.getByRole('combobox', {name: 'Empleado'});
    const codigo = await sel.locator('option').nth(1).getAttribute('value');
    await sel.selectOption(codigo);
    await esperar(async () => (await filasP.count()) === 1 && (await filasP.first().getAttribute('data-persona')) === codigo, 'filtro por persona');
    const partDb = await uno(`${VIG} SELECT count(*)::int AS n FROM v JOIN staff_members sm ON (sm.laboratory_id,sm.employee_code)=($1,$3)
      WHERE v.responsible_staff_id=sm.id OR EXISTS(SELECT 1 FROM jsonb_array_elements(v.collaborators) c WHERE (c->>'staff_id')::uuid=sm.id)`, [lab, tz, codigo]);
    assert.equal(await filasP.first().getAttribute('data-participaciones'), String(partDb.n));
    await captura(page, '10-direccion-por-empleado');
    paso(`dirección · Productividad por empleado (90 días): ${personasDb.n} personas = base; filtro «${codigo}» → ${partDb.n} participaciones = base`);
    // Inventario/Compras: OC abiertas = base; valor = valuación de Inventarios; filas de reorden = indicador.
    await pestana(page, 'areas');
    const ocDb = await uno("SELECT count(*)::text AS n FROM inventory_purchase_orders WHERE laboratory_id=$1 AND status IN ('borrador','enviada','parcial')", [lab]);
    assert.equal(await valorKpi(page, 'inventario.oc_abiertas'), ocDb.n);
    const apto = await page.evaluate(async () => (await (await fetch('/api/v1/inventario/valor')).json()).totals.apto);
    assert.equal(await valorKpi(page, 'inventario.valor'), apto);
    const criticos = await valorKpi(page, 'inventario.skus_criticos');
    const criticosApi = await page.evaluate(async () => {
      const r = await (await fetch('/api/v1/inteligencia/inventario?periodo=90d')).json();
      return r.kpis.find((x) => x.id === 'inventario.skus_criticos')?.valor;
    });
    assert.equal(Number(criticos), Number(criticosApi), 'los puntos de reorden en alerta de la tarjeta = los del servidor');
    await captura(page, '11-direccion-inventario');
    paso(`dirección · Áreas › Inventario: OC abiertas ${ocDb.n} = base; valor ${apto} = valuación de Inventarios; ${criticos} punto(s) de reorden en alerta = servidor`);
    assert.deepEqual(errores, []);
    await context.close();
  }
  await q("DELETE FROM user_roles WHERE laboratory_id=$1 AND user_id=$2 AND role_id=(SELECT id FROM roles WHERE laboratory_id=$1 AND label='Pagos y costos')", [lab, DIRECCION]);

  // ── 5. Fase 2 · Coordinación: sin costos de inventario ──────────────────────────────────────────────
  {
    const {context, page, errores} = await entrar('coordinador');
    await abrirBI(page);
    await pestana(page, 'areas');
    await page.locator('[data-kpi="inventario.valor"] [data-estado="restringido"]').waitFor({timeout: 15000});
        assert.equal(await lectura(page, '/inteligencia/hechos?kpi=inventario.valor'), 403);
    assert.equal(await lectura(page, '/inventario/valor'), 403, 'la valuación de Inventarios también le responde 403');
    await captura(page, '12-coordinador-inventario');
    paso('coordinación · Áreas › Inventario: valor «Restringido» y compras restringidas; hechos de costos 403 (Inventarios también responde 403)');
    assert.deepEqual(errores, []);
    await context.close();
  }

  // ── 6. Técnico: sin inteligencia.leer ────────────────────────────────────────────────────────────
  {
    const {context, page, errores} = await entrar('tecnico');
    await esperarModulo(page, 'Producción');
    assert.equal(await tieneModulo(page, 'Inteligencia de Negocios'), false, 'el módulo no aparece');
    assert.equal(await lectura(page, '/inteligencia/hoy'), 403);
    assert.equal(await lectura(page, '/inteligencia/resumen'), 403);
    paso('técnico · el módulo no aparece y el servidor responde 403');
    assert.deepEqual(errores, []);
    await context.close();
  }
  // Almacén: sin inteligencia.leer (y, desde DEC-5, sin costos de fábrica).
  {
    const {context, page, errores} = await entrar('almacen');
    await esperarModulo(page, 'Inventarios');
    assert.equal(await tieneModulo(page, 'Inteligencia de Negocios'), false, 'el módulo no aparece');
    assert.equal(await lectura(page, '/inteligencia/inventario'), 403);
    paso('almacén · sin inteligencia.leer: el módulo no aparece y el servidor responde 403');
    assert.deepEqual(errores, []);
    await context.close();
  }
  console.log(`\nRecorrido completo: ${pasos.length} pasos verificados.`);
} finally {
  await browser.close();
  await db.end();
  await ownerApi.end();
}
