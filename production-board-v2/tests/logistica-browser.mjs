// Recorrido de navegador del módulo Logística (Playwright + login OIDC real en Keycloak + consultas a PostgreSQL).
// Requiere la base de prueba RECIÉN creada (semilla 065: la orden o22 queda lista sin consolidar) y la API + web en marcha:
//   node dev/erp/base-prueba.mjs logistica --recrear
//   ERP_DB_NAME=innovatech_erp_local_test_logistica ERP_API_PORT=3126 ERP_WEB_PORT=3026 … node apps/api/src/server.js
//   ERP_WEB_PORT=3026 ERP_API_PORT=3126 npm run dev --prefix apps/web
//   APP_ENV=desarrollo ERP_DB_NAME=innovatech_erp_local_test_logistica … node tests/logistica-browser.mjs [carpeta-capturas]
// Cada paso: acción en la interfaz → consulta a la base → (recarga) → persistencia. Roles: logistica (opera), finanzas
// (recibe efectivo), admin-lab (configura celdas), direccion (solo lectura) y tecnico (sin Logística, 403 del servidor).
import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import pg from 'pg';
import {chromium} from 'playwright';
import {abrirModulo, abrirVistaLogistica, esperarEmergenteListo, tieneModulo} from './_modulos.mjs';
import {cargarConfig, ownerDb} from '../apps/api/src/config.js';

const config = cargarConfig();
if (!/_test_/.test(config.db.database)) throw new Error('Solo contra una base de prueba innovatech_erp_local_test_<caso>.');
const origin = config.origin;
const shots = process.argv[2] ?? null;
if (shots) mkdirSync(shots, {recursive: true});
const db = new pg.Pool(ownerDb(config));
const q1 = async (sql, args = []) => (await db.query(sql, args)).rows[0];
const log = (...x) => console.log('·', ...x);
const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000' + '1f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');
// Imagen de evidencia (firma) en la carpeta de capturas o en un directorio temporal propio de esta corrida.
const firma = join(shots ?? mkdtempSync(join(tmpdir(), 'logistica-recorrido-')), 'firma-recibe.png');
writeFileSync(firma, PNG);

// Errores de la página (excepciones de React y errores de consola) de todas las sesiones del recorrido.
const errores = [];
async function login(browser, username) {
  const context = await browser.newContext({viewport: {width: 1440, height: 900}});
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.on('pageerror', (e) => errores.push(`[${username}] pageerror: ${e.message}`));
  // Las respuestas 401/403/409 esperadas por la prueba también se registran en consola como recursos fallidos: se omiten.
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errores.push(`[${username}] console: ${m.text()}`); });
  await page.goto(`${origin}/`);
  await page.getByRole('button', {name: 'Iniciar sesión'}).click();
  await page.locator('#username').fill(username);
  await page.locator('#password').fill('Sintetico-local-123!');
  await page.locator('#kc-login').click();
  await page.waitForURL(`${origin}/`);
  await page.getByRole('navigation', {name: 'Módulos principales'}).waitFor();
  return {context, page};
}
const modulo = (page, name) => abrirModulo(page, name);
const tab = (page, id) => abrirVistaLogistica(page, id);
const toast = (page, text) => page.locator('[data-sonner-toast]').filter({hasText: text}).first().waitFor();
async function opcion(page, trigger, name) {
  await trigger.click();
  await page.getByRole('option', {name}).first().click();
}
const foto = async (page, name) => { if (shots) await page.screenshot({path: join(shots, `${name}.png`), fullPage: false}); };
// Espera a que la base refleje un comando (un aviso visible puede pertenecer a una acción anterior).
async function esperarFila(sql, args, intentos = 50) {
  for (let i = 0; i < intentos; i++) { const r = await q1(sql, args); if (r) return r; await new Promise((ok) => setTimeout(ok, 100)); }
  throw new Error(`Sin fila tras esperar: ${sql}`);
}
async function apiGet(page, path) {return page.request.get(`${origin}/api/v1${path}`);}
async function apiPost(page, path, body) {
  const s = await (await apiGet(page, '/session')).json();
  return page.request.post(`${origin}/api/v1${path}`, {data: body, headers: {Origin: origin, 'X-CSRF-Token': s.csrf_token, 'Idempotency-Key': crypto.randomUUID()}});
}

