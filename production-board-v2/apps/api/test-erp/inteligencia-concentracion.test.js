import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {owner, sesion, nuevaApp, cliente, config} from './helpers.js';

// Concentración top 5 con un cliente de ingreso neto negativo (R2 de la revisión de la etapa 3). El ingreso cargado neto
// resta cada nota de crédito en su propia fecha (H-15; AUD-25), así que una nota del periodo sobre un cargo de un periodo
// anterior deja al cliente con neto negativo. La concentración solo cuenta a los clientes con neto positivo: el negativo no
// entra al top ni al denominador (antes la llevaba por encima de 100 %) y la cobertura lo nombra aparte. Las órdenes
// canceladas antes de producción no cuentan en ningún periodo (R-194, AUD-25) y las canceladas en producción sí (AUD-37): el
// oráculo hace lo mismo.
let app, http;
const S = {};
const lab = config.labId;
const tz = config.laboratoryTimezone;
const PERIODO = '30d';
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['admin', 'finanzas']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await owner.end();});

const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const uno = async (sql, args) => (await owner.query(sql, args)).rows[0];
const concentracion = async () => {
  const d = ok(await http.get(S.admin, `/api/v1/inteligencia/clientes?periodo=${PERIODO}`));
  return {kpi: d.kpis.find(k => k.id === 'clientes.concentracion_top5'), periodo: d.periodo};
};
const RE_COBERTURA = /^(\d+) cliente\(s\) con ingreso cargado neto positivo en el periodo \(cargos menos notas de crédito\)(?: · fuera del cálculo: (\d+) cliente\(s\) con neto negativo \(notas de crédito sobre cargos de periodos anteriores\))?$/;
const cobertura = k => {
  const m = RE_COBERTURA.exec(k.cobertura ?? '');
  assert.ok(m, `cobertura inesperada: ${k.cobertura}`);
  return {positivos: Number(m[1]), negativos: Number(m[2] ?? 0)};
};
// Neto del periodo por cliente, calculado aquí sin el código de Inteligencia: cargos emitidos desde `desde` (fecha del
// laboratorio) menos notas de crédito registradas desde el inicio de ese día, atribuidas al cliente de su cargo, sin los
// cargos de órdenes canceladas antes de producción (sin unidades) ni sus notas; más lo decidido «se cobra» desde ese día menos
// sus reversiones desde ese día (AUD-71, AUD-81); y, con la «se cobra» vigente en el instante del movimiento (después de decidirla
// y antes de revertirla), menos cada nota de crédito del cargo registrada desde ese día y más cada reverso de pago desde ese día
// por lo que ese pago había aplicado al cargo hasta la decisión (AUD-83, la definición de dominio/ingreso-neto.js).
const SIN_CANCELADA = `NOT EXISTS(SELECT 1 FROM order_admin oa WHERE oa.laboratory_id=ch.laboratory_id AND oa.order_id=ch.order_id AND oa.cancelled_at IS NOT NULL
  AND NOT EXISTS(SELECT 1 FROM production_units pu WHERE pu.laboratory_id=oa.laboratory_id AND pu.order_id=oa.order_id))`;
