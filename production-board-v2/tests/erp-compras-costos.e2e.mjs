// AUD-21 y AUD-22 (David, 2026-10-06) en pantalla, con inicio de sesión real en Keycloak:
//  · «Pagos y costos» (en la semilla de desarrollo, Recepción: sin inventario.leer) entra a Inventarios con solo la pestaña Compras: registra
//    la cotización, la elige y captura los precios de la OC; el aviso de precios por capturar la lleva ahí. Ninguna consulta
//    le responde 403 (no se piden existencias ni el resumen).
//  · Almacén no ve precios ni «Seleccionar»; quien aprueba sin el permiso de costos (Administración con esos permisos retirados durante la prueba: de fábrica los trae desde
//    el 2026-12-18) ve el precio y el total
//    de la solicitud y de la OC, y el diálogo de aprobación muestra el total.
//  · Carga inicial: Almacén descarga la plantilla sin costo_unitario, un archivo con costos se rechaza con su motivo y la
//    vista previa dice de dónde saldrá el costo (referencia o desconocido) sin montos; con «Pagos y costos», la plantilla y la
//    vista previa traen el costo.
//  · AUD-33 (2026-10-07): con «aprobador distinto», quien eligió la cotización ve «Aprobar» deshabilitado con la explicación; si
//    eligió otra persona, la aprueba.
//  · AUD-35: «Pagos y costos» fija el costo de referencia en Compras › Costos de referencia y la carga inicial de Almacén lo toma;
//    con costos y lectura del inventario se cambia desde el catálogo y el detalle del artículo.
//  · AUD-36: el lote de un artículo con referencia cero sale «Sin costo», con su aviso, en Existencias y en el detalle del lote.
//  · AUD-34 y AUD-40: Administración ve valor y rotación en Inteligencia y los pesos en Valor (David, 2026-12-18); sin el permiso
//    de costos, el total de una OC sale «Restringido» en Inteligencia › Inventario; Dirección ve en Finanzas ›
//    Compras y CxP la explicación de los precios ocultos; Finanzas, los precios.
// MODIFICA datos: solo contra una base de PRUEBA, con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso compras_costos --web 3023 --api 3123 -- node --test --test-concurrency=1 tests/erp-compras-costos.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {chromium} from 'playwright';
import {abrirModulo, abrirVistaFinanzas, modulosVisibles, abrirVistaInventarios, barraInventarios, abrirVistaInteligencia, esperarVistaInteligencia} from './_modulos.mjs';
import {darPagosYCostos, quitarPagosYCostos, quitarCostosAdministracion, devolverCostosAdministracion} from './_pagos-costos.mjs';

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
const tag = randomUUID().slice(0, 6).toUpperCase();
const LAB = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', ALMACEN = 'a0000000-0000-4000-8000-000000000005';
let browser;
// Recepción ya no trae «Pagos y costos» de fábrica (David, 2026-12-08): esta prueba se lo da como lo haría el administrador.
before(async () => { await darPagosYCostos(db);browser = await chromium.launch();});
after(async () => { await quitarPagosYCostos(db);await browser?.close(); await db.end();});

// Sesión del navegador con el registro de errores de página y de toda respuesta de la API con error (4xx/5xx).
async function login(usuario) {
  const context = await browser.newContext({viewport: {width: 1500, height: 950}, locale: 'es-MX'});
  const page = await context.newPage();
  const errores = [], rechazos = [];
  page.on('pageerror', e => errores.push(String(e)));
  page.on('response', r => {
    const u = new URL(r.url());
    if (u.pathname.startsWith('/api/v1/') && r.status() >= 400 && !(r.status() === 401 && u.pathname === '/api/v1/session')) rechazos.push(`${r.status()} ${u.pathname}`);
  });
  await page.goto(`${BASE}/`);
  await page.waitForURL(u => new URL(u).port === OIDC_PORT);
  await page.fill('#username', usuario);
  await page.fill('#password', 'Sintetico-local-123!');
  await page.click('#kc-login');
  await page.waitForURL(u => u.toString().startsWith(BASE));
  await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
  return {context, page, errores, rechazos};
}
const comando = (page, path, body) => page.evaluate(async ({path, body}) => {
  const s = await (await fetch('/api/v1/session')).json();
  const r = await fetch(`/api/v1${path}`, {method: 'POST', headers: {'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf_token,
    'Idempotency-Key': crypto.randomUUID()}, body: JSON.stringify(body)});
  return {status: r.status, body: await r.json().catch(() => null)};
}, {path, body});
const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const literal = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const modulos = page => modulosVisibles(page);
// Con inventario.leer, el resumen llega después de abrir el módulo y sus contadores ensanchan las pestañas. Un clic en ese
// instante se perdía en Firefox (el botón se presiona sobre una pestaña y se suelta sobre otra): se espera el resumen pintado.
// Inventarios con la lectura cargada: el botón «Resumen» de la barra solo sale con inventario.leer (el panel lateral con los
// contadores `inv-estado-*` se retiró; el resumen es ahora un popover que se abre a pedido).
const resumenPintado = page => page.getByTestId('abrir-resumen-inventarios').waitFor();
async function abrirCompras(page, vista = 'solicitudes') {
  await page.goto(`${BASE}/`); // H-45: Recargar conserva el módulo y la pestaña; se vuelve a la pantalla de inicio
  await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
  await abrirModulo(page, 'Inventarios');
  await resumenPintado(page);
  await abrirVistaInventarios(page, 'compras');
  await page.getByTestId(`inv-compras-${vista}`).click();
}
const elegir = async (page, testId, nombre) => {
  await page.getByTestId(testId).click();
  await page.getByRole('option', {name: nombre, exact: true}).click();
};
// «Pagos y costos» para Almacén mientras corre `fn`: se lo da y se lo quita Administración con el comando real asignarRol
// (DEC-5: el administrador del laboratorio lo reasigna por usuario).
async function almacenConCostos(adm, fn) {
  const [{id: rol}] = await q("SELECT id FROM roles WHERE laboratory_id=$1 AND label='Pagos y costos'", [LAB]);
  ok(await comando(adm.page, `/configuracion/usuarios/${ALMACEN}/roles`, {role_id: rol, miembro: true}));
  try {return await fn();} finally {ok(await comando(adm.page, `/configuracion/usuarios/${ALMACEN}/roles`, {role_id: rol, miembro: false}));}
}
// Rol de prueba sin costos ni cuentas por pagar: desde la respuesta 42 (2026-10-22) Administración y Dirección traen todo, así que
// el actor «solo lee» es Calidad con este rol, que el administrador asignaría por usuario; se retira al terminar.
async function conRolSoloLectura(permisos, fn) {
  const rol = randomUUID(), usuario = 'a0000000-0000-4000-8000-000000000004';
  await q('INSERT INTO roles(laboratory_id,id,label) VALUES($1,$2,$3)', [LAB, rol, `Solo lectura ${rol.slice(0, 6)} · SINTÉTICO`]);
  for (const p of permisos) await q("INSERT INTO role_permissions(id,laboratory_id,role_id,permission,scope,dentist_id) VALUES($1,$2,$3,$4,'laboratorio',NULL)", [randomUUID(), LAB, rol, p]);
  await q('INSERT INTO user_roles(laboratory_id,user_id,role_id) VALUES($1,$2,$3)', [LAB, usuario, rol]);
  try {return await fn();} finally {
    await q('DELETE FROM user_roles WHERE laboratory_id=$1 AND role_id=$2', [LAB, rol]);
    await q('DELETE FROM role_permissions WHERE laboratory_id=$1 AND role_id=$2', [LAB, rol]);
    await q('DELETE FROM roles WHERE laboratory_id=$1 AND id=$2', [LAB, rol]);
  }
}
const datos = async () => {
  const [prov] = await q('SELECT id,code,name FROM inventory_suppliers WHERE active ORDER BY code LIMIT 1');
  const [w] = await q("SELECT id FROM warehouses WHERE code='ALMACEN-PRINCIPAL'");
  const [sku] = await q("SELECT id FROM skus WHERE code='SKU-COLORANTE'");
  return {prov, w, sku};
};

