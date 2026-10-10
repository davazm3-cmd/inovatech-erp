import assert from 'node:assert/strict';
import { test } from 'node:test';
import { errorCantidadTrabajo as api, validarCantidadTrabajo, workQuantity } from '../apps/api/src/contracts.js';
import { errorCantidadTrabajo as web, CANTIDAD_TRABAJO_PATRON } from '../apps/web/src/lib/cantidadTrabajo.js';

// AUD-01 (David, 2026-10-06; H-04): la cantidad de un trabajo admite como máximo dos decimales y hasta 8 enteros, mayor que cero.
// La API (captura y corrección) y la web aplican la misma regla: esta prueba exige que coincidan valor por valor.
const VALIDAS = ['1', '2', '1.5', '0.25', '1.0', '1.00', '0.01', '12', '99999999', '99999999.99', '10.5'];
const INVALIDAS = ['0', '0.0', '0.00', '1.001', '0.255', '2.555', '123456789', '123456789.5', '100000000', '0.001'];
const FORMATO = ['', 'abc', '1e3', '-1', '01', '1.', '.5', '1,5', ' 1', '1 ', '+1', 'Infinity', 'NaN'];

test('la API y la web aceptan y rechazan exactamente las mismas cantidades, con el mismo motivo', () => {
  for (const v of [...VALIDAS, ...INVALIDAS, ...FORMATO]) assert.equal(web(v), api(v), JSON.stringify(v));
  for (const v of VALIDAS) assert.equal(api(v), null, v);
  for (const v of INVALIDAS) assert.ok(api(v), v);
  for (const v of FORMATO) assert.ok(api(v), JSON.stringify(v));
  for (const v of [undefined, null, 1, 1.5]) assert.equal(web(v), api(v));
  assert.match(api('1.001'), /dos decimales|2 decimales/);
  assert.match(api('123456789'), /8 enteros/);
  assert.match(api('0'), /mayor que cero/);
});

test('el cuerpo solo exige un número decimal sin signo (400); escala, rango y cero se deciden después con 422', () => {
  for (const v of [...VALIDAS, ...INVALIDAS]) assert.ok(workQuantity.safeParse(v).success, v);
  for (const v of FORMATO) assert.ok(!workQuantity.safeParse(v).success, JSON.stringify(v));
  assert.throws(() => validarCantidadTrabajo('1.001', 'trabajo 2'), (e) => e.status === 422 && e.code === 'CANTIDAD_INVALIDA' && /trabajo 2/.test(e.message));
  assert.equal(validarCantidadTrabajo('2.5', 'trabajo 1'), '2.5');
});

test('el patrón del formulario (anclado como lo hace el navegador) admite el mismo formato que la regla, salvo el cero, que se avisa al enviar', () => {
  const patron = new RegExp(`^(?:${CANTIDAD_TRABAJO_PATRON})$`, 'v');
  for (const v of VALIDAS) assert.ok(patron.test(v), v);
  for (const v of ['1.001', '123456789', ...FORMATO]) assert.ok(!patron.test(v), JSON.stringify(v));
  for (const v of ['0', '0.0', '0.00']) assert.ok(patron.test(v) && web(v), v);
});
