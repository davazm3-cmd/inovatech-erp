// Recorridos de navegador del módulo Finanzas (perfil erp, fases 1 y 2): interfaz → API → PostgreSQL, con inicio de sesión real en
// Keycloak y usuarios sintéticos. MODIFICA datos: solo contra una base de PRUEBA (innovatech_erp_local_test_<caso>) con
// la API y Vite arrancados sobre esa misma base. Uso:
//   ERP_DB_NAME=innovatech_erp_local_test_finanzas ERP_DB_PORT=55442 ERP_OIDC_PORT=58092 ERP_WEB_PORT=3029 \
//   node --test --test-concurrency=1 tests/erp-finanzas.e2e.mjs
// Cada ejecución crea su propio cliente SINTÉTICO (fixture con el rol propietario) y opera sobre él desde la interfaz.
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {chromium} from 'playwright';
import {porDecidir} from '../apps/api/src/dominio/ingreso-neto.js';

import {abrirModulo, abrirVistaFinanzas, abrirVistaInventarios, barraFinanzas, barraLogistica, esperarVistaFinanzas, tieneModulo, abrirVistaInteligencia, esperarVistaInteligencia} from './_modulos.mjs';
import { fecha } from '../apps/web/src/lib/fechas.js';
const env = process.env;
const DB = env.ERP_DB_NAME || '';
if (!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(DB)) throw new Error('Exige ERP_DB_NAME=innovatech_erp_local_test_<caso> (nunca la base de trabajo).');
if (!/^302[1-9]$/.test(env.ERP_WEB_PORT ?? '')) {
  throw new Error('Esta suite escribe datos: exige ERP_WEB_PORT 3021–3029 (la web del arnés aislado). 3020 es la aplicación de trabajo: su interfaz escribiría en la base de trabajo.');
}
const BASE = `http://127.0.0.1:${env.ERP_WEB_PORT}`;
const OIDC_PORT = String(env.ERP_OIDC_PORT || 58091);
const LAB = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const db = new pg.Pool({host: '127.0.0.1', port: Number(env.ERP_DB_PORT || 55441), database: DB, user: 'innovatech_owner', password: 'innovatech_local_owner', max: 2});
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
let browser;
const cliente = {id: randomUUID()};
cliente.nombre = `Clínica e2e finanzas ${cliente.id.slice(0, 6)} · SINTÉTICA`;
const SALDO_SQL = `SELECT (ch.amount-coalesce((SELECT sum(a.amount) FROM payment_applications a WHERE a.charge_id=ch.id),0)
  -coalesce((SELECT sum(x.amount) FROM charge_credits x WHERE x.charge_id=ch.id),0))::text AS saldo FROM charges ch WHERE ch.id=$1`;

// DEC-5 (David, 2026-10-05): en la instalación, los permisos de Pagos y costos los trae Dirección (roles-propuestos.js); en la semilla de desarrollo, el usuario recepcion tiene el rol «Pagos y costos». Las pruebas que comparan cifras de nómina y
// costos se lo dan a Finanzas, como lo haría el administrador del laboratorio en Configuración → Usuarios; Dirección queda con
// los valores de fábrica.
const USUARIO = {finanzas: 'a0000000-0000-4000-8000-000000000007'};
async function pagosYCostos(usuario, miembro = true) {
  await q(miembro ? "INSERT INTO user_roles(laboratory_id,user_id,role_id) SELECT $1,$2,id FROM roles WHERE laboratory_id=$1 AND label='Pagos y costos' ON CONFLICT DO NOTHING"
    : "DELETE FROM user_roles WHERE laboratory_id=$1 AND user_id=$2 AND role_id=(SELECT id FROM roles WHERE laboratory_id=$1 AND label='Pagos y costos')", [LAB, USUARIO[usuario]]);
}

before(async () => {
  browser = await chromium.launch();
  await pagosYCostos('finanzas');
  await db.query("INSERT INTO customers(laboratory_id,id,kind,display_name) VALUES($1,$2,'clinic',$3)", [LAB, cliente.id, cliente.nombre]);
  await db.query("INSERT INTO customer_profiles(laboratory_id,customer_id,code,status,credit_days) VALUES($1,$2,$3,'activo',30)", [LAB, cliente.id, `E2E-${cliente.id.slice(0, 6)}`]);
});
after(async () => {await browser?.close(); await db.end();});

// Cuenta que solo LEE Finanzas (sin escribir ni «Pagos y costos»): desde la respuesta 42 (2026-10-22) Dirección trae todos los permisos de
// Administración, también los de escritura de Finanzas; la prueba de solo lectura usa Técnico con un rol sintético de lectura, que se
// retira al terminar (S2-A VL05 comprueba que Técnico, sin él, no ve Finanzas).
const TECNICO = 'a0000000-0000-4000-8000-000000000003';
async function conLecturaFinanzas(fn) {
  const rolLectura = randomUUID();
  await q('INSERT INTO roles(laboratory_id,id,label) VALUES($1,$2,$3)', [LAB, rolLectura, `Finanzas lectura ${rolLectura.slice(0, 6)} · SINTÉTICO`]);
  for (const permiso of ['finanzas.leer', 'ordenes.leer', 'dentistas.leer', 'inventario.leer', 'equipos.leer', 'inteligencia.leer', 'logistica.leer']) {
    await q("INSERT INTO role_permissions(id,laboratory_id,role_id,permission,scope,dentist_id) VALUES($1,$2,$3,$4,'laboratorio',NULL)", [randomUUID(), LAB, rolLectura, permiso]);
  }
  await q('INSERT INTO user_roles(laboratory_id,user_id,role_id) VALUES($1,$2,$3)', [LAB, TECNICO, rolLectura]);
  try {return await fn();} finally {
    await q('DELETE FROM user_roles WHERE laboratory_id=$1 AND user_id=$2 AND role_id=$3', [LAB, TECNICO, rolLectura]);
    await q('DELETE FROM role_permissions WHERE laboratory_id=$1 AND role_id=$2', [LAB, rolLectura]);
    await q('DELETE FROM roles WHERE laboratory_id=$1 AND id=$2', [LAB, rolLectura]);
  }
}

async function login(usuario) {
  const context = await browser.newContext({viewport: {width: 1500, height: 950}, locale: 'es-MX'});
  // «Imprimir» abre una ventana y llama a su print(); en Firefox el diálogo detiene la página (como en etiqueta-unidad).
  await context.addInitScript(() => {
    const abrir = window.open;
    window.open = (...a) => {const w = abrir.apply(window, a); if (w) w.print = () => {}; return w;};
  });
  const page = await context.newPage();
  const errores = [];
  page.on('pageerror', e => errores.push(String(e)));
  await page.goto(`${BASE}/`);
  await page.waitForURL(u => new URL(u).port === OIDC_PORT);
  await page.fill('#username', usuario);
  await page.fill('#password', 'Sintetico-local-123!');
  await page.click('#kc-login');
  await page.waitForURL(u => u.toString().startsWith(BASE));
  await page.waitForSelector('[data-testid="aviso-entorno"]', {timeout: 20000});
  return {context, page, errores};
}
async function irAFinanzas(page) {
  await abrirModulo(page, 'Finanzas');
  await barraFinanzas(page).waitFor({timeout: 15000});
  // Rediseño 2026-12-03: la insignia de facultades se retiró; lo que la persona puede hacer se comprueba en cada acción.
  assert.equal(await page.getByTestId('fin-facultades').count(), 0, 'sin insignia de facultades');
}
async function pestana(page, nombre) {
  await page.getByRole('tab', {name: new RegExp(nombre)}).first().click();
}
async function elegir(page, etiqueta, opcion) {
  await page.getByRole('combobox', {name: etiqueta}).click();
  await page.getByRole('option', {name: opcion}).first().click();
}
// POST con la sesión del navegador (CSRF + clave), para comprobar el 403 del servidor a roles sin permiso.
async function post(page, path, body) {
  return page.evaluate(async ({path, body}) => {
    const s = await (await fetch('/api/v1/session')).json();
    const r = await fetch(`/api/v1${path}`, {method: 'POST', headers: {'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf_token,
      'Idempotency-Key': crypto.randomUUID()}, body: JSON.stringify(body)});
    return {status: r.status, body: await r.json()};
  }, {path, body});
}

