import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {ApiError} from '../../security.js';
import {parse, uuid} from '../../contracts.js';
import {receiptFrom, fail, audit, notify, isoText, positiveQuantity, shortText} from '../../comun.js';
import {MODULO, folio, bloquearClaves, insertarMovimiento, compara, calcula, fechaLaboratorio, avisarReorden, avisarMaterialPorFaltar, exigirPiezaEntera} from '../../dominio/inventarios.js';
import {degradarReservas} from '../../dominio/reservas.js';
import {anotar, moverCustodia, reponerNecesidad} from '../../dominio/custodia.js';
import {avanzarProveedor} from '../../dominio/finanzas-cxp.js';
import {recalcularExcedentes} from '../finanzas-cxp.js';

// D15 (David, 2026-10-04): «los errores de captura deben poder corregirse por alguien con privilegios después de que se han
// capturado» (migraciones 046 y 051). Nada se borra: un registro ligado a la captura (inventory_capture_corrections) deshace la
// parte equivocada, con motivo y responsable; si mueve existencia, lleva su contramovimiento 'ajuste' al costo del movimiento
// que deshace. Solo sobre lo que queda: si una parte de lo recibido ya salió, se corrige el resto. El dato correcto se captura
// después por la vía normal.
//  · Desde Movimientos: recepción general, recepción contra OC, carga inicial, merma y traspaso (no los de apertura de unidad),
//    fuera de almacenes de cuarentena (lo que está ahí lo resuelve la evaluación de Calidad). La recepción contra OC además baja
//    lo recibido de su línea (la OC vuelve a parcial o enviada) y, si una factura vigente la ampara, avisa a Finanzas: la
//    factura no cambia y su conciliación muestra la diferencia.
//  · Desde «Surtido y consumo»: el consumo. El directo regresa a su almacén y lote; el de custodia vuelve a lo asignado del
//    trabajo, o a «por resolver» si el trabajo ya no lo usará. El consumo real (D20), los cargos de material y lo usado de una
//    unidad abierta cuentan solo lo neto.
const AJUSTAR = ['inventario.ajustar'];
const idParam = z.strictObject({id: uuid});

