import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, capturarOrden, aprobarOrden, config} from './helpers.js';

// AUD-68 (decisión de David del 2026-10-07): lo «por decidir» (orden cancelada antes de producción con saldo, AUD-59) sale de todos
// los vencidos —contadores, Resumen, Cuentas por cobrar, insignia de Aging, KPI «Saldo vencido» y alerta «Cartera vencida» con su
// hoja; también cobranza, estados de cuenta y el aviso «Saldo vencido»— y se muestra aparte, como en la antigüedad. Las cifras
// cuadran: vencido + vencido por decidir = todo lo vencido. AUD-69: con «se cobra», el saldo vuelve a los vencidos; AUD-81: si la
// decisión se revierte, sale otra vez de ellos (y el saldo se acredita al terminar: sin saldo ni venta de la decisión, AUD-71).
// Sobre PostgreSQL real con los comandos reales (aprobación, pago de Finanzas, cancelación y decisión de cobranza); el cargo se
// lleva 100 días atrás (vence hace 70: mora de 61 a 90 días) con SQL de dueño en la base del arnés, solo en esa transacción y con
// los disparadores suspendidos (como ingreso-neto-periodos.test.js). Cliente de ejemplo sin otros cargos vencidos; paciente
// «· SINTÉTICO». Los oráculos son consultas independientes a la base.
let app, http;
const S = {};
const lab = config.labId;
const tz = config.laboratoryTimezone;
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'finanzas', 'recepcion', 'coordinador', 'direccion']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await owner.end();});

const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const uno = async (sql, args = []) => (await owner.query(sql, args)).rows[0];
const suma = async (...v) => (await uno('SELECT coalesce(sum(x::numeric),0)::numeric(14,2)::text AS s FROM unnest($1::text[]) x', [v])).s;
const menos = async (a, b) => (await uno('SELECT ($1::numeric-$2::numeric)::numeric(14,2)::text AS s', [a, b])).s;
const igual = async (a, b) => (await uno('SELECT $1::numeric=$2::numeric AS ok', [a, b])).ok;
const hoy = async () => (await uno('SELECT (clock_timestamp() AT TIME ZONE $1)::date::text AS d', [tz])).d;
const kpi = (d, id) => d.kpis.find(k => k.id === id);
const cuentaDe = async id => ok(await http.get(S.finanzas, `/api/v1/finanzas/cuentas/${id}`));

// Oráculo independiente de lo vencido a hoy: cargos con saldo y vencimiento anterior a hoy, separados en por decidir (orden
// cancelada sin unidades de producción y sin decisión «se cobra» vigente: sin revertir, AUD-81) y lo demás.
async function oraculo() {
  return uno(`WITH s AS (SELECT ch.id,ch.customer_id,ch.amount-coalesce((SELECT sum(a.amount) FROM payment_applications a WHERE a.laboratory_id=ch.laboratory_id AND a.charge_id=ch.id),0)
      -coalesce((SELECT sum(x.amount) FROM charge_credits x WHERE x.laboratory_id=ch.laboratory_id AND x.charge_id=ch.id),0) AS saldo,
      (oa.cancelled_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM production_units pu WHERE pu.laboratory_id=oa.laboratory_id AND pu.order_id=oa.order_id)
        AND NOT EXISTS(SELECT 1 FROM collection_decisions d WHERE d.laboratory_id=ch.laboratory_id AND d.charge_id=ch.id AND d.decision='se_cobra'
          AND NOT EXISTS(SELECT 1 FROM collection_decision_reversals r WHERE r.laboratory_id=d.laboratory_id AND r.decision_id=d.id))) AS pd
    FROM charges ch LEFT JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(ch.laboratory_id,ch.order_id)
    WHERE ch.laboratory_id=$1 AND ch.due_date<(clock_timestamp() AT TIME ZONE $2)::date)
    SELECT coalesce(sum(saldo) FILTER (WHERE NOT pd),0)::numeric(14,2)::text AS vencido,count(*) FILTER (WHERE NOT pd)::int AS cargos,
      count(DISTINCT customer_id) FILTER (WHERE NOT pd)::int AS cuentas,coalesce(sum(saldo) FILTER (WHERE pd),0)::numeric(14,2)::text AS vpd,
      count(*) FILTER (WHERE pd)::int AS vpd_cargos,count(DISTINCT customer_id)::int AS cuentas_con_todo FROM s WHERE saldo>0`, [lab, tz]);
}

