// Fase 3 · Inventarios y almacenes como admin-lab: almacenes y ubicaciones (API de Inventarios), 5 ámbitos, catálogo y avisos.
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
  const alm = page.getByRole('region', { name: 'Almacenes y ubicaciones' });
  const activos = sql('SELECT count(*) FROM warehouses WHERE active');
  await alm.getByText(`${activos} almacenes activos`).waitFor();
  ok(`lista real: ${activos} almacenes activos (BD)`);

  // 1. Alta con tipo, sede y dirección.
  const code = `REC-${sufijo}`.toUpperCase();
  const nombre = `Almacén de recorrido ${sufijo}`;
  await alm.getByRole('button', { name: 'Agregar almacén' }).click();
  let dlg = page.getByRole('dialog');
  await dlg.getByLabel('Código').fill(code);
  await dlg.getByLabel('Nombre').fill(nombre);
  await dlg.getByLabel('Tipo').selectOption('cuarentena');
  assert.equal(await dlg.getByLabel('Sede').count(), 0, 'sedes apagadas: el diálogo no muestra la sede');
  await dlg.getByLabel('Dirección (opcional)').fill('Pasillo 4 · SINTÉTICO');
  await dlg.getByRole('button', { name: 'Agregar almacén' }).click();
  await page.getByText('Almacén agregado').waitFor();
  const fila = () => sql(`SELECT w.display_name||' | '||w.active||' | '||wp.kind||' | '||wp.revision||' | '||(wp.site_id IS NULL)||' | '||coalesce(wp.address,'-')||' | '||coalesce(wp.description,'-')
    FROM warehouses w JOIN inventory_warehouse_profiles wp ON wp.warehouse_id=w.id WHERE w.code='${code}'`);
  assert.equal(fila(), `${nombre} | true | cuarentena | 1 | true | Pasillo 4 · SINTÉTICO | -`);
  ok(`almacén ${code} creado: cuarentena, sin sede (apagadas) y con dirección (BD revisión 1)`);

  // 2. Edición del perfil con revisión.
  await alm.getByRole('button', { name: `Acciones de ${nombre}` }).click();
  await page.getByRole('menuitem', { name: 'Editar…' }).click();
  dlg = page.getByRole('dialog');
  await dlg.getByLabel('Tipo').selectOption('otro');
  await dlg.getByLabel('Descripción (opcional)').fill('Almacén temporal de prueba');
  await dlg.getByRole('button', { name: 'Guardar almacén' }).click();
  await page.getByText('Almacén actualizado').waitFor();
  assert.equal(fila(), `${nombre} | true | otro | 2 | true | Pasillo 4 · SINTÉTICO | Almacén temporal de prueba`);
  ok('almacén editado: tipo «otro» y descripción; el código no cambia (BD revisión 2)');

  // 3. Ubicaciones: alta, cambio de nombre y desactivación.
  await alm.getByRole('button', { name: `Ubicaciones de ${nombre}` }).click();
  dlg = page.getByRole('dialog');
  const ubi = `E-${sufijo}`.toUpperCase();
  await dlg.getByLabel('Código').fill(ubi);
  await dlg.getByLabel('Nombre', { exact: true }).fill('Estante de prueba');
  await dlg.getByRole('button', { name: 'Agregar ubicación' }).click();
  await page.getByText('Ubicación agregada').waitFor();
  await dlg.getByLabel(`Nombre de la ubicación ${ubi}`).fill('Estante de prueba (renombrado)');
  await dlg.getByRole('button', { name: 'Guardar', exact: true }).click();
  await page.getByText('Ubicación actualizada').first().waitFor();
  await page.waitForFunction((c) => [...document.querySelectorAll('[role="dialog"] input')].some((i) => i.value === 'Estante de prueba (renombrado)' && i.getAttribute('aria-label') === `Nombre de la ubicación ${c}`), ubi);
  await dlg.getByRole('switch', { name: `Ubicación ${ubi} activa` }).click();
  await page.waitForFunction(() => true);
  await page.waitForTimeout(800);
  assert.equal(sql(`SELECT label||' | '||active||' | '||revision FROM inventory_locations WHERE code='${ubi}'`), 'Estante de prueba (renombrado) | false | 3');
  await dlg.getByRole('button', { name: 'Cerrar', exact: true }).last().click();
  ok(`ubicación ${ubi}: alta, renombrada y desactivada (BD revisión 3)`);

  // 4. Reglas del servidor al desactivar: predeterminado (deshabilitado) y con existencia (409).
  await alm.getByRole('button', { name: 'Acciones de Almacén principal · SINTÉTICO' }).click();
  assert.equal(await page.getByRole('menuitem', { name: 'Desactivar…' }).getAttribute('aria-disabled'), 'true');
  // El menú atiende Escape cuando ya tiene el foco (tras su apertura).
  await page.waitForFunction(() => ['menu', 'menuitem'].includes(document.activeElement?.getAttribute('role')));
  await page.keyboard.press('Escape');
  await page.getByRole('menu').waitFor({ state: 'detached' });
  const prod = sql("SELECT display_name FROM warehouses WHERE code='PRODUCCION'");
  await alm.getByRole('button', { name: `Acciones de ${prod}` }).click();
  await page.getByRole('menuitem', { name: 'Desactivar…' }).click();
  dlg = page.getByRole('dialog');
  await dlg.getByLabel('Motivo (obligatorio)').fill('Prueba de regla');
  await dlg.getByRole('button', { name: 'Desactivar', exact: true }).click();
  const rechazo = await dlg.getByRole('alert').textContent();
  assert.match(rechazo, /existencia/);
  assert.equal(sql("SELECT active FROM warehouses WHERE code='PRODUCCION'"), 't');
  await dlg.getByRole('button', { name: 'Cancelar' }).click();
  ok(`predeterminado: «Desactivar» deshabilitado; con existencia: «${rechazo.trim()}» (BD activo)`);

  // 5. Desactivar y reactivar con motivo (auditoría de Inventarios).
  await alm.getByRole('button', { name: `Acciones de ${nombre}` }).click();
  await page.getByRole('menuitem', { name: 'Desactivar…' }).click();
  dlg = page.getByRole('dialog');
  await dlg.getByLabel('Motivo (obligatorio)').fill(`Cierre de prueba ${sufijo}`);
  await dlg.getByRole('button', { name: 'Desactivar', exact: true }).click();
  await page.getByText('Almacén desactivado').waitFor();
  await alm.getByRole('switch', { name: 'Mostrar almacenes inactivos' }).click();
  await alm.getByRole('button', { name: `Acciones de ${nombre}` }).click();
  await page.getByRole('menuitem', { name: 'Reactivar…' }).click();
  dlg = page.getByRole('dialog');
  await dlg.getByLabel('Motivo (obligatorio)').fill(`Reapertura de prueba ${sufijo}`);
  await dlg.getByRole('button', { name: 'Reactivar', exact: true }).click();
  await page.getByText('Almacén reactivado').waitFor();
  const auditoria = sql(`SELECT string_agg(action||':'||coalesce(data->>'reason','-'), ' , ' ORDER BY occurred_at) FROM audit_entries WHERE entity='almacen' AND entity_id=(SELECT id FROM warehouses WHERE code='${code}')`);
  assert.equal(auditoria, `almacen_creado:- , almacen_editado:- , almacen_desactivado:Cierre de prueba ${sufijo} , almacen_activado:Reapertura de prueba ${sufijo}`);
  assert.equal(fila().split(' | ').slice(1, 4).join(' | '), 'true | otro | 4');
  ok('desactivado y reactivado con motivo; auditoría: creado, editado, desactivado, activado (BD revisión 4)');

  // 5b. Sedes apagadas: con una sede asignada por SQL, editar otro campo del almacén por la interfaz no la borra.
  const sedeAlm = sql(`UPDATE inventory_warehouse_profiles SET site_id=(SELECT id FROM sites WHERE code='centro'), revision=revision+1 WHERE warehouse_id=(SELECT id FROM warehouses WHERE code='${code}') RETURNING site_id`).split('\n')[0].trim();
  assert.ok(sedeAlm, 'el almacén quedó con sede asignada');
  await page.reload();
  await abrirModulo(page, 'Configuración');
  await irA(page, 'Inventarios y almacenes');
  await alm.getByRole('button', { name: `Acciones de ${nombre}` }).click();
  await page.getByRole('menuitem', { name: 'Editar…' }).click();
  dlg = page.getByRole('dialog');
  assert.equal(await dlg.getByLabel('Sede').count(), 0, 'el diálogo de almacén no muestra la sede');
  await dlg.getByLabel('Descripción (opcional)').fill('Descripción editada con sede asignada');
  await dlg.getByRole('button', { name: 'Guardar almacén' }).click();
  await page.getByText('Almacén actualizado').waitFor();
  assert.equal(sql(`SELECT wp.description||' | '||wp.site_id||' | '||wp.revision FROM inventory_warehouse_profiles wp JOIN warehouses w ON w.id=wp.warehouse_id WHERE w.code='${code}'`), `Descripción editada con sede asignada | ${sedeAlm} | 6`);
  ok('editar la descripción conserva la sede del almacén (BD: site_id sin cambio, revisión 6)');

  // 6. Ámbitos: costeo, caducidad (solo las categorías que no caducan), reorden, conteos y compras con un solo motivo.
  const scopes = ['inventario.costeo', 'inventario.caducidad', 'inventario.reorden', 'inventario.conteos', 'inventario.compras'];
  const r0 = scopes.map(rev);
  const metodo = vigente('inventario.costeo').metodo === 'estandar' ? 'promedio_ponderado' : 'estandar';
  // Valores distintos de los vigentes: el recorrido se puede repetir sobre la misma base (sin cambios no hay versión nueva).
  const otro = (actual, a, b) => (actual === a ? b : a);
  const historial = otro(vigente('inventario.reorden').dias_historial_consumo, 45, 46);
  const critico = otro(vigente('inventario.reorden').critico_pct_minimo, 40, 41);
  const tolerancia = otro(vigente('inventario.conteos').tolerancia_pct, 2.5, 3.5);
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
  await con.getByLabel('Tolerancia (%)').fill(String(tolerancia));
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
  assert.equal(vigente('inventario.conteos').conteo_ciego, !ciego);
  assert.equal(vigente('inventario.conteos').tolerancia_pct, tolerancia);
  assert.equal(vigente('inventario.compras').tolerancia_recepcion_pct, sobre);
  ok(`caducidad con solo sus categorías (sin revisión nueva); los otros 4 ámbitos de Inventarios guardados con un motivo (BD revisiones ${scopes.map(rev).join(', ')})`);

  // 7. Catálogo de categorías de inventario y avisos de Inventarios.
  const cat = page.getByRole('region', { name: 'Categorías de inventario' });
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
