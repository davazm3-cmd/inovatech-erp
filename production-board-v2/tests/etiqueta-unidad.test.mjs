import assert from 'node:assert/strict';
import { test, before, after } from 'node:test';
import { createServer } from 'vite';
import { codigoCortoUnidad } from '../shared/produccion-codigo.mjs';

// Etiqueta de la UP para el escáner de estación (hoja de ruta, paso 3). Carga apps/web/src/components/produccion/etiquetaUnidad.js
// con Vite y prueba la función pura del documento y, con una ventana simulada, lo que escribe la impresión. Datos sintéticos.
let vite, et, imp;
before(async () => {
  vite = await createServer({ root: 'apps/web', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error' });
  et = await vite.ssrLoadModule('/src/components/produccion/etiquetaUnidad.js');
  imp = await vite.ssrLoadModule('/src/components/produccion/imprimirEtiqueta.js');
});
after(async () => { delete globalThis.window; await vite?.close(); });

const UNIDADES = [
  { code: 'UP-48213', folio: 'ORD-9001', trabajo: 'Corona <zirconio> & más · SINTÉTICA' },
  { code: 'UP-7', folio: 'ORD-9001', trabajo: 'Guarda oclusal · SINTÉTICA' },
];

test('cada etiqueta lleva QR, Code128, código corto, código de UP, folio y trabajo', () => {
  const html = et.htmlEtiquetasUnidad(UNIDADES);
  assert.equal((html.match(/<section class="et">/g) || []).length, 2);
  assert.equal((html.match(/<svg viewBox="0 0 \d+ \d+"/g) || []).length, 4, 'un QR y un Code128 por etiqueta');
  for (const [u, numero] of [[UNIDADES[0], '48213'], [UNIDADES[1], '7']]) {
    assert.ok(html.includes(`<p class="corto">${codigoCortoUnidad(numero)}</p>`), numero);
    assert.ok(html.includes(`<p class="up">${u.code}</p>`), u.code);
  }
  assert.ok(html.includes('48213-3') && html.includes('7-5'));
  assert.ok(html.includes('ORD-9001'));
  assert.ok(html.includes('Corona &lt;zirconio&gt; &amp; más'), 'escapa el nombre del trabajo');
  assert.ok(!html.includes('<zirconio>'));
  assert.ok(html.includes('@page{size:50mm 25mm;margin:0}'));
});

test('la etiqueta no lleva paciente, dentista ni importes aunque vengan en los datos', () => {
  const html = et.htmlEtiquetasUnidad([{ ...UNIDADES[0], patient: 'Paciente Uno SINTÉTICO', doctor: 'Dra. Ejemplo', amount: '2400.00' }]);
  assert.ok(!/Paciente Uno|Dra\. Ejemplo|2400/.test(html), html);
});

test('código de UP inválido no imprime', () => {
  assert.equal(et.numeroDeUnidad('UP-48213'), '48213');
  for (const malo of ['UP-0', 'ORD-1', '48213', '', null]) assert.throws(() => et.numeroDeUnidad(malo), TypeError, String(malo));
  assert.throws(() => et.htmlEtiquetasUnidad([{ code: 'X-1', folio: 'ORD-1' }]), TypeError);
});

test('imprimir abre la ventana en el clic y escribe el documento; sin unidades, sin ventana o con error no imprime', async () => {
  const ventana = () => {
    const v = { escrito: [], cerrado: false, cerrada: false };
    v.document = { write: (h) => v.escrito.push(h), close: () => { v.cerrado = true; } };
    v.close = () => { v.cerrada = true; };
    return v;
  };
  let v = ventana();
  globalThis.window = { open: () => v };
  assert.equal(await imp.imprimirEtiquetasUnidad([UNIDADES[1]], async () => et), true);
  assert.equal(v.escrito.length, 1);
  assert.ok(v.escrito[0].includes('7-5') && v.escrito[0].includes('window.print()'));
  assert.ok(v.cerrado && !v.cerrada);
  assert.equal(await imp.imprimirEtiquetasUnidad([], async () => et), false);
  v = ventana();
  assert.equal(await imp.imprimirEtiquetasUnidad([{ code: 'X-1', folio: 'ORD-1' }], async () => et), false);
  assert.ok(v.cerrada && v.escrito.length === 0, 'cierra la ventana si la etiqueta no se puede armar');
  v = ventana();
  assert.equal(await imp.imprimirEtiquetasUnidad([UNIDADES[0]], async () => { throw new Error('sin red'); }), false);
  assert.ok(v.cerrada);
  globalThis.window = { open: () => null };
  assert.equal(await imp.imprimirEtiquetasUnidad([UNIDADES[0]], async () => et), false);
});
