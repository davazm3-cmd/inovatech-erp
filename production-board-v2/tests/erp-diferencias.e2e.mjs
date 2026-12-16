// D20 · diferencias entre lo estimado por la receta y lo consumido (aprobada por David el 2026-10-04): recorrido de interfaz con
// inicio de sesión real en Keycloak. El técnico registra un consumo superior a lo estimado y la hoja le exige el motivo del
// catálogo; Coordinación ve los límites de la aceptación y acepta un menor consumo; un consumo posterior que cubre lo aceptado
// exige la constancia del técnico y deja la línea con cobertura duplicada; Calidad confirma una diferencia y no confirma otra
// (sin mover material); quien aceptó ratifica la diferencia contradicha (D25); Reportes resume el periodo; una línea atendida
// por una unidad abierta aparece fuera de D20. Cada paso
// se comprueba en la base.
// MODIFICA datos: solo contra una base de PRUEBA, con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso diferencias --web 3027 --api 3127 -- node --test --test-concurrency=1 tests/erp-diferencias.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {chromium} from 'playwright';

import {abrirModulo, abrirVistaInventarios} from './_modulos.mjs';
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
// Usuarios sintéticos fijos de la semilla (apps/api/test-erp/helpers.js).
const COORDINADOR_ID = 'a0000000-0000-4000-8000-000000000002', CALIDAD_ID = 'a0000000-0000-4000-8000-000000000004';
let browser;
before(async () => {browser = await chromium.launch();});
after(async () => {await browser?.close(); await db.end();});

async function login(usuario) {
  const context = await browser.newContext({viewport: {width: 1500, height: 950}, locale: 'es-MX'});
  const page = await context.newPage();
  const errores = [];
  page.on('pageerror', e => errores.push(String(e)));
  await page.goto(`${BASE}/`);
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
  const r = await fetch(`/api/v1${path}`, {method: 'POST', headers: {'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf_token,
    'Idempotency-Key': crypto.randomUUID()}, body: JSON.stringify(body)});
  return {status: r.status, body: await r.json().catch(() => null)};
}, {path, body});
const elegir = async (page, trigger, nombre) => {
  await trigger.click();
  await page.getByRole('option', {name: nombre}).first().click();
};
async function aDiferencias(page, filtro) {
  await abrirModulo(page, 'Inventarios');
  await abrirVistaInventarios(page, 'diferencias');
  await page.getByTestId(`dif-filtro-${filtro}`).click();
}
// Lote vigente, sin retención y con existencia libre del artículo en el almacén principal.
const loteLibre = async (code, cantidad) => (await q(`SELECT b.lot_id FROM stock_balances b JOIN stock_lots l ON l.id=b.lot_id JOIN skus s ON s.id=b.sku_id
  JOIN warehouses w ON w.id=b.warehouse_id WHERE s.code=$1 AND w.code='ALMACEN-PRINCIPAL' AND b.on_hand>=$2::numeric AND l.expires_at>current_date+1
    AND NOT EXISTS(SELECT 1 FROM inventory_lot_holds h WHERE h.lot_id=b.lot_id AND h.released_at IS NULL) ORDER BY l.expires_at LIMIT 1`, [code, cantidad]))[0]?.lot_id;

