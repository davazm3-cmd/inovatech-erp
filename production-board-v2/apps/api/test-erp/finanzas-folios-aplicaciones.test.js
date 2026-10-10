import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, sesion, nuevaApp, cliente, config, USERS} from './helpers.js';
import {operacion} from '../src/semillas/_util.js';

// AUD-15 (decisión de David del 2026-10-06; hallazgo H-56): «las notas de crédito de CxC llevan un prefijo propio» (073: «NCR-»,
// distinto del «NC-» de las no conformidades de Calidad; los folios ya emitidos no cambian) y «se aceptan los huecos en folios
// internos, que no son fiscales». H-88 (riesgo de la auditoría del 2026-10-06): la base repite la coherencia de las aplicaciones de
// CxC, como CxP (034): el pago y el cargo son del mismo cliente y un pago reversado no conserva aplicaciones. Sobre PostgreSQL real:
// la nota con el comando real; las aplicaciones incoherentes se escriben con SQL de dueño (como lo haría un error futuro del código)
// y se comprueban con SET CONSTRAINTS ALL IMMEDIATE, siempre dentro de una transacción que se revierte.
let app, http;
const S = {};
const lab = config.labId;
before(async () => {
  app = await nuevaApp();
  http = cliente(app);
  for (const u of ['finanzas']) S[u] = await sesion(u);
});
after(async () => {await app.close(); await owner.end();});

const ok = (r, status = 200) => {assert.equal(r.status, status, JSON.stringify(r.body)); return r.body;};
const uno = async (sql, args = []) => (await owner.query(sql, args)).rows[0];
const clienteDe = async code => (await uno('SELECT customer_id FROM customer_profiles WHERE laboratory_id=$1 AND code=$2', [lab, code])).customer_id;
// Cargo con saldo de un cliente de ejemplo (la semilla de Finanzas y las órdenes de ejemplo los crean).
const cargoConSaldo = customerId => uno(`SELECT ch.id,ch.folio,ch.customer_id FROM charges ch WHERE ch.laboratory_id=$1 AND ch.customer_id=$2
  AND ch.amount-coalesce((SELECT sum(a.amount) FROM payment_applications a WHERE a.laboratory_id=ch.laboratory_id AND a.charge_id=ch.id),0)
   -coalesce((SELECT sum(x.amount) FROM charge_credits x WHERE x.laboratory_id=ch.laboratory_id AND x.charge_id=ch.id),0)>=1 ORDER BY ch.charge_number LIMIT 1`, [lab, customerId]);

test('AUD-15: la nota de crédito de CxC lleva el folio NCR-, los folios emitidos no cambian y los huecos se aceptan', async () => {
  const cliente = await clienteDe('CLN-001');
  const cargo = await cargoConSaldo(cliente);
  assert.ok(cargo, 'la semilla tiene un cargo con saldo de CLN-001');
  const cuenta = ok(await http.get(S.finanzas, `/api/v1/finanzas/cuentas/${cliente}`));
  const nota = ok(await http.post(S.finanzas, '/api/v1/finanzas/notas-credito', {charge_id: cargo.id, amount: '0.50', reason: 'Prueba AUD-15 · SINTÉTICO',
    expected_account_revision: cuenta.revision}), 201);
  assert.match(nota.folio, /^NCR-\d{5}$/);
  assert.ok(!/^NC-/.test(nota.folio), 'distinto del prefijo de las no conformidades de Calidad');
  // Un folio NC- emitido antes de 073 no cambia (las notas son inmutables: immutable_charge_credit).
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    await assert.rejects(c.query("UPDATE charge_credits SET folio='NC-'||substr(folio,5) WHERE laboratory_id=$1 AND folio=$2", [lab, nota.folio]));
  } finally {await c.query('ROLLBACK'); c.release();}
  // La función del folio de 024 quedó con el prefijo propio (073); las no conformidades de Calidad conservan «NC-» (flujo.test.js).
  assert.match((await uno("SELECT pg_get_functiondef('public.credit_folio()'::regprocedure) AS f")).f, /'NCR-'/);
  // Huecos aceptados: un rechazo consume un número de la secuencia y el siguiente folio lo salta (no son fiscales).
  const antes = Number((await uno('SELECT max(credit_number) AS n FROM charge_credits WHERE laboratory_id=$1', [lab])).n);
  const c2 = await owner.connect();
  try {
    await c2.query('BEGIN');
    const op = await operacion(c2, config, {actor: USERS.finanzas, command: 'registrarNotaCredito'});
    await c2.query('INSERT INTO charge_credits(laboratory_id,id,charge_id,amount,reason,created_by,operation_id) VALUES($1,$2,$3,0.01,$4,$5,$6)',
      [lab, randomUUID(), cargo.id, 'Rechazada · SINTÉTICO', USERS.finanzas, op]);
  } finally {await c2.query('ROLLBACK'); c2.release();}
  const otra = ok(await http.post(S.finanzas, '/api/v1/finanzas/notas-credito', {charge_id: cargo.id, amount: '0.50', reason: 'Prueba AUD-15 (2) · SINTÉTICO',
    expected_account_revision: ok(await http.get(S.finanzas, `/api/v1/finanzas/cuentas/${cliente}`)).revision}), 201);
  assert.ok(Number(otra.folio.slice(4)) > antes + 1, `hueco aceptado: ${otra.folio} después de ${antes}`);
});

