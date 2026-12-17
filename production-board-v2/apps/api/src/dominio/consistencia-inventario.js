import {folio} from './inventarios.js';
import {crearColaConsultas} from '../cola-consultas.js';

// Auditoría de consistencia de Inventarios (decisión del 2026-10-04: los datos nuevos deben permitir comprobar la
// consistencia de cantidades y costos). Solo lectura: compara en PostgreSQL lo que cada registro dice con lo que sus
// registros relacionados exigen, sin recalcular reglas en otro lugar. Cada comprobación devuelve sus fallos (hasta 5
// ejemplos) con una referencia legible (`ref`: folio, artículo, lote, almacén) y sus identificadores. Las de nivel «aviso»
// describen estados que pueden ocurrir en operación normal y no hacen fallar la auditoría.
// La usan la semilla erp (al terminar), las pruebas de test-erp, el comando `npm run erp:auditar-inventario` y la
// conciliación de Inteligencia → «Salud del dato».

// Comandos del módulo (src/modulos/inventarios/*). Cada operación confirmada de uno de ellos deja su entrada en la bitácora
// (audit_entries). El surtido y la recepción heredados (contrato H1) guardan su rastro en sus propios registros (evento
// material_surtido, recepción) y no están en esta lista. La prueba consistencia-inventario comprueba que la lista coincide
// con las rutas registradas, junto con las consultas que solo guardan cortes.
// Estas últimas no representan una mutación de inventario ni exigen una entrada
// de movimiento en la bitácora; su recibo y autorización viven en operations/read_queries.
export const CONSULTAS_INVENTARIO = Object.freeze(['consultarConsumoUP']);
export const COMANDOS_INVENTARIO = Object.freeze([
  'abrirUnidad', 'aceptarDiferencia', 'aprobarOrdenCompra', 'asignarUbicacion', 'atribuirUnidad', 'cambiarEstadoAlmacen', 'cambiarEstadoArticulo', 'cancelarConteo',
  'cancelarOrdenCompra', 'cancelarReserva', 'cancelarSolicitudCompra', 'cargarInventarioInicial', 'cerrarOrdenCompra', 'cerrarRecall', 'cerrarUnidad',
  'consumirMaterial', 'conteoMovil', 'corregirCaptura', 'corregirConsumo', 'crearConteo', 'crearOrdenCompra', 'crearSolicitudCompra', 'cuantificarDevolucion', 'darDeBajaNoApto', 'decidirConteo', 'decidirSolicitudCompra',
  'devolverMaterial', 'editarOrdenCompra', 'enviarConteo', 'enviarOrdenCompra', 'evaluarMaterial', 'fijarCostoReferencia', 'guardarAlmacen', 'guardarArticulo', 'guardarProveedor',
  'guardarPuntoReorden', 'guardarUbicacion', 'iniciarRecall', 'inutilizarConsumo', 'liberarLote', 'protegerReservas', 'recibirDevolucion',
  'recibirOrdenCompra', 'registrarConteo', 'registrarCotizacion', 'registrarMerma', 'registrarRemanente', 'resolverMaterialEntregado', 'revisarReservas', 'retenerLote', 'revisarDiferencia', 'revisarCoberturaDiferencia',
  'seleccionarCotizacion',
]);

// Referencias legibles reutilizadas.
const posicion = (sku, lot, wh) => `(SELECT s.code FROM skus s WHERE s.laboratory_id=$1 AND s.id=${sku})||' · '||(SELECT l.code FROM stock_lots l WHERE l.laboratory_id=$1 AND l.id=${lot})
  ||' · '||(SELECT w.code FROM warehouses w WHERE w.laboratory_id=$1 AND w.id=${wh})`;
const trabajo = (orden, work, sku) => `coalesce((SELECT oa.folio FROM order_admin oa WHERE oa.laboratory_id=$1 AND oa.order_id=${orden}),'?')
  ||' · trabajo '||coalesce((SELECT w.position::text FROM works w WHERE w.laboratory_id=$1 AND w.id=${work}),'?')
  ||' · '||coalesce((SELECT s.code FROM skus s WHERE s.laboratory_id=$1 AND s.id=${sku}),'?')`;
const entrega = k => `${trabajo(`${k}.order_id`, `${k}.work_id`, `${k}.sku_id`)}||' · '||(SELECT l.code FROM stock_lots l WHERE l.laboratory_id=$1 AND l.id=${k}.lot_id)`;
const fecha = col => `to_char(${col} AT TIME ZONE 'UTC','YYYY-MM-DD HH24:MI "UTC"')`;