test('AUD-21 · «Pagos y costos» (Recepción, sin inventario.leer) entra a Inventarios solo por Compras: registra y elige la cotización, captura los precios de la OC y el aviso la lleva ahí', async () => {
  const [{roles}] = await q("SELECT string_agg(r.label,', ' ORDER BY r.label) AS roles FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id='a0000000-0000-4000-8000-000000000009'");
  assert.equal(roles, 'Atención a clientes, Pagos y costos', 'de fábrica, Recepción tiene «Pagos y costos» y no consulta el inventario');
  const {prov, w, sku} = await datos();
  // Almacén pide y arma una OC sin precio (por la API, con su sesión del navegador).
  const alm = await login('almacen');
  const sol = ok(await comando(alm.page, '/inventario/compras/solicitudes', {sku_id: sku.id, warehouse_id: w.id, quantity: '10', reason: `AUD-21 e2e ${tag}`}), 201);
  const oc = ok(await comando(alm.page, '/inventario/compras/ordenes', {supplier_id: prov.id, warehouse_id: w.id, notes: `AUD-21 e2e ${tag}`,
    lines: [{sku_id: sku.id, quantity: '3'}]}), 201);
  await alm.context.close();

  const rec = await login('recepcion');
  assert.ok((await modulos(rec.page)).includes('Inventarios'), 'Recepción ve el módulo Inventarios');
  rec.rechazos.length = 0;
  await abrirModulo(rec.page, 'Inventarios');
  await rec.page.getByTestId('inv-tab-compras').waitFor();
  assert.deepEqual(await barraInventarios(rec.page).locator('[data-testid^="inv-tab-"]').evaluateAll(t => t.map(x => x.dataset.testid)), ['inv-tab-compras', 'inv-tab-reportes'], 'Compras y, por SPEC-FINANZAS D-F5, «Valor y reportes» (solo el Valor)');
  assert.equal(await rec.page.getByTestId('inv-perfil').count(), 0, 'sin franja de perfil (retirada por la SPEC de Inventarios)');
  // Registra la cotización (precio por unidad) y la elige.
  await rec.page.getByTestId('inv-sol-item').filter({hasText: sol.folio}).first().click();
  await rec.page.getByTestId('inv-cot-nueva').click();
  const dlg = rec.page.getByRole('dialog').filter({hasText: `Registrar cotización · ${sol.folio}`});
  await elegir(rec.page, 'inv-cot-proveedor', `${prov.code} · ${prov.name}`);
  await dlg.getByTestId('inv-cot-costo').fill('24.75');
  await dlg.getByTestId('inv-cot-guardar').click();
  await rec.page.getByText(`Cotización registrada en ${sol.folio}`).first().waitFor();
  const fila = rec.page.getByTestId('inv-cot-fila').filter({hasText: prov.name}).first();
  await fila.filter({hasText: '$24.75'}).waitFor();
  await fila.filter({hasText: '$247.50'}).waitFor();
  await fila.getByTestId('inv-cot-seleccionar').click();
  await rec.page.getByText(`${sol.folio}: En aprobación`).first().waitFor();
  const [s] = await q('SELECT status,selected_quote_id IS NOT NULL AS elegida FROM inventory_purchase_requests WHERE id=$1', [sol.request_id]);
  assert.deepEqual([s.status, s.elegida], ['en_aprobacion', true]);
  // El aviso de precios por capturar de la OC (R14) le dice dónde: Inventarios › Compras › Órdenes de compra.
  await rec.page.getByRole('button', {name: 'Notificaciones'}).click();
  await rec.page.getByText(`${oc.folio}: precios por capturar`).first().waitFor();
  await rec.page.getByText(/Inventarios › Compras › Órdenes de compra/).first().waitFor();
  await rec.page.keyboard.press('Escape');
  // Captura el precio en Compras › Órdenes de compra.
  await rec.page.getByTestId('inv-compras-ordenes').click();
  await rec.page.getByTestId('inv-oc-item').filter({hasText: oc.folio}).first().click();
  await rec.page.getByTestId('inv-oc-precios-visibilidad').filter({hasText: 'Precios visibles por el permiso de costos'}).waitFor();
  await rec.page.getByTestId('inv-oc-precios').click();
  const captura = rec.page.getByRole('dialog').filter({hasText: `Capturar precios · ${oc.folio}`});
  await captura.getByTestId('inv-oc-precio-linea-0').fill('23.5');
  await captura.getByTestId('inv-oc-precios-guardar').click();
  await rec.page.getByText(`${oc.folio}: precios guardados`).first().waitFor();
  const [linea] = await q('SELECT unit_cost::text AS c FROM inventory_purchase_order_lines WHERE purchase_order_id=$1 AND line=1', [oc.purchase_order_id]);
  assert.equal(linea.c, '23.5000');
  // Nada más de Inventarios: ninguna consulta rechazada (no se pidieron existencias, resumen ni catálogos del módulo).
  assert.deepEqual(rec.rechazos, []);
  assert.deepEqual(rec.errores, []);
  await rec.context.close();
});

