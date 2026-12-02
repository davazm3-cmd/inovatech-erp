// D4 (David, 2026-11-27): el estado interno «inactivo» del cliente se muestra «Baja». La clave NO cambia: la fijan el CHECK
// de customer_profiles.status, los ajustes clientes.estados y clientes.transiciones y la API. Sin base de datos.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {CLINICA_ESTADO, CLINICA_ESTADO_ORDER} from '../apps/web/src/components/dentistas/catalogos.js';
import {AJUSTES_DE_FABRICA} from '../apps/api/src/ajustes-fabrica.js';

test('catálogo web de Dentistas: la clave interna sigue siendo «inactivo» y su etiqueta es «Baja»', () => {
  assert.equal(CLINICA_ESTADO.inactivo.label, 'Baja');
  assert.ok(CLINICA_ESTADO_ORDER.includes('inactivo'));
  assert.equal(Object.keys(CLINICA_ESTADO).includes('baja'), false, 'no hay una clave «baja»');
  assert.deepEqual(Object.keys(CLINICA_ESTADO).sort(), ['activo', 'inactivo', 'prospecto', 'suspendido']);
});

test('Configuración (estructura.js): los formularios de estados rotulan «inactivo» como «Baja»', async () => {
  const fuente = await readFile(new URL('../apps/web/src/components/configuracion/estructura.js', import.meta.url), 'utf8');
  assert.ok((fuente.match(/\['inactivo', 'Baja'\]/g) ?? []).length >= 2, 'estados y transiciones usan [\'inactivo\', \'Baja\']');
  assert.doesNotMatch(fuente, /\['inactivo', 'Inactiv[oa]'\]/);
});

test('ajustes de fábrica: la clave interna es «inactivo» en estados y transiciones', () => {
  assert.ok('inactivo' in AJUSTES_DE_FABRICA['clientes.estados']);
  assert.equal('baja' in AJUSTES_DE_FABRICA['clientes.estados'], false);
  assert.ok(AJUSTES_DE_FABRICA['clientes.transiciones'].transiciones.activo.includes('inactivo'));
});
