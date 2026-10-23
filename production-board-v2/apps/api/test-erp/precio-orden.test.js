import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {owner, sesion, nuevaApp, cliente, capturarOrden, config} from './helpers.js';
import {precioPorRegla, aCentavos, aPct, fmt} from '../../../tests/oraculo/calc-spec.mjs';

// Precio de la orden (etapa 3 de la auditoría del 2026-10-06, H-05 / REQ-01 / PRU-03): el importe que se cotiza, se congela
// en la orden y nace como cargo al aprobar. Casos de la semilla (H-62):
//  · CL-07 (CLN-007): segmento Convenio · EJEMPLO, lista general con 7.25 % de descuento, sin lista propia;
//  · CL-08 (CLN-008): mismo segmento, con lista propia ESPECIAL-CL08 (precios de la general con 5 % menos);
//  · CL-01 (CLN-001): segmento Premium, lista Premium sin descuento (2400 × 0.9 = 2160.00).
// Cada importe se comprueba en la cotización, en el acuse de la aprobación, en el cargo y en order_price_lines.
// AUD-26 (David, 2026-10-06; R4 de la revisión de la etapa 3): manda la SPEC (R-96, §7.0). El precio unitario con el descuento
// del segmento se redondea al centavo, mitad hacia arriba, y se multiplica por la cantidad; el total es la suma de las líneas.
// El precio unitario esperado lo da el oráculo (tests/oraculo/calc-spec.mjs, precioPorRegla con paso «centavo»), no un cálculo
// de la prueba. La SPEC pide cantidades enteras y el oráculo no modela decimales; con la cantidad con decimales del ERP (AUD-01)
// la línea se redondea al centavo, mitad hacia arriba (DP1), en centavos enteros (importeLinea).
let app, http, configuracionPrecioPrevia;
const S = {};
const lab = config.labId;
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'recepcion']) S[u] = await sesion(u);
  // La suite completa comparte una base: este contrato exige la regla de precio por segmento de la semilla.
  const ruta = '/api/v1/configuracion/ajustes/comercial.precios';
  const actual = await http.get(S.admin, ruta);
  assert.equal(actual.status, 200, JSON.stringify(actual.body));
  if (actual.body.payload.precio_por_segmento !== true) {
    configuracionPrecioPrevia = actual.body.payload;
    const r = await http.post(S.admin, ruta, {expected_revision: actual.body.revision,
      payload: {...actual.body.payload, precio_por_segmento: true}, reason: 'Precondición de precios SINTÉTICA'});
    assert.equal(r.status, 200, JSON.stringify(r.body));
  }
});
after(async () => {
  try {
    if (configuracionPrecioPrevia) {
      const {r} = await ajustar('comercial.precios', configuracionPrecioPrevia, 'Restaurar precio previo tras prueba SINTÉTICA');
      assert.equal(r.status, 200, JSON.stringify(r.body));
    }
  } finally {await app.close(); await owner.end();}
});

const uno = async (sql, args) => (await owner.query(sql, args)).rows[0];
// Precio unitario de segmento según el oráculo (R-96: lista × (100 − %) / 100, al centavo, mitad hacia arriba).
const oraculo = (lista, pct) => fmt(precioPorRegla(aCentavos(lista), aPct(pct), 'centavo'));
// Importe de la línea: precio unitario × cantidad (hasta 2 decimales, AUD-01), al centavo, mitad hacia arriba, sin flotantes.
const importeLinea = (unitario, cantidad) => fmt((aCentavos(unitario) * aCentavos(cantidad) + 50n) / 100n);
// Cada línea congelada cumple la regla con el descuento que quedó en la orden: round(round(lista × (1 − %), 2) × cantidad, 2).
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

async function segmento(code) {
  return (await http.get(S.admin, '/api/v1/configuracion/segmentos')).body.items.find(s => s.code === code);
}
async function descuentoSegmento(code, pct) {
  const s = await segmento(code);
  const r = await http.post(S.admin, `/api/v1/configuracion/segmentos/${s.id}`, {expected_revision: s.revision, name: s.name, description: s.description,
    discount_pct: pct, price_list_id: s.price_list_id, active: s.active});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return s.discount_pct;
}
async function ajustar(scope, cambios, reason) {
  const cur = (await http.get(S.admin, `/api/v1/configuracion/ajustes/${scope}`)).body;
  const r = await http.post(S.admin, `/api/v1/configuracion/ajustes/${scope}`, {expected_revision: cur.revision, payload: {...cur.payload, ...cambios}, reason});
  return {r, antes: cur.payload};
}