test('AUD-21 · Almacén no ve precios ni «Seleccionar»; quien aprueba sin el permiso de costos ve precio y total y el diálogo de aprobación muestra el total', async (t) => {
  // Administración de fábrica trae los costos desde el 2026-12-18: aquí hace de un rol del laboratorio que aprueba sin ellos.
  await quitarCostosAdministracion(db);
  t.after(() => devolverCostosAdministracion(db));
  const {prov, w, sku} = await datos();
  const [otro] = await q('SELECT id,code,name FROM inventory_suppliers WHERE active AND id<>$1 ORDER BY code LIMIT 1', [prov.id]);
  const alm = await login('almacen');
  const rec = await login('recepcion');
  const adm = await login('admin-lab');
  const caps = (await adm.page.evaluate(() => fetch('/api/v1/session').then(r => r.json()))).lab_capabilities;
  assert.ok(caps.includes('inventario.aprobar_compras') && !caps.includes('inventario.costos'), 'aprueba sin el permiso de costos');
  // Solicitud con dos cotizaciones (las registra «Pagos y costos»).
  const sol = ok(await comando(alm.page, '/inventario/compras/solicitudes', {sku_id: sku.id, warehouse_id: w.id, quantity: '3', reason: `AUD-21 aprobación e2e ${tag}`}), 201);
  let r = ok(await comando(rec.page, `/inventario/compras/solicitudes/${sol.request_id}/cotizaciones`, {expected_revision: '1', supplier_id: prov.id, unit_cost: '30.01'}), 201);
  r = ok(await comando(rec.page, `/inventario/compras/solicitudes/${sol.request_id}/cotizaciones`, {expected_revision: r.revision, supplier_id: otro.id, unit_cost: '27.37'}), 201);

  // Almacén: sin precios ni «Seleccionar»; por la API, la selección le responde 403.
  await abrirCompras(alm.page);
  await alm.page.getByTestId('inv-sol-item').filter({hasText: sol.folio}).first().click();
  await alm.page.getByTestId('inv-sol-precios-visibilidad').filter({hasText: 'Precios ocultos'}).waitFor();
  assert.equal(await alm.page.getByTestId('inv-cot-fila').count(), 2);
  assert.equal(await alm.page.getByRole('columnheader', {name: 'Costo unit.'}).count(), 0);
  assert.equal(await alm.page.getByTestId('inv-cot-seleccionar').count(), 0);
  const [cot] = await q('SELECT id FROM inventory_purchase_quotes WHERE request_id=$1 AND supplier_id=$2', [sol.request_id, otro.id]);
  assert.equal((await comando(alm.page, `/inventario/compras/solicitudes/${sol.request_id}/seleccion`, {expected_revision: r.revision, quote_id: cot.id})).status, 403);

  // Quien aprueba la elige desde la interfaz y la aprueba viendo el precio y el total.
  await abrirCompras(adm.page);
  await adm.page.getByTestId('inv-sol-item').filter({hasText: sol.folio}).first().click();
  await adm.page.getByTestId('inv-sol-precios-visibilidad').filter({hasText: 'Precios visibles por el permiso de aprobar compras'}).waitFor();
  await adm.page.getByRole('columnheader', {name: 'Costo unit.'}).waitFor();
  assert.equal(await adm.page.getByTestId('inv-cot-nueva').count(), 0, 'ver precios no es registrar cotizaciones: eso sigue con el permiso de costos');
  const filas = adm.page.getByTestId('inv-cot-fila');
  assert.match(await filas.first().innerText(), /\$27\.37[\s\S]*\$82\.11/, 'ordenadas por precio, con su total');
  await filas.filter({hasText: otro.name}).getByTestId('inv-cot-seleccionar').click();
  await adm.page.getByText(`${sol.folio}: En aprobación`).first().waitFor();
  await adm.page.getByTestId('inv-sol-aprobar').click();
  const dlgSol = adm.page.getByRole('dialog').filter({hasText: `Aprobar ${sol.folio}`});
  assert.match(await dlgSol.getByTestId('inv-sol-aprobar-total').innerText(), new RegExp(`${literal(otro.name)}[\\s\\S]*\\$27\\.37[\\s\\S]*total \\$82\\.11`));
  await dlgSol.locator('textarea').fill(`Precio y total conformes (e2e ${tag})`);
  await dlgSol.getByRole('button', {name: 'Aprobar', exact: true}).click();
  await adm.page.getByText(`${sol.folio}: Aprobada`).first().waitFor();

  // OC manual: Almacén la arma sin precio, «Pagos y costos» lo captura y quien aprueba ve el total en el diálogo.
  const oc = ok(await comando(alm.page, '/inventario/compras/ordenes', {supplier_id: prov.id, warehouse_id: w.id, notes: `AUD-21 total e2e ${tag}`,
    lines: [{sku_id: sku.id, quantity: '2'}]}), 201);
  ok(await comando(rec.page, `/inventario/compras/ordenes/${oc.purchase_order_id}/precios`, {expected_revision: oc.revision, lines: [{line: 1, unit_cost: '31.13'}]}));
  await abrirCompras(adm.page, 'ordenes');
  await adm.page.getByTestId('inv-oc-item').filter({hasText: oc.folio}).first().click();
  await adm.page.getByTestId('inv-oc-precios-visibilidad').filter({hasText: 'Precios visibles por el permiso de aprobar compras'}).waitFor();
  assert.equal(await adm.page.getByTestId('inv-oc-precios').count(), 0, 'capturar precios sigue con el permiso de costos');
  await adm.page.getByTestId('inv-oc-aprobar').click();
  const dlgOc = adm.page.getByRole('dialog').filter({hasText: `Aprobar ${oc.folio}`});
  assert.match(await dlgOc.getByTestId('inv-oc-aprobar-total').innerText(), /\$31\.13[\s\S]*\$62\.26[\s\S]*Total de la OC: \$62\.26/);
  await dlgOc.locator('textarea').fill(`Total conforme (e2e ${tag})`);
  await dlgOc.getByRole('button', {name: 'Aprobar OC'}).click();
  await adm.page.getByText(`${oc.folio} aprobada`).first().waitFor();
  const [aprobada] = await q('SELECT approval_status FROM inventory_purchase_orders WHERE id=$1', [oc.purchase_order_id]);
  assert.equal(aprobada.approval_status, 'aprobada');
  // Almacén abre la misma OC: sin precios.
  await abrirCompras(alm.page, 'ordenes');
  await alm.page.getByTestId('inv-oc-item').filter({hasText: oc.folio}).first().click();
  await alm.page.getByTestId('inv-oc-precios-visibilidad').filter({hasText: 'Precios ocultos'}).waitFor();
  assert.equal(await alm.page.getByRole('columnheader', {name: 'Costo unit.'}).count(), 0);
  for (const s of [alm, rec, adm]) {
    assert.deepEqual(s.errores, []);
    await s.context.close();
  }
});

