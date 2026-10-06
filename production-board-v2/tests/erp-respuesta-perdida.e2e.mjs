// H-01 (auditoría técnica del 2026-10-06: ARQ-02, TRX-02, UX-01, UX-02): respuesta perdida después del COMMIT. El servidor
// registra el alta, pero la respuesta no llega al navegador (red, proxy). La pantalla debe avisar que el resultado es
// incierto (no «sin conexión») y, al reintentar desde el mismo formulario, que sigue abierto, el navegador debe reenviar
// la MISMA clave de idempotencia: el servidor reproduce el acuse y queda exactamente UN registro. Tres altas sin clave
// natural: Logística › Caja (efectivo en custodia), Equipos › Uso real (horas y ciclos) y Producción › No conformidades.
// Se simula con `page.route`: el primer POST se entrega al servidor (`route.fetch()`) y su respuesta se descarta
// (`route.abort('failed')`); el reintento pasa normal.
// MODIFICA datos: solo contra una base de PRUEBA, con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso respuesta_perdida --web 3024 --api 3124 -- node --test --test-concurrency=1 tests/erp-respuesta-perdida.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {chromium} from 'playwright';

const env = process.env;
const DB = env.ERP_DB_NAME || '';
if (!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(DB)) {
  throw new Error('Esta suite modifica datos: exige ERP_DB_NAME=innovatech_erp_local_test_<caso> (nunca la base de trabajo).');
}
if (!/^302[1-9]$/.test(env.ERP_WEB_PORT ?? '')) {
  throw new Error('Esta suite escribe datos: exige ERP_WEB_PORT 3021–3029 (la web del arnés aislado). 3020 es la aplicación de trabajo: su interfaz escribiría en la base de trabajo.');
}
const BASE = `http://127.0.0.1:${env.ERP_WEB_PORT}`;
const OIDC_PORT = String(env.ERP_OIDC_PORT || 58091);
const db = new pg.Pool({host: '127.0.0.1', port: Number(env.ERP_DB_PORT || 55441), database: DB, user: 'innovatech_owner', password: 'innovatech_local_owner', max: 2});
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const contar = async (sql, params) => (await q(sql, params))[0].n;
const tag = randomUUID().slice(0, 8).toUpperCase();
const AVISO_INCIERTO = 'No se pudo confirmar si se guardó. Vuelve a intentarlo con los mismos datos: no se duplicará.';
let browser;
before(async () => {browser = await chromium.launch();});
after(async () => {await browser?.close(); await db.end();});

