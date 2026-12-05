// H-48 (AUD-19, David, 2026-10-06) y AUD-100 (David, 2026-10-08) sobre un laboratorio RECIÉN INSTALADO (npm run instalar: sin
// catálogo, clientes, ajustes ni datos de ejemplo), como lo verá el laboratorio real el primer día:
//  · toda pantalla que aparece vacía y pide datos que solo da el laboratorio lleva el recuadro «Datos que da el laboratorio»
//    (aviso-datos-*): cada sección de Configuración que lo declara, cada ámbito sin versión guardada (en lugar del aviso genérico
//    «aún no ha configurado»), el planificador, y los directorios vacíos de clínicas, doctores, artículos, proveedores y equipos;
//  · el planificador está apagado de fábrica y, encendido con frecuencia, corre sus tres tareas: las que piden un ajuste que el
//    laboratorio aún no da (Equipos y Logística) quedan «omitidas» con CONFIGURACION_PENDIENTE, sin avisos; la ejecución se registra.
// Solo con el arnés en modo instalación (Chromium; con NAVEGADOR=firefox, en Firefox):
//   node dev/erp/entorno-prueba.mjs --caso s48_instnav --web 3026 --api 3126 --instalar -- node --test tests/erp-instalacion-datos-laboratorio.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {chromium, firefox} from 'playwright';
import {abrirModulo, abrirVistaEquipos, abrirVistaInventarios} from './_modulos.mjs';
import {createServer} from 'vite';
import {createApp} from '../apps/api/src/app.js';
import {cargarConfig, ownerDb} from '../apps/api/src/config.js';
import {digest, secret} from '../apps/api/src/security.js';
import {AJUSTES_DE_FABRICA} from '../apps/api/src/ajustes-fabrica.js';

const config = cargarConfig();
if (config.environment !== 'desarrollo' || !/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(config.db.database)) {
  throw new Error('Exige APP_ENV=desarrollo y ERP_DB_NAME=innovatech_erp_local_test_<caso> (nunca la base de trabajo).');
}
if (!/^302[1-9]$/.test(process.env.ERP_WEB_PORT ?? '')) throw new Error('Exige ERP_WEB_PORT 3021–3029 (la web del arnés aislado).');
const BASE = `http://127.0.0.1:${process.env.ERP_WEB_PORT}`;
const OIDC_PORT = String(process.env.ERP_OIDC_PORT || 58091);
const MOTOR = process.env.NAVEGADOR === 'firefox' ? firefox : chromium;
const owner = new pg.Pool(ownerDb(config));
const q = async (sql, params = []) => (await owner.query(sql, params)).rows;
let browser, app, sesion, vite, CATEGORIAS;

before(async () => {
  const [{usuarios, catalogo, ajustes}] = await q(`SELECT (SELECT count(*) FROM users WHERE system_kind IS NULL)::int AS usuarios,(SELECT count(*) FROM catalog_items)::int AS catalogo,
    (SELECT coalesce(array_agg(DISTINCT scope ORDER BY scope),'{}') FROM settings_versions) AS ajustes`);
  // La instalación deja solo «accesos.politica» (invitaciones encendidas, 2026-10-23) y los tres ajustes de fábrica de CAP-04
  // (ajustes-fabrica.js, 2026-11-27); ningún otro ajuste.
  const esperados = ['accesos.politica', ...Object.keys(AJUSTES_DE_FABRICA)].sort();
  if (usuarios !== 1 || catalogo !== 0 || JSON.stringify(ajustes) !== JSON.stringify(esperados)) throw new Error('Esta suite exige un laboratorio recién instalado: arnés con --instalar.');
  const [{id: lab}] = await q('SELECT id FROM laboratory_context');
  const [{id: admin}] = await q('SELECT id FROM users WHERE system_kind IS NULL');
  app = await createApp(config, {planificador: {iniciar: false}});
  const token = secret(), csrf = secret();
  await owner.query("INSERT INTO sessions(token_hash,laboratory_id,user_id,csrf_token,expires_at) VALUES($1,$2,$3,$4,now()+interval '1 hour')", [digest(token), lab, admin, csrf]);
  sesion = {token, csrf};
  vite = await createServer({root: 'apps/web', server: {middlewareMode: true, hmr: false, ws: false}, appType: 'custom', logLevel: 'error'});
  ({CATEGORIAS} = await vite.ssrLoadModule('/src/components/configuracion/estructura.js'));
  browser = await MOTOR.launch();
});
after(async () => {await browser?.close(); await vite?.close(); await app?.close(); await owner.end();});

