// Mecanismo `retira` de apps/api/src/runtime-privileges.js (migración 231) y validación de claves de los contratos
// PRIVILEGIOS. Sin base de datos.
import test from 'node:test';
import assert from 'node:assert/strict';
import {RUNTIME_PRIVILEGES_BY_MIGRATION, expectedRuntimePrivileges, validarClavesContrato, CLAVES_CONTRATO} from '../apps/api/src/runtime-privileges.js';

const colsDe = (e, tabla) => [...(e.columns.get(tabla)?.values() ?? [])].flatMap(s => [...s]);

test('con todas las migraciones, lo que borró la 231 ya no figura en los privilegios esperados', () => {
  const e = expectedRuntimePrivileges(Object.keys(RUNTIME_PRIVILEGES_BY_MIGRATION));
  assert.equal(e.table.has('customer_segments'), false);
  assert.equal(e.table.has('customer_segment_scopes'), false);
  assert.equal(e.columns.has('customer_segments'), false);
  assert.equal(e.columns.has('customer_segment_scopes'), false);
  assert.equal(colsDe(e, 'customer_profiles').includes('segment_id'), false);
  assert.equal(colsDe(e, 'dentist_profiles').includes('discount_pct'), false);
  // Lo que la 231 no borró se conserva.
  assert.ok(colsDe(e, 'customer_profiles').includes('status'));
});

test('sin la 231 aplicada, 021 y 108 siguen declarando lo que concedieron (retira no reescribe el pasado)', () => {
  const sin = Object.keys(RUNTIME_PRIVILEGES_BY_MIGRATION).filter(n => !n.startsWith('231_'));
  const e = expectedRuntimePrivileges(sin);
  assert.ok(e.table.has('customer_segments') || e.columns.has('customer_segments'));
  assert.ok(colsDe(e, 'dentist_profiles').includes('discount_pct'));
});

test('un contrato con una clave desconocida se rechaza con un error claro; `retira` es válida', () => {
  assert.ok(CLAVES_CONTRATO.includes('retira'));
  assert.doesNotThrow(() => validarClavesContrato({table: {t: ['SELECT']}, retira: {table: ['x']}}, 'prueba.js'));
  assert.throws(() => validarClavesContrato({retiras: {table: ['x']}}, '999_prueba.js'),
    /Contrato de privilegios inválido: 999_prueba\.js declara claves desconocidas \(retiras\)/);
});
