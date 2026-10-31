import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, capturarOrden, config} from './helpers.js';

// Bloque D, opción (c) (decisión de David del 2026-10-05; SPEC-02 §9.4 «Ajuste autorizado»), sobre PostgreSQL real con los
// comandos reales: el laboratorio declara rutas alternas por variante en el ruteo del catálogo y quien revisa solo puede
// ajustar la ruta de un trabajo hacia una de ellas, con motivo, al aprobar o al incorporar. Queda la asignación original y la
// efectiva. Antes, la API aceptaba cualquier ruta publicada sin motivo (BRE-01).
let app, http;
const S = {};
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'coordinador', 'tecnico', 'recepcion']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await owner.end();});

const lab = config.labId;
const VARIANTE = 'Corona de zirconio · EJEMPLO';
const one = async (sql, params = []) => (await owner.query(sql, params)).rows[0];
const ruta = code => one('SELECT id,line_id FROM production_routes WHERE laboratory_id=$1 AND code=$2', [lab, code]);
const linea = code => one('SELECT id FROM production_lines WHERE laboratory_id=$1 AND code=$2', [lab, code]);
const variante = async nombre => (await one(`SELECT ci.id FROM catalog_items ci JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(ci.laboratory_id,ci.id,ci.current_version)
  WHERE ci.laboratory_id=$1 AND cv.display_name=$2`, [lab, nombre])).id;
const ruteo = async itemId => (await http.get(S.coordinador, '/api/v1/produccion/ruteo')).body.items.find(i => i.catalog_item_id === itemId);
const declarar = (itemId, routeId, reason = 'Alterna de prueba', who = S.coordinador) =>
  http.post(who, `/api/v1/produccion/ruteo/${itemId}/alternas`, {route_id: routeId, reason});
const retirar = (alternateId, reason = 'Retiro de prueba', who = S.coordinador) =>
  http.post(who, `/api/v1/produccion/ruteo/alternas/${alternateId}/retiro`, {reason});
async function alternaVigente(itemId, routeId) {
  const a = (await ruteo(itemId)).alternates.find(x => x.route_id === routeId);
  if (a) return a.id;
  const r = await declarar(itemId, routeId);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.alternate_id;
}
async function ordenParaRevisar(variant = VARIANTE) {
  const {orderId} = await capturarOrden(http, S.recepcion, {variant});
  const det = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`)).body;
  const q = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cotizacion`)).body;
  return {orderId, revision: det.revision, fecha: q.suggested_committed_due_date, workId: q.routes[0].work_id};
}
const aprobar = (o, extra = {}) => http.post(S.coordinador, `/api/v1/tablero/ordenes/${o.orderId}/aprobacion`,
  {expected_revision: o.revision, priority: 'normal', committed_due_date: o.fecha, ...extra});
const unidad = orderId => one(`SELECT pu.id,pu.route_id,pu.line_id,pu.route_version,pr.code FROM production_units pu
  JOIN production_routes pr ON (pr.laboratory_id,pr.id)=(pu.laboratory_id,pu.route_id) WHERE pu.laboratory_id=$1 AND pu.order_id=$2`, [lab, orderId]);
const ajuste = orderId => one('SELECT * FROM work_route_adjustments WHERE laboratory_id=$1 AND order_id=$2', [lab, orderId]);