test('AUD-22 · carga inicial: Almacén descarga la plantilla sin costo, un archivo con costos se rechaza con su motivo y la vista previa dice de dónde saldrá el costo sin montos; con «Pagos y costos», la plantilla y la vista previa traen el costo', async () => {
  const alm = await login('almacen');
  const adm = await login('admin-lab');
  const codigos = [`ART-${tag}-REF`, `ART-${tag}-SIN`];
  const articulo = (code, extra = {}) => comando(alm.page, '/inventario/articulos', {code, name: `Artículo AUD-22 ${code} · SINTÉTICO`, unit: 'g', category_code: 'acrilicos', ...extra});
  // El primero, con costo de referencia de EJEMPLO: lo fija quien tiene el permiso de costos (Almacén con «Pagos y costos»).
  await almacenConCostos(adm, async () => ok(await articulo(codigos[0], {reference_cost: '40.2581'}), 201));
  ok(await articulo(codigos[1]), 201);
  const [{d: vence}] = await q("SELECT ((clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date+300)::text AS d");
  const abrirCarga = async page => {
    await page.goto(`${BASE}/`); // H-45: Recargar conserva el módulo y la pestaña; se vuelve a la pantalla de inicio
    await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
    await abrirModulo(page, 'Inventarios');
    await resumenPintado(page);
    await abrirVistaInventarios(page, 'carga-inicial');
    await page.getByTestId('inv-carga-formulario').waitFor();
    // Guarda el contenido de la plantilla que se descarga (Blob) para leerlo.
    await page.evaluate(() => {
      const crear = URL.createObjectURL.bind(URL);
      window.__plantillas = [];
      URL.createObjectURL = b => {window.__plantillas.push(b); return crear(b);};
    });
  };
  const plantilla = async page => {
    await page.getByTestId('inv-carga-plantilla').click();
    return page.evaluate(() => window.__plantillas.at(-1).text());
  };
  const validar = async (page, csv) => {
    await page.getByTestId('inv-carga-referencia').fill(`Inventario AUD-22 ${tag}`);
    await page.getByTestId('inv-carga-archivo').setInputFiles({name: 'existencias.csv', mimeType: 'text/csv', buffer: Buffer.from(csv, 'utf8')});
    await page.getByTestId('inv-carga-validar').click();
  };

  // Almacén: la plantilla y la lista de columnas no traen el costo; el recuadro explica de dónde sale.
  await abrirCarga(alm.page);
  await alm.page.getByTestId('inv-carga-sin-costos').waitFor();
  assert.equal(await alm.page.getByTestId('inv-carga-formulario').getByText('costo_unitario', {exact: true}).count(), 0);
  assert.equal((await plantilla(alm.page)).replace(/^\uFEFF/, '').split(/\r?\n/)[0], 'articulo,almacen,lote,caducidad,cantidad,documento');
  // Un archivo con algún costo se rechaza con su motivo, sin vista previa.
  await validar(alm.page, `articulo,almacen,lote,caducidad,cantidad,costo_unitario\r\n${codigos[0]},ALMACEN-PRINCIPAL,L-${tag}-0,${vence},5,12\r\n`);
  await alm.page.getByRole('alert').filter({hasText: 'el costo de cada lote lo captura quien tiene el permiso de costos'}).waitFor();
  assert.equal(await alm.page.getByTestId('inv-carga-resultado').count(), 0);
  // Sin costos: la vista previa dice de dónde saldrá cada costo, sin montos.
  await validar(alm.page, `articulo,almacen,lote,caducidad,cantidad\r\n${codigos[0]},ALMACEN-PRINCIPAL,L-${tag}-1,${vence},5\r\n${codigos[1]},ALMACEN-PRINCIPAL,L-${tag}-2,${vence},2\r\n`);
  await alm.page.getByTestId('inv-carga-resumen').waitFor();
  assert.match(await alm.page.getByTestId('inv-carga-resumen').innerText(), /2 líneas · 0 con errores · 1 con avisos · 1 con costo de referencia · 1 sin costo/);
  assert.deepEqual(await alm.page.getByTestId('inv-carga-linea-costo').allInnerTexts(), ['De referencia', 'Desconocido']);
  assert.match(await alm.page.getByTestId('inv-carga-linea').nth(1).innerText(), /el artículo no tiene costo de referencia/);
  assert.ok(!/\$|40\.2581|40\.26/.test(await alm.page.getByTestId('inv-carga-resultado').innerText()), 'sin montos para Almacén');
  await alm.page.getByTestId('inv-carga-cargar').click();
  await alm.page.waitForSelector('text=/CI-\\d{5}: 2 líneas cargadas/', {timeout: 15000});
  const lineas = await q(`SELECT x.unit_cost::text AS c FROM inventory_initial_load_lines x JOIN inventory_initial_loads h ON h.id=x.load_id
    WHERE h.reference=$1 ORDER BY x.line`, [`Inventario AUD-22 ${tag}`]);
  assert.deepEqual(lineas.map(l => l.c), ['40.2581', null], 'la referencia queda congelada en la línea; sin referencia, sin costo');

  // Con «Pagos y costos» (y el permiso de ajuste), la plantilla trae costo_unitario y la vista previa muestra el monto.
  await almacenConCostos(adm, async () => {
    await abrirCarga(alm.page);
    assert.equal(await alm.page.getByTestId('inv-carga-sin-costos').count(), 0);
    assert.equal((await plantilla(alm.page)).replace(/^\uFEFF/, '').split(/\r?\n/)[0], 'articulo,almacen,lote,caducidad,cantidad,costo_unitario,documento');
    await validar(alm.page, `articulo,almacen,lote,caducidad,cantidad,costo_unitario\r\n${codigos[0]},ALMACEN-PRINCIPAL,L-${tag}-3,${vence},1,\r\n${codigos[1]},ALMACEN-PRINCIPAL,L-${tag}-4,${vence},1,7.5\r\n`);
    await alm.page.getByTestId('inv-carga-resumen').waitFor();
    assert.deepEqual(await alm.page.getByTestId('inv-carga-linea-costo').allInnerTexts(), ['$40.26 · de referencia', '$7.50 · capturado']);
  });
  assert.deepEqual([...alm.errores, ...adm.errores], []);
  await alm.context.close();
  await adm.context.close();
});

