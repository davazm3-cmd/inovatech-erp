// «Actualizado hace…» de las listas de LIS-30 (foto de hasta 30 s): la edad se dice en segundos durante el primer minuto.
import test from 'node:test';
import assert from 'node:assert/strict';
import {segundosRelativos} from '../apps/web/src/lib/format.js';

test('segundosRelativos: momento bajo 5 s, segundos bajo un minuto y null desde el minuto', () => {
  const ahora = Date.parse('2026-11-26T12:00:00Z'), hace = s => new Date(ahora - s * 1000).toISOString();
  assert.equal(segundosRelativos(null, ahora), null);
  assert.equal(segundosRelativos(hace(0), ahora), 'hace un momento');
  assert.equal(segundosRelativos(hace(4), ahora), 'hace un momento');
  assert.equal(segundosRelativos(hace(5), ahora), 'hace 5 s');
  assert.equal(segundosRelativos(hace(30), ahora), 'hace 30 s');
  assert.equal(segundosRelativos(hace(59), ahora), 'hace 59 s');
  assert.equal(segundosRelativos(hace(60), ahora), null);
  // Un reloj del navegador atrasado respecto al servidor no da edades negativas.
  assert.equal(segundosRelativos(new Date(ahora + 3000).toISOString(), ahora), 'hace un momento');
});
