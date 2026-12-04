import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, capturarOrden, config} from './helpers.js';
import {evaluarReglas, slug, codigoMaestro, codigoNodo} from '../src/dominio/rutas.js';
import {VARIANTES} from '../src/semillas/015_catalogo_flujo.js';
import {sid} from '../src/semillas/_util.js';

// Rutas de producción, estaciones y líneas (módulo rutas) sobre PostgreSQL real. Cada prueba crea sus propios datos
// con un sufijo único; no dependen del orden ni de ejecuciones previas.
let app, http;
const S = {};
const sfx = () => randomUUID().slice(0, 6);
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'coordinador', 'tecnico', 'finanzas', 'recepcion', 'calidad']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await owner.end();});

const lab = config.labId;
async function estacion(code) {return (await owner.query('SELECT * FROM stations WHERE laboratory_id=$1 AND code=$2', [lab, code])).rows[0];}
async function linea(code) {return (await owner.query('SELECT * FROM production_lines WHERE laboratory_id=$1 AND code=$2', [lab, code])).rows[0];}
async function ruta(id) {return (await http.get(S.coordinador, `/api/v1/produccion/rutas/${id}`)).body;}
async function cierre() {
  const [cal, ent] = [await estacion('calidad'), await estacion('entrega')];
  return [
    {label: 'Inspección final', station_id: cal.id, node_type: 'obligatorio', estimated_minutes: 15},
    {label: 'Entrega', station_id: ent.id, node_type: 'obligatorio', estimated_minutes: 10},
  ];
}
// Ruta nueva en la línea Fija con un nodo operativo y el cierre Calidad → Entrega.
async function nuevaRuta({nodes, line = 'fija', name = `Ruta de prueba ${sfx()}`} = {}) {
  const l = await linea(line), dis = await estacion('diseno');
  const body = {name, line_id: l.id, variant: 'Variante de prueba · SINTÉTICA',
    nodes: nodes ?? [{label: 'Diseño CAD', station_id: dis.id, node_type: 'obligatorio', estimated_minutes: 30}, ...(await cierre())]};
  const r = await http.post(S.coordinador, '/api/v1/produccion/rutas', body);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body;
}

test('reglas puras de publicación y códigos', () => {
  const n = (ordinal, kind, extra = {}) => ({ordinal, node_code: `n${ordinal}`, label: `N${ordinal}`, node_type: 'obligatorio', estimated_minutes: 10,
    station_kind: kind, station_label: kind, station_active: true, ...extra});
  let r = evaluarReglas({nodes: [n(1, 'operativa'), n(2, 'calidad'), n(3, 'entrega')], catalogItems: [{}]});
  assert.equal(r.publicable, true);
  assert.ok(r.reglas.length > 0 && r.reglas.every(x => x.ok));
  r = evaluarReglas({nodes: [n(1, 'operativa'), n(2, 'entrega')]});
  assert.equal(r.publicable, false);
  assert.equal(r.reglas.find(x => x.id === 'calidad_antes_de_entrega').ok, false);
  r = evaluarReglas({nodes: [n(1, 'calidad'), n(2, 'entrega'), n(3, 'operativa')]});
  assert.equal(r.reglas.find(x => x.id === 'cierre_entrega').ok, false, 'Entrega debe ser el último nodo');
  r = evaluarReglas({nodes: [n(1, 'operativa'), n(2, 'entrega'), n(3, 'calidad'), n(4, 'entrega')]});
  assert.match(r.reglas.find(x => x.id === 'cierre_entrega').detalle, /solo puede ser el último nodo/);
  r = evaluarReglas({nodes: [n(1, 'operativa', {estimated_minutes: 0}), n(2, 'calidad', {node_type: 'opcional'}), n(3, 'entrega', {station_active: false})]});
  assert.deepEqual(r.reglas.filter(x => !x.ok && x.severidad === 'bloqueante').map(x => x.id).sort(), ['cierre_obligatorio', 'estaciones_activas']);
  // Un paso sin tiempo avisa y no bloquea (decisión de David del 2026-10-18: Riesgo de entrega marca «estimación incompleta»).
  assert.equal(r.reglas.find(x => x.id === 'tiempos_definidos').severidad, 'advertencia');
  assert.equal(r.reglas.find(x => x.id === 'tiempos_definidos').ok, false);
  r = evaluarReglas({nodes: [n(1, 'operativa', {estimated_minutes: null}), n(2, 'calidad'), n(3, 'entrega')], catalogItems: [{}],
    tiempos: {juego: {revision: '1', steps: {n1: {node_code: 'n1', max_value: '1', max_unit: 'dia'}, n2: {node_code: 'n2', depends: true}}}, jornadaH: 12}});
  assert.equal(r.publicable, true);
  assert.match(r.reglas.find(x => x.id === 'tiempos_definidos').detalle, /^Sin tiempo: «N2», «N3»\./, 'con juego guardado mandan sus tiempos; «depende» sin número es sin tiempo');
  r = evaluarReglas({nodes: [n(1, 'operativa'), n(2, 'calidad'), n(3, 'entrega')], materials: [{node_code: 'fresado', sku_code: 'SKU-X', variant: 'V'}]});
  assert.equal(r.publicable, true, 'las advertencias no bloquean');
  assert.equal(r.reglas.find(x => x.id === 'materiales_en_nodos').ok, false);
  assert.equal(slug('Diseño CAD / Ñandú'), 'diseno_cad_nandu');
  assert.equal(codigoMaestro('3D impresión', 'est'), 'est_3d_impresion');
  assert.equal(codigoNodo('Inspección final'), 'inspeccion-final');
});

