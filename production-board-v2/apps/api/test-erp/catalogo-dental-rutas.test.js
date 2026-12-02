import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID, createHash} from 'node:crypto';
import {createApp} from '../src/app.js';
import {emptyDental} from '../../../shared/dental-model.mjs';
import {owner, sesion, nuevaApp, cliente, capturarOrden, procesarEventos, config, USERS} from './helpers.js';
import {poolRuntime} from '../src/conexiones.js';

// H-23 (FUN-12), revisión de la etapa 3 del 2026-10-06 (R9 y R27): las dos rutas que guardan datos dentales, el alta (POST
// /api/v1/orders) y la corrección (PATCH /api/v1/orders/:id), rechazan el catálogo dental de prueba («dental-v1/*») fuera de
// desarrollo y lo admiten en desarrollo. Las suites corren con APP_ENV=desarrollo; para recorrer la rama de producción esta
// prueba arranca otra instancia de la API con environment 'produccion' sobre la misma base desechable del arnés. La API no
// abre un laboratorio de otro entorno (laboratorio.js), así que laboratory_context dice 'produccion' solo mientras esa
// instancia arranca y vuelve a 'desarrollo' enseguida (las suites corren de una en una). En producción el segundo factor se
// exige siempre: las sesiones de la prueba se abren con él. La guarda sola, sin base: tests/catalogo-dental-entorno.test.mjs.
const lab = config.labId;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
const sha = v => createHash('sha256').update(v).digest('hex');
// La instancia de producción no habla con ningún proveedor OIDC: aquí nadie inicia sesión por esa vía.
const SIN_OIDC = {actual: () => null, obtener: async () => {throw new Error('sin proveedor OIDC en esta prueba');}, calentar() {}, cerrar() {}};
let dev, prod, prodPruebas, http, httpProd, httpProdPruebas, runtime;
const S = {};

before(async () => {
  dev = await nuevaApp();
  http = cliente(dev);
  runtime = poolRuntime(config);
  await owner.query("UPDATE laboratory_context SET environment='produccion' WHERE id=$1", [lab]);
  try {
    prod = await createApp({...config, environment: 'produccion'}, {oidc: SIN_OIDC});
    // Producción con ERP_ALTA_CLASICA=pruebas (como Railway «rendimiento»): la alta clásica abierta, para recorrer H-23.
    prodPruebas = await createApp({...config, environment: 'produccion', altaClasicaPruebas: true}, {oidc: SIN_OIDC});
  } finally {
    await owner.query("UPDATE laboratory_context SET environment='desarrollo' WHERE id=$1", [lab]);
  }
  httpProd = cliente(prod);
  httpProdPruebas = cliente(prodPruebas);
  for (const u of ['recepcion', 'coordinador']) {
    S[u] = await sesion(u);
    await owner.query('UPDATE sessions SET second_factor=true WHERE token_hash=$1', [sha(S[u].token)]);
  }
});
after(async () => {await prodPruebas?.close(); await prod?.close(); await dev?.close(); await runtime?.end(); await owner.end();});

const contexto = async code => (await owner.query(`SELECT oc.id AS context_id,cp.customer_id FROM order_contexts oc
  JOIN customer_profiles cp ON cp.laboratory_id=oc.laboratory_id
  WHERE oc.laboratory_id=$1 AND oc.user_id=$2 AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND oc.customer_id IS NULL AND cp.code=$3`, [lab, USERS.recepcion, code])).rows[0];
// Una variante de puente del catálogo dental de prueba de la semilla.
const puente = async () => (await owner.query(`SELECT i.id,i.category,i.current_version::text AS version,v.unit FROM catalog_items i
  JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version)
  WHERE i.laboratory_id=$1 AND v.details_schema_version='dental-v1/bridge' AND v.enabled ORDER BY v.display_name LIMIT 1`, [lab])).rows[0];
const trabajoDental = it => ({category: it.category, catalog_item_id: it.id, catalog_item_version: it.version, quantity: '1', unit: it.unit,
  details_schema_version: 'dental-v1/bridge', details: emptyDental('bridge')});
const ordenesCon = async paciente => (await owner.query('SELECT count(*)::int AS n FROM order_header_versions WHERE laboratory_id=$1 AND patient_reference=$2',
  [lab, paciente])).rows[0].n;
const versionDe = async workId => (await owner.query(`SELECT w.work_revision::text AS revision,v.details_schema_version FROM works w
  JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision) WHERE w.laboratory_id=$1 AND w.id=$2`, [lab, workId])).rows[0];

