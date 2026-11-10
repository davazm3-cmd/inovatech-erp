import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {owner, sesion, nuevaApp, cliente, capturarOrden, config} from './helpers.js';

// Origen del precio en la cotización (R3 de la revisión de la etapa 3; R-99 pide el origen visible). C1 (David, 2026-11-09):
// hay una sola lista de precios; el segmento ya no cotiza. El origen es «cliente» si el cliente tiene lista propia y
// «predeterminada» si no. Casos de la semilla: CLN-007 (sin lista propia) y CLN-008 (lista ESPECIAL-CL08).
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
async function cotizar(customerCode, variant) {
  const {orderId} = await capturarOrden(http, S.recepcion, {customerCode, variant});
  const r = await http.get(S.admin, `/api/v1/tablero/ordenes/${orderId}/cotizacion`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.pricing;
}

test('sin lista propia el precio sale de la lista predeterminada, sin descuento, y el origen es «predeterminada»', async () => {
  const general = await uno("SELECT id FROM price_lists WHERE laboratory_id=$1 AND code='GENERAL' AND is_default AND active", [lab]);
  assert.ok(general, 'la lista GENERAL de la semilla es la lista por defecto');
  const p = await cotizar('CLN-007', 'Corona de zirconio · EJEMPLO');
  assert.deepEqual([p.price_source, p.discount_pct, p.total, p.price_list_id], ['predeterminada', '0', '2400.00', general.id]);
  assert.deepEqual(p.lines.map(l => [l.unit_price, l.discounted_unit_price, l.line_amount]), [['2400.00', '2400.00', '2400.00']]);
  assert.equal(p.segment_name, undefined, 'la cotización ya no nombra un segmento');
});

test('la lista propia del cliente es el origen «cliente», sin descuento adicional (R-98)', async () => {
  // CLN-008: lista propia ESPECIAL-CL08 (2400 × 0.95 = 2280.00).
  const propia = await cotizar('CLN-008', 'Corona de zirconio · EJEMPLO');
  assert.deepEqual([propia.price_source, propia.discount_pct, propia.total], ['cliente', '0', '2280.00']);
});
