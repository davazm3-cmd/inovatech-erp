import {test} from 'node:test';
import assert from 'node:assert/strict';
import {politicaSegundoFactor, segundoFactorPresente, requiereSegundoFactor} from '../apps/api/src/security.js';

// AUD-18 / SEG-07: quién necesita segundo factor y cómo se reconoce en el token.
test('en producción el segundo factor se exige siempre; en desarrollo solo si se pide', () => {
  assert.equal(politicaSegundoFactor({environment: 'produccion'}).exigir, true);
  assert.equal(politicaSegundoFactor({environment: 'produccion', segundoFactor: {exigir: false}}).exigir, true, 'no se apaga en producción');
  assert.equal(politicaSegundoFactor({environment: 'desarrollo'}).exigir, false);
  assert.equal(politicaSegundoFactor({environment: 'desarrollo', segundoFactor: {exigir: true}}).exigir, true);
});

test('amr (RFC 8176) o un acr configurado acreditan el segundo factor; la contraseña sola no', () => {
  const p = politicaSegundoFactor({environment: 'produccion'});
  assert.equal(segundoFactorPresente({amr: ['pwd']}, p), false);
  assert.equal(segundoFactorPresente({acr: '1'}, p), false);
  assert.equal(segundoFactorPresente({amr: ['pwd', 'otp']}, p), true);
  assert.equal(segundoFactorPresente({amr: ['mfa']}, p), true);
  assert.equal(segundoFactorPresente({amr: 'otp'}, p), false, 'amr debe ser una lista');
  const conAcr = politicaSegundoFactor({environment: 'produccion', segundoFactor: {acr: ['mfa'], amr: []}});
  assert.equal(segundoFactorPresente({acr: 'mfa'}, conAcr), true);
  assert.equal(segundoFactorPresente({amr: ['otp']}, conAcr), false, 'con amr vacío solo cuenta el acr');
});

test('lo exigen Administración y quien ve dinero o costos; el resto entra con contraseña', () => {
  for (const p of ['configuracion.usuarios', 'configuracion.gestionar', 'nomina.leer', 'destajo.leer', 'inventario.costos', 'finanzas.leer', 'ordenes.economia', 'logistica.caja']) {
    assert.equal(requiereSegundoFactor(['ordenes.leer', p]), true, p);
  }
  assert.equal(requiereSegundoFactor(['ordenes.leer', 'produccion.operar', 'calidad.leer', 'inventario.leer', 'auditoria.leer']), false);
});