test('lecturas: permisos (401/403) y contenido', async () => {
  let r = await app.inject({url: '/api/v1/produccion/rutas'});
  assert.equal(r.statusCode, 401);
  for (const url of ['/api/v1/produccion/rutas', '/api/v1/produccion/estaciones', '/api/v1/produccion/ruteo', `/api/v1/produccion/unidades/${randomUUID()}/detalle`]) {
    const x = await http.get(S.finanzas, url);
    assert.equal(x.status, 403, `${url} sin produccion.leer`);
  }
  // Finanzas configura las estimaciones por línea: lee el catálogo de líneas, sin importes (desde DEC-5 ya no lo toma de
  // Destajo). Sin ningún permiso que lo abra (Recepción), 403.
  assert.equal((await http.get(S.finanzas, '/api/v1/produccion/lineas')).status, 200);
  assert.equal((await http.get(S.recepcion, '/api/v1/produccion/lineas')).status, 403);
  r = await http.get(S.tecnico, '/api/v1/produccion/rutas');
  assert.equal(r.status, 200);
  assert.equal(r.body.puede_editar, false);
  const fija = r.body.routes.find(x => x.code === 'R-FIJA-001');
  assert.equal(fija.published_version, 2);
  assert.equal(fija.current.status, 'publicada');
  assert.equal(fija.current.nodes.at(-1).station_kind, 'entrega');
  assert.equal((await http.get(S.coordinador, '/api/v1/produccion/rutas')).body.puede_editar, true);
  const est = await http.get(S.tecnico, '/api/v1/produccion/estaciones');
  assert.equal(est.status, 200);
  const diseno = est.body.stations.find(s => s.code === 'diseno');
  assert.ok(diseno.units_here > 0, 'la estación Diseño tiene UP en curso (semilla)');
  assert.ok(diseno.published_routes.length > 0);
  assert.equal(diseno.capacity.minutos_estandar, 25, 'capacidad configurada (produccion.capacidad, ejemplo de la semilla)');
  assert.ok(est.body.users.some(u => u.id === S.coordinador.user), 'usuarios internos como responsables posibles');
  const lin = await http.get(S.tecnico, '/api/v1/produccion/lineas');
  assert.equal(lin.body.lines.find(l => l.code === 'fija').plazo_dias, 5); // PRO-08 (David, 2026-11-10): Fija 5 días.
  const rut = await http.get(S.tecnico, '/api/v1/produccion/ruteo');
  // Otras suites agregan conceptos sintéticos habilitados que aún no tienen ruta; comprobar solo la promesa de la semilla.
  const sembradas = VARIANTES.map(([,nombre])=>rut.body.items.find(i=>i.catalog_item_id===sid(`variante:${nombre}`)));
  assert.equal(sembradas.filter(Boolean).length,VARIANTES.length,'todas las variantes de la semilla están listadas');
  assert.ok(sembradas.every(i=>i.assignment),'la semilla asigna ruta a todas sus variantes');
  const det = await http.get(S.tecnico, `/api/v1/produccion/rutas/${fija.id}`);
  assert.equal(det.status, 200);
  assert.ok(det.body.versions.find(v => v.version === 2).units_in_progress >= 0);
  assert.ok(det.body.materials.some(m => m.node_code === 'fresado' && m.sku_code === 'SKU-ZIR-DISCO'), 'material sugerido por nodo desde recetas');
  assert.equal((await http.get(S.tecnico, `/api/v1/produccion/rutas/${randomUUID()}`)).status, 404);
  assert.equal((await http.get(S.tecnico, '/api/v1/produccion/rutas/no-es-uuid')).status, 400);
});

