// 10 % por pago anticipado: C2, C10 y COB-04 (b) en docs/DECISIONES-RESPUESTAS-LABORATORIO-20261109.md, con las decisiones
// de David del 2026-11-10 (noche). Es la única promoción del laboratorio.
//  · Anticipado = antes de pasar a producción. El anticipo cubre la orden completa ya con el descuento (COB-04 (b)).
//  · Solo si el cliente no debe nada (C10: «No debe deber NADA»): ningún cargo con saldo, vencido o no. Se revisa al cotizar
//    (estadoPagoAnticipado) y otra vez al registrar el pago, ya con la cuenta bloqueada (I-1).
//  · El descuento se calcula sobre el total de la cotización y el anticipo queda ligado a su orden (N2).
//  · Recepción lo registra; Caja lo valida después. Si Caja no ha validado al pasar a producción, la orden pasa con el
//    descuento; si lo rechaza, el pago se reversa y se avisa a Dirección (aviso finanzas.anticipo_rechazado).
//  · El porcentaje es un dato de Configuración (comercial.pago_anticipado) sin valor de fábrica: sin él no hay descuento.
//  · Aplica igual a clínicas y doctores independientes (el técnico es un dentista más).
import {randomUUID} from 'node:crypto';
import {ApiError} from '../security.js';
import {audit, notify, labToday, currentSettings} from '../comun.js';
import {customerContext} from '../customer-access.js';
import {bloquearCuenta, avanzarCuenta, eventoOrden} from './ordenes.js';
import {CARGOS_SQL} from './crm.js';
import {ETIQUETA_PAGO_ANTICIPADO, textoMotivoPagoAnticipado, textoAnticipoNoCubre, textoAnticipoExistente, textoCotizacionCambio,
  textoAnticipoDeOrden, textoAnticipoYaRevisado, textoAnticipoEfectivoConciliado, textoAnticipoPagoReversado,
  textoMotivoRechazoPorReverso, textoCargoConservaDescuento} from '../../../../shared/pago-anticipado-textos.mjs';

const fail = (status, code, message = code) => { throw new ApiError(status, code, message); };
const INTERNOS = new Set(['lab_admin', 'lab_staff', 'technician']);
const PAGO_MANUAL = 'payments.manual.record';

export async function porcentajePagoAnticipado(c, config) {
  const pct = (await currentSettings(c, config, 'comercial.pago_anticipado'))?.payload?.pct;
  return pct == null ? null : String(pct);
}
// Saldo del cliente: todo lo que debe, vencido o no, incluido lo que está por decidir.
export async function saldoCliente(c, config, customerId) {
  return (await c.query(`SELECT coalesce(sum(balance) FILTER (WHERE balance>0),0)::numeric(14,2)::text AS saldo FROM (${CARGOS_SQL} AND ch.customer_id=$2) x`,
    [config.labId, customerId])).rows[0].saldo;
}
async function revisionCuenta(c, config, customerId) {
  await avanzarCuenta(c, config, customerId);
  return (await c.query('SELECT revision::text FROM customer_account_state WHERE laboratory_id=$1 AND customer_id=$2', [config.labId, customerId])).rows[0].revision;
}
async function calcular(c, total, pct) {
  return (await c.query(`SELECT round($1::numeric*$2::numeric/100,2)::numeric(14,2)::text AS descuento,
    ($1::numeric-round($1::numeric*$2::numeric/100,2))::numeric(14,2)::text AS total`, [total, pct])).rows[0];
}
const ANTICIPO_SQL = `SELECT a.id,a.status,a.pct::text AS pct,a.quote_revision::text AS quote_revision,a.quote_total::text AS quote_total,
  a.discount_amount::text AS descuento,a.total::text AS total,a.payment_id,p.folio AS pago_folio,p.method AS metodo,p.amount::text AS pago_monto,
  (p.amount-coalesce((SELECT sum(x.amount) FROM payment_applications x WHERE x.laboratory_id=p.laboratory_id AND x.payment_id=p.id),0))::text AS pago_disponible,
  p.reversed_at IS NOT NULL AS pago_reversado,a.registered_at,a.reviewed_at,a.review_reason AS motivo_revision
  FROM order_prepayments a JOIN payments p ON (p.laboratory_id,p.id)=(a.laboratory_id,a.payment_id)
  WHERE a.laboratory_id=$1 AND a.order_id=$2`;
