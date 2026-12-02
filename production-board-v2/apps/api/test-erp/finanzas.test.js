import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, capturarOrden, config, USERS, pagosYCostos} from './helpers.js';

// Finanzas (fase 1) sobre PostgreSQL real: lecturas por permiso, pagos manuales con contexto autorizado (registrar,
// aplicar, reversar), notas de crédito y de cargo, cobranza (casos y gestiones), antigüedad de saldos, estado de
// cuenta y comprobantes. Cada prueba crea sus propios datos (un cliente SINTÉTICO nuevo por prueba cuando conviene),
// así se puede repetir sobre la misma base de prueba.
let app, http;
const S = {};
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'coordinador', 'tecnico', 'finanzas', 'lectura', 'recepcion']) S[u] = await sesion(u);
  // DEC-5: en la semilla de desarrollo solo el usuario recepcion tiene el rol «Pagos y costos»; estas pruebas usan los perfiles a los que el administrador del laboratorio
  // se lo daría (comando real). Los valores de fábrica se prueban en pagos-costos.test.js.
  await pagosYCostos(http, S.admin, CON_PAGOS);
});
after(async () => {await pagosYCostos(http, S.admin, CON_PAGOS, false); await app.close(); await owner.end();});
const CON_PAGOS = ['finanzas', 'lectura', 'admin'];

const num = v => Number(v);
const hoy = async () => (await owner.query('SELECT (clock_timestamp() AT TIME ZONE $1)::date::text AS d', [config.laboratoryTimezone])).rows[0].d;
const masDias = async (d, n) => (await owner.query('SELECT ($1::date+$2::int)::text AS d', [d, n])).rows[0].d;