test('finanzas: nota de cargo, pago con aplicación y comprobante, nota de crédito, reverso, estado de cuenta y cobranza desde la interfaz', async () => {
  const {context, page, errores} = await login('finanzas');
  await irAFinanzas(page);

  // 1. Nota de cargo (Pagos › Notas).
  await abrirVistaFinanzas(page, 'notas');
  await page.getByRole('button', {name: 'Nueva nota de cargo'}).click();
  await elegir(page, 'Cliente de la nota de cargo', cliente.nombre);
  await page.waitForSelector('text=Vencimiento: hoy + 30 días');
  await page.fill('#nca-concepto', 'Reposición de modelo (e2e)');
  await page.fill('#nca-importe', '1500.00');
  await page.getByRole('button', {name: 'Registrar nota de cargo'}).click();
  await page.waitForSelector('text=/NCA-\\d{5} registrada/', {timeout: 15000});
  const [cargo] = await q("SELECT id,folio,amount::text,kind,due_date-issued_on AS dias FROM charges WHERE customer_id=$1 AND kind='nota_cargo'", [cliente.id]);
  assert.deepEqual([cargo.amount, cargo.kind, cargo.dias], ['1500.00', 'nota_cargo', 30]);

  // 2. Pago en efectivo con distribución automática y comprobante.
  await abrirVistaFinanzas(page, 'pagos', 'pagos');
  // Hallazgo 6 (revisión admin-lab, 2026-11-12): dice qué falta, cierra con un solo Escape y el foco vuelve al botón.
  const botonPago = page.getByRole('button', {name: 'Registrar pago'});
  assert.equal(await botonPago.isDisabled(), false, 'quien registra pagos tiene «Registrar pago» habilitado');
  await botonPago.click();
  await page.waitForSelector('text=/Para continuar faltan/');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('[role="dialog"]'), null, {timeout: 5000});
  assert.equal(await botonPago.evaluate(b => b === document.activeElement), true, 'el foco vuelve a «Registrar pago»');
  await botonPago.click();
  await elegir(page, 'Cliente del pago', cliente.nombre);
  await page.waitForSelector(`text=${cargo.folio}`);
  await page.fill('#pago-monto', '1000.10');
  await elegir(page, 'Método de pago', 'Efectivo');
  await page.fill('#pago-ref', 'RECIBO-E2E-1');
  await page.getByRole('button', {name: /Distribuir automáticamente/}).click();
  assert.equal(await page.getByTestId('fin-aplicado').innerText(), '$1,000.10');
  assert.equal(await page.getByTestId('fin-remanente').innerText(), '$0.00');
  await page.setInputFiles('input[aria-label="Comprobante del pago"]', {name: 'comprobante-e2e.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n% comprobante e2e SINTÉTICO\n')});
  await page.getByRole('button', {name: 'Confirmar pago'}).click();
  await page.waitForSelector('[data-testid="fin-pago-exito"]', {timeout: 15000});
  await page.waitForSelector('text=Comprobante adjunto al pago.', {timeout: 15000});
  const [pago] = await q(`SELECT p.id,p.folio,p.amount::text,p.method,p.reference,(SELECT sum(a.amount)::text FROM payment_applications a WHERE a.payment_id=p.id) AS aplicado,
    (SELECT count(*)::int FROM attachments t WHERE t.entity='pago' AND t.entity_id=p.id) AS archivos FROM payments p WHERE p.customer_id=$1`, [cliente.id]);
  assert.deepEqual([pago.amount, pago.method, pago.reference, pago.aplicado, pago.archivos], ['1000.10', 'efectivo', 'RECIBO-E2E-1', '1000.10', 1]);
  assert.equal((await q(SALDO_SQL, [cargo.id]))[0].saldo, '499.90');
  await page.getByRole('button', {name: 'Listo'}).click();

  // 3. Persistencia tras recargar.
  await page.reload();
  await page.waitForSelector('[data-testid="aviso-entorno"]');
  await irAFinanzas(page);
  await abrirVistaFinanzas(page, 'pagos', 'pagos');
  await page.getByLabel('Buscar pagos').fill(pago.folio);
  const fila = page.getByTestId(`fin-pago-${pago.folio}`);
  await fila.waitFor({timeout: 15000});
  assert.match(await fila.innerText(), /Aplicado[\s\S]*1 archivo/);

  // 4. Nota de crédito desde Pagos › Notas (se elige el cliente y el cargo); Cuentas por cobrar ya no la ofrece en el cargo.
  await abrirVistaFinanzas(page, 'notas');
  await page.getByRole('button', {name: 'Nueva nota de crédito'}).click();
  await elegir(page, 'Cliente de la nota de crédito', new RegExp(cliente.nombre.slice(0, 26)));
  await elegir(page, 'Cargo de la nota de crédito', new RegExp(cargo.folio));
  await page.fill('#nc-importe', '99.90');
  await page.fill('#nc-motivo', 'Ajuste por retraso (e2e)');
  await page.getByRole('button', {name: 'Registrar nota de crédito'}).click();
  await page.waitForSelector('text=/NCR-\\d{5} registrada/', {timeout: 15000});
  assert.equal((await q(SALDO_SQL, [cargo.id]))[0].saldo, '400.00');
  await abrirVistaFinanzas(page, 'cxc', 'por-cliente');
  await page.getByLabel('Buscar en cuentas por cobrar').fill(cliente.nombre.slice(0, 26));
  await page.getByRole('button', {name: new RegExp(cliente.nombre.slice(0, 26))}).first().click();
  await page.getByRole('button', {name: /Reposición|Notas de cargo/}).first().click();
  await page.getByTestId(`fin-cargo-${cargo.folio}`).waitFor();
  assert.equal(await page.getByTestId(`fin-cargo-${cargo.folio}`).getByRole('button', {name: 'Nota de crédito'}).count(), 0, 'la nota de crédito ya no se ofrece desde Cuentas por cobrar');

  // 5. Reverso con motivo: el saldo del cargo se restituye y el pago queda reversado (no se borra).
  await abrirVistaFinanzas(page, 'pagos', 'pagos');
  await page.getByLabel('Buscar pagos').fill(pago.folio);
  await page.getByTestId(`fin-pago-${pago.folio}`).getByRole('button', {name: 'Reversar'}).click();
  await page.fill('#rev-motivo', 'Efectivo no ingresó a caja (e2e)');
  await page.getByRole('button', {name: 'Reversar pago'}).click();
  await page.waitForSelector(`text=${pago.folio} reversado`, {timeout: 15000});
  const [rev] = await q('SELECT reversed_at IS NOT NULL AS reversado,reversal_reason FROM payments WHERE id=$1', [pago.id]);
  assert.deepEqual(rev, {reversado: true, reversal_reason: 'Efectivo no ingresó a caja (e2e)'});
  assert.equal((await q(SALDO_SQL, [cargo.id]))[0].saldo, '1400.10');

  // 6. Estado de cuenta: movimientos con signo y saldo que cuadra; impresión en ventana aparte.
  await abrirVistaFinanzas(page, 'estados');
  await elegir(page, 'Cliente del estado de cuenta', new RegExp(cliente.nombre.slice(0, 26)));
  const estado = page.getByTestId('fin-estado-cuenta').filter({hasText: cliente.nombre.slice(0, 26)});
  await estado.waitFor({timeout: 15000});
  await page.waitForSelector('text=El estado de cuenta cuadra');
  const texto = await estado.innerText();
  for (const t of ['Nota de cargo', 'Pago', 'Nota de crédito', 'Reverso de pago', '$1,400.10']) assert.ok(texto.includes(t), t);
  const [popup] = await Promise.all([context.waitForEvent('page'), page.getByRole('button', {name: 'Imprimir'}).click()]);
  await popup.waitForLoadState();
  assert.match(await popup.content(), new RegExp(`Estado de cuenta[\\s\\S]*${cliente.nombre.slice(0, 20)}`));
  await popup.close();

  // 7. Cobranza (Cuentas por cobrar › Cobranza): abrir el caso y registrar una gestión con compromiso de pago (sin envíos).
  await abrirVistaFinanzas(page, 'cobranza');
  const tarjeta = page.getByTestId(`fin-cobranza-E2E-${cliente.id.slice(0, 6)}`);
  await tarjeta.waitFor({timeout: 15000});
  await tarjeta.getByRole('button', {name: 'Abrir caso'}).click();
  await elegir(page, 'Prioridad del caso', 'Alta');
  await elegir(page, 'Responsable del caso', /Marta Ruiz/);
  await page.getByRole('button', {name: 'Abrir caso'}).last().click();
  await page.waitForSelector('text=/Caso COB-\\d{5} abierto/', {timeout: 15000});
  await tarjeta.getByRole('button', {name: 'Registrar seguimiento'}).click();
  await elegir(page, 'Tipo de gestión', 'Llamada');
  await elegir(page, 'Resultado de la gestión', 'Promesa de pago');
  const [{d: fechaPromesa}] = await q("SELECT ((clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date+3)::text AS d");
  await page.fill('#ges-promesa-fecha', fechaPromesa);
  await page.fill('#ges-promesa-importe', '700.00');
  await page.fill('#ges-accion', 'Confirmar el depósito (e2e)');
  await page.fill('#ges-accion-fecha', fechaPromesa);
  await page.fill('#ges-nota', 'Promete pagar el viernes (e2e)');
  await page.getByRole('button', {name: 'Guardar seguimiento'}).click();
  await page.waitForSelector('text=/Seguimiento de COB-\\d{5} registrado/', {timeout: 15000});
  const [g] = await q(`SELECT cc.priority,a.kind,a.outcome,a.promise_amount::text,a.promise_date::text FROM collection_cases cc
    JOIN collection_activities a ON a.case_id=cc.id WHERE cc.customer_id=$1`, [cliente.id]);
  assert.deepEqual(g, {priority: 'alta', kind: 'llamada', outcome: 'promesa', promise_amount: '700.00', promise_date: fechaPromesa});
  await page.reload();
  await page.waitForSelector('[data-testid="aviso-entorno"]');
  await irAFinanzas(page);
  await abrirVistaFinanzas(page, 'cobranza');
  assert.match(await page.getByTestId(`fin-cobranza-E2E-${cliente.id.slice(0, 6)}`).innerText(), /Compromiso vigente[\s\S]*Confirmar el depósito/);

  // 7 b. Otra persona cambia el caso con el diálogo abierto: se avisa, lo escrito se conserva y se confirma sin salir de la vista.
  const tarjetaCaso = page.getByTestId(`fin-cobranza-E2E-${cliente.id.slice(0, 6)}`);
  await tarjetaCaso.getByRole('button', {name: 'Registrar seguimiento'}).click();
  await elegir(page, 'Tipo de gestión', 'Llamada');
  await elegir(page, 'Resultado de la gestión', 'Promesa de pago');
  await page.fill('#ges-promesa-fecha', fechaPromesa);
  await page.fill('#ges-promesa-importe', '700.00');
  await page.fill('#ges-nota', 'Confirma la promesa (e2e)');
  const [casoAbierto] = await q('SELECT revision::text,responsible_id FROM collection_cases WHERE customer_id=$1', [cliente.id]);
  const ajeno = await post(page, '/finanzas/cobranza/casos', {customer_id: cliente.id, priority: 'baja', responsible_id: casoAbierto.responsible_id, expected_revision: casoAbierto.revision});
  assert.equal(ajeno.status, 200, JSON.stringify(ajeno.body));
  await page.getByRole('button', {name: 'Guardar seguimiento'}).click();
  await page.getByTestId('fin-cobranza-cambio').waitFor({timeout: 15000});
  assert.equal(await page.inputValue('#ges-nota'), 'Confirma la promesa (e2e)', 'lo escrito se conserva');
  await page.getByRole('button', {name: 'Guardar seguimiento'}).click();
  await page.locator('#ges-nota').waitFor({state: 'detached', timeout: 15000});
  assert.equal((await q(`SELECT count(*)::int n FROM collection_activities a JOIN collection_cases cc ON cc.id=a.case_id WHERE cc.customer_id=$1`, [cliente.id]))[0].n, 2);

  // 7 c. Cuentas por cobrar: si la lectura de otro filtro falla, no se dejan en pantalla los cargos del filtro anterior.
  await abrirVistaFinanzas(page, 'cxc', 'por-cliente');
  await page.getByText(cliente.nombre).first().waitFor({timeout: 15000});
  await page.route('**/api/v1/finanzas/cargos?estado=pagados*', (r) => r.fulfill({status: 500, contentType: 'application/json', body: '{"code":"ERROR_INTERNO","message":"ERROR_INTERNO"}'}));
  await elegir(page, 'Estado del cargo', /Pagad/);
  await page.getByText('No se pudo cargar la información').waitFor({timeout: 15000});
  await page.unroute('**/api/v1/finanzas/cargos?estado=pagados*');
  await page.getByRole('button', {name: 'Reintentar'}).click();
  await page.getByText('No se pudo cargar la información').waitFor({state: 'detached', timeout: 15000});

  // 8. Antigüedad de saldos: el saldo del cliente está en «Corriente» (vence en 30 días).
  await abrirVistaFinanzas(page, 'aging');
  await page.waitForSelector('[data-testid="fin-aging-clientes"]');
  assert.match(await page.getByTestId('fin-aging-clientes').innerText(), new RegExp(`${cliente.nombre.slice(0, 20)}[\\s\\S]*\\$1,400\\.10`));
  assert.deepEqual(errores, []);
  await context.close();
});