async function anticipoVigente(c, config, orderId, {lock = false} = {}) {
  return (await c.query(`${ANTICIPO_SQL} AND a.status<>'rechazado' ${lock ? 'FOR NO KEY UPDATE OF a' : ''}`, [config.labId, orderId])).rows[0] ?? null;
}
async function leerOrden(c, config, orderId, {lock = false} = {}) {
  const o = (await c.query(`SELECT o.id,o.customer_id,a.folio,a.frozen_at,a.cancelled_at,a.delivered_at,a.current_quote_revision::text AS quote_revision,
      q.total::text AS quote_total,q.missing_count FROM orders o JOIN order_admin a ON (a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)
    LEFT JOIN order_quotes q ON (q.laboratory_id,q.order_id,q.quote_revision)=(a.laboratory_id,a.order_id,a.current_quote_revision)
    WHERE o.laboratory_id=$1 AND o.id=$2 ${lock ? 'FOR UPDATE OF a,o' : ''}`, [config.labId, orderId])).rows[0];
  if (!o) fail(404, 'NO_ENCONTRADO');
  return o;
}

// Lo que muestra la cotización: el descuento que aplica o el motivo de que no aplique.
export async function estadoPagoAnticipado(c, config, orderId) {
  const o = await leerOrden(c, config, orderId);
  const pct = await porcentajePagoAnticipado(c, config);
  const anticipo = await anticipoVigente(c, config, orderId);
  const rechazado = anticipo ? null : (await c.query(`${ANTICIPO_SQL} AND a.status='rechazado' ORDER BY a.reviewed_at DESC LIMIT 1`, [config.labId, orderId])).rows[0] ?? null;
  const base = {pct, etiqueta: pct ? ETIQUETA_PAGO_ANTICIPADO(pct) : null, quote_revision: o.quote_revision, total_cotizacion: o.quote_total,
    anticipo: anticipo ?? rechazado};
  if (anticipo) return {...base, aplica: true, motivo_codigo: null, motivo: null, descuento: anticipo.descuento, total: anticipo.total, puede_registrar: false};
  const no = (codigo, datos = {}) => ({...base, aplica: false, motivo_codigo: codigo, motivo: textoMotivoPagoAnticipado(codigo, {pct, ...datos}),
    descuento: null, total: null, puede_registrar: false});
  if (!pct) return no('SIN_PORCENTAJE');
  if (o.cancelled_at || o.delivered_at) return no('ORDEN_CERRADA');
  if (o.frozen_at) return no(rechazado ? 'ANTICIPO_RECHAZADO' : 'EN_PRODUCCION');
  if (o.quote_total == null || o.missing_count !== 0 || !(Number(o.quote_total) > 0)) return no('SIN_COTIZACION');
  const saldo = await saldoCliente(c, config, o.customer_id);
  if (Number(saldo) > 0) return no('ADEUDO', {saldo});
  const r = await calcular(c, o.quote_total, pct);
  return {...base, aplica: true, motivo_codigo: null, motivo: null, descuento: r.descuento, total: r.total, puede_registrar: true};
}

