// AUD-23 (David, 2026-10-06; migración 065) en pantalla, con inicio de sesión real en Keycloak:
//  · Configuración › Nómina por destajo: sin «Política de nómina», Finanzas no puede apagar una regla de cuatro ojos encendida
//    (interruptor fijo con la explicación); Administración la apaga y Finanzas la vuelve a encender (encender no exige el permiso);
//  · Finanzas › Nómina productiva: con ajustes de otra persona, Coordinación solicita la cancelación (el periodo queda en pausa),
//    la retira y la vuelve a pedir; con la regla apagada, la pantalla le dice que también puede autorizarla; Recepción la
//    autoriza; Coordinación, que registró un ajuste, recibe el aviso dirigido (sin montos) y Recepción, que canceló, no;
//  · con un ajuste solo en la ficha propia, el diálogo lo nombra; en pausa, el aviso de cálculo desactualizado no pide
//    recalcular (Recalcular no aparece) y, retirada la solicitud, vuelve a pedirlo.
// Cada paso se comprueba en la base. Deja capturas en $ERP_CAPTURAS si se indica.
// MODIFICA datos: solo contra una base de PRUEBA, con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso b23_nav --web 3024 --api 3124 -- node --test --test-concurrency=1 tests/erp-nomina-cuatro-ojos.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {chromium} from 'playwright';

const env = process.env;
const DB = env.ERP_DB_NAME || '';
if (!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(DB)) {
  throw new Error('Esta suite modifica datos: exige ERP_DB_NAME=innovatech_erp_local_test_<caso> (nunca la base de trabajo).');
}
if (!/^302[1-9]$/.test(env.ERP_WEB_PORT ?? '')) {
  throw new Error('Esta suite escribe datos: exige ERP_WEB_PORT 3021–3029 (la web del arnés aislado). 3020 es la aplicación de trabajo.');
}
const BASE = `http://127.0.0.1:${env.ERP_WEB_PORT}`;
const OIDC_PORT = String(env.ERP_OIDC_PORT || 58091);
const CAPTURAS = env.ERP_CAPTURAS || null;
const db = new pg.Pool({host: '127.0.0.1', port: Number(env.ERP_DB_PORT || 55441), database: DB, user: 'innovatech_owner', password: 'innovatech_local_owner', max: 2});
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const USUARIO = {coordinador: 'a0000000-0000-4000-8000-000000000002', finanzas: 'a0000000-0000-4000-8000-000000000007', recepcion: 'a0000000-0000-4000-8000-000000000009'};
const REGLA = 'Cancelar un periodo con ajustes de otra persona (o en la ficha propia) lo autoriza otra persona';
let browser, adm;
before(async () => {
  browser = await chromium.launch();
  // Administración da «Pagos y costos» a Finanzas y a Coordinación (comando real asignarRol), como lo haría en Configuración.
  adm = await login('admin-lab');
  const rol = (await q("SELECT id FROM roles WHERE label='Pagos y costos'"))[0].id;
  for (const u of ['finanzas', 'coordinador']) {
    const r = await comando(adm.page, `/configuracion/usuarios/${USUARIO[u]}/roles`, {role_id: rol, miembro: true});
    assert.equal(r.status, 200, JSON.stringify(r.body));
  }
});
after(async () => {
  if (adm) {
    const rol = (await q("SELECT id FROM roles WHERE label='Pagos y costos'"))[0].id;
    for (const u of ['finanzas', 'coordinador']) await comando(adm.page, `/configuracion/usuarios/${USUARIO[u]}/roles`, {role_id: rol, miembro: false});
    await adm.context.close();
  }
  await browser?.close();
  await db.end();
});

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
  await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
  return {context, page, errores};
}
const comando = (page, path, body) => page.evaluate(async ({path, body}) => {
  const s = await (await fetch('/api/v1/session')).json();
  const r = await fetch(`/api/v1${path}`, {method: 'POST', headers: {'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf_token,
    'Idempotency-Key': crypto.randomUUID()}, body: JSON.stringify(body)});
  return {status: r.status, body: await r.json().catch(() => null)};
}, {path, body});
const lectura = (page, path) => page.evaluate(async path => {
  const r = await fetch(`/api/v1${path}`);
  return {status: r.status, body: await r.json().catch(() => null)};
}, path);
const captura = async (page, nombre) => {if (CAPTURAS) {await page.waitForTimeout(600); await page.screenshot({path: `${CAPTURAS}/${nombre}.png`});}};
async function hasta(condicion, mensaje) {
  for (let i = 0; i < 75; i++) {
    if (await condicion()) return;
    await new Promise(r => setTimeout(r, 200));
  }
  assert.fail(mensaje);
}
const politicaBD = async () => (await q(`SELECT v.payload FROM settings_current s JOIN settings_versions v USING (laboratory_id,scope,revision)
  WHERE s.scope='nomina.politica'`))[0].payload;
