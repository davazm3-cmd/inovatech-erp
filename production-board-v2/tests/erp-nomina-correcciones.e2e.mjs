// Etapa 3 C de la auditoría técnica del 2026-10-06 (migración 062) en pantalla, con inicio de sesión real en Keycloak:
//  · AUD-08: Recepción («Pagos y costos») cancela el periodo abierto con motivo y abre el correcto con las mismas fechas;
//    reversa con motivo un pago que registró otra persona (el periodo pagado vuelve a aprobado) y registra el correcto;
//  · AUD-09: no puede reversar el pago que ella misma registró (el servidor lo rechaza y el diálogo lo dice);
//  · AUD-08: un ajuste del periodo en curso señala el periodo aprobado que corrige;
//  · H-08: en Destajo, un trabajo parcial sin unidades no se puede registrar;
//  · R20: corregir ese parcial a «completa» vacía las unidades parciales con un aviso y paga la cantidad del trabajo;
//  · R21: el aviso de cuatro ojos de Nómina cita la versión de la política que apagó la regla, no una edición posterior.
// Cada paso se comprueba en la base. Deja capturas en $ERP_CAPTURAS si se indica.
// MODIFICA datos: solo contra una base de PRUEBA, con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso nomina062 --web 3026 --api 3126 -- node --test --test-concurrency=1 tests/erp-nomina-correcciones.e2e.mjs
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {chromium} from 'playwright';

import {abrirVistaProduccion} from './_produccion.mjs';
import {abrirModulo} from './_modulos.mjs';
import {darPagosYCostos, quitarPagosYCostos} from './_pagos-costos.mjs';
import {asegurarTrabajoEnPeriodoAbierto} from './_destajo-hoy.mjs';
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
const RECEPCION = 'a0000000-0000-4000-8000-000000000009';
let browser;
// Recepción ya no trae «Pagos y costos» de fábrica (David, 2026-12-08): esta prueba se lo da como lo haría el administrador.
before(async () => { await darPagosYCostos(db);browser = await chromium.launch();});
after(async () => { await quitarPagosYCostos(db);await browser?.close(); await db.end();});