const NETOS = `SELECT customer_id,sum(importe) AS s FROM (
    SELECT ch.customer_id,ch.amount AS importe FROM charges ch WHERE ch.laboratory_id=$1 AND ch.issued_on>=$2::date AND ${SIN_CANCELADA}
    UNION ALL SELECT ch.customer_id,-x.amount FROM charge_credits x JOIN charges ch ON (ch.laboratory_id,ch.id)=(x.laboratory_id,x.charge_id)
      WHERE x.laboratory_id=$1 AND x.created_at>=($2::date::timestamp AT TIME ZONE $3) AND ${SIN_CANCELADA}
    UNION ALL SELECT ch.customer_id,d.amount FROM collection_decisions d JOIN charges ch ON (ch.laboratory_id,ch.id)=(d.laboratory_id,d.charge_id)
      WHERE d.laboratory_id=$1 AND d.decision='se_cobra' AND d.decided_at>=($2::date::timestamp AT TIME ZONE $3)
    UNION ALL SELECT ch.customer_id,-d.amount FROM collection_decision_reversals r JOIN collection_decisions d ON (d.laboratory_id,d.id)=(r.laboratory_id,r.decision_id)
      JOIN charges ch ON (ch.laboratory_id,ch.id)=(d.laboratory_id,d.charge_id) WHERE r.laboratory_id=$1 AND r.reversed_at>=($2::date::timestamp AT TIME ZONE $3)
    UNION ALL SELECT ch.customer_id,-x.amount FROM charge_credits x JOIN collection_decisions d ON (d.laboratory_id,d.charge_id)=(x.laboratory_id,x.charge_id)
      JOIN charges ch ON (ch.laboratory_id,ch.id)=(x.laboratory_id,x.charge_id)
      WHERE x.laboratory_id=$1 AND d.decision='se_cobra' AND x.created_at>d.decided_at AND x.created_at>=($2::date::timestamp AT TIME ZONE $3)
        AND NOT EXISTS(SELECT 1 FROM collection_decision_reversals r WHERE r.laboratory_id=d.laboratory_id AND r.decision_id=d.id AND r.reversed_at<=x.created_at)
    UNION ALL SELECT ch.customer_id,least(-a.amount,pre.s) FROM payment_applications a JOIN payments p ON (p.laboratory_id,p.id)=(a.laboratory_id,a.payment_id)
      JOIN collection_decisions d ON (d.laboratory_id,d.charge_id)=(a.laboratory_id,a.charge_id) JOIN charges ch ON (ch.laboratory_id,ch.id)=(a.laboratory_id,a.charge_id)
      CROSS JOIN LATERAL (SELECT coalesce(sum(a0.amount),0) AS s FROM payment_applications a0 WHERE a0.laboratory_id=a.laboratory_id AND a0.payment_id=a.payment_id
        AND a0.charge_id=a.charge_id AND a0.created_at<=d.decided_at) pre
      WHERE a.laboratory_id=$1 AND a.amount<0 AND p.reversed_at IS NOT NULL AND p.reversed_at>=($2::date::timestamp AT TIME ZONE $3) AND pre.s>0
        AND d.decision='se_cobra' AND a.created_at>d.decided_at
        AND NOT EXISTS(SELECT 1 FROM collection_decision_reversals r WHERE r.laboratory_id=d.laboratory_id AND r.decision_id=d.id AND r.reversed_at<=a.created_at)) m
  GROUP BY customer_id`;