// Captura a la que pertenece un movimiento y si se puede corregir (con el motivo si no).
async function captura(c, config, movementId) {
  const m = (await c.query(`SELECT m.id,m.movement_type,m.sku_id,m.lot_id,m.warehouse_id,m.quantity::text AS quantity,m.unit,s.code AS sku_code,
      l.code AS lot_code,(l.review_of_lot_id IS NOT NULL) AS en_revision,w.code AS warehouse_code,wp.kind AS warehouse_kind,${isoText('m.created_at')} AS at,
      EXISTS(SELECT 1 FROM stock_receptions sr WHERE m.movement_type='recepcion' AND (sr.laboratory_id,sr.actor_id,sr.operation_id)=(m.laboratory_id,m.actor_id,m.operation_id)) AS recepcion,
      (SELECT json_build_object('purchase_order_id',po.id,'folio',${folio('OC', 'po.number')},'status',po.status,'po_line',rl.po_line,'ordered',pl.quantity::text,
          'received',pl.received_qty::text,'supplier',sup.name,
          'invoice',(SELECT i.folio FROM supplier_invoice_receipts sir JOIN supplier_invoices i ON (i.laboratory_id,i.id)=(sir.laboratory_id,sir.invoice_id)
            WHERE sir.laboratory_id=rl.laboratory_id AND sir.receipt_id=rl.receipt_id AND i.cancelled_at IS NULL LIMIT 1))
        FROM inventory_purchase_receipt_lines rl JOIN inventory_purchase_orders po ON (po.laboratory_id,po.id)=(rl.laboratory_id,rl.purchase_order_id)
        JOIN inventory_purchase_order_lines pl ON (pl.laboratory_id,pl.purchase_order_id,pl.line)=(rl.laboratory_id,rl.purchase_order_id,rl.po_line)
        JOIN inventory_suppliers sup ON (sup.laboratory_id,sup.id)=(po.laboratory_id,po.supplier_id)
        WHERE (rl.laboratory_id,rl.movement_id)=(m.laboratory_id,m.id)) AS oc,
      EXISTS(SELECT 1 FROM inventory_initial_load_lines il WHERE (il.laboratory_id,il.movement_id)=(m.laboratory_id,m.id)) AS carga,
      (SELECT lo.kind FROM inventory_losses lo WHERE (lo.laboratory_id,lo.movement_id)=(m.laboratory_id,m.id)) AS perdida,
      EXISTS(SELECT 1 FROM inventory_losses lo WHERE (lo.laboratory_id,lo.movement_id)=(m.laboratory_id,m.id) AND lo.open_unit_id IS NOT NULL) AS perdida_de_unidad,
      (SELECT json_build_object('id',co.id,'folio',${folio('CON', 'co.number')}) FROM inventory_consumptions co
        WHERE (co.laboratory_id,co.movement_id)=(m.laboratory_id,m.id)) AS consumo,
      EXISTS(SELECT 1 FROM inventory_capture_corrections cc WHERE cc.laboratory_id=m.laboratory_id AND (cc.out_movement_id=m.id OR cc.in_movement_id=m.id)) AS es_correccion,
      EXISTS(SELECT 1 FROM inventory_count_lines cl WHERE (cl.laboratory_id,cl.adjustment_movement_id)=(m.laboratory_id,m.id)) AS conteo
    FROM stock_movements m JOIN skus s ON (s.laboratory_id,s.id)=(m.laboratory_id,m.sku_id) JOIN stock_lots l ON (l.laboratory_id,l.id)=(m.laboratory_id,m.lot_id)
    JOIN warehouses w ON (w.laboratory_id,w.id)=(m.laboratory_id,m.warehouse_id)
    LEFT JOIN inventory_warehouse_profiles wp ON (wp.laboratory_id,wp.warehouse_id)=(m.laboratory_id,m.warehouse_id)
    WHERE m.laboratory_id=$1 AND m.id=$2`, [config.labId, movementId])).rows[0];
  if (!m) throw new ApiError(404, 'NO_ENCONTRADO');
  const t = (await c.query(`SELECT t.id,${folio('TR', 't.number')} AS folio,t.purpose,t.quantity::text AS quantity,t.out_movement_id,t.in_movement_id,
      t.from_warehouse_id,t.to_warehouse_id,fw.code AS from_code,tw.code AS to_code,fp.kind AS from_kind,tp.kind AS to_kind
    FROM inventory_transfers t JOIN warehouses fw ON (fw.laboratory_id,fw.id)=(t.laboratory_id,t.from_warehouse_id)
    JOIN warehouses tw ON (tw.laboratory_id,tw.id)=(t.laboratory_id,t.to_warehouse_id)
    LEFT JOIN inventory_warehouse_profiles fp ON (fp.laboratory_id,fp.warehouse_id)=(t.laboratory_id,t.from_warehouse_id)
    LEFT JOIN inventory_warehouse_profiles tp ON (tp.laboratory_id,tp.warehouse_id)=(t.laboratory_id,t.to_warehouse_id)
    WHERE t.laboratory_id=$1 AND (t.out_movement_id=$2 OR t.in_movement_id=$2)`, [config.labId, movementId])).rows[0];
  const base = {movement_id: m.id, sku_id: m.sku_id, sku_code: m.sku_code, lot_id: m.lot_id, lot_code: m.lot_code, unit: m.unit, at: m.at};
  const no = (motivo, kind = null) => ({...base, kind, correctable: false, reason: motivo, quantity: m.quantity.replace(/^-/, ''), warehouse_code: m.warehouse_code});
  if (m.es_correccion) return no('Es una corrección: no se corrige otra vez.');
  if (m.consumo) {
    return {...no(`Los consumos se corrigen en «Surtido y consumo» (${m.consumo.folio}): ahí se ve si lo corregido vuelve al almacén o a la custodia del trabajo.`, 'consumo'),
      consumption_id: m.consumo.id, consumption_folio: m.consumo.folio};
  }
  if (m.conteo) return no('Un ajuste por conteo se corrige con otro conteo.');
  if (t) {
    if (t.purpose === 'apertura_unidad') return no('La apertura de una unidad se resuelve en «Unidades y rendimiento».', 'traspaso');
    if (t.from_kind === 'cuarentena' || t.to_kind === 'cuarentena') return no('Un traspaso de o hacia cuarentena lo resuelve la evaluación de Calidad.', 'traspaso');
    return {...base, kind: 'traspaso', correctable: true, quantity: t.quantity, original_movement_id: t.out_movement_id, entry_movement_id: t.in_movement_id,
      exit_movement_id: t.out_movement_id, entry_warehouse_id: t.to_warehouse_id, exit_warehouse_id: t.from_warehouse_id, document: t.folio,
      warehouse_code: `${t.from_code} → ${t.to_code}`};
  }
  if (m.warehouse_kind === 'cuarentena') return no('Lo que está en cuarentena lo resuelve la evaluación de Calidad.');
  // Bodega única (270): lo del lote «en revisión» también lo resuelve Calidad.
  if (m.en_revision) return no('Lo que está en revisión lo resuelve la evaluación de Calidad.');
  if (m.perdida === 'baja') return no('La baja es el dictamen de una evaluación, no un error de captura.', 'baja');
  // La merma de una unidad abierta (remanente al cerrar o merma de la unidad) no salió como existencia normal: corregirla aquí
  // devolvería al almacén una fracción de unidad.
  if (m.perdida_de_unidad) return no('La merma de una unidad abierta se resuelve en «Unidades y rendimiento».', 'merma');
  if (m.perdida === 'merma') {
    return {...base, kind: 'merma', correctable: true, quantity: m.quantity.replace(/^-/, ''), original_movement_id: m.id, exit_movement_id: m.id,
      exit_warehouse_id: m.warehouse_id, warehouse_code: m.warehouse_code};
  }
  if (m.oc) {
    return {...base, kind: 'recepcion_oc', correctable: true, quantity: m.quantity, original_movement_id: m.id, entry_movement_id: m.id,
      entry_warehouse_id: m.warehouse_id, warehouse_code: m.warehouse_code, document: m.oc.folio, purchase_order: m.oc};
  }
  if (m.carga || (m.movement_type === 'recepcion' && m.recepcion)) {
    return {...base, kind: m.carga ? 'carga_inicial' : 'recepcion', correctable: true, quantity: m.quantity, original_movement_id: m.id, entry_movement_id: m.id,
      entry_warehouse_id: m.warehouse_id, warehouse_code: m.warehouse_code};
  }
  return no('Este movimiento no es una captura que se corrija desde aquí.');
}

