// DEC-4 (David, 2026-11-30, DV-1130-08): un equipo bloqueado impide que entren piezas a su estación; quien tiene
// `produccion.supervisar` fuerza la entrada con un motivo que queda en la bitácora. Recorre la interfaz con inicio de sesión real:
// el técnico solo ve el rechazo; Coordinación (con el permiso) ve el diálogo, no puede confirmar sin motivo y, con él, la UP avanza.
// MODIFICA datos: solo contra una base de PRUEBA, con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso dc4 --web 3024 --api 3124 -- node --test --test-concurrency=1 tests/erp-bloqueo-forzar.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {chromium} from 'playwright';

import {abrirModulo, abrirVistaEquipos} from './_modulos.mjs';
import {abrirVistaProduccion} from './_produccion.mjs';
const env = process.env;
const DB = env.ERP_DB_NAME || '';
if (!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(DB)) {
  throw new Error('Esta suite modifica datos: exige ERP_DB_NAME=innovatech_erp_local_test_<caso> (nunca la base de trabajo).');
}
if (!/^302[1-9]$/.test(env.ERP_WEB_PORT ?? '')) {
  throw new Error('Esta suite escribe datos: exige ERP_WEB_PORT 3021–3029 (la web del arnés aislado).');
}
const BASE = `http://127.0.0.1:${env.ERP_WEB_PORT}`;
const OIDC_PORT = String(env.ERP_OIDC_PORT || 58091);
const db = new pg.Pool({host: '127.0.0.1', port: Number(env.ERP_DB_PORT || 55441), database: DB, user: 'innovatech_owner', password: 'innovatech_local_owner', max: 2});
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
let browser, bloqueoId = null, ajuste = null; // ajuste: {id, antes} de la estación cuyo «Detiene» fija la prueba
const ajustes = [], bloqueosExtra = []; // restauración de las demás pruebas
before(async () => {browser = await chromium.launch();});
after(async () => {
  try {
    for (const b of bloqueosExtra) await q(`UPDATE equipment_blocks SET released_at=clock_timestamp(),released_by=created_by,release_note='fin de la prueba',revision=revision+1 WHERE id=$1 AND released_at IS NULL`, [b]);
    for (const a of ajustes) await q('UPDATE stations SET block_stops=$2,revision=revision+1 WHERE id=$1', [a.id, a.antes]);
    if (ajuste) await q('UPDATE stations SET block_stops=$2,revision=revision+1 WHERE id=$1', [ajuste.id, ajuste.antes]);
    if (bloqueoId) await q(`UPDATE equipment_blocks SET released_at=clock_timestamp(),released_by=created_by,release_note='fin de la prueba',revision=revision+1 WHERE id=$1 AND released_at IS NULL`, [bloqueoId]);
  } finally {await browser?.close(); await db.end();}
});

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
const comando = (page, path, body) => page.evaluate(async ({path, body}) => {
  const s = await (await fetch('/api/v1/session')).json();
  const r = await fetch(`/api/v1${path}`, {method: 'POST', headers: {'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf_token, 'Idempotency-Key': crypto.randomUUID()},
    body: JSON.stringify(body)});
  return {status: r.status, body: await r.json().catch(() => null)};
}, {path, body});
const material = async page => {
  const dialogo = page.getByRole('dialog').filter({hasText: 'Material previsto'});
  await dialogo.waitFor({timeout: 4000}).then(() => dialogo.getByRole('button', {name: 'Completar sin registrar'}).click()).catch(() => {});
};
const completar = async (page, code) => {
  await page.locator(`article[aria-label="Unidad de Producción ${code}"]`).getByRole('button', {name: 'Completar estación'}).click();
  await material(page);
};

test('DEC-4: el técnico ve el rechazo; Coordinación fuerza con motivo obligatorio y queda en la bitácora', async () => {
  const [u] = await q(`SELECT pu.id,pu.code,pu.node_ordinal,
      (SELECT n.station_id FROM route_nodes n WHERE n.route_id=pu.route_id AND n.version=pu.route_version AND n.ordinal=pu.node_ordinal+1) AS siguiente
    FROM production_units pu JOIN stations s ON s.id=pu.station_id
    WHERE pu.status='en_flujo' AND s.kind='operativa' AND pu.started_at IS NULL AND NOT EXISTS(SELECT 1 FROM reworks r WHERE r.unit_id=pu.id AND r.status<>'completado')
      AND (SELECT x.kind FROM route_nodes n JOIN stations x ON x.id=n.station_id WHERE n.route_id=pu.route_id AND n.version=pu.route_version AND n.ordinal=pu.node_ordinal+1)='operativa'
      AND (SELECT n.station_id FROM route_nodes n WHERE n.route_id=pu.route_id AND n.version=pu.route_version AND n.ordinal=pu.node_ordinal+1)<>pu.station_id
    ORDER BY pu.unit_number DESC LIMIT 1`);
  assert.ok(u, 'hay una UP cuyo siguiente paso es otra estación operativa');
  // DEC-4 (D): la estación elige «Detiene»; sin elegir no detiene.
  ajuste = {id: u.siguiente, antes: (await q('SELECT block_stops FROM stations WHERE id=$1', [u.siguiente]))[0].block_stops};
  await q('UPDATE stations SET block_stops=true,revision=revision+1 WHERE id=$1', [u.siguiente]);
  const admin = await login('admin-lab');
  const code = `E2E4-${Date.now().toString(36).toUpperCase()}`;
  const eq = await comando(admin.page, '/equipos', {code, name: `Equipo de prueba ${code} · SINTÉTICO`, type_code: 'fresadora', station_id: u.siguiente});
  assert.equal(eq.status, 201, JSON.stringify(eq.body));
  const bl = await comando(admin.page, `/equipos/${eq.body.equipment_id}/bloqueos`, {reason: 'Falla de prueba DEC-4 (SINTÉTICA)'});
  assert.equal(bl.status, 201, JSON.stringify(bl.body));
  bloqueoId = bl.body.block_id;
  await admin.context.close();
  const estado = async () => (await q('SELECT node_ordinal FROM production_units WHERE id=$1', [u.id]))[0].node_ordinal;
  const forzados = async () => (await q(`SELECT cause,actor_id FROM production_unit_events WHERE unit_id=$1 AND data->>'origen'='bloqueo_forzado'`, [u.id]));

  // Técnico: sin el permiso no hay diálogo; solo el rechazo del servidor.
  const tec = await login('tecnico');
  await abrirModulo(tec.page, 'Producción');
  await tec.page.waitForSelector('section[aria-label^="Estación"]');
  await completar(tec.page, u.code);
  await tec.page.getByText(/bloqueada por/).first().waitFor({timeout: 15000});
  assert.equal(await tec.page.getByTestId('forzar-bloqueo-dialogo').count(), 0, 'el técnico no recibe la opción de forzar');
  assert.equal(await estado(), u.node_ordinal);
  assert.deepEqual(tec.errores, []);
  await tec.context.close();

  // Coordinación: el diálogo exige motivo; con él la UP entra a la estación bloqueada.
  const coord = await login('coordinador');
  await abrirModulo(coord.page, 'Producción');
  await coord.page.waitForSelector('section[aria-label^="Estación"]');
  await completar(coord.page, u.code);
  const dialogo = coord.page.getByTestId('forzar-bloqueo-dialogo');
  await dialogo.waitFor({timeout: 15000});
  const confirmar = coord.page.getByTestId('forzar-bloqueo-confirmar');
  assert.equal(await confirmar.isDisabled(), true, 'sin motivo no se puede confirmar');
  await coord.page.getByTestId('forzar-bloqueo-motivo').fill('   ');
  assert.equal(await confirmar.isDisabled(), true, 'un motivo en blanco tampoco');
  await coord.page.getByTestId('forzar-bloqueo-motivo').fill('Pieza urgente; se trabaja con otra máquina');
  await confirmar.click();
  await coord.page.waitForSelector(`text=${u.code} →`, {timeout: 15000});
  assert.equal(await estado(), u.node_ordinal + 1);
  const f = await forzados();
  assert.equal(f.length, 1);
  assert.equal(f[0].cause, 'Pieza urgente; se trabaja con otra máquina');
  assert.deepEqual(coord.errores, []);
  await coord.context.close();
});

const fijarAjuste = async (id, valor) => {
  ajustes.push({id, antes: (await q('SELECT block_stops FROM stations WHERE id=$1', [id]))[0].block_stops});
  await q('UPDATE stations SET block_stops=$2,revision=revision+1 WHERE id=$1', [id, valor]);
};
const bloquearEstacion = async (page, stationId) => {
  const code = `E2E4-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
  const eq = await comando(page, '/equipos', {code, name: `Equipo de prueba ${code} · SINTÉTICO`, type_code: 'fresadora', station_id: stationId});
  assert.equal(eq.status, 201, JSON.stringify(eq.body));
  const bl = await comando(page, `/equipos/${eq.body.equipment_id}/bloqueos`, {reason: 'Falla de prueba DEC-4 (SINTÉTICA)'});
  assert.equal(bl.status, 201, JSON.stringify(bl.body));
  bloqueosExtra.push(bl.body.block_id);
  return bl.body;
};

test('DEC-4 (D): Configuración avisa «Falta elegir…» y permite elegir «Detiene»; Equipos › Bloqueos muestra el recuadro', async () => {
  const [x, y] = await q(`SELECT id,code,label FROM stations WHERE active AND kind='operativa' AND block_stops IS NULL ORDER BY ordinal LIMIT 2`);
  assert.ok(x && y, 'hay dos estaciones operativas sin elegir');
  await fijarAjuste(x.id, null); await fijarAjuste(y.id, null);
  const admin = await login('admin-lab');
  // Configuración › Estaciones: el aviso aparece y el selector guarda «Detiene».
  await abrirModulo(admin.page, 'Configuración');
  await admin.page.getByRole('complementary').filter({has: admin.page.getByPlaceholder('Buscar configuración…')}).getByRole('button', {name: 'Estaciones y rutas', exact: true}).click();
  const region = admin.page.getByRole('region', {name: 'Estaciones del flujo productivo'});
  await region.getByRole('button', {name: 'Agregar estación'}).waitFor();
  const fila = region.locator('li').filter({has: admin.page.getByText(x.code, {exact: true})});
  await fila.getByTestId('estacion-bloqueo-sin-elegir').waitFor();
  assert.match(await fila.getByTestId('estacion-bloqueo-sin-elegir').innerText(), /Falta elegir si el bloqueo detiene esta estación/);
  await region.getByRole('button', {name: `Acciones de ${x.label}`}).click();
  await admin.page.getByRole('menuitem', {name: 'Editar…'}).click();
  const dlg = admin.page.getByRole('dialog');
  await dlg.getByLabel('Bloqueo de un equipo de esta estación').selectOption('si');
  await dlg.getByRole('button', {name: 'Guardar estación'}).click();
  await admin.page.getByText('Estación actualizada').waitFor();
  assert.equal((await q('SELECT block_stops FROM stations WHERE id=$1', [x.id]))[0].block_stops, true);
  await fila.getByTestId('estacion-bloqueo-sin-elegir').waitFor({state: 'detached', timeout: 15000}); // elegida la opción, el aviso desaparece
  // Equipos › Bloqueos: una estación sin elegir con bloqueo vigente muestra el recuadro.
  await bloquearEstacion(admin.page, y.id);
  await abrirModulo(admin.page, 'Equipos');
  await abrirVistaEquipos(admin.page, 'bloqueos'); // «Más» › Bloqueos
  await admin.page.getByTestId('bloqueo-sin-elegir').first().waitFor({timeout: 15000});
  assert.match(await admin.page.getByTestId('bloqueo-sin-elegir').first().innerText(), /Falta elegir si el bloqueo detiene esta estación/);
  assert.deepEqual(admin.errores, []);
  await admin.context.close();
});

test('DEC-4 (A): un supervisor fuerza un retrabajo de Calidad desde el diálogo', async () => {
  const admin = await login('admin-lab');
  // Una UP que llega a Calidad por el flujo normal (la API del tablero, como lo haría el técnico).
  const [u] = await q(`SELECT pu.id,pu.code FROM production_units pu JOIN stations s ON s.id=pu.station_id
    WHERE pu.status='en_flujo' AND s.kind='operativa' AND NOT EXISTS(SELECT 1 FROM reworks r WHERE r.unit_id=pu.id)
      AND NOT EXISTS(SELECT 1 FROM production_unit_events e WHERE e.unit_id=pu.id AND e.data->>'origen'='bloqueo_forzado')
    ORDER BY pu.unit_number DESC LIMIT 1`);
  assert.ok(u, 'hay una UP en flujo');
  const fila = async () => (await q(`SELECT pu.revision::text AS revision,pu.node_ordinal,pu.route_id,pu.route_version,s.kind FROM production_units pu JOIN stations s ON s.id=pu.station_id WHERE pu.id=$1`, [u.id]))[0];
  for (let i = 0; i < 20; i++) {
    const f = await fila();
    if (f.kind === 'calidad') break;
    const r = await comando(admin.page, `/produccion/unidades/${u.id}/avance`, {expected_revision: f.revision});
    assert.equal(r.status, 200, JSON.stringify(r.body));
  }
  const f = await fila();
  assert.equal(f.kind, 'calidad', 'la UP llegó a Calidad');
  const [destino] = await q(`SELECT n.ordinal,n.station_id FROM route_nodes n JOIN stations s ON s.id=n.station_id WHERE n.route_id=$1 AND n.version=$2 AND n.ordinal<$3 AND s.kind='operativa'
    ORDER BY n.ordinal DESC LIMIT 1`, [f.route_id, f.route_version, f.node_ordinal]);
  assert.ok(destino, 'hay un paso anterior operativo');
  await fijarAjuste(destino.station_id, true);
  await bloquearEstacion(admin.page, destino.station_id);
  await abrirModulo(admin.page, 'Producción');
  await abrirVistaProduccion(admin.page, 'retrabajos');
  await admin.page.getByRole('button', {name: 'Crear retrabajo'}).click();
  const crear = admin.page.getByRole('dialog').filter({hasText: 'Regresar al paso'});
  await crear.getByLabel('Buscar unidad de producción').fill(u.code);
  await crear.getByRole('combobox').first().click();
  await admin.page.getByRole('option', {name: new RegExp(u.code)}).first().click();
  await crear.getByRole('combobox').filter({hasText: /Paso anterior de la ruta/}).click();
  await admin.page.getByRole('option', {name: new RegExp(`^${destino.ordinal}\\.`)}).click();
  await crear.getByPlaceholder('Qué se debe corregir').fill('Retrabajo de prueba DEC-4 (SINTÉTICO)');
  await crear.getByRole('button', {name: 'Crear retrabajo'}).click();
  // La estación está bloqueada: el supervisor recibe el diálogo y fuerza con motivo.
  const forzar = admin.page.getByTestId('forzar-bloqueo-dialogo');
  await forzar.waitFor({timeout: 15000});
  assert.equal(await admin.page.getByTestId('forzar-bloqueo-confirmar').isDisabled(), true);
  await admin.page.getByTestId('forzar-bloqueo-motivo').fill('Se rehace con la otra máquina');
  await admin.page.getByTestId('forzar-bloqueo-confirmar').click();
  await admin.page.getByText(/Retrabajo .* creado/).waitFor({timeout: 15000});
  assert.equal((await fila()).node_ordinal, destino.ordinal);
  const ev = await q(`SELECT cause FROM production_unit_events WHERE unit_id=$1 AND data->>'origen'='bloqueo_forzado'`, [u.id]);
  assert.equal(ev.length, 1);
  assert.equal(ev[0].cause, 'Se rehace con la otra máquina');
  assert.deepEqual(admin.errores, []);
  await admin.context.close();
});
