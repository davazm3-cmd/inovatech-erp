import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {owner, sesion, nuevaApp, cliente, capturarOrden, aprobarOrden, config} from './helpers.js';
import {SALDO, clinicaNueva, cargoDe, pagar, cancelar, seCobra, atrasar} from './vencidos-comun.js';

// AUD-73 (decisión de David del 2026-10-08): Dentistas igual que Finanzas (AUD-68). Lo «por decidir» (orden cancelada antes de
// producción con saldo y sin decisión «se cobra», AUD-59 y AUD-69) sigue en el saldo, pero sale de los vencidos de Dentistas
// —economía por clínica (ficha, directorio y estado de cuenta), Resumen, alerta «Saldo vencido con el laboratorio» del portal y
// estado de cobro— y se muestra aparte. Las cifras cuadran: vencido + por decidir = el vencido de antes. En la vista previa del
// portal, la clínica lo ve dentro de su saldo como «en revisión» (`saldo_en_revision`), no como vencido. Con «se cobra» vuelve a
// los vencidos.
// Sobre PostgreSQL real con los comandos reales (alta de clínica y configuración de su portal, captura, aprobación, pago de
// Finanzas, cancelación y decisión de cobranza). Una clínica nueva con todas las vistas del portal (vencidos-comun.js), sin cargos
// ni pagos de otras pruebas; los cargos se llevan 100 días atrás (vencen hace 70) con SQL de dueño en la base del arnés.
// Pacientes «· SINTÉTICO». Los oráculos son consultas independientes a la base.
let app, http, cli;
const S = {};
const lab = config.labId;
const tz = config.laboratoryTimezone;
const VISTAS = ['ordenes', 'estado_cuenta', 'historial', 'tipos_trabajo', 'alertas'];
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'finanzas', 'recepcion', 'coordinador', 'direccion']) S[u] = await sesion(u);
  cli = await clinicaNueva(http, S.recepcion, {etiqueta: 'AUD-73', visibilidad: VISTAS});
});
after(async () => {await app.close(); await owner.end();});

function ok(r, status = 200) {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;}
const uno = async (sql, args = []) => (await owner.query(sql, args)).rows[0];
const suma = async (...v) => (await uno('SELECT coalesce(sum(x::numeric),0)::numeric(14,2)::text AS s FROM unnest($1::text[]) x', [v])).s;
const menos = async (a, b) => (await uno('SELECT ($1::numeric-$2::numeric)::numeric(14,2)::text AS s', [a, b])).s;
async function configurarPortal(visibilidad) {
  const p = ok(await http.get(S.recepcion, `/api/v1/dentistas/clientes/${cli.id}`)).portal;
  return ok(await http.post(S.recepcion, `/api/v1/dentistas/clientes/${cli.id}/portal/configuracion`, {expected_revision: p.revision, visibilidad,
    quien_crea: p.quien_crea, quien_aprueba: p.quien_aprueba, responsable_id: p.responsable_id}));
}
// Oráculo independiente: saldo de cada cargo, si vence antes de hoy y si es por decidir (orden cancelada sin unidades de producción y
// sin decisión «se cobra»). `todo_vencido` es lo que contaba el vencido antes de AUD-73.
async function oraculo() {
  return uno(`WITH s AS (SELECT ch.customer_id,${SALDO} AS saldo,ch.due_date<(clock_timestamp() AT TIME ZONE $2)::date AS vence,
      coalesce(oa.cancelled_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM production_units pu WHERE pu.laboratory_id=oa.laboratory_id AND pu.order_id=oa.order_id)
        AND NOT EXISTS(SELECT 1 FROM collection_decisions d WHERE d.laboratory_id=ch.laboratory_id AND d.charge_id=ch.id AND d.decision='se_cobra'),false) AS pd
      FROM charges ch LEFT JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(ch.laboratory_id,ch.order_id) WHERE ch.laboratory_id=$1)
    SELECT coalesce(sum(saldo) FILTER (WHERE saldo>0 AND vence),0)::numeric(14,2)::text AS todo_vencido,
      coalesce(sum(saldo) FILTER (WHERE saldo>0 AND vence AND NOT pd),0)::numeric(14,2)::text AS vencido,
      count(DISTINCT customer_id) FILTER (WHERE saldo>0 AND vence AND NOT pd)::int AS clientes_con_vencido,
      coalesce(sum(saldo) FILTER (WHERE saldo>0 AND vence AND pd),0)::numeric(14,2)::text AS vencido_pd,
      count(*) FILTER (WHERE saldo>0 AND vence AND pd)::int AS cargos_vencido_pd,count(DISTINCT customer_id) FILTER (WHERE saldo>0 AND vence AND pd)::int AS clientes_vencido_pd,
      coalesce(sum(saldo) FILTER (WHERE customer_id=$3),0)::numeric(14,2)::text AS cli_saldo,
      coalesce(sum(saldo) FILTER (WHERE customer_id=$3 AND saldo>0 AND vence),0)::numeric(14,2)::text AS cli_todo_vencido,
      coalesce(sum(saldo) FILTER (WHERE customer_id=$3 AND saldo>0 AND vence AND NOT pd),0)::numeric(14,2)::text AS cli_vencido,
      count(*) FILTER (WHERE customer_id=$3 AND saldo>0 AND vence AND NOT pd)::int AS cli_cargos_vencidos,
      coalesce(sum(saldo) FILTER (WHERE customer_id=$3 AND saldo>0 AND pd),0)::numeric(14,2)::text AS cli_por_decidir,
      count(*) FILTER (WHERE customer_id=$3 AND saldo>0 AND pd)::int AS cli_cargos_por_decidir,
      coalesce(sum(saldo) FILTER (WHERE customer_id=$3 AND saldo>0 AND vence AND pd),0)::numeric(14,2)::text AS cli_vencido_pd FROM s`, [lab, tz, cli.id]);
}

