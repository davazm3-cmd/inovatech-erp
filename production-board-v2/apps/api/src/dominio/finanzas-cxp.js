import {randomUUID} from 'node:crypto';
import {fail, guarded} from '../comun.js';

// Dominio de cuentas por pagar (migración 034) sobre las compras de Inventarios (026). Dinero en numeric de PostgreSQL y
// como texto. Fórmulas (nada se almacena; todo se deriva a la fecha del laboratorio):
//  · saldo de la factura = importe − Σ aplicaciones de pago (con signo) − Σ notas de crédito aplicadas (D16, 268); 0 si está anulada;
//  · estado: anulada · pagada (saldo 0) · vencida (saldo > 0 y vencimiento < hoy) · abierta;
//  · remanente del pago = importe − Σ aplicaciones (0 si está reversado); estado: aplicado · parcial · sin_aplicar · reversado;
//  · valor recibido de una recepción = Σ cantidad × costo unitario de sus líneas (costo de la línea de OC que Inventarios
//    copia al recibir), redondeado a centavos. Es la base de la conciliación informativa contra el importe facturado. La
//    cantidad es la neta de corrección (D15, 051): lo recibido menos lo que Inventarios corrigió como error de captura.

// $1 = laboratorio.
export const FACTURAS_CTE = `fpa AS (SELECT a.invoice_id,sum(a.amount) AS applied FROM supplier_payment_applications a WHERE a.laboratory_id=$1 GROUP BY a.invoice_id),
 fnc AS (SELECT a.invoice_id,sum(a.amount) AS credited FROM supplier_credit_note_applications a WHERE a.laboratory_id=$1 GROUP BY a.invoice_id),
 facturas AS (SELECT i.*,coalesce(fpa.applied,0) AS applied,coalesce(fnc.credited,0) AS credited,
   CASE WHEN i.cancelled_at IS NULL THEN i.amount-coalesce(fpa.applied,0)-coalesce(fnc.credited,0) ELSE 0 END AS balance
   FROM supplier_invoices i LEFT JOIN fpa ON fpa.invoice_id=i.id LEFT JOIN fnc ON fnc.invoice_id=i.id WHERE i.laboratory_id=$1)`;
export const PAGOS_PROVEEDOR_CTE = `ppa AS (SELECT a.payment_id,sum(a.amount) AS applied FROM supplier_payment_applications a WHERE a.laboratory_id=$1 GROUP BY a.payment_id),
 pagos_prov AS (SELECT p.*,coalesce(ppa.applied,0) AS applied,CASE WHEN p.reversed_at IS NULL THEN p.amount-coalesce(ppa.applied,0) ELSE 0 END AS unapplied
   FROM supplier_payments p LEFT JOIN ppa ON ppa.payment_id=p.id WHERE p.laboratory_id=$1)`;
// Valor de cada recepción contra OC y la factura vigente (no anulada) que la ampara, si existe.
export const RECEPCIONES_CTE = `recepciones AS (SELECT pr.id,pr.purchase_order_id,pr.created_at,
    (SELECT round(sum(rl.quantity*rl.unit_cost),2) FROM inventory_purchase_receipt_lines_net rl WHERE rl.laboratory_id=pr.laboratory_id AND rl.receipt_id=pr.id) AS valor,
    (SELECT i.id FROM supplier_invoice_receipts sir JOIN supplier_invoices i ON (i.laboratory_id,i.id)=(sir.laboratory_id,sir.invoice_id)
      WHERE sir.laboratory_id=pr.laboratory_id AND sir.receipt_id=pr.id AND i.cancelled_at IS NULL LIMIT 1) AS invoice_id
   FROM inventory_purchase_receipts pr WHERE pr.laboratory_id=$1)`;
export const ESTADO_FACTURA_SQL = (a, hoy) => `CASE WHEN ${a}.cancelled_at IS NOT NULL THEN 'anulada' WHEN ${a}.balance<=0 THEN 'pagada'
 WHEN ${a}.due_date<${hoy} THEN 'vencida' ELSE 'abierta' END`;
export const ESTADO_PAGO_PROVEEDOR_SQL = a => `CASE WHEN ${a}.reversed_at IS NOT NULL THEN 'reversado' WHEN ${a}.unapplied=0 THEN 'aplicado'
 WHEN ${a}.applied>0 THEN 'parcial' ELSE 'sin_aplicar' END`;