async function abrirPolitica(page) {
  await page.getByRole('button', {name: 'Configuración', exact: true}).click();
  await page.getByRole('complementary').filter({has: page.getByPlaceholder('Buscar configuración…')}).getByRole('button', {name: 'Nómina por destajo', exact: true}).click();
  const pol = page.getByRole('region', {name: 'Política de nómina productiva'});
  await pol.locator('[data-scope]').waitFor({timeout: 15000});
  return pol;
}
async function guardar(page, motivo) {
  await page.getByLabel('Motivo del cambio').fill(motivo);
  await page.getByRole('button', {name: 'Guardar cambios'}).click();
  await page.getByRole('region', {name: 'Cambios sin guardar'}).waitFor({state: 'detached'});
  await page.getByText('Configuración guardada').first().waitFor();
}
async function abrirNomina(page) {
  await page.getByRole('button', {name: 'Finanzas'}).first().click();
  const pestana = page.getByRole('tab', {name: /Nómina productiva/});
  const titulo = page.getByRole('heading', {name: 'Nómina productiva'});
  // Para Finanzas es una pestaña más (no la primera): se espera a que la página la pinte y se pulsa hasta que queda elegida. En
  // Firefox los contadores de las demás pestañas llegan mientras se pulsa y pueden moverla, y el clic no la elige.
  await pestana.or(titulo).first().waitFor({timeout: 15000});
  await hasta(async () => {
    if (await titulo.isVisible()) return true;
    if (await pestana.count() && (await pestana.getAttribute('aria-selected')) !== 'true') await pestana.click();
    return false;
  }, 'Nómina productiva queda a la vista');
}
async function elegirPeriodo(page, code) {
  await page.getByRole('combobox', {name: 'Periodo'}).click();
  await page.getByRole('option', {name: new RegExp(code)}).click();
}
async function confirmar(page, accion, motivo = null) {
  const dialogo = page.getByRole('dialog');
  if (motivo) await dialogo.getByLabel('Motivo').fill(motivo);
  await dialogo.getByRole('button', {name: accion}).click();
  await hasta(async () => (await page.getByRole('dialog').count()) === 0, `se cierra el diálogo «${accion}»`);
}

