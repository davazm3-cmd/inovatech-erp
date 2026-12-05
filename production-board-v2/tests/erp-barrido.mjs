// Barrido de la interfaz completa (perfil erp), SOLO LECTURA: inicia sesión con un usuario sintético, abre cada módulo
// del tablero y cada una de sus pestañas, y registra errores de página o de consola y respuestas de la API con error.
// No pulsa acciones (solo navegación), así que puede ejecutarse también sobre la base de trabajo. Uso:
//   node --env-file-if-exists=.env tests/erp-barrido.mjs [usuario=admin-lab] [carpeta-de-capturas]
import {mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {chromium} from 'playwright';
import {abrirModulo, modulosVisibles} from './_modulos.mjs';

const env = process.env;
const BASE = `http://127.0.0.1:${env.ERP_WEB_PORT || 3020}`;
const OIDC_PORT = String(env.ERP_OIDC_PORT || 58091);
const usuario = process.argv[2] || 'admin-lab';
const capturas = process.argv[3] || join(tmpdir(), 'erp-barrido');
mkdirSync(capturas, {recursive: true});

// Navegación propia de cada módulo: pestañas con rol tab (Logística, Finanzas, Equipos, Dentistas, Inteligencia), las de
// Producción (data-tab), las de la barra de Inventarios (data-testid inv-tab-*) y las categorías de Configuración.
const PESTANAS = '[role="tab"], [data-tab], [data-testid="barra-pestanas-inventarios"] [data-testid^="inv-tab-"], nav[aria-label="Categorías de configuración"] button, nav[aria-label="Vistas de Logística"] [data-testid^="tab-"]';

const browser = await chromium.launch();
const context = await browser.newContext({viewport: {width: 1500, height: 950}, locale: 'es-MX'});
await context.route('**/*', r => (['127.0.0.1', 'localhost'].includes(new URL(r.request().url()).hostname) ? r.continue() : r.abort('blockedbyclient')));
const page = await context.newPage();
const problemas = [];
let lugar = 'inicio de sesión';
page.on('pageerror', e => problemas.push(`${lugar} · error de página: ${e.message}`));
page.on('console', m => {
  if (m.type() !== 'error') return;
  const t = m.text();
  // El 401 de /session antes de iniciar sesión y los 403 que el propio barrido reporta como respuesta no son fallos de la página.
  if (/status of 40[13]/.test(t)) return;
  problemas.push(`${lugar} · consola: ${t.slice(0, 200)}`);
});
page.on('response', r => {
  const u = new URL(r.url());
  if (!u.pathname.startsWith('/api/v1/') || r.status() < 400) return;
  if (r.status() === 401 && u.pathname === '/api/v1/session' && lugar === 'inicio de sesión') return;
  problemas.push(`${lugar} · ${r.status()} ${r.request().method()} ${u.pathname}`);
});

try {
  await page.goto(`${BASE}/`);
  await page.getByRole('button', {name: 'Iniciar sesión'}).click();
  await page.waitForURL(u => new URL(u).port === OIDC_PORT);
  await page.fill('#username', usuario);
  await page.fill('#password', 'Sintetico-local-123!');
  await page.click('#kc-login');
  await page.waitForURL(u => u.toString().startsWith(BASE));
  await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
  const nav = page.locator('nav[aria-label="Módulos principales"]');
  await nav.getByRole('button').first().waitFor({timeout: 20000}).catch(() => {});
  const modulos = await modulosVisibles(page).catch(() => []);
  if (!modulos.length) {
    await page.screenshot({path: join(capturas, 'sin-modulos.png')});
    problemas.push('ningún módulo visible tras iniciar sesión');
  }
  let pestanas = 0;
  const resumen = [];
  for (const modulo of modulos) {
    lugar = modulo;
    await abrirModulo(page, modulo);
    await page.waitForTimeout(1500);
    const tabs = page.locator(PESTANAS);
    const nombres = (await tabs.allInnerTexts()).map(t => t.replace(/\s+\d+$/, '').trim());
    resumen.push(`${modulo}: ${nombres.length}`);
    if (!nombres.length) {
      await page.screenshot({path: join(capturas, `${modulo}.png`)});
      continue;
    }
    for (let i = 0; i < nombres.length; i++) {
      lugar = `${modulo} › ${nombres[i]}`;
      const tab = page.locator(PESTANAS).nth(i);
      if (!(await tab.isVisible())) {
        // Producción, Equipos, Logística, Dentistas (SPEC-DENTISTAS RD-01), Inventarios (SPEC-INVENTARIOS RI-01) y Finanzas (SPEC-FINANZAS RF-01) llevan vistas en su menú «Más» (SPEC-PRODUCCION RP-01, SPEC-EQUIPOS RE-01,
        // SPEC-LOGISTICA RL-01): se abre el
        // menú del módulo antes de elegirlas.
        const enMas = await tab.evaluate(el => el.getAttribute('role') === 'menuitem').catch(() => false);
        const mas = page.getByTestId('produccion-mas').or(page.getByTestId('equipos-mas')).or(page.getByTestId('logistica-mas')).or(page.getByTestId('inventarios-mas')).or(page.getByTestId('finanzas-mas')).or(page.getByTestId('inteligencia-mas')).or(page.getByTestId('dentistas-mas'));
        if (enMas && (await mas.count())) await mas.first().click({timeout: 5000}).catch(() => {});
        else await tab.scrollIntoViewIfNeeded().catch(() => {});
      }
      await tab.click({timeout: 5000}).catch(e => problemas.push(`${lugar} · no se pudo abrir la pestaña: ${e.message.split('\n')[0]}`));
      await page.waitForTimeout(900);
      pestanas++;
    }
    await page.screenshot({path: join(capturas, `${modulo}.png`)});
  }
  console.log(`${usuario}: ${modulos.length} módulos y ${pestanas} pestañas recorridas (${resumen.join(' · ')}).`);
} finally {
  await browser.close();
}
if (problemas.length) {
  console.log(`PROBLEMAS (${problemas.length}):\n${[...new Set(problemas)].join('\n')}`);
  process.exit(1);
}
console.log('BARRIDO OK: sin errores de página, de consola ni respuestas de error de la API.');
