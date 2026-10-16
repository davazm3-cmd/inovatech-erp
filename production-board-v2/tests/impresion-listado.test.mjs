import assert from 'node:assert/strict';
import { test, before, after } from 'node:test';
import { createServer } from 'vite';

// AUD-24 (David, 2026-10-06; R6 de la revisión de la etapa 3; TRV-05 y CLI-05): «Imprimir / PDF» del listado de órdenes lleva la
// columna Paciente solo con `ordenes.exportar_pacientes`, como el CSV del servidor (H-06, aprobacion-costos.test.js). La hoja de
// una orden (imprimirOrden) no cambia. Prueba sin base: carga apps/web/src/components/ordenes/impresion.js con Vite (alias @/),
// prueba la función pura del listado y, con una ventana simulada, lo que cada impresión escribe. Datos sintéticos.
let vite, imp;
before(async () => {
  vite = await createServer({ root: 'apps/web', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error' });
  imp = await vite.ssrLoadModule('/src/components/ordenes/impresion.js');
});
after(async () => { delete globalThis.window; await vite?.close(); });

const ORDENES = [
  { code: 'ORD-9001', patient: 'Paciente Uno · SINTÉTICO', doctor: 'Dra. Ejemplo · SINTÉTICA', customerName: 'Clínica Ejemplo · SINTÉTICA', work: 'Corona de zirconio × 1',
    estadoGeneral: 'en-proceso', fecha: '2026-10-01', committedDueDate: '2026-10-08', monto: '2400.00', saldo: '1200.00' },
  { code: 'ORD-9002', patient: 'Paciente <Dos> & Cía · SINTÉTICO', doctor: 'Dr. Ejemplo · SINTÉTICO', customerName: null, work: 'Guarda oclusal × 2',
    estadoGeneral: 'aprobada', fecha: '2026-10-02', committedDueDate: null, monto: null, saldo: null },
];
const BASE = ['Folio', 'Dentista', 'Cliente', 'Trabajos', 'Estado', 'Ingreso', 'Fecha compromiso'];
const columnas = (html) => [...html.matchAll(/<th>([^<]*)<\/th>/g)].map((m) => m[1]);
const filas = (html) => [...html.matchAll(/<tr>((?:<td>[^]*?<\/td>)+)<\/tr>/g)].map((m) => [...m[1].matchAll(/<td>([^]*?)<\/td>/g)].map((c) => c[1]));
const sinPaciente = (html) => !/Paciente Uno|Paciente &lt;Dos&gt;|Paciente <Dos>/.test(html);

test('sin ordenes.exportar_pacientes el listado sale sin la columna Paciente y sin ningún nombre de paciente', () => {
  const html = imp.htmlListado(ORDENES, { economia: false, pacientes: false, titulo: 'Todas' });
  assert.deepEqual(columnas(html), BASE);
  assert.ok(sinPaciente(html), html);
  assert.deepEqual(filas(html).map((f) => f.length), [BASE.length, BASE.length], 'cada fila con las mismas celdas que la cabecera');
  assert.deepEqual(filas(html)[0], ['ORD-9001', 'Dra. Ejemplo · SINTÉTICA', 'Clínica Ejemplo · SINTÉTICA', 'Corona de zirconio × 1', 'en-proceso', '2026-10-01', '2026-10-08']);
  // Sin indicar el permiso, el valor seguro: sin la columna.
  assert.deepEqual(columnas(imp.htmlListado(ORDENES, { economia: false, titulo: 'Todas' })), BASE);
  assert.ok(sinPaciente(imp.htmlListado(ORDENES, { titulo: 'Todas' })));
});

test('con ordenes.exportar_pacientes el listado lleva la columna Paciente, después del folio y con el nombre escapado', () => {
  const html = imp.htmlListado(ORDENES, { economia: false, pacientes: true, titulo: 'Todas' });
  assert.deepEqual(columnas(html), ['Folio', 'Paciente', ...BASE.slice(1)]);
  assert.deepEqual(filas(html).map((f) => f.slice(0, 2)), [['ORD-9001', 'Paciente Uno · SINTÉTICO'], ['ORD-9002', 'Paciente &lt;Dos&gt; &amp; Cía · SINTÉTICO']]);
  assert.ok(!html.includes('<Dos>'), 'el nombre no se inserta como HTML');
});

test('los importes siguen dependiendo solo de la economía, con o sin la columna Paciente', () => {
  for (const pacientes of [false, true]) {
    const con = imp.htmlListado(ORDENES, { economia: true, pacientes, titulo: 'Todas' });
    assert.deepEqual(columnas(con).slice(-2), ['Importe', 'Saldo']);
    assert.equal(filas(con)[1].slice(-2).join('|'), '—|—', 'un importe faltante es «—»');
    const sin = imp.htmlListado(ORDENES, { economia: false, pacientes, titulo: 'Todas' });
    assert.ok(!columnas(sin).includes('Importe') && !sin.includes('2,400'), 'sin economía no hay importes');
  }
});

test('imprimirListado escribe en la ventana de impresión ese listado; la hoja de una orden (imprimirOrden) no cambia: sigue con el paciente', () => {
  const escrito = [];
  globalThis.window = { open: () => ({ document: { write: (h) => escrito.push(h), close() {} } }) };
  assert.equal(imp.imprimirListado(ORDENES, { economia: false, pacientes: false, titulo: 'En proceso' }), true);
  assert.ok(escrito[0].includes(imp.htmlListado(ORDENES, { economia: false, pacientes: false, titulo: 'En proceso' })));
  assert.ok(sinPaciente(escrito[0]) && !escrito[0].includes('<th>Paciente</th>'));
  assert.equal(imp.imprimirListado(ORDENES, { economia: false, pacientes: true, titulo: 'En proceso' }), true);
  assert.ok(escrito[1].includes('<th>Paciente</th>') && escrito[1].includes('Paciente Uno · SINTÉTICO'));
  // TRV-05: la hoja de producción de una orden conserva el paciente (quien fabrica o entrega lo ve: CLI-05).
  assert.equal(imp.imprimirOrden({ ...ORDENES[0], priority: 'normal', entered: '2026-10-01', sedeNombre: null, economiaVisible: false }), true);
  assert.match(escrito[2], /<th style="width:30%">Paciente<\/th><td>Paciente Uno · SINTÉTICO<\/td>/);
  // Sin ventana (bloqueador de ventanas emergentes), no se imprime nada y lo dice.
  globalThis.window = { open: () => null };
  assert.equal(imp.imprimirListado(ORDENES, { pacientes: false, titulo: 'Todas' }), false);
});
