import assert from 'node:assert/strict';
import { chromium, abrir, irA, shot, sql } from './pw.mjs';
const sufijo = Date.now().toString(36).slice(-5);
const browser = await chromium.launch({ headless: true });
const ok = (m) => console.log(`✔ ${m}`);
try {
  const { page, errores } = await abrir(browser, 'admin-lab');
  await page.getByRole('button', { name: 'Configuración', exact: true }).click();
  await irA(page, 'Usuarios, roles y permisos');
  const usuarios = page.getByRole('region', { name: 'Usuarios del laboratorio' });
  await usuarios.getByText('Ana García · Admin SINTÉTICA').first().waitFor();

  // 1. Invitación registrada (sin correo): el enlace de un solo uso se muestra una vez; la base guarda solo su huella. Cancelación.
  await usuarios.getByRole('button', { name: 'Invitar usuario' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByText('Este sistema no envía correos').waitFor();
  const email = `persona-${sufijo}@example.invalid`;
  await dlg.getByLabel('Correo').fill(email);
  await dlg.getByLabel('Nombre').fill(`Persona invitada ${sufijo} · SINTÉTICA`);
  await dlg.getByRole('group', { name: 'Roles propuestos' }).getByRole('button', { name: 'Calidad', exact: true }).click();
  await dlg.getByRole('button', { name: 'Registrar invitación' }).click();
  await page.locator('[data-sonner-toast]').getByText('Invitación registrada').first().waitFor();
  await dlg.getByText('Se muestra una sola vez.').waitFor();
  const enlace = await dlg.getByLabel('Enlace de invitación').inputValue();
  assert.match(enlace, /\/auth\/invitacion#[A-Za-z0-9_-]{43}$/);
  assert.equal(sql(`SELECT i.status||' | '||r.label FROM user_invitations i JOIN roles r ON r.id=ANY(i.proposed_role_ids) WHERE i.email='${email}'`), 'pendiente | Calidad');
  assert.equal(sql(`SELECT code_hash=encode(sha256(convert_to('${enlace.split('#')[1]}','UTF8')),'hex') FROM user_invitations WHERE email='${email}'`), 't');
  ok(`invitación registrada en BD (pendiente, rol propuesto Calidad, solo la huella del código): ${email}`);
  await dlg.getByRole('button', { name: 'Listo' }).click();
  const fila = usuarios.getByRole('row').filter({ hasText: email });
  await fila.getByRole('button', { name: 'Cancelar' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancelar invitación' }).click();
  await page.locator('[data-sonner-toast]').getByText('Invitación cancelada').first().waitFor();
  assert.equal(sql(`SELECT status||' | '||(cancelled_by='a0000000-0000-4000-8000-000000000001') FROM user_invitations WHERE email='${email}'`), 'cancelada | true');
  ok('invitación cancelada (BD: cancelada por admin-lab, no se borra)');

  // 2. Suspender y reactivar a Recepción (cierra sus sesiones; funciones controladas).
  const nombre = 'Paola Ríos · Recepción SINTÉTICA';
  await usuarios.getByRole('button', { name: `Acciones de ${nombre}` }).click();
  await page.getByRole('menuitem', { name: 'Suspender acceso' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Suspender' }).click();
  await page.locator('[data-sonner-toast]').getByText('Usuario suspendido').first().waitFor();
  assert.equal(sql("SELECT active FROM users WHERE id='a0000000-0000-4000-8000-000000000009'"), 'f');
  ok('Recepción suspendida (BD users.active=false)');
  await usuarios.getByRole('button', { name: `Acciones de ${nombre}` }).click();
  await page.getByRole('menuitem', { name: 'Reactivar acceso' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Reactivar' }).click();
  await page.locator('[data-sonner-toast]').getByText('Usuario reactivado').first().waitFor();
  assert.equal(sql("SELECT active FROM users WHERE id='a0000000-0000-4000-8000-000000000009'"), 't');
  ok('Recepción reactivada (BD users.active=true)');
  // El administrador no puede actuar sobre su propia cuenta (deshabilitado en la interfaz; el servidor también lo rechaza).
  assert.equal(await usuarios.getByRole('button', { name: 'Acciones de Ana García · Admin SINTÉTICA' }).isDisabled(), true);
  ok('acciones sobre la propia cuenta deshabilitadas (menú de la fila inactivo)');

  // 3. Asignar y retirar un rol a Recepción (que de fábrica también tiene «Pagos y costos», DEC-5).
  await usuarios.getByRole('button', { name: `Acciones de ${nombre}` }).click();
  await page.getByRole('menuitem', { name: 'Gestionar roles…' }).click();
  const dr = page.getByRole('dialog');
  await dr.getByRole('checkbox', { name: 'Calidad' }).click();
  await dr.getByRole('button', { name: /Aplicar 1 cambio/ }).click();
  await page.locator('[data-sonner-toast]').getByText('Roles actualizados').first().waitFor();
  assert.equal(sql("SELECT string_agg(r.label, ', ' ORDER BY r.label) FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id='a0000000-0000-4000-8000-000000000009'"), 'Atención a clientes, Calidad, Pagos y costos');
  ok('rol Calidad asignado a Recepción (BD user_roles)');
  await usuarios.getByRole('button', { name: `Acciones de ${nombre}` }).click();
  await page.getByRole('menuitem', { name: 'Gestionar roles…' }).click();
  await page.getByRole('dialog').getByRole('checkbox', { name: 'Calidad' }).click();
  await page.getByRole('dialog').getByRole('button', { name: /Aplicar 1 cambio/ }).click();
  await page.getByText('Roles actualizados').first().waitFor();
  await page.waitForFunction(() => !document.querySelector('[role="dialog"]'));
  assert.equal(sql("SELECT string_agg(r.label, ', ' ORDER BY r.label) FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id='a0000000-0000-4000-8000-000000000009'"), 'Atención a clientes, Pagos y costos');
  ok('rol Calidad retirado (BD)');

  // 4. Roles: crear, editar permisos y miembros.
  const roles = page.getByRole('region', { name: 'Roles y permisos' });
  await roles.getByRole('button', { name: 'Nuevo rol' }).click();
  const drol = page.getByRole('dialog');
  const label = `Rol recorrido ${sufijo}`;
  await drol.getByLabel('Nombre del rol').fill(label);
  await drol.getByRole('checkbox', { name: 'ordenes.leer' }).click();
  await drol.getByRole('checkbox', { name: 'calidad.leer' }).click();
  assert.equal(await drol.getByRole('checkbox', { name: 'configuracion.usuarios' }).isDisabled(), true, 'el permiso protegido no se puede marcar');
  await drol.getByRole('button', { name: 'Crear rol' }).click();
  await page.locator('[data-sonner-toast]').getByText('Rol creado').first().waitFor();
  assert.equal(sql(`SELECT string_agg(rp.permission, ',' ORDER BY rp.permission) FROM roles r JOIN role_permissions rp ON rp.role_id=r.id WHERE r.label='${label}'`), 'calidad.leer,ordenes.leer');
  ok(`rol creado con 2 permisos (BD); configuracion.usuarios deshabilitado en la interfaz`);
  await roles.getByRole('button', { name: `Acciones del rol ${label}` }).click();
  await page.getByRole('menuitem', { name: 'Editar rol…' }).click();
  await page.getByRole('dialog').getByRole('checkbox', { name: 'produccion.leer' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Guardar rol' }).click();
  await page.locator('[data-sonner-toast]').getByText('Rol actualizado').first().waitFor();
  assert.equal(sql(`SELECT count(*) FROM roles r JOIN role_permissions rp ON rp.role_id=r.id WHERE r.label='${label}'`), '3');
  ok('rol editado: 3 permisos (BD)');
  await roles.getByRole('button', { name: `Acciones del rol ${label}` }).click();
  await page.getByRole('menuitem', { name: 'Miembros…' }).click();
  const dm = page.getByRole('dialog');
  await dm.getByLabel('Agregar miembro').selectOption({ label: 'Sofía Lima · Dirección SINTÉTICA' });
  await dm.getByRole('button', { name: 'Agregar' }).click();
  await page.locator('[data-sonner-toast]').getByText('Miembro agregado').first().waitFor();
  assert.equal(sql(`SELECT count(*) FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE r.label='${label}' AND ur.user_id='a0000000-0000-4000-8000-000000000008'`), '1');
  ok('Dirección agregada como miembro del rol (BD)');
  await dm.getByRole('button', { name: 'Quitar' }).click();
  await page.locator('[data-sonner-toast]').getByText('Miembro retirado').first().waitFor();
  assert.equal(sql(`SELECT count(*) FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE r.label='${label}'`), '0');
  ok('miembro retirado (BD)');
  await dm.getByRole('button', { name: 'Cerrar' }).first().click();

  // 5. Conflicto real 409: dos sesiones de administración editan la misma sección.
  const otro = await abrir(browser, 'admin-lab');
  for (const p of [page, otro.page]) {
    if (p !== page) await p.getByRole('button', { name: 'Configuración', exact: true }).click();
    await irA(p, 'Identidad y contacto');
    await p.getByRole('region', { name: 'Datos de contacto' }).getByLabel('Horario de atención').waitFor();
  }
  await otro.page.getByRole('region', { name: 'Datos de contacto' }).getByLabel('Horario de atención').fill(`Lun–Vie 08:00–16:00 (${sufijo})`);
  await otro.page.getByLabel('Motivo del cambio').fill('Cambio concurrente A');
  await otro.page.getByRole('button', { name: 'Guardar cambios' }).click();
  await otro.page.getByRole('region', { name: 'Cambios sin guardar' }).waitFor({ state: 'detached' });
  await otro.page.locator('[data-sonner-toast]').getByText('Configuración guardada').first().waitFor();
  await page.getByRole('region', { name: 'Datos de contacto' }).getByLabel('Horario de atención').fill(`Lun–Sáb 09:00–14:00 (${sufijo})`);
  await page.getByLabel('Motivo del cambio').fill('Cambio concurrente B');
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await page.getByText('Algunos cambios no se guardaron').waitFor();
  await page.getByRole('region', { name: 'Datos de contacto' }).getByText(/cambió.*Tus cambios no se guardaron/).waitFor();
  assert.equal(sql("SELECT payload->>'horario' FROM settings_current s JOIN settings_versions v USING (laboratory_id,scope,revision) WHERE s.scope='identidad.contacto'"), `Lun–Vie 08:00–16:00 (${sufijo})`);
  ok('409 REVISION_CAMBIO mostrado en la segunda sesión; la BD conserva el cambio A');
  await page.getByRole('button', { name: 'Cargar la versión vigente (descarta tus cambios)' }).click();
  await page.waitForFunction((v) => [...document.querySelectorAll('input[aria-label="Horario de atención"]')].some((i) => i.value === v), `Lun–Vie 08:00–16:00 (${sufijo})`);
  ok('«Cargar la versión vigente» muestra el valor guardado por la otra sesión');
  await shot(page, 'r2-conflicto');
  await otro.context.close();
  console.log('errores de página:', errores.filter((e) => !e.includes('401') && !e.includes('409')).join('\n') || 'ninguno');
} finally { await browser.close(); }
