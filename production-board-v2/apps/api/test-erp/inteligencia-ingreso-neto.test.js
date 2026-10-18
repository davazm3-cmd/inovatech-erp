import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {owner, sesion, nuevaApp, cliente, capturarOrden, config} from './helpers.js';

// H-15 (REQ-08, FUN-02; auditoría del 2026-10-06): los ingresos de Inteligencia son netos de notas de crédito, con el mismo
// criterio del KPI «ingreso cargado». Desde AUD-25 (decisión de David del 2026-10-06) es el cálculo único de ingreso neto
// (dominio/ingreso-neto.js): cargos por fecha de emisión, notas en su propia fecha y las órdenes canceladas antes de
// producción fuera de todos los periodos (R-194), ni su cargo ni sus notas, mostradas aparte como «canceladas» (la cancelada en
// producción cuenta, AUD-37: ingreso-neto-periodos.test.js e ingreso-canceladas.test.js). Una orden aprobada y cancelada antes
// de producción en el mismo periodo (D28: nota de crédito automática por el total) deja por sede, por línea, top de clientes,
// concentración, DSO, cargado mensual y los hechos del indicador como estaban, cuadrados con el KPI, y suma una a
// «canceladas». El cruce de periodos (aprobar en uno y cancelar en el siguiente) está en ingreso-neto-periodos.test.js.
let app, http, configuracionPrecioPrevia;
const S = {};
const lab = config.labId;
const PERIODO = '30d';
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'recepcion', 'finanzas']) S[u] = await sesion(u);
  // Este caso usa el 7.25 % de Convenio de la semilla; la base compartida puede conservar otro ajuste.
  const ruta = '/api/v1/configuracion/ajustes/comercial.precios';
  const actual = await http.get(S.admin, ruta);
  assert.equal(actual.status, 200, JSON.stringify(actual.body));
  if (actual.body.payload.precio_por_segmento !== true) {
    configuracionPrecioPrevia = actual.body.payload;
    const r = await http.post(S.admin, ruta, {expected_revision: actual.body.revision,
      payload: {...actual.body.payload, precio_por_segmento: true}, reason: 'Precondición de ingreso neto SINTÉTICA'});
    assert.equal(r.status, 200, JSON.stringify(r.body));
  }
});
after(async () => {
  try {
    if (configuracionPrecioPrevia) {
      const ruta = '/api/v1/configuracion/ajustes/comercial.precios';
      const actual = await http.get(S.admin, ruta);
      assert.equal(actual.status, 200, JSON.stringify(actual.body));
      const r = await http.post(S.admin, ruta, {expected_revision: actual.body.revision,
        payload: configuracionPrecioPrevia, reason: 'Restaurar precio previo tras prueba SINTÉTICA'});
      assert.equal(r.status, 200, JSON.stringify(r.body));
    }
  } finally {await app.close(); await owner.end();}
});

const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const kpi = (d, id) => d.kpis.find(k => k.id === id);
const uno = async (sql, args) => (await owner.query(sql, args)).rows[0];
const suma = async valores => (await uno('SELECT coalesce(sum(x::numeric),0)::numeric(14,2)::text AS s FROM unnest($1::text[]) x', [valores])).s;
const mas = async (a, b) => (await uno('SELECT ($1::numeric+$2::numeric)::numeric(14,2)::text AS s', [a, b])).s;
const porId = filas => Object.fromEntries(filas.map(f => [f.id, f.ingreso]));

// Todo lo que muestra Inteligencia del ingreso del periodo, leído con permiso de economía.
async function leer(customerId) {
  const rent = ok(await http.get(S.admin, `/api/v1/inteligencia/rentabilidad?periodo=${PERIODO}`));
  const cli = ok(await http.get(S.admin, `/api/v1/inteligencia/clientes?periodo=${PERIODO}`));
  const fin = ok(await http.get(S.admin, `/api/v1/inteligencia/finanzas?periodo=${PERIODO}`));
  const conc = ok(await http.get(S.admin, `/api/v1/inteligencia/hechos?kpi=clientes.concentracion_top5&periodo=${PERIODO}`));
  const dso = ok(await http.get(S.admin, `/api/v1/inteligencia/hechos?kpi=finanzas.dso&periodo=${PERIODO}`));
  const hechos = ok(await http.get(S.admin, `/api/v1/inteligencia/hechos?kpi=rentabilidad.ingreso_cargado&periodo=${PERIODO}`));
  const nombre = (await uno('SELECT display_name FROM customers WHERE laboratory_id=$1 AND id=$2', [lab, customerId])).display_name;
  const k = kpi(rent, 'rentabilidad.ingreso_cargado');
  return {
    kpi: k.valor, cobertura: k.cobertura, sede: porId(rent.por_sede), linea: porId(rent.por_linea),
    sumaSede: await suma(rent.por_sede.map(f => f.ingreso)), sumaLinea: await suma(rent.por_linea.map(f => f.ingreso)),
    top: cli.top.find(x => x.id === customerId)?.ingreso_cargado ?? null, concentracion: kpi(cli, 'clientes.concentracion_top5'),
    concFilas: conc.filas, concNombre: nombre, dso: kpi(fin, 'finanzas.dso'), dsoFilas: dso.filas,
    mes: fin.mensual.find(m => m.en_curso).cargado, canceladas: rent.canceladas, enProduccion: rent.canceladas_en_produccion, hechos: hechos.filas,
  };
}