test('estaciones: alta, edición, unicidad de Calidad/Entrega, uso y orden', async () => {
  const s = sfx();
  // Sin permiso de configuración: 403 aunque el cuerpo sea válido.
  let r = await http.post(S.tecnico, '/api/v1/produccion/estaciones', {label: `Pulido ${s}`});
  assert.equal(r.status, 403);
  r = await http.post(S.coordinador, '/api/v1/produccion/estaciones', {label: `  Pulido fino Ñ ${s} `, description: 'Pulido final (ejemplo)', responsible_user_id: S.tecnico.user});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.match(r.body.station_code, /^pulido_fino_n_/);
  assert.equal(r.body.revision, '1');
  assert.equal(r.body.code, undefined, 'el acuse exitoso no usa la clave code');
  const id = r.body.station_id;
  let row = (await owner.query('SELECT label,description,kind,active,responsible_user_id,ordinal FROM stations WHERE laboratory_id=$1 AND id=$2', [lab, id])).rows[0];
  assert.deepEqual({...row, ordinal: undefined}, {label: `Pulido fino Ñ ${s}`, description: 'Pulido final (ejemplo)', kind: 'operativa', active: true,
    responsible_user_id: S.tecnico.user, ordinal: undefined});
  assert.ok((await owner.query("SELECT 1 FROM audit_entries WHERE laboratory_id=$1 AND entity='estacion' AND entity_id=$2 AND action='estacion_creada'", [lab, id])).rowCount);

  // Validaciones claras.
  r = await http.post(S.coordinador, '/api/v1/produccion/estaciones', {label: '   '});
  assert.equal(r.status, 422);
  assert.match(r.body.message, /nombre de la estación es obligatorio/);
  r = await http.post(S.coordinador, '/api/v1/produccion/estaciones', {label: 'X', code: '9mal'});
  assert.equal(r.body.code, 'CODIGO_INVALIDO');
  r = await http.post(S.coordinador, '/api/v1/produccion/estaciones', {label: 'Otra', code: 'diseno'});
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'CODIGO_DUPLICADO');
  r = await http.post(S.coordinador, '/api/v1/produccion/estaciones', {label: `Calidad 2 ${s}`, kind: 'calidad'});
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'ESTACION_CALIDAD_UNICA');
  r = await http.post(S.coordinador, '/api/v1/produccion/estaciones', {label: `Con dentista ${s}`, responsible_user_id: randomUUID()});
  assert.equal(r.body.code, 'RESPONSABLE_INVALIDO');

  // Edición con revisión optimista.
  r = await http.post(S.coordinador, `/api/v1/produccion/estaciones/${id}`, {expected_revision: '1', label: `Pulido ${s}`, description: '', on_board: false});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.revision, '2');
  r = await http.post(S.coordinador, `/api/v1/produccion/estaciones/${id}`, {expected_revision: '1', label: 'Tarde'});
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'REVISION_CAMBIO');
  row = (await owner.query('SELECT label,description,on_board FROM stations WHERE laboratory_id=$1 AND id=$2', [lab, id])).rows[0];
  assert.deepEqual(row, {label: `Pulido ${s}`, description: null, on_board: false});
  r = await http.post(S.coordinador, `/api/v1/produccion/estaciones/${id}`, {expected_revision: '2', kind: 'entrega'});
  assert.equal(r.body.code, 'ESTACION_ENTREGA_UNICA');

  // Desactivar: con UP en curso, rechazo explícito; sin uso, permitido y reversible.
  const dis = await estacion('diseno');
  r = await http.post(S.coordinador, `/api/v1/produccion/estaciones/${dis.id}`, {expected_revision: String(dis.revision), active: false});
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'ESTACION_CON_UP_EN_CURSO');
  assert.match(r.body.message, /UP en curso \(UP-/);
  assert.equal((await estacion('diseno')).active, true);
  const cal = await estacion('calidad');
  r = await http.post(S.coordinador, `/api/v1/produccion/estaciones/${cal.id}`, {expected_revision: String(cal.revision), kind: 'operativa'});
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'ESTACION_EN_USO');
  r = await http.post(S.coordinador, `/api/v1/produccion/estaciones/${id}`, {expected_revision: '2', active: false});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await http.post(S.coordinador, `/api/v1/produccion/estaciones/${id}`, {expected_revision: '3', active: true});
  assert.equal(r.body.revision, '4');
  assert.equal((await owner.query("SELECT count(*)::int AS n FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2 AND action IN ('estacion_desactivada','estacion_activada')", [lab, id])).rows[0].n, 2);

  // Ordenar: la lista completa con revisiones; incompleta o desactualizada, rechazo.
  const lista = (await http.get(S.coordinador, '/api/v1/produccion/estaciones')).body.stations;
  const invertida = [...lista].reverse().map(x => ({id: x.id, expected_revision: x.revision}));
  r = await http.post(S.coordinador, '/api/v1/produccion/estaciones/orden', {items: invertida.slice(1)});
  assert.equal(r.body.code, 'ESTACIONES_CAMBIARON');
  r = await http.post(S.coordinador, '/api/v1/produccion/estaciones/orden', {items: invertida.map((x, i) => (i === 0 ? {...x, expected_revision: '999'} : x))});
  assert.equal(r.body.code, 'REVISION_CAMBIO');
  r = await http.post(S.tecnico, '/api/v1/produccion/estaciones/orden', {items: invertida});
  assert.equal(r.status, 403);
  r = await http.post(S.coordinador, '/api/v1/produccion/estaciones/orden', {items: invertida});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  let orden = (await http.get(S.coordinador, '/api/v1/produccion/estaciones')).body.stations;
  assert.deepEqual(orden.map(x => x.id), invertida.map(x => x.id));
  // Restaurar el orden original.
  r = await http.post(S.coordinador, '/api/v1/produccion/estaciones/orden', {items: lista.map(x => ({id: x.id, expected_revision: orden.find(o => o.id === x.id).revision}))});
  assert.equal(r.status, 200);
  orden = (await http.get(S.coordinador, '/api/v1/produccion/estaciones')).body.stations;
  assert.deepEqual(orden.map(x => x.id), lista.map(x => x.id));
});