test('D20 en pantalla: exceso con motivo, límites de la aceptación, cobertura duplicada con constancia, confirmar y no confirmar, reportes y líneas fuera de D20', async () => {
  // OT-0013 (en flujo) prevé 3 g de CoCr y 6 g de porcelana opaca, aún sin surtir.
  const [up] = await q("SELECT pu.id,pu.code,pu.work_id,pu.order_id FROM production_units pu JOIN order_admin oa ON oa.order_id=pu.order_id WHERE oa.folio='OT-0013'");
  assert.ok(up, 'la semilla tiene OT-0013 en producción');
  const principal = (await q("SELECT id FROM warehouses WHERE code='ALMACEN-PRINCIPAL'"))[0].id;
  let tec = await login('tecnico');
  // 1. Consumo superior: 4 g de CoCr (estimado 3). La hoja muestra el estimado como referencia y exige el motivo.
  await abrirModulo(tec.page, 'Inventarios');
  await abrirVistaInventarios(tec.page, 'consumo-pu');
  await tec.page.getByTestId('inv-consumo-abrir').click();
  await elegir(tec.page, tec.page.getByTestId('inv-consumo-up'), new RegExp(`^${up.code} · OT-0013`));
  await tec.page.getByTestId('inv-consumo-material-SKU-COCR').waitFor();
  assert.match(await tec.page.getByTestId('inv-consumo-material-SKU-COCR').innerText(), /estimado 3 g · real 0 g · por consumir 3 g/);
  await elegir(tec.page, tec.page.getByTestId('inv-consumo-sku-0'), /^SKU-COCR/);
  await tec.page.getByTestId('inv-consumo-lote-0').click();
  await tec.page.locator('[role="option"]:not([data-disabled])').filter({hasText: 'sugerido (vence primero)'}).click();
  await tec.page.getByTestId('inv-consumo-cantidad-0').fill('4');
  await tec.page.getByTestId('inv-consumo-exceso').waitFor();
  assert.match(await tec.page.getByTestId('inv-consumo-exceso').innerText(), /Supera lo estimado: SKU-COCR 1 g/);
  assert.equal(await tec.page.getByTestId('inv-consumo-cobertura').count(), 0, 'no cubre nada aceptado');
  assert.equal(await tec.page.getByTestId('inv-consumo-registrar').isDisabled(), true, 'sin motivo no se registra');
  await elegir(tec.page, tec.page.getByTestId('inv-consumo-motivo-exceso'), 'Capa o aplicación adicional');
  await tec.page.getByTestId('inv-consumo-registrar').click();
  await tec.page.waitForSelector(`text=Consumo registrado en ${up.code}`, {timeout: 15000});
  const [co] = await q(`SELECT co.quantity::text AS q,co.excess_quantity::text AS e,co.excess_reason_code AS m FROM inventory_consumptions co JOIN skus s ON s.id=co.sku_id
    WHERE co.work_id=$1 AND s.code='SKU-COCR' ORDER BY co.number DESC LIMIT 1`, [up.work_id]);
  assert.deepEqual(co, {q: '4.0000', e: '1.0000', m: 'capa_adicional'});
  // 2. Menor consumo de porcelana (5 de 6 g, directo del almacén); el técnico ve la línea pero no puede aceptarla.
  const lot = await loteLibre('SKU-PORC-OPACA', '6');
  const r = await comando(tec.page, '/inventario/consumos', {unit_id: up.id, warehouse_id: principal, lines: [{lot_id: lot, quantity: '5'}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  await aDiferencias(tec.page, 'por_cerrar');
  await tec.page.locator('[data-testid="dif-fila"][data-linea="OT-0013|SKU-PORC-OPACA"]').click();
  await tec.page.getByTestId('dif-detalle').waitFor();
  await tec.page.getByTestId('dif-cantidad-pendiente').waitFor();
  assert.equal(await tec.page.getByTestId('dif-aceptar').count(), 0, 'el técnico no tiene produccion.aceptar_diferencias');
  assert.deepEqual(tec.errores, []);
  await tec.context.close();

  // 3. Coordinación ve los límites antes de confirmar y acepta el menor consumo: cierra todo el pendiente y libera la reserva
  //    que sobra, sin movimientos ni consumo. Deja además en revisión técnica el colorante de OT-0010 (consumo cero).
  const coord = await login('coordinador');
  await aDiferencias(coord.page, 'por_cerrar');
  await coord.page.locator('[data-testid="dif-fila"][data-linea="OT-0013|SKU-PORC-OPACA"]').click();
  await coord.page.getByTestId('dif-detalle').waitFor();
  assert.deepEqual(await Promise.all(['estimado', 'real', 'pendiente'].map(k => coord.page.getByTestId(`dif-cantidad-${k}`).innerText())), ['6 g', '5 g', '1 g']);
  const movimientos = async workId => (await q('SELECT count(*)::int AS n FROM stock_movements WHERE work_id=$1', [workId]))[0].n;
  const antes = await movimientos(up.work_id);
  await coord.page.getByTestId('dif-aceptar').click();
  await coord.page.getByTestId('dif-motivo').waitFor();
  assert.equal(await coord.page.getByTestId('dif-limites').count(), 0, 'sin nota de alcance con fórmulas (B5)');
  await coord.page.getByTestId('dif-motivo').fill('Capa de opaco más delgada que lo estimado (e2e)');
  await coord.page.getByTestId('dif-aceptar-enviar').click();
  await coord.page.waitForSelector('text=/Diferencia DIF-\\d{5} aceptada/', {timeout: 15000});
  const [dif] = await q(`SELECT d.status,d.cause,d.quantity::text AS q,d.requested_by::text AS por FROM inventory_demand_differences d JOIN skus s ON s.id=d.sku_id
    WHERE d.work_id=$1 AND s.code='SKU-PORC-OPACA' ORDER BY d.number DESC LIMIT 1`, [up.work_id]);
  assert.deepEqual(dif, {status: 'aceptada', cause: 'menor_consumo', q: '1.0000', por: COORDINADOR_ID});
  assert.equal(await movimientos(up.work_id), antes, 'aceptar no mueve existencias');
  const [res] = await q(`SELECT r.status FROM stock_reservations r JOIN skus s ON s.id=r.sku_id WHERE r.work_id=$1 AND s.code='SKU-PORC-OPACA' ORDER BY r.created_at DESC LIMIT 1`,
    [up.work_id]);
  assert.equal(res.status, 'cancelada', 'la reserva que sobraba se liberó');
  const [o10] = await q(`SELECT w.id AS work_id,s.id AS sku_id FROM works w JOIN order_admin oa ON oa.order_id=w.order_id CROSS JOIN skus s
    WHERE oa.folio='OT-0010' AND s.code='SKU-COLORANTE'`);
  const enRevision = await comando(coord.page, '/inventario/diferencias', {work_id: o10.work_id, sku_id: o10.sku_id, cause: 'no_necesario',
    reason: 'El color se logrará sin caracterización (e2e)', expected_work_revision: '1', expected_pending: '0.2'});
  assert.deepEqual([enRevision.status, enRevision.body.status], [201, 'en_revision'], JSON.stringify(enRevision.body));
  assert.deepEqual(coord.errores, []);
  await coord.context.close();

  // 4. Después de aceptar, el técnico registra 1 g más de porcelana: la hoja avisa que cubre lo aceptado y pide su constancia.
  tec = await login('tecnico');
  await abrirModulo(tec.page, 'Inventarios');
  await abrirVistaInventarios(tec.page, 'consumo-pu');
  await tec.page.getByTestId('inv-consumo-abrir').click();
  await elegir(tec.page, tec.page.getByTestId('inv-consumo-up'), new RegExp(`^${up.code} · OT-0013`));
  await tec.page.getByTestId('inv-consumo-material-SKU-PORC-OPACA').waitFor();
  assert.match(await tec.page.getByTestId('inv-consumo-material-SKU-PORC-OPACA').innerText(), /estimado 6 g · real 5 g · aceptado 1 g · por consumir 0 g/);
  await elegir(tec.page, tec.page.getByTestId('inv-consumo-sku-0'), /^SKU-PORC-OPACA/);
  await tec.page.getByTestId('inv-consumo-lote-0').click();
  await tec.page.locator('[role="option"]:not([data-disabled])').filter({hasText: 'sugerido (vence primero)'}).click();
  await tec.page.getByTestId('inv-consumo-cantidad-0').fill('1');
  await tec.page.getByTestId('inv-consumo-cobertura').waitFor();
  assert.match(await tec.page.getByTestId('inv-consumo-cobertura').innerText(), /SKU-PORC-OPACA 1 g \(aceptado 1 g\)/);
  assert.equal(await tec.page.getByTestId('inv-consumo-exceso').count(), 0, 'no es consumo superior: no supera el estimado');
  assert.equal(await tec.page.getByTestId('inv-consumo-registrar').isDisabled(), true, 'sin constancia no se registra');
  await tec.page.getByTestId('inv-consumo-constancia').click();
  await tec.page.getByTestId('inv-consumo-registrar').click();
  await tec.page.waitForSelector(`text=Consumo registrado en ${up.code}`, {timeout: 15000});
  const [cob] = await q(`SELECT co.excess_quantity::text AS e,co.covered_accepted_quantity::text AS c FROM inventory_consumptions co JOIN skus s ON s.id=co.sku_id
    WHERE co.work_id=$1 AND s.code='SKU-PORC-OPACA' ORDER BY co.number DESC LIMIT 1`, [up.work_id]);
  assert.deepEqual(cob, {e: '0.0000', c: '1.0000'});
  await aDiferencias(tec.page, 'cobertura_duplicada');
  await tec.page.locator('[data-testid="dif-fila"][data-linea="OT-0013|SKU-PORC-OPACA"]').click();
  await tec.page.getByTestId('dif-cobertura-duplicada').waitFor();
  assert.deepEqual(await Promise.all(['real', 'aceptado', 'vigente', 'pendiente'].map(k => tec.page.getByTestId(`dif-cantidad-${k}`).innerText())), ['6 g', '1 g', '0 g', '0 g']);
  assert.match(await tec.page.getByTestId('dif-cobertura-duplicada').innerText(), /cubrió 1 g de lo aceptado.*Está por revisar: ratifica la diferencia/s);
  // D25: el técnico no acepta diferencias, así que no ve ratificar ni revocar (el servidor lo rechaza igual).
  assert.equal(await tec.page.locator('[data-testid^="dif-ratificar-"], [data-testid^="dif-revocar-"]').count(), 0);
  assert.deepEqual(tec.errores, []);
  await tec.context.close();
  // Quien aceptó recibió el aviso; Coordinación la ratifica con motivo (revocar se prueba en diferencias-cobertura.test.js):
  // sigue contando su parte vigente y la línea deja de estar por revisar.
  const [aviso] = await q(`SELECT count(*)::int AS n FROM notifications WHERE kind='inventario.diferencia_contradicha' AND audience_user_id=$1`, [COORDINADOR_ID]);
  assert.ok(aviso.n >= 1, 'quien aceptó recibe el aviso');
  const coord2 = await login('coordinador');
  await aDiferencias(coord2.page, 'cobertura_por_revisar');
  await coord2.page.locator('[data-testid="dif-fila"][data-linea="OT-0013|SKU-PORC-OPACA"]').click();
  await coord2.page.getByTestId('dif-cobertura-duplicada').waitFor();
  await coord2.page.locator('[data-testid^="dif-ratificar-"]').first().click();
  assert.equal(await coord2.page.getByTestId('dif-cobertura-enviar').isDisabled(), true, 'sin motivo no se ratifica');
  await coord2.page.getByTestId('dif-cobertura-motivo').fill('El gramo extra fue un retoque; lo aceptado sigue valiendo (e2e)');
  await coord2.page.getByTestId('dif-cobertura-enviar').click();
  await coord2.page.waitForSelector('text=/Diferencia DIF-\\d{5} ratificada/', {timeout: 15000});
  const [rv] = await q(`SELECT outcome,duplicated::text AS dup,created_by::text AS por FROM inventory_difference_reviews WHERE work_id=$1`, [up.work_id]);
  assert.deepEqual(rv, {outcome: 'ratificada', dup: '1.0000', por: COORDINADOR_ID});
  await coord2.page.getByTestId('dif-cobertura-duplicada').filter({hasText: 'Ya se ratificó con esta cobertura'}).waitFor();
  assert.equal(await coord2.page.locator('[data-testid^="dif-ratificar-"], [data-testid^="dif-revocar-"]').count(), 0, 'ratificada: ya no se ofrece');
  await coord2.page.locator('[data-testid^="dif-cobertura-revision-"]').filter({hasText: /Ratificada con 1 g/}).waitFor();
  assert.deepEqual(coord2.errores, []);
  await coord2.context.close();

  // 5. Calidad confirma la diferencia que la semilla dejó en revisión (OT-0016) y no confirma la de OT-0010, sin mover material.
  const [rev] = await q(`SELECT 'DIF-'||lpad(d.number::text,5,'0') AS folio FROM inventory_demand_differences d JOIN order_admin oa ON oa.order_id=d.order_id
    WHERE oa.folio='OT-0016' AND d.status='en_revision'`);
  assert.ok(rev, 'la semilla deja una diferencia en revisión');
  const cal = await login('calidad');
  await aDiferencias(cal.page, 'en_revision');
  await cal.page.locator('[data-testid="dif-fila"][data-linea="OT-0016|SKU-COLORANTE"]').click();
  await cal.page.getByTestId(`dif-revisar-${rev.folio}`).click();
  await cal.page.getByTestId('dif-revision-nota').fill('Verificado con el técnico: el color no requirió caracterización (e2e)');
  await cal.page.getByTestId('dif-revision-enviar').click();
  await cal.page.waitForSelector(`text=Diferencia ${rev.folio} confirmada`, {timeout: 15000});
  const [fin] = await q(`SELECT d.status,d.review_result,d.reviewed_by::text AS por FROM inventory_demand_differences d WHERE 'DIF-'||lpad(d.number::text,5,'0')=$1`, [rev.folio]);
  assert.deepEqual(fin, {status: 'aceptada', review_result: 'confirmada', por: CALIDAD_ID});
  await cal.page.getByTestId(`dif-registro-${rev.folio}`).getByText(/Confirmada por/).waitFor();
  await cal.page.keyboard.press('Escape');
  await cal.page.getByTestId('dif-detalle').waitFor({state: 'detached'});
  const movO10 = await movimientos(o10.work_id);
  await cal.page.getByTestId('dif-filtro-en_revision').click();
  await cal.page.locator('[data-testid="dif-fila"][data-linea="OT-0010|SKU-COLORANTE"]').click();
  await cal.page.getByTestId(`dif-revisar-${enRevision.body.folio}`).click();
  await elegir(cal.page, cal.page.getByTestId('dif-revision-resultado'), /^No confirmar/);
  assert.equal(await cal.page.getByTestId('dif-revision-aviso').count(), 0, 'sin nota de reglas internas (B5)');
  await elegir(cal.page, cal.page.getByTestId('dif-revision-motivo'), 'Información insuficiente');
  await cal.page.getByTestId('dif-revision-nota').fill('Falta la foto del color logrado (e2e)');
  await cal.page.getByTestId('dif-revision-enviar').click();
  await cal.page.waitForSelector(`text=Diferencia ${enRevision.body.folio} no confirmada`, {timeout: 15000});
  const [noConf] = await q(`SELECT d.status,d.review_result,d.review_reason FROM inventory_demand_differences d WHERE d.id=$1`, [enRevision.body.difference_id]);
  assert.deepEqual(noConf, {status: 'no_confirmada', review_result: 'no_confirmada', review_reason: 'informacion_insuficiente'});
  assert.equal(await movimientos(o10.work_id), movO10, 'no confirmar no mueve material');
  const [res10] = await q(`SELECT r.status FROM stock_reservations r WHERE r.work_id=$1 AND r.sku_id=$2 ORDER BY r.created_at DESC LIMIT 1`, [o10.work_id, o10.sku_id]);
  assert.equal(res10.status, 'reservada', 'ni libera la reserva: la línea sigue pendiente');
  await cal.page.getByTestId(`dif-registro-${enRevision.body.folio}`).getByText(/No confirmada \(Información insuficiente\)/).waitFor();
  await cal.page.keyboard.press('Escape');
  await cal.page.getByTestId('dif-detalle').waitFor({state: 'detached'});
  // 6. Reportes: diferencias por causa y estado, consumo superior por motivo y la cobertura duplicada vigente.
  await abrirVistaInventarios(cal.page, 'solo-reportes');
  await cal.page.getByTestId('inv-rep-diferencias').waitFor();
  const texto = await cal.page.getByTestId('inv-rep-diferencias').innerText();
  assert.match(texto, /Menor consumo · aceptada/);
  assert.match(texto, /No fue necesario · no confirmada/);
  assert.match(texto, /Capa o aplicación adicional · SKU-COCR/);
  const duplicada = await cal.page.getByTestId('inv-rep-cobertura-duplicada').innerText();
  assert.match(duplicada, /OT-0013 · trabajo 1 · SKU-PORC-OPACA/);
  assert.match(duplicada, /OT-0032 · trabajo 1 · SKU-PORC-OPACA/, 'el caso sembrado');
  // 7. Fuera de D20: la línea de disco atendida por una unidad abierta (OT-0024) no se presenta como conciliada.
  await abrirVistaInventarios(cal.page, 'diferencias');
  await cal.page.getByTestId('dif-filtro-fuera_d20').click();
  await cal.page.locator('[data-testid="dif-fila"][data-linea="OT-0024|SKU-ZIR-DISCO"]').click();
  await cal.page.getByTestId('dif-fuera-d20').waitFor();
  assert.equal(await cal.page.getByTestId('dif-cantidad-pendiente').innerText(), 'no aplica');
  assert.equal(await cal.page.getByTestId('dif-cantidad-aceptado').count(), 0);
  assert.deepEqual(cal.errores, []);
  await cal.context.close();
});
