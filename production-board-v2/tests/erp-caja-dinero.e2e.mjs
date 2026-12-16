// Etapa 5 de la auditoría del 2026-10-06 (Dinero y cobranza) en el navegador (perfil erp), con las cifras del servidor:
//  · AUD-02 (H-16): con el efectivo conciliado, Finanzas › Pagos avisa que el pago concilia efectivo de Caja y no deja reversarlo;
//    Logística › Caja ofrece «Reabrir conciliación» con motivo obligatorio; reabierta, la fila dice qué pago se desvinculó y el
//    motivo, el reverso procede y Caja muestra que ese pago quedó reversado;
//  · AUD-15 (H-56): la ayuda de Notas de crédito y cargo explica el prefijo NCR- y que los folios internos pueden tener huecos;
//  · AUD-09 (H-101): en Configuración › Usuarios, roles y permisos, la regla «nadie se concede ni se retira a sí mismo la facultad
//    de pago manual» se ve encendida; la fila propia no ofrece el cambio; apagarla pide motivo y entonces la fila propia avisa que
//    el cambio quedará como excepción; al volver a encenderla, otra vez no se ofrece.
//  · AUD-107 (David, 2026-10-08): sin el permiso «Política de pagos manuales» no se ofrece apagar la regla y la sección dice qué
//    permiso falta; con él (Administración, de fábrica), sí;
//  · AUD-108 (David, 2026-10-08): al reabrir una conciliación, quien concilia efectivo en Caja ve en Notificaciones «Conciliación de
//    CJ-… reabierta» con el motivo y quién la reabrió, sin montos; quien la reabrió no lo recibe.
// Inicia sesión real en Keycloak. MODIFICA datos: registra efectivo y pagos SINTÉTICOS de CLN-004 con los comandos reales (app en
// proceso sobre la misma base) y deja la regla encendida al terminar. Solo corre con el arnés aislado. Uso (desde production-board-v2):
//   env ERP_COMPOSE_PROJECT=inovatech-erp-dev ERP_DB_PORT=55442 ERP_OIDC_PORT=58092 node dev/erp/entorno-prueba.mjs --caso <c> \
//     --web 3024 --api 3124 -- node --test --test-concurrency=1 tests/erp-caja-dinero.e2e.mjs
// Con NAVEGADOR=firefox corre en Firefox (el navegador de David); con DINERO_CAPTURAS=<carpeta> guarda una captura de cada vista.
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {chromium, firefox} from 'playwright';
import {abrirModulo, abrirVistaFinanzas, abrirVistaLogistica} from './_modulos.mjs';
import {nuevaApp, cliente, sesion, owner, config, USERS} from '../apps/api/test-erp/helpers.js';

if (!/^302[1-9]$/.test(process.env.ERP_WEB_PORT ?? '')) {
  throw new Error('Esta suite escribe datos: exige ERP_WEB_PORT 3021–3029 (la web del arnés aislado); 3020 es la aplicación de trabajo.');
}
const BASE = `http://127.0.0.1:${process.env.ERP_WEB_PORT}`;
const OIDC_PORT = String(process.env.ERP_OIDC_PORT || 58091);
const MOTOR = process.env.NAVEGADOR === 'firefox' ? firefox : chromium;
const CAPTURAS = process.env.DINERO_CAPTURAS ?? null;
if (CAPTURAS) mkdirSync(CAPTURAS, {recursive: true});
const captura = async (page, nombre) => {if (CAPTURAS) await page.screenshot({path: join(CAPTURAS, `${nombre}.png`), fullPage: true});};
const lab = config.labId;
let app, http, browser;
const S = {};
const uno = async (sql, args = []) => (await owner.query(sql, args)).rows[0];
const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const L = '/api/v1/logistica';
let CLIENTE, MENSAJERO, CTX;
const cuenta = async () => ok(await http.get(S.finanzas, `/api/v1/finanzas/cuentas/${CLIENTE}`));
const fila = async id => ok(await http.get(S.finanzas, `${L}/caja`)).items.find(i => i.id === id);

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'finanzas', 'logistica']) S[u] = await sesion(u);
  CLIENTE = (await uno("SELECT customer_id FROM customer_profiles WHERE laboratory_id=$1 AND code='CLN-004'", [lab])).customer_id;
  MENSAJERO = (await uno("SELECT id FROM staff_members WHERE laboratory_id=$1 AND employee_code='MEN-01'", [lab])).id;
  CTX = (await uno("SELECT id FROM order_contexts WHERE laboratory_id=$1 AND user_id=$2 AND kind='lab_admin'", [lab, USERS.finanzas])).id;
  browser = await MOTOR.launch();
});
after(async () => {await browser?.close(); await app?.close(); await owner.end();});

