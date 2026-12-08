// Auditoría de UX A3 (2026-12-05) · las barras de pestañas de módulo miden su ancho y mandan a «Más» lo que no cabe
// (components/ui/barra-pestanas.jsx), como la barra principal. A 1012 px, en Finanzas e Inventarios:
//  · la barra no se desplaza (scrollWidth <= clientWidth) y «Más» está visible;
//  · abrir una vista que quedó en «Más» muestra su nombre en el botón «Más» (aria-current) y no reordena las visibles.
// A 1444 px, Finanzas se ve como antes: cinco vistas principales y el resto en «Más».
// Solo lectura. Con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso <c> --web 3026 --api 3126 -- node --test --test-concurrency=1 tests/erp-barras-modulo.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {chromium, firefox} from 'playwright';
import {abrirModulo, abrirVistaFinanzas} from './_modulos.mjs';

if (!/^302[1-9]$/.test(process.env.ERP_WEB_PORT ?? '')) {
  throw new Error('Exige ERP_WEB_PORT 3021–3029 (la web del arnés aislado); 3020 es la aplicación de trabajo.');
}
const BASE = `http://127.0.0.1:${process.env.ERP_WEB_PORT}`;
const OIDC_PORT = String(process.env.ERP_OIDC_PORT || 58091);
const MOTOR = process.env.NAVEGADOR === 'firefox' ? firefox : chromium;
let browser;
before(async () => {browser = await MOTOR.launch();});
after(async () => {await browser?.close();});

async function login(usuario, viewport) {
  const context = await browser.newContext({viewport, locale: 'es-MX'});
  const page = await context.newPage();
  const errores = [];
  page.on('pageerror', e => errores.push(String(e)));
  await page.goto(BASE);
  await page.getByRole('button', {name: 'Iniciar sesión'}).click();
  await page.waitForURL(u => new URL(u).port === OIDC_PORT);
  await page.fill('#username', usuario);
  await page.fill('#password', 'Sintetico-local-123!');
  await page.click('#kc-login');
  await page.waitForURL(u => u.toString().startsWith(BASE));
  await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
  return {context, page, errores};
}

// Pestañas de la barra (no las del menú «Más») con su testid, en el orden en que se ven.
const visibles = (barra, prefijo) => barra.locator(`nav > button[data-testid^="${prefijo}"]`).evaluateAll((els) => els.map((e) => e.dataset.testid));
const sinDesplazamiento = (barra) => barra.locator('nav').evaluate((el) => el.scrollWidth <= el.clientWidth);

// Primera vista fija de «Más» que ve la sesión (no principal): su clave y su rótulo, leídos del menú (que queda en el documento).
const primeraDeMas = async (barra, prefijo, principales) => barra.locator(`nav [role="menuitem"][data-testid^="${prefijo}"]`).evaluateAll(
  (els, [pre, prin]) => els.map((e) => ({clave: e.dataset.testid.slice(pre.length), etiqueta: e.textContent.trim()})).find((v) => !prin.includes(v.clave)), [prefijo, principales]);

const CASOS = [
  {modulo: 'Finanzas', barra: 'barra-pestanas-finanzas', prefijo: 'fin-tab-', mas: 'finanzas-mas',
    principales: ['cxc', 'pagos', 'estados', 'compras', 'rentabilidad']},
  {modulo: 'Inventarios', barra: 'barra-pestanas-inventarios', prefijo: 'inv-tab-', mas: 'inventarios-mas',
    principales: ['existencias', 'recepcion', 'consumo', 'compras', 'conteos']},
];

