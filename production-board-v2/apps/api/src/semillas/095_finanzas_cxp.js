import {randomUUID} from 'node:crypto';
import {FINANZAS_ID, sid, operacion, ajuste} from './_util.js';

// Semilla SINTÉTICA de Finanzas fase 2 (cuentas por pagar y depreciación). Corre después de 055 (compras de ejemplo de
// Inventarios: OC-00001 de PRV-A recibida hace 35 días y OC-00002 de PRV-C enviada sin recibir) y añade, como lo harían
// los comandos (mismas tablas, operaciones y fechas pasadas):
//  · configuración de EJEMPLO: días de crédito de proveedores (el catálogo de proveedores no tiene el dato) y la
//    depreciación de activos (método, residual y fecha base: decisión PENDIENTE del laboratorio);
//  · la factura del proveedor de OC-00001 (cuadra con su recepción) con un pago parcial: queda saldo vencido;
//  · la factura de OC-00002 capturada antes de recibir (por conciliar) y un anticipo en efectivo a PRV-C sin aplicar.
// Ningún importe, folio ni documento es real; los textos llevan la marca «(ejemplo)» o «EJEMPLO».
export async function sembrar(c, config) {
  const lab = config.labId, tz = config.laboratoryTimezone;
  await ajuste(c, config, 'finanzas.cxp', {dias_credito_default: 30, dias_por_proveedor: {'PRV-A': 15, 'PRV-C': 21}},
    'Valores de EJEMPLO SINTÉTICOS (días de crédito de proveedores); confirmar con el laboratorio');
  await ajuste(c, config, 'finanzas.depreciacion', {metodo: 'linea_recta', valor_residual_pct: 5, factor_saldos_decrecientes: 2, fecha_base: 'compra'},
    'Valores de EJEMPLO SINTÉTICOS: método de depreciación, valor residual y fecha base pendientes de decisión del laboratorio');

  const hoy = (await c.query('SELECT (clock_timestamp() AT TIME ZONE $1)::date::text AS d', [tz])).rows[0].d;
  const dia = async n => (await c.query('SELECT ($1::date-$2::int)::text AS d', [hoy, n])).rows[0].d;
  const instante = async (n, hora = '10:30') => (await c.query('SELECT (($1::date-$2::int)::timestamp+$3::time) AT TIME ZONE $4 AS t', [hoy, n, hora, tz])).rows[0].t;
  const proveedor = async code => (await c.query('SELECT id FROM inventory_suppliers WHERE laboratory_id=$1 AND code=$2', [lab, code])).rows[0]?.id ?? null;
  const cuenta = async supplierId => {
    await c.query('INSERT INTO supplier_account_state(laboratory_id,supplier_id) VALUES($1,$2) ON CONFLICT DO NOTHING', [lab, supplierId]);
    await c.query('UPDATE supplier_account_state SET revision=revision+1 WHERE laboratory_id=$1 AND supplier_id=$2', [lab, supplierId]);
  };
  const factura = async ({clave, supplierId, orderId, receiptIds, supplierFolio, haceDias, dias, amount, notes}) => {
    const at = await instante(haceDias - 1, '13:10');
    const op = await operacion(c, config, {actor: FINANZAS_ID, command: 'registrarFacturaProveedor', at});
    const id = sid(`factura-proveedor:${clave}`);
    await c.query(`INSERT INTO supplier_invoices(laboratory_id,id,supplier_id,purchase_order_id,supplier_folio,invoice_date,credit_days,due_date,amount,notes,created_by,operation_id,created_at)
      VALUES($1,$2,$3,$4,$5,$6::date,$7::int,$6::date+$7::int,$8,$9,$10,$11,$12)`, [lab, id, supplierId, orderId, supplierFolio, await dia(haceDias), dias, amount, notes, FINANZAS_ID, op, at]);
    for (const r of receiptIds) {
      await c.query('INSERT INTO supplier_invoice_receipts(laboratory_id,invoice_id,purchase_order_id,receipt_id) VALUES($1,$2,$3,$4)', [lab, id, orderId, r]);
    }
    await cuenta(supplierId);
    return id;
  };
  const pago = async ({clave, supplierId, amount, method, reference, haceDias, aplicaciones = []}) => {
    const at = await instante(haceDias, '16:20');
    const op = await operacion(c, config, {actor: FINANZAS_ID, command: 'registrarPagoProveedor', at});
    const id = sid(`pago-proveedor:${clave}`);
    await c.query(`INSERT INTO supplier_payments(laboratory_id,id,supplier_id,amount,method,reference,paid_on,notes,recorded_by,operation_id,created_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`, [lab, id, supplierId, amount, method, reference, await dia(haceDias), 'Pago de ejemplo (SINTÉTICO).', FINANZAS_ID, op, at]);
    for (const [invoiceId, monto] of aplicaciones) {
      await c.query('INSERT INTO supplier_payment_applications(laboratory_id,id,payment_id,invoice_id,amount,applied_by,operation_id,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
        [lab, randomUUID(), id, invoiceId, monto, FINANZAS_ID, op, at]);
    }
    await cuenta(supplierId);
  };

  const prvA = await proveedor('PRV-A'), prvC = await proveedor('PRV-C');
  const oc1 = sid('oc:1'), oc2 = sid('oc:2');
  const existe = async id => (await c.query('SELECT 1 FROM inventory_purchase_orders WHERE laboratory_id=$1 AND id=$2', [lab, id])).rowCount === 1;
  // 1. OC-00001 (PRV-A, 6,050.00 recibido): factura que cuadra con su recepción, crédito 15 días, pago parcial → saldo vencido.
  if (prvA && await existe(oc1)) {
    const recepciones = (await c.query('SELECT id FROM inventory_purchase_receipts WHERE laboratory_id=$1 AND purchase_order_id=$2 ORDER BY created_at', [lab, oc1])).rows.map(r => r.id);
    const f1 = await factura({clave: 'OC-00001', supplierId: prvA, orderId: oc1, receiptIds: recepciones, supplierFolio: 'ZA-EJEMPLO-1187', haceDias: 34, dias: 15,
      amount: '6050.00', notes: 'Factura de ejemplo contra la recepción de OC-00001 (SINTÉTICA).'});
    await pago({clave: 'PRV-A-1', supplierId: prvA, amount: '3000.00', method: 'transferencia', reference: 'SPEI-PROV-EJEMPLO-0001', haceDias: 12, aplicaciones: [[f1, '3000.00']]});
  }
  // 2. OC-00002 (PRV-C, enviada): factura recibida antes de la mercancía (por conciliar) y anticipo en efectivo sin aplicar.
  if (prvC && await existe(oc2)) {
    await factura({clave: 'OC-00002', supplierId: prvC, orderId: oc2, receiptIds: [], supplierFolio: 'IDN-EJEMPLO-552', haceDias: 5, dias: 21,
      amount: '3680.00', notes: 'Factura de ejemplo recibida antes de la mercancía (SINTÉTICA).'});
    await pago({clave: 'PRV-C-anticipo', supplierId: prvC, amount: '500.00', method: 'efectivo', reference: 'RECIBO-PROV-EJEMPLO-08', haceDias: 2});
  }
}
