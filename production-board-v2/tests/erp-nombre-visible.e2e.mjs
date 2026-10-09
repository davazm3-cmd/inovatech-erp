// SEG-12 (H-75) con la clave normalizada de la 064 (revisión de la etapa 3 del 2026-10-06, R10 y R29), en el navegador:
// en Mi cuenta, el nombre visible de otro usuario activo escrito con espacios duros o con sus letras acentuadas descompuestas
// no se guarda y la pantalla dice por qué («… o uno que se ve igual»); un nombre hecho solo de un carácter invisible tampoco
// («… solo espacios o caracteres invisibles»). El nombre de la cuenta no cambia. Keycloak de desarrollo y API del arnés.
// Los caracteres especiales se arman por su código: ninguno aparece tal cual en este archivo.
// Solo con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso nombre_visible --web 3026 --api 3126 -- node --test tests/erp-nombre-visible.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {chromium} from 'playwright';

const env = process.env;
const DB = env.ERP_DB_NAME || '';
if (!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(DB)) throw new Error('Exige ERP_DB_NAME=innovatech_erp_local_test_<caso> (nunca la base de trabajo).');
if (!/^302[1-9]$/.test(env.ERP_WEB_PORT ?? '')) throw new Error('Exige ERP_WEB_PORT 3021–3029 (la web del arnés aislado).');
const BASE = `http://127.0.0.1:${env.ERP_WEB_PORT}`;
const OIDC_PORT = String(env.ERP_OIDC_PORT || 58091);
const db = new pg.Pool({host: '127.0.0.1', port: Number(env.ERP_DB_PORT || 55441), database: DB, user: 'innovatech_owner', password: 'innovatech_local_owner', max: 2});
const nombre = async id => (await db.query('SELECT display_name FROM users WHERE id=$1', [id])).rows[0].display_name;
const TECNICO = 'a0000000-0000-4000-8000-000000000003', RECEPCION = 'a0000000-0000-4000-8000-000000000009';
const NBSP = String.fromCodePoint(0xa0), ZWSP = String.fromCodePoint(0x200b);
let browser;
before(async () => {browser = await chromium.launch();});
after(async () => {await browser?.close(); await db.end();});

test('Mi cuenta: el nombre de otra persona escrito de otra forma que se ve igual, o un nombre invisible, no se guarda y la pantalla dice por qué', {timeout: 300000}, async () => {
  const propio = await nombre(TECNICO), ajeno = await nombre(RECEPCION);
  const context = await browser.newContext({viewport: {width: 1440, height: 950}, locale: 'es-MX'});
  const page = await context.newPage();
  const errores = [];
  page.on('pageerror', e => errores.push(e.message));
  await page.goto(`${BASE}/`);
  await page.getByRole('button', {name: 'Iniciar sesión'}).click();
  await page.waitForURL(u => new URL(u).port === OIDC_PORT);
  await page.fill('#username', 'tecnico');
  await page.fill('#password', 'Sintetico-local-123!');
  await page.click('#kc-login');
  await page.waitForURL(u => u.toString().startsWith(BASE));
  await page.getByRole('button', {name: 'Cuenta', exact: true}).click();
  await page.getByRole('menuitem', {name: 'Mi cuenta'}).click();
  await page.getByRole('heading', {name: 'Mi cuenta', level: 1}).waitFor();
  const campo = page.getByLabel('Nombre visible');
  await campo.waitFor();
  assert.equal(await campo.inputValue(), propio);

  // Cada intento espera su propia respuesta del servidor antes de leer el aviso (el anterior se borra al volver a guardar).
  const intentar = async (texto, estado, esperado) => {
    await campo.fill(texto);
    const [respuesta] = await Promise.all([
      page.waitForResponse(r => new URL(r.url()).pathname === '/api/v1/cuenta/perfil' && r.request().method() === 'POST'),
      page.getByRole('button', {name: 'Guardar perfil'}).click(),
    ]);
    assert.equal(respuesta.status(), estado, texto);
    await page.getByText(esperado).waitFor({timeout: 15000});
    // AUD-123: el aviso dice el motivo sin el código técnico del servidor (NOMBRE_EN_USO, DATOS_INVALIDOS).
    assert.doesNotMatch(await page.locator('body').innerText(), /NOMBRE_EN_USO|DATOS_INVALIDOS/);
  };
  await intentar(ajeno.replaceAll(' ', NBSP), 409, /^Otro usuario activo ya usa ese nombre visible o uno que se ve igual/);
  await intentar(ajeno.normalize('NFD'), 409, /^Otro usuario activo ya usa ese nombre visible o uno que se ve igual/);
  await intentar(ZWSP, 422, /^El nombre visible no puede ser solo espacios o caracteres invisibles/);
  assert.equal(await nombre(TECNICO), propio, 'el nombre de la cuenta no cambió');
  assert.deepEqual(errores, [], `errores de página: ${errores.join(' | ')}`);
  await context.close();
});
