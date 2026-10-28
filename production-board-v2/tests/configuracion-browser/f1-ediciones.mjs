import assert from 'node:assert/strict';
import { chromium, abrir, irA, sql } from './pw.mjs';
const sufijo = Date.now().toString(36).slice(-5);
const browser = await chromium.launch({ headless: true });
const ok = (m) => console.log(`✔ ${m}`);
try {
  const { page, errores } = await abrir(browser, 'admin-lab');
  await page.getByRole('button', { name: 'Configuración', exact: true }).click();
  await irA(page, 'Laboratorio');

  // Sede: editar nombre y dirección.
  const sedes = page.getByRole('region', { name: 'Sedes' });
  await sedes.getByRole('button', { name: 'Acciones de Sede Sur · SINTÉTICA' }).click();
  await page.getByRole('menuitem', { name: 'Editar…' }).click();
  const ds = page.getByRole('dialog');
  await ds.getByLabel('Dirección (opcional)').fill(`Dirección de ensayo 3 (${sufijo})`);
  await ds.getByRole('button', { name: 'Guardar sede' }).click();
  await page.locator('[data-sonner-toast]').getByText('Sede actualizada').first().waitFor();
  assert.equal(sql("SELECT address FROM sites WHERE code='sur'"), `Dirección de ensayo 3 (${sufijo})`);
  ok('sede editada desde su diálogo (BD)');

  // Personal: editar puesto y vincular una cuenta libre (no concede permisos).
  const personal = page.getByRole('region', { name: 'Personal operativo' });
  const revPersona = Number(sql("SELECT revision FROM staff_members WHERE employee_code='MEN-02'"));
  await personal.getByRole('button', { name: 'Acciones de Raúl Pacheco · SINTÉTICO' }).click();
  await page.getByRole('menuitem', { name: 'Editar…' }).click();
  const dp = page.getByRole('dialog');
  await dp.getByLabel('Puesto').fill(`Mensajero de ruta ${sufijo}`);
  await dp.getByLabel('Cuenta de acceso vinculada').selectOption({ label: 'Paola Ríos · Recepción SINTÉTICA' });
  await dp.getByRole('button', { name: 'Guardar cambios' }).click();
  await page.locator('[data-sonner-toast]').getByText('Persona actualizada').first().waitFor();
  assert.equal(sql("SELECT sm.position||' | '||u.display_name||' | '||sm.revision FROM staff_members sm JOIN users u ON u.id=sm.user_id WHERE sm.employee_code='MEN-02'"),
    `Mensajero de ruta ${sufijo} | Paola Ríos · Recepción SINTÉTICA | ${revPersona + 1}`);
  ok(`persona editada y vinculada a una cuenta (BD, revisión ${revPersona + 1})`);
  // Desvincular para dejar el dato como estaba.
  await personal.getByRole('button', { name: 'Acciones de Raúl Pacheco · SINTÉTICO' }).click();
  await page.getByRole('menuitem', { name: 'Editar…' }).click();
  await page.getByRole('dialog').getByLabel('Cuenta de acceso vinculada').selectOption({ label: 'Sin cuenta' });
  await page.getByRole('dialog').getByRole('button', { name: 'Guardar cambios' }).click();
  await page.getByText('Persona actualizada').first().waitFor();
  await page.waitForFunction(() => !document.querySelector('[role="dialog"]'));
  assert.equal(sql("SELECT coalesce(user_id::text,'sin cuenta') FROM staff_members WHERE employee_code='MEN-02'"), 'sin cuenta');
  ok('vínculo retirado (BD)');

  // Catálogo: editar etiqueta.
  await irA(page, 'Catálogos técnicos');
  const colores = page.getByRole('region', { name: 'Colores dentales' });
  await colores.getByRole('button', { name: 'Acciones de Blanco dental' }).click();
  await page.getByRole('menuitem', { name: 'Editar…' }).click();
  await page.getByRole('dialog').getByLabel('Descripción (opcional)').fill(`Tonos de blanqueamiento (${sufijo})`);
  await page.getByRole('dialog').getByRole('button', { name: 'Guardar' }).click();
  await page.locator('[data-sonner-toast]').getByText('Elemento actualizado').first().waitFor();
  assert.equal(sql("SELECT description FROM tech_catalog_items WHERE catalog_key='colores' AND code='blanco'"), `Tonos de blanqueamiento (${sufijo})`);
  ok('elemento de catálogo editado (BD)');

  // Segmento: cambiar la descripción y restaurarla (sin «Descuento (%)», David 2026-10-19: el descuento va en el precio de su
  // lista); lista: marcar otra como predeterminada y devolverla; precio manual.
  await irA(page, 'Precios y segmentos');
  const segs = page.getByRole('region', { name: 'Segmentos de cliente' });
  const descOriginal = sql("SELECT coalesce(description,'') FROM customer_segments WHERE code='estandar'");
  await segs.getByRole('button', { name: 'Acciones de Estándar' }).click();
  await page.getByRole('menuitem', { name: 'Editar…' }).click();
  await page.getByRole('dialog').getByLabel('Descripción (opcional)').fill(`Segmento editado ${sufijo}`);
  await page.getByRole('dialog').getByRole('button', { name: 'Guardar segmento' }).click();
  await page.locator('[data-sonner-toast]').getByText('Segmento actualizado').first().waitFor();
  assert.equal(sql("SELECT description FROM customer_segments WHERE code='estandar'"), `Segmento editado ${sufijo}`);
  await segs.getByRole('button', { name: 'Acciones de Estándar' }).click();
  await page.getByRole('menuitem', { name: 'Editar…' }).click();
  await page.getByRole('dialog').getByLabel('Descripción (opcional)').fill(descOriginal);
  await page.getByRole('dialog').getByRole('button', { name: 'Guardar segmento' }).click();
  await page.getByText('Segmento actualizado').first().waitFor();
  await page.waitForFunction(() => !document.querySelector('[role="dialog"]'));
  assert.equal(sql("SELECT coalesce(description,'') FROM customer_segments WHERE code='estandar'"), descOriginal);
  ok('segmento: descripción editada y restaurada (BD)');
  const listas = page.getByRole('region', { name: 'Listas de precios' });
  await listas.getByRole('button', { name: 'Editar lista Lista Premium · EJEMPLO' }).click();
  await page.getByRole('dialog').getByRole('switch', { name: 'Lista predeterminada' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Guardar lista' }).click();
  await page.locator('[data-sonner-toast]').getByText('Lista actualizada').first().waitFor();
  assert.equal(sql('SELECT string_agg(code, \',\') FROM price_lists WHERE is_default'), 'PREMIUM');
  await listas.getByRole('button', { name: 'Editar lista Lista general · EJEMPLO' }).click();
  await page.getByRole('dialog').getByRole('switch', { name: 'Lista predeterminada' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Guardar lista' }).click();
  await page.getByText('Lista actualizada').first().waitFor();
  await page.waitForFunction(() => !document.querySelector('[role="dialog"]'));
  assert.equal(sql('SELECT string_agg(code, \',\') FROM price_lists WHERE is_default'), 'GENERAL');
  ok('lista predeterminada: cambia a PREMIUM y vuelve a GENERAL (una sola a la vez, BD)');
  // Precio manual («Agregar precio manual»): par lista activa × variante sin precio; si no hay, se crea una lista nueva.
  let par = sql("SELECT l.name||'|'||v.display_name||'|'||l.code FROM price_lists l CROSS JOIN catalog_items i JOIN catalog_item_versions v ON v.item_id=i.id AND v.version=i.current_version WHERE l.active AND NOT EXISTS (SELECT 1 FROM price_list_items p WHERE p.price_list_id=l.id AND p.catalog_item_id=i.id) ORDER BY l.name,v.display_name LIMIT 1");
  if (!par) {
    await listas.getByRole('button', { name: 'Nueva lista' }).click();
    await page.getByRole('dialog').getByLabel('Clave').fill(`MAN-${sufijo}`);
    await page.getByRole('dialog').getByLabel('Nombre').fill(`Lista manual ${sufijo}`);
    await page.getByRole('dialog').getByRole('button', { name: 'Crear lista' }).click();
    await page.locator('[data-sonner-toast]').getByText('Lista creada').first().waitFor();
    par = sql(`SELECT l.name||'|'||v.display_name||'|'||l.code FROM price_lists l CROSS JOIN catalog_items i JOIN catalog_item_versions v ON v.item_id=i.id AND v.version=i.current_version WHERE l.code='MAN-${sufijo}' ORDER BY v.display_name LIMIT 1`);
  }
  const [lista, variante, codigo] = par.split('|');
  await listas.getByRole('button', { name: 'Agregar precio manual' }).click();
  const opcion = await listas.getByLabel('Variante del catálogo').locator('option').filter({ hasText: variante }).first().getAttribute('value');
  await listas.getByLabel('Variante del catálogo').selectOption(opcion);
  await listas.getByLabel(`Precio en ${lista}`).fill('999');
  await listas.getByRole('button', { name: 'Agregar a la lista' }).click();
  await listas.getByLabel('Motivo del cambio de precios').fill(`Precio manual ${sufijo}`);
  await listas.getByRole('button', { name: 'Guardar precios' }).click();
  await page.locator('[data-sonner-toast]').getByText('Precios guardados').first().waitFor();
  assert.equal(sql(`SELECT p.price FROM price_list_items p JOIN price_lists l ON l.id=p.price_list_id JOIN catalog_items i ON i.id=p.catalog_item_id JOIN catalog_item_versions v ON v.item_id=i.id AND v.version=i.current_version WHERE l.code='${codigo}' AND v.display_name='${variante.replace(/'/g, "''")}'`), '999.00');
  ok(`«Agregar precio manual»: ${variante} en ${lista} = 999.00 (BD)`);

  // Regla de aviso: cambiar la audiencia y restaurarla.
  await irA(page, 'Notificaciones');
  const ev = page.getByRole('region', { name: 'Eventos que generan aviso' });
  const original = sql("SELECT coalesce(audience_permission,'') FROM notification_rules WHERE kind='equipos.falla'");
  await ev.getByLabel('Destinatario de Equipo en falla').selectOption('produccion.supervisar');
  await page.locator('[data-sonner-toast]').getByText('Regla de aviso actualizada').first().waitFor();
  assert.equal(sql("SELECT audience_permission FROM notification_rules WHERE kind='equipos.falla'"), 'produccion.supervisar');
  await page.waitForTimeout(600);
  await ev.getByLabel('Destinatario de Equipo en falla').selectOption(original);
  await page.waitForTimeout(800);
  assert.equal(sql("SELECT coalesce(audience_permission,'') FROM notification_rules WHERE kind='equipos.falla'"), original);
  ok('regla de aviso: audiencia cambiada y restaurada (BD)');
  console.log('errores de página:', errores.filter((e) => !e.includes('401')).join('\n') || 'ninguno');
} finally { await browser.close(); }