for (const c of CASOS) {
  test(`A3 · 1012 px: la barra de ${c.modulo} no se desplaza, «Más» se ve y la vista de «Más» no reordena las visibles`, async () => {
    const s = await login('admin-lab', {width: 1012, height: 768});
    await abrirModulo(s.page, c.modulo);
    const barra = s.page.getByTestId(c.barra);
    await barra.waitFor({timeout: 30000});
    await s.page.getByTestId(c.mas).waitFor({state: 'visible'});
    await s.page.waitForTimeout(400);
    assert.equal(await sinDesplazamiento(barra), true, `la barra de ${c.modulo} no se desplaza a 1012 px`);
    assert.equal(await s.page.getByTestId(c.mas).isVisible(), true, '«Más» queda visible');
    const antes = await visibles(barra, c.prefijo);
    assert.ok(antes.length >= 1, 'queda al menos una pestaña visible');
    // Lo visible es un prefijo del orden de PRINCIPALES: nunca se reordena.
    assert.deepEqual(antes, c.principales.slice(0, antes.length).map((k) => `${c.prefijo}${k}`), 'las visibles siguen el orden fijo');
    // Una vista fija de «Más» y, si alguna principal quedó fuera por falta de ancho, también la última de ellas.
    const fuera = c.principales.filter((k) => !antes.includes(`${c.prefijo}${k}`));
    const fija = await primeraDeMas(barra, c.prefijo, c.principales);
    assert.ok(fija, 'hay una vista fija en «Más»');
    for (const clave of [fija.clave, ...(fuera.length ? [fuera[fuera.length - 1]] : [])]) {
      await s.page.getByTestId(c.mas).click();
      await barra.getByTestId(`${c.prefijo}${clave}`).click();
      await s.page.waitForTimeout(300);
      const boton = s.page.getByTestId(c.mas);
      assert.equal(await boton.getAttribute('aria-current'), 'page', `«Más» marca la vista ${clave} como actual`);
      const texto = (await boton.textContent()).trim();
      assert.notEqual(texto, 'Más', 'el botón muestra el nombre de la vista abierta');
      if (clave === fija.clave) assert.ok(texto.startsWith(fija.etiqueta), `el botón dice «${fija.etiqueta}» (dice «${texto}»)`);
      // El nombre de la vista en «Más» ensancha el botón: si hace falta lugar, sale la última visible (por el final), nunca se reordena.
      const despues = await visibles(barra, c.prefijo);
      assert.deepEqual(despues, antes.slice(0, despues.length), 'abrir una vista de «Más» no reordena las visibles');
      assert.ok(despues.length >= antes.length - 2, 'a lo más salen las últimas por el ancho del nombre');
      assert.equal(await sinDesplazamiento(barra), true, 'sigue sin desplazarse con el nombre en «Más»');
    }
    assert.deepEqual(s.errores, []);
    await s.context.close();
  });
}

test('A3 · 1444 px: Finanzas se ve como antes (cinco vistas y el resto en «Más»)', async () => {
  const s = await login('admin-lab', {width: 1444, height: 900});
  await abrirModulo(s.page, 'Finanzas');
  const barra = s.page.getByTestId('barra-pestanas-finanzas');
  await barra.waitFor({timeout: 30000});
  await s.page.getByTestId('finanzas-mas').waitFor({state: 'visible'});
  await s.page.waitForTimeout(400);
  const cinco = ['cxc', 'pagos', 'estados', 'compras', 'rentabilidad'].map((k) => `fin-tab-${k}`);
  assert.deepEqual(await visibles(barra, 'fin-tab-'), cinco);
  assert.equal((await s.page.getByTestId('finanzas-mas').textContent()).trim(), 'Más');
  assert.equal(await sinDesplazamiento(barra), true);
  const fija = await primeraDeMas(barra, 'fin-tab-', ['cxc', 'pagos', 'estados', 'compras', 'rentabilidad']);
  await abrirVistaFinanzas(s.page, fija.clave);
  assert.ok((await s.page.getByTestId('finanzas-mas').textContent()).trim().startsWith(fija.etiqueta));
  assert.deepEqual(await visibles(barra, 'fin-tab-'), cinco, 'orden fijo');
  assert.deepEqual(s.errores, []);
  await s.context.close();
});
