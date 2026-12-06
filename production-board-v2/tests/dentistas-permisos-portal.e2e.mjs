// Dentistas › «Permisos del portal de la clínica» (PortalConfigDialog, components/dentistas/Dialogos.jsx). Cerrar el diálogo
// por cualquier vía no tumba el portal, desde sus dos entradas (ficha de la clínica y vista previa del portal); al reabrirlo
// carga datos frescos, y Guardar sigue avisando «Permisos del portal guardados».
// Solo con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso dentistas_permisos -- node --test tests/dentistas-permisos-portal.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {esperarModulo} from './_modulos.mjs';
import {owner, config} from '../apps/api/test-erp/helpers.js';
import {PASSWORD_SINTETICA} from '../apps/api/src/semillas/identidades.js';

const env = process.env;
if (!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME || '')) throw new Error('Exige ERP_DB_NAME=innovatech_erp_local_test_<caso>.');
if (!/^302[1-9]$/.test(env.ERP_WEB_PORT ?? '')) throw new Error('Exige ERP_WEB_PORT 3021–3029 (la web del arnés aislado).');
const BASE = `http://127.0.0.1:${env.ERP_WEB_PORT}`;
const OIDC_PORT = String(env.ERP_OIDC_PORT || 58091);
const TITULO = 'Permisos del portal de la clínica';
const ESTADO_CUENTA = 'Estado de cuenta (saldo con laboratorio)';

let browser;
before(async () => {
  browser = await chromium.launch();
});
after(async () => {await browser?.close(); await owner.end?.().catch(() => {});});

async function sesion() {
  const context = await browser.newContext({viewport: {width: 1500, height: 950}, locale: 'es-MX'});
  const page = await context.newPage();
  const errores = [];
  page.on('pageerror', e => errores.push(e.message));
  await page.goto(`${BASE}/`);
  await page.getByRole('button', {name: 'Iniciar sesión'}).click();
  await page.waitForURL(u => new URL(u).port === OIDC_PORT);
  await page.fill('#username', 'admin-lab');
  await page.fill('#password', PASSWORD_SINTETICA);
  await page.click('#kc-login');
  await page.waitForURL(u => u.toString().startsWith(BASE));
  await page.goto(`${BASE}/?modulo=dentistas&pestana=clinicas`);
  return {context, page, errores};
}

async function abrirCambiar(portal) {
  await portal.getByTestId('portal-que-ve').click();
  await portal.page().getByTestId('portal-que-ve-cambiar').click();
}

// Abre el diálogo desde una de sus dos entradas y espera el formulario cargado. Devuelve el contenedor desde el que se abrió.
async function abrir(page, entrada) {
  const tarjeta = page.locator('div[role="button"]').filter({has: page.getByRole('button', {name: 'Abrir portal'})}).first();
  await tarjeta.waitFor({timeout: 30000});
  let contenedor;
  if (entrada === 'ficha') {
    await tarjeta.click();
    // Paneles Fase 4: el panel angosto solo trae lo esencial; «Cuenta matriz» vive en la página completa de la clínica.
    await page.getByRole('dialog', {name: 'Ficha de clínica'}).getByTestId('detalle-completo').click();
    contenedor = page.getByTestId('ficha-clinica-pagina');
    await contenedor.getByRole('tab', {name: 'Cuenta matriz'}).click();
    const matriz = contenedor.getByTestId('ficha-seccion-matriz');
    await matriz.waitFor();
    await matriz.getByRole('button', {name: 'Qué ve la clínica'}).click();
  } else {
    await tarjeta.getByRole('button', {name: 'Abrir portal'}).click();
    contenedor = page.getByRole('dialog', {name: 'Vista previa del portal de la clínica'});
    // SPEC-DENTISTAS: «Permisos» pasó al botón «Qué ve la clínica» › «Cambiar» (antes pestaña Permisos › «Editar permisos»).
    await abrirCambiar(contenedor);
  }
  const dlg = page.getByRole('dialog', {name: TITULO});
  await dlg.getByText(ESTADO_CUENTA).waitFor();
  return {contenedor, dlg};
}
const interruptor = dlg => dlg.locator('label').filter({hasText: ESTADO_CUENTA}).getByRole('switch');

async function cerrar(page, dlg, via) {
  if (via === 'clic fuera') await page.mouse.click(8, 470);
  else if (via === 'Esc') await page.keyboard.press('Escape');
  else if (via === 'Cancelar') await dlg.getByRole('button', {name: 'Cancelar'}).click();
  else if (via === 'Guardar') {
    await interruptor(dlg).click();
    await dlg.getByRole('button', {name: 'Guardar'}).click();
    await page.getByText('Permisos del portal guardados').first().waitFor();
  }
}

async function comprobarCerrado(page, dlg, contenedor, errores) {
  await dlg.waitFor({state: 'hidden', timeout: 10000});
  await page.waitForTimeout(800);
  assert.equal(await page.getByText('Unexpected Application Error').count(), 0, 'el portal no se cae');
  assert.deepEqual(errores, [], 'sin errores de la página');
  if (await contenedor.isVisible()) return; // el clic fuera cierra también el contenedor (es otro modal): basta con que el portal siga en pie
  await esperarModulo(page, 'Dentistas');
}

for (const entrada of ['ficha', 'vista previa']) {
  for (const via of ['clic fuera', 'Esc', 'Cancelar', 'Guardar']) {
    test(`desde ${entrada === 'ficha' ? 'la ficha de la clínica' : '«Vista previa del portal»'}, cerrar con ${via} no tumba el portal`, {timeout: 120000}, async () => {
      const {context, page, errores} = await sesion();
      try {
        const {contenedor, dlg} = await abrir(page, entrada);
        await cerrar(page, dlg, via);
        await comprobarCerrado(page, dlg, contenedor, errores);
      } finally {await context.close();}
    });
  }
}

test('al reabrir carga datos frescos: lo cambiado sin guardar no reaparece y lo guardado sí', {timeout: 120000}, async () => {
  const {context, page, errores} = await sesion();
  try {
    let {dlg} = await abrir(page, 'vista previa');
    const inicial = await interruptor(dlg).getAttribute('aria-checked');
    await interruptor(dlg).click();
    assert.notEqual(await interruptor(dlg).getAttribute('aria-checked'), inicial);
    await page.keyboard.press('Escape');
    await dlg.waitFor({state: 'hidden'});
    const portal = page.getByRole('dialog', {name: 'Vista previa del portal de la clínica'});
    await abrirCambiar(portal);
    dlg = page.getByRole('dialog', {name: TITULO});
    await dlg.getByText(ESTADO_CUENTA).waitFor();
    assert.equal(await interruptor(dlg).getAttribute('aria-checked'), inicial, 'lo no guardado no reaparece');
    // Se cambia y se guarda: la reapertura muestra lo guardado.
    await interruptor(dlg).click();
    await dlg.getByRole('button', {name: 'Guardar'}).click();
    await page.getByText('Permisos del portal guardados').first().waitFor();
    await dlg.waitFor({state: 'hidden'});
    await abrirCambiar(portal);
    await dlg.getByText(ESTADO_CUENTA).waitFor();
    assert.notEqual(await interruptor(dlg).getAttribute('aria-checked'), inicial, 'lo guardado sí aparece');
    assert.deepEqual(errores, []);
  } finally {await context.close();}
});