// Lo que todavía se puede corregir: lo no corregido de la captura y, si se deshace una entrada, lo que queda en esa posición.
async function maximo(c, config, k) {
  const ya = (await c.query(`SELECT coalesce(sum(quantity),0)::text AS q FROM inventory_capture_corrections WHERE laboratory_id=$1 AND original_movement_id=$2`,
    [config.labId, k.original_movement_id])).rows[0].q;
  let max = await calcula(c, 'greatest(0,$1::numeric-$2::numeric)::numeric(14,4)', [k.quantity, ya]);
  let existencia = null;
  if (k.entry_movement_id) {
    existencia = (await c.query('SELECT coalesce(on_hand,0)::text AS q FROM stock_balances WHERE laboratory_id=$1 AND sku_id=$2 AND lot_id=$3 AND warehouse_id=$4',
      [config.labId, k.sku_id, k.lot_id, k.entry_warehouse_id])).rows[0]?.q ?? '0';
    max = await calcula(c, 'least($1::numeric,$2::numeric)::numeric(14,4)', [max, existencia]);
  }
  return {corrected: await calcula(c, '$1::numeric(14,4)', [ya]), max, on_hand: existencia};
}

// Recepción contra OC corregida: lo recibido de su línea baja exactamente lo corregido y el estado de la OC lo refleja (recibida
// → parcial o enviada; una cerrada sigue cerrada). La factura vigente que ampara la recepción no cambia su importe: Finanzas recibe
// el aviso. AUD-117 (David, 2026-10-08): su excedente se recalcula con lo vigente (lo recibido que ampara baja; el excedente puede
// subir y lo nuevo vuelve a pedir autorización), con la bitácora del recálculo (recalcularExcedentes, modulos/finanzas-cxp.js).
async function corregirOrdenCompra(c, config, {k, quantity, folio: f, reason, actor, operation}) {
  const po = k.purchase_order;
  await c.query('UPDATE inventory_purchase_order_lines SET received_qty=received_qty-$4::numeric WHERE laboratory_id=$1 AND purchase_order_id=$2 AND line=$3',
    [config.labId, po.purchase_order_id, po.po_line, quantity]);
  const o = (await c.query(`SELECT o.status,o.revision::text AS revision,
      (SELECT CASE WHEN bool_and(l.received_qty>=l.quantity) THEN 'recibida' WHEN bool_or(l.received_qty>0) THEN 'parcial' ELSE 'enviada' END
        FROM inventory_purchase_order_lines l WHERE l.laboratory_id=o.laboratory_id AND l.purchase_order_id=o.id) AS derivado,
      l.received_qty::text AS received,greatest(0,l.quantity-l.received_qty)::text AS pending
    FROM inventory_purchase_orders o JOIN inventory_purchase_order_lines l ON (l.laboratory_id,l.purchase_order_id,l.line)=(o.laboratory_id,o.id,$3)
    WHERE o.laboratory_id=$1 AND o.id=$2`, [config.labId, po.purchase_order_id, po.po_line])).rows[0];
  let {status, revision} = o;
  // Una OC parcial cambia de revisión aunque siga parcial: quien la tenía abierta (cerrar con faltante) vuelve a consultarla.
  if ((['recibida', 'parcial'].includes(o.status) && o.derivado !== o.status) || o.status === 'parcial') {
    ({status, revision} = (await c.query(`UPDATE inventory_purchase_orders SET status=$3,revision=revision+1 WHERE laboratory_id=$1 AND id=$2
      RETURNING status,revision::text AS revision`, [config.labId, po.purchase_order_id, ['recibida', 'parcial'].includes(o.status) ? o.derivado : o.status])).rows[0]);
  }
  if (po.invoice) {
    const cambios = await recalcularExcedentes(c, config, {purchaseOrderId: po.purchase_order_id, actor, operation, motivo: `corrección de recepción ${f}`});
    if (cambios.length) await avanzarProveedor(c, config, (await c.query('SELECT supplier_id FROM inventory_purchase_orders WHERE laboratory_id=$1 AND id=$2',
      [config.labId, po.purchase_order_id])).rows[0].supplier_id);
    // Sin importes (el aviso lo leen también quienes no ven precios de compra): solo si la factura pide autorización ahora.
    // Revisión de aud11/avisoscxp: una factura anterior a la 074 (sin comparación guardada) no se recalcula; el aviso dice entonces
    // que no cambia, como antes de AUD-117.
    const propia = cambios.find(x => x.folio === po.invoice);
    const factura = propia
      ? `El importe de la factura ${po.invoice} no cambia; su excedente se recalculó con lo recibido vigente${propia.pide && !propia.pedia ? ' y ahora pide autorización' : ''}`
      : `La factura ${po.invoice} no cambia`;
    await notify(c, config, {kind: 'finanzas.recepcion_corregida', severity: 'advertencia', module: 'finanzas',
      title: `Recepción de ${po.folio} corregida: la ampara la factura ${po.invoice}`.slice(0, 200),
      body: `${f}: se corrigieron ${quantity} ${k.unit} de ${k.sku_code} (lote ${k.lot_code}) en la línea ${po.po_line}. ${factura}: revisa su conciliación. Si el proveedor cobró de más, la devolución o la nota del proveedor está por decidir (D16). Motivo: ${reason}`.slice(0, 2000),
      entity: 'orden_compra', entityId: po.purchase_order_id, audience: 'finanzas.cxp'});
  }
  return {purchase_order_id: po.purchase_order_id, folio: po.folio, line: po.po_line, status, revision, received: o.received, pending: o.pending, invoice: po.invoice ?? null};
}

