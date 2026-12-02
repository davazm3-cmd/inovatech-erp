import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID, createHash} from 'node:crypto';
import {createApp} from '../src/app.js';
import {owner, sesion, nuevaApp, cliente, capturarOrden, procesarEventos, config, USERS} from './helpers.js';
import {poolRuntime} from '../src/conexiones.js';

// AUD-28 (David, 2026-10-06; R7 de la revisión de la etapa 3; FIN-16 d): el importe manual se conserva en producción con sus
// límites: solo cuando falta un precio (409 si no), con motivo (400 sin él), con permiso de economía (403 sin él) y en la
// bitácora (importe, motivo y conceptos sin precio). No hay rama por entorno: esta prueba aprueba con otra instancia de la API
// con environment 'produccion' sobre la misma base desechable del arnés, como catalogo-dental-rutas.test.js (H-23): la API
// no abre un laboratorio de otro entorno, así que laboratory_context dice 'produccion' solo mientras esa instancia arranca.
// En producción el segundo factor se exige siempre: las sesiones de la prueba se abren con él. Las órdenes se capturan en
// desarrollo (la semilla usa el catálogo dental de prueba, que producción rechaza al capturar; H-23).
// La cotización dice qué concepto no tiene precio: su trabajo (o trabajo agregado al corregir) y su variante. Los casos de
// formato, cero y negativos del importe están en aprobacion-costos.test.js (H-24, DAT-03 y AUD-27).
const lab = config.labId;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
const sha = v => createHash('sha256').update(v).digest('hex');
// La instancia de producción no habla con ningún proveedor OIDC: aquí nadie inicia sesión por esa vía.
const SIN_OIDC = {actual: () => null, obtener: async () => {throw new Error('sin proveedor OIDC en esta prueba');}, calentar() {}, cerrar() {}};
const SIN_PRECIO = 'Prótesis parcial acrílica · EJEMPLO', CON_PRECIO = 'Corona de zirconio · EJEMPLO';
let dev, prod, http, httpProd, runtime;
const S = {};
let seq = 0;

before(async () => {
  dev = await nuevaApp();
  http = cliente(dev);
  runtime = poolRuntime(config);
  await owner.query("UPDATE laboratory_context SET environment='produccion' WHERE id=$1", [lab]);
  try {
    prod = await createApp({...config, environment: 'produccion'}, {oidc: SIN_OIDC});
  } finally {
    await owner.query("UPDATE laboratory_context SET environment='desarrollo' WHERE id=$1", [lab]);
  }
  httpProd = cliente(prod);
  for (const u of ['admin', 'coordinador', 'recepcion']) {
    S[u] = await sesion(u);
    await owner.query('UPDATE sessions SET second_factor=true WHERE token_hash=$1', [sha(S[u].token)]);
  }
});
after(async () => {await prod?.close(); await dev?.close(); await runtime?.end(); await owner.end();});

const uno = async (sql, params = []) => (await owner.query(sql, params)).rows[0];
const paciente = () => `Paciente AUD-28 ${sufijo}-${++seq} · SINTÉTICO`;
const cotizacion = async (c, who, orderId) => {
  const r = await c.get(who, `/api/v1/tablero/ordenes/${orderId}/cotizacion`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
};
const aprobar = async (c, who, orderId, extra = {}) => {
  const q = await cotizacion(c, S.admin, orderId);
  return c.post(who, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: q.revision, priority: 'normal',
    committed_due_date: q.suggested_committed_due_date, ...extra});
};
const itemId = async variante => (await uno(`SELECT i.id FROM catalog_items i JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version)
  WHERE i.laboratory_id=$1 AND v.display_name=$2`, [lab, variante])).id;