export const DIAS_VENCIDA_SQL = (a, hoy) => `CASE WHEN ${a}.balance<=0 THEN 0 ELSE greatest(${hoy}-${a}.due_date,0) END`;
// Órdenes de compra a las que se puede capturar una factura (enviadas, con recepciones o cerradas).
export const OC_FACTURABLES = ['enviada', 'parcial', 'recibida', 'cerrada'];

// Ficha de concurrencia del proveedor: revisión VIGENTE antes del comando ('0' si aún no existía); queda bloqueada.
export async function bloquearProveedor(c, config, supplierId) {
  const creada = (await c.query('INSERT INTO supplier_account_state(laboratory_id,supplier_id) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING revision',
    [config.labId, supplierId])).rowCount === 1;
  const row = (await c.query('SELECT revision::text AS revision FROM supplier_account_state WHERE laboratory_id=$1 AND supplier_id=$2 FOR UPDATE',
    [config.labId, supplierId])).rows[0];
  return creada ? '0' : row.revision;
}
export async function revisionProveedor(c, config, supplierId, expected) {
  const actual = await bloquearProveedor(c, config, supplierId);
  if (actual !== expected) fail(409, 'SALDO_CAMBIO', `la cuenta del proveedor cambió (revisión vigente ${actual}); vuelve a consultar los saldos`);
  return actual;
}
export async function avanzarProveedor(c, config, supplierId) {
  return (await c.query('UPDATE supplier_account_state SET revision=revision+1 WHERE laboratory_id=$1 AND supplier_id=$2 RETURNING revision::text AS revision',
    [config.labId, supplierId])).rows[0].revision;
}
// Adelanta el invariante diferido de 034 para que una violación sea un rechazo de negocio reproducible.
export async function comprobarSaldosProveedor(c) {
  await guarded({P0001: [409, 'SALDO_CAMBIO', 'el saldo cambió durante la operación; vuelve a consultar la cuenta del proveedor']},
    () => c.query('SET CONSTRAINTS public.check_supplier_application IMMEDIATE'));
}

export async function proveedor(c, config, supplierId) {
  const row = (await c.query('SELECT id,code,name,active FROM inventory_suppliers WHERE laboratory_id=$1 AND id=$2', [config.labId, supplierId])).rows[0];
  if (!row) fail(404, 'NO_ENCONTRADO', 'proveedor inexistente');
  return row;
}
// Días de crédito del proveedor según finanzas.cxp (por código de proveedor o el valor por defecto).
export function diasCredito(politica, supplierCode) {
  return politica.dias_por_proveedor?.[supplierCode] ?? politica.dias_credito_default;
}

// Valida aplicaciones [{invoice_id, amount}] contra los saldos vigentes (cuenta ya bloqueada): cada factura es del
// proveedor, no está anulada y la aplicación no excede su saldo; la suma no excede `disponible`. Devuelve la suma (texto).
export async function validarAplicacionesProveedor(c, config, {supplierId, aplicaciones, disponible}) {
  if (!aplicaciones.length) return '0.00';
  const rows = (await c.query(`WITH ${FACTURAS_CTE} SELECT f.id,f.folio,f.supplier_id,f.cancelled_at IS NOT NULL AS anulada,f.balance::text AS balance
    FROM facturas f WHERE f.id=ANY($2::uuid[])`, [config.labId, aplicaciones.map(a => a.invoice_id)])).rows;
  const porId = new Map(rows.map(r => [r.id, r]));
  for (const a of aplicaciones) {
    const f = porId.get(a.invoice_id);
    if (!f || f.supplier_id !== supplierId) fail(422, 'FACTURA_AJENA', 'la factura no existe o no es del proveedor del pago');
    if (f.anulada) fail(409, 'FACTURA_ANULADA', `la factura ${f.folio} está anulada`);
    const excede = (await c.query('SELECT $1::numeric>$2::numeric AS x', [a.amount, f.balance])).rows[0].x;
    if (excede) fail(422, 'APLICACION_EXCEDE_SALDO', `${f.folio}: la aplicación (${a.amount}) excede su saldo (${f.balance})`);
  }
  const total = (await c.query('SELECT coalesce(sum(x::numeric),0.00)::numeric(14,2)::text AS t FROM unnest($1::text[]) x', [aplicaciones.map(a => a.amount)])).rows[0].t;
  const excede = (await c.query('SELECT $1::numeric>$2::numeric AS x', [total, disponible])).rows[0].x;
  if (excede) fail(422, 'APLICACION_EXCEDE_PAGO', `lo aplicado (${total}) excede el importe disponible del pago (${disponible})`);
  return total;
}
export async function insertarAplicacionesProveedor(c, config, {paymentId, aplicaciones, actor, operation}) {
  for (const a of aplicaciones) {
    await c.query('INSERT INTO supplier_payment_applications(laboratory_id,id,payment_id,invoice_id,amount,applied_by,operation_id) VALUES($1,$2,$3,$4,$5,$6,$7)',
      [config.labId, randomUUID(), paymentId, a.invoice_id, a.amount, actor, operation]);
  }
}
export async function estadoPagoProveedor(c, config, paymentId) {
  return (await c.query(`WITH ${PAGOS_PROVEEDOR_CTE} SELECT p.id,p.folio,p.supplier_id,p.amount::text AS amount,p.applied::text AS applied,
    p.unapplied::text AS unapplied,${ESTADO_PAGO_PROVEEDOR_SQL('p')} AS status FROM pagos_prov p WHERE p.id=$2`, [config.labId, paymentId])).rows[0] ?? null;
}