// Todo lo que muestra el vencido en Dentistas, leído con Dirección (dentistas.leer y economía), para la clínica y los cargos `folios`.
async function leer(folios = []) {
  const ficha = ok(await http.get(S.direccion, `/api/v1/dentistas/clientes/${cli.id}`)).economia;
  const directorio = ok(await http.get(S.direccion, `/api/v1/dentistas/clientes?tipo=todos&q=${encodeURIComponent(cli.code)}`)).items.find(i => i.id === cli.id).economia;
  const portal = ok(await http.get(S.direccion, `/api/v1/dentistas/clientes/${cli.id}/portal`));
  const resumen = ok(await http.get(S.direccion, '/api/v1/dentistas/resumen')).economia;
  const estado = ok(await http.get(S.direccion, '/api/v1/dentistas/estado-cuenta'));
  const detalle = ok(await http.get(S.direccion, `/api/v1/dentistas/estado-cuenta/clientes/${cli.id}`));
  return {ficha, directorio, portal, cuenta: portal.cuenta, resumen, kpis: estado.kpis, fila: estado.clientes.find(c => c.id === cli.id), detalle: detalle.resumen,
    alertaVencido: portal.alertas.find(a => a.tipo === 'vencido') ?? null, alertaSaldo: portal.alertas.find(a => a.tipo === 'saldo') ?? null,
    cargos: Object.fromEntries(folios.map(f => [f, detalle.cargos.find(c => c.folio === f) ?? null])),
    ordenes: Object.fromEntries(folios.map(f => [f, portal.ordenes.find(o => o.folio === f) ?? null]))};
}
// Las cifras de todas las vistas cuadran con el oráculo: vencido sin lo por decidir, lo por decidir aparte y el saldo con todo.
async function cuadra(x, que) {
  const o = await oraculo();
  for (const [vista, e] of [['ficha', x.ficha], ['estado de cuenta del cliente', x.detalle]]) {
    assert.deepEqual({saldo: e.saldo, vencido: e.vencido, cargos_vencidos: e.cargos_vencidos, por_decidir: e.por_decidir, cargos_por_decidir: e.cargos_por_decidir},
      {saldo: o.cli_saldo, vencido: o.cli_vencido, cargos_vencidos: o.cli_cargos_vencidos, por_decidir: o.cli_por_decidir, cargos_por_decidir: o.cli_cargos_por_decidir},
      `${que}: ${vista}`);
  }
  assert.deepEqual([x.directorio.saldo, x.directorio.vencido, x.directorio.por_decidir], [o.cli_saldo, o.cli_vencido, o.cli_por_decidir], `${que}: directorio`);
  assert.deepEqual([x.fila.saldo, x.fila.vencido, x.fila.por_decidir], [o.cli_saldo, o.cli_vencido, o.cli_por_decidir], `${que}: estado de cuenta, fila del cliente`);
  const cobro = x.ficha.estado_cobro;
  assert.deepEqual([x.directorio.estado_cobro, x.fila.estado_cobro, x.detalle.estado_cobro, x.cuenta.estado_cobro], [cobro, cobro, cobro, cobro], `${que}: un solo estado de cobro`);
  // Portal: la clínica ve el saldo con todo y lo por decidir como «en revisión»; el vencido y sus cargos, sin él.
  assert.deepEqual([x.cuenta.saldo, x.cuenta.vencido, x.cuenta.cargos_vencidos, x.cuenta.saldo_en_revision, x.cuenta.cargos_en_revision],
    [o.cli_saldo, o.cli_vencido, o.cli_cargos_vencidos, o.cli_por_decidir, o.cli_cargos_por_decidir], `${que}: portal`);
  assert.ok(!('por_decidir' in x.cuenta) && !('cargos_por_decidir' in x.cuenta), `${que}: el portal no usa el nombre interno`);
  // Todo el laboratorio (Resumen y Estado de cuenta): vencido y clientes con vencido sin lo por decidir; su parte vencida, aparte.
  for (const [vista, e] of [['Resumen', x.resumen], ['Estado de cuenta', x.kpis]]) {
    assert.deepEqual([e.vencido, e.clientes_con_vencido, e.vencido_por_decidir], [o.vencido, o.clientes_con_vencido,
      {etiqueta: 'Orden cancelada · por decidir', monto: o.vencido_pd, cargos: o.cargos_vencido_pd, clientes: o.clientes_vencido_pd}], `${que}: ${vista}`);
    assert.equal(await suma(e.vencido, e.vencido_por_decidir.monto), o.todo_vencido, `${que}: ${vista}: vencido + por decidir = el vencido de antes`);
  }
  assert.equal(await suma(x.ficha.vencido, o.cli_vencido_pd), o.cli_todo_vencido, `${que}: clínica: vencido + su parte por decidir = el vencido de antes`);
  // Alerta del portal: «Saldo vencido» solo por un vencido que no es por decidir; si no, «Saldo pendiente», con lo «en revisión».
  if (Number(o.cli_vencido) > 0) {
    assert.deepEqual([x.alertaVencido?.importe, x.alertaVencido?.detalle, x.alertaSaldo], [o.cli_vencido, `${o.cli_cargos_vencidos} cargo(s) vencido(s)`, null],
      `${que}: alerta de saldo vencido`);
  } else if (Number(o.cli_saldo) > 0) {
    assert.equal(x.alertaVencido, null, `${que}: sin alerta de saldo vencido`);
    assert.deepEqual([x.alertaSaldo?.importe, x.alertaSaldo?.saldo_en_revision], [o.cli_saldo, Number(o.cli_por_decidir) > 0 ? o.cli_por_decidir : undefined],
      `${que}: alerta de saldo pendiente`);
  } else {
    assert.deepEqual([x.alertaVencido, x.alertaSaldo], [null, null], `${que}: sin saldo no hay alerta de saldo`);
  }
  return o;
}

