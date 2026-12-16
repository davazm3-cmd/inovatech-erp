import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {parse, uuid} from '../contracts.js';
import {readRoute, commandRoute, receiptFrom, labScope, revision, shortText, optionalText, fail, audit, notify, isoDate, isoText} from '../comun.js';
import {aplicarNotasCredito, comprobarNotasCredito, comprobarSaldosProveedor, bloquearProveedor, revisionProveedor, avanzarProveedor, NOTAS_CTE} from '../dominio/finanzas-cxp.js';
import {folio, bloquearClaves, insertarMovimiento} from '../dominio/inventarios.js';

// D16, ronda 1 (David, 2026-12-11). Notas de crédito de cuentas por pagar (registro interno, no es un CFDI):
//  · Anulación: una persona con finanzas.cxp DISTINTA de quien registró la devolución la anula completa, con motivo (mismo patrón que
//    la reversa de pagos). El material regresa al lote y almacén de origen con un movimiento inverso; si venía de cuarentena, entra
//    de nuevo a cuarentena como partida «en evaluación» nueva (la partida anterior queda como historia). La nota se cancela con
//    aplicaciones negativas: el saldo de las facturas sube. Si una factura ya se pagó apoyada en esa nota, la anulación procede: la
//    factura vuelve a deber lo que cubría la nota (nunca queda un saldo negativo; lo pagado de más no existe porque pagos + notas
//    nunca superan el importe). Si la nota ya fue reembolsada, no se anula (NOTA_REEMBOLSADA).
//  · Reembolso (ronda 2): el estado de la nota es DERIVADO de importes (aplicado y reembolsado), no un candado. Quien tiene finanzas.cxp,
//    y es una persona DISTINTA de quien registró la devolución, registra que el proveedor devolvió el dinero, siempre por el TOTAL
//    pendiente en ese momento. Lo que se libere después (p. ej. al anular la factura donde estaba aplicada) vuelve a ser saldo a favor
//    normal: se aplica solo a la siguiente factura de la OC o se puede reembolsar otra vez (otro registro). Con cualquier reembolso
//    la devolución ya no se anula (NOTA_REEMBOLSADA): el dinero ya regresó.
//    Solo se reembolsa lo que a ese proveedor ya se le pagó por esa OC (David, 2026-12-12): sin pago la nota espera a la factura
//    (409 NOTA_SIN_PAGO; el disparador de la base lo repite). El reverso de un pago no libera notas: sube el saldo de la factura.
const LEER = ['finanzas.leer', 'finanzas.cxp'];
const CXP = ['finanzas.cxp'];
const verCxp = auth => labScope(auth, 'finanzas.cxp');
const verPreciosCompra = auth => labScope(auth, 'finanzas.cxp') || labScope(auth, 'inventario.costos');
const idParam = z.strictObject({id: uuid});
const filtros = z.strictObject({supplier_id: uuid.optional(), purchase_order_id: uuid.optional()});

// Pagado neto (aplicaciones de pago con signo a facturas vigentes) y reembolsado de las notas de una OC.
// `alcanza`: lo pagado cubre además el importe pedido; la comparación la hace PostgreSQL con decimales exactos.
async function pagoDeOrden(c, config, purchaseOrderId, importe) {
  const r = (await c.query(`SELECT pagado::numeric(14,2)::text AS pagado,reembolsado::numeric(14,2)::text AS reembolsado,reembolsado+$3::numeric<=pagado AS alcanza FROM (SELECT
      (SELECT coalesce(sum(pa.amount),0) FROM supplier_payment_applications pa JOIN supplier_invoices i ON (i.laboratory_id,i.id)=(pa.laboratory_id,pa.invoice_id)
        WHERE pa.laboratory_id=$1 AND i.purchase_order_id=$2 AND i.cancelled_at IS NULL) AS pagado,
      (SELECT coalesce(sum(f.amount),0) FROM supplier_credit_note_refunds f JOIN supplier_credit_notes nn ON (nn.laboratory_id,nn.id)=(f.laboratory_id,f.note_id)
        WHERE f.laboratory_id=$1 AND nn.purchase_order_id=$2) AS reembolsado) x`, [config.labId, purchaseOrderId, importe])).rows[0];
  return r;
}

