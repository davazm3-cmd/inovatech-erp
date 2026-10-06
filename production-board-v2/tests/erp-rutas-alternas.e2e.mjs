// Bloque D, opción (c) (decisión de David del 2026-10-05; SPEC-02 §9.4 «Ajuste autorizado»): recorrido de interfaz con inicio
// de sesión real en Keycloak.
//  · Coordinación declara una ruta alterna de un producto en Producción → Rutas de producción → Ruteo del catálogo. El
//    recuadro avisa que las alternas las declara el laboratorio, y el alta avisa los pasos de la receta que esa ruta no tiene.
//  · Al revisar OT-0001 e incorporar al aprobar, elige la alterna para el trabajo y anota el motivo. La UP entra por esa ruta
//    y queda el ajuste.
//  · OT-0005, aprobada sin incorporar, se incorpora desde «Incorporar a producción»: como su producto tiene una alterna, se
//    abre el diálogo de rutas.
//  · Coordinación retira la alterna con motivo.
// Cada paso se comprueba en la base.
// MODIFICA datos: solo contra una base de PRUEBA, con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso alternas --web 3027 --api 3127 -- node --test --test-concurrency=1 tests/erp-rutas-alternas.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {chromium} from 'playwright';

const env = process.env;
const DB = env.ERP_DB_NAME || '';
if (!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(DB)) {
  throw new Error('Esta suite modifica datos: exige ERP_DB_NAME=innovatech_erp_local_test_<caso> (nunca la base de trabajo).');
}
if (!/^302[1-9]$/.test(env.ERP_WEB_PORT ?? '')) {
  throw new Error('Esta suite escribe datos: exige ERP_WEB_PORT 3021–3029 (la web del arnés aislado). 3020 es la aplicación de trabajo: su interfaz escribiría en la base de trabajo.');
}
const BASE = `http://127.0.0.1:${env.ERP_WEB_PORT}`;
const OIDC_PORT = String(env.ERP_OIDC_PORT || 58091);
const db = new pg.Pool({host: '127.0.0.1', port: Number(env.ERP_DB_PORT || 55441), database: DB, user: 'innovatech_owner', password: 'innovatech_local_owner', max: 2});
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
let browser;
before(async () => {browser = await chromium.launch();});
after(async () => {await browser?.close(); await db.end();});