// Recepción registra el anticipo: es un pago manual (misma facultad que Finanzas › Registrar pago) ligado a la orden.
export async function registrarAnticipo(c, config, {auth, key, orderId, body}) {
  const {context} = await customerContext(c, auth, body.context_id, {lock: true});
  if (!INTERNOS.has(context.kind) || !context.permissions.includes(PAGO_MANUAL)) fail(403, 'FACULTAD_PAGO_REQUERIDA');
  // Orden de bloqueo igual al paso a producción (incorporarOrdenCaptura): primero la orden, después la cuenta del cliente.
  const o = await leerOrden(c, config, orderId, {lock: true});
  await bloquearCuenta(c, config, o.customer_id);
  if (context.customer_id && context.customer_id !== o.customer_id) fail(403, 'CLIENTE_FUERA_DE_CONTEXTO');
  if (o.cancelled_at || o.delivered_at) fail(409, 'ORDEN_CERRADA', textoMotivoPagoAnticipado('ORDEN_CERRADA'));
  const pct = await porcentajePagoAnticipado(c, config);
  if (!pct) fail(422, 'SIN_PORCENTAJE', textoMotivoPagoAnticipado('SIN_PORCENTAJE'));
  if (o.frozen_at) fail(409, 'EN_PRODUCCION', textoMotivoPagoAnticipado('EN_PRODUCCION', {pct}));
  if (o.quote_revision !== body.quote_revision) fail(409, 'COTIZACION_CAMBIO', textoCotizacionCambio());
  if (o.quote_total == null || o.missing_count !== 0 || !(Number(o.quote_total) > 0)) fail(422, 'SIN_COTIZACION', textoMotivoPagoAnticipado('SIN_COTIZACION'));
  if (await anticipoVigente(c, config, orderId)) fail(409, 'ANTICIPO_EXISTENTE', textoAnticipoExistente());
  const valid = (await c.query('SELECT captura_cotizacion_vigente($1,$2,$3) AS v', [config.labId, orderId, o.quote_revision])).rows[0].v;
  if (!valid) fail(409, 'COTIZACION_DESACTUALIZADA', textoCotizacionCambio());
  // I-1: la segunda revisión de «no debe nada», ya con la cuenta bloqueada.
  const saldo = await saldoCliente(c, config, o.customer_id);
  if (Number(saldo) > 0) fail(422, 'ADEUDO', textoMotivoPagoAnticipado('ADEUDO', {pct, saldo}));
  const r = await calcular(c, o.quote_total, pct);
  if ((await c.query('SELECT $1::numeric<>$2::numeric AS distinto', [body.amount, r.total])).rows[0].distinto) {
    fail(422, 'ANTICIPO_NO_CUBRE', textoAnticipoNoCubre({total: r.total}));
  }
  const today = await labToday(c, config);
  if (body.received_on > today) fail(422, 'FECHA_FUTURA', 'la fecha de recepción no puede ser posterior a hoy (fecha del laboratorio)');
  const paymentId = randomUUID(), id = randomUUID();
  await c.query(`INSERT INTO payments(laboratory_id,id,customer_id,amount,method,reference,received_on,context_id,recorded_by,operation_id)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`, [config.labId, paymentId, o.customer_id, r.total, body.method, body.reference ?? null, body.received_on,
    body.context_id, auth.user_id, key]);
  await c.query(`INSERT INTO order_prepayments(laboratory_id,id,order_id,customer_id,payment_id,pct,quote_revision,quote_total,discount_amount,total,registered_by,operation_id)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`, [config.labId, id, orderId, o.customer_id, paymentId, pct, o.quote_revision, o.quote_total, r.descuento, r.total,
    auth.user_id, key]);
  const accountRevision = await revisionCuenta(c, config, o.customer_id);
  const folio = (await c.query('SELECT folio FROM payments WHERE laboratory_id=$1 AND id=$2', [config.labId, paymentId])).rows[0].folio;
  await eventoOrden(c, config, {orderId, actor: auth.user_id, type: 'anticipo_registrado', title: `Anticipo con ${ETIQUETA_PAGO_ANTICIPADO(pct)}`,
    detail: `Pago ${folio} por $${r.total}; Caja lo valida.`, data: {prepayment_id: id, payment_id: paymentId, pct, total: r.total}});
  await audit(c, config, {actor: auth.user_id, operation: key, module: 'finanzas', entity: 'pago', entityId: paymentId, action: 'anticipo_registrado',
    data: {folio, order_id: orderId, customer_id: o.customer_id, pct, quote_total: o.quote_total, descuento: r.descuento, total: r.total, method: body.method}});
  await notify(c, config, {kind: 'finanzas.anticipo_por_validar', severity: 'info', module: 'finanzas', title: `Anticipo ${folio} por validar · orden ${o.folio}`,
    body: `$${r.total} en ${body.method} con ${ETIQUETA_PAGO_ANTICIPADO(pct)}.`, entity: 'pago', entityId: paymentId, audience: 'logistica.caja'});
  return {operation_id: key, prepayment_id: id, payment_id: paymentId, folio, pct, descuento: r.descuento, total: r.total, status: 'por_validar',
    account_revision: accountRevision};
}

