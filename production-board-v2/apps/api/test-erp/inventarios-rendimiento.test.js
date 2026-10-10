import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, config} from './helpers.js';

// AUD-16 (David, 2026-10-06; H-91) sobre PostgreSQL real con los comandos reales: en el rendimiento de un disco manda la receta
// (D7); el del artículo es un valor sugerido al crear recetas y el sistema avisa, sin bloquear, si difieren. La ficha del artículo
// lista las recetas vigentes cuya línea de ese artículo declara otro rendimiento. La prueba usa un artículo propio y deja la
// receta de la semilla como estaba.
let app, http;
const S = {};
const lab = config.labId;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const uno = async (sql, params = []) => (await owner.query(sql, params)).rows[0];
// Producto que ninguna otra prueba usa: publicar y restaurar su receta no mueve las versiones que otras pruebas esperan.
const PRODUCTO = 'Barra de fijación · EJEMPLO';
let producto, sku, previas;

before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'coordinador']) S[u] = await sesion(u);
  producto = (await uno(`SELECT ci.id FROM catalog_items ci JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(ci.laboratory_id,ci.id,ci.current_version)
    WHERE ci.laboratory_id=$1 AND v.display_name=$2`, [lab, PRODUCTO])).id;
  sku = ok(await http.post(S.admin, '/api/v1/inventario/articulos', {code: `DISCO-R-${sufijo}`, name: `Disco de prueba de rendimiento ${sufijo} · SINTÉTICO`, unit: 'disco',
    yield_per_unit: '10', yield_label: 'coronas'}), 201).sku_id;
  const det = ok(await http.get(S.coordinador, `/api/v1/produccion/recetas/${producto}`));
  previas = det.lines.map(l => ({sku_id: l.sku_id, ...(l.yield_pieces ? {yield_pieces: l.yield_pieces} : {quantity: l.quantity}), route_node: l.route_node}));
});
after(async () => {
  const det = ok(await http.get(S.coordinador, `/api/v1/produccion/recetas/${producto}`));
  await http.post(S.coordinador, `/api/v1/produccion/recetas/${producto}`, {expected_version: det.recipe_version, reason: `Restaurar la receta (prueba AUD-16 ${sufijo})`,
    notes: null, lines: previas});
  await app.close(); await owner.end();
});
const ficha = async () => ok(await http.get(S.admin, `/api/v1/inventario/articulos/${sku}`)).sku;
async function publicar(rendimiento) {
  const det = ok(await http.get(S.coordinador, `/api/v1/produccion/recetas/${producto}`));
  return ok(await http.post(S.coordinador, `/api/v1/produccion/recetas/${producto}`, {expected_version: det.recipe_version, reason: `Rendimiento de prueba ${sufijo}`, notes: null,
    lines: [...previas, {sku_id: sku, yield_pieces: rendimiento, route_node: null}]}), 201);
}
async function rendimientoFicha(valor) {
  const s = await ficha();
  return ok(await http.post(S.admin, `/api/v1/inventario/articulos/${sku}`, {expected_revision: s.profile_revision, name: s.name, yield_per_unit: valor,
    yield_label: valor === null ? null : 'coronas'}));
}

test('AUD-16: si una receta vigente declara un rendimiento distinto del de la ficha, la ficha avisa con el producto y el rendimiento de la receta, sin bloquear', async () => {
  assert.deepEqual((await ficha()).yield_mismatches, [], 'sin receta que lo use, sin aviso');
  await publicar('12');
  const s = await ficha();
  assert.deepEqual(s.yield_mismatches.map(m => [m.product, m.yield_pieces]), [[PRODUCTO, '12.0000']]);
  // La receta manda: su línea conserva 12 aunque la ficha diga 10.
  assert.equal((await uno(`SELECT l.yield_pieces::text AS y FROM recipes rc JOIN recipe_lines l ON (l.laboratory_id,l.catalog_item_id,l.catalog_item_version,l.recipe_version)
    =(rc.laboratory_id,rc.catalog_item_id,rc.catalog_item_version,rc.current_recipe_version) WHERE rc.laboratory_id=$1 AND rc.catalog_item_id=$2 AND l.sku_id=$3`,
  [lab, producto, sku])).y, '12.0000');
});

test('AUD-16: con el mismo rendimiento en la ficha y la receta, o sin rendimiento en la ficha, no hay aviso', async () => {
  await rendimientoFicha('12');
  assert.deepEqual((await ficha()).yield_mismatches, []);
  await rendimientoFicha(null);
  assert.deepEqual((await ficha()).yield_mismatches, [], 'sin rendimiento en la ficha no hay con qué comparar');
});