test('AUD-73: lo por decidir sale de los vencidos de Dentistas y se muestra aparte; el portal lo muestra «en revisión» dentro del saldo; con «se cobra» vuelve', async () => {
  const base = await leer();
  await cuadra(base, 'al empezar');
  assert.deepEqual([base.ficha.saldo, base.ficha.vencido, base.ficha.estado_cobro], ['0.00', '0.00', 'sin-cargos'], `${cli.code} empieza sin cargos`);

  // A: aprobada (no llega a producción) con un pago de Finanzas aplicado; su cargo vence hace 70 días: un vencido normal.
  const a = await capturarOrden(http, S.recepcion, {customerCode: cli.code, patient: 'Paciente AUD-73 A · SINTÉTICO'});
  await aprobarOrden(http, S.coordinador, a.orderId);
  const cargoA = await cargoDe(a.orderId);
  await pagar(http, S.finanzas, cli.id, cargoA.id, '100.00');
  await atrasar(cargoA.id);
  const saldoA = await menos(cargoA.importe, '100.00');

  // Control positivo: vigente y vencido, cuenta en todos los vencidos y dispara la alerta «Saldo vencido con el laboratorio».
  const v = await leer([cargoA.folio, cargoA.orden]);
  await cuadra(v, 'vigente');
  assert.deepEqual([v.ficha.vencido, v.ficha.cargos_vencidos, v.ficha.por_decidir, v.ficha.estado_cobro], [saldoA, 1, base.ficha.por_decidir, 'vencido']);
  assert.deepEqual([v.cargos[cargoA.folio].estado, v.ordenes[cargoA.orden].saldo_en_revision], ['vencido', false]);
  assert.equal(v.alertaVencido?.importe, saldoA, 'la alerta lo cuenta');
  assert.equal(v.cuenta.saldo_en_revision, base.cuenta.saldo_en_revision, 'nada nuevo en revisión');

  // A se cancela antes de producción con el pago aplicado: D28 no pone la nota y su saldo queda por decidir.
  const can = await cancelar(http, S.admin, a.orderId, 'Prueba AUD-73: cancelada con un pago aplicado · SINTÉTICO');
  assert.equal(can.credit_note, null, 'con un pago aplicado decide cobranza');
  const x = await leer([cargoA.folio, cargoA.orden]);
  await cuadra(x, 'por decidir');
  // Sale de los vencidos y del estado de cobro de la clínica; sigue en el saldo y se muestra aparte.
  assert.deepEqual({vencido: x.ficha.vencido, cargos: x.ficha.cargos_vencidos, pd: x.ficha.por_decidir, cargos_pd: x.ficha.cargos_por_decidir, cobro: x.ficha.estado_cobro,
    saldo: x.ficha.saldo}, {vencido: base.ficha.vencido, cargos: base.ficha.cargos_vencidos, pd: await suma(base.ficha.por_decidir, saldoA),
    cargos_pd: base.ficha.cargos_por_decidir + 1, cobro: 'pendiente', saldo: v.ficha.saldo});
  // Vencido + por decidir = lo de antes: en la clínica y en todo el laboratorio.
  assert.equal(await suma(x.ficha.vencido, await menos(x.ficha.por_decidir, base.ficha.por_decidir)), v.ficha.vencido, 'clínica: vencido + por decidir = lo de antes');
  assert.equal(await suma(x.resumen.vencido, x.resumen.vencido_por_decidir.monto), await suma(v.resumen.vencido, v.resumen.vencido_por_decidir.monto),
    'laboratorio: vencido + vencido por decidir = lo de antes');
  assert.deepEqual([x.resumen.vencido, x.resumen.clientes_con_vencido, x.resumen.vencido_por_decidir.monto, x.resumen.vencido_por_decidir.cargos],
    [await menos(v.resumen.vencido, saldoA), v.resumen.clientes_con_vencido - 1, await suma(v.resumen.vencido_por_decidir.monto, saldoA), v.resumen.vencido_por_decidir.cargos + 1]);
  assert.deepEqual([x.directorio.vencido, x.directorio.por_decidir, x.directorio.estado_cobro], ['0.00', x.ficha.por_decidir, 'pendiente']);
  assert.equal(x.cargos[cargoA.folio].estado, 'por_decidir', 'el cargo tiene su propio estado en el estado de cuenta');
  // Portal: dentro del saldo, «en revisión»; sin alerta de saldo vencido; la orden cancelada dice que su saldo está en revisión.
  assert.deepEqual([x.cuenta.vencido, x.cuenta.saldo_en_revision, x.cuenta.saldo], [base.cuenta.vencido, await suma(base.cuenta.saldo_en_revision, saldoA), v.cuenta.saldo]);
  assert.equal(x.alertaVencido, null, 'sin «Saldo vencido con el laboratorio»');
  assert.deepEqual([x.alertaSaldo.titulo, x.alertaSaldo.importe, x.alertaSaldo.saldo_en_revision], ['Saldo pendiente con el laboratorio', x.cuenta.saldo, x.cuenta.saldo_en_revision]);
  const fila = x.ordenes[cargoA.orden];
  assert.deepEqual([fila.estado_externo, fila.saldo, fila.saldo_en_revision], ['cancelada', saldoA, true]);

  // Caso negativo: un vencido normal junto a lo por decidir sigue contando y dispara la alerta, solo por su importe.
  const b = await capturarOrden(http, S.recepcion, {customerCode: cli.code, patient: 'Paciente AUD-73 B · SINTÉTICO'});
  await aprobarOrden(http, S.coordinador, b.orderId);
  const cargoB = await cargoDe(b.orderId);
  await atrasar(cargoB.id);
  const y = await leer([cargoA.folio, cargoA.orden, cargoB.folio, cargoB.orden]);
  await cuadra(y, 'vencido normal y por decidir');
  assert.deepEqual([y.ficha.vencido, y.ficha.cargos_vencidos, y.ficha.por_decidir, y.ficha.estado_cobro], [cargoB.importe, 1, x.ficha.por_decidir, 'vencido']);
  assert.deepEqual([y.alertaVencido?.importe, y.alertaVencido?.detalle], [cargoB.importe, '1 cargo(s) vencido(s)'], 'la alerta cuenta B y no A');
  assert.deepEqual([y.cargos[cargoA.folio].estado, y.cargos[cargoB.folio].estado], ['por_decidir', 'vencido']);
  assert.deepEqual([y.cuenta.saldo_en_revision, y.ordenes[cargoB.orden].saldo_en_revision, y.ordenes[cargoA.orden].saldo_en_revision],
    [x.cuenta.saldo_en_revision, false, true]);

  // AUD-69: cobranza decide «se cobra» sobre A: desde ahora es un vencido más en Dentistas y deja de estar en revisión en el portal.
  await seCobra(http, S.finanzas, cli.id, cargoA.id, 'Prueba AUD-73: se cobra · SINTÉTICO');
  const z = await leer([cargoA.folio, cargoA.orden]);
  await cuadra(z, 'se cobra');
  assert.deepEqual([z.ficha.vencido, z.ficha.cargos_vencidos, z.ficha.por_decidir], [await suma(cargoB.importe, saldoA), 2, base.ficha.por_decidir]);
  assert.deepEqual([z.cargos[cargoA.folio].estado, z.ordenes[cargoA.orden].saldo_en_revision, z.cuenta.saldo_en_revision], ['vencido', false, base.cuenta.saldo_en_revision]);
  assert.equal(z.alertaVencido?.importe, await suma(cargoB.importe, saldoA), 'la alerta lo vuelve a contar');
  assert.deepEqual([z.resumen.vencido, z.resumen.vencido_por_decidir.monto], [await suma(y.resumen.vencido, saldoA), v.resumen.vencido_por_decidir.monto]);
});

