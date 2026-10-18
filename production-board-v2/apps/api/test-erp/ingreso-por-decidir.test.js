import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {owner, sesion, nuevaApp, cliente, capturarOrden, aprobarOrden, config} from './helpers.js';

// AUD-59 (decisión de David del 2026-10-07): la orden cancelada antes de producción con un pago aplicado por una persona (D28 no
// pone la nota y cobranza decide, FIN-04) sigue fuera de ventas; en la antigüedad de saldos de Finanzas y de Inteligencia va
// aparte, como «orden cancelada · por decidir», no en sus tramos, para que cobranza la vea; y no entra al DSO (ni al numerador ni
// al denominador) mientras tenga saldo. Así ventas, saldo y DSO cuadran: saldo total = tramos + por decidir. Sobre PostgreSQL real
// con los comandos reales (aprobación, pago de Finanzas aplicado al cargo, cancelación y nota de crédito de cobranza); orden nueva
// de la clínica de ejemplo CLN-008 con paciente «· SINTÉTICO».
let app, http;
const S = {};
const lab = config.labId;
const tz = config.laboratoryTimezone;
const CLIENTE = 'CLN-008';
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'finanzas', 'recepcion', 'coordinador']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await owner.end();});

const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const uno = async (sql, args = []) => (await owner.query(sql, args)).rows[0];
const suma = async v => (await uno('SELECT coalesce(sum(x::numeric),0)::numeric(14,2)::text AS s FROM unnest($1::text[]) x', [v])).s;
const mas = (...v) => suma(v);
const hoy = async () => (await uno('SELECT (clock_timestamp() AT TIME ZONE $1)::date::text AS d', [tz])).d;
const kpi = (d, id) => d.kpis.find(k => k.id === id);
const montos = tramos => tramos.map(t => t.monto);

// Lo que muestran del saldo, la antigüedad, las ventas y el DSO: Finanzas (antigüedad, contadores del panel y Resumen) e
// Inteligencia (Finanzas y Rentabilidad, últimos 30 días; Finanzas › Rentabilidad por orden, el mismo periodo).
async function leer() {
  const aging = ok(await http.get(S.finanzas, '/api/v1/finanzas/aging'));
  const contadores = ok(await http.get(S.finanzas, '/api/v1/finanzas/contadores'));
  const resumen = ok(await http.get(S.finanzas, '/api/v1/finanzas/resumen'));
  const fin = ok(await http.get(S.finanzas, '/api/v1/inteligencia/finanzas?periodo=30d'));
  const rent = ok(await http.get(S.finanzas, '/api/v1/inteligencia/rentabilidad?periodo=30d'));
  const finRent = ok(await http.get(S.finanzas, `/api/v1/finanzas/rentabilidad/ordenes?actualizar=1&desde=${fin.periodo.desde}&hasta=${fin.periodo.hasta}`));
  const dso = kpi(fin, 'finanzas.dso');
  return {aging, contadores, resumen, fin, rent, finRent, saldo: kpi(fin, 'finanzas.saldo_por_cobrar'), dso, dias: fin.periodo.dias,
    ingreso: kpi(rent, 'rentabilidad.ingreso_cargado').valor};
}
// Las vistas cuadran: saldo total = tramos + por decidir (laboratorio, cada cliente, panel, Resumen e Inteligencia), y DSO = (saldo −
// por decidir) ÷ ingreso cargado × días (oráculo en numeric, con las cifras que muestra Inteligencia).
async function cuadra(x, que) {
  assert.equal(await suma([...montos(x.aging.tramos), x.aging.por_decidir.monto]), x.aging.total, `${que}: Finanzas, tramos + por decidir = total`);
  for (const c of x.aging.clientes) assert.equal(await suma([...c.por_tramo, c.por_decidir]), await suma([c.total]), `${que}: cliente ${c.name}`);
  assert.equal(await suma([...montos(x.contadores.aging), x.contadores.aging_por_decidir.monto]), await suma([x.contadores.saldo_total]), `${que}: panel de Finanzas`);
  assert.equal(await suma([...montos(x.resumen.aging), x.resumen.aging_por_decidir.monto]), await suma([x.resumen.saldo_total]), `${que}: Resumen de Finanzas`);
  assert.equal(await suma([...montos(x.fin.aging.tramos), x.fin.aging.por_decidir.monto]), x.saldo.valor, `${que}: Inteligencia, rangos + por decidir = saldo al corte`);
  const dso = (await uno(`SELECT CASE WHEN $3::numeric>0 THEN round(($1::numeric-$2::numeric)/$3::numeric*$4::int,1)::text END AS v`,
    [x.saldo.valor, x.fin.aging.por_decidir.monto, x.ingreso, x.dias])).v;
  assert.equal(x.dso.valor, dso, `${que}: DSO = (saldo − por decidir) ÷ ingreso × días`);
}
const cuentaDe = async id => ok(await http.get(S.finanzas, `/api/v1/finanzas/cuentas/${id}`));

