// 10 % por pago anticipado (C2; dominio/pago-anticipado.js). Recepción ve el estado y registra el anticipo ligado a la orden;
// Caja lo valida o lo rechaza. Todo es interno del laboratorio: el portal de clínicas y doctores no ve estas rutas.
import {z} from 'zod';
import {uuid, parse} from '../contracts.js';
import {readRoute, commandRoute, receiptFrom, isoDate, optionalText, shortText} from '../comun.js';
import {estadoPagoAnticipado, registrarAnticipo, revisarAnticipo} from '../dominio/pago-anticipado.js';

const VER = ['ordenes.economia', 'finanzas.leer', 'ordenes.gestionar', 'logistica.caja', 'finanzas.cobranza'];
const REGISTRAR = ['ordenes.gestionar', 'finanzas.cobranza'];
const CAJA = ['logistica.caja', 'finanzas.cobranza'];
const importe = z.string().regex(/^(?:0|[1-9][0-9]{0,11})(?:\.[0-9]{1,2})?$/);
const rev = z.string().regex(/^(0|[1-9][0-9]*)$/);
const idParam = z.strictObject({id: uuid});

export async function registrar({app, pool, config}) {
  const read = readRoute(app, pool, config), command = commandRoute(app, pool, config);
  read('/api/v1/captura/ordenes/:id/pago-anticipado', VER, async (c, req) => estadoPagoAnticipado(c, config, parse(idParam, req.params).id));
  // Anticipos para Caja: los por validar primero.
  read('/api/v1/finanzas/anticipos', CAJA, async (c, req) => {
    const q = parse(z.strictObject({estado: z.enum(['por_validar', 'validado', 'rechazado']).optional()}), req.query ?? {});
    const rows = (await c.query(`SELECT a.id,a.order_id,oa.folio AS orden_folio,cu.display_name AS cliente,a.status,a.pct::text AS pct,a.quote_total::text AS total_cotizacion,
        a.discount_amount::text AS descuento,a.total::text AS total,p.folio AS pago_folio,p.method AS metodo,p.reference AS referencia,p.received_on::text AS recibido,
        a.registered_at,a.reviewed_at,a.review_reason AS motivo_revision
      FROM order_prepayments a JOIN payments p ON (p.laboratory_id,p.id)=(a.laboratory_id,a.payment_id)
      JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(a.laboratory_id,a.order_id)
      JOIN customers cu ON (cu.laboratory_id,cu.id)=(a.laboratory_id,a.customer_id)
      WHERE a.laboratory_id=$1 AND ($2::text IS NULL OR a.status=$2) ORDER BY a.status='por_validar' DESC,a.registered_at DESC LIMIT 200`,
    [config.labId, q.estado ?? null])).rows;
    return {anticipos: rows};
  });
  const recibo = receiptFrom({operation_id: z.string(), prepayment_id: z.string(), payment_id: z.string(), folio: z.string(), pct: z.string(),
    descuento: z.string(), total: z.string(), status: z.string(), account_revision: z.string()});
  command('/api/v1/captura/ordenes/:id/anticipo', {
    name: 'registrarAnticipoCaptura', params: idParam, permissions: REGISTRAR, receipt: recibo,
    schema: z.strictObject({context_id: uuid, quote_revision: rev, amount: importe, method: z.enum(['efectivo', 'transferencia']),
      reference: optionalText(120), received_on: isoDate}).refine(v => v.method !== 'transferencia' || v.reference, 'la transferencia exige referencia'),
    execute: async ({client, auth, key, params, body}) => ({status: 201, result: await registrarAnticipo(client, config, {auth, key, orderId: params.id, body}),
      reference: params.id}),
  });
  command('/api/v1/finanzas/anticipos/:id/validacion', {
    name: 'validarAnticipoCaptura', params: idParam, permissions: CAJA, receipt: recibo, schema: z.strictObject({}),
    execute: async ({client, auth, key, params}) => ({status: 200, result: await revisarAnticipo(client, config, {auth, key, prepaymentId: params.id, decision: 'validar'})}),
  });
  command('/api/v1/finanzas/anticipos/:id/rechazo', {
    name: 'rechazarAnticipoCaptura', params: idParam, permissions: CAJA, receipt: recibo, schema: z.strictObject({reason: shortText(500)}),
    execute: async ({client, auth, key, params, body}) => ({status: 200, result: await revisarAnticipo(client, config,
      {auth, key, prepaymentId: params.id, decision: 'rechazar', reason: body.reason})}),
  });
}
