// Fase 3 · visibilidad del módulo por permisos (sin ampliar permisos): coordinador, finanzas, almacén, dirección y técnico.
// Respuesta 42 (2026-10-22): Dirección = Administración (edita, 18 categorías); la solo lectura usa Técnico + rol sintético.
// DEC-5 (David, 2026-10-05): las tarifas y la nómina las ve «Pagos y costos» (desde el 2026-12-08 la semilla no se lo da a nadie). Coordinación ya no las
// ve; Finanzas las ve solo cuando el administrador le da el rol (paso 2).
import assert from 'node:assert/strict';
import { chromium, abrir, irA, shot, sql, altaLectura, bajaLectura, alfabetico } from './pw.mjs';
import { abrirModulo, tieneModulo } from '../_modulos.mjs';
const sufijo = Date.now().toString(36).slice(-5);
const browser = await chromium.launch({ headless: true });
const ok = (m) => console.log(`✔ ${m}`);
const USUARIO = { coordinador: 'a0000000-0000-4000-8000-000000000002', finanzas: 'a0000000-0000-4000-8000-000000000007', almacen: 'a0000000-0000-4000-8000-000000000005' };
const vigente = (scope) => sql(`SELECT v.revision||' | '||v.actor_id||' | '||v.reason FROM settings_current s JOIN settings_versions v USING (laboratory_id,scope,revision) WHERE s.scope='${scope}'`);
const payload = (scope) => JSON.parse(sql(`SELECT v.payload::text FROM settings_current s JOIN settings_versions v USING (laboratory_id,scope,revision) WHERE s.scope='${scope}'`));
async function entrar(usuario) {
  const s = await abrir(browser, usuario);
  await abrirModulo(s.page, 'Configuración');
  await s.page.getByRole('navigation', { name: 'Categorías de configuración' }).getByRole('button').first().waitFor();
  await s.page.waitForFunction(() => !document.body.textContent.includes('Cargando las secciones de tu perfil'));
  const nav = await s.page.getByRole('navigation', { name: 'Categorías de configuración' }).getByRole('button').allInnerTexts();
  return { ...s, nav };
}
async function guardar(page, motivo) {
  await page.getByLabel('Motivo del cambio').fill(motivo);
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await page.getByRole('region', { name: 'Cambios sin guardar' }).waitFor({ state: 'detached' });
  await page.getByText('Configuración guardada').first().waitFor();
}
try {
  // 1. Coordinación (produccion.configurar; sin configuracion.leer). Registra el destajo sin ver montos: sin «Nómina por destajo».
  {
    const { page, context, errores, nav } = await entrar('coordinador');
    console.log('coordinador ve:', nav.join(' | '));
    assert.ok(nav.includes('Estaciones y rutas'));
    for (const c of ['Nómina por destajo', 'Usuarios, roles y permisos', 'Laboratorio', 'Identidad visual', 'Notificaciones', 'Seguridad y auditoría']) assert.ok(!nav.includes(c), c);
    // SPEC-CONFIGURACION RC-10/RC-12: sin insignia «Puedes modificar lo de tu área» (no hay encabezado); el pie queda con el aviso corto.
    assert.equal(await page.getByText('Puedes modificar lo de tu área', { exact: true }).count(), 0, 'sin insignia de permiso');
    await page.getByText('Las secciones que no puedes modificar llevan candado.').waitFor();
    // SPEC-CONFIGURACION RC-01: antes el resumen contaba «Categorías visibles» (= nav.length) y «Secciones que puedes editar», sin
    // cifras ajenas. Ahora no hay cifras (sin equivalente exacto); la regla «solo lo que la sesión puede ver» pasa a las categorías del
    // menú (arriba) y a los chips de «Navegación rápida»: ninguno ofrece una categoría que el menú no tenga, y el menú sigue en orden alfabético (D-C3).
    assert.equal(await page.getByRole('group', { name: 'Métricas de configuración' }).count(), 0, 'sin cifras de accesos, sedes ni secciones');
    assert.deepEqual(nav, alfabetico(nav), 'el menú va en orden alfabético');
    // Solo los chips de categorías (dentro del contenido de cada grupo); el botón de cada grupo es un encabezado, no una categoría.
    const chips = await page.locator('[data-testid^="cfg-panel-grupo-"] > div button').allTextContents();
    assert.ok(chips.length > 0, 'hay chips de categorías');
    const ajenos = chips.filter((c) => !nav.includes(c));
    assert.deepEqual(ajenos, [], 'los chips de «Navegación rápida» solo ofrecen categorías visibles para la sesión');
    ok(`coordinador: módulo visible con ${nav.length} categorías (sin nómina por destajo, accesos, laboratorio, notificaciones ni auditoría), en orden alfabético; el panel sin cifras y sus chips solo con categorías visibles`);
    await irA(page, 'Estaciones y rutas');
    assert.equal(await page.getByRole('region', { name: 'Estaciones del flujo productivo' }).getByRole('button', { name: 'Agregar estación' }).isEnabled(), true);
    await irA(page, 'Calidad y checklist');
    await page.getByRole('region', { name: 'No conformidades y retrabajos' }).getByLabel('Solo lectura').waitFor();
    await shot(page, 'f3-coordinador');
    ok('coordinador: estaciones editables (produccion.configurar); calidad en solo lectura (candado)');
    console.log('errores de página (coordinador):', errores.filter((e) => !e.includes('401')).join('\n') || 'ninguno');
    await context.close();
  }
  // 2. Finanzas (finanzas.configurar; sin configuracion.leer). De fábrica no ve la nómina; con «Pagos y costos» (se lo da el
  //    administrador) ve las tarifas en solo lectura y edita la política de nómina.
  {
    const { context, nav } = await entrar('finanzas');
    console.log('finanzas ve (de fábrica):', nav.join(' | '));
    for (const c of ['Finanzas y cobranza', 'Inventarios y almacenes']) assert.ok(nav.includes(c), c);
    assert.ok(!nav.includes('Nómina por destajo'), 'sin «Pagos y costos» no ve la nómina');
    ok('finanzas de fábrica: ve Finanzas e Inventarios; la nómina por destajo no aparece (DEC-5)');
    await context.close();
  }
  sql(`INSERT INTO user_roles(laboratory_id,user_id,role_id) SELECT laboratory_id,'${USUARIO.finanzas}',id FROM roles WHERE label='Pagos y costos' ON CONFLICT DO NOTHING`);
  try {
    const { page, context, errores, nav } = await entrar('finanzas');
    console.log('finanzas ve:', nav.join(' | '));
    for (const c of ['Finanzas y cobranza', 'Nómina por destajo', 'Inventarios y almacenes']) assert.ok(nav.includes(c), c);
    for (const c of ['Usuarios, roles y permisos', 'Laboratorio', 'Calidad y checklist', 'Seguridad y auditoría']) assert.ok(!nav.includes(c), c);
    await irA(page, 'Nómina por destajo');
    await page.getByRole('region', { name: 'Tarifas por destajo' }).getByLabel('Solo lectura').waitFor();
    const pol = page.getByRole('region', { name: 'Política de nómina productiva' });
    // AUD-23: sin «Política de nómina», Finanzas no apaga una regla de cuatro ojos encendida (interruptor fijo, con la explicación).
    // AUD-32: tampoco «Quien calcula no aprueba»: apagada (así viene en la semilla), Finanzas la enciende y la guarda; ya encendida,
    // queda fija con la explicación. Se queda encendida: sin el permiso no se restaura (es el último recorrido de la fase).
    assert.equal(await pol.getByRole('switch', { name: 'Quien aprueba no paga' }).isDisabled(), true);
    const calcula = pol.getByRole('switch', { name: 'Quien calcula no aprueba' });
    assert.equal(payload('nomina.politica').separar_calculo_y_aprobacion, false, 'base recién creada: la semilla la trae apagada');
    assert.equal(await calcula.isDisabled(), false, 'apagada, Finanzas la puede encender');
    assert.equal(await pol.locator('[data-bloqueo="separar_calculo_y_aprobacion"]').count(), 0);
    await calcula.click();
    await guardar(page, `Política finanzas ${sufijo}`);
    assert.match(vigente('nomina.politica'), new RegExp(` \\| ${USUARIO.finanzas} \\| Política finanzas ${sufijo}$`));
    assert.equal(payload('nomina.politica').separar_calculo_y_aprobacion, true);
    const nota = pol.locator('[data-bloqueo="separar_calculo_y_aprobacion"]');
    await nota.waitFor();
    assert.match(await nota.innerText(), /Apagarla exige el permiso «Política de nómina», que asigna Administración\. Encenderla no lo exige\./);
    assert.deepEqual([await calcula.getAttribute('aria-checked'), await calcula.isDisabled()], ['true', true], 'encendida, Finanzas no la apaga');
    await irA(page, 'Finanzas y cobranza');
    const ag = page.getByRole('region', { name: 'Tramos de antigüedad de saldos' });
    const tramos = payload('finanzas.aging').limites_dias;
    const extra = tramos.at(-1) + 30;
    await ag.getByRole('button', { name: 'Agregar tramo' }).click();
    await ag.getByLabel(`Límite del tramo (días) ${tramos.length + 1}`, { exact: true }).fill(String(extra));
    await guardar(page, `Tramos finanzas ${sufijo}`);
    assert.deepEqual(payload('finanzas.aging').limites_dias, [...tramos, extra]);
    ok(`finanzas con «Pagos y costos»: ve Finanzas, Nómina e Inventarios; tarifas en solo lectura; enciende «Quien calcula no aprueba» (después fija, AUD-32) y guarda el tramo ${extra} (BD, actor finanzas)`);
    // Las líneas de «Estimaciones» se nombran aunque Finanzas no lea Producción (catálogo de Destajo como respaldo).
    const est = page.getByRole('region', { name: 'Estimaciones de la economía de flujo' });
    await page.waitForFunction(() => [...document.querySelectorAll('select[aria-label="Línea 1"] option')].some((o) => o.selected && o.textContent === 'Fija'));
    assert.equal(await est.locator('option', { hasText: 'no disponible' }).count(), 0);
    ok('finanzas: las líneas de las estimaciones se muestran con su nombre (sin «no disponible» ni respuestas 403)');
    console.log('errores de página (finanzas):', errores.filter((e) => !e.includes('401')).join('\n') || 'ninguno');
    await context.close();
  } finally {
    sql(`DELETE FROM user_roles WHERE user_id='${USUARIO.finanzas}' AND role_id=(SELECT id FROM roles WHERE label='Pagos y costos')`);
  }
  // 3. Almacén (inventario.configurar): Inventarios editable.
  {
    const { page, context, nav } = await entrar('almacen');
    console.log('almacén ve:', nav.join(' | '));
    await irA(page, 'Inventarios y almacenes');
    // Bodega única (2026-12-15): ya no hay almacenes que administrar; Almacén edita las políticas de Inventarios.
    assert.equal(await page.getByRole('region', { name: 'Almacenes y ubicaciones' }).count(), 0);
    assert.equal(await page.getByRole('region', { name: 'Reorden' }).getByLabel('Historial de consumo (días)').isEnabled(), true);
    // AUD-09 (David, 2026-10-06; H-42, 074): la política de conteos la administra solo inventario.politica_conteos, fuera de
    // Almacén: la ve en solo lectura, como la de compras (043).
    await page.getByRole('region', { name: 'Conteos cíclicos' }).locator('[data-scope]').waitFor();
    assert.ok(await page.getByRole('region', { name: 'Conteos cíclicos' }).getByLabel('Solo lectura').count() > 0);
    // La política de compras la administra solo inventario.politica_compras (043): Almacén compra, pero la ve en solo lectura.
    await page.getByRole('region', { name: 'Compras' }).locator('[data-scope]').waitFor();
    assert.ok(await page.getByRole('region', { name: 'Compras' }).getByLabel('Solo lectura').count() > 0);
    ok('almacén: edita las políticas de Inventarios, salvo la de conteos y la de compras (solo lectura); sin pantalla de almacenes');
    await context.close();
  }
  // 4. Dirección = Administración (respuesta 42, 2026-10-22): todas las categorías (18) y edita.
  {
    const { page, context, nav } = await entrar('direccion');
    assert.equal(nav.length, 18);
    // SPEC-CONFIGURACION RC-12: ya no hay insignia «Solo lectura»; «sin solo lectura» = sin aviso del pie y sin candado en lo que edita.
    assert.equal(await page.getByText('Solo lectura: puedes consultar la configuración, pero no modificarla.').count(), 0, 'Dirección ya no está en solo lectura');
    await irA(page, 'Laboratorio');
    assert.equal(await page.getByRole('region', { name: 'Datos generales' }).getByLabel('Solo lectura').count(), 0, 'sin candado en lo que Dirección edita');
    assert.equal(await page.getByRole('region', { name: 'Datos generales' }).getByLabel('Nombre del laboratorio').isDisabled(), false);
    ok('dirección: 18 categorías y edita (sin «Solo lectura»), como Administración');
    await context.close();
  }
  // 4b. Solo lectura (configuracion.leer): todas las categorías, sin editar. Usuario sintético: Técnico + rol de lectura.
  altaLectura();
  {
    const { page, context, nav } = await entrar('tecnico');
    // 18 categorías, no 17: la lista creció con «Captura de órdenes» y la lectura (configuracion.leer) las abre todas.
    assert.equal(nav.length, 18);
    // SPEC-CONFIGURACION RC-12/RC-01: antes la insignia «Solo lectura» y la ausencia de la cifra «Secciones que puedes editar».
    // Ahora: aviso corto del pie + candado en la sección, y sin ninguna cifra de secciones editables.
    await page.getByText('Solo lectura: puedes consultar la configuración, pero no modificarla.').waitFor();
    await irA(page, 'Laboratorio');
    await page.getByRole('region', { name: 'Datos generales' }).getByLabel('Solo lectura').first().waitFor();
    assert.equal(await page.getByText('Secciones que puedes editar').count(), 0);
    assert.equal(await page.getByRole('group', { name: 'Métricas de configuración' }).count(), 0);
    ok('solo lectura (rol sintético): 18 categorías en solo lectura (aviso del pie y candado; sin cifra de secciones editables)');
    await context.close();
  }
  bajaLectura();
  // 5. Técnico (sin permisos de configuración): el módulo no aparece.
  {
    const { page, context } = await abrir(browser, 'tecnico');
    assert.equal(await tieneModulo(page, 'Configuración'), false);
    ok('técnico: sin el módulo Configuración (Mi cuenta sigue en el menú de cuenta)');
    await context.close();
  }
} finally { try { bajaLectura(); } catch {} await browser.close(); }