async function login(usuario) {
  const context = await browser.newContext({viewport: {width: 1500, height: 950}, locale: 'es-MX'});
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  const errores = [];
  page.on('pageerror', e => errores.push(String(e)));
  await page.goto(`${BASE}/`);
  await page.waitForURL(u => new URL(u).port === OIDC_PORT);
  await page.fill('#username', usuario);
  await page.fill('#password', 'Sintetico-local-123!');
  await page.click('#kc-login');
  await page.waitForURL(u => u.toString().startsWith(BASE));
  await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 20000});
  return {context, page, errores};
}
const modulo = (page, name) => abrirModulo(page, name);
const toast = (page, text) => page.locator('[data-sonner-toast]').filter({hasText: text}).first().waitFor();
const texto = async (locator) => (await locator.innerText()).replace(/\s+/g, ' ');
async function irACaja(page) {
  await modulo(page, 'Logística');
  await abrirVistaLogistica(page, 'caja');
}
async function irAPagos(page, folio) {
  await abrirModulo(page, 'Finanzas');
  await abrirVistaFinanzas(page, 'pagos', 'pagos');
  await page.getByLabel('Buscar pagos').fill(folio);
  const f = page.getByTestId(`fin-pago-${folio}`);
  await f.waitFor();
  return f;
}

// Efectivo de CLN-004 registrado, entregado, contado y conciliado con un pago en efectivo de Finanzas (comandos reales).
async function efectivoConciliado(amount) {
  const x = ok(await http.post(S.logistica, `${L}/caja`, {customer_id: CLIENTE, courier_staff_id: MENSAJERO, amount, note: 'Cobro de prueba AUD-02 · SINTÉTICO'}), 201);
  let it = await fila(x.custody_id);
  ok(await http.post(S.logistica, `${L}/caja/${it.id}/entrega`, {expected_revision: it.revision}));
  it = await fila(x.custody_id);
  ok(await http.post(S.finanzas, `${L}/caja/${it.id}/recepcion`, {expected_revision: it.revision, counted_amount: amount}));
  const c = await cuenta();
  const p = ok(await http.post(S.finanzas, '/api/v1/finanzas/pagos', {context_id: CTX, customer_id: CLIENTE, amount, method: 'efectivo', received_on: c.hoy,
    expected_account_revision: c.revision}), 201);
  it = await fila(x.custody_id);
  ok(await http.post(S.finanzas, `${L}/caja/${it.id}/conciliacion`, {expected_revision: it.revision, payment_id: p.payment_id}));
  return {custody: await fila(x.custody_id), pago: p};
}

