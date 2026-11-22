import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, config, capturarOrden} from './helpers.js';

// AUD-55 (David, 2026-10-07), sobre PostgreSQL real con los comandos reales. Con un precio faltante, quien no ve la economía de
// las órdenes (sin ordenes.economia ni finanzas.leer, p. ej. Coordinación) no puede fijar el importe manual (AUD-28): el rechazo
// PRECIOS_PENDIENTES le dice «Falta el precio de <concepto>: lo aprueba quien ve la economía (importe manual) o se agrega a la
// lista», el mismo texto que la revisión en la web (tests/erp-pantallas-aud53-55.e2e.mjs). Quien ve la economía conserva el
// texto de siempre (precio-importe-manual.test.js). En ningún caso se aprueba la orden.
let app, http;
const S = {};
const lab = config.labId;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
let seq = 0;
const SIN_PRECIO = 'Prótesis parcial acrílica · EJEMPLO', CON_PRECIO = 'Corona de zirconio · EJEMPLO';
const uno = async (sql, params = []) => (await owner.query(sql, params)).rows[0];
const paciente = () => `Paciente AUD-55 ${sufijo}-${++seq} · SINTÉTICO`;
const faltaPrecio = conceptos => `PRECIOS_PENDIENTES: No se puede aceptar: falta el precio de ${conceptos}. Avisa a quien administra los precios.`;
const faltaPrecioConEconomia = (n, conceptos) => `PRECIOS_PENDIENTES: No se puede aceptar: ${n} concepto(s) no tienen precio: ${conceptos}. Completa sus precios en el catálogo.`;

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'coordinador', 'recepcion']) S[u] = await sesion(u);
  // Revisores con un rol propio: la economía de las órdenes es ordenes.economia o finanzas.leer (cualquiera de los dos basta).
  S.revisaSinEconomia = await usuarioCon('Revisa sin economía', ['ordenes.leer', 'ordenes.revisar']);
  S.revisaConEconomia = await usuarioCon('Revisa con economía', ['ordenes.leer', 'ordenes.revisar', 'ordenes.economia']);
  S.revisaConFinanzas = await usuarioCon('Revisa con finanzas', ['ordenes.leer', 'ordenes.revisar', 'finanzas.leer']);
});
after(async () => {await app.close(); await owner.end();});

// Usuario sintético con un rol propio (solo los permisos indicados), como aprobacion-costos.test.js.
async function usuarioCon(nombre, permisos) {
  const uid = randomUUID(), rid = randomUUID();
  await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)', [lab, uid, `${nombre} ${sufijo} · SINTÉTICO`]);
  await owner.query('INSERT INTO roles(laboratory_id,id,label) VALUES($1,$2,$3)', [lab, rid, `${nombre} ${sufijo}`]);
  for (const p of permisos) {
    await owner.query("INSERT INTO role_permissions(id,laboratory_id,role_id,permission,scope,dentist_id) VALUES($1,$2,$3,$4,'laboratorio',NULL)", [randomUUID(), lab, rid, p]);
  }
  await owner.query('INSERT INTO user_roles(laboratory_id,user_id,role_id) VALUES($1,$2,$3)', [lab, uid, rid]);
  return sesion(uid);
}

const cotizacion = async (who, orderId) => {
  const r = await http.get(who, `/api/v1/tablero/ordenes/${orderId}/cotizacion`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
};
const aprobar = async (who, orderId, {key} = {}) => {
  const q = await cotizacion(S.admin, orderId);
  return http.post(who, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: q.revision, priority: 'normal',
    committed_due_date: q.suggested_committed_due_date}, key ? {key} : undefined);
};
// La orden sigue en revisión, sin cargo ni aprobación en la bitácora.
async function sinAprobar(orderId) {
  const oa = await uno('SELECT review_status,amount FROM order_admin WHERE laboratory_id=$1 AND order_id=$2', [lab, orderId]);
  assert.deepEqual([oa.review_status, oa.amount], ['en_revision', null]);
  assert.equal((await uno('SELECT count(*)::int AS n FROM charges WHERE laboratory_id=$1 AND order_id=$2', [lab, orderId])).n, 0, 'sin cargo');
  assert.equal((await uno("SELECT count(*)::int AS n FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2 AND action='orden_aprobada'", [lab, orderId])).n, 0);
}