test('cancelar una orden antes de producción: por sede, por línea, top de clientes, concentración, DSO y cargado mensual cuadran con el KPI', async () => {
  const perfil = await uno("SELECT customer_id,site_id FROM customer_profiles WHERE laboratory_id=$1 AND code='CLN-007'", [lab]);
  const sede = (await uno('SELECT code FROM sites WHERE laboratory_id=$1 AND id=$2', [lab, perfil.site_id])).code;
  const antes = await leer(perfil.customer_id);
  assert.equal(antes.sumaSede, antes.kpi, 'por sede suma el KPI');

  // Corona de zirconio para CLN-007 (Convenio, 7.25 %): 2400 × 0.9275 = 2226.00, con la sede del cliente.
  const {orderId} = await capturarOrden(http, S.recepcion, {customerCode: 'CLN-007', variant: 'Corona de zirconio · EJEMPLO'});
  const cot = ok(await http.get(S.admin, `/api/v1/tablero/ordenes/${orderId}/cotizacion`));
  let d = ok(await http.get(S.admin, `/api/v1/tablero/ordenes/${orderId}`));
  const ap = ok(await http.post(S.admin, `/api/v1/tablero/ordenes/${orderId}/aprobacion`, {expected_revision: d.revision, priority: 'normal',
    committed_due_date: cot.suggested_committed_due_date, site_id: perfil.site_id}));
  assert.equal(ap.amount, '2226.00');
  const linea = cot.routes[0].line_code;
  assert.ok(linea, 'el trabajo tiene línea de producción en el catálogo');

  const aprobada = await leer(perfil.customer_id);
  const folio = (await uno('SELECT folio FROM order_admin WHERE laboratory_id=$1 AND order_id=$2', [lab, orderId])).folio;
  assert.ok(aprobada.hechos.some(f => f.orden === folio && f.tipo === 'Cargo de orden'), 'el cargo de la orden vigente está en los hechos del indicador');
  assert.equal(aprobada.kpi, await mas(antes.kpi, '2226.00'));
  assert.equal(aprobada.sumaSede, aprobada.kpi, 'por sede suma el KPI');
  assert.equal(aprobada.sede[sede], await mas(antes.sede[sede] ?? '0', '2226.00'));
  assert.equal(aprobada.linea[linea], await mas(antes.linea[linea] ?? '0', '2226.00'));
  const ingresoClienteEsperado = await mas(antes.top ?? '0', '2226.00');
  assert.equal(aprobada.top, ingresoClienteEsperado);
  assert.ok(aprobada.concFilas.some(f => f.cliente === aprobada.concNombre && f.cargado === ingresoClienteEsperado));
  assert.equal(aprobada.mes, await mas(antes.mes, '2226.00'));

  // Cancelación antes de producción: D28 deja el saldo en cero con una nota de crédito por el total.
  d = ok(await http.get(S.admin, `/api/v1/tablero/ordenes/${orderId}`));
  const can = ok(await http.post(S.admin, `/api/v1/tablero/ordenes/${orderId}/cancelacion`, {expected_revision: d.revision, reason: 'Prueba H-15: cancelada antes de producción'}));
  assert.deepEqual(can.credit_note?.amount, '2226.00');

  const despues = await leer(perfil.customer_id);
  assert.equal(despues.kpi, antes.kpi, 'el KPI vuelve a su valor');
  // AUD-25: la cancelada sale del indicador (ni su cargo ni su nota se cuentan) y se muestra aparte.
  assert.equal(despues.cobertura, antes.cobertura, 'mismos cargos y notas de crédito que antes de la orden');
  assert.ok(!despues.hechos.some(f => f.orden === folio), 'ni el cargo ni la nota automática de la cancelada están en los hechos');
  assert.deepEqual(despues.canceladas, {ordenes: antes.canceladas.ordenes + 1, importe: await mas(antes.canceladas.importe, '2226.00'),
    notas_credito: await mas(antes.canceladas.notas_credito, '2226.00')}, 'canceladas del periodo');
  assert.deepEqual(despues.enProduccion, antes.enProduccion, 'no llegó a producción: no es una cancelada en producción (AUD-37)');
  assert.equal(despues.sumaSede, despues.kpi, 'por sede suma el KPI');
  assert.equal(despues.sede[sede], await mas(antes.sede[sede] ?? '0', '0'), 'por sede, sin el importe de la cancelada');
  assert.equal(despues.linea[linea], await mas(antes.linea[linea] ?? '0', '0'), 'por línea, sin el importe de la cancelada');
  for (const [id, v] of Object.entries(antes.linea)) assert.equal(despues.linea[id], v, `línea ${id}`);
  for (const [id, v] of Object.entries(antes.sede)) assert.equal(despues.sede[id], v, `sede ${id}`);
  assert.equal(despues.sumaLinea, antes.sumaLinea, 'por línea suma lo mismo que antes de la orden');
  // Sin otras órdenes en el periodo el cliente sale del top (ot_periodo 0 y cargado 0): ausente equivale a 0.00 (depende de la fecha de la semilla).
  assert.equal(despues.top ?? '0.00', antes.top ?? '0.00', 'la cancelación deja el ingreso previo del cliente');
  assert.equal(despues.concentracion.valor, antes.concentracion.valor, 'concentración');
  assert.equal(despues.concentracion.cobertura, antes.concentracion.cobertura);
  assert.deepEqual(despues.concFilas.find(f => f.cliente === despues.concNombre),
    antes.concFilas.find(f => f.cliente === antes.concNombre), 'la concentración vuelve a su estado previo');
  assert.equal(despues.dso.valor, antes.dso.valor, 'DSO');
  assert.deepEqual(despues.dsoFilas.find(f => f.concepto.startsWith('Ingreso cargado')), antes.dsoFilas.find(f => f.concepto.startsWith('Ingreso cargado')));
  assert.equal(despues.mes, antes.mes, 'cargado del mes en curso');
});

