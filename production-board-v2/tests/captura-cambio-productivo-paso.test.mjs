import test from 'node:test';
import assert from 'node:assert/strict';
import {siguientePasoNoIniciado} from '../apps/api/src/dominio/captura-cambio-productivo-paso.mjs';

const nodes = [1,2,3,4].map(ordinal => ({ordinal}));
test('aplica en el paso actual cuando todavía no inició', () => {
  assert.equal(siguientePasoNoIniciado({nodes,currentNode:2,startedAt:null,visitedNodes:[1],status:'en_flujo'})?.ordinal, 2);
});
test('espera al siguiente paso cuando el actual ya inició', () => {
  assert.equal(siguientePasoNoIniciado({nodes,currentNode:2,startedAt:'2026-10-12T10:00:00Z',visitedNodes:[1,2],status:'en_flujo'})?.ordinal, 3);
});
test('un regreso no vuelve a aplicar el cambio en pasos ya trabajados', () => {
  assert.equal(siguientePasoNoIniciado({nodes,currentNode:2,startedAt:null,visitedNodes:[1,2,3],status:'en_flujo'})?.ordinal, 4);
});
test('no cambia un trabajo sin paso futuro o ya cerrado', () => {
  assert.equal(siguientePasoNoIniciado({nodes,currentNode:4,startedAt:'2026-10-12T10:00:00Z',visitedNodes:[1,2,3,4],status:'en_flujo'}), null);
  assert.equal(siguientePasoNoIniciado({nodes,currentNode:2,startedAt:null,visitedNodes:[1],status:'lista'}), null);
});
