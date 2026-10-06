import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, capturarOrden, config, ALMACEN_PRINCIPAL} from './helpers.js';

// Bloque 2 de la fase 17 (decisiones de David del 2026-10-04; migración 047), sobre PostgreSQL real con los comandos reales:
//  · D9: recetas editables y versionadas por Producción (produccion.recetas); Almacén las consulta; cada orden conserva la receta
//    con la que se envió.
//  · D7: una línea con rendimiento pide cantidad del trabajo ÷ rendimiento (la fracción de disco que realmente se usa).
//  · D8: la unidad abierta registra un remanente reutilizable estimado; no es existencia y al cerrar solo lo no usado es merma.
let app, http;
const S = {};
const lab = config.labId;
const PRINCIPAL = ALMACEN_PRINCIPAL;
const sufijo = randomUUID().slice(0, 6).toUpperCase();

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'almacen', 'coordinador', 'tecnico', 'recepcion']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await owner.end();});

const skuDe = async code => (await owner.query('SELECT id FROM skus WHERE laboratory_id=$1 AND code=$2', [lab, code])).rows[0].id;
const variante = async nombre => (await owner.query(`SELECT ci.id FROM catalog_items ci JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(ci.laboratory_id,ci.id,ci.current_version)
  WHERE ci.laboratory_id=$1 AND v.display_name=$2`, [lab, nombre])).rows[0].id;
// Demanda congelada en el evento orden_enviada de la orden (por artículo).
async function demanda(orderId) {
  const ev = (await owner.query(`SELECT content FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND type='orden_enviada' ORDER BY revision DESC LIMIT 1`,
    [lab, orderId])).rows[0].content;
  return Object.fromEntries(ev.demand.flatMap(w => w.lines.map(l => [l.sku_code, l.quantity])));
}
const ZIRCONIO = 'Corona de zirconio · EJEMPLO';

test('D9: Producción publica una versión nueva de la receta; Almacén la consulta; la versión esperada evita pisar otra; la vacía no aplica a una variante crítica', async () => {
  const id = await variante(ZIRCONIO);
  const lista = (await http.get(S.almacen, '/api/v1/produccion/recetas')).body;
  const fila = lista.items.find(x => x.id === id);
  assert.deepEqual([lista.can_edit, fila.critical, fila.source, fila.recipe_version], [false, true, 'sintetica', '1']);
  assert.equal((await http.get(S.recepcion, '/api/v1/produccion/recetas')).status, 403);
  const det = (await http.get(S.coordinador, `/api/v1/produccion/recetas/${id}`)).body;
  assert.equal(det.can_edit, true);
  assert.ok(det.nodes.some(n => n.code === 'fresado'), JSON.stringify(det.nodes));
  const cuerpo = {expected_version: '1', reason: 'Rendimiento del disco por corona (prueba)', notes: null,
    lines: [{sku_id: await skuDe('SKU-ZIR-DISCO'), yield_pieces: '16', route_node: 'fresado', note: 'Dato de prueba'},
      {sku_id: await skuDe('SKU-COLORANTE'), quantity: '0.2', route_node: 'caracterizacion'}]};
  assert.equal((await http.post(S.almacen, `/api/v1/produccion/recetas/${id}`, cuerpo)).status, 403, 'Almacén consulta, no edita');
  assert.equal((await http.post(S.coordinador, `/api/v1/produccion/recetas/${id}`, {...cuerpo, lines: [{...cuerpo.lines[0], quantity: '1'}]})).status, 400,
    'cantidad o rendimiento, no ambos');
  assert.deepEqual([(await http.post(S.coordinador, `/api/v1/produccion/recetas/${id}`, {...cuerpo, lines: []})).body.code], ['RECETA_VACIA']);
  const r = await http.post(S.coordinador, `/api/v1/produccion/recetas/${id}`, cuerpo);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.recipe_version, '2');
  const r2 = await http.post(S.coordinador, `/api/v1/produccion/recetas/${id}`, cuerpo);
  assert.deepEqual([r2.status, r2.body.code], [409, 'RECETA_CAMBIO'], 'la versión esperada ya no es la vigente');
  const d = (await http.get(S.almacen, `/api/v1/produccion/recetas/${id}`)).body;
  assert.deepEqual(d.lines.map(l => [l.sku_code, l.quantity, l.yield_pieces, l.route_node]),
    [['SKU-ZIR-DISCO', '0.0625', '16.0000', 'fresado'], ['SKU-COLORANTE', '0.2000', null, 'caracterizacion']]);
  assert.deepEqual(d.versions.map(v => [v.version, v.source]), [['2', 'laboratorio'], ['1', 'sintetica']]);
  // Las versiones son inmutables y el runtime no escribe las tablas de recetas directamente.
  await assert.rejects(owner.query('UPDATE recipe_lines SET quantity=1 WHERE laboratory_id=$1 AND catalog_item_id=$2', [lab, id]));
  // Vuelve a dejar la receta sintética (versión 3, igual a la 1) para no alterar otras pruebas.
  const original = (await owner.query(`SELECT l.sku_id,l.quantity::text AS quantity,l.route_node FROM recipe_lines l WHERE l.laboratory_id=$1 AND l.catalog_item_id=$2
    AND l.recipe_version=1 ORDER BY l.line`, [lab, id])).rows;
  const r3 = await http.post(S.coordinador, `/api/v1/produccion/recetas/${id}`, {expected_version: '2', reason: 'Restaurar la receta de la semilla (prueba)', notes: null,
    lines: original.map(l => ({sku_id: l.sku_id, quantity: l.quantity, route_node: l.route_node}))});
  assert.equal(r3.status, 201, JSON.stringify(r3.body));
});

