import assert from 'node:assert/strict';
import { chromium, abrir, irA, shot, sql, altaLectura, bajaLectura, ORIGIN } from './pw.mjs';
import { abrirModulo, tieneModulo } from '../_modulos.mjs';
const sufijo = Date.now().toString(36).slice(-5);
const browser = await chromium.launch({ headless: true });
const ok = (m) => console.log(`✔ ${m}`);
// Comando real desde la página (cookie de sesión + CSRF + clave de idempotencia), como lo haría la interfaz.
const post = (page, path, body) => page.evaluate(async ({ path, body }) => {
  const s = await (await fetch('/api/v1/session')).json();
  const r = await fetch(`/api/v1${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf_token, 'Idempotency-Key': crypto.randomUUID() }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
}, { path, body });
try {
  // ── Solo lectura (Técnico + rol sintético): consulta todo, no modifica nada ──
  // Dirección ya no es de solo lectura (respuesta 42, 2026-10-22): su comprobación breve de edición va al final de este bloque.
  altaLectura();
  const d = await abrir(browser, 'tecnico');
  await abrirModulo(d.page, 'Configuración');
  // SPEC-CONFIGURACION RC-10/RC-12 (D-C4): sin insignia «Solo lectura» en un encabezado (ya no hay encabezado). Antes: insignia +
  // aviso largo del pie. Ahora: aviso corto del pie, y el candado «Solo lectura» de cada sección que no puede modificar.
  const AVISO_SOLO_LECTURA = 'Solo lectura: puedes consultar la configuración, pero no modificarla.';
  await d.page.getByText(AVISO_SOLO_LECTURA).waitFor();
  assert.equal(await d.page.getByText('Solo lectura', { exact: true }).count(), 0, 'sin insignia de «Solo lectura» (no hay encabezado)');
  await irA(d.page, 'Laboratorio');
  const nombre = d.page.getByRole('region', { name: 'Datos generales' }).getByLabel('Nombre del laboratorio');
  await nombre.waitFor();
  await d.page.getByRole('region', { name: 'Datos generales' }).getByLabel('Solo lectura').first().waitFor();
  assert.equal(await nombre.isDisabled(), true);
  assert.equal(await d.page.getByRole('region', { name: 'Sedes' }).count(), 0, 'sedes apagadas: sin sección de sedes');
  ok('Solo lectura: campos y altas deshabilitados en la interfaz (solo lectura)');
  await irA(d.page, 'Usuarios, roles y permisos');
  await d.page.getByRole('region', { name: 'Usuarios del laboratorio' }).getByText('Ana García · Admin SINTÉTICA').first().waitFor();
  assert.equal(await d.page.getByRole('button', { name: 'Invitar usuario' }).isDisabled(), true);
  assert.equal(await d.page.getByRole('button', { name: 'Nuevo rol' }).isDisabled(), true);
  ok('Solo lectura: ve usuarios y roles; invitar y crear rol deshabilitados');
  await irA(d.page, 'Precios');
  await d.page.getByRole('region', { name: 'Listas de precios' }).getByText('$2,400.00').first().waitFor();
  ok('Solo lectura (con economía): ve los importes en solo lectura');
  let r = await post(d.page, '/configuracion/ajustes/laboratorio.general', { expected_revision: '1', payload: { nombre: 'X', razon_social: null, rfc: null }, reason: 'intento' });
  assert.deepEqual([r.status, r.body.code], [403, 'NO_AUTORIZADO']);
  r = await post(d.page, '/configuracion/invitaciones', { email: `x-${sufijo}@example.invalid`, display_name: 'X', role_ids: [] });
  assert.deepEqual([r.status, r.body.code], [403, 'NO_AUTORIZADO']);
  r = await post(d.page, '/configuracion/sedes', { code: `x${sufijo}`, display_name: 'X' });
  assert.deepEqual([r.status, r.body.code], [403, 'NO_AUTORIZADO']);
  assert.equal(sql(`SELECT count(*) FROM sites WHERE code='x${sufijo}'`), '0');
  ok('Solo lectura: el servidor responde 403 NO_AUTORIZADO a comandos de ajustes, invitaciones y sedes (nada se escribe)');
  // SPEC-CONFIGURACION RC-01/RC-03: antes «3 métricas (sin sedes)» y «Tu acceso: solo lectura». Ahora no hay métricas ni «Tu acceso»
  // (sin equivalente exacto): el acceso de solo lectura lo dice el aviso del pie y el candado de cada sección.
  assert.equal(await d.page.getByRole('group', { name: 'Métricas de configuración' }).count(), 0, 'sin métricas en el panel');
  for (const t of ['Tu acceso', 'Centro de control', 'Sedes activas']) assert.equal(await d.page.getByText(t, { exact: true }).count(), 0, `sin «${t}»`);
  await d.page.getByText(AVISO_SOLO_LECTURA).waitFor();
  ok('Solo lectura: el panel no muestra métricas ni «Tu acceso»; el acceso lo dicen el aviso del pie y el candado de la sección');
  await shot(d.page, 'r4-direccion');
  await d.context.close();
  bajaLectura();
  // Dirección = Administración: edita (campos habilitados, sin aviso de solo lectura) y el servidor no le niega el comando.
  const adm = await abrir(browser, 'direccion');
  await abrirModulo(adm.page, 'Configuración');
  await irA(adm.page, 'Laboratorio');
  const nombreDir = adm.page.getByRole('region', { name: 'Datos generales' }).getByLabel('Nombre del laboratorio');
  await nombreDir.waitFor();
  assert.equal(await nombreDir.isDisabled(), false);
  // SPEC-CONFIGURACION RC-12: el aviso corto reemplaza al largo; se comprueba con el texto vigente (el viejo daría 0 siempre).
  assert.equal(await adm.page.getByText(AVISO_SOLO_LECTURA).count(), 0);
  assert.equal(await adm.page.getByText('Las secciones que no puedes modificar llevan candado.').count(), 0);
  assert.equal(await adm.page.getByText('Puedes modificar la configuración').count(), 0, 'sin insignia de permiso en un encabezado');
  assert.equal(await adm.page.getByRole('region', { name: 'Datos generales' }).getByLabel('Solo lectura').count(), 0, 'sin candado en lo que Dirección edita');
  assert.equal(await adm.page.getByRole('region', { name: 'Sedes' }).count(), 0, 'sedes apagadas: sin sección de sedes');
  ok('Dirección (respuesta 42, 2026-10-22): edita como Administración (campos y altas habilitados, sin aviso de solo lectura)');
  await adm.context.close();

  // ── Técnico: sin Configuración, pero con Mi cuenta ──
  const t = await abrir(browser, 'tecnico');
  assert.equal(await tieneModulo(t.page, 'Configuración'), false);
  ok('Técnico: la pestaña Configuración no aparece');
  for (const path of ['/configuracion/usuarios', '/configuracion/ajustes/laboratorio.general', '/configuracion/sedes', '/configuracion/auditoria', '/configuracion/roles']) {
    const res = await t.context.request.get(`${ORIGIN}/api/v1${path}`);
    assert.equal(res.status(), 403, path);
  }
  r = await post(t.page, '/configuracion/catalogos/tipos_trabajo', { code: `t-${sufijo}`, label: 'X' });
  assert.deepEqual([r.status, r.body.code], [403, 'NO_AUTORIZADO']);
  ok('Técnico: el servidor responde 403 en lecturas y comandos de Configuración');
  const otra = await abrir(browser, 'tecnico');
  await t.page.getByRole('button', { name: 'Cuenta', exact: true }).click();
  await t.page.getByRole('menuitem', { name: 'Mi cuenta' }).click();
  await t.page.getByRole('heading', { name: 'Mi cuenta', level: 1 }).waitFor();
  const puesto = `Técnico CAD ${sufijo}`;
  await t.page.getByLabel('Puesto').fill(puesto);
  await t.page.getByLabel('Correo de contacto').fill('no-es-correo');
  await t.page.getByText('Escribe un correo válido (nombre@dominio).').waitFor();
  assert.equal(await t.page.getByRole('button', { name: 'Guardar perfil' }).isDisabled(), true);
  await t.page.getByLabel('Correo de contacto').fill(`tecnico-${sufijo}@example.invalid`);
  await t.page.getByRole('button', { name: 'Guardar perfil' }).click();
  await t.page.locator('[data-sonner-toast]').getByText('Perfil guardado').first().waitFor();
  assert.equal(sql("SELECT position||' | '||contact_email FROM user_profiles WHERE user_id='a0000000-0000-4000-8000-000000000003'"), `${puesto} | tecnico-${sufijo}@example.invalid`);
  // Rediseño de Órdenes (6d9eb77): el botón «Cuenta» muestra las iniciales; nombre y puesto van en su título y en su menú.
  await t.page.waitForFunction((p) => (document.querySelector('header button[aria-label="Cuenta"]')?.getAttribute('title') ?? '').includes(p), puesto);
  ok('Técnico: Mi cuenta guarda puesto y correo de contacto (BD) y la cabecera muestra el puesto nuevo');
  const util = "SELECT count(*) FROM sessions WHERE user_id='a0000000-0000-4000-8000-000000000003' AND NOT revoked AND expires_at>now() AND last_seen_at>now()-interval '30 minutes'";
  const texto = await t.page.getByText(/Otras sesiones activas: \d+/).textContent();
  const otras = Number(/Otras sesiones activas: (\d+)/.exec(texto)[1]);
  assert.ok(otras >= 1);
  assert.equal(otras, Number(sql(util)) - 1, 'la cifra mostrada coincide con la BD (sesiones utilizables menos la actual)');
  await t.page.getByRole('button', { name: 'Cerrar las demás sesiones' }).click();
  await t.page.getByRole('alertdialog').getByRole('button', { name: 'Cerrar sesiones' }).click();
  await t.page.getByText(new RegExp(`Se cerraron ${otras} (sesión|sesiones)`)).waitFor();
  assert.equal(sql(util), '1', 'solo queda utilizable la sesión actual');
  // La otra sesión queda revocada: su cookie ya no sirve. Al recargar, la aplicación va sola al proveedor (acceso directo,
  // 2026-12-10); como la sesión de Keycloak de ese navegador sigue abierta, el proveedor la devuelve con una sesión NUEVA.
  const vieja = (await otra.context.cookies()).find(c => c.name === 'innovatech_session')?.value;
  assert.ok(vieja);
  assert.equal((await otra.context.request.get(`${ORIGIN}/api/v1/cuenta`)).status(), 401, 'la sesión revocada ya no responde');
  await otra.page.reload();
  await otra.page.waitForURL(u => u.toString().startsWith(ORIGIN), { timeout: 15000 });
  await otra.page.locator('header button[aria-label="Cuenta"]').waitFor({ timeout: 30000 });
  const nueva = (await otra.context.cookies()).find(c => c.name === 'innovatech_session')?.value;
  assert.ok(nueva && nueva !== vieja, 'entra con una sesión nueva, no con la revocada');
  assert.equal((await t.context.request.get(`${ORIGIN}/api/v1/cuenta`)).status(), 200);
  ok('Técnico: «Cerrar las demás sesiones» revoca la otra sesión (deja de responder; al recargar pasa de nuevo por el proveedor) y conserva la actual');
  await t.page.reload();
  await t.page.getByRole('button', { name: 'Cuenta', exact: true }).click();
  await t.page.getByRole('menuitem', { name: 'Mi cuenta' }).click();
  assert.equal(await t.page.getByLabel('Puesto').inputValue(), puesto);
  ok('Técnico: tras recargar, el perfil persiste');
  await shot(t.page, 'r5-tecnico-mi-cuenta');
  console.log('errores de página:', [...t.errores, ...otra.errores].filter((e) => !e.includes('401')).join('\n') || 'ninguno');
  await otra.context.close();
} finally { try { bajaLectura(); } catch {} await browser.close(); }
