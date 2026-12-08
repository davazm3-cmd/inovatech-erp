// Etapa 6 de la auditoría del 2026-10-06, en el navegador (Chromium y Firefox, el navegador de David), sobre la base SEMBRADA:
//  · AUD-100 (David, 2026-10-08): Configuración › Notificaciones › Planificador de avisos. Apagado de fábrica, con el recuadro de
//    «datos que da el laboratorio» (la frecuencia); se enciende con frecuencia y motivo, sus ejecuciones se ven en la tabla y se apaga.
//  · H-48 (AUD-19): las secciones de Configuración que piden datos del laboratorio llevan su recuadro también con datos.
//  · H-114: en el teléfono, Almacén móvil empieza con la captura del código (sin el marco de cámara grande), sus campos usan 16 px y
//    al encontrar el lote la pantalla baja al resultado; en Cuentas por cobrar las acciones de una cuenta no se comen el nombre.
//  · H-117: la pista de desplazamiento (sombras en los bordes) existe con propiedades estándar en Firefox y en Chromium.
// MODIFICA datos (ajuste del planificador, que deja apagado): solo contra una base de PRUEBA, con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso s48_nav --web 3026 --api 3126 -- node --test --test-concurrency=1 tests/erp-etapa6-plandatos.e2e.mjs
//   (con NAVEGADOR=firefox, la misma suite en Firefox)
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {chromium, firefox} from 'playwright';
import {abrirModulo, abrirVistaInventarios, barraFinanzas} from './_modulos.mjs';
import {randomUUID} from 'node:crypto';
import {nuevaApp, owner, config} from '../apps/api/test-erp/helpers.js';
import {darPagosYCostos, quitarPagosYCostos} from './_pagos-costos.mjs';

if (!/^302[1-9]$/.test(process.env.ERP_WEB_PORT ?? '')) {
  throw new Error('Esta suite escribe datos: exige ERP_WEB_PORT 3021–3029 (la web del arnés aislado); 3020 es la aplicación de trabajo.');
}
const BASE = `http://127.0.0.1:${process.env.ERP_WEB_PORT}`;
const OIDC_PORT = String(process.env.ERP_OIDC_PORT || 58091);
const FIREFOX = process.env.NAVEGADOR === 'firefox';
const MOTOR = FIREFOX ? firefox : chromium;
const TELEFONO = {width: 390, height: 844};
const lab = config.labId;
let browser, app;
// Recepción ya no trae «Pagos y costos» de fábrica (David, 2026-12-08): esta prueba se lo da como lo haría el administrador.
before(async () => { await darPagosYCostos(owner);
  browser = await MOTOR.launch();
  app = await nuevaApp({planificador: {iniciar: false}});
});
after(async () => { await quitarPagosYCostos(owner);await browser?.close(); await app?.close(); await owner.end();});

async function login(usuario) {
  const context = await browser.newContext({viewport: {width: 1500, height: 950}, locale: 'es-MX'});
  const page = await context.newPage();
  const errores = [];
  page.on('pageerror', e => errores.push(String(e)));
  await page.goto(`${BASE}/`);
  await page.getByRole('button', {name: 'Iniciar sesión'}).click();
  await page.waitForURL(u => new URL(u).port === OIDC_PORT);
  await page.fill('#username', usuario);
  await page.fill('#password', 'Sintetico-local-123!');
  await page.click('#kc-login');
  await page.waitForURL(u => u.toString().startsWith(BASE));
  await page.getByTestId('aviso-entorno').waitFor({timeout: 30000});
  return {context, page, errores};
}
const modulo = (page, nombre) => abrirModulo(page, nombre);
async function categoria(page, nombre) {
  await modulo(page, 'Configuración');
  await page.getByRole('complementary').filter({has: page.getByPlaceholder('Buscar configuración…')}).getByRole('button', {name: nombre, exact: true}).click();
}
const caja = async loc => {const b = await loc.boundingBox(); assert.ok(b, 'visible'); return b;};

