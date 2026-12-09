import {randomUUID} from 'node:crypto';
import {fail, guarded, labScope} from '../comun.js';

// Dominio de Finanzas (fase 1) sobre el núcleo de cuentas por cobrar de 024. Toda la aritmética de dinero se hace en
// numeric de PostgreSQL y viaja como texto. Fórmulas (no se almacenan, se derivan a la fecha del laboratorio):
//  · saldo del cargo = importe − Σ aplicaciones (con signo) − Σ notas de crédito;
//  · estado del cargo: pagado (saldo 0) · vencido (saldo > 0 y vencimiento < hoy) · corriente;
//  · remanente del pago = importe − Σ aplicaciones (0 si está reversado); estado: aplicado · parcial · sin_aplicar · reversado;
//  · saldo neto de la cuenta = Σ cargos − Σ notas de crédito − Σ pagos + Σ reversos = saldo por cobrar − anticipos.

// CTE con el saldo vigente de cada cargo del laboratorio ($1 = laboratorio).
// P2-1 (David, 2026-12-08): «Solo alguien de Finanzas» emite la nota de crédito, también la que salía sola al cancelar una orden
// antes de producción. Mismos permisos que «se acredita» (AUD-74): cobranza y facturar.
export const puedeEmitirNota = auth => labScope(auth, 'finanzas.cobranza') && labScope(auth, 'finanzas.facturar');
export const SALDOS_CTE = `ap AS (SELECT a.charge_id,sum(a.amount) AS applied FROM payment_applications a WHERE a.laboratory_id=$1 GROUP BY a.charge_id),
 cr AS (SELECT x.charge_id,sum(x.amount) AS credited FROM charge_credits x WHERE x.laboratory_id=$1 GROUP BY x.charge_id),
 saldos AS (SELECT ch.id,ch.folio,ch.charge_number,ch.kind,ch.concept,ch.customer_id,ch.order_id,ch.amount,ch.issued_on,ch.due_date,ch.created_at,ch.created_by,
   coalesce(ap.applied,0) AS applied,coalesce(cr.credited,0) AS credited,ch.amount-coalesce(ap.applied,0)-coalesce(cr.credited,0) AS balance
   FROM charges ch LEFT JOIN ap ON ap.charge_id=ch.id LEFT JOIN cr ON cr.charge_id=ch.id WHERE ch.laboratory_id=$1)`;

// El mismo CTE acotado a los cargos de una orden ($1 = laboratorio, $2 = orden): no agrega todo el laboratorio. Mismo resultado para esa orden.
export const SALDOS_ORDEN_CTE = SALDOS_CTE
  .replace('FROM payment_applications a WHERE a.laboratory_id=$1', 'FROM payment_applications a WHERE a.laboratory_id=$1 AND a.charge_id IN (SELECT o.id FROM charges o WHERE o.laboratory_id=$1 AND o.order_id=$2)')
  .replace('FROM charge_credits x WHERE x.laboratory_id=$1', 'FROM charge_credits x WHERE x.laboratory_id=$1 AND x.charge_id IN (SELECT o.id FROM charges o WHERE o.laboratory_id=$1 AND o.order_id=$2)')
  .replace('LEFT JOIN cr ON cr.charge_id=ch.id WHERE ch.laboratory_id=$1)', 'LEFT JOIN cr ON cr.charge_id=ch.id WHERE ch.laboratory_id=$1 AND ch.order_id=$2)');
if ((SALDOS_ORDEN_CTE.match(/order_id=\$2/g) ?? []).length !== 3) throw new Error('SALDOS_ORDEN_CTE: SALDOS_CTE cambió; actualiza el acotado por orden');

// CTE con lo aplicado y el remanente de cada pago ($1 = laboratorio). Un pago reversado no tiene remanente.
export const PAGOS_CTE = `pa AS (SELECT a.payment_id,sum(a.amount) AS applied FROM payment_applications a WHERE a.laboratory_id=$1 GROUP BY a.payment_id),
 pagos AS (SELECT p.*,coalesce(pa.applied,0) AS applied,CASE WHEN p.reversed_at IS NULL THEN p.amount-coalesce(pa.applied,0) ELSE 0 END AS unapplied
   FROM payments p LEFT JOIN pa ON pa.payment_id=p.id WHERE p.laboratory_id=$1)`;

