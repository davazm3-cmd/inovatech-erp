import assert from 'node:assert/strict';
import { test, before, after } from 'node:test';
import { createServer } from 'vite';
import { COLORES_REPARTO, ZONAS_REPARTO_FABRICA, diaDeReparto, colorReparto } from '../shared/reparto-colores.mjs';

// ESC-C4: etiqueta del bulto con el color del día de entrega y el de la zona. Carga
// apps/web/src/components/logistica/etiquetaBulto.js con Vite y prueba sus funciones puras. Datos sintéticos.
let vite, et;
before(async () => {
  vite = await createServer({ root: 'apps/web', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error' });
  et = await vite.ssrLoadModule('/src/components/logistica/etiquetaBulto.js');
});
after(async () => { await vite?.close(); });

const ZONAS = [{ code: 'metepec', label: 'Metepec', color: 'morado', dias: [1, 2, 3, 4, 5] }, { code: 'nueva', label: 'Zona nueva', color: null, dias: [] }];
const envio = (x) => ({ code: 'ENV-1', destination_name: 'Clínica <Uno> & Cía · SINTÉTICA', window_date: null, route_date: null, zone_code: null, ...x });

test('el día de reparto sale de la fecha: lunes naranja … viernes morado, fin de semana sin color', () => {
  // 2026-11-16 es lunes.
  const esperado = [['2026-11-16', 'Lunes', 'naranja'], ['2026-11-17', 'Martes', 'rosa'], ['2026-11-18', 'Miércoles', 'azul_cielo'],
    ['2026-11-19', 'Jueves', 'verde'], ['2026-11-20', 'Viernes', 'morado'], ['2026-11-21', 'Sábado', null], ['2026-11-22', 'Domingo', null]];
  for (const [f, nombre, color] of esperado) assert.deepEqual([diaDeReparto(f).nombre, diaDeReparto(f).color], [nombre, color], f);
  for (const f of [null, '', '2026-02-30', '19/11/2026']) assert.equal(diaDeReparto(f), null, String(f));
  assert.equal(colorReparto('fucsia'), null);
  assert.equal(colorReparto('toString'), null, 'solo colores propios, no los del prototipo');
});

test('las 12 zonas de fábrica usan colores de la paleta y días de lunes a viernes, con códigos válidos del catálogo', () => {
  assert.equal(ZONAS_REPARTO_FABRICA.length, 12);
  assert.equal(new Set(ZONAS_REPARTO_FABRICA.map((z) => z.code)).size, 12);
  for (const z of ZONAS_REPARTO_FABRICA) {
    assert.match(z.code, /^[a-z0-9][a-z0-9_.-]{0,39}$/);
    assert.ok(COLORES_REPARTO[z.color], z.code);
    assert.ok(z.dias.length && z.dias.every((d) => d >= 1 && d <= 5), z.code);
  }
});

test('marcas: fecha de la ventana o, sin ella, de la ruta; zona con su color, sin color o desconocida', () => {
  let m = et.marcasReparto(envio({ window_date: '2026-11-18', route_date: '2026-11-20', zone_code: 'metepec' }), ZONAS);
  assert.deepEqual(m, { dia: { nombre: 'Miércoles', color: COLORES_REPARTO.azul_cielo }, zona: { nombre: 'Metepec', color: COLORES_REPARTO.morado } });
  m = et.marcasReparto(envio({ route_date: '2026-11-20', zone_code: 'nueva' }), ZONAS);
  assert.deepEqual(m, { dia: { nombre: 'Viernes', color: COLORES_REPARTO.morado }, zona: { nombre: 'Zona nueva', color: null } });
  m = et.marcasReparto(envio({ zone_code: 'borrada' }), ZONAS);
  assert.deepEqual(m, { dia: null, zona: { nombre: 'borrada', color: null } });
  assert.deepEqual(et.marcasReparto(envio({}), ZONAS), { dia: null, zona: null });
});

test('el documento lleva una etiqueta por bulto, las bandas de color y escapa los textos', () => {
  const html = et.htmlEtiquetasBulto([
    { bulto: { code: 'BUL-1' }, envio: envio({ window_date: '2026-11-16', window_start: '10:00', window_end: '12:00', zone_code: 'metepec', route_code: 'R-1' }), folios: ['ORD-1', 'ORD-2'] },
    { bulto: { code: 'BUL-2' }, envio: envio({}), folios: [] },
  ], ZONAS);
  assert.equal((html.match(/<section class="et">/g) || []).length, 2);
  assert.ok(html.includes(`background:${COLORES_REPARTO.naranja.fondo}`), 'lunes en naranja');
  assert.ok(html.includes(`background:${COLORES_REPARTO.morado.fondo}`), 'Metepec en morado');
  assert.ok(html.includes('>Lunes<') && html.includes('>Metepec<') && html.includes('ruta R-1') && html.includes('ORD-1, ORD-2') && html.includes('10:00–12:00'));
  assert.ok(html.includes('>Sin día de entrega<') && html.includes('>Sin zona<') && html.includes('Folio —'));
  assert.ok(html.includes('Clínica &lt;Uno&gt; &amp; Cía') && !html.includes('<Uno>'));
  assert.ok(html.includes('print-color-adjust:exact'), 'el navegador imprime los fondos');
});