const CHECKS = [
  // ── Cantidades ─────────────────────────────────────────────────────────────────────────────────────────────────────
  ['SALDO_LIBRO', 'El saldo de cada posición (artículo, lote, almacén) es la suma de sus movimientos y nunca es negativo', `
    WITH m AS (SELECT sku_id,lot_id,warehouse_id,sum(quantity) AS q FROM stock_movements WHERE laboratory_id=$1 GROUP BY 1,2,3),
      b AS (SELECT sku_id,lot_id,warehouse_id,on_hand FROM stock_balances WHERE laboratory_id=$1),
      x AS (SELECT coalesce(b.sku_id,m.sku_id) AS sku_id,coalesce(b.lot_id,m.lot_id) AS lot_id,coalesce(b.warehouse_id,m.warehouse_id) AS warehouse_id,
        b.on_hand,m.q FROM b FULL JOIN m ON (m.sku_id,m.lot_id,m.warehouse_id)=(b.sku_id,b.lot_id,b.warehouse_id)
        WHERE coalesce(b.on_hand,0)<>coalesce(m.q,0) OR b.on_hand<0)
    SELECT ${posicion('x.sku_id', 'x.lot_id', 'x.warehouse_id')}||': saldo '||coalesce(x.on_hand::text,'—')||', movimientos '||coalesce(x.q::text,'—') AS ref,
      x.sku_id,x.lot_id,x.warehouse_id FROM x`],
  ['SALDO_CRONOLOGICO', 'Recorridos en el orden en que ocurrieron, los movimientos nunca dejan una posición en negativo', `
    SELECT ${posicion('x.sku_id', 'x.lot_id', 'x.warehouse_id')}||' · '||${fecha('x.created_at')}||': '||x.saldo::text AS ref,x.sku_id,x.lot_id,x.warehouse_id
    FROM (SELECT sku_id,lot_id,warehouse_id,created_at,sum(quantity) OVER (PARTITION BY sku_id,lot_id,warehouse_id ORDER BY created_at,quantity DESC,id) AS saldo
      FROM stock_movements WHERE laboratory_id=$1) x WHERE x.saldo<0`],
  ['SURTIDO_CUSTODIA', 'Cada surtido tiene su custodia de producción con lo entregado', `
    SELECT ${trabajo('m.order_id', 'm.work_id', 'm.sku_id')}||' · '||${fecha('m.created_at')} AS ref,m.id AS movement_id
    FROM stock_movements m LEFT JOIN inventory_delivery_custody k ON (k.laboratory_id,k.delivery_movement_id)=(m.laboratory_id,m.id)
    WHERE m.laboratory_id=$1 AND m.movement_type='surtido' AND (k.delivery_movement_id IS NULL OR k.delivered<>-m.quantity)`],
  ['CUSTODIA_BITACORA', 'Los estados de cada custodia son la suma de su bitácora', `
    WITH e AS (SELECT * FROM public.health_custody_delivery_ledger($1))
    SELECT ${entrega('k')} AS ref,k.delivery_movement_id FROM inventory_delivery_custody k LEFT JOIN e USING(delivery_movement_id)
    WHERE k.laboratory_id=$1 AND (k.assigned<>k.delivered-coalesce(e.por_resolver,0)+coalesce(e.conservado,0)-coalesce(e.devuelto_up,0)-coalesce(e.de_asignado,0)+coalesce(e.a_asignado,0)
      OR k.pending<>coalesce(e.por_resolver,0)-coalesce(e.conservado,0)-coalesce(e.de_pendiente,0)+coalesce(e.faltante,0)+coalesce(e.a_pendiente,0)
      OR k.in_return<>coalesce(e.registrada,0)-coalesce(e.recibida,0)-coalesce(e.faltante,0)
      OR k.returned<>coalesce(e.recibida,0)+coalesce(e.devuelto_up,0) OR k.consumed<>coalesce(e.consumido,0)-coalesce(e.corregido,0)
      OR k.lost<>coalesce(e.perdido,0) OR k.rejected<>coalesce(e.no_apto,0)-coalesce(e.baja,0) OR k.written_off<>coalesce(e.baja,0))`],
  ['CUSTODIA_DEVOLUCIONES', 'Lo que una custodia tiene en devolución y lo devuelto coinciden con sus devoluciones', `
    WITH r AS (SELECT delivery_movement_id,
        coalesce(sum(r.quantity) FILTER (WHERE r.status IN ('registrada','sin_cuantificar')),0) AS en_curso,
        coalesce(sum(r.received_quantity) FILTER (WHERE r.status='recibida'),0) AS recibida
      FROM inventory_delivery_returns r WHERE r.laboratory_id=$1 GROUP BY delivery_movement_id),
      e AS (SELECT delivery_movement_id,devuelto_up AS devuelto FROM public.health_custody_delivery_ledger($1))
    SELECT ${entrega('k')} AS ref,k.delivery_movement_id FROM inventory_delivery_custody k LEFT JOIN r USING(delivery_movement_id) LEFT JOIN e USING(delivery_movement_id)
    WHERE k.laboratory_id=$1 AND (k.in_return<>coalesce(r.en_curso,0) OR k.returned<>coalesce(r.recibida,0)+coalesce(e.devuelto,0))`],
  // Bodega única (270): lo que pide evaluación entra al lote «en revisión» de la entrega; cuenta como el mismo lote.
  ['DEVOLUCION_ORIGEN', 'Cada devolución al almacén viene de exactamente una entrega (devolución recibida o devuelta por UP) y la refleja', `
    SELECT ${posicion('m.sku_id', 'm.lot_id', 'm.warehouse_id')}||' · '||${fecha('m.created_at')} AS ref,m.id AS movement_id
    FROM stock_movements m WHERE m.laboratory_id=$1 AND m.movement_type='devolucion'
      AND ((SELECT count(*) FROM inventory_delivery_returns r WHERE r.laboratory_id=m.laboratory_id AND r.movement_id=m.id AND r.received_quantity=m.quantity AND r.lot_id IN (m.lot_id,(SELECT x.review_of_lot_id FROM stock_lots x WHERE x.laboratory_id=m.laboratory_id AND x.id=m.lot_id)))
        +(SELECT count(*) FROM inventory_custody_entries e JOIN inventory_delivery_custody k ON (k.laboratory_id,k.delivery_movement_id)=(e.laboratory_id,e.delivery_movement_id)
          WHERE e.laboratory_id=m.laboratory_id AND e.movement_id=m.id AND e.quantity=m.quantity AND k.lot_id IN (m.lot_id,(SELECT x.review_of_lot_id FROM stock_lots x WHERE x.laboratory_id=m.laboratory_id AND x.id=m.lot_id))))<>1`],
  ['CONSUMO_DIRECTO', 'Cada salida por consumo tiene su registro de consumo (misma cantidad, lote y trabajo) y viceversa', `
    SELECT ${posicion('m.sku_id', 'm.lot_id', 'm.warehouse_id')}||' · '||${fecha('m.created_at')} AS ref,m.id AS movement_id
    FROM stock_movements m LEFT JOIN inventory_consumptions co ON (co.laboratory_id,co.movement_id)=(m.laboratory_id,m.id)
    WHERE m.laboratory_id=$1 AND m.movement_type='consumo' AND (co.id IS NULL OR co.quantity<>-m.quantity OR co.lot_id<>m.lot_id OR co.work_id IS DISTINCT FROM m.work_id)
    UNION ALL
    SELECT ${folio('CON', 'co.number')}||': su movimiento no es un consumo',co.movement_id FROM inventory_consumptions co
      JOIN stock_movements m ON (m.laboratory_id,m.id)=(co.laboratory_id,co.movement_id) WHERE co.laboratory_id=$1 AND m.movement_type<>'consumo'`],
  ['CONSUMO_CUSTODIA', 'Cada consumo desde la custodia está reflejado por completo en su bitácora', `
    WITH e AS (SELECT * FROM public.health_custody_consumption_ledger($1))
    SELECT ${folio('CON', 'co.number')} AS ref,co.id AS consumption_id FROM inventory_consumptions co LEFT JOIN e ON e.consumption_id=co.id
    WHERE co.laboratory_id=$1 AND co.delivery_movement_id IS NOT NULL AND co.quantity<>coalesce(e.q,0)`],
  // D15 (051): cada consumo corregido desde la custodia tiene exactamente una corrección que lo liga, con la misma cantidad.
  ['CORRECCION_CONSUMO_CUSTODIA', 'Cada consumo corregido en la bitácora de custodia tiene su corrección ligada (misma cantidad y consumo)', `
    SELECT ${folio('MC', 'e.number')} AS ref,e.id AS entry_id FROM inventory_custody_entries e
    WHERE e.laboratory_id=$1 AND e.kind='consumo_corregido' AND (SELECT count(*) FROM inventory_capture_corrections cc WHERE cc.laboratory_id=e.laboratory_id
      AND cc.custody_entry_id=e.id AND cc.kind='consumo' AND cc.consumption_id=e.consumption_id AND cc.quantity=e.quantity)<>1`],
  // Lo surtido y lo consumido se suman una sola vez por reserva y se unen a ella (H-09): antes se buscaban por cada reserva en
  // todo el libro (reservas × movimientos). El surtido nombra su reserva en `reason` ('surtido de reserva <id>', surtido.js).
  ['RESERVA_ATENDIDA', 'Lo atendido de cada reserva es lo surtido para ella más lo consumido directamente a su cuenta', `
    WITH s AS (SELECT rr.id AS reservation_id,-sum(m.quantity) AS q FROM stock_reservations rr JOIN stock_movements m
      ON m.laboratory_id=rr.laboratory_id AND m.reason='surtido de reserva '||rr.id
      WHERE rr.laboratory_id=$1 AND m.movement_type='surtido' GROUP BY rr.id),
      co AS (SELECT co.reservation_id,sum(co.applied_to_reservation) AS q FROM inventory_consumptions co WHERE co.laboratory_id=$1 AND co.reservation_id IS NOT NULL
        GROUP BY co.reservation_id),
      x AS (SELECT r.order_id,r.work_id,r.sku_id,r.id,r.fulfilled,coalesce(s.q,0)+coalesce(co.q,0) AS q FROM stock_reservations r
        LEFT JOIN s ON s.reservation_id=r.id LEFT JOIN co ON co.reservation_id=r.id WHERE r.laboratory_id=$1)
    SELECT ${trabajo('x.order_id', 'x.work_id', 'x.sku_id')}||': atendido '||x.fulfilled::text||', registros '||x.q::text AS ref,x.id AS reservation_id
    FROM x WHERE x.fulfilled<>x.q`],
  ['RESERVA_ESTADO', 'Una reserva está surtida exactamente cuando se atendió completa', `
    SELECT ${trabajo('r.order_id', 'r.work_id', 'r.sku_id')}||': '||r.status AS ref,r.id AS reservation_id FROM stock_reservations r
    WHERE r.laboratory_id=$1 AND r.status<>'cancelada' AND (r.status='surtida')<>(r.fulfilled=r.quantity)`],
  ['RESERVA_ORIGEN', 'Cada reserva nace de un evento orden_enviada de su orden, ya procesado por el consumidor de reservas', `
    SELECT ${trabajo('r.order_id', 'r.work_id', 'r.sku_id')} AS ref,r.id AS reservation_id FROM stock_reservations r
    LEFT JOIN business_events e ON (e.laboratory_id,e.id)=(r.laboratory_id,r.source_event_id)
    WHERE r.laboratory_id=$1 AND (e.id IS NULL OR e.type<>'orden_enviada' OR e.order_id<>r.order_id OR e.published_at IS NULL
      OR NOT EXISTS(SELECT 1 FROM event_deliveries d WHERE d.laboratory_id=e.laboratory_id AND d.event_id=e.id AND d.consumer='inventory_reservation_consumer'))`],
  ['TRABAJO_ENTREGADO', 'Un trabajo entregado no conserva reservas pendientes y su demanda quedó satisfecha por consumo', {grupo: 'LINEA_D20'}],
  ['VALOR_CUSTODIA', 'El inventario en proceso es lo asignado, por resolver, en devolución o no apto de cada custodia', `
    SELECT ${entrega('k')} AS ref,k.delivery_movement_id FROM inventory_delivery_custody k
    FULL JOIN inventory_custody_value($1,NULL) v ON v.delivery_movement_id=k.delivery_movement_id
    WHERE (k.laboratory_id=$1 OR k.laboratory_id IS NULL) AND (k.assigned+k.pending+k.in_return+k.rejected>0 OR v.delivery_movement_id IS NOT NULL)
      AND v.open_qty IS DISTINCT FROM (k.assigned+k.pending+k.in_return+k.rejected)`],
  ['CARGOS_MATERIAL', 'Lo cargado a cada trabajo es su consumo (directo y de lo entregado) más lo perdido y dado de baja de su custodia y su parte de la merma de un disco (D13)', `
    WITH ch AS (SELECT order_id,work_id,sku_id,sum(quantity) AS q FROM inventory_material_charges($1,NULL,NULL) GROUP BY 1,2,3),
      ex AS (SELECT order_id,work_id,sku_id,sum(q) AS q FROM (
        SELECT order_id,work_id,sku_id,quantity AS q FROM inventory_consumptions_net_bulk($1) WHERE movement_id IS NOT NULL
        UNION ALL SELECT k.order_id,k.work_id,k.sku_id,CASE WHEN e.kind='consumo_corregido' THEN -e.quantity ELSE e.quantity END FROM inventory_custody_entries e
          JOIN inventory_delivery_custody k ON (k.laboratory_id,k.delivery_movement_id)=(e.laboratory_id,e.delivery_movement_id)
          WHERE e.laboratory_id=$1 AND e.kind IN ('consumido','consumo_corregido','perdido','baja')
        UNION ALL SELECT a.order_id,a.work_id,a.sku_id,a.quantity FROM inventory_loss_allocations a WHERE a.laboratory_id=$1) x
        GROUP BY 1,2,3),
      d AS (SELECT coalesce(ch.order_id,ex.order_id) AS order_id,coalesce(ch.work_id,ex.work_id) AS work_id,coalesce(ch.sku_id,ex.sku_id) AS sku_id,ch.q AS cargado,ex.q AS esperado
        FROM ch FULL JOIN ex ON (ex.work_id,ex.sku_id)=(ch.work_id,ch.sku_id) WHERE ch.q IS DISTINCT FROM ex.q)
    SELECT ${trabajo('d.order_id', 'd.work_id', 'd.sku_id')}||': cargado '||coalesce(d.cargado::text,'—')||', esperado '||coalesce(d.esperado::text,'—') AS ref,
      d.work_id,d.sku_id FROM d`],
  ['INUTILIZACION', 'Lo inutilizado de un trabajo nunca excede lo que consumió en esa misma versión', `
    SELECT ${trabajo('min(i.order_id::text)::uuid', 'i.work_id', 'i.sku_id')}||' · versión '||i.work_revision AS ref,i.work_id,i.sku_id,i.work_revision
    FROM inventory_consumption_inutilizations i WHERE i.laboratory_id=$1 GROUP BY i.work_id,i.sku_id,i.work_revision
    HAVING sum(i.quantity)>coalesce((SELECT sum(co.quantity) FROM inventory_consumptions_net co WHERE co.laboratory_id=$1 AND co.work_id=i.work_id AND co.sku_id=i.sku_id
      AND co.work_revision=i.work_revision),0)`],
  ['CUARENTENA_RETENIDA', 'Lo que sigue en evaluación o pendiente de baja en cuarentena existe en esa posición', `
    SELECT ${posicion('min(q.sku_id::text)::uuid', 'q.lot_id', 'q.warehouse_id')}||': retenido '||sum(q.pending+q.rejected)::text AS ref,q.lot_id,q.warehouse_id
    FROM inventory_quarantine_items q WHERE q.laboratory_id=$1 GROUP BY q.lot_id,q.warehouse_id
    HAVING sum(q.pending+q.rejected)>coalesce((SELECT b.on_hand FROM stock_balances b WHERE b.laboratory_id=$1 AND b.lot_id=q.lot_id AND b.warehouse_id=q.warehouse_id),0)`],
  // D5 (David, 2026-12-13): el resto de una unidad puede salir por merma, baja o conteo del lote antes del cierre, y el cierre acota su
  // remanente al saldo; por eso una unidad cerrada puede sumar menos de 1. Lo que no puede es pasar de la unidad.
  ['UNIDAD_ABIERTA', 'Lo atribuido y la merma de una unidad abierta no exceden la unidad', `
    SELECT ${folio('UA', 'ou.number')}||' ('||ou.status||'): usado '||x.u::text AS ref,ou.id AS open_unit_id FROM inventory_open_units ou CROSS JOIN LATERAL (SELECT
        coalesce((SELECT sum(quantity) FROM inventory_consumptions_net WHERE laboratory_id=ou.laboratory_id AND open_unit_id=ou.id),0)
        +coalesce((SELECT sum(quantity) FROM inventory_losses WHERE laboratory_id=ou.laboratory_id AND open_unit_id=ou.id),0) AS u) x
    WHERE ou.laboratory_id=$1 AND x.u>1`],
  // D13 (273): la merma de una unidad abierta que se repartió se repartió completa, entre los trabajos que la usaron.
  ['MERMA_REPARTIDA', 'La merma repartida de un disco suma la merma y solo la cargan trabajos que lo usaron', `
    SELECT ${folio('MER', 'lo.number')}||': merma '||lo.quantity::text||', repartido '||sum(a.quantity)::text AS ref,lo.id AS loss_id
    FROM inventory_loss_allocations a JOIN inventory_losses lo ON (lo.laboratory_id,lo.id)=(a.laboratory_id,a.loss_id) WHERE a.laboratory_id=$1
    GROUP BY lo.id,lo.number,lo.quantity
    HAVING sum(a.quantity)<>lo.quantity OR bool_or(NOT EXISTS(SELECT 1 FROM inventory_consumptions_net n WHERE n.laboratory_id=$1 AND n.open_unit_id=lo.open_unit_id
      AND n.work_id=a.work_id))`],
  // D15 (051): lo recibido de cada línea de OC es lo que siguen diciendo sus recepciones (recibido − corregido), y el estado de
  // la OC lo refleja (una cerrada conserva su cierre).
  ['OC_RECIBIDO', 'Lo recibido de cada línea de OC es la suma neta de sus recepciones y el estado de la OC lo refleja', `
    SELECT ${folio('OC', 'o.number')}||' línea '||l.line||': recibido '||l.received_qty::text||', recepciones '||coalesce(x.q,0)::text AS ref,o.id AS purchase_order_id
    FROM inventory_purchase_order_lines l JOIN inventory_purchase_orders o ON (o.laboratory_id,o.id)=(l.laboratory_id,l.purchase_order_id)
    LEFT JOIN LATERAL (SELECT sum(rl.quantity) AS q FROM inventory_purchase_receipt_lines_net rl WHERE rl.laboratory_id=l.laboratory_id
      AND rl.purchase_order_id=l.purchase_order_id AND rl.po_line=l.line) x ON true
    WHERE l.laboratory_id=$1 AND l.received_qty<>coalesce(x.q,0)
    UNION ALL
    SELECT ${folio('OC', 'o.number')}||': '||o.status||' con lo recibido de sus líneas' AS ref,o.id FROM inventory_purchase_orders o
    WHERE o.laboratory_id=$1 AND o.status IN ('enviada','parcial','recibida') AND o.status<>(SELECT CASE WHEN bool_and(l.received_qty>=l.quantity) THEN 'recibida'
      WHEN bool_or(l.received_qty>0) THEN 'parcial' ELSE 'enviada' END FROM inventory_purchase_order_lines l WHERE l.laboratory_id=o.laboratory_id AND l.purchase_order_id=o.id)`],
  ['OC_APROBACION', 'Toda OC enviada tiene aprobación vigente o no la requería, y una aprobación ampara su contenido actual', `
    SELECT ${folio('OC', 'o.number')}||' ('||o.status||', aprobación '||o.approval_status||')' AS ref,o.id AS purchase_order_id FROM inventory_purchase_orders o
    WHERE o.laboratory_id=$1 AND ((o.sent_at IS NOT NULL AND o.approval_status NOT IN ('aprobada','no_requerida'))
        OR (o.approval_status='aprobada' AND o.approval_fingerprint IS DISTINCT FROM inventory_purchase_order_fingerprint(o.laboratory_id,o.id)))`],
  // Diferencias entre lo estimado y lo consumido (D20, migración 045), en la versión vigente de cada trabajo.
  ['CONSUMO_SUPERIOR_SIN_MOTIVO', 'Todo lo consumido por encima del estimado tiene su motivo del catálogo', {grupo: 'LINEA_D20'}],
  // Solo pueden fallar las líneas con una diferencia aceptada en la versión vigente: sin ella lo aceptado es 0, la cobertura
  // duplicada (≤ lo aceptado) también y la constancia nunca es negativa (CHECK de 045). Las demás no se evalúan (H-09).
  ['COBERTURA_DUPLICADA_SIN_CONSTANCIA', 'Lo aceptado que un consumo posterior cubrió quedó con la constancia de quien consumió', `
    WITH l AS (SELECT co.work_id,co.sku_id,sum(co.covered_accepted_quantity) AS constancia FROM inventory_consumptions co
      JOIN works w ON (w.laboratory_id,w.id)=(co.laboratory_id,co.work_id) WHERE co.laboratory_id=$1 AND co.work_revision=w.work_revision
        AND EXISTS(SELECT 1 FROM inventory_demand_differences d WHERE d.laboratory_id=co.laboratory_id AND d.work_id=co.work_id AND d.sku_id=co.sku_id
          AND d.status='aceptada' AND d.work_revision=w.work_revision AND NOT EXISTS(SELECT 1 FROM inventory_difference_reviews v WHERE v.laboratory_id=d.laboratory_id AND v.difference_id=d.id AND v.outcome='revocada'))
      GROUP BY co.work_id,co.sku_id)
    SELECT ${trabajo('(SELECT w.order_id FROM works w WHERE w.laboratory_id=$1 AND w.id=l.work_id)', 'l.work_id', 'l.sku_id')}||': cobertura duplicada '||ml.duplicated::text
      ||', con constancia '||l.constancia::text AS ref,l.work_id,l.sku_id
    FROM l CROSS JOIN LATERAL inventory_material_line($1,l.work_id,l.sku_id) ml WHERE ml.duplicated>l.constancia`],
  // D25 (272): solo las que siguen «por revisar»: su cobertura duplicada supera la que ratificó alguna de sus diferencias vigentes.
  ['COBERTURA_DUPLICADA', 'Diferencias aceptadas que un consumo posterior contradijo y nadie ha ratificado ni revocado (D25)', `
    SELECT ${trabajo('min(d.order_id::text)::uuid', 'd.work_id', 'd.sku_id')}||': aceptado '||sum(d.quantity)::text||', cubierto después '||max(ml.duplicated)::text AS ref,
      d.work_id,d.sku_id
    FROM inventory_demand_differences d JOIN works w ON (w.laboratory_id,w.id)=(d.laboratory_id,d.work_id)
    CROSS JOIN LATERAL inventory_material_line($1,d.work_id,d.sku_id) ml
    WHERE d.laboratory_id=$1 AND d.status='aceptada' AND d.work_revision=w.work_revision AND NOT EXISTS(SELECT 1 FROM inventory_difference_reviews v WHERE v.laboratory_id=d.laboratory_id AND v.difference_id=d.id AND v.outcome='revocada') AND ml.duplicated>0
      AND ml.duplicated>coalesce((SELECT max(v.duplicated) FROM inventory_difference_reviews v WHERE v.laboratory_id=d.laboratory_id AND v.difference_id=d.id
        AND v.outcome='ratificada'),0)
    GROUP BY d.work_id,d.sku_id`, 'aviso'],
  ['DIFERENCIA_EXCEDE_ESTIMADO', 'Lo aceptado de una línea nunca supera su estimado', `
    SELECT ${trabajo('min(d.order_id::text)::uuid', 'd.work_id', 'd.sku_id')}||': aceptado '||sum(d.quantity)::text AS ref,d.work_id,d.sku_id
    FROM inventory_demand_differences d JOIN works w ON (w.laboratory_id,w.id)=(d.laboratory_id,d.work_id)
    WHERE d.laboratory_id=$1 AND d.status='aceptada' AND d.work_revision=w.work_revision AND NOT EXISTS(SELECT 1 FROM inventory_difference_reviews v WHERE v.laboratory_id=d.laboratory_id AND v.difference_id=d.id AND v.outcome='revocada') GROUP BY d.work_id,d.sku_id
    HAVING sum(d.quantity)>inventory_estimated_quantity($1,d.work_id,d.sku_id)`],
  ['DIFERENCIA_RESERVA_ABIERTA', 'Una línea cerrada por una diferencia aceptada no conserva reserva abierta (se libera la que sobra)', `
    SELECT ${trabajo('r.order_id', 'r.work_id', 'r.sku_id')}||': '||r.status AS ref,r.id AS reservation_id FROM stock_reservations r
    WHERE r.laboratory_id=$1 AND r.status IN ('reservada','faltante')
      AND EXISTS(SELECT 1 FROM inventory_demand_differences d JOIN works w ON (w.laboratory_id,w.id)=(d.laboratory_id,d.work_id)
        WHERE d.laboratory_id=r.laboratory_id AND d.work_id=r.work_id AND d.sku_id=r.sku_id AND d.status='aceptada' AND d.work_revision=w.work_revision AND NOT EXISTS(SELECT 1 FROM inventory_difference_reviews v WHERE v.laboratory_id=d.laboratory_id AND v.difference_id=d.id AND v.outcome='revocada'))
      AND (SELECT ml.pending=0 FROM inventory_material_line($1,r.work_id,r.sku_id) ml)`],
  ['OPERACION_SIN_BITACORA', 'Cada operación confirmada de un comando de Inventarios dejó su entrada en la bitácora', `
    SELECT o.command||' · '||${fecha('o.created_at')} AS ref,o.operation_id,o.actor_id FROM operations o
    WHERE o.laboratory_id=$1 AND o.status='confirmed' AND o.command=ANY($2::text[]) AND (o.result->>'semilla') IS DISTINCT FROM 'true'
      AND NOT EXISTS(SELECT 1 FROM audit_entries a WHERE a.laboratory_id=o.laboratory_id AND a.operation_id=o.operation_id AND a.actor_id=o.actor_id)`],
  ['EVENTOS_PENDIENTES', 'Eventos orden_enviada aún sin procesar por Inventarios', `
    SELECT coalesce((SELECT oa.folio FROM order_admin oa WHERE oa.laboratory_id=$1 AND oa.order_id=e.order_id),'?')||' · '||${fecha('e.created_at')}
      ||CASE WHEN e.quarantined_at IS NOT NULL THEN ' (en cuarentena)' ELSE '' END AS ref,e.id AS event_id
    FROM business_events e WHERE e.laboratory_id=$1 AND e.type='orden_enviada' AND e.published_at IS NULL`, 'aviso'],
  ['SOBRANTE_ENTREGADO', 'Material asignado a trabajos ya entregados (Almacén debe resolverlo)', `
    SELECT ${entrega('k')}||': '||k.assigned::text||' '||k.unit AS ref,k.delivery_movement_id,k.work_id FROM inventory_delivery_custody k
    WHERE k.laboratory_id=$1 AND k.assigned>0
      AND NOT EXISTS(SELECT 1 FROM production_units pu WHERE pu.laboratory_id=k.laboratory_id AND pu.work_id=k.work_id AND pu.status<>'entregada')
      AND EXISTS(SELECT 1 FROM production_units pu WHERE pu.laboratory_id=k.laboratory_id AND pu.work_id=k.work_id)`, 'aviso'],
];