test('D7 y D9: la orden congela la receta con la que se envía; con rendimiento, la demanda es la fracción (12 coronas a 16 por disco = 0.75 disco)', async () => {
  const id = await variante(ZIRCONIO);
  const antes = await capturarOrden(http, S.recepcion, {variant: ZIRCONIO, quantity: '12', patient: `Paciente D7 antes ${sufijo} · SINTÉTICO`});
  assert.equal((await demanda(antes.orderId))['SKU-ZIR-DISCO'], '12.0000', 'receta de la semilla: un disco entero por corona');
  const vigente = (await http.get(S.coordinador, `/api/v1/produccion/recetas/${id}`)).body;
  const lines = vigente.lines.map(l => (l.sku_code === 'SKU-ZIR-DISCO' ? {sku_id: l.sku_id, yield_pieces: '16', route_node: l.route_node}
    : {sku_id: l.sku_id, quantity: l.quantity, route_node: l.route_node}));
  const r = await http.post(S.coordinador, `/api/v1/produccion/recetas/${id}`, {expected_version: vigente.recipe_version, reason: 'Rendimiento por corona (prueba D7)', notes: null, lines});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const despues = await capturarOrden(http, S.recepcion, {variant: ZIRCONIO, quantity: '12', patient: `Paciente D7 después ${sufijo} · SINTÉTICO`});
  assert.equal((await demanda(despues.orderId))['SKU-ZIR-DISCO'], '0.7500', 'la fracción de disco que se usa');
  assert.equal((await demanda(antes.orderId))['SKU-ZIR-DISCO'], '12.0000', 'la orden anterior conserva su receta');
  const una = await capturarOrden(http, S.recepcion, {variant: ZIRCONIO, quantity: '1', patient: `Paciente D7 una ${sufijo} · SINTÉTICO`});
  assert.equal((await demanda(una.orderId))['SKU-ZIR-DISCO'], '0.0625');
  // Restaura la receta sintética.
  const v2 = (await http.get(S.coordinador, `/api/v1/produccion/recetas/${id}`)).body;
  const original = (await owner.query(`SELECT l.sku_id,l.quantity::text AS quantity,l.route_node FROM recipe_lines l WHERE l.laboratory_id=$1 AND l.catalog_item_id=$2
    AND l.recipe_version=1 ORDER BY l.line`, [lab, id])).rows;
  assert.equal((await http.post(S.coordinador, `/api/v1/produccion/recetas/${id}`, {expected_version: v2.recipe_version, reason: 'Restaurar la receta de la semilla (prueba)',
    notes: null, lines: original.map(l => ({sku_id: l.sku_id, quantity: l.quantity, route_node: l.route_node}))})).status, 201);
});

