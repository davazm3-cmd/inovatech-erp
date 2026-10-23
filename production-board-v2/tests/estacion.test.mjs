import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  esBuena, esGafeteManual, horaLectura, lecturasVisibles, revisarManual, textoLectura, tonoDe,
} from '../apps/web/src/components/produccion/estacion.mjs';

// Lógica de la pantalla de la tablet de estación (hoja de ruta, paso 4). Datos sintéticos.
test('lecturas visibles: sin duplicadas y como máximo cinco', () => {
  const scans = ['inicio', 'duplicada', 'salida', 'rechazo', 'gafete', 'duplicada', 'inicio', 'salida', 'rechazo']
    .map((result, i) => ({ result, at: `t${i}` }));
  const visibles = lecturasVisibles(scans);
  assert.equal(visibles.length, 5);
  assert.ok(visibles.every((s) => s.result !== 'duplicada'));
  assert.deepEqual(visibles.map((s) => s.at), ['t0', 't2', 't3', 't4', 't6']);
  assert.deepEqual(lecturasVisibles(), []);
});

test('color y tono por resultado', () => {
  assert.deepEqual(['inicio', 'salida', 'gafete', 'rechazo', 'duplicada'].map(esBuena), [true, true, true, false, false]);
  assert.equal(tonoDe('inicio'), 'corto');
  assert.equal(tonoDe('gafete'), 'corto');
  assert.equal(tonoDe('salida'), 'doble');
  assert.equal(tonoDe('rechazo'), 'error');
  assert.equal(tonoDe('duplicada'), null);
});

test('texto de cada lectura', () => {
  assert.equal(textoLectura({ result: 'inicio', unit_code: 'UP-12' }), 'Inicio · UP-12');
  assert.equal(textoLectura({ result: 'salida', unit_code: 'UP-12' }), 'Salida · UP-12');
  assert.equal(textoLectura({ result: 'gafete', technician: 'Técnico Uno' }), 'Gafete · Técnico Uno');
  assert.equal(textoLectura({ result: 'rechazo', unit_code: 'UP-12', reason: 'Libera la espera primero.' }), 'UP-12 · Libera la espera primero.');
  assert.equal(textoLectura({ result: 'rechazo', reason: 'Código no reconocido.' }), 'Código no reconocido.');
  assert.equal(textoLectura({ result: 'duplicada' }), 'Lectura repetida');
});

test('hora de la lectura desde el texto de PostgreSQL', () => {
  const esperado = new Date('2026-10-21T10:05:07.123+00:00').toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  assert.equal(horaLectura('2026-10-21 10:05:07.123+00'), esperado);
  assert.equal(horaLectura('2026-10-21T10:05:07.123Z'), esperado);
  assert.equal(horaLectura(null), '');
  assert.equal(horaLectura('no es fecha'), '');
});

test('captura manual: unidad, gafete con PIN y rechazos', () => {
  assert.deepEqual(revisarManual(' 1-8 ', ''), { ok: true, tipo: 'unidad', resumen: 'Registrar la UP 1-8 en esta estación.' });
  assert.deepEqual(revisarManual('1-7', ''), { ok: false, motivo: 'El dígito verificador no coincide.' });
  assert.deepEqual(revisarManual('UP-1', ''), { ok: false, motivo: 'Escriba el código corto impreso en la etiqueta (número, guion y dígito).' });
  assert.deepEqual(revisarManual('48213', ''), { ok: false, motivo: 'Código no reconocido.' });
  assert.equal(revisarManual('GAF-T01', '').ok, false);
  assert.equal(revisarManual('GAF-T01', '123').ok, false);
  assert.equal(revisarManual('GAF-T01', '12a4').ok, false);
  assert.deepEqual(revisarManual('GAF-T01', '1234'), { ok: true, tipo: 'gafete', resumen: 'Identificarse con el gafete T01.' });
  assert.equal(esGafeteManual('gaf-T01'), true);
  assert.equal(esGafeteManual('1-8'), false);
});