// Comprobaciones que comparten un cálculo caro (H-09): la línea de material D20 (inventory_material_line: estimado, satisfecho,
// aceptado) se evalúa UNA vez por trabajo y artículo para las dos comprobaciones que la necesitan sobre toda la historia, en
// lugar de una vez en cada una. Cada fila lleva el código de su comprobación y los campos de sus ejemplos.
//  · TRABAJO_ENTREGADO: reservas vigentes de trabajos con todas sus UP entregadas, pendientes o sin la demanda satisfecha
//    (pendiente de la línea = 0; la misma definición que RESERVA_SATISFECHA_SQL de dominio/inventarios.js, que la prueba
//    lecturas-historia compara);
//  · CONSUMO_SUPERIOR_SIN_MOTIVO: líneas con consumo en la versión vigente cuyo exceso supera lo registrado con motivo.
const GRUPOS = {
  LINEA_D20: {
    campos: {TRABAJO_ENTREGADO: ['reservation_id', 'work_id'], CONSUMO_SUPERIOR_SIN_MOTIVO: ['work_id', 'sku_id']},
    proyectado: `WITH candidatas AS (
      SELECT sr.* FROM stock_reservations sr WHERE sr.laboratory_id=$1 AND sr.status IN ('reservada','faltante')
      UNION ALL SELECT sr.* FROM health_material_facts l JOIN stock_reservations sr
        ON (sr.laboratory_id,sr.work_id,sr.sku_id)=(l.laboratory_id,l.work_id,l.sku_id)
        WHERE l.laboratory_id=$1 AND l.pending<>0 AND sr.status NOT IN ('cancelada','reservada','faltante'))
    SELECT 'TRABAJO_ENTREGADO' AS codigo,${trabajo('e.order_id','e.work_id','e.sku_id')}||': '||e.status AS ref,
      e.id AS reservation_id,e.work_id,NULL::uuid AS sku_id FROM candidatas e
      WHERE EXISTS(SELECT 1 FROM production_units p WHERE p.laboratory_id=$1 AND p.work_id=e.work_id)
        AND NOT EXISTS(SELECT 1 FROM production_units p WHERE p.laboratory_id=$1 AND p.work_id=e.work_id AND p.status<>'entregada')
    UNION ALL SELECT 'CONSUMO_SUPERIOR_SIN_MOTIVO',${trabajo('(SELECT w.order_id FROM works w WHERE w.laboratory_id=$1 AND w.id=l.work_id)','l.work_id','l.sku_id')}
      ||': excede '||l.excess::text||', con motivo '||l.motivated::text,NULL::uuid,l.work_id,l.sku_id FROM health_material_facts l
      WHERE l.laboratory_id=$1 AND l.has_consumption AND NOT l.open_unit AND l.excess>l.motivated`,
    sql: `WITH w AS MATERIALIZED (SELECT id,work_revision FROM works WHERE laboratory_id=$1),
 unidades AS (SELECT work_id,bool_and(status='entregada') AS entregado FROM production_units WHERE laboratory_id=$1 GROUP BY work_id),
 entregadas AS (SELECT sr.order_id,sr.work_id,sr.sku_id,sr.id,sr.status FROM stock_reservations sr JOIN unidades u ON u.work_id=sr.work_id AND u.entregado
   WHERE sr.laboratory_id=$1 AND sr.status<>'cancelada'),
 consumos AS MATERIALIZED (SELECT co.work_id,co.sku_id,co.quantity,co.excess_quantity,co.open_unit_id FROM inventory_consumptions_net_bulk($1) co
   JOIN w ON w.id=co.work_id AND w.work_revision=co.work_revision),
 consumidas AS (SELECT work_id,sku_id,sum(excess_quantity) AS motivado FROM consumos GROUP BY work_id,sku_id),
 b AS (SELECT work_id,sku_id,coalesce(sum(e),0)::numeric(14,4) AS estimado,coalesce(sum(r),0)::numeric(14,4) AS consumido,
   coalesce(sum(a),0)::numeric(14,4) AS aceptado,bool_or(o) AS abierta FROM (
     SELECT l.work_id,l.sku_id,l.quantity AS e,NULL::numeric AS r,NULL::numeric AS a,false AS o FROM inventory_work_demand_current_lines l
       JOIN w ON w.id=l.work_id WHERE l.laboratory_id=$1 AND l.sku_id IS NOT NULL
     UNION ALL SELECT work_id,sku_id,NULL,quantity,NULL,open_unit_id IS NOT NULL AND quantity>0 FROM consumos
     UNION ALL SELECT n.work_id,n.sku_id,NULL,-n.quantity,NULL,false FROM inventory_consumption_inutilizations n
       JOIN w ON w.id=n.work_id AND w.work_revision=n.work_revision WHERE n.laboratory_id=$1
     UNION ALL SELECT n.work_id,n.sku_id,NULL,NULL,n.quantity,false FROM inventory_demand_differences n
       JOIN w ON w.id=n.work_id AND w.work_revision=n.work_revision WHERE n.laboratory_id=$1 AND n.status='aceptada' AND NOT EXISTS(SELECT 1 FROM inventory_difference_reviews v WHERE v.laboratory_id=n.laboratory_id AND v.difference_id=n.id AND v.outcome='revocada')
   ) k GROUP BY work_id,sku_id),
 lineas AS (SELECT work_id,sku_id,CASE WHEN abierta THEN 0 ELSE greatest(0,estimado-consumido-aceptado) END AS pending,
   CASE WHEN abierta THEN 0 ELSE greatest(0,consumido-estimado) END AS excess,abierta AS open_unit FROM b)
    SELECT 'TRABAJO_ENTREGADO' AS codigo,${trabajo('e.order_id', 'e.work_id', 'e.sku_id')}||': '||e.status AS ref,e.id AS reservation_id,e.work_id,NULL::uuid AS sku_id
    FROM entregadas e LEFT JOIN lineas l ON (l.work_id,l.sku_id)=(e.work_id,e.sku_id) WHERE e.status IN ('reservada','faltante') OR NOT (coalesce(l.pending,0)=0)
    UNION ALL
    SELECT 'CONSUMO_SUPERIOR_SIN_MOTIVO',${trabajo('(SELECT w.order_id FROM works w WHERE w.laboratory_id=$1 AND w.id=c.work_id)', 'c.work_id', 'c.sku_id')}
      ||': excede '||l.excess::text||', con motivo '||c.motivado::text,NULL::uuid,c.work_id,c.sku_id
    FROM consumidas c JOIN lineas l ON (l.work_id,l.sku_id)=(c.work_id,c.sku_id) WHERE NOT l.open_unit AND l.excess>c.motivado`,
  },
};

