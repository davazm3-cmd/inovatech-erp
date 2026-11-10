import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {owner, sesion, nuevaApp, cliente, capturarOrden, config} from './helpers.js';
import {aCentavos, fmt} from '../../../tests/oraculo/calc-spec.mjs';

// Precio de la orden (etapa 3 de la auditoría del 2026-10-06, H-05 / REQ-01 / PRU-03): el importe que se cotiza, se congela
// en la orden y nace como cargo al aprobar. C1 (David, 2026-11-09): una sola lista de precios; los segmentos de cliente ya no
// cotizan ni descuentan. Casos de la semilla:
//  · CL-07 (CLN-007) y CL-01 (CLN-001): sin lista propia, cobran la lista general;
//  · CL-08 (CLN-008): lista propia ESPECIAL-CL08 (precios de la general con 5 % menos).
// Cada importe se comprueba en la cotización, en el acuse de la aprobación, en el cargo y en order_price_lines. El precio
// unitario y la línea se redondean al centavo, mitad hacia arriba (R-96 §7.0, AUD-26; cantidad con decimales, AUD-01/DP1).
let app, http;
const S = {};
const lab = config.labId;
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'recepcion']) S[u] = await sesion(u);
});
after(async () => {
  await app.close(); await owner.end();
});

const uno = async (sql, args) => (await owner.query(sql, args)).rows[0];
// Importe de la línea: precio unitario × cantidad (hasta 2 decimales, AUD-01), al centavo, mitad hacia arriba, sin flotantes.
const importeLinea = (unitario, cantidad) => fmt((aCentavos(unitario) * aCentavos(cantidad) + 50n) / 100n);
// Cada línea congelada cumple la regla: round(round(lista, 2) × cantidad, 2), sin descuento en la orden.
const lineasFueraDeRegla = async orderId => (await uno(`SELECT count(*)::int AS n FROM order_price_lines pl
  JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(pl.laboratory_id,pl.order_id) WHERE pl.laboratory_id=$1 AND pl.order_id=$2
  AND pl.line_amount IS DISTINCT FROM round(round(pl.unit_price*(1-oa.discount_pct/100),2)*pl.quantity,2)`, [lab, orderId])).n;

// Captura, cotiza (con economía) y aprueba; devuelve lo que se ve en cada lugar donde vive el importe.
async function cotizarYAprobar(customerCode, works, {incorporar = false} = {}) {
  const {orderId} = await capturarOrden(http, S.recepcion, {customerCode, works});
  const cot = await http.get(S.admin, `/api/v1/tablero/ordenes/${orderId}/cotizacion`);
  assert.equal(cot.status, 200, JSON.stringify(cot.body));
  const d = (await http.get(S.admin, `/api/v1/tablero/ordenes/${orderId}`)).body;
  const ap = await http.post(S.admin, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: d.revision, priority: 'normal',
    committed_due_date: cot.body.suggested_committed_due_date, incorporar});
  assert.equal(ap.status, 200, JSON.stringify(ap.body));
  const cargo = await uno("SELECT amount::text AS amount FROM charges WHERE laboratory_id=$1 AND order_id=$2 AND kind='orden'", [lab, orderId]);
  const orden = await uno('SELECT amount::text AS amount,amount_source,discount_pct::text AS discount_pct FROM order_admin WHERE laboratory_id=$1 AND order_id=$2', [lab, orderId]);
  const lineas = (await owner.query(`SELECT cv.display_name,pl.quantity::text AS quantity,pl.unit_price::text AS unit_price,pl.line_amount::text AS line_amount
    FROM order_price_lines pl JOIN works w ON (w.laboratory_id,w.id)=(pl.laboratory_id,pl.work_id)
    JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
    JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(v.laboratory_id,v.catalog_item_id,v.catalog_item_version)
    WHERE pl.laboratory_id=$1 AND pl.order_id=$2 ORDER BY w.position`, [lab, orderId])).rows;
  return {orderId, pricing: cot.body.pricing, acuse: ap.body, cargo: cargo?.amount ?? null, orden, lineas};
}

