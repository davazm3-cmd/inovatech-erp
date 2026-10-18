// H-26 (REQ-12; ERP-GUIA §1), sobre un laboratorio RECIÉN INSTALADO (npm run instalar: sin catálogo, clientes ni ajustes):
// aprobar una orden sin las reglas de precio (`comercial.precios`) ni los estados del cliente (`clientes.estados`)
// configurados responde 409 CONFIGURACION_PENDIENTE; antes se aplicaban valores implícitos (segmento sin redondeo; ningún
// estado bloqueaba). Configurados esos dos, la aprobación ya no los pide (sigue la política de crédito, que también falta).
// La API corre en proceso (inject) con la configuración del entorno, como el servidor: el laboratorio sale de la base.
// Los datos mínimos de la orden (variante, cliente, dentista y contexto de captura del administrador) los escribe el dueño
// en ESTA base de prueba desechable: la instalación no trae ninguno y no hay alta de variantes por API.
// Solo con el arnés en modo instalación:
//   node dev/erp/entorno-prueba.mjs --caso e3b_instalar --sin-servidores --instalar -- node --test tests/instalacion-aprobacion.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {createApp} from '../apps/api/src/app.js';
import {cargarConfig, ownerDb} from '../apps/api/src/config.js';
import {digest, secret} from '../apps/api/src/security.js';

const config = cargarConfig();
if (config.environment !== 'desarrollo' || !/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(config.db.database)) {
  throw new Error('Exige APP_ENV=desarrollo y ERP_DB_NAME=innovatech_erp_local_test_<caso> (nunca la base de trabajo).');
}
const owner = new pg.Pool(ownerDb(config));
const q1 = async (sql, params = []) => (await owner.query(sql, params)).rows[0];
let app, lab, admin, sesion;

before(async () => {
  const {usuarios, catalogo} = await q1('SELECT (SELECT count(*) FROM users WHERE system_kind IS NULL)::int AS usuarios,(SELECT count(*) FROM catalog_items)::int AS catalogo');
  if (usuarios !== 1 || catalogo !== 0) throw new Error('Esta suite exige un laboratorio recién instalado: arnés con --instalar.');
  ({id: lab} = await q1('SELECT id FROM laboratory_context'));
  ({id: admin} = await q1('SELECT id FROM users WHERE system_kind IS NULL'));
  app = await createApp(config);
  const token = secret(), csrf = secret();
  await owner.query("INSERT INTO sessions(token_hash,laboratory_id,user_id,csrf_token,expires_at) VALUES($1,$2,$3,$4,now()+interval '1 hour')", [digest(token), lab, admin, csrf]);
  sesion = {token, csrf};
});
after(async () => {await app?.close(); await owner.end();});

const headers = (extra = {}) => ({cookie: `innovatech_session=${sesion.token}`, origin: config.origin, 'x-csrf-token': sesion.csrf, ...extra});
const get = async url => {const r = await app.inject({url, headers: headers()}); return {status: r.statusCode, body: r.json()};};
const post = async (url, payload, extra = {}) => {
  const r = await app.inject({method: 'POST', url, payload, headers: headers({'idempotency-key': randomUUID(), ...extra})});
  return {status: r.statusCode, body: r.json()};
};
// Ajuste vigente escrito como lo haría Configuración (versión 1 con su operación confirmada).
async function ajuste(scope, payload) {
  const op = randomUUID();
  await owner.query(`INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result)
    VALUES($1,$2,$3,'guardarConfiguracion',$4,'confirmed',200,$5)`, [lab, admin, op, `prueba-${op}`, {operation_id: op}]);
  await owner.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason) VALUES($1,$2,1,$3,$4,$5,$6)',
    [lab, scope, payload, admin, op, 'Prueba H-26 (base desechable)']);
  await owner.query('INSERT INTO settings_current(laboratory_id,scope,revision) VALUES($1,$2,1)', [lab, scope]);
}

