// Bloque A (docs/ERP-PENDIENTES.md): permisos de participación de destajo y de merma, y aviso de tope de crédito en la
// revisión. Cada prueba recorre la interfaz con inicio de sesión real en Keycloak, llama a la API con la sesión del navegador
// (casos permitidos y denegados) y consulta la base: un rechazo no deja escrituras parciales y quien no tiene permiso de
// economía no recibe datos económicos. MODIFICA datos: solo contra una base de PRUEBA, con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso bloque_a --web 3022 --api 3122 -- node --test --test-concurrency=1 tests/erp-bloque-a.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {chromium} from 'playwright';

import {abrirVistaProduccion, BUSCAR_ORDENES} from './_produccion.mjs';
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
// Comando con la sesión del navegador (CSRF + clave de idempotencia); devuelve la clave para buscarla en `operations`.
const comando = (page, path, body) => page.evaluate(async ({path, body}) => {
  const s = await (await fetch('/api/v1/session')).json();
  const key = crypto.randomUUID();
  const r = await fetch(`/api/v1${path}`, {method: 'POST', headers: {'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf_token, 'Idempotency-Key': key},
    body: JSON.stringify(body)});
  return {status: r.status, body: await r.json().catch(() => null), key};
}, {path, body});
const lectura = (page, path) => page.evaluate(async (p) => {
  const r = await fetch(`/api/v1${p}`);
  return {status: r.status, body: await r.json().catch(() => null)};
}, path);
const operaciones = async key => (await q('SELECT count(*)::int AS n FROM operations WHERE operation_id=$1', [key]))[0].n;
async function irAProduccion(page) {
  await abrirModulo(page, 'Producción');
  await page.waitForSelector('section[aria-label^="Estación"]');
}
// Completar desde el tablero; si la estación tiene material previsto, se completa sin registrar consumo.
async function completadaOConConsumo(page, code) {
  const dialogo = page.getByRole('dialog').filter({hasText: 'Material previsto'});
  await Promise.race([page.waitForSelector(`text=${code} →`, {timeout: 15000}).catch(() => {}), dialogo.waitFor({timeout: 15000}).catch(() => {})]);
  if (await dialogo.isVisible()) await dialogo.getByRole('button', {name: 'Completar sin registrar'}).click();
  await page.waitForSelector(`text=${code} →`, {timeout: 15000});
}
async function abrirOrden(page, folio) {
  await page.getByPlaceholder(BUSCAR_ORDENES).fill(folio);
  await page.locator('table tbody tr').filter({hasText: folio}).first().click();
  await page.getByRole('dialog').filter({hasText: folio}).getByText('Progreso productivo').first().waitFor({timeout: 20000});
}

test('A1 · participación desde el avance: sin destajo.registrar, 403 sin efectos; el técnico completa desde el tablero; Coordinación la declara', async () => {
  // UP en una estación operativa con al menos dos pasos operativos más por delante (para avanzar dos veces sin llegar a Calidad).
  const [u] = await q(`SELECT pu.id,pu.code,pu.revision::text AS revision FROM production_units pu JOIN stations s ON s.id=pu.station_id
    WHERE pu.status='en_flujo' AND s.kind='operativa' AND NOT EXISTS(SELECT 1 FROM reworks r WHERE r.unit_id=pu.id AND r.status<>'completado')
      AND (SELECT count(*) FROM route_nodes n JOIN stations x ON x.id=n.station_id WHERE n.route_id=pu.route_id AND n.version=pu.route_version
        AND n.ordinal IN (pu.node_ordinal+1, pu.node_ordinal+2) AND x.kind='operativa')=2
    ORDER BY pu.unit_number DESC LIMIT 1`);
  assert.ok(u, 'hay una UP con dos pasos operativos por delante');
  const huella = async () => (await q(`SELECT pu.node_ordinal,pu.station_id,pu.revision::text AS revision,pu.status,
      (SELECT count(*)::int FROM production_unit_events e WHERE e.unit_id=pu.id) AS eventos_up,
      (SELECT count(*)::int FROM piecework_participations p WHERE p.unit_id=pu.id) AS participaciones,
      (SELECT count(*)::int FROM piecework_quarantine x WHERE x.unit_id=pu.id) AS cuarentena,
      (SELECT count(*)::int FROM inventory_consumptions ic WHERE ic.production_unit_id=pu.id) AS consumos,
      (SELECT count(*)::int FROM business_events b WHERE b.order_id=pu.order_id) AS eventos_negocio,
      (SELECT count(*)::int FROM audit_entries a WHERE a.entity_id=pu.id) AS auditoria
    FROM production_units pu WHERE pu.id=$1`, [u.id]))[0];
  const [{id: responsable}] = await q("SELECT id FROM staff_members WHERE employee_code='EMP-01'");
  const participacion = {staff_id: responsable, evidencia: false, completitud: 'completa'};

  // Denegado: el técnico opera el flujo, pero no registra destajo.
  const tec = await login('tecnico');
  const antes = await huella();
  const r = await comando(tec.page, `/produccion/unidades/${u.id}/avance`, {expected_revision: u.revision, participacion});
  assert.equal(r.status, 403, JSON.stringify(r.body));
  assert.equal(r.body.code, 'NO_AUTORIZADO');
  assert.deepEqual(await huella(), antes, 'sin avance, participación, cuarentena, consumos, eventos ni auditoría');
  assert.equal(await operaciones(r.key), 0, 'ni registro de la operación');
  // Permitido: desde el tablero (que no envía participación) el técnico completa la estación como siempre.
  await irAProduccion(tec.page);
  await tec.page.locator(`article[aria-label="Unidad de Producción ${u.code}"]`).getByRole('button', {name: 'Completar estación'}).click();
  await completadaOConConsumo(tec.page, u.code);
  const tras = await huella();
  assert.ok(tras.node_ordinal > antes.node_ordinal, 'la UP avanzó');
  assert.equal(tras.participaciones, antes.participaciones, 'ninguna participación nueva: la visita queda «sin registro»');
  const [salida] = await q(`SELECT data ? 'participacion' AS con FROM production_unit_events WHERE unit_id=$1 AND type='salida' ORDER BY seq DESC LIMIT 1`, [u.id]);
  assert.equal(salida.con, false);
  assert.deepEqual(tec.errores, []);
  await tec.context.close();

  // Permitido: Coordinación (opera y registra destajo) declara la participación; se ve en Producción › Destajo.
  const coord = await login('coordinador');
  const [rv] = await q('SELECT revision::text AS r FROM production_units WHERE id=$1', [u.id]);
  const ok = await comando(coord.page, `/produccion/unidades/${u.id}/avance`, {expected_revision: rv.r, participacion});
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal((await huella()).participaciones, tras.participaciones + 1, 'una participación nueva');
  const [p] = await q('SELECT code FROM piecework_participations WHERE unit_id=$1 ORDER BY created_at DESC LIMIT 1', [u.id]);
  assert.ok(p, 'participación materializada');
  await abrirModulo(coord.page, 'Producción');
  await abrirVistaProduccion(coord.page, 'destajo');
  await coord.page.getByTestId(`unidad-${u.code}`).click();
  await coord.page.getByTestId(`participacion-${p.code}`).waitFor({timeout: 15000});
  assert.deepEqual(coord.errores, []);
  await coord.context.close();
});

test('A2 · unidad abierta: con remanente solo cierra quien ajusta inventario (control oculto y 403 sin efectos); sin remanente el técnico cierra sin merma', async () => {
  // Preparación con comandos reales de Almacén: dos unidades abiertas de disco de zirconio (se abren en la Bodega).
  const [principal] = await q("SELECT id FROM warehouses WHERE id=(SELECT 'a1a1a1a1-0000-4000-8000-000000000001'::uuid)");
  const [lote] = await q(`SELECT b.lot_id FROM stock_balances b JOIN stock_lots l ON l.id=b.lot_id JOIN skus s ON s.id=l.sku_id
    WHERE s.code='SKU-ZIR-DISCO' AND b.warehouse_id=$1 AND b.on_hand>=2 AND l.expires_at>current_date ORDER BY b.on_hand DESC LIMIT 1`, [principal.id]);
  assert.ok(lote, 'hay discos de zirconio en el almacén principal');
  const [up] = await q("SELECT id FROM production_units WHERE status='en_flujo' ORDER BY unit_number LIMIT 1");
  const alm = await login('almacen');
  const abrir = () => comando(alm.page, '/inventario/unidades-abiertas', {lot_id: lote.lot_id, machine: 'Fresadora (e2e)'});
  const u1 = await abrir(), u2 = await abrir();
  assert.equal(u1.status, 201, JSON.stringify(u1.body));
  assert.equal(u2.status, 201, JSON.stringify(u2.body));
  const huella = async id => (await q(`SELECT ou.status,ou.revision::text AS revision,
      (SELECT count(*)::int FROM inventory_losses l WHERE l.open_unit_id=ou.id) AS mermas,
      (SELECT count(*)::int FROM stock_movements m WHERE m.lot_id=ou.lot_id) AS movimientos,
      (SELECT coalesce(sum(on_hand),0)::text FROM stock_balances b WHERE b.lot_id=ou.lot_id) AS existencia,
      (SELECT count(*)::int FROM audit_entries x WHERE x.entity_id=ou.id) AS auditoria
    FROM inventory_open_units ou WHERE ou.id=$1`, [id]))[0];
  const filaDe = (page, folio) => page.locator('tr').filter({hasText: folio});
  const pestanaUnidades = async page => {
    await abrirModulo(page, 'Inventarios');
    await abrirVistaInventarios(page, 'unidades');
  };

  // Técnico (consume, no ajusta): con remanente no ve «Cerrar» y el servidor responde 403 sin efectos.
  const tec = await login('tecnico');
  await pestanaUnidades(tec.page);
  const fila1 = filaDe(tec.page, u1.body.folio);
  await fila1.getByTestId('inv-ua-atribuir').waitFor({timeout: 20000});
  assert.equal(await fila1.getByTestId('inv-ua-cerrar').count(), 0, 'sin control de cierre con remanente');
  await fila1.getByTestId('inv-ua-cerrar-requiere').waitFor();
  const antes = await huella(u1.body.open_unit_id);
  const no = await comando(tec.page, `/inventario/unidades-abiertas/${u1.body.open_unit_id}/cierre`, {expected_revision: antes.revision, reason_code: 'remanente', note: 'Sin permiso (e2e)'});
  assert.equal(no.status, 403, JSON.stringify(no.body));
  assert.equal(no.body.code, 'NO_AUTORIZADO');
  assert.deepEqual(await huella(u1.body.open_unit_id), antes, 'sin cierre, merma, movimientos ni cambio de existencias');
  assert.equal(await operaciones(no.key), 0);
  // Sin remanente: el técnico atribuye todo y cierra desde la interfaz, sin merma, con su permiso de consumir.
  const atr = await comando(tec.page, `/inventario/unidades-abiertas/${u1.body.open_unit_id}/atribucion`, {unit_id: up.id, quantity: '1'});
  assert.equal(atr.status, 201, JSON.stringify(atr.body));
  assert.equal(atr.body.remaining, '0.0000');
  await tec.page.reload();
  await tec.page.waitForSelector('[data-testid="aviso-entorno"]');
  await pestanaUnidades(tec.page);
  await filaDe(tec.page, u1.body.folio).getByTestId('inv-ua-cerrar').click();
  const dialogo = tec.page.getByRole('dialog').filter({hasText: `Cerrar ${u1.body.folio}`});
  await dialogo.getByText('Sin remanente: la unidad se cierra sin registrar merma.').waitFor();
  await dialogo.getByPlaceholder('Describe el motivo…').fill('Disco consumido por completo (e2e)');
  await dialogo.getByRole('button', {name: 'Cerrar unidad'}).click();
  await tec.page.waitForSelector(`text=${u1.body.folio} cerrada`);
  const cerrada = await huella(u1.body.open_unit_id);
  assert.deepEqual([cerrada.status, cerrada.mermas], ['cerrada', 0]);
  // D13: la UP usa 0.4 de la segunda unidad; al cerrarla con remanente, la merma (0.6) se reparte a su trabajo.
  const atr2 = await comando(tec.page, `/inventario/unidades-abiertas/${u2.body.open_unit_id}/atribucion`, {unit_id: up.id, quantity: '0.4'});
  assert.equal(atr2.status, 201, JSON.stringify(atr2.body));
  assert.deepEqual(tec.errores, []);
  await tec.context.close();

  // Almacén (ajusta inventario): con remanente ve «Cerrar» y el cierre registra la merma.
  await pestanaUnidades(alm.page);
  await filaDe(alm.page, u2.body.folio).getByTestId('inv-ua-cerrar').click();
  const d2 = alm.page.getByRole('dialog').filter({hasText: `Cerrar ${u2.body.folio}`});
  await d2.getByText(/se registra como merma/).waitFor();
  await d2.getByPlaceholder('Describe el motivo…').fill('Remanente no aprovechable (e2e)');
  await d2.getByRole('button', {name: 'Cerrar unidad'}).click();
  await alm.page.getByText(new RegExp(`${u2.body.folio} cerrada.*repartida entre`)).first().waitFor();
  const conMerma = await huella(u2.body.open_unit_id);
  assert.deepEqual([conMerma.status, conMerma.mermas], ['cerrada', 1]);
  const reparto = await q(`SELECT a.quantity::text AS quantity FROM inventory_loss_allocations a JOIN production_units pu ON pu.work_id=a.work_id
    WHERE a.open_unit_id=$1 AND pu.id=$2`, [u2.body.open_unit_id, up.id]);
  assert.deepEqual(reparto.map(x => x.quantity), ['0.6000'], 'la merma se carga al trabajo que usó la unidad');
  assert.deepEqual(alm.errores, []);
  await alm.context.close();
});

test('A3 · aviso de tope de crédito: informativo, solo con permiso de economía; el ajuste lo enciende y lo apaga; aprobar no se bloquea', async () => {
  // Una orden en revisión con importe de lista (sin precios faltantes), de un cliente activo.
  const candidatas = await q(`SELECT oa.order_id AS id,oa.folio,o.customer_id FROM order_admin oa JOIN orders o ON o.id=oa.order_id
    JOIN customer_profiles cp ON cp.customer_id=o.customer_id WHERE oa.review_status='en_revision' AND cp.status='activo' ORDER BY oa.folio_number`);
  const adm = await login('admin-lab');
  let orden = null, cot = null;
  for (const c of candidatas) {
    const r = await lectura(adm.page, `/tablero/ordenes/${c.id}/cotizacion`);
    if (r.status === 200 && r.body.pricing?.total) { orden = c; cot = r.body; break; }
  }
  assert.ok(orden, 'una orden en revisión con importe de lista');
  // Preparación en la base de prueba: límite de crédito por debajo del saldo más esta orden.
  await db.query('UPDATE customer_profiles SET credit_limit=1,revision=revision+1 WHERE customer_id=$1', [orden.customer_id]);
  const [{saldo}] = await q(`SELECT coalesce(sum(ch.amount-coalesce((SELECT sum(a.amount) FROM payment_applications a WHERE a.charge_id=ch.id),0)
      -coalesce((SELECT sum(x.amount) FROM charge_credits x WHERE x.charge_id=ch.id),0)),0)::numeric(14,2)::text AS saldo
    FROM charges ch WHERE ch.customer_id=$1`, [orden.customer_id]);
  const [{total}] = await q('SELECT ($1::numeric+$2::numeric)::numeric(14,2)::text AS total', [saldo, cot.pricing.total]);

  // Sin economía (Coordinación revisa): ni aviso ni importes, y la respuesta que recibió la interfaz no trae datos económicos.
  const coord = await login('coordinador');
  await abrirOrden(coord.page, orden.folio);
  const [respuesta] = await Promise.all([
    coord.page.waitForResponse(x => x.url().includes(`/api/v1/tablero/ordenes/${orden.id}/cotizacion`) && x.status() === 200),
    coord.page.getByRole('button', {name: 'Revisar'}).click(),
  ]);
  const recibido = await respuesta.json();
  assert.ok(!('balance' in recibido.customer) && !('credit_limit' in recibido.customer), 'sin saldo ni límite');
  assert.deepEqual(Object.keys(recibido.pricing).sort(), ['missing_prices', 'visible'], 'sin importes');
  const dialogoCoord = coord.page.getByRole('dialog').filter({hasText: 'no tienes permiso para ver importes'});
  await dialogoCoord.waitFor();
  assert.equal(await coord.page.getByTestId('aviso-tope-credito').count(), 0);
  assert.equal(await dialogoCoord.getByText(/saldo \$/).count(), 0);
  assert.deepEqual(coord.errores, []);
  await coord.context.close();

  // Con economía (Administración): el aviso aparece con los importes de la base.
  const revisar = async () => {
    // Cierra el diálogo de revisión y la hoja de la orden, si están abiertos, y vuelve a abrirlos (la cotización se relee).
    for (let i = 0; i < 3 && await adm.page.locator('[role="dialog"]').count(); i++) await adm.page.keyboard.press('Escape');
    await adm.page.waitForFunction(() => !document.querySelector('[role="dialog"]'));
    await abrirOrden(adm.page, orden.folio);
    await Promise.all([
      adm.page.waitForResponse(x => x.url().includes(`/api/v1/tablero/ordenes/${orden.id}/cotizacion`) && x.status() === 200),
      adm.page.getByRole('button', {name: 'Revisar'}).click(),
    ]);
    await adm.page.getByRole('dialog').filter({hasText: 'Importe según la lista de precios del cliente'}).waitFor();
  };
  await revisar();
  const aviso = adm.page.getByTestId('aviso-tope-credito');
  await aviso.waitFor();
  assert.deepEqual([await aviso.getAttribute('data-saldo'), await aviso.getAttribute('data-importe'), await aviso.getAttribute('data-total'), await aviso.getAttribute('data-limite')],
    [saldo, cot.pricing.total, total, '1.00'], 'saldo de la base + importe de la cotización frente al límite');
  assert.match(await aviso.innerText(), /Es un aviso: puedes aprobar/);

  // El ajuste tiene efecto real: apagado (Configuración, comando real) no hay aviso; encendido vuelve.
  const ajuste = async valor => {
    const actual = (await lectura(adm.page, '/configuracion/ajustes/finanzas.credito')).body;
    const r = await comando(adm.page, '/configuracion/ajustes/finanzas.credito', {expected_revision: actual.revision,
      payload: {...actual.payload, avisar_tope_credito: valor}, reason: `Prueba del aviso de tope de crédito (e2e): ${valor ? 'encender' : 'apagar'}`});
    assert.equal(r.status, 200, JSON.stringify(r.body));
  };
  await ajuste(false);
  await revisar();
  assert.equal(await adm.page.getByTestId('aviso-tope-credito').count(), 0, 'con el ajuste apagado no hay aviso');
  await ajuste(true);
  await revisar();
  await adm.page.getByTestId('aviso-tope-credito').waitFor();

  // Informativo: la aprobación procede y el cargo usa el mismo importe (el cálculo no cambia).
  await adm.page.getByRole('dialog').getByRole('button', {name: 'Aprobar orden'}).click();
  await adm.page.waitForSelector(`text=${orden.folio} aprobada`, {timeout: 15000});
  const [despues] = await q(`SELECT oa.review_status,(SELECT amount::text FROM charges c WHERE c.order_id=oa.order_id) AS cargo FROM order_admin oa WHERE oa.order_id=$1`, [orden.id]);
  assert.deepEqual(despues, {review_status: 'revisada_conforme', cargo: cot.pricing.total});
  assert.deepEqual(adm.errores, []);
  await adm.context.close();
});