async function login(usuario) {
  const context = await browser.newContext({viewport: {width: 1500, height: 950}, locale: 'es-MX'});
  const page = await context.newPage();
  const errores = [];
  page.on('pageerror', e => errores.push(String(e)));
  await page.goto(`${BASE}/`);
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
const periodoBD = async code => (await q('SELECT id,status,code,label,starts_on::text AS desde,ends_on::text AS hasta FROM payroll_periods WHERE code=$1', [code]))[0];
async function abrirNomina(page) {
  await abrirModulo(page, 'Finanzas');
  await page.getByRole('heading', {name: 'Nómina productiva'}).waitFor({timeout: 15000});
}
async function elegirPeriodo(page, code) {
  await page.getByRole('combobox', {name: 'Periodo'}).click();
  await page.getByRole('option', {name: new RegExp(code)}).click();
}
// Abre el corte de un empleado cuando ya no queda ningún diálogo ni hoja abiertos (sus animaciones de cierre interceptan el clic).
async function abrirCorte(page, codigo) {
  await hasta(async () => (await page.getByRole('dialog').count()) === 0, 'se cierran los diálogos y el corte anterior');
  await page.getByTestId(`corte-${codigo}`).click();
  await page.getByRole('heading', {name: 'Corte de nómina'}).waitFor({timeout: 15000});
}
// Diálogo de transición con motivo: escribe el motivo y confirma con el botón de la acción.
async function confirmarConMotivo(page, accion, motivo) {
  const dialogo = page.getByRole('dialog');
  await dialogo.getByLabel('Motivo').fill(motivo);
  await dialogo.getByRole('button', {name: accion}).click();
}

test('AUD-08 y AUD-09 en Nómina productiva: cancelar el periodo abierto, reversar un pago con motivo (no el propio) y ajuste que corrige un periodo aprobado', async () => {
  const coord = await login('coordinador');
  await asegurarTrabajoEnPeriodoAbierto(db, {page: coord.page, comando, lectura});
  await coord.context.close();
  const rec = await login('recepcion');
  await abrirNomina(rec.page);
  const lista = (await lectura(rec.page, '/nomina/periodos')).body;
  const abierto = lista.items.find(x => x.estado === 'abierto');
  const pagado = lista.items.find(x => x.estado === 'pagado');
  const aprobado = lista.items.find(x => x.estado === 'aprobado');
  assert.ok(abierto && pagado && aprobado, 'la semilla trae un periodo abierto, uno aprobado y uno pagado');

  // 1. Cancelar el periodo abierto, con motivo; abrir el correcto con las mismas fechas (el cancelado no cuenta).
  await elegirPeriodo(rec.page, abierto.period_code);
  await rec.page.getByRole('button', {name: 'Cancelar periodo'}).click();
  await rec.page.getByRole('dialog').getByText('El periodo abierto queda cancelado').waitFor();
  await captura(rec.page, '01-cancelar-periodo');
  await confirmarConMotivo(rec.page, 'Cancelar periodo', 'Se abrió con fechas equivocadas (recorrido 062)');
  await rec.page.getByText(/Periodo cancelado por .*Se abrió con fechas equivocadas \(recorrido 062\)/).waitFor({timeout: 15000});
  const cancelado = await periodoBD(abierto.period_code);
  assert.equal(cancelado.status, 'cancelado');
  assert.deepEqual((await q('SELECT cancel_reason,cancelled_by FROM payroll_periods WHERE id=$1', [cancelado.id]))[0],
    {cancel_reason: 'Se abrió con fechas equivocadas (recorrido 062)', cancelled_by: RECEPCION});
  await captura(rec.page, '02-periodo-cancelado');
  await rec.page.getByRole('button', {name: 'Abrir periodo'}).click();
  const dlg = rec.page.getByRole('dialog');
  // El diálogo recalcula su propuesta al abrirse (efecto): se espera el valor en lugar de leerlo una sola vez.
  await hasta(async () => (await dlg.getByLabel('Desde').inputValue()) === cancelado.desde, `propone empezar donde empezaba el cancelado (${cancelado.desde})`);
  await dlg.getByLabel('Hasta').fill(cancelado.hasta);
  await dlg.getByLabel('Etiqueta').fill('Periodo correcto (recorrido 062)');
  await dlg.getByRole('button', {name: 'Abrir periodo'}).click();
  await hasta(async () => (await q("SELECT 1 FROM payroll_periods WHERE label='Periodo correcto (recorrido 062)' AND status='abierto'")).length === 1,
    'se abre el periodo correcto con las fechas del cancelado');
  const nuevo = (await q("SELECT id,code,starts_on::text AS desde FROM payroll_periods WHERE label='Periodo correcto (recorrido 062)'"))[0];
  assert.equal(nuevo.desde, cancelado.desde);

  // 2. Reversar un pago del periodo pagado (lo registró Finanzas en la semilla): con motivo; el periodo vuelve a aprobado.
  await elegirPeriodo(rec.page, pagado.period_code);
  const pagos = await q(`SELECT pp.id,pp.folio,sm.employee_code FROM payroll_payments pp JOIN staff_members sm ON sm.id=pp.staff_id
    WHERE pp.period_id=$1 AND pp.reversed_at IS NULL AND pp.recorded_by<>$2 ORDER BY sm.employee_code LIMIT 1`, [(await periodoBD(pagado.period_code)).id, RECEPCION]);
  assert.equal(pagos.length, 1, 'hay un pago registrado por otra persona');
  const [pago] = pagos;
  await abrirCorte(rec.page, pago.employee_code);
  await rec.page.getByRole('button', {name: 'Reversar pago'}).click();
  await rec.page.getByRole('dialog').getByText('Lo autoriza una persona distinta de quien registró el pago').waitFor();
  await captura(rec.page, '03-reversar-pago');
  await confirmarConMotivo(rec.page, 'Reversar pago', 'Se pagó a la cuenta equivocada (recorrido 062)');
  await hasta(async () => (await q('SELECT reversed_by FROM payroll_payments WHERE id=$1', [pago.id]))[0].reversed_by === RECEPCION, 'el pago queda reversado');
  assert.deepEqual((await q('SELECT reversal_reason FROM payroll_payments WHERE id=$1', [pago.id]))[0], {reversal_reason: 'Se pagó a la cuenta equivocada (recorrido 062)'});
  assert.equal((await periodoBD(pagado.period_code)).status, 'aprobado', 'el periodo pagado vuelve a aprobado');

  // 3. Registrar el pago correcto (aprobó Administración, paga Recepción) y no poder reversar el propio.
  await abrirCorte(rec.page, pago.employee_code);
  await rec.page.getByText(/reversado por .*Se pagó a la cuenta equivocada/).waitFor({timeout: 15000});
  await captura(rec.page, '04-corte-con-pago-reversado');
  await rec.page.getByRole('button', {name: 'Marcar como pagado'}).click();
  await rec.page.getByRole('dialog').getByRole('button', {name: 'Registrar pago'}).click();
  await hasta(async () => (await q('SELECT 1 FROM payroll_payments WHERE period_id=$1 AND recorded_by=$2 AND reversed_at IS NULL',
    [(await periodoBD(pagado.period_code)).id, RECEPCION])).length === 1, 'se registra el pago correcto');
  assert.equal((await periodoBD(pagado.period_code)).status, 'pagado');
  await abrirCorte(rec.page, pago.employee_code);
  // El corte muestra el pago nuevo (registrado por Recepción) antes de intentar el reverso.
  await rec.page.getByText(/registró Paola Ríos/).first().waitFor({timeout: 15000});
  await rec.page.getByRole('button', {name: 'Reversar pago'}).click();
  await confirmarConMotivo(rec.page, 'Reversar pago', 'Intento de reversar mi propio pago (recorrido 062)');
  const textoDialogo = async () => (await rec.page.getByRole('dialog').allInnerTexts().catch(() => [])).join(' | ');
  try {
    await hasta(async () => /lo autoriza una persona distinta de quien lo registró/.test(await textoDialogo()), 'el diálogo dice que el reverso lo autoriza otra persona');
  } catch (e) {
    if (CAPTURAS) await rec.page.screenshot({path: `${CAPTURAS}/fallo-reverso-propio.png`}).catch(() => {});
    const pagosBD = await q('SELECT folio,recorded_by,reversed_by FROM payroll_payments WHERE staff_id=(SELECT id FROM staff_members WHERE employee_code=$1) ORDER BY payment_number', [pago.employee_code]);
    assert.fail(`${e.message}. Diálogo: «${await textoDialogo()}». Pagos: ${JSON.stringify(pagosBD)}`);
  }
  await captura(rec.page, '05-reverso-propio-rechazado');
  assert.equal((await q('SELECT count(*)::int AS n FROM payroll_payments WHERE recorded_by=$1 AND reversed_at IS NOT NULL', [RECEPCION]))[0].n, 0);
  await rec.page.getByRole('dialog').getByRole('button', {name: 'Cancelar', exact: true}).click();
  await hasta(async () => {
    if (await rec.page.getByRole('dialog').count()) await rec.page.keyboard.press('Escape');
    return (await rec.page.getByRole('dialog').count()) === 0;
  }, 'se cierran el diálogo y el corte');
  // Historial: el pago reversado se ve tachado con su motivo.
  await rec.page.getByRole('button', {name: /Historial de pagos/}).click();
  await rec.page.getByText(/Reversado por .*Se pagó a la cuenta equivocada \(recorrido 062\)/).waitFor({timeout: 15000});
  await captura(rec.page, '06-historial-reversado');
  await rec.page.getByRole('button', {name: /Cortes por empleado/}).click();

  // 4. Ajuste del periodo en curso que corrige el periodo aprobado anterior.
  await elegirPeriodo(rec.page, nuevo.code);
  await rec.page.getByRole('button', {name: 'Calcular'}).click();
  await hasta(async () => (await q('SELECT current_run FROM payroll_periods WHERE id=$1', [nuevo.id]))[0].current_run !== null, 'el periodo correcto se calcula');
  const corte = rec.page.locator('[data-testid^="corte-"]').first();
  await corte.waitFor({timeout: 15000});
  const codigo = (await corte.getAttribute('data-testid')).replace('corte-', '');
  await abrirCorte(rec.page, codigo);
  await rec.page.getByRole('combobox', {name: 'Periodo que corrige'}).click();
  await rec.page.getByRole('option', {name: new RegExp(aprobado.period_code)}).click();
  await rec.page.getByLabel('Monto del ajuste').fill('-7.50');
  await rec.page.getByLabel('Motivo del ajuste').fill('Tarifa mal aplicada en el periodo anterior (recorrido 062)');
  await rec.page.getByRole('button', {name: 'Aplicar ajuste'}).click();
  await rec.page.getByText(`corrige ${aprobado.period_code}`).waitFor({timeout: 15000});
  await captura(rec.page, '07-ajuste-que-corrige');
  const ajuste = (await q(`SELECT a.amount::text AS monto,c.code AS corrige FROM payroll_adjustments a JOIN staff_members sm ON sm.id=a.staff_id
    JOIN payroll_periods c ON c.id=a.corrects_period_id WHERE a.period_id=$1 AND sm.employee_code=$2`, [nuevo.id, codigo]))[0];
  assert.deepEqual(ajuste, {monto: '-7.5000', corrige: aprobado.period_code});
  assert.deepEqual(rec.errores, [], 'sin errores de la página');
  await rec.context.close();
});

test('H-08 en Destajo: un trabajo parcial sin unidades no se registra; con unidades sí', async () => {
  const coord = await login('coordinador');
  // Una unidad con una estación completada sin registro (si la semilla no trae, Coordinación avanza una sin participación).
  let lista = (await lectura(coord.page, '/destajo/unidades?filtro=sin_registro')).body;
  if (!lista.items.length) {
    const todas = (await lectura(coord.page, '/destajo/unidades')).body.items.filter(x => x.estado === 'en_flujo');
    const u = todas[0];
    const unidad = (await lectura(coord.page, `/tablero/ordenes/${u.order_id}`)).body.units.find(x => x.id === u.unit_id);
    const r = await comando(coord.page, `/produccion/unidades/${u.unit_id}/avance`, {expected_revision: unidad.revision});
    assert.equal(r.status, 200, JSON.stringify(r.body));
    lista = (await lectura(coord.page, '/destajo/unidades?filtro=sin_registro')).body;
  }
  const u = lista.items[0];
  await abrirModulo(coord.page, 'Producción');
  await abrirVistaProduccion(coord.page, 'destajo');
  await coord.page.getByTestId(`unidad-${u.unit_code}`).click();
  const tarjeta = coord.page.locator('[data-testid^="sin-registro-"]').first();
  await tarjeta.getByRole('button', {name: 'Registrar'}).click();
  const dlg = coord.page.getByRole('dialog');
  await dlg.getByRole('combobox', {name: 'Persona'}).click();
  await coord.page.getByRole('option').first().click();
  await dlg.getByRole('combobox', {name: 'Completitud'}).click();
  await coord.page.getByRole('option', {name: 'Parcial'}).click();
  await dlg.getByText('Parcial: se paga por las unidades hechas que captures').waitFor();
  await dlg.getByLabel('Motivo').fill('Solo se hizo una parte (recorrido 062)');
  const antes = (await q('SELECT count(*)::int AS n FROM piecework_participations WHERE unit_id=$1', [u.unit_id]))[0].n;
  await dlg.getByRole('button', {name: 'Registrar'}).click();
  await dlg.getByText('Un trabajo parcial se paga por las unidades hechas: captura las unidades.').waitFor();
  await captura(coord.page, '08-parcial-sin-unidades');
  assert.equal((await q('SELECT count(*)::int AS n FROM piecework_participations WHERE unit_id=$1', [u.unit_id]))[0].n, antes, 'nada se registra');
  await dlg.getByLabel('Unidades').fill('0.5');
  await dlg.getByRole('button', {name: 'Registrar'}).click();
  await hasta(async () => (await q('SELECT count(*)::int AS n FROM piecework_participations WHERE unit_id=$1', [u.unit_id]))[0].n === antes + 1, 'se registra con sus unidades');
  const v = (await q(`SELECT v.completeness,v.units::text AS units,v.units_declared FROM piecework_participations p
    JOIN piecework_participation_versions v ON (v.participation_id,v.revision)=(p.id,p.revision) WHERE p.unit_id=$1 ORDER BY p.created_at DESC LIMIT 1`, [u.unit_id]))[0];
  assert.deepEqual(v, {completeness: 'parcial', units: '0.5000', units_declared: true});

  // R20: al corregir ese parcial a «completa», el diálogo vacía las unidades parciales y avisa; sin unidades se paga la cantidad
  // vigente del trabajo, sin declararlas (antes la completa conservaba las 0.5 del parcial y se pagaba como parcial).
  const vigente = `SELECT p.id,p.code,p.revision,v.completeness,v.units_declared,(v.units=wv.quantity) AS cantidad_del_trabajo,wv.quantity::text AS cantidad
    FROM piecework_participations p JOIN piecework_participation_versions v ON (v.participation_id,v.revision)=(p.id,p.revision)
    JOIN works w ON w.id=p.work_id JOIN work_versions wv ON (wv.work_id,wv.work_revision)=(w.id,w.work_revision) WHERE p.unit_id=$1 ORDER BY p.created_at DESC LIMIT 1`;
  const par = (await q(vigente, [u.unit_id]))[0];
  await hasta(async () => (await coord.page.getByRole('dialog').count()) === 0, 'se cierra el diálogo del registro');
  await coord.page.getByTestId(`participacion-${par.code}`).getByRole('button', {name: 'Corregir'}).click();
  const correccion = coord.page.getByRole('dialog');
  assert.equal(await correccion.getByLabel('Unidades').inputValue(), '0.5', 'precarga las unidades del parcial');
  await correccion.getByRole('combobox', {name: 'Completitud'}).click();
  await coord.page.getByRole('option', {name: 'Completa'}).click();
  const aviso = correccion.getByTestId('aviso-unidades-completa');
  await aviso.waitFor();
  assert.equal(await correccion.getByLabel('Unidades').inputValue(), '', 'las unidades del parcial no pasan a la completa');
  assert.match(await aviso.innerText(), /se paga por la cantidad del trabajo \(\d/);
  await captura(coord.page, '09-parcial-a-completa');
  await correccion.getByLabel('Motivo').fill('Terminó el trabajo completo (recorrido R20)');
  await correccion.getByRole('button', {name: 'Guardar corrección'}).click();
  await hasta(async () => (await q(vigente, [u.unit_id]))[0].revision > par.revision, 'se guarda la corrección');
  const corregida = (await q(vigente, [u.unit_id]))[0];
  assert.deepEqual([corregida.completeness, corregida.units_declared, corregida.cantidad_del_trabajo], ['completa', false, true],
    `completa sin unidades = cantidad del trabajo (${corregida.cantidad})`);
  assert.deepEqual(coord.errores, [], 'sin errores de la página');
  await coord.context.close();
});

test('R21 en Nómina productiva: el aviso de cuatro ojos cita la versión que apagó la regla aunque después se edite otro campo de la política', async () => {
  const adm = await login('admin-lab');
  const politica = async () => (await lectura(adm.page, '/configuracion/ajustes/nomina.politica')).body;
  const guardar = async (cambiar, reason) => {
    const cur = await politica();
    const r = await comando(adm.page, '/configuracion/ajustes/nomina.politica', {expected_revision: cur.revision, payload: cambiar(cur.payload), reason});
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return r.body.revision;
  };
  const original = (await politica()).payload;
  const M1 = 'Una sola persona reversa los pagos (recorrido R21)';
  const M2 = 'Ya no se paga en efectivo (recorrido R21)';
  try {
    const apagada = await guardar(p => ({...p, separar_pago_y_reverso: false}), M1);
    await guardar(p => ({...p, metodos_pago: ['transferencia']}), M2);
    const rec = await login('recepcion');
    await abrirNomina(rec.page);
    const aviso = rec.page.getByText(/Reglas de cuatro ojos apagadas/);
    await aviso.waitFor({timeout: 15000});
    const texto = await aviso.innerText();
    // AUD-46: la semilla trae «Quien calcula no aprueba» apagada (en su primera versión) y la franja también la nombra, así que las
    // reglas apagadas vienen de versiones distintas y cada una dice quién la apagó, cuándo y por qué.
    assert.match(texto, new RegExp(`El reverso de un pago lo autoriza otra persona: la apagó .+ política rev\\. ${apagada}\\) con el motivo «${M1.replace(/[()]/g, '\\$&')}»`));
    assert.match(texto, /Quien calcula no aprueba: la apagó .+ política rev\. 1\) con el motivo «Valores de EJEMPLO SINTÉTICOS/);
    assert.doesNotMatch(texto, /Ya no se paga en efectivo/, 'la edición posterior de otro campo no se atribuye el apagado');
    await captura(rec.page, '10-aviso-cuatro-ojos');
    // Una segunda regla apagada en otra versión, por otro motivo: el aviso dice de cada una quién, cuándo y por qué (R28).
    const M3 = 'Una sola persona en nómina (recorrido R21, segunda regla)';
    const apagada2 = await guardar(p => ({...p, prohibir_autoajuste: false}), M3);
    await rec.page.reload();
    await abrirNomina(rec.page);
    await aviso.waitFor({timeout: 15000});
    const texto2 = await aviso.innerText();
    const esc = m => m.replace(/[()]/g, '\\$&');
    assert.match(texto2, new RegExp(`El reverso de un pago lo autoriza otra persona: la apagó .+ política rev\\. ${apagada}\\) con el motivo «${esc(M1)}»`));
    assert.match(texto2, new RegExp(`Nadie registra un ajuste a su propia ficha: la apagó .+ política rev\\. ${apagada2}\\) con el motivo «${esc(M3)}»`));
    assert.deepEqual(rec.errores, [], 'sin errores de la página');
    await rec.context.close();
  } finally {
    await guardar(() => original, 'Fin del recorrido R21');
  }
  assert.deepEqual(adm.errores, [], 'sin errores de la página');
  await adm.context.close();
});