test('S2-A VL05: pestaña de cuenta para Administración, Finanzas y Dirección; oculta a Recepción y Técnico',async()=>{
  for(const [role,allowed] of [['admin-lab',true],['finanzas',true],['direccion',true],['recepcion',false],['tecnico',false]]){
    const {context,page,errores}=await login(role);
    try{
      if(await tieneModulo(page,'Finanzas'))await abrirModulo(page,'Finanzas');
      const statement=barraFinanzas(page).getByTestId('fin-tab-estados');
      if(allowed){
        await statement.waitFor();
        await statement.click();
        await esperarVistaFinanzas(page,'estados');
      }else{
        // Sin esperar a que la pantalla termine de cargar, el conteo daba 0 aunque la pestaña fuera a aparecer.
        await page.waitForLoadState('networkidle');
        assert.equal(await statement.count(),0,`${role}: sin cuenta interna`);
      }
      assert.deepEqual(errores,[],role);
    }finally{await context.close();}
  }
});

test('administración: anticipo con conflicto real (409) y nueva confirmación; finanzas aplica el remanente', async () => {
  const admin = await login('admin-lab');
  await irAFinanzas(admin.page);
  await abrirVistaFinanzas(admin.page, 'pagos', 'pagos');
  assert.equal(await admin.page.getByRole('button', {name: 'Registrar pago'}).isDisabled(), false, 'Administración registra pagos');
  await admin.page.getByRole('button', {name: 'Registrar pago'}).click();
  await elegir(admin.page, 'Cliente del pago', cliente.nombre);
  await admin.page.fill('#pago-monto', '300.00');
  await admin.page.fill('#pago-ref', 'SPEI-E2E-ADMIN');
  await admin.page.waitForSelector('text=Saldo por cobrar:');
  // Otro movimiento cambia la cuenta mientras se captura (nota de cargo por API con la sesión del navegador).
  const rev = await admin.page.evaluate(async (id) => (await (await fetch(`/api/v1/finanzas/cuentas/${id}`)).json()).revision, cliente.id);
  const n = await post(admin.page, '/finanzas/notas-cargo', {customer_id: cliente.id, concept: 'Cargo concurrente (e2e)', amount: '50.00', expected_account_revision: rev});
  assert.equal(n.status, 201, JSON.stringify(n.body));
  await admin.page.getByRole('button', {name: 'Confirmar pago'}).click();
  await admin.page.waitForSelector('text=El saldo ya no coincide', {timeout: 15000});
  assert.equal((await q("SELECT count(*)::int AS n FROM payments WHERE customer_id=$1 AND reference='SPEI-E2E-ADMIN'", [cliente.id]))[0].n, 0, 'el rechazo no escribió');
  await admin.page.getByRole('button', {name: 'Volver a aplicar'}).click();
  await admin.page.getByRole('button', {name: 'Confirmar pago'}).click();
  await admin.page.waitForSelector('[data-testid="fin-pago-exito"]', {timeout: 15000});
  const [p] = await q(`SELECT p.id,p.folio,p.recorded_by,(SELECT count(*)::int FROM payment_applications a WHERE a.payment_id=p.id) AS apps FROM payments p
    WHERE p.customer_id=$1 AND p.reference='SPEI-E2E-ADMIN'`, [cliente.id]);
  assert.deepEqual([p.recorded_by, p.apps], ['a0000000-0000-4000-8000-000000000001', 0]);
  assert.deepEqual(admin.errores, []);
  await admin.context.close();

  const fin = await login('finanzas');
  await irAFinanzas(fin.page);
  await abrirVistaFinanzas(fin.page, 'pagos', 'pagos');
  await fin.page.getByLabel('Buscar pagos').fill(p.folio);
  await fin.page.getByTestId(`fin-pago-${p.folio}`).getByRole('button', {name: 'Aplicar'}).click();
  await fin.page.getByRole('button', {name: /Distribuir automáticamente/}).click();
  assert.equal(await fin.page.getByTestId('fin-aplicado').innerText(), '$300.00');
  await fin.page.getByRole('button', {name: 'Confirmar aplicación'}).click();
  await fin.page.waitForSelector(`text=${p.folio}: aplicado $300.00`, {timeout: 15000});
  const [a] = await q('SELECT count(*)::int AS n,sum(amount)::text AS total FROM payment_applications WHERE payment_id=$1', [p.id]);
  assert.deepEqual(a, {n: 1, total: '300.00'});
  // Nota de crédito desde la pestaña Notas (selección de cliente y cargo) que deja la nota de cargo concurrente en cero.
  await abrirVistaFinanzas(fin.page, 'notas');
  await fin.page.getByRole('button', {name: 'Nueva nota de crédito'}).click();
  await elegir(fin.page, 'Cliente de la nota de crédito', new RegExp(cliente.nombre.slice(0, 26)));
  await elegir(fin.page, 'Cargo de la nota de crédito', new RegExp(`${n.body.folio}.*saldo \\$50\\.00`));
  await fin.page.fill('#nc-importe', '50.00');
  await fin.page.fill('#nc-motivo', 'Cargo duplicado (e2e)');
  await fin.page.getByRole('button', {name: 'Registrar nota de crédito'}).click();
  await fin.page.waitForSelector(`text=registrada sobre ${n.body.folio}`, {timeout: 15000});
  assert.equal((await q(SALDO_SQL, [n.body.charge_id]))[0].saldo, '0.00');
  const [nc] = await q('SELECT folio FROM charge_credits WHERE charge_id=$1', [n.body.charge_id]);
  await fin.page.getByLabel('Buscar notas').fill(n.body.folio);
  assert.match(await fin.page.getByTestId(`fin-nota-${nc.folio}`).innerText(), /Nota de crédito[\s\S]*Cargo duplicado \(e2e\)/);
  assert.deepEqual(fin.errores, []);
  await fin.context.close();
});

