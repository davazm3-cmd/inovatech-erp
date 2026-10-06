// Utilidades de los recorridos de navegador del módulo Configuración (Playwright + Keycloak real + PostgreSQL). Solo
// tráfico local (127.0.0.1). ESCRIBEN datos sintéticos: exigen una base de PRUEBA.
// Entorno: ERP_WEB_PORT (3020), ERP_COMPOSE_PROJECT (labden-erp-local), ERP_DB_NAME (innovatech_erp_local_test_<caso>),
// CAPTURAS (carpeta de capturas; por omisión, una carpeta temporal del sistema).
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(new URL('../../package.json', import.meta.url));
export const { chromium } = require('playwright');
const env = process.env;
if (!/^302[1-9]$/.test(env.ERP_WEB_PORT ?? '')) {
  throw new Error('Esta suite escribe datos: exige ERP_WEB_PORT 3021–3029 (la web del arnés aislado). 3020 es la aplicación de trabajo: su interfaz escribiría en la base de trabajo.');
}
export const ORIGIN = `http://127.0.0.1:${env.ERP_WEB_PORT}`;
const DB = env.ERP_DB_NAME || '';
if (!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(DB)) {
  throw new Error('Los recorridos de Configuración escriben datos: exigen ERP_DB_NAME=innovatech_erp_local_test_<caso> (nunca la base de trabajo).');
}
export const DIR = env.CAPTURAS || join(tmpdir(), 'configuracion-browser');
mkdirSync(DIR, { recursive: true });
const compose = fileURLToPath(new URL('../../dev/compose.erp.yml', import.meta.url));
const CONTENEDOR = execFileSync('docker', ['compose', '-p', env.ERP_COMPOSE_PROJECT || 'labden-erp-local', '-f', compose, 'ps', '-q', 'postgres'],
  { encoding: 'utf8' }).trim();
if (!CONTENEDOR) throw new Error('No hay contenedor postgres del proyecto erp en ejecución (npm run erp:up).');
export async function abrir(browser, usuario, { width = 1440, height = 1000 } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, locale: 'es-MX', timezoneId: 'America/Mexico_City' });
  await context.route('**/*', (route) => {
    const u = new URL(route.request().url());
    return ['127.0.0.1', 'localhost'].includes(u.hostname) ? route.continue() : route.abort('blockedbyclient');
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const errores = [];
  page.on('pageerror', (e) => errores.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errores.push(`console: ${m.text()}`); });
  await page.goto(`${ORIGIN}/`);
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
  await page.locator('#username').fill(usuario);
  await page.locator('#password').fill('Sintetico-local-123!');
  await page.locator('#kc-login').click();
  await page.waitForURL((u) => u.origin === ORIGIN);
  await page.getByRole('button', { name: 'Cuenta', exact: true }).waitFor();
  return { context, page, errores };
}
// Consulta de verificación sobre la base de prueba (rol propietario; los recorridos solo leen con ella).
export function sql(query) {
  return execFileSync('docker', ['exec', '-i', CONTENEDOR, 'psql', '-U', 'innovatech_owner', '-d', DB, '-At', '-F', ' | ', '-c', query], { encoding: 'utf8' }).trim();
}
export async function irA(page, categoria) {
  await page.getByRole('complementary').filter({ has: page.getByPlaceholder('Buscar configuración…') }).getByRole('button', { name: categoria, exact: true }).click();
}
export const shot = (page, nombre) => page.screenshot({ path: `${DIR}/${nombre}.png`, fullPage: false });
