// Persistencia tras reinicio (perfil erp): toma una «huella» de los datos —por la API con inicio de sesión real en
// Keycloak y por consulta directa a PostgreSQL— y, después de detener y volver a levantar los servicios, comprueba que
// es idéntica. Solo lectura. Uso (ver docs/ERP-LOCAL-MAC.md):
//   node --env-file-if-exists=.env tests/erp-persistencia.mjs antes  <archivo.json>
//   (npm run erp:down · npm run erp:up · reiniciar npm run erp:api y npm run erp:web)
//   node --env-file-if-exists=.env tests/erp-persistencia.mjs despues <archivo.json>
import assert from 'node:assert/strict';
import {readFile, writeFile} from 'node:fs/promises';
import pg from 'pg';
import {chromium} from 'playwright';

const [modo, archivo] = process.argv.slice(2);
if (!['antes', 'despues'].includes(modo) || !archivo) {
  console.error('uso: node tests/erp-persistencia.mjs antes|despues <archivo.json>');
  process.exit(2);
}
const env = process.env;
const BASE = `http://127.0.0.1:${env.ERP_WEB_PORT || 3020}`;
const OIDC_PORT = String(env.ERP_OIDC_PORT || 58091);
const DB = env.ERP_DB_NAME || 'innovatech_erp_local';
if (!/^innovatech_erp_local(?:_test_[a-z0-9_]{1,40})?$/.test(DB)) throw new Error('ERP_DB_NAME inválido');

// Hechos de la base: conteos por tabla y sumas de control (incluye el contenido de los archivos adjuntos).
const TABLAS = ['orders', 'works', 'order_admin', 'production_units', 'production_unit_events', 'order_deliveries', 'quality_inspections',
  'nonconformities', 'reworks', 'charges', 'payments', 'payment_applications', 'charge_credits', 'collection_activities', 'attachments',
  'stock_movements', 'stock_reservations', 'inventory_purchase_requests', 'equipment', 'equipment_work_orders', 'piecework_participations',
  'payroll_runs', 'logistics_shipments', 'logistics_custody_events', 'bi_strategies', 'settings_versions', 'audit_entries', 'notifications', 'sessions'];
async function hechosBase() {
  const db = new pg.Client({host: '127.0.0.1', port: Number(env.ERP_DB_PORT || 55441), database: DB, user: 'innovatech_owner', password: 'innovatech_local_owner'});
  await db.connect();
  try {
    // El despachador de la API procesa eventos pendientes (reservas): se espera a que no quede ninguno para que la huella
    // no cambie por trabajo en curso.
    for (let i = 0; i < 60; i++) {
      const pendientes = Number((await db.query('SELECT count(*) AS n FROM business_events WHERE published_at IS NULL AND quarantined_at IS NULL')).rows[0].n);
      if (!pendientes) break;
      if (i === 59) throw new Error(`${pendientes} eventos siguen pendientes: ¿está corriendo npm run erp:api?`);
      await new Promise(r => setTimeout(r, 1000));
    }
    const conteos = {};
    for (const t of TABLAS) conteos[t] = Number((await db.query(`SELECT count(*) AS n FROM public.${t}`)).rows[0].n);
    const sumas = (await db.query(`SELECT
      (SELECT coalesce(sum(amount),0)::text FROM charges) AS cargos,
      (SELECT coalesce(sum(amount),0)::text FROM payments) AS pagos,
      (SELECT coalesce(sum(quantity),0)::text FROM stock_movements) AS movimientos,
      (SELECT md5(coalesce(string_agg(md5(content),'' ORDER BY attachment_id),'')) FROM attachment_contents) AS archivos,
      (SELECT md5(coalesce(string_agg(id::text||status||revision::text,',' ORDER BY id),'')) FROM production_units) AS ups`)).rows[0];
    return {conteos, sumas};
  } finally {
    await db.end();
  }
}

// Hechos por la API, con la sesión de un usuario sintético (todo lo que la interfaz muestra sale de aquí).
async function hechosApi() {
  const browser = await chromium.launch();
  try {
    const page = await (await browser.newContext({locale: 'es-MX'})).newPage();
    await page.goto(`${BASE}/`);
    await page.getByRole('button', {name: 'Iniciar sesión'}).click();
    await page.waitForURL(u => new URL(u).port === OIDC_PORT);
    await page.fill('#username', 'admin-lab');
    await page.fill('#password', 'Sintetico-local-123!');
    await page.click('#kc-login');
    await page.waitForURL(u => u.toString().startsWith(BASE));
    await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
    return await page.evaluate(async () => {
      const get = async path => {
        const r = await fetch(`/api/v1${path}`);
        if (!r.ok) throw new Error(`${path} → ${r.status}`);
        return r.json();
      };
      const ordenes = await get('/tablero/ordenes?dias_historial=3650');
      const unidades = await get('/produccion/unidades?dias_entregadas=3650');
      const cuentas = await get('/finanzas/cuentas');
      return {
        ordenes: ordenes.items.map(o => `${o.folio}|${o.estado_general}|${o.revision}`).sort(),
        unidades: unidades.items.map(u => `${u.code}|${u.status}|${u.revision}`).sort(),
        cuentas: cuentas.items.map(c => `${c.customer_id}|${c.balance ?? c.saldo ?? ''}`).sort(),
      };
    });
  } finally {
    await browser.close();
  }
}

const huella = {base: await hechosBase(), api: await hechosApi()};
if (modo === 'antes') {
  await writeFile(archivo, JSON.stringify(huella, null, 1));
  console.log(`Huella guardada en ${archivo}: ${huella.api.ordenes.length} órdenes y ${huella.api.unidades.length} UP por la API; ` +
    `${Object.values(huella.base.conteos).reduce((a, n) => a + n, 0)} filas en ${TABLAS.length} tablas.`);
} else {
  const previa = JSON.parse(await readFile(archivo, 'utf8'));
  // Las sesiones cambian al iniciar sesión de nuevo: se comparan aparte (solo pueden crecer).
  assert.ok(huella.base.conteos.sessions >= previa.base.conteos.sessions);
  delete huella.base.conteos.sessions;
  delete previa.base.conteos.sessions;
  assert.deepEqual(huella.base, previa.base, 'la base conserva exactamente los mismos datos');
  assert.deepEqual(huella.api, previa.api, 'la API devuelve los mismos datos');
  console.log(`PERSISTENCIA OK: ${huella.api.ordenes.length} órdenes, ${huella.api.unidades.length} UP, sumas de control y archivos idénticos tras el reinicio.`);
}