test('la semilla trae un segmento con descuento y un cliente con lista propia en ese segmento (H-62)', async () => {
  const seg = await uno(`SELECT cs.discount_pct::text AS d,pl.code AS lista FROM customer_segments cs JOIN price_lists pl ON (pl.laboratory_id,pl.id)=(cs.laboratory_id,cs.price_list_id)
    WHERE cs.laboratory_id=$1 AND cs.code='convenio'`, [lab]);
  assert.deepEqual(seg, {d: '7.2500', lista: 'GENERAL'});
  const clientes = (await owner.query(`SELECT cp.code,cs.code AS segmento,pl.code AS lista FROM customer_profiles cp JOIN customer_segments cs ON (cs.laboratory_id,cs.id)=(cp.laboratory_id,cp.segment_id)
    LEFT JOIN price_lists pl ON (pl.laboratory_id,pl.id)=(cp.laboratory_id,cp.price_list_id) WHERE cp.laboratory_id=$1 AND cp.code IN ('CLN-007','CLN-008') ORDER BY cp.code`, [lab])).rows;
  assert.deepEqual(clientes, [{code: 'CLN-007', segmento: 'convenio', lista: null}, {code: 'CLN-008', segmento: 'convenio', lista: 'ESPECIAL-CL08'}]);
  // Los segmentos que ya usaban las pruebas siguen sin descuento (CLN-001 sigue dando 2160.00).
  // (Solo los cuatro de la semilla: otras pruebas de la suite crean segmentos propios.)
  const otros = (await owner.query(`SELECT code,discount_pct::text AS d FROM customer_segments WHERE laboratory_id=$1
    AND code IN ('premium','estandar','independiente','riesgo') ORDER BY code`, [lab])).rows;
  assert.ok(otros.length === 4 && otros.every(s => s.d === '0.0000'), JSON.stringify(otros));
});

test('AUD-26 · segmento con descuento y sin lista propia: el precio unitario con descuento al centavo (mitad hacia arriba) × la cantidad, como la SPEC y el oráculo; total = suma de líneas', async () => {
  // Guarda 950 × (1 − 7.25 %) = 881.125 → 881.13 × 1 = 881.13; modelo 350 × (1 − 7.25 %) = 324.625 → 324.63 × 3 = 973.89.
  // Total 1855.02. (Redondeando la línea completa, 350 × 3 × 0.9275 = 973.875 → 973.88 y el total 1855.01, como antes de
  // AUD-26; sin el descuento serían 950 + 1050 = 2000.00.)
  assert.deepEqual([oraculo('950.00', '7.2500'), oraculo('350.00', '7.2500')], ['881.13', '324.63'], 'el oráculo de la SPEC');
  const r = await cotizarYAprobar('CLN-007', [{variant: 'Guarda oclusal · EJEMPLO', quantity: '1'}, {variant: 'Modelo de trabajo · EJEMPLO', quantity: '3'}]);
  assert.equal(r.pricing.price_source, 'segmento');
  assert.equal(r.pricing.discount_pct, '7.2500');
  assert.equal(r.orden.discount_pct, '7.2500', 'el descuento aplicado queda en la orden');
  assert.deepEqual(r.pricing.lines.map(l => l.discounted_unit_price), [oraculo('950.00', '7.2500'), oraculo('350.00', '7.2500')], 'precio unitario del oráculo');
  afirmarImporte(r, '1855.02', [['Guarda oclusal · EJEMPLO', '1', '950.00', importeLinea('881.13', '1')], ['Modelo de trabajo · EJEMPLO', '3', '350.00', importeLinea('324.63', '3')]]);
  assert.deepEqual(r.lineas.map(l => l.line_amount), ['881.13', '973.89']);
  // Negativo: el importe ya no es el de redondear la línea completa (973.88).
  assert.notEqual(r.lineas[1].line_amount, '973.88');
  assert.equal(await lineasFueraDeRegla(r.orderId), 0, 'cada línea congelada cumple la regla con el descuento de la orden');
});