// Costos congelados (042): se comprueban cuando ya están congelados (al confirmar la transacción de cada movimiento).
const CHECKS_COSTOS = [
  ['COSTO_CONGELADO', 'Cada movimiento tiene su costo congelado', `
    SELECT ${posicion('m.sku_id', 'm.lot_id', 'm.warehouse_id')}||' · '||m.movement_type||' · '||${fecha('m.created_at')} AS ref,m.id AS movement_id
    FROM stock_movements m LEFT JOIN inventory_movement_cost_snapshots s ON (s.laboratory_id,s.movement_id)=(m.laboratory_id,m.id)
    WHERE m.laboratory_id=$1 AND s.movement_id IS NULL`],
  ['COSTO_COMPRA', 'Lo recibido con documento de compra vale el costo de ese documento', `
    SELECT ${folio('OC', 'po.number')}||' · '||${posicion('rl.sku_id', 'rl.lot_id', 'm.warehouse_id')} AS ref,rl.movement_id
    FROM inventory_purchase_receipt_lines rl JOIN inventory_movement_cost_snapshots s ON (s.laboratory_id,s.movement_id)=(rl.laboratory_id,rl.movement_id)
    JOIN inventory_purchase_orders po ON (po.laboratory_id,po.id)=(rl.laboratory_id,rl.purchase_order_id)
    JOIN stock_movements m ON (m.laboratory_id,m.id)=(rl.laboratory_id,rl.movement_id)
    WHERE rl.laboratory_id=$1 AND (s.cost_promedio<>round(rl.unit_cost,4) OR s.source_promedio<>'compra')`],
  ['COSTO_HEREDADO', 'Lo devuelto vuelve al costo de la entrega de la que sale (desconocido si la entrega no lo tenía)', `
    SELECT ${posicion('m.sku_id', 'm.lot_id', 'm.warehouse_id')}||' · '||${fecha('m.created_at')} AS ref,m.id AS movement_id
    FROM stock_movements m JOIN inventory_movement_cost_snapshots s ON (s.laboratory_id,s.movement_id)=(m.laboratory_id,m.id)
    JOIN LATERAL (SELECT coalesce((SELECT r.delivery_movement_id FROM inventory_delivery_returns r WHERE r.laboratory_id=m.laboratory_id AND r.movement_id=m.id),
      (SELECT e.delivery_movement_id FROM inventory_custody_entries e WHERE e.laboratory_id=m.laboratory_id AND e.movement_id=m.id)) AS entrega) x ON true
    JOIN inventory_movement_cost_snapshots d ON (d.laboratory_id,d.movement_id)=(m.laboratory_id,x.entrega)
    WHERE m.laboratory_id=$1 AND m.movement_type='devolucion'
      AND (s.cost_promedio IS DISTINCT FROM d.cost_promedio OR s.source_promedio<>CASE WHEN d.cost_promedio IS NULL THEN 'sin_costo' ELSE 'entrega' END)`],
  // D17: una línea de carga inicial con costo entra a ese costo (procedencia «carga_inicial»).
  ['COSTO_CARGA_INICIAL', 'La carga inicial con costo entra a su costo explícito (lo desconocido sigue la regla general, nunca cero)', `
    SELECT ${posicion('m.sku_id', 'm.lot_id', 'm.warehouse_id')}||' · '||${fecha('m.created_at')} AS ref,m.id AS movement_id
    FROM inventory_initial_load_lines il JOIN inventory_movement_cost_snapshots s ON (s.laboratory_id,s.movement_id)=(il.laboratory_id,il.movement_id)
    JOIN stock_movements m ON (m.laboratory_id,m.id)=(il.laboratory_id,il.movement_id)
    WHERE il.laboratory_id=$1 AND il.unit_cost IS NOT NULL AND (s.cost_promedio<>round(il.unit_cost,4) OR s.source_promedio<>'carga_inicial')`],
  // D15: el contramovimiento de una corrección toma el costo del movimiento que deshace.
  ['COSTO_CORRECCION', 'La corrección de una captura deshace la cantidad al costo con que entró o salió', `
    SELECT ${posicion('m.sku_id', 'm.lot_id', 'm.warehouse_id')}||' · '||${fecha('m.created_at')} AS ref,m.id AS movement_id
    FROM inventory_capture_corrections cc
    JOIN LATERAL (VALUES (cc.out_movement_id,cc.reversed_entry_movement_id),(cc.in_movement_id,cc.reversed_exit_movement_id)) x(leg,original) ON x.leg IS NOT NULL
    JOIN stock_movements m ON (m.laboratory_id,m.id)=(cc.laboratory_id,x.leg)
    JOIN inventory_movement_cost_snapshots s ON (s.laboratory_id,s.movement_id)=(cc.laboratory_id,x.leg)
    JOIN inventory_movement_cost_snapshots o ON (o.laboratory_id,o.movement_id)=(cc.laboratory_id,x.original)
    WHERE cc.laboratory_id=$1 AND (s.cost_promedio IS DISTINCT FROM o.cost_promedio
      OR s.source_promedio<>CASE WHEN o.cost_promedio IS NULL THEN 'sin_costo' ELSE 'correccion' END)`],
  ['COSTO_PROMEDIO_CANTIDAD', 'La cantidad con que corre el promedio de cada artículo es su existencia total', `
    SELECT (SELECT s.code FROM skus s WHERE s.laboratory_id=$1 AND s.id=r.sku_id)||': promedio con '||r.qty::text||', existencia '||coalesce(m.q,0)::text AS ref,r.sku_id
    FROM inventory_cost_running r LEFT JOIN (SELECT sku_id,sum(quantity) AS q FROM stock_movements WHERE laboratory_id=$1 GROUP BY 1) m ON m.sku_id=r.sku_id
    WHERE r.laboratory_id=$1 AND r.qty<>coalesce(m.q,0)`],
  ['COSTO_CARGOS', 'Un cargo de material solo queda sin costo si su movimiento de origen no lo tiene (lo desconocido nunca vale cero)', `
    SELECT ${trabajo('ch.order_id', 'ch.work_id', 'ch.sku_id')}||' · '||ch.kind AS ref,ch.movement_id,ch.delivery_movement_id
    FROM inventory_material_charges($1,'promedio_ponderado',NULL) ch
    JOIN inventory_movement_cost_snapshots s ON (s.laboratory_id,s.movement_id)=($1,coalesce(ch.movement_id,ch.delivery_movement_id))
    WHERE ch.unit_cost IS DISTINCT FROM s.cost_promedio`],
  ['COSTO_ORDEN', 'El promedio se calculó en el orden en que ocurrieron los movimientos de cada artículo', `
    SELECT (SELECT sk.code FROM skus sk WHERE sk.laboratory_id=$1 AND sk.id=x.sku_id)||' · '||${fecha('x.created_at')} AS ref,x.movement_id
    FROM (SELECT s.movement_id,s.sku_id,m.created_at,lag(m.created_at) OVER (PARTITION BY s.sku_id ORDER BY s.seq) AS anterior
      FROM inventory_movement_cost_snapshots s JOIN stock_movements m ON (m.laboratory_id,m.id)=(s.laboratory_id,s.movement_id) WHERE s.laboratory_id=$1) x
    WHERE x.created_at<x.anterior`, 'aviso'],
];