test('líneas: alta, edición y desactivación protegida', async () => {
  const s = sfx();
  let r = await http.post(S.tecnico, '/api/v1/produccion/lineas', {label: `Ortodoncia ${s}`});
  assert.equal(r.status, 403);
  r = await http.post(S.coordinador, '/api/v1/produccion/lineas', {label: `Ortodoncia ${s}`});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.match(r.body.line_code, /^ortodoncia_/);
  const id = r.body.line_id;
  r = await http.post(S.coordinador, '/api/v1/produccion/lineas', {label: 'Duplicada', code: 'fija'});
  assert.equal(r.body.code, 'CODIGO_DUPLICADO');
  const fija = await linea('fija');
  r = await http.post(S.coordinador, `/api/v1/produccion/lineas/${fija.id}`, {expected_revision: String(fija.revision), active: false});
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'LINEA_CON_RUTAS_ACTIVAS');
  r = await http.post(S.coordinador, `/api/v1/produccion/lineas/${id}`, {expected_revision: '1', label: `Ortodoncia y guardas ${s}`});
  assert.equal(r.body.revision, '2');
  r = await http.post(S.coordinador, `/api/v1/produccion/lineas/${id}`, {expected_revision: '2', active: false});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  // No se crean rutas en una línea inactiva.
  r = await http.post(S.coordinador, '/api/v1/produccion/rutas', {name: 'En línea inactiva', line_id: id, nodes: []});
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'LINEA_INACTIVA');
  assert.deepEqual((await owner.query('SELECT label,active FROM production_lines WHERE laboratory_id=$1 AND id=$2', [lab, id])).rows[0], {label: `Ortodoncia y guardas ${s}`, active: false});
});

