// H-33 (SEG-06): la web compilada funciona con las cabeceras de seguridad que el proxy debe enviar en producción
// (docs/ERP-PRODUCCION.md §5): Content-Security-Policy con frame-ancestors 'none', Referrer-Policy, X-Frame-Options y
// X-Content-Type-Options. El navegador recibe `dist/apps/web` (npm run build) con esas cabeceras, como lo serviría el proxy;
// /api y /auth van a la API del arnés (que pone las suyas). Se inicia sesión con el Keycloak de desarrollo, se recorren los
// módulos y sus pestañas, se abre un diálogo y la impresión, y no debe haber ninguna violación de la política ni error.
// Requiere `npm run build` antes. Solo con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso e4_cabeceras --web 3027 --api 3127 -- node --test tests/erp-cabeceras.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync, readFileSync, statSync} from 'node:fs';
import {extname, join, normalize} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';

const env = process.env;
if (!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME || '')) throw new Error('Exige ERP_DB_NAME=innovatech_erp_local_test_<caso>.');
if (!/^302[1-9]$/.test(env.ERP_WEB_PORT ?? '')) throw new Error('Exige ERP_WEB_PORT 3021–3029 (la web del arnés aislado).');
const BASE = `http://127.0.0.1:${env.ERP_WEB_PORT}`;
const OIDC_PORT = String(env.ERP_OIDC_PORT || 58091);
const DIST = fileURLToPath(new URL('../dist/apps/web/', import.meta.url));
const ISSUER = `http://127.0.0.1:${OIDC_PORT}`;

// Única ventana con script en línea: la impresión (apps/web/src/components/ordenes/impresion.js). Su huella va en la política;
// si ese script cambia, esta prueba lo detecta y la política del proxy debe actualizarse.
const fuenteImpresion = readFileSync(fileURLToPath(new URL('../apps/web/src/components/ordenes/impresion.js', import.meta.url)), 'utf8');
const scriptImpresion = /<script>([^<]+)<\/script>/.exec(fuenteImpresion)?.[1];
const HUELLA_IMPRESION = 'sha256-fsTzI+NGZgNBdbYA141Kyco8/0ktywEpjs005bdTPEo=';
// Política de la web (la misma de docs/ERP-PRODUCCION.md §5; en producción, form-action nombra al emisor OIDC real).
const CSP_WEB = ["default-src 'self'", `script-src 'self' '${HUELLA_IMPRESION}'`, "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:",
  "font-src 'self' data:", "connect-src 'self'", "object-src 'none'", "base-uri 'self'", `form-action 'self' ${ISSUER}`, "frame-ancestors 'none'"].join('; ');
