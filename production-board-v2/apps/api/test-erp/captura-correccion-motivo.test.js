import test from 'node:test';
import assert from 'node:assert/strict';
import {motivoCorreccionOrden} from '../src/modulos/correccion-ordenes.js';
import {parse} from '../src/contracts.js';

test('R-220: corregirOrden acepta 500 puntos de código y rechaza 501 con campo y límite', () => {
  const limite = '😀'.repeat(500);
  assert.equal(parse(motivoCorreccionOrden, `  ${limite}  `), limite);
  assert.throws(() => parse(motivoCorreccionOrden, `${limite}😀`), error => {
    assert.equal(error.status, 400);
    assert.equal(error.subcode, 'TEXTO_DEMASIADO_LARGO');
    assert.match(error.message, /500 caracteres/);
    assert.match(error.message, /501/);
    return true;
  });
});