// Indicadores de compras y CxP a la fecha `hoy` del laboratorio (los usan Finanzas · Compras y CxP e Inteligencia).
// «Comprometido» = lo pendiente de recibir de OC enviadas o parciales; «recibido sin factura» = recepciones que ninguna
// factura vigente ampara; «por conciliar» = facturas con saldo sin recepción amparada o con importe distinto de lo recibido.
export async function resumenCxp(c, config, hoy) {
  return (await c.query(`WITH ${FACTURAS_CTE}, ${PAGOS_PROVEEDOR_CTE}, ${RECEPCIONES_CTE}
      SELECT (SELECT coalesce(round(sum(greatest(0,l.quantity-l.received_qty)*l.unit_cost),2),0.00) FROM inventory_purchase_order_lines l
          JOIN inventory_purchase_orders o ON (o.laboratory_id,o.id)=(l.laboratory_id,l.purchase_order_id)
          WHERE l.laboratory_id=$1 AND o.status IN ('enviada','parcial'))::text AS comprometido,
        (SELECT count(*) FROM inventory_purchase_orders o WHERE o.laboratory_id=$1 AND o.status IN ('enviada','parcial'))::int AS oc_abiertas,
        (SELECT coalesce(sum(valor),0.00) FROM recepciones WHERE invoice_id IS NULL)::text AS recibido_sin_factura,
        (SELECT count(*) FROM recepciones WHERE invoice_id IS NULL)::int AS recepciones_sin_factura,
        (SELECT count(*) FROM inventory_purchase_requests r WHERE r.laboratory_id=$1 AND r.status IN ('abierta','en_aprobacion','aprobada'))::int AS solicitudes_sin_oc,
        (SELECT coalesce(sum(balance),0.00) FROM facturas WHERE balance>0)::text AS saldo,
        (SELECT coalesce(sum(balance),0.00) FROM facturas WHERE balance>0 AND due_date<$2::date)::text AS vencido,
        (SELECT count(*) FROM facturas WHERE balance>0)::int AS facturas_abiertas,
        (SELECT count(*) FROM facturas WHERE balance>0 AND due_date<$2::date)::int AS facturas_vencidas,
        (SELECT coalesce(sum(unapplied),0.00) FROM pagos_prov)::text AS anticipos,
        (SELECT count(*) FROM facturas f WHERE f.balance>0 AND (NOT EXISTS(SELECT 1 FROM supplier_invoice_receipts s WHERE s.laboratory_id=f.laboratory_id
          AND s.invoice_id=f.id) OR f.amount<>(SELECT coalesce(sum(x.valor),0.00) FROM supplier_invoice_receipts s JOIN recepciones x ON x.id=s.receipt_id
          WHERE s.laboratory_id=f.laboratory_id AND s.invoice_id=f.id)))::int AS por_conciliar`, [config.labId, hoy])).rows[0];
}

