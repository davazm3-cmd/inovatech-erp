// B2 de la auditoría de UX (docs/ERP-GUIA-MODULOS.md, «B2. Letra»): nada por debajo de 12 px en los módulos que ya
// pasaron por su fase B2. Un módulo que pasó no vuelve a bajar. Los que faltan siguen con el mínimo de 10 px de H-109
// (tests/ux-resto-etapa6.test.mjs). Al terminar la fase B2 de otro módulo, se agregan aquí sus carpetas.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';

const RAIZ = 'apps/web/src';
// Producción y Órdenes (David, 2026-12-06, «dale a B2») y las piezas comunes que se ven en sus pantallas.
const YA_PASARON = [
  'components/produccion', 'components/flow', 'components/kanban', 'components/ordenes',
  'components/layout', 'components/ui', 'components/shared', 'lib',
  'pages/EstacionPage.jsx', 'pages/BandejaPorAceptarPage.jsx', 'pages/DashboardPage.jsx', 'pages/OrdenesCapturaPage.jsx',
];

async function archivos(ruta) {
  const completa = join(RAIZ, ruta);
  if (!(await stat(completa)).isDirectory()) return [completa];
  const salida = [];
  for (const e of await readdir(completa, { withFileTypes: true })) {
    const hija = join(ruta, e.name);
    if (e.isDirectory()) salida.push(...await archivos(hija));
    else if (/\.(jsx?|mjs|css)$/.test(e.name)) salida.push(join(RAIZ, hija));
  }
  return salida;
}

const REGLAS = [
  [/text-\[(\d+(?:\.\d+)?)px\]/g, (n) => n < 12, 'clase de letra'],
  [/text-\[(0?\.\d+)r?em\]/g, (n) => n * 16 < 12, 'clase de letra en rem'],
  [/fontSize: ?['"]?(\d+(?:\.\d+)?)(?:px)?['"]?(?=[ ,}])/g, (n) => n < 12, 'eje, leyenda o estilo'],
  [/fontSize=\{(\d+(?:\.\d+)?)\}/g, (n) => n < 12, 'atributo fontSize'],
  [/font-size: ?(\d+(?:\.\d+)?)px/g, (n) => n < 12, 'CSS'],
  [/font-size: ?(0?\.\d+)r?em/g, (n) => n * 16 < 12, 'CSS en rem'],
];

test('B2 · Producción, Órdenes y lo común: ninguna letra por debajo de 12 px', async () => {
  const problemas = [];
  for (const ruta of YA_PASARON) {
    for (const archivo of await archivos(ruta)) {
      const src = await readFile(archivo, 'utf8');
      for (const [re, chica, motivo] of REGLAS) {
        for (const m of src.matchAll(re)) if (chica(Number(m[1]))) problemas.push(`${archivo}: ${m[0]} (${motivo})`);
      }
    }
  }
  assert.deepEqual(problemas, []);
});

test('B2 · la prueba detecta letra chica (negativo)', () => {
  const muestra = 'className="text-[11px]" style={{ fontSize: 10 }} .a{font-size:.7rem} text-[0.65rem] <text fontSize={11}>';
  const vistos = REGLAS.flatMap(([re, chica]) => [...muestra.matchAll(re)].filter((m) => chica(Number(m[1]))).map((m) => m[0]));
  assert.equal(vistos.length, 5, vistos.join(' | '));
});
