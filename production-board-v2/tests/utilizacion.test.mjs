import assert from 'node:assert/strict';
import { test } from 'node:test';
import { textoUtilizacion, sinCapacidad, TEXTO_SIN_CAPACIDAD } from '../apps/web/src/lib/utilizacion.js';

test('con capacidad 0 o sin configurar no se muestra porcentaje', () => {
  for (const total of [0, null, undefined, NaN, -1]) {
    assert.equal(sinCapacidad(total), true);
    assert.equal(textoUtilizacion(300, total), TEXTO_SIN_CAPACIDAD);
  }
});
test('con capacidad positiva se muestra el porcentaje', () => {
  assert.equal(textoUtilizacion(75, 16), '75%');
});