// D16 (268): notas de crédito con lo aplicado (neto, solo en facturas vigentes), lo reembolsado (suma de sus reembolsos) y su estado,
// todo DERIVADO de importes (no hay candado). $1 = laboratorio. Pendiente = importe − aplicado − reembolsado (0 si la devolución se
// anuló) = el «saldo a favor» con el proveedor, que se aplica solo a la siguiente factura de esa OC. Estado: anulada · reembolsada (hubo
// reembolso y no queda pendiente) · por_aplicar (nada aplicado ni reembolsado) · aplicada (sin pendiente y sin reembolso) · parcial.
export const NOTAS_CTE = `nota_ap AS (SELECT a.note_id,sum(a.amount) AS aplicado FROM supplier_credit_note_applications a
    JOIN supplier_invoices i ON (i.laboratory_id,i.id)=(a.laboratory_id,a.invoice_id) WHERE a.laboratory_id=$1 AND i.cancelled_at IS NULL GROUP BY a.note_id),
 nota_rf AS (SELECT f.note_id,sum(f.amount) AS reembolsado FROM supplier_credit_note_refunds f WHERE f.laboratory_id=$1 GROUP BY f.note_id),
 notas_cr AS (SELECT n.*,coalesce(nap.aplicado,0) AS aplicado,coalesce(nrf.reembolsado,0) AS reembolsado,v.id IS NOT NULL AS anulada,
   CASE WHEN v.id IS NOT NULL THEN 0 ELSE n.amount-coalesce(nap.aplicado,0)-coalesce(nrf.reembolsado,0) END AS pendiente,
   CASE WHEN v.id IS NOT NULL THEN 'anulada'
     WHEN coalesce(nrf.reembolsado,0)>0 AND n.amount-coalesce(nap.aplicado,0)-nrf.reembolsado<=0 THEN 'reembolsada'
     WHEN coalesce(nap.aplicado,0)=0 AND coalesce(nrf.reembolsado,0)=0 THEN 'por_aplicar'
     WHEN n.amount-coalesce(nap.aplicado,0)-coalesce(nrf.reembolsado,0)<=0 THEN 'aplicada' ELSE 'parcial' END AS estado
   FROM supplier_credit_notes n LEFT JOIN nota_ap nap ON nap.note_id=n.id LEFT JOIN nota_rf nrf ON nrf.note_id=n.id
   LEFT JOIN inventory_supplier_return_voids v ON (v.laboratory_id,v.return_id)=(n.laboratory_id,n.return_id) WHERE n.laboratory_id=$1)`;

// Adelanta el invariante diferido de las aplicaciones de nota para que un fallo sea un rechazo 409 y no un 503 al COMMIT.
export async function comprobarNotasCredito(c) {
  await guarded({P0001: [409, 'SALDO_CAMBIO', 'el saldo de la cuenta cambió durante la operación; vuelve a consultar la cuenta del proveedor']},
    () => c.query('SET CONSTRAINTS public.check_supplier_credit_note_application IMMEDIATE'));
}

// D16 (268): aplica las notas de crédito pendientes de una orden de compra a las facturas vigentes de esa misma orden con saldo. Las
// notas van en orden de creación; las facturas, de la más antigua a la más reciente; el reparto es por tramos acumulados, todo en
// numeric de PostgreSQL (sin redondeos de JavaScript). Lo que no alcanza queda «por aplicar» y se reintenta al registrar la factura,
// anularla o reversar un pago. Quien la llama ya bloqueó la ficha del proveedor. Devuelve lo aplicado, en pesos, y las aplicaciones.
export async function aplicarNotasCredito(c, config, {purchaseOrderId, actor, operation}) {
  const r = await c.query(`WITH ${FACTURAS_CTE}, ${NOTAS_CTE},
    nt AS (SELECT n.id,n.pendiente AS monto,sum(n.pendiente) OVER (ORDER BY n.note_number) AS hi FROM notas_cr n
      WHERE n.purchase_order_id=$2 AND n.pendiente>0),
    nt2 AS (SELECT id,hi-monto AS lo,hi FROM nt),
    fa AS (SELECT f.id,f.balance AS monto,sum(f.balance) OVER (ORDER BY f.invoice_number) AS hi FROM facturas f
      WHERE f.purchase_order_id=$2 AND f.cancelled_at IS NULL AND f.balance>0),
    fa2 AS (SELECT id,hi-monto AS lo,hi FROM fa)
    INSERT INTO supplier_credit_note_applications(laboratory_id,id,note_id,invoice_id,purchase_order_id,amount,applied_by,operation_id)
    SELECT $1,gen_random_uuid(),n.id,f.id,$2,least(n.hi,f.hi)-greatest(n.lo,f.lo),$3,$4 FROM nt2 n JOIN fa2 f ON least(n.hi,f.hi)>greatest(n.lo,f.lo)
    RETURNING id,note_id,invoice_id,amount::text AS amount`, [config.labId, purchaseOrderId, actor, operation]);
  const total = (await c.query('SELECT coalesce(sum(x::numeric),0)::numeric(14,2)::text AS t FROM unnest($1::text[]) x', [r.rows.map(x => x.amount)])).rows[0].t;
  return {total, aplicaciones: r.rows};
}