test('H-23 · alta: con el catálogo dental de prueba responde 422 CATALOGO_DENTAL_DE_PRUEBA en producción y no guarda nada; en desarrollo se guarda; sin ERP_ALTA_CLASICA=pruebas la alta clásica está cerrada en producción', async () => {
  const ctx = await contexto('CLN-001'), it = await puente();
  assert.ok(ctx && it, 'contexto de Recepción para CLN-001 y una variante de puente en la semilla');
  const dentista = (await owner.query('SELECT dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND active ORDER BY dentist_id LIMIT 1',
    [lab, ctx.customer_id])).rows[0].dentist_id;
  const paciente = `Paciente H-23 alta ${sufijo} · SINTÉTICO`;
  const cuerpo = {contract_version: '2', customer_id: ctx.customer_id, context_id: ctx.context_id,
    header: {patient_reference: paciente, requesting_dentist_id: dentista}, works: [{client_work_key: randomUUID(), ...trabajoDental(it)}]};
  const alta = c => c.post(S.recepcion, '/api/v1/orders', cuerpo, {extraHeaders: {'x-order-context': ctx.context_id}});

  // Candado (David, 2026-11-23): en producción sin ERP_ALTA_CLASICA=pruebas la alta clásica responde 403 y no guarda nada.
  const cerrada = await alta(httpProd);
  assert.deepEqual([cerrada.status, cerrada.body.code], [403, 'ALTA_CLASICA_CERRADA'], JSON.stringify(cerrada.body));
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM operations WHERE laboratory_id=$1 AND operation_id=$2', [lab, cerrada.key])).rows[0].n, 0,
    'el candado no registra la operación');
  assert.equal(await ordenesCon(paciente), 0, 'el candado no guarda la orden');

  const r = await alta(httpProdPruebas);
  assert.deepEqual([r.status, r.body.code], [422, 'CATALOGO_DENTAL_DE_PRUEBA'], JSON.stringify(r.body));
  // El acuse del alta solo proyecta el código; la operación guarda el rechazo terminal con su mensaje.
  const op = (await owner.query("SELECT status,result->>'message' AS mensaje FROM operations WHERE laboratory_id=$1 AND operation_id=$2", [lab, r.key])).rows[0];
  assert.equal(op.status, 'rejected');
  assert.match(op.mensaje, /el trabajo 1 usa el catálogo dental de prueba/);
  assert.equal(await ordenesCon(paciente), 0, 'el rechazo no guarda la orden');

  const ok = await alta(http);
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  assert.equal(await ordenesCon(paciente), 1);
});

test('H-23 · corrección: corregir o agregar un trabajo con el catálogo dental de prueba responde 422 en producción sin corregir nada; en desarrollo procede', async () => {
  const {orderId, workIds: [workId]} = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-001', patient: `Paciente H-23 corrección ${sufijo} · SINTÉTICO`});
  // La demanda de la captura, procesada (con ella pendiente la corrección no cambia nada), y la orden devuelta por Coordinación.
  await procesarEventos(runtime, orderId);
  const detalle = async () => (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`)).body;
  const devuelta = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/revision`,
    {expected_revision: (await detalle()).revision, observations: 'Datos dentales por corregir (prueba H-23)'});
  assert.equal(devuelta.status, 200, JSON.stringify(devuelta.body));
  const d = await detalle();
  assert.equal(d.review_status, 'requiere_correccion');
  const ctx = await contexto('CLN-001'), it = await puente();
  const base = {contract_version: '2', customer_id: ctx.customer_id, context_id: ctx.context_id, expected_revision: d.revision,
    reason: 'Corrección con datos dentales (prueba H-23)'};
  const corregir = (c, body) => c.raw(S.recepcion, {method: 'PATCH', url: `/api/v1/orders/${orderId}`, payload: body,
    headers: {'idempotency-key': randomUUID(), 'x-order-context': ctx.context_id}});
  const antes = await versionDe(workId);

  for (const [caso, body, posicion] of [
    ['trabajo corregido', {...base, works: [{work_id: workId, ...trabajoDental(it)}]}, 1],
    ['trabajo agregado', {...base, added_works: [{client_work_key: randomUUID(), ...trabajoDental(it)}]}, 1],
  ]) {
    const r = await corregir(httpProd, body);
    assert.deepEqual([r.status, r.body.code], [422, 'CATALOGO_DENTAL_DE_PRUEBA'], `${caso}: ${JSON.stringify(r.body)}`);
    assert.match(r.body.message, new RegExp(`el trabajo ${posicion} usa el catálogo dental de prueba`), caso);
  }
  assert.deepEqual(await versionDe(workId), antes, 'los rechazos no versionan el trabajo');
  assert.equal((await detalle()).review_status, 'requiere_correccion', 'la orden sigue devuelta');
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM works WHERE laboratory_id=$1 AND order_id=$2', [lab, orderId])).rows[0].n, 1, 'no se agregó ningún trabajo');

  // En desarrollo la misma corrección procede: el trabajo queda con los datos dentales de prueba y la orden vuelve a revisión.
  const r = await corregir(http, {...base, works: [{work_id: workId, ...trabajoDental(it)}]});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.review_status, 'en_revision');
  assert.deepEqual(await versionDe(workId), {revision: '2', details_schema_version: 'dental-v1/bridge'});
});
