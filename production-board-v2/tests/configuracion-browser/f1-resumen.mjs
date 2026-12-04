import assert from 'node:assert/strict';
import { chromium, abrir, irA, shot, sql, abrirPlegable } from './pw.mjs';
import { abrirModulo } from '../_modulos.mjs';
const browser = await chromium.launch({ headless: true });
// SPEC-CONFIGURACION RC-01: el panel ya no consulta usuarios ni roles (no hay cifras). Las fuentes que conserva son las
// invitaciones pendientes y la auditoría; la regla «403 oculta, fallo muestra estado de error, nunca una cifra» se prueba con ellas.
const RUTA_INVITACIONES_RESUMEN = /\/api\/v1\/configuracion\/invitaciones\?estado=pendiente/;
const RUTA_AUDITORIA_RESUMEN = /\/api\/v1\/configuracion\/auditoria\?limit=5/;
const ok = (m) => console.log(`✔ ${m}`);
try {
  // 1. Resumen lateral sin permiso para una fuente (403 simulado) y con fallo del servidor (500 simulado).
  // SPEC-CONFIGURACION RC-01/RC-02: antes la prueba cerraba la regla con las cifras «Roles» (403 la oculta) y «Usuarios activos»
  // (500 → «—»). Esas cifras ya no existen: la regla se traslada a las fuentes que siguen en el panel. Un 403 en las invitaciones
  // oculta su línea en «Estado de la configuración»; un 500 en la auditoría deja «Últimos cambios» con su aviso, sin romper el resto.
  const { context, page, errores } = await abrir(browser, 'admin-lab');
  await context.route('**/api/v1/configuracion/roles', (r) => r.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ code: 'NO_AUTORIZADO', message: 'NO_AUTORIZADO' }) }));
  await context.route(RUTA_INVITACIONES_RESUMEN, (r) => r.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ code: 'NO_AUTORIZADO', message: 'NO_AUTORIZADO' }) }));
  await context.route(RUTA_AUDITORIA_RESUMEN, (r) => r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ code: 'X', message: 'fallo simulado' }) }));
  await abrirModulo(page, 'Configuración');
  await page.getByTestId('cfg-panel-navegacion').waitFor();
  assert.equal(await page.getByRole('group', { name: 'Métricas de configuración' }).count(), 0, 'sin cifras en el panel (ni siquiera con fuentes caídas)');
  const estado = await abrirPlegable(page, 'cfg-panel-estado');
  await estado.getByText(/^\d+ de \d+ secciones configuradas\.$/).waitFor();
  assert.equal(await estado.getByText(/invitaci(ón|ones) pendientes? de vincular/).count(), 0, 'sin permiso (403): la línea de invitaciones se oculta');
  const cambios = await abrirPlegable(page, 'cfg-panel-auditoria');
  await cambios.getByText('No se pudo consultar la auditoría.').waitFor();
  assert.equal(await cambios.getByRole('list').count(), 0, 'error del servidor: aviso, nunca una lista inventada');
  assert.equal(await page.getByTestId('panel-configuracion').getByText(/Sede/).count(), 0, 'sedes apagadas: el panel no habla de sedes');
  ok('resumen: 403 oculta las invitaciones, un fallo de la auditoría muestra su aviso, no hay cifras ni «Sedes» (apagadas); el resto del panel sigue funcionando');
  // La sección de roles dentro del módulo muestra el estado restringido real.
  await irA(page, 'Usuarios, roles y permisos');
  await page.getByRole('region', { name: 'Roles y permisos' }).getByText('Acceso restringido').waitFor();
  ok('sección «Roles y permisos» con 403: estado «Acceso restringido» (sin romper la página)');
  await context.unroute('**/api/v1/configuracion/roles');
  await context.unroute(RUTA_INVITACIONES_RESUMEN);
  await context.unroute(RUTA_AUDITORIA_RESUMEN);

  // 2. Pendientes de configurar en el resumen: ámbito sin versión vigente (respuesta simulada del listado).
  await context.route('**/api/v1/configuracion/ajustes', async (r) => {
    const real = await (await r.fetch()).json();
    real.items = real.items.map((x) => (x.scope === 'notificaciones.canales' ? { ...x, configurado: false, revision: '0' } : x));
    await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(real) });
  });
  await page.reload();
  await abrirModulo(page, 'Configuración');
  // SPEC-CONFIGURACION RC-02: «Estado de la configuración» abre cerrado; se abre antes de usar sus fichas.
  const estadoPend = await abrirPlegable(page, 'cfg-panel-estado');
  await estadoPend.getByText(/^\d+ de \d+ secciones configuradas\.$/).waitFor();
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
  //    queda pendiente la alerta de SKUs críticos; la facturación se retiró de la pantalla, RC-13.)
  await irA(page, 'Inteligencia de negocios');
  assert.equal(await page.getByRole('region', { name: 'Alerta de SKUs críticos' }).locator('input, select, button[role="switch"]').count(), 0);
  await irA(page, 'Finanzas y cobranza');
  // SPEC-CONFIGURACION RC-13: la sección «Facturación» (pendiente, sin controles) se retiró. Antes: región sin controles. Ahora: la región ya no existe.
  assert.equal(await page.getByRole('region', { name: 'Facturación' }).count(), 0, '«Facturación» ya no es una sección');
  ok('pendientes sin controles (SKUs críticos) y sin la sección «Facturación», sin toasts falsos');
  console.log('errores de página:', errores.filter((e) => !e.includes('401') && !e.includes('403') && !e.includes('500')).join('\n') || 'ninguno (aparte de los 403/500 simulados)');
} finally { await browser.close(); }