async function login(usuario) {
  const context = await browser.newContext({viewport: {width: 1500, height: 950}, locale: 'es-MX'});
  const page = await context.newPage();
  const errores = [];
  page.on('pageerror', e => errores.push(String(e)));
  await page.goto(`${BASE}/`);
  await page.getByRole('button', {name: 'Iniciar sesión'}).click();
  await page.waitForURL(u => new URL(u).port === OIDC_PORT);
  await page.fill('#username', usuario);
  await page.fill('#password', 'Sintetico-local-123!');
  await page.click('#kc-login');
  await page.waitForURL(u => u.toString().startsWith(BASE));
  await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
  return {context, page, errores};
}
const api = (page, method, path, body) => page.evaluate(async ({method, path, body}) => {
  const s = await (await fetch('/api/v1/session')).json();
  const r = await fetch(`/api/v1${path}`, {method, headers: {'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf_token, 'Idempotency-Key': crypto.randomUUID()},
    body: body ? JSON.stringify(body) : undefined});
  return {status: r.status, body: await r.json().catch(() => null)};
}, {method, path, body});
async function aRuteo(page) {
  await page.getByRole('button', {name: /^\s*Producción\s*$/}).first().click();
  await page.getByRole('button', {name: /Rutas de producción/}).first().click();
  await page.getByRole('tab', {name: 'Ruteo del catálogo', exact: true}).click();
  await page.getByTestId('aviso-datos-rutas-alternas').waitFor();
}
async function abrirOrden(page, folio) {
  await page.getByRole('button', {name: 'Órdenes de trabajo'}).first().click();
  await page.getByPlaceholder('Buscar orden, paciente o dentista…').fill(folio);
  await page.locator('table tbody tr').filter({hasText: folio}).first().click();
  await page.getByRole('dialog').filter({hasText: folio}).getByText('Progreso productivo').first().waitFor({timeout: 20000});
}
const toast = (page, texto) => page.locator('[data-sonner-toast]').getByText(texto).first().waitFor({timeout: 15000});
const unidad = folio => q(`SELECT pr.code,pu.line_id,(SELECT pl.code FROM production_lines pl WHERE pl.id=pu.line_id) AS linea FROM production_units pu
  JOIN production_routes pr ON pr.id=pu.route_id JOIN order_admin oa ON oa.order_id=pu.order_id WHERE oa.folio=$1`, [folio]);
const ajuste = folio => q(`SELECT c.code AS catalogo,e.code AS efectiva,a.reason FROM work_route_adjustments a JOIN order_admin oa ON oa.order_id=a.order_id
  JOIN production_routes c ON c.id=a.catalog_route_id JOIN production_routes e ON e.id=a.effective_route_id WHERE oa.folio=$1`, [folio]);
const CORONA = 'Corona de zirconio · EJEMPLO';
const PUENTE = 'Puente metal-cerámica · EJEMPLO';

test('Bloque D en pantalla: el laboratorio declara una ruta alterna y quien revisa la usa por trabajo, con motivo', async () => {
  const estado = async folio => (await q(`SELECT oa.review_status,oa.incorporation_status,(SELECT count(*)::int FROM production_units pu WHERE pu.order_id=oa.order_id) AS up
    FROM order_admin oa WHERE oa.folio=$1`, [folio]))[0];
  assert.deepEqual(Object.values(await estado('OT-0001')), ['en_revision', 'pendiente', 0], 'la semilla tiene OT-0001 en revisión');
  assert.deepEqual([(await estado('OT-0005')).review_status, (await estado('OT-0005')).up], ['revisada_conforme', 0], 'OT-0005 aprobada sin incorporar');

  // 1. Coordinación declara R-IMP-002 como alterna de la corona de zirconio (otra línea: el aviso de pasos de receta faltantes).
  const s = await login('coordinador');
  await aRuteo(s.page);
  assert.match(await s.page.getByTestId('aviso-datos-rutas-alternas').innerText(), /Las rutas alternas de cada producto .* las declara el laboratorio/);
  const fila = s.page.locator(`tr[data-variante="${CORONA}"]`);
  await fila.getByTestId('agregar-alterna').click();
  const alta = s.page.getByTestId('alterna-dialogo');
  await alta.getByRole('combobox', {name: 'Ruta alterna'}).click();
  await s.page.getByRole('option', {name: /^R-IMP-002 · .*línea Implant/}).click();
  await alta.getByLabel('Motivo').fill('Corona atornillada sobre implante cuando el caso lo pide (recorrido)');
  await alta.getByTestId('alterna-guardar').click();
  await toast(s.page, `Ruta alterna R-IMP-002 declarada para ${CORONA}`);
  await s.page.locator('[data-sonner-toast]').getByText(/La receta usa pasos que esta ruta no tiene \(caracterizacion\)/).first().waitFor({timeout: 15000});
  await fila.getByTestId('ruta-alterna').filter({hasText: 'R-IMP-002'}).waitFor();
  const [declarada] = await q(`SELECT a.id,a.reason FROM catalog_item_route_alternates a JOIN production_routes r ON r.id=a.route_id
    JOIN catalog_items ci ON ci.id=a.catalog_item_id JOIN catalog_item_versions cv ON (cv.item_id,cv.version)=(ci.id,ci.current_version)
    WHERE cv.display_name=$1 AND r.code='R-IMP-002' AND a.retired_at IS NULL`, [CORONA]);
  assert.equal(declarada?.reason, 'Corona atornillada sobre implante cuando el caso lo pide (recorrido)');

  // El puente metal-cerámica recibe una alterna por API (preparación del paso 3).
  const [puente] = await q(`SELECT ci.id FROM catalog_items ci JOIN catalog_item_versions cv ON (cv.item_id,cv.version)=(ci.id,ci.current_version) WHERE cv.display_name=$1`, [PUENTE]);
  const [fija1] = await q("SELECT id FROM production_routes WHERE code='R-FIJA-001'");
  const prep = await api(s.page, 'POST', `/produccion/ruteo/${puente.id}/alternas`, {route_id: fija1.id, reason: 'Puente de zirconio fresado (recorrido)'});
  assert.equal(prep.status, 201, JSON.stringify(prep.body));

  // 2. Revisión de OT-0001: aprueba e incorpora, con el trabajo por la alterna y su motivo.
  await abrirOrden(s.page, 'OT-0001');
  await s.page.getByRole('button', {name: 'Revisar'}).click();
  const revision = s.page.getByRole('dialog').filter({hasText: 'Revisión de OT-0001'});
  const rutas = revision.getByTestId('rutas-trabajos');
  await rutas.waitFor();
  await rutas.getByRole('combobox', {name: 'Ruta del trabajo 1'}).click();
  await s.page.getByRole('option', {name: /^R-IMP-002 · .*alterna/}).click();
  const aprobar = revision.getByRole('button', {name: 'Aprobar orden'});
  assert.equal(await aprobar.isDisabled(), true, 'sin motivo no se aprueba con la ruta ajustada');
  await rutas.getByLabel('Motivo del ajuste del trabajo 1').fill('El dentista pidió corona atornillada (recorrido)');
  await aprobar.click();
  await toast(s.page, 'OT-0001 aprobada');
  assert.deepEqual(await unidad('OT-0001'), [{code: 'R-IMP-002', line_id: (await unidad('OT-0001'))[0].line_id, linea: 'implanto'}]);
  assert.deepEqual(await ajuste('OT-0001'), [{catalogo: 'R-FIJA-001', efectiva: 'R-IMP-002', reason: 'El dentista pidió corona atornillada (recorrido)'}]);
  assert.equal((await q("SELECT count(*)::int AS n FROM order_events e JOIN order_admin oa ON oa.order_id=e.order_id WHERE oa.folio='OT-0001' AND e.type='ruta_ajustada'"))[0].n, 1);
  for (let i = 0; i < 3 && await s.page.locator('[role="dialog"]').count(); i++) {
    await s.page.keyboard.press('Escape');
    await s.page.waitForTimeout(300);
  }

  // 3. OT-0005: «Incorporar a producción» abre el diálogo porque su producto tiene una alterna; entra por R-FIJA-001.
  await abrirOrden(s.page, 'OT-0005');
  await s.page.getByTestId('incorporar-orden').first().click();
  const inc = s.page.getByTestId('incorporar-dialogo');
  const rutasInc = inc.getByTestId('rutas-trabajos');
  await rutasInc.waitFor();
  await rutasInc.getByRole('combobox', {name: 'Ruta del trabajo 1'}).click();
  await s.page.getByRole('option', {name: /^R-FIJA-001 · .*alterna/}).click();
  await rutasInc.getByLabel('Motivo del ajuste del trabajo 1').fill('Se fabrica en zirconio por indicación del dentista (recorrido)');
  await inc.getByTestId('incorporar-confirmar').click();
  await toast(s.page, 'OT-0005 incorporada');
  assert.deepEqual((await unidad('OT-0005')).map(u => [u.code, u.linea]), [['R-FIJA-001', 'fija']]);
  assert.deepEqual((await ajuste('OT-0005')).map(a => [a.catalogo, a.efectiva]), [['R-FIJA-002', 'R-FIJA-001']]);
  for (let i = 0; i < 3 && await s.page.locator('[role="dialog"]').count(); i++) {
    await s.page.keyboard.press('Escape');
    await s.page.waitForTimeout(300);
  }

  // 4. Coordinación retira la alterna de la corona con motivo.
  await aRuteo(s.page);
  await s.page.locator(`tr[data-variante="${CORONA}"]`).getByRole('button', {name: `Retirar la ruta alterna R-IMP-002 de ${CORONA}`}).click();
  const retiro = s.page.getByTestId('retirar-alterna-dialogo');
  await retiro.getByLabel('Motivo del retiro').fill('El laboratorio ya no la usa (recorrido)');
  await retiro.getByTestId('alterna-retirar-confirmar').click();
  await toast(s.page, `Ruta alterna R-IMP-002 retirada de ${CORONA}`);
  const [retirada] = await q('SELECT retired_at IS NOT NULL AS r,retire_reason FROM catalog_item_route_alternates WHERE id=$1', [declarada.id]);
  assert.deepEqual([retirada.r, retirada.retire_reason], [true, 'El laboratorio ya no la usa (recorrido)']);
  // La tabla se vuelve a leer después del aviso: se espera a que la insignia desaparezca antes de contar.
  await s.page.locator(`tr[data-variante="${CORONA}"]`).getByTestId('ruta-alterna').first().waitFor({state: 'detached', timeout: 15000});
  assert.equal(await s.page.locator(`tr[data-variante="${CORONA}"]`).getByTestId('ruta-alterna').count(), 0);
  assert.deepEqual(s.errores, []);
  await s.context.close();
});
