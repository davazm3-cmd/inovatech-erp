// Recolector de la auditoría (dev/erp/auditoria/recolectar.mjs, SPEC-AUDITORIA RAU-07). Sin red ni herramientas reales.
import test from 'node:test';
import assert from 'node:assert/strict';
import {cambios, compararSemgrep, dependabot, dependencias, ejecutar, integracion, moduloDe, MODULOS, preguntas, semgrep} from '../dev/erp/auditoria/recolectar.mjs';

const falso = r => () => ({codigo: 0, salida: '', error: '', fallo: null, ...r});
const ausente = falso({codigo: null, fallo: 'ENOENT'});

test('una herramienta ausente queda «no ejecutado» con su causa, nunca como «sin hallazgos»', () => {
  assert.deepEqual(semgrep(ausente), {estado: 'no ejecutado', causa: 'semgrep no está instalado'});
  assert.deepEqual(dependencias(ausente), {estado: 'no ejecutado', causa: 'npm no está instalado'});
  assert.deepEqual(dependabot({causa: 'gh no está instalado'}), {estado: 'no ejecutado', causa: 'gh no está instalado'});
  assert.deepEqual(integracion({causa: 'gh no está instalado'}, '2026-12-01'), {estado: 'no ejecutado', causa: 'gh no está instalado'});
  assert.equal(ejecutar('herramienta-que-no-existe', []).fallo, 'ENOENT');
});

test('npm audit: con vulnerabilidades sale con 1 y sí cuenta; sin respuesta del registro no se da por limpio', () => {
  const r = dependencias(falso({codigo: 1, salida: JSON.stringify({metadata: {vulnerabilities: {critical: 0, high: 1, moderate: 0, low: 0}},
    vulnerabilities: {x: {name: 'x', severity: 'high', isDirect: true, range: '<2'}}})}));
  assert.equal(r.alta, 1);
  assert.deepEqual(r.paquetes, [{paquete: 'x', gravedad: 'high', directa: true, rango: '<2'}]);
  assert.equal(dependencias(falso({codigo: 1, salida: '{"error":{"summary":"sin red"}}'})).causa, 'sin red');
});

const hallazgo = (line, regla = 'a.b.regla', path = 'x.js') => ({check_id: regla, path, start: {line, col: 1}});
test('Semgrep: mover una línea revisada no la vuelve nueva; cambiarla o repetirla sí', () => {
  const primera = compararSemgrep({results: [hallazgo(1)], errors: []}, {hallazgos: {}}, () => 'peligro(a)');
  assert.equal(primera.por_revisar.length, 1);
  const revisado = {hallazgos: {[primera.por_revisar[0].huella]: {veces: 1}}};
  assert.equal(compararSemgrep({results: [hallazgo(9)], errors: []}, revisado, () => '  peligro(a)').por_revisar.length, 0);
  assert.equal(compararSemgrep({results: [hallazgo(1)], errors: []}, revisado, () => 'peligro(b)').por_revisar.length, 1);
  assert.equal(compararSemgrep({results: [hallazgo(1), hallazgo(2)], errors: []}, revisado, () => 'peligro(a)').por_revisar.length, 1);
});

test('Semgrep: si no terminó, lo dice y no da por retirado lo que no vio', () => {
  const revisado = {hallazgos: {abc: {veces: 2}}};
  assert.equal(compararSemgrep({results: [], errors: []}, revisado, () => '').ya_no_aparecen, 2);
  const r = compararSemgrep({results: [], errors: [{type: 'Timeout', path: 'x.js', rule_id: 'a.regla'}]}, revisado, () => '');
  assert.equal(r.completo, false);
  assert.equal(r.ya_no_aparecen, null);
  assert.deepEqual(r.sin_terminar, [{tipo: 'Timeout', archivo: 'x.js', regla: 'regla'}]);
});