test('una nota del periodo sobre un cargo anterior: el cliente queda con neto negativo y la concentración no lo cuenta ni pasa de 100 %', async () => {
  const antes = await concentracion();
  const {desde} = antes.periodo;
  assert.ok(antes.kpi.valor !== null, `la semilla tiene ingreso cargado en el periodo: ${JSON.stringify(antes.kpi)}`);
  const c0 = cobertura(antes.kpi);

  // Un cliente sin cargos ni notas en el periodo, con un cargo anterior con saldo que no es de una orden cancelada antes de
  // producción (la nota sobre ella no cuenta): la nota (hasta 1000.00) lo deja en negativo.
  const elegido = await uno(`SELECT ch.id,ch.customer_id,least(ch.amount
      -coalesce((SELECT sum(a.amount) FROM payment_applications a WHERE a.laboratory_id=ch.laboratory_id AND a.charge_id=ch.id),0)
      -coalesce((SELECT sum(x.amount) FROM charge_credits x WHERE x.laboratory_id=ch.laboratory_id AND x.charge_id=ch.id),0),1000)::numeric(14,2)::text AS nota
    FROM charges ch WHERE ch.laboratory_id=$1 AND ch.issued_on<$2::date AND ${SIN_CANCELADA}
      AND NOT EXISTS(SELECT 1 FROM charges o WHERE o.laboratory_id=ch.laboratory_id AND o.customer_id=ch.customer_id AND o.issued_on>=$2::date)
      AND NOT EXISTS(SELECT 1 FROM charge_credits x JOIN charges o ON (o.laboratory_id,o.id)=(x.laboratory_id,x.charge_id)
        WHERE x.laboratory_id=ch.laboratory_id AND o.customer_id=ch.customer_id AND x.created_at>=($2::date::timestamp AT TIME ZONE $3))
    ORDER BY 3 DESC,ch.charge_number LIMIT 1`, [lab, desde, tz]);
  assert.ok(elegido && Number(elegido.nota) > 0, 'la semilla tiene un cliente sin movimientos en el periodo y con un cargo anterior con saldo');
  const cuenta = ok(await http.get(S.finanzas, `/api/v1/finanzas/cuentas/${elegido.customer_id}`));
  ok(await http.post(S.finanzas, '/api/v1/finanzas/notas-credito', {charge_id: elegido.id, amount: elegido.nota,
    reason: 'Prueba R2: nota del periodo sobre un cargo de un periodo anterior', expected_account_revision: cuenta.revision}), 201);
  const neto = await uno(`SELECT s::numeric(14,2)::text AS s FROM (${NETOS}) t WHERE customer_id=$4`, [lab, desde, tz, elegido.customer_id]);
  assert.equal(neto.s, `-${elegido.nota}`, 'el cliente queda con ingreso neto negativo en el periodo');

  const despues = await concentracion();
  const c1 = cobertura(despues.kpi);
  assert.ok(Number(despues.kpi.valor) <= 100, `la concentración no pasa de 100 %: ${despues.kpi.valor}`);
  assert.equal(despues.kpi.valor, antes.kpi.valor, 'un cliente con neto negativo no cambia la concentración de los clientes con neto positivo');
  assert.equal(c1.positivos, c0.positivos, 'el cliente con neto negativo no se cuenta como cliente con ingreso cargado');
  assert.equal(c1.negativos, c0.negativos + 1, 'la cobertura lo nombra aparte');

  // El valor es el top 5 de los netos positivos sobre la suma de los netos positivos, sin los negativos.
  const esperado = await uno(`WITH t AS (${NETOS}), k AS (SELECT s,row_number() OVER (ORDER BY s DESC,customer_id) AS rn FROM t WHERE s>0)
    SELECT round(100*coalesce(sum(s) FILTER (WHERE rn<=5),0)/sum(s),1)::text AS v,count(*)::int AS n,(SELECT count(*) FROM t WHERE s<0)::int AS negativos FROM k`, [lab, desde, tz]);
  assert.deepEqual([despues.kpi.valor, c1.positivos, c1.negativos], [esperado.v, esperado.n, esperado.negativos]);

  // La tabla de hechos cuadra con el indicador: una fila por cliente con neto positivo, ninguna participación negativa y sin
  // el cliente de neto negativo. Una participación muy pequeña redondea a 0.0 con un decimal: se exige que no sea negativa.
  const nombre = (await uno('SELECT display_name FROM customers WHERE laboratory_id=$1 AND id=$2', [lab, elegido.customer_id])).display_name;
  const hechos = ok(await http.get(S.admin, `/api/v1/inteligencia/hechos?kpi=clientes.concentracion_top5&periodo=${PERIODO}`));
  assert.equal(hechos.filas.length, c1.positivos, 'una fila por cliente con neto positivo');
  assert.ok(!hechos.filas.some(f => f.cliente === nombre), 'el cliente con neto negativo no aparece en la tabla');
  assert.ok(hechos.filas.every(f => Number(f.cargado) > 0 && Number(f.participacion) >= 0), JSON.stringify(hechos.filas));
});