test('declarar y retirar rutas alternas: permisos, validaciones, advertencia de nodos de receta y registros inmutables', async () => {
  const item = await variante(VARIANTE);
  const [propuesta, otra] = [await ruta('R-FIJA-001'), await ruta('R-FIJA-002')];
  for (const a of (await ruteo(item)).alternates) assert.equal((await retirar(a.id, 'Limpieza al iniciar la prueba')).status, 200);

  assert.equal((await declarar(item, otra.id, 'Sin permiso', S.tecnico)).status, 403, 'declarar exige produccion.configurar');
  let r = await declarar(item, otra.id, '   ');
  assert.deepEqual([r.status, r.body.code], [422, 'DATOS_INVALIDOS'], 'sin motivo no se declara');
  r = await declarar(item, propuesta.id);
  assert.deepEqual([r.status, r.body.code], [422, 'RUTA_YA_PROPUESTA']);
  const [dis, cal, ent] = await Promise.all(['diseno', 'calidad', 'entrega'].map(code => one('SELECT id FROM stations WHERE laboratory_id=$1 AND code=$2', [lab, code])));
  const borrador = await http.post(S.coordinador, '/api/v1/produccion/rutas', {name: `Ruta sin publicar ${randomUUID().slice(0, 6)}`, line_id: propuesta.line_id,
    variant: 'Variante de prueba · SINTÉTICA', nodes: [{label: 'Diseño CAD', station_id: dis.id, node_type: 'obligatorio', estimated_minutes: 30},
      {label: 'Inspección final', station_id: cal.id, node_type: 'obligatorio', estimated_minutes: 15},
      {label: 'Entrega', station_id: ent.id, node_type: 'obligatorio', estimated_minutes: 10}]});
  assert.equal(borrador.status, 201, JSON.stringify(borrador.body));
  r = await declarar(item, borrador.body.route_id);
  assert.deepEqual([r.status, r.body.code], [409, 'RUTA_NO_PUBLICADA'], 'no se declaran borradores');

  // Alta válida: devuelve los nodos de la receta vigente que la ruta alterna no tiene (advertencia, como al publicar).
  r = await declarar(item, otra.id, 'Corona con estructura colada cuando el caso lo pide');
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const alternaId = r.body.alternate_id;
  const nodosReceta = (await owner.query(`SELECT DISTINCT l.route_node FROM catalog_items ci
    JOIN recipes rc ON (rc.laboratory_id,rc.catalog_item_id,rc.catalog_item_version)=(ci.laboratory_id,ci.id,ci.current_version)
    JOIN recipe_lines l ON (l.laboratory_id,l.catalog_item_id,l.catalog_item_version,l.recipe_version)=(rc.laboratory_id,rc.catalog_item_id,rc.catalog_item_version,rc.current_recipe_version)
    WHERE ci.laboratory_id=$1 AND ci.id=$2 AND l.route_node IS NOT NULL`, [lab, item])).rows.map(x => x.route_node);
  const detalleOtra = (await http.get(S.coordinador, `/api/v1/produccion/rutas/${otra.id}`)).body;
  const nodosOtra = new Set(detalleOtra.versions.find(v => v.status === 'publicada').nodes.map(n => n.node_code));
  assert.deepEqual(r.body.missing_recipe_nodes, nodosReceta.filter(n => !nodosOtra.has(n)).sort());
  assert.ok(r.body.missing_recipe_nodes.length > 0, 'la receta sintética de la corona usa pasos que R-FIJA-002 no tiene');
  r = await declarar(item, otra.id);
  assert.deepEqual([r.status, r.body.code], [409, 'ALTERNA_EXISTENTE'], 'una sola alterna vigente por variante y ruta');
  const vista = await ruteo(item);
  assert.deepEqual(vista.alternates.map(a => [a.id, a.code, a.reason, a.published_version !== null]),
    [[alternaId, 'R-FIJA-002', 'Corona con estructura colada cuando el caso lo pide', true]]);
  const aud = await one(`SELECT data FROM audit_entries WHERE laboratory_id=$1 AND action='ruta_alterna_declarada' AND entity_id=$2 ORDER BY occurred_at DESC LIMIT 1`, [lab, item]);
  assert.equal(aud.data.ruta, 'R-FIJA-002');

  // Retiro con motivo; no se retira dos veces ni se borra; la base impide cambiarla por fuera del comando.
  assert.equal((await retirar(alternaId, 'Sin permiso', S.tecnico)).status, 403);
  r = await retirar(alternaId, ' ');
  assert.deepEqual([r.status, r.body.code], [422, 'DATOS_INVALIDOS']);
  r = await retirar(alternaId, 'El laboratorio ya no cuela coronas de zirconio');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await retirar(alternaId);
  assert.deepEqual([r.status, r.body.code], [409, 'ALTERNA_RETIRADA']);
  assert.deepEqual((await ruteo(item)).alternates, []);
  await assert.rejects(owner.query('UPDATE catalog_item_route_alternates SET retire_reason=$3 WHERE laboratory_id=$1 AND id=$2', [lab, alternaId, 'otro']),
    /only changes once/);
  await assert.rejects(owner.query('DELETE FROM catalog_item_route_alternates WHERE laboratory_id=$1 AND id=$2', [lab, alternaId]), /immutable/);
  r = await declarar(item, otra.id, 'Se vuelve a declarar');
  assert.equal(r.status, 201, 'retirada, la misma ruta se puede volver a declarar');
});