// El mismo importe en la cotización, el acuse, la orden, el cargo y la suma de order_price_lines; y cada línea como se cotizó.
function afirmarImporte(r, total, lineas) {
  assert.equal(r.pricing.total, total, 'cotización');
  assert.equal(r.acuse.amount, total, 'acuse de la aprobación');
  assert.equal(r.orden.amount, total, 'importe congelado en la orden');
  assert.equal(r.orden.amount_source, 'lista');
  assert.equal(r.cargo, total, 'cargo de la orden');
  assert.deepEqual(r.pricing.lines.map(l => [l.display_name, l.quantity, l.unit_price, l.line_amount]), lineas, 'líneas de la cotización');
  assert.deepEqual(r.lineas.map(l => [l.display_name, l.quantity, l.unit_price, l.line_amount]), lineas, 'order_price_lines');
}

async function ajustar(scope, cambios, reason) {
  const cur = (await http.get(S.admin, `/api/v1/configuracion/ajustes/${scope}`)).body;
  const r = await http.post(S.admin, `/api/v1/configuracion/ajustes/${scope}`, {expected_revision: cur.revision, payload: {...cur.payload, ...cambios}, reason});
  return {r, antes: cur.payload};
}

test('la semilla no asigna segmentos a los clientes y CLN-008 tiene lista propia (C1)', async () => {
  const clientes = (await owner.query(`SELECT cp.code,pl.code AS lista FROM customer_profiles cp
    LEFT JOIN price_lists pl ON (pl.laboratory_id,pl.id)=(cp.laboratory_id,cp.price_list_id)
    WHERE cp.laboratory_id=$1 AND cp.code IN ('CLN-007','CLN-008') ORDER BY cp.code`, [lab])).rows;
  assert.deepEqual(clientes, [{code: 'CLN-007', lista: null}, {code: 'CLN-008', lista: 'ESPECIAL-CL08'}]);
  const conSegmento = await uno('SELECT count(*)::int AS n FROM customer_profiles WHERE laboratory_id=$1 AND segment_id IS NOT NULL', [lab]);
  assert.equal(conSegmento.n, 0, 'ningún cliente de la semilla trae segmento');
});

test('sin lista propia el cliente cobra la lista general sin descuento: precio unitario × cantidad, total = suma de líneas', async () => {
  // CLN-007: rebase 1500 × 1 + corona metal-cerámica 1850 × 3 = 7050.00 (antes de C1 su segmento lo rebajaba a 6538.89).
  const r = await cotizarYAprobar('CLN-007', [{variant: 'Rebase de prótesis · EJEMPLO', quantity: '1'}, {variant: 'Corona metal-cerámica · EJEMPLO', quantity: '3'}]);
  assert.equal(r.pricing.price_source, 'predeterminada');
  assert.equal(r.pricing.discount_pct, '0');
  assert.equal(r.orden.discount_pct, '0.0000');
  afirmarImporte(r, '7050.00', [['Rebase de prótesis · EJEMPLO', '1', '1500.00', '1500.00'], ['Corona metal-cerámica · EJEMPLO', '3', '1850.00', '5550.00']]);
  assert.equal(await lineasFueraDeRegla(r.orderId), 0);
  // CLN-001 (antes Premium, 2160.00): ahora también la lista general.
  const prem = await cotizarYAprobar('CLN-001', [{variant: 'Corona de zirconio · EJEMPLO', quantity: '1'}]);
  afirmarImporte(prem, '2400.00', [['Corona de zirconio · EJEMPLO', '1', '2400.00', '2400.00']]);
});

test('cantidad con decimales: la línea es el precio unitario × la cantidad, al centavo, mitad hacia arriba', async () => {
  const r = await cotizarYAprobar('CLN-007', [{variant: 'Rebase de prótesis · EJEMPLO', quantity: '1.5'}, {variant: 'Corona metal-cerámica · EJEMPLO', quantity: '2.5'}]);
  assert.deepEqual([importeLinea('1500.00', '1.5'), importeLinea('1850.00', '2.5')], ['2250.00', '4625.00']);
  afirmarImporte(r, '6875.00', [['Rebase de prótesis · EJEMPLO', '1.5', '1500.00', '2250.00'], ['Corona metal-cerámica · EJEMPLO', '2.5', '1850.00', '4625.00']]);
  assert.equal(await lineasFueraDeRegla(r.orderId), 0);
  // Lista propia (CLN-008, R-98): corona metal-cerámica en ESPECIAL-CL08: 1757.50 × 1.25 = 2196.875 → 2196.88.
  const propia = await cotizarYAprobar('CLN-008', [{variant: 'Corona metal-cerámica · EJEMPLO', quantity: '1.25'}]);
  assert.deepEqual(propia.pricing.lines.map(l => [l.unit_price, l.discounted_unit_price]), [['1757.50', '1757.50']]);
  afirmarImporte(propia, '2196.88', [['Corona metal-cerámica · EJEMPLO', '1.25', '1757.50', importeLinea('1757.50', '1.25')]]);
});

