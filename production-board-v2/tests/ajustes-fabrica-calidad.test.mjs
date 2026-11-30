// CX-04 (PRO-02 opción B, David, 2026-11-28): la instalación carga Calidad estricta y el valor es válido para su ámbito.
import test from 'node:test';
import assert from 'node:assert/strict';
import {AJUSTES_DE_FABRICA, validarAjustesDeFabrica} from '../apps/api/src/ajustes-fabrica.js';

test('Calidad nace estricta: material incompleto bloquea y la causa es obligatoria', () => {
  assert.deepEqual(AJUSTES_DE_FABRICA['calidad.no_conformidades'], {exigir_causa: true, retrabajo_regresa_a_estacion: true, materiales_incompletos: 'bloquear'});
  validarAjustesDeFabrica();
});