test('cada archivo cae en su módulo', () => {
  const v = 'production-board-v2/';
  for (const [ruta, modulo] of [
    [`${v}apps/api/src/modulos/captura-ordenes.js`, 'captura'], [`${v}apps/api/src/modulos/destajo.js`, 'nomina'],
    [`${v}apps/web/src/components/destajo/X.jsx`, 'nomina'], [`${v}apps/api/src/modulos/avisos.js`, 'avisos-archivos'],
    [`${v}apps/api/src/modulos/inventarios/recall.js`, 'inventarios'], [`${v}apps/web/src/pages/CuarentenaPage.jsx`, 'inventarios'],
    [`${v}apps/api/src/modulos/logistica/base.js`, 'logistica'], [`${v}apps/api/src/app.js`, 'plataforma'],
    [`${v}apps/api/migrations/268_devolucion_proveedor.sql`, 'migraciones'], [`${v}tests/estacion.test.mjs`, 'pruebas'],
    [`${v}docs/ERP-PRODUCCION.md`, 'documentos'], ['docs/specs/SPEC-AUDITORIA.md', 'documentos'], ['.github/workflows/ci.yml', 'herramientas'],
  ]) assert.equal(moduloDe(ruta), modulo, ruta);
  assert.ok(MODULOS.includes('plataforma'));
});

test('cambios: agrupa por módulo, y sin informe anterior es la línea base', () => {
  const r = cambios('a', 'b', falso({salida: 'M\0production-board-v2/apps/api/src/modulos/equipos.js\0A\0docs/nota con espacio.md\0'}));
  assert.equal(r.total, 2);
  assert.deepEqual(r.por_modulo.equipos, [{cambio: 'M', archivo: 'production-board-v2/apps/api/src/modulos/equipos.js'}]);
  assert.equal(r.por_modulo.documentos[0].archivo, 'docs/nota con espacio.md');
  assert.equal(cambios(null, 'b').linea_base, true);
  assert.equal(cambios('a', 'b', falso({codigo: 128, error: 'fatal: bad object'})).estado, 'no ejecutado');
});

test('CI: separa lo fallido de lo que pasó al repetirlo', () => {
  const corridas = [{id: 2, resultado: 'success', intento: 2}, {id: 1, resultado: 'failure', intento: 1}, {id: 3, resultado: 'cancelled', intento: 1}];
  const r = integracion({api: ruta => ({filas: ruta.includes('/jobs') ? [{trabajo: 'api'}] : corridas})}, '2026-12-01');
  assert.deepEqual(r.fallidas.map(x => [x.id, x.trabajos]), [[1, ['api']]]);
  assert.deepEqual(r.aprobadas_al_repetir.map(x => x.id), [2]);
});

test('preguntas: cuenta por área y prioridad, aparta entregas y decisiones de David, y avisa si el conteo no cuadra', () => {
  const texto = total => ['## 1. Arranque', '| id | Qué debe mandar el laboratorio | Dónde |', '|---|---|---|', '| ARR-04 | Precios | x |', '',
    '## 2. Captura', '### Abiertas para el laboratorio', '| id | Prioridad | Pregunta |', '|---|---|---|', '| PPT-1 | P2 | a |', '| PPT-3 | P1 | b |', '',
    '## Decide David (no va al laboratorio)', '### Pagos', '| id | Tema | Hoy |', '|---|---|---|', '| ARR-07 | CFDI | x |', '',
    '## Conteo final', '| Área | Abiertas | P1 |', '|---|---|---|', `| **Total** | **${total}** | **1** |`].join('\n');
  const r = preguntas(texto(2));
  assert.deepEqual([r.laboratorio, r.p1, r.entregas_pendientes, r.decide_david, r.conteo_coincide], [2, 1, 1, 1, true]);
  assert.deepEqual(r.decide_david_por_grupo, {Pagos: 1});
  assert.equal(preguntas(texto(5)).conteo_coincide, false);
  assert.equal(preguntas('# otro formato').estado, 'no ejecutado');
});
