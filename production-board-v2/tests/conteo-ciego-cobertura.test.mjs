import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';

// D-9 (David, 2026-12-16): mientras una persona cuenta a ciegas, todo total o archivo de Inventarios que ella pueda consultar
// deja fuera los artículos que cuenta, con el aviso de total parcial. Lista única y comprobable de las lecturas de Inventarios
// (y de las de otros módulos que dan cifras de Inventarios): cada una está clasificada; una lectura nueva sin clasificar falla.
//  · total: filtra por persona (ocultosPorConteo) y responde `partial_total` para el aviso.
//  · filas: filtra por persona sus filas y lo que de ellas se suma; el aviso de conteo ciego ya lo dice (D6).
//  · d6: fallo que ya estaba desde D6, anotado en la SPEC (INV-FR-120a) y esperando a David.
//  · surtido: D6 (c) dejó al surtido de órdenes su disponibilidad a propósito.
//  · sin_existencias: no muestra existencias ni las suma (documentos, catálogos, configuración, dinero de órdenes).
const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..', 'apps', 'api', 'src');
const CLASES = {
  total: ['/api/v1/inventario/resumen', '/api/v1/inventario/valor', '/api/v1/inventario/reportes', '/api/v1/inventario/reorden',
    '/api/v1/inventario/costos/procedencia', '/api/v1/inventario/mermas', '/api/v1/inventario/reservas', '/api/v1/inventario/diferencias',
    '/api/v1/inventario/almacenes', '/api/v1/inventario/almacenes/:id', '/api/v1/inventario/almacenes/:id/ubicaciones',
    '/api/v1/inventario/existencias', '/api/v1/inventario/saldos', '/api/v1/finanzas/inventario/valuacion'],
  filas: ['/api/v1/inventario/material-por-faltar', '/api/v1/inventario/diferencias.csv', '/api/v1/inventario/existencias.csv',
    '/api/v1/inventario/kardex.csv', '/api/v1/inventario/valor.csv', '/api/v1/inventario/saldos.csv', '/api/v1/inventario/kardex',
    '/api/v1/inventario/lotes', '/api/v1/inventario/lotes/:id', '/api/v1/inventario/articulos/:id', '/api/v1/inventario/articulos',
    '/api/v1/inventario/recalls'],
  d6: ['/api/v1/inventario/material-entregado', '/api/v1/inventario/consumo-up', '/api/v1/inventario/consumo-up/lista',
    '/api/v1/inventario/consumo-up/:id', '/api/v1/inventario/unidades-abiertas', '/api/v1/inventario/diferencias/linea',
    '/api/v1/inventario/retenciones', '/api/v1/inventario/transferencias', '/api/v1/inventario/recalls/lote/:id'],
  surtido: ['/api/v1/inventario/lotes-elegibles', '/api/v1/inventario/surtido-consumo', '/api/v1/inventario/ordenes-surtido'],
  sin_existencias: ['/api/v1/inventario/proveedores', '/api/v1/inventario/compras/solicitudes', '/api/v1/inventario/compras/catalogos',
    '/api/v1/inventario/compras/ordenes', '/api/v1/inventario/compras/ordenes/:id', '/api/v1/inventario/compras/ordenes/:id/devoluciones',
    '/api/v1/inventario/cargas-iniciales', '/api/v1/inventario/cargas-iniciales/:id', '/api/v1/inventario/conteos', '/api/v1/inventario/conteos/:id',
    '/api/v1/inventario/movimientos/:id/correccion', '/api/v1/inventario/consumos/:id/correccion', '/api/v1/inventario/catalogos',
    '/api/v1/finanzas/rentabilidad/ordenes', '/api/v1/finanzas/rentabilidad/ordenes/:orderId', '/api/v1/finanzas/rentabilidad/unidades',
    '/api/v1/finanzas/activos'],
};
const ARCHIVOS = [...readdirSync(join(RAIZ, 'modulos', 'inventarios')).filter(f => f.endsWith('.js')).map(f => join('modulos', 'inventarios', f)),
  join('modulos', 'finanzas-analisis.js')];