export async function auditarInventario(c, config, {costos = true,lecturasConcurrentes=false,avisos=null} = {}) {
  const trazar=process.env.P7_PHASE_TRACE==='1';
  const inicio=trazar?process.hrtime.bigint():null;
  const ms=desde=>Math.round(Number(process.hrtime.bigint()-desde)/1e3)/1e3;
  const mediciones=trazar?[]:null,gruposMedidos=trazar?[]:null;
  const consultar=async (registro,campo,sql,params)=>{
    if(!trazar)return c.query(sql,params);
    const desde=process.hrtime.bigint();
    try{
      if(!c.queryMeasured)return await c.query(sql,params);
      return await c.queryMeasured(sql,params,tiempos=>{
        const prefijo=campo.replace(/query_wall_ms$/,'');
        registro[`${prefijo}queue_wait_ms`]=tiempos.queue_wait_ms;
        registro[`${prefijo}client_roundtrip_ms`]=tiempos.client_roundtrip_ms;
        if(tiempos.lane!==undefined)registro[`${prefijo}lane`]=tiempos.lane;
      });
    }
    finally{registro[campo]=ms(desde);}
  };
  const comprobaciones=[...CHECKS,...(costos?CHECKS_COSTOS:[])];
  const conocidos=new Set(comprobaciones.filter(x=>x[3]==='aviso').map(x=>x[0]));
  if(avisos!==null&&(!Array.isArray(avisos)||avisos.some(code=>!conocidos.has(code))))throw new TypeError('Selección interna de avisos inválida');
  // Por defecto la auditoría sigue completa. Salud pide únicamente los avisos
  // que presenta; los errores siempre se evalúan, incluso con avisos vacíos.
  const seleccion=avisos===null?null:new Set(avisos);
  if(!lecturasConcurrentes)c=crearColaConsultas(c);
  const grupos = new Map();
  const estadoMedido=trazar?{}:null;
  const estado=(await consultar(estadoMedido,'query_wall_ms',
    'SELECT public.health_custody_valid($1) AS custodia,public.health_material_valid($1) AS material',[config.labId])).rows[0];
  const tareas=comprobaciones.filter(([code,,,level='error'])=>level!=='aviso'||seleccion===null||seleccion.has(code)).map(async([code,description,sql,level='error'])=>{
    const registro=trazar?{code}:null,desde=trazar?process.hrtime.bigint():null;
    if(trazar)mediciones.push(registro);
    try {
      if (sql.grupo) {
        // Las filas del grupo se calculan una vez (las 5 primeras de cada comprobación y su total) y se reparten por código.
        if (!grupos.has(sql.grupo)) {
          const grupoMedido=trazar?{code:sql.grupo}:null;
          if(trazar)gruposMedidos.push(grupoMedido);
          grupos.set(sql.grupo, consultar(grupoMedido,'query_wall_ms',`SELECT * FROM (SELECT g.*,count(*) OVER (PARTITION BY g.codigo)::int AS total,
            row_number() OVER (PARTITION BY g.codigo) AS n FROM (${estado.material?GRUPOS[sql.grupo].proyectado:GRUPOS[sql.grupo].sql}) g) x WHERE x.n<=5`, [config.labId]).then(r=>r.rows));
        }
        const rows = (await grupos.get(sql.grupo)).filter(r => r.codigo === code);
        const campos = GRUPOS[sql.grupo].campos[code];
        return {code, description, level, failures: rows[0]?.total ?? 0,
          examples: rows.map(r => Object.fromEntries([['ref', r.ref], ...campos.map(k => [k, r[k]])]))};
      }
      const consulta=estado.custodia?sql
        .replaceAll('public.health_custody_delivery_ledger($1)','(SELECT f.id AS delivery_movement_id,f.* FROM public.health_custody_delivery f WHERE f.laboratory_id=$1) facts')
        .replaceAll('public.health_custody_consumption_ledger($1)','(SELECT id AS consumption_id,quantity AS q FROM public.health_custody_consumption WHERE laboratory_id=$1) facts'):sql;
      const params = code === 'OPERACION_SIN_BITACORA' ? [config.labId, [...COMANDOS_INVENTARIO]] : [config.labId];
      // Contar sin referencias permite podar las búsquedas de folio, trabajo y SKU.
      // Solo los ejemplos necesitan esas búsquedas. El llamador de producción mantiene
      // ambas consultas en la misma transacción REPEATABLE READ READ ONLY.
      const total=(await consultar(registro,'count_query_wall_ms',`SELECT count(*)::int AS total FROM (${consulta}) q`,params)).rows[0].total;
      const rows=total?(await consultar(registro,'examples_query_wall_ms',`SELECT * FROM (${consulta}) q LIMIT 5`,params)).rows:[];
      return {code, description, level, failures: total, examples: rows};
    } finally {if(trazar)registro.elapsed_ms=ms(desde);}
  });
  // Esperar TODAS incluso ante un error: ninguna consulta puede quedar viva
  // después de ROLLBACK/release. Promise.allSettled conserva el orden original.
  const terminadas=await Promise.allSettled(tareas),fallida=terminadas.find(x=>x.status==='rejected');
  if(trazar){
    try{console.info(JSON.stringify({event:'p7_inventory_audit_trace',scope:'producer',ms:ms(inicio),
      lanes:lecturasConcurrentes?2:1,projected_material:Boolean(estado.material),projected_custody:Boolean(estado.custodia),
      validity_query_wall_ms:estadoMedido.query_wall_ms,groups:gruposMedidos,checks:mediciones}));}
    catch{/* La traza no cambia el resultado de la auditoría. */}
  }
  if(fallida)throw fallida.reason;
  const checks=terminadas.map(x=>x.value);
  return {ok: checks.every(x => x.level !== 'error' || x.failures === 0), checks};
}