test('aprobar e incorporar con ajuste autorizado: solo hacia una alterna declarada y con motivo; queda la asignación original y la efectiva', async () => {
  const item = await variante(VARIANTE);
  const [propuesta, implante, removible] = [await ruta('R-FIJA-001'), await ruta('R-IMP-002'), await ruta('R-REM-001')];
  const alternaId = await alternaVigente(item, implante.id);
  const o = await ordenParaRevisar();

  // La vista de rutas de la orden muestra la propuesta y las alternas vigentes; exige ordenes.revisar.
  assert.equal((await http.get(S.tecnico, `/api/v1/tablero/ordenes/${o.orderId}/rutas`)).status, 403);
  const vista = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${o.orderId}/rutas`)).body;
  assert.equal(vista.works[0].catalog.code, 'R-FIJA-001');
  assert.ok(vista.works[0].alternates.some(a => a.alternate_id === alternaId && a.code === 'R-IMP-002'));

  // BRE-01 cerrado: una ruta publicada que no es alterna declarada se rechaza y la aprobación no ocurre.
  let r = await aprobar(o, {incorporar: true, rutas: [{work_id: o.workId, route_id: removible.id, reason: 'Ruta no declarada'}]});
  assert.deepEqual([r.status, r.body.code], [422, 'RUTA_NO_COMPATIBLE']);
  assert.equal((await one('SELECT review_status FROM order_admin WHERE laboratory_id=$1 AND order_id=$2', [lab, o.orderId])).review_status, 'en_revision');
  r = await aprobar(o, {incorporar: true, rutas: [{work_id: o.workId, route_id: implante.id}]});
  assert.deepEqual([r.status, r.body.code], [422, 'MOTIVO_REQUERIDO']);

  r = await aprobar(o, {incorporar: true, rutas: [{work_id: o.workId, route_id: implante.id, reason: 'El caso lleva pilar sobre implante'}]});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const up = await unidad(o.orderId);
  assert.deepEqual([up.code, up.line_id], ['R-IMP-002', implante.line_id], 'la UP toma la ruta alterna y la línea de esa ruta');
  const aj = await ajuste(o.orderId);
  assert.deepEqual([aj.unit_id, aj.catalog_item_id, aj.catalog_route_id, aj.catalog_line_id, aj.effective_route_id, aj.effective_line_id,
    aj.effective_route_version, aj.alternate_id, aj.reason, aj.actor_id],
  [up.id, item, propuesta.id, (await linea('fija')).id, implante.id, implante.line_id, up.route_version, alternaId, 'El caso lleva pilar sobre implante',
    S.coordinador.user]);
  const ev = await one(`SELECT title,detail FROM order_events WHERE laboratory_id=$1 AND order_id=$2 AND type='ruta_ajustada'`, [lab, o.orderId]);
  assert.match(ev.detail, /R-FIJA-001 → R-IMP-002 .*Motivo: El caso lleva pilar sobre implante/);
  const aud = await one(`SELECT data FROM audit_entries WHERE laboratory_id=$1 AND action='ruta_ajustada' AND entity_id=$2`, [lab, o.orderId]);
  assert.deepEqual([aud.data.ruta_catalogo, aud.data.ruta_efectiva], ['R-FIJA-001', 'R-IMP-002']);
  const despues = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${o.orderId}/rutas`)).body.works[0];
  assert.deepEqual([despues.incorporated, despues.unit.route_code, despues.unit.adjustment.catalog_route_code, despues.alternates],
    [true, 'R-IMP-002', 'R-FIJA-001', []]);
  await assert.rejects(owner.query('UPDATE work_route_adjustments SET reason=$3 WHERE laboratory_id=$1 AND id=$2', [lab, aj.id, 'otro']), /immutable/);
});

