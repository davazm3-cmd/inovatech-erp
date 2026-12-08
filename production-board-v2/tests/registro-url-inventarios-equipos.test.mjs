// Fase 1 de la enmienda de H-45 (David, 2026-12-05): la ficha de artículo (Inventarios) y la de equipo (Equipos) son páginas
// completas cuyo registro vive en la dirección. Artículo: el código (único e inmutable); equipo: el id interno (su código se edita).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';

const leer = (ruta) => readFile(new URL(`../apps/web/src/components/${ruta}`, import.meta.url), 'utf8');

test('Inventarios: la ficha se abre por el código del artículo con useRegistro de página completa', async () => {
  const src = await leer('inventarios/InventariosPage.jsx');
  assert.match(src, /useRegistro\(\{ pagina: true \}\)/);
  assert.match(src, /abrirRegistro\(codigo\)/, 'la dirección lleva el código, no el id');
  assert.match(src, /estado: 'todos'/, 'el código se resuelve también para artículos inactivos');
  assert.match(src, /a\.code === codigo/, 'solo la coincidencia exacta del código');
  assert.match(src, /onNoExiste=\{cerrarRegistro\}/, 'un código inexistente se quita de la dirección');
  assert.match(src, /onVolver=\{cerrarRegistro\}/, '«← Existencias» cierra el registro');
  assert.match(src, /quickNav\.desdeDireccion/, 'recargar conserva el registro');
});

test('Inventarios: las vistas que saltan a la ficha pasan el código además del id', async () => {
  const esperado = {
    'inventarios/Catalogo.jsx': 'onSelectSku(s.id, s.code)',
    'inventarios/Existencias.jsx': 'onSelectSku(e.sku.id, e.sku.code)',
    'inventarios/ValorInventario.jsx': 'onSelectSku(r.id, r.code)',
    'inventarios/Reservas.jsx': 'onSelectSku(r.sku_id, r.sku_code)',
    'inventarios/Reorden.jsx': 'onSelectSku(r.sku_id, r.sku_code)',
    'inventarios/LoteDetalle.jsx': 'onSelectSku(d.lot.sku_id, d.lot.sku_code)',
  };
  for (const [ruta, trozo] of Object.entries(esperado)) assert.ok((await leer(ruta)).includes(trozo), `${ruta}: ${trozo}`);
});

test('Equipos: la ficha se abre por el id interno con useRegistro de página completa', async () => {
  const src = await leer('equipos/EquiposPage.jsx');
  assert.match(src, /useRegistro\(\{ pagina: true \}\)/);
  assert.match(src, /abrirRegistro\(id\)/);
  assert.match(src, /onVolver=\{registro \? cerrarRegistro/, '«← Equipos» cierra el registro');
  assert.match(src, /!lista\.some\(\(e\) => e\.id === registro\)/, 'un id inexistente se quita de la dirección');
  assert.match(src, /quickNav\.desdeDireccion/, 'recargar conserva el registro');
});
