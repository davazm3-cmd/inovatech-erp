// Retiro de lote (recall): el KPI «Pacientes afectados» solo se muestra a quien lee órdenes (ordenes.leer), porque el número se
// deduce de la referencia del paciente (RecallLote.jsx, `patients_visible` de GET /inventario/recalls/lote/:id).
//  · Almacén (inventario.leer + ordenes.leer): ve «Pacientes afectados», «Clientes afectados», «Órdenes con uso» y «Cantidad neta usada».
//  · Técnico SIN ordenes.leer (la prueba se lo quita al rol por unos segundos y lo restituye al terminar): conserva lectura de
//    inventario, ve los otros tres indicadores y no ve «Pacientes afectados».
// MODIFICA datos (quita y restituye un permiso del rol): solo contra una base de PRUEBA, con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso e2e_recall --web 3025 --api 3125 -- node --test --test-concurrency=1 tests/erp-recall-pacientes.e2e.mjs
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
  throw new Error('Esta suite escribe datos: exige ERP_WEB_PORT 3021–3029 (la web del arnés aislado). 3020 es la aplicación de trabajo.');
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
  await abrirModulo(page, 'Inventarios');
  return {context, page, errores};
}

// Abre «Retiro de lote», elige el primer lote de la lista y espera el detalle (los indicadores).
async function verRecall(usuario) {
  const {context, page, errores} = await login(usuario);
  await abrirVistaInventarios(page, 'recall');
  await page.getByTestId('inv-recall-lote').click();
  await page.locator('[role="option"]').first().click();
  await page.getByText('Cantidad neta usada', {exact: true}).waitFor({timeout: 20000});
  const visible = async (t) => (await page.getByText(t, {exact: true}).count()) > 0;
  const r = {
    pacientes: await visible('Pacientes afectados'),
    clientes: await visible('Clientes afectados'),
    ordenes: await visible('Órdenes con uso'),
    neta: await visible('Cantidad neta usada'),
    encabezadoPaciente: (await page.locator('th', {hasText: /^Paciente$/}).count()) > 0,
    errores,
  };
  await context.close();
  return r;
}

test('«Pacientes afectados» lo ve quien lee órdenes (Almacén) y no quien solo lee inventario', async () => {
  const rol = (await q(`SELECT r.id, r.laboratory_id FROM roles r WHERE r.label ILIKE 'Técnico de producción%' ORDER BY r.label LIMIT 1`))[0];
  assert.ok(rol, 'la semilla trae el rol del técnico');
  const permiso = (await q(`SELECT * FROM role_permissions WHERE laboratory_id=$1 AND role_id=$2 AND permission='ordenes.leer'`, [rol.laboratory_id, rol.id]));
  assert.equal(permiso.length, 1, 'el técnico de partida lee órdenes');
  assert.equal((await q(`SELECT 1 FROM role_permissions WHERE laboratory_id=$1 AND role_id=$2 AND permission='inventario.leer'`, [rol.laboratory_id, rol.id])).length, 1);

  const almacen = await verRecall('almacen');
  assert.deepEqual([almacen.pacientes, almacen.clientes, almacen.ordenes, almacen.neta], [true, true, true, true], 'Almacén ve los cuatro indicadores');
  assert.deepEqual(almacen.errores, []);

  try {
    await db.query(`DELETE FROM role_permissions WHERE laboratory_id=$1 AND role_id=$2 AND permission='ordenes.leer'`, [rol.laboratory_id, rol.id]);
    const tecnico = await verRecall('tecnico');
    assert.deepEqual([tecnico.clientes, tecnico.ordenes, tecnico.neta], [true, true, true], 'sin ordenes.leer siguen los otros tres indicadores');
    assert.equal(tecnico.pacientes, false, 'sin ordenes.leer no se muestra «Pacientes afectados»');
    assert.equal(tecnico.encabezadoPaciente, false, 'ni la columna Paciente');
    assert.deepEqual(tecnico.errores, []);
  } finally {
    for (const p of permiso) {
      const cols = Object.keys(p);
      await db.query(`INSERT INTO role_permissions(${cols.join(',')}) VALUES(${cols.map((_, i) => `$${i + 1}`).join(',')}) ON CONFLICT DO NOTHING`, cols.map(c => p[c]));
    }
  }
  assert.equal((await q(`SELECT 1 FROM role_permissions WHERE laboratory_id=$1 AND role_id=$2 AND permission='ordenes.leer'`, [rol.laboratory_id, rol.id])).length, 1, 'el permiso quedó restituido');
});