// Consumo a corregir (051) con lo capturado, lo ya corregido, lo neto, a dónde vuelve lo corregido y hasta cuánto se corrige.
async function consumo(c, config, consumptionId) {
  const k = (await c.query(`SELECT co.id,${folio('CON', 'co.number')} AS folio,co.movement_id,co.delivery_movement_id,co.order_id,co.work_id,co.sku_id,co.lot_id,
      co.warehouse_id,co.unit,co.captured_quantity::text AS captured,co.corrected_quantity::text AS corrected,co.quantity::text AS net,co.open_unit_id,
      co.captured_pieces::text AS pieces,co.work_revision::text AS work_revision,${isoText('co.created_at')} AS at,
      s.code AS sku_code,s.display_name AS sku_name,l.code AS lot_code,w.code AS warehouse_code,w.active AS warehouse_active,oa.folio AS order_folio,
      (oa.cancelled_at IS NOT NULL) AS order_cancelled,wk.position,wk.work_revision::text AS current_revision,(wk.retired_at IS NOT NULL) AS retired,
      pu.code AS unit_code,pu.status AS unit_status,ou.status AS open_unit_status,${folio('UA', 'ou.number')} AS open_unit_folio,
      (SELECT ${folio('DIF', 'd.number')} FROM inventory_difference_consumptions x JOIN inventory_demand_differences d ON (d.laboratory_id,d.id)=(x.laboratory_id,x.difference_id)
        WHERE x.laboratory_id=co.laboratory_id AND x.consumption_id=co.id AND d.status<>'no_confirmada' LIMIT 1) AS substitution,
      (SELECT coalesce(sum(n.quantity),0) FROM inventory_consumptions_net n WHERE n.laboratory_id=co.laboratory_id AND n.work_id=co.work_id AND n.sku_id=co.sku_id
        AND n.work_revision=co.work_revision)::numeric(14,4)::text AS line_net,
      (SELECT coalesce(sum(i.quantity),0) FROM inventory_consumption_inutilizations i WHERE i.laboratory_id=co.laboratory_id AND i.work_id=co.work_id
        AND i.sku_id=co.sku_id AND i.work_revision=co.work_revision)::numeric(14,4)::text AS inutilized,
      ml.estimated::text AS line_estimated,ml.consumed::text AS line_real,ml.pending::text AS line_pending,ml.excess::text AS line_excess,ml.open_unit AS line_open_unit
    FROM inventory_consumptions_net co JOIN skus s ON (s.laboratory_id,s.id)=(co.laboratory_id,co.sku_id)
    JOIN stock_lots l ON (l.laboratory_id,l.id)=(co.laboratory_id,co.lot_id) JOIN warehouses w ON (w.laboratory_id,w.id)=(co.laboratory_id,co.warehouse_id)
    JOIN works wk ON (wk.laboratory_id,wk.id)=(co.laboratory_id,co.work_id) LEFT JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(co.laboratory_id,co.order_id)
    LEFT JOIN production_units pu ON (pu.laboratory_id,pu.work_id)=(co.laboratory_id,co.work_id)
    LEFT JOIN inventory_open_units ou ON (ou.laboratory_id,ou.id)=(co.laboratory_id,co.open_unit_id)
    CROSS JOIN LATERAL inventory_material_line(co.laboratory_id,co.work_id,co.sku_id) ml
    WHERE co.laboratory_id=$1 AND co.id=$2`, [config.labId, consumptionId])).rows[0];
  if (!k) throw new ApiError(404, 'NO_ENCONTRADO');
  const directo = k.movement_id !== null;
  // El trabajo sigue en curso: ni retirado, ni con la orden cancelada, ni con su unidad entregada.
  const activo = !k.retired && !k.order_cancelled && k.unit_status !== 'entregada';
  // Lo corregido del directo vuelve a su almacén y lote. El de custodia vuelve a lo asignado si el trabajo lo seguirá usando
  // (en curso y en la misma versión); si no, queda por resolver para Almacén.
  const destination = directo ? 'almacen' : (activo && k.work_revision === k.current_revision ? 'asignado' : 'pendiente');
  const out = {consumption_id: k.id, folio: k.folio, source: directo ? 'almacen' : 'custodia', sku_id: k.sku_id, sku_code: k.sku_code, sku_name: k.sku_name,
    lot_id: k.lot_id, lot_code: k.lot_code, warehouse_code: k.warehouse_code, unit: k.unit, at: k.at, quantity: k.captured, corrected: k.corrected, net: k.net,
    order_folio: k.order_folio, work_position: k.position, unit_code: k.unit_code, unit_delivered: k.unit_status === 'entregada', destination,
    open_unit_folio: k.open_unit_id ? k.open_unit_folio : null, pieces: k.pieces, substitution: k.substitution, inutilized: k.inutilized,
    line: {estimated: k.line_estimated, real: k.line_real, pending: k.line_pending, excess: k.line_excess, open_unit: k.line_open_unit},
    correctable: false, reason: null, max: '0.0000', full_only: Boolean(k.open_unit_id), interno: {...k, activo}};
  const no = motivo => ({...out, reason: motivo});
  if (!(await compara(c, k.net, '>', '0'))) return no('Este consumo ya se corrigió por completo.');
  if (k.open_unit_id && k.open_unit_status !== 'abierta') {
    return no(`La unidad abierta ${k.open_unit_folio} ya se cerró y su remanente pasó a merma: esta atribución ya no se corrige.`);
  }
  if (directo && !k.warehouse_active) return no(`El almacén ${k.warehouse_code} está inactivo: actívelo para regresar ahí lo corregido.`);
  // Lo inutilizado por retrabajo en esa versión del trabajo sigue cubierto por consumo.
  const max = await calcula(c, 'least($1::numeric,greatest(0,$2::numeric-$3::numeric))::numeric(14,4)', [k.net, k.line_net, k.inutilized]);
  if (!(await compara(c, max, '>', '0'))) {
    return no(`Lo consumido de ${k.sku_code} en esa versión del trabajo está inutilizado por un retrabajo (${k.inutilized} ${k.unit}): no se corrige.`);
  }
  if (k.open_unit_id && !(await compara(c, max, '=', k.net))) {
    return no(`Una atribución de unidad abierta se corrige completa, y parte de ${k.folio} está inutilizada por un retrabajo.`);
  }
  return {...out, correctable: true, max};
}
const publico = ({interno, ...k}) => k;