test('AUD-23 en Configuración: sin «Política de nómina» una regla de cuatro ojos encendida no se apaga (con la explicación); Administración la apaga y Finanzas la vuelve a encender', async () => {
  const original = await politicaBD();
  assert.equal(original.separar_cancelacion_con_ajustes, true, 'la semilla trae la regla encendida');
  const fin = await login('finanzas');
  try {
    let pol = await abrirPolitica(fin.page);
    const regla = pol.getByRole('switch', {name: REGLA});
    assert.deepEqual([await regla.getAttribute('aria-checked'), await regla.isDisabled()], ['true', true], 'encendida y fija');
    const nota = pol.locator('[data-bloqueo="separar_cancelacion_con_ajustes"]');
    assert.match(await nota.innerText(), /Apagarla exige el permiso «Política de nómina», que asigna Administración\. Encenderla no lo exige\./);
    for (const r of ['Quien aprueba no paga', 'Nadie registra un ajuste a su propia ficha', 'Quien registró ajustes del periodo no lo aprueba', 'Quien registró un pago no lo reversa']) {
      assert.equal(await pol.getByRole('switch', {name: r}).isDisabled(), true, `${r}: fija`);
    }
    assert.equal(await pol.getByRole('switch', {name: 'Quien calcula no aprueba'}).isDisabled(), false, 'la que no es de cuatro ojos se edita');
    await nota.scrollIntoViewIfNeeded();
    await captura(fin.page, '01-regla-fija-sin-permiso');
    // El servidor también lo rechaza (403) si alguien lo intenta sin la pantalla.
    const cur = (await lectura(fin.page, '/configuracion/ajustes/nomina.politica')).body;
    const r = await comando(fin.page, '/configuracion/ajustes/nomina.politica', {expected_revision: cur.revision,
      payload: {...cur.payload, separar_cancelacion_con_ajustes: false}, reason: 'Intento sin el permiso (recorrido AUD-23)'});
    assert.deepEqual([r.status, r.body.code], [403, 'APAGAR_REGLA_NO_AUTORIZADO']);

    // Administración (con el permiso de fábrica) la apaga con motivo.
    let pa = await abrirPolitica(adm.page);
    const reglaAdm = pa.getByRole('switch', {name: REGLA});
    assert.equal(await reglaAdm.isDisabled(), false);
    assert.equal(await pa.locator('[data-bloqueo]').count(), 0, 'sin bloqueo para quien tiene el permiso');
    await reglaAdm.click();
    await guardar(adm.page, 'Una sola persona en nómina (recorrido AUD-23)');
    assert.equal((await politicaBD()).separar_cancelacion_con_ajustes, false);

    // Finanzas, sin el permiso, la vuelve a encender: encender no lo exige.
    await fin.page.reload();
    await fin.page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
    pol = await abrirPolitica(fin.page);
    const apagada = pol.getByRole('switch', {name: REGLA});
    assert.deepEqual([await apagada.getAttribute('aria-checked'), await apagada.isDisabled()], ['false', false]);
    await apagada.scrollIntoViewIfNeeded();
    await apagada.click();
    await captura(fin.page, '02-encender-sin-permiso');
    await guardar(fin.page, 'Volvemos a dos personas (recorrido AUD-23)');
    assert.equal((await politicaBD()).separar_cancelacion_con_ajustes, true);
    const version = (await q(`SELECT v.actor_id,v.reason FROM settings_current s JOIN settings_versions v USING (laboratory_id,scope,revision) WHERE s.scope='nomina.politica'`))[0];
    assert.deepEqual(version, {actor_id: USUARIO.finanzas, reason: 'Volvemos a dos personas (recorrido AUD-23)'});
    assert.deepEqual(fin.errores, [], 'sin errores de la página');
    assert.deepEqual(adm.errores, [], 'sin errores de la página');
  } finally {
    await fin.context.close();
  }
});

