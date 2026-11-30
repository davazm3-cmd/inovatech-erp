// CX-04 (David, 2026-11-30): «Regresar a estación…» solo se ofrece con produccion.supervisar (además de operar).
import test from 'node:test';
import assert from 'node:assert/strict';
import {puedeRegresar} from '../apps/web/src/components/flow/accionesUnidad.js';

const unit = {nodeOrdinal: 3, status: 'en_flujo', nodes: [{ordinal: 1}, {ordinal: 2}, {ordinal: 3}, {ordinal: 4}]};
const conPermisos = (...ps) => (...req) => req.some((p) => ps.includes(p));

test('el técnico (operar sin supervisar) no ve «Regresar a estación…»', () => {
  assert.equal(puedeRegresar(unit, conPermisos('produccion.operar')), false);
});
test('coordinación (operar y supervisar) sí lo ve', () => {
  assert.equal(puedeRegresar(unit, conPermisos('produccion.operar', 'produccion.supervisar')), true);
});
test('supervisar sin operar tampoco; sin pasos anteriores o lista no hay regreso', () => {
  assert.equal(puedeRegresar(unit, conPermisos('produccion.supervisar')), false);
  const todos = conPermisos('produccion.operar', 'produccion.supervisar');
  assert.equal(puedeRegresar({...unit, nodeOrdinal: 1}, todos), false);
  assert.equal(puedeRegresar({...unit, status: 'lista'}, todos), false);
});
