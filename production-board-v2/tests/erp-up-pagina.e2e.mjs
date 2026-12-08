// Paneles Fase 5 (David, 2026-12-05): tarjeta de la Unidad de Producción en Producción. Clic en la tarjeta → panel AMPLIO con el
// tablero visible a la izquierda y el pie de botones sin cortar (1144 y 1444 px); «Detalle completo» → PÁGINA de la UP
// (`registro=<UP>&vista=detalle`, agrega una entrada); recargar conserva el panel o la página; «Atrás» desde la página regresa al
// tablero con el panel; y «Iniciar» y «Completar estación» funcionan desde el panel y desde la página con las mismas reglas.
// MODIFICA datos (inicia y completa una UP): solo con el arnés aislado, desde production-board-v2:
//   node --env-file-if-exists=.env dev/erp/entorno-prueba.mjs --caso pf5 --web 3029 --api 3129 -- \
//     node --test --test-concurrency=1 tests/erp-up-pagina.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {chromium} from 'playwright';
import {BUSCAR_TABLERO} from './_produccion.mjs';

const env = process.env;
const DB = env.ERP_DB_NAME || '';
if (!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(DB)) {
  throw new Error('erp-up-pagina modifica datos: exige ERP_DB_NAME=innovatech_erp_local_test_<caso> (nunca la base de trabajo).');
}
if (!/^302[1-9]$/.test(env.ERP_WEB_PORT ?? '')) {
  throw new Error('Exige ERP_WEB_PORT 3021–3029 (la web del arnés aislado); 3020 es la aplicación de trabajo.');
}
const BASE = `http://127.0.0.1:${env.ERP_WEB_PORT}`;
const OIDC_PORT = String(env.ERP_OIDC_PORT || 58091);
const db = new pg.Pool({host: '127.0.0.1', port: Number(env.ERP_DB_PORT || 55441), database: DB, user: 'innovatech_owner', password: 'innovatech_local_owner', max: 2});
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
let browser, up;
before(async () => {
  browser = await chromium.launch();
  // Una UP en flujo, en una estación operativa, sin iniciar ni retrabajo abierto: se puede iniciar y completar.
  [up] = await q(`SELECT pu.code,pu.node_ordinal FROM production_units pu JOIN stations s ON s.id=pu.station_id
    WHERE pu.status='en_flujo' AND s.kind='operativa' AND pu.quality_status<>'rechazada' AND pu.started_at IS NULL
      AND NOT EXISTS(SELECT 1 FROM reworks r WHERE r.unit_id=pu.id AND r.status<>'completado') ORDER BY pu.unit_number LIMIT 1`);
  assert.ok(up, 'hay una UP en flujo sin iniciar para la prueba');
});
after(async () => {await browser?.close(); await db.end();});

async function login(usuario = 'coordinador', viewport = {width: 1500, height: 950}) {
  const context = await browser.newContext({viewport, locale: 'es-MX'});
  const page = await context.newPage();
  const errores = [];
  page.on('pageerror', e => errores.push(String(e)));
  await page.goto(`${BASE}/?modulo=produccion&pestana=tablero`);
  await page.getByRole('button', {name: 'Iniciar sesión'}).click();
  await page.waitForURL(u => new URL(u).port === OIDC_PORT);
  await page.fill('#username', usuario);
  await page.fill('#password', 'Sintetico-local-123!');
  await page.click('#kc-login');
  await page.waitForURL(u => u.toString().startsWith(BASE));
  await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
  return {context, page, errores};
}
const consulta = page => Object.fromEntries(new URL(page.url()).searchParams);
const largo = page => page.evaluate(() => history.length);
const tarjeta = (page, code) => page.locator(`article[aria-label="Unidad de Producción ${code}"]`);
const panel = page => page.getByTestId('up-panel');
const pagina = page => page.getByTestId('up-pagina');
const esperarTablero = async (page, code) => {
  await page.getByPlaceholder(BUSCAR_TABLERO).waitFor({timeout: 30000});
  await tarjeta(page, code).waitFor({timeout: 30000});
};
const recargar = async page => {
  await page.reload();
  await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
};
const abrirPanel = async (page, code) => {
  await esperarTablero(page, code);
  await tarjeta(page, code).getByTitle('Ver detalle de la unidad').first().click();
  await panel(page).waitFor({timeout: 20000});
};
// Completar una estación con material previsto abre primero el paso de consumo: se completa sin registrarlo.
async function terminarCompletar(page, code) {
  const dialogo = page.getByRole('dialog').filter({hasText: 'Material previsto'});
  await Promise.race([page.waitForSelector(`text=${code} →`, {timeout: 15000}).catch(() => {}), dialogo.waitFor({timeout: 15000}).catch(() => {})]);
  if (await dialogo.isVisible()) await dialogo.getByRole('button', {name: 'Completar sin registrar'}).click();
  await page.waitForSelector(`text=${code} →`, {timeout: 15000});
}
const estadoUp = async code => (await q('SELECT node_ordinal,started_at IS NOT NULL AS iniciada FROM production_units WHERE code=$1', [code]))[0];