test('configuración financiera: guardar una versión con motivo desde la interfaz', async () => {
  const {context, page, errores} = await login('finanzas');
  await irAFinanzas(page);
  await abrirVistaFinanzas(page, 'configuracion');
  const card = page.getByTestId('fin-cfg-finanzas.estimaciones_flujo');
  await card.waitFor();
  const antes = (await q("SELECT revision FROM settings_current WHERE scope='finanzas.estimaciones_flujo'"))[0].revision;
  const [{payload}] = await q("SELECT v.payload FROM settings_current s JOIN settings_versions v USING (laboratory_id,scope,revision) WHERE s.scope='finanzas.estimaciones_flujo'");
  const nuevo = payload.mano_obra_por_minuto === 1.8 ? '1.9' : '1.8';
  await card.getByRole('button', {name: 'Editar'}).click();
  await page.fill('#cfg-mano', nuevo);
  await page.fill('#cfg-motivo-finanzas\\.estimaciones_flujo', 'Ajuste de prueba e2e');
  await card.getByRole('button', {name: 'Guardar versión'}).click();
  await page.waitForSelector('text=/Estimaciones de la economía de flujo: versión \\d+ guardada/', {timeout: 15000});
  const [despues] = await q(`SELECT s.revision,v.payload,v.reason FROM settings_current s JOIN settings_versions v USING (laboratory_id,scope,revision)
    WHERE s.scope='finanzas.estimaciones_flujo'`);
  assert.equal(Number(despues.revision), Number(antes) + 1);
  assert.equal(despues.payload.mano_obra_por_minuto, Number(nuevo));
  assert.equal(despues.reason, 'Ajuste de prueba e2e');
  await page.reload();
  await page.waitForSelector('[data-testid="aviso-entorno"]');
  await irAFinanzas(page);
  await abrirVistaFinanzas(page, 'configuracion');
  await page.getByTestId('fin-cfg-finanzas.estimaciones_flujo').getByText(`Versión ${despues.revision}`).waitFor();
  assert.deepEqual(errores, []);
  await context.close();
});