// ── AUD-33 a AUD-36 y AUD-40 (David, 2026-10-07) ───────────────────────────────────────────────────────────────────────────
// Política de compras con el comando real (Administración tiene «Política de compras»); devuelve lo que había.
async function politicaCompras(adm, cambios) {
  const cur = await adm.page.evaluate(() => fetch('/api/v1/configuracion/ajustes/inventario.compras').then(r => r.json()));
  ok(await comando(adm.page, '/configuracion/ajustes/inventario.compras', {expected_revision: cur.revision, payload: {...cur.payload, ...cambios},
    reason: `Prueba de navegador AUD-33 ${tag} (sintético)`}));
  return Object.fromEntries(Object.keys(cambios).map(k => [k, cur.payload[k]]));
}
// Solicitud de Almacén con dos cotizaciones de «Pagos y costos» (Recepción).
async function solicitudCotizada(alm, rec, motivo) {
  const {prov, w, sku} = await datos();
  const [otro] = await q('SELECT id FROM inventory_suppliers WHERE active AND id<>$1 ORDER BY code LIMIT 1', [prov.id]);
  const sol = ok(await comando(alm.page, '/inventario/compras/solicitudes', {sku_id: sku.id, warehouse_id: w.id, quantity: '2', reason: `${motivo} ${tag}`}), 201);
  let r = ok(await comando(rec.page, `/inventario/compras/solicitudes/${sol.request_id}/cotizaciones`, {expected_revision: '1', supplier_id: prov.id, unit_cost: '16.4'}), 201);
  r = ok(await comando(rec.page, `/inventario/compras/solicitudes/${sol.request_id}/cotizaciones`, {expected_revision: r.revision, supplier_id: otro.id, unit_cost: '15.8'}), 201);
  return {...sol, revision: r.revision};
}
// Inventarios abierto con el resumen pintado (con inventario.leer) y la pestaña indicada.
async function abrirInventario(page, pestana) {
  await page.goto(`${BASE}/`); // H-45: Recargar conserva el módulo y la pestaña; se vuelve a la pantalla de inicio
  await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
  await abrirModulo(page, 'Inventarios');
  await resumenPintado(page);
  await abrirVistaInventarios(page, pestana === 'existencias' ? 'por-ubicacion' : pestana);
}

