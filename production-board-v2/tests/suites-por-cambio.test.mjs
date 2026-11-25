// Selector de suites de navegador por módulo tocado (dev/erp/suites-por-cambio.mjs, opción 3 del CI, 2026-11-24).
import test from 'node:test';
import assert from 'node:assert/strict';
import {seleccionar, manual, listarSuites, EN_CI_COMPLETO, HUMO, MAX_SUITES} from '../dev/erp/suites-por-cambio.mjs';

const P = a => `production-board-v2/${a}`;

test('solo documentación, migraciones o pruebas sin navegador: ninguna suite', () => {
  const r = seleccionar(['docs/RELEVO.md', P('docs/ERP-PENDIENTES.md'), P('apps/api/migrations/230_x.sql'), P('apps/api/test-erp/a.test.js'), P('tests/a.test.mjs')]);
  assert.deepEqual(r.suites, []); assert.deepEqual(r.partes, []); assert.equal(r.completo, null);
});

test('una suite cambiada se corre sola', () => {
  const r = seleccionar([P('tests/erp-recepcion.e2e.mjs'), P('tests/erp-bloques.e2e.mjs')]);
  assert.deepEqual(r.suites, ['erp-bloques', 'erp-recepcion']); assert.equal(r.partes.length, 1);
});

test('un componente de Inventarios suma las suites de Inventarios y no las de Finanzas', () => {
  const r = seleccionar([P('apps/web/src/components/inventarios/RecepcionPanel.jsx')]);
  assert.ok(r.suites.includes('erp-recepcion') && r.suites.includes('erp-conteo-ciego'));
  assert.ok(!r.suites.some(s => s.startsWith('erp-caja') || s.startsWith('captura-')));
  assert.equal(r.completo, null);
});

test('Captura: elige por palabra o componente y siempre el humo de Captura', () => {
  const r = seleccionar([P('apps/api/src/dominio/captura-impresion.js')]);
  for (const s of ['erp-captura-nativa', 'captura-s19-estados', 'captura-acuse-envio']) assert.ok(r.suites.includes(s), s);
  assert.ok(r.suites.length <= MAX_SUITES);
});

test('el núcleo no corre todo: suites cambiadas más humo y pide el CI completo', () => {
  const r = seleccionar([P('apps/web/src/App.jsx'), P('tests/erp-recepcion.e2e.mjs')]);
  assert.match(r.completo, /núcleo/);
  assert.deepEqual(r.suites, [...new Set([...HUMO, 'erp-recepcion'])].sort());
});

test('las partes reparten todas las suites sin repetir y con 12 como máximo', () => {
  const r = seleccionar([P('apps/api/src/modulos/tablero-ordenes.js'), P('apps/api/src/dominio/version-tablero.js')]);
  const juntas = r.partes.flatMap(p => p.suites.split(' '));
  assert.deepEqual([...juntas].sort(), r.suites);
  assert.ok(r.partes.every(p => p.suites.split(' ').length <= 12));
});

test('un componente de Configuración de Captura suma sus suites de Captura', () => {
  const r = seleccionar([P('apps/web/src/components/configuracion/ConceptosCapturaConfig.jsx'), P('apps/web/src/components/configuracion/PortalUsuarios.jsx')]);
  for (const s of ['captura-conceptos-config', 'captura-usuarios-portal']) assert.ok(r.suites.includes(s), s);
});

test('Captura sin palabra coincidente: erp-captura-*, respaldo y humo', () => {
  const r = seleccionar([P('apps/api/src/dominio/captura-comercial.js')]);
  for (const s of ['captura-ca161-acciones', 'captura-s2a-p1-p5', 'erp-captura-nativa', 'captura-s19-estados']) assert.ok(r.suites.includes(s), s);
  assert.equal(r.completo, null);
});

test('los guiones *-browser y configuracion-browser cuentan como suites', () => {
  assert.ok(listarSuites().includes('logistica-browser') && listarSuites().includes('configuracion-browser'));
  assert.deepEqual(seleccionar([P('tests/configuracion-browser/f1-roles.mjs')]).suites, ['configuracion-browser']);
  assert.ok(seleccionar([P('apps/web/src/components/logistica/Envios.jsx')]).suites.includes('logistica-browser'));
});

test('a mano: lista explícita, «no-erp» sin las del CI completo, y nombre inexistente rechazado', () => {
  assert.deepEqual(manual('erp-recepcion captura-ca174').suites, ['captura-ca174', 'erp-recepcion']);
  const r = manual('no-erp');
  assert.ok(r.suites.length > 0 && r.suites.every(s => !s.startsWith('erp-') && !EN_CI_COMPLETO.includes(s)));
  assert.ok(r.partes.every(p => p.suites.split(' ').length <= 12));
  assert.throws(() => manual('no-existe-xyz'), /no-existe-xyz/);
});

test('logistica-acciones-browser corre dentro de logistica-browser; dentistas-recorrido.browser es suite', () => {
  assert.ok(!listarSuites().includes('logistica-acciones-browser'));
  assert.ok(listarSuites().includes('dentistas-recorrido.browser'));
  assert.deepEqual(seleccionar([P('tests/logistica-acciones-browser.mjs')]).suites, ['logistica-browser']);
  assert.ok(manual('no-erp').suites.includes('dentistas-recorrido.browser'));
});
