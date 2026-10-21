import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  digitoVerificador, codigoCortoUnidad, codigoBarrasUnidad, codigoBarrasGafete, leerCodigoEscaneo,
} from '../shared/produccion-codigo.mjs';

// Códigos de la etiqueta de la UP y del gafete (hoja de ruta, pasos 2 y 3). Mismo módulo en la rama de escaneo y en la de
// etiqueta: si cambia, cambia en las dos. Datos sintéticos.
test('dígito verificador Luhn y código corto', () => {
  assert.equal(digitoVerificador('7992739871'), 3);
  assert.equal(codigoCortoUnidad('48213'), '48213-3');
  assert.equal(codigoCortoUnidad(1), '1-8');
  assert.equal(codigoCortoUnidad('7992739871'), '7992739871-3');
  for (const malo of ['0', '012', '', 'abc', '-1', '1.5', '1234567890123456789']) {
    assert.throws(() => digitoVerificador(malo), TypeError, malo);
  }
});

test('códigos de barras de UP y gafete', () => {
  assert.equal(codigoBarrasUnidad('48213'), 'UP-48213');
  assert.throws(() => codigoBarrasUnidad('0'), TypeError);
  assert.equal(codigoBarrasGafete('T-01'), 'GAF-T-01');
  assert.throws(() => codigoBarrasGafete(''), TypeError);
  assert.throws(() => codigoBarrasGafete('-x'), TypeError);
  assert.throws(() => codigoBarrasGafete('a b'), TypeError);
});

test('lectura de lo escaneado o tecleado', () => {
  assert.deepEqual(leerCodigoEscaneo('48213-3'), { tipo: 'unidad', numero: '48213' });
  assert.deepEqual(leerCodigoEscaneo(' 1-8 '), { tipo: 'unidad', numero: '1' });
  assert.deepEqual(leerCodigoEscaneo('48213-4'), { tipo: 'invalido', motivo: 'digito' });
  assert.deepEqual(leerCodigoEscaneo('48213-3', { manual: true }), { tipo: 'unidad', numero: '48213' });
  assert.deepEqual(leerCodigoEscaneo('up-48213'), { tipo: 'unidad', numero: '48213' });
  assert.deepEqual(leerCodigoEscaneo('UP-48213', { manual: true }), { tipo: 'invalido', motivo: 'sin_digito' });
  assert.deepEqual(leerCodigoEscaneo('gaf-T01'), { tipo: 'gafete', codigoEmpleado: 'T01' });
  assert.deepEqual(leerCodigoEscaneo('GAF-'), { tipo: 'invalido' });
  for (const malo of ['0-0', 'UP-0', 'UP-', '48213', 'ORD-1', '', null, undefined]) {
    assert.deepEqual(leerCodigoEscaneo(malo), { tipo: 'invalido' }, String(malo));
  }
});