test('AUD-02: Pagos no deja reversar un pago que concilia efectivo; Caja reabre la conciliación con motivo y después el reverso procede', async () => {
  const {custody, pago} = await efectivoConciliado('412.00');
  const fin = await login('finanzas');
  const {page} = fin;
  // Pagos: el diálogo de reverso avisa y no deja enviar.
  let filaPago = await irAPagos(page, pago.folio);
  await filaPago.getByRole('button', {name: 'Reversar'}).click();
  const aviso = page.getByTestId('rev-efectivo-conciliado');
  await aviso.waitFor();
  assert.match(await texto(aviso), new RegExp(`concilia el efectivo ${custody.folio} de Caja.*Reabrir conciliación`));
  await page.fill('#rev-motivo', 'Prueba AUD-02 · SINTÉTICO');
  assert.equal(await page.getByRole('button', {name: 'Reversar pago'}).isDisabled(), true);
  await captura(page, '01-pagos-reverso-bloqueado');
  await page.getByRole('button', {name: 'Cancelar'}).click();
  assert.equal((await uno('SELECT reversed_at FROM payments WHERE laboratory_id=$1 AND id=$2', [lab, pago.payment_id])).reversed_at, null);
  // Caja: «Reabrir conciliación» con motivo obligatorio.
  await irACaja(page);
  const filaCaja = page.getByTestId(`caja-${custody.folio}`);
  await filaCaja.waitFor();
  await page.getByTestId(`reabrir-${custody.folio}`).click();
  const dialogo = page.getByRole('dialog');
  await dialogo.waitFor();
  assert.match(await texto(dialogo), new RegExp(`Se desvincula el pago ${pago.folio} y el efectivo vuelve a «Recibido»`));
  const enviar = dialogo.getByRole('button', {name: 'Reabrir conciliación'});
  assert.equal(await enviar.isDisabled(), true, 'sin motivo no se envía');
  const motivo = 'Prueba AUD-02: el pago se registró por error · SINTÉTICO';
  await page.getByTestId('caja-reabrir-motivo').fill(motivo);
  await enviar.click();
  await toast(page, `Conciliación reabierta: ${pago.folio} desvinculado`);
  const reapertura = page.getByTestId(`caja-reapertura-${custody.folio}`);
  await reapertura.waitFor();
  assert.match(await texto(reapertura), new RegExp(`Conciliación reabierta: ${pago.folio} · pago vigente · ${motivo}`));
  assert.match(await texto(filaCaja), /Recibido/);
  const db = await uno('SELECT status,payment_id FROM logistics_cash_custody WHERE laboratory_id=$1 AND id=$2', [lab, custody.id]);
  assert.deepEqual([db.status, db.payment_id], ['recibido', null]);
  await captura(page, '02-caja-reabierta');
  // Pagos: ahora el reverso procede.
  filaPago = await irAPagos(page, pago.folio);
  await filaPago.getByRole('button', {name: 'Reversar'}).click();
  assert.equal(await page.getByTestId('rev-efectivo-conciliado').count(), 0);
  await page.fill('#rev-motivo', 'Prueba AUD-02: reverso después de reabrir · SINTÉTICO');
  await page.getByRole('button', {name: 'Reversar pago'}).click();
  await toast(page, `${pago.folio} reversado`);
  assert.notEqual((await uno('SELECT reversed_at FROM payments WHERE laboratory_id=$1 AND id=$2', [lab, pago.payment_id])).reversed_at, null, 'el pago quedó reversado');
  // Caja (al volver a abrirla): el pago que se desvinculó quedó reversado.
  await page.reload();
  await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 20000});
  await irACaja(page);
  await page.getByTestId(`caja-${custody.folio}`).waitFor();
  await captura(page, '03a-caja');
  await page.getByTestId(`caja-reapertura-${custody.folio}`).filter({hasText: 'pago reversado'}).waitFor();
  await captura(page, '03-caja-pago-reversado');
  assert.deepEqual(fin.errores, []);
  await fin.context.close();
});

// AUD-15 (David, 2026-10-06) con B5 (David, 2026-11-28): la pantalla ya no explica el prefijo con una nota; se comprueba que la
// nota de crédito registrada aparece en la lista con su folio NCR- (el prefijo y los huecos los cubre finanzas-folios-aplicaciones).
test('AUD-15: la nota de crédito registrada aparece en Notas con folio NCR-, distinto del NC- de Calidad', async () => {
  const c = await cuenta();
  const cargo = (c.cargos_abiertos || []).find(x => Number(x.balance) >= 1);
  assert.ok(cargo, 'la semilla tiene un cargo con saldo de CLN-004');
  const nota = ok(await http.post(S.finanzas, '/api/v1/finanzas/notas-credito', {charge_id: cargo.id, amount: '0.50',
    reason: 'Prueba AUD-15 en pantalla · SINTÉTICO', expected_account_revision: c.revision}), 201);
  assert.match(nota.folio, /^NCR-\d{5}$/);
  const fin = await login('finanzas');
  const {page} = fin;
  await abrirModulo(page, 'Finanzas');
  await abrirVistaFinanzas(page, 'notas');
  await page.getByLabel('Buscar notas').fill(nota.folio);
  const filaNota = page.getByTestId(`fin-nota-${nota.folio}`);
  await filaNota.waitFor();
  assert.match(await texto(filaNota), new RegExp(`^${nota.folio}`));
  assert.ok(!/\bNC-\d/.test(await texto(filaNota)), 'el folio no usa el prefijo NC- de Calidad');
  await captura(page, '04-notas-folio');
  assert.deepEqual(fin.errores, []);
  await fin.context.close();
});

