// Utilidades de los recorridos de navegador del módulo Configuración (Playwright + Keycloak real + PostgreSQL). Solo
// tráfico local (127.0.0.1). ESCRIBEN datos sintéticos: exigen una base de PRUEBA.
// Entorno: ERP_WEB_PORT (3020), ERP_COMPOSE_PROJECT (inovatech-erp-local), ERP_DB_NAME (innovatech_erp_local_test_<caso>),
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
const CONTENEDOR = execFileSync('docker', ['compose', '-p', env.ERP_COMPOSE_PROJECT || 'inovatech-erp-local', '-f', compose, 'ps', '-q', 'postgres'],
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
// Panel lateral de Configuración (SPEC-CONFIGURACION RC-02): los bloques son plegables (`section[data-testid]` con un
// `button[aria-expanded]`) y su contenido solo se monta abierto. Abre el bloque si está cerrado y devuelve la sección.
export async function abrirPlegable(page, testId) {
  const sec = page.getByTestId(testId);
  await sec.waitFor();
  if ((await sec.getAttribute('data-abierto')) === 'no') await sec.locator(':scope > button').click();
  await page.waitForFunction((id) => document.querySelector(`[data-testid="${id}"]`)?.getAttribute('data-abierto') === 'si', testId);
  return sec;
}
// Etiquetas de las categorías del menú (`nav` de la página, debajo del buscador), en el orden en que se muestran.
export const etiquetasMenu = (page) => page.getByRole('navigation', { name: 'Categorías de configuración' }).getByRole('button').allInnerTexts();
// SPEC-CONFIGURACION D-C3 / RC-11: orden alfabético en español.
export const alfabetico = (lista) => [...lista].sort((a, b) => a.localeCompare(b, 'es'));
export const shot = (page, nombre) => page.screenshot({ path: `${DIR}/${nombre}.png`, fullPage: false });

// Cuenta de solo lectura sintética (respuesta 42, 2026-10-22): Dirección ya trae los permisos de Administración, así que la
// «solo lectura» se prueba con Técnico más un rol `· SINTÉTICO` con las lecturas que Dirección tenía antes (LECTURAS +
// ordenes.economia, git 99a4b84^); se retira al terminar (mismo patrón que tests/erp-finanzas.e2e.mjs).
const TECNICO_ID = 'a0000000-0000-4000-8000-000000000003';
const ROL_LECTURA = 'af258f3d-7987-495a-a5a9-2e922c0bee55';
const PERMISOS_LECTURA = ['ordenes.leer', 'produccion.leer', 'calidad.leer', 'inventario.leer', 'equipos.leer', 'logistica.leer', 'finanzas.leer', 'dentistas.leer', 'inteligencia.leer', 'configuracion.leer', 'auditoria.leer', 'ordenes.economia'];
export const altaLectura = () => sql(`INSERT INTO roles(laboratory_id,id,label) SELECT laboratory_id,'${ROL_LECTURA}','Solo lectura configuración · SINTÉTICO' FROM users WHERE id='${TECNICO_ID}';
  INSERT INTO role_permissions(id,laboratory_id,role_id,permission,scope,dentist_id) SELECT gen_random_uuid(),laboratory_id,'${ROL_LECTURA}',p,'laboratorio',NULL FROM users, unnest(ARRAY[${PERMISOS_LECTURA.map((p) => `'${p}'`).join(',')}]) p WHERE id='${TECNICO_ID}';
  INSERT INTO user_roles(laboratory_id,user_id,role_id) SELECT laboratory_id,id,'${ROL_LECTURA}' FROM users WHERE id='${TECNICO_ID}'`);
export const bajaLectura = () => sql(`DELETE FROM user_roles WHERE user_id='${TECNICO_ID}' AND role_id='${ROL_LECTURA}'; DELETE FROM role_permissions WHERE role_id='${ROL_LECTURA}'; DELETE FROM roles WHERE id='${ROL_LECTURA}'`);
