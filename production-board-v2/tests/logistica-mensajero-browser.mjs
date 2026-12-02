// Recorrido de navegador de LOG-03: el rol «Mensajero» con cuenta propia (Playwright + login OIDC real + consultas a PostgreSQL).
// Base de prueba RECIÉN creada (semilla 065: ruta de ejemplo publicada hoy con un envío sellado y ubicado) y API + web en marcha:
//   node dev/erp/entorno-prueba.mjs --caso l03 --web 3023 --api 3123 -- node tests/logistica-mensajero-browser.mjs [carpeta-capturas]
// Pasos: Logística carga el envío en la ruta (la ruta de la semilla es de MEN-01, que aquí queda ligado a la cuenta «mensajero») →
// el mensajero entra y ve solo «Mi ruta» (ningún otro módulo ni pestaña), confirma la entrega con evidencia y registra el efectivo
// (queda en custodia hasta que Caja lo recibe) y el servidor le responde 403 en todo lo demás. Antes registra «No entregado»: devuelve
// el envío con evidencia opcional; el envío se reasigna a la ruta y se vuelve a cargar para el recorrido de la entrega.
import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import pg from 'pg';
import {chromium} from 'playwright';
import {abrirModulo, modulosVisibles} from './_modulos.mjs';
import {cargarConfig, ownerDb} from '../apps/api/src/config.js';

