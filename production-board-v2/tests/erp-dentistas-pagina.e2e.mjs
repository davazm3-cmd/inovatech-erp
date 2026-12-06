// Dentistas › Clínicas y Doctores (Fase 4 de paneles, David 2026-12-05): clic en una clínica o un doctor = panel ANGOSTO con lo esencial
// (datos generales, saldo y contacto principal; `registro=<id>`, reemplaza la entrada del historial); «Detalle completo» = PÁGINA
// completa (`registro=<id>&vista=detalle`, agrega entrada) con FichaRegistro y pestañas («Resumen» primero); recargar conserva lo
// abierto; «Atrás» regresa al panel; Esc cierra el panel; un id que no existe se quita de la dirección; las acciones del panel siguen en
// la página con los mismos permisos. Con el arnés aislado, desde production-board-v2:
//   node --env-file-if-exists=.env dev/erp/entorno-prueba.mjs --caso pf4 --web 3026 --api 3126 -- \
//     node --test --test-concurrency=1 tests/erp-dentistas-pagina.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {abrirModulo} from './_modulos.mjs';

if (!/^302[1-9]$/.test(process.env.ERP_WEB_PORT ?? '')) {
  throw new Error('Exige ERP_WEB_PORT 3021–3029 (la web del arnés aislado); 3020 es la aplicación de trabajo.');
}
const BASE = `http://127.0.0.1:${process.env.ERP_WEB_PORT}`;
const OIDC_PORT = String(process.env.ERP_OIDC_PORT || 58091);
let browser;
before(async () => {browser = await chromium.launch();});
after(async () => {await browser?.close();});

