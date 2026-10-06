import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, capturarOrden, config} from './helpers.js';
import {cargarRecetasReferencia, leerDatos, MOTIVO} from '../src/semillas/referencias/recetas.js';

// Recetas de referencia investigadas (instrucción de David del 2026-10-04: trabajar con recetas reales investigadas mientras no
// hay contacto con el laboratorio). Se cargan como dueño en la base de prueba, se verifican por la API real y, al final, se
// restauran las recetas sintéticas para no cambiar la demanda que esperan las demás suites (comparten la base).
let app, http;
const S = {};
const lab = config.labId;
const sufijo = randomUUID().slice(0, 6).toUpperCase();
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['coordinador', 'almacen', 'recepcion']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await owner.end();});

async function enTransaccion(fn) {
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    const r = await fn(c);
    await c.query('COMMIT');
    return r;
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {c.release();}
}
const variante = async nombre => (await owner.query(`SELECT ci.id,cv.version AS item_version FROM catalog_items ci
  JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(ci.laboratory_id,ci.id,ci.current_version) WHERE ci.laboratory_id=$1 AND cv.display_name=$2`,
[lab, nombre])).rows[0];

test('las recetas investigadas se cargan como «referencia»: artículos propios, rendimiento de discos, líneas sin cantidad en notas y demanda de una orden nueva', async () => {
  const datos = await leerDatos();
  // Recetas vigentes antes de la carga (para restaurarlas al final).
  const productos = datos.productos.map(p => `${p.variante} · EJEMPLO`);
  const previas = new Map();
  for (const nombre of productos) {
    const v = await variante(nombre);
    const lineas = (await owner.query(`SELECT l.sku_id,l.quantity::text AS quantity,l.route_node FROM recipes r JOIN recipe_lines l
      ON (l.laboratory_id,l.catalog_item_id,l.catalog_item_version,l.recipe_version)=(r.laboratory_id,r.catalog_item_id,r.catalog_item_version,r.current_recipe_version)
      WHERE r.laboratory_id=$1 AND r.catalog_item_id=$2 ORDER BY l.line`, [lab, v.id])).rows;
    previas.set(nombre, {...v, lineas});
  }
  try {
    // Punto de partida: recetas sintéticas. Otra suite (recetas-discos) deja la corona con una versión «laboratorio» que restaura
    // las líneas de la semilla, y la carga no pisa recetas del laboratorio; aquí se vuelve a publicar como sintética.
    await enTransaccion(async c => {
      for (const [, v] of previas) {
        const actual = (await c.query(`SELECT r.current_recipe_version AS a,rv.source FROM recipes r JOIN recipe_versions rv
          ON (rv.laboratory_id,rv.catalog_item_id,rv.catalog_item_version,rv.recipe_version)=(r.laboratory_id,r.catalog_item_id,r.catalog_item_version,r.current_recipe_version)
          WHERE r.laboratory_id=$1 AND r.catalog_item_id=$2`, [lab, v.id])).rows[0];
        if (actual?.source !== 'laboratorio') continue;
        await c.query("SELECT public.publish_recipe_version($1,$2,$3,$4,NULL,NULL,'Receta sintética como punto de partida (prueba)',NULL,$5::jsonb,'sintetica')",
          [lab, v.id, v.item_version, actual.a, JSON.stringify(v.lineas.map(l => ({sku_id: l.sku_id, quantity: l.quantity, route_node: l.route_node})))]);
      }
    });
    const r = await enTransaccion(c => cargarRecetasReferencia(c, config));
    assert.equal(r.recetas.length, 15);
    assert.deepEqual(Object.entries(Object.groupBy(r.recetas, x => x.categoria)).map(([k, v]) => [k, v.length]).sort(),
      [['fija', 6], ['guardas', 1], ['implante', 3], ['removible', 5]]);
    assert.equal(r.articulos_creados + r.articulos_reutilizados, datos.materiales.length);
    assert.deepEqual(r.unidades, ['cartucho', 'jeringa', 'juego', 'mm', 'pastilla', 'tablilla']);
    assert.deepEqual(r.categorias, ['alambres', 'cementos', 'ceras_revestimientos', 'dientes', 'yesos']);
    const conCantidad = datos.productos.flatMap(p => p.lineas).filter(l => l.cantidad !== null).length;
    const sinCantidad = datos.productos.flatMap(p => p.lineas).filter(l => l.cantidad === null).length;
    assert.equal(r.recetas.reduce((a, x) => a + x.sin_cantidad, 0), sinCantidad, 'cada línea sin cantidad queda en las notas, no como demanda');
    assert.equal(r.recetas.reduce((a, x) => a + x.lineas, 0), conCantidad - 1, 'el revestimiento del esquelético (dos pasos) es una sola línea');

    // Por la API: todas las variantes investigadas quedan con origen «referencia»; Almacén las consulta.
    const lista = (await http.get(S.almacen, '/api/v1/produccion/recetas')).body.items;
    for (const nombre of productos) assert.equal(lista.find(x => x.name === nombre)?.source, 'referencia', nombre);
    const corona = (await http.get(S.coordinador, `/api/v1/produccion/recetas/${(await variante('Corona de zirconio · EJEMPLO')).id}`)).body;
    assert.deepEqual(corona.lines.map(l => [l.sku_code, l.quantity, l.yield_pieces]), [['ZIR-DISCO-ML-98-14', '0.0556', '18.0000']],
      'disco: 1 ÷ 18 coronas (estimación de la búsqueda acotada del 2026-10-05)');
    assert.deepEqual([corona.versions[0].source, corona.versions[0].reason], ['referencia', MOTIVO]);
    assert.match(corona.versions[0].notes, /Sin cantidad publicada \(la da el laboratorio\):.*CER-MAQUILLAJE.*CER-GLASEADO/s);
    const esqueletico = (await http.get(S.coordinador, `/api/v1/produccion/recetas/${(await variante('Esquelético · EJEMPLO')).id}`)).body;
    assert.equal(esqueletico.lines.find(l => l.sku_code === 'REV-ESQ-POLVO').quantity, '800.0000');
    const articulo = (await owner.query(`SELECT s.display_name,s.unit,p.category_code,p.notes FROM skus s JOIN inventory_sku_profiles p ON (p.laboratory_id,p.sku_id)=(s.laboratory_id,s.id)
      WHERE s.laboratory_id=$1 AND s.code='IMP-TIBASE'`, [lab])).rows[0];
    assert.match(articulo.display_name, / · REFERENCIA$/);
    assert.equal(articulo.category_code, 'implantologia');
    assert.ok(articulo.notes.startsWith(`${MOTIVO}. Caducidad: `), articulo.notes);
    // El disco de PMMA es un material alterno: se da de alta como artículo, con su rendimiento en las notas, y no entra en recetas.
    const pmma = (await owner.query(`SELECT s.id,p.notes,(SELECT count(*)::int FROM recipe_lines l WHERE l.laboratory_id=s.laboratory_id AND l.sku_id=s.id) AS lineas
      FROM skus s JOIN inventory_sku_profiles p ON (p.laboratory_id,p.sku_id)=(s.laboratory_id,s.id) WHERE s.laboratory_id=$1 AND s.code='PMMA-DISCO-98-20'`, [lab])).rows[0];
    assert.match(pmma.notes, /Material alterno, sin receta: Guarda oclusal fresada .*1 guarda por disco/);
    assert.equal(pmma.lineas, 0);

    // Una orden nueva congela la demanda de la referencia (D7: 3 coronas a 18 por disco = 3 ÷ 18 = 0.1667 disco).
    const {orderId} = await capturarOrden(http, S.recepcion, {variant: 'Corona de zirconio · EJEMPLO', quantity: '3', patient: `Paciente referencia ${sufijo} · SINTÉTICO`});
    const ev = (await owner.query("SELECT content FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND type='orden_enviada'", [lab, orderId])).rows[0].content;
    assert.deepEqual(ev.demand.flatMap(w => w.lines.map(l => [l.sku_code, l.quantity])), [['ZIR-DISCO-ML-98-14', '0.1667']]);

    // Volver a correr la carga con los mismos datos no publica nada ni cambia artículos.
    const otra = await enTransaccion(c => cargarRecetasReferencia(c, config));
    assert.deepEqual([otra.recetas.length, otra.recetas_sin_cambio.length, otra.articulos_creados, otra.articulos_actualizados], [0, 15, 0, 0]);

    // Si el laboratorio ya publicó su receta, la carga no la pisa. Con un dato distinto solo se publica lo que cambió, y el
    // perfil de un artículo de referencia se actualiza.
    const puente = await variante('Puente de zirconio · EJEMPLO');
    const vPuente = (await http.get(S.coordinador, `/api/v1/produccion/recetas/${puente.id}`)).body;
    const lab1 = await http.post(S.coordinador, `/api/v1/produccion/recetas/${puente.id}`, {expected_version: vPuente.recipe_version,
      reason: 'Receta del laboratorio (prueba)', notes: null, lines: vPuente.lines.map(l => ({sku_id: l.sku_id, yield_pieces: '15', route_node: l.route_node}))});
    assert.equal(lab1.status, 201, JSON.stringify(lab1.body));
    const cambiados = structuredClone(datos);
    for (const p of cambiados.productos) {
      for (const l of p.lineas) if (l.material.startsWith('ZIR-DISCO') && l.rendimiento) l.rendimiento.piezas_por_unidad = '16';
    }
    cambiados.materiales.find(m => m.codigo_sugerido === 'IMP-TIBASE').presentacion = 'Presentación cambiada (prueba)';
    const tercera = await enTransaccion(c => cargarRecetasReferencia(c, config, {datos: cambiados}));
    assert.deepEqual(tercera.recetas.map(x => x.variante).sort(), ['Corona de zirconio', 'Corona sobre implante']);
    assert.deepEqual(tercera.recetas_del_laboratorio, ['Puente de zirconio']);
    assert.equal(tercera.articulos_actualizados, 1);
    const puenteDespues = (await http.get(S.coordinador, `/api/v1/produccion/recetas/${puente.id}`)).body;
    assert.deepEqual([puenteDespues.versions[0].source, puenteDespues.lines[0].yield_pieces], ['laboratorio', '15.0000'], 'la receta del laboratorio no cambia');
    assert.equal((await owner.query("SELECT p.presentation FROM skus s JOIN inventory_sku_profiles p ON (p.laboratory_id,p.sku_id)=(s.laboratory_id,s.id) WHERE s.laboratory_id=$1 AND s.code='IMP-TIBASE'",
      [lab])).rows[0].presentation, 'Presentación cambiada (prueba)');
  } finally {
    // Restaura las recetas sintéticas (una versión nueva con las mismas líneas de antes).
    await enTransaccion(async c => {
      for (const [, v] of previas) {
        const actual = (await c.query('SELECT current_recipe_version AS a FROM recipes WHERE laboratory_id=$1 AND catalog_item_id=$2', [lab, v.id])).rows[0]?.a ?? 0;
        await c.query("SELECT public.publish_recipe_version($1,$2,$3,$4,NULL,NULL,'Restaurar la receta sintética (prueba)',NULL,$5::jsonb,'sintetica')",
          [lab, v.id, v.item_version, actual, JSON.stringify(v.lineas.map(l => ({sku_id: l.sku_id, quantity: l.quantity, route_node: l.route_node})))]);
      }
    });
  }
  const lista = (await http.get(S.almacen, '/api/v1/produccion/recetas')).body.items;
  for (const nombre of productos) assert.equal(lista.find(x => x.name === nombre)?.source, 'sintetica', `${nombre} vuelve a la receta sintética`);
});

test('el runtime de la API no puede publicar recetas con origen distinto del laboratorio', async () => {
  const {Pool} = (await import('pg')).default;
  const runtime = new Pool(config.db);
  try {
    const v = await variante('Corona de zirconio · EJEMPLO');
    const actual = (await owner.query('SELECT current_recipe_version AS a FROM recipes WHERE laboratory_id=$1 AND catalog_item_id=$2', [lab, v.id])).rows[0].a;
    await assert.rejects(runtime.query("SELECT public.publish_recipe_version($1,$2,$3,$4,NULL,NULL,'x',NULL,'[]'::jsonb,'referencia')", [lab, v.id, v.item_version, actual]),
      /el runtime solo publica recetas del laboratorio/);
  } finally {await runtime.end();}
});
