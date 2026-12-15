import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {parse, uuid} from '../../contracts.js';
import {receiptFrom, shortText, optionalText, fail, audit, notify, isoText, positiveQuantity, labScope} from '../../comun.js';
import {MODULO, verCostos, folio, bloquearClaves, almacenActivo, compara, calcula, insertarMovimiento, fechaLaboratorio, avisarReorden, avisarMaterialPorFaltar, exigirPiezaEntera} from '../../dominio/inventarios.js';
import {degradarReservas} from '../../dominio/reservas.js';
import {bloquearProveedor, avanzarProveedor, aplicarNotasCredito, comprobarNotasCredito, NOTAS_CTE} from '../../dominio/finanzas-cxp.js';

// D16 (David, 2026-12-10): «Devolución de material: Almacén registra qué lote y cuánto regresa de una orden de compra; sale del
// inventario y el sistema genera la nota de crédito (cantidad × precio de la OC) que baja el saldo por pagar de la factura de
// esa OC. No hay nota por monto sin material.» Migración 268.
//  · Quien recibe contra OC (inventario.recibir) devuelve: es la misma persona de Almacén y no hay permiso nuevo.
//  · Solo se devuelve lo recibido de ESA OC (línea y lote), neto de correcciones y de devoluciones anteriores, y no más de lo que
//    hay del lote en el almacén de origen. Sale con un movimiento 'ajuste' negativo; la recepción de la OC no cambia.
//  · Del lote «en revisión» (bodega única, 270) solo se devuelve lo dañado aceptado de esa OC que sigue en evaluación (D21): la partida baja
//    su «en evaluación» y sube «devuelto». Lo no apto lo da de baja Calidad.
//  · La nota es un registro interno de cuentas por pagar (no un CFDI): cantidad × costo unitario de la línea de la OC. Se aplica sola
//    a la factura vigente de la OC con saldo; lo que no alcance, o sin factura, queda «por aplicar» hasta que haya factura.
const RECIBIR = ['inventario.recibir'];
const LEER_DEV = ['inventario.recibir', 'inventario.comprar', 'inventario.costos', 'inventario.aprobar_compras', 'finanzas.cxp'];
// Existencias y lotes del almacén solo para quien ve inventario (recibir o leer); las demás áreas ven las devoluciones y sus notas.
const verStock = auth => labScope(auth, 'inventario.recibir') || labScope(auth, 'inventario.leer');
const idParam = z.strictObject({id: uuid});
// Importes de la nota: mismo criterio que /finanzas/cxp/notas-credito (cxp o costos de inventario).
const verNotas = auth => verCostos(auth) || labScope(auth, 'finanzas.cxp');
const verPrecios = auth => verCostos(auth) || labScope(auth, 'inventario.aprobar_compras') || labScope(auth, 'finanzas.cxp');

