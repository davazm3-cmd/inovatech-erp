// Concesión de pagos manuales (ManualPaymentGrants) en el perfil erp: Configuración › Usuarios, roles y permisos. Reescribe
// para erp los escenarios de pantalla de la prueba heredada h022-browser (pila h022, que se retira): solo administra quien
// tiene un contexto de administración con la facultad de delegar; confirmación explícita de identidad, acción y alcance;
// cancelar no escribe; respuesta perdida después del COMMIT sin éxito falso y con la operación pendiente recuperable (también
// tras recargar); retirar la facultad persiste y el historial separa el resultado histórico del estado vigente; revisión
// obsoleta ante un cambio concurrente; denegación en vivo de la pantalla abierta; y nada de esto toca órdenes ni clientes.
//
// En erp delega la cuenta de Administración (contexto lab_admin con payments.manual.delegate); Finanzas registra pagos pero
// no delega; el destinatario es el contexto de captura de Recepción para el cliente CLN-001. Inicio de sesión real en
// Keycloak; los cambios se hacen desde la interfaz o con los comandos reales (nunca con SQL). Comprobación en la base.
// MODIFICA datos: solo contra una base de PRUEBA, con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso e2e_sur --web 3029 --api 3129 -- node --test --test-concurrency=1 tests/erp-concesiones-pago.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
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
const PERMISO = 'payments.manual.record';
const ADMIN = 'a0000000-0000-4000-8000-000000000001', FINANZAS = 'a0000000-0000-4000-8000-000000000007';
const RECEPCION = {id: 'a0000000-0000-4000-8000-000000000009', nombre: 'Paola Ríos · Recepción SINTÉTICA'};
const ALMACEN_PAGOS = 'innovatech.manual-payment-grant.operation';

let browser;
const contextos = [];
let CTX_ADMIN, CTX_FIN, REC, REC2, EXTERNOS;
before(async () => {
  browser = await chromium.launch();
  [{id: CTX_ADMIN}] = await q("SELECT id FROM order_contexts WHERE user_id=$1 AND kind='lab_admin'", [ADMIN]);
  [{id: CTX_FIN}] = await q("SELECT id FROM order_contexts WHERE user_id=$1 AND kind='lab_admin'", [FINANZAS]);
  const recepcion = code => q(`SELECT oc.id,oc.customer_id FROM order_contexts oc JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(oc.laboratory_id,oc.customer_id)
    WHERE oc.user_id=$1 AND oc.kind='lab_staff' AND cp.code=$2`, [RECEPCION.id, code]);
  [REC] = await recepcion('CLN-001');
  [REC2] = await recepcion('CLN-002');
  EXTERNOS = (await q("SELECT id FROM order_contexts WHERE kind NOT IN ('lab_staff','lab_admin','technician')")).map(r => r.id);
  assert.ok(CTX_ADMIN && CTX_FIN && REC && REC2 && EXTERNOS.length, 'la semilla erp tiene los contextos de pagos manuales');
});
after(async () => {
  for (const c of contextos) await c.close().catch(() => {});
  await browser?.close();
  await db.end();
});