export async function registrar({app, pool, config}) {
  const read = readRoute(app, pool, config), command = commandRoute(app, pool, config);

  // Notas de crédito, por proveedor y/o por OC, con su estado y el saldo a favor.
  read('/api/v1/finanzas/cxp/notas-credito', LEER, async (c, req, auth) => {
    const q = parse(filtros, req.query ?? {});
    const precios = verPreciosCompra(auth);
    const filas = (await c.query(`WITH ${NOTAS_CTE}
      SELECT n.id,n.folio,n.supplier_id,s.name AS supplier_name,n.purchase_order_id,${folio('OC', 'o.number')} AS order_folio,${folio('DV', 'r.number')} AS return_folio,
        n.return_id,n.amount::text AS amount,n.aplicado::numeric(14,2)::text AS applied,n.reembolsado::numeric(14,2)::text AS refunded,n.pendiente::numeric(14,2)::text AS pending,
        n.estado AS state,${isoText('n.created_at')} AS created_at,u.display_name AS created_by,
        n.pendiente>0 AS con_saldo,n.pendiente<=(SELECT coalesce(sum(pa.amount),0) FROM supplier_payment_applications pa JOIN supplier_invoices i ON (i.laboratory_id,i.id)=(pa.laboratory_id,pa.invoice_id)
          WHERE pa.laboratory_id=n.laboratory_id AND i.purchase_order_id=n.purchase_order_id AND i.cancelled_at IS NULL)
        -(SELECT coalesce(sum(f.amount),0) FROM supplier_credit_note_refunds f JOIN supplier_credit_notes nn ON (nn.laboratory_id,nn.id)=(f.laboratory_id,f.note_id)
          WHERE f.laboratory_id=n.laboratory_id AND nn.purchase_order_id=n.purchase_order_id) AS cubierta,
        rf.refunded_on::text AS refunded_on,rf.reference AS refund_reference,rf.note AS refund_note,
        ${isoText('v.voided_at')} AS voided_at,vu.display_name AS voided_by,v.reason AS void_reason
      FROM notas_cr n JOIN inventory_suppliers s ON (s.laboratory_id,s.id)=(n.laboratory_id,n.supplier_id)
        JOIN inventory_purchase_orders o ON (o.laboratory_id,o.id)=(n.laboratory_id,n.purchase_order_id)
        JOIN inventory_supplier_returns r ON (r.laboratory_id,r.id)=(n.laboratory_id,n.return_id)
        JOIN users u ON (u.laboratory_id,u.id)=(n.laboratory_id,n.created_by)
        LEFT JOIN LATERAL (SELECT x.refunded_on,x.reference,x.note FROM supplier_credit_note_refunds x WHERE x.laboratory_id=n.laboratory_id AND x.note_id=n.id
          ORDER BY x.created_at DESC,x.id DESC LIMIT 1) rf ON true
        LEFT JOIN inventory_supplier_return_voids v ON (v.laboratory_id,v.return_id)=(n.laboratory_id,n.return_id)
        LEFT JOIN users vu ON (vu.laboratory_id,vu.id)=(v.laboratory_id,v.voided_by)
      WHERE ($2::uuid IS NULL OR n.supplier_id=$2) AND ($3::uuid IS NULL OR n.purchase_order_id=$3)
      ORDER BY n.note_number DESC LIMIT 500`, [config.labId, q.supplier_id ?? null, q.purchase_order_id ?? null])).rows;
    const favor = (await c.query(`WITH ${NOTAS_CTE} SELECT coalesce(sum(n.pendiente),0)::numeric(14,2)::text AS q FROM notas_cr n
      WHERE ($2::uuid IS NULL OR n.supplier_id=$2) AND ($3::uuid IS NULL OR n.purchase_order_id=$3)`, [config.labId, q.supplier_id ?? null, q.purchase_order_id ?? null])).rows[0].q;
    const cxp = verCxp(auth);
    const notas = filas.map(f => {
      const {con_saldo, cubierta, ...h} = f;
      const puede = con_saldo && cubierta;
      const g = cxp ? {...h, can_refund: puede, refund_blocked: con_saldo && !puede ? 'SIN_PAGO' : null}
        : {...h, refunded_on: null, refund_reference: null, refund_note: null, can_refund: null, refund_blocked: null};
      return precios ? g : {...g, amount: null, applied: null, refunded: null, pending: null};
    });
    return {prices_visible: precios, saldo_favor: precios ? favor : null, notes: notas};
  });

  // Anulación de una devolución completa por otra persona de Cuentas por pagar.
  command('/api/v1/finanzas/cxp/devoluciones/:id/anular', {
    name: 'anularDevolucionProveedor', params: idParam, permissions: CXP,
    schema: z.strictObject({reason: shortText(500), expected_supplier_revision: revision.optional()}),
    receipt: receiptFrom({operation_id: z.string(), return_id: z.string(), folio: z.string(), credit_note_folio: z.string(), notas_reaplicadas: z.string(), supplier_revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const base = (await c.query(`SELECT purchase_order_id,supplier_id,sku_id,warehouse_id FROM inventory_supplier_returns WHERE laboratory_id=$1 AND id=$2`, [config.labId, params.id])).rows[0];
      if (!base) fail(404, 'NO_ENCONTRADO');
      // Orden de bloqueo de la devolución: OC → claves de inventario → ficha del proveedor.
      await c.query('SELECT 1 FROM inventory_purchase_orders WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [config.labId, base.purchase_order_id]);
      await bloquearClaves(c, config, [{sku_id: base.sku_id, warehouse_id: base.warehouse_id}]);
      if (body.expected_supplier_revision !== undefined) await revisionProveedor(c, config, base.supplier_id, body.expected_supplier_revision);
      else await bloquearProveedor(c, config, base.supplier_id);
      const r = (await c.query(`SELECT r.id,${folio('DV', 'r.number')} AS folio,r.quantity::text AS quantity,r.unit,r.sku_id,r.lot_id,r.warehouse_id,r.created_by,${folio('OC', 'o.number')} AS order_folio,
          n.id AS note_id,n.folio AS note_folio,EXISTS (SELECT 1 FROM inventory_supplier_return_voids v WHERE v.laboratory_id=r.laboratory_id AND v.return_id=r.id) AS anulada,
          EXISTS (SELECT 1 FROM supplier_credit_note_refunds f WHERE f.laboratory_id=n.laboratory_id AND f.note_id=n.id) AS reembolsada
        FROM inventory_supplier_returns r JOIN inventory_purchase_orders o ON (o.laboratory_id,o.id)=(r.laboratory_id,r.purchase_order_id)
          JOIN supplier_credit_notes n ON (n.laboratory_id,n.return_id)=(r.laboratory_id,r.id) WHERE r.laboratory_id=$1 AND r.id=$2`, [config.labId, params.id])).rows[0];
      if (r.anulada) fail(409, 'YA_ANULADA', `la devolución ${r.folio} ya fue anulada`);
      if (r.reembolsada) fail(409, 'NOTA_REEMBOLSADA', `la nota ${r.note_folio} ya fue reembolsada por el proveedor: la devolución no se puede anular`);
      if (r.created_by === auth.user_id) fail(409, 'ANULA_OTRA_PERSONA', `la devolución ${r.folio} la anula una persona distinta de quien la registró`);
      const motivo = `Anulación de la devolución ${r.folio} al proveedor de ${r.order_folio}: ${body.reason.slice(0, 300)}`;
      const entrada = await insertarMovimiento(c, config, {type: 'ajuste', sku_id: r.sku_id, lot_id: r.lot_id, warehouse_id: r.warehouse_id, quantity: r.quantity,
        unit: r.unit, actor: auth.user_id, operation: key, reason: motivo});
      await c.query(`INSERT INTO inventory_supplier_return_voids(laboratory_id,id,return_id,reason,movement_id,voided_by,operation_id) VALUES($1,$2,$3,$4,$5,$6,$7)`,
        [config.labId, randomUUID(), r.id, body.reason, entrada.id, auth.user_id, key]);
      // La nota se cancela: aplicaciones negativas por lo que tenía aplicado a cada factura vigente.
      const quitadas = await c.query(`INSERT INTO supplier_credit_note_applications(laboratory_id,id,note_id,invoice_id,purchase_order_id,amount,applied_by,operation_id)
        SELECT $1,gen_random_uuid(),a.note_id,a.invoice_id,a.purchase_order_id,-sum(a.amount),$3,$4 FROM supplier_credit_note_applications a
          JOIN supplier_invoices i ON (i.laboratory_id,i.id)=(a.laboratory_id,a.invoice_id)
        WHERE a.laboratory_id=$1 AND a.note_id=$2 AND i.cancelled_at IS NULL GROUP BY a.note_id,a.invoice_id,a.purchase_order_id HAVING sum(a.amount)>0
        RETURNING amount::text AS amount`, [config.labId, r.note_id, auth.user_id, key]);
      // El saldo que quedó libre en las facturas lo toman, en orden, las otras notas por aplicar de esa OC.
      const reaplicadas = await aplicarNotasCredito(c, config, {purchaseOrderId: base.purchase_order_id, actor: auth.user_id, operation: key});
      await comprobarSaldosProveedor(c);
      await comprobarNotasCredito(c);
      const rev = await avanzarProveedor(c, config, base.supplier_id);
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'finanzas', entity: 'devolucion_proveedor', entityId: r.id, action: 'devolucion_proveedor_anulada',
        data: {folio: r.folio, credit_note: r.note_folio, purchase_order: r.order_folio, reason: body.reason, facturas_liberadas: String(quitadas.rowCount),
          notes_reapplied: String(new Set(reaplicadas.aplicaciones.map(a => a.note_id)).size)}});
      await notify(c, config, {kind: 'inventario.devolucion_anulada', severity: 'advertencia', module: 'inventarios',
        title: `Devolución ${r.folio} anulada: el material regresó al almacén`.slice(0, 200),
        body: `${r.folio} de ${r.order_folio} fue anulada por Cuentas por pagar (${body.reason.slice(0, 200)}). ${r.quantity} ${r.unit} regresaron al lote y almacén de origen; si venían de cuarentena, quedaron de nuevo en evaluación.`,
        entity: 'orden_compra', entityId: base.purchase_order_id, audience: 'inventario.recibir'});
      return {status: 200, result: {operation_id: key, return_id: r.id, folio: r.folio, credit_note_folio: r.note_folio,
        notas_reaplicadas: String(new Set(reaplicadas.aplicaciones.map(a => a.note_id)).size), supplier_revision: rev}};
    },
  });

  // Reembolso de una nota que quedó como saldo a favor: el proveedor devolvió el dinero (por el total pendiente).
  command('/api/v1/finanzas/cxp/notas-credito/:id/reembolso', {
    name: 'reembolsarNotaCredito', params: idParam, permissions: CXP,
    schema: z.strictObject({refunded_on: isoDate, reference: shortText(120), note: optionalText(1000), expected_supplier_revision: revision.optional()}),
    receipt: receiptFrom({operation_id: z.string(), note_id: z.string(), folio: z.string(), amount: z.string(), supplier_revision: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const base = (await c.query(`SELECT n.supplier_id,n.purchase_order_id,r.created_by FROM supplier_credit_notes n JOIN inventory_supplier_returns r ON (r.laboratory_id,r.id)=(n.laboratory_id,n.return_id)
        WHERE n.laboratory_id=$1 AND n.id=$2`, [config.labId, params.id])).rows[0];
      if (!base) fail(404, 'NO_ENCONTRADO');
      if (body.expected_supplier_revision !== undefined) await revisionProveedor(c, config, base.supplier_id, body.expected_supplier_revision);
      else await bloquearProveedor(c, config, base.supplier_id);
      const n = (await c.query(`WITH ${NOTAS_CTE} SELECT id,folio,estado,pendiente::numeric(14,2)::text AS pendiente FROM notas_cr WHERE id=$2`, [config.labId, params.id])).rows[0];
      if (n.estado === 'anulada') fail(409, 'NOTA_ANULADA', `la nota ${n.folio} está anulada: no hay nada que reembolsar`);
      if (base.created_by === auth.user_id) fail(409, 'REEMBOLSA_OTRA_PERSONA', `el reembolso de la nota ${n.folio} lo registra una persona distinta de quien registró la devolución`);
      if (n.estado === 'reembolsada') fail(409, 'YA_REEMBOLSADA', `la nota ${n.folio} ya fue reembolsada y no tiene más saldo a favor`);
      if (Number(n.pendiente) <= 0) fail(409, 'NOTA_SIN_SALDO', `la nota ${n.folio} no tiene saldo a favor: ya está aplicada a facturas`);
      // David, 2026-12-12: solo se reembolsa si a ese proveedor ya se le pagó algo por esa OC; sin pago, la nota espera a la factura.
      const p = await pagoDeOrden(c, config, base.purchase_order_id, n.pendiente);
      if (!p.alcanza) fail(409, 'NOTA_SIN_PAGO',
        `la nota ${n.folio} no se puede reembolsar todavía: a ese proveedor aún no se le ha pagado esa cantidad por la orden de compra (pagado ${p.pagado}, ya reembolsado ${p.reembolsado}). La nota espera a la factura y se descuenta de ella`);
      await c.query(`INSERT INTO supplier_credit_note_refunds(laboratory_id,id,note_id,amount,refunded_on,reference,note,created_by,operation_id)
        VALUES($1,$2,$3,$4::numeric,$5,$6,$7,$8,$9)`, [config.labId, randomUUID(), n.id, n.pendiente, body.refunded_on, body.reference, body.note ?? null, auth.user_id, key]);
      await comprobarNotasCredito(c);
      const rev = await avanzarProveedor(c, config, base.supplier_id);
      await audit(c, config, {actor: auth.user_id, operation: key, module: 'finanzas', entity: 'nota_credito', entityId: n.id, action: 'nota_credito_reembolsada',
        data: {folio: n.folio, refunded_on: body.refunded_on, reference: body.reference}});
      return {status: 201, result: {operation_id: key, note_id: n.id, folio: n.folio, amount: n.pendiente, supplier_revision: rev}};
    },
  });
}