for (const ancho of [1144, 1444]) {
  test(`panel amplio a ${ancho} px: se abre con registro=<UP> sin agregar entrada, el tablero queda a la izquierda y el pie y el encabezado no se cortan`, async () => {
    const s = await login('coordinador', {width: ancho, height: 900});
    await esperarTablero(s.page, up.code);
    assert.equal(consulta(s.page).registro, undefined, 'el tablero no trae registro');
    const antes = await largo(s.page);
    await tarjeta(s.page, up.code).getByTitle('Ver detalle de la unidad').first().click();
    await panel(s.page).waitFor({timeout: 20000});
    await s.page.waitForFunction(c => new URL(location.href).searchParams.get('registro') === c, up.code);
    assert.equal(consulta(s.page).registro, up.code, 'el código visible de la UP viaja en la dirección');
    assert.equal(consulta(s.page).vista, undefined, 'el panel no es la página');
    assert.equal(await largo(s.page), antes, 'abrir un panel reemplaza la entrada del historial');
    assert.equal(await pagina(s.page).count(), 0);

    // Amplio: 50 % de la ventana, de 720 a 900 px; el tablero sigue visible a su izquierda.
    // Se mide con el panel ya asentado (termina su animación de entrada por la derecha).
    await s.page.waitForFunction(w => Math.abs(document.querySelector('[data-testid="up-panel"]').getBoundingClientRect().right - w) < 1, ancho, {timeout: 10000});
    const caja = await panel(s.page).boundingBox();
    assert.ok(caja.width >= 719 && caja.width <= 901, `ancho amplio (${caja.width})`);
    const tarj = await tarjeta(s.page, up.code).boundingBox();
    assert.ok(await tarjeta(s.page, up.code).isVisible(), 'la tarjeta sigue en el tablero');
    assert.ok(tarj.x < caja.x - 8, `el tablero queda a la izquierda del panel (${tarj.x} < ${caja.x})`);

    // El pie y el encabezado no se cortan contra la orilla.
    const dentro = async (loc, que) => {
      const cajas = await loc.evaluateAll(xs => xs.map(x => { const r = x.getBoundingClientRect(); return {x: r.x, y: r.y, r: r.right, b: r.bottom, t: (x.textContent || x.getAttribute('aria-label') || '').trim()}; }));
      assert.ok(cajas.length > 0, `${que}: hay botones`);
      for (const c of cajas) assert.ok(c.x >= caja.x - 1 && c.r <= caja.x + caja.width + 1 && c.b <= 900 + 1, `${que}: «${c.t}» dentro del panel (${JSON.stringify(c)})`);
    };
    await dentro(s.page.getByTestId('up-panel-pie').locator('button'), 'pie');
    const cerrar = await panel(s.page).getByRole('button', {name: 'Cerrar'}).boundingBox();
    const detalle = await s.page.getByTestId('detalle-completo').boundingBox();
    assert.ok(detalle.x + detalle.width <= cerrar.x, '«Detalle completo» no se encima con la X');
    await dentro(s.page.getByTestId('detalle-completo'), 'encabezado');
    assert.ok(await s.page.getByTestId('up-panel-principal').isVisible(), 'el pie ofrece la acción principal');

    await s.page.keyboard.press('Escape');
    await panel(s.page).waitFor({state: 'detached', timeout: 20000});
    await s.page.waitForFunction(() => !new URL(location.href).searchParams.has('registro'));
    assert.deepEqual(s.errores, []);
    await s.context.close();
  });
}

test('panel: recargar conserva el registro abierto', async () => {
  const s = await login();
  await abrirPanel(s.page, up.code);
  await s.page.waitForFunction(c => new URL(location.href).searchParams.get('registro') === c, up.code);
  await recargar(s.page);
  await panel(s.page).waitFor({timeout: 30000});
  assert.equal(consulta(s.page).registro, up.code, 'recargar conserva la UP');
  assert.equal(consulta(s.page).vista, undefined);
  assert.deepEqual(s.errores, []);
  await s.context.close();
});