test('AUD-09: la fila propia no ofrece cambiar la facultad mientras la regla está encendida; apagarla pide motivo y la fila avisa la excepción', async () => {
  const CTX_ADMIN = (await uno("SELECT id FROM order_contexts WHERE laboratory_id=$1 AND user_id=$2 AND kind='lab_admin'", [lab, USERS.admin])).id;
  const adm = await login('admin-lab');
  const {page} = adm;
  try {
    await abrirModulo(page, 'Configuración');
    await page.getByRole('complementary').filter({has: page.getByPlaceholder('Buscar configuración…')})
      .getByRole('button', {name: 'Usuarios, roles y permisos', exact: true}).click();
    const section = page.getByRole('region', {name: 'Concesión de pagos manuales'});
    await section.waitFor();
    const regla = section.getByTestId('regla-autoconcesion');
    await regla.getByText('Encendida', {exact: true}).waitFor();
    assert.match(await texto(regla), /Autoconcesión de la facultad: Encendida/);
    await section.getByLabel('Administrar como', {exact: true}).selectOption(CTX_ADMIN);
    const propia = section.getByTestId(`manual-grant-${CTX_ADMIN}`);
    await propia.getByTestId('concesion-propia').waitFor();
    assert.match(await texto(propia.getByTestId('concesion-propia')), /Es tu propia facultad: la cambia otra persona/);
    assert.equal(await propia.getByRole('button', {name: /facultad$/}).isDisabled(), true);
    await captura(page, '05-concesion-propia-bloqueada');
    // Apagar pide motivo.
    await regla.getByRole('button', {name: 'Apagar regla'}).click();
    const confirmar = regla.getByRole('button', {name: 'Confirmar: apagar la regla'});
    assert.equal(await confirmar.isDisabled(), true, 'sin motivo no se envía');
    const motivo = 'Prueba AUD-09: el laboratorio solo tiene una persona que administra · SINTÉTICO';
    await regla.getByLabel('Motivo del cambio de la regla').fill(motivo);
    await confirmar.click();
    await regla.getByText('Apagada', {exact: true}).waitFor();
    await regla.getByText(new RegExp(`Último cambio: .*${motivo}`)).waitFor();
    await propia.getByText(/la regla está apagada: el cambio quedará en la bitácora como excepción/).waitFor();
    assert.equal(await propia.getByRole('button', {name: /facultad$/}).isDisabled(), false);
    await captura(page, '06-regla-apagada');
    // Encenderla de nuevo (también con motivo): la fila propia vuelve a no ofrecer el cambio.
    await regla.getByRole('button', {name: 'Encender regla'}).click();
    await regla.getByLabel('Motivo del cambio de la regla').fill('Cierre de la prueba AUD-09 · SINTÉTICO');
    await regla.getByRole('button', {name: 'Confirmar: encender la regla'}).click();
    await regla.getByText('Encendida', {exact: true}).waitFor();
    await propia.getByText(/Es tu propia facultad: la cambia otra persona/).waitFor();
    assert.equal(await propia.getByRole('button', {name: /facultad$/}).isDisabled(), true);
    const versiones = (await owner.query("SELECT payload->>'prohibir_autoconcesion' AS v,reason FROM settings_versions WHERE laboratory_id=$1 AND scope='facultades.pago_manual' ORDER BY revision",
      [lab])).rows;
    assert.deepEqual(versiones.slice(-2).map(v => v.v), ['false', 'true']);
    assert.equal(versiones.at(-2).reason, motivo);
    assert.deepEqual(adm.errores, []);
  } finally {
    const r = await uno("SELECT v.payload->>'prohibir_autoconcesion' AS v FROM settings_current s JOIN settings_versions v ON (v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision) WHERE s.laboratory_id=$1 AND s.scope='facultades.pago_manual'", [lab]);
    if (r?.v === 'false') {
      const actual = ok(await http.get(S.admin, '/api/v1/configuracion/facultades/pago-manual'));
      ok(await http.post(S.admin, '/api/v1/configuracion/facultades/pago-manual', {expected_revision: actual.revision, activa: true, reason: 'Cierre de la prueba AUD-09 · SINTÉTICO'}));
    }
    await adm.context.close();
  }
});

