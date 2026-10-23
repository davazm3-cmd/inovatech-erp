import {test} from 'node:test';
import assert from 'node:assert/strict';
import {crearMotorFlujo} from '../shared/flujo/motor.js';
import {aplicarTiempos} from '../apps/api/src/dominio/tiempos.js';

// Tiempos de producción por paso y por producto (187): minutos efectivos en la estructura, clave «ruta@versión#producto» en
// el motor y «estimación incompleta». Datos sintéticos, sin DB.
const context = () => ({STATIONS: [{id: 's', label: 'Estación · SINTÉTICO', kind: 'produccion'}, {id: 't', label: 'Calidad', kind: 'calidad'}],
  STATION_FLOW: {s: {procesoMin: 60, waitBaseH: 0, capacityUnitsDay: 100}, t: {procesoMin: 30, waitBaseH: 0, capacityUnitsDay: 50}},
  FLOW_NOW_ISO: '2026-10-11T09:00:00Z', PLAZOS: {jornadaH: 12, umbralRiesgoH: 4, diasHabiles: 5}, FLOW_HISTORY: [], FLOW_EVENT_LABELS: {},
  FLOW_COSTS: {disponible: false}, RESTRICCIONES: {}, CAPACITY_FORECAST: [], FORECAST_ACCURACY: [], FORECAST_ESTADO: 'sin_permiso', CONSTRAINT_ACTIONS: {},
  timezone: 'UTC', finDeDia: d => Date.parse(d + 'T23:59:59Z')});
const unit = (id, item) => ({unit_id: id, code: id, order_id: 'orden', work_name: 'Trabajo · SINTÉTICO', quantity: '1', unit: 'pieza', catalog_item_id: item,
  route_code: 'r', route_version: 1, node_ordinal: 1, nodes_total: 2, station_code: 's', station_kind: 'produccion', line_code: 'fija',
  submitted_at: '2026-10-10T09:00:00Z', created_at: '2026-10-10T09:00:00Z', entered_at: '2026-10-11T09:00:00Z', started_at: null, delivered_at: null,
  committed_due_date: '2026-10-20', priority: 'normal', status: 'en_flujo', quality_status: null,
  reworks_open: 0, reworks_total: 0, returns_count: 0, ncs_open: 0, evidence_count: 0, revision: '1'});

test('estructura: el juego guardado manda, el día vale una jornada y sin juego quedan los minutos del nodo', () => {
  const routes = [
    {id: 'ra', nodes: [{node_code: 'a', estimated_minutes: 30}, {node_code: 'b', estimated_minutes: 30}, {node_code: 'c', estimated_minutes: 30}]},
    {id: 'rb', nodes: [{node_code: 'a', estimated_minutes: 45}, {node_code: 'b', estimated_minutes: 0}, {node_code: 'c', estimated_minutes: null}]},
  ];
  const tiempos = {
    rutas: {ra: {revision: '1', steps: {a: {min_value: '10', min_unit: 'min', max_value: '15', max_unit: 'min'}, b: {max_value: '1', max_unit: 'dia', depends: true}}}},
    productos: {ra: {item1: {revision: '1', steps: {b: {max_value: '2', max_unit: 'h'}, c: {depends: true}}}, item2: {revision: '1', steps: {}}}},
  };
  const productos = aplicarTiempos(routes, tiempos, 12);
  assert.deepEqual(routes[0].nodes.map(n => [n.estimated_minutes, n.time_missing]), [[15, false], [720, false], [null, true]]);
  assert.deepEqual(routes[1].nodes.map(n => [n.estimated_minutes, n.time_missing]), [[45, false], [0, true], [null, true]]);
  assert.deepEqual(productos, [{route_id: 'ra', catalog_item_id: 'item1', steps: {b: 120, c: null}}], 'un juego vacío no agrega clave');
  const sinJornada = [{id: 'ra', nodes: [{node_code: 'b', estimated_minutes: 30}]}];
  aplicarTiempos(sinJornada, tiempos, null);
  assert.deepEqual([sinJornada[0].nodes[0].estimated_minutes, sinJornada[0].nodes[0].time_missing], [null, true], 'días sin jornada: sin tiempo');
});

test('motor: la clave del producto va antes que la de la ruta y marca la estimación incompleta', () => {
  const motor = crearMotorFlujo(context());
  const ruta = [{ordinal: 1, node_code: 'a', station_code: 's', estimated_minutes: 120, time_missing: false},
    {ordinal: 2, node_code: 'b', station_code: 't', estimated_minutes: null, time_missing: true}];
  const producto = [{...ruta[0], estimated_minutes: 240}, {...ruta[1], estimated_minutes: 60, time_missing: false}];
  const units = motor.deriveProductionUnits({apiUnits: [unit('up1', 'item1'), unit('up2', 'otro')], rutas: {'r@1': ruta, 'r@1#item1': producto},
    pending: [{order_id: 'orden', folio: 'ORD-SINTETICA', position: 1, work_name: 'Trabajo', catalog_item_id: 'item1', submitted_at: '2026-10-10T09:00:00Z',
      committed_due_date: '2026-10-20', priority: 'normal', review_status: 'en_revision'},
    {order_id: 'orden', folio: 'ORD-SINTETICA', position: 2, work_name: 'Trabajo', catalog_item_id: 'otro', submitted_at: '2026-10-10T09:00:00Z',
      committed_due_date: '2026-10-20', priority: 'normal', review_status: 'en_revision'}],
    routing: {item1: {key: 'r@1', line_code: 'fija'}, otro: {key: 'r@1', line_code: 'fija'}}});
  const [conProducto, deRuta, pendProducto, pendRuta] = units;
  assert.equal(conProducto.capacidadRestanteMin, 300, 'tiempos propios del producto');
  assert.equal(conProducto.estimacionIncompleta, false);
  assert.equal(deRuta.capacidadRestanteMin, 150, 'sin tiempo en el paso: estándar de la estación (30 min)');
  assert.equal(deRuta.estimacionIncompleta, true);
  assert.equal(pendProducto.capacidadRestanteMin, 300);
  assert.equal(pendProducto.estimacionIncompleta, false);
  assert.equal(pendRuta.estimacionIncompleta, true);
});