test('lista propia del cliente: el total es el precio de su lista, sin descuento adicional', async () => {
  // Corona de zirconio en ESPECIAL-CL08: 2400 × 0.95 = 2280.00; rebase 1500 × 0.95 = 1425.00 × 2 = 2850.00.
  const r = await cotizarYAprobar('CLN-008', [{variant: 'Corona de zirconio · EJEMPLO', quantity: '1'}, {variant: 'Rebase de prótesis · EJEMPLO', quantity: '2'}]);
  assert.equal(r.pricing.price_source, 'cliente');
  assert.equal(r.pricing.discount_pct, '0');
  assert.equal(r.orden.discount_pct, '0.0000', 'la orden no registra un descuento que no se aplicó');
  afirmarImporte(r, '5130.00', [['Corona de zirconio · EJEMPLO', '1', '2280.00', '2280.00'], ['Rebase de prótesis · EJEMPLO', '2', '1425.00', '2850.00']]);
});

test('redondeo (DP1, H-73): la configuración solo admite «ninguno»; peso y decena se rechazan y el total es la suma exacta de las líneas', async () => {
  for (const redondeo of ['peso', 'decena']) {
    const {r} = await ajustar('comercial.precios', {redondeo}, `Prueba: redondeo ${redondeo}`);
    assert.equal(r.status, 422, `«${redondeo}» ya no es un redondeo válido: ${JSON.stringify(r.body)}`);
  }
  assert.equal((await http.get(S.admin, '/api/v1/configuracion/ajustes/comercial.precios')).body.payload.redondeo, 'ninguno');
  // Con el único redondeo válido, el total es la suma exacta de las líneas (CLN-008, lista propia: 1757.50 × 2 = 3515.00).
  const r = await cotizarYAprobar('CLN-008', [{variant: 'Corona metal-cerámica · EJEMPLO', quantity: '1'}, {variant: 'Corona metal-cerámica · EJEMPLO', quantity: '1'}]);
  afirmarImporte(r, '3515.00', [['Corona metal-cerámica · EJEMPLO', '1', '1757.50', '1757.50'], ['Corona metal-cerámica · EJEMPLO', '1', '1757.50', '1757.50']]);
});

test('Rentabilidad (H-71): el ingreso de las UP de una orden suma su cargo y el ingreso de la orden', async () => {
  const r = await cotizarYAprobar('CLN-007', [{variant: 'Rebase de prótesis · EJEMPLO', quantity: '1'}, {variant: 'Corona metal-cerámica · EJEMPLO', quantity: '3'}], {incorporar: true});
  assert.equal(r.acuse.units.length, 2, JSON.stringify(r.acuse.units));
  assert.equal(r.cargo, '7050.00');
  const ups = (await http.get(S.admin, '/api/v1/finanzas/rentabilidad/unidades')).body.items.filter(u => u.order_id === r.orderId);
  assert.deepEqual(ups.map(u => u.ingreso).sort(), ['1500.00', '5550.00']);
  const suma = await uno('SELECT sum(x::numeric)::numeric(14,2)::text AS s FROM unnest($1::text[]) x', [ups.map(u => u.ingreso)]);
  assert.equal(suma.s, r.cargo, 'la suma del ingreso por UP es el cargo de la orden');
  const orden = (await http.get(S.admin, `/api/v1/finanzas/rentabilidad/ordenes/${r.orderId}`)).body.orden;
  assert.deepEqual([orden.cargo, orden.ingreso], ['7050.00', '7050.00']);
});