test('D8: el remanente reutilizable se registra como estimación en la unidad abierta, sin ser existencia; al cerrar, lo no usado es merma', async () => {
  const lote = (await owner.query(`SELECT b.lot_id FROM stock_balances b JOIN stock_lots l ON l.id=b.lot_id JOIN skus s ON s.id=b.sku_id
    WHERE b.laboratory_id=$1 AND s.code='SKU-ZIR-DISCO' AND b.warehouse_id=$2 AND b.on_hand>=1 AND l.expires_at>current_date
      AND NOT EXISTS(SELECT 1 FROM inventory_lot_holds h WHERE h.lot_id=b.lot_id AND h.released_at IS NULL) ORDER BY l.expires_at LIMIT 1`, [lab, PRINCIPAL])).rows[0].lot_id;
  const prod = (await owner.query("SELECT id FROM warehouses WHERE laboratory_id=$1 AND code='PRODUCCION'", [lab])).rows[0].id;
  let r = await http.post(S.almacen, '/api/v1/inventario/unidades-abiertas', {lot_id: lote, from_warehouse_id: PRINCIPAL, to_warehouse_id: prod, machine: null, note: 'Prueba D8'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const ua = r.body.open_unit_id;
  const unidad = async () => (await http.get(S.almacen, '/api/v1/inventario/unidades-abiertas?estado=todas')).body.items.find(x => x.id === ua);
  const existenciaAntes = (await owner.query('SELECT coalesce(sum(on_hand),0)::text AS q FROM stock_balances WHERE laboratory_id=$1 AND lot_id=$2', [lab, lote])).rows[0].q;
  let u = await unidad();
  r = await http.post(S.tecnico, `/api/v1/inventario/unidades-abiertas/${ua}/remanente`, {expected_revision: u.revision, pieces: '3', basis: 'estimacion', note: 'Quedan tres coronas posibles (prueba)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  u = await unidad();
  assert.deepEqual([u.status, u.reusable_pieces, u.reusable_basis, u.remaining], ['abierta', '3.0000', 'estimacion', '1.0000']);
  assert.equal((await owner.query('SELECT coalesce(sum(on_hand),0)::text AS q FROM stock_balances WHERE laboratory_id=$1 AND lot_id=$2', [lab, lote])).rows[0].q,
    existenciaAntes, 'el remanente no es existencia nueva');
  r = await http.post(S.tecnico, `/api/v1/inventario/unidades-abiertas/${ua}/remanente`, {expected_revision: '1', pieces: '2', basis: 'medicion', note: null});
  assert.deepEqual([r.status, r.body.code], [409, 'REVISION_CAMBIO']);
  r = await http.post(S.tecnico, `/api/v1/inventario/unidades-abiertas/${ua}/remanente`, {expected_revision: u.revision, pieces: '2', basis: 'medicion', note: null});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  u = await unidad();
  r = await http.post(S.almacen, `/api/v1/inventario/unidades-abiertas/${ua}/cierre`, {expected_revision: u.revision, reason_code: 'remanente', note: null});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.waste, '1.0000', 'sin atribuciones, todo lo no usado pasa a merma al cerrar');
  u = await unidad();
  assert.deepEqual([u.status, u.reusable_pieces, u.reusable_basis], ['cerrada', '2.0000', 'medicion'], 'el remanente registrado queda como historia');
  r = await http.post(S.tecnico, `/api/v1/inventario/unidades-abiertas/${ua}/remanente`, {expected_revision: u.revision, pieces: '1', basis: 'estimacion', note: null});
  assert.deepEqual([r.status, r.body.code], [409, 'UNIDAD_CERRADA']);
});