test('AUD-100: el planificador se ve apagado con su recuadro, se enciende con frecuencia y motivo, muestra sus ejecuciones y se apaga', {timeout: 240000}, async () => {
  const adm = await login('admin-lab');
  const {page} = adm;
  try {
    await categoria(page, 'Notificaciones');
    const sec = page.getByRole('region', {name: 'Planificador de avisos'});
    await sec.getByTestId('planificador').waitFor({timeout: 20000});
    assert.equal(await sec.getByTestId('planificador-estado').getAttribute('data-estado'), 'apagado', 'apagado de fábrica');
    await sec.getByTestId('aviso-datos-planificador').waitFor();
    assert.match(await sec.getByTestId('aviso-datos-planificador').innerText(), /No vienen precargados/);
    assert.equal(await sec.getByTestId('planificador-frecuencia').inputValue(), '', 'frecuencia sin valor de fábrica');
    assert.equal(await sec.getByTestId('planificador-guardar').isDisabled(), true, 'sin cambios no se guarda');

    // Encendido sin frecuencia: la pantalla avisa que no corre. Con frecuencia fuera de rango: no deja guardar.
    await sec.getByTestId('planificador-encendido').click();
    await sec.getByText('Encendido sin frecuencia no corre').waitFor();
    await sec.getByTestId('planificador-frecuencia').fill('3');
    await sec.getByTestId('planificador-motivo').fill('Prueba de etapa 6 · SINTÉTICO');
    assert.equal(await sec.getByTestId('planificador-guardar').isDisabled(), true, 'frecuencia menor a 5 minutos');
    await sec.getByTestId('planificador-frecuencia').fill('60');
    // AUD-122 (2026-10-08): cada tarea con su interruptor, apagado de fábrica; se enciende la de saldos vencidos.
    await sec.getByTestId('planificador-tarea-finanzas.vencidos').click();
    await sec.getByTestId('planificador-guardar').click();
    await page.locator('[data-sonner-toast]').getByText('Planificador guardado').first().waitFor();
    await sec.locator('[data-testid="planificador-estado"][data-estado="encendido"]').waitFor();
    const [v] = (await owner.query('SELECT enabled,frequency_minutes,reason FROM scheduler_settings_versions WHERE laboratory_id=$1 ORDER BY revision DESC LIMIT 1', [lab])).rows;
    assert.deepEqual(v, {enabled: true, frequency_minutes: 60, reason: 'Prueba de etapa 6 · SINTÉTICO'});

    // Una ejecución (la del proceso de esta prueba, con su propio instante; la API del arnés también puede correr la suya).
    let r;
    for (let i = 0; i < 20; i++) {
      r = await app.planificador.tick({ahora: '2026-10-08T09:30:00Z'});
      if (r.estado !== 'ocupado') break;
      await page.waitForTimeout(500);
    }
    assert.ok(['ejecutada', 'ya_corrio'].includes(r.estado), JSON.stringify(r));
    await categoria(page, 'Identidad visual');
    await categoria(page, 'Notificaciones');
    const fila = sec.getByTestId('planificador-ejecucion').first();
    await fila.waitFor({timeout: 20000});
    assert.ok(['completa', 'con_omisiones'].includes(await fila.getAttribute('data-estado')));
    assert.match(await sec.locator('tbody').innerText(), /Saldos vencidos \(Finanzas\): \d+ evaluado\(s\), \d+ aviso\(s\) nuevo\(s\)/);

    // Se apaga.
    await sec.getByTestId('planificador-encendido').click();
    await sec.getByTestId('planificador-motivo').fill('Fin de la prueba de etapa 6 · SINTÉTICO');
    await sec.getByTestId('planificador-guardar').click();
    await sec.locator('[data-testid="planificador-estado"][data-estado="apagado"]').waitFor({timeout: 20000});
    assert.deepEqual(adm.errores, []);
  } finally {
    await adm.context.close();
  }
});

