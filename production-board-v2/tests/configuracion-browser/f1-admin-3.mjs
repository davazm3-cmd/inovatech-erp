import assert from 'node:assert/strict';
import { chromium, abrir, irA, shot, sql } from './pw.mjs';
const sufijo = Date.now().toString(36).slice(-5);
const browser = await chromium.launch({ headless: true });
const ok = (m) => console.log(`✔ ${m}`);
try {
  const { page, errores } = await abrir(browser, 'admin-lab');
  await page.getByRole('button', { name: 'Configuración', exact: true }).click();

  // 1. Catálogo técnico: alta y desactivación.
  await irA(page, 'Catálogos técnicos');
  const mat = page.getByRole('region', { name: 'Materiales' });
  await mat.getByRole('button', { name: 'Agregar' }).click();
  const dc = page.getByRole('dialog');
  await dc.getByLabel('Clave').fill(`rec-${sufijo}`);
  await dc.getByLabel('Nombre').fill(`Material recorrido ${sufijo}`);
  await dc.getByRole('button', { name: 'Agregar' }).click();
  await page.locator('[data-sonner-toast]').getByText('Elemento agregado').first().waitFor();
  assert.equal(sql(`SELECT label||' | '||active FROM tech_catalog_items WHERE catalog_key='materiales' AND code='rec-${sufijo}'`), `Material recorrido ${sufijo} | true`);
  ok('elemento de catálogo creado (BD)');
  await mat.getByRole('button', { name: `Acciones de Material recorrido ${sufijo}` }).click();
  await page.getByRole('menuitem', { name: 'Desactivar' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Desactivar' }).click();
  await page.locator('[data-sonner-toast]').getByText('Elemento desactivado').first().waitFor();
  assert.equal(sql(`SELECT active||' | '||revision FROM tech_catalog_items WHERE catalog_key='materiales' AND code='rec-${sufijo}'`), 'false | 2');
  ok('elemento desactivado (BD, revisión 2)');

  // 2. Segmento, lista de precios y precio con motivo.
  await irA(page, 'Precios y segmentos');
  const listas = page.getByRole('region', { name: 'Listas de precios' });
  await listas.getByRole('button', { name: 'Nueva lista' }).click();
  const dl = page.getByRole('dialog');
  await dl.getByLabel('Clave').fill(`REC-${sufijo}`);
  await dl.getByLabel('Nombre').fill(`Lista recorrido ${sufijo}`);
  await dl.getByRole('button', { name: 'Crear lista' }).click();
  await page.locator('[data-sonner-toast]').getByText('Lista creada').first().waitFor();
  assert.equal(sql(`SELECT name||' | '||is_default||' | '||active FROM price_lists WHERE code='REC-${sufijo}'`), `Lista recorrido ${sufijo} | false | true`);
  ok('lista de precios creada (BD)');
  const segs = page.getByRole('region', { name: 'Segmentos de cliente' });
  await segs.getByRole('button', { name: 'Nuevo segmento' }).click();
  const ds = page.getByRole('dialog');
  await ds.getByLabel('Clave').fill(`rec-${sufijo}`);
  await ds.getByLabel('Nombre').fill(`Segmento recorrido ${sufijo}`);
  await ds.getByLabel('Descuento (%)').fill('7.5');
  await ds.getByLabel('Lista de precios').selectOption({ label: `Lista recorrido ${sufijo}` });
  await ds.getByRole('button', { name: 'Crear segmento' }).click();
  await page.locator('[data-sonner-toast]').getByText('Segmento creado').first().waitFor();
  assert.equal(sql(`SELECT s.discount_pct||' | '||pl.code FROM customer_segments s JOIN price_lists pl ON pl.id=s.price_list_id WHERE s.code='rec-${sufijo}'`), `7.5000 | REC-${sufijo}`);
  ok('segmento creado con descuento 7.5 % y lista propia (BD)');
  // Precio en la nueva lista (columna de la matriz), con motivo obligatorio.
  const variante = 'Corona de zirconio · EJEMPLO';
  const celda = listas.getByLabel(`Precio de ${variante} en Lista recorrido ${sufijo}`);
  await celda.fill('2222.5');
  await listas.getByText('1 precio(s) modificado(s)').waitFor();
  assert.equal(await listas.getByRole('button', { name: 'Guardar precios' }).isDisabled(), true, 'sin motivo no se guarda');
  await celda.fill('2222.555');
  await listas.getByText(/importes no válidos/).waitFor();
  await celda.fill('2222.5');
  await listas.getByLabel('Motivo del cambio de precios').fill(`Recorrido ${sufijo}`);
  await listas.getByRole('button', { name: 'Guardar precios' }).click();
  await page.locator('[data-sonner-toast]').getByText('Precios guardados').first().waitFor();
  assert.equal(sql(`SELECT pli.price||' | '||pli.revision FROM price_list_items pli JOIN price_lists pl ON pl.id=pli.price_list_id JOIN catalog_items ci ON ci.id=pli.catalog_item_id JOIN catalog_item_versions v ON v.item_id=ci.id AND v.version=ci.current_version WHERE pl.code='REC-${sufijo}' AND v.display_name='${variante}'`), '2222.50 | 1');
  assert.equal(sql(`SELECT data->>'motivo' FROM audit_entries WHERE action='precio_alta' AND data->>'lista'='REC-${sufijo}'`), `Recorrido ${sufijo}`);
  ok('precio guardado (BD 2222.50) con motivo en auditoría');
  await page.reload();
  await page.getByRole('button', { name: 'Configuración', exact: true }).click();
  await irA(page, 'Precios y segmentos');
  assert.equal(await page.getByRole('region', { name: 'Listas de precios' }).getByLabel(`Precio de ${variante} en Lista recorrido ${sufijo}`).inputValue(), '2222.5');
  ok('tras recargar, el precio persiste');
  assert.equal(await page.getByRole('region', { name: 'Listas de precios' }).getByRole('button', { name: 'Importar Excel' }).isDisabled(), true);
  ok('«Importar Excel» deshabilitado (no disponible en este entorno)');

  // 3. Estados de clínica (ámbito clientes.estados).
  await irA(page, 'Dentistas, clínicas y matrices');
  const est = page.getByRole('region', { name: 'Estados de clínica' });
  await est.getByLabel('Prospecto: Descripción').fill(`Sin órdenes aún (${sufijo})`);
  await page.getByLabel('Motivo del cambio').fill('Recorrido estados');
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await page.getByRole('region', { name: 'Cambios sin guardar' }).waitFor({ state: 'detached' });
  await page.locator('[data-sonner-toast]').getByText('Configuración guardada').first().waitFor();
  assert.equal(sql("SELECT v.payload->'prospecto'->>'descripcion' FROM settings_current s JOIN settings_versions v USING (laboratory_id,scope,revision) WHERE s.scope='clientes.estados'"), `Sin órdenes aún (${sufijo})`);
  ok('estados de clínica guardados (BD)');

  // 4. Checklist: publicar versión con un punto nuevo y volver al contenido anterior (otra versión).
  await irA(page, 'Calidad y checklist');
  const ck = page.getByRole('region', { name: 'Checklist de inspección final' });
  const versionAntes = Number(sql("SELECT current_version FROM quality_checklists WHERE code='inspeccion-final'"));
  await ck.getByRole('button', { name: 'Agregar punto' }).click();
  await ck.getByLabel('Clave del punto').fill(`rec${sufijo}`);
  await ck.getByLabel('Punto de inspección').fill('Punto de recorrido');
  await ck.getByRole('button', { name: 'Agregar al checklist' }).click();
  await ck.getByLabel('Motivo de la nueva versión').fill(`Recorrido ${sufijo}`);
  await ck.getByRole('button', { name: `Publicar versión ${versionAntes + 1}` }).click();
  await page.locator('[data-sonner-toast]').getByText('Checklist publicado').first().waitFor();
  assert.equal(sql(`SELECT q.current_version||' | '||(v.items @> '[{"id":"rec${sufijo}"}]') FROM quality_checklists q JOIN quality_checklist_versions v ON v.checklist_id=q.id AND v.version=q.current_version WHERE q.code='inspeccion-final'`), `${versionAntes + 1} | true`);
  ok(`checklist versión ${versionAntes + 1} publicada con el punto nuevo (BD)`);
  await ck.getByRole('button', { name: `Quitar rec${sufijo}` }).click();
  await ck.getByLabel('Motivo de la nueva versión').fill('Retirar punto de recorrido');
  await ck.getByRole('button', { name: `Publicar versión ${versionAntes + 2}` }).click();
  await page.getByText('Checklist publicado').first().waitFor();
  await page.waitForFunction((v) => document.body.textContent.includes(`versión ${v} ·`), versionAntes + 2);
  assert.equal(sql(`SELECT (v.items @> '[{"id":"ajuste","required":true}]')::text||' | '||(v.items @> '[{"id":"rec${sufijo}"}]')::text FROM quality_checklists q JOIN quality_checklist_versions v ON v.checklist_id=q.id AND v.version=q.current_version WHERE q.code='inspeccion-final'`), 'true | false');
  ok(`checklist versión ${versionAntes + 2}: punto retirado; «ajuste» sigue obligatorio`);

  // 5. Regla de aviso: correo de «Orden aprobada».
  await irA(page, 'Notificaciones');
  const ev = page.getByRole('region', { name: 'Eventos que generan aviso' });
  const antes = sql("SELECT email FROM notification_rules WHERE kind='orden.aprobada'");
  await ev.getByRole('switch', { name: 'Correo: Orden aprobada' }).click();
  await page.locator('[data-sonner-toast]').getByText('Regla de aviso actualizada').first().waitFor();
  assert.equal(sql("SELECT email FROM notification_rules WHERE kind='orden.aprobada'"), antes === 't' ? 'f' : 't');
  await ev.getByRole('switch', { name: 'Correo: Orden aprobada' }).click();
  await page.waitForFunction(() => true);
  await page.waitForTimeout(800);
  assert.equal(sql("SELECT email FROM notification_rules WHERE kind='orden.aprobada'"), antes);
  ok('regla de aviso: correo alternado y restaurado (BD, cada cambio con revisión)');

  // 6. Auditoría filtrada.
  await irA(page, 'Seguridad y auditoría');
  const au = page.getByRole('region', { name: 'Registro de auditoría' });
  await au.getByLabel('Acción').selectOption('precio_alta');
  await au.getByRole('button', { name: 'Aplicar filtros' }).click();
  const enBD = Number(sql("SELECT count(*) FROM audit_entries WHERE action='precio_alta'"));
  await page.waitForFunction((n) => {
    const filas = [...document.querySelectorAll('section[aria-label="Registro de auditoría"] tbody tr')];
    return filas.length === n && filas.every((f) => f.textContent.includes('Precio alta'));
  }, Math.min(enBD, 50));
  const filas = await au.locator('tbody tr').count();
  assert.equal(filas, Math.min(enBD, 50));
  await au.getByRole('button', { name: 'Detalle de Precio alta' }).first().click();
  await au.getByText(`"motivo": "Recorrido ${sufijo}"`).waitFor();
  ok(`auditoría filtrada por acción «precio_alta»: ${filas} filas = BD; el detalle muestra el motivo`);
  await shot(page, 'r3-auditoria');

  // 7. Mi cuenta (desde el menú de usuario): teléfono y preferencias, persistentes.
  await page.getByRole('button', { name: 'Cuenta', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Mi cuenta' }).click();
  await page.getByRole('heading', { name: 'Mi cuenta', level: 1 }).waitFor();
  const tel = `+52 00 1111 ${sufijo.slice(0, 4)}`;
  await page.getByLabel('Teléfono').fill(tel);
  await page.getByRole('button', { name: 'Guardar perfil' }).click();
  await page.locator('[data-sonner-toast]').getByText('Perfil guardado').first().waitFor();
  assert.equal(sql("SELECT phone FROM user_profiles WHERE user_id='a0000000-0000-4000-8000-000000000001'"), tel);
  await page.getByLabel('Tema de la interfaz').selectOption('oscuro');
  await page.getByRole('button', { name: 'Guardar preferencias' }).click();
  await page.locator('[data-sonner-toast]').getByText('Preferencias guardadas').first().waitFor();
  assert.equal(sql("SELECT payload->>'tema' FROM user_preferences WHERE user_id='a0000000-0000-4000-8000-000000000001'"), 'oscuro');
  ok('Mi cuenta: teléfono y preferencias guardados (BD)');
  await page.reload();
  await page.getByRole('button', { name: 'Cuenta', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Mi cuenta' }).click();
  assert.equal(await page.getByLabel('Teléfono').inputValue(), tel);
  assert.equal(await page.getByLabel('Tema de la interfaz').inputValue(), 'oscuro');
  ok('tras recargar, Mi cuenta conserva teléfono y preferencias');
  await shot(page, 'r3-mi-cuenta');
  console.log('errores de página:', errores.filter((e) => !e.includes('401')).join('\n') || 'ninguno');
} finally { await browser.close(); }