function lecturas() {
  const out = new Map();
  for (const f of ARCHIVOS) {
    const s = readFileSync(join(RAIZ, f), 'utf8');
    const marcas = [...s.matchAll(/\b(read|command)\('([^']+)'/g)].map(m => ({tipo: m[1], ruta: m[2], i: m.index}));
    marcas.forEach((m, j) => {
      if (m.tipo === 'read') out.set(m.ruta, {archivo: f, cuerpo: s.slice(m.i, marcas[j + 1]?.i ?? s.length)});
    });
  }
  return out;
}

test('D-9 · cada lectura de Inventarios está clasificada en la lista única (una nueva sin clasificar falla)', () => {
  const todas = lecturas();
  const clasificadas = new Map(Object.entries(CLASES).flatMap(([c, rutas]) => rutas.map(r => [r, c])));
  const sinClase = [...todas.keys()].filter(r => !clasificadas.has(r));
  assert.deepEqual(sinClase, [], 'clasifica estas lecturas en tests/conteo-ciego-cobertura.test.mjs y, si suman existencias, fíltralas (D-9)');
  const inexistentes = [...clasificadas.keys()].filter(r => !todas.has(r));
  assert.deepEqual(inexistentes, [], 'la lista nombra lecturas que ya no existen');
});

test('D-9 · las lecturas «total» filtran por persona y avisan; las de «filas» filtran por persona', () => {
  const todas = lecturas();
  for (const r of CLASES.total) {
    const {cuerpo, archivo} = todas.get(r);
    assert.match(cuerpo, /ocultosPorConteo\(/, `${r} (${archivo}) no filtra lo que la persona cuenta`);
    assert.match(cuerpo, /partial_total/, `${r} (${archivo}) no responde partial_total`);
  }
  for (const r of CLASES.filas) assert.match(todas.get(r).cuerpo, /ocultos/, `${r} no filtra lo que la persona cuenta`);
});

test('D-9 · Inteligencia arma su contexto con los ocultos de la persona y sus cifras de Inventarios los usan', () => {
  const mod = readFileSync(join(RAIZ, 'modulos', 'inteligencia.js'), 'utf8');
  // Solo contextoConOcultos llama a contexto() directo; Salud usa contexto() a propósito (no calcula existencias y su foto es del laboratorio).
  const directas = [...mod.matchAll(/[^a-zA-Z]contexto\(c, config, auth/g)].map(m => m.index);
  const salud = mod.indexOf("read('/api/v1/inteligencia/salud'");
  const fuera = directas.filter(i => !(i > salud && i < salud + 600));
  assert.equal(fuera.length, 1, 'contexto() directo solo en contextoConOcultos y en Salud');
  const dom = readFileSync(join(RAIZ, 'dominio', 'inteligencia.js'), 'utf8') + readFileSync(join(RAIZ, 'dominio', 'inteligencia-hechos.js'), 'utf8');
  // Un solo punto: el envoltorio de lecturas de BI marca `partial_total` en cada respuesta que usó cifras de Inventarios.
  assert.match(mod, /out\.partial_total = marca\.ocultos > 0 && inventario;/);
  // Toda consulta de Inteligencia sobre existencias o reservas (FROM o JOIN) lleva el filtro por artículo y deja la marca
  // (ocultosInventario). Las de solo «última actualización», sin cantidades ni conteos, no muestran existencias.
  const consultas = [...dom.matchAll(/`[^`]*\b(?:FROM|JOIN) (?:public\.)?(?:stock_balances|stock_reservations)\b[^`]*`/g)].map(m => m[0])
    .filter(q => /count\(|sum\(|on_hand|quantity/.test(q));
  assert.ok(consultas.length >= 8, `se esperaban las consultas de existencias y reservas de Inteligencia (${consultas.length})`);
  for (const q of consultas) {
    const filtros = (q.match(/sku_id<>ALL\(\$\d+::uuid\[\]\)|\.id<>ALL\(\$\d+::uuid\[\]\)/g) ?? []).length;
    const fuentes = (q.match(/\b(?:FROM|JOIN) (?:public\.)?(?:stock_balances|stock_reservations)\b/g) ?? []).length;
    assert.ok(filtros >= fuentes, `consulta sin filtro de conteo ciego en cada fuente: ${q.slice(0, 140)}…`);
  }
  assert.equal((dom.match(/ocultosInventario\(ctx\)/g) ?? []).length >= consultas.length, true, 'cada consulta deja la marca de Inventarios');
  // Nadie lee los ocultos sin dejar la marca: fuera de ocultosInventario, el dominio de Inteligencia no toca ctx.ocultos.
  assert.doesNotMatch(dom, /ctx\.ocultos/, 'usar ocultosInventario(ctx), que filtra y marca');
});