// Lo devolvible de una OC: por línea, lote y almacén, con lo recibido neto, lo ya devuelto y lo que hay.
async function devolvibles(c, config, purchaseOrderId) {
  return (await c.query(`WITH recibido AS (
      SELECT rl.po_line,rl.lot_id,sum(rl.quantity) AS q FROM inventory_purchase_receipt_lines_net rl
      WHERE rl.laboratory_id=$1 AND rl.purchase_order_id=$2 GROUP BY rl.po_line,rl.lot_id),
    devuelto AS (
      SELECT r.po_line,r.lot_id,sum(r.quantity) AS q FROM inventory_supplier_returns r WHERE r.laboratory_id=$1 AND r.purchase_order_id=$2
        AND NOT EXISTS (SELECT 1 FROM inventory_supplier_return_voids v WHERE v.laboratory_id=r.laboratory_id AND v.return_id=r.id) GROUP BY r.po_line,r.lot_id),
    sitio AS (
      SELECT b.lot_id,b.warehouse_id,b.on_hand FROM stock_balances b WHERE b.laboratory_id=$1 AND b.on_hand>0
        AND b.lot_id IN (SELECT lot_id FROM recibido)),
    en_evaluacion AS (
      SELECT qi.lot_id,qi.warehouse_id,sum(qi.pending) AS q FROM inventory_quarantine_items qi
      WHERE qi.laboratory_id=$1 AND qi.pending>0 AND (EXISTS (SELECT 1 FROM inventory_receipt_differences d
        WHERE d.laboratory_id=qi.laboratory_id AND d.movement_id=qi.movement_id AND d.purchase_order_id=$2 AND d.kind='danado_aceptado')
        OR EXISTS (SELECT 1 FROM inventory_supplier_return_voids vv JOIN inventory_supplier_returns rr ON (rr.laboratory_id,rr.id)=(vv.laboratory_id,vv.return_id)
        WHERE vv.laboratory_id=qi.laboratory_id AND vv.movement_id=qi.movement_id AND rr.purchase_order_id=$2))
      GROUP BY qi.lot_id,qi.warehouse_id)
    SELECT r.po_line,s.code AS sku_code,s.display_name AS sku_name,l.unit,r.lot_id,lo.code AS lot_code,
      r.q::numeric(14,4)::text AS received,coalesce(d.q,0)::numeric(14,4)::text AS returned,
      greatest(r.q-coalesce(d.q,0),0)::numeric(14,4)::text AS returnable,
      si.warehouse_id,w.code AS warehouse_code,w.display_name AS warehouse_name,wp.kind AS warehouse_kind,(lo.review_of_lot_id IS NOT NULL OR wp.kind='cuarentena') AS en_revision,si.on_hand::numeric(14,4)::text AS on_hand,
      (CASE WHEN lo.review_of_lot_id IS NOT NULL OR wp.kind='cuarentena' THEN least(greatest(r.q-coalesce(d.q,0),0),coalesce(ev.q,0)) ELSE least(greatest(r.q-coalesce(d.q,0),0),si.on_hand) END)::numeric(14,4)::text AS max,
      l.unit_cost::text AS unit_cost
    FROM recibido r JOIN inventory_purchase_order_lines l ON (l.laboratory_id,l.purchase_order_id,l.line)=($1,$2,r.po_line)
      JOIN skus s ON (s.laboratory_id,s.id)=(l.laboratory_id,l.sku_id) JOIN stock_lots lo ON (lo.laboratory_id,lo.id)=($1,r.lot_id)
      LEFT JOIN devuelto d ON (d.po_line,d.lot_id)=(r.po_line,r.lot_id)
      JOIN sitio si ON si.lot_id=r.lot_id JOIN warehouses w ON (w.laboratory_id,w.id)=($1,si.warehouse_id)
      JOIN inventory_warehouse_profiles wp ON (wp.laboratory_id,wp.warehouse_id)=($1,si.warehouse_id)
      LEFT JOIN en_evaluacion ev ON (ev.lot_id,ev.warehouse_id)=(r.lot_id,si.warehouse_id)
    WHERE r.q-coalesce(d.q,0)>0
    ORDER BY r.po_line,lo.code,w.code`, [config.labId, purchaseOrderId])).rows;
}