test('AUD-23 en Nómina productiva: con ajustes de otra persona se solicita la cancelación (periodo en pausa), quien la pidió la retira, otra persona la autoriza y quien registró ajustes recibe el aviso dirigido', async () => {
  const coord = await login('coordinador');
  const rec = await login('recepcion');
  try {
    const abierto = (await lectura(rec.page, '/nomina/periodos')).body.items.find(x => x.estado === 'abierto');
    assert.ok(abierto, 'la semilla trae un periodo abierto');
    const staff = async code => (await q('SELECT id FROM staff_members WHERE employee_code=$1', [code]))[0].id;
    // Ajustes: uno de Recepción (otra persona para Coordinación) y uno de Coordinación.
    for (const [quien, code, monto] of [[rec, 'EMP-05', '75.00'], [coord, 'EMP-01', '20.00']]) {
      const rev = (await lectura(quien.page, `/nomina/periodos/${abierto.id}`)).body.periodo.revision;
      const r = await comando(quien.page, `/nomina/periodos/${abierto.id}/ajustes`, {expected_revision: rev, staff_id: await staff(code), monto,
        motivo: 'Ajuste del recorrido AUD-23 · SINTÉTICO'});
      assert.equal(r.status, 201, JSON.stringify(r.body));
    }

    // 1. Coordinación: el botón dice «Solicitar cancelación» y el diálogo explica que la autoriza otra persona.
    await abrirNomina(coord.page);
    await elegirPeriodo(coord.page, abierto.period_code);
    await coord.page.getByRole('button', {name: 'Solicitar cancelación'}).click();
    await coord.page.getByRole('dialog').getByText(/El periodo tiene \d+ ajuste\(s\) que registró otra persona: la cancelación la autoriza otra persona que pueda aprobar la nómina/).waitFor();
    await captura(coord.page, '03-solicitar-cancelacion');
    await confirmar(coord.page, 'Solicitar cancelación', 'Se abrió con fechas equivocadas (recorrido AUD-23)');
    const banner = coord.page.getByTestId('cancelacion-pendiente');
    await banner.waitFor({timeout: 15000});
    assert.match(await banner.innerText(), /Cancelación solicitada por .+ con el motivo «Se abrió con fechas equivocadas \(recorrido AUD-23\)»/);
    assert.match(await banner.innerText(), /en pausa: no se calcula, no se ajusta ni se envía a revisión/);
    assert.deepEqual(await q('SELECT status,requested_by FROM payroll_cancellation_requests WHERE period_id=$1', [abierto.id]),
      [{status: 'pendiente', requested_by: USUARIO.coordinador}]);
    for (const b of ['Recalcular', 'Calcular', 'Enviar a revisión', 'Solicitar cancelación', 'Cancelar periodo', 'Autorizar cancelación']) {
      assert.equal(await coord.page.getByRole('button', {name: b, exact: true}).count(), 0, `${b}: no aparece en pausa`);
    }
    await captura(coord.page, '04-periodo-en-pausa');

    // 2. Quien la pidió la retira; el periodo sale de la pausa. La vuelve a pedir.
    await coord.page.getByRole('button', {name: 'Retirar solicitud'}).click();
    await confirmar(coord.page, 'Retirar solicitud');
    await banner.waitFor({state: 'detached', timeout: 15000});
    assert.deepEqual((await q('SELECT status FROM payroll_cancellation_requests WHERE period_id=$1', [abierto.id])).map(x => x.status), ['retirada']);
    await coord.page.getByRole('button', {name: 'Solicitar cancelación'}).click();
    await confirmar(coord.page, 'Solicitar cancelación', 'Fechas equivocadas, segunda solicitud (recorrido AUD-23)');
    await banner.waitFor({timeout: 15000});

    // 2 bis. Con la regla apagada (Administración), quien la pidió también la puede autorizar, y la franja y el diálogo lo dicen;
    // encendida otra vez, ya no. Aquí no se autoriza: se cierra el diálogo.
    const regla = async (valor, reason) => {
      const cur = (await lectura(adm.page, '/configuracion/ajustes/nomina.politica')).body;
      const r = await comando(adm.page, '/configuracion/ajustes/nomina.politica', {expected_revision: cur.revision,
        payload: {...cur.payload, separar_cancelacion_con_ajustes: valor}, reason});
      assert.equal(r.status, 200, JSON.stringify(r.body));
    };
    // Vuelve a abrir Nómina productiva en el periodo (la pantalla lee del servidor las acciones de quien la consulta).
    const recargar = async () => {
      await coord.page.reload();
      await coord.page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
      await abrirNomina(coord.page);
      await elegirPeriodo(coord.page, abierto.period_code);
      await banner.waitFor({timeout: 15000});
    };
    await regla(false, 'Una sola persona en nómina (recorrido AUD-23)');
    try {
      await recargar();
      await coord.page.getByRole('button', {name: 'Autorizar cancelación'}).waitFor({timeout: 15000});
      assert.match(await banner.innerText(), /Con la regla de cuatro ojos apagada, también puedes autorizarla tú/);
      await coord.page.getByRole('button', {name: 'Autorizar cancelación'}).click();
      await coord.page.getByRole('dialog').getByText(/La pediste tú: la regla de cuatro ojos está apagada/).waitFor();
      await coord.page.getByRole('dialog').getByRole('button', {name: 'Cancelar', exact: true}).click();
      await hasta(async () => (await coord.page.getByRole('dialog').count()) === 0, 'se cierra el diálogo sin autorizar');
    } finally {
      await regla(true, 'Volvemos a dos personas (recorrido AUD-23)');
    }
    await recargar();
    await hasta(async () => (await coord.page.getByRole('button', {name: 'Autorizar cancelación'}).count()) === 0, 'con la regla encendida, quien la pidió no la autoriza');
    assert.doesNotMatch(await banner.innerText(), /también puedes autorizarla tú/);
    assert.deepEqual((await q('SELECT status FROM payroll_cancellation_requests WHERE period_id=$1 ORDER BY requested_at', [abierto.id])).map(x => x.status),
      ['retirada', 'pendiente'], 'sigue pendiente');

    // 3. Recepción la ve y la autoriza (no la puede retirar).
    await abrirNomina(rec.page);
    await elegirPeriodo(rec.page, abierto.period_code);
    await rec.page.getByTestId('cancelacion-pendiente').waitFor({timeout: 15000});
    assert.equal(await rec.page.getByRole('button', {name: 'Retirar solicitud'}).count(), 0);
    await rec.page.getByRole('button', {name: 'Autorizar cancelación'}).click();
    await rec.page.getByRole('dialog').getByText(/La pidió .+ con el motivo «Fechas equivocadas, segunda solicitud \(recorrido AUD-23\)»/).waitFor();
    await captura(rec.page, '05-autorizar-cancelacion');
    await confirmar(rec.page, 'Autorizar cancelación');
    await rec.page.getByText(/Periodo cancelado por .+, a solicitud de .+: Fechas equivocadas, segunda solicitud \(recorrido AUD-23\)/).waitFor({timeout: 15000});
    await captura(rec.page, '06-cancelado-a-solicitud');
    assert.deepEqual((await q('SELECT status,cancelled_by FROM payroll_periods WHERE id=$1', [abierto.id]))[0], {status: 'cancelado', cancelled_by: USUARIO.recepcion});

    // 4. Aviso dirigido: Coordinación (registró un ajuste) lo ve en su panel; Recepción (canceló) no.
    const avisos = await q("SELECT audience_user_id,audience_permission,title,body FROM notifications WHERE entity_id=$1 AND kind='nomina.ajustes_descartados'", [abierto.id]);
    assert.deepEqual(avisos.map(a => [a.audience_user_id, a.audience_permission]), [[USUARIO.coordinador, null]]);
    await coord.page.reload();
    await coord.page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
    await coord.page.getByRole('button', {name: 'Notificaciones'}).click();
    const aviso = coord.page.getByRole('dialog').getByRole('button').filter({hasText: `Nómina ${abierto.period_code} cancelada`});
    await aviso.waitFor({timeout: 15000});
    const texto = await aviso.innerText();
    assert.match(texto, /Para ti/);
    assert.match(texto, new RegExp(`Se descartó 1 ajuste que registraste en ${abierto.period_code}`));
    assert.doesNotMatch(texto, /\$|20\.00|75\.00/, 'sin montos');
    await captura(coord.page, '07-aviso-dirigido');
    await coord.page.keyboard.press('Escape');
    await rec.page.reload();
    await rec.page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 30000});
    await rec.page.getByRole('button', {name: 'Notificaciones'}).click();
    await rec.page.getByRole('dialog').getByText('Notificaciones').first().waitFor();
    assert.equal(await rec.page.getByRole('dialog').getByText(`Nómina ${abierto.period_code} cancelada`).count(), 0, 'quien canceló no recibe el aviso');
    assert.deepEqual(coord.errores, [], 'sin errores de la página');
    assert.deepEqual(rec.errores, [], 'sin errores de la página');
  } finally {
    await coord.context.close();
    await rec.context.close();
  }
});