test('Rentabilidad sin Pagos y costos: las tarjetas de costo dicen qué acceso falta y no muestran cifras', () => conLecturaFinanzas(async () => {
  // Técnico con un rol de solo lectura: sin inventario.costos ni nomina.leer (auditoría de UX, A1).
  const {context, page, errores} = await login('tecnico');
  await irAFinanzas(page);
  await abrirVistaFinanzas(page, 'rentabilidad', 'por-orden');
  for (const id of ['material', 'mano', 'margen', 'cobertura']) {
    const aviso = page.getByTestId(`rent-${id}-sin-acceso`);
    await aviso.waitFor({timeout: 15000});
    assert.match(await aviso.innerText(), /Requiere acceso a Pagos y costos · pídelo a la administración/);
    assert.doesNotMatch(await page.getByTestId(`rent-${id}`).innerText(), /\$\s?\d/, `${id}: sin cifras de costo`);
  }
  assert.equal(await page.getByTestId('rent-material-falta-configurar').count(), 0, 'es falta de acceso, no de método de costeo');
  assert.deepEqual(errores, []);
  await context.close();
}));

test('solo lectura: quien lee Finanzas sin facultades de escritura ve los controles apagados; el servidor responde 403 a sus comandos', () => conLecturaFinanzas(async () => {
  const {context, page, errores} = await login('tecnico');
  await irAFinanzas(page);
  // Resumen (ventana) con datos del servidor; cada cifra abre su vista (navegación rápida).
  // AUD-68: como el servidor (contadores de Finanzas), lo por decidir no cuenta como vencido; se usa la misma definición única
  // (dominio/ingreso-neto.js porDecidir). Otras suites pueden dejar canceladas por decidir en la misma base.
  const vencidas = (await q(`SELECT count(DISTINCT ch.customer_id)::int AS n FROM charges ch WHERE ch.laboratory_id=$1
    AND ch.due_date<(clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date
    AND ch.amount>coalesce((SELECT sum(a.amount) FROM payment_applications a WHERE a.charge_id=ch.id),0)+coalesce((SELECT sum(x.amount) FROM charge_credits x WHERE x.charge_id=ch.id),0)
    AND NOT ${porDecidir('$1', 'ch.order_id', 'ch.id')}`, [LAB]))[0].n;
  await abrirVistaFinanzas(page, 'resumen');
  const tile = page.getByTestId('fin-resumen-vencido');
  await tile.waitFor();
  assert.match(await tile.innerText(), new RegExp(`${vencidas} cuenta\\(s\\)`));
  await tile.click();
  await esperarVistaFinanzas(page, 'aging');
  await abrirVistaFinanzas(page, 'pagos', 'pagos');
  await page.waitForSelector('table');
  assert.equal(await page.getByRole('button', {name: 'Registrar pago'}).isDisabled(), true);
  assert.equal(await page.getByRole('button', {name: 'Aplicar'}).count(), 0);
  assert.equal(await page.getByRole('button', {name: /Reversar/}).count(), 0);
  await abrirVistaFinanzas(page, 'notas');
  assert.equal(await page.getByRole('button', {name: 'Nueva nota de cargo'}).count(), 0);
  await abrirVistaFinanzas(page, 'cobranza');
  await page.waitForSelector('[data-testid^="fin-cobranza-"]');
  assert.equal(await page.getByRole('button', {name: 'Registrar seguimiento'}).count(), 0);
  const ctxFinanzas = (await q("SELECT id FROM order_contexts WHERE kind='lab_admin' AND user_id='a0000000-0000-4000-8000-000000000007'"))[0].id;
  const r = await post(page, '/finanzas/pagos', {context_id: ctxFinanzas, customer_id: cliente.id, amount: '10.00', method: 'efectivo', received_on: '2026-01-01', expected_account_revision: '0'});
  assert.equal(r.status, 403);
  const n = await post(page, '/finanzas/notas-cargo', {customer_id: cliente.id, concept: 'x', amount: '1.00', expected_account_revision: '0'});
  assert.equal(n.status, 403);
  // Fase 2 · Compras y pagos a proveedores en solo consulta: sin captura ni pagos; el servidor rechaza la factura y el pago a proveedor.
  // Las cifras de cuentas por pagar viven ahora en el Resumen (antes, las tarjetas de la vista).
  await abrirVistaFinanzas(page, 'resumen');
  await page.getByTestId('cxp-saldo').waitFor();
  await page.keyboard.press('Escape');
  await abrirVistaFinanzas(page, 'compras');
  // SPEC-FINANZAS RF-23: sin leyenda «Solo consulta»; lo que no se puede hacer no se ofrece.
  assert.equal(await page.getByText('Solo consulta').count(), 0);
  assert.equal(await page.getByRole('button', {name: 'Registrar factura'}).count(), 0);
  assert.equal(await page.getByRole('button', {name: 'Pago a proveedor'}).count(), 0);
  await page.waitForSelector('[data-testid^="cxp-factura-FP-"]');
  assert.equal(await page.getByRole('button', {name: 'Pagar', exact: true}).count(), 0);
  assert.equal(await page.getByRole('button', {name: /Anular/}).count(), 0);
  const [oc] = await q("SELECT id FROM inventory_purchase_orders WHERE status IN ('enviada','parcial','recibida') ORDER BY number LIMIT 1");
  assert.equal((await post(page, '/finanzas/cxp/facturas', {purchase_order_id: oc.id, supplier_folio: 'X', invoice_date: '2026-01-01', amount: '1.00', expected_supplier_revision: '0'})).status, 403);
  const [prv] = await q("SELECT id FROM inventory_suppliers WHERE code='PRV-A'");
  assert.equal((await post(page, '/finanzas/cxp/pagos', {supplier_id: prv.id, amount: '1.00', method: 'efectivo', paid_on: '2026-01-01', expected_supplier_revision: '0'})).status, 403);
  // Activos sí se leen (equipos.leer). DEC-5: sin «Pagos y costos», Dirección no ve la valuación ni la nómina: las pestañas no
  // se ofrecen y el servidor responde 403.
  await abrirVistaFinanzas(page, 'activos');
  await page.getByTestId('activos-tabla').waitFor({timeout: 15000});
  // La valuación ya no es de Finanzas (vive en Inventarios › Valor y reportes): ni la barra ni «Más» la ofrecen; la nómina tampoco.
  await barraFinanzas(page).getByTestId('finanzas-mas').click();
  for (const clave of ['inventario', 'nomina']) assert.equal(await page.getByTestId(`fin-tab-${clave}`).count(), 0, clave);
  assert.equal(await page.getByText('Inventario · valuación').count(), 0);
  await page.keyboard.press('Escape');
  for (const url of ['/api/v1/finanzas/inventario/valuacion', '/api/v1/nomina/periodos']) assert.equal(await page.evaluate(async (u) => (await fetch(u)).status, url), 403, url);
  assert.deepEqual(errores, []);
  await context.close();
}));

test('coordinación: no ve el módulo Finanzas y el servidor responde 403', async () => {
  const {context, page, errores} = await login('coordinador');
  assert.equal(await tieneModulo(page, 'Finanzas'), false);
  const r = await page.evaluate(async () => (await fetch('/api/v1/finanzas/resumen')).status);
  assert.equal(r, 403);
  const c = await post(page, '/finanzas/cobranza/casos', {customer_id: cliente.id, priority: 'alta', responsible_id: 'a0000000-0000-4000-8000-000000000002', expected_revision: '0'});
  assert.equal(c.status, 403);
  for (const url of ['/api/v1/finanzas/cxp/facturas', '/api/v1/finanzas/rentabilidad/ordenes', '/api/v1/finanzas/inventario/valuacion', '/api/v1/finanzas/activos']) {
    assert.equal(await page.evaluate(async (u) => (await fetch(u)).status, url), 403, url);
  }
  assert.deepEqual(errores, []);
  await context.close();
});