test('incorporar después de aprobar: una alterna retirada ya no se acepta; la ruta propuesta no exige motivo ni deja ajuste', async () => {
  const item = await variante(VARIANTE);
  const [propuesta, otra] = [await ruta('R-FIJA-001'), await ruta('R-FIJA-002')];
  const o = await ordenParaRevisar();
  let r = await aprobar(o);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const rev = async () => (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${o.orderId}`)).body.revision;
  const incorporar = async rutas => http.post(S.coordinador, `/api/v1/tablero/ordenes/${o.orderId}/incorporacion`, {expected_revision: await rev(), rutas});

  const alternaId = await alternaVigente(item, otra.id);
  assert.equal((await retirar(alternaId, 'Se retira antes de incorporar')).status, 200);
  r = await incorporar([{work_id: o.workId, route_id: otra.id, reason: 'Con la alterna retirada'}]);
  assert.deepEqual([r.status, r.body.code], [422, 'RUTA_NO_COMPATIBLE'], 'al incorporar se verifica la vigencia de la alterna');
  const nueva = (await declarar(item, otra.id, 'Se vuelve a declarar para incorporar')).body.alternate_id;
  r = await incorporar([{work_id: o.workId, route_id: otra.id, reason: 'Estructura colada por indicación del dentista'}]);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await unidad(o.orderId)).code, 'R-FIJA-002');
  assert.equal((await ajuste(o.orderId)).alternate_id, nueva);

  // Con la ruta propuesta (aunque se mande explícita), no hay ajuste ni se pide motivo.
  const o2 = await ordenParaRevisar();
  r = await aprobar(o2, {incorporar: true, rutas: [{work_id: o2.workId, route_id: propuesta.id}]});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await unidad(o2.orderId)).code, 'R-FIJA-001');
  assert.equal(await ajuste(o2.orderId), undefined);
});

test('si una alterna pasa a ser la ruta propuesta del catálogo, deja de ser alterna (se retira con su motivo)', async () => {
  const item = await variante('Puente de zirconio · EJEMPLO');
  const [propuesta, otra] = [await ruta('R-FIJA-001'), await ruta('R-FIJA-002')];
  const alternaId = await alternaVigente(item, otra.id);
  const fija = await linea('fija');
  let a = (await ruteo(item)).assignment;
  assert.equal(a.route.id, propuesta.id);
  let r = await http.post(S.coordinador, `/api/v1/produccion/ruteo/${item}`, {expected_revision: a.revision, line_id: fija.id, route_id: otra.id});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const fila = await one('SELECT retired_at IS NOT NULL AS retirada,retire_reason FROM catalog_item_route_alternates WHERE laboratory_id=$1 AND id=$2', [lab, alternaId]);
  assert.deepEqual([fila.retirada, fila.retire_reason], [true, 'Pasó a ser la ruta propuesta del catálogo']);
  assert.deepEqual((await ruteo(item)).alternates, []);
  // Se restaura la propuesta original para no alterar otras pruebas.
  a = (await ruteo(item)).assignment;
  r = await http.post(S.coordinador, `/api/v1/produccion/ruteo/${item}`, {expected_revision: a.revision, line_id: fija.id, route_id: propuesta.id});
  assert.equal(r.status, 200, JSON.stringify(r.body));
});