export function registrarCorrecciones({config, read, command}) {
  read('/api/v1/inventario/movimientos/:id/correccion', AJUSTAR, async (c, req) => {
    const {id} = parse(idParam, req.params);
    const k = await captura(c, config, id);
    const corrections = (await c.query(`SELECT cc.id,${folio('COR', 'cc.number')} AS folio,cc.quantity::text AS quantity,cc.reason,u.display_name AS created_by,
        ${isoText('cc.created_at')} AS created_at FROM inventory_capture_corrections cc JOIN users u ON (u.laboratory_id,u.id)=(cc.laboratory_id,cc.created_by)
      WHERE cc.laboratory_id=$1 AND cc.original_movement_id=$2 ORDER BY cc.number`, [config.labId, k.original_movement_id ?? id])).rows;
    return {...k, ...(k.correctable ? await maximo(c, config, k) : {}), corrections};
  });

  command('/api/v1/inventario/movimientos/:id/correccion', {
    name: 'corregirCaptura', permissions: AJUSTAR, params: idParam,
    schema: z.strictObject({quantity: positiveQuantity, reason: shortText(500)}),
    receipt: receiptFrom({operation_id: z.string(), correction_id: z.string(), folio: z.string(), kind: z.string(), quantity: z.string(), unit: z.string(),
      purchase_order: z.object({purchase_order_id: z.string(), folio: z.string(), line: z.number(), status: z.string(), revision: z.string(), received: z.string(),
        pending: z.string(), invoice: z.string().nullable()}).nullable().optional()}),
    execute: async ({client: c, auth, key, params, body}) => {
      let k = await captura(c, config, params.id);
      if (!k.correctable) fail(409, 'CAPTURA_NO_CORREGIBLE', k.reason);
      // Recepción contra OC: la orden y sus líneas se bloquean antes que las claves de inventario, en el orden de la recepción.
      if (k.kind === 'recepcion_oc') {
        await c.query('SELECT 1 FROM inventory_purchase_orders WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [config.labId, k.purchase_order.purchase_order_id]);
        await c.query('SELECT 1 FROM inventory_purchase_order_lines WHERE laboratory_id=$1 AND purchase_order_id=$2 ORDER BY line FOR UPDATE',
          [config.labId, k.purchase_order.purchase_order_id]);
      }
      await bloquearClaves(c, config, [k.entry_warehouse_id, k.exit_warehouse_id].filter(Boolean).map(w => ({sku_id: k.sku_id, warehouse_id: w})));
      k = await captura(c, config, params.id);
      if (!k.correctable) fail(409, 'CAPTURA_NO_CORREGIBLE', k.reason);
      const lim = await maximo(c, config, k);
      if (!(await compara(c, body.quantity, '<=', lim.max))) {
        fail(409, 'CORRECCION_EXCEDE', `se pueden corregir ${lim.max} ${k.unit}: ya se corrigieron ${lim.corrected}${lim.on_hand !== null ? ` y en la posición quedan ${lim.on_hand}` : ''}`);
      }
      // D5: ninguna corrección de captura (recepción, carga inicial, traspaso o merma) puede dejar una fracción de pieza en un almacén.
      await exigirPiezaEntera(c, config, {skuId: k.sku_id, quantity: body.quantity});
      const motivo = `Corrección de captura: ${body.reason.slice(0, 300)}`;
      const salida = k.entry_movement_id ? await insertarMovimiento(c, config, {type: 'ajuste', sku_id: k.sku_id, lot_id: k.lot_id, warehouse_id: k.entry_warehouse_id,
        quantity: `-${body.quantity}`, unit: k.unit, actor: auth.user_id, operation: key, reason: motivo}) : null;
      const entrada = k.exit_movement_id ? await insertarMovimiento(c, config, {type: 'ajuste', sku_id: k.sku_id, lot_id: k.lot_id, warehouse_id: k.exit_warehouse_id,
        quantity: body.quantity, unit: k.unit, actor: auth.user_id, operation: key, reason: motivo}) : null;
      const id = randomUUID();
      const f = (await c.query(`INSERT INTO inventory_capture_corrections(laboratory_id,id,kind,original_movement_id,sku_id,lot_id,quantity,reason,
          reversed_entry_movement_id,out_movement_id,reversed_exit_movement_id,in_movement_id,created_by,operation_id)
        VALUES($1,$2,$3,$4,$5,$6,$7::numeric,$8,$9,$10,$11,$12,$13,$14) RETURNING ${folio('COR', 'number')} AS folio`,
      [config.labId, id, k.kind, k.original_movement_id, k.sku_id, k.lot_id, body.quantity, body.reason, k.entry_movement_id ?? null, salida?.id ?? null,
        k.exit_movement_id ?? null, entrada?.id ?? null, auth.user_id, key])).rows[0].folio;
      const oc = k.kind === 'recepcion_oc' ? await corregirOrdenCompra(c, config, {k, quantity: body.quantity, folio: f, reason: body.reason, actor: auth.user_id, operation: key}) : null;
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'correccion', entityId: id, action: 'captura_corregida',
        data: {folio: f, kind: k.kind, original_movement_id: k.original_movement_id, quantity: body.quantity, reason: body.reason,
          ...(oc ? {purchase_order: oc.folio, line: String(oc.line), status: oc.status, invoice: oc.invoice} : {})}});
      if (k.entry_warehouse_id) {
        // D3: revertir una entrada reduce la existencia utilizable; las reservas que pierdan cobertura pasan a faltante.
        await degradarReservas(c, config, {claves: [{sku_id: k.sku_id, warehouse_id: k.entry_warehouse_id}], motivo: `corrección ${f}`, actor: auth.user_id, operation: key});
        const claves = [{sku_id: k.sku_id, warehouse_id: k.entry_warehouse_id}], fecha = await fechaLaboratorio(c, config);
        await avisarReorden(c, config, claves, fecha);
        await avisarMaterialPorFaltar(c, config, claves, fecha);
      }
      return {status: 201, result: {operation_id: key, correction_id: id, folio: f, kind: k.kind, quantity: await calcula(c, '$1::numeric(14,4)', [body.quantity]), unit: k.unit,
        purchase_order: oc}};
    },
  });

  // ── Consumos (051) ───────────────────────────────────────────────────────────────────────────────────────────────
  read('/api/v1/inventario/consumos/:id/correccion', AJUSTAR, async (c, req) => {
    const {id} = parse(idParam, req.params);
    const k = await consumo(c, config, id);
    const corrections = (await c.query(`SELECT cc.id,${folio('COR', 'cc.number')} AS folio,cc.quantity::text AS quantity,cc.reason,u.display_name AS created_by,
        ${isoText('cc.created_at')} AS created_at,e.target FROM inventory_capture_corrections cc JOIN users u ON (u.laboratory_id,u.id)=(cc.laboratory_id,cc.created_by)
        LEFT JOIN inventory_custody_entries e ON (e.laboratory_id,e.id)=(cc.laboratory_id,cc.custody_entry_id)
      WHERE cc.laboratory_id=$1 AND cc.consumption_id=$2 ORDER BY cc.number`, [config.labId, id])).rows;
    return {...publico(k), corrections};
  });

  command('/api/v1/inventario/consumos/:id/correccion', {
    name: 'corregirConsumo', permissions: AJUSTAR, params: idParam,
    schema: z.strictObject({quantity: positiveQuantity, reason: shortText(500)}),
    receipt: receiptFrom({operation_id: z.string(), correction_id: z.string(), folio: z.string(), consumption_folio: z.string(), quantity: z.string(), unit: z.string(),
      destination: z.string(), line: z.object({estimated: z.string(), real: z.string(), pending: z.string(), excess: z.string()}),
      additional_reservation: z.object({sku_code: z.string(), quantity: z.string(), additional: z.string()}).nullable()}),
    execute: async ({client: c, auth, key, params, body}) => {
      let k = await consumo(c, config, params.id);
      if (!k.correctable) fail(409, 'CAPTURA_NO_CORREGIBLE', k.reason);
      // Orden común de bloqueo: unidad abierta → trabajo → custodias → claves de inventario. Después se vuelve a leer todo.
      const b = k.interno;
      if (b.open_unit_id) await c.query('SELECT 1 FROM inventory_open_units WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [config.labId, b.open_unit_id]);
      await c.query('SELECT 1 FROM works WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [config.labId, b.work_id]);
      if (b.delivery_movement_id) {
        await c.query('SELECT 1 FROM inventory_delivery_custody WHERE laboratory_id=$1 AND delivery_movement_id=$2 FOR UPDATE', [config.labId, b.delivery_movement_id]);
      } else {
        await bloquearClaves(c, config, [{sku_id: b.sku_id, warehouse_id: b.warehouse_id}]);
      }
      k = await consumo(c, config, params.id);
      if (!k.correctable) fail(409, 'CAPTURA_NO_CORREGIBLE', k.reason);
      const x = k.interno;
      if (!(await compara(c, body.quantity, '<=', k.max))) {
        fail(409, 'CORRECCION_EXCEDE', `de ${k.folio} se pueden corregir ${k.max} ${k.unit}: ya se corrigieron ${k.corrected}${await compara(c, k.max, '<', k.net) ? ` y ${k.inutilized} están inutilizados por retrabajo` : ''}`);
      }
      if (k.full_only && !(await compara(c, body.quantity, '=', k.net))) {
        fail(422, 'CORRECCION_TOTAL_REQUERIDA', `la atribución ${k.folio} de la unidad abierta ${k.open_unit_folio} se corrige completa (${k.net} ${k.unit}); después atribuya lo correcto`);
      }
      if (k.substitution && await compara(c, body.quantity, '=', k.net)) {
        fail(409, 'CONSUMO_JUSTIFICA_SUSTITUCION', `${k.folio} es el consumo real de la sustitución ${k.substitution}: se puede corregir en parte, no completo`);
      }
      // D5: devolver material al almacén no puede dejar media pieza; la atribución de una unidad abierta (open_unit_id) sí es fracción.
      if (k.source === 'almacen' && !x.open_unit_id) await exigirPiezaEntera(c, config, {skuId: k.sku_id, quantity: body.quantity});
      const motivo = `Corrección de consumo ${k.folio}: ${body.reason.slice(0, 300)}`;
      let entrada = null, mov = null;
      if (k.source === 'almacen') {
        mov = await insertarMovimiento(c, config, {type: 'ajuste', sku_id: k.sku_id, lot_id: k.lot_id, warehouse_id: x.warehouse_id, quantity: body.quantity, unit: k.unit,
          actor: auth.user_id, operation: key, reason: motivo});
      } else {
        entrada = randomUUID();
        await anotar(c, config, {id: entrada, delivery: x.delivery_movement_id, kind: 'consumo_corregido', quantity: body.quantity, consumptionId: k.consumption_id,
          target: k.destination, note: motivo.slice(0, 1000), auth, key});
        await moverCustodia(c, config, x.delivery_movement_id, {consumed: `-${body.quantity}`, [k.destination === 'asignado' ? 'assigned' : 'pending']: body.quantity});
      }
      const id = randomUUID();
      const f = (await c.query(`INSERT INTO inventory_capture_corrections(laboratory_id,id,kind,original_movement_id,sku_id,lot_id,quantity,reason,
          reversed_exit_movement_id,in_movement_id,consumption_id,custody_entry_id,created_by,operation_id)
        VALUES($1,$2,'consumo',$3,$4,$5,$6::numeric,$7,$3,$8,$9,$10,$11,$12) RETURNING ${folio('COR', 'number')} AS folio`,
      [config.labId, id, x.movement_id, k.sku_id, k.lot_id, body.quantity, body.reason, mov?.id ?? null, k.consumption_id, entrada, auth.user_id, key])).rows[0].folio;
      // El consumo directo devolvió el material al almacén: lo que falte a la demanda del trabajo en curso se reserva por la vía normal.
      const adicional = k.source === 'almacen' && x.activo
        ? await reponerNecesidad(c, config, {work: {id: x.work_id, order_id: x.order_id, position: x.position, retirado: x.retired}, skuId: k.sku_id,
          motivo: `Corrección del consumo ${k.folio} (${f})`.slice(0, 200), auth, key})
        : null;
      const linea = (await c.query(`SELECT estimated::text AS estimated,consumed::text AS real,pending::text AS pending,excess::text AS excess
        FROM inventory_material_line($1,$2,$3)`, [config.labId, x.work_id, k.sku_id])).rows[0];
      const donde = {almacen: `regresó a ${k.warehouse_code} (lote ${k.lot_code})`, asignado: 'volvió a la custodia del trabajo', pendiente: 'quedó por resolver para Almacén'}[k.destination];
      if (k.unit_delivered && await compara(c, linea.pending, '>', '0')) {
        await notify(c, config, {kind: 'inventario.consumo_corregido', severity: 'advertencia', module: MODULO,
          title: `Consumo corregido en ${k.order_folio ?? 'una orden'} · trabajo ${k.work_position}, ya entregado`.slice(0, 200),
          body: `${f}: ${body.quantity} ${k.unit} de ${k.sku_code} (${k.folio}) ${donde}. La línea queda con ${linea.pending} ${k.unit} por consumir en un trabajo entregado: acepta la diferencia (menor consumo) o registra el consumo correcto. Motivo: ${body.reason}`.slice(0, 2000),
          entity: 'trabajo', entityId: x.work_id, audience: 'produccion.aceptar_diferencias'});
      }
      if (k.destination === 'pendiente') {
        await notify(c, config, {kind: 'inventario.material_por_resolver', severity: 'advertencia', module: MODULO,
          title: `Material por resolver: corrección de ${k.folio}`.slice(0, 200),
          body: `${f}: ${body.quantity} ${k.unit} de ${k.sku_code} (lote ${k.lot_code}) de ${k.order_folio ?? 'la orden'} · trabajo ${k.work_position} ya no se consumieron y el trabajo no los usará: resuélvalos en «Material entregado». Motivo: ${body.reason}`.slice(0, 2000),
          entity: 'trabajo', entityId: x.work_id, audience: 'inventario.surtir'});
      }
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'consumo', entityId: k.consumption_id, action: 'consumo_corregido',
        data: {folio: f, consumption: k.folio, quantity: body.quantity, reason: body.reason, destination: k.destination, order: k.order_folio, work: String(k.work_position),
          movement_id: mov?.id ?? null, additional: adicional ? adicional.additional : null}});
      return {status: 201, result: {operation_id: key, correction_id: id, folio: f, consumption_folio: k.folio, quantity: await calcula(c, '$1::numeric(14,4)', [body.quantity]),
        unit: k.unit, destination: k.destination, line: linea,
        additional_reservation: adicional ? {sku_code: adicional.sku_code, quantity: adicional.quantity, additional: adicional.additional} : null}};
    },
  });
}
