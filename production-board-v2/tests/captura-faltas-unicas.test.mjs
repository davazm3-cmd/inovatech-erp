import test from 'node:test';
import assert from 'node:assert/strict';
import {unirFaltasCaptura} from '../apps/web/src/components/captura/faltas-captura.mjs';
// David, 2026-12-08: «Revisa antes de guardar» no repite una falta con dos redacciones.
test('piezas, concepto y dentista no se repiten aunque vengan con otras palabras', () => {
 const avisos = ['Trabajo 1: elige el concepto principal.', 'Trabajo 1: marca sus piezas en el odontograma.', 'Elige el dentista solicitante.'];
 const errores = ['Selecciona el dentista solicitante.', 'Selecciona el concepto principal del trabajo 1.', 'Marca al menos un diente en el trabajo 1.', 'Escribe el nombre o referencia del paciente.'];
 assert.deepEqual(unirFaltasCaptura(avisos, errores), [...avisos, 'Escribe el nombre o referencia del paciente.']);
});
test('la misma falta de otro trabajo sí se conserva y un texto repetido se une', () => {
 assert.deepEqual(unirFaltasCaptura(['Marca al menos un diente en el trabajo 1.'], ['Marca al menos un diente en el trabajo 2.', 'Marca al menos un diente en el trabajo 2.', 'A', 'A']),
  ['Marca al menos un diente en el trabajo 1.', 'Marca al menos un diente en el trabajo 2.', 'A']);
});
import {faltaTonoDeGuiaCaptura} from '../apps/web/src/components/captura/faltas-captura.mjs';
// David, 2026-12-08: guía elegida exige tono; sin guía no se exige color (R-58).
test('una guía sin tono es falta; sin guía, con tono u «Otro» no lo es', () => {
 const guias = [{id: 'g1', label: 'Vita'}];
 assert.equal(faltaTonoDeGuiaCaptura({shade: {guide: 'g1', tone: ''}}, guias), 'Elige un tono de la guía Vita o quita la guía.');
 assert.equal(faltaTonoDeGuiaCaptura({shade: {guide: 'g1'}}, []), 'Elige un tono de la guía de color o quita la guía.');
 assert.equal(faltaTonoDeGuiaCaptura({shade: null}, guias), null);
 assert.equal(faltaTonoDeGuiaCaptura({}, guias), null);
 assert.equal(faltaTonoDeGuiaCaptura({shade: {guide: 'g1', tone: 'a2'}}, guias), null);
 assert.equal(faltaTonoDeGuiaCaptura({shade: {other: 'BL1'}}, guias), null);
});
test('Barras: el color de BAR-11 y el tono de la guía son una sola falta', () => {
 assert.deepEqual(unirFaltasCaptura(['Trabajo 1: elige el color en el colorímetro.'], ['Trabajo 1: elige un tono de la guía Vita o quita la guía.']), ['Trabajo 1: elige el color en el colorímetro.']);
 assert.equal(unirFaltasCaptura(['Trabajo 1: elige el color en el colorímetro.'], ['Trabajo 2: elige un tono de la guía Vita o quita la guía.']).length, 2);
});