test('AUD-23 en Nómina productiva: con un ajuste solo en la ficha propia el diálogo lo nombra; en pausa, el aviso de cálculo desactualizado no pide recalcular', async () => {
  const fin = await login('finanzas');
  const emp06 = (await q("SELECT id,user_id FROM staff_members WHERE employee_code='EMP-06'"))[0];
  try {
    // Un periodo nuevo y calculado (el de la prueba anterior quedó cancelado): lo abre y lo calcula Finanzas, con «Pagos y costos».
    const lista = (await lectura(fin.page, '/nomina/periodos')).body;
    assert.ok(!lista.items.some(x => ['abierto', 'en_revision'].includes(x.estado)), 'sin periodo en curso');
    const desde = lista.ultimo_hasta ? (await q('SELECT ($1::date+1)::text AS d', [lista.ultimo_hasta]))[0].d : lista.hoy;
    const hastaF = (await q('SELECT greatest($1::date+14,$2::date)::text AS d', [desde, lista.hoy]))[0].d;
    let r = await comando(fin.page, '/nomina/periodos', {desde, hasta: hastaF, etiqueta: 'Ficha propia (recorrido AUD-23) · SINTÉTICO'});
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const {period_id: id, period_code: code} = r.body;
    const rev = async () => (await lectura(fin.page, `/nomina/periodos/${id}`)).body.periodo.revision;
    r = await comando(fin.page, `/nomina/periodos/${id}/calculo`, {expected_revision: await rev()});
    assert.equal(r.status, 200, JSON.stringify(r.body));
    // Finanzas registra un descuento a EMP-06 y después esa ficha queda vinculada a su cuenta: el ajuste está en su propia ficha.
    r = await comando(fin.page, `/nomina/periodos/${id}/ajustes`, {expected_revision: await rev(), staff_id: emp06.id, monto: '-15.00',
      motivo: 'Descuento del recorrido AUD-23 · SINTÉTICO'});
    assert.equal(r.status, 201, JSON.stringify(r.body));
    await q('UPDATE staff_members SET user_id=$1,revision=revision+1 WHERE id=$2', [USUARIO.finanzas, emp06.id]);
    // Administración guarda una versión nueva (sin cambios) de una regla de destajo: el cálculo queda desactualizado.
    const cfg = (await lectura(adm.page, '/configuracion/ajustes/destajo.reglas_estacion')).body;
    r = await comando(adm.page, '/configuracion/ajustes/destajo.reglas_estacion', {expected_revision: cfg.revision, payload: cfg.payload,
      reason: 'Versión nueva sin cambios (recorrido AUD-23)'});
    assert.equal(r.status, 200, JSON.stringify(r.body));

    // 1. Fuera de la pausa, el aviso pide recalcular. El botón dice «Solicitar cancelación» y el diálogo nombra el ajuste de su ficha.
    await abrirNomina(fin.page);
    await elegirPeriodo(fin.page, code);
    const desactualizado = fin.page.getByRole('status').filter({hasText: 'El cálculo está desactualizado'});
    await desactualizado.waitFor({timeout: 15000});
    assert.match(await desactualizado.innerText(), /configuración de destajo modificada\. Recalcula antes de aprobar\./);
    await fin.page.getByRole('button', {name: 'Solicitar cancelación'}).click();
    await fin.page.getByRole('dialog').getByText(/El periodo tiene 1 ajuste\(s\) en tu ficha: la cancelación la autoriza otra persona/).waitFor();
    await captura(fin.page, '08-solicitar-ficha-propia');
    await confirmar(fin.page, 'Solicitar cancelación', 'Quitar un descuento propio (recorrido AUD-23)');
    await fin.page.getByTestId('cancelacion-pendiente').waitFor({timeout: 15000});
    assert.deepEqual(await q('SELECT status,requested_by FROM payroll_cancellation_requests WHERE period_id=$1', [id]), [{status: 'pendiente', requested_by: USUARIO.finanzas}]);

    // 2. En pausa no se recalcula: el aviso no lo pide y Recalcular no aparece.
    await hasta(async () => /Mientras la cancelación está pendiente no se recalcula; si se retira la solicitud, recalcula antes de aprobar\./
      .test(await desactualizado.innerText()), 'en pausa, el aviso explica que no se recalcula');
    assert.doesNotMatch(await desactualizado.innerText(), /Recalcula antes de aprobar/);
    assert.equal(await fin.page.getByRole('button', {name: 'Recalcular', exact: true}).count(), 0);
    await captura(fin.page, '09-desactualizado-en-pausa');

    // 3. Retirada la solicitud, el aviso vuelve a pedir recalcular. El periodo queda abierto.
    await fin.page.getByRole('button', {name: 'Retirar solicitud'}).click();
    await confirmar(fin.page, 'Retirar solicitud');
    await fin.page.getByTestId('cancelacion-pendiente').waitFor({state: 'detached', timeout: 15000});
    await hasta(async () => /Recalcula antes de aprobar\./.test(await desactualizado.innerText()), 'fuera de la pausa, el aviso pide recalcular');
    await fin.page.getByRole('button', {name: 'Recalcular', exact: true}).waitFor();
    assert.deepEqual(fin.errores, [], 'sin errores de la página');
  } finally {
    await q('UPDATE staff_members SET user_id=$1,revision=revision+1 WHERE id=$2', [emp06.user_id, emp06.id]);
    await fin.context.close();
  }
});