test('clientes inactivos: el histórico es cargos menos notas de crédito (sin canceladas antes de producción); una nota lo reduce sin volver activo al cliente', async () => {
  const leerInactivos = async () => {
    const base = ok(await http.get(S.admin, '/api/v1/inteligencia/alertas/clientes_inactivos'));
    const items = [];
    for (const rg of base.rangos) items.push(...ok(await http.get(S.admin, `/api/v1/inteligencia/alertas/clientes_inactivos?rango=${encodeURIComponent(rg.id)}`)).items);
    return items;
  };
  const items = await leerInactivos();
  assert.ok(items.length > 0, 'la semilla tiene clientes sin órdenes recientes');
  // Un cliente inactivo con un cargo de orden con saldo.
  let elegido = null;
  for (const it of items) {
    const cargo = await uno(`SELECT ch.id,ch.amount-coalesce((SELECT sum(a.amount) FROM payment_applications a WHERE a.laboratory_id=ch.laboratory_id AND a.charge_id=ch.id),0)
        -coalesce((SELECT sum(x.amount) FROM charge_credits x WHERE x.laboratory_id=ch.laboratory_id AND x.charge_id=ch.id),0) AS saldo
      FROM charges ch WHERE ch.laboratory_id=$1 AND ch.customer_id=$2 AND ch.kind='orden' ORDER BY 2 DESC LIMIT 1`, [lab, it.id]);
    if (cargo && Number(cargo.saldo) >= 10) {elegido = {it, cargo}; break;}
  }
  assert.ok(elegido, 'un cliente inactivo con saldo');
  // Oráculo: cargos del cliente menos sus notas de crédito, sin los de órdenes canceladas antes de producción (AUD-25; la
  // cancelada en producción, con unidades, cuenta: AUD-37).
  const vigente = alias => `NOT EXISTS(SELECT 1 FROM order_admin oa WHERE oa.laboratory_id=${alias}.laboratory_id AND oa.order_id=${alias}.order_id AND oa.cancelled_at IS NOT NULL
    AND NOT EXISTS(SELECT 1 FROM production_units pu WHERE pu.laboratory_id=oa.laboratory_id AND pu.order_id=oa.order_id))`;
  const esperado = async id => (await uno(`SELECT (coalesce(sum(ch.amount),0)-coalesce((SELECT sum(x.amount) FROM charge_credits x JOIN charges c2 ON (c2.laboratory_id,c2.id)=(x.laboratory_id,x.charge_id)
    WHERE x.laboratory_id=$1 AND c2.customer_id=$2 AND ${vigente('c2')}),0))::numeric(14,2)::text AS v FROM charges ch WHERE ch.laboratory_id=$1 AND ch.customer_id=$2
    AND ${vigente('ch')}`, [lab, id])).v;
  assert.equal(elegido.it.historico, await esperado(elegido.it.id));

  const cuenta = ok(await http.get(S.finanzas, `/api/v1/finanzas/cuentas/${elegido.it.id}`));
  ok(await http.post(S.finanzas, '/api/v1/finanzas/notas-credito', {charge_id: elegido.cargo.id, amount: '10.00', reason: 'Prueba H-15: histórico neto',
    expected_account_revision: cuenta.revision}), 201);
  const despues = (await leerInactivos()).find(x => x.id === elegido.it.id);
  assert.ok(despues, 'una nota de crédito no vuelve activo al cliente');
  assert.equal(despues.historico, (await uno('SELECT ($1::numeric-10)::numeric(14,2)::text AS v', [elegido.it.historico])).v);
  assert.equal(despues.historico, await esperado(elegido.it.id));
});
