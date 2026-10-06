// Aviso informativo de tope de crédito en la revisión (apps/web/src/lib/credito.js): prueba de unidad sin pilas (entra en
// `npm test`). Regla documentada en docs/ERP-PENDIENTES.md (IMP-05): con `avisar_tope_credito` activo, avisa cuando el
// saldo del cliente más el importe de la orden supera su límite; sin saldo o límite (sin permiso de economía) no avisa.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { centavos, evaluarTopeCredito } from '../apps/web/src/lib/credito.js';

test('avisa cuando saldo + importe supera el límite, con los importes en texto de dos decimales', () => {
  assert.deepEqual(evaluarTopeCredito({ avisar: true, saldo: '1000.00', limite: '1200.00', importe: '500.00' }),
    { saldo: '1000.00', importe: '500.00', total: '1500.00', limite: '1200.00', exceso: '300.00' });
});

test('no avisa con el ajuste apagado o ausente: el ajuste tiene efecto real', () => {
  for (const avisar of [false, undefined, null, 'true']) {
    assert.equal(evaluarTopeCredito({ avisar, saldo: '1000.00', limite: '1200.00', importe: '500.00' }), null, String(avisar));
  }
});

test('sin saldo o sin límite (usuario sin economía, o cliente sin límite) no avisa', () => {
  assert.equal(evaluarTopeCredito({ avisar: true, saldo: undefined, limite: undefined, importe: '500.00' }), null);
  assert.equal(evaluarTopeCredito({ avisar: true, saldo: '1000.00', limite: null, importe: '500.00' }), null);
  assert.equal(evaluarTopeCredito({ avisar: true, saldo: null, limite: '1200.00', importe: '500.00' }), null);
});

test('«supera» es estrictamente mayor (como «excede límite» de Finanzas) y la suma es exacta, sin coma flotante', () => {
  assert.equal(evaluarTopeCredito({ avisar: true, saldo: '1000.00', limite: '1200.00', importe: '200.00' }), null, 'igual al límite: no avisa');
  assert.equal(evaluarTopeCredito({ avisar: true, saldo: '0.1', limite: '0.30', importe: '0.2' }), null, '0.1 + 0.2 = 0.30 exacto');
  assert.equal(evaluarTopeCredito({ avisar: true, saldo: '0.1', limite: '0.29', importe: '0.2' }).exceso, '0.01');
});

test('sin importe (faltan precios y no hay manual) compara solo el saldo; un importe ilegible cuenta como desconocido', () => {
  assert.equal(evaluarTopeCredito({ avisar: true, saldo: '1000.00', limite: '1200.00', importe: null }), null);
  assert.deepEqual(evaluarTopeCredito({ avisar: true, saldo: '1300.00', limite: '1200.00', importe: null }),
    { saldo: '1300.00', importe: null, total: '1300.00', limite: '1200.00', exceso: '100.00' });
  assert.equal(evaluarTopeCredito({ avisar: true, saldo: '1300.00', limite: '1200.00', importe: '12,5' }).importe, null);
});

test('centavos: texto decimal de numeric (hasta 4 decimales) a centavos enteros, redondeo mitad hacia arriba', () => {
  assert.equal(centavos('2160.00'), 216000n);
  assert.equal(centavos('100.0050'), 10001n);
  assert.equal(centavos('100.0049'), 10000n);
  assert.equal(centavos('-5.5'), -550n);
  assert.equal(centavos(''), null);
  assert.equal(centavos('1e3'), null);
});