test('AUD-26 · cantidad con decimales: la línea es el precio unitario con descuento × la cantidad, al centavo, mitad hacia arriba; sin descuento el precio unitario es el de la lista', async () => {
  // CLN-007 (7.25 %): guarda 881.13 × 1.5 = 1321.695 → 1321.70; modelo 324.63 × 2.5 = 811.575 → 811.58. Total 2133.28.
  // (Redondeando la línea completa: 950 × 1.5 × 0.9275 = 1321.6875 → 1321.69 y 350 × 2.5 × 0.9275 = 811.5625 → 811.56.)
  const r = await cotizarYAprobar('CLN-007', [{variant: 'Guarda oclusal · EJEMPLO', quantity: '1.5'}, {variant: 'Modelo de trabajo · EJEMPLO', quantity: '2.5'}]);
  assert.deepEqual([importeLinea(oraculo('950.00', '7.2500'), '1.5'), importeLinea(oraculo('350.00', '7.2500'), '2.5')], ['1321.70', '811.58']);
  afirmarImporte(r, '2133.28', [['Guarda oclusal · EJEMPLO', '1.5', '950.00', '1321.70'], ['Modelo de trabajo · EJEMPLO', '2.5', '350.00', '811.58']]);
  assert.deepEqual(r.lineas.map(l => l.line_amount).filter(a => ['1321.69', '811.56'].includes(a)), [], 'negativo: no es el redondeo de la línea completa');
  assert.equal(await lineasFueraDeRegla(r.orderId), 0);
  // Negativo del descuento: con lista propia (CLN-008, R-98) no hay descuento de segmento y el precio unitario no cambia.
  // Guarda en ESPECIAL-CL08: 902.50 × 1.25 = 1128.125 → 1128.13.
  const propia = await cotizarYAprobar('CLN-008', [{variant: 'Guarda oclusal · EJEMPLO', quantity: '1.25'}]);
  assert.deepEqual(propia.pricing.lines.map(l => [l.unit_price, l.discounted_unit_price]), [['902.50', '902.50']]);
  afirmarImporte(propia, '1128.13', [['Guarda oclusal · EJEMPLO', '1.25', '902.50', importeLinea('902.50', '1.25')]]);
});

test('lista propia del cliente y segmento con descuento (7.25 % de la semilla y 10 %): el total es el precio de su lista, sin el % del segmento (R-98)', async () => {
  // Corona de zirconio en ESPECIAL-CL08: 2400 × 0.95 = 2280.00. Acumulando el segmento serían 2114.70 (7.25 %) o 2052.00 (10 %).
  let r = await cotizarYAprobar('CLN-008', [{variant: 'Corona de zirconio · EJEMPLO', quantity: '1'}]);
  assert.equal(r.pricing.price_source, 'cliente');
  assert.equal(r.pricing.discount_pct, '0');
  assert.equal(r.orden.discount_pct, '0.0000', 'la orden no registra un descuento que no se aplicó');
  afirmarImporte(r, '2280.00', [['Corona de zirconio · EJEMPLO', '1', '2280.00', '2280.00']]);
  const previo = await descuentoSegmento('convenio', '10');
  try {
    r = await cotizarYAprobar('CLN-008', [{variant: 'Corona de zirconio · EJEMPLO', quantity: '1'}, {variant: 'Guarda oclusal · EJEMPLO', quantity: '2'}]);
    // Guarda en ESPECIAL-CL08: 950 × 0.95 = 902.50; × 2 = 1805.00. Total 2280.00 + 1805.00 = 4085.00.
    afirmarImporte(r, '4085.00', [['Corona de zirconio · EJEMPLO', '1', '2280.00', '2280.00'], ['Guarda oclusal · EJEMPLO', '2', '902.50', '1805.00']]);
    // Un cliente del mismo segmento sin lista propia sí recibe el 10 %: 2400 × 0.9 = 2160.00.
    const sinLista = await cotizarYAprobar('CLN-007', [{variant: 'Corona de zirconio · EJEMPLO', quantity: '1'}]);
    afirmarImporte(sinLista, '2160.00', [['Corona de zirconio · EJEMPLO', '1', '2400.00', '2160.00']]);
  } finally {
    await descuentoSegmento('convenio', previo);
  }
});

