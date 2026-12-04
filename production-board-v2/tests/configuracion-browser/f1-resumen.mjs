import assert from 'node:assert/strict';
import { chromium, abrir, irA, shot, sql } from './pw.mjs';
import { abrirModulo } from '../_modulos.mjs';
const browser = await chromium.launch({ headless: true });
const RUTA_USUARIOS_RESUMEN = /\/api\/v1\/configuracion\/usuarios\?limit=1/;
const ok = (m) => console.log(`✔ ${m}`);
try {
  // 1. Resumen lateral sin permiso para una fuente (403 simulado) y con fallo del servidor (500 simulado).
  const { context, page, errores } = await abrir(browser, 'admin-lab');
  await context.route('**/api/v1/configuracion/roles', (r) => r.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ code: 'NO_AUTORIZADO', message: 'NO_AUTORIZADO' }) }));
  await context.route(RUTA_USUARIOS_RESUMEN, (r) => r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ code: 'X', message: 'fallo simulado' }) }));
  await abrirModulo(page, 'Configuración');
  const resumen = page.getByRole('group', { name: 'Métricas de configuración' });
  await resumen.getByText('Usuarios activos').waitFor();
  await page.waitForFunction(() => !document.querySelector('[aria-label="Métricas de configuración"]').textContent.includes('…'));
  const tiles = (await resumen.locator('button').allInnerTexts()).map((t) => t.replace(/\n/g, ' '));
  console.log('  tiles:', tiles.join(' | '));
  assert.ok(!tiles.some((t) => t.includes('Roles')), 'sin permiso (403): la métrica se oculta');
  assert.ok(tiles.some((t) => t.startsWith('—') && t.includes('Usuarios activos')), 'error del servidor: «—», nunca una cifra');
  assert.ok(!tiles.some((t) => t.includes('Sede')), 'sedes apagadas: no hay mosaico de sedes');
  await page.getByText(/secciones versionadas configuradas/).waitFor();
  ok('resumen: 403 oculta «Roles», un fallo muestra «—» en «Usuarios activos», no hay mosaico de «Sedes» (apagadas); el resto sigue funcionando');
  // La sección de roles dentro del módulo muestra el estado restringido real.
  await irA(page, 'Usuarios, roles y permisos');
  await page.getByRole('region', { name: 'Roles y permisos' }).getByText('Acceso restringido').waitFor();
  ok('sección «Roles y permisos» con 403: estado «Acceso restringido» (sin romper la página)');
  await context.unroute('**/api/v1/configuracion/roles');
  await context.unroute(RUTA_USUARIOS_RESUMEN);

  // 2. Pendientes de configurar en el resumen: ámbito sin versión vigente (respuesta simulada del listado).
  await context.route('**/api/v1/configuracion/ajustes', async (r) => {
    const real = await (await r.fetch()).json();
    real.items = real.items.map((x) => (x.scope === 'notificaciones.canales' ? { ...x, configurado: false, revision: '0' } : x));
    await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(real) });
  });
  await page.reload();
  await abrirModulo(page, 'Configuración');
  await page.getByRole('button', { name: 'Canales de notificación · pendiente' }).click();
  await page.getByRole('heading', { name: 'Notificaciones', level: 2 }).waitFor();
  ok('resumen: un ámbito pendiente aparece como ficha y navega a su categoría');
  await context.unroute('**/api/v1/configuracion/ajustes');

  // 3. Historial: restaurar una versión anterior se guarda como versión NUEVA (la historia no se reescribe).
  await irA(page, 'Laboratorio');
  const general = page.getByRole('region', { name: 'Datos generales' });
  // La semilla deja solo la versión 1, que es la vigente y no se ofrece para restaurar: el recorrido guarda antes una versión 2.
  const v1 = sql("SELECT payload->>'nombre' FROM settings_versions WHERE scope='laboratorio.general' AND revision=1");
  await general.getByLabel('Nombre del laboratorio').fill(`${v1} · cambio del recorrido`);
  await page.getByLabel('Motivo del cambio').fill('Versión 2 para probar el historial (recorrido)');
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await page.getByRole('region', { name: 'Cambios sin guardar' }).waitFor({ state: 'detached' });
  await page.locator('[data-sonner-toast]').getByText('Configuración guardada').first().waitFor();
  await page.locator('[data-sonner-toast]').getByText('Configuración guardada').first().waitFor({ state: 'detached', timeout: 15000 });
  const rev = Number(sql("SELECT revision FROM settings_current WHERE scope='laboratorio.general'"));
  assert.ok(rev >= 2, `hay una versión vigente posterior a la 1 (vigente: ${rev})`);
  await general.getByRole('button', { name: 'Historial' }).click();
  await general.getByText('Historial de versiones').waitFor();
  await general.locator('li').filter({ hasText: 'v1' }).getByRole('button', { name: 'Restaurar en el formulario' }).click();
  await page.waitForFunction((v) => document.querySelector('section[aria-label="Datos generales"] input[aria-label="Nombre del laboratorio"]').value === v, v1);
  await page.getByLabel('Motivo del cambio').fill('Restaurar la versión 1 (recorrido)');
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await page.getByRole('region', { name: 'Cambios sin guardar' }).waitFor({ state: 'detached' });
  await page.locator('[data-sonner-toast]').getByText('Configuración guardada').first().waitFor();
  assert.equal(sql(`SELECT revision||' | '||(payload->>'nombre') FROM settings_current s JOIN settings_versions v USING (laboratory_id,scope,revision) WHERE s.scope='laboratorio.general'`), `${rev + 1} | ${v1}`);
  assert.equal(sql("SELECT count(*) FROM settings_versions WHERE scope='laboratorio.general'"), String(rev + 1));
  ok(`historial: la versión 1 se restauró como versión ${rev + 1}; las ${rev} versiones previas siguen intactas`);
  await shot(page, 'r6-historial');

  // 4. Secciones pendientes: sin controles que finjan guardar. (Fase 3: Almacenes e Inteligencia ya están conectados;
  //    queda pendiente la alerta de SKUs críticos y, en Finanzas, la facturación.)
  await irA(page, 'Inteligencia de negocios');
  assert.equal(await page.getByRole('region', { name: 'Alerta de SKUs críticos' }).locator('input, select, button[role="switch"]').count(), 0);
  await irA(page, 'Finanzas y cobranza');
  assert.equal(await page.getByRole('region', { name: 'Facturación' }).locator('input, select, button[role="switch"]').count(), 0);
  ok('pendientes sin controles (SKUs críticos, facturación), sin toasts falsos');
  console.log('errores de página:', errores.filter((e) => !e.includes('401') && !e.includes('403') && !e.includes('500')).join('\n') || 'ninguno (aparte de los 403/500 simulados)');
} finally { await browser.close(); }