// Inserta una aplicación con SQL de dueño y adelanta la comprobación diferida; devuelve el error (o null) y siempre revierte.
// `preparar(c)` crea en la misma transacción el pago que se aplica y devuelve su id.
async function aplicar({preparar, chargeId, amount}) {
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    const paymentId = await preparar(c);
    const op = await operacion(c, config, {actor: USERS.finanzas, command: 'aplicarPago'});
    await c.query('INSERT INTO payment_applications(laboratory_id,id,payment_id,charge_id,amount,applied_by,operation_id) VALUES($1,$2,$3,$4,$5,$6,$7)',
      [lab, randomUUID(), paymentId, chargeId, amount, USERS.finanzas, op]);
    await c.query('SET CONSTRAINTS ALL IMMEDIATE');
    return null;
  } catch (e) {
    return e;
  } finally {await c.query('ROLLBACK'); c.release();}
}
// Pago sin aplicar de un cliente, insertado en la transacción de la prueba (nunca se confirma).
async function pagoEn(c, customerId, amount = '10.00') {
  const op = await operacion(c, config, {actor: USERS.finanzas, command: 'registrarPago'});
  const ctx = (await c.query("SELECT id FROM order_contexts WHERE laboratory_id=$1 AND user_id=$2 AND kind='lab_admin'", [lab, USERS.finanzas])).rows[0].id;
  const id = randomUUID();
  await c.query(`INSERT INTO payments(laboratory_id,id,customer_id,amount,method,received_on,context_id,recorded_by,operation_id)
    VALUES($1,$2,$3,$4,'efectivo',current_date,$5,$6,$7)`, [lab, id, customerId, amount, ctx, USERS.finanzas, op]);
  return id;
}

test('H-88: la base rechaza aplicar el pago de un cliente al cargo de otro y acepta el del mismo cliente', async () => {
  const a = await clienteDe('CLN-001'), b = await clienteDe('CLN-003');
  const cargoB = await cargoConSaldo(b);
  assert.ok(cargoB, 'la semilla tiene un cargo con saldo de CLN-003');
  const ajeno = await aplicar({chargeId: cargoB.id, amount: '1.00', preparar: c => pagoEn(c, a)});
  assert.ok(ajeno, 'la base lo rechaza');
  assert.match(ajeno.message, /SALDO_INVALIDO: el pago y el cargo son de clientes distintos/);
  const propio = await aplicar({chargeId: cargoB.id, amount: '1.00', preparar: c => pagoEn(c, b)});
  assert.equal(propio, null, String(propio));
});

test('H-88: un pago reversado no conserva aplicaciones: la base rechaza una aplicación positiva y acepta el reverso completo', async () => {
  const b = await clienteDe('CLN-003');
  const cargo = await cargoConSaldo(b);
  let pago;
  const reversar = async c => {
    const op = await operacion(c, config, {actor: USERS.finanzas, command: 'reversarPago'});
    await c.query(`UPDATE payments SET reversed_at=clock_timestamp(),reversed_by=$3,reversal_reason='Prueba H-88 · SINTÉTICO',reversal_operation_id=$4
      WHERE laboratory_id=$1 AND id=$2`, [lab, pago, USERS.finanzas, op]);
  };
  const positiva = await aplicar({chargeId: cargo.id, amount: '1.00', preparar: async c => {pago = await pagoEn(c, b); await reversar(c); return pago;}});
  assert.ok(positiva, 'la base lo rechaza');
  assert.match(positiva.message, /SALDO_INVALIDO: el pago está reversado/);
  // El reverso de siempre (aplicación positiva, después su contramovimiento y la marca) sí pasa: el neto del pago reversado es cero.
  const c = await owner.connect();
  try {
    await c.query('BEGIN');
    pago = await pagoEn(c, b);
    for (const amount of ['1.00', '-1.00']) {
      const op = await operacion(c, config, {actor: USERS.finanzas, command: 'aplicarPago'});
      await c.query('INSERT INTO payment_applications(laboratory_id,id,payment_id,charge_id,amount,applied_by,operation_id) VALUES($1,$2,$3,$4,$5,$6,$7)',
        [lab, randomUUID(), pago, cargo.id, amount, USERS.finanzas, op]);
    }
    await reversar(c);
    await c.query('SET CONSTRAINTS ALL IMMEDIATE');
  } finally {await c.query('ROLLBACK'); c.release();}
});