// Cliente SINTÉTICO nuevo (fixture de prueba con el rol propietario; el runtime no escribe clientes directamente).
async function clienteNuevo({creditDays = 30} = {}) {
  const id = randomUUID();
  await owner.query("INSERT INTO customers(laboratory_id,id,kind,display_name) VALUES($1,$2,'clinic',$3)", [config.labId, id, `Clínica de prueba finanzas ${id.slice(0, 8)} · SINTÉTICA`]);
  await owner.query("INSERT INTO customer_profiles(laboratory_id,customer_id,status,credit_days) VALUES($1,$2,'activo',$3)", [config.labId, id, creditDays]);
  return id;
}
async function cuenta(customerId, who = S.finanzas) {
  const r = await http.get(who, `/api/v1/finanzas/cuentas/${customerId}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
}
async function contextoPago(who = S.finanzas) {
  const r = await http.get(who, '/api/v1/finanzas/contadores');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.contextos_pago[0]?.context_id;
}
async function notaCargo(customerId, amount, concept = 'Cargo de prueba · SINTÉTICO') {
  const c = await cuenta(customerId);
  const r = await http.post(S.finanzas, '/api/v1/finanzas/notas-cargo', {customer_id: customerId, concept, amount, expected_account_revision: c.revision});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body;
}
async function saldoCargo(chargeId) {
  return (await owner.query(`SELECT (ch.amount-coalesce((SELECT sum(a.amount) FROM payment_applications a WHERE a.laboratory_id=ch.laboratory_id AND a.charge_id=ch.id),0)
    -coalesce((SELECT sum(x.amount) FROM charge_credits x WHERE x.laboratory_id=ch.laboratory_id AND x.charge_id=ch.id),0))::text AS s FROM charges ch WHERE ch.id=$1`, [chargeId])).rows[0].s;
}

test('lecturas: finanzas y dirección leen; coordinación y técnico reciben 403 en todas', async () => {
  const urls = ['/api/v1/finanzas/contadores', '/api/v1/finanzas/resumen', '/api/v1/finanzas/cuentas', '/api/v1/finanzas/cargos', '/api/v1/finanzas/aging',
    '/api/v1/finanzas/pagos', '/api/v1/finanzas/notas', '/api/v1/finanzas/cobranza', '/api/v1/finanzas/cobranza/responsables'];
  for (const url of urls) {
    for (const who of ['finanzas', 'lectura', 'admin']) assert.equal((await http.get(S[who], url)).status, 200, `${who} ${url}`);
    for (const who of ['coordinador', 'tecnico']) assert.equal((await http.get(S[who], url)).status, 403, `${who} ${url}`);
  }
  const sinSesion = await app.inject({url: '/api/v1/finanzas/resumen'});
  assert.equal(sinSesion.statusCode, 401);
  const fin = (await http.get(S.finanzas, '/api/v1/finanzas/contadores')).body;
  // AUD-74: `acreditar` («se acredita» de la decisión de cobranza) pide cobranza y facturar.
  assert.deepEqual(fin.puede, {aplicar: true, reversar: true, notas: true, cobranza: true, acreditar: true, configurar: true, comprobantes: true,
    cxp: true, reversar_cxp: true, activos: true, costos_inventario: true, nomina: true, equipos: true});
  assert.ok(fin.contextos_pago.length >= 1 && fin.contextos_pago.every(x => ['lab_admin', 'lab_staff', 'technician'].includes(x.kind)));
  const dir = (await http.get(S.lectura, '/api/v1/finanzas/contadores')).body;
  // Dirección: lee costos de inventario, nómina y equipos.
  assert.deepEqual(dir.puede, {aplicar: false, reversar: false, notas: false, cobranza: false, acreditar: false, configurar: false, comprobantes: false,
    cxp: false, reversar_cxp: false, activos: false, costos_inventario: true, nomina: true, equipos: true});
  assert.equal(dir.contextos_pago.length, 0, 'dirección no tiene la concesión de pago manual');
  // Parámetros inválidos: 400; recurso inexistente: 404.
  assert.equal((await http.get(S.finanzas, '/api/v1/finanzas/cargos?estado=raro')).status, 400);
  assert.equal((await http.get(S.finanzas, `/api/v1/finanzas/cuentas/${randomUUID()}`)).status, 404);
  assert.equal((await http.get(S.finanzas, `/api/v1/finanzas/pagos/${randomUUID()}`)).status, 404);
  assert.equal((await http.get(S.coordinador, `/api/v1/finanzas/cuentas/${randomUUID()}`)).status, 403, '403 antes que 404 (no revela existencia)');
});

test('pagos: registrar con aplicación, idempotencia, conflictos y validaciones del servidor', async () => {
  const customerId = await clienteNuevo();
  const otro = await clienteNuevo();
  const cargo = await notaCargo(customerId, '1000.30');
  const ajeno = await notaCargo(otro, '50.00');
  const ctx = await contextoPago();
  let c = await cuenta(customerId);
  assert.equal(c.saldo, '1000.30');
  const base = {context_id: ctx, customer_id: customerId, method: 'efectivo', received_on: await hoy(), expected_account_revision: c.revision};

  // Validaciones de contrato (400) y de negocio (422).
  assert.equal((await http.post(S.finanzas, '/api/v1/finanzas/pagos', {...base, amount: '10.555'})).status, 400, 'más de 2 decimales');
  assert.equal((await http.post(S.finanzas, '/api/v1/finanzas/pagos', {...base, amount: '0'})).status, 400, 'importe no positivo');
  assert.equal((await http.post(S.finanzas, '/api/v1/finanzas/pagos', {...base, amount: '10.00', method: 'tarjeta'})).status, 400, 'solo efectivo o transferencia');
  assert.equal((await http.post(S.finanzas, '/api/v1/finanzas/pagos', {...base, amount: '10.00', method: 'transferencia'})).status, 400, 'transferencia sin referencia');
  let r = await http.post(S.finanzas, '/api/v1/finanzas/pagos', {...base, amount: '10.00', received_on: await masDias(await hoy(), 1)});
  assert.equal(r.status, 422); assert.equal(r.body.code, 'FECHA_FUTURA');
  r = await http.post(S.finanzas, '/api/v1/finanzas/pagos', {...base, amount: '2000.00', applications: [{charge_id: cargo.charge_id, amount: '1000.31'}]});
  assert.equal(r.status, 422); assert.equal(r.body.code, 'APLICACION_EXCEDE_SALDO');
  r = await http.post(S.finanzas, '/api/v1/finanzas/pagos', {...base, amount: '100.00', applications: [{charge_id: cargo.charge_id, amount: '100.01'}]});
  assert.equal(r.status, 422); assert.equal(r.body.code, 'APLICACION_EXCEDE_PAGO');
  r = await http.post(S.finanzas, '/api/v1/finanzas/pagos', {...base, amount: '100.00', applications: [{charge_id: ajeno.charge_id, amount: '10.00'}]});
  assert.equal(r.status, 422); assert.equal(r.body.code, 'CARGO_AJENO');
  r = await http.post(S.finanzas, '/api/v1/finanzas/pagos', {...base, amount: '100.00', expected_account_revision: '999'});
  assert.equal(r.status, 409); assert.equal(r.body.code, 'SALDO_CAMBIO');

  // Autorización: sin finanzas (403); con finanzas pero sin la concesión de pago manual (dirección, 403); el contexto
  // ajeno no se puede usar; recepción tiene contextos internos pero no la concesión ni finanzas.leer.
  assert.equal((await http.post(S.coordinador, '/api/v1/finanzas/pagos', {...base, amount: '10.00'})).status, 403);
  assert.equal((await http.post(S.lectura, '/api/v1/finanzas/pagos', {...base, amount: '10.00'})).status, 403);
  const ctxRecepcion = (await owner.query("SELECT id FROM order_contexts WHERE laboratory_id=$1 AND user_id=$2 AND kind='lab_staff' LIMIT 1", [config.labId, USERS.recepcion])).rows[0].id;
  assert.equal((await http.post(S.recepcion, '/api/v1/finanzas/pagos', {...base, context_id: ctxRecepcion, amount: '10.00'})).status, 403);
  // Ningún rechazo escribió un pago.
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM payments WHERE customer_id=$1', [customerId])).rows[0].n, 0);

  // 1000.10 + 0.20 = 1000.30 exacto (el prototipo fallaba con flotantes).
  const body = {...base, amount: '1000.30', method: 'transferencia', reference: 'SPEI-PRUEBA-0001',
    applications: [{charge_id: cargo.charge_id, amount: '1000.10'}]};
  r = await http.post(S.finanzas, '/api/v1/finanzas/pagos', body);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.match(r.body.folio, /^PAG-\d{5}$/);
  assert.deepEqual([r.body.amount, r.body.applied, r.body.unapplied, r.body.status], ['1000.30', '1000.10', '0.20', 'parcial']);
  const pagoId = r.body.payment_id;
  const replay = await http.post(S.finanzas, '/api/v1/finanzas/pagos', body, {key: r.key});
  assert.deepEqual(replay.body, r.body, 'el reintento con la misma clave reproduce el acuse');
  const otra = await http.post(S.finanzas, '/api/v1/finanzas/pagos', {...body, amount: '1000.40'}, {key: r.key});
  assert.equal(otra.status, 409); assert.equal(otra.body.code, 'OPERACION_REUTILIZADA');
  const fila = (await owner.query('SELECT amount::text,method,reference,context_id,recorded_by FROM payments WHERE id=$1', [pagoId])).rows[0];
  assert.deepEqual(fila, {amount: '1000.30', method: 'transferencia', reference: 'SPEI-PRUEBA-0001', context_id: ctx, recorded_by: USERS.finanzas});
  assert.equal(await saldoCargo(cargo.charge_id), '0.20');
  // La revisión de la cuenta avanzó: la revisión leída antes ya no sirve.
  r = await http.post(S.finanzas, '/api/v1/finanzas/pagos', {...base, amount: '5.00'});
  assert.equal(r.status, 409); assert.equal(r.body.code, 'SALDO_CAMBIO');

  // Aplicar el remanente (finanzas.cobranza): dirección 403; excedente 422; correcto 200 → aplicado.
  c = await cuenta(customerId);
  assert.equal(c.anticipos, '0.20');
  assert.equal((await http.post(S.lectura, `/api/v1/finanzas/pagos/${pagoId}/aplicacion`, {expected_account_revision: c.revision,
    applications: [{charge_id: cargo.charge_id, amount: '0.20'}]})).status, 403);
  r = await http.post(S.finanzas, `/api/v1/finanzas/pagos/${pagoId}/aplicacion`, {expected_account_revision: c.revision, applications: [{charge_id: cargo.charge_id, amount: '0.21'}]});
  assert.equal(r.status, 422);
  r = await http.post(S.finanzas, `/api/v1/finanzas/pagos/${pagoId}/aplicacion`, {expected_account_revision: c.revision, applications: [{charge_id: cargo.charge_id, amount: '0.20'}]});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.applied, r.body.unapplied, r.body.status], ['1000.30', '0.00', 'aplicado']);
  assert.equal(await saldoCargo(cargo.charge_id), '0.00');
  const estado = (await http.get(S.finanzas, `/api/v1/finanzas/cargos?estado=pagados&customer_id=${customerId}`)).body.items;
  assert.equal(estado.length, 1); assert.equal(estado[0].estado, 'pagado');

  // Reversar (finanzas.reversar, motivo obligatorio): contramovimiento que restituye el saldo; nunca borra.
  c = await cuenta(customerId);
  assert.equal((await http.post(S.lectura, `/api/v1/finanzas/pagos/${pagoId}/reverso`, {expected_account_revision: c.revision, reason: 'Prueba'})).status, 403);
  assert.equal((await http.post(S.finanzas, `/api/v1/finanzas/pagos/${pagoId}/reverso`, {expected_account_revision: c.revision, reason: '  '})).status, 400);
  r = await http.post(S.finanzas, `/api/v1/finanzas/pagos/${pagoId}/reverso`, {expected_account_revision: c.revision, reason: 'Transferencia devuelta por el banco (prueba)'});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.reversed, true); assert.equal(r.body.cargos_restituidos, '1');
  assert.equal(await saldoCargo(cargo.charge_id), '1000.30');
  const pago = (await http.get(S.finanzas, `/api/v1/finanzas/pagos/${pagoId}`)).body;
  assert.equal(pago.status, 'reversado'); assert.equal(pago.unapplied, '0');
  assert.deepEqual(pago.aplicaciones.map(a => a.amount).sort(), ['-1000.30', '0.20', '1000.10'].sort());
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM payment_applications WHERE payment_id=$1', [pagoId])).rows[0].n, 3, 'el reverso agrega, no borra');
  c = await cuenta(customerId);
  r = await http.post(S.finanzas, `/api/v1/finanzas/pagos/${pagoId}/reverso`, {expected_account_revision: c.revision, reason: 'Otra vez'});
  assert.equal(r.status, 409); assert.equal(r.body.code, 'YA_REVERSADO');
  r = await http.post(S.finanzas, `/api/v1/finanzas/pagos/${pagoId}/aplicacion`, {expected_account_revision: c.revision, applications: [{charge_id: cargo.charge_id, amount: '1.00'}]});
  assert.equal(r.status, 409); assert.equal(r.body.code, 'PAGO_REVERSADO');
  const audit = (await owner.query("SELECT action FROM audit_entries WHERE entity='pago' AND entity_id=$1 ORDER BY occurred_at", [pagoId])).rows.map(x => x.action);
  assert.deepEqual(audit, ['pago_registrado', 'pago_aplicado', 'pago_reversado']);
  assert.equal((await owner.query("SELECT count(*)::int AS n FROM notifications WHERE kind='finanzas.pago_reversado' AND entity_id=$1", [pagoId])).rows[0].n, 1);
  // Lista de pagos filtrada por estado y cliente.
  const lista = (await http.get(S.lectura, `/api/v1/finanzas/pagos?estado=reversado&customer_id=${customerId}`)).body;
  assert.deepEqual(lista.items.map(p => p.id), [pagoId]);
});

test('anticipo: un pago sin aplicar se aplica (FIFO) al aprobar la siguiente orden del cliente', async () => {
  const ctx = await contextoPago();
  const customerId = (await owner.query("SELECT customer_id FROM customer_profiles WHERE laboratory_id=$1 AND code='CLN-003'", [config.labId])).rows[0].customer_id;
  let c = await cuenta(customerId);
  const r = await http.post(S.finanzas, '/api/v1/finanzas/pagos', {context_id: ctx, customer_id: customerId, amount: '700.00', method: 'efectivo',
    received_on: await hoy(), expected_account_revision: c.revision});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.status, 'sin_aplicar');
  c = await cuenta(customerId);
  const anticiposAntes = c.anticipos;
  const {orderId} = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-003', variant: 'Corona metal-cerámica · EJEMPLO'});
  const d = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}`)).body;
  const q = (await http.get(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/cotizacion`)).body;
  const ap = await http.post(S.coordinador, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: d.revision, priority: 'normal',
    committed_due_date: q.suggested_committed_due_date});
  assert.equal(ap.status, 200, JSON.stringify(ap.body));
  const cargo = (await owner.query('SELECT id,amount::text FROM charges WHERE order_id=$1', [orderId])).rows[0];
  const esperado = (await owner.query('SELECT least($1::numeric,$2::numeric)::text AS e', [cargo.amount, anticiposAntes])).rows[0].e;
  const aplicado = (await owner.query('SELECT coalesce(sum(amount),0)::text AS a FROM payment_applications WHERE charge_id=$1', [cargo.id])).rows[0].a;
  assert.equal(num(aplicado), num(esperado), 'el cargo nace con los anticipos aplicados');
  const despues = await cuenta(customerId);
  assert.equal(num(despues.anticipos), num((await owner.query('SELECT ($1::numeric-$2::numeric)::text AS x', [anticiposAntes, esperado])).rows[0].x));
});

test('notas de crédito y de cargo: permiso, límites y efecto en el saldo', async () => {
  const customerId = await clienteNuevo({creditDays: 15});
  let c = await cuenta(customerId);
  // Nota de cargo: coordinación y dirección 403; concepto obligatorio; vence hoy + días de crédito del cliente.
  const body = {customer_id: customerId, concept: 'Reposición de modelo de trabajo (prueba)', amount: '480.00', expected_account_revision: c.revision};
  assert.equal((await http.post(S.coordinador, '/api/v1/finanzas/notas-cargo', body)).status, 403);
  assert.equal((await http.post(S.lectura, '/api/v1/finanzas/notas-cargo', body)).status, 403);
  assert.equal((await http.post(S.finanzas, '/api/v1/finanzas/notas-cargo', {...body, concept: ''})).status, 400);
  let r = await http.post(S.finanzas, '/api/v1/finanzas/notas-cargo', body);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.match(r.body.folio, /^NCA-\d{5}$/);
  assert.equal(r.body.issued_on, await hoy());
  assert.equal(r.body.due_date, await masDias(await hoy(), 15));
  const cargoId = r.body.charge_id;
  const fila = (await owner.query('SELECT kind,order_id,amount::text,created_by FROM charges WHERE id=$1', [cargoId])).rows[0];
  assert.deepEqual(fila, {kind: 'nota_cargo', order_id: null, amount: '480.00', created_by: USERS.finanzas});
  // Nota de crédito: no excede el saldo; motivo obligatorio; reduce el saldo.
  c = await cuenta(customerId);
  const nc = {charge_id: cargoId, amount: '480.01', reason: 'Descuento por retraso (prueba)', expected_account_revision: c.revision};
  assert.equal((await http.post(S.lectura, '/api/v1/finanzas/notas-credito', nc)).status, 403);
  assert.equal((await http.post(S.finanzas, '/api/v1/finanzas/notas-credito', {...nc, reason: ''})).status, 400);
  r = await http.post(S.finanzas, '/api/v1/finanzas/notas-credito', nc);
  assert.equal(r.status, 422); assert.equal(r.body.code, 'NOTA_EXCEDE_SALDO');
  r = await http.post(S.finanzas, '/api/v1/finanzas/notas-credito', {...nc, amount: '80.00'});
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.match(r.body.folio, /^NCR-\d{5}$/); // AUD-15: prefijo propio (073)
  assert.equal(r.body.charge_balance, '400.00');
  assert.equal(await saldoCargo(cargoId), '400.00');
  r = await http.post(S.finanzas, '/api/v1/finanzas/notas-credito', {...nc, amount: '1.00'});
  assert.equal(r.status, 409, 'revisión vieja'); assert.equal(r.body.code, 'SALDO_CAMBIO');
  const notas = (await http.get(S.lectura, `/api/v1/finanzas/notas?customer_id=${customerId}`)).body.items;
  assert.deepEqual(notas.map(n => n.tipo).sort(), ['cargo', 'credito']);
  assert.equal(notas.find(n => n.tipo === 'cargo').balance, '400.00');
});

test('estado de cuenta: movimientos con signo, saldo corrido e invariante; antigüedad de saldos del cliente', async () => {
  const customerId = await clienteNuevo();
  const cargo = await notaCargo(customerId, '900.00');
  const ctx = await contextoPago();
  let c = await cuenta(customerId);
  let r = await http.post(S.finanzas, '/api/v1/finanzas/pagos', {context_id: ctx, customer_id: customerId, amount: '1000.00', method: 'efectivo',
    received_on: await hoy(), expected_account_revision: c.revision, applications: [{charge_id: cargo.charge_id, amount: '600.00'}]});
  assert.equal(r.status, 201);
  c = await cuenta(customerId);
  r = await http.post(S.finanzas, '/api/v1/finanzas/notas-credito', {charge_id: cargo.charge_id, amount: '50.00', reason: 'Ajuste (prueba)', expected_account_revision: c.revision});
  assert.equal(r.status, 201);
  const e = (await http.get(S.lectura, `/api/v1/finanzas/estados-cuenta/${customerId}`)).body;
  assert.equal(e.cuadra, true);
  assert.deepEqual(e.movimientos.map(m => [m.tipo, m.importe]), [['nota_cargo', '900.00'], ['pago', '-1000.00'], ['nota_credito', '-50.00']]);
  assert.equal(e.saldo_inicial, '0');
  assert.equal(e.saldo_final, '-150.00', 'saldo neto: 900 − 1000 − 50');
  assert.equal(e.movimientos.at(-1).saldo, e.saldo_final);
  // Conciliación con CxC: saldo neto = saldo por cobrar − anticipos (250 − 400).
  assert.deepEqual([e.a_hoy.saldo_por_cobrar, e.a_hoy.anticipos], ['250.00', '400.00']);
  assert.deepEqual(e.aplicaciones.map(a => [a.cargo_folio, a.importe]), [[cargo.folio, '600.00']]);
  const manana = await masDias(await hoy(), 1);
  const vacio = (await http.get(S.finanzas, `/api/v1/finanzas/estados-cuenta/${customerId}?desde=${manana}&hasta=${manana}`)).body;
  assert.deepEqual([vacio.saldo_inicial, vacio.movimientos.length, vacio.saldo_final, vacio.cuadra], ['-150.00', 0, '-150.00', true]);
  assert.equal((await http.get(S.finanzas, `/api/v1/finanzas/estados-cuenta/${customerId}?desde=${manana}&hasta=${await hoy()}`)).status, 400);
  assert.equal((await http.get(S.coordinador, `/api/v1/finanzas/estados-cuenta/${customerId}`)).status, 403);
  // Antigüedad: el saldo del cargo (vence en 30 días) está en «Corriente» para este cliente.
  const aging = (await http.get(S.finanzas, '/api/v1/finanzas/aging')).body;
  assert.deepEqual(aging.limites_dias, [30, 60, 90]);
  assert.deepEqual(aging.tramos.map(t => t.etiqueta), ['Corriente', '1–30', '31–60', '61–90', 'Más de 90']);
  const fila = aging.clientes.find(x => x.customer_id === customerId);
  assert.equal(fila.por_tramo[0], '250.00');
  assert.equal(fila.vencido, '0');
  const suma = (await owner.query('SELECT sum(x::numeric)::text AS s FROM unnest($1::text[]) x', [[...aging.tramos.map(t => t.monto), aging.por_decidir.monto]])).rows[0].s;
  assert.equal(suma, aging.total, 'los tramos y lo «por decidir» (AUD-59) cuadran con el saldo total por cobrar');
});

test('cobranza: caso por cliente, gestiones con catálogo, compromiso derivado de los pagos', async () => {
  const customerId = await clienteNuevo();
  const cargo = await notaCargo(customerId, '1500.00');
  const caso = {customer_id: customerId, priority: 'alta', responsible_id: USERS.finanzas, expected_revision: '0'};
  assert.equal((await http.post(S.lectura, '/api/v1/finanzas/cobranza/casos', caso)).status, 403);
  let r = await http.post(S.finanzas, '/api/v1/finanzas/cobranza/casos', {...caso, responsible_id: USERS.tecnico});
  assert.equal(r.status, 422); assert.equal(r.body.code, 'RESPONSABLE_INVALIDO');
  r = await http.post(S.finanzas, '/api/v1/finanzas/cobranza/casos', {...caso, responsible_id: USERS.lectura});
  assert.equal(r.status, 422, 'dirección solo lee: no puede ser responsable de gestiones');
  const resp = (await http.get(S.lectura, '/api/v1/finanzas/cobranza/responsables')).body.items.map(u => u.id).filter(id => id.startsWith('a0000000-')).sort(); // solo cuentas sembradas: otras pruebas crean usuarios propios
  assert.deepEqual(resp, [USERS.admin, USERS.finanzas, USERS.direccion].sort(), 'Dirección (respuesta 42) tiene todos los permisos: puede ser responsable');
  r = await http.post(S.finanzas, '/api/v1/finanzas/cobranza/casos', caso);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.match(r.body.folio, /^COB-\d{5}$/);
  const caseId = r.body.case_id;
  r = await http.post(S.finanzas, '/api/v1/finanzas/cobranza/casos', caso);
  assert.equal(r.status, 409); assert.equal(r.body.code, 'REVISION_CAMBIO');
  r = await http.post(S.finanzas, '/api/v1/finanzas/cobranza/casos', {...caso, priority: 'media', responsible_id: USERS.admin, expected_revision: '1'});
  assert.equal(r.status, 200); assert.equal(r.body.revision, '2');

  const hoyLab = await hoy();
  const g = {expected_revision: '2', kind: 'llamada', outcome: 'promesa', note: 'Promete pagar (prueba)', promise_date: await masDias(hoyLab, 3),
    promise_amount: '1000.00', next_action: 'Confirmar el depósito (prueba)', next_action_date: await masDias(hoyLab, 3)};
  assert.equal((await http.post(S.lectura, `/api/v1/finanzas/cobranza/casos/${caseId}/gestiones`, g)).status, 403);
  assert.equal((await http.post(S.finanzas, `/api/v1/finanzas/cobranza/casos/${caseId}/gestiones`, {...g, promise_amount: undefined})).status, 400);
  assert.equal((await http.post(S.finanzas, `/api/v1/finanzas/cobranza/casos/${caseId}/gestiones`, {...g, outcome: 'pagado'})).status, 400, '«pagado» no se captura');
  r = await http.post(S.finanzas, `/api/v1/finanzas/cobranza/casos/${caseId}/gestiones`, {...g, kind: 'paloma-mensajera'});
  assert.equal(r.status, 422); assert.equal(r.body.code, 'TIPO_GESTION_INVALIDO');
  r = await http.post(S.finanzas, `/api/v1/finanzas/cobranza/casos/${caseId}/gestiones`, {...g, promise_date: await masDias(hoyLab, -1)});
  assert.equal(r.status, 422); assert.equal(r.body.code, 'FECHA_INVALIDA');
  r = await http.post(S.finanzas, `/api/v1/finanzas/cobranza/casos/${caseId}/gestiones`, g);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.revision, '3');
  r = await http.post(S.finanzas, `/api/v1/finanzas/cobranza/casos/${caseId}/gestiones`, g);
  assert.equal(r.status, 409, 'revisión vieja');

  let fila = (await http.get(S.lectura, '/api/v1/finanzas/cobranza')).body.items.find(x => x.customer_id === customerId);
  assert.deepEqual([fila.case_folio, fila.priority, fila.responsible_id, fila.estado, fila.promesa_estado, fila.proxima_accion_fecha, fila.gestiones],
    [fila.case_folio, 'media', USERS.admin, 'promesa', 'vigente', g.next_action_date, 1]);
  // Un pago que cubre el compromiso lo deja «cumplida» (derivado; nadie lo marca a mano).
  const ctx = await contextoPago();
  const c = await cuenta(customerId);
  r = await http.post(S.finanzas, '/api/v1/finanzas/pagos', {context_id: ctx, customer_id: customerId, amount: '1000.00', method: 'efectivo', received_on: hoyLab,
    expected_account_revision: c.revision, applications: [{charge_id: cargo.charge_id, amount: '1000.00'}]});
  assert.equal(r.status, 201);
  fila = (await http.get(S.finanzas, '/api/v1/finanzas/cobranza')).body.items.find(x => x.customer_id === customerId);
  assert.deepEqual([fila.promesa_estado, fila.estado, fila.saldo], ['cumplida', 'pendiente', '500.00']);
  const hist = (await http.get(S.finanzas, `/api/v1/finanzas/cobranza/casos/${caseId}/gestiones`)).body.items;
  assert.equal(hist.length, 1); assert.equal(hist[0].kind_label, 'Llamada');
  const act = (await owner.query('SELECT outcome,contact_on::text,created_by FROM collection_activities WHERE case_id=$1', [caseId])).rows[0];
  assert.deepEqual(act, {outcome: 'promesa', contact_on: hoyLab, created_by: USERS.finanzas});
});

test('comprobantes de pago: archivo comercial adjunto al pago, lectura reautorizada', async () => {
  const customerId = await clienteNuevo();
  const ctx = await contextoPago();
  const c = await cuenta(customerId);
  const r = await http.post(S.finanzas, '/api/v1/finanzas/pagos', {context_id: ctx, customer_id: customerId, amount: '250.00', method: 'efectivo',
    received_on: await hoy(), expected_account_revision: c.revision});
  assert.equal(r.status, 201);
  const pdf = Buffer.from('%PDF-1.4\n% comprobante de prueba SINTÉTICO\n');
  const subir = who => http.raw(who, {method: 'POST', url: `/api/v1/archivos?entidad=pago&id=${r.body.payment_id}&nombre=comprobante.pdf&visibilidad=comercial`,
    payload: pdf, headers: {'content-type': 'application/octet-stream', 'idempotency-key': randomUUID()}});
  assert.equal((await subir(S.lectura)).status, 403, 'dirección solo lee');
  const up = await subir(S.finanzas);
  assert.equal(up.status, 201, JSON.stringify(up.body));
  const lista = await http.get(S.lectura, `/api/v1/archivos?entidad=pago&id=${r.body.payment_id}`);
  assert.equal(lista.status, 200); assert.equal(lista.body.items.length, 1);
  assert.equal((await http.get(S.coordinador, `/api/v1/archivos?entidad=pago&id=${r.body.payment_id}`)).status, 403);
  const pagos = (await http.get(S.finanzas, `/api/v1/finanzas/pagos?customer_id=${customerId}`)).body.items;
  assert.equal(pagos[0].comprobantes, 1);
});

test('contadores y resumen derivados del estado vigente', async () => {
  const antes = (await http.get(S.finanzas, '/api/v1/finanzas/contadores')).body;
  const customerId = await clienteNuevo();
  await notaCargo(customerId, '300.00');
  const ctx = await contextoPago();
  const c = await cuenta(customerId);
  assert.equal((await http.post(S.finanzas, '/api/v1/finanzas/pagos', {context_id: ctx, customer_id: customerId, amount: '120.00', method: 'efectivo',
    received_on: await hoy(), expected_account_revision: c.revision})).status, 201);
  const despues = (await http.get(S.finanzas, '/api/v1/finanzas/contadores')).body;
  assert.equal(despues.cuentas_con_saldo, antes.cuentas_con_saldo + 1);
  assert.equal(despues.pagos_con_remanente, antes.pagos_con_remanente + 1);
  assert.equal(num(despues.saldo_total) - num(antes.saldo_total), 300);
  const res = (await http.get(S.lectura, '/api/v1/finanzas/resumen')).body;
  assert.equal(res.saldo_total, despues.saldo_total);
  assert.equal(res.tendencia.length, 6);
  assert.ok(res.recientes.length <= 5 && res.recientes.length > 0);
  // Identidad de la tendencia: saldo(m) = saldo(m−1) + cargos − notas de crédito − pagos netos.
  for (let i = 1; i < res.tendencia.length; i++) {
    const [p, m] = [res.tendencia[i - 1], res.tendencia[i]];
    const ok = (await owner.query('SELECT $1::numeric+$2::numeric-$3::numeric-$4::numeric=$5::numeric AS ok', [p.saldo_cierre, m.cargos, m.notas_credito, m.pagos, m.saldo_cierre])).rows[0].ok;
    assert.ok(ok, `tendencia ${m.mes}`);
  }
});
