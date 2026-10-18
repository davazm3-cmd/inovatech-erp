import test, {before, after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {owner, config, nuevaApp, cliente, sesion} from './helpers.js';
import {prepararContextoSondas, lineaSonda, trabajoSonda, cuerpoSonda, crearSonda, cotizarSonda} from './captura-paridad-clinica-builder.mjs';

// S33-T3 · CA-006 / R-06: el entorno sembrado trae el catálogo de ejemplo de Captura, marcado «(ejemplo)»,
// con precios que salen solo del JSON de Vértice, y una orden de ejemplo cotiza con él.
const fuente = JSON.parse(readFileSync(new URL('../../../tests/oraculo/vertice/1_laboratorio_y_catalogo.json', import.meta.url), 'utf8'));
const precioFuente = codigo => fuente.catalogo.find(x => x.codigo === codigo).precio;
let app, http, admin, env;
before(async () => { app = await nuevaApp({dispatcher: false}); http = cliente(app); admin = await sesion('admin'); env = await prepararContextoSondas(http, admin); });
after(async () => { await app?.close(); await owner.end(); });

const vigentes = async () => (await owner.query(
  `SELECT i.id, i.category, v.version, v.display_name, v.charge_unit, v.allowed_arches, v.double_arch, v.cut_points, v.separates_extension, v.enabled
   FROM catalog_items i JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version)
   WHERE i.laboratory_id=$1 AND v.display_name LIKE '%(ejemplo)'`, [config.labId])).rows;

test('CA-006: todo lo sembrado lleva «(ejemplo)» y hay 8 guardas con las dos arcadas', async () => {
  const filas = await vigentes();
  assert.ok(filas.length >= 15, `conceptos de ejemplo: ${filas.length}`);
  const guardas = filas.filter(f => f.category === 'guardas');
  assert.equal(guardas.length, 8);
  for (const g of guardas) {
    assert.deepEqual([...g.allowed_arches].sort(), ['inferior', 'superior'], g.display_name);
    assert.equal(g.enabled, true);
  }
});

test('CA-006: los precios sembrados salen solo del JSON de Vértice', async () => {
  const precios = (await owner.query(
    `SELECT v.display_name, p.price_key, p.price::text FROM price_list_items p
     JOIN catalog_items i ON (i.laboratory_id,i.id)=(p.laboratory_id,p.catalog_item_id)
     JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version)
     JOIN price_lists l ON (l.laboratory_id,l.id)=(p.laboratory_id,p.price_list_id) AND l.is_default
     WHERE p.laboratory_id=$1 AND v.display_name LIKE '%(ejemplo)'`, [config.labId])).rows;
  const permitidos = new Set(fuente.catalogo.filter(x => x.precio !== null).map(x => Number(x.precio)));
  assert.ok(precios.length === 26);
  for (const p of precios) assert.ok(permitidos.has(Number(p.price)), `${p.display_name} ${p.price_key} ${p.price}`);
  const corona = precios.find(p => p.display_name === 'Corona (ejemplo)');
  assert.equal(Number(corona.price), precioFuente('corona'));
});

test('CA-006: el removible trae cortes y extensiones, y solo cobra por celdas con precio', async () => {
  const pa = (await vigentes()).find(f => f.display_name === 'Parcial acrílica termocurable (ejemplo)');
  assert.equal(pa.charge_unit, 'celda');
  assert.deepEqual(pa.cut_points, [3, 7]);
  assert.equal(pa.separates_extension, true);
  const celdas = (await owner.query('SELECT extension, from_pieces, to_pieces, active FROM removable_size_cells WHERE laboratory_id=$1 AND item_id=$2 AND version=$3 ORDER BY extension, from_pieces', [config.labId, pa.id, pa.version])).rows;
  assert.equal(celdas.length, 6);
  assert.equal(celdas.filter(c => c.active).length, 4);
  assert.ok(celdas.some(c => c.extension === 'unilateral' && c.from_pieces === 4 && !c.active));
});

test('CA-006: una orden de ejemplo cotiza con el catálogo sembrado', async () => {
  const corona = (await vigentes()).find(f => f.display_name === 'Corona (ejemplo)');
  const item = {id: corona.id, revision: corona.version};
  const made = await crearSonda(env, cuerpoSonda(env, [trabajoSonda(item, lineaSonda(item, {arch: 'superior', teeth: [{tooth: 14, role: 'unidad'}]}))]));
  const quote = await cotizarSonda(env, made.order_id);
  assert.equal(Number(quote.total), precioFuente('corona'));
});