async function login(usuario, ancho = 1444) {
  const context = await browser.newContext({viewport: {width: ancho, height: 900}, locale: 'es-MX'});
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
const consulta = page => Object.fromEntries(new URL(page.url()).searchParams);
const largo = page => page.evaluate(() => history.length);
const recargar = async page => {
  await page.reload();
  await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
};

// Cada entidad: pestaña del módulo, tarjeta que abre el panel, ids del panel y de la página, pestañas esperadas y botón de regreso.
const ENTIDADES = {
  clinica: {
    pestana: 'clinicas', tarjeta: p => p.locator('[role="button"][aria-label^="Abrir ficha de"]').first(),
    panel: 'ficha-clinica-panel', pagina: 'ficha-clinica-pagina', regreso: /Clínicas/, lista: 'Clínicas',
    tabs: ['Resumen', 'Contacto y horarios', 'Contactos', 'Doctores asociados', 'Notas internas', 'Archivos'],
  },
  doctor: {
    pestana: 'doctores', tarjeta: p => p.locator('button.group').first(),
    panel: 'ficha-doctor-panel', pagina: 'ficha-doctor-pagina', regreso: /Doctores/, lista: 'Doctores',
    tabs: ['Resumen', 'Clínicas y cuenta propia', 'Preferencias', 'Casos', 'Cifras', 'Notas internas', 'Archivos'],
  },
};
const panel = (page, e) => page.getByTestId(ENTIDADES[e].panel);
const pagina = (page, e) => page.getByTestId(ENTIDADES[e].pagina);

async function irALista(page, e) {
  await abrirModulo(page, 'Dentistas');
  await page.getByTestId(`dent-tab-${ENTIDADES[e].pestana}`).click();
  await ENTIDADES[e].tarjeta(page).waitFor({timeout: 30000});
}
async function abrirPanel(page, e) {
  await irALista(page, e);
  await ENTIDADES[e].tarjeta(page).click();
  await panel(page, e).waitFor({timeout: 20000});
  await panel(page, e).getByTestId('detalle-completo').waitFor({timeout: 20000});
  await page.waitForFunction(() => new URL(location.href).searchParams.has('registro'));
  return consulta(page).registro;
}

// Nada del panel queda cortado: cabe en la ventana, ningún botón sale de él, no se desplaza de lado y ningún texto termina en «…».
async function sinCortes(page, e, ancho) {
  const sel = `[data-testid="${ENTIDADES[e].panel}"]`;
  await page.waitForFunction(s => { const r = document.querySelector(s)?.getBoundingClientRect(); return r && Math.abs(r.right - window.innerWidth) < 1; }, sel, {timeout: 10000});
  const caja = await panel(page, e).boundingBox();
  assert.ok(caja.x >= 0 && caja.x + caja.width <= ancho + 1, `el panel cabe en ${ancho} px (x=${caja.x}, ancho=${caja.width})`);
  assert.ok(caja.width <= 500, `el panel es angosto (~480 px), mide ${caja.width}`);
  for (const b of await panel(page, e).locator('button').all()) {
    if (!(await b.isVisible())) continue;
    const c = await b.boundingBox();
    assert.ok(c.x >= caja.x - 1 && c.x + c.width <= caja.x + caja.width + 1, `un botón del panel queda cortado (${await b.innerText()})`);
  }
  const desborde = await panel(page, e).evaluate(el => el.scrollWidth - el.clientWidth);
  assert.ok(desborde <= 1, `el panel no se desplaza de lado (desborde ${desborde})`);
  const cortados = await panel(page, e).evaluate(el => [...el.querySelectorAll('*')].filter(n => {
    const s = getComputedStyle(n);
    if (n.closest('.sr-only')) return false;
    return n.scrollWidth > n.clientWidth + 1 && (s.textOverflow === 'ellipsis' || s.overflow === 'hidden' || s.overflowX === 'hidden') && n.textContent.trim();
  }).map(n => n.textContent.trim().slice(0, 40)));
  assert.deepEqual(cortados, [], 'ningún texto del panel queda cortado');
  const titulo = await panel(page, e).locator('h3').first().evaluate(h => h.scrollHeight <= h.clientHeight + 1 && h.scrollWidth <= h.clientWidth + 1);
  assert.ok(titulo, 'el nombre se ve completo');
}

for (const e of ['clinica', 'doctor']) {
  for (const ancho of [1144, 1444]) {
    test(`${e}: panel angosto a ${ancho} px con registro=<id>, sin entrada nueva y sin cortes`, async () => {
      const s = await login('recepcion', ancho);
      await irALista(s.page, e);
      const antes = await largo(s.page);
      await ENTIDADES[e].tarjeta(s.page).click();
      await panel(s.page, e).waitFor({timeout: 20000});
      await s.page.waitForFunction(() => new URL(location.href).searchParams.has('registro'));
      assert.equal(consulta(s.page).vista, undefined, 'el panel no lleva vista=detalle');
      assert.equal(await largo(s.page), antes, 'abrir el panel no agrega entrada');
      const p = panel(s.page, e);
      await p.getByRole('heading', {level: 3}).waitFor();
      await p.getByText('Datos generales', {exact: true}).waitFor();
      await p.getByTestId('ficha-contacto-principal').waitFor();
      await p.getByTestId('detalle-completo').waitFor();
      await p.getByRole('button', {name: 'Editar ficha'}).waitFor();
      await p.getByRole('button', {name: 'Agregar nota'}).waitFor();
      // Solo lo esencial: las secciones largas viven en la página completa.
      for (const clave of ['contactos', 'doctores', 'notas', 'archivos', 'cifras', 'casos']) {
        assert.equal(await p.getByTestId(`ficha-seccion-${clave}`).count(), 0, `el panel no trae la sección ${clave}`);
      }
      await sinCortes(s.page, e, ancho);
      assert.deepEqual(s.errores, []);
      await s.context.close();
    });
  }

  test(`${e}: «Detalle completo» abre la página con pestañas; recargar la conserva; «Atrás» regresa al panel; Esc lo cierra`, async () => {
    const s = await login('recepcion');
    const id = await abrirPanel(s.page, e);
    const antes = await largo(s.page);
    const botonesPanel = (await panel(s.page, e).getByRole('button').allInnerTexts()).map(t => t.trim()).filter(t => ['Editar ficha', 'Agregar nota', 'Cambiar estado', 'Abrir portal de clínica'].includes(t)).sort();
    await panel(s.page, e).getByTestId('detalle-completo').click();
    await pagina(s.page, e).waitFor({timeout: 20000});
    await s.page.waitForFunction(() => new URL(location.href).searchParams.get('vista') === 'detalle');
    assert.equal(consulta(s.page).registro, id, 'el id sigue en la dirección');
    assert.equal(await largo(s.page), antes + 1, 'la página completa agrega una entrada');
    assert.equal(await panel(s.page, e).count(), 0, 'ya no está el panel');
    assert.equal(await s.page.getByRole('dialog').count(), 0, 'la página no es un diálogo');
    const pg = pagina(s.page, e);
    // «Resumen» primero y seleccionada; las secciones de hoy son pestañas.
    const pestanas = pg.getByRole('tablist').getByRole('tab');
    const nombres = (await pestanas.allInnerTexts()).map(t => t.replace(/\d+$/, '').trim());
    assert.equal(nombres[0], 'Resumen', `Resumen es la primera pestaña (${nombres})`);
    assert.equal(await pestanas.first().getAttribute('aria-selected'), 'true');
    for (const n of ENTIDADES[e].tabs) assert.ok(nombres.includes(n), `pestaña ${n} (${nombres})`);
    assert.match(await pg.getByTestId('ficha-volver').innerText(), ENTIDADES[e].regreso);
    // Las acciones del panel están en el encabezado de la página.
    const botonesPagina = (await pg.getByRole('button').allInnerTexts()).map(t => t.trim()).filter(t => ['Editar ficha', 'Agregar nota', 'Cambiar estado', 'Abrir portal de clínica'].includes(t)).sort();
    assert.deepEqual(botonesPagina, botonesPanel, 'mismas acciones en la página que en el panel');
    // Cada pestaña muestra su sección.
    for (const n of ENTIDADES[e].tabs.slice(1)) {
      await pg.getByRole('tab', {name: new RegExp(`^${n}`)}).click();
      assert.equal(await pg.getByRole('tab', {name: new RegExp(`^${n}`)}).getAttribute('aria-selected'), 'true');
    }
    // Sin textos cortados con puntos suspensivos en la página.
    const cortados = await pg.evaluate(el => [...el.querySelectorAll('*')].filter(n => n.scrollWidth > n.clientWidth + 1 && getComputedStyle(n).textOverflow === 'ellipsis').map(n => n.textContent.trim().slice(0, 40)));
    assert.deepEqual(cortados, [], 'ningún texto de la página queda cortado');

    await recargar(s.page);
    await pagina(s.page, e).waitFor({timeout: 30000});
    assert.equal(consulta(s.page).registro, id, 'recargar conserva el registro');
    assert.equal(consulta(s.page).vista, 'detalle', 'recargar conserva la página');

    await s.page.goBack();
    await panel(s.page, e).waitFor({timeout: 20000});
    assert.equal(consulta(s.page).vista, undefined);
    assert.equal(consulta(s.page).registro, id);
    await recargar(s.page);
    await panel(s.page, e).waitFor({timeout: 30000});
    assert.equal(consulta(s.page).registro, id, 'recargar conserva el panel');
    await s.page.keyboard.press('Escape');
    await panel(s.page, e).waitFor({state: 'hidden', timeout: 20000});
    await s.page.waitForFunction(() => !new URL(location.href).searchParams.has('registro'));
    assert.deepEqual(s.errores, []);
    await s.context.close();
  });

  test(`${e}: «←» de una página abierta por enlace quita el registro; un id inexistente se quita de la dirección`, async () => {
    const s = await login('recepcion');
    const id = await abrirPanel(s.page, e);
    await s.page.goto(`${BASE}/?modulo=dentistas&pestana=${ENTIDADES[e].pestana}&registro=${id}&vista=detalle`);
    await pagina(s.page, e).waitFor({timeout: 30000});
    await pagina(s.page, e).getByTestId('ficha-volver').click();
    await ENTIDADES[e].tarjeta(s.page).waitFor({timeout: 30000});
    assert.equal(consulta(s.page).registro, undefined);
    assert.equal(consulta(s.page).vista, undefined);
    assert.equal(await pagina(s.page, e).count(), 0);
    // Un id que el servidor no conoce: ni panel ni página, y se quita de la dirección.
    for (const vista of ['', '&vista=detalle']) {
      await s.page.goto(`${BASE}/?modulo=dentistas&pestana=${ENTIDADES[e].pestana}&registro=00000000-0000-4000-8000-000000000999${vista}`);
      await ENTIDADES[e].tarjeta(s.page).waitFor({timeout: 30000});
      await s.page.waitForFunction(() => !new URL(location.href).searchParams.has('registro'), null, {timeout: 20000});
      assert.equal(consulta(s.page).vista, undefined);
      assert.equal(await panel(s.page, e).count() + await pagina(s.page, e).count(), 0);
    }
    assert.deepEqual(s.errores.filter(x => !/40[034]/.test(x)), []);
    await s.context.close();
  });
}

test('Una acción funciona desde la página: «Agregar nota» en el encabezado y la nota aparece en «Notas internas»', async () => {
  const s = await login('recepcion');
  await abrirPanel(s.page, 'doctor');
  await panel(s.page, 'doctor').getByTestId('detalle-completo').click();
  const pg = pagina(s.page, 'doctor');
  await pg.waitFor({timeout: 20000});
  const texto = `Nota desde la página del doctor (e2e ${Date.now()})`;
  await pg.getByRole('button', {name: 'Agregar nota'}).first().click();
  const dlg = s.page.getByRole('dialog', {name: 'Nueva nota interna'});
  await dlg.getByLabel('Texto').fill(texto);
  await dlg.getByRole('button', {name: 'Registrar'}).click();
  await s.page.getByText('Nota interna registrada').first().waitFor({timeout: 20000});
  await pg.getByRole('tab', {name: /^Notas internas/}).click();
  await pg.getByText(texto).waitFor({timeout: 20000});
  assert.equal(consulta(s.page).vista, 'detalle', 'la acción no cierra la página');
  // «← Doctores» regresa con «Atrás» (la entrada la agregó este tablero) al panel.
  await pg.getByTestId('ficha-volver').click();
  await panel(s.page, 'doctor').waitFor({timeout: 20000});
  assert.equal(consulta(s.page).vista, undefined);
  assert.deepEqual(s.errores, []);
  await s.context.close();
});

for (const e of ['clinica', 'doctor']) {
  test(`${e}: un rol sin el permiso de gestionar (Coordinación) no ve «Editar ficha», «Agregar nota» ni «Cambiar estado», ni en el panel ni en la página`, async () => {
    const s = await login('coordinador');
    const caps = (await s.page.evaluate(() => fetch('/api/v1/session').then(r => r.json()))).lab_capabilities;
    assert.ok(caps.includes('dentistas.leer') && !caps.includes('dentistas.gestionar') && !caps.includes('dentistas.notas'), 'solo lee');
    await abrirPanel(s.page, e);
    const prohibidos = ['Editar ficha', 'Agregar nota', 'Cambiar estado'];
    for (const n of prohibidos) assert.equal(await panel(s.page, e).getByRole('button', {name: n}).count(), 0, `${n} no aparece en el panel`);
    await panel(s.page, e).getByText('Solo lectura').waitFor();
    await panel(s.page, e).getByTestId('detalle-completo').click();
    const pg = pagina(s.page, e);
    await pg.waitFor({timeout: 20000});
    for (const n of prohibidos) assert.equal(await pg.getByRole('button', {name: n}).count(), 0, `${n} no aparece en la página`);
    await pg.getByText('Solo lectura').first().waitFor();
    for (const t of await pg.getByRole('tab').all()) {
      await t.click();
      for (const n of ['Agregar contacto', 'Asociar doctor', 'Asociar a clínica', 'Editar preferencias', 'Subir archivo', 'Agregar nota']) {
        assert.equal(await pg.getByRole('button', {name: n}).count(), 0, `${n} no aparece en ninguna pestaña`);
      }
    }
    assert.deepEqual(s.errores, []);
    await s.context.close();
  });
}

for (const e of ['clinica', 'doctor']) {
  test(`${e}: el saldo del panel solo existe con permiso económico (Recepción no lo ve; Finanzas lo ve con importe)`, async () => {
    const sin = await login('recepcion');
    const capsSin = (await sin.page.evaluate(() => fetch('/api/v1/session').then(r => r.json()))).lab_capabilities;
    assert.ok(!capsSin.includes('ordenes.economia') && !capsSin.includes('finanzas.leer'), 'Recepción no tiene permiso económico');
    await abrirPanel(sin.page, e);
    assert.equal(await panel(sin.page, e).getByTestId('ficha-saldo-resumen').count(), 0, 'sin permiso económico no hay saldo en el panel');
    assert.equal(await panel(sin.page, e).getByText(/\$[\d,]+\.\d{2}/).count(), 0, 'ni un importe');
    assert.deepEqual(sin.errores, []);
    await sin.context.close();

    const con = await login('finanzas');
    const capsCon = (await con.page.evaluate(() => fetch('/api/v1/session').then(r => r.json()))).lab_capabilities;
    assert.ok(capsCon.includes('ordenes.economia') || capsCon.includes('finanzas.leer'), 'Finanzas tiene permiso económico');
    await abrirPanel(con.page, e);
    const saldo = panel(con.page, e).getByTestId('ficha-saldo-resumen');
    await saldo.waitFor({timeout: 20000});
    assert.match(await saldo.innerText(), /\$[\d,]+\.\d{2}/, 'el saldo trae un importe');
    assert.deepEqual(con.errores, []);
    await con.context.close();
  });
}