// La variante SIN_PRECIO pierde su precio en la lista de CLN-001 con el comando real (retirarPrecio) mientras corre `fn`, y lo
// recupera al terminar (capturarlo de nuevo lo reactiva), como aprobacion-costos.test.js.
async function sinPrecio(fn) {
  const muestra = await capturarOrden(http, S.recepcion, {variant: SIN_PRECIO, patient: paciente()});
  const listId = (await cotizacion(http, S.admin, muestra.orderId)).pricing.price_list_id;
  const item = await itemId(SIN_PRECIO);
  const fila = async () => uno('SELECT price::text AS price,revision::text AS revision FROM price_list_items WHERE laboratory_id=$1 AND price_list_id=$2 AND catalog_item_id=$3',
    [lab, listId, item]);
  const antes = await fila();
  const r = await http.post(S.admin, '/api/v1/configuracion/precios/retiro', {reason: `Faltante para probar AUD-28 (${sufijo})`,
    retiros: [{price_list_id: listId, catalog_item_id: item, expected_revision: antes.revision}]});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  try {
    await fn();
  } finally {
    const r2 = await http.post(S.admin, '/api/v1/configuracion/precios', {reason: `Restituye el precio (${sufijo})`,
      cambios: [{price_list_id: listId, catalog_item_id: item, expected_revision: (await fila()).revision, price: antes.price}]});
    assert.equal(r2.status, 200, JSON.stringify(r2.body));
  }
}

test('AUD-28 · en producción: con todos los precios el importe manual se rechaza (409); si falta uno, solo con motivo y economía, y la bitácora guarda importe, motivo y concepto', async () => {
  // Negativo: con todos los precios manda la lista (409), también en producción.
  const completa = await capturarOrden(http, S.recepcion, {variant: CON_PRECIO, patient: paciente()});
  const qc = await cotizacion(httpProd, S.admin, completa.orderId);
  assert.deepEqual([qc.manual_amount_allowed, qc.pricing.missing_prices], [false, []]);
  let r = await aprobar(httpProd, S.admin, completa.orderId, {manual_amount: '100.00', manual_reason: 'Intento con todos los precios (prueba AUD-28)'});
  assert.deepEqual([r.status, r.body.code], [409, 'IMPORTE_MANUAL_NO_PERMITIDO'], JSON.stringify(r.body));

  await sinPrecio(async () => {
    const o = await capturarOrden(http, S.recepcion, {patient: paciente(), works: [{variant: CON_PRECIO, quantity: '1'}, {variant: SIN_PRECIO, quantity: '1'}]});
    // La cotización dice qué concepto no tiene precio: el trabajo 2 y su variante; también a quien no ve importes.
    const q = await cotizacion(httpProd, S.admin, o.orderId);
    const esperado = [{position: 2, display_name: SIN_PRECIO, added: false}];
    assert.equal(q.manual_amount_allowed, true);
    assert.equal(q.pricing.total, null);
    assert.deepEqual(q.pricing.missing_prices.map(({position, display_name, added}) => ({position, display_name, added})), esperado);
    const qCoord = await cotizacion(httpProd, S.coordinador, o.orderId);
    assert.deepEqual(Object.keys(qCoord.pricing).sort(), ['missing_prices', 'visible'], 'sin importes para quien no tiene economía');
    assert.deepEqual(qCoord.pricing.missing_prices, q.pricing.missing_prices);

    // Negativos: sin importe manual (409 que nombra el concepto), sin motivo (400) y sin economía (403); nada se aprueba.
    r = await aprobar(httpProd, S.admin, o.orderId);
    assert.deepEqual([r.status, r.body.code], [409, 'PRECIOS_PENDIENTES'], JSON.stringify(r.body));
    assert.match(r.body.message, /No se puede aceptar: 1 concepto\(s\) no tienen precio: Prótesis parcial acrílica · EJEMPLO \(trabajo 2\)\. Completa sus precios en el catálogo\.$/);
    assert.equal((await aprobar(httpProd, S.admin, o.orderId, {manual_amount: '1500.00'})).status, 400, 'sin motivo');
    assert.equal((await aprobar(httpProd, S.coordinador, o.orderId, {manual_amount: '1500.00', manual_reason: 'Sin economía (prueba AUD-28)'})).status, 403);
    assert.equal((await uno('SELECT review_status FROM order_admin WHERE laboratory_id=$1 AND order_id=$2', [lab, o.orderId])).review_status, 'en_revision');

    // Positivo, en producción: con motivo y economía se aprueba; orden, cargo y bitácora con el importe y el motivo.
    const motivo = 'Precio acordado mientras se captura en la lista (prueba AUD-28)';
    r = await aprobar(httpProd, S.admin, o.orderId, {manual_amount: '1500.00', manual_reason: motivo});
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.amount, '1500.00');
    assert.deepEqual(await uno('SELECT amount::text,amount_source FROM order_admin WHERE laboratory_id=$1 AND order_id=$2', [lab, o.orderId]),
      {amount: '1500.00', amount_source: 'manual'});
    assert.equal((await uno("SELECT amount::text FROM charges WHERE laboratory_id=$1 AND order_id=$2 AND kind='orden'", [lab, o.orderId])).amount, '1500.00');
    const bitacora = await uno("SELECT actor_id,data FROM audit_entries WHERE laboratory_id=$1 AND operation_id=$2 AND action='orden_aprobada'", [lab, r.key]);
    assert.equal(bitacora.actor_id, USERS.admin);
    assert.deepEqual([bitacora.data.amount, bitacora.data.amount_source, bitacora.data.manual_reason, bitacora.data.sin_precio],
      ['1500.00', 'manual', motivo, 'Prótesis parcial acrílica · EJEMPLO (trabajo 2)']);
  });
});