const headers = (extra = {}) => ({cookie: `innovatech_session=${sesion.token}`, origin: config.origin, 'x-csrf-token': sesion.csrf, ...extra});
const get = async url => {const r = await app.inject({url, headers: headers()}); return {status: r.statusCode, body: r.json()};};
const post = async (url, payload) => {
  const r = await app.inject({method: 'POST', url, payload, headers: headers({'idempotency-key': randomUUID()})});
  return {status: r.statusCode, body: r.json()};
};
async function entrar() {
  const context = await browser.newContext({viewport: {width: 1500, height: 950}, locale: 'es-MX'});
  const page = await context.newPage();
  const errores = [];
  page.on('pageerror', e => errores.push(e.message));
  await page.goto(`${BASE}/`);
  await page.getByRole('button', {name: 'Iniciar sesión'}).click();
  await page.waitForURL(u => new URL(u).port === OIDC_PORT);
  await page.fill('#username', 'admin-lab');
  await page.fill('#password', 'Sintetico-local-123!');
  await page.click('#kc-login');
  await page.waitForURL(u => u.toString().startsWith(BASE));
  await page.getByTestId('aviso-entorno').waitFor({timeout: 30000});
  return {context, page, errores};
}
const modulo = (page, nombre) => abrirModulo(page, nombre);
// Recuadro que debe llevar cada sección en una instalación nueva; null = la sección no está vacía (usuarios, avisos, bitácora…).
function recuadroEsperado(s) {
  // La instalación deja la política de acceso con las invitaciones encendidas (2026-10-23): ya trae valor, sin recuadro.
  if (s.id === 'politica-acceso') return null;
  // La instalación también carga los ajustes de fábrica (AJUSTES_DE_FABRICA): esos ámbitos ya no están vacíos.
  if (s.kind === 'ambito' && s.scope in AJUSTES_DE_FABRICA) return null;
  if (s.kind === 'ambito') return `aviso-datos-${s.id}`;
  if (s.kind === 'vista' && s.view === 'planificador') return 'aviso-datos-planificador';
  if ((s.kind === 'vista' || s.kind === 'catalogo') && s.datosLaboratorio) return `aviso-datos-${s.id}`;
  return null;
}

test('H-48: en una instalación nueva cada pantalla vacía que pide datos del laboratorio lleva su recuadro; ya no queda el aviso genérico', {timeout: 600000}, async () => {
  const {context, page, errores} = await entrar();
  try {
    await modulo(page, 'Configuración');
    const lateral = page.getByRole('complementary').filter({has: page.getByPlaceholder('Buscar configuración…')});
    const vistos = [];
    for (const c of CATEGORIAS.filter(x => x.id !== 'mi-cuenta')) {
      await lateral.getByRole('button', {name: c.label, exact: true}).click();
      for (const s of c.sections) {
        const id = recuadroEsperado(s);
        if (s.kind === 'ambito' && s.scope in AJUSTES_DE_FABRICA) {
          // Contraria: con valores de fábrica cargados el recuadro NO aparece y la pantalla no está vacía.
          const regionF = page.getByRole('region', {name: s.title, exact: true});
          await regionF.first().waitFor({timeout: 20000});
          assert.equal(await page.getByTestId(`aviso-datos-${s.id}`).count(), 0, `${c.label} › ${s.title}: trae valores de fábrica, no debe llevar el recuadro`);
          assert.ok((await regionF.first().innerText()).trim().length > s.title.length, `${s.title}: la pantalla no debe estar vacía`);
          if (s.scope === 'clientes.estados') {
            const valores = await regionF.first().locator('input,textarea').evaluateAll(els => els.map(e => e.value));
            for (const {descripcion} of Object.values(AJUSTES_DE_FABRICA['clientes.estados'])) assert.ok(valores.includes(descripcion), `${s.title}: falta la descripción de fábrica «${descripcion}»`);
          }
          continue;
        }
        if (!id) continue;
        const region = page.getByRole('region', {name: s.title, exact: true});
        await region.getByTestId(id).first().waitFor({timeout: 20000}).catch(() => {throw new Error(`${c.label} › ${s.title}: falta el recuadro ${id}`);});
        assert.match(await region.getByTestId(id).first().innerText(), /No vienen precargados/, `${s.title}: el texto del recuadro`);
        vistos.push(id);
      }
      assert.equal(await page.getByText('El laboratorio aún no ha configurado esta sección').count(), 0, `${c.label}: sin el aviso genérico`);
    }
    assert.ok(vistos.length >= 70, `secciones con recuadro: ${vistos.length}`);

    // Directorios vacíos de los módulos.
    await modulo(page, 'Dentistas');
    await page.getByRole('tab', {name: 'Clínicas', exact: true}).click();
    await page.getByTestId('aviso-datos-clinicas').waitFor({timeout: 20000});
    await page.getByRole('tab', {name: 'Doctores', exact: true}).click();
    await page.getByTestId('aviso-datos-doctores').waitFor({timeout: 20000});
    await modulo(page, 'Inventarios');
    await abrirVistaInventarios(page, 'catalogo');
    await page.getByTestId('aviso-datos-articulos').waitFor({timeout: 20000});
    assert.equal(await page.getByText('Ningún artículo coincide con los filtros').count(), 0, 'sin filtros no dice «coincide con los filtros»');
    await abrirVistaInventarios(page, 'proveedores');
    await page.getByTestId('aviso-datos-proveedores').waitFor({timeout: 20000});
    await modulo(page, 'Equipos');
    await abrirVistaEquipos(page, 'equipos'); // el aviso vive en la vista «Equipos» (antes Catálogo, que era la inicial)
    await page.getByTestId('aviso-datos-equipos').waitFor({timeout: 20000});
    assert.deepEqual(errores, []);
  } finally {
    await context.close();
  }
});