test('rutas: alta con borrador, edición de nodos, validación, publicación y versionado', async () => {
  const dis = await estacion('diseno'), pro = await estacion('produccion'), cal = await estacion('calidad'), ent = await estacion('entrega');
  // Nodo sin estación o sin etiqueta: 422 con mensaje claro.
  let r = await http.post(S.coordinador, '/api/v1/produccion/rutas', {name: 'Sin estación', line_id: (await linea('fija')).id,
    nodes: [{label: 'Paso', station_id: null, node_type: 'obligatorio'}]});
  assert.equal(r.status, 422);
  assert.equal(r.body.code, 'NODO_SIN_ESTACION');
  r = await http.post(S.coordinador, '/api/v1/produccion/rutas', {name: 'Sin etiqueta', line_id: (await linea('fija')).id,
    nodes: [{label: ' ', station_id: dis.id, node_type: 'obligatorio'}]});
  assert.equal(r.body.code, 'NODO_INVALIDO');
  r = await http.post(S.coordinador, '/api/v1/produccion/rutas', {name: 'Minutos negativos', line_id: (await linea('fija')).id,
    nodes: [{label: 'Paso', station_id: dis.id, node_type: 'obligatorio', estimated_minutes: -5}]});
  assert.equal(r.status, 422);
  assert.match(r.body.message, /entero de 0 a 100000 minutos/);

  // Alta: ruta + borrador v1 con los nodos; el código se asigna en el servidor.
  const creada = await nuevaRuta({nodes: [{label: 'Diseño CAD', station_id: dis.id, node_type: 'obligatorio', estimated_minutes: 30},
    {label: 'Entrega', station_id: ent.id, node_type: 'obligatorio', estimated_minutes: 10}]});
  assert.match(creada.route_code, /^R-FIJA-\d{3}$/);
  assert.equal(creada.version, '1');
  const id = creada.route_id;
  let d = await ruta(id);
  assert.equal(d.versions.length, 1);
  assert.equal(d.versions[0].status, 'borrador');
  assert.deepEqual(d.versions[0].nodes.map(n => n.node_code), ['diseno-cad', 'entrega']);
  assert.equal(d.validation.publicable, false, 'falta Calidad antes de Entrega');
  assert.equal(d.validation.reglas.find(x => x.id === 'calidad_antes_de_entrega').ok, false);

  // Publicar sin cumplir: 422 con el detalle de la regla.
  r = await http.post(S.coordinador, `/api/v1/produccion/rutas/${id}/versiones/1/publicacion`, {expected_revision: d.route.revision});
  assert.equal(r.status, 422);
  assert.equal(r.body.code, 'VALIDACION_FALLIDA');
  assert.match(r.body.message, /Calidad antes del nodo final de Entrega/);
  // El disparador repite la invariante aunque se salte el módulo.
  await assert.rejects(owner.query(`UPDATE route_versions SET status='publicada',published_by=$3,published_at=now() WHERE laboratory_id=$1 AND route_id=$2 AND version=1`,
    [lab, id, S.admin.user]), e => e.constraint === 'route_version_closing');

  // Guardar borrador: reordenar, agregar Calidad, cambiar tipo/minutos y renombrar la ruta en la misma operación.
  const nodos = d.versions[0].nodes;
  const body = {expected_revision: d.route.revision, notes: 'Agrega producción y cierre (prueba)', ruta: {name: `${d.route.name} · editada`},
    nodes: [{node_code: nodos[0].node_code, label: 'Diseño CAD', station_id: dis.id, node_type: 'obligatorio', estimated_minutes: 35},
      {label: 'Fresado', station_id: pro.id, node_type: 'paralelo', estimated_minutes: 0},
      {label: 'Inspección final', station_id: cal.id, node_type: 'obligatorio', estimated_minutes: 15},
      {node_code: nodos[1].node_code, label: 'Entrega', station_id: ent.id, node_type: 'obligatorio', estimated_minutes: 10}]};
  r = await http.post(S.tecnico, `/api/v1/produccion/rutas/${id}/versiones/1`, body);
  assert.equal(r.status, 403);
  r = await http.post(S.coordinador, `/api/v1/produccion/rutas/${id}/versiones/1`, body);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.nodes, '4');
  const stale = await http.post(S.coordinador, `/api/v1/produccion/rutas/${id}/versiones/1`, body);
  assert.equal(stale.status, 409);
  assert.equal(stale.body.code, 'REVISION_CAMBIO');
  d = await ruta(id);
  assert.equal(d.route.name.endsWith('· editada'), true);
  assert.deepEqual(d.versions[0].nodes.map(n => [n.ordinal, n.node_code, n.node_type, n.estimated_minutes]),
    [[1, 'diseno-cad', 'obligatorio', 35], [2, 'fresado', 'paralelo', 0], [3, 'inspeccion-final', 'obligatorio', 15], [4, 'entrega', 'obligatorio', 10]]);
  assert.equal(d.versions[0].notes, 'Agrega producción y cierre (prueba)');
  let v = await http.get(S.tecnico, `/api/v1/produccion/rutas/${id}/versiones/1/validacion`);
  assert.equal(v.status, 200);
  assert.equal(v.body.publicable, true, 'un paso sin tiempo no bloquea la publicación');
  assert.match(v.body.reglas.find(x => x.id === 'tiempos_definidos').detalle, /«Fresado»/);

  // Corrige el tiempo, publica (v1) y el borrador deja de ser editable.
  body.expected_revision = d.route.revision;
  body.nodes[1].node_code = 'fresado';
  body.nodes[1].estimated_minutes = 45;
  delete body.ruta;
  r = await http.post(S.coordinador, `/api/v1/produccion/rutas/${id}/versiones/1`, body);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const publicar = {expected_revision: r.body.revision};
  r = await http.post(S.coordinador, `/api/v1/produccion/rutas/${id}/versiones/1/publicacion`, publicar);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.archived_version, null);
  const replay = await http.post(S.coordinador, `/api/v1/produccion/rutas/${id}/versiones/1/publicacion`, publicar, {key: r.key});
  assert.deepEqual(replay.body, r.body, 'misma clave y cuerpo: mismo acuse');
  const otra = await http.post(S.coordinador, `/api/v1/produccion/rutas/${id}/versiones/1/publicacion`, {expected_revision: r.body.revision}, {key: r.key});
  assert.equal(otra.body.code, 'OPERACION_REUTILIZADA');
  assert.ok((await owner.query("SELECT 1 FROM notifications WHERE laboratory_id=$1 AND kind='produccion.ruta_publicada' AND entity_id=$2", [lab, id])).rowCount);
  d = await ruta(id);
  assert.equal(d.versions[0].status, 'publicada');
  r = await http.post(S.coordinador, `/api/v1/produccion/rutas/${id}/versiones/1`, {...body, expected_revision: d.route.revision});
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'VERSION_NO_EDITABLE');
  await assert.rejects(owner.query("UPDATE route_nodes SET label='x' WHERE laboratory_id=$1 AND route_id=$2 AND version=1", [lab, id]), /immutable/);

  // Una UP incorporada con v1 conserva su versión cuando se publica v2.
  const {orderId} = await capturarOrden(http, S.recepcion, {variant: 'Corona de zirconio · EJEMPLO'});
  const det = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`)).body;
  const q = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cotizacion`)).body;
  // La ruta de prueba no es la propuesta del catálogo: para incorporar con ella, el laboratorio la declara alterna de la
  // variante y el ajuste lleva motivo (bloque D, opción c).
  const delTrabajo = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/rutas`)).body.works[0];
  r = await http.post(S.coordinador, `/api/v1/produccion/ruteo/${delTrabajo.catalog_item_id}/alternas`, {route_id: id, reason: 'Ruta de prueba de versiones'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  r = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: det.revision, priority: 'normal',
    committed_due_date: q.suggested_committed_due_date, incorporar: true,
    rutas: [{work_id: q.routes[0].work_id, route_id: id, reason: 'Prueba de la versión congelada'}]});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const unit = (await owner.query('SELECT id,code,route_version FROM production_units WHERE laboratory_id=$1 AND order_id=$2', [lab, orderId])).rows[0];
  assert.equal(unit.route_version, 1);

  // Borrador desde la publicada (copia), un solo borrador por ruta.
  d = await ruta(id);
  r = await http.post(S.coordinador, `/api/v1/produccion/rutas/${id}/versiones`, {expected_revision: d.route.revision, origen: 'publicada'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.version, '2');
  assert.equal(r.body.nodes, '4');
  r = await http.post(S.coordinador, `/api/v1/produccion/rutas/${id}/versiones`, {expected_revision: r.body.revision, origen: 'vacia'});
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'BORRADOR_EXISTENTE');
  d = await ruta(id);
  const v2 = d.versions.find(x => x.version === 2);
  assert.deepEqual(v2.nodes.map(n => n.node_code), ['diseno-cad', 'fresado', 'inspeccion-final', 'entrega']);
  // Quitar «Fresado» y publicar v2: v1 se archiva y la UP sigue en v1.
  r = await http.post(S.coordinador, `/api/v1/produccion/rutas/${id}/versiones/2`, {expected_revision: d.route.revision,
    nodes: v2.nodes.filter(n => n.node_code !== 'fresado').map(n => ({node_code: n.node_code, label: n.label, station_id: n.station_id, node_type: n.node_type, estimated_minutes: n.estimated_minutes}))});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await http.post(S.coordinador, `/api/v1/produccion/rutas/${id}/versiones/2/publicacion`, {expected_revision: r.body.revision});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.archived_version, '1');
  assert.equal(r.body.units_in_progress_previous, '1');
  assert.deepEqual((await owner.query('SELECT version,status FROM route_versions WHERE laboratory_id=$1 AND route_id=$2 ORDER BY version', [lab, id])).rows,
    [{version: 1, status: 'archivada'}, {version: 2, status: 'publicada'}]);
  assert.equal((await owner.query('SELECT route_version FROM production_units WHERE laboratory_id=$1 AND id=$2', [lab, unit.id])).rows[0].route_version, 1);
  // La UP avanza por su versión congelada (v1 con «Fresado»).
  let rev = (await owner.query('SELECT revision::text AS r FROM production_units WHERE laboratory_id=$1 AND id=$2', [lab, unit.id])).rows[0].r;
  r = await http.post(S.tecnico, `/api/v1/produccion/unidades/${unit.id}/avance`, {expected_revision: rev});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.station, 'produccion');

  // Detalle de la unidad (antes Detalle de partida): avance por nodo, regreso (≠ retrabajo) y materiales.
  r = await http.post(S.coordinador, `/api/v1/produccion/unidades/${unit.id}/regreso`, {expected_revision: r.body.revision, to_node: 1, tipo: 'retorno-operativo', causa: 'Ajuste de diseño (prueba)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  let p = await http.get(S.tecnico, `/api/v1/produccion/unidades/${unit.id}/detalle`);
  assert.equal(p.status, 200);
  assert.equal(p.body.unit.route_version, 1);
  assert.equal(p.body.unit.version_status, 'archivada');
  assert.deepEqual(p.body.nodes.map(n => n.estado), ['en_proceso', 'pendiente', 'pendiente', 'pendiente']);
  assert.equal(p.body.regresos.length, 1);
  assert.equal(p.body.regresos[0].from, 'Fresado');
  assert.equal(p.body.regresos[0].to, 'Diseño CAD');
  assert.ok(p.body.materials.some(m => m.sku_code === 'SKU-ZIR-DISCO' && m.required !== null), 'receta de la variante');
  rev = r.body.revision;
  r = await http.post(S.tecnico, `/api/v1/produccion/unidades/${unit.id}/avance`, {expected_revision: rev});
  p = await http.get(S.tecnico, `/api/v1/produccion/unidades/${unit.id}/detalle`);
  assert.deepEqual(p.body.nodes.map(n => n.estado), ['completado', 'en_proceso', 'pendiente', 'pendiente']);
  assert.ok(p.body.nodes[0].real_minutes >= 0);
  assert.equal(p.body.unit.route_id, id);
  assert.equal((await http.get(S.tecnico, `/api/v1/produccion/unidades/${randomUUID()}/detalle`)).status, 404);
  // Sin produccion.leer el detalle de una UP real también se niega (no basta leer Órdenes ni Finanzas) y no filtra datos.
  for (const [quien, ses] of [['finanzas', S.finanzas], ['recepcion', S.recepcion]]) {
    const x = await http.get(ses, `/api/v1/produccion/unidades/${unit.id}/detalle`);
    assert.equal(x.status, 403, `${quien}: detalle sin produccion.leer`);
    assert.equal(x.body.nodes, undefined, `${quien}: sin datos de la unidad`);
  }

  // Descartar un borrador; archivar la publicada cuando nadie la usa en el catálogo.
  d = await ruta(id);
  r = await http.post(S.coordinador, `/api/v1/produccion/rutas/${id}/versiones`, {expected_revision: d.route.revision, origen: 'vacia', notes: 'Prueba de descarte'});
  assert.equal(r.status, 201);
  assert.equal(r.body.nodes, '0');
  r = await http.post(S.coordinador, `/api/v1/produccion/rutas/${id}/versiones/3/archivo`, {expected_revision: r.body.revision});
  assert.equal(r.status, 409, 'un borrador no se archiva');
  assert.equal(r.body.code, 'TRANSICION_INVALIDA');
  d = await ruta(id);
  r = await http.post(S.coordinador, `/api/v1/produccion/rutas/${id}/versiones/3/descarte`, {expected_revision: d.route.revision});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM route_versions WHERE laboratory_id=$1 AND route_id=$2', [lab, id])).rows[0].n, 2);
  r = await http.post(S.coordinador, `/api/v1/produccion/rutas/${id}/versiones/2/descarte`, {expected_revision: r.body.revision});
  assert.equal(r.body.code, 'TRANSICION_INVALIDA', 'una publicada no se descarta');
  d = await ruta(id);
  r = await http.post(S.coordinador, `/api/v1/produccion/rutas/${id}/versiones/2/archivo`, {expected_revision: d.route.revision});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await owner.query('SELECT status FROM route_versions WHERE laboratory_id=$1 AND route_id=$2 AND version=2', [lab, id])).rows[0].status, 'archivada');
  // Sin versión publicada la ruta no se puede asignar ni incorporar, y la UP en curso sigue con v1.
  assert.equal((await owner.query('SELECT route_version FROM production_units WHERE laboratory_id=$1 AND id=$2', [lab, unit.id])).rows[0].route_version, 1);
});

test('ruteo del catálogo y protecciones de la ruta asignada', async () => {
  const creada = await nuevaRuta();
  const id = creada.route_id;
  const fija = await linea('fija'), rem = await linea('removible');
  const item = (await owner.query(`SELECT i.id,x.revision::text AS revision,x.route_id FROM catalog_items i JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version)
    JOIN catalog_item_routing x ON (x.laboratory_id,x.catalog_item_id)=(i.laboratory_id,i.id) WHERE i.laboratory_id=$1 AND v.display_name='Inlay de composite · EJEMPLO'`, [lab])).rows[0];
  // Solo rutas publicadas, de la misma línea y con la revisión vigente.
  let r = await http.post(S.coordinador, `/api/v1/produccion/ruteo/${item.id}`, {expected_revision: item.revision, line_id: fija.id, route_id: id});
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'RUTA_NO_PUBLICADA');
  let d = await ruta(id);
  r = await http.post(S.coordinador, `/api/v1/produccion/rutas/${id}/versiones/1/publicacion`, {expected_revision: d.route.revision});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await http.post(S.coordinador, `/api/v1/produccion/ruteo/${item.id}`, {expected_revision: item.revision, line_id: rem.id, route_id: id});
  assert.equal(r.status, 422);
  assert.equal(r.body.code, 'RUTA_INCOMPATIBLE');
  r = await http.post(S.coordinador, `/api/v1/produccion/ruteo/${item.id}`, {expected_revision: '0', line_id: fija.id, route_id: id});
  assert.equal(r.body.code, 'REVISION_CAMBIO');
  r = await http.post(S.tecnico, `/api/v1/produccion/ruteo/${item.id}`, {expected_revision: item.revision, line_id: fija.id, route_id: id});
  assert.equal(r.status, 403);
  r = await http.post(S.coordinador, `/api/v1/produccion/ruteo/${item.id}`, {expected_revision: item.revision, line_id: fija.id, route_id: id});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.revision, String(Number(item.revision) + 1));
  assert.equal((await owner.query('SELECT route_id FROM catalog_item_routing WHERE laboratory_id=$1 AND catalog_item_id=$2', [lab, item.id])).rows[0].route_id, id);

  // Ruta asignada: no se desactiva, no cambia de línea y su publicada no se archiva sin reemplazo.
  d = await ruta(id);
  r = await http.post(S.coordinador, `/api/v1/produccion/rutas/${id}`, {expected_revision: d.route.revision, active: false});
  assert.equal(r.body.code, 'RUTA_ASIGNADA_EN_CATALOGO');
  r = await http.post(S.coordinador, `/api/v1/produccion/rutas/${id}`, {expected_revision: d.route.revision, line_id: rem.id});
  assert.equal(r.body.code, 'RUTA_ASIGNADA_EN_CATALOGO');
  r = await http.post(S.coordinador, `/api/v1/produccion/rutas/${id}/versiones/1/archivo`, {expected_revision: d.route.revision});
  assert.equal(r.body.code, 'RUTA_ASIGNADA_EN_CATALOGO');
  // Una estación nueva usada en una versión publicada no se desactiva.
  const st = await http.post(S.coordinador, '/api/v1/produccion/estaciones', {label: `Glaseado ${sfx()}`});
  r = await http.post(S.coordinador, `/api/v1/produccion/rutas/${id}/versiones`, {expected_revision: d.route.revision, origen: 'publicada'});
  d = await ruta(id);
  const borr = d.versions.find(v => v.status === 'borrador');
  const nodes = borr.nodes.map(n => ({node_code: n.node_code, label: n.label, station_id: n.station_id, node_type: n.node_type, estimated_minutes: n.estimated_minutes}));
  nodes.splice(1, 0, {label: 'Glaseado', station_id: st.body.station_id, node_type: 'opcional', estimated_minutes: 20});
  r = await http.post(S.coordinador, `/api/v1/produccion/rutas/${id}/versiones/${borr.version}`, {expected_revision: d.route.revision, nodes});
  r = await http.post(S.coordinador, `/api/v1/produccion/rutas/${id}/versiones/${borr.version}/publicacion`, {expected_revision: r.body.revision});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await http.post(S.coordinador, `/api/v1/produccion/estaciones/${st.body.station_id}`, {expected_revision: '1', active: false});
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'ESTACION_EN_RUTA_PUBLICADA');
  assert.match(r.body.message, new RegExp(`${creada.route_code} v2`));
  // Renombrar y cambiar la variante descriptiva sí se permite.
  d = await ruta(id);
  r = await http.post(S.coordinador, `/api/v1/produccion/rutas/${id}`, {expected_revision: d.route.revision, name: 'Ruta renombrada (prueba)', variant: ''});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual((await owner.query('SELECT name,variant FROM production_routes WHERE laboratory_id=$1 AND id=$2', [lab, id])).rows[0], {name: 'Ruta renombrada (prueba)', variant: null});
  // Restaurar la asignación original de la variante (semilla).
  const vig = (await owner.query('SELECT revision::text AS r FROM catalog_item_routing WHERE laboratory_id=$1 AND catalog_item_id=$2', [lab, item.id])).rows[0].r;
  r = await http.post(S.admin, `/api/v1/produccion/ruteo/${item.id}`, {expected_revision: vig, line_id: fija.id, route_id: item.route_id});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  // Ya sin asignaciones, la ruta se puede desactivar.
  d = await ruta(id);
  r = await http.post(S.coordinador, `/api/v1/produccion/rutas/${id}`, {expected_revision: d.route.revision, active: false});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await owner.query('SELECT active FROM production_routes WHERE laboratory_id=$1 AND id=$2', [lab, id])).rows[0].active, false);
});