test('instalación real: sin comercial.precios ni clientes.estados la aprobación responde 409 CONFIGURACION_PENDIENTE (nada se aplica por omisión)', async () => {
  // Datos mínimos de la orden (dueño, base desechable).
  const item = randomUUID(), cliente = randomUUID(), dentista = randomUUID(), contexto = randomUUID();
  const c = await owner.connect();
  try {
    // La versión vigente de la variante es una clave foránea diferida: variante y versión en la misma transacción.
    await c.query('BEGIN');
    await c.query("INSERT INTO catalog_items(laboratory_id,id,category) VALUES($1,$2,'fija')", [lab, item]);
    await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic)
      VALUES($1,$2,1,'Corona de prueba H-26 · SINTÉTICA','unidad','sin-detalles-v1',true)`, [lab, item]);
    await c.query('COMMIT');
  } catch (e) {await c.query('ROLLBACK'); throw e;} finally {c.release();}
  await owner.query("INSERT INTO customers(laboratory_id,id,kind,display_name) VALUES($1,$2,'clinic','Clínica de prueba H-26 · SINTÉTICA')", [lab, cliente]);
  await owner.query("INSERT INTO customer_profiles(laboratory_id,customer_id,code,status) VALUES($1,$2,'CLN-H26','activo')", [lab, cliente]);
  await owner.query("INSERT INTO dentists(laboratory_id,id,display_name) VALUES($1,$2,'Dentista de prueba H-26 · SINTÉTICO')", [lab, dentista]);
  await owner.query('INSERT INTO customer_dentists(laboratory_id,customer_id,dentist_id) VALUES($1,$2,$3)', [lab, cliente, dentista]);
  // Captura (CA-027): solo un contexto con deber de recepción, global y sin cliente fijo, da de alta órdenes del laboratorio.
  await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,capture_duty) VALUES($1,$2,$3,'lab_staff','reception')", [lab, contexto, admin]);
  for (const p of ['orders.create', 'orders.read']) await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,$3)', [lab, contexto, p]);

  // Alta real de la orden por la API (contrato 2).
  const alta = await post('/api/v1/orders', {contract_version: '2', customer_id: cliente, context_id: contexto,
    header: {patient_reference: 'Paciente H-26 · SINTÉTICO', requesting_dentist_id: dentista},
    works: [{client_work_key: randomUUID(), category: 'fija', catalog_item_id: item, catalog_item_version: '1', quantity: '1', unit: 'unidad',
      details_schema_version: 'sin-detalles-v1', details: {}}]}, {'x-order-context': contexto});
  assert.equal(alta.status, 201, JSON.stringify(alta.body));
  const id = alta.body.order_id;

  // La cotización informa qué falta; aprobar se rechaza nombrando los dos ámbitos.
  const cot = await get(`/api/v1/tablero/ordenes/${id}/cotizacion`);
  assert.equal(cot.status, 200, JSON.stringify(cot.body));
  assert.deepEqual(cot.body.pending_settings, ['comercial.precios', 'clientes.estados', 'finanzas.credito']);
  const aprobar = async () => {
    const d = await get(`/api/v1/tablero/ordenes/${id}`);
    assert.equal(d.status, 200, JSON.stringify(d.body));
    return post(`/api/v1/tablero/ordenes/${id}/aprobacion`, {expected_revision: d.body.revision, priority: 'normal',
      committed_due_date: (await q1("SELECT ((clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date+7)::text AS d")).d,
      manual_amount: '100.00', manual_reason: 'Sin lista de precios (prueba H-26)'});
  };
  let r = await aprobar();
  assert.deepEqual([r.status, r.body.code], [409, 'CONFIGURACION_PENDIENTE'], JSON.stringify(r.body));
  assert.match(r.body.message, /comercial\.precios/);
  assert.match(r.body.message, /clientes\.estados/);
  assert.equal((await q1('SELECT review_status FROM order_admin WHERE laboratory_id=$1 AND order_id=$2', [lab, id])).review_status, 'en_revision',
    'la orden sigue sin aprobar');

  // Con uno solo configurado sigue pendiente el otro.
  await ajuste('comercial.precios', {precio_por_segmento: true, redondeo: 'ninguno', mostrar_iva_incluido: false});
  r = await aprobar();
  assert.deepEqual([r.status, r.body.code], [409, 'CONFIGURACION_PENDIENTE'], JSON.stringify(r.body));
  assert.doesNotMatch(r.body.message, /comercial\.precios/);
  assert.match(r.body.message, /clientes\.estados/);

  // Configurados los dos, la aprobación ya no los pide (la siguiente configuración que falta es la política de crédito).
  await ajuste('clientes.estados', {activo: {descripcion: 'Operación normal (prueba)', bloquea_aprobacion: false}});
  r = await aprobar();
  assert.deepEqual([r.status, r.body.code], [409, 'CONFIGURACION_PENDIENTE'], JSON.stringify(r.body));
  assert.match(r.body.message, /finanzas\.credito/);
  assert.doesNotMatch(r.body.message, /comercial\.precios|clientes\.estados/);
  assert.deepEqual((await get(`/api/v1/tablero/ordenes/${id}/cotizacion`)).body.pending_settings, ['finanzas.credito']);
});