test('AUD-100: apagado de fábrica; encendido corre sus tareas y las que piden ajustes del laboratorio quedan omitidas, registradas y visibles', {timeout: 300000}, async () => {
  let d = await get('/api/v1/configuracion/planificador');
  assert.equal(d.status, 200, JSON.stringify(d.body));
  assert.deepEqual([d.body.revision, d.body.estado, d.body.frecuencia_minutos, d.body.ejecuciones.length], ['0', 'apagado', null, 0]);
  assert.deepEqual(await app.planificador.tick(), {estado: 'apagado'});
  // AUD-122 (2026-10-08): cada tarea con su interruptor, apagado de fábrica; se encienden las tres de «Evaluar y avisar».
  const TRES = {'equipos.alertas': true, 'finanzas.vencidos': true, 'logistica.alertas': true};
  let r = await post('/api/v1/configuracion/planificador', {expected_revision: '0', encendido: true, frecuencia_minutos: 30, tareas: TRES,
    reason: 'Prueba de instalación · SINTÉTICO'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const run = await app.planificador.tick({ahora: '2026-10-08T12:10:00Z'});
  assert.equal(run.estado, 'ejecutada', JSON.stringify(run));
  assert.equal(run.status, 'con_omisiones');
  assert.deepEqual(run.tareas.map(t => [t.tarea, t.estado, t.codigo ?? null]),
    [['equipos.alertas', 'omitida', 'CONFIGURACION_PENDIENTE'], ['finanzas.vencidos', 'ok', null], ['logistica.alertas', 'omitida', 'CONFIGURACION_PENDIENTE']]);
  assert.deepEqual(run.tareas[1].resultado, {evaluados: '0', notificados: '0'}, 'sin clientes no hay saldos vencidos');
  assert.equal((await q('SELECT count(*)::int AS n FROM notifications'))[0].n, 0, 'nada que avisar');
  assert.equal((await q("SELECT count(*)::int AS n FROM audit_entries WHERE action IN ('alertas_evaluadas')"))[0].n, 0, 'lo omitido no deja auditoría');
  assert.deepEqual((await q("SELECT data->>'origen' AS o FROM audit_entries WHERE action='vencidos_evaluados'")).map(x => x.o), ['planificador']);

  const {context, page, errores} = await entrar();
  try {
    await modulo(page, 'Configuración');
    await page.getByRole('complementary').filter({has: page.getByPlaceholder('Buscar configuración…')}).getByRole('button', {name: 'Notificaciones', exact: true}).click();
    const sec = page.getByRole('region', {name: 'Planificador de avisos'});
    await sec.locator('[data-testid="planificador-estado"][data-estado="encendido"]').waitFor({timeout: 20000});
    const fila = sec.getByTestId('planificador-ejecucion').first();
    await fila.waitFor();
    assert.equal(await fila.getAttribute('data-estado'), 'con_omisiones');
    assert.match(await sec.locator('tbody').innerText(), /Alertas de Equipos: omitida \(falta su configuración en este módulo\)/);
    assert.deepEqual(errores, []);
  } finally {
    await context.close();
  }
  d = await get('/api/v1/configuracion/planificador');
  r = await post('/api/v1/configuracion/planificador', {expected_revision: d.body.revision, encendido: false, frecuencia_minutos: 30, tareas: TRES,
    reason: 'Fin de la prueba · SINTÉTICO'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(await app.planificador.tick({ahora: '2026-10-08T13:10:00Z'}), {estado: 'apagado'});
});