async function login(usuario) {
  const context = await browser.newContext({viewport: {width: 1500, height: 950}, locale: 'es-MX'});
  contextos.push(context);
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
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
const leer = (page, path, contexto = null) => page.evaluate(async ({path, contexto}) => {
  const r = await fetch(`/api/v1${path}`, {headers: contexto ? {'X-Order-Context': contexto} : {}});
  return {status: r.status, body: await r.json().catch(() => null)};
}, {path, contexto});
// Comando real con la sesión del navegador (su cookie y su CSRF), el contexto administrativo elegido y una clave de operación.
const comando = (page, path, body, {key = null, contexto = null} = {}) => page.evaluate(async ({path, body, key, contexto}) => {
  const s = await (await fetch('/api/v1/session')).json();
  const k = key ?? crypto.randomUUID();
  const r = await fetch(`/api/v1${path}`, {method: 'POST', headers: {'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf_token, 'Idempotency-Key': k,
    ...(contexto ? {'X-Order-Context': contexto} : {})}, body: JSON.stringify(body)});
  return {status: r.status, body: await r.json().catch(() => null), key: k};
}, {path, body, key, contexto});
const orden = (enabled, revision) => ({contract_version: '1', permission: PERMISO, enabled, expected_revision: String(revision)});
async function esperar(condicion, mensaje, ms = 30000) {
  const fin = Date.now() + ms;
  while (Date.now() < fin) { if (await condicion()) return; await new Promise(r => setTimeout(r, 250)); }
  assert.fail(mensaje);
}
const eventos = async ctxId => (await q('SELECT count(*)::int AS n FROM manual_payment_grant_events WHERE target_context_id=$1', [ctxId]))[0].n;
const operaciones = async ctxId => (await q('SELECT count(*)::int AS n FROM manual_payment_grant_operations WHERE target_context_id=$1', [ctxId]))[0].n;
const concedida = async ctxId => (await q('SELECT count(*)::int AS n FROM order_context_grants WHERE context_id=$1 AND permission=$2', [ctxId, PERMISO]))[0].n === 1;
const revision = async ctxId => (await q('SELECT coalesce((SELECT revision::text FROM manual_payment_grant_state WHERE context_id=$1),\'0\') AS r', [ctxId]))[0].r;
const activo = async userId => (await q('SELECT active FROM users WHERE id=$1', [userId]))[0].active;
function minimo(value) {
  for (const prohibido of ['csrf_token', 'subject', 'issuer', 'patient_reference', 'password', 'balance', 'totalAmount', 'confirmed_payments']) {
    assert.ok(!JSON.stringify(value).includes(`"${prohibido}"`), prohibido);
  }
}
async function abrirConcesiones(page) {
  await page.getByRole('button', {name: 'Configuración', exact: true}).click();
  await page.getByRole('complementary').filter({has: page.getByPlaceholder('Buscar configuración…')})
    .getByRole('button', {name: 'Usuarios, roles y permisos', exact: true}).click();
  const section = page.getByRole('region', {name: 'Concesión de pagos manuales'});
  await section.waitFor();
  return section;
}
const pendienteGuardado = page => page.evaluate(k => sessionStorage.getItem(k), ALMACEN_PAGOS);
const esCambio = (r, ctxId) => r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/v1/manual-payment-grants/${ctxId}`;

test('Concesión de pagos manuales en Configuración › Usuarios: confirmación, cancelación, respuesta pendiente, resultado persistido, revisión obsoleta y denegación en vivo', async t => {
  const negocio = async () => (await q(`SELECT (SELECT count(*) FROM orders)::int AS orders,(SELECT count(*) FROM works)::int AS works,
    (SELECT count(*) FROM business_events)::int AS events,(SELECT count(*) FROM customers)::int AS customers`))[0];
  const antesNegocio = await negocio();
  const adm = await login('admin-lab');
  const {page} = adm;
  const section = await abrirConcesiones(page);
  const row = section.getByTestId(`manual-grant-${REC.id}`);
  const dialogo = page.getByRole('dialog', {name: 'Confirmar cambio de concesión'});
  let opConcesion;

  await t.test('solo se administra desde el contexto que delega; la lista muestra únicamente contextos internos, sin datos clínicos ni económicos', async () => {
    const selector = section.getByLabel('Contexto administrativo', {exact: true});
    await selector.waitFor();
    assert.deepEqual(await selector.evaluate(s => [...s.options].map(o => o.value)), ['', CTX_ADMIN], 'Finanzas registra pero no delega: su contexto no se ofrece');
    await selector.selectOption(CTX_ADMIN);
    await row.getByRole('button', {name: 'Conceder facultad', exact: true}).waitFor();
    const lista = await leer(page, '/manual-payment-grants', CTX_ADMIN);
    assert.equal(lista.status, 200);
    minimo(lista.body);
    assert.equal(lista.body.permission, PERMISO);
    assert.equal(lista.body.payment_execution, 'finanzas', 'en erp los pagos se registran en Finanzas');
    const ids = lista.body.items.map(x => x.context_id);
    for (const id of [REC.id, REC2.id, CTX_FIN, CTX_ADMIN]) assert.ok(ids.includes(id), id);
    assert.ok(!ids.some(id => EXTERNOS.includes(id)), 'ningún contexto de dentista o clínica');
    assert.equal(await section.locator('[data-testid^="manual-grant-"]').count(), ids.length);
    const texto = await row.innerText();
    for (const parte of [RECEPCION.nombre, RECEPCION.id, `Contexto ${REC.id} · lab_staff`, `cliente ${REC.customer_id}`, 'Facultad: No concedida · revisión 0']) {
      assert.ok(texto.includes(parte), `${parte} en «${texto}»`);
    }
    assert.equal(await concedida(REC.id), false);
  });

  await t.test('Dirección ve la sección sin contexto autorizado y Finanzas (registra, no delega) no puede conceder: la API lo rechaza sin cambios', async () => {
    const dir = await login('direccion');
    const s = await abrirConcesiones(dir.page);
    await s.getByText('No tienes un contexto autorizado para administrar esta concesión.').waitFor();
    assert.equal(await s.getByLabel('Contexto administrativo', {exact: true}).count(), 0);
    assert.equal((await leer(dir.page, '/manual-payment-grants', CTX_ADMIN)).status, 403, 'un contexto ajeno no autoriza');
    const fin = await login('finanzas');
    assert.equal((await leer(fin.page, '/manual-payment-grants', CTX_FIN)).status, 403);
    assert.equal((await comando(fin.page, `/manual-payment-grants/${REC.id}`, orden(true, 0), {contexto: CTX_FIN})).status, 403);
    assert.equal((await comando(fin.page, `/manual-payment-grants/${REC.id}`, orden(true, 0), {contexto: CTX_ADMIN})).status, 403);
    assert.deepEqual([await eventos(REC.id), await operaciones(REC.id), await concedida(REC.id)], [0, 0, false]);
    assert.deepEqual([...dir.errores, ...fin.errores], []);
  });

  await t.test('confirmación explícita de identidad, acción y alcance; cancelar no escribe nada', async () => {
    await row.getByRole('button', {name: 'Conceder facultad', exact: true}).click();
    await dialogo.waitFor();
    const texto = await dialogo.innerText();
    for (const parte of [`Conceder a ${RECEPCION.nombre} (${RECEPCION.id})`, `Permiso: ${PERMISO}`, `cliente ${REC.customer_id}`, `Contexto ${REC.id} · revisión esperada 0`]) {
      assert.ok(texto.includes(parte), `${parte} en «${texto}»`);
    }
    await dialogo.getByRole('button', {name: 'Cancelar', exact: true}).click();
    await dialogo.waitFor({state: 'hidden'});
    assert.deepEqual([await eventos(REC.id), await operaciones(REC.id), await concedida(REC.id)], [0, 0, false]);
    assert.equal(await pendienteGuardado(page), null);
  });

  await t.test('respuesta perdida después del COMMIT: sin éxito falso; la operación pendiente sobrevive a la recarga y la consulta lee el resultado persistido', async () => {
    let posts = 0, resolveLost, rejectLost, release, arrived;
    const retenida = new Promise(r => {release = r;});
    const llego = new Promise(r => {arrived = r;});
    const perdida = new Promise((res, rej) => {resolveLost = res; rejectLost = rej;});
    const ruta = `**/api/v1/manual-payment-grants/${REC.id}`;
    const handler = async route => {
      if (route.request().method() !== 'POST') return route.continue();
      try {
        posts++; opConcesion = route.request().headers()['idempotency-key']; arrived();
        await retenida;
        const r = await route.fetch();
        assert.equal(r.status(), 200);
        await route.abort('failed');
        resolveLost();
      } catch (e) {rejectLost(e); await route.abort('failed').catch(() => {});}
    };
    await page.route(ruta, handler);
    try {
      await row.getByRole('button', {name: 'Conceder facultad', exact: true}).click();
      await Promise.all([llego, dialogo.getByRole('button', {name: 'Confirmar cambio', exact: true}).click()]);
      await section.getByText('Consultando o confirmando con el servidor…', {exact: true}).waitFor();
      assert.equal(await row.getByRole('button', {name: 'Conceder facultad', exact: true}).isDisabled(), true);
      assert.equal(await eventos(REC.id), 0);
      assert.ok(!(await section.innerText()).includes(`Operación ${opConcesion} confirmada.`));
      release();
      await perdida;
      await section.getByRole('button', {name: 'Consultar operación pendiente', exact: true}).waitFor();
      assert.ok(!(await section.innerText()).includes(`Operación ${opConcesion} confirmada.`), 'sin éxito falso');
      assert.equal(await eventos(REC.id), 1, 'el COMMIT sí ocurrió');
      assert.ok((await pendienteGuardado(page) ?? '').includes(opConcesion), 'la referencia pendiente se guarda en la sesión del navegador');
      // Recarga: la operación sigue pendiente de comprobar y no se puede consultar hasta elegir su contexto.
      await page.reload();
      await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
      await abrirConcesiones(page);
      await section.getByText(`Operación pendiente de comprobar: ${opConcesion}.`, {exact: false}).waitFor();
      await section.getByText(`Selecciona su contexto administrativo: ${CTX_ADMIN}.`).waitFor();
      assert.equal(await section.getByRole('button', {name: 'Consultar operación pendiente', exact: true}).isDisabled(), true);
      await section.getByLabel('Contexto administrativo', {exact: true}).selectOption(CTX_ADMIN);
      await row.waitFor();
      assert.equal(await row.getByRole('button', {name: /facultad$/}).isDisabled(), true, 'con una operación pendiente no se inicia otro cambio');
      await section.getByRole('button', {name: 'Consultar operación pendiente', exact: true}).click();
      await section.getByText(`Operación ${opConcesion} confirmada.`, {exact: false}).waitFor();
      await row.getByRole('button', {name: 'Retirar facultad', exact: true}).waitFor();
      assert.equal(await row.getByRole('button', {name: 'Retirar facultad', exact: true}).isDisabled(), false);
      assert.equal(posts, 1, 'la recuperación no reenvía');
      assert.equal(await pendienteGuardado(page), null);
    } finally {release(); await page.unroute(ruta, handler);}
    const actual = await leer(page, `/manual-payment-grants/${REC.id}`, CTX_ADMIN);
    assert.deepEqual([actual.body.enabled, actual.body.revision], [true, '1']);
    minimo(actual.body);
    assert.deepEqual(await q('SELECT actor_id,before_enabled,after_enabled,revision::text AS revision FROM manual_payment_grant_events WHERE operation_id=$1', [opConcesion]),
      [{actor_id: ADMIN, before_enabled: false, after_enabled: true, revision: '1'}]);
    assert.equal(await concedida(REC.id), true);
    // Efecto real: Recepción tiene la facultad solo en el contexto del cliente concedido.
    const rec = await login('recepcion');
    const visibles = (await leer(rec.page, '/order-contexts')).body.items;
    assert.ok(visibles.find(x => x.context_id === REC.id).permissions.includes(PERMISO));
    assert.ok(!visibles.find(x => x.context_id === REC2.id).permissions.includes(PERMISO));
    assert.deepEqual(rec.errores, []);
    await rec.context.close();
  });

  await t.test('retirar la facultad persiste; el historial lo muestra y la recuperación separa el resultado histórico del estado vigente', async () => {
    await row.getByRole('button', {name: 'Retirar facultad', exact: true}).click();
    await dialogo.waitFor();
    assert.ok((await dialogo.innerText()).includes(`Retirar a ${RECEPCION.nombre}`));
    assert.ok((await dialogo.innerText()).includes('revisión esperada 1'));
    await dialogo.getByRole('button', {name: 'Confirmar cambio', exact: true}).click();
    await row.getByRole('button', {name: 'Conceder facultad', exact: true}).waitFor();
    await row.getByRole('button', {name: 'Consultar estado e historial', exact: true}).click();
    await section.getByText(`Historial de ${RECEPCION.nombre}`).waitFor();
    await section.getByText('Estado consultado: No concedida · revisión 2').waitFor();
    const historial = section.locator('p').filter({hasText: / · operación [0-9a-f-]{36}$/});
    assert.equal(await historial.count(), 2);
    assert.match(await historial.nth(0).innerText(), /Concedida → No concedida · revisión 2/);
    assert.match(await historial.nth(1).innerText(), new RegExp(`No concedida → Concedida · revisión 1 · operación ${opConcesion}`));
    assert.deepEqual([await concedida(REC.id), await eventos(REC.id), await revision(REC.id)], [false, 2, '2']);
    const recuperada = await leer(page, `/manual-payment-grant-operations/${opConcesion}`, CTX_ADMIN);
    assert.equal(recuperada.body.status, 'confirmed');
    assert.equal(recuperada.body.operation.after, true, 'el resultado histórico de la concesión');
    assert.equal(recuperada.body.current.enabled, false, 'no reemplaza el estado vigente');
  });

  await t.test('revisión obsoleta: un cambio desde otra sesión hace que la confirmación de la pantalla abierta se rechace sin sobrescribir y se muestre el estado vigente', async () => {
    const otra = await login('admin-lab');
    const concurrente = await comando(otra.page, `/manual-payment-grants/${REC.id}`, orden(true, 2), {contexto: CTX_ADMIN});
    assert.equal(concurrente.status, 200, JSON.stringify(concurrente.body));
    assert.deepEqual([concurrente.body.current.enabled, concurrente.body.current.revision], [true, '3']);
    assert.equal(await eventos(REC.id), 3);
    // La pantalla abierta sigue mostrando la revisión 2.
    assert.ok((await row.innerText()).includes('Facultad: No concedida · revisión 2'));
    await row.getByRole('button', {name: 'Conceder facultad', exact: true}).click();
    await dialogo.waitFor();
    assert.ok((await dialogo.innerText()).includes('revisión esperada 2'));
    const respuesta = page.waitForResponse(r => esCambio(r, REC.id));
    await dialogo.getByRole('button', {name: 'Confirmar cambio', exact: true}).click();
    const r = await respuesta;
    const obsoleta = r.request().headers()['idempotency-key'];
    assert.deepEqual([r.status(), (await r.json()).code], [409, 'REVISION_CAMBIO']);
    await section.getByRole('alert').filter({hasText: 'La concesión cambió'}).waitFor();
    await row.getByText('Facultad: Concedida · revisión 3').waitFor();
    await row.getByRole('button', {name: 'Retirar facultad', exact: true}).waitFor();
    await section.getByText('Estado consultado: Concedida · revisión 3').waitFor();
    assert.equal(await eventos(REC.id), 3, 'la confirmación obsoleta no escribió');
    assert.deepEqual(await q('SELECT 1 FROM manual_payment_grant_operations WHERE operation_id=$1', [obsoleta]), []);
    assert.equal(await pendienteGuardado(page), null, 'un rechazo definitivo cierra la operación pendiente');
    // La misma clave con otro contenido tampoco sobrescribe.
    const reutilizada = await comando(page, `/manual-payment-grants/${REC.id}`, orden(false, 3), {key: opConcesion, contexto: CTX_ADMIN});
    assert.deepEqual([reutilizada.status, reutilizada.body?.code], [409, 'OPERACION_REUTILIZADA']);
    assert.deepEqual([await concedida(REC.id), await revision(REC.id), await eventos(REC.id)], [true, '3', 3]);
    assert.deepEqual(otra.errores, []);
    await otra.context.close();
  });

  await t.test('denegación en vivo: el administrador suspende al destinatario desde Configuración › Usuarios y la pantalla abierta ya no puede cambiar su concesión', async () => {
    const usuarios = page.getByRole('region', {name: 'Usuarios del laboratorio'});
    const accion = async (menu, boton) => {
      await usuarios.getByRole('button', {name: `Acciones de ${RECEPCION.nombre}`}).click();
      await page.getByRole('menuitem', {name: menu}).click();
      const alerta = page.getByRole('alertdialog');
      await alerta.getByRole('button', {name: boton, exact: true}).click();
      await alerta.waitFor({state: 'hidden'});
    };
    try {
      await accion('Suspender acceso', 'Suspender');
      await esperar(async () => (await activo(RECEPCION.id)) === false, 'Recepción suspendida en la base');
      const antes = await eventos(REC.id);
      // La pantalla de concesiones sigue abierta con la fila de Recepción (no se recargó).
      await row.getByRole('button', {name: 'Retirar facultad', exact: true}).click();
      await dialogo.waitFor();
      const respuesta = page.waitForResponse(r => esCambio(r, REC.id));
      await dialogo.getByRole('button', {name: 'Confirmar cambio', exact: true}).click();
      const r = await respuesta;
      assert.deepEqual([r.status(), (await r.json()).code], [403, 'DESTINATARIO_NO_AUTORIZADO'], 'el servidor vuelve a autorizar en cada cambio');
      await section.getByRole('alert').waitFor();
      await row.waitFor({state: 'detached'});
      assert.deepEqual([await eventos(REC.id), await concedida(REC.id), await revision(REC.id)], [antes, true, '3'], 'nada cambió');
      await accion('Reactivar acceso', 'Reactivar');
      await esperar(async () => (await activo(RECEPCION.id)) === true, 'Recepción reactivada en la base');
      // Al volver a elegir el contexto, la fila regresa con su estado vigente.
      const selector = section.getByLabel('Contexto administrativo', {exact: true});
      await selector.selectOption('');
      await selector.selectOption(CTX_ADMIN);
      await row.getByText('Facultad: Concedida · revisión 3').waitFor();
    } finally {
      if (!(await activo(RECEPCION.id))) {
        const r = await comando(page, `/configuracion/usuarios/${RECEPCION.id}/estado`, {activo: true});
        assert.equal(r.status, 200, JSON.stringify(r.body));
      }
    }
  });

  await t.test('administrar la concesión no toca órdenes, trabajos, eventos de negocio ni clientes', async () => {
    assert.deepEqual(await negocio(), antesNegocio);
  });
  assert.deepEqual(adm.errores, []);
});