// ── Fase 2 ─────────────────────────────────────────────────────────────────────────────────────────────────────────
const fmt = (v) => new Intl.NumberFormat('es-MX', {style: 'currency', currency: 'MXN'}).format(Number(v));
const hoyLab = async () => (await q("SELECT (clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date::text AS d"))[0].d;

test('compras y CxP: factura del proveedor contra la OC, pago con aplicación, reverso con motivo y anulación desde la interfaz', async () => {
  // Compra real por los comandos de Inventarios (administración tiene compras y recepción): proveedor nuevo, OC enviada y recibida.
  const admin = await login('admin-lab');
  const sufijo = randomUUID().slice(0, 6).toUpperCase();
  const prv = await post(admin.page, '/inventario/proveedores', {code: `PRV-E2E-${sufijo}`, name: `Proveedor e2e ${sufijo} · EJEMPLO`});
  assert.equal(prv.status, 201, JSON.stringify(prv.body));
  const [{id: sku}] = await q("SELECT id FROM skus WHERE code='SKU-TORNILLO'");
  const [{id: almacen}] = await q("SELECT id FROM warehouses WHERE code='ALMACEN-PRINCIPAL'");
  let r = await post(admin.page, '/inventario/compras/ordenes', {supplier_id: prv.body.supplier_id, warehouse_id: almacen, lines: [{sku_id: sku, quantity: '10'}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const oc = r.body;
  // AUD-03: el precio lo captura quien tiene el permiso de costos (Finanzas, con «Pagos y costos» en esta suite).
  const fin = await login('finanzas');
  assert.equal((await post(fin.page, `/inventario/compras/ordenes/${oc.purchase_order_id}/precios`, {expected_revision: '1', lines: [{line: 1, unit_cost: '92.5'}]})).status, 200);
  await fin.context.close();
  // Aprobación obligatoria de la OC (043; la semilla no exige aprobador distinto).
  assert.equal((await post(admin.page, `/inventario/compras/ordenes/${oc.purchase_order_id}/aprobacion`, {expected_revision: '2', note: 'Compra conforme (e2e)'})).status, 200);
  assert.equal((await post(admin.page, `/inventario/compras/ordenes/${oc.purchase_order_id}/envio`, {expected_revision: '3'})).status, 200);
  const [{d: caduca}] = await q("SELECT ((clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date+300)::text AS d");
  r = await post(admin.page, `/inventario/compras/ordenes/${oc.purchase_order_id}/recepcion`, {expected_revision: '4', reference: `REM-E2E-${sufijo}`,
    lines: [{line: 1, new_lot: {code: `LT-E2E-${sufijo}`, expires_at: caduca}, quantity: '10'}]});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  await admin.context.close();

  const {context, page, errores} = await login('finanzas');
  await irAFinanzas(page);
  await abrirVistaFinanzas(page, 'compras');
  await page.getByRole('tab', {name: 'Órdenes de compra', exact: true}).waitFor();
  await page.getByRole('button', {name: 'Registrar factura'}).waitFor({timeout: 20000});
  assert.equal(await page.getByRole('button', {name: 'Pago a proveedor'}).count(), 1, 'quien paga proveedores registra facturas y pagos');
  // 1. Factura desde la orden de compra: la recepción se propone, el importe se propone con su valor y se captura el del documento.
  await page.getByRole('tab', {name: 'Órdenes de compra', exact: true}).click();
  await page.getByLabel('Buscar órdenes de compra').fill(`Proveedor e2e ${sufijo}`);
  await page.getByTestId(`cxp-oc-${oc.folio}`).getByRole('button', {name: 'Registrar factura'}).click();
  await page.waitForSelector(`text=REM-E2E-${sufijo}`);
  await page.waitForFunction(() => document.querySelector('#fp-importe')?.value === '925.00', null, {timeout: 10000});
  await page.fill('#fp-folio', `E2E-FAC-${sufijo}`);
  await page.fill('#fp-importe', '1073.00');
  await page.waitForSelector('text=Diferencia contra lo recibido: $148.00');
  const hoy = await hoyLab();
  const [{d: vence}] = await q('SELECT ($1::date+30)::text AS d', [hoy]);
  assert.equal(await page.getByTestId('cxp-vence').innerText(), fecha(vence));
  await page.setInputFiles('input[aria-label="Documento de la factura"]', {name: 'factura-e2e.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n% factura proveedor e2e SINTÉTICA\n')});
  await page.getByRole('button', {name: 'Registrar factura'}).last().click();
  await page.getByTestId('cxp-factura-exito').waitFor({timeout: 15000});
  await page.waitForSelector('text=Documento adjunto a la factura.', {timeout: 15000});
  const [f] = await q(`SELECT i.id,i.folio,i.amount::text,i.credit_days,i.due_date::text,i.invoice_date::text,(SELECT count(*)::int FROM supplier_invoice_receipts s WHERE s.invoice_id=i.id) AS rec,
    (SELECT count(*)::int FROM attachments t WHERE t.entity='factura_proveedor' AND t.entity_id=i.id) AS docs FROM supplier_invoices i WHERE i.purchase_order_id=$1`, [oc.purchase_order_id]);
  assert.deepEqual([f.amount, f.credit_days, f.due_date, f.invoice_date, f.rec, f.docs], ['1073.00', 30, vence, hoy, 1, 1]);
  assert.match(await page.getByTestId('cxp-factura-excedente').innerText(), /\$148\.00/);
  await page.getByRole('button', {name: 'Listo'}).click();

  // AUD-14 (b) (David, 2026-10-06; 074): lo que excede lo recibido ($148.00) no se paga sin la autorización de otra persona. Quien
  // registró la factura no la autoriza (botón deshabilitado); Administración, con cuentas por pagar, la autoriza con motivo.
  await page.getByRole('tab', {name: 'Facturas de proveedor', exact: true}).click();
  await page.getByLabel('Buscar facturas de proveedor').fill(f.folio);
  await page.getByTestId(`cxp-excedente-${f.folio}`).waitFor({timeout: 15000});
  assert.equal(await page.getByTestId(`cxp-autorizar-${f.folio}`).isDisabled(), true);
  const adm = await login('admin-lab');
  const [{revision: revProv}] = await q('SELECT revision::text AS revision FROM supplier_account_state WHERE supplier_id=$1', [prv.body.supplier_id]);
  const aut = await post(adm.page, `/finanzas/cxp/facturas/${f.id}/autorizacion-excedente`, {reason: 'Fletes pactados con el proveedor (e2e)', expected_supplier_revision: revProv});
  assert.equal(aut.status, 200, JSON.stringify(aut.body));
  await adm.context.close();
  await page.reload();
  await page.waitForSelector('[data-testid="aviso-entorno"]');
  await irAFinanzas(page);
  await abrirVistaFinanzas(page, 'compras');

  // 2. Pago desde la factura (transferencia con referencia): monto mayor al saldo → anticipo por la diferencia.
  await page.getByRole('tab', {name: 'Facturas de proveedor', exact: true}).click();
  await page.getByLabel('Buscar facturas de proveedor').fill(f.folio);
  const fila = page.getByTestId(`cxp-factura-${f.folio}`);
  await fila.waitFor({timeout: 15000});
  assert.match(await fila.innerText(), /Difiere de lo recibido[\s\S]*\$148\.00/);
  await fila.getByRole('button', {name: 'Pagar'}).click();
  await page.waitForSelector(`input[aria-label="Aplicar a ${f.folio}"]`);
  assert.equal(await page.inputValue('#pp-monto'), '1073.00');
  await page.waitForFunction((sel) => document.querySelector(sel)?.value === '1073.00', `input[aria-label="Aplicar a ${f.folio}"]`, {timeout: 10000});
  await page.fill('#pp-monto', '1200.00');
  await page.fill('#pp-ref', `SPEI-E2E-${sufijo}`);
  await page.getByRole('button', {name: 'Confirmar pago'}).click();
  await page.waitForSelector('text=/Pago PP-\\d{5} registrado · aplicado \\$1,073\\.00 · anticipo \\$127\\.00/', {timeout: 15000});
  const [p] = await q(`SELECT p.id,p.folio,p.amount::text,p.method,p.reference,(SELECT sum(a.amount)::text FROM supplier_payment_applications a WHERE a.payment_id=p.id) AS aplicado
    FROM supplier_payments p WHERE p.reference=$1`, [`SPEI-E2E-${sufijo}`]);
  assert.deepEqual([p.amount, p.method, p.aplicado], ['1200.00', 'transferencia', '1073.00']);
  const saldo = async () => (await q(`SELECT (i.amount-coalesce((SELECT sum(a.amount) FROM supplier_payment_applications a WHERE a.invoice_id=i.id),0))::text AS s
    FROM supplier_invoices i WHERE i.id=$1`, [f.id]))[0].s;
  assert.equal(await saldo(), '0.00');

  // 3. Persistencia tras recargar: la factura aparece pagada.
  await page.reload();
  await page.waitForSelector('[data-testid="aviso-entorno"]');
  await irAFinanzas(page);
  await abrirVistaFinanzas(page, 'compras');
  await page.getByRole('tab', {name: 'Facturas de proveedor', exact: true}).click();
  await elegir(page, 'Estado de la factura', 'Todas');
  await page.getByLabel('Buscar facturas de proveedor').fill(f.folio);
  await page.getByTestId(`cxp-factura-${f.folio}`).filter({hasText: 'Pagada'}).waitFor({timeout: 15000});

  // 4. Reverso con motivo: restituye el saldo de la factura; el pago no se borra.
  await page.getByRole('tab', {name: 'Pagos a proveedores', exact: true}).click();
  await page.getByLabel('Buscar pagos a proveedores').fill(`SPEI-E2E-${sufijo}`);
  const filaPago = page.getByTestId(`cxp-pago-${p.folio}`);
  await filaPago.waitFor({timeout: 15000});
  assert.match(await filaPago.innerText(), /Aplicación parcial[\s\S]*\$127\.00/);
  await filaPago.getByRole('button', {name: 'Reversar'}).click();
  await page.fill('#cxp-motivo', 'Transferencia devuelta por el banco (e2e)');
  await page.getByRole('button', {name: 'Reversar pago'}).click();
  await page.waitForSelector(`text=${p.folio} reversado · 1 factura(s) restituida(s)`, {timeout: 15000});
  const [rev] = await q('SELECT reversed_at IS NOT NULL AS reversado,reversal_reason FROM supplier_payments WHERE id=$1', [p.id]);
  assert.deepEqual(rev, {reversado: true, reversal_reason: 'Transferencia devuelta por el banco (e2e)'});
  assert.equal(await saldo(), '1073.00');

  // 5. Anulación de la factura (ya sin pagos aplicados): queda anulada con motivo y la recepción vuelve a estar sin factura.
  await page.getByRole('tab', {name: 'Facturas de proveedor', exact: true}).click();
  await page.getByLabel('Buscar facturas de proveedor').fill(f.folio);
  await page.getByTestId(`cxp-factura-${f.folio}`).getByRole('button', {name: /Anular/}).click();
  await page.fill('#cxp-motivo', 'Importe capturado con fletes por error (e2e)');
  await page.getByRole('button', {name: 'Anular factura'}).click();
  await page.waitForSelector(`text=Factura ${f.folio} anulada`, {timeout: 15000});
  const [an] = await q('SELECT cancelled_at IS NOT NULL AS anulada,cancel_reason FROM supplier_invoices WHERE id=$1', [f.id]);
  assert.deepEqual(an, {anulada: true, cancel_reason: 'Importe capturado con fletes por error (e2e)'});
  await page.getByRole('tab', {name: 'Órdenes de compra', exact: true}).click();
  await page.getByLabel('Buscar órdenes de compra').fill(`Proveedor e2e ${sufijo}`);
  assert.match(await page.getByTestId(`cxp-oc-${oc.folio}`).innerText(), /1 sin factura/);

  // 6. Antigüedad de cuentas por pagar (tramos de finanzas.aging).
  await page.getByRole('tab', {name: 'Antigüedad', exact: true}).click();
  await page.getByTestId('cxp-aging-proveedores').waitFor({timeout: 15000});
  assert.match(await page.getByTestId('cxp-aging-proveedores').innerText(), /Zirconia Andina/);
  assert.deepEqual(errores, []);
  await context.close();
});

test('rentabilidad por orden, valuación (ahora en Inventarios), activos, economía del flujo y caja de Logística con cifras del servidor', async () => {
  const {context, page, errores} = await login('finanzas');
  await irAFinanzas(page);
  const api = (url) => page.evaluate(async (u) => (await fetch(`/api/v1${u}`)).json(), url);
  // Aviso de efectivo de Logística por recibir (franja de la vista) y navegación a la Caja de Logística.
  const [{monto}] = await q("SELECT coalesce(sum(amount),0)::text AS monto FROM logistics_cash_custody WHERE status='entregado'");
  if (Number(monto) > 0) {
    await page.getByTestId('fin-aviso-caja').waitFor({timeout: 15000});
    assert.match(await page.getByTestId('fin-aviso-caja').innerText(), new RegExp(fmt(monto).replace(/[$.]/g, (x) => `\\${x}`)));
  }

  // Rentabilidad por orden (últimos 90 días): la fila y los totales son los del servidor.
  await abrirVistaFinanzas(page, 'rentabilidad', 'por-orden');
  await elegir(page, 'Periodo de rentabilidad', 'Últimos 90 días');
  const hoy = await hoyLab();
  const [{d: desde}] = await q('SELECT ($1::date-89)::text AS d', [hoy]);
  const datos = await api(`/finanzas/rentabilidad/ordenes?desde=${desde}&hasta=${hoy}`);
  const completa = datos.items.find((i) => i.margen !== null && i.movimientos > 0);
  assert.ok(completa, 'hay una orden con material y mano de obra completos');
  const fila = page.getByTestId(`rent-orden-${completa.folio}`);
  await fila.waitFor({timeout: 15000});
  const texto = await fila.innerText();
  for (const v of [completa.ingreso, completa.material, completa.mano_obra, completa.margen]) assert.ok(texto.includes(fmt(v)), `${completa.folio} ${v}`);
  assert.match(await page.getByTestId('rent-margen').innerText(), new RegExp(fmt(datos.totales.margen).replace(/[$.]/g, (x) => `\\${x}`)));
  // El material coincide con la base: Σ −cantidad × costo de la función de costeo de Inventarios.
  // Material = cargos de material de la orden (042: consumos directos y desde custodia, pérdidas y bajas de lo entregado),
  // con el mismo método que Inventarios.
  const [{v: material}] = await q(`SELECT round(sum(quantity*unit_cost),2)::text AS v FROM inventory_material_charges($1,'promedio_ponderado',NULL) WHERE order_id=$2`,
    [LAB, completa.order_id]);
  assert.equal(completa.material, material);
  await fila.click();
  await page.waitForSelector('text=Material cargado a la orden (Inventarios, valorado con');
  await page.waitForSelector('text=Mano de obra (participaciones de destajo)');
  await page.keyboard.press('Escape');

  // Valuación (D-F5: ya no es de Finanzas): el total es el de Inventarios › Valor y reportes; luego se regresa a Finanzas.
  const valor = await api('/inventario/valor');
  await abrirModulo(page, 'Inventarios');
  await abrirVistaInventarios(page, 'valor');
  await page.getByTestId('inv-valor-total').waitFor({timeout: 15000});
  assert.ok((await page.getByTestId('inv-valor-total').innerText()).includes(fmt(valor.totals.total)));
  // Por categoría y almacén (pasó de Finanzas a Inventarios › Valor del inventario, D-F5).
  await page.getByTestId('val-categorias').waitFor({timeout: 15000});
  assert.match(await page.getByTestId('val-categorias').innerText(), /Cerámica y zirconia/);
  await irAFinanzas(page);

  // Activos: depreciación del servidor y recomendación de reposición de Equipos.
  await abrirVistaFinanzas(page, 'activos');
  const activos = await api('/finanzas/activos');
  const fres = activos.items.find((i) => i.code === 'FRES-N-01');
  await page.getByTestId('activo-FRES-N-01').waitFor({timeout: 15000});
  assert.ok((await page.getByTestId('activo-FRES-N-01').innerText()).includes(fmt(fres.valor_libros)));
  const vida = await api('/equipos/vida-util');
  const evaluar = vida.items.find((i) => !i.retired && ['evaluar', 'reponer'].includes(i.recommendation));
  if (evaluar) await page.getByTestId(`activos-plan-${evaluar.code}`).waitFor({timeout: 15000});

  // Economía del flujo: costos reales donde existen, rotulados.
  await abrirVistaFinanzas(page, 'flow-economics');
  await page.getByTestId('fin-flujo-tabla').waitFor({timeout: 15000});
  const reales = await api('/finanzas/rentabilidad/unidades');
  if (reales.items.some((u) => u.mano_obra_completa || u.material_completo)) await page.getByTestId('fin-flujo-tabla').getByText('real', {exact: true}).first().waitFor();

  // Resumen (ventana): la cifra de saldo por pagar abre Compras y pagos a proveedores.
  await abrirVistaFinanzas(page, 'resumen');
  await page.getByTestId('cxp-saldo').click();
  await esperarVistaFinanzas(page, 'compras');

  // Caja de Logística desde el aviso de Finanzas.
  if (Number(monto) > 0) {
    await abrirVistaFinanzas(page, 'pagos');
    await page.getByTestId('fin-aviso-caja').getByRole('button', {name: /Ir a Caja de Logística/}).click();
    await barraLogistica(page).locator('[aria-current="page"]').filter({hasText: 'Caja'}).waitFor({timeout: 15000});
    await page.getByTestId('caja-en-custodia').waitFor({timeout: 15000});
  }
  assert.deepEqual(errores, []);
  await context.close();
});

test('dentistas → finanzas: «Ver estado de cuenta en Finanzas» abre el estado de cuenta del cliente elegido', async () => {
  const {context, page, errores} = await login('finanzas');
  const cuentas = await page.evaluate(async () => (await (await fetch('/api/v1/finanzas/cuentas')).json()).items.map(c => ({id: c.customer_id, nombre: c.name})));
  await abrirModulo(page, 'Dentistas');
  // SPEC-DENTISTAS: Dentistas ya no tiene «Estado de cuenta»; el acceso «Ver estado de cuenta en Finanzas» vive en la ficha de la clínica.
  assert.equal(await page.getByTestId('dent-tab-estado-cuenta').count(), 0, 'Dentistas ya no tiene pestaña «Estado de cuenta»');
  await page.getByTestId('dent-tab-clinicas').click();
  // Distinto del primero de Finanzas: sin el contexto, Finanzas abriría ese por omisión.
  let objetivo = null;
  for (const c of cuentas.slice(1)) {
    await page.getByLabel('Buscar clínica').fill(c.nombre);
    await page.waitForTimeout(600);
    const tarjeta = page.getByRole('button', {name: `Abrir ficha de ${c.nombre}`});
    if (await tarjeta.count()) {objetivo = c; await tarjeta.first().click(); break;}
  }
  assert.ok(objetivo, 'un cliente con estado de cuenta en ambos módulos');
  await page.getByRole('dialog', {name: 'Ficha de clínica'}).getByTestId('ficha-ver-estado-cuenta').click();
  await barraFinanzas(page).waitFor({timeout: 15000});
  const selector = page.getByRole('combobox', {name: 'Cliente del estado de cuenta'});
  let valor = '';
  for (let i = 0; i < 40 && !valor.includes(objetivo.nombre); i++) {valor = await selector.innerText(); if (!valor.includes(objetivo.nombre)) await page.waitForTimeout(250);}
  assert.ok(valor.includes(objetivo.nombre), `estado de cuenta abierto para «${valor}»`);
  assert.deepEqual(errores, []);
  await context.close();
});

test('inteligencia: el margen sale con las cifras de Finanzas, Ventas ya no repite la tabla de margen, y Áreas lleva a Finanzas', async () => {
  const {context, page, errores} = await login('finanzas');
  await abrirModulo(page, 'Inteligencia de Negocios');
  await abrirVistaInteligencia(page, 'ventas', 'rentabilidad');
  await esperarVistaInteligencia(page, 'ventas', 'rentabilidad');
  // SPEC-INTELIGENCIA: costo directo, margen por orden y cuentas por pagar viven en Finanzas › Rentabilidad y Compras y CxP; Ventas ya no los repite.
  await page.locator('[data-seccion="canceladas"], [data-kpi]').first().waitFor({timeout: 20000});
  assert.equal(await page.locator('[data-seccion="costos-margen"]').count(), 0);
  assert.equal(await page.locator('table[data-tabla="menor-margen"]').count(), 0);
  const datos = await page.evaluate(async () => {
    // El periodo que muestra la interfaz: el configurado por defecto en Inteligencia.
    const def = (await (await fetch('/api/v1/inteligencia/resumen')).json()).periodo_default;
    const bi = await (await fetch(`/api/v1/inteligencia/rentabilidad?periodo=${def}`)).json();
    const {desde, hasta} = bi.periodo;
    const fin = await (await fetch(`/api/v1/finanzas/rentabilidad/ordenes?desde=${desde}&hasta=${hasta}`)).json();
    return {bi: bi.costos.totales, fin: fin.totales};
  });
  assert.deepEqual(datos.bi, datos.fin, 'Inteligencia usa el mismo cálculo que Finanzas');
  await abrirVistaInteligencia(page, 'areas');
  await esperarVistaInteligencia(page, 'areas');
  await page.locator('[data-area="finanzas"]').getByRole('button', {name: /Ir a Finanzas/}).click();
  await barraFinanzas(page).waitFor({timeout: 15000});
  assert.deepEqual(errores, []);
  await context.close();
});