test('H-48: quien solo lee la configuración ve el planificador en solo lectura; las secciones con datos del laboratorio llevan su recuadro', {timeout: 120000}, async () => {
  // Desde la respuesta 42 (2026-10-22) Dirección trae todos los permisos de Administración (también gestionar la configuración),
  // así que ningún rol de partida solo lee Configuración: una cuenta sin ese permiso (Técnico) recibe un rol de prueba con
  // configuracion.leer, como lo asignaría el administrador, y se le retira al terminar.
  const rol = randomUUID();
  await owner.query('INSERT INTO roles(laboratory_id,id,label) VALUES($1,$2,$3)', [lab, rol, `Configuración lectura ${rol.slice(0, 6)} · SINTÉTICO`]);
  await owner.query("INSERT INTO role_permissions(id,laboratory_id,role_id,permission,scope,dentist_id) VALUES($1,$2,$3,'configuracion.leer','laboratorio',NULL)", [randomUUID(), lab, rol]);
  await owner.query('INSERT INTO user_roles(laboratory_id,user_id,role_id) VALUES($1,$2,$3)', [lab, 'a0000000-0000-4000-8000-000000000003', rol]);
  const dir = await login('tecnico');
  const {page} = dir;
  try {
    await categoria(page, 'Notificaciones');
    const sec = page.getByRole('region', {name: 'Planificador de avisos'});
    await sec.getByTestId('planificador').waitFor({timeout: 20000});
    assert.equal(await sec.getByTestId('planificador-encendido').isDisabled(), true);
    await sec.getByText('Solo lectura: cambiarlo requiere gestionar la configuración.').waitFor();
    await categoria(page, 'Laboratorio');
    await page.getByTestId('aviso-datos-personal').waitFor({timeout: 20000});
    assert.equal(await page.getByTestId('aviso-datos-sedes').count(), 0, 'sedes apagadas: sin aviso de datos de sedes');
    await categoria(page, 'Catálogos técnicos');
    for (const id of ['tipos-trabajo', 'colores']) await page.getByTestId(`aviso-datos-${id}`).waitFor({timeout: 20000});
    // D-C7 (David, 2026-12-04): «Materiales» salió de Catálogos técnicos; ya no hay sección ni recuadro.
    assert.equal(await page.getByTestId('aviso-datos-materiales').count(), 0, 'sin catálogo técnico de materiales');
    assert.deepEqual(dir.errores, []);
  } finally {
    await dir.context.close();
    await owner.query('DELETE FROM user_roles WHERE role_id=$1', [rol]);
    await owner.query('DELETE FROM role_permissions WHERE role_id=$1', [rol]);
    await owner.query('DELETE FROM roles WHERE id=$1', [rol]);
  }
});

test('H-114: Almacén móvil en el teléfono empieza con la captura, sin marco de cámara, campos de 16 px y baja al lote encontrado', {timeout: 120000}, async () => {
  const [p] = (await owner.query(`SELECT l.code AS lote FROM stock_balances b JOIN stock_lots l ON (l.laboratory_id,l.id)=(b.laboratory_id,b.lot_id)
    WHERE b.laboratory_id=$1 AND b.on_hand>0 AND (SELECT count(*) FROM stock_balances x WHERE x.lot_id=b.lot_id AND x.on_hand>0)=1 ORDER BY l.code LIMIT 1`, [lab])).rows;
  assert.ok(p, 'la semilla tiene un lote con existencia en un solo almacén');
  const alm = await login('almacen');
  const {page} = alm;
  try {
    await modulo(page, 'Inventarios');
    await abrirVistaInventarios(page, 'movil');
    await page.setViewportSize(TELEFONO);
    const campo = page.getByTestId('inv-movil-codigo');
    await campo.waitFor();
    const c = await caja(campo);
    const sinCamara = await caja(page.getByTestId('inv-movil-sin-camara'));
    assert.ok(c.y + c.height <= TELEFONO.height, `el campo se ve sin desplazar (y=${c.y})`);
    assert.ok(c.y < sinCamara.y, 'la captura va antes del aviso de la cámara');
    assert.ok(sinCamara.height < 90, `sin el marco de cámara grande (alto ${sinCamara.height})`);
    assert.equal(await page.getByText('Escanear con cámara (no disponible)').count(), 0);
    assert.equal(await campo.evaluate(e => getComputedStyle(e).fontSize), '16px', 'sin acercamiento automático al enfocar');
    await campo.fill(p.lote);
    await campo.press('Enter');
    const lote = page.getByTestId('inv-movil-lote').first();
    if (await lote.isVisible({timeout: 3000}).catch(() => false)) await lote.click();
    const pos = page.getByTestId('inv-movil-posicion');
    await pos.waitFor();
    // El resultado queda a la vista (scrollIntoView suave).
    let b;
    for (let i = 0; i < 20; i++) {
      b = await caja(pos);
      if (b.y >= 0 && b.y < TELEFONO.height - 80) break;
      await page.waitForTimeout(150);
    }
    assert.ok(b.y >= 0 && b.y < TELEFONO.height - 80, `el lote encontrado se ve (y=${b.y})`);
    if (await page.getByTestId('inv-movil-contado').count()) {
      assert.equal(await page.getByTestId('inv-movil-contado').evaluate(e => getComputedStyle(e).fontSize), '16px');
    }
    // A ancho de escritorio, los campos vuelven a su tamaño compacto.
    await page.setViewportSize({width: 1500, height: 950});
    assert.equal(await campo.evaluate(e => getComputedStyle(e).fontSize), '14px');
    assert.deepEqual(alm.errores, []);
  } finally {
    await alm.context.close();
  }
});

