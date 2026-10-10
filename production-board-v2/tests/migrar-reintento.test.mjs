// El migrador de la línea de comandos reintenta solo el choque de dos migradores del mismo clúster al cambiar el rol del
// runtime («tuple concurrently updated», XX000): la transacción perdedora ya se revirtió entera. Cualquier otro error sale tal
// cual. Prueba pura: el migrador y la espera se sustituyen; no abre conexiones.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {migrarConReintento} from '../apps/api/src/migrate.js';

const CONFIG = {db: {password: 'x'}};
const choque = () => Object.assign(new Error('tuple concurrently updated'), {code: 'XX000'});
const sinEspera = async () => {};

test('reintenta el choque de migradores y termina cuando el siguiente intento pasa', async () => {
  let llamadas = 0;
  const original = console.error; console.error = () => {};
  try {
    await migrarConReintento(CONFIG, {espera: sinEspera, ejecutar: async () => {llamadas++; if (llamadas < 3) throw choque();}});
  } finally {console.error = original;}
  assert.equal(llamadas, 3);
});

test('no reintenta otros errores ni pasa del tope de intentos', async () => {
  let llamadas = 0;
  await assert.rejects(migrarConReintento(CONFIG, {espera: sinEspera, ejecutar: async () => {llamadas++; throw Object.assign(new Error('PERMISOS_INCOMPATIBLES'), {code: 'P0001'});}}),
    /PERMISOS_INCOMPATIBLES/);
  assert.equal(llamadas, 1, 'un error distinto sale al primer intento');
  llamadas = 0;
  const original = console.error; console.error = () => {};
  try {
    await assert.rejects(migrarConReintento(CONFIG, {intentos: 3, espera: sinEspera, ejecutar: async () => {llamadas++; throw choque();}}), /tuple concurrently updated/);
  } finally {console.error = original;}
  assert.equal(llamadas, 3, 'con el choque persistente, se rinde al tope');
});