test('AUD-73: lo por decidir y lo «en revisión» son información económica: sin permiso de economía no salen del servidor', async () => {
  // Una cancelada por decidir (con un pago aplicado) de la misma clínica: hay qué ocultar.
  const d = await capturarOrden(http, S.recepcion, {customerCode: cli.code, patient: 'Paciente AUD-73 permisos · SINTÉTICO'});
  await aprobarOrden(http, S.coordinador, d.orderId);
  const cargo = await cargoDe(d.orderId);
  await pagar(http, S.finanzas, cli.id, cargo.id, '100.00');
  assert.equal((await cancelar(http, S.admin, d.orderId, 'Prueba AUD-73: permisos · SINTÉTICO')).credit_note, null);
  const pd = await menos(cargo.importe, '100.00');

  // Control positivo: con economía (Dirección) se ve aparte y «en revisión» aunque el cargo aún no venza (días de crédito por
  // defecto). Por clínica, lo por decidir es todo su saldo, vencido o no, y su cargo tiene el estado «por_decidir»; en todo el
  // laboratorio solo va aparte su parte vencida, que no cambia. Todas las cifras cuadran con el oráculo.
  const con = await leer([cargo.folio, cargo.orden]);
  const vigente = (await uno('SELECT due_date>=(clock_timestamp() AT TIME ZONE $2)::date AS v FROM charges WHERE laboratory_id=$1 AND id=$3', [lab, tz, cargo.id])).v;
  assert.equal(vigente, true, 'el cargo de la cancelada aún no vence');
  const orc = await cuadra(con, 'por decidir sin vencer');
  assert.equal(orc.cli_por_decidir, pd, 'por clínica, lo por decidir es todo su saldo, aunque no haya vencido');
  assert.deepEqual([con.cargos[cargo.folio].estado, con.ordenes[cargo.orden].saldo_en_revision], ['por_decidir', true]);

  // Atención a clientes (dentistas.leer sin economía): ni importes ni la marca de la orden.
  const ficha = ok(await http.get(S.recepcion, `/api/v1/dentistas/clientes/${cli.id}`));
  assert.deepEqual(ficha.economia, {visible: false});
  const dir = ok(await http.get(S.recepcion, `/api/v1/dentistas/clientes?tipo=todos&q=${encodeURIComponent(cli.code)}`)).items.find(i => i.id === cli.id);
  assert.deepEqual(dir.economia, {visible: false});
  const resumen = ok(await http.get(S.recepcion, '/api/v1/dentistas/resumen'));
  assert.deepEqual(resumen.economia, {visible: false});
  const portal = ok(await http.get(S.recepcion, `/api/v1/dentistas/clientes/${cli.id}/portal`));
  assert.deepEqual([portal.ve.estado_cuenta, portal.cuenta_visible, portal.cuenta], [true, false, null]);
  const fila = portal.ordenes.find(o => o.folio === cargo.orden);
  assert.ok(fila && !('saldo_en_revision' in fila) && !('saldo' in fila), 'la orden sin saldo ni marca');
  assert.ok(!portal.alertas.some(a => 'saldo_en_revision' in a || ['vencido', 'saldo'].includes(a.tipo)), 'sin alertas de saldo');
  for (const url of ['/api/v1/dentistas/estado-cuenta', `/api/v1/dentistas/estado-cuenta/clientes/${cli.id}`]) {
    assert.equal((await http.get(S.recepcion, url)).status, 403, url);
  }

  // La clínica sin «Estado de cuenta» en su portal: tampoco a quien tiene economía.
  await configurarPortal(['ordenes', 'historial', 'alertas']);
  try {
    const sinVista = ok(await http.get(S.direccion, `/api/v1/dentistas/clientes/${cli.id}/portal`));
    assert.deepEqual([sinVista.ve.estado_cuenta, sinVista.cuenta_visible, sinVista.cuenta], [false, false, null]);
    const o = sinVista.ordenes.find(x => x.folio === cargo.orden);
    assert.ok(o && !('saldo_en_revision' in o), 'sin la vista, la orden no trae la marca');
    assert.ok(!sinVista.alertas.some(a => ['vencido', 'saldo'].includes(a.tipo)));
  } finally {await configurarPortal(VISTAS);}
});