test('AUD-107: sin «Política de pagos manuales» la regla no se ofrece apagar y la sección dice qué permiso falta; con él, sí', async () => {
  const rol = (await uno("SELECT id FROM roles WHERE laboratory_id=$1 AND label='Administración del laboratorio'", [lab])).id;
  const quitado = (await owner.query("DELETE FROM role_permissions WHERE laboratory_id=$1 AND role_id=$2 AND permission='finanzas.politica_pagos_manuales' RETURNING id", [lab, rol])).rowCount;
  assert.equal(quitado, 1, 'Administración lo tiene de fábrica');
  const adm = await login('admin-lab');
  const {page} = adm;
  try {
    await abrirModulo(page, 'Configuración');
    await page.getByRole('complementary').filter({has: page.getByPlaceholder('Buscar configuración…')})
      .getByRole('button', {name: 'Usuarios, roles y permisos', exact: true}).click();
    const regla = page.getByRole('region', {name: 'Concesión de pagos manuales'}).getByTestId('regla-autoconcesion');
    await regla.getByText('Encendida', {exact: true}).waitFor();
    const falta = regla.getByTestId('regla-autoconcesion-sin-permiso');
    await falta.waitFor();
    assert.match(await texto(falta), /Apagar esta regla exige el permiso «Política de pagos manuales», que asigna/);
    assert.doesNotMatch(await texto(falta), /politica_pagos_manuales/, 'sin el nombre interno del permiso');
    assert.equal(await regla.getByRole('button', {name: 'Apagar regla'}).count(), 0, 'no se ofrece apagarla');
    await captura(page, '07-regla-sin-permiso');
  } finally {
    await owner.query("INSERT INTO role_permissions(id,laboratory_id,role_id,permission,scope,dentist_id) VALUES(gen_random_uuid(),$1,$2,'finanzas.politica_pagos_manuales','laboratorio',NULL)", [lab, rol]);
  }
  // Con el permiso de vuelta (al recargar), se ofrece apagarla.
  await page.reload();
  await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 20000});
  await abrirModulo(page, 'Configuración');
  await page.getByRole('complementary').filter({has: page.getByPlaceholder('Buscar configuración…')})
    .getByRole('button', {name: 'Usuarios, roles y permisos', exact: true}).click();
  const regla = page.getByRole('region', {name: 'Concesión de pagos manuales'}).getByTestId('regla-autoconcesion');
  await regla.getByRole('button', {name: 'Apagar regla'}).waitFor();
  assert.equal(await regla.getByTestId('regla-autoconcesion-sin-permiso').count(), 0);
  assert.deepEqual(adm.errores, []);
  await adm.context.close();
});

test('AUD-108: al reabrir una conciliación, Notificaciones avisa «Conciliación de CJ-… reabierta» con motivo y quién, sin montos', async () => {
  const importe = '377.25';
  const {custody, pago} = await efectivoConciliado(importe);
  const motivo = 'Prueba AUD-108: el pago se registró por error · SINTÉTICO';
  ok(await http.post(S.finanzas, `${L}/caja/${custody.id}/reapertura`, {expected_revision: custody.revision, reason: motivo}));
  const quien = (await uno('SELECT display_name FROM users WHERE laboratory_id=$1 AND id=$2', [lab, USERS.finanzas])).display_name;
  const adm = await login('admin-lab');
  const {page} = adm;
  await page.getByRole('button', {name: 'Notificaciones'}).click();
  const aviso = page.getByRole('listitem').filter({hasText: `Conciliación de ${custody.folio} reabierta`}).first();
  await aviso.waitFor();
  const t = await texto(aviso);
  for (const parte of [motivo, quien, pago.folio]) assert.ok(t.includes(parte), `el aviso dice «${parte}»: ${t}`);
  assert.ok(!t.includes(importe) && !t.includes('377'), `sin montos: ${t}`);
  await captura(page, '08-aviso-conciliacion-reabierta');
  assert.deepEqual(adm.errores, []);
  await adm.context.close();
  // Quien la reabrió no lo recibe.
  const fin = await login('finanzas');
  await fin.page.getByRole('button', {name: 'Notificaciones'}).click();
  await fin.page.getByText('Notificaciones', {exact: true}).first().waitFor();
  await fin.page.waitForTimeout(500);
  assert.equal(await fin.page.getByText(`Conciliación de ${custody.folio} reabierta`).count(), 0);
  await fin.context.close();
  // Cierre: el pago queda reversado (sin anticipos para otras pruebas).
  ok(await http.post(S.finanzas, `/api/v1/finanzas/pagos/${pago.payment_id}/reverso`, {expected_account_revision: (await cuenta()).revision,
    reason: 'Cierre de la prueba AUD-108 · SINTÉTICO'}));
});