const browser = await chromium.launch();
try {
  // ── 1. Logística opera la salida completa de la orden OT-0022 (lista en Entrega, semilla) ─────────────────────
  const L = await login(browser, 'logistica');
  const p = L.page;
  await modulo(p, 'Logística');
  // Resumen (ventana emergente): cifras de la operación; «Por armar envío» sustituye a «Por consolidar».
  await p.getByTestId('abrir-resumen-logistica').click();
  await p.getByTestId('resumen-logistica').getByText('Por armar envío').waitFor();
  await esperarEmergenteListo(p, 'resumen-logistica');
  await p.keyboard.press('Escape');
  await p.getByTestId('resumen-logistica').waitFor({state: 'hidden'});
  const folio = (await q1("SELECT folio FROM order_admin WHERE order_id=(SELECT pu.order_id FROM production_units pu WHERE pu.status='lista' AND NOT EXISTS(SELECT 1 FROM logistics_shipment_units su WHERE su.unit_id=pu.id AND su.removed_at IS NULL) ORDER BY pu.unit_number LIMIT 1)")).folio;
  log('orden candidata', folio);
  await p.getByTestId('centro-col-consolidar').getByTestId(`centro-card-${folio}`).waitFor();
  await foto(p, '01-centro');
  // Armar envío con ventana desde Envíos; en coordinación el botón está habilitado (sustituye a la insignia «Coordinación logística»).
  await tab(p, 'envios');
  assert.equal(await p.getByTestId(`crear-envio-${folio}`).isEnabled(), true, 'coordinación puede armar envíos');
  await p.getByTestId(`crear-envio-${folio}`).click();
  await opcion(p, p.getByTestId('ventana-franja'), /Tarde · 16:00–18:00/);
  await p.getByRole('dialog').getByRole('button', {name: 'Armar envío'}).click();
  await toast(p, 'creado con 1 trabajo');
  const env = await q1(`SELECT s.id,s.code,s.window_start::text,p.id AS package_id,p.code AS package_code FROM logistics_shipments s JOIN logistics_packages p ON p.shipment_id=s.id
    JOIN logistics_shipment_units su ON su.shipment_id=s.id JOIN production_units pu ON pu.id=su.unit_id JOIN order_admin oa ON oa.order_id=pu.order_id
    WHERE oa.folio=$1 AND s.status='abierta'`, [folio]);
  assert.equal(env.window_start, '16:00:00');
  log('BD: envío', env.code, 'bulto', env.package_code, 'ventana', env.window_start);
  await foto(p, '02-consolidador');
  // Empaque: se hace en la página del envío (receta completa y sellado con número de sello).
  await p.getByTestId(`fila-envio-${env.code}`).click();
  await p.getByTestId(`envio-${env.code}`).waitFor();
  const card = p.getByTestId(`envio-${env.code}`).getByTestId(`bulto-${env.package_code}`);
  for (const paso of ['caja-rigida', 'bolsa-sellada', 'etiqueta', 'foto-contenido', 'sello-seguridad']) {
    await card.getByTestId(`receta-${env.package_code}-${paso}`).click();
    await p.waitForTimeout(150);
    await card.getByTestId(`receta-${env.package_code}-${paso}`).locator('svg.text-emerald-700').waitFor();
  }
  await card.getByTestId(`sello-${env.package_code}`).fill('SEL-UI-1');
  await card.getByTestId(`sellar-${env.package_code}`).click();
  await toast(p, `${env.package_code} sellado`);
  assert.equal((await q1('SELECT status,seal_number FROM logistics_packages WHERE id=$1', [env.package_id])).seal_number, 'SEL-UI-1');
  log('BD: bulto sellado con SEL-UI-1');
  // Almacén: ubicar en la primera celda libre.
  await tab(p, 'almacen');
  await opcion(p, p.getByTestId('almacen-bulto'), new RegExp(env.package_code));
  const celdaLibre = (await q1(`SELECT code FROM logistics_cells c WHERE NOT blocked AND active AND NOT EXISTS(SELECT 1 FROM logistics_packages p WHERE p.cell_id=c.id) ORDER BY code LIMIT 1`)).code;
  await opcion(p, p.getByTestId('almacen-celda'), `Celda ${celdaLibre}`);
  await p.getByTestId('almacen-ubicar').click();
  await toast(p, `celda ${celdaLibre}`);
  assert.equal((await q1('SELECT c.code FROM logistics_packages p JOIN logistics_cells c ON c.id=p.cell_id WHERE p.id=$1', [env.package_id])).code, celdaLibre);
  log('BD: bulto en celda', celdaLibre);
  await foto(p, '03-almacen');
  // Despacho: nueva ruta (mensajero de la sesión), asignar, publicar.
  await tab(p, 'rutas');
  await p.getByTestId('nueva-ruta').click();
  await p.getByRole('dialog').getByRole('button', {name: 'Crear ruta'}).click();
  await toast(p, 'creada');
  const ruta = await q1("SELECT id,code FROM logistics_routes WHERE status='borrador' ORDER BY route_number DESC LIMIT 1");
  await opcion(p, p.getByTestId(`asignar-${env.code}`), new RegExp(ruta.code));
  await toast(p, `${env.code} → ${ruta.code}`);
  await opcion(p, p.getByTestId('ruta-selector'), new RegExp(ruta.code));
  // H-116: publicar pide confirmación; «Volver» no publica nada.
  await p.getByTestId('publicar-ruta').click();
  await p.getByTestId('confirmar-volver').click();
  await p.getByTestId('confirmar-accion').waitFor({state: 'hidden'});
  assert.equal((await q1('SELECT status FROM logistics_routes WHERE id=$1', [ruta.id])).status, 'borrador', '«Volver» no publica la ruta');
  await p.getByTestId('publicar-ruta').click();
  await p.getByTestId('confirmar-si').click();
  await toast(p, `Ruta ${ruta.code} publicada`);
  assert.equal((await q1('SELECT status FROM logistics_routes WHERE id=$1', [ruta.id])).status, 'publicada');
  assert.equal((await q1('SELECT route_id FROM logistics_shipments WHERE id=$1', [env.id])).route_id, ruta.id);
  log('BD: ruta', ruta.code, 'publicada con', env.code);
  await foto(p, '04-despacho');
  // Entregas: cargar (antes «Escanear») y entregar con foto/firma, quién recibe y efectivo cobrado.
  await tab(p, 'entregas');
  const parada = p.getByTestId(`parada-${env.code}`);
  await parada.getByTestId(`escanear-${env.code}`).click();
  await toast(p, 'bulto(s) cargados');
  assert.equal((await q1('SELECT status FROM logistics_shipments WHERE id=$1', [env.id])).status, 'en_ruta');
  // El despacho en curso aparece en Acuses (antes Seguimiento de Flujo y Entregas) con su ruta, y el Resumen cuenta «En camino».
  const despacho = await q1('SELECT code FROM logistics_dispatches WHERE shipment_id=$1', [env.id]);
  await tab(p, 'acuses');
  const filaDesp = p.getByTestId(`acuse-${despacho.code}`);
  await filaDesp.waitFor();
  await filaDesp.getByText(ruta.code).waitFor();
  await p.getByTestId('abrir-resumen-logistica').click();
  await p.getByTestId('resumen-logistica').getByText('En camino').waitFor();
  await esperarEmergenteListo(p, 'resumen-logistica');
  await p.keyboard.press('Escape');
  log('Acuses: el seguimiento muestra', despacho.code, 'en ruta con', ruta.code);
  await foto(p, '04b-acuses-en-ruta');
  await tab(p, 'entregas');
  await parada.getByTestId(`entregar-${env.code}`).click();
  await p.getByTestId('entrega-recibe').fill('Lic. Beatriz Soto (recepción, prueba UI)');
  await p.getByTestId('entrega-evidencia').setInputFiles(firma);
  await toast(p, `Foto adjunta a ${env.code}`);
  await p.getByTestId('entrega-monto').fill('150.00');
  await foto(p, '05-entrega');
  await p.getByTestId('entrega-confirmar').click();
  await toast(p, 'Entrega confirmada');
  const ent = await q1(`SELECT d.source,d.received_by,(SELECT count(*)::int FROM logistics_dispatch_deliveries x WHERE x.delivery_id=d.id) AS ligada,oa.delivered_at IS NOT NULL AS orden_entregada
    FROM order_deliveries d JOIN order_admin oa ON oa.order_id=d.order_id WHERE oa.folio=$1`, [folio]);
  assert.deepEqual([ent.source, ent.ligada, ent.orden_entregada], ['logistica', 1, true]);
  const cash = await q1("SELECT id,folio,status,amount::text FROM logistics_cash_custody WHERE shipment_id=$1", [env.id]);
  assert.deepEqual([cash.status, cash.amount], ['en_custodia', '150.00']);
  log('BD: entrega', ent.source, '·', ent.received_by, '· orden entregada · efectivo', cash.folio, cash.amount);
  // Recepción final: cerrar el acuse (vista Acuses).
  await tab(p, 'acuses');
  const acuse = await q1('SELECT code FROM logistics_dispatches WHERE shipment_id=$1', [env.id]);
  await p.getByTestId(`cerrar-${acuse.code}`).click();
  await p.getByTestId('confirmar-si').click(); // H-116: confirmación antes de ejecutar
  await toast(p, `${acuse.code} cerrado`);
  assert.ok((await q1('SELECT closed_at FROM logistics_dispatches WHERE code=$1', [acuse.code])).closed_at);
  log('BD: acuse', acuse.code, 'cerrado');
  await foto(p, '06-acuse');
  // Caja: entregar el efectivo a Finanzas.
  await tab(p, 'caja');
  await p.getByTestId(`handoff-${cash.folio}`).click();
  await p.getByRole('dialog').getByRole('button', {name: 'Registrar entrega'}).click();
  await toast(p, `${cash.folio} entregado a Finanzas`);
  assert.equal((await q1('SELECT status FROM logistics_cash_custody WHERE id=$1', [cash.id])).status, 'entregado');
  // Persistencia tras recargar.
  await p.reload();
  await modulo(p, 'Logística');
  await tab(p, 'caja');
  await p.getByTestId(`caja-${cash.folio}`).getByText('Entregado a Finanzas').waitFor();
  log('Recarga: la caja conserva', cash.folio, 'entregado a Finanzas');
  // Recolecciones: programar, recibir en mostrador y vincular una orden existente del cliente.
  await tab(p, 'recolecciones');
  await p.getByTestId('nueva-recoleccion').click();
  await opcion(p, p.getByTestId('recoleccion-cliente'), /Centro Dental Sonrisa Centro/);
  await p.getByRole('dialog').getByRole('button', {name: 'Programar'}).click();
  await toast(p, 'programada');
  const rc = await q1('SELECT id,code FROM logistics_pickups ORDER BY pickup_number DESC LIMIT 1');
  const fila = p.getByTestId(`rc-${rc.code}`);
  await fila.getByTestId(`recibir-${rc.code}`).click();
  await p.getByTestId('recibir-casos').fill('1');
  await p.getByRole('dialog').getByRole('button', {name: 'Registrar recepción'}).click();
  await toast(p, `${rc.code} recibida`);
  await fila.getByTestId(`vincular-${rc.code}`).click();
  await p.getByTestId('vincular-orden').click();
  const opt = p.getByRole('option').first();
  const textoOrden = await opt.textContent();
  await opt.click();
  await p.getByRole('dialog').getByRole('button', {name: 'Vincular'}).click();
  await toast(p, 'vinculada');
  const link = await q1('SELECT oa.folio FROM logistics_pickup_orders po JOIN order_admin oa ON oa.order_id=po.order_id WHERE po.pickup_id=$1 AND po.unlinked_at IS NULL', [rc.id]);
  assert.ok(textoOrden.startsWith(link.folio));
  const ordenesNuevas = await q1("SELECT count(*)::int AS n FROM orders WHERE created_at>now()-interval '30 minutes'");
  log('BD: recolección', rc.code, 'recibida y vinculada a', link.folio, '· órdenes creadas en el recorrido:', ordenesNuevas.n);
  await foto(p, '07-recolecciones');
  // Alertas: «Revisar ahora» (antes «Evaluar y avisar») (una vez por día y entidad).
  await tab(p, 'alertas');
  await p.getByTestId('evaluar-alertas').click();
  await toast(p, 'aviso(s) nuevo(s)');
  const avisos = await q1("SELECT count(*)::int AS n FROM notifications WHERE kind LIKE 'logistica.%' AND created_at>now()-interval '5 minutes'");
  log('BD: avisos logísticos emitidos', avisos.n);
  await foto(p, '08-alertas');
  // Custodia: historial append-only del bulto entregado.
  await tab(p, 'custodia');
  await p.getByTestId('custodia-buscar').fill(folio);
  await p.getByTestId(`cadena-${folio}`).getByRole('button', {name: new RegExp(env.package_code)}).click();
  await p.getByTestId(`historial-${env.package_code}`).getByText('Entregado al cliente').waitFor();
  await foto(p, '09-custodia');
  // Incidencia de recolección (semilla RC-00004, programada sin mensajero) → «Resolver» desde Recolecciones.
  await tab(p, 'recolecciones');
  const rcInc = await q1("SELECT id,code FROM logistics_pickups WHERE status='programada' AND courier_staff_id IS NULL ORDER BY pickup_number LIMIT 1");
  const filaInc = p.getByTestId(`rc-${rcInc.code}`);
  await filaInc.getByRole('button', {name: 'Incidencia'}).click();
  await p.getByRole('dialog').locator('textarea').fill('No se localiza el consultorio (prueba UI)');
  await p.getByRole('dialog').getByRole('button', {name: 'Registrar'}).click();
  await p.getByRole('dialog').waitFor({state: 'hidden'});
  const incRc = await esperarFila("SELECT id,code FROM logistics_incidents WHERE pickup_id=$1 AND status='abierta'", [rcInc.id]);
  await filaInc.getByTestId(`resolver-${incRc.code}`).waitFor();
  await foto(p, '09b-incidencia-recoleccion');
  await filaInc.getByTestId(`resolver-${incRc.code}`).click();
  await p.getByRole('dialog').locator('textarea').fill('Se confirmó la dirección por teléfono (prueba UI)');
  await p.getByRole('dialog').getByRole('button', {name: 'Resolver'}).click();
  await toast(p, `${incRc.code} resuelta`);
  assert.deepEqual(await q1('SELECT status,resolution FROM logistics_incidents WHERE id=$1', [incRc.id]),
    {status: 'resuelta', resolution: 'Se confirmó la dirección por teléfono (prueba UI)'});
  log('BD: incidencia de recolección', incRc.code, 'de', rcInc.code, 'resuelta desde Recolecciones');
  // Incidencia en una parada (semilla CONS-00001 en la ruta CEN publicada) → «Reintentar»: el acuse y la parada vuelven a «en ruta».
  const envInc = await q1(`SELECT s.id,s.code FROM logistics_shipments s JOIN logistics_routes r ON (r.laboratory_id,r.id)=(s.laboratory_id,s.route_id)
    WHERE s.status='abierta' AND r.status='publicada' AND r.code LIKE 'CEN-%' ORDER BY s.shipment_number LIMIT 1`);
  await tab(p, 'entregas');
  const paradaInc = p.getByTestId(`parada-${envInc.code}`);
  await paradaInc.getByTestId(`escanear-${envInc.code}`).click();
  await esperarFila("SELECT 1 AS ok FROM logistics_shipments WHERE id=$1 AND status='en_ruta'", [envInc.id]);
  await paradaInc.getByRole('button', {name: 'Incidencia'}).click();
  await p.getByRole('dialog').locator('textarea').fill('Nadie recibe a mediodía (prueba UI)');
  await p.getByRole('dialog').getByRole('button', {name: 'Registrar incidencia'}).click();
  await p.getByRole('dialog').waitFor({state: 'hidden'});
  const incEnt = await esperarFila("SELECT id,code,dispatch_id FROM logistics_incidents WHERE shipment_id=$1 AND status='abierta'", [envInc.id]);
  assert.equal((await q1('SELECT status FROM logistics_dispatches WHERE id=$1', [incEnt.dispatch_id])).status, 'incidencia');
  await paradaInc.getByTestId(`reintentar-${incEnt.code}`).waitFor();
  await foto(p, '09c-incidencia-entrega');
  await paradaInc.getByTestId(`reintentar-${incEnt.code}`).click();
  await p.getByRole('dialog').locator('textarea').fill('Se reintenta por la tarde (prueba UI)');
  await p.getByRole('dialog').getByRole('button', {name: 'Resolver y reintentar'}).click();
  await toast(p, `${incEnt.code} resuelta`);
  assert.equal((await q1('SELECT status FROM logistics_incidents WHERE id=$1', [incEnt.id])).status, 'resuelta');
  assert.equal((await q1('SELECT status FROM logistics_dispatches WHERE id=$1', [incEnt.dispatch_id])).status, 'en_ruta');
  await p.reload();
  await modulo(p, 'Logística');
  await tab(p, 'entregas');
  await p.getByTestId(`parada-${envInc.code}`).getByText('En ruta', {exact: true}).waitFor();
  assert.equal(await p.getByTestId(`reintentar-${incEnt.code}`).count(), 0);
  log('BD: incidencia de entrega', incEnt.code, 'resuelta para reintentar; tras recargar, la parada', envInc.code, 'sigue «en ruta»');
  await foto(p, '09d-reintentar');
  // Resumen lateral → navegación rápida.
  await p.getByTestId('abrir-resumen-logistica').click();
  await p.getByTestId('resumen-logistica').getByRole('button', {name: /Por asignar a ruta/}).click();
  await p.getByTestId('tab-rutas').and(p.locator('[aria-current="page"]')).waitFor();
  log('Resumen: «Por asignar a ruta» abre Rutas');
  await L.context.close();

  // ── 2. Finanzas confirma el efectivo (no puede operar la logística) ──────────────────────────────────────────
  const F = await login(browser, 'finanzas');
  await modulo(F.page, 'Logística');
  // Solo lectura (sustituye a la insignia «Solo lectura»): no puede operar, «Nueva ruta» deshabilitada.
  await tab(F.page, 'rutas');
  await F.page.getByTestId('nueva-ruta').waitFor();
  assert.equal(await F.page.getByTestId('nueva-ruta').isDisabled(), true);
  await tab(F.page, 'caja');
  // DV-1201-06: junto al monto, Caja ve el saldo esperado de la orden y la diferencia (o «Sin saldo»); solo se muestra.
  const sal = await q1("SELECT (SELECT coalesce(sum(ch.amount),0)::numeric(14,2)::text FROM charges ch WHERE ch.order_id=x.order_id) AS saldo,(x.order_id IS NOT NULL AND EXISTS(SELECT 1 FROM charges ch WHERE ch.order_id=x.order_id)) AS hay FROM logistics_cash_custody x WHERE x.id=$1", [cash.id]);
  const lineaSaldo = F.page.getByTestId(`caja-saldo-${cash.folio}`);
  await lineaSaldo.waitFor();
  if (sal.hay) await lineaSaldo.getByText(/Saldo esperado/).waitFor(); else assert.equal((await lineaSaldo.innerText()).trim(), 'Sin saldo');
  log('Caja: el cobro', cash.folio, 'muestra', (await lineaSaldo.innerText()).trim());
  await F.page.getByTestId(`recibir-${cash.folio}`).click();
  await F.page.getByTestId('caja-contado').fill('150.00');
  await F.page.getByRole('dialog').getByRole('button', {name: 'Confirmar'}).click();
  await toast(F.page, 'Recepción confirmada');
  const rec = await q1('SELECT status,counted_amount::text,received_by FROM logistics_cash_custody WHERE id=$1', [cash.id]);
  assert.deepEqual([rec.status, rec.counted_amount], ['recibido', '150.00']);
  log('BD: Finanzas confirmó', cash.folio, rec.status, rec.counted_amount);
  assert.equal((await apiPost(F.page, '/logistica/recolecciones', {customer_id: (await q1("SELECT customer_id FROM customer_profiles WHERE code='CLN-001'")).customer_id,
    pickup_date: (await q1("SELECT (now() AT TIME ZONE 'America/Mexico_City')::date::text AS d")).d})).status(), 403);
  log('Finanzas: programar recolección → 403 del servidor');
  await foto(F.page, '10-finanzas-caja');
  await F.context.close();

  // ── 3. Admin del laboratorio: configura (bloquea y desbloquea una celda vacía) ───────────────────────────────
  const A = await login(browser, 'admin-lab');
  await modulo(A.page, 'Logística');
  await tab(A.page, 'almacen');
  const libre = (await q1(`SELECT id,code FROM logistics_cells c WHERE NOT blocked AND active AND NOT EXISTS(SELECT 1 FROM logistics_packages p WHERE p.cell_id=c.id) ORDER BY code DESC LIMIT 1`));
  await A.page.getByTestId(`celda-${libre.code}`).click();
  await A.page.getByRole('dialog').locator('textarea').fill('Revisión de anaquel (prueba UI)');
  await A.page.getByRole('dialog').getByRole('button', {name: 'Bloquear'}).click();
  await toast(A.page, `Celda ${libre.code} bloqueada`);
  assert.equal((await q1('SELECT blocked FROM logistics_cells WHERE id=$1', [libre.id])).blocked, true);
  await A.page.getByTestId(`celda-${libre.code}`).click();
  await A.page.getByRole('dialog').getByRole('button', {name: 'Desbloquear'}).click();
  await toast(A.page, `Celda ${libre.code} desbloqueada`);
  assert.equal((await q1('SELECT blocked FROM logistics_cells WHERE id=$1', [libre.id])).blocked, false);
  log('BD: admin-lab bloqueó y desbloqueó la celda', libre.code);
  await A.context.close();

  // ── 4. Finanzas: solo lectura (logistica.leer; ve caja por finanzas.leer, sin acciones; el servidor rechaza escribir).
  // Dirección ya no sirve aquí: desde la respuesta 42 (David, 2026-10-22) tiene todos los permisos de Administración.
  const D = await login(browser, 'finanzas');
  await modulo(D.page, 'Logística');
  await tab(D.page, 'rutas');
  assert.equal(await D.page.getByTestId('nueva-ruta').isDisabled(), true);
  await tab(D.page, 'caja');
  await D.page.getByTestId(`caja-${cash.folio}`).waitFor();
  assert.equal(await D.page.getByTestId('registrar-efectivo').count(), 0);
  assert.equal((await apiPost(D.page, '/logistica/alertas/evaluacion', {})).status(), 403);
  log('Finanzas: lectura de Logística y Caja; «Nueva ruta» deshabilitada; evaluar alertas → 403');
  await foto(D.page, '11-finanzas');
  await D.context.close();

  // ── 5. Técnico: sin Logística en el menú y 403 del servidor ──────────────────────────────────────────────────
  const T = await login(browser, 'tecnico');
  assert.equal(await tieneModulo(T.page, 'Logística'), false);
  assert.equal((await apiGet(T.page, '/logistica/centro')).status(), 403);
  assert.equal((await apiPost(T.page, '/logistica/envios', {unit_ids: [crypto.randomUUID()]})).status(), 403);
  log('Técnico: sin módulo Logística; GET /logistica/centro → 403; POST /logistica/envios → 403');
  await T.context.close();
  if (errores.length) { console.log(errores.join('\n')); throw new Error(`${errores.length} error(es) de página o consola`); }
  console.log('Sin errores de página ni de consola en las 5 sesiones.');
  console.log('RECORRIDO OK');
} finally {
  await browser.close();
  await db.end();
}