export const ESTADO_PAGO_SQL = alias => `CASE WHEN ${alias}.reversed_at IS NOT NULL THEN 'reversado' WHEN ${alias}.unapplied=0 THEN 'aplicado'
 WHEN ${alias}.applied>0 THEN 'parcial' ELSE 'sin_aplicar' END`;
// Estado del cargo a la fecha `hoy` (expresión SQL de fecha).
export const ESTADO_CARGO_SQL = (alias, hoy) => `CASE WHEN ${alias}.balance<=0 THEN 'pagado' WHEN ${alias}.due_date<${hoy} THEN 'vencido' ELSE 'corriente' END`;
export const DIAS_VENCIDO_SQL = (alias, hoy) => `CASE WHEN ${alias}.balance<=0 THEN 0 ELSE greatest(${hoy}-${alias}.due_date,0) END`;

// Patrón ILIKE con los comodines del usuario escapados (búsqueda literal).
export function patronBusqueda(q) {
  const t = String(q ?? '').trim();
  return t ? `%${t.replace(/[\\%_]/g, m => `\\${m}`)}%` : null;
}

// Ficha de concurrencia de la cuenta del cliente (customer_account_state). Devuelve la revisión VIGENTE antes de este
// comando: '0' si la cuenta aún no tenía ficha (las lecturas informan '0' en ese caso). Queda bloqueada hasta el commit.
export async function bloquearCuenta(c, config, customerId) {
  const creada = (await c.query('INSERT INTO customer_account_state(laboratory_id,customer_id) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING revision',
    [config.labId, customerId])).rowCount === 1;
  const row = (await c.query('SELECT revision::text AS revision FROM customer_account_state WHERE laboratory_id=$1 AND customer_id=$2 FOR UPDATE',
    [config.labId, customerId])).rows[0];
  return creada ? '0' : row.revision;
}
export async function revisionEsperada(c, config, customerId, expected) {
  const actual = await bloquearCuenta(c, config, customerId);
  if (actual !== expected) fail(409, 'SALDO_CAMBIO', `la cuenta del cliente cambió (revisión vigente ${actual}); vuelve a consultar los saldos`);
  return actual;
}
// Avanza la revisión de la cuenta (la ficha ya existe y está bloqueada) y devuelve la nueva.
export async function avanzarCuenta(c, config, customerId) {
  return (await c.query('UPDATE customer_account_state SET revision=revision+1 WHERE laboratory_id=$1 AND customer_id=$2 RETURNING revision::text AS revision',
    [config.labId, customerId])).rows[0].revision;
}

// Los invariantes de saldo de 024 son disparadores diferidos (se comprueban al cerrar la transacción). Se adelantan
// dentro del comando para que una violación sea un rechazo de negocio reproducible y no un error técnico. Solo esos
// dos: `terminal_operation` (operations) también es diferido y debe seguir comprobándose al cerrar.
export async function comprobarSaldos(c) {
  await guarded({P0001: [409, 'SALDO_CAMBIO', 'el saldo cambió durante la operación; vuelve a consultar la cuenta']},
    () => c.query('SET CONSTRAINTS public.check_application_balances, public.check_credit_balance IMMEDIATE'));
}

export async function clienteExiste(c, config, customerId) {
  const row = (await c.query(`SELECT cu.id,cu.display_name,cu.kind,cu.active,cp.credit_days FROM customers cu
    LEFT JOIN customer_profiles cp ON (cp.laboratory_id,cp.customer_id)=(cu.laboratory_id,cu.id) WHERE cu.laboratory_id=$1 AND cu.id=$2`,
  [config.labId, customerId])).rows[0];
  if (!row) fail(404, 'NO_ENCONTRADO', 'cliente inexistente');
  return row;
}