const config = cargarConfig();
if (!/_test_/.test(config.db.database)) throw new Error('Solo contra una base de prueba innovatech_erp_local_test_<caso>.');
const origin = config.origin;
const shots = process.argv[2] ?? null;
if (shots) mkdirSync(shots, {recursive: true});
const db = new pg.Pool(ownerDb(config));
const q1 = async (sql, args = []) => (await db.query(sql, args)).rows[0];
const log = (...x) => console.log('·', ...x);
const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000' + '1f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');
const firma = join(shots ?? mkdtempSync(join(tmpdir(), 'logistica-mensajero-')), 'firma-recibe.png');
writeFileSync(firma, PNG);
const errores = [];
async function login(browser, username) {
  const context = await browser.newContext({viewport: {width: 1440, height: 900}});
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.on('pageerror', (e) => errores.push(`[${username}] pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errores.push(`[${username}] console: ${m.text()}`); });
  await page.goto(`${origin}/`);
  await page.getByRole('button', {name: 'Iniciar sesión'}).click();
  await page.locator('#username').fill(username);
  await page.locator('#password').fill('Sintetico-local-123!');
  await page.locator('#kc-login').click();
  await page.waitForURL(`${origin}/`);
  await page.getByRole('navigation', {name: 'Módulos principales'}).waitFor();
  return {context, page};
}
const tab = (page, id) => page.getByTestId(`tab-${id}`).click();
const toast = (page, text) => page.locator('[data-sonner-toast]').filter({hasText: text}).first().waitFor();
const foto = async (page, name) => { if (shots) await page.screenshot({path: join(shots, `${name}.png`), fullPage: false}); };
const apiGet = (page, path) => page.request.get(`${origin}/api/v1${path}`);

const browser = await chromium.launch();
try {
  const env = await q1(`SELECT s.id,s.code,r.id AS route_id FROM logistics_shipments s JOIN logistics_routes r ON (r.laboratory_id,r.id)=(s.laboratory_id,s.route_id) WHERE r.status='publicada' ORDER BY s.created_at LIMIT 1`);
  assert.ok(env, 'la semilla trae un envío en una ruta publicada');
  // La ruta publicada de la semilla es de MEN-01 (ligado a Logística): la cuenta «mensajero» pasa a ser la de MEN-01.
  const cuenta = (await q1("SELECT user_id FROM staff_members WHERE employee_code='MEN-02'")).user_id;
  assert.ok(cuenta, 'MEN-02 está ligado a la cuenta «mensajero» (semilla)');
  await db.query("UPDATE staff_members SET user_id=NULL,revision=revision+1 WHERE employee_code IN ('MEN-01','MEN-02')");
  await db.query("UPDATE staff_members SET user_id=$1,revision=revision+1 WHERE employee_code='MEN-01'", [cuenta]);
  const men02 = await q1("SELECT id,user_id,display_name FROM staff_members WHERE employee_code='MEN-01'");

  // ── 1. Logística carga el bulto en la ruta del mensajero (cargar sigue siendo de Logística) ──────────────────────
  const L = await login(browser, 'logistica');
  await abrirModulo(L.page, 'Logística');
  await tab(L.page, 'mensajero');
  await L.page.getByTestId('mensajero-selector').click();
  await L.page.getByRole('option', {name: men02.display_name}).first().click();
  await L.page.getByTestId(`escanear-${env.code}`).click();
  await toast(L.page, 'bulto(s) cargados');
  assert.equal((await q1('SELECT status FROM logistics_shipments WHERE id=$1', [env.id])).status, 'en_ruta');
  log('Logística cargó', env.code, 'en la ruta de MEN-01');
  await L.context.close();

  // ── 2. El mensajero: solo su ruta ────────────────────────────────────────────────────────────────────────────
  const M = await login(browser, 'mensajero');
  const p = M.page;
  assert.deepEqual(await modulosVisibles(p), ['Logística'], 'el mensajero solo ve Logística');
  await abrirModulo(p, 'Logística');
  await p.getByTestId('logistica-mensajero').waitFor();
  assert.equal(await p.locator('[data-testid^="tab-"]').count(), 0, 'sin pestañas de Logística');
  await p.getByTestId('mensajero-nombre').waitFor();
  const parada = p.getByTestId(`parada-${env.code}`);
  await parada.waitFor();
  assert.equal(await parada.getByTestId(`escanear-${env.code}`).count(), 0, 'cargar no es del mensajero');
  assert.equal(await p.getByTestId('mensajero-selector').count(), 0, 'sin selector de otros mensajeros');
  await foto(p, '01-mi-ruta');
  log('Mensajero: solo «Mi ruta» con', env.code);

  // ── 2b. «No entregado»: devolución desde la cuenta del mensajero, con la evidencia obligatoria (DV-1201-08) ──────────────────────
  await parada.getByTestId(`devolver-${env.code}`).click();
  await p.getByTestId('devolucion-evidencia').setInputFiles(firma);
  await toast(p, `Evidencia adjunta a ${env.code}`);
  await p.getByRole('dialog').locator('textarea').fill('Clínica cerrada (prueba UI)');
  await foto(p, '01b-no-entregado');
  await p.getByRole('button', {name: 'Registrar devolución'}).click();
  await toast(p, 'Devolución registrada');
  const dev = await q1(`SELECT d.status,d.return_reason,(SELECT count(*) FROM logistics_return_reviews WHERE shipment_id=$1)::int AS revisiones,
    (SELECT count(*) FROM attachments WHERE entity='envio' AND entity_id=$1 AND category='evidencia_entrega' AND withdrawn_at IS NULL)::int AS evidencias,
    (SELECT status FROM logistics_shipments WHERE id=$1) AS envio FROM logistics_dispatches d WHERE d.shipment_id=$1 ORDER BY d.loaded_at DESC LIMIT 1`, [env.id]);
  assert.deepEqual([dev.status, dev.return_reason, dev.revisiones, dev.evidencias, dev.envio], ['devuelto', 'Clínica cerrada (prueba UI)', 1, 1, 'resguardo']);
  assert.match((await q1("SELECT detail FROM logistics_custody_events WHERE type='devuelto' AND package_id=(SELECT id FROM logistics_packages WHERE shipment_id=$1) ORDER BY seq DESC LIMIT 1", [env.id])).detail, /1 evidencia\(s\) adjunta\(s\)/);
  log('BD: devuelto con motivo, 1 evidencia adjunta y 1 revisión de Calidad pendiente');
  // Para seguir con la entrega: el envío vuelve a la misma ruta (la semilla no trae un segundo envío) y Logística lo carga otra vez.
  // La revisión de Calidad no es objeto de este recorrido (la cubren sus propias pruebas): se da por hecha con «liberar» para que el envío pueda volver a salir.
  await db.query("UPDATE logistics_return_reviews SET status='revisado',outcome='liberar',resolution='Revisado (prueba UI)',reviewed_by=$2,reviewed_at=clock_timestamp(),revision=revision+1 WHERE shipment_id=$1", [env.id, cuenta]);
  // El bulto devuelto vuelve «pendiente de ubicar»: se reubica en la celda donde estaba, como haría Almacén.
  await db.query("UPDATE logistics_packages SET cell_id=(SELECT id FROM logistics_cells WHERE code='A-02'),located_at=clock_timestamp(),revision=revision+1 WHERE shipment_id=$1", [env.id]);
  await db.query('UPDATE logistics_shipments SET route_id=$2,stop_sequence=1,revision=revision+1 WHERE id=$1', [env.id, env.route_id]);
  const L2 = await login(browser, 'logistica');
  await abrirModulo(L2.page, 'Logística');
  await tab(L2.page, 'mensajero');
  await L2.page.getByTestId('mensajero-selector').click();
  await L2.page.getByRole('option', {name: men02.display_name}).first().click();
  await L2.page.getByTestId(`escanear-${env.code}`).click();
  await toast(L2.page, 'bulto(s) cargados');
  await L2.context.close();
  await p.reload();
  await p.getByTestId('logistica-mensajero').waitFor();
  const parada2 = p.getByTestId(`parada-${env.code}`);
  await parada2.waitFor();

  // ── 3. Entrega con evidencia y efectivo ──────────────────────────────────────────────────────────────────────
  await parada2.getByTestId(`entregar-${env.code}`).click();
  await p.getByTestId('entrega-recibe').fill('Recepción de la clínica (prueba UI)');
  await p.getByTestId('entrega-evidencia').setInputFiles(firma);
  await toast(p, `Evidencia adjunta a ${env.code}`);
  await p.getByTestId('entrega-monto').fill('200.00');
  await foto(p, '02-entrega');
  await p.getByTestId('entrega-confirmar').click();
  await toast(p, 'Entrega confirmada');
  const cash = await q1('SELECT status,amount::text,recorded_by FROM logistics_cash_custody WHERE shipment_id=$1', [env.id]);
  assert.deepEqual([cash.status, cash.amount, cash.recorded_by], ['en_custodia', '200.00', men02.user_id]);
  log('BD: entrega confirmada · efectivo en custodia 200.00 (pendiente hasta que Caja lo recibe)');

  // ── 4. El servidor le cierra todo lo demás ───────────────────────────────────────────────────────────────────
  for (const ruta of ['/logistica/centro', '/logistica/caja', '/logistica/envios', '/finanzas/contadores', '/calidad/checklists', '/configuracion/auditoria']) {
    assert.equal((await apiGet(p, ruta)).status(), 403, ruta);
  }
  log('Mensajero: GET en Centro, Caja, Envíos, Finanzas, Calidad y Configuración → 403');
  await M.context.close();
  if (errores.length) { console.log(errores.join('\n')); throw new Error(`${errores.length} error(es) de página o consola`); }
  console.log('RECORRIDO OK');
} finally {
  await browser.close();
  await db.end();
}
