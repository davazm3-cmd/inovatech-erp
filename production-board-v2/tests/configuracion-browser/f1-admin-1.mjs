import assert from 'node:assert/strict';
import { chromium, abrir, irA, shot, sql } from './pw.mjs';
const sufijo = Date.now().toString(36).slice(-5);
const browser = await chromium.launch({ headless: true });
const ok = (m) => console.log(`✔ ${m}`);
try {
  const { page, errores } = await abrir(browser, 'admin-lab');
  await page.getByRole('button', { name: 'Configuración', exact: true }).click();
  await page.getByRole('heading', { name: 'Mi cuenta', level: 2 }).waitFor();

  // 1. Resumen lateral con cifras del servidor.
  const resumen = page.getByRole('group', { name: 'Métricas de configuración' });
  await resumen.getByText('Usuarios activos').waitFor();
  await page.waitForFunction(() => !document.querySelector('[aria-label="Métricas de configuración"]').textContent.includes('…'));
  const activosBD = sql("SELECT count(*) FROM users WHERE active");
  const rolesBD = sql("SELECT count(*) FROM roles");
  const sedesBD = sql("SELECT count(*) FROM sites WHERE active");
  const tiles = await resumen.locator('button').allInnerTexts();
  console.log('  tiles:', tiles.map((t) => t.replace(/\n/g, ' ')).join(' | '));
  assert.ok(tiles.some((t) => t.startsWith(`${activosBD}\n`) && t.includes('Usuarios activos')));
  assert.ok(tiles.some((t) => t.startsWith(`${rolesBD}\n`) && t.includes('Roles')));
  assert.ok(tiles.some((t) => t.startsWith(`${sedesBD}\n`) && t.includes('Sede')));
  ok(`resumen lateral = BD (usuarios activos ${activosBD}, roles ${rolesBD}, sedes activas ${sedesBD})`);

  // 2. Ámbito versionado: Datos generales → nombre del laboratorio, con motivo.
  await irA(page, 'Laboratorio');
  const general = page.getByRole('region', { name: 'Datos generales' });
  const nombre = general.getByLabel('Nombre del laboratorio');
  await nombre.waitFor();
  const revAntes = sql("SELECT revision FROM settings_current WHERE scope='laboratorio.general'");
  const nuevoNombre = `LAB INOVATECH · ensayo ${sufijo}`;
  await nombre.fill(nuevoNombre);
  await page.getByText('Tienes cambios sin guardar en 1 sección').waitFor();
  const guardar = page.getByRole('button', { name: 'Guardar cambios' });
  assert.equal(await guardar.isDisabled(), true, 'sin motivo no se guarda');
  await page.getByLabel('Motivo del cambio').fill(`Recorrido navegador ${sufijo}`);
  await guardar.click();
  await page.getByRole('region', { name: 'Cambios sin guardar' }).waitFor({ state: 'detached' });
  await page.locator('[data-sonner-toast]').getByText('Configuración guardada').first().waitFor();
  const v = sql(`SELECT v.revision, v.payload->>'nombre', v.reason FROM settings_current s JOIN settings_versions v USING (laboratory_id,scope,revision) WHERE s.scope='laboratorio.general'`);
  assert.equal(v, `${Number(revAntes) + 1} | ${nuevoNombre} | Recorrido navegador ${sufijo}`);
  ok(`laboratorio.general guardado desde la interfaz: BD = ${v}`);
  await page.reload();
  await page.getByRole('button', { name: 'Configuración', exact: true }).click();
  await irA(page, 'Laboratorio');
  assert.equal(await page.getByRole('region', { name: 'Datos generales' }).getByLabel('Nombre del laboratorio').inputValue(), nuevoNombre);
  ok('tras recargar, el valor persiste');

  // 3. Validación de cliente: relleno fuera de rango no se envía.
  const folio = page.getByRole('region', { name: 'Folio de órdenes' });
  await folio.getByLabel('Dígitos del consecutivo').fill('15');
  await page.getByLabel('Motivo del cambio').fill('Prueba de validación');
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await folio.getByText('Debe estar entre 1 y 10.').waitFor();
  assert.equal(sql("SELECT revision FROM settings_current WHERE scope='ordenes.folio'"), '1');
  ok('validación de cliente: relleno 15 rechazado sin llamar al servidor (ordenes.folio sigue en revisión 1)');
  // Guardia de cambios sin guardar al cambiar de categoría.
  await irA(page, 'Identidad y contacto');
  await page.getByRole('alertdialog').getByText('Tienes cambios sin guardar').waitFor();
  await page.getByRole('button', { name: 'Cancelar' }).click();
  await page.getByRole('heading', { name: 'Laboratorio', level: 2 }).waitFor();
  await page.getByRole('button', { name: 'Descartar', exact: true }).click();
  assert.equal(await folio.getByLabel('Dígitos del consecutivo').inputValue(), '4');
  ok('guardia de salida: confirmación al cambiar de categoría; «Descartar» restaura el valor vigente');

  // 4. Sedes: alta, edición y baja lógica.
  const sedes = page.getByRole('region', { name: 'Sedes' });
  await sedes.getByRole('button', { name: 'Agregar sede' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel('Código').fill(`rec${sufijo}`);
  await dlg.getByLabel('Nombre').fill(`Sede recorrido ${sufijo} · SINTÉTICA`);
  await dlg.getByLabel('Dirección (opcional)').fill('Dirección de ensayo');
  await dlg.getByRole('button', { name: 'Agregar sede' }).click();
  await page.locator('[data-sonner-toast]').getByText('Sede agregada').first().waitFor();
  assert.equal(sql(`SELECT display_name||' | '||active FROM sites WHERE code='rec${sufijo}'`), `Sede recorrido ${sufijo} · SINTÉTICA | true`);
  ok('sede creada desde la interfaz (BD)');
  await page.waitForFunction((n) => [...document.querySelectorAll('[aria-label="Métricas de configuración"] button')].some((b) => b.textContent.startsWith(String(n))), Number(sedesBD) + 1);
  ok('el resumen lateral se actualizó (sedes activas +1)');
  await sedes.getByRole('button', { name: `Acciones de Sede recorrido ${sufijo} · SINTÉTICA` }).click();
  await page.getByRole('menuitem', { name: 'Dar de baja' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Dar de baja' }).click();
  await page.locator('[data-sonner-toast]').getByText('Sede dada de baja').first().waitFor();
  assert.equal(sql(`SELECT active||' | '||revision FROM sites WHERE code='rec${sufijo}'`), 'false | 2');
  ok('sede dada de baja (baja lógica, revisión 2)');

  // 5. Personal operativo: alta y baja lógica.
  const personal = page.getByRole('region', { name: 'Personal operativo' });
  await personal.getByRole('button', { name: 'Agregar persona' }).click();
  const dp = page.getByRole('dialog');
  await dp.getByLabel('Código de empleado').fill(`REC-${sufijo}`);
  await dp.getByLabel('Nombre').fill(`Persona recorrido ${sufijo} · SINTÉTICA`);
  await dp.getByLabel('Puesto').fill('Técnico de ensayo');
  await dp.getByLabel('Sede').selectOption({ label: 'Sede Norte · SINTÉTICA' });
  await dp.getByRole('group', { name: 'Roles operativos' }).getByRole('button', { name: 'Técnico' }).click();
  await dp.getByRole('group', { name: 'Especialidades' }).getByRole('button', { name: 'Fija' }).click();
  await dp.getByRole('button', { name: 'Agregar persona' }).click();
  await page.locator('[data-sonner-toast]').getByText('Persona agregada').first().waitFor();
  assert.equal(sql(`SELECT sm.display_name||' | '||sm.operational_roles::text||' | '||sm.specialties::text||' | '||s.code FROM staff_members sm JOIN sites s ON s.id=sm.site_id WHERE sm.employee_code='REC-${sufijo}'`),
    `Persona recorrido ${sufijo} · SINTÉTICA | {tecnico} | {fija} | norte`);
  ok('persona creada desde la interfaz (BD)');
  await personal.getByRole('button', { name: `Acciones de Persona recorrido ${sufijo} · SINTÉTICA` }).click();
  await page.getByRole('menuitem', { name: 'Dar de baja' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Dar de baja' }).click();
  await page.locator('[data-sonner-toast]').getByText('Persona dada de baja').first().waitFor();
  assert.equal(sql(`SELECT active FROM staff_members WHERE employee_code='REC-${sufijo}'`), 'f');
  ok('persona dada de baja (baja lógica en BD)');
  await shot(page, 'r1-laboratorio');
  console.log('errores de página:', errores.filter((e) => !e.includes('401')).join('\n') || 'ninguno');
} finally { await browser.close(); }
