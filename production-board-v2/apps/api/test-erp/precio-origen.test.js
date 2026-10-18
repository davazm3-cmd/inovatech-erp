import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {owner, sesion, nuevaApp, cliente, capturarOrden, config} from './helpers.js';

// Origen del precio en la cotización (R3 de la revisión de la etapa 3; R-99 pide el origen visible). Un segmento puede tener
// descuento y no tener lista propia (Configuración lo permite: price_list_id nulo). Entonces su descuento se aplica sobre la
// lista por defecto (R-96: el segmento es un % sobre la lista) y el origen es «segmento», no «predeterminada». Los importes
// no cambian. Caso de la semilla: CLN-007, segmento Convenio · EJEMPLO (7.25 %, lista GENERAL, que es la lista por defecto).
let app, http, configuracionPrecioPrevia;
const S = {};
const lab = config.labId;
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'recepcion']) S[u] = await sesion(u);
  // El origen «segmento» requiere la política de la semilla, aunque otra prueba haya cambiado el ámbito compartido.
  const ruta = '/api/v1/configuracion/ajustes/comercial.precios';
  const actual = await http.get(S.admin, ruta);
  assert.equal(actual.status, 200, JSON.stringify(actual.body));
  if (actual.body.payload.precio_por_segmento !== true) {
    configuracionPrecioPrevia = actual.body.payload;
    const r = await http.post(S.admin, ruta, {expected_revision: actual.body.revision,
      payload: {...actual.body.payload, precio_por_segmento: true}, reason: 'Precondición de origen de precio SINTÉTICA'});
    assert.equal(r.status, 200, JSON.stringify(r.body));
  }
});
after(async () => {
  try {
    if (configuracionPrecioPrevia) {
      const ruta = '/api/v1/configuracion/ajustes/comercial.precios';
      const actual = await http.get(S.admin, ruta);
      assert.equal(actual.status, 200, JSON.stringify(actual.body));
      const r = await http.post(S.admin, ruta, {expected_revision: actual.body.revision,
        payload: configuracionPrecioPrevia, reason: 'Restaurar origen de precio previo tras prueba SINTÉTICA'});
      assert.equal(r.status, 200, JSON.stringify(r.body));
    }
  } finally {await app.close(); await owner.end();}
});

const uno = async (sql, args) => (await owner.query(sql, args)).rows[0];
const segmento = async code => (await http.get(S.admin, '/api/v1/configuracion/segmentos')).body.items.find(s => s.code === code);
// Cambia el segmento con el comando real (con su revisión) y devuelve cómo estaba.
async function cambiarSegmento(code, cambios) {
  const s = await segmento(code);
  const r = await http.post(S.admin, `/api/v1/configuracion/segmentos/${s.id}`, {expected_revision: s.revision, name: s.name, description: s.description,
    discount_pct: s.discount_pct, price_list_id: s.price_list_id, active: s.active, ...cambios});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return {discount_pct: s.discount_pct, price_list_id: s.price_list_id};
}
async function cotizar(customerCode, variant) {
  const {orderId} = await capturarOrden(http, S.recepcion, {customerCode, variant});
  const r = await http.get(S.admin, `/api/v1/tablero/ordenes/${orderId}/cotizacion`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.pricing;
}

test('segmento con descuento y sin lista propia: el precio sale de la lista por defecto con el % del segmento y el origen es «segmento»', async () => {
  const general = await uno("SELECT id FROM price_lists WHERE laboratory_id=$1 AND code='GENERAL' AND is_default AND active", [lab]);
  assert.ok(general, 'la lista GENERAL de la semilla es la lista por defecto');
  // Con la lista del segmento (la semilla): mismo importe, origen «segmento».
  const conLista = await cotizar('CLN-007', 'Corona de zirconio · EJEMPLO');
  assert.deepEqual([conLista.price_source, conLista.discount_pct, conLista.total, conLista.price_list_id], ['segmento', '7.2500', '2226.00', general.id]);

  const previo = await cambiarSegmento('convenio', {price_list_id: null});
  try {
    // 2400 × (1 − 7.25 %) = 2226.00: el mismo importe, ahora sobre la lista por defecto.
    const sinLista = await cotizar('CLN-007', 'Corona de zirconio · EJEMPLO');
    assert.equal(sinLista.price_list_id, general.id, 'la lista es la predeterminada');
    assert.equal(sinLista.discount_pct, '7.2500', 'el descuento es el del segmento');
    assert.equal(sinLista.total, '2226.00', 'el importe no cambia');
    // Precio de la lista, precio unitario con el descuento del segmento (AUD-26: al centavo) e importe de la línea.
    assert.deepEqual(sinLista.lines.map(l => [l.unit_price, l.discounted_unit_price, l.line_amount]), [['2400.00', '2226.00', '2226.00']]);
    assert.equal(sinLista.price_source, 'segmento', 'el descuento sale del segmento: el origen no es «predeterminada»');
    assert.equal(sinLista.segment_name, conLista.segment_name);

    // El mismo segmento sin lista y sin descuento no aporta nada al precio: lista por defecto, origen «predeterminada».
    await cambiarSegmento('convenio', {discount_pct: '0'});
    const nada = await cotizar('CLN-007', 'Corona de zirconio · EJEMPLO');
    assert.deepEqual([nada.price_source, nada.total, nada.price_list_id], ['predeterminada', '2400.00', general.id]);
    assert.equal(Number(nada.discount_pct), 0);
  } finally {
    await cambiarSegmento('convenio', previo);
  }
  const restaurado = await segmento('convenio');
  assert.deepEqual([restaurado.discount_pct, restaurado.price_list_id], [previo.discount_pct, previo.price_list_id], 'el segmento queda como en la semilla');
});

test('la lista propia del cliente sigue siendo «cliente» aunque su segmento no tenga lista y sí descuento (R-98)', async () => {
  const previo = await cambiarSegmento('convenio', {price_list_id: null});
  try {
    // CLN-008: lista propia ESPECIAL-CL08 (2400 × 0.95 = 2280.00), sin el % del segmento.
    const propia = await cotizar('CLN-008', 'Corona de zirconio · EJEMPLO');
    assert.deepEqual([propia.price_source, propia.discount_pct, propia.total], ['cliente', '0', '2280.00']);
  } finally {
    await cambiarSegmento('convenio', previo);
  }
});