test('AUD-59: la cancelada antes de producción con un pago aplicado por una persona sigue fuera de ventas, va aparte en la antigüedad y no entra al DSO; al resolver cobranza, sale', async () => {
  const cli = await uno(`SELECT cu.id,cu.display_name AS nombre FROM customers cu JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(cu.laboratory_id,cu.id)
    WHERE cu.laboratory_id=$1 AND cp.code=$2`, [lab, CLIENTE]);
  assert.equal(Number((await cuentaDe(cli.id)).anticipos), 0, `${CLIENTE} sin anticipos: el pago del cargo lo aplica una persona, no el sistema`);
  const base = await leer();
  await cuadra(base, 'al empezar');

  // Orden aprobada (sin incorporar: no llega a producción) y un pago de Finanzas aplicado a su cargo con el comando real.
  const {orderId} = await capturarOrden(http, S.recepcion, {customerCode: CLIENTE, patient: 'Paciente AUD-59 · SINTÉTICO'});
  await aprobarOrden(http, S.coordinador, orderId);
  const cargo = await uno(`SELECT ch.id,ch.folio,ch.amount::text AS importe,oa.folio AS orden FROM charges ch JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(ch.laboratory_id,ch.order_id)
    WHERE ch.laboratory_id=$1 AND ch.order_id=$2 AND ch.kind='orden'`, [lab, orderId]);
  const PAGO = '100.00';
  const ctx = ok(await http.get(S.finanzas, '/api/v1/finanzas/contadores')).contextos_pago[0]?.context_id;
  assert.ok(ctx, 'Finanzas tiene la concesión de pago manual');
  ok(await http.post(S.finanzas, '/api/v1/finanzas/pagos', {context_id: ctx, customer_id: cli.id, amount: PAGO, method: 'efectivo', received_on: await hoy(),
    expected_account_revision: (await cuentaDe(cli.id)).revision, applications: [{charge_id: cargo.id, amount: PAGO}]}), 201);
  const saldoCargo = (await uno('SELECT ($1::numeric-$2::numeric)::numeric(14,2)::text AS s', [cargo.importe, PAGO])).s;

  // Control positivo: vigente, el cargo es venta y su saldo está en su tramo (Corriente: vence con los días de crédito) y en el DSO.
  const v = await leer();
  await cuadra(v, 'vigente con pago');
  assert.equal(v.ingreso, await mas(base.ingreso, cargo.importe), 'vigente: cuenta como venta');
  assert.equal(v.aging.tramos[0].monto, await mas(base.aging.tramos[0].monto, saldoCargo), 'vigente: su saldo en «Corriente»');
  assert.deepEqual([v.aging.por_decidir.monto, v.fin.aging.por_decidir.monto], [base.aging.por_decidir.monto, base.fin.aging.por_decidir.monto], 'nada por decidir');

  // Cancelada antes de producción: con el pago aplicado, D28 no pone la nota y cobranza decide (FIN-04).
  const d = ok(await http.get(S.admin, `/api/v1/tablero/ordenes/${orderId}`));
  const can = ok(await http.post(S.admin, `/api/v1/tablero/ordenes/${orderId}/cancelacion`, {expected_revision: d.revision,
    reason: 'Prueba AUD-59: cancelada antes de producción con un pago aplicado · SINTÉTICO'}));
  assert.equal(can.credit_note, null, 'D28: con un pago aplicado no hay nota automática');
  const x = await leer();
  await cuadra(x, 'cancelada, por decidir');
  // Sigue fuera de ventas (como hoy) y se informa entre las canceladas antes de producción.
  assert.deepEqual([x.ingreso, x.finRent.ingreso_neto], [base.ingreso, base.finRent.ingreso_neto], 'fuera de ventas: ni su cargo ni su pago cuentan');
  assert.deepEqual([x.rent.canceladas.ordenes, x.rent.canceladas.importe], [base.rent.canceladas.ordenes + 1, await mas(base.rent.canceladas.importe, cargo.importe)]);
  // Antigüedad de Finanzas: aparte, no en sus tramos; el saldo total la sigue contando.
  assert.equal(x.aging.total, await mas(base.aging.total, saldoCargo), 'su saldo sigue en la cuenta por cobrar');
  assert.deepEqual(montos(x.aging.tramos), montos(base.aging.tramos), 'ningún tramo la cuenta');
  assert.deepEqual([x.aging.por_decidir.etiqueta, x.aging.por_decidir.monto, x.aging.por_decidir.cargos],
    ['Orden cancelada · por decidir', await mas(base.aging.por_decidir.monto, saldoCargo), base.aging.por_decidir.cargos + 1], 'aparte, como «orden cancelada · por decidir»');
  const item = x.aging.por_decidir.items.find(i => i.id === cargo.id);
  assert.deepEqual(item && {orden: item.order_folio, saldo: item.balance, cliente: item.name, el: item.cancelada_el},
    {orden: cargo.orden, saldo: saldoCargo, cliente: cli.nombre, el: await hoy()}, 'cobranza la ve con su orden, su cliente y su saldo');
  const fila = x.aging.clientes.find(c => c.customer_id === cli.id);
  assert.equal(fila.por_decidir, await mas(base.aging.clientes.find(c => c.customer_id === cli.id)?.por_decidir ?? '0', saldoCargo), 'en su cliente, aparte de los tramos');
  const cg = fila.cargos.find(c => c.id === cargo.id);
  assert.deepEqual(cg && [cg.por_decidir, cg.tramo], [true, null], 'el cargo no tiene tramo');
  // Panel de Finanzas y Resumen: los mismos tramos y lo por decidir aparte.
  for (const [vista, antes] of [[x.contadores, base.contadores], [x.resumen, base.resumen]]) {
    assert.deepEqual(montos(vista.aging), montos(antes.aging));
    assert.equal(vista.aging_por_decidir.monto, await mas(antes.aging_por_decidir.monto, saldoCargo));
  }
  // Inteligencia: aparte de los rangos; el saldo al corte la cuenta; el DSO no (ni numerador ni denominador): queda como estaba.
  assert.equal(x.saldo.valor, await mas(base.saldo.valor, saldoCargo), 'saldo por cobrar al corte con su saldo');
  assert.match(x.saldo.cobertura, /orden\(es\) cancelada\(s\) · por decidir \(aparte en la antigüedad\)/);
  assert.deepEqual(montos(x.fin.aging.tramos), montos(base.fin.aging.tramos), 'ningún rango la cuenta');
  assert.equal(x.fin.aging.por_decidir.monto, await mas(base.fin.aging.por_decidir.monto, saldoCargo));
  assert.ok(x.fin.aging.por_decidir.items.some(i => i.orden === cargo.orden && i.saldo === saldoCargo && i.cliente === cli.nombre));
  assert.equal(x.dso.valor, base.dso.valor, 'el DSO no cambia');
  assert.match(x.dso.cobertura, new RegExp(`sin \\$${x.fin.aging.por_decidir.monto.replace('.', '\\.')} de \\d+ orden\\(es\\) cancelada\\(s\\) · por decidir`));
  assert.equal(x.dso.comparador?.valor_anterior ?? null, base.dso.comparador?.valor_anterior ?? null, 'ni el del corte anterior, cuando no estaba cancelada');
  // Control: con el saldo completo en el numerador (antes de AUD-59) el DSO sería mayor (si la diferencia se ve con un decimal).
  const conTodo = await uno('SELECT round($1::numeric/$2::numeric*$3::int,1)::text AS v,$4::numeric/$2::numeric*$3::int>=0.1 AS visible',
    [x.saldo.valor, x.ingreso, x.dias, x.fin.aging.por_decidir.monto]);
  if (conTodo.visible) assert.ok(Number(x.dso.valor) < Number(conTodo.v), `antes contaba en el numerador (${conTodo.v})`);

  // Cobranza resuelve con una nota de crédito por el saldo: sin saldo ya no está por decidir; todo vuelve a como empezó.
  ok(await http.post(S.finanzas, '/api/v1/finanzas/notas-credito', {charge_id: cargo.id, amount: saldoCargo, reason: 'Prueba AUD-59: cobranza decide la nota · SINTÉTICO',
    expected_account_revision: (await cuentaDe(cli.id)).revision}), 201);
  const y = await leer();
  await cuadra(y, 'resuelta');
  assert.deepEqual([y.aging.total, y.aging.por_decidir.monto, y.aging.por_decidir.cargos, y.fin.aging.por_decidir.monto, y.saldo.valor, y.dso.valor, y.ingreso],
    [base.aging.total, base.aging.por_decidir.monto, base.aging.por_decidir.cargos, base.fin.aging.por_decidir.monto, base.saldo.valor, base.dso.valor, base.ingreso]);
  assert.ok(!y.aging.por_decidir.items.some(i => i.id === cargo.id), 'ya no está por decidir');
});

test('AUD-59: la antigüedad y lo por decidir son información económica: sin permiso, el servidor no responde', async () => {
  for (const url of ['/api/v1/finanzas/aging', '/api/v1/finanzas/contadores', '/api/v1/finanzas/resumen', '/api/v1/inteligencia/finanzas?periodo=30d']) {
    assert.equal((await http.get(S.recepcion, url)).status, 403, url);
    assert.equal((await http.get(S.finanzas, url)).status, 200, `${url} con permiso (control)`);
  }
});