test('AUD-33 · con «aprobador distinto», quien eligió la cotización ve «Aprobar» deshabilitado con la explicación; la que eligió otra persona la aprueba', async () => {
  const alm = await login('almacen');
  const rec = await login('recepcion');
  const adm = await login('admin-lab');
  const antes = await politicaCompras(adm, {requiere_aprobacion: true, aprobador_distinto: true});
  try {
    // Administración elige en pantalla la cotización de una solicitud: no la aprueba.
    const propia = await solicitudCotizada(alm, rec, 'AUD-33 propia e2e');
    await abrirCompras(adm.page);
    await adm.page.getByTestId('inv-sol-item').filter({hasText: propia.folio}).first().click();
    await adm.page.getByTestId('inv-cot-fila').first().getByTestId('inv-cot-seleccionar').click();
    await adm.page.getByText(`${propia.folio}: En aprobación`).first().waitFor();
    await adm.page.getByTestId('inv-sol-aprobar-bloqueado').filter({hasText: 'Elegiste la cotización'}).waitFor();
    assert.equal(await adm.page.getByTestId('inv-sol-aprobar').isDisabled(), true);
    await adm.page.getByText('Cotización elegida por').waitFor();
    assert.equal(await adm.page.getByText(/aprueba alguien distinto de quien solicitó y de quien eligió la cotización/).count(), 0);
    const [s1] = await q('SELECT status,selected_by FROM inventory_purchase_requests WHERE id=$1', [propia.request_id]);
    assert.deepEqual([s1.status, s1.selected_by], ['en_aprobacion', 'a0000000-0000-4000-8000-000000000001']);
    // La que eligió «Pagos y costos»: Administración la aprueba desde el diálogo.
    const ajena = await solicitudCotizada(alm, rec, 'AUD-33 ajena e2e');
    const [cot] = await q('SELECT id FROM inventory_purchase_quotes WHERE request_id=$1 ORDER BY unit_cost LIMIT 1', [ajena.request_id]);
    ok(await comando(rec.page, `/inventario/compras/solicitudes/${ajena.request_id}/seleccion`, {expected_revision: ajena.revision, quote_id: cot.id}));
    await abrirCompras(adm.page);
    await adm.page.getByTestId('inv-sol-item').filter({hasText: ajena.folio}).first().click();
    await adm.page.getByText('Cotización elegida por').waitFor();
    assert.equal(await adm.page.getByTestId('inv-sol-aprobar').isDisabled(), false);
    assert.equal(await adm.page.getByTestId('inv-sol-aprobar-bloqueado').count(), 0);
    await adm.page.getByTestId('inv-sol-aprobar').click();
    const dlg = adm.page.getByRole('dialog').filter({hasText: `Aprobar ${ajena.folio}`});
    await dlg.locator('textarea').fill(`Eligió otra persona (e2e ${tag})`);
    await dlg.getByRole('button', {name: 'Aprobar', exact: true}).click();
    await adm.page.getByText(`${ajena.folio}: Aprobada`).first().waitFor();
  } finally {
    await politicaCompras(adm, antes);
  }
  for (const s of [alm, rec, adm]) {
    assert.deepEqual(s.errores, []);
    await s.context.close();
  }
});

