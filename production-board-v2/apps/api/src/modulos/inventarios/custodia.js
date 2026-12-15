import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {uuid, parse} from '../../contracts.js';
import {receiptFrom, revision, shortText, optionalText, fail, audit, notify, isoText, positiveQuantity} from '../../comun.js';
import {MODULO, LEER, folio, metodoCosteo, verCostos, bloquearClaves, compara, calcula, insertarMovimiento, almacenActivo, codigoCatalogo, fechaLaboratorio, exigirPiezaEntera, moverEntreLotes, loteEnRevision}
  from '../../dominio/inventarios.js';
import {criterioAplicable, moverCustodia, anotar, reservarAdicional, reponerNecesidad, diferenciaPorExcedente, consumoDeCustodia, exigirSinRestricciones, restriccionesDeLotes, medir, responsable, METODOS_MEDICION, UNIDADES_SQL, COLUMNAS_CUSTODIA}
  from '../../dominio/custodia.js';
import {registrarPerdida} from './operaciones.js';

// Material entregado a producción (custodia, 040) y material en evaluación (041). Política aprobada por David el
// 2026-10-04 y su autorización de construcción (docs/ERP-PENDIENTES.md §9 y §10). Quién hace qué:
// - Resolver (inventario.surtir): consumido, perdido con motivo o devolución. Lo no resuelto sigue pendiente de evaluación
//   y no disponible para uso.
// - Evaluar (calidad.liberar_material): con resultado, justificación, medición (cantidad, unidad con conversión fija, método y
//   responsable) y el criterio del material o, si no hay, evaluación manual. Sobre lo entregado: apto = sigue asignado al
//   trabajo corregido (sin devolución ni salida ficticias); no apto = pendiente de baja. Sobre lo que está en cuarentena:
//   apto = se libera con un traspaso al almacén elegido; no apto = pendiente de baja. El software no decide la aptitud.
// - Recibir y cuantificar una devolución (inventario.recibir): Almacén confirma cantidad y recepción física con su medición.
//   Si el material requiere un método aún no soportado, queda «sin cuantificar»: identificado, sin existencia.
// - Dar de baja lo no apto (inventario.ajustar): una sola vez, con motivo y referencia a la evaluación. En cuarentena es una
//   salida; lo entregado ya salió con la entrega y solo se clasifica.
// Orden de bloqueo: trabajo → devoluciones → custodias → coberturas → claves de inventario → reservas; en cuarentena:
// registro en evaluación → claves de inventario.
const idParam = z.strictObject({id: uuid});
const motivoCodigo = z.string().regex(/^[a-z0-9][a-z0-9_.-]{0,39}$/);
const RESOLUCIONES = ['consumido', 'perdido', 'devolucion'];
const cero = q => /^0(\.0+)?$/.test(q);
const medicionSchema = z.strictObject({quantity: positiveQuantity, unit: z.string().trim().min(1).max(40), method: z.enum(METODOS_MEDICION)});
const evaluacionSchema = {result: z.enum(['apto', 'no_apto']), measurement: medicionSchema, measured_by: uuid.optional(), justification: shortText(2000)};
const custodiaRecibo = z.object({assigned: z.string(), pending: z.string(), in_return: z.string(), returned: z.string(), consumed: z.string(), lost: z.string(),
  rejected: z.string(), written_off: z.string()});
const bucketsDe = f => ({assigned: f.assigned, pending: f.pending, in_return: f.in_return, returned: f.returned, consumed: f.consumed, lost: f.lost,
  rejected: f.rejected, written_off: f.written_off});

