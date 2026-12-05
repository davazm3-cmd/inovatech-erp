// Fase 2 · Estaciones, líneas y flujo por línea (API de Rutas) como admin-lab, con verificación en BD.
import assert from 'node:assert/strict';
import { chromium, abrir, irA, shot, sql } from './pw.mjs';
import { abrirModulo } from '../_modulos.mjs';
const sufijo = Date.now().toString(36).slice(-5);
const browser = await chromium.launch({ headless: true });
const ok = (m) => console.log(`✔ ${m}`);
const TECNICO = 'a0000000-0000-4000-8000-000000000003';
try {
  const { page, errores } = await abrir(browser, 'admin-lab');
  await abrirModulo(page, 'Configuración');
  await irA(page, 'Estaciones y rutas');
  const est = page.getByRole('region', { name: 'Estaciones del flujo productivo' });
  await est.getByRole('button', { name: 'Agregar estación' }).waitFor();
  const activasBD = sql('SELECT count(*) FROM stations WHERE active');
  await est.getByText(`${activasBD} estaciones activas`).waitFor();
  ok(`lista real: ${activasBD} estaciones activas (BD)`);

  // 1. Alta con código generado, responsable y sede.
  const nombre = `Pulido recorrido ${sufijo}`;
  await est.getByRole('button', { name: 'Agregar estación' }).click();
  let dlg = page.getByRole('dialog');
  await dlg.getByLabel('Nombre').fill(nombre);
  await dlg.getByLabel('Responsable').selectOption(TECNICO);
  assert.equal(await dlg.getByLabel('Sede').count(), 0, 'sedes apagadas: el diálogo no muestra la sede');
  await dlg.getByRole('button', { name: 'Agregar estación' }).click();
  await page.getByText('Estación agregada').waitFor();
  const fila = sql(`SELECT code||' | '||kind||' | '||on_board||' | '||active||' | '||revision||' | '||(responsible_user_id='${TECNICO}')||' | '||(site_id IS NULL) FROM stations WHERE label='${nombre}'`);
  const code = fila.split(' | ')[0];
  assert.match(code, /^pulido_recorrido_/);
  assert.equal(fila, `${code} | operativa | true | true | 1 | true | true`);
  await est.getByText(code, { exact: true }).waitFor();
  ok(`estación creada con código generado ${code}, responsable y sin sede (apagadas) (BD revisión 1)`);

  // 2. Edición con revisión: descripción y fuera del tablero.
  await est.getByRole('button', { name: `Acciones de ${nombre}` }).click();
  await page.getByRole('menuitem', { name: 'Editar…' }).click();
  dlg = page.getByRole('dialog');
  await dlg.getByLabel('Descripción (opcional)').fill('Estación de prueba del recorrido SINTÉTICO');
  await dlg.getByRole('switch', { name: 'Visible en el tablero' }).click();
  await dlg.getByRole('button', { name: 'Guardar estación' }).click();
  await page.getByText('Estación actualizada').waitFor();
  assert.equal(sql(`SELECT on_board||' | '||description||' | '||revision FROM stations WHERE code='${code}'`), 'false | Estación de prueba del recorrido SINTÉTICO | 2');
  await est.locator('li', { hasText: code }).getByText('fuera del tablero').waitFor();
  ok('estación editada: descripción y fuera del tablero (BD revisión 2)');

  // 2b. Sedes apagadas: con una sede asignada por SQL, editar otro campo por la interfaz no la borra.
  const sedeEst = sql(`UPDATE stations SET site_id=(SELECT id FROM sites WHERE code='centro'), revision=revision+1 WHERE code='${code}' RETURNING site_id`).split('\n')[0].trim();
  assert.ok(sedeEst, 'la estación quedó con sede asignada');
  await page.reload();
  await abrirModulo(page, 'Configuración');
  await irA(page, 'Estaciones y rutas');
  await est.getByRole('button', { name: 'Agregar estación' }).waitFor();
  await est.getByRole('button', { name: `Acciones de ${nombre}` }).click();
  await page.getByRole('menuitem', { name: 'Editar…' }).click();
  dlg = page.getByRole('dialog');
  assert.equal(await dlg.getByLabel('Sede').count(), 0, 'el diálogo de estación no muestra la sede');
  await dlg.getByLabel('Descripción (opcional)').fill('Descripción editada con sede asignada');
  await dlg.getByRole('button', { name: 'Guardar estación' }).click();
  await page.getByText('Estación actualizada').waitFor();
  assert.equal(sql(`SELECT description||' | '||site_id||' | '||revision FROM stations WHERE code='${code}'`), `Descripción editada con sede asignada | ${sedeEst} | 4`);
  ok('editar la descripción conserva la sede de la estación (BD: site_id sin cambio, revisión 4)');

  // 3. Reordenar: subir la nueva una posición y guardar el orden.
  const orden0 = sql('SELECT string_agg(code, \',\' ORDER BY ordinal) FROM stations').split(',');
  const pos = orden0.indexOf(code);
  await est.getByRole('button', { name: `Subir ${nombre}` }).click();
  const barra = est.getByRole('region', { name: 'Orden de estaciones sin guardar' });
  await barra.getByRole('button', { name: 'Guardar orden' }).click();
  await page.getByText('Orden de estaciones guardado').waitFor();
  const orden1 = sql('SELECT string_agg(code, \',\' ORDER BY ordinal) FROM stations').split(',');
  const esperado = [...orden0];
  [esperado[pos - 1], esperado[pos]] = [esperado[pos], esperado[pos - 1]];
  assert.deepEqual(orden1, esperado);
  await barra.waitFor({ state: 'detached' });
  ok(`orden guardado: ${code} pasó de la posición ${pos + 1} a la ${pos} (BD)`);

  // 4. Reglas del servidor: segunda estación de Calidad y desactivar una estación en uso.
  await est.getByRole('button', { name: 'Agregar estación' }).click();
  dlg = page.getByRole('dialog');
  await dlg.getByLabel('Nombre').fill(`Calidad duplicada ${sufijo}`);
  await dlg.getByLabel('Tipo').selectOption('calidad');
  await dlg.getByRole('button', { name: 'Agregar estación' }).click();
  const rechazo = await dlg.getByRole('alert').filter({ hasText: /calidad/i }).textContent();
  assert.equal(sql(`SELECT count(*) FROM stations WHERE label='Calidad duplicada ${sufijo}'`), '0');
  await dlg.getByRole('button', { name: 'Cancelar' }).click();
  ok(`segunda estación de Calidad rechazada en el diálogo: «${rechazo.trim()}» (BD sin alta)`);
  await est.getByRole('button', { name: 'Acciones de Escaneo' }).click();
  await page.getByRole('menuitem', { name: 'Desactivar' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Desactivar' }).click();
  await page.getByText('No se desactivó la estación').waitFor();
  const motivo = await page.locator('[data-sonner-toast]').filter({ hasText: 'No se desactivó la estación' }).textContent();
  assert.equal(sql("SELECT active FROM stations WHERE code='escaneo'"), 't');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancelar' }).click();
  ok(`Escaneo (en ruta publicada y con UP) no se desactiva: «${motivo.replace('No se desactivó la estación', '').trim()}» (BD activa)`);

  // 5. Desactivar y reactivar la estación nueva.
  await est.getByRole('button', { name: `Acciones de ${nombre}` }).click();
  await page.getByRole('menuitem', { name: 'Desactivar' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Desactivar' }).click();
  await page.getByText('Estación desactivada').waitFor();
  assert.equal(sql(`SELECT active FROM stations WHERE code='${code}'`), 'f');
  ok('estación nueva desactivada (BD)');

  // 6. Flujo por línea (rutas publicadas) y enlace a Producción.
  await est.getByRole('tab', { name: /Implanto/ }).click();
  const rutaImp = sql("SELECT r.code FROM production_routes r JOIN production_lines l ON l.id=r.line_id WHERE l.code='implanto' AND EXISTS (SELECT 1 FROM route_versions v WHERE v.route_id=r.id AND v.status='publicada') ORDER BY r.code LIMIT 1");
  const nodosBD = sql(`SELECT string_agg(n.label, '§' ORDER BY n.ordinal) FROM route_nodes n JOIN route_versions v ON (v.route_id,v.version)=(n.route_id,n.version) JOIN production_routes r ON r.id=n.route_id WHERE r.code='${rutaImp}' AND v.status='publicada'`).split('§');
  const tarjeta = est.locator(`[data-ruta="${rutaImp}"]`);
  await tarjeta.waitFor();
  const nodosUI = await tarjeta.locator('li > span.font-medium').allTextContents();
  assert.deepEqual(nodosUI, nodosBD);
  await shot(page, 'f2-flujo');
  ok(`flujo de Implanto: ${rutaImp} muestra ${nodosBD.length} nodos de la versión publicada, en orden (BD)`);

  // 7. Líneas: alta, edición, desactivación y regla del servidor.
  const lin = page.getByRole('region', { name: 'Líneas de producción' });
  const linea = `Línea recorrido ${sufijo}`;
  await lin.getByRole('button', { name: 'Agregar línea' }).click();
  dlg = page.getByRole('dialog');
  await dlg.getByLabel('Nombre').fill(linea);
  await dlg.getByLabel('Código (opcional)').fill(`rec_${sufijo}`);
  await dlg.getByRole('button', { name: 'Agregar línea' }).click();
  await page.getByText('Línea agregada').waitFor();
  assert.equal(sql(`SELECT label||' | '||active||' | '||revision FROM production_lines WHERE code='rec_${sufijo}'`), `${linea} | true | 1`);
  ok(`línea rec_${sufijo} creada (BD)`);
  // La nueva línea aparece de inmediato como opción en «Plazos sugeridos» (catálogo recargado al confirmar).
  const plazos = page.getByRole('region', { name: 'Plazos sugeridos de compromiso' });
  await plazos.getByRole('button', { name: 'Agregar línea' }).click();
  const n = await plazos.locator('select[aria-label^="Línea "]').count();
  await plazos.getByLabel(`Línea ${n}`).selectOption(`rec_${sufijo}`);
  await page.getByRole('region', { name: 'Cambios sin guardar' }).getByRole('button', { name: 'Descartar' }).click();
  ok('la línea nueva ya es opción en «Plazos sugeridos» sin recargar (borrador descartado)');
  await lin.getByRole('button', { name: `Acciones de ${linea}` }).click();
  await page.getByRole('menuitem', { name: 'Editar nombre…' }).click();
  dlg = page.getByRole('dialog');
  await dlg.getByLabel('Nombre').fill(`${linea} (editada)`);
  await dlg.getByRole('button', { name: 'Guardar línea' }).click();
  await page.getByText('Línea actualizada').waitFor();
  await lin.getByRole('button', { name: `Acciones de ${linea} (editada)` }).click();
  await page.getByRole('menuitem', { name: 'Desactivar' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Desactivar' }).click();
  await page.getByText('Línea desactivada').waitFor();
  assert.equal(sql(`SELECT label||' | '||active||' | '||revision FROM production_lines WHERE code='rec_${sufijo}'`), `${linea} (editada) | false | 3`);
  ok('línea renombrada y desactivada (BD revisión 3)');
  await lin.getByRole('button', { name: 'Acciones de Fija' }).click();
  await page.getByRole('menuitem', { name: 'Desactivar' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Desactivar' }).click();
  await page.getByText('No se desactivó la línea').waitFor();
  assert.equal(sql("SELECT active FROM production_lines WHERE code='fija'"), 't');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancelar' }).click();
  ok('Fija (con rutas activas) no se desactiva (BD activa)');

  // 8. Enlace a Producción › Rutas de producción (el flujo de cada línea; las estaciones y líneas solo se editan aquí, D-P5).
  await est.getByRole('button', { name: 'Abrir Rutas de producción' }).click();
  // La pestaña Rutas queda ABIERTA (no solo disponible): su sub-navegación solo existe cuando está activa.
  await page.getByRole('tablist', { name: 'Rutas de producción' }).waitFor();
  assert.equal(await page.getByText('Cambios guardados en el servidor, versionados y auditados').count(), 0);
  ok('«Abrir Rutas de producción» lleva al módulo Producción con la pestaña Rutas de producción abierta');
  console.log('errores de página:', errores.filter((e) => !e.includes('401') && !e.includes('409')).join('\n') || 'ninguno');
} finally { await browser.close(); }