test('H-114: en Cuentas por cobrar, en el teléfono, las acciones de una cuenta van en su renglón y el nombre se lee', {timeout: 120000}, async () => {
  const fin = await login('finanzas');
  const {page} = fin;
  try {
    await modulo(page, 'Finanzas');
    // Revisión de aud10/plandatos: en Firefox el clic podía llegar antes de que la página de Finanzas terminara de cargar y la
    // pestaña no cambiaba (falla intermitente). Se espera el resumen y se repite el clic hasta que la pestaña quede elegida.
    await barraFinanzas(page).waitFor({timeout: 20000});
    const pestana = page.locator('[data-tab="cxc"]');
    for (let i = 0; i < 10 && (await pestana.getAttribute('aria-selected')) !== 'true'; i++) {
      await pestana.click();
      await page.waitForTimeout(300);
    }
    assert.equal(await pestana.getAttribute('aria-selected'), 'true', 'pestaña Cuentas por cobrar elegida');
    const fila = page.locator('[data-testid^="fin-cuenta-"]').first();
    await fila.waitFor({timeout: 20000});
    await page.setViewportSize(TELEFONO);
    const nombre = fila.locator('span.truncate').first();
    const accion = fila.getByRole('button', {name: 'Estado de cuenta'});
    const n = await caja(nombre), a = await caja(accion);
    assert.ok(n.width > 120, `el nombre se lee (ancho ${n.width})`);
    assert.ok(a.y >= n.y + n.height - 1, 'las acciones bajan a su propio renglón');
    assert.ok(a.height >= 24, `botón de al menos 24 px (${a.height})`);
    await page.setViewportSize({width: 1500, height: 950});
    const n2 = await caja(nombre), a2 = await caja(accion);
    assert.ok(Math.abs((a2.y + a2.height / 2) - (n2.y + n2.height / 2)) < 20, 'en escritorio, todo en una línea');
    assert.deepEqual(fin.errores, []);
  } finally {
    await fin.context.close();
  }
});

test('H-117: la pista de desplazamiento usa propiedades estándar (también en Firefox)', {timeout: 120000}, async () => {
  // Ni la barra de Inventarios ni la de Finanzas son una BarraDesplazable (rediseño 2026-12-03): la pista de desplazamiento se comprueba
  // en la barra de Dentistas, que sí la usa; el contenedor de tablas sigue probándose en Inventarios › Proveedores.
  const alm = await login('recepcion'); // Pagos y costos sin Finanzas (DEC-5): ve Nómina productiva como única vista
  const {page} = alm;
  try {
    // SPEC-DENTISTAS: la barra de Dentistas ya no es una BarraDesplazable; se comprueba en Finanzas › Nómina productiva, que sí la usa.
    await abrirModulo(page, 'Finanzas');
    const pestanas = page.locator('[aria-label="Vistas de Nómina productiva"]');
    await pestanas.waitFor();
    const estilo = await pestanas.evaluate(e => {const s = getComputedStyle(e); return {imagen: s.backgroundImage, fijo: s.backgroundAttachment, barra: s.scrollbarWidth};});
    assert.match(estilo.imagen, /linear-gradient/, 'sombras en los bordes');
    assert.equal(estilo.fijo, 'local, local, scroll, scroll');
    if (FIREFOX) assert.equal(estilo.barra, 'none', 'la barra sigue oculta: la pista la sustituye');
    assert.deepEqual(alm.errores, []);
    // Contenedor de tablas: la pista solo donde no existe ::-webkit-scrollbar (Firefox). Otra sesión: «recepcion» no ve Inventarios.
    const inv = await login('admin-lab');
    try {
    await modulo(inv.page, 'Inventarios');
    await abrirVistaInventarios(inv.page, 'proveedores');
    const envoltura = inv.page.locator('div.relative.w-full.overflow-auto').first();
    await envoltura.waitFor({timeout: 20000});
    const tabla = await envoltura.evaluate(e => getComputedStyle(e).backgroundImage);
    if (FIREFOX) assert.match(tabla, /linear-gradient/);
    else assert.equal(tabla, 'none', 'Chromium dibuja su barra con ::-webkit-scrollbar');
    assert.deepEqual(inv.errores, []);
    } finally { await inv.context.close(); }
  } finally {
    await alm.context.close();
  }
});
