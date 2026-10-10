// AUD-109 y AUD-111 (decisiones de David del 2026-10-08) en pantalla, con inicio de sesión real en Keycloak:
//  · AUD-109: Almacén devuelve por excedente desde Movimientos el disco de un trabajo sin consumo. Si el artículo tiene un requisito
//    técnico registrado, el acuse dice que la diferencia «no fue necesario» queda en revisión técnica antes de cerrar (D20); sin
//    requisito ni material no medible, se acepta como hoy y el acuse no lo dice. Los requisitos son SINTÉTICOS y se restauran.
//  · AUD-119: con un requisito técnico «mínimo» y consumo cero, el diálogo de revisión técnica de Calidad exige el motivo para
//    confirmar debajo del mínimo; confirmada, el registro de la línea muestra la marca «debajo del requisito técnico».
//  · AUD-111: en Configuración › Usuarios, roles y permisos, quien reúne «Política de conteos» y «Ajustar inventario» lleva un aviso
//    en la lista de usuarios y en «Roles y permisos» (de fábrica, Administración). Al darle a Almacén un rol con la política de
//    conteos, el diálogo de roles lo avisa sin bloquear: el cambio se aplica y la persona pasa a la lista. Al terminar, la persona
//    vuelve a sus roles de fábrica.
// Con NAVEGADOR=firefox corre en Firefox (el navegador de David).
// MODIFICA datos: solo contra una base de PRUEBA, con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso r09_nav --web 3026 --api 3126 -- node --test --test-concurrency=1 tests/erp-excedente-conteos-aud109-111.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {chromium, firefox} from 'playwright';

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
const MOTOR = env.NAVEGADOR === 'firefox' ? firefox : chromium;
const db = new pg.Pool({host: '127.0.0.1', port: Number(env.ERP_DB_PORT || 55441), database: DB, user: 'innovatech_owner', password: 'innovatech_local_owner', max: 2});
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const tag = randomUUID().slice(0, 6).toUpperCase();
const ADMIN = {id: 'a0000000-0000-4000-8000-000000000001', nombre: 'Ana García · Admin SINTÉTICA'};
const ALMACEN = {id: 'a0000000-0000-4000-8000-000000000005', nombre: 'Rosa Méndez · Almacén SINTÉTICA'};
let browser;
before(async () => {browser = await MOTOR.launch();});
after(async () => {await browser?.close(); await db.end();});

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
const comando = (page, path, body, {headers = {}} = {}) => page.evaluate(async ({path, body, headers}) => {
  const s = await (await fetch('/api/v1/session')).json();
  const r = await fetch(`/api/v1${path}`, {method: 'POST', headers: {'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf_token,
    'Idempotency-Key': crypto.randomUUID(), ...headers}, body: JSON.stringify(body)});
  return {status: r.status, body: await r.json().catch(() => null)};
}, {path, body, headers});
const lectura = (page, path) => page.evaluate(async (p) => {
  const r = await fetch(`/api/v1${p}`);
  return {status: r.status, body: await r.json().catch(() => null)};
}, path);
const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
async function esperar(condicion, mensaje, ms = 30000) {
  const fin = Date.now() + ms;
  while (Date.now() < fin) { if (await condicion()) return; await new Promise(r => setTimeout(r, 500)); }
  assert.fail(mensaje);
}
async function elegir(page, disparador, opcion) {
  await disparador.click();
  await page.getByRole('option', {name: opcion}).first().click();
}

