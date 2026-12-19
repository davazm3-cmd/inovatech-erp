// Fase 3 · Inventarios y almacenes como admin-lab: 5 ámbitos, catálogo y avisos. Desde la bodega única (David, 2026-12-15) ya no
// hay pantalla de almacenes: la Bodega queda como la crea la instalación.
import assert from 'node:assert/strict';
import { chromium, abrir, irA, shot, sql } from './pw.mjs';
import { abrirModulo } from '../_modulos.mjs';
const sufijo = Date.now().toString(36).slice(-5);
const browser = await chromium.launch({ headless: true });
const ok = (m) => console.log(`✔ ${m}`);
const vigente = (scope) => JSON.parse(sql(`SELECT v.payload::text FROM settings_current s JOIN settings_versions v USING (laboratory_id,scope,revision) WHERE s.scope='${scope}'`));
const rev = (scope) => Number(sql(`SELECT revision FROM settings_current WHERE scope='${scope}'`));
async function guardar(page, motivo, esperado = 'Configuración guardada') {
  await page.getByLabel('Motivo del cambio').fill(motivo);
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  if (esperado === 'Configuración guardada') await page.getByRole('region', { name: 'Cambios sin guardar' }).waitFor({ state: 'detached' });
  await page.getByText(esperado).first().waitFor();
}
try {
  const { page, errores } = await abrir(browser, 'admin-lab');
  await abrirModulo(page, 'Configuración');
  await irA(page, 'Inventarios y almacenes');
  // Bodega única: la sección no administra almacenes ni ubicaciones.
  await page.getByRole('region', { name: 'Método de costeo' }).waitFor();
  assert.equal(await page.getByRole('region', { name: 'Almacenes y ubicaciones' }).count(), 0, 'sin la pantalla de almacenes');
  assert.equal(await page.getByRole('button', { name: 'Agregar almacén' }).count(), 0);
  assert.equal(sql('SELECT count(*) FROM warehouses WHERE active'), '1', 'solo la Bodega está activa');
  ok('sin «Almacenes y ubicaciones»: la Bodega queda como la crea la instalación (BD: 1 almacén activo)');
  // Ubicaciones de la Bodega: se agregan, se renombran y se desactivan.
  const ubi = page.getByRole('region', { name: 'Ubicaciones de la Bodega' });
  const codUbi = `U-${sufijo}`.toUpperCase();
  await ubi.getByLabel('Código').fill(codUbi);
  await ubi.getByLabel('Nombre', { exact: true }).fill('Estante de prueba');
  await ubi.getByRole('button', { name: 'Agregar ubicación' }).click();
  await ubi.getByText(codUbi).waitFor();
  assert.equal(sql(`SELECT l.label FROM inventory_locations l JOIN warehouses w ON w.id=l.warehouse_id WHERE w.is_default AND l.code='${codUbi}'`), 'Estante de prueba');
  await ubi.getByLabel(`Nombre de la ubicación ${codUbi}`).fill('Refrigerador de prueba');
  await ubi.getByRole('button', { name: 'Guardar' }).click();
  await page.getByText('Ubicación actualizada').first().waitFor();
  await ubi.getByLabel(`Ubicación ${codUbi} activa`).click();
  await shot(page, 'f3-ubicaciones');
  for (let i = 0; i < 20 && sql(`SELECT active FROM inventory_locations WHERE code='${codUbi}'`) !== 'f'; i++) await page.waitForTimeout(250);
  assert.deepEqual(sql(`SELECT label||'|'||active FROM inventory_locations WHERE code='${codUbi}'`), 'Refrigerador de prueba|false');
  ok(`Ubicaciones de la Bodega: ${codUbi} agregada, renombrada y desactivada (BD)`);

  // 6. Ámbitos: costeo, caducidad (solo las categorías que no caducan), reorden, conteos y compras con un solo motivo.
  const scopes = ['inventario.costeo', 'inventario.caducidad', 'inventario.reorden', 'inventario.conteos', 'inventario.compras'];
  const r0 = scopes.map(rev);
  const metodo = vigente('inventario.costeo').metodo === 'estandar' ? 'promedio_ponderado' : 'estandar';
  // Valores distintos de los vigentes: el recorrido se puede repetir sobre la misma base (sin cambios no hay versión nueva).
  const otro = (actual, a, b) => (actual === a ? b : a);
  const historial = otro(vigente('inventario.reorden').dias_historial_consumo, 45, 46);
  const critico = otro(vigente('inventario.reorden').critico_pct_minimo, 40, 41);
  const sobre = otro(vigente('inventario.compras').tolerancia_recepcion_pct, 5, 6);
  await page.getByRole('region', { name: 'Método de costeo' }).getByLabel('Método de valuación').selectOption(metodo);
  const cad = page.getByRole('region', { name: 'Caducidad de lotes' });
  // CX-01 (David, 2026-11-28): el material no caduca; ya no hay ventana «por caducar» ni umbral crítico.
  assert.equal(await cad.getByLabel('Ventana «por caducar» (días)').count(), 0);
  assert.equal(await cad.getByLabel('Umbral crítico (días)').count(), 0);
  const reo = page.getByRole('region', { name: 'Reorden' });
  await reo.getByLabel('Historial de consumo (días)').fill(String(historial));
  await reo.getByLabel('Crítico al (%) del mínimo').fill(String(critico));
  const con = page.getByRole('region', { name: 'Conteos cíclicos' });
  const ciego = (await con.getByRole('switch', { name: 'Conteo ciego' }).getAttribute('aria-checked')) === 'true';
  await con.getByRole('switch', { name: 'Conteo ciego' }).click();
  // David, 2026-12-18: la política de conteos solo configura el conteo ciego; toda diferencia la aprueba otra persona.
  for (const viejo of ['Tolerancia (%)', 'Requiere aprobación', 'Aprueba otra persona']) assert.equal(await con.getByLabel(viejo).count(), 0, viejo);
  const com = page.getByRole('region', { name: 'Compras' });
  await com.getByLabel('Tolerancia de sobre-recepción (%)').fill(String(sobre));
  // La caducidad solo ofrece sus categorías (con las de la semilla marcadas) y nada se guarda hasta confirmar con el motivo.
  await cad.getByText('Categorías que no caducan').first().waitFor();
  assert.deepEqual(vigente('inventario.caducidad').categorias_sin_caducidad, ['aleaciones', 'repuestos']);
  assert.deepEqual(scopes.map(rev), r0, 'nada se guarda antes de confirmar');
  await guardar(page, `Inventarios ${sufijo}`);
  // La caducidad no cambió (solo conserva sus categorías): su revisión no sube; las demás sí.
  assert.deepEqual(scopes.map(rev), r0.map((r, i) => (scopes[i] === 'inventario.caducidad' ? r : r + 1)));
  assert.deepEqual(vigente('inventario.costeo'), { metodo, moneda: 'MXN' });
  // D18 (fase 17): las categorías que no caducan (las de la semilla) se conservan.
  assert.deepEqual(vigente('inventario.caducidad'), { categorias_sin_caducidad: ['aleaciones', 'repuestos'] });
  assert.deepEqual(vigente('inventario.reorden'), { dias_historial_consumo: historial, critico_pct_minimo: critico });
  assert.deepEqual(vigente('inventario.conteos'), { conteo_ciego: !ciego }, 'la versión nueva guarda solo el conteo ciego');
  assert.equal(vigente('inventario.compras').tolerancia_recepcion_pct, sobre);
  ok(`caducidad con solo sus categorías (sin revisión nueva); los otros 4 ámbitos de Inventarios guardados con un motivo (BD revisiones ${scopes.map(rev).join(', ')})`);

  // 7. Catálogo de categorías de inventario y avisos de Inventarios.
  const cat = page.getByRole('region', { name: 'Categorías de inventario' });
  let dlg;
  await cat.getByRole('button', { name: 'Agregar' }).click();
  dlg = page.getByRole('dialog');
  await dlg.getByLabel('Clave').fill(`rec-${sufijo}`);
  await dlg.getByLabel('Nombre').fill(`Categoría de recorrido ${sufijo}`);
  await dlg.getByRole('button', { name: 'Agregar' }).click();
  await page.getByText('Elemento agregado').waitFor();
  assert.equal(sql(`SELECT label FROM tech_catalog_items WHERE catalog_key='categorias_inventario' AND code='rec-${sufijo}'`), `Categoría de recorrido ${sufijo}`);
  ok('categoría de inventario agregada (BD)');
  await irA(page, 'Notificaciones');
  const ev = page.getByRole('region', { name: 'Eventos que generan aviso' });
  // AUD-61: «Compra por aprobar» y «OC aprobada» son dos tipos, cada uno con su fila.
  for (const t of ['Retiro de lote (recall)', 'Conteo con diferencias por aprobar', 'Compra por aprobar (solicitud u orden de compra)',
    'OC aprobada, lista para enviarse al proveedor', 'Material bajo reorden']) await ev.getByRole('switch', { name: `Panel: ${t}` }).waitFor();
  ok('los avisos de Inventarios aparecen con nombre en «Eventos que generan aviso»');
  // Ninguna regla configurable queda sin emisor: «Saldo vencido» se evalúa bajo demanda en Finanzas (IMP-06), así que ya no
  // lleva la advertencia de regla sin efecto.
  await ev.getByText('Saldo vencido').first().waitFor();
  assert.equal(await ev.locator('[data-sin-emisor]').count(), 0);
  ok('ninguna regla lleva la advertencia «sin emisor» (Saldo vencido ya se evalúa en Finanzas)');
  await irA(page, 'Inventarios y almacenes');
  await shot(page, 'f3-inventarios');
  console.log('errores de página:', errores.filter((e) => !e.includes('401') && !e.includes('409')).join('\n') || 'ninguno');
} finally { await browser.close(); }