const CABECERAS_WEB = {'content-security-policy': CSP_WEB, 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff'};
const TIPOS = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.json': 'application/json', '.txt': 'text/plain'};

let browser;
before(async () => {
  if (!existsSync(join(DIST, 'index.html'))) throw new Error('Falta dist/apps/web: ejecuta npm run build antes de esta prueba.');
  browser = await chromium.launch();
});
after(async () => {await browser?.close();});

test('la huella de la política corresponde al script de impresión', () => {
  assert.ok(scriptImpresion, 'impresion.js conserva su script en línea');
  assert.equal(`sha256-${createHash('sha256').update(scriptImpresion).digest('base64')}`, HUELLA_IMPRESION);
});

test('web compilada con CSP (frame-ancestors none), Referrer-Policy y X-Frame-Options: sin violaciones ni errores', {timeout: 600000}, async () => {
  const context = await browser.newContext({viewport: {width: 1500, height: 950}, locale: 'es-MX'});
  // El «proxy»: archivos estáticos con las cabeceras de la web; /api y /auth siguen a la API (por el servidor del arnés).
  await context.route('**/*', async route => {
    const u = new URL(route.request().url());
    if (u.origin !== BASE || u.pathname.startsWith('/api/') || u.pathname.startsWith('/auth/')) return route.continue();
    let archivo = normalize(join(DIST, decodeURIComponent(u.pathname)));
    if (!archivo.startsWith(DIST) || !existsSync(archivo) || statSync(archivo).isDirectory()) archivo = join(DIST, 'index.html');
    return route.fulfill({status: 200, body: readFileSync(archivo), headers: {'content-type': TIPOS[extname(archivo)] ?? 'application/octet-stream', ...CABECERAS_WEB}});
  });
  await context.addInitScript(() => {
    window.__csp = [];
    document.addEventListener('securitypolicyviolation', e => window.__csp.push(`${e.violatedDirective} ${e.blockedURI} ${e.sourceFile ?? ''}:${e.lineNumber ?? ''}`));
    // La ventana de impresión se escribe con document.write: su script en línea solo corre si la política lo ampara. Se
    // cuenta su llamada a print() desde esta ventana (la impresión real no hace falta).
    window.__impresiones = 0;
    const abrir = window.open;
    window.open = function (...args) {
      const w = abrir.apply(this, args);
      if (w) w.print = () => {window.__impresiones++;};
      return w;
    };
  });
  const problemas = [];
  const vigilar = (p, donde) => {
    p.on('pageerror', e => problemas.push(`${donde()} · pageerror ${e.message}`));
    p.on('console', m => {if (/Content Security Policy|Refused to/i.test(m.text())) problemas.push(`${donde()} · ${m.text().slice(0, 300)}`);});
  };
  const page = await context.newPage();
  let lugar = 'inicio';
  vigilar(page, () => lugar);
  const doc = await page.goto(`${BASE}/`);
  assert.match(doc.headers()['content-security-policy'], /frame-ancestors 'none'/);
  await page.getByRole('button', {name: 'Iniciar sesión'}).click();
  await page.waitForURL(u => new URL(u).port === OIDC_PORT);
  await page.fill('#username', 'admin-lab');
  await page.fill('#password', 'Sintetico-local-123!');
  await page.click('#kc-login');
  await page.waitForURL(u => u.toString().startsWith(BASE));
  // La vuelta del proveedor es una cadena de redirecciones que el navegador sigue sin pasar por el «proxy» de la prueba
  // (Playwright no intercepta los destinos de una redirección): se vuelve a cargar la web compilada, ya con la sesión.
  const recarga = await page.goto(`${BASE}/`);
  assert.match(recarga.headers()['content-security-policy'], /frame-ancestors 'none'/);
  await page.getByTestId('aviso-entorno').waitFor({timeout: 30000});
  // Las respuestas de la API traen sus propias cabeceras.
  const api = await page.evaluate(async () => {const r = await fetch('/api/v1/session'); return {csp: r.headers.get('content-security-policy'), xfo: r.headers.get('x-frame-options'), ref: r.headers.get('referrer-policy')};});
  assert.match(api.csp, /frame-ancestors 'none'/);
  assert.deepEqual([api.xfo, api.ref], ['DENY', 'no-referrer']);

  // Recorrido: cada módulo y sus pestañas.
  const nav = page.locator('nav[aria-label="Módulos principales"]');
  await nav.getByRole('button').first().waitFor({timeout: 20000});
  const modulos = (await nav.getByRole('button').allInnerTexts()).map(t => t.trim()).filter(Boolean);
  assert.ok(modulos.length >= 8, modulos.join(', '));
  let pestañas = 0;
  for (const modulo of modulos) {
    lugar = modulo;
    await nav.getByRole('button', {name: modulo, exact: true}).click();
    await page.waitForTimeout(900);
    const tabs = page.locator('[role="tab"], [data-tab], nav[aria-label="Categorías de configuración"] button');
    const n = Math.min(await tabs.count(), 12);
    for (let i = 0; i < n; i++) {
      lugar = `${modulo} › ${i}`;
      await tabs.nth(i).click().catch(() => {});
      await page.waitForTimeout(400);
      pestañas++;
    }
  }
  // Un diálogo (portal de Radix) y avisos.
  lugar = 'Configuración › Usuarios › Invitar';
  await nav.getByRole('button', {name: 'Configuración', exact: true}).click();
  await page.getByRole('complementary').filter({has: page.getByPlaceholder('Buscar configuración…')}).getByRole('button', {name: 'Usuarios, roles y permisos', exact: true}).click();
  await page.getByRole('region', {name: 'Usuarios del laboratorio'}).getByRole('button', {name: 'Invitar usuario'}).click();
  await page.getByRole('dialog').getByText('Este sistema no envía correos').waitFor();
  await page.keyboard.press('Escape');
  // Mientras el diálogo de Radix está abierto, el resto de la página queda oculto a la accesibilidad (aria-hidden) y la
  // navegación no se encuentra por su rol: se espera a que se cierre (bajo carga, el Escape puede llegar antes de que el
  // diálogo esté listo; entonces se cierra con su botón).
  if (!(await page.getByRole('dialog').waitFor({state: 'detached', timeout: 5000}).then(() => true, () => false))) {
    await page.getByRole('dialog').getByRole('button', {name: /Cancelar|Cerrar/}).first().click();
    await page.getByRole('dialog').waitFor({state: 'detached'});
  }
  // La impresión: ventana nueva con su script en línea (amparado por la huella).
  lugar = 'Órdenes › Imprimir';
  const ordenes = modulos.find(m => /Órdenes/.test(m));
  if (ordenes) {
    await nav.getByRole('button', {name: ordenes, exact: true}).click();
    // «Imprimir / PDF» no hace nada mientras la lista carga (OrdenesPage, handleExport): se espera a que esté lista, con su
    // primera fila y «Actualizar listado» habilitado, antes de abrir el menú.
    await page.locator('#contenido table tbody tr').first().waitFor({timeout: 30000});
    await page.locator('#contenido button:enabled', {hasText: 'Actualizar listado'}).waitFor({timeout: 30000});
    await page.getByRole('button', {name: 'Exportar'}).first().click();
    const [ventana] = await Promise.all([page.waitForEvent('popup'), page.getByRole('menuitem', {name: /Imprimir \/ PDF/}).click()]);
    vigilar(ventana, () => 'ventana de impresión');
    await ventana.waitForLoadState('load').catch(() => {});
    await ventana.waitForTimeout(500);
    assert.equal(await page.evaluate(() => window.__impresiones), 1, 'el script de la impresión corre con la política');
    await ventana.close();
  }
  // Un POST de la web con Referrer-Policy no-referrer conserva su Origin (fetch en modo cors): cerrar sesión responde 204.
  lugar = 'cerrar sesión';
  const salida = await page.evaluate(async () => {
    const s = await (await fetch('/api/v1/session')).json();
    return (await fetch('/auth/logout', {method: 'POST', headers: {'X-CSRF-Token': s.csrf_token}})).status;
  });
  assert.equal(salida, 204, 'el POST de la web pasa la comprobación de origen');
  const violaciones = await page.evaluate(() => window.__csp);
  assert.ok(pestañas > 30, `pestañas recorridas: ${pestañas}`);
  assert.deepEqual(violaciones, [], 'sin violaciones de la CSP');
  assert.deepEqual(problemas, [], 'sin errores de página ni rechazos de la CSP');
  await context.close();
});