test('precio_por_segmento = false: ni la lista ni el descuento del segmento; lista predeterminada sin descuento; la lista propia sigue mandando', async () => {
  const {r: cambio, antes} = await ajustar('comercial.precios', {precio_por_segmento: false}, 'Prueba: precio sin segmento');
  assert.equal(cambio.status, 200, JSON.stringify(cambio.body));
  try {
    // CLN-007: lista general sin el 7.25 %: 950 + 3 × 350 = 2000.00.
    const conv = await cotizarYAprobar('CLN-007', [{variant: 'Guarda oclusal · EJEMPLO', quantity: '1'}, {variant: 'Modelo de trabajo · EJEMPLO', quantity: '3'}]);
    assert.equal(conv.pricing.price_source, 'predeterminada');
    assert.equal(conv.pricing.discount_pct, '0');
    assert.equal(conv.orden.discount_pct, '0.0000');
    afirmarImporte(conv, '2000.00', [['Guarda oclusal · EJEMPLO', '1', '950.00', '950.00'], ['Modelo de trabajo · EJEMPLO', '3', '350.00', '1050.00']]);
    // CLN-001: la lista general (2400.00), no la Premium de su segmento (2160.00).
    const prem = await cotizarYAprobar('CLN-001', [{variant: 'Corona de zirconio · EJEMPLO', quantity: '1'}]);
    afirmarImporte(prem, '2400.00', [['Corona de zirconio · EJEMPLO', '1', '2400.00', '2400.00']]);
    // CLN-008: su lista propia no depende del segmento.
    const propia = await cotizarYAprobar('CLN-008', [{variant: 'Corona de zirconio · EJEMPLO', quantity: '1'}]);
    assert.equal(propia.pricing.price_source, 'cliente');
    afirmarImporte(propia, '2280.00', [['Corona de zirconio · EJEMPLO', '1', '2280.00', '2280.00']]);
  } finally {
    const {r} = await ajustar('comercial.precios', antes, 'Prueba: restaurar reglas de precio');
    assert.equal(r.status, 200, JSON.stringify(r.body));
  }
});

test('redondeo (DP1, H-73): la configuración solo admite «ninguno»; peso y decena se rechazan y el total es la suma exacta de las líneas', async () => {
  for (const redondeo of ['peso', 'decena']) {
    const {r} = await ajustar('comercial.precios', {redondeo}, `Prueba: redondeo ${redondeo}`);
    assert.equal(r.status, 422, `«${redondeo}» ya no es un redondeo válido: ${JSON.stringify(r.body)}`);
  }
  assert.equal((await http.get(S.admin, '/api/v1/configuracion/ajustes/comercial.precios')).body.payload.redondeo, 'ninguno');
  // Con el único redondeo válido, dos líneas de 350 × (1 − 7.25 %) = 324.625: cada una 324.63 y el total 649.26
  // (redondeando solo el total serían 649.25; truncando cada línea, 649.24).
  const r = await cotizarYAprobar('CLN-007', [{variant: 'Modelo de trabajo · EJEMPLO', quantity: '1'}, {variant: 'Modelo de trabajo · EJEMPLO', quantity: '1'}]);
  afirmarImporte(r, '649.26', [['Modelo de trabajo · EJEMPLO', '1', '350.00', '324.63'], ['Modelo de trabajo · EJEMPLO', '1', '350.00', '324.63']]);
});

test('Rentabilidad (H-71): el ingreso de las UP de una orden con descuento y medios centavos suma su cargo y el ingreso de la orden', async () => {
  const r = await cotizarYAprobar('CLN-007', [{variant: 'Guarda oclusal · EJEMPLO', quantity: '1'}, {variant: 'Modelo de trabajo · EJEMPLO', quantity: '3'}], {incorporar: true});
  assert.equal(r.acuse.units.length, 2, JSON.stringify(r.acuse.units));
  assert.equal(r.cargo, '1855.02');
  const ups = (await http.get(S.admin, '/api/v1/finanzas/rentabilidad/unidades')).body.items.filter(u => u.order_id === r.orderId);
  assert.deepEqual(ups.map(u => u.ingreso).sort(), ['881.13', '973.89']);
  const suma = await uno('SELECT sum(x::numeric)::numeric(14,2)::text AS s FROM unnest($1::text[]) x', [ups.map(u => u.ingreso)]);
  assert.equal(suma.s, r.cargo, 'la suma del ingreso por UP es el cargo de la orden');
  const orden = (await http.get(S.admin, `/api/v1/finanzas/rentabilidad/ordenes/${r.orderId}`)).body.orden;
  assert.deepEqual([orden.cargo, orden.ingreso], ['1855.02', '1855.02']);
});