// Todo lo que muestra lo vencido, leído con Finanzas (finanzas.leer y cobranza) para el cliente `cli` y el cargo `folio`.
async function leer(cli, folio) {
  const contadores = ok(await http.get(S.finanzas, '/api/v1/finanzas/contadores'));
  const resumen = ok(await http.get(S.finanzas, '/api/v1/finanzas/resumen'));
  const aging = ok(await http.get(S.finanzas, '/api/v1/finanzas/aging'));
  const cuentas = ok(await http.get(S.finanzas, '/api/v1/finanzas/cuentas')).items.find(x => x.customer_id === cli.id);
  const cuenta = await cuentaDe(cli.id);
  const cargos = async estado => ok(await http.get(S.finanzas, `/api/v1/finanzas/cargos?estado=${estado}&customer_id=${cli.id}`)).items.filter(x => x.folio === folio);
  const cobranza = ok(await http.get(S.finanzas, '/api/v1/finanzas/cobranza')).items.find(x => x.customer_id === cli.id);
  const estado = ok(await http.get(S.finanzas, `/api/v1/finanzas/estados-cuenta/${cli.id}`)).a_hoy;
  const fin = ok(await http.get(S.finanzas, '/api/v1/inteligencia/finanzas?periodo=30d'));
  const hechos = ok(await http.get(S.finanzas, '/api/v1/inteligencia/hechos?kpi=finanzas.vencido&periodo=30d'));
  const hoyBi = ok(await http.get(S.finanzas, '/api/v1/inteligencia/hoy'));
  const hoja = ok(await http.get(S.finanzas, '/api/v1/inteligencia/alertas/cartera_vencida?rango=61-90'));
  return {contadores, resumen, aging, cuentas, cuenta, cargo: cuenta.cargos_abiertos.find(c => c.folio === folio) ?? null,
    vencidos: await cargos('vencidos'), porDecidir: await cargos('por_decidir'), corrientes: await cargos('corrientes'), abiertos: await cargos('abiertos'),
    cobranza, estado, vencidoBi: kpi(fin, 'finanzas.vencido'), hechos, alerta: hoyBi.alertas.items.find(a => a.id === 'cartera_vencida') ?? null, hoja,
    filaAging: aging.clientes.find(c => c.customer_id === cli.id) ?? null, cargoAging: aging.clientes.flatMap(c => c.cargos).find(c => c.folio === folio) ?? null};
}
// Las cifras cuadran con el oráculo en las vistas de Finanzas e Inteligencia.
async function cuadra(x, que) {
  const o = await oraculo();
  assert.deepEqual([x.contadores.cargos_vencidos, x.contadores.cuentas_vencidas], [o.cargos, o.cuentas], `${que}: contadores sin lo por decidir`);
  assert.ok(await igual(x.contadores.vencido_total, o.vencido), `${que}: vencido de los contadores ${x.contadores.vencido_total} = ${o.vencido}`);
  assert.deepEqual([x.contadores.vencido_por_decidir.monto, x.contadores.vencido_por_decidir.cargos], [o.vpd, o.vpd_cargos], `${que}: aparte, lo por decidir vencido`);
  assert.ok(await igual(x.resumen.vencido_total, o.vencido) && x.resumen.cuentas_vencidas === o.cuentas, `${que}: Resumen`);
  assert.deepEqual([x.resumen.vencido_por_decidir.monto, x.resumen.vencido_por_decidir.cargos], [o.vpd, o.vpd_cargos], `${que}: Resumen, aparte`);
  assert.equal(x.vencidoBi.valor, o.vencido, `${que}: KPI «Saldo vencido» de Inteligencia`);
  assert.deepEqual([x.aging.por_decidir.vencido.monto, x.aging.por_decidir.vencido.cargos], [o.vpd, o.vpd_cargos], `${que}: la antigüedad dice qué parte vencida es por decidir`);
  // Vencido + vencido por decidir = todo lo vencido (lo de antes de AUD-68).
  assert.equal(await suma(x.contadores.vencido_total, x.contadores.vencido_por_decidir.monto), await suma(o.vencido, o.vpd), `${que}: vencido + por decidir = todo lo vencido`);
}

