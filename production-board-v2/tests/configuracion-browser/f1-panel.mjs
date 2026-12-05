// SPEC-CONFIGURACION (David, 2026-12-04) · panel lateral y página de Configuración: lo que ya NO aparece (CA-C01, CA-C04,
// CA-C05) y el comportamiento nuevo: bloques plegables con aria-expanded (CA-C02), orden alfabético del menú y de los chips de
// cada grupo (CA-C03) y «← Órdenes» al principio del menú, que regresa (RC-10).
import assert from 'node:assert/strict';
import { chromium, abrir, irA, shot, abrirPlegable, etiquetasMenu, alfabetico } from './pw.mjs';
import { abrirModulo } from '../_modulos.mjs';
const browser = await chromium.launch({ headless: true });
const ok = (m) => console.log(`✔ ${m}`);
const GRUPOS = ['cuenta', 'acceso', 'catalogos', 'operacion', 'gobierno'];
try {
  const { page, errores } = await abrir(browser, 'admin-lab');
  await abrirModulo(page, 'Configuración');
  await page.getByRole('heading', { name: 'Mi cuenta', level: 2 }).waitFor();
  const panel = page.getByTestId('panel-configuracion');
  await page.getByTestId('cfg-panel-navegacion').waitFor();

  // CA-C08 (D-C7): Catálogos técnicos ya no ofrece «Materiales»; razón social y RFC llevan «Sin efecto todavía».
  await irA(page, 'Catálogos técnicos');
  await page.getByRole('heading', { name: 'Catálogos técnicos', level: 2 }).waitFor();
  await page.getByRole('region', { name: 'Colores dentales' }).waitFor();
  assert.equal(await page.getByRole('region', { name: 'Materiales' }).count(), 0, 'sin la sección «Materiales» en Catálogos técnicos');
  await irA(page, 'Laboratorio');
  const generales = page.getByRole('region', { name: 'Datos generales' });
  await generales.getByLabel('Nombre del laboratorio').waitFor();
  for (const campo of ['Razón social', 'RFC']) {
    const fila = generales.locator('div.border-b', { has: page.getByText(campo, { exact: true }) }).first();
    assert.equal(await fila.getByText('Sin efecto todavía').count(), 1, `«${campo}» lleva la insignia «Sin efecto todavía»`);
  }
  ok('CA-C08: sin «Materiales» en Catálogos técnicos; razón social y RFC con «Sin efecto todavía»');
  await irA(page, 'Mi cuenta');

  // 1. Lo que David pidió quitar ya no aparece (D-C1, D-C4, D-C5; RC-01, RC-03, RC-10, RC-12, RC-13, RC-20).
  assert.equal(await page.getByRole('group', { name: 'Métricas de configuración' }).count(), 0);
  for (const t of ['Centro de control', 'Categorías visibles', 'Usuarios activos', 'Roles', 'Sedes activas', 'Secciones que puedes editar', 'Tu acceso', 'Entorno']) {
    assert.equal(await panel.getByText(t, { exact: true }).count(), 0, `el panel ya no muestra «${t}»`);
  }
  for (const t of ['Puedes modificar la configuración', 'Puedes modificar lo de tu área', 'Cambios guardados en el servidor, versionados y auditados',
    'Parámetros, reglas y catálogos del sistema', 'Cada cambio se valida y autoriza en el servidor']) {
    assert.equal(await page.getByText(t).count(), 0, `la página ya no muestra «${t}»`);
  }
  assert.equal(await page.getByText(/^Lo aplica /).count(), 0, 'sin la línea «Lo aplica…»');
  const h1 = page.getByRole('heading', { name: 'Configuración', level: 1 });
  assert.equal(await h1.count(), 1);
  assert.match((await h1.getAttribute('class')) ?? '', /sr-only/, 'el único h1 es solo para lectores de pantalla');
  assert.equal(await page.getByText('Solo lectura: puedes consultar la configuración, pero no modificarla.').count(), 0, 'admin edita: sin aviso de solo lectura');
  const categorias = await etiquetasMenu(page);
  for (const c of ['Alertas de cartera', 'Facturación', 'Acciones peligrosas']) {
    assert.equal(await page.getByRole('region', { name: c }).count(), 0, `la sección «${c}» se retiró`);
  }
  for (const c of categorias) {
    await irA(page, c);
    await page.getByRole('heading', { name: c, level: 2 }).waitFor();
    for (const t of ['Alertas de cartera', 'Acciones peligrosas', 'Facturación']) assert.equal(await page.getByRole('region', { name: t }).count(), 0, `«${t}» no está en «${c}»`);
    assert.equal(await page.getByText(/^Lo aplica /).count(), 0, `sin «Lo aplica…» en «${c}»`);
  }
  await irA(page, 'Mi cuenta');
  ok(`sin «Centro de control», cifras, «Tu acceso», «Entorno», encabezado, insignia de permiso, nota final ni «Lo aplica…» (${categorias.length} categorías recorridas); h1 solo para lectores de pantalla`);

  // 2. Plegables (D-C2; RC-02): estado inicial, aria-expanded y contenido montado solo abierto.
  const estadoInicial = { 'cfg-panel-navegacion': 'si', 'cfg-panel-estado': 'no', 'cfg-panel-auditoria': 'no' };
  for (const g of GRUPOS) estadoInicial[`cfg-panel-grupo-${g}`] = 'si';
  for (const [id, abierto] of Object.entries(estadoInicial)) {
    const sec = page.getByTestId(id);
    assert.equal(await sec.getAttribute('data-abierto'), abierto, `${id}: estado inicial`);
    assert.equal(await sec.locator(':scope > button').getAttribute('aria-expanded'), abierto === 'si' ? 'true' : 'false', `${id}: aria-expanded inicial`);
  }
  const recientes = page.getByTestId('cfg-panel-recientes');
  if (await recientes.count()) assert.equal(await recientes.getAttribute('data-abierto'), 'no', 'recientes cerrado al inicio');
  assert.equal(await page.getByText(/^\d+ de \d+ secciones configuradas\.$/).count(), 0, 'cerrado: el contenido de «Estado de la configuración» no se monta');
  const plegables = ['cfg-panel-estado', 'cfg-panel-auditoria', ...(await recientes.count() ? ['cfg-panel-recientes'] : [])];
  for (const id of plegables) {
    const sec = await abrirPlegable(page, id);
    assert.equal(await sec.locator(':scope > button').getAttribute('aria-expanded'), 'true', `${id}: abierto`);
    await sec.locator(':scope > button').click();
    assert.equal(await sec.locator(':scope > button').getAttribute('aria-expanded'), 'false', `${id}: se cierra`);
    assert.equal(await sec.getAttribute('data-abierto'), 'no');
  }
  const estado = await abrirPlegable(page, 'cfg-panel-estado');
  await estado.getByText(/^\d+ de \d+ secciones configuradas\.$/).waitFor();
  await estado.locator(':scope > button').click();
  assert.equal(await page.getByText(/^\d+ de \d+ secciones configuradas\.$/).count(), 0, 'al cerrar se desmonta el contenido');
  // Cada grupo y «Navegación rápida» se pliegan y despliegan; al cerrar el grupo sus categorías desaparecen.
  const grupo = page.getByTestId('cfg-panel-grupo-cuenta');
  await grupo.locator(':scope > button').click();
  assert.equal(await grupo.locator(':scope > button').getAttribute('aria-expanded'), 'false');
  assert.equal(await grupo.getByRole('button', { name: 'Laboratorio', exact: true }).count(), 0, 'grupo cerrado: sin sus categorías');
  await grupo.locator(':scope > button').click();
  await grupo.getByRole('button', { name: 'Laboratorio', exact: true }).waitFor();
  const nav = page.getByTestId('cfg-panel-navegacion');
  await nav.locator(':scope > button').click();
  assert.equal(await nav.locator(':scope > button').getAttribute('aria-expanded'), 'false');
  assert.equal(await page.getByTestId('cfg-panel-grupo-cuenta').count(), 0, '«Navegación rápida» cerrada: sin grupos');
  await nav.locator(':scope > button').click();
  await page.getByTestId('cfg-panel-grupo-cuenta').waitFor();
  ok('plegables: «Navegación rápida», sus grupos, «Estado de la configuración» y los bloques de cambios abren y cierran con aria-expanded y solo montan su contenido abiertos');

  // 3. Orden alfabético (D-C3; RC-02, RC-11): menú, menú al buscar y chips de cada grupo.
  assert.ok(categorias.length >= 17);
  assert.deepEqual(categorias, alfabetico(categorias), 'el menú de categorías va en orden alfabético');
  await page.getByPlaceholder('Buscar configuración…').fill('a');
  const filtradas = await etiquetasMenu(page);
  assert.ok(filtradas.length > 1);
  assert.deepEqual(filtradas, alfabetico(filtradas), 'también al buscar');
  await page.getByPlaceholder('Buscar configuración…').fill('');
  assert.deepEqual(await etiquetasMenu(page), categorias);
  for (const g of GRUPOS) {
    const chips = await page.getByTestId(`cfg-panel-grupo-${g}`).locator(':scope > div').getByRole('button').allInnerTexts();
    assert.ok(chips.length > 0, g);
    assert.deepEqual(chips, alfabetico(chips), `chips del grupo ${g} en orden alfabético`);
    for (const c of chips) assert.ok(categorias.includes(c), `«${c}» es una categoría del menú`);
  }
  // El chip lleva a su categoría.
  await page.getByTestId('cfg-panel-grupo-cuenta').getByRole('button', { name: 'Laboratorio', exact: true }).click();
  await page.getByRole('heading', { name: 'Laboratorio', level: 2 }).waitFor();
  ok('orden alfabético: menú (también al buscar) y chips de cada grupo en orden de localeCompare(es); el chip navega a su categoría');

  // 4. «← Órdenes» arriba del menú y regresa (RC-10).
  const volver = page.getByTestId('modulo-volver');
  await volver.waitFor();
  assert.equal((await volver.innerText()).trim(), 'Órdenes');
  const posiciones = await page.evaluate(() => {
    const v = document.querySelector('[data-testid="modulo-volver"]');
    const buscador = document.querySelector('input[placeholder="Buscar configuración…"]');
    const menu = document.querySelector('nav[aria-label="Categorías de configuración"]');
    const antes = (a, b) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    return { buscador: antes(v, buscador), menu: antes(v, menu) };
  });
  assert.deepEqual(posiciones, { buscador: true, menu: true }, '«← Órdenes» va antes del buscador y del menú');
  await shot(page, 'f1-panel');
  await volver.click();
  await page.getByTestId('modulo-volver').waitFor({ state: 'detached' });
  await page.getByRole('navigation', { name: 'Categorías de configuración' }).waitFor({ state: 'detached' });
  ok('«← Órdenes» está arriba del menú de categorías y regresa a Órdenes');

  // 5. Pantalla angosta (390×844): la barra móvil ofrece «Volver a Órdenes» y regresa igual que `modulo-volver` (RC-10, R2).
  const m = await abrir(browser, 'admin-lab', { width: 390, height: 844 });
  await abrirModulo(m.page, 'Configuración');
  await m.page.getByRole('heading', { name: 'Mi cuenta', level: 2 }).waitFor();
  const volverMovil = m.page.getByRole('button', { name: 'Volver a Órdenes' });
  await volverMovil.waitFor();
  assert.equal(await volverMovil.isVisible(), true, 'el botón de la barra móvil se ve');
  assert.equal(await m.page.getByTestId('modulo-volver').isVisible(), false, 'el «← Órdenes» del menú de escritorio no se ve en pantalla angosta');
  await volverMovil.click();
  await volverMovil.waitFor({ state: 'detached' });
  await m.page.getByRole('button', { name: 'Categorías', exact: true }).waitFor({ state: 'detached' });
  ok('móvil (390 px): «Volver a Órdenes» en la barra regresa al módulo');
  console.log('errores de página:', errores.filter((e) => !e.includes('401')).join('\n') || 'ninguno');
} finally { await browser.close(); }