// Caja valida o rechaza. Rechazar reversa el pago (con lo que ya estuviera aplicado) y avisa a Dirección.
// El cargo de la orden salió con el descuento de este anticipo (lo emite solo la incorporación, captura-incorporacion.js).
const cargoSalioConDescuento = async (c, config, orderId, prepaymentId) => (await c.query(`SELECT 1 FROM order_events
  WHERE laboratory_id=$1 AND order_id=$2 AND type='pago_anticipado_aplicado' AND data->>'prepayment_id'=$3 LIMIT 1`,
  [config.labId, orderId, prepaymentId])).rowCount > 0;

export async function revisarAnticipo(c, config, {auth, key, prepaymentId, decision, reason}) {
  const base = (await c.query('SELECT customer_id,order_id FROM order_prepayments WHERE laboratory_id=$1 AND id=$2', [config.labId, prepaymentId])).rows[0];
  if (!base) fail(404, 'NO_ENCONTRADO');
  await leerOrden(c, config, base.order_id, {lock: true});
  await bloquearCuenta(c, config, base.customer_id);
  const a = (await c.query(`${ANTICIPO_SQL} AND a.id=$3 FOR NO KEY UPDATE OF a`, [config.labId, base.order_id, prepaymentId])).rows[0];
  if (a.status !== 'por_validar') fail(409, 'ANTICIPO_YA_REVISADO', textoAnticipoYaRevisado());
  const folioOrden = (await c.query('SELECT folio FROM order_admin WHERE laboratory_id=$1 AND order_id=$2', [config.labId, base.order_id])).rows[0].folio;
  if (decision === 'validar') {
    // A1 (David, 2026-11-27): un anticipo cuyo pago ya se reversó no se valida.
    if (a.pago_reversado) fail(409, 'PAGO_REVERSADO', textoAnticipoPagoReversado({folio: a.pago_folio}));
    await c.query(`UPDATE order_prepayments SET status='validado',reviewed_by=$3,reviewed_at=clock_timestamp(),review_operation_id=$4 WHERE laboratory_id=$1 AND id=$2`,
      [config.labId, prepaymentId, auth.user_id, key]);
    await eventoOrden(c, config, {orderId: base.order_id, actor: auth.user_id, type: 'anticipo_validado', title: 'Caja validó el anticipo',
      detail: `Pago ${a.pago_folio} por $${a.total}.`, data: {prepayment_id: prepaymentId}});
  } else {
    const efectivo = (await c.query("SELECT folio FROM logistics_cash_custody WHERE laboratory_id=$1 AND payment_id=$2 AND status='conciliado'",
      [config.labId, a.payment_id])).rows[0];
    if (efectivo) fail(409, 'EFECTIVO_CONCILIADO', textoAnticipoEfectivoConciliado({folio: efectivo.folio}));
    const netos = (await c.query(`SELECT charge_id,sum(amount)::text AS neto FROM payment_applications WHERE laboratory_id=$1 AND payment_id=$2
      GROUP BY charge_id HAVING sum(amount)>0 ORDER BY charge_id`, [config.labId, a.payment_id])).rows;
    for (const n of netos) {
      await c.query('INSERT INTO payment_applications(laboratory_id,id,payment_id,charge_id,amount,applied_by,operation_id) VALUES($1,$2,$3,$4,-($5::numeric),$6,$7)',
        [config.labId, randomUUID(), a.payment_id, n.charge_id, n.neto, auth.user_id, key]);
    }
    // A1 (David, 2026-11-27): si el pago ya estaba reversado, no se sobrescribe ese reverso (quién, cuándo y motivo).
    if (!a.pago_reversado) {
      await c.query('UPDATE payments SET reversed_at=clock_timestamp(),reversed_by=$3,reversal_reason=$4,reversal_operation_id=$5 WHERE laboratory_id=$1 AND id=$2',
        [config.labId, a.payment_id, auth.user_id, `Anticipo rechazado por Caja: ${reason}`.slice(0, 500), key]);
    }
    await c.query(`UPDATE order_prepayments SET status='rechazado',reviewed_by=$3,reviewed_at=clock_timestamp(),review_reason=$4,review_operation_id=$5
      WHERE laboratory_id=$1 AND id=$2`, [config.labId, prepaymentId, auth.user_id, reason, key]);
    await eventoOrden(c, config, {orderId: base.order_id, actor: auth.user_id, type: 'anticipo_rechazado', title: 'Caja rechazó el anticipo',
      detail: `Pago ${a.pago_folio} reversado: ${reason}`.slice(0, 500), data: {prepayment_id: prepaymentId, cargos_restituidos: String(netos.length)}});
    await notify(c, config, {kind: 'finanzas.anticipo_rechazado', severity: 'advertencia', module: 'finanzas',
      // David, 2026-11-27: si el cargo ya salió con el descuento, lo conserva y el aviso lo dice, como en el reverso de Finanzas.
      title: `Caja rechazó el anticipo ${a.pago_folio} · orden ${folioOrden}`,
      body: await cargoSalioConDescuento(c, config, base.order_id, prepaymentId) ? textoCargoConservaDescuento({pct: a.pct, motivo: reason}) : reason.slice(0, 200),
      entity: 'pago', entityId: a.payment_id,
      audience: 'finanzas.reversar'});
  }
  const accountRevision = await revisionCuenta(c, config, base.customer_id);
  await audit(c, config, {actor: auth.user_id, operation: key, module: 'finanzas', entity: 'pago', entityId: a.payment_id,
    action: decision === 'validar' ? 'anticipo_validado' : 'anticipo_rechazado', data: {folio: a.pago_folio, order_id: base.order_id, reason: reason ?? null}});
  return {operation_id: key, prepayment_id: prepaymentId, status: decision === 'validar' ? 'validado' : 'rechazado', account_revision: accountRevision};
}