export function registrarCustodia({read, command, config}) {
  // ── Consulta ─────────────────────────────────────────────────────────────────────────────────────────────────────
  read('/api/v1/inventario/material-entregado', LEER, async (c, req, auth) => {
    // abiertos: obligaciones (pendiente de evaluación, en devolución, no apto, o asignado a un trabajo ya entregado o retirado);
    // en_custodia: todo lo asignado en producción; todos: la historia completa.
    const q = parse(z.strictObject({estado: z.enum(['abiertos', 'en_custodia', 'todos']).optional().default('abiertos')}), req.query ?? {});
    const metodo = await metodoCosteo(c, config, auth);
    const conCostos = verCostos(auth);
    const costo = col => (metodo ? `LEFT JOIN inventory_movement_costs($1,$3::text) mc ON mc.movement_id=${col}` : '');
    const entregas = (await c.query(`SELECT ${COLUMNAS_CUSTODIA.split(',').map(x => `k.${x.trim()}`).join(',')},${isoText('m.created_at')} AS delivered_at,
        oa.folio AS order_folio,w.position,(w.retired_at IS NOT NULL) AS retired,w.work_revision::text AS work_revision,cv.display_name AS work_name,
        s.code AS sku_code,s.display_name AS sku_name,sp.category_code,l.code AS lot_code,l.expires_at::text AS expires_at,wh.code AS warehouse_code,
        cov.demand::text AS coverage_demand,cov.provisional::text AS coverage_provisional,
        (CASE WHEN w.retired_at IS NOT NULL OR cov.provisional IS NULL THEN 0 ELSE least(k.pending,cov.provisional) END)::numeric(14,4)::text AS max_conservable,
        coalesce((SELECT bool_and(pu.status='entregada') FROM production_units pu WHERE pu.laboratory_id=k.laboratory_id AND pu.work_id=k.work_id),false) AS work_delivered,
        ${metodo ? 'mc.unit_cost::numeric(14,4)::text' : 'NULL::text'} AS unit_cost
      FROM inventory_delivery_custody k JOIN stock_movements m ON (m.laboratory_id,m.id)=(k.laboratory_id,k.delivery_movement_id)
      JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(k.laboratory_id,k.order_id) JOIN works w ON (w.laboratory_id,w.id)=(k.laboratory_id,k.work_id)
      JOIN work_versions wv ON (wv.laboratory_id,wv.work_id,wv.work_revision)=(w.laboratory_id,w.id,w.work_revision)
      JOIN catalog_item_versions cv ON (cv.laboratory_id,cv.item_id,cv.version)=(wv.laboratory_id,wv.catalog_item_id,wv.catalog_item_version)
      JOIN skus s ON (s.laboratory_id,s.id)=(k.laboratory_id,k.sku_id) LEFT JOIN inventory_sku_profiles sp ON (sp.laboratory_id,sp.sku_id)=(k.laboratory_id,k.sku_id)
      JOIN stock_lots l ON (l.laboratory_id,l.id)=(k.laboratory_id,k.lot_id) JOIN warehouses wh ON (wh.laboratory_id,wh.id)=(k.laboratory_id,k.warehouse_id)
      LEFT JOIN inventory_work_material_coverage cov ON (cov.laboratory_id,cov.work_id,cov.sku_id)=(k.laboratory_id,k.work_id,k.sku_id) ${costo('k.delivery_movement_id')}
      WHERE k.laboratory_id=$1 AND ($2='todos' OR ($2='en_custodia' AND k.assigned>0) OR ($2='abiertos' AND (k.pending>0 OR k.in_return>0 OR k.rejected>0
          OR (k.assigned>0 AND (w.retired_at IS NOT NULL OR coalesce((SELECT bool_and(pu.status='entregada') FROM production_units pu
            WHERE pu.laboratory_id=k.laboratory_id AND pu.work_id=k.work_id),false))))))
        ${metodo ? '' : 'AND $3::text IS NULL'}
      ORDER BY (k.pending>0 OR k.in_return>0 OR k.rejected>0) DESC,m.created_at DESC,k.delivery_movement_id LIMIT 300`, [config.labId, q.estado, metodo])).rows;
    const bitacora = (await c.query(`SELECT e.delivery_movement_id,${folio('MC', 'e.number')} AS folio,e.kind,e.target,e.quantity::text AS quantity,e.cause,e.work_revision::text AS work_revision,
        ${folio('DEV', 'r.number')} AS return_folio,${folio('EV', 'ev.number')} AS evaluation_folio,${folio('BJ', 'dp.number')} AS disposal_folio,
        ${folio('CON', 'co.number')} AS consumption_folio,
        e.reason_code,t.label AS reason_label,e.note,u.display_name AS by,${isoText('e.created_at')} AS at
      FROM inventory_custody_entries e JOIN users u ON (u.laboratory_id,u.id)=(e.laboratory_id,e.created_by)
      LEFT JOIN inventory_delivery_returns r ON (r.laboratory_id,r.id)=(e.laboratory_id,e.return_id)
      LEFT JOIN inventory_material_evaluations ev ON (ev.laboratory_id,ev.id)=(e.laboratory_id,e.evaluation_id)
      LEFT JOIN inventory_material_disposals dp ON (dp.laboratory_id,dp.id)=(e.laboratory_id,e.disposal_id)
      LEFT JOIN inventory_consumptions co ON (co.laboratory_id,co.id)=(e.laboratory_id,e.consumption_id)
      LEFT JOIN tech_catalog_items t ON (t.laboratory_id,t.catalog_key,t.code)=(e.laboratory_id,e.reason_catalog,e.reason_code)
      WHERE e.laboratory_id=$1 AND e.delivery_movement_id=ANY($2::uuid[]) ORDER BY e.created_at,e.number`, [config.labId, entregas.map(e => e.delivery_movement_id)])).rows;
    const devoluciones = (await c.query(`SELECT r.id,${folio('DEV', 'r.number')} AS folio,r.revision::text AS revision,r.delivery_movement_id,oa.folio AS order_folio,w.position,
        (w.retired_at IS NOT NULL) AS retired,r.sku_id,s.code AS sku_code,s.display_name AS sku_name,l.code AS lot_code,r.unit,r.quantity::text AS quantity,r.status,r.note,
        ${isoText('r.registered_at')} AS registered_at,ru.display_name AS registered_by,r.received_quantity::text AS received_quantity,wh.code AS warehouse_code,
        wp.kind AS warehouse_kind,${isoText('r.received_at')} AS received_at,au.display_name AS received_by,r.reception_note,r.criterion,
        r.measured_quantity::text AS measured_quantity,r.measured_unit,r.measure_method,mu.display_name AS measured_by,${isoText('r.quantified_at')} AS quantified_at,
        k.warehouse_id AS origin_warehouse_id,${folio('CU', 'qi.number')} AS quarantine_folio,qi.id AS quarantine_item_id,
        r.measure_factor::text AS measure_factor,${folio('DEV', 'pr.number')} AS parent_folio,
        (SELECT string_agg(${folio('DEV', 'h.number')},', ' ORDER BY h.number) FROM inventory_delivery_returns h
          WHERE h.laboratory_id=r.laboratory_id AND h.parent_return_id=r.id) AS remainder_folios
      FROM inventory_delivery_returns r JOIN inventory_delivery_custody k ON (k.laboratory_id,k.delivery_movement_id)=(r.laboratory_id,r.delivery_movement_id)
      LEFT JOIN inventory_delivery_returns pr ON (pr.laboratory_id,pr.id)=(r.laboratory_id,r.parent_return_id)
      JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(r.laboratory_id,r.order_id) JOIN works w ON (w.laboratory_id,w.id)=(r.laboratory_id,r.work_id)
      JOIN skus s ON (s.laboratory_id,s.id)=(r.laboratory_id,r.sku_id) JOIN stock_lots l ON (l.laboratory_id,l.id)=(r.laboratory_id,r.lot_id)
      JOIN users ru ON (ru.laboratory_id,ru.id)=(r.laboratory_id,r.registered_by) LEFT JOIN users au ON (au.laboratory_id,au.id)=(r.laboratory_id,r.received_by)
      LEFT JOIN users mu ON (mu.laboratory_id,mu.id)=(r.laboratory_id,r.measured_by)
      LEFT JOIN warehouses wh ON (wh.laboratory_id,wh.id)=(r.laboratory_id,r.warehouse_id)
      LEFT JOIN inventory_warehouse_profiles wp ON (wp.laboratory_id,wp.warehouse_id)=(r.laboratory_id,r.warehouse_id)
      LEFT JOIN inventory_quarantine_items qi ON (qi.laboratory_id,qi.movement_id)=(r.laboratory_id,r.movement_id)
      WHERE r.laboratory_id=$1 AND ($2<>'abiertos' OR r.status IN ('registrada','sin_cuantificar'))
      ORDER BY (r.status<>'recibida') DESC,r.registered_at DESC LIMIT 300`, [config.labId, q.estado])).rows;
    // Cuarentena: lo que entró a un lote «en revisión» (bodega única, 270) o, antes, a un almacén de tipo cuarentena, con su origen.
    const cuarentena = (await c.query(`SELECT qi.id,${folio('CU', 'qi.number')} AS folio,qi.revision::text AS revision,qi.origin,qi.sku_id,s.code AS sku_code,s.display_name AS sku_name,
        qi.lot_id,l.code AS lot_code,(l.review_of_lot_id IS NOT NULL) AS en_revision,l.review_of_lot_id,l.expires_at::text AS expires_at,qi.unit,qi.warehouse_id,wh.code AS warehouse_code,qi.quantity::text AS quantity,
        qi.pending::text AS pending,qi.released::text AS released,qi.rejected::text AS rejected,qi.written_off::text AS written_off,qi.returned::text AS returned,${isoText('qi.created_at')} AS entered_at,
        m.reason AS movement_reason,mu.display_name AS entered_by,${folio('TR', 't.number')} AS transfer_folio,t.from_warehouse_id,fw.code AS from_warehouse_code,
        coalesce(${folio('DEV', 'dr.number')},${folio('MC', 'ce.number')}) AS return_folio,dk.warehouse_id AS return_origin_warehouse_id,oa.folio AS order_folio,
        dw.position AS work_position,${metodo ? 'mc.unit_cost::numeric(14,4)::text' : 'NULL::text'} AS unit_cost
      FROM inventory_quarantine_items qi JOIN skus s ON (s.laboratory_id,s.id)=(qi.laboratory_id,qi.sku_id) JOIN stock_lots l ON (l.laboratory_id,l.id)=(qi.laboratory_id,qi.lot_id)
      JOIN warehouses wh ON (wh.laboratory_id,wh.id)=(qi.laboratory_id,qi.warehouse_id) JOIN stock_movements m ON (m.laboratory_id,m.id)=(qi.laboratory_id,qi.movement_id)
      JOIN users mu ON (mu.laboratory_id,mu.id)=(m.laboratory_id,m.actor_id)
      LEFT JOIN inventory_transfers t ON (t.laboratory_id,t.in_movement_id)=(qi.laboratory_id,qi.movement_id)
      LEFT JOIN warehouses fw ON (fw.laboratory_id,fw.id)=(t.laboratory_id,t.from_warehouse_id)
      LEFT JOIN inventory_delivery_returns dr ON (dr.laboratory_id,dr.movement_id)=(qi.laboratory_id,qi.movement_id)
      LEFT JOIN inventory_custody_entries ce ON (ce.laboratory_id,ce.movement_id)=(qi.laboratory_id,qi.movement_id)
      LEFT JOIN inventory_delivery_custody dk ON (dk.laboratory_id,dk.delivery_movement_id)=(qi.laboratory_id,coalesce(dr.delivery_movement_id,ce.delivery_movement_id))
      LEFT JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(dk.laboratory_id,dk.order_id) LEFT JOIN works dw ON (dw.laboratory_id,dw.id)=(dk.laboratory_id,dk.work_id)
      ${costo('qi.movement_id')}
      WHERE qi.laboratory_id=$1 AND ($2<>'abiertos' OR qi.pending>0 OR qi.rejected>0) ${metodo ? '' : 'AND $3::text IS NULL'}
      ORDER BY (qi.pending>0 OR qi.rejected>0) DESC,qi.created_at DESC LIMIT 300`, [config.labId, q.estado, metodo])).rows;
    const evaluaciones = (await c.query(`SELECT ev.id,${folio('EV', 'ev.number')} AS folio,ev.subject,ev.delivery_movement_id,ev.item_id,ev.result,ev.quantity::text AS quantity,
        ev.unit,ev.measured_quantity::text AS measured_quantity,ev.measured_unit,ev.measure_factor::text AS measure_factor,ev.measure_method,mu.display_name AS measured_by,
        ev.criterion,ev.justification,ev.work_revision::text AS work_revision,dw.code AS destination_code,${folio('TR', 't.number')} AS transfer_folio,
        eu.display_name AS evaluated_by,${isoText('ev.evaluated_at')} AS evaluated_at,
        (ev.quantity-coalesce((SELECT sum(d.quantity) FROM inventory_material_disposals d WHERE d.laboratory_id=ev.laboratory_id AND d.evaluation_id=ev.id),0))::numeric(14,4)::text
          AS pending_disposal
      FROM inventory_material_evaluations ev JOIN users mu ON (mu.laboratory_id,mu.id)=(ev.laboratory_id,ev.measured_by)
      JOIN users eu ON (eu.laboratory_id,eu.id)=(ev.laboratory_id,ev.evaluated_by)
      LEFT JOIN warehouses dw ON (dw.laboratory_id,dw.id)=(ev.laboratory_id,ev.destination_warehouse_id) LEFT JOIN inventory_transfers t ON (t.laboratory_id,t.id)=(ev.laboratory_id,ev.transfer_id)
      WHERE ev.laboratory_id=$1 AND (ev.delivery_movement_id=ANY($2::uuid[]) OR ev.item_id=ANY($3::uuid[])) ORDER BY ev.evaluated_at,ev.number`,
    [config.labId, entregas.map(e => e.delivery_movement_id), cuarentena.map(x => x.id)])).rows;
    const bajas = (await c.query(`SELECT d.evaluation_id,${folio('BJ', 'd.number')} AS folio,d.quantity::text AS quantity,d.reason_code,t.label AS reason_label,d.note,
        ${folio('MER', 'lo.number')} AS loss_folio,u.display_name AS executed_by,${isoText('d.executed_at')} AS executed_at
      FROM inventory_material_disposals d JOIN users u ON (u.laboratory_id,u.id)=(d.laboratory_id,d.executed_by)
      JOIN tech_catalog_items t ON (t.laboratory_id,t.catalog_key,t.code)=(d.laboratory_id,d.reason_catalog,d.reason_code)
      LEFT JOIN inventory_losses lo ON (lo.laboratory_id,lo.id)=(d.laboratory_id,d.loss_id)
      WHERE d.laboratory_id=$1 AND d.evaluation_id=ANY($2::uuid[]) ORDER BY d.executed_at`, [config.labId, evaluaciones.map(e => e.id)])).rows;
    const skus = [...new Set([...entregas.map(e => e.sku_id), ...devoluciones.map(d => d.sku_id), ...cuarentena.map(x => x.sku_id)])];
    const criterios = new Map();
    for (const sku of skus) criterios.set(sku, await criterioAplicable(c, config, sku));
    const unidades = new Map((await c.query(UNIDADES_SQL, [config.labId, skus])).rows.map(u => [u.sku_id, u]));
    const conEval = ev => ({...ev, disposals: bajas.filter(b => b.evaluation_id === ev.id)});
    // Restricciones vigentes del lote (informativas: los comandos las vuelven a exigir bajo bloqueo).
    // Un lote en revisión lleva su retención propia hasta el dictamen: lo que decide si puede ser apto es su lote original (como al evaluar).
    const loteJuzgado = x => x.review_of_lot_id ?? x.lot_id;
    const restricciones = await restriccionesDeLotes(c, config, [...new Set([...entregas.map(e => e.lot_id), ...cuarentena.map(loteJuzgado)])],
      await fechaLaboratorio(c, config));
    return {
      costs: {visible: conCostos, method: metodo, pending: conCostos && !metodo},
      deliveries: entregas.map(e => ({...e, unit_cost: conCostos ? e.unit_cost : null, criterion: criterios.get(e.sku_id), units: unidades.get(e.sku_id),
        restrictions: restricciones(e.lot_id),
        entries: bitacora.filter(b => b.delivery_movement_id === e.delivery_movement_id),
        evaluations: evaluaciones.filter(ev => ev.delivery_movement_id === e.delivery_movement_id).map(conEval)})),
      returns: devoluciones.map(d => ({...d, criterion_now: criterios.get(d.sku_id), units: unidades.get(d.sku_id)})),
      quarantine: cuarentena.map(x => ({...x, unit_cost: conCostos ? x.unit_cost : null, criterion: criterios.get(x.sku_id), units: unidades.get(x.sku_id),
        restrictions: restricciones(loteJuzgado(x), [x.warehouse_id]),
        evaluations: evaluaciones.filter(ev => ev.item_id === x.id).map(conEval)})),
      warehouses: (await c.query(`SELECT w.id,w.code,w.display_name AS name,w.active,wp.kind FROM warehouses w
        LEFT JOIN inventory_warehouse_profiles wp ON (wp.laboratory_id,wp.warehouse_id)=(w.laboratory_id,w.id) WHERE w.laboratory_id=$1 AND w.active ORDER BY w.code`,
      [config.labId])).rows,
      reasons: (await c.query(`SELECT code,label FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='motivos_merma' AND active ORDER BY ordinal,code`,
        [config.labId])).rows,
      excess_reasons: (await c.query(`SELECT code,label FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='motivos_consumo_adicional' AND active
        ORDER BY ordinal,code`, [config.labId])).rows,
      people: (await c.query('SELECT id,display_name FROM users WHERE laboratory_id=$1 AND active ORDER BY display_name', [config.labId])).rows,
    };
  });

  // Coberturas: lo que no se conserva y la demanda corregida necesitaba se reserva de nuevo (vía normal); conservar la confirma.
  async function ajustarCobertura(c, {w, skuId, filas, cov, conservado, noConservado, auth, key, motivo}) {
    const totalPendiente = await calcula(c, 'coalesce((SELECT sum(v::numeric) FROM unnest($1::text[]) v),0)::numeric(14,4)', [filas.map(f => f.pending)]);
    const adicional = (await c.query('SELECT greatest(0,$2::numeric-($1::numeric-$3::numeric))::numeric(14,4)::text AS a',
      [totalPendiente, noConservado, cov?.provisional ?? '0'])).rows[0].a;
    if (cov && (!cero(conservado) || !cero(adicional))) {
      await c.query(`UPDATE inventory_work_material_coverage SET provisional=provisional-$4::numeric-$5::numeric,revision=revision+1,updated_at=clock_timestamp()
        WHERE laboratory_id=$1 AND work_id=$2 AND sku_id=$3`, [config.labId, w.id, skuId, conservado, adicional]);
    }
    if (cero(adicional) || w.retirado) return null;
    return reservarAdicional(c, config, {orderId: w.order_id, workId: w.id, position: w.position, skuId, quantity: adicional, motivo, auth, key});
  }
  // Trabajo → custodias del mismo trabajo y artículo (en orden) → cobertura.
  async function bloquearEntrega(c, deliveryId) {
    const ref = (await c.query('SELECT work_id,sku_id FROM inventory_delivery_custody WHERE laboratory_id=$1 AND delivery_movement_id=$2', [config.labId, deliveryId])).rows[0];
    if (!ref) fail(404, 'NO_ENCONTRADO');
    const w = (await c.query(`SELECT id,order_id,position,(retired_at IS NOT NULL) AS retirado,work_revision::text AS work_revision FROM works
      WHERE laboratory_id=$1 AND id=$2 FOR UPDATE`, [config.labId, ref.work_id])).rows[0];
    const filas = (await c.query(`SELECT ${COLUMNAS_CUSTODIA} FROM inventory_delivery_custody WHERE laboratory_id=$1 AND work_id=$2 AND sku_id=$3
      ORDER BY delivery_movement_id FOR UPDATE`, [config.labId, ref.work_id, ref.sku_id])).rows;
    const cov = (await c.query(`SELECT provisional::text AS provisional,demand::text AS demand FROM inventory_work_material_coverage WHERE laboratory_id=$1 AND work_id=$2
      AND sku_id=$3 FOR UPDATE`, [config.labId, ref.work_id, ref.sku_id])).rows[0];
    return {ref, w, filas, k: filas.find(f => f.delivery_movement_id === deliveryId), cov};
  }

  // ── Resolver lo entregado (Almacén / Producción) ──────────────────────────────────────────────────────────────────
  // Origen «pendiente» (tras una corrección o un retiro) o «asignado» (en producción). Desde lo asignado: consumido (declaración
  // sin UP, p. ej. de un trabajo ya entregado), perdido con motivo o devolución con motivo (excedente o sustitución). Si el
  // trabajo mantiene su necesidad (pérdida o sustitución), lo que falta se reserva por la vía normal.
  const linea = z.strictObject({kind: z.enum(RESOLUCIONES), quantity: positiveQuantity, reason_code: motivoCodigo.optional(), note: optionalText(1000)})
    .refine(l => (l.kind === 'perdido') === (l.reason_code !== undefined), 'perdido exige un motivo del catálogo (y solo perdido lo lleva)');
  command('/api/v1/inventario/material-entregado/:id/resolucion', {
    name: 'resolverMaterialEntregado', params: idParam, permissions: ['inventario.surtir'],
    schema: z.strictObject({expected_revision: revision, lines: z.array(linea).min(1).max(3), note: optionalText(1000),
      origen: z.enum(['pendiente', 'asignado']).optional().default('pendiente'), motivo: z.enum(['excedente', 'sustitucion']).optional(),
      excess_reason_code: motivoCodigo.nullable().optional().default(null)})
      .refine(b => new Set(b.lines.map(l => l.kind)).size === b.lines.length, 'cada forma de resolver va una sola vez')
      .refine(b => b.origen === 'asignado' || b.motivo === undefined, 'el motivo de la devolución aplica a lo asignado')
      .refine(b => b.origen === 'pendiente' || !b.lines.some(l => l.kind === 'devolucion') || b.motivo !== undefined,
        'la devolución de lo asignado exige motivo: excedente o sustitución'),
    receipt: receiptFrom({operation_id: z.string(), delivery_movement_id: z.string(), revision: z.string(), custody: custodiaRecibo, entries: z.array(z.string()),
      returns: z.array(z.object({return_id: z.string(), folio: z.string(), quantity: z.string()})),
      additional_reservation: z.object({sku_code: z.string(), quantity: z.string(), additional: z.string()}).nullable(),
      difference: z.object({difference_id: z.string(), folio: z.string(), quantity: z.string(), status: z.enum(['aceptada', 'en_revision'])}).nullable()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const {ref, w, filas, k, cov} = await bloquearEntrega(c, params.id);
      if (k.revision !== body.expected_revision) fail(409, 'REVISION_CAMBIO', `la entrega cambió (revisión vigente ${k.revision})`);
      const asignado = body.origen === 'asignado';
      const disponible = asignado ? k.assigned : k.pending;
      const q = Object.fromEntries(RESOLUCIONES.map(x => [x, body.lines.find(l => l.kind === x)?.quantity ?? '0']));
      const total = await calcula(c, '($1::numeric+$2::numeric+$3::numeric)::numeric(14,4)', RESOLUCIONES.map(x => q[x]));
      if (!(await compara(c, total, '<=', disponible))) {
        fail(409, asignado ? 'CANTIDAD_EXCEDE_ASIGNADO' : 'CANTIDAD_EXCEDE_PENDIENTE', `${asignado ? 'asignado al trabajo' : 'por resolver'} ${disponible} ${k.unit}; se pidieron ${total}`);
      }
      const perdido = body.lines.find(l => l.kind === 'perdido');
      if (perdido) await codigoCatalogo(c, config, 'motivos_merma', perdido.reason_code, 'motivo');
      const nota = n => n ?? body.note ?? null;
      const folios = [], devoluciones = [];
      const source = asignado ? 'asignado' : 'pendiente';
      let consumoFila = null;
      for (const kind of ['consumido', 'perdido']) {
        if (cero(q[kind])) continue;
        const l = body.lines.find(x => x.kind === kind);
        if (kind === 'consumido' && asignado) {
          // Lo asignado que se consumió es consumo de la versión vigente del trabajo: se registra como consumo desde lo
          // entregado (igual que en Producción), para que satisfaga su demanda y conste en sus reportes. Lo pendiente que una
          // corrección resuelve como consumido es de la versión anterior: conserva su costo sin cubrir la demanda vigente.
          await exigirSinRestricciones(c, config, {lotId: k.lot_id, accion: 'no se registra su consumo; Calidad lo evalúa (no apto) o se resuelve como pérdida o devolución'});
          const up = (await c.query('SELECT id,code FROM production_units WHERE laboratory_id=$1 AND work_id=$2', [config.labId, k.work_id])).rows[0] ?? null;
          const r = await consumoDeCustodia(c, config, {k, quantity: q.consumido, up, extra: {note: nota(l.note), excess_reason_code: body.excess_reason_code},
            nota: `consumo registrado al resolver lo asignado${up ? ` de ${up.code}` : ''}${nota(l.note) ? ` · ${nota(l.note)}` : ''}`, auth, key});
          folios.push(r.entrada);
          consumoFila = r.fila;
          continue;
        }
        folios.push(await anotar(c, config, {delivery: k.delivery_movement_id, kind, quantity: q[kind], workRevision: w.work_revision, reasonCode: l.reason_code ?? null,
          note: nota(l.note), source, auth, key}));
      }
      if (!cero(q.devolucion)) {
        await exigirPiezaEntera(c, config, {skuId: k.sku_id, quantity: q.devolucion}); // D5
        const l = body.lines.find(x => x.kind === 'devolucion');
        const id = randomUUID();
        const motivoNota = body.motivo ? `Motivo: ${body.motivo === 'sustitucion' ? 'sustitución' : 'excedente'}${nota(l.note) ? ` · ${nota(l.note)}` : ''}` : nota(l.note);
        const dev = (await c.query(`INSERT INTO inventory_delivery_returns(laboratory_id,id,delivery_movement_id,order_id,work_id,sku_id,lot_id,unit,quantity,note,registered_by,operation_id)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::numeric,$10,$11,$12) RETURNING ${folio('DEV', 'number')} AS folio,quantity::text AS quantity`,
        [config.labId, id, k.delivery_movement_id, k.order_id, k.work_id, k.sku_id, k.lot_id, k.unit, q.devolucion, motivoNota?.slice(0, 1000) ?? null, auth.user_id, key])).rows[0];
        const entrada = randomUUID();
        folios.push(await anotar(c, config, {delivery: k.delivery_movement_id, kind: 'devolucion_registrada', quantity: q.devolucion, workRevision: w.work_revision,
          returnId: id, note: motivoNota?.slice(0, 1000) ?? null, source, id: entrada, auth, key}));
        devoluciones.push({return_id: id, folio: dev.folio, quantity: dev.quantity, entrada});
      }
      const sinConsumo = await calcula(c, '($1::numeric+$2::numeric)::numeric(14,4)', [q.perdido, q.devolucion]);
      const fila = asignado
        ? (cero(sinConsumo) ? consumoFila : await moverCustodia(c, config, k.delivery_movement_id, {assigned: `-${sinConsumo}`, lost: q.perdido, in_return: q.devolucion}))
        : await moverCustodia(c, config, k.delivery_movement_id, {pending: `-${total}`, consumed: q.consumido, lost: q.perdido, in_return: q.devolucion});
      // AUD-14 (a): lo devuelto como excedente no fue necesario (diferencia aceptada en el mismo paso), después de mover la custodia
      // para que la necesidad que recalcula aplicarCierre ya no cuente lo devuelto como asignado. AUD-109: sin consumo y con requisito
      // técnico o material no medible, la diferencia queda en revisión técnica (D20) en vez de aceptarse.
      const diferencia = asignado && body.motivo === 'excedente' && devoluciones.length
        ? await diferenciaPorExcedente(c, config, {work: w, skuId: ref.sku_id, unit: k.unit, cantidad: devoluciones[0].quantity, entryId: devoluciones[0].entrada,
          folioDevolucion: devoluciones[0].folio, auth, key}) : null;
      let reserva = null;
      if (asignado) {
        // Lo asignado que se pierde o se devuelve para sustituirlo deja al trabajo con necesidad (vía normal).
        if (!cero(q.perdido) || (body.motivo === 'sustitucion' && !cero(q.devolucion))) {
          reserva = await reponerNecesidad(c, config, {work: {id: w.id, order_id: w.order_id, position: w.position, retirado: w.retirado}, skuId: ref.sku_id,
            motivo: `Material del trabajo ${w.position} ${!cero(q.perdido) ? 'perdido' : 'devuelto para sustituirlo'}`, auth, key});
        }
      } else {
        reserva = await ajustarCobertura(c, {w, skuId: ref.sku_id, filas, cov, conservado: '0', noConservado: total, auth, key,
          motivo: `Material entregado al trabajo ${w.position} no conservado tras la corrección`});
      }
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'entrega', entityId: k.delivery_movement_id, action: 'material_resuelto',
        data: {order_id: k.order_id, work_id: k.work_id, origen: body.origen, motivo: body.motivo ?? null,
          lines: body.lines.map(l => ({kind: l.kind, quantity: l.quantity, reason_code: l.reason_code ?? null})),
          returns: devoluciones.map(d => d.folio), additional_reservation: reserva ? reserva.additional : null, difference: diferencia?.folio ?? null}});
      if (devoluciones.length) {
        await notify(c, config, {kind: 'inventario.devolucion_por_recibir', module: 'inventarios', title: `Devolución ${devoluciones[0].folio} por recibir`,
          body: `${q.devolucion} ${k.unit} de la entrega del trabajo ${w.position}: confirma cantidad y recepción física`.slice(0, 200), entity: 'entrega',
          entityId: k.delivery_movement_id, audience: 'inventario.recibir'});
      }
      return {status: 200, result: {operation_id: key, delivery_movement_id: k.delivery_movement_id, revision: fila.revision, custody: bucketsDe(fila), entries: folios,
        returns: devoluciones, additional_reservation: reserva ? {sku_code: reserva.sku_code, quantity: reserva.quantity, additional: reserva.additional} : null,
        difference: diferencia ? {difference_id: diferencia.difference_id, folio: diferencia.folio, quantity: diferencia.quantity, status: diferencia.status} : null}};
    },
  });

  // ── Evaluar lo entregado (Calidad): apto = conservado para el trabajo corregido; no apto = pendiente de baja ──────────
  // Origen «asignado»: material en producción que Calidad declara no apto (sustitución): pasa a no apto, y lo que el
  // trabajo necesita se reserva por la vía normal. «Apto» solo aplica a lo pendiente (ya asignado no se vuelve a asignar).
  command('/api/v1/inventario/material-entregado/:id/evaluacion', {
    name: 'evaluarMaterial', params: idParam, permissions: ['calidad.liberar_material'],
    schema: z.strictObject({expected_revision: revision, ...evaluacionSchema, origen: z.enum(['pendiente', 'asignado']).optional().default('pendiente')})
      .refine(b => b.origen === 'pendiente' || b.result === 'no_apto', 'lo asignado al trabajo solo se evalúa no apto (sustitución)'),
    receipt: receiptFrom({operation_id: z.string(), evaluation_id: z.string(), folio: z.string(), result: z.string(), quantity: z.string(), manual: z.boolean(),
      custody: custodiaRecibo, additional_reservation: z.object({sku_code: z.string(), quantity: z.string(), additional: z.string()}).nullable()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const {ref, w, filas, k, cov} = await bloquearEntrega(c, params.id);
      if (k.revision !== body.expected_revision) fail(409, 'REVISION_CAMBIO', `la entrega cambió (revisión vigente ${k.revision})`);
      const criterio = await criterioAplicable(c, config, ref.sku_id);
      const m = await medir(c, config, ref.sku_id, body.measurement, criterio);
      const quien = await responsable(c, config, body.measured_by, auth);
      const asignado = body.origen === 'asignado';
      if (asignado && !(await compara(c, m.quantity, '<=', k.assigned))) fail(409, 'CANTIDAD_EXCEDE_ASIGNADO', `asignado al trabajo ${k.assigned} ${k.unit}; se midió ${m.quantity}`);
      if (!asignado && !(await compara(c, m.quantity, '<=', k.pending))) fail(409, 'CANTIDAD_EXCEDE_PENDIENTE', `pendiente de evaluación ${k.pending} ${k.unit}; se midió ${m.quantity}`);
      if (body.result === 'apto') {
        // La evaluación (manual o con criterio) no omite restricciones vigentes del lote ni suple información indispensable.
        await exigirSinRestricciones(c, config, {lotId: k.lot_id, accion: 'la evaluación no puede declararlo apto; sigue retenido (puede declararse no apto)'});
        if (w.retirado) fail(409, 'TRABAJO_RETIRADO', `el trabajo ${w.position} está retirado: su material no se conserva ni se reasigna (evalúe no apto o que Almacén lo devuelva)`);
        if (!cov || !(await compara(c, m.quantity, '<=', cov.provisional))) {
          fail(409, 'SIN_DEMANDA_PARA_CONSERVAR', `la demanda corregida del trabajo ${w.position} solo admite conservar ${cov?.provisional ?? '0.0000'} ${k.unit} de este material`);
        }
      }
      const id = randomUUID();
      const ev = (await c.query(`INSERT INTO inventory_material_evaluations(laboratory_id,id,subject,delivery_movement_id,sku_id,lot_id,unit,result,quantity,measured_quantity,measured_unit,
          measure_factor,measure_method,measured_by,criterion,justification,work_revision,evaluated_by,operation_id)
        VALUES($1,$2,'entrega',$3,$4,$5,$6,$7,$8::numeric,$9::numeric,$10,$11::numeric,$12,$13,$14,$15,$16,$17,$18) RETURNING ${folio('EV', 'number')} AS folio`,
      [config.labId, id, k.delivery_movement_id, k.sku_id, k.lot_id, k.unit, body.result, m.quantity, m.measured_quantity, m.unit, m.factor, m.method, quien.id,
        criterio, body.justification, body.result === 'apto' ? w.work_revision : null, auth.user_id, key])).rows[0].folio;
      await anotar(c, config, {delivery: k.delivery_movement_id, kind: body.result === 'apto' ? 'conservado' : 'no_apto', quantity: m.quantity, workRevision: w.work_revision,
        evaluationId: id, note: `${ev}: ${body.justification}`.slice(0, 1000), source: asignado ? 'asignado' : 'pendiente', auth, key});
      const fila = await moverCustodia(c, config, k.delivery_movement_id, body.result === 'apto'
        ? {pending: `-${m.quantity}`, assigned: m.quantity} : asignado ? {assigned: `-${m.quantity}`, rejected: m.quantity} : {pending: `-${m.quantity}`, rejected: m.quantity});
      const reserva = asignado
        ? await reponerNecesidad(c, config, {work: {id: w.id, order_id: w.order_id, position: w.position, retirado: w.retirado}, skuId: ref.sku_id,
          motivo: `Material del trabajo ${w.position} evaluado no apto: se sustituye`, auth, key})
        : await ajustarCobertura(c, {w, skuId: ref.sku_id, filas, cov, conservado: body.result === 'apto' ? m.quantity : '0',
          noConservado: body.result === 'apto' ? '0' : m.quantity, auth, key, motivo: `Material entregado al trabajo ${w.position} evaluado no apto`});
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'entrega', entityId: k.delivery_movement_id, action: 'material_evaluado',
        data: {folio: ev, result: body.result, quantity: m.quantity, measurement: {quantity: m.measured_quantity, unit: m.unit, factor: m.factor, method: m.method, by: quien.display_name},
          manual: !criterio, criterion: criterio, justification: body.justification}});
      if (body.result === 'no_apto') {
        await notify(c, config, {kind: 'inventario.no_apto', module: 'inventarios', title: `Material no apto por dar de baja (${ev})`,
          body: `${m.quantity} ${k.unit} entregados al trabajo ${w.position}: Almacén registra la baja`.slice(0, 200), entity: 'entrega', entityId: k.delivery_movement_id,
          audience: 'inventario.ajustar'});
      }
      return {status: 200, result: {operation_id: key, evaluation_id: id, folio: ev, result: body.result, quantity: m.quantity, manual: !criterio, custody: bucketsDe(fila),
        additional_reservation: reserva ? {sku_code: reserva.sku_code, quantity: reserva.quantity, additional: reserva.additional} : null}};
    },
  });

  // ── Recibir y cuantificar una devolución (Almacén) ───────────────────────────────────────────────────────────────
  // Destino (bodega única y cuarentena por lote; David, 2026-12-15): entra a la Bodega (el almacén de la entrega). Si el criterio exige
  // evaluación o no hay criterio, lo devuelto entra al lote «en revisión» de su lote (270: la base lo retiene y abre su registro en
  // evaluación); lo bueno del lote sigue disponible.
  // `parcial`: lo medido entra y el resto ya pasó a una devolución hija sin cuantificar: no hay faltante.
  async function entrarDevolucion(c, {r, k, criterio, m, quien, warehouseId, note, auth, key, cuantifica, parcial = false}) {
    const retener = !criterio || criterio.requiere_evaluacion;
    const destino = await almacenActivo(c, config, warehouseId ?? k.warehouse_id);
    if (destino.kind === 'cuarentena') fail(422, 'DATOS_INVALIDOS', 'lo que pide evaluación entra a la Bodega como lote «en revisión», no a un almacén de cuarentena');
    if (!(await compara(c, m.quantity, '<=', r.quantity))) {
      fail(409, 'CANTIDAD_EXCEDE_REGISTRADA', `la devolución ${r.folio} registra ${r.quantity} ${r.unit}; lo medido (${m.quantity}) no puede ser mayor`);
    }
    await exigirPiezaEntera(c, config, {skuId: r.sku_id, quantity: m.quantity}); // D5
    await bloquearClaves(c, config, [{sku_id: r.sku_id, warehouse_id: destino.id}]);
    const loteEntra = retener ? (await loteEnRevision(c, config, r.lot_id)).id : r.lot_id;
    const mov = await insertarMovimiento(c, config, {type: 'devolucion', sku_id: r.sku_id, lot_id: loteEntra, warehouse_id: destino.id, quantity: m.quantity,
      unit: r.unit, order_id: r.order_id, work_id: r.work_id, actor: auth.user_id, operation: key, reason: `devolución ${r.folio} de la entrega ${r.delivery_movement_id}`});
    await c.query(`UPDATE inventory_delivery_returns SET status='recibida',received_quantity=$3::numeric,warehouse_id=$4,movement_id=$5,criterion=$6,measured_quantity=$7::numeric,
        measured_unit=$8,measure_factor=$9::numeric,measure_method=$10,measured_by=$11,
        received_by=coalesce(received_by,$12),reception_operation_id=coalesce(reception_operation_id,$13),received_at=coalesce(received_at,clock_timestamp()),
        reception_note=CASE WHEN status='registrada' THEN $14 ELSE reception_note END,
        quantified_by=CASE WHEN $15 THEN $12 END,quantification_operation_id=CASE WHEN $15 THEN $13::uuid END,quantified_at=CASE WHEN $15 THEN clock_timestamp() END,
        revision=revision+1 WHERE laboratory_id=$1 AND id=$2`,
    [config.labId, r.id, m.quantity, destino.id, mov.id, criterio, m.measured_quantity, m.unit, m.factor, m.method, quien.id, auth.user_id, key, note, cuantifica]);
    const faltante = parcial ? '0.0000' : await calcula(c, '($1::numeric-$2::numeric)::numeric(14,4)', [r.quantity, m.quantity]);
    await anotar(c, config, {delivery: r.delivery_movement_id, kind: 'devolucion_recibida', quantity: m.quantity, returnId: r.id, note, auth, key});
    if (!cero(faltante)) {
      await anotar(c, config, {delivery: r.delivery_movement_id, kind: 'devolucion_faltante', quantity: faltante, returnId: r.id,
        note: `No llegó a Almacén: vuelve a «por resolver»${note ? ` · ${note}` : ''}`.slice(0, 1000), auth, key});
    }
    await moverCustodia(c, config, r.delivery_movement_id, {in_return: `-${parcial ? m.quantity : r.quantity}`, returned: m.quantity, pending: faltante});
    const item = retener ? (await c.query(`SELECT id,${folio('CU', 'number')} AS folio FROM inventory_quarantine_items WHERE laboratory_id=$1 AND movement_id=$2`,
      [config.labId, mov.id])).rows[0] : null;
    if (item) {
      await notify(c, config, {kind: 'inventario.en_evaluacion', module: 'inventarios', title: `${item.folio} en evaluación (devolución ${r.folio})`,
        body: `${m.quantity} ${r.unit} en ${destino.code}${criterio ? '' : ' · sin criterio: evaluación manual de Calidad'}`.slice(0, 200), entity: 'cuarentena',
        entityId: item.id, audience: 'calidad.liberar_material'});
    }
    return {mov, destino, faltante, item, retener};
  }
  const recepcionReceipt = receiptFrom({operation_id: z.string(), return_id: z.string(), folio: z.string(), status: z.string(), received_quantity: z.string().nullable(),
    shortfall: z.string().nullable(), warehouse_code: z.string().nullable(), retained: z.boolean().nullable(), quarantine_folio: z.string().nullable(),
    criterion: z.unknown(), movement_id: z.string().nullable(),
    remainder: z.object({return_id: z.string(), folio: z.string(), quantity: z.string()}).nullable().optional()});
  const conMedicion = {measurement: medicionSchema, measured_by: uuid.optional(), warehouse_id: uuid.nullable().optional().default(null), note: optionalText(1000)};
  command('/api/v1/inventario/material-entregado/devoluciones/:id/recepcion', {
    name: 'recibirDevolucion', params: idParam, permissions: ['inventario.recibir'],
    schema: z.union([z.strictObject(conMedicion), z.strictObject({sin_cuantificar: z.literal(true), note: shortText(1000)})]),
    receipt: recepcionReceipt,
    execute: async ({client: c, auth, key, params, body}) => {
      const r = (await c.query(`SELECT id,${folio('DEV', 'number')} AS folio,delivery_movement_id,order_id,work_id,sku_id,lot_id,unit,quantity::text AS quantity,status
        FROM inventory_delivery_returns WHERE laboratory_id=$1 AND id=$2 FOR UPDATE`, [config.labId, params.id])).rows[0];
      if (!r) fail(404, 'NO_ENCONTRADO');
      if (r.status !== 'registrada') fail(409, 'DEVOLUCION_RECIBIDA', `la devolución ${r.folio} ya se recibió${r.status === 'sin_cuantificar' ? ' (sin cuantificar): cuantifíquela' : ''}`);
      const k = (await c.query(`SELECT ${COLUMNAS_CUSTODIA} FROM inventory_delivery_custody WHERE laboratory_id=$1 AND delivery_movement_id=$2 FOR UPDATE`,
        [config.labId, r.delivery_movement_id])).rows[0];
      const criterio = await criterioAplicable(c, config, r.sku_id);
      if (body.sin_cuantificar) {
        // Recepción física sin cantidad: el método que requiere el material no está soportado. Sin movimiento ni existencia.
        await c.query(`UPDATE inventory_delivery_returns SET status='sin_cuantificar',received_by=$3,reception_operation_id=$4,received_at=clock_timestamp(),reception_note=$5,
          criterion=$6,revision=revision+1 WHERE laboratory_id=$1 AND id=$2`, [config.labId, r.id, auth.user_id, key, body.note, criterio]);
        await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'devolucion', entityId: r.id, action: 'devolucion_recibida_sin_cuantificar',
          data: {folio: r.folio, note: body.note, criterion: criterio}});
        return {status: 200, result: {operation_id: key, return_id: r.id, folio: r.folio, status: 'sin_cuantificar', received_quantity: null, shortfall: null,
          warehouse_code: null, retained: null, quarantine_folio: null, criterion: criterio, movement_id: null}};
      }
      const m = await medir(c, config, r.sku_id, body.measurement, criterio);
      const quien = await responsable(c, config, body.measured_by, auth);
      const x = await entrarDevolucion(c, {r, k, criterio, m, quien, warehouseId: body.warehouse_id, note: body.note, auth, key, cuantifica: false});
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'devolucion', entityId: r.id, action: 'devolucion_recibida',
        data: {folio: r.folio, received: m.quantity, shortfall: x.faltante, warehouse: x.destino.code, retained: x.retener, quarantine: x.item?.folio ?? null,
          measurement: {quantity: m.measured_quantity, unit: m.unit, factor: m.factor, method: m.method, by: quien.display_name}, criterion: criterio}});
      return {status: 200, result: {operation_id: key, return_id: r.id, folio: r.folio, status: 'recibida', received_quantity: m.quantity, shortfall: x.faltante,
        warehouse_code: x.destino.code, retained: x.retener, quarantine_folio: x.item?.folio ?? null, criterion: criterio, movement_id: x.mov.id}};
    },
  });

  // Cuantificar lo recibido sin cuantificar. `parcial`: lo medido entra a existencias y el resto sigue sin cuantificar
  // en una devolución hija (misma recepción física); sin `parcial`, lo que no se midió vuelve a «por resolver» como faltante.
  command('/api/v1/inventario/material-entregado/devoluciones/:id/cuantificacion', {
    name: 'cuantificarDevolucion', params: idParam, permissions: ['inventario.recibir'],
    schema: z.strictObject({...conMedicion, parcial: z.boolean().optional().default(false)}),
    receipt: recepcionReceipt,
    execute: async ({client: c, auth, key, params, body}) => {
      const r = (await c.query(`SELECT id,${folio('DEV', 'number')} AS folio,delivery_movement_id,order_id,work_id,sku_id,lot_id,unit,quantity::text AS quantity,status
        FROM inventory_delivery_returns WHERE laboratory_id=$1 AND id=$2 FOR UPDATE`, [config.labId, params.id])).rows[0];
      if (!r) fail(404, 'NO_ENCONTRADO');
      if (r.status !== 'sin_cuantificar') fail(409, 'DEVOLUCION_NO_PENDIENTE', `la devolución ${r.folio} no está pendiente de cuantificar (${r.status})`);
      const k = (await c.query(`SELECT ${COLUMNAS_CUSTODIA} FROM inventory_delivery_custody WHERE laboratory_id=$1 AND delivery_movement_id=$2 FOR UPDATE`,
        [config.labId, r.delivery_movement_id])).rows[0];
      const criterio = await criterioAplicable(c, config, r.sku_id);
      const m = await medir(c, config, r.sku_id, body.measurement, criterio);
      const quien = await responsable(c, config, body.measured_by, auth);
      if (!(await compara(c, m.quantity, '<=', r.quantity))) {
        fail(409, 'CANTIDAD_EXCEDE_REGISTRADA', `la devolución ${r.folio} registra ${r.quantity} ${r.unit}; lo medido (${m.quantity}) no puede ser mayor`);
      }
      let resto = null;
      if (body.parcial && (await compara(c, m.quantity, '<', r.quantity))) {
        // El resto sigue físicamente en Almacén sin cuantificar: misma recepción, sin movimiento ni existencia.
        const id = randomUUID();
        const cantidad = await calcula(c, '($1::numeric-$2::numeric)::numeric(14,4)', [r.quantity, m.quantity]);
        resto = (await c.query(`INSERT INTO inventory_delivery_returns(laboratory_id,id,delivery_movement_id,order_id,work_id,sku_id,lot_id,unit,quantity,note,registered_by,
            operation_id,status,received_by,reception_operation_id,received_at,reception_note,criterion,parent_return_id)
          SELECT laboratory_id,$3,delivery_movement_id,order_id,work_id,sku_id,lot_id,unit,$4::numeric,$5,$6,$7,'sin_cuantificar',received_by,reception_operation_id,
            received_at,reception_note,criterion,id FROM inventory_delivery_returns WHERE laboratory_id=$1 AND id=$2
          RETURNING id AS return_id,${folio('DEV', 'number')} AS folio,quantity::text AS quantity`,
        [config.labId, r.id, id, cantidad, `Resto sin cuantificar de ${r.folio}`, auth.user_id, key])).rows[0];
      }
      const x = await entrarDevolucion(c, {r, k, criterio, m, quien, warehouseId: body.warehouse_id, note: body.note, auth, key, cuantifica: true, parcial: Boolean(resto)});
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'devolucion', entityId: r.id, action: 'devolucion_cuantificada',
        data: {folio: r.folio, received: m.quantity, shortfall: x.faltante, warehouse: x.destino.code, retained: x.retener, remainder: resto,
          measurement: {quantity: m.measured_quantity, unit: m.unit, factor: m.factor, method: m.method, by: quien.display_name}}});
      return {status: 200, result: {operation_id: key, return_id: r.id, folio: r.folio, status: 'recibida', received_quantity: m.quantity, shortfall: x.faltante,
        warehouse_code: x.destino.code, retained: x.retener, quarantine_folio: x.item?.folio ?? null, criterion: criterio, movement_id: x.mov.id, remainder: resto}};
    },
  });

  // ── Evaluar lo que está en cuarentena (Calidad): apto = traspaso al almacén elegido; no apto = pendiente de baja ──────
  command('/api/v1/inventario/cuarentena/:id/evaluacion', {
    name: 'evaluarMaterial', params: idParam, permissions: ['calidad.liberar_material'],
    schema: z.strictObject({expected_revision: revision, ...evaluacionSchema, warehouse_id: uuid.nullable().optional().default(null)}),
    receipt: receiptFrom({operation_id: z.string(), evaluation_id: z.string(), folio: z.string(), result: z.string(), quantity: z.string(), manual: z.boolean(),
      item_folio: z.string(), pending: z.string(), warehouse_code: z.string().nullable(), transfer_folio: z.string().nullable()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const it = (await c.query(`SELECT qi.id,${folio('CU', 'qi.number')} AS folio,qi.revision::text AS revision,qi.sku_id,qi.lot_id,qi.unit,qi.warehouse_id,qi.pending::text AS pending,
          t.from_warehouse_id,dk.warehouse_id AS return_origin_warehouse_id
        FROM inventory_quarantine_items qi LEFT JOIN inventory_transfers t ON (t.laboratory_id,t.in_movement_id)=(qi.laboratory_id,qi.movement_id)
        LEFT JOIN inventory_delivery_returns dr ON (dr.laboratory_id,dr.movement_id)=(qi.laboratory_id,qi.movement_id)
        LEFT JOIN inventory_custody_entries ce ON (ce.laboratory_id,ce.movement_id)=(qi.laboratory_id,qi.movement_id)
        LEFT JOIN inventory_delivery_custody dk ON (dk.laboratory_id,dk.delivery_movement_id)=(qi.laboratory_id,coalesce(dr.delivery_movement_id,ce.delivery_movement_id))
        WHERE qi.laboratory_id=$1 AND qi.id=$2 FOR UPDATE OF qi`, [config.labId, params.id])).rows[0];
      if (!it) fail(404, 'NO_ENCONTRADO');
      if (it.revision !== body.expected_revision) fail(409, 'REVISION_CAMBIO', `el registro ${it.folio} cambió (revisión vigente ${it.revision})`);
      const criterio = await criterioAplicable(c, config, it.sku_id);
      const m = await medir(c, config, it.sku_id, body.measurement, criterio);
      const quien = await responsable(c, config, body.measured_by, auth);
      if (!(await compara(c, m.quantity, '<=', it.pending))) fail(409, 'CANTIDAD_EXCEDE_PENDIENTE', `en evaluación ${it.pending} ${it.unit}; se midió ${m.quantity}`);
      // D5: lo medido es captura del usuario, puede ser parcial y fraccionario; vale para lo apto y para lo no apto.
      await exigirPiezaEntera(c, config, {skuId: it.sku_id, quantity: m.quantity});
      let destino = null, transfer = null, regreso = null;
      // 270 (David, 2026-12-15): lo que está en un lote «en revisión» vuelve, si es apto, a su lote original en la misma Bodega.
      const original = (await c.query('SELECT review_of_lot_id FROM stock_lots WHERE laboratory_id=$1 AND id=$2', [config.labId, it.lot_id])).rows[0]?.review_of_lot_id ?? null;
      if (body.result === 'apto' && original) {
        await exigirSinRestricciones(c, config, {lotId: original, almacenes: [it.warehouse_id],
          accion: 'la evaluación no puede regresarlo a su lote; sigue en revisión (puede declararse no apto)'});
      } else if (body.result === 'apto') {
        const destinoId = body.warehouse_id ?? it.return_origin_warehouse_id ?? it.from_warehouse_id;
        if (!destinoId) fail(422, 'DATOS_INVALIDOS', 'indica el almacén al que se libera');
        destino = await almacenActivo(c, config, destinoId);
        if (destino.kind === 'cuarentena' || destino.id === it.warehouse_id) fail(422, 'DATOS_INVALIDOS', 'lo apto sale de cuarentena a un almacén que no sea de cuarentena');
        await exigirSinRestricciones(c, config, {lotId: it.lot_id, almacenes: [it.warehouse_id, destino.id],
          accion: 'la evaluación no puede liberarlo; sigue en cuarentena (puede declararse no apto)'});
      }
      // Primero se descuenta lo que sigue en evaluación (la base impide cualquier salida por debajo de lo retenido).
      const restante = (await c.query(`UPDATE inventory_quarantine_items SET pending=pending-$3::numeric,released=released+$4::numeric,rejected=rejected+$5::numeric,
          revision=revision+1,updated_at=clock_timestamp() WHERE laboratory_id=$1 AND id=$2 RETURNING pending::text AS pending`,
      [config.labId, it.id, m.quantity, body.result === 'apto' ? m.quantity : '0', body.result === 'apto' ? '0' : m.quantity])).rows[0].pending;
      if (body.result === 'apto' && original) {
        await bloquearClaves(c, config, [{sku_id: it.sku_id, warehouse_id: it.warehouse_id}]);
        regreso = await moverEntreLotes(c, config, {lotId: it.lot_id, warehouseId: it.warehouse_id, quantity: m.quantity, unit: it.unit, actor: auth.user_id,
          operation: key, reason: `Apto de ${it.folio}: vuelve a su lote: ${body.justification}`.slice(0, 500), aRevision: false});
      }
      if (destino) {
        const origen = await almacenActivo(c, config, it.warehouse_id);
        await bloquearClaves(c, config, [{sku_id: it.sku_id, warehouse_id: origen.id}, {sku_id: it.sku_id, warehouse_id: destino.id}]);
        const motivo = `Liberación de ${it.folio} (apto): ${body.justification}`.slice(0, 500);
        const salida = await insertarMovimiento(c, config, {type: 'ajuste', sku_id: it.sku_id, lot_id: it.lot_id, warehouse_id: origen.id, quantity: `-${m.quantity}`, unit: it.unit,
          actor: auth.user_id, operation: key, reason: `transferencia a ${destino.code}: ${motivo}`.slice(0, 500)});
        const entrada = await insertarMovimiento(c, config, {type: 'ajuste', sku_id: it.sku_id, lot_id: it.lot_id, warehouse_id: destino.id, quantity: m.quantity, unit: it.unit,
          actor: auth.user_id, operation: key, reason: `transferencia desde ${origen.code}: ${motivo}`.slice(0, 500)});
        transfer = (await c.query(`INSERT INTO inventory_transfers(laboratory_id,id,sku_id,lot_id,unit,from_warehouse_id,to_warehouse_id,quantity,out_movement_id,in_movement_id,
            purpose,reason,created_by,operation_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8::numeric,$9,$10,'traspaso',$11,$12,$13) RETURNING id,${folio('TR', 'number')} AS folio`,
        [config.labId, randomUUID(), it.sku_id, it.lot_id, it.unit, origen.id, destino.id, m.quantity, salida.id, entrada.id, motivo, auth.user_id, key])).rows[0];
      }
      const id = randomUUID();
      const ev = (await c.query(`INSERT INTO inventory_material_evaluations(laboratory_id,id,subject,item_id,sku_id,lot_id,unit,result,quantity,measured_quantity,measured_unit,
          measure_factor,measure_method,measured_by,criterion,justification,destination_warehouse_id,transfer_id,evaluated_by,operation_id,release_out_movement_id,release_in_movement_id)
        VALUES($1,$2,'cuarentena',$3,$4,$5,$6,$7,$8::numeric,$9::numeric,$10,$11::numeric,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21) RETURNING ${folio('EV', 'number')} AS folio`,
      [config.labId, id, it.id, it.sku_id, it.lot_id, it.unit, body.result, m.quantity, m.measured_quantity, m.unit, m.factor, m.method, quien.id, criterio,
        body.justification, destino?.id ?? null, transfer?.id ?? null, auth.user_id, key, regreso?.salida.id ?? null, regreso?.entrada.id ?? null])).rows[0].folio;
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'cuarentena', entityId: it.id, action: 'material_evaluado',
        data: {folio: ev, item: it.folio, result: body.result, quantity: m.quantity, to: destino?.code ?? (regreso ? 'lote original' : null), returned_to_lot: regreso?.revision.review_of_lot_id ?? null, transfer: transfer?.folio ?? null, manual: !criterio,
          criterion: criterio, justification: body.justification,
          measurement: {quantity: m.measured_quantity, unit: m.unit, factor: m.factor, method: m.method, by: quien.display_name}}});
      if (body.result === 'no_apto') {
        await notify(c, config, {kind: 'inventario.no_apto', module: 'inventarios', title: `Material no apto por dar de baja (${ev})`,
          body: `${m.quantity} ${it.unit} de ${it.folio}: Almacén registra la baja`.slice(0, 200), entity: 'cuarentena', entityId: it.id, audience: 'inventario.ajustar'});
      }
      const bodega = regreso ? await almacenActivo(c, config, it.warehouse_id) : null;
      return {status: 200, result: {operation_id: key, evaluation_id: id, folio: ev, result: body.result, quantity: m.quantity, manual: !criterio, item_folio: it.folio,
        pending: restante, warehouse_code: destino?.code ?? bodega?.code ?? null, transfer_folio: transfer?.folio ?? null}};
    },
  });

  // ── Dar de baja lo no apto (Almacén): una sola vez, con motivo y referencia a la evaluación ─────────────────────────
  command('/api/v1/inventario/evaluaciones/:id/baja', {
    name: 'darDeBajaNoApto', params: idParam, permissions: ['inventario.ajustar'],
    schema: z.strictObject({quantity: positiveQuantity, reason_code: motivoCodigo, note: optionalText(1000)}),
    receipt: receiptFrom({operation_id: z.string(), disposal_id: z.string(), folio: z.string(), evaluation_folio: z.string(), quantity: z.string(),
      loss_folio: z.string().nullable(), pending_disposal: z.string()}),
    execute: async ({client: c, auth, key, params, body}) => {
      const pre = (await c.query('SELECT subject,delivery_movement_id FROM inventory_material_evaluations WHERE laboratory_id=$1 AND id=$2', [config.labId, params.id])).rows[0];
      if (!pre) fail(404, 'NO_ENCONTRADO');
      // Entregado: trabajo → custodia (mismo orden que las demás operaciones). Cuarentena: registro → claves de inventario.
      if (pre.subject === 'entrega') {
        const work = (await c.query('SELECT work_id FROM inventory_delivery_custody WHERE laboratory_id=$1 AND delivery_movement_id=$2', [config.labId, pre.delivery_movement_id])).rows[0];
        await c.query('SELECT 1 FROM works WHERE laboratory_id=$1 AND id=$2 FOR UPDATE', [config.labId, work.work_id]);
      }
      const ev = (await c.query(`SELECT ev.id,${folio('EV', 'ev.number')} AS folio,ev.subject,ev.result,ev.quantity::text AS quantity,ev.delivery_movement_id,ev.item_id,ev.lot_id,ev.unit
        FROM inventory_material_evaluations ev WHERE ev.laboratory_id=$1 AND ev.id=$2`, [config.labId, params.id])).rows[0];
      if (ev.result !== 'no_apto') fail(409, 'EVALUACION_APTA', `la evaluación ${ev.folio} declaró el material apto: no hay baja que registrar`);
      await codigoCatalogo(c, config, 'motivos_merma', body.reason_code, 'motivo');
      let loss = null, sujeto;
      if (ev.subject === 'cuarentena') {
        sujeto = (await c.query(`SELECT qi.id,qi.warehouse_id,qi.rejected::text AS rejected,w.code AS warehouse_code FROM inventory_quarantine_items qi
          JOIN warehouses w ON (w.laboratory_id,w.id)=(qi.laboratory_id,qi.warehouse_id) WHERE qi.laboratory_id=$1 AND qi.id=$2 FOR UPDATE OF qi`, [config.labId, ev.item_id])).rows[0];
      } else {
        sujeto = (await c.query(`SELECT ${COLUMNAS_CUSTODIA} FROM inventory_delivery_custody WHERE laboratory_id=$1 AND delivery_movement_id=$2 FOR UPDATE`,
          [config.labId, ev.delivery_movement_id])).rows[0];
      }
      // Bajo bloqueo: ni más de lo que la evaluación declaró no apto, ni más de lo que sigue pendiente de baja.
      const pendiente = (await c.query(`SELECT (ev.quantity-coalesce((SELECT sum(d.quantity) FROM inventory_material_disposals d WHERE d.laboratory_id=ev.laboratory_id
        AND d.evaluation_id=ev.id),0))::numeric(14,4)::text AS p FROM inventory_material_evaluations ev WHERE ev.laboratory_id=$1 AND ev.id=$2`, [config.labId, ev.id])).rows[0].p;
      if (!(await compara(c, body.quantity, '<=', pendiente)) || !(await compara(c, body.quantity, '<=', sujeto.rejected))) {
        fail(409, 'BAJA_EXCEDE', `de la evaluación ${ev.folio} quedan ${pendiente} ${ev.unit} pendientes de baja`);
      }
      const id = randomUUID();
      if (ev.subject === 'cuarentena') {
        // Primero se descuenta lo pendiente de baja; después sale (merma «baja» ligada a la evaluación).
        await c.query(`UPDATE inventory_quarantine_items SET rejected=rejected-$3::numeric,written_off=written_off+$3::numeric,revision=revision+1,updated_at=clock_timestamp()
          WHERE laboratory_id=$1 AND id=$2`, [config.labId, sujeto.id, body.quantity]);
        loss = await registrarPerdida(c, config, {kind: 'baja', lotId: ev.lot_id, warehouse: {id: sujeto.warehouse_id, code: sujeto.warehouse_code}, quantity: body.quantity,
          reasonCode: body.reason_code, note: `Baja de lo no apto (${ev.folio})${body.note ? `: ${body.note}` : ''}`.slice(0, 1000), auth, key, bajaPorEvaluacion: true});
      }
      const f = (await c.query(`INSERT INTO inventory_material_disposals(laboratory_id,id,evaluation_id,quantity,reason_code,note,loss_id,executed_by,operation_id)
        VALUES($1,$2,$3,$4::numeric,$5,$6,$7,$8,$9) RETURNING ${folio('BJ', 'number')} AS folio`,
      [config.labId, id, ev.id, body.quantity, body.reason_code, body.note, loss?.id ?? null, auth.user_id, key])).rows[0].folio;
      if (ev.subject === 'entrega') {
        // Ya salió con la entrega: se clasifica como dado de baja, sin otra salida del almacén.
        await anotar(c, config, {delivery: ev.delivery_movement_id, kind: 'baja', quantity: body.quantity, reasonCode: body.reason_code, disposalId: id,
          note: `${f} (${ev.folio})${body.note ? `: ${body.note}` : ''}`.slice(0, 1000), auth, key});
        await moverCustodia(c, config, ev.delivery_movement_id, {rejected: `-${body.quantity}`, written_off: body.quantity});
      }
      const queda = await calcula(c, '($1::numeric-$2::numeric)::numeric(14,4)', [pendiente, body.quantity]);
      await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'evaluacion', entityId: ev.id, action: 'no_apto_dado_de_baja',
        data: {folio: f, evaluation: ev.folio, quantity: body.quantity, reason_code: body.reason_code, loss: loss?.folio ?? null, subject: ev.subject}});
      return {status: 201, result: {operation_id: key, disposal_id: id, folio: f, evaluation_folio: ev.folio, quantity: body.quantity, loss_folio: loss?.folio ?? null,
        pending_disposal: queda}};
    },
  });
}
