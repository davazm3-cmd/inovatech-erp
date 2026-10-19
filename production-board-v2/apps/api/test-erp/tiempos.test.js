import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, config} from './helpers.js';
import {minutosDe, minutosEfectivos, textoTiempo} from '../../../shared/flujo/tiempos.js';

// Tiempos de producción por paso y por producto (187; Configuración → Tiempos de producción). Cada prueba crea su propia
// ruta con un sufijo único: no toca los tiempos de las rutas sembradas que usan otras pruebas.
let app, http;
const S = {};
const lab = config.labId;
const sfx = () => randomUUID().slice(0, 6);
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['coordinador', 'tecnico', 'recepcion']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await owner.end();});

async function estacion(code) {return (await owner.query('SELECT id FROM stations WHERE laboratory_id=$1 AND code=$2', [lab, code])).rows[0].id;}
async function nuevaRuta() {
  const line = (await owner.query("SELECT id FROM production_lines WHERE laboratory_id=$1 AND code='fija'", [lab])).rows[0].id;
  const [dis, cal, ent] = [await estacion('diseno'), await estacion('calidad'), await estacion('entrega')];
  const r = await http.post(S.coordinador, '/api/v1/produccion/rutas', {name: `Ruta de tiempos ${sfx()}`, line_id: line, variant: 'Variante de prueba · SINTÉTICA',
    nodes: [{label: 'Diseño CAD', station_id: dis, node_type: 'obligatorio', estimated_minutes: 30},
      {label: 'Inspección final', station_id: cal, node_type: 'obligatorio', estimated_minutes: 15},
      {label: 'Entrega', station_id: ent, node_type: 'obligatorio', estimated_minutes: null}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return {id: r.body.route_id, line};
}
const deRuta = async id => (await http.get(S.coordinador, '/api/v1/produccion/tiempos')).body.routes.find(r => r.id === id);
const guardar = (id, body, s = S.coordinador) => http.post(s, `/api/v1/produccion/tiempos/rutas/${id}`, body);

test('cálculo: el máximo del rango y el día como jornada', () => {
  assert.equal(minutosDe('15', 'min', 12), 15);
  assert.equal(minutosDe(2, 'h', null), 120);
  assert.equal(minutosDe(1, 'dia', 12), 720);
  assert.equal(minutosDe(1, 'dia', null), null, 'sin jornada configurada no se supone una');
  assert.equal(minutosEfectivos({min_value: '10', min_unit: 'min', max_value: '15', max_unit: 'min'}, 12), 15);
  assert.equal(minutosEfectivos({min_value: '1', min_unit: 'h', max_value: '1', max_unit: 'dia'}, 12), 720);
  assert.equal(minutosEfectivos({min_value: '45', min_unit: 'min', max_value: null, max_unit: null}, 12), 45, 'solo mínimo');
  assert.equal(minutosEfectivos({min_value: null, max_value: null, depends: true}, 12), null);
  assert.equal(minutosEfectivos(null, 12), null);
  assert.equal(textoTiempo({min_value: '10', min_unit: 'min', max_value: '15', max_unit: 'min'}), '10–15 min');
  assert.equal(textoTiempo({min_value: '1', min_unit: 'h', max_value: '1', max_unit: 'dia', depends: true}), '1 h a 1 día, depende');
  assert.equal(textoTiempo({min_value: null, max_value: '2', max_unit: 'dia'}), '2 días');
  assert.equal(textoTiempo({depends: true}), 'depende');
  assert.equal(textoTiempo(null), 'sin dato');
});

test('lectura: permisos y minutos de la ruta mientras no tenga juego guardado', async () => {
  assert.equal((await app.inject({url: '/api/v1/produccion/tiempos'})).statusCode, 401);
  assert.equal((await http.get(S.recepcion, '/api/v1/produccion/tiempos')).status, 403);
  const r = await http.get(S.tecnico, '/api/v1/produccion/tiempos');
  assert.equal(r.status, 200);
  assert.equal(r.body.puede_editar, false);
  assert.ok(r.body.lines.length > 0);
  const {id} = await nuevaRuta();
  const ruta = await deRuta(id);
  assert.equal(ruta.times.saved, false);
  assert.equal(ruta.times.revision, '0');
  assert.deepEqual(ruta.nodes.map(n => n.node_code), ['diseno-cad', 'inspeccion-final', 'entrega']);
  assert.equal(ruta.times.steps['diseno-cad'].max_value, '30');
  assert.equal(ruta.times.steps['diseno-cad'].max_unit, 'min');
  assert.equal(ruta.times.steps.entrega, undefined, 'sin minutos: sin dato');
});

test('guardar los tiempos de una ruta: rango, unidades, «depende», revisión y bitácora', async () => {
  const {id} = await nuevaRuta();
  const pasos = [
    {node_code: 'diseno-cad', min_value: 1, min_unit: 'h', max_value: '2', max_unit: 'h'},
    {node_code: 'inspeccion-final', min_value: '1', min_unit: 'h', max_value: '1', max_unit: 'dia', depends: true, note: ' Depende de la actividad '},
    {node_code: 'entrega', depends: false},
  ];
  assert.equal((await guardar(id, {expected_revision: '0', steps: pasos}, S.tecnico)).status, 403);
  let r = await guardar(id, {expected_revision: '0', steps: pasos});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.revision, '1');
  assert.equal(r.body.steps, '2', 'un paso sin números ni «depende» queda sin dato');
  let ruta = await deRuta(id);
  assert.equal(ruta.times.saved, true);
  assert.deepEqual(ruta.times.steps['diseno-cad'], {node_code: 'diseno-cad', min_value: '1.00', min_unit: 'h', max_value: '2.00', max_unit: 'h', depends: false, note: null});
  assert.equal(ruta.times.steps['inspeccion-final'].note, 'Depende de la actividad');
  assert.equal(ruta.times.steps.entrega, undefined);
  const bitacora = (await owner.query("SELECT data FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2 AND action='tiempos_guardados'", [lab, id])).rows;
  assert.equal(bitacora.length, 1);
  assert.equal(bitacora[0].data.despues.length, 2);

  r = await guardar(id, {expected_revision: '0', steps: []});
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'REVISION_CAMBIO');
  // Guardar sin pasos deja la ruta sin dato en todos: ya no vuelven los minutos anteriores de sus nodos.
  r = await guardar(id, {expected_revision: '1', steps: []});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  ruta = await deRuta(id);
  assert.equal(ruta.times.revision, '2');
  assert.deepEqual(ruta.times.steps, {});
});

test('validaciones de los tiempos', async () => {
  const {id} = await nuevaRuta();
  const casos = [
    [[{node_code: 'otro-paso', max_value: 5, max_unit: 'min'}], 'PASO_INEXISTENTE'],
    [[{node_code: 'diseno-cad', max_value: 5, max_unit: 'min'}, {node_code: 'diseno-cad', max_value: 6, max_unit: 'min'}], 'PASO_REPETIDO'],
    [[{node_code: 'diseno-cad', max_value: 0, max_unit: 'min'}], 'TIEMPO_INVALIDO'],
    [[{node_code: 'diseno-cad', max_value: '1.234', max_unit: 'h'}], 'TIEMPO_INVALIDO'],
    [[{node_code: 'diseno-cad', max_value: 5}], 'TIEMPO_INVALIDO'],
    [[{node_code: 'diseno-cad', min_value: 5}], 'TIEMPO_INVALIDO'],
    [[{node_code: 'diseno-cad', min_value: 2, min_unit: 'h', max_value: 30, max_unit: 'min'}], 'RANGO_INVALIDO'],
    [[{node_code: 'diseno-cad', depends: true, note: 'x'.repeat(201)}], 'TIEMPO_INVALIDO'],
  ];
  for (const [steps, code] of casos) {
    const r = await guardar(id, {expected_revision: '0', steps});
    assert.equal(r.status, 422, `${code}: ${JSON.stringify(r.body)}`);
    assert.equal(r.body.code, code);
  }
  const r = await guardar(id, {expected_revision: '0', steps: [{node_code: 'diseno-cad', max_value: 5, max_unit: 'semana'}]});
  assert.equal(r.status, 400, 'unidad fuera de min, h y día');
});

test('tiempos propios de un producto en su ruta', async () => {
  const {id, line} = await nuevaRuta();
  const d = (await http.get(S.coordinador, `/api/v1/produccion/rutas/${id}`)).body;
  assert.equal((await http.post(S.coordinador, `/api/v1/produccion/rutas/${id}/versiones/1/publicacion`, {expected_revision: d.route.revision})).status, 200);
  const ajeno = (await owner.query("SELECT catalog_item_id FROM catalog_item_routing WHERE laboratory_id=$1 AND route_id<>$2 LIMIT 1", [lab, id])).rows[0].catalog_item_id;
  let r = await guardar(id, {expected_revision: '0', catalog_item_id: ajeno, steps: []});
  assert.equal(r.status, 422);
  assert.equal(r.body.code, 'PRODUCTO_SIN_RUTA');
  // Producto de prueba con esta ruta propuesta (solo para esta prueba).
  const item = randomUUID();
  const tx = await owner.connect();
  try {
    await tx.query('BEGIN');
    await tx.query("INSERT INTO catalog_items(laboratory_id,id,category) VALUES($1,$2,'fija')", [lab, item]);
    await tx.query("INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic) VALUES($1,$2,1,$3,'unidad','sin-detalles-v1',true)",
      [lab, item, `Producto de tiempos ${sfx()} · SINTÉTICO`]);
    await tx.query('INSERT INTO catalog_item_routing(laboratory_id,catalog_item_id,line_id,route_id) VALUES($1,$2,$3,$4)', [lab, item, line, id]);
    await tx.query('COMMIT');
  } finally {tx.release();}
  r = await guardar(id, {expected_revision: '0', catalog_item_id: item, steps: [{node_code: 'diseno-cad', max_value: 3, max_unit: 'h'}]});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.catalog_item_id, item);
  const ruta = await deRuta(id);
  const producto = ruta.products.find(p => p.catalog_item_id === item);
  assert.equal(producto.times.revision, '1');
  assert.equal(producto.times.steps['diseno-cad'].max_value, '3.00');
  assert.equal(ruta.times.saved, false, 'el juego del producto no toca el de la ruta');
  assert.equal(ruta.times.steps['diseno-cad'].max_value, '30');
});