test('AUD-35 · «Pagos y costos» fija el costo de referencia en Compras › Costos de referencia y la carga inicial de Almacén lo toma; con costos y lectura del inventario se cambia desde el catálogo y el detalle', async () => {
  const alm = await login('almacen');
  const adm = await login('admin-lab');
  const code = `ART-${tag}-R35`;
  ok(await comando(alm.page, '/inventario/articulos', {code, name: `Artículo AUD-35 ${code} · SINTÉTICO`, unit: 'g', category_code: 'acrilicos'}), 201);
  // Almacén (sin el permiso de costos): Compras sin la vista de costos de referencia.
  await abrirCompras(alm.page);
  assert.equal(await alm.page.getByTestId('inv-compras-costos').count(), 0);
  // Recepción («Pagos y costos», solo Compras) lo fija en la vista de costos de referencia.
  const rec = await login('recepcion');
  rec.rechazos.length = 0;
  await abrirModulo(rec.page, 'Inventarios');
  await rec.page.getByTestId('inv-tab-compras').waitFor();
  await rec.page.getByTestId('inv-compras-costos').click();
  await rec.page.getByTestId('aviso-datos-costo-referencia').waitFor();
  await rec.page.getByPlaceholder('Buscar código o artículo…').fill(code);
  const fila = rec.page.locator(`[data-testid="inv-costo-ref-fila"][data-codigo="${code}"]`);
  await fila.getByTestId('inv-costo-ref-monto').filter({hasText: 'Sin referencia'}).waitFor();
  await fila.getByTestId('inv-costo-ref-cambiar').click();
  const dlg = rec.page.getByTestId('inv-costo-ref-dialogo');
  await dlg.getByTestId('inv-costo-ref-valor').fill('18.75');
  await dlg.getByTestId('inv-costo-ref-guardar').click();
  await rec.page.getByText(`${code}: costo de referencia $18.75`).first().waitFor();
  await fila.getByTestId('inv-costo-ref-monto').filter({hasText: '$18.75'}).waitFor();
  const [p1] = await q('SELECT p.reference_cost::text AS c FROM inventory_sku_profiles p JOIN skus s ON s.id=p.sku_id WHERE s.code=$1', [code]);
  assert.equal(p1.c, '18.7500');
  assert.deepEqual(rec.rechazos, [], 'ninguna consulta rechazada');
  // La carga inicial de Almacén sin costo toma esa referencia (sin mostrarle el monto).
  await abrirInventario(alm.page, 'carga-inicial');
  await alm.page.getByTestId('inv-carga-formulario').waitFor();
  const [{d: vence}] = await q("SELECT ((clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date+300)::text AS d");
  await alm.page.getByTestId('inv-carga-referencia').fill(`Inventario AUD-35 ${tag}`);
  await alm.page.getByTestId('inv-carga-archivo').setInputFiles({name: 'existencias.csv', mimeType: 'text/csv',
    buffer: Buffer.from(`articulo,almacen,lote,caducidad,cantidad\r\n${code},ALMACEN-PRINCIPAL,L-${tag}-35,${vence},4\r\n`, 'utf8')});
  await alm.page.getByTestId('inv-carga-validar').click();
  await alm.page.getByTestId('inv-carga-resumen').waitFor();
  assert.deepEqual(await alm.page.getByTestId('inv-carga-linea-costo').allInnerTexts(), ['De referencia']);
  // Con «Pagos y costos» y la lectura del inventario (Almacén con el rol), el costo se cambia desde el catálogo y lo muestra el detalle.
  await almacenConCostos(adm, async () => {
    await abrirInventario(alm.page, 'catalogo');
    const tarjeta = alm.page.locator(`[data-testid="inv-art-tarjeta-costo"][data-codigo="${code}"]`);
    await tarjeta.filter({hasText: '$18.75'}).waitFor();
    await tarjeta.getByTestId('inv-costo-ref-cambiar').click();
    const d2 = alm.page.getByTestId('inv-costo-ref-dialogo');
    await d2.getByTestId('inv-costo-ref-valor').fill('19');
    await d2.getByTestId('inv-costo-ref-guardar').click();
    await alm.page.getByText(`${code}: costo de referencia $19.00`).first().waitFor();
    await tarjeta.filter({hasText: '$19.00'}).waitFor();
    await alm.page.getByTestId('inv-art-tarjeta').filter({hasText: code}).first().click();
    await alm.page.getByTestId('inv-art-apartado-datos').click();
    await alm.page.getByTestId('inv-art-costo-referencia').filter({hasText: '$19.00'}).waitFor();
    // AUD-36: el formulario del artículo (configurar y costos) dice, como el diálogo, que vacío o en cero es «sin referencia».
    await alm.page.getByTestId('inv-art-editar').click();
    const form = alm.page.getByRole('dialog').filter({hasText: `Editar ${code}`});
    await form.getByText('Vacío o en cero: sin referencia, y esos lotes quedan «sin costo» (no suman al valor; nunca valen $0).').waitFor();
    // Con carga, el Escape puede llegar antes de que el panel tome el foco: si no cierra, se cierra con su botón.
    await alm.page.keyboard.press('Escape');
    if (!(await form.waitFor({state: 'hidden', timeout: 5000}).then(() => true, () => false))) {
      await form.getByRole('button', {name: 'Cerrar', exact: true}).click();
    }
    await form.waitFor({state: 'hidden'});
  });
  const [p2] = await q('SELECT p.reference_cost::text AS c FROM inventory_sku_profiles p JOIN skus s ON s.id=p.sku_id WHERE s.code=$1', [code]);
  assert.equal(p2.c, '19.0000');
  for (const s of [alm, rec, adm]) {
    assert.deepEqual(s.errores, []);
    await s.context.close();
  }
});

test('AUD-36 · el lote de un artículo con referencia cero sale «Sin costo» con su aviso en Existencias y en el detalle del lote', async () => {
  const alm = await login('almacen');
  const rec = await login('recepcion');
  const adm = await login('admin-lab');
  const code = `ART-${tag}-C36`;
  const art = ok(await comando(alm.page, '/inventario/articulos', {code, name: `Artículo AUD-36 ${code} · SINTÉTICO`, unit: 'g', category_code: 'acrilicos'}), 201);
  ok(await comando(rec.page, `/inventario/articulos/${art.sku_id}/costo-referencia`, {expected_revision: '1', reference_cost: '0'}));
  const [{d: vence}] = await q("SELECT ((clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date+300)::text AS d");
  const {w} = await datos();
  ok(await comando(alm.page, '/inventario/recepciones', {contract_version: '1', warehouse_id: w.id, reference: `AUD-36 ${tag}`,
    lines: [{sku_id: art.sku_id, new_lot: {code: `L-${tag}-36`, expires_at: vence}, quantity: '5'}]}), 201);
  await almacenConCostos(adm, async () => {
    await abrirInventario(alm.page, 'existencias');
    await alm.page.getByPlaceholder('Buscar artículo, lote, almacén o ubicación…').fill(code);
    const filaExistencia = alm.page.getByTestId('inv-existencia-fila').filter({hasText: code});
    await filaExistencia.filter({hasText: 'Sin costo'}).waitFor();
    await alm.page.getByTestId('inv-existencias-pie').filter({hasText: 'una posición sin costo no suma'}).waitFor();
    await filaExistencia.first().click();
    await alm.page.getByTestId('inv-lote-valor').filter({hasText: 'Sin costo'}).waitFor();
    assert.match(await alm.page.getByTestId('inv-lote-alertas').innerText(), /Lote sin costo: .*\(o lo tiene en cero\)\. No suma al valor del inventario y nunca se toma como cero\./);
  });
  for (const s of [alm, rec, adm]) {
    assert.deepEqual(s.errores, []);
    await s.context.close();
  }
});

