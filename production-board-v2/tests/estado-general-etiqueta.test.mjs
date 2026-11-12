import {test} from 'node:test';
import assert from 'node:assert/strict';
import {etiquetaConDevuelta} from '../apps/web/src/lib/estadoOrden.js';

// Hallazgo 11 de la revisión de coordinador (2026-11-12): tras devolver una orden, la lista decía «En revisión».
test('la etiqueta de estado dice «Devuelta» para una orden devuelta y conserva las demás', () => {
  assert.equal(etiquetaConDevuelta({estadoGeneral: 'en-revision', reviewStatus: 'requiere_correccion'}, 'En revisión'), 'Devuelta');
  assert.equal(etiquetaConDevuelta({estadoGeneral: 'en-revision', reviewStatus: 'en_revision'}, 'En revisión'), 'En revisión');
  assert.equal(etiquetaConDevuelta({estadoGeneral: 'aprobada', reviewStatus: 'revisada_conforme'}, 'Aprobada'), 'Aprobada');
});