async function login(usuario) {
  const context = await browser.newContext({viewport: {width: 1500, height: 950}, locale: 'es-MX'});
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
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

// El primer POST que coincide llega al servidor y confirma, pero su respuesta se pierde; los siguientes pasan normal.
// Devuelve las claves de idempotencia enviadas y el estado con que respondió el servidor al primero.
async function perderPrimeraRespuesta(page, patron) {
  const r = {claves: [], estadoServidor: null};
  await page.route(patron, async (route) => {
    const req = route.request();
    if (req.method() !== 'POST') return route.continue();
    r.claves.push(req.headers()['idempotency-key']);
    if (r.claves.length > 1) return route.continue();
    const respuesta = await route.fetch();
    r.estadoServidor = respuesta.status();
    return route.abort('failed');
  });
  return r;
}
const avisos = (page, texto) => page.locator('[data-sonner-toast]').filter({hasText: texto});

// Comprobación común: tras la respuesta perdida, el aviso incierto está a la vista, el formulario sigue abierto y el
// servidor ya tiene el registro; el reintento usa la misma clave, cierra el formulario y no agrega otro registro.
async function reintentarSinDuplicar({page, dialogo, boton, perdida, registros, exito}) {
  await boton.click();
  await avisos(page, AVISO_INCIERTO).first().waitFor();
  assert.equal(await avisos(page, 'No se pudo conectar con el servidor local').count(), 0, 'el aviso no dice «sin conexión»');
  assert.equal(perdida.estadoServidor, 201, 'el servidor confirmó el primer envío');
  assert.equal(await registros(), 1, 'el servidor registró el alta aunque la respuesta se perdió');
  assert.ok(await dialogo.isVisible(), 'el formulario sigue abierto con los mismos datos');

  await boton.click();
  await avisos(page, exito).first().waitFor();
  await dialogo.waitFor({state: 'hidden'});
  assert.equal(perdida.claves.length, 2);
  assert.equal(perdida.claves[0], perdida.claves[1], 'el reintento reenvía la misma clave de operación');
  assert.equal(await registros(), 1, 'un solo registro tras el reintento');
}

test('Logística › Caja: registrar efectivo con la respuesta perdida deja una sola custodia', {timeout: 120000}, async () => {
  const recibo = `H01-${tag}`;
  const {context, page, errores} = await login('logistica');
  try {
    await page.getByRole('navigation', {name: 'Módulos principales'}).getByRole('button', {name: 'Logística', exact: true}).click();
    await page.getByTestId('tab-caja').click();
    await page.getByTestId('registrar-efectivo').click();
    const dialogo = page.getByRole('dialog');
    const campo = (etiqueta) => dialogo.getByText(etiqueta, {exact: true}).locator('xpath=..').locator('input, textarea, button[role=combobox]').first();
    await campo('Cliente').click();
    await page.getByRole('option').first().click();
    await campo('Monto (MXN, hasta 2 decimales)').fill('137.25');
    await campo('Recibo entregado (ref.)').fill(recibo);
    const perdida = await perderPrimeraRespuesta(page, '**/api/v1/logistica/caja');
    await reintentarSinDuplicar({
      page, dialogo, perdida, exito: 'en custodia',
      boton: dialogo.getByRole('button', {name: 'Registrar', exact: true}),
      registros: () => contar('SELECT count(*)::int AS n FROM logistics_cash_custody WHERE receipt_reference=$1', [recibo]),
    });
    const [cj] = await q('SELECT amount::text AS amount,status,operation_id::text AS op FROM logistics_cash_custody WHERE receipt_reference=$1', [recibo]);
    assert.deepEqual([cj.amount, cj.status, cj.op], ['137.25', 'en_custodia', perdida.claves[0]]);
    assert.deepEqual(errores, []);
  } finally {
    await context.close();
  }
});

test('Equipos › Uso real: registrar uso con la respuesta perdida no duplica horas ni ciclos', {timeout: 120000}, async () => {
  const [equipo] = await q('SELECT code FROM equipment WHERE retired_at IS NULL ORDER BY code LIMIT 1');
  assert.ok(equipo, 'la semilla tiene un equipo en servicio');
  const nota = `Uso H-01 ${tag}`;
  const {context, page, errores} = await login('almacen');
  try {
    await page.getByRole('button', {name: 'Equipos'}).first().click();
    await page.getByRole('tab', {name: /Uso real/}).click();
    await page.getByRole('button', {name: 'Registrar uso'}).click();
    const dialogo = page.getByRole('dialog');
    await dialogo.getByRole('combobox', {name: 'Equipo'}).click();
    await page.getByRole('option', {name: new RegExp(`^${equipo.code} · `)}).click();
    await dialogo.getByLabel('Horas').fill('1.25');
    await dialogo.getByLabel('Ciclos').fill('3');
    await dialogo.getByLabel('Nota').fill(nota);
    const perdida = await perderPrimeraRespuesta(page, '**/api/v1/equipos/*/uso');
    await reintentarSinDuplicar({
      page, dialogo, perdida, exito: 'Uso registrado',
      boton: dialogo.getByRole('button', {name: 'Registrar uso'}),
      registros: () => contar('SELECT count(*)::int AS n FROM equipment_usage_records WHERE note=$1', [nota]),
    });
    const [uso] = await q('SELECT hours::text AS hours,cycles,operation_id::text AS op FROM equipment_usage_records WHERE note=$1', [nota]);
    assert.deepEqual([Number(uso.hours), Number(uso.cycles), uso.op], [1.25, 3, perdida.claves[0]]);
    assert.deepEqual(errores, []);
  } finally {
    await context.close();
  }
});

test('Producción › No conformidades: el alta con la respuesta perdida deja una sola no conformidad', {timeout: 120000}, async () => {
  const descripcion = `Borde marginal abierto (H-01 ${tag})`;
  const {context, page, errores} = await login('calidad');
  try {
    await page.getByRole('button', {name: 'Producción'}).first().click();
    await page.waitForSelector('section[aria-label^="Estación"]');
    await page.getByRole('button', {name: /^No conformidades/}).first().click();
    await page.getByRole('button', {name: 'Registrar', exact: true}).click();
    const dialogo = page.getByRole('dialog');
    await dialogo.getByRole('combobox').first().click();
    await page.getByRole('option').first().click();
    await dialogo.getByPlaceholder('Describe la no conformidad detectada…').fill(descripcion);
    const perdida = await perderPrimeraRespuesta(page, '**/api/v1/calidad/no-conformidades');
    await reintentarSinDuplicar({
      page, dialogo, perdida, exito: 'registrada',
      boton: dialogo.getByRole('button', {name: 'Registrar', exact: true}),
      registros: () => contar('SELECT count(*)::int AS n FROM nonconformities WHERE description=$1', [descripcion]),
    });
    const [nc] = await q('SELECT severity,operation_id::text AS op FROM nonconformities WHERE description=$1', [descripcion]);
    assert.deepEqual([nc.severity, nc.op], ['menor', perdida.claves[0]]);
    assert.deepEqual(errores, []);
  } finally {
    await context.close();
  }
});
