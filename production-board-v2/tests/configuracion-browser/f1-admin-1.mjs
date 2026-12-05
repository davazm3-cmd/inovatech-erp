import assert from 'node:assert/strict';
import { chromium, abrir, irA, shot, sql } from './pw.mjs';
import { abrirModulo } from '../_modulos.mjs';
const sufijo = Date.now().toString(36).slice(-5);
const browser = await chromium.launch({ headless: true });
const ok = (m) => console.log(`✔ ${m}`);
try {
  const { page, errores } = await abrir(browser, 'admin-lab');
  await abrirModulo(page, 'Configuración');
  await page.getByRole('heading', { name: 'Mi cuenta', level: 2 }).waitFor();

  // 1. Resumen lateral SIN cifras.
  // SPEC-CONFIGURACION RC-01 / D-C1 (CA-C01): David quitó las cifras «Categorías visibles», «Usuarios activos» y «Roles» (y,
  // por deducción, «Sedes activas» y «Secciones que puedes editar»). Antes: las cifras coincidían con la BD (usuarios activos,
  // roles). Ahora: ya no hay bloque de métricas ni ninguna de esas cifras (sin equivalente exacto: la cifra de la BD ya no se muestra).
  await page.getByTestId('cfg-panel-navegacion').waitFor();
  assert.equal(await page.getByRole('group', { name: 'Métricas de configuración' }).count(), 0, 'sin el bloque de métricas');
  for (const t of ['Centro de control', 'Usuarios activos', 'Categorías visibles', 'Sedes activas', 'Secciones que puedes editar', 'Tu acceso', 'Entorno']) {
    assert.equal(await page.getByTestId('panel-configuracion').getByText(t, { exact: true }).count(), 0, `el panel ya no muestra «${t}»`);
  }
  assert.equal(await page.getByRole('button', { name: /^\d+\s*(Usuarios activos|Roles)/ }).count(), 0, 'sin mosaicos de cifras');
  ok('resumen lateral: sin «Centro de control», cifras (usuarios activos, roles, categorías visibles, sedes), «Tu acceso» ni «Entorno»');

  // 2. Ámbito versionado: Datos generales → nombre del laboratorio, con motivo.
  await irA(page, 'Laboratorio');
  const general = page.getByRole('region', { name: 'Datos generales' });
  const nombre = general.getByLabel('Nombre del laboratorio');
  await nombre.waitFor();
  const revAntes = sql("SELECT revision FROM settings_current WHERE scope='laboratorio.general'");
  const nuevoNombre = `Mancilla InovvaTech · ensayo ${sufijo}`;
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
  await abrirModulo(page, 'Configuración');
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
  await irA(page, 'Identidad visual');
  await page.getByRole('alertdialog').getByText('Tienes cambios sin guardar').waitFor();
  await page.getByRole('button', { name: 'Cancelar' }).click();
  await page.getByRole('heading', { name: 'Laboratorio', level: 2 }).waitFor();
  await page.getByRole('button', { name: 'Descartar', exact: true }).click();
  assert.equal(await folio.getByLabel('Dígitos del consecutivo').inputValue(), '4');
  ok('guardia de salida: confirmación al cambiar de categoría; «Descartar» restaura el valor vigente');

  // 4. Sedes apagadas (lib/sedes.js): no hay sección ni alta de sedes en la interfaz.
  assert.equal(await page.getByRole('region', { name: 'Sedes' }).count(), 0, 'sin sección de sedes');
  ok('sin sección «Sedes» (apagadas)');

  // 5. Personal operativo: alta y baja lógica.
  const personal = page.getByRole('region', { name: 'Personal operativo' });
  await personal.getByRole('button', { name: 'Agregar persona' }).click();
  const dp = page.getByRole('dialog');
  await dp.getByLabel('Código de empleado').fill(`REC-${sufijo}`);
  await dp.getByLabel('Nombre').fill(`Persona recorrido ${sufijo} · SINTÉTICA`);
  await dp.getByLabel('Puesto').fill('Técnico de ensayo');
  assert.equal(await dp.getByLabel('Sede').count(), 0, 'el diálogo de personal no muestra la sede');
  await dp.getByRole('group', { name: 'Roles operativos' }).getByRole('button', { name: 'Técnico' }).click();
  await dp.getByRole('group', { name: 'Especialidades' }).getByRole('button', { name: 'Fija' }).click();
  await dp.getByRole('button', { name: 'Agregar persona' }).click();
  await page.locator('[data-sonner-toast]').getByText('Persona agregada').first().waitFor();
  assert.equal(sql(`SELECT sm.display_name||' | '||sm.operational_roles::text||' | '||sm.specialties::text||' | '||coalesce(s.code,'sin sede') FROM staff_members sm LEFT JOIN sites s ON s.id=sm.site_id WHERE sm.employee_code='REC-${sufijo}'`),
    `Persona recorrido ${sufijo} · SINTÉTICA | {tecnico} | {fija} | sin sede`);
  ok('persona creada desde la interfaz (BD)');
  // Sedes apagadas: con una sede asignada por SQL, editar el puesto por la interfaz no la borra.
  const sedePersona = sql(`UPDATE staff_members SET site_id=(SELECT id FROM sites WHERE code='centro'), revision=revision+1 WHERE employee_code='REC-${sufijo}' RETURNING site_id`).split('\n')[0].trim();
  assert.ok(sedePersona, 'la persona quedó con sede asignada');
  await page.reload();
  await abrirModulo(page, 'Configuración');
  await irA(page, 'Laboratorio');
  await personal.getByRole('button', { name: `Acciones de Persona recorrido ${sufijo} · SINTÉTICA` }).click();
  await page.getByRole('menuitem', { name: 'Editar…' }).click();
  await page.getByRole('dialog').getByLabel('Puesto').fill('Técnico de ensayo (editado)');
  await page.getByRole('dialog').getByRole('button', { name: 'Guardar cambios' }).click();
  await page.locator('[data-sonner-toast]').getByText('Persona actualizada').first().waitFor();
  await page.waitForFunction(() => !document.querySelector('[role="dialog"]'));
  assert.equal(sql(`SELECT position||' | '||site_id FROM staff_members WHERE employee_code='REC-${sufijo}'`), `Técnico de ensayo (editado) | ${sedePersona}`);
  ok('editar el puesto conserva la sede de la persona (BD: site_id sin cambio)');
  await personal.getByRole('button', { name: `Acciones de Persona recorrido ${sufijo} · SINTÉTICA` }).click();
  await page.getByRole('menuitem', { name: 'Dar de baja' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Dar de baja' }).click();
  await page.locator('[data-sonner-toast]').getByText('Persona dada de baja').first().waitFor();
  assert.equal(sql(`SELECT active FROM staff_members WHERE employee_code='REC-${sufijo}'`), 'f');
  ok('persona dada de baja (baja lógica en BD)');
  await shot(page, 'r1-laboratorio');
  console.log('errores de página:', errores.filter((e) => !e.includes('401')).join('\n') || 'ninguno');
} finally { await browser.close(); }