test('AUD-34 y AUD-40 · Administración ve valor y rotación en Inteligencia y los pesos en Valor (2026-12-18); quien aprueba sin costos ve «Restringido» el total de una OC en Inteligencia › Inventario; Administración ve en Finanzas › Compras y pagos a proveedores la explicación de los precios ocultos; Finanzas, los precios', async () => {
  const alm = await login('almacen');
  const rec = await login('recepcion');
  const {prov, w, sku} = await datos();
  const oc = ok(await comando(alm.page, '/inventario/compras/ordenes', {supplier_id: prov.id, warehouse_id: w.id, notes: `AUD-34 e2e ${tag}`,
    lines: [{sku_id: sku.id, quantity: '3'}]}), 201);
  ok(await comando(rec.page, `/inventario/compras/ordenes/${oc.purchase_order_id}/precios`, {expected_revision: oc.revision, lines: [{line: 1, unit_cost: '41.25'}]}));
  for (const s of [alm, rec]) await s.context.close();
  // David, 2026-12-18: Administración ve todas las funciones del ERP. En Inteligencia › Áreas › Inventario, el valor y la rotación
  // ya no salen «Restringido»; en Inventarios › Valor y reportes, los pesos se ven.
  const areasInventario = async () => {
    const s = await login('admin-lab');
    await abrirModulo(s.page, 'Inteligencia de Negocios');
    await esperarVistaInteligencia(s.page, 'hoy');
    await abrirVistaInteligencia(s.page, 'areas');
    const tarjeta = s.page.locator('[data-area="inventario"]');
    await tarjeta.locator('[data-kpi="inventario.valor"]').waitFor({timeout: 15000});
    return {s, tarjeta};
  };
  {
    const {s, tarjeta} = await areasInventario();
    for (const kpi of ['inventario.valor', 'inventario.rotacion']) {
      await tarjeta.locator(`[data-kpi="${kpi}"]`).waitFor({timeout: 15000});
      assert.equal(await tarjeta.locator(`[data-kpi="${kpi}"] [data-estado="restringido"]`).count(), 0, `${kpi} sin «Restringido» para Administración`);
    }
    await abrirModulo(s.page, 'Inventarios');
    await abrirVistaInventarios(s.page, 'valor');
    await s.page.getByTestId('inv-valor-apto').waitFor({timeout: 15000});
    assert.match(await s.page.getByTestId('inv-valor-apto').innerText(), /\$/, 'Valor muestra pesos');
    await abrirVistaInventarios(s.page, 'solo-reportes');
    await s.page.waitForTimeout(500);
    assert.equal(await s.page.getByText(/Los valores en pesos requieren/).count(), 0, 'Reportes sin el aviso de «Pagos y costos»');
    assert.deepEqual(s.errores, []);
    await s.context.close();
  }
  // AUD-34: quien aprueba compras sin el permiso de costos (un rol del laboratorio) ve el total en Compras, pero en Inteligencia
  // › Inventario, «Restringido».
  await quitarCostosAdministracion(db);
  try {
    const {s: adm, tarjeta: tarjetaInv} = await areasInventario();
    // La tabla de órdenes de compra de Inteligencia se retiró (SPEC-INTELIGENCIA): Áreas › Inventario solo trae cifras; el valor sigue «Restringido».
    await tarjetaInv.locator('[data-kpi="inventario.valor"] [data-estado="restringido"]').waitFor({timeout: 15000});
    assert.ok(!/123\.75/.test(await tarjetaInv.innerText()));
    assert.deepEqual(adm.errores, []);
    await adm.context.close();
  } finally {await devolverCostosAdministracion(db);}
  // AUD-40: un rol de prueba que solo lee Finanzas (Administración; Dirección ya trae «Pagos y costos», respuesta 42 del 2026-10-22) ve la explicación y «Restringido»; Finanzas (cuentas por pagar) ve el valor pedido.
  await conRolSoloLectura(['finanzas.leer', 'inventario.leer', 'inventario.comprar'], async () => {
  const dir = await login('calidad');
  await abrirModulo(dir.page, 'Finanzas');
  // El comprometido ya vive en el Resumen (ventana), no en tarjetas de la vista.
  await abrirVistaFinanzas(dir.page, 'resumen');
  await dir.page.getByTestId('cxp-comprometido').filter({hasText: 'Restringido'}).waitFor({timeout: 15000});
  await dir.page.keyboard.press('Escape');
  await abrirVistaFinanzas(dir.page, 'compras');
  await dir.page.getByRole('tab', {name: 'Órdenes de compra', exact: true}).click();
  await dir.page.getByTestId('cxp-precios-ocultos').first().waitFor();
  const filaDir = dir.page.getByTestId(`cxp-oc-${oc.folio}`);
  await filaDir.waitFor();
  assert.match(await filaDir.innerText(), /Restringido/);
  assert.ok(!/123\.75/.test(await filaDir.innerText()));
  assert.deepEqual(dir.errores, []);
  await dir.context.close();
  });
  const fin = await login('finanzas');
  await abrirModulo(fin.page, 'Finanzas');
  await abrirVistaFinanzas(fin.page, 'compras');
  await fin.page.getByRole('tab', {name: 'Órdenes de compra', exact: true}).click();
  await fin.page.getByTestId(`cxp-oc-${oc.folio}`).filter({hasText: '$123.75'}).waitFor({timeout: 15000});
  assert.equal(await fin.page.getByTestId('cxp-precios-ocultos').count(), 0);
  assert.deepEqual(fin.errores, []);
  await fin.context.close();
});