// Toda variante sembrada tiene precio: SIN_PRECIO lo pierde en la lista de CLN-001 con el comando real (retirarPrecio) mientras
// corre `fn` y lo recupera al terminar (capturarlo de nuevo lo reactiva), como precio-importe-manual.test.js.
async function sinPrecio(fn) {
  const muestra = await capturarOrden(http, S.recepcion, {variant: SIN_PRECIO, patient: paciente()});
  const listId = (await cotizacion(S.admin, muestra.orderId)).pricing.price_list_id;
  const item = (await uno(`SELECT i.id FROM catalog_items i JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version)
    WHERE i.laboratory_id=$1 AND v.display_name=$2`, [lab, SIN_PRECIO])).id;
  const fila = async () => uno('SELECT price::text AS price,revision::text AS revision FROM price_list_items WHERE laboratory_id=$1 AND price_list_id=$2 AND catalog_item_id=$3',
    [lab, listId, item]);
  const antes = await fila();
  const r = await http.post(S.admin, '/api/v1/configuracion/precios/retiro', {reason: `Faltante para probar AUD-55 (${sufijo})`,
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

test('AUD-55 · con un precio faltante, el rechazo PRECIOS_PENDIENTES dice a quien no ve la economía quién aprueba la orden; quien la ve conserva el texto de siempre; nada se aprueba', () => sinPrecio(async () => {
  const o = await capturarOrden(http, S.recepcion, {variant: SIN_PRECIO, patient: paciente()});
  // La cotización nombra el concepto sin precio también a quien no ve importes (AUD-28): con eso la web deshabilita «Aprobar orden».
  const qCoord = await cotizacion(S.coordinador, o.orderId);
  assert.equal(qCoord.pricing.visible, false);
  assert.deepEqual(qCoord.pricing.missing_prices.map(m => [m.position, m.display_name, m.added]), [[1, SIN_PRECIO, false]]);
  assert.equal(qCoord.manual_amount_allowed, true);

  // Positivo: sin la economía (Coordinación y un rol propio que solo revisa), el texto de AUD-55, con el concepto y su trabajo.
  for (const who of [S.coordinador, S.revisaSinEconomia]) {
    const r = await aprobar(who, o.orderId);
    assert.deepEqual([r.status, r.body.code], [409, 'PRECIOS_PENDIENTES'], JSON.stringify(r.body));
    assert.equal(r.body.message, faltaPrecio(`${SIN_PRECIO} (trabajo 1)`));
    // El rechazo queda en la operación y se reproduce igual con la misma clave (idempotencia).
    const otra = await aprobar(who, o.orderId, {key: r.key});
    assert.deepEqual([otra.status, otra.body.message], [409, r.body.message]);
    const op = await uno('SELECT status,result FROM operations WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3', [lab, who.user, r.key]);
    assert.deepEqual([op.status, op.result.code, op.result.message], ['rejected', 'PRECIOS_PENDIENTES', r.body.message]);
  }
  // Negativo: con la economía (Administración, ordenes.economia o finanzas.leer), el texto de siempre, sin el de AUD-55.
  for (const who of [S.admin, S.revisaConEconomia, S.revisaConFinanzas]) {
    const r = await aprobar(who, o.orderId);
    assert.deepEqual([r.status, r.body.code], [409, 'PRECIOS_PENDIENTES'], JSON.stringify(r.body));
    assert.equal(r.body.message, faltaPrecioConEconomia(1, `${SIN_PRECIO} (trabajo 1)`));
    assert.doesNotMatch(r.body.message, /Avisa a quien administra/);
  }
  await sinAprobar(o.orderId);

  // Negativo de la regla: con todos los precios, Coordinación aprueba como siempre (AUD-55 solo aplica si falta un precio).
  const completa = await capturarOrden(http, S.recepcion, {variant: CON_PRECIO, patient: paciente()});
  const r = await aprobar(S.coordinador, completa.orderId);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await uno('SELECT review_status FROM order_admin WHERE laboratory_id=$1 AND order_id=$2', [lab, completa.orderId])).review_status, 'revisada_conforme');
}));

test('AUD-55 · con varios conceptos sin precio, el rechazo sin la economía los nombra todos con su trabajo (y no el que tiene precio)', () => sinPrecio(async () => {
  const o = await capturarOrden(http, S.recepcion, {patient: paciente(),
    works: [{variant: CON_PRECIO, quantity: '1'}, {variant: SIN_PRECIO, quantity: '1'}, {variant: SIN_PRECIO, quantity: '2'}]});
  const q = await cotizacion(S.coordinador, o.orderId);
  assert.deepEqual(q.pricing.missing_prices.map(m => m.position), [2, 3]);
  const r = await aprobar(S.coordinador, o.orderId);
  assert.deepEqual([r.status, r.body.code], [409, 'PRECIOS_PENDIENTES'], JSON.stringify(r.body));
  assert.equal(r.body.message, faltaPrecio(`${SIN_PRECIO} (trabajo 2), ${SIN_PRECIO} (trabajo 3)`));
  assert.ok(!r.body.message.includes(CON_PRECIO), r.body.message);
  // Quien ve la economía, los mismos conceptos con el texto de siempre.
  const adm = await aprobar(S.admin, o.orderId);
  assert.equal(adm.body.message, faltaPrecioConEconomia(2, `${SIN_PRECIO} (trabajo 2), ${SIN_PRECIO} (trabajo 3)`));
  await sinAprobar(o.orderId);
}));
