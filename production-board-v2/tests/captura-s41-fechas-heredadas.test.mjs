import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

// CA-121 / R-121: las pantallas heredadas fuera de Captura nombran las tres fechas de la orden con el término literal
// de la SPEC: «Fecha deseada», «Fecha de recepción» y «Fecha compromiso»; la deseada vacía se dice «Sin fecha».
const W = 'apps/web/src/';
const leer = (r) => readFileSync(W + r, 'utf8');

const ARCHIVOS = [
  'components/ordenes/OrdenesPage.jsx', 'components/ordenes/columnas.js', 'components/ordenes/impresion.js',
  'components/ordenes/OrdenesSinAvance.jsx', 'components/ordenes/AccionesOrden.jsx', 'components/ordenes/CorreccionOrden.jsx',
  'components/produccion/orden/Resumen.jsx', 'components/produccion/SlaEngine.jsx', 'components/flow/UnitTimelineSheet.jsx',
  'components/flow/DetalleUnidad.jsx', 'components/flow/PaginaUnidad.jsx',
  'components/flow/ContenidoProductivoUnidad.jsx', 'components/logistica/Tablero.jsx', 'components/logistica/Custodia.jsx',
  'components/logistica/ResumenLogistica.jsx', 'components/ordenes/OrdenesAutorizadas.jsx', 'lib/mensajesError.js',
];

test('CA-121: ninguna pantalla heredada usa un nombre viejo de la fecha deseada, de recepción o compromiso', () => {
  const prohibidos = [/Fecha solicitada/i, /Recepción declarada/, /recepción declarada/, /Fecha Compromiso/, /Fecha de entrega/i, /Fecha promesa/i];
  for (const a of ARCHIVOS) {
    const t = leer(a).split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
    for (const p of prohibidos) assert.doesNotMatch(t, p, `${a} usa ${p}`);
  }
});

test('CA-121: Órdenes, detalle e impresión exigen los términos literales', () => {
  const o = leer('components/ordenes/OrdenesPage.jsx');
  assert.match(o, />Fecha compromiso<\/TableHead>/);
  // B1 (2026-12-05): la fecha deseada pasa por el formato único; sin fecha sigue diciendo «Sin fecha».
  assert.match(o, /label="Fecha deseada" value=\{order\.requestedDueDate \? fecha\(order\.requestedDueDate\) : 'Sin fecha'\}/);
  assert.match(o, /label="Fecha de recepción"/);
  assert.match(o, /label="Fecha compromiso"/);
  assert.match(leer('components/ordenes/columnas.js'), /id: 'compromiso', label: 'Fecha compromiso'/);
  assert.match(leer('components/ordenes/impresion.js'), /'Ingreso', 'Fecha compromiso'/);
  assert.match(leer('components/ordenes/impresion.js'), /\['Fecha compromiso', /);
  const r = leer('components/produccion/orden/Resumen.jsx');
  assert.match(r, /label="Fecha deseada" value=\{d\.requested_due_date \? .+ : 'Sin fecha'\}/);
  assert.match(r, /label="Fecha compromiso"/);
  // El detalle de seguimiento de /ordenes (lo que quedó de la alta local retirada el 2026-10-18).
  assert.match(leer('components/ordenes/OrdenesAutorizadas.jsx'), /<dt>Fecha deseada<\/dt><dd>\{shownDetail\.header\.requested_due_date \? fecha\(shownDetail\.header\.requested_due_date\) : 'Sin fecha'\}/);
  assert.match(leer('lib/mensajesError.js'), /requested_due_date: 'Fecha deseada'/);
});

test('CA-121: tablero, logística y cambio de fechas usan «Fecha compromiso» y «Fecha de recepción»', () => {
  assert.match(leer('components/produccion/SlaEngine.jsx'), />Fecha compromiso<\/TableHead>/);
  // Detalle de la unidad (SPEC-PRODUCCION RP-14; sus secciones viven en DetalleUnidad.jsx): «Fecha compromiso» es la etiqueta de su dato en «Dónde va».
  assert.match(leer('components/flow/DetalleUnidad.jsx'), />Fecha compromiso<\/dt>/);
  // Logística (SPEC-LOGISTICA 2026-12-03): el Tablero sustituye al Centro y a «Flujo y Entregas»; dice «Fecha compromiso» en el
  // detalle de la tarjeta y en el aviso de vencida.
  const tablero = leer('components/logistica/Tablero.jsx');
  assert.match(tablero, /label="Fecha compromiso"/);
  assert.match(tablero, /Fecha compromiso \{fechaLab\(item\.committed_due_date\)\} vencida/);
  const f = leer('components/flow/ContenidoProductivoUnidad.jsx');
  assert.match(f, /Fecha de recepción: /);
  assert.match(f, /Fecha deseada de la orden: /);
  assert.match(f, /Fecha deseada del trabajo: /);
  const c = leer('components/ordenes/AccionesOrden.jsx');
  assert.match(c, />Fecha deseada<\/Label>/);
  assert.match(c, />Fecha de recepción \(hora local\)<\/Label>/);
});