// Valida aplicaciones [{charge_id, amount}] contra los saldos vigentes (la cuenta ya está bloqueada): cada cargo es del
// cliente y la aplicación no excede su saldo; la suma no excede `disponible`. Devuelve la suma aplicada (texto).
export async function validarAplicaciones(c, config, {customerId, aplicaciones, disponible}) {
  if (!aplicaciones.length) return '0.00';
  const ids = aplicaciones.map(a => a.charge_id);
  const rows = (await c.query(`WITH ${SALDOS_CTE} SELECT s.id,s.folio,s.customer_id,s.balance::text AS balance FROM saldos s WHERE s.id=ANY($2::uuid[])`,
    [config.labId, ids])).rows;
  const porId = new Map(rows.map(r => [r.id, r]));
  for (const a of aplicaciones) {
    const cargo = porId.get(a.charge_id);
    if (!cargo || cargo.customer_id !== customerId) fail(422, 'CARGO_AJENO', 'el cargo no existe o no pertenece al cliente del pago');
    const excede = (await c.query('SELECT $1::numeric>$2::numeric AS x', [a.amount, cargo.balance])).rows[0].x;
    if (excede) fail(422, 'APLICACION_EXCEDE_SALDO', `${cargo.folio}: la aplicación (${a.amount}) excede su saldo (${cargo.balance})`);
  }
  const total = (await c.query('SELECT coalesce(sum(x::numeric),0)::numeric(14,2)::text AS t FROM unnest($1::text[]) x', [aplicaciones.map(a => a.amount)])).rows[0].t;
  const excede = (await c.query('SELECT $1::numeric>$2::numeric AS x', [total, disponible])).rows[0].x;
  if (excede) fail(422, 'APLICACION_EXCEDE_PAGO', `lo aplicado (${total}) excede el importe disponible del pago (${disponible})`);
  return total;
}

export async function insertarAplicaciones(c, config, {paymentId, aplicaciones, actor, operation}) {
  for (const a of aplicaciones) {
    await c.query('INSERT INTO payment_applications(laboratory_id,id,payment_id,charge_id,amount,applied_by,operation_id) VALUES($1,$2,$3,$4,$5,$6,$7)',
      [config.labId, randomUUID(), paymentId, a.charge_id, a.amount, actor, operation]);
  }
}

// Estado vigente de un pago (para el acuse de un comando).
export async function estadoPago(c, config, paymentId) {
  return (await c.query(`WITH ${PAGOS_CTE} SELECT p.id,p.folio,p.customer_id,p.amount::text AS amount,p.applied::text AS applied,p.unapplied::text AS unapplied,
    ${ESTADO_PAGO_SQL('p')} AS status FROM pagos p WHERE p.id=$2`, [config.labId, paymentId])).rows[0] ?? null;
}

// Tramos de antigüedad a partir de los límites configurados ([30,60,90] → Corriente, 1–30, 31–60, 61–90, Más de 90).
export function tramosAging(limites) {
  const tramos = [{indice: 0, etiqueta: 'Corriente', rango: 'No vencido', desde_dias: null, hasta_dias: 0}];
  let previo = 0;
  limites.forEach((l, i) => {
    tramos.push({indice: i + 1, etiqueta: `${previo + 1}–${l}`, rango: 'días vencido', desde_dias: previo + 1, hasta_dias: l});
    previo = l;
  });
  tramos.push({indice: limites.length + 1, etiqueta: `Más de ${previo}`, rango: 'días vencido', desde_dias: previo + 1, hasta_dias: null});
  return tramos;
}
// Expresión SQL del índice de tramo para `dias` vencidos con límites `$n::int[]`.
export const TRAMO_SQL = (dias, limitesParam) => `(CASE WHEN ${dias}<=0 THEN 0 ELSE 1+(SELECT count(*) FROM unnest(${limitesParam}::int[]) l WHERE ${dias}>l) END)::int`;