// Al pasar a producción: el cargo lleva el descuento si hay un anticipo vigente (por validar o validado) que cubre la orden
// completa con su porcentaje. El pago del anticipo se aplica primero a este cargo. Cuenta lo que le queda sin aplicar, no su importe:
// lo que ya se aplicó a otro cargo no paga esta orden (COB-04 (b)).
export async function cargoConAnticipo(c, config, {orderId, quoteTotal}) {
  const a = await anticipoVigente(c, config, orderId, {lock: true});
  if (!a || a.pago_reversado) return null;
  const r = await calcular(c, quoteTotal, a.pct);
  if ((await c.query('SELECT $1::numeric<$2::numeric AS corto', [a.pago_disponible, r.total])).rows[0].corto) return null;
  return {amount: r.total, descuento: r.descuento, pct: a.pct, paymentId: a.payment_id, prepaymentId: a.id};
}

// N2 («El anticipo se aplica a la orden que lo paga»): el pago sigue apartado para su orden hasta que pase a producción (ahí se aplica
// solo) o se cancele (vuelve a ser saldo a favor). ORDEN_DEL_ANTICIPO_SQL: folio de esa orden, o NULL si el pago `p` está libre.
export const ORDEN_DEL_ANTICIPO_SQL = `(SELECT oa.folio FROM order_prepayments op JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(op.laboratory_id,op.order_id)
  WHERE op.laboratory_id=$1 AND op.payment_id=p.id AND op.status<>'rechazado' AND oa.frozen_at IS NULL AND oa.cancelled_at IS NULL AND oa.discarded_at IS NULL)`;