// Cliente de ejemplo con contexto de Recepción y sin cargos vencidos: su único vencido será el de la prueba.
async function clienteSinVencidos() {
  for (const code of ['CLN-007', 'CLN-005', 'CLN-008', 'CLN-001', 'CLN-004']) {
    const c = await uno(`SELECT cu.id,cu.display_name AS nombre,cp.code FROM customers cu JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(cu.laboratory_id,cu.id)
      WHERE cu.laboratory_id=$1 AND cp.code=$2 AND NOT EXISTS(SELECT 1 FROM charges ch WHERE ch.laboratory_id=cu.laboratory_id AND ch.customer_id=cu.id
        AND ch.due_date<(clock_timestamp() AT TIME ZONE $3)::date AND ch.amount>coalesce((SELECT sum(a.amount) FROM payment_applications a WHERE a.laboratory_id=ch.laboratory_id AND a.charge_id=ch.id),0)
          +coalesce((SELECT sum(x.amount) FROM charge_credits x WHERE x.laboratory_id=ch.laboratory_id AND x.charge_id=ch.id),0))`, [lab, code, tz]);
    if (c) return c;
  }
  assert.fail('ningún cliente de ejemplo sin cargos vencidos');
}

test('AUD-68: la cancelada antes de producción por decidir sale de todos los vencidos y se muestra aparte; las cifras cuadran; con «se cobra» vuelve (AUD-69)', async () => {
  const cli = await clienteSinVencidos();
  const inicio = await leer(cli, '-');
  await cuadra(inicio, 'al empezar');

  // Orden aprobada (no llega a producción) con un pago de Finanzas aplicado; su cargo se lleva 100 días atrás y vence hace 70.
  const {orderId} = await capturarOrden(http, S.recepcion, {customerCode: cli.code, patient: 'Paciente AUD-68 · SINTÉTICO'});
  await aprobarOrden(http, S.coordinador, orderId);
  const cargo = await uno(`SELECT ch.id,ch.folio,ch.amount::text AS importe,oa.folio AS orden FROM charges ch
    JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(ch.laboratory_id,ch.order_id) WHERE ch.laboratory_id=$1 AND ch.order_id=$2 AND ch.kind='orden'`, [lab, orderId]);
  const ctx = ok(await http.get(S.finanzas, '/api/v1/finanzas/contadores')).contextos_pago[0].context_id;
  ok(await http.post(S.finanzas, '/api/v1/finanzas/pagos', {context_id: ctx, customer_id: cli.id, amount: '100.00', method: 'efectivo', received_on: await hoy(),
    expected_account_revision: (await cuentaDe(cli.id)).revision, applications: [{charge_id: cargo.id, amount: '100.00'}]}), 201);
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    await c.query('SET LOCAL session_replication_role = replica');
    const r = await c.query(`UPDATE charges SET issued_on=$3::date-100,due_date=$3::date-70,created_at=(($3::date-100)::timestamp+time '09:00') AT TIME ZONE $4
      WHERE laboratory_id=$1 AND id=$2`, [lab, cargo.id, await hoy(), tz]);
    assert.equal(r.rowCount, 1);
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {c.release();}
  const saldo = await menos(cargo.importe, '100.00');

  // Control positivo: vigente y vencido (70 días), cuenta en todos los vencidos como cualquier otro.
  const v = await leer(cli, cargo.folio);
  await cuadra(v, 'vigente');
  assert.ok(await igual(v.contadores.vencido_total, await suma(inicio.contadores.vencido_total, saldo)), 'vigente: suma al vencido');
  assert.deepEqual([v.contadores.cuentas_vencidas, v.contadores.cargos_vencidos], [inicio.contadores.cuentas_vencidas + 1, inicio.contadores.cargos_vencidos + 1]);
  assert.deepEqual([v.cargo.estado, v.vencidos.length, v.porDecidir.length, v.cargoAging.tramo, v.cuentas.vencido], ['vencido', 1, 0, 3, saldo], 'vencido, en el tramo 61–90');
  assert.ok(v.hoja.items.some(i => i.folio === cargo.folio), 'en la hoja «Antigüedad de mora» (61–90 días)');
  assert.ok(v.alerta && await igual(v.alerta.monto, await suma(inicio.alerta?.monto ?? '0', saldo)), 'la alerta «Cartera vencida» lo cuenta (61 días o más)');

  // Cancelada antes de producción con el pago aplicado: por decidir (D28 no pone la nota).
  const d = ok(await http.get(S.admin, `/api/v1/tablero/ordenes/${orderId}`));
  const can = ok(await http.post(S.admin, `/api/v1/tablero/ordenes/${orderId}/cancelacion`, {expected_revision: d.revision,
    reason: 'Prueba AUD-68: cancelada con un pago aplicado · SINTÉTICO'}));
  assert.equal(can.credit_note, null);
  const x = await leer(cli, cargo.folio);
  await cuadra(x, 'por decidir');
  // Contadores, Resumen e insignia de Aging: fuera de los vencidos, aparte.
  assert.deepEqual([x.contadores.vencido_total, x.contadores.cuentas_vencidas, x.contadores.cargos_vencidos],
    [inicio.contadores.vencido_total, inicio.contadores.cuentas_vencidas, inicio.contadores.cargos_vencidos], 'los contadores vuelven a como estaban');
  assert.deepEqual(x.contadores.vencido_por_decidir, {etiqueta: 'Orden cancelada · por decidir', monto: await suma(inicio.contadores.vencido_por_decidir.monto, saldo),
    cargos: inicio.contadores.vencido_por_decidir.cargos + 1, cuentas: inicio.contadores.vencido_por_decidir.cuentas + 1}, 'aparte');
  assert.equal(x.contadores.vencidas_sin_caso, inicio.contadores.vencidas_sin_caso, 'cuentas vencidas sin caso: sin la por decidir');
  const pct = (await uno('SELECT round(100*$1::numeric/$2::numeric)::int AS p', [inicio.resumen.vencido_total, x.resumen.saldo_total])).p;
  assert.deepEqual([x.resumen.vencido_total, x.resumen.cuentas_vencidas, x.resumen.pct_vencido], [inicio.resumen.vencido_total, inicio.resumen.cuentas_vencidas, pct],
    'Resumen: el % vencido sobre todo el saldo por cobrar');
  assert.equal(x.resumen.vencido_por_decidir.monto, await suma(inicio.resumen.vencido_por_decidir.monto, saldo));
  // Antigüedad: aparte (AUD-59) y la fila del cliente sin vencido.
  assert.deepEqual([x.cargoAging.tramo, x.cargoAging.por_decidir, x.filaAging.vencido, x.filaAging.por_decidir], [null, true, '0', saldo]);
  // Cuentas por cobrar: vencido, cargos vencidos y días de mora sin ella; aparte en «por decidir»; saldo = corriente + vencido + por decidir.
  assert.deepEqual({vencido: x.cuentas.vencido, pd: x.cuentas.por_decidir, cargos: x.cuentas.cargos_vencidos, cargos_pd: x.cuentas.cargos_por_decidir, dias: x.cuentas.max_dias_vencido},
    {vencido: '0', pd: saldo, cargos: 0, cargos_pd: 1, dias: null});
  assert.equal(await suma(x.cuentas.corriente, x.cuentas.vencido, x.cuentas.por_decidir), await suma(x.cuentas.saldo), 'saldo = corriente + vencido + por decidir');
  assert.deepEqual([x.cargo.estado, x.cargo.por_decidir, x.cuenta.vencido, x.cuenta.por_decidir], ['por_decidir', true, '0', saldo], 'la cuenta del cliente');
  assert.deepEqual([x.vencidos.length, x.corrientes.length, x.porDecidir.length, x.abiertos[0]?.estado], [0, 0, 1, 'por_decidir'], 'filtros de Cuentas por cobrar');
  // Cobranza y estado de cuenta: sin ella en el vencido, aparte.
  assert.deepEqual([x.cobranza.vencido, x.cobranza.max_dias_vencido, x.cobranza.cargos_vencidos, x.cobranza.por_decidir], ['0', 0, 0, saldo]);
  assert.deepEqual([x.estado.vencido, x.estado.por_decidir], ['0', saldo]);
  // Inteligencia: el KPI, sus hechos, la alerta y su hoja la dejan fuera y la nombran aparte.
  assert.ok(await igual(x.vencidoBi.valor, await menos(v.vencidoBi.valor, saldo)), 'KPI «Saldo vencido»');
  assert.match(x.vencidoBi.cobertura, /orden\(es\) cancelada\(s\) · por decidir, vencidas \(aparte en la antigüedad\)/);
  assert.ok(!x.hechos.filas.some(f => f.folio === cargo.folio), 'hechos del saldo vencido: sin ella');
  assert.match(x.hechos.nota ?? '', /fuera del saldo vencido: \d+ cargo\(s\) vencido\(s\) de órdenes canceladas · por decidir/);
  if (!x.hechos.truncado) assert.equal(await suma(...x.hechos.filas.map(f => f.saldo)), x.vencidoBi.valor, 'los hechos suman el KPI');
  assert.ok(x.alerta && await igual(x.alerta.monto, inicio.alerta?.monto ?? '0'), 'la alerta «Cartera vencida» sin ella');
  assert.ok(await igual(x.alerta.por_decidir.monto, await suma(inicio.alerta?.por_decidir?.monto ?? '0', saldo)), 'la alerta la dice aparte');
  assert.match(x.alerta.detalle, /aparte, \d+ orden\(es\) cancelada\(s\) · por decidir con esa mora/);
  assert.ok(!x.hoja.items.some(i => i.folio === cargo.folio), 'la hoja «Antigüedad de mora» no la cuenta en sus rangos');
  assert.ok(x.hoja.por_decidir.items.some(i => i.folio === cargo.folio && i.saldo === saldo), 'la hoja la lista aparte');
  assert.equal(x.hoja.rangos.find(r => r.id === '61-90').conteo, v.hoja.rangos.find(r => r.id === '61-90').conteo - 1);
  assert.match(x.hoja.nota, /Aparte, fuera de los rangos de mora: \d+ cargo\(s\) de órdenes canceladas · por decidir/);

  // Aviso «Saldo vencido»: no avisa por lo por decidir (el cliente no tiene otro vencido).
  const o = await oraculo();
  const ev = ok(await http.post(S.finanzas, '/api/v1/finanzas/avisos-vencidos/evaluacion', {}));
  assert.equal(ev.evaluados, String(o.cuentas), 'evalúa solo a los clientes con vencido que no es por decidir');
  assert.equal(o.cuentas_con_todo, o.cuentas + 1, 'control: contando lo por decidir habría un cliente más');
  const avisado = await uno(`SELECT count(*)::int AS n FROM notifications WHERE laboratory_id=$1 AND kind='finanzas.vencido' AND entity_id=$2
    AND (created_at AT TIME ZONE $3)::date=(clock_timestamp() AT TIME ZONE $3)::date`, [lab, cli.id, tz]);
  assert.equal(avisado.n, 0, 'sin aviso de saldo vencido para el cliente');

  // AUD-69: cobranza decide «se cobra»: el saldo vuelve a los vencidos (y a su tramo) desde ahora.
  ok(await http.post(S.finanzas, `/api/v1/finanzas/cargos/${cargo.id}/decision`, {decision: 'se_cobra', reason: 'Prueba AUD-68: se cobra · SINTÉTICO',
    expected_account_revision: (await cuentaDe(cli.id)).revision}), 201);
  const y = await leer(cli, cargo.folio);
  await cuadra(y, 'se cobra');
  assert.deepEqual([y.contadores.vencido_total, y.contadores.cuentas_vencidas, y.contadores.cargos_vencidos, y.contadores.vencido_por_decidir.monto],
    [v.contadores.vencido_total, v.contadores.cuentas_vencidas, v.contadores.cargos_vencidos, v.contadores.vencido_por_decidir.monto], 'como cuando estaba vigente');
  assert.deepEqual([y.cargo.estado, y.cargoAging.tramo, y.cuentas.vencido, y.cuentas.por_decidir, y.vencidoBi.valor], ['vencido', 3, saldo, '0.00', v.vencidoBi.valor]);
  assert.ok(y.hoja.items.some(i => i.folio === cargo.folio) && !y.hoja.por_decidir.items.some(i => i.folio === cargo.folio), 'otra vez en la hoja de mora');
  assert.ok(await igual(y.alerta.monto, v.alerta.monto), 'la alerta lo vuelve a contar');

  // AUD-81: la decisión fue equivocada y se revierte: el saldo vuelve a por decidir y sale otra vez de todos los vencidos, como antes
  // de decidir.
  const dec = await uno("SELECT id FROM collection_decisions WHERE laboratory_id=$1 AND charge_id=$2 AND decision='se_cobra'", [lab, cargo.id]);
  ok(await http.post(S.finanzas, `/api/v1/finanzas/decisiones-cobranza/${dec.id}/reversion`, {reason: 'Prueba AUD-81: se revierte la decisión · SINTÉTICO',
    expected_account_revision: (await cuentaDe(cli.id)).revision}), 201);
  const w = await leer(cli, cargo.folio);
  await cuadra(w, 'revertida');
  assert.deepEqual([w.contadores.vencido_total, w.contadores.cuentas_vencidas, w.contadores.cargos_vencidos, w.contadores.vencido_por_decidir.monto],
    [x.contadores.vencido_total, x.contadores.cuentas_vencidas, x.contadores.cargos_vencidos, x.contadores.vencido_por_decidir.monto], 'como cuando estaba por decidir');
  assert.deepEqual([w.cargo.estado, w.cargoAging.tramo, w.cuentas.vencido, w.cuentas.por_decidir, w.vencidoBi.valor], ['por_decidir', null, '0', saldo, x.vencidoBi.valor]);
  assert.ok(!w.hoja.items.some(i => i.folio === cargo.folio) && w.hoja.por_decidir.items.some(i => i.folio === cargo.folio), 'otra vez aparte en la hoja de mora');
  assert.ok(await igual(w.alerta.monto, x.alerta.monto), 'la alerta ya no lo cuenta');
  // Cierre: cobranza acredita el saldo (sin saldo por decidir para las pruebas siguientes).
  ok(await http.post(S.finanzas, `/api/v1/finanzas/cargos/${cargo.id}/decision`, {decision: 'se_acredita', reason: 'Cierre de la prueba AUD-68 · SINTÉTICO',
    expected_account_revision: (await cuentaDe(cli.id)).revision}), 201);
});

test('AUD-68: lo por decidir y sus cifras aparte son información económica: sin permiso, el servidor no responde', async () => {
  for (const url of ['/api/v1/finanzas/contadores', '/api/v1/finanzas/resumen', '/api/v1/finanzas/cuentas', '/api/v1/finanzas/cobranza',
    '/api/v1/finanzas/cargos?estado=por_decidir', '/api/v1/inteligencia/alertas/cartera_vencida']) {
    assert.equal((await http.get(S.recepcion, url)).status, 403, url);
    assert.equal((await http.get(S.direccion, url)).status, 200, `${url} con finanzas.leer (control)`);
  }
  assert.equal((await http.get(S.finanzas, `/api/v1/finanzas/cargos?estado=${randomUUID().slice(0, 6)}`)).status, 400, 'filtro de estado desconocido');
});