// ── AUD-109 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Ajuste versionado con el comando real de Configuración (Administración). Devuelve el payload anterior para restaurarlo.
async function ajuste(page, scope, cambio) {
  const cur = ok(await lectura(page, `/configuracion/ajustes/${scope}`));
  ok(await comando(page, `/configuracion/ajustes/${scope}`, {expected_revision: cur.revision ?? '0', payload: {...(cur.payload ?? {}), ...cambio},
    reason: 'Prueba de navegador AUD-109 (SINTÉTICO)'}));
  return cur.payload;
}
// Una corona de zirconio (1 disco) capturada, aprobada e incorporada, con su disco entregado (surtido) a la custodia del trabajo.
async function trabajoConDiscoEntregado(n) {
  const rec = await login('recepcion');
  const yo = (await lectura(rec.page, '/session')).body.user_id;
  const [ctx] = await q(`SELECT oc.id AS context_id,oc.customer_id FROM order_contexts oc JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(oc.laboratory_id,oc.customer_id)
    WHERE oc.user_id=$1 AND oc.kind='lab_staff' AND cp.code='CLN-001'`, [yo]);
  const [dentista] = await q('SELECT dentist_id FROM customer_dentists WHERE customer_id=$1 AND active ORDER BY dentist_id LIMIT 1', [ctx.customer_id]);
  const [it] = await q(`SELECT i.id,i.category,i.current_version::text AS version,v.unit,v.details_schema_version FROM catalog_items i
    JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version) WHERE v.display_name='Corona de zirconio · EJEMPLO'`);
  const alta = ok(await comando(rec.page, '/orders', {contract_version: '2', customer_id: ctx.customer_id, context_id: ctx.context_id,
    header: {patient_reference: `AUD-109 ${tag}-${n} · SINTÉTICO`, requesting_dentist_id: dentista.dentist_id},
    works: [{client_work_key: randomUUID(), category: it.category, catalog_item_id: it.id, catalog_item_version: it.version, quantity: '1', unit: it.unit,
      details_schema_version: it.details_schema_version, details: {}}]}, {headers: {'X-Order-Context': ctx.context_id}}), 201);
  await rec.context.close();
  const orderId = alta.order_id;
  const pendiente = async () => (await q("SELECT count(*)::int AS n FROM business_events WHERE order_id=$1 AND published_at IS NULL AND type='orden_enviada'", [orderId]))[0].n;
  await esperar(async () => (await pendiente()) === 0, 'el despachador procesa la demanda de la orden');
  const coord = await login('coordinador');
  const det = ok(await lectura(coord.page, `/tablero/ordenes/${orderId}`));
  const cot = ok(await lectura(coord.page, `/tablero/ordenes/${orderId}/cotizacion`));
  ok(await comando(coord.page, `/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: det.revision, priority: 'normal',
    committed_due_date: cot.suggested_committed_due_date, incorporar: true}));
  await coord.context.close();
  const [up] = await q('SELECT id,code,work_id FROM production_units WHERE order_id=$1', [orderId]);
  const [disco] = await q("SELECT id FROM skus WHERE code='SKU-ZIR-DISCO'");
  await esperar(async () => (await pendiente()) === 0 && (await q("SELECT 1 FROM stock_reservations WHERE work_id=$1 AND sku_id=$2 AND status IN ('reservada','faltante')",
    [up.work_id, disco.id])).length === 1, 'la demanda reserva el disco');
  const [res] = await q("SELECT id,warehouse_id FROM stock_reservations WHERE work_id=$1 AND sku_id=$2 AND status IN ('reservada','faltante')", [up.work_id, disco.id]);
  const alm = await login('almacen');
  const codigo = `A109-${tag}-${n}`;
  const r = ok(await comando(alm.page, '/inventario/recepciones', {contract_version: '1', warehouse_id: res.warehouse_id, reference: `E2E ${codigo}`,
    lines: [{sku_id: disco.id, new_lot: {code: codigo, expires_at: '2029-12-31'}, quantity: '2'}]}), 201);
  const lote = r.lines[0].lot_id;
  ok(await comando(alm.page, '/inventario/surtidos', {contract_version: '1', order_id: orderId, warehouse_id: res.warehouse_id,
    lines: [{reservation_id: res.id, lot_id: lote, quantity: '1'}]}), 201);
  await alm.context.close();
  return {up, codigo, workId: up.work_id, skuId: disco.id};
}
// Almacén devuelve el disco por excedente desde Inventarios › Movimientos (hoja «Registrar movimiento») y lee el acuse.
async function devolverPorExcedente(t) {
  const alm = await login('almacen');
  await alm.page.getByRole('button', {name: 'Inventarios'}).first().click();
  await alm.page.getByTestId('inv-tab-movimientos').click();
  await alm.page.getByTestId('inv-mov-nuevo').click();
  const mv = alm.page.getByRole('dialog').filter({hasText: 'Registrar movimiento'});
  await elegir(alm.page, mv.getByTestId('inv-mov-tipo'), 'Devolución de UP a almacén');
  await mv.getByText(/con requisito técnico o que no puede medirse, la diferencia pasa a revisión técnica/).waitFor();
  await elegir(alm.page, mv.getByTestId('inv-mov-sku'), /SKU-ZIR-DISCO/);
  await elegir(alm.page, mv.getByTestId('inv-mov-up'), new RegExp(t.up.code));
  await elegir(alm.page, mv.getByTestId('inv-mov-lote'), new RegExp(`${t.codigo} · 1 disco sin consumir`));
  await mv.getByTestId('inv-mov-cantidad').fill('1');
  await elegir(alm.page, mv.getByTestId('inv-mov-recibe'), /Almac[eé]n principal/i);
  await elegir(alm.page, mv.getByTestId('inv-mov-devolucion-motivo'), /^Excedente/);
  await mv.getByTestId('inv-mov-registrar').click();
  const acuse = alm.page.getByText(/: devolución de 1 disco/).first();
  await acuse.waitFor({timeout: 20000});
  const texto = (await acuse.innerText()).trim();
  assert.deepEqual(alm.errores, []);
  await alm.context.close();
  return texto;
}
const diferencias = async t => q('SELECT status,review_reasons AS razones FROM inventory_demand_differences WHERE work_id=$1 AND sku_id=$2 ORDER BY number', [t.workId, t.skuId]);

test('AUD-109 · devolución por excedente sin consumo: con requisito técnico, el acuse dice que la diferencia queda en revisión técnica; sin él, se acepta como hoy', async () => {
  const adm = await login('admin-lab');
  const previo = await ajuste(adm.page, 'calidad.requisitos_tecnicos', {requisitos: [{codigo: `disco-${tag.toLowerCase()}`, categoria: null, articulo: 'SKU-ZIR-DISCO',
    producto: null, tipo: 'condicion', minimo_por_unidad: null, descripcion: 'Disco con certificado del lote · SINTÉTICO', referencia: null}]});
  try {
    const t1 = await trabajoConDiscoEntregado(1);
    const acuse = await devolverPorExcedente(t1);
    assert.match(acuse, /DIF-\d{5} «no fue necesario» en revisión técnica antes de cerrar/);
    assert.deepEqual(await diferencias(t1), [{status: 'en_revision', razones: ['consumo_cero', 'requisito_tecnico']}]);
    // Negativo: sin requisito técnico ni material no medible, se acepta y el acuse no habla de revisión.
    await ajuste(adm.page, 'calidad.requisitos_tecnicos', {requisitos: []});
    const t2 = await trabajoConDiscoEntregado(2);
    const acuse2 = await devolverPorExcedente(t2);
    assert.doesNotMatch(acuse2, /revisión técnica/);
    assert.deepEqual(await diferencias(t2), [{status: 'aceptada', razones: []}]);
  } finally {
    await ajuste(adm.page, 'calidad.requisitos_tecnicos', previo ?? {requisitos: []});
    assert.deepEqual(adm.errores, []);
    await adm.context.close();
  }
});

// ── AUD-119 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Con un requisito técnico «mínimo» y consumo cero, el diálogo de revisión técnica avisa que queda debajo del mínimo y no deja
// confirmar sin el motivo; con él, la diferencia se confirma y el registro muestra la marca «debajo del requisito técnico».
test('AUD-119 · revisión técnica debajo del requisito mínimo: el diálogo exige el motivo y el registro muestra la marca', async () => {
  const adm = await login('admin-lab');
  const previo = (await lectura(adm.page, '/configuracion/ajustes/calidad.requisitos_tecnicos')).body.payload;
  const codigoReq = `min-${tag.toLowerCase()}`;
  try {
    const t = await trabajoConDiscoEntregado(3);
    const [producto] = await q('SELECT v.catalog_item_id AS id FROM works w JOIN work_versions v ON (v.work_id,v.work_revision)=(w.id,w.work_revision) WHERE w.id=$1', [t.workId]);
    await ajuste(adm.page, 'calidad.requisitos_tecnicos', {requisitos: [{codigo: codigoReq, categoria: null, articulo: 'SKU-ZIR-DISCO', producto: producto.id,
      tipo: 'minimo', minimo_por_unidad: '1', descripcion: 'Al menos un disco por unidad · SINTÉTICO', referencia: null}]});
    const alm = await login('almacen');
    const [lote] = await q('SELECT id FROM stock_lots WHERE code=$1', [t.codigo]);
    const [wh] = await q("SELECT id FROM warehouses WHERE code='ALMACEN-PRINCIPAL'");
    const dev = ok(await comando(alm.page, '/inventario/devoluciones', {unit_id: t.up.id, lot_id: lote.id, warehouse_id: wh.id, quantity: '1', motivo: 'excedente',
      note: 'Sobró el disco (prueba de navegador AUD-119 · SINTÉTICO)'}), 201);
    await alm.context.close();
    assert.equal(dev.difference.status, 'en_revision', JSON.stringify(dev));
    const [ot] = await q('SELECT oa.folio FROM order_admin oa JOIN works w ON w.order_id=oa.order_id WHERE w.id=$1', [t.workId]);
    const cal = await login('calidad');
    await cal.page.getByRole('button', {name: 'Inventarios'}).first().click();
    await cal.page.getByTestId('inv-tab-diferencias').click();
    await cal.page.getByTestId('dif-filtro-en_revision').click();
    await cal.page.locator(`[data-testid="dif-fila"][data-linea="${ot.folio}|SKU-ZIR-DISCO"]`).click();
    await cal.page.getByTestId(`dif-revisar-${dev.difference.folio}`).click();
    await cal.page.getByTestId(`dif-requisito-${codigoReq}`).click();
    await cal.page.getByTestId('dif-revision-nota').fill('Revisado con el técnico (prueba de navegador · SINTÉTICO)');
    const aviso = cal.page.getByTestId('dif-revision-debajo');
    await aviso.waitFor();
    assert.match(await aviso.innerText(), new RegExp(`El consumo registrado \\(0 disco.*\\) queda debajo del requisito técnico ${codigoReq} \\(mínimo 1 disco.*\\)`));
    assert.match(await aviso.innerText(), /quedan marcadas «debajo del requisito técnico»/);
    // Sin motivo, no se puede confirmar (el servidor también lo rechaza: prueba de API).
    assert.equal(await cal.page.getByTestId('dif-revision-enviar').isDisabled(), true);
    await cal.page.getByText('Escriba el motivo para confirmarla debajo del requisito técnico.').waitFor();
    const motivo = 'La unidad se fresó de un bloque ya asignado (prueba de navegador · SINTÉTICO)';
    await cal.page.getByTestId('dif-revision-debajo-motivo').fill(motivo);
    await cal.page.getByTestId('dif-revision-enviar').click();
    await cal.page.waitForSelector(`text=Diferencia ${dev.difference.folio} confirmada`, {timeout: 15000});
    const marca = cal.page.getByTestId(`dif-debajo-requisito-${dev.difference.folio}`);
    await marca.waitFor({timeout: 15000});
    assert.equal((await marca.innerText()).trim(), `Debajo del requisito técnico: «${motivo}»`);
    const [d] = await q('SELECT status,below_requirement_reason AS m FROM inventory_demand_differences WHERE work_id=$1 AND sku_id=$2', [t.workId, t.skuId]);
    assert.deepEqual(d, {status: 'aceptada', m: motivo});
    assert.deepEqual(cal.errores, []);
    await cal.context.close();
  } finally {
    await ajuste(adm.page, 'calidad.requisitos_tecnicos', previo ?? {requisitos: []});
    assert.deepEqual(adm.errores, []);
    await adm.context.close();
  }
});

// ── AUD-111 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
test('AUD-111 · Configuración › Roles y Usuarios avisan a quien reúne política de conteos y ajustar inventario; el diálogo de roles avisa y no bloquea', async () => {
  const adm = await login('admin-lab');
  const label = `Política de conteos · SINTÉTICO ${tag}`;
  const roleId = ok(await comando(adm.page, '/configuracion/roles', {label, permisos: ['inventario.politica_conteos']}), 201).role_id;
  try {
    await adm.page.getByRole('button', {name: 'Configuración', exact: true}).click();
    await adm.page.getByRole('complementary').filter({has: adm.page.getByPlaceholder('Buscar configuración…')})
      .getByRole('button', {name: 'Usuarios, roles y permisos', exact: true}).click();
    // De fábrica: Administración reúne los dos lados; Almacén solo ajusta inventario.
    const roles = adm.page.getByRole('region', {name: 'Roles y permisos'});
    const aviso = roles.getByTestId('aviso-conteos-dos-lados');
    await aviso.getByText(ADMIN.nombre).waitFor({timeout: 15000});
    assert.match(await aviso.innerText(), /reúnen? «Política de conteos» y «Ajustar inventario»/);
    assert.match(await aviso.innerText(), /política de conteos por Administración del laboratorio; ajustar inventario por Administración del laboratorio/);
    assert.equal(await aviso.getByText(ALMACEN.nombre).count(), 0);
    const usuarios = adm.page.getByRole('region', {name: 'Usuarios del laboratorio'});
    const filaAdmin = usuarios.getByRole('row').filter({hasText: ADMIN.nombre});
    const filaAlmacen = usuarios.getByRole('row').filter({hasText: ALMACEN.nombre});
    await filaAdmin.getByTestId('conteos-dos-lados').waitFor();
    await filaAlmacen.waitFor();
    assert.equal(await filaAlmacen.getByTestId('conteos-dos-lados').count(), 0);

    // El diálogo de roles avisa al marcar el rol con la política (y deja de avisar al desmarcarlo); aplicar no se bloquea.
    await usuarios.getByRole('button', {name: `Acciones de ${ALMACEN.nombre}`}).click();
    await adm.page.getByRole('menuitem', {name: 'Gestionar roles…'}).click();
    const dialogo = adm.page.getByRole('dialog');
    const casilla = dialogo.getByRole('checkbox', {name: label});
    assert.equal(await dialogo.getByTestId('aviso-conteos-dos-lados-dialogo').count(), 0);
    await casilla.click();
    await dialogo.getByTestId('aviso-conteos-dos-lados-dialogo').getByText(new RegExp(`política de conteos por ${label}; ajustar inventario por Almacén`)).waitFor();
    await casilla.click();
    await dialogo.getByTestId('aviso-conteos-dos-lados-dialogo').waitFor({state: 'detached'});
    await casilla.click();
    await dialogo.getByRole('button', {name: /Aplicar 1 cambio/}).click();
    await adm.page.waitForFunction(() => !document.querySelector('[role="dialog"]'));
    await esperar(async () => (await q('SELECT 1 FROM user_roles WHERE user_id=$1 AND role_id=$2', [ALMACEN.id, roleId])).length === 1, 'el rol se asignó');
    await filaAlmacen.getByTestId('conteos-dos-lados').waitFor({timeout: 15000});
    await aviso.getByText(ALMACEN.nombre).waitFor({timeout: 15000});
    assert.deepEqual(adm.errores, []);
  } finally {
    ok(await comando(adm.page, `/configuracion/usuarios/${ALMACEN.id}/roles`, {role_id: roleId, miembro: false}));
    await adm.context.close();
  }
});