test('«Detalle completo» abre la página de la UP (agrega entrada), recargar la conserva y «Atrás» regresa al tablero con el panel', async () => {
  const s = await login();
  await abrirPanel(s.page, up.code);
  const antes = await largo(s.page);
  await s.page.getByTestId('detalle-completo').click();
  await pagina(s.page).waitFor({timeout: 20000});
  await s.page.waitForFunction(() => new URL(location.href).searchParams.get('vista') === 'detalle');
  assert.equal(consulta(s.page).registro, up.code, 'la página guarda el código de la UP');
  assert.equal(consulta(s.page).vista, 'detalle');
  assert.equal(await largo(s.page), antes + 1, 'abrir una página completa agrega una entrada');
  await panel(s.page).waitFor({state: 'detached', timeout: 10000}); // el panel se cierra al pasar a la página
  // Encabezado: «← Tablero de flujo», código, nombre del trabajo y acciones; pestañas subrayadas.
  await pagina(s.page).getByTestId('up-pagina-volver').getByText('Tablero de flujo').waitFor();
  await pagina(s.page).getByText(up.code, {exact: true}).first().waitFor();
  assert.ok(await pagina(s.page).locator('h2').innerText(), 'nombre del trabajo');
  for (const id of ['estaciones', 'contenido', 'tiempos', 'materiales', 'regresos', 'historia']) await s.page.getByTestId(`up-pagina-seccion-${id}`).waitFor();
  await s.page.getByTestId('up-pagina-principal').waitFor();
  await s.page.getByTestId('up-pagina-seccion-historia').click();
  await pagina(s.page).getByRole('heading', {name: /^Línea de tiempo · \d+ eventos$/}).waitFor({timeout: 20000});
  await s.page.getByTestId('up-pagina-seccion-regresos').click();
  await pagina(s.page).getByRole('heading', {name: 'Regresos y retrabajos'}).waitFor();
  await s.page.getByTestId('up-pagina-seccion-materiales').click();
  await pagina(s.page).getByRole('heading', {name: 'Materiales'}).waitFor();
  await s.page.getByTestId('up-pagina-seccion-contenido').click();
  await pagina(s.page).getByRole('region', {name: 'Contenido para esta estación'}).waitFor({timeout: 20000});

  await recargar(s.page);
  await pagina(s.page).waitFor({timeout: 30000});
  assert.equal(consulta(s.page).registro, up.code, 'recargar conserva la UP');
  assert.equal(consulta(s.page).vista, 'detalle', 'recargar conserva la página');

  // «Atrás» desde la página: el tablero con el panel (la entrada anterior). Tras una recarga la pila se conserva.
  await s.page.goBack();
  await panel(s.page).waitFor({timeout: 20000});
  assert.equal(await pagina(s.page).count(), 0, 'Atrás sale de la página');
  assert.equal(consulta(s.page).registro, up.code, 'el panel de la UP sigue abierto');
  assert.equal(consulta(s.page).vista, undefined);
  assert.ok(await tarjeta(s.page, up.code).isVisible(), 'el tablero se ve');
  // «← Tablero de flujo» hace lo mismo que «Atrás».
  await s.page.getByTestId('detalle-completo').click();
  await pagina(s.page).waitFor({timeout: 20000});
  await s.page.getByTestId('up-pagina-volver').click();
  await panel(s.page).waitFor({timeout: 20000});
  assert.equal(consulta(s.page).vista, undefined);
  assert.deepEqual(s.errores, []);
  await s.context.close();
});

test('un enlace a la página de una UP que no existe termina en el tablero sin registro', async () => {
  const s = await login();
  await s.page.goto(`${BASE}/?modulo=produccion&pestana=tablero&registro=UP-NO-EXISTE-999&vista=detalle`);
  await s.page.getByPlaceholder(BUSCAR_TABLERO).waitFor({timeout: 30000});
  await s.page.waitForFunction(() => !new URL(location.href).searchParams.has('registro'), null, {timeout: 20000});
  assert.equal(consulta(s.page).vista, undefined, 'tampoco queda la vista');
  assert.equal(await pagina(s.page).count(), 0);
  assert.deepEqual(s.errores, []);
  await s.context.close();
});

test('Iniciar y «Completar estación» desde la página: la UP se inicia y avanza con las mismas reglas que la tarjeta', async () => {
  const s = await login();
  await abrirPanel(s.page, up.code);
  await s.page.getByTestId('detalle-completo').click();
  await pagina(s.page).waitFor({timeout: 20000});
  const antes = await estadoUp(up.code);
  assert.equal(antes.iniciada, false);

  // Iniciar (misma regla que el menú «⋯» de la tarjeta).
  await s.page.getByTestId('up-pagina-iniciar').click();
  await s.page.waitForSelector(`text=${up.code} iniciada`, {timeout: 15000});
  assert.equal((await estadoUp(up.code)).iniciada, true, 'la UP quedó iniciada');
  await s.page.getByTestId('up-pagina-iniciar').waitFor({state: 'detached', timeout: 15000});
  assert.equal(await pagina(s.page).count(), 1, 'la página sigue abierta tras la acción');

  // Completar estación: avanza al siguiente paso de la ruta y la página sigue abierta.
  await s.page.getByTestId('up-pagina-principal').filter({hasText: 'Completar estación'}).click();
  await terminarCompletar(s.page, up.code);
  const despues = await estadoUp(up.code);
  assert.ok(despues.node_ordinal > antes.node_ordinal, `avanzó de paso (${antes.node_ordinal} → ${despues.node_ordinal})`);
  assert.equal(await pagina(s.page).count(), 1, 'la página sigue abierta tras completar');
  assert.equal(consulta(s.page).vista, 'detalle');
  await s.page.getByTestId('up-pagina-seccion-estaciones').click();
  await pagina(s.page).locator('[aria-current="step"]').getByText(String(despues.node_ordinal), {exact: true}).waitFor({timeout: 15000});
  assert.deepEqual(s.errores, []);
  await s.context.close();
});