// Se llama con la cuenta del cliente ya bloqueada: el paso a producción la bloquea antes de aplicar, así que no se cruzan.
export async function exigirPagoLibre(c, config, paymentId) {
  const p = (await c.query(`SELECT p.folio,${ORDEN_DEL_ANTICIPO_SQL} AS orden FROM payments p WHERE p.laboratory_id=$1 AND p.id=$2`, [config.labId, paymentId])).rows[0];
  if (p?.orden) fail(409, 'ANTICIPO_DE_ORDEN', textoAnticipoDeOrden(p));
}

// A1 (David, 2026-11-27, C11 en los dos sentidos): al reversar a mano en Finanzas un pago que es anticipo de una orden, el
// anticipo por validar (o ya validado, migración 233) queda rechazado en la misma transacción, con el mismo evento y el mismo aviso que el rechazo de Caja.
// Orden de bloqueo igual que revisarAnticipo: primero la orden (anticipoDePagoBloqueado, antes de la cuenta), luego la cuenta.
export async function anticipoDePagoBloqueado(c, config, paymentId) {
  const base = (await c.query('SELECT id,order_id FROM order_prepayments WHERE laboratory_id=$1 AND payment_id=$2', [config.labId, paymentId])).rows[0];
  if (!base) return null;
  await leerOrden(c, config, base.order_id, {lock: true});
  return base;
}
export async function rechazarAnticipoPorReverso(c, config, {auth, key, base, reason}) {
  if (!base) return null;
  const a = (await c.query(`${ANTICIPO_SQL} AND a.id=$3 FOR NO KEY UPDATE OF a`, [config.labId, base.order_id, base.id])).rows[0];
  if (a.status === 'rechazado') return a.status;
  // A1 (David, 2026-11-27): el ya validado también pasa a rechazado (migración 233). El cargo ya emitido con el descuento no
  // se toca (tampoco el de uno por validar que ya pasó a producción): el aviso lo dice para que Dirección decida.
  const previo = a.status;
  const cargoConDescuento = await cargoSalioConDescuento(c, config, base.order_id, base.id);
  const motivo = textoMotivoRechazoPorReverso(reason);
  await c.query(`UPDATE order_prepayments SET status='rechazado',reviewed_by=$3,reviewed_at=clock_timestamp(),review_reason=$4,review_operation_id=$5
    WHERE laboratory_id=$1 AND id=$2`, [config.labId, base.id, auth.user_id, motivo, key]);
  const folioOrden = (await c.query('SELECT folio FROM order_admin WHERE laboratory_id=$1 AND order_id=$2', [config.labId, base.order_id])).rows[0].folio;
  await eventoOrden(c, config, {orderId: base.order_id, actor: auth.user_id, type: 'anticipo_rechazado', title: 'Anticipo rechazado: pago reversado en Finanzas',
    detail: `Pago ${a.pago_folio} reversado: ${reason}`.slice(0, 500), data: {prepayment_id: base.id, origen: 'reverso_finanzas', estado_previo: previo, cargo_con_descuento: cargoConDescuento}});
  await notify(c, config, {kind: 'finanzas.anticipo_rechazado', severity: 'advertencia', module: 'finanzas',
    title: `Anticipo ${a.pago_folio} rechazado por reverso del pago · orden ${folioOrden}`, body: cargoConDescuento ? textoCargoConservaDescuento({pct: a.pct, motivo: reason}) : motivo.slice(0, 200), entity: 'pago', entityId: a.payment_id,
    audience: 'finanzas.reversar'});
  await audit(c, config, {actor: auth.user_id, operation: key, module: 'finanzas', entity: 'pago', entityId: a.payment_id,
    action: 'anticipo_rechazado', data: {folio: a.pago_folio, order_id: base.order_id, reason: motivo, estado_previo: previo,
      cargo_con_descuento: cargoConDescuento}});
  return 'rechazado';
}
