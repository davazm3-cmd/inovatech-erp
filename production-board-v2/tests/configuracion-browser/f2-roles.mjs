// Fase 2 · permisos en el navegador: solo lectura (Técnico con rol sintético; Dirección ya edita, respuesta 42), técnico, finanzas y coordinación.
import assert from 'node:assert/strict';
import { chromium, abrir, irA, shot, sql, altaLectura, bajaLectura } from './pw.mjs';
const browser = await chromium.launch({ headless: true });
const ok = (m) => console.log(`✔ ${m}`);
const leer = (page, path) => page.evaluate(async (p) => { const r = await fetch(`/api/v1${p}`); return { status: r.status, body: r.status === 200 ? await r.json() : null }; }, path);
try {
  // 1. Solo lectura (Técnico + rol sintético): ve todo lo nuevo sin poder modificarlo.
  altaLectura();
  {
    const { page, errores, context } = await abrir(browser, 'tecnico');
    await page.getByRole('button', { name: 'Configuración', exact: true }).click();
    await irA(page, 'Estaciones y rutas');
    const est = page.getByRole('region', { name: 'Estaciones del flujo productivo' });
    await est.getByText('Solo lectura: administrar estaciones requiere el permiso de configuración de Producción.').waitFor();
    assert.equal(await est.getByRole('button', { name: 'Agregar estación' }).isDisabled(), true);
    assert.equal(await est.getByRole('button', { name: /^(Acciones de|Subir|Bajar) / }).count(), 0);
    await est.locator('[data-ruta]').first().waitFor();
    const lin = page.getByRole('region', { name: 'Líneas de producción' });
    assert.equal(await lin.getByRole('button', { name: 'Agregar línea' }).isDisabled(), true);
    const menus = lin.getByRole('button', { name: /^Acciones de / });
    for (let i = 0; i < await menus.count(); i++) assert.equal(await menus.nth(i).isDisabled(), true);
    for (const r of ['Costos de referencia del flujo', 'Acciones sugeridas por cuello de botella']) {
      const reg = page.getByRole('region', { name: r });
      await reg.locator('[data-scope]').waitFor();
      assert.equal(await reg.locator('input:not([disabled]), select:not([disabled])').count(), 0, r);
      assert.equal(await reg.getByRole('button', { name: /^Agregar/ }).count(), 0, r);
    }
    ok('solo lectura: estaciones, líneas, costos y acciones en solo lectura; el flujo por línea sí se consulta');
    await irA(page, 'Nómina por destajo');
    for (const r of ['Tarifas por destajo', 'Reglas por especialidad', 'Reglas por estación', 'Reglas por empleado / rol', 'Bonos y penalizaciones', 'Política de nómina productiva']) {
      const reg = page.getByRole('region', { name: r });
      await reg.locator('[data-scope]').waitFor();
      await reg.getByLabel('Solo lectura').waitFor();
      assert.equal(await reg.locator('input:not([disabled]), select:not([disabled])').count(), 0, r);
      assert.equal(await reg.getByRole('button', { name: /^(Agregar|Nueva|Quitar)/ }).count(), 0, r);
    }
    await shot(page, 'f2-direccion-destajo');
    ok('solo lectura: los 6 ámbitos de destajo y nómina se leen con candado y sin controles editables');
    await irA(page, 'Equipos y activos');
    for (const r of ['Mantenimiento preventivo', 'Vida útil y reposición']) {
      const reg = page.getByRole('region', { name: r });
      await reg.locator('[data-scope]').waitFor();
      assert.equal(await reg.locator('input:not([disabled]), button[role="switch"]:not([disabled])').count(), 0, r);
    }
    assert.equal(await page.getByRole('region', { name: 'Tipos de equipo' }).getByRole('button', { name: 'Agregar' }).isDisabled(), true);
    ok('solo lectura: Equipos y activos y el catálogo de tipos de equipo en solo lectura');
    assert.equal(await page.getByRole('region', { name: 'Cambios sin guardar' }).count(), 0);
    console.log('errores de página (solo lectura):', errores.filter((e) => !e.includes('401')).join('\n') || 'ninguno');
    await context.close();
  }
  bajaLectura();
  // 2. Técnico: sin el módulo; la API de destajo le niega la configuración (remuneraciones ajenas).
  {
    const { page, context } = await abrir(browser, 'tecnico');
    assert.equal(await page.getByRole('button', { name: 'Configuración', exact: true }).count(), 0);
    assert.equal((await leer(page, '/configuracion/ajustes/destajo.tarifas')).status, 403);
    assert.equal((await leer(page, '/destajo/configuracion')).status, 403);
    ok('técnico: no ve Configuración; GET de tarifas de destajo → 403');
    await context.close();
  }
  // 3. Finanzas y Coordinación: tienen permiso de escribir ámbitos que viven en Configuración (DEC-5: la política de nómina y
  //    las tarifas ya no; esos los ve «Pagos y costos»).
  for (const [usuario, ruta, sinPagos] of [['finanzas', '/configuracion/ajustes/finanzas.aging', '/configuracion/ajustes/nomina.politica'],
    ['coordinador', '/configuracion/ajustes/produccion.plazos', '/configuracion/ajustes/destajo.tarifas']]) {
    const { page, context } = await abrir(browser, usuario);
    const r = await leer(page, ruta);
    assert.equal(r.status, 200);
    assert.equal(r.body.puede_editar, true);
    assert.equal((await leer(page, sinPagos)).status, 403, `${usuario} ${sinPagos}`);
    assert.equal(await page.getByRole('button', { name: 'Configuración', exact: true }).count(), 1, 'fase 3: el módulo se muestra por su permiso de configurar su área');
    ok(`${usuario}: ${ruta} → 200 con puede_editar=true; ${sinPagos} → 403 (DEC-5); el módulo Configuración aparece en su navegación`);
    await context.close();
  }
} finally { try { bajaLectura(); } catch {} await browser.close(); }