test('«Completar estación» también funciona desde el panel (cierra el panel y la UP avanza)', async () => {
  const [otra] = await q(`SELECT pu.code,pu.node_ordinal FROM production_units pu JOIN stations s ON s.id=pu.station_id
    WHERE pu.status='en_flujo' AND s.kind='operativa' AND pu.quality_status<>'rechazada' AND pu.code<>$1
      AND NOT EXISTS(SELECT 1 FROM reworks r WHERE r.unit_id=pu.id AND r.status<>'completado') ORDER BY pu.unit_number LIMIT 1`, [up.code]);
  assert.ok(otra, 'hay otra UP en flujo para completar desde el panel');
  const s = await login();
  await abrirPanel(s.page, otra.code);
  await s.page.getByTestId('up-panel-principal').filter({hasText: 'Completar estación'}).click();
  await terminarCompletar(s.page, otra.code);
  const despues = await estadoUp(otra.code);
  assert.ok(despues.node_ordinal > otra.node_ordinal, `avanzó de paso (${otra.node_ordinal} → ${despues.node_ordinal})`);
  await panel(s.page).waitFor({state: 'detached', timeout: 15000});
  assert.deepEqual(s.errores, []);
  await s.context.close();
});

test('«Iniciar» también funciona desde el panel (cierra el panel y la UP queda iniciada)', async () => {
  const [otra] = await q(`SELECT pu.code FROM production_units pu JOIN stations s ON s.id=pu.station_id
    WHERE pu.status='en_flujo' AND s.kind='operativa' AND pu.quality_status<>'rechazada' AND pu.started_at IS NULL AND pu.code<>$1
      AND NOT EXISTS(SELECT 1 FROM reworks r WHERE r.unit_id=pu.id AND r.status<>'completado') ORDER BY pu.unit_number LIMIT 1`, [up.code]);
  assert.ok(otra, 'hay otra UP sin iniciar para iniciar desde el panel');
  const s = await login();
  await abrirPanel(s.page, otra.code);
  await s.page.getByTestId('up-panel-iniciar').click();
  await s.page.waitForSelector(`text=${otra.code} iniciada`, {timeout: 15000});
  assert.equal((await estadoUp(otra.code)).iniciada, true, 'la UP quedó iniciada');
  await panel(s.page).waitFor({state: 'detached', timeout: 15000});
  assert.deepEqual(s.errores, []);
  await s.context.close();
});

test('rol de solo operación (técnico, sin supervisar ni inspeccionar): no aparece el menú «⋯» ni sus opciones, en el panel ni en la página', async () => {
  const [u] = await q(`SELECT pu.code FROM production_units pu JOIN stations s ON s.id=pu.station_id
    WHERE pu.status='en_flujo' AND s.kind='operativa' AND pu.quality_status<>'rechazada' ORDER BY pu.unit_number LIMIT 1`);
  assert.ok(u, 'hay una UP en flujo');
  const s = await login('tecnico');
  await abrirPanel(s.page, u.code);
  await s.page.getByTestId('up-panel-pie').waitFor();
  await s.page.getByTestId('up-panel-principal').waitFor();
  assert.equal(await s.page.getByTestId('up-panel-mas').count(), 0, 'el panel no ofrece «⋯»');
  assert.equal(await s.page.getByRole('menuitem').count(), 0);
  await s.page.getByTestId('detalle-completo').click();
  await pagina(s.page).waitFor({timeout: 20000});
  await s.page.getByTestId('up-pagina-principal').waitFor();
  assert.equal(await s.page.getByTestId('up-pagina-mas').count(), 0, 'la página no ofrece «⋯»');
  assert.equal(await s.page.getByRole('menuitem').count(), 0);
  assert.equal(await s.page.getByText('Adelantar a…').count(), 0);
  assert.equal(await s.page.getByText('Abrir inspección').count(), 0);
  assert.deepEqual(s.errores, []);
  await s.context.close();
});
