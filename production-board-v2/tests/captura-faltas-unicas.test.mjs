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
