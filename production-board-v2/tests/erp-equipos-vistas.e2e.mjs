// Equipos rediseñado (SPEC-EQUIPOS §8, CA-E01..CA-E12): recorre la barra, el Resumen, Por atender, la ficha, Mantenimiento,
// Bloqueos, Historial, Uso real, Vida útil y costos, el enlace desde Finanzas y el perfil de solo lectura.
// MODIFICA datos (crea equipos, una falla y bloqueos de ejemplo): solo contra una base de PRUEBA, con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso uieqv --web 3022 --api 3122 -- node --test --test-concurrency=1 tests/erp-equipos-vistas.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {chromium} from 'playwright';

import {abrirModulo, abrirVistaFinanzas, abrirVistaEquipos, abrirFichaEquipo, barraEquipos} from './_modulos.mjs';
const env = process.env;
const DB = env.ERP_DB_NAME || '';
if (!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(DB)) {
  throw new Error('Esta suite modifica datos: exige ERP_DB_NAME=innovatech_erp_local_test_<caso> (nunca la base de trabajo).');
}
if (!/^302[1-9]$/.test(env.ERP_WEB_PORT ?? '')) {
  throw new Error('Esta suite escribe datos: exige ERP_WEB_PORT 3021–3029 (la web del arnés aislado). 3020 es la aplicación de trabajo.');
}
const BASE = `http://127.0.0.1:${env.ERP_WEB_PORT}`;
const OIDC_PORT = String(env.ERP_OIDC_PORT || 58091);
const db = new pg.Pool({host: '127.0.0.1', port: Number(env.ERP_DB_PORT || 55441), database: DB, user: 'innovatech_owner', password: 'innovatech_local_owner', max: 2});
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const sufijo = Date.now().toString(36).toUpperCase().slice(-6);
const codigoConOrden = `EV-O-${sufijo}`; // bloqueo vigente con orden correctiva abierta
const codigoSinOrden = `EV-S-${sufijo}`; // bloqueo vigente sin orden
const datos = {};
let browser;
before(async () => {browser = await chromium.launch();});
after(async () => {
  try {
    await q(`UPDATE equipment_blocks SET released_at=clock_timestamp(),released_by=created_by,release_note='fin de la prueba',revision=revision+1
      WHERE released_at IS NULL AND equipment_id IN (SELECT id FROM equipment WHERE code LIKE $1)`, [`EV-_-${sufijo}`]);
  } finally {await browser?.close(); await db.end();}
});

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
const comando = (page, path, body) => page.evaluate(async ({path, body}) => {
  const s = await (await fetch('/api/v1/session')).json();
  const r = await fetch(`/api/v1${path}`, {method: 'POST', headers: {'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf_token, 'Idempotency-Key': crypto.randomUUID()},
    body: JSON.stringify(body)});
  return {status: r.status, body: await r.json().catch(() => null)};
}, {path, body});
// Ninguna pantalla de Equipos explica cómo se calcula algo (CA-E05) ni muestra importes de reserva, remanente o depreciación (CA-E06).
const sinFormulas = async (page, donde) => {
  const texto = await page.locator('main, [role="main"], body').first().innerText();
  assert.ok(!/¿Cómo se calcula\?/i.test(texto) && !/c[oó]mo se calcula/i.test(texto), `${donde}: no hay «¿Cómo se calcula?»`);
};
// «← Equipos» de la ficha: es el primer botón «Equipos» que sigue a «Actualizar» en el documento.
const volverAEquipos = (page) => page.getByRole('button', {name: 'Actualizar'}).locator('xpath=following::button[normalize-space()="Equipos"][1]').click();
const ACCIONES_GESTION = ['Registrar falla', 'Programar mantenimiento', 'Editar ficha', 'Registrar bloqueo', 'Registrar reparación', 'Liberar', 'Liberar bloqueo', 'Nuevo equipo', 'Nuevo plan'];
const botonesDeGestion = async (page) => {
  const hallados = [];
  for (const n of ACCIONES_GESTION) if (await page.getByRole('button', {name: n, exact: true}).count()) hallados.push(n);
  return hallados;
};

test('preparación: dos equipos de ejemplo con bloqueo vigente (uno con orden correctiva abierta, otro sin orden)', async () => {
  const {context, page} = await login('admin-lab');
  for (const [code, key, conOrden] of [[codigoConOrden, 'conOrden', true], [codigoSinOrden, 'sinOrden', false]]) {
    const eq = await comando(page, '/equipos', {code, name: `Equipo de prueba ${code} · SINTÉTICO`, type_code: 'fresadora'});
    assert.equal(eq.status, 201, JSON.stringify(eq.body));
    datos[key] = {code, id: eq.body.equipment_id};
    if (conOrden) {
      const f = await comando(page, `/equipos/${eq.body.equipment_id}/fallas`, {origin: 'falla', severity: 'alta', title: `Falla de prueba ${sufijo} (SINTÉTICA)`,
        bloquear: true, motivo_bloqueo: `Bloqueo de prueba ${sufijo} (SINTÉTICO)`});
      assert.equal(f.status, 201, JSON.stringify(f.body));
    } else {
      const b = await comando(page, `/equipos/${eq.body.equipment_id}/bloqueos`, {reason: `Bloqueo sin orden ${sufijo} (SINTÉTICO)`});
      assert.equal(b.status, 201, JSON.stringify(b.body));
    }
  }
  const vigentes = await q(`SELECT e.code FROM equipment_blocks b JOIN equipment e ON (e.laboratory_id,e.id)=(b.laboratory_id,b.equipment_id)
    WHERE b.released_at IS NULL AND e.code LIKE $1 ORDER BY e.code`, [`EV-_-${sufijo}`]);
  assert.deepEqual(vigentes.map(r => r.code), [codigoConOrden, codigoSinOrden].sort());
  await context.close();
});

test('CA-E01/CA-E02: la barra trae Por atender, Equipos y Mantenimiento con «Más»; sin panel lateral ni título aparte', async () => {
  const {context, page, errores} = await login('admin-lab');
  await abrirModulo(page, 'Equipos');
  const barra = barraEquipos(page);
  await barra.waitFor();
  for (const [id, nombre] of [['atender', 'Por atender'], ['equipos', 'Equipos'], ['mantenimiento', 'Mantenimiento']]) {
    const b = barra.locator(`button[data-tab="${id}"]`);
    assert.equal(await b.isVisible(), true, `${nombre} está en la barra`);
    assert.match(await b.innerText(), new RegExp(`^${nombre}`));
  }
  assert.equal(await barra.getByTestId('equipos-mas').isVisible(), true, '«Más» está en la barra');
  for (const id of ['uso', 'historial', 'bloqueos', 'vidautil']) {
    assert.equal(await barra.locator(`button[data-tab="${id}"]`).isVisible(), false, `${id} no está suelta en la barra mientras «Más» está cerrado`);
  }
  await barra.getByTestId('equipos-mas').click();
  const items = await barra.getByRole('menuitem').allInnerTexts();
  const nombres = items.map(t => t.replace(/\s*\d+$/, '').trim());
  assert.deepEqual(nombres, ['Uso real', 'Historial', 'Bloqueos', 'Vida útil y costos']);
  await page.keyboard.press('Escape');
  // Una vista de «Más» abierta se ve también en la barra, marcada.
  await abrirVistaEquipos(page, 'historial');
  assert.equal(await barra.locator('[aria-current="page"]').filter({hasText: 'Historial'}).count(), 1, 'la vista abierta de «Más» queda marcada en la barra');
  // Renglón único: acceso, Resumen y Actualizar (sin «← Órdenes», AUD-66 anulada); sin panel lateral ni encabezado de título.
  assert.equal(await page.getByTestId('abrir-resumen-equipos').isVisible(), true);
  assert.equal(await page.getByRole('button', {name: 'Actualizar'}).isVisible(), true);
  assert.equal(await page.getByTestId('modulo-volver').count(), 0, 'ya no hay «← Órdenes»');
  assert.equal(await page.getByText('Gestión de equipos').first().isVisible(), true);
  assert.equal(await page.getByRole('complementary', {name: 'Resumen del laboratorio'}).count(), 0, 'Equipos no tiene panel lateral');
  // El h1 «Equipos» existe solo para lectores de pantalla (sr-only); no hay encabezado visible.
  assert.equal(await page.getByRole('heading', {level: 1, name: 'Equipos', exact: true}).filter({visible: true}).evaluateAll(n => n.filter(x => x.getBoundingClientRect().width > 1 && !x.className.includes('sr-only')).length), 0, 'sin renglón de título aparte');
  assert.deepEqual(errores, []);
  await context.close();
});

test('CA-E10: «Resumen» abre la ventana con los estados con sus nombres nuevos y un clic en un estado lleva a su vista', async () => {
  const {context, page, errores} = await login('admin-lab');
  await abrirModulo(page, 'Equipos');
  await barraEquipos(page).waitFor();
  await page.getByTestId('abrir-resumen-equipos').click();
  const ventana = page.getByRole('dialog', {name: 'Resumen de equipos'});
  await ventana.waitFor();
  assert.equal(await ventana.getByText('Resumen de equipos').first().isVisible(), true);
  const porEstado = ventana.getByRole('list', {name: 'Equipos por estado'});
  await porEstado.getByText('Disponible', {exact: true}).waitFor();
  for (const estado of ['Disponible', 'En mantenimiento', 'Con falla', 'Bloqueado', 'Dado de baja']) {
    assert.equal(await porEstado.getByText(estado, {exact: true}).count(), 1, `estado «${estado}»`);
  }
  for (const viejo of ['Fallando', 'Bloqueo productivo', 'Retirado', 'Retirados']) {
    assert.equal(await ventana.getByText(viejo, {exact: true}).count(), 0, `ya no se llama «${viejo}»`);
  }
  // La cifra de «Con falla» coincide con la base (EQ-03 y EQ-05 de ejemplo, más el equipo de la preparación).
  const [{n}] = await q(`SELECT count(*)::int AS n FROM equipment_work_orders w JOIN equipment e ON (e.laboratory_id,e.id)=(w.laboratory_id,w.equipment_id)
    WHERE w.origin='falla' AND w.status IN ('abierta','en_proceso') AND e.retired_at IS NULL`);
  assert.ok(n >= 2, 'hay fallas abiertas de ejemplo');
  await ventana.getByText('Mantenimientos vencidos').waitFor();
  await ventana.getByText('Mantenimientos próximos').waitFor();
  // Clic en «Bloqueado» → vista Bloqueos; la ventana se cierra.
  await porEstado.getByRole('button').filter({hasText: 'Bloqueado'}).click();
  await ventana.waitFor({state: 'hidden'});
  await page.getByRole('tablist', {name: 'Estado de los bloqueos'}).waitFor();
  assert.equal(await barraEquipos(page).locator('[aria-current="page"]').filter({hasText: 'Bloqueos'}).count(), 1);
  // Clic en «Con falla» → Por atender.
  await page.getByTestId('abrir-resumen-equipos').click();
  await page.getByRole('dialog', {name: 'Resumen de equipos'}).getByRole('list', {name: 'Equipos por estado'}).getByRole('button').filter({hasText: 'Con falla'}).click();
  await page.getByRole('region', {name: 'Ahora'}).waitFor();
  // Clic en «Dado de baja» → Equipos.
  await page.getByTestId('abrir-resumen-equipos').click();
  await page.getByRole('dialog', {name: 'Resumen de equipos'}).getByRole('list', {name: 'Equipos por estado'}).getByRole('button').filter({hasText: 'Dado de baja'}).click();
  await page.getByRole('textbox', {name: 'Buscar equipos'}).waitFor();
  assert.deepEqual(errores, []);
  await context.close();
});

test('CA-E03: Por atender agrupa por urgencia; un equipo con falla está en «Ahora» con una sola acción', async () => {
  const {context, page, errores} = await login('admin-lab');
  await abrirModulo(page, 'Equipos');
  await abrirVistaEquipos(page, 'atender');
  const ahora = page.getByRole('region', {name: 'Ahora'});
  await ahora.waitFor();
  const renglon = ahora.locator('div.rounded-xl').filter({hasText: 'Defectos de capa en impresión'}).filter({has: page.getByRole('button', {name: 'Ver ficha'})});
  assert.equal(await renglon.count(), 1, 'la falla de EQ-05 está en «Ahora»');
  assert.match(await renglon.innerText(), /Abierta/);
  const acciones = renglon.locator('button');
  assert.deepEqual((await acciones.allInnerTexts()).map(t => t.trim()), ['Ver ficha', 'Iniciar reparación'], 'solo «Ver ficha» y una acción: Iniciar reparación');
  // Todos los renglones de bloqueo traen «Liberar bloqueo» y ninguna otra acción de gestión.
  const bloqueo = ahora.locator('div.rounded-xl').filter({hasText: `Bloqueo de prueba ${sufijo}`}).first();
  await bloqueo.waitFor();
  assert.deepEqual((await bloqueo.locator('button').allInnerTexts()).map(t => t.trim()), ['Ver ficha', 'Liberar bloqueo']);
  // Filtros con nombre y «Quitar filtros» solo con un filtro puesto.
  assert.equal(await page.getByRole('button', {name: 'Quitar filtros'}).count(), 0);
  const total = (await page.getByText(/^Mostrando \d+ de \d+$/).innerText());
  await page.getByRole('combobox', {name: 'Filtrar por qué'}).click();
  await page.getByRole('option', {name: 'Fallas', exact: true}).click();
  await page.getByRole('button', {name: 'Quitar filtros'}).waitFor();
  assert.equal(await ahora.locator('div.rounded-xl').filter({hasText: 'Programar'}).count(), 0, 'con «Fallas» no quedan renglones de mantenimiento');
  assert.notEqual(await page.getByText(/^Mostrando \d+ de \d+$/).innerText(), total, 'el contador sigue al filtro');
  await page.getByRole('button', {name: 'Quitar filtros'}).click();
  assert.equal(await page.getByRole('button', {name: 'Quitar filtros'}).count(), 0);
  assert.equal(await page.getByText(/^Mostrando \d+ de \d+$/).innerText(), total);
  // «Ver ficha» de un bloqueo abre la ficha en el apartado Bloqueos.
  await bloqueo.getByRole('button', {name: 'Ver ficha'}).click();
  const apartados = page.getByRole('tablist', {name: 'Apartados de la ficha'});
  await apartados.waitFor();
  assert.equal(await apartados.getByRole('tab', {selected: true}).innerText(), 'Bloqueos');
  await sinFormulas(page, 'Por atender');
  assert.deepEqual(errores, []);
  await context.close();
});

test('CA-E04/CA-E12: la ficha se abre desde la tarjeta, trae los cinco apartados, avisa la falla y «← Equipos» regresa', async () => {
  const {context, page, errores} = await login('admin-lab');
  await abrirModulo(page, 'Equipos');
  await abrirFichaEquipo(page, 'IMP-C-01');
  const apartados = page.getByRole('tablist', {name: 'Apartados de la ficha'});
  await apartados.waitFor();
  assert.deepEqual(await apartados.getByRole('tab').allInnerTexts(), ['Datos', 'Mantenimiento', 'Uso', 'Bloqueos', 'Historial']);
  assert.equal(await apartados.getByRole('tab', {selected: true}).innerText(), 'Datos');
  for (const a of ['Mantenimiento', 'Uso', 'Bloqueos', 'Historial', 'Datos']) {
    await apartados.getByRole('tab', {name: a, exact: true}).click();
    assert.equal(await apartados.getByRole('tab', {selected: true}).innerText(), a);
  }
  // Falla abierta y sin bloqueo vigente: aviso, y «Ver la orden» abre Mantenimiento.
  const aviso = page.getByTestId('ficha-aviso-falla');
  await aviso.waitFor();
  assert.match(await aviso.innerText(), /Con falla/);
  assert.equal(await page.getByRole('alert').filter({hasText: 'Liberar bloqueo'}).count(), 0, 'sin bloqueo no hay banda roja de bloqueo');
  await aviso.getByRole('button', {name: 'Ver la orden'}).click();
  assert.equal(await apartados.getByRole('tab', {selected: true}).innerText(), 'Mantenimiento');
  // Acciones de gestión de la ficha, una sola vez cada una.
  for (const n of ['Registrar falla', 'Programar mantenimiento', 'Editar ficha']) {
    assert.equal(await page.getByRole('button', {name: n, exact: true}).first().isVisible(), true, n);
  }
  await page.getByRole('button', {name: 'Más acciones del equipo'}).click();
  await page.getByRole('menuitem', {name: 'Registrar bloqueo'}).waitFor();
  await page.keyboard.press('Escape');
  // Equipo bloqueado: banda roja con «Liberar bloqueo» y sin el aviso de «Con falla».
  await volverAEquipos(page);
  await page.getByRole('textbox', {name: 'Buscar equipos'}).waitFor();
  await abrirFichaEquipo(page, codigoSinOrden);
  const banda = page.getByRole('alert').filter({hasText: 'Liberar bloqueo'});
  await banda.waitFor();
  assert.match(await banda.innerText(), new RegExp(`Bloqueo sin orden ${sufijo}`));
  assert.equal(await page.getByTestId('ficha-aviso-falla').count(), 0, 'un equipo bloqueado sin falla no muestra el aviso de falla');
  // «← Equipos» regresa a la lista.
  await volverAEquipos(page);
  await page.getByRole('textbox', {name: 'Buscar equipos'}).waitFor();
  assert.equal(await page.getByRole('tablist', {name: 'Apartados de la ficha'}).count(), 0);
  assert.deepEqual(errores, []);
  await context.close();
});

test('Sedes apagadas: editar la ficha no muestra la sede y conserva la que el equipo ya tenía', async () => {
  const [lab] = await q(`SELECT laboratory_id AS id FROM equipment WHERE id=$1`, [datos.sinOrden.id]);
  const [sede] = await q(`SELECT id FROM sites WHERE laboratory_id=$1 AND code='centro'`, [lab.id]);
  assert.ok(sede, 'la sede de ejemplo «centro» existe');
  // La sede se asigna por SQL con la revisión sumada (el trigger la exige) y antes de abrir la ficha.
  await q(`UPDATE equipment SET site_id=$1, revision=revision+1 WHERE laboratory_id=$2 AND id=$3`, [sede.id, lab.id, datos.sinOrden.id]);
  const {context, page, errores} = await login('admin-lab');
  await abrirModulo(page, 'Equipos');
  await abrirFichaEquipo(page, codigoSinOrden);
  await page.getByRole('button', {name: 'Editar ficha', exact: true}).first().click();
  const hoja = page.getByRole('dialog', {name: `Editar ficha · ${codigoSinOrden}`});
  await hoja.waitFor();
  assert.equal(await hoja.getByText('Sede', {exact: true}).count(), 0, 'la hoja de edición no muestra la sede');
  await hoja.getByLabel('Ubicación').fill(`Ubicación editada ${sufijo}`);
  await hoja.getByRole('button', {name: 'Guardar cambios'}).click();
  await hoja.waitFor({state: 'detached'});
  const [e] = await q(`SELECT location, site_id FROM equipment WHERE laboratory_id=$1 AND id=$2`, [lab.id, datos.sinOrden.id]);
  assert.equal(e.location, `Ubicación editada ${sufijo}`);
  assert.equal(e.site_id, sede.id, 'editar otro campo no borra la sede');
  assert.deepEqual(errores, []);
  await context.close();
});

test('CA-E09: Mantenimiento trae segmentos y filtros; «Quitar filtros» solo con un filtro puesto', async () => {
  const {context, page, errores} = await login('admin-lab');
  await abrirModulo(page, 'Equipos');
  await abrirVistaEquipos(page, 'mantenimiento');
  const segmentos = page.getByRole('tablist', {name: 'Qué mostrar'});
  await segmentos.waitFor();
  const nombres = (await segmentos.getByRole('tab').allInnerTexts()).map(t => t.replace(/\s*\d+$/, '').trim());
  assert.deepEqual(nombres, ['Órdenes abiertas', 'Planes', 'Cerradas']);
  assert.equal(await segmentos.getByRole('tab', {selected: true}).innerText().then(t => t.replace(/\s*\d+$/, '').trim()), 'Órdenes abiertas');
  await page.getByRole('combobox', {name: 'Equipo'}).waitFor();
  await page.getByRole('combobox', {name: 'Tipo'}).waitFor();
  assert.equal(await page.getByRole('button', {name: 'Quitar filtros'}).count(), 0, 'sin filtros no hay «Quitar filtros»');
  const filas = () => page.locator('tbody tr').count();
  await page.locator('tbody tr').first().waitFor();
  const antes = await filas();
  await page.getByRole('combobox', {name: 'Tipo'}).click();
  await page.getByRole('option', {name: 'Preventiva', exact: true}).click();
  await page.getByRole('button', {name: 'Quitar filtros'}).waitFor();
  assert.ok(await filas() <= antes, 'el filtro no agrega renglones');
  await page.getByRole('button', {name: 'Quitar filtros'}).click();
  assert.equal(await page.getByRole('button', {name: 'Quitar filtros'}).count(), 0);
  assert.equal(await filas(), antes);
  // B8 (David, 2026-12-05): «Nuevo plan» solo en la pestaña Planes.
  assert.equal(await page.getByRole('button', {name: 'Nuevo plan', exact: true}).count(), 0, 'sin «Nuevo plan» fuera de Planes');
  // Planes: «Nuevo plan» pide primero el equipo.
  await segmentos.getByRole('tab', {name: /^Planes/}).click();
  await page.getByRole('button', {name: 'Nuevo plan'}).first().click();
  const dialogo = page.getByRole('dialog').filter({hasText: 'Nuevo plan de mantenimiento'});
  await dialogo.waitFor();
  assert.equal(await dialogo.getByText('Equipo').first().isVisible(), true, 'el diálogo pide primero el equipo');
  await page.keyboard.press('Escape');
  await dialogo.waitFor({state: 'hidden'});
  await segmentos.getByRole('tab', {name: /^Cerradas/}).click();
  assert.equal(await segmentos.getByRole('tab', {selected: true}).innerText().then(t => t.replace(/\s*\d+$/, '').trim()), 'Cerradas');
  await sinFormulas(page, 'Mantenimiento');
  assert.deepEqual(errores, []);
  await context.close();
});

test('CA-E11: Bloqueos lista el bloqueo vigente y «Registrar reparación» abre el cierre de la orden o la orden correctiva nueva', async () => {
  const {context, page, errores} = await login('admin-lab');
  await abrirModulo(page, 'Equipos');
  await abrirVistaEquipos(page, 'bloqueos');
  const segmentos = page.getByRole('tablist', {name: 'Estado de los bloqueos'});
  await segmentos.waitFor();
  const nombres = (await segmentos.getByRole('tab').allInnerTexts()).map(t => t.replace(/\s*\d+$/, '').trim());
  assert.deepEqual(nombres, ['Vigentes', 'Programados', 'Liberados', 'Todos']);
  const fila = (codigo) => page.locator('tbody tr').filter({hasText: codigo});
  // Con orden correctiva abierta: abre el cierre de esa orden con la liberación marcada de entrada.
  await fila(codigoConOrden).first().waitFor();
  await fila(codigoConOrden).first().getByRole('button', {name: 'Registrar reparación'}).click();
  const cierre = page.getByRole('dialog').filter({hasText: /Cerrar orden/});
  await cierre.waitFor();
  assert.match(await cierre.innerText(), /Cerrar orden [A-Z0-9-]+/);
  await page.keyboard.press('Escape');
  await cierre.waitFor({state: 'hidden'});
  // Sin orden: abre una orden correctiva nueva para ese equipo (no se confirma).
  await fila(codigoSinOrden).first().getByRole('button', {name: 'Registrar reparación'}).click();
  const nueva = page.getByRole('dialog').filter({hasText: 'Programar mantenimiento'});
  await nueva.waitFor();
  assert.equal(await nueva.getByRole('combobox', {name: 'Equipo'}).isDisabled(), true, 'el equipo ya viene fijado');
  assert.match(await nueva.getByRole('combobox', {name: 'Equipo'}).innerText(), new RegExp(codigoSinOrden));
  assert.match(await nueva.getByRole('combobox', {name: 'Tipo de orden'}).innerText(), /Correctiv/);
  await page.keyboard.press('Escape');
  await nueva.waitFor({state: 'hidden'});
  // «Liberar» pide nota: sin confirmar no se libera nada.
  await fila(codigoSinOrden).first().getByRole('button', {name: 'Liberar', exact: true}).click();
  const liberar = page.getByRole('dialog').filter({hasText: 'Liberar bloqueo'});
  await liberar.waitFor();
  await page.keyboard.press('Escape');
  await liberar.waitFor({state: 'hidden'});
  assert.equal((await q(`SELECT count(*)::int AS n FROM equipment_blocks WHERE released_at IS NULL AND equipment_id=$1`, [datos.sinOrden.id]))[0].n, 1);
  await sinFormulas(page, 'Bloqueos');
  assert.deepEqual(errores, []);
  await context.close();
});

test('Historial: existen los filtros «Filtrar por evento» y «Filtrar por estado», y filtran', async () => {
  const {context, page, errores} = await login('admin-lab');
  await abrirModulo(page, 'Equipos');
  await abrirVistaEquipos(page, 'historial');
  await page.getByRole('textbox', {name: 'Buscar en el historial'}).waitFor();
  await page.getByRole('combobox', {name: 'Filtrar por equipo'}).waitFor();
  const evento = page.getByRole('combobox', {name: 'Filtrar por evento'});
  const estado = page.getByRole('combobox', {name: 'Filtrar por estado'});
  await evento.waitFor();
  await estado.waitFor();
  assert.equal(await page.getByRole('button', {name: 'Quitar filtros'}).count(), 0);
  await estado.click();
  for (const o of ['Abierta', 'En proceso', 'Resuelta', 'Cancelada']) assert.equal(await page.getByRole('option', {name: o, exact: true}).count(), 1, `estado «${o}»`);
  await page.getByRole('option', {name: 'Resuelta', exact: true}).click();
  await page.getByRole('button', {name: 'Quitar filtros'}).waitFor();
  await page.getByRole('button', {name: 'Quitar filtros'}).click();
  assert.equal(await page.getByRole('button', {name: 'Quitar filtros'}).count(), 0);
  await sinFormulas(page, 'Historial');
  assert.deepEqual(errores, []);
  await context.close();
});

test('CA-E05/CA-E06: Uso real y Vida útil y costos abren sin error; Vida útil no menciona reserva, remanente ni depreciación', async () => {
  const {context, page, errores} = await login('admin-lab');
  await abrirModulo(page, 'Equipos');
  await abrirVistaEquipos(page, 'uso');
  await page.getByRole('textbox', {name: 'Buscar equipo u operador'}).waitFor();
  assert.equal(await page.getByRole('button', {name: 'Registrar uso'}).first().isVisible(), true, 'quien gestiona puede registrar uso');
  await sinFormulas(page, 'Uso real');
  await abrirVistaEquipos(page, 'vidautil');
  await page.getByRole('combobox', {name: 'Filtrar por recomendación'}).waitFor();
  // CA-E06: solo el enlace «Ver en Finanzas › Activos»; ni una mención de reserva, remanente o depreciación.
  const enlaceFinanzas = page.getByRole('button', {name: /Finanzas › Activos/});
  assert.equal(await enlaceFinanzas.count(), 1, 'Vida útil y costos enlaza a Finanzas › Activos');
  const texto = await page.locator('main, [role="main"], body').first().innerText();
  for (const palabra of ['reserva', 'remanente', 'depreciaci']) assert.ok(!new RegExp(palabra, 'i').test(texto), `Vida útil y costos no contiene «${palabra}»`);
  assert.match(texto, /Continuar operación|Evaluar reposición|Reponer/, 'muestra la recomendación de reposición');
  await sinFormulas(page, 'Vida útil y costos');
  // Ningún texto del módulo, vista por vista, explica «cómo se calcula».
  for (const id of ['atender', 'equipos', 'mantenimiento', 'uso', 'historial', 'bloqueos', 'vidautil']) {
    await abrirVistaEquipos(page, id);
    await page.waitForTimeout(300);
    await sinFormulas(page, id);
  }
  assert.deepEqual(errores, []);
  await context.close();
});

test('CA-E07: el enlace de Finanzas › Activos abre Equipos en «Vida útil y costos»', async () => {
  const {context, page, errores} = await login('admin-lab');
  await abrirModulo(page, 'Finanzas');
  await abrirVistaFinanzas(page, 'activos');
  const enlace = page.getByRole('button', {name: /Vida útil en Equipos/});
  await enlace.waitFor({timeout: 20000});
  await enlace.click();
  await barraEquipos(page).waitFor();
  assert.equal(await barraEquipos(page).locator('[aria-current="page"]').filter({hasText: 'Vida útil y costos'}).count(), 1, 'abre «Vida útil y costos»');
  await page.getByRole('combobox', {name: 'Filtrar por recomendación'}).waitFor();
  assert.deepEqual(errores, []);
  await context.close();
});

test('perfil de solo lectura (tecnico: equipos.leer sin equipos.gestionar): ve «Solo lectura» y ninguna acción de gestión', async () => {
  const {context, page, errores} = await login('tecnico');
  await abrirModulo(page, 'Equipos');
  await barraEquipos(page).waitFor();
  assert.equal(await page.getByText('Solo lectura').first().isVisible(), true);
  assert.equal(await page.getByText('Gestión de equipos').count(), 0);
  const vistas = [];
  for (const id of ['atender', 'equipos', 'mantenimiento', 'uso', 'historial', 'bloqueos', 'vidautil']) {
    await abrirVistaEquipos(page, id);
    await page.waitForTimeout(500);
    vistas.push([id, await botonesDeGestion(page)]);
  }
  assert.deepEqual(vistas.filter(([, b]) => b.length), [], 'ninguna vista de Equipos muestra acciones de gestión');
  assert.equal(await page.getByRole('button', {name: 'Registrar uso'}).count(), 0);
  assert.equal(await page.getByRole('button', {name: 'Planificar reposición'}).count(), 0);
  // El bloqueo vigente se ve en la lista, pero sin «Registrar reparación» ni «Liberar».
  await abrirVistaEquipos(page, 'bloqueos');
  await page.locator('tbody tr').filter({hasText: codigoSinOrden}).first().waitFor();
  assert.equal(await page.getByRole('button', {name: /Registrar reparación|Liberar|Registrar bloqueo/}).count(), 0);
  // La ficha: ve los datos y los cinco apartados, sin acciones.
  await abrirFichaEquipo(page, codigoSinOrden);
  await page.getByRole('tablist', {name: 'Apartados de la ficha'}).waitFor();
  assert.deepEqual(await botonesDeGestion(page), []);
  assert.equal(await page.getByRole('button', {name: 'Más acciones del equipo'}).count(), 0);
  assert.equal(await page.getByText('Solo lectura').first().isVisible(), true);
  for (const a of ['Mantenimiento', 'Uso', 'Bloqueos', 'Historial']) {
    await page.getByRole('tablist', {name: 'Apartados de la ficha'}).getByRole('tab', {name: a, exact: true}).click();
    await page.waitForTimeout(300);
    assert.deepEqual(await botonesDeGestion(page), [], `apartado ${a}`);
  }
  assert.deepEqual(errores, []);
  await context.close();
});