export function registrarDevolucionProveedor({config, read, command}) {
  read('/api/v1/inventario/compras/ordenes/:id/devoluciones', LEER_DEV, async (c, req, auth) => {
    const {id} = parse(idParam, req.params);
    const precios = verPrecios(auth);
    const oc = (await c.query(`SELECT o.id,${folio('OC', 'o.number')} AS folio,o.status,o.supplier_id,s.name AS supplier_name FROM inventory_purchase_orders o
      JOIN inventory_suppliers s ON (s.laboratory_id,s.id)=(o.laboratory_id,o.supplier_id) WHERE o.laboratory_id=$1 AND o.id=$2`, [config.labId, id])).rows[0];
    if (!oc) fail(404, 'NO_ENCONTRADO');
    const stock = verStock(auth);
    const lotes = stock ? (await devolvibles(c, config, id)).map(({unit_cost, ...l}) => (precios ? {...l, unit_cost} : l)) : [];
    const devoluciones = (await c.query(`WITH ${NOTAS_CTE} SELECT r.id,${folio('DV', 'r.number')} AS folio,r.po_line,s.code AS sku_code,lo.code AS lot_code,w.code AS warehouse_code,r.unit,
        r.quantity::text AS quantity,r.reason,r.note,u.display_name AS created_by,${isoText('r.created_at')} AS created_at,
        n.id AS note_id,n.folio AS credit_note_folio,n.amount::text AS amount,n.aplicado::numeric(14,2)::text AS applied,n.reembolsado::numeric(14,2)::text AS refunded,
        n.pendiente::numeric(14,2)::text AS pending,n.estado AS state,
        v.reason AS void_reason,${isoText('v.voided_at')} AS voided_at,vu.display_name AS voided_by
      FROM inventory_supplier_returns r JOIN skus s ON (s.laboratory_id,s.id)=(r.laboratory_id,r.sku_id) JOIN stock_lots lo ON (lo.laboratory_id,lo.id)=(r.laboratory_id,r.lot_id)
        JOIN warehouses w ON (w.laboratory_id,w.id)=(r.laboratory_id,r.warehouse_id) JOIN users u ON (u.laboratory_id,u.id)=(r.laboratory_id,r.created_by)
        LEFT JOIN notas_cr n ON n.return_id=r.id
        LEFT JOIN inventory_supplier_return_voids v ON (v.laboratory_id,v.return_id)=(r.laboratory_id,r.id)
        LEFT JOIN users vu ON (vu.laboratory_id,vu.id)=(v.laboratory_id,v.voided_by)
      WHERE r.laboratory_id=$1 AND r.purchase_order_id=$2 ORDER BY r.number`, [config.labId, id])).rows.map(d => {
      const {amount, applied, refunded, pending, state, credit_note_folio, note_id, voided_by, void_reason, voided_at, ...resto} = d;
      const anulacion = voided_at ? {voided_at, voided_by, void_reason} : {};
      if (!verNotas(auth)) return {...resto, ...anulacion, credit_note_folio, credit_note_state: state};
      return {...resto, ...anulacion, credit_note_id: note_id, credit_note_folio, credit_note_amount: amount, credit_note_applied: applied,
        credit_note_refunded: refunded, credit_note_pending: pending, credit_note_state: state};
    });
    return {purchase_order_id: oc.id, folio: oc.folio, status: oc.status, supplier_name: oc.supplier_name, prices_visible: precios, stock_visible: stock, lots: lotes, returns: devoluciones};
  });

  command('/api/v1/inventario/compras/ordenes/:id/devoluciones', {
    name: 'devolverMaterialProveedor', params: idParam, permissions: RECIBIR,
    schema: z.strictObject({po_line: z.number().int().positive(), lot_id: uuid, warehouse_id: uuid, quantity: positiveQuantity, reason: shortText(500), note: optionalText(1000)}),
    receipt: receiptFrom({operation_id: z.string(), return_id: z.string(), folio: z.string(), quantity: z.string(), unit: z.string(), credit_note_id: z.string().optional(),
      credit_note_folio: z.string().optional(), amount: z.string().optional(), applied: z.string().optional(), pending: z.string().optional()}),
    execute: async ({client: c, auth, key, params, body}) => {
      // Orden de bloqueo de la recepción: OC → líneas → claves de inventario; después la ficha del proveedor (como el pago).
      const o = (await c.query(`SELECT o.id,${folio('OC', 'o.number')} AS folio,o.status,o.supplier_id FROM inventory_purchase_orders o
        WHERE o.laboratory_id=$1 AND o.id=$2 FOR UPDATE`, [config.labId, params.id])).rows[0];
      if (!o) fail(404, 'NO_ENCONTRADO');
      if (['borrador', 'cancelada'].includes(o.status)) fail(409, 'TRANSICION_INVALIDA', `la OC ${o.folio} no tiene recepciones (está ${o.status})`);
      const linea = (await c.query(`SELECT line,sku_id,unit,unit_cost::text AS unit_cost FROM inventory_purchase_order_lines WHERE laboratory_id=$1 AND purchase_order_id=$2
        ORDER BY line FOR UPDATE`, [config.labId, o.id])).rows.find(l => l.line === body.po_line);
      if (!linea) fail(422, 'DATOS_INVALIDOS', `la OC no tiene la línea ${body.po_line}`);
      // Una OC enviada siempre tiene precio en todas sus líneas (el envío lo exige y la base lo repite, 043/061), así que no hay línea sin precio aquí.
      const monto = (await c.query('SELECT round($1::numeric*$2::numeric,2)::text AS m', [body.quantity, linea.unit_cost])).rows[0].m;
      if (!(await compara(c, monto, '>', '0'))) fail(409, 'DEVOLUCION_SIN_IMPORTE', `la devolución de ${body.quantity} ${linea.unit} de la línea ${body.po_line} de ${o.folio} no tiene importe a precio de la OC: no se genera nota de crédito por monto cero`);
      const w = await almacenActivo(c, config, body.warehouse_id);
      await bloquearClaves(c, config, [{sku_id: linea.sku_id, warehouse_id: w.id}]);
      await bloquearProveedor(c, config, o.supplier_id);
      const sitio = (await devolvibles(c, config, o.id)).find(l => l.po_line === body.po_line && l.lot_id === body.lot_id && l.warehouse_id === w.id);
      const recibido = (await c.query(`SELECT coalesce(sum(rl.quantity),0)::numeric(14,4)::text AS q FROM inventory_purchase_receipt_lines_net rl
        WHERE rl.laboratory_id=$1 AND rl.purchase_order_id=$2 AND rl.po_line=$3 AND rl.lot_id=$4`, [config.labId, o.id, body.po_line, body.lot_id])).rows[0].q;
      if (!(await compara(c, recibido, '>', '0'))) fail(422, 'DATOS_INVALIDOS', `el lote no se recibió en la línea ${body.po_line} de ${o.folio}`);
      if (!sitio) fail(409, 'DEVOLUCION_EXCEDE', `de ${o.folio} no queda ese lote por devolver en ${w.code}: ya se devolvió o no hay existencia ahí`);
      if (!(await compara(c, body.quantity, '<=', sitio.returnable))) {
        fail(409, 'DEVOLUCION_EXCEDE', `de la línea ${body.po_line} se pueden devolver ${sitio.returnable} ${linea.unit}: se recibieron ${sitio.received} y ya se devolvieron ${sitio.returned}`);
      }
      if (!(await compara(c, body.quantity, '<=', sitio.max))) {
        fail(409, 'DEVOLUCION_EXCEDE', sitio.en_revision
          ? `del lote ${sitio.lot_code} solo se pueden devolver ${sitio.max} ${linea.unit}: lo dañado aceptado de ${o.folio} que sigue en evaluación; lo no apto lo da de baja Calidad`
          : `en ${w.code} hay ${sitio.on_hand} ${linea.unit} de ese lote: no se puede devolver más`);
      }
      // D5: no sale media pieza.
      await exigirPiezaEntera(c, config, {skuId: linea.sku_id, quantity: body.quantity});
      // D21: del lote «en revisión» (o de un almacén de cuarentena anterior a la bodega única) se resuelve la partida abierta (más antigua primero) antes de la salida: la guarda del almacén no deja
      // salir lo que sigue en evaluación.
      const partidas = [];
      if (sitio.en_revision) {
        let falta = body.quantity;
        const abiertas = (await c.query(`SELECT qi.id,${folio('CU', 'qi.number')} AS folio,qi.pending::text AS pending FROM inventory_quarantine_items qi
          WHERE qi.laboratory_id=$1 AND qi.lot_id=$2 AND qi.warehouse_id=$3 AND qi.pending>0 AND (EXISTS (SELECT 1 FROM inventory_receipt_differences d
            WHERE d.laboratory_id=qi.laboratory_id AND d.movement_id=qi.movement_id AND d.purchase_order_id=$4 AND d.kind='danado_aceptado')
            OR EXISTS (SELECT 1 FROM inventory_supplier_return_voids vv JOIN inventory_supplier_returns rr ON (rr.laboratory_id,rr.id)=(vv.laboratory_id,vv.return_id)
            WHERE vv.laboratory_id=qi.laboratory_id AND vv.movement_id=qi.movement_id AND rr.purchase_order_id=$4))
          ORDER BY qi.number FOR UPDATE`, [config.labId, body.lot_id, w.id, o.id])).rows;
        for (const p of abiertas) {
          if (!(await compara(c, falta, '>', '0'))) break;
          const x = (await compara(c, falta, '<', p.pending)) ? falta : p.pending;
          await c.query(`UPDATE inventory_quarantine_items SET pending=pending-$3::numeric,returned=returned+$3::numeric,revision=revision+1,updated_at=clock_timestamp()
            WHERE laboratory_id=$1 AND id=$2`, [config.labId, p.id, x]);
          partidas.push({id: p.id, folio: p.folio, quantity: x});
          falta = (await c.query('SELECT ($1::numeric-$2::numeric)::text AS q', [falta, x])).rows[0].q;
        }
      }
      const motivo = `Devolución al proveedor de ${o.folio}: ${body.reason.slice(0, 300)}`;
      const salida = await insertarMovimiento(c, config, {type: 'ajuste', sku_id: linea.sku_id, lot_id: body.lot_id, warehouse_id: w.id, quantity: `-${body.quantity}`,
        unit: linea.unit, actor: auth.user_id, operation: key, reason: motivo});
      const id = randomUUID(), noteId = randomUUID();
      const dv = (await c.query(`INSERT INTO inventory_supplier_returns(laboratory_id,id,purchase_order_id,po_line,supplier_id,sku_id,lot_id,warehouse_id,unit,quantity,unit_cost,amount,
          reason,note,movement_id,created_by,operation_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::numeric,$11::numeric,$12::numeric,$13,$14,$15,$16,$17)
        RETURNING ${folio('DV', 'number')} AS folio`, [config.labId, id, o.id, body.po_line, o.supplier_id, linea.sku_id, body.lot_id, w.id, linea.unit, body.quantity,
        linea.unit_cost, monto, body.reason, body.note ?? null, salida.id, auth.user_id, key])).rows[0].folio;
      const nc = (await c.query(`INSERT INTO supplier_credit_notes(laboratory_id,id,supplier_id,purchase_order_id,return_id,amount,created_by,operation_id)
        VALUES($1,$2,$3,$4,$5,$6::numeric,$7,$8) RETURNING folio`, [config.labId, noteId, o.supplier_id, o.id, id, monto, auth.user_id, key])).rows[0].folio;
      const aplicadas = await aplicarNotasCredito(c, config, {purchaseOrderId: o.id, actor: auth.user_id, operation: key});
      await comprobarNotasCredito(c);
      await avanzarProveedor(c, config, o.supplier_id);
      const aplicado = (await c.query(`SELECT coalesce(sum(a.amount),0)::numeric(14,2)::text AS q FROM supplier_credit_note_applications a WHERE a.laboratory_id=$1 AND a.note_id=$2`,
        [config.labId, noteId])).rows[0].q;
      const porAplicar = (await c.query('SELECT ($1::numeric-$2::numeric)::numeric(14,2)::text AS q', [monto, aplicado])).rows[0].q;
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'devolucion_proveedor', entityId: id, action: 'material_devuelto_proveedor',
        data: {folio: dv, credit_note: nc, purchase_order: o.folio, line: String(body.po_line), quantity: body.quantity, reason: body.reason,
          ...(partidas.length ? {quarantine_items: partidas.map(p => p.folio)} : {}), applications: aplicadas.aplicaciones.length}});
      // Sin importes en el aviso: lo leen también quienes no ven precios de compra.
      await notify(c, config, {kind: 'finanzas.devolucion_proveedor', severity: 'advertencia', module: 'finanzas',
        title: `Devolución ${dv} al proveedor de ${o.folio}: nota de crédito ${nc}`.slice(0, 200),
        body: `${dv}: Almacén devolvió ${body.quantity} ${linea.unit} de la línea ${body.po_line} de ${o.folio}. Se generó la nota de crédito ${nc}${Number(porAplicar) === 0 ? ' y quedó aplicada a la factura de la orden' : ' y queda por aplicar a la factura de la orden'}: revisa el saldo del proveedor en Cuentas por pagar.`,
        entity: 'orden_compra', entityId: o.id, audience: 'finanzas.cxp'});
      const claves = [{sku_id: linea.sku_id, warehouse_id: w.id}], fecha = await fechaLaboratorio(c, config);
      await degradarReservas(c, config, {claves, motivo: `devolución ${dv}`, actor: auth.user_id, operation: key});
      await avisarReorden(c, config, claves, fecha);
      await avisarMaterialPorFaltar(c, config, claves, fecha);
      // El importe solo lo ve quien ve los precios de compra (mismo criterio que /notas-credito).
      return {status: 201, result: {operation_id: key, return_id: id, folio: dv, quantity: await calcula(c, '$1::numeric(14,4)', [body.quantity]), unit: linea.unit,
        credit_note_id: noteId, credit_note_folio: nc, ...(verNotas(auth) ? {amount: monto, applied: aplicado, pending: porAplicar} : {})}};
    },
  });
}