test('AUD-28 · la cotización nombra el trabajo agregado al corregir que no tiene precio, con su variante; el de la captura no es agregado', async () => {
  await sinPrecio(async () => {
    const o = await capturarOrden(http, S.recepcion, {variant: CON_PRECIO, patient: paciente()});
    // Corrección real: la demanda de la captura procesada, la orden devuelta por Coordinación y Recepción agrega un trabajo.
    await procesarEventos(runtime, o.orderId);
    const detalle = async () => (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${o.orderId}`)).body;
    const devuelta = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${o.orderId}/revision`,
      {expected_revision: (await detalle()).revision, observations: 'Falta la guarda (prueba AUD-28)'});
    assert.equal(devuelta.status, 200, JSON.stringify(devuelta.body));
    const it = await uno(`SELECT i.id,i.category,i.current_version::text AS version,v.unit,v.details_schema_version FROM catalog_items i
      JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version) WHERE i.laboratory_id=$1 AND v.display_name=$2`,
    [lab, SIN_PRECIO]);
    const corregida = await http.raw(S.recepcion, {method: 'PATCH', url: `/api/v1/orders/${o.orderId}`, headers: {'idempotency-key': randomUUID(), 'x-order-context': o.contextId},
      payload: {contract_version: '2', customer_id: o.customerId, context_id: o.contextId, expected_revision: (await detalle()).revision,
        reason: 'Se agrega la guarda (prueba AUD-28)', added_works: [{client_work_key: randomUUID(), category: it.category, catalog_item_id: it.id,
          catalog_item_version: it.version, quantity: '1', unit: it.unit, details_schema_version: it.details_schema_version, details: {}}]}});
    assert.equal(corregida.status, 200, JSON.stringify(corregida.body));
    const agregado = corregida.body.added_works[0];

    const q = await cotizacion(http, S.admin, o.orderId);
    assert.deepEqual(q.pricing.missing_prices, [{work_id: agregado.work_id, position: 2, display_name: SIN_PRECIO, added: true}]);
    assert.deepEqual(q.pricing.lines.map(l => [l.position, l.display_name, l.added, l.unit_price === null]), [[1, CON_PRECIO, false, false], [2, SIN_PRECIO, true, true]]);
    const r = await aprobar(http, S.admin, o.orderId);
    assert.deepEqual([r.status, r.body.code], [409, 'PRECIOS_PENDIENTES'], JSON.stringify(r.body));
    assert.match(r.body.message, /No se puede aceptar: 1 concepto\(s\) no tienen precio: Prótesis parcial acrílica · EJEMPLO \(trabajo 2 agregado al corregir\)\. Completa sus precios en el catálogo\.$/);
  });
});
