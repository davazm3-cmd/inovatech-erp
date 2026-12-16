import {almacenPredeterminado} from '../almacen.js';
import {randomUUID} from 'node:crypto';
import {currentSettings, fail, audit, notify} from '../comun.js';
import {demandSnapshot} from '../inventory.js';
import {MODULO, bloquearClaves, calcula, compara, folio, fechaLaboratorio} from './inventarios.js';
import {excesoDeConsumo, motivoDeExceso, constanciaDeCobertura, lineaDemanda, aplicarCierre, requisitosAplicables, CAUSAS, RAZONES_REVISION} from './diferencias.js';
import {fechaDiaTexto} from '../../../../shared/fechas-texto.js';

// Custodia de producción (migraciones 040 y 041; decisiones de David del 2026-10-04, docs/ERP-PENDIENTES.md §9–§11). El
// surtido entrega el material al trabajo: una custodia por entrega (movimiento 'surtido') cuyas cantidades se reparten en
// estados que siempre suman lo entregado; cada cambio deja una entrada en la bitácora y la base lo comprueba al confirmar.
// Orden de bloqueo común al surtido, el consumo, la corrección, la resolución, la devolución y la evaluación:
//   trabajos → devoluciones → custodias (por entrega) → coberturas → claves de inventario → reservas.

export const ALCANCE_CRITERIO = 'inventario.reutilizacion';
const BUCKETS = ['assigned', 'pending', 'in_return', 'returned', 'consumed', 'lost', 'rejected', 'written_off'];
export const COLUMNAS_CUSTODIA = `delivery_movement_id,order_id,work_id,sku_id,lot_id,warehouse_id,unit,revision::text AS revision,
  ${BUCKETS.map(b => `${b}::text AS ${b}`).join(',')},delivered::text AS delivered`;

// Criterio de reutilización aplicable a un artículo: el del artículo y, si no hay, el de su categoría. Los criterios y
// métodos de medición los define el laboratorio por material o familia; sin criterio aplicable, null.
export async function criterioAplicable(c, config, skuId) {
  const ajuste = await currentSettings(c, config, ALCANCE_CRITERIO);
  if (!ajuste) return null;
  const art = (await c.query(`SELECT s.code,p.category_code FROM skus s LEFT JOIN inventory_sku_profiles p ON (p.laboratory_id,p.sku_id)=(s.laboratory_id,s.id)
    WHERE s.laboratory_id=$1 AND s.id=$2`, [config.labId, skuId])).rows[0];
  if (!art) return null;
  const lista = ajuste.payload?.criterios ?? [];
  const hit = lista.find(x => x.articulo === art.code) ?? (art.category_code ? lista.find(x => x.categoria === art.category_code) : undefined);
  if (!hit) return null;
  return {settings_revision: ajuste.revision, alcance: hit.articulo ? 'articulo' : 'categoria', codigo: hit.articulo ?? hit.categoria, criterio: hit.criterio,
    requiere_evaluacion: hit.requiere_evaluacion, metodo_medicion: hit.metodo_medicion};
}

// Medición (041): cantidad medida en la unidad de existencia del artículo o en su presentación de compra (conversión fija del
// catálogo), con método y responsable. Sin conversión fija, o si el criterio del material marca su método como aún no
// soportado, no se inventa una cantidad: la recepción queda «sin cuantificar». Devuelve la cantidad en la unidad de existencia.
export const METODOS_MEDICION = ['conteo', 'pesaje', 'volumen'];
export async function medir(c, config, skuId, medicion, criterio) {
  if (criterio?.metodo_medicion === 'no_soportado') {
    fail(409, 'METODO_NO_SOPORTADO', `el criterio de este material indica un método de medición aún no soportado: regístralo como «sin cuantificar»`);
  }
  if (criterio && criterio.metodo_medicion !== medicion.method) {
    fail(422, 'METODO_DISTINTO', `el criterio de este material pide medir por ${criterio.metodo_medicion}`);
  }
  const s = (await c.query(`SELECT s.unit,p.purchase_unit,p.purchase_factor::text AS purchase_factor FROM skus s
    LEFT JOIN inventory_sku_profiles p ON (p.laboratory_id,p.sku_id)=(s.laboratory_id,s.id) WHERE s.laboratory_id=$1 AND s.id=$2`, [config.labId, skuId])).rows[0];
  const factor = medicion.unit === s.unit ? '1' : (s.purchase_unit && medicion.unit === s.purchase_unit ? s.purchase_factor : null);
  if (!factor) {
    fail(422, 'UNIDAD_SIN_CONVERSION', `«${medicion.unit}» no tiene conversión fija a ${s.unit}: mide en ${s.unit}${s.purchase_unit ? ` o en ${s.purchase_unit}` : ''}, o registra como «sin cuantificar»`);
  }
  const cantidad = await calcula(c, 'round($1::numeric*$2::numeric,4)::numeric(14,4)', [medicion.quantity, factor]);
  if (!(await compara(c, cantidad, '>', '0'))) fail(422, 'DATOS_INVALIDOS', 'la medición convertida es cero');
  return {quantity: cantidad, measured_quantity: medicion.quantity, unit: medicion.unit, factor, method: medicion.method};
}
// Responsable de la medición: un usuario activo del laboratorio (por omisión, quien registra).
export async function responsable(c, config, userId, auth) {
  const id = userId ?? auth.user_id;
  const u = (await c.query('SELECT id,display_name FROM users WHERE laboratory_id=$1 AND id=$2 AND active', [config.labId, id])).rows[0];
  if (!u) fail(422, 'DATOS_INVALIDOS', 'el responsable de la medición no es un usuario activo');
  return u;
}
// Conversiones fijas de un artículo para medir (unidad de existencia y presentación de compra).
export const UNIDADES_SQL = `SELECT s.id AS sku_id,s.unit,p.purchase_unit,p.purchase_factor::text AS purchase_factor,p.yield_per_unit::text AS yield_per_unit,p.yield_label
  FROM skus s LEFT JOIN inventory_sku_profiles p ON (p.laboratory_id,p.sku_id)=(s.laboratory_id,s.id) WHERE s.laboratory_id=$1 AND s.id=ANY($2::uuid[])`;

// Custodias de las entregas de unos trabajos (nacen con cada surtido), bloqueadas en el orden común.
export async function bloquearCustodias(c, config, workIds) {
  if (!workIds.length) return [];
  return (await c.query(`SELECT ${COLUMNAS_CUSTODIA} FROM inventory_delivery_custody WHERE laboratory_id=$1 AND work_id=ANY($2::uuid[])
    ORDER BY delivery_movement_id FOR UPDATE`, [config.labId, workIds])).rows;
}

// Cambia los estados de una custodia (deltas como texto numérico) y devuelve la fila. Las restricciones de la tabla
// impiden cantidades negativas y exigen que los estados sigan sumando lo entregado.
export async function moverCustodia(c, config, delivery, deltas) {
  const v = BUCKETS.map(b => deltas[b] ?? '0');
  return (await c.query(`UPDATE inventory_delivery_custody SET assigned=assigned+$3::numeric,pending=pending+$4::numeric,in_return=in_return+$5::numeric,
      returned=returned+$6::numeric,consumed=consumed+$7::numeric,lost=lost+$8::numeric,rejected=rejected+$9::numeric,written_off=written_off+$10::numeric,
      revision=revision+1,updated_at=clock_timestamp()
    WHERE laboratory_id=$1 AND delivery_movement_id=$2 RETURNING ${COLUMNAS_CUSTODIA}`, [config.labId, delivery, ...v])).rows[0];
}

// Entrada de la bitácora de custodia (append-only). Devuelve su folio.
// `source`: de dónde sale un consumo, una pérdida, una devolución registrada o un no apto: 'asignado' (con el trabajo) o
// 'pendiente' (por resolver tras corregir o retirar el trabajo). `movementId`: el movimiento de una devolución por UP.
// `target`: a dónde vuelve un consumo corregido (D15, 051): 'asignado' o 'pendiente'. `id`: la entrada, si el llamador la liga.
const CON_ORIGEN = ['consumido', 'perdido', 'devolucion_registrada', 'no_apto'];
export async function anotar(c, config, {delivery, kind, quantity, cause = null, workRevision = null, returnId = null, reasonCode = null, criterion = null,
  note = null, evaluationId = null, disposalId = null, consumptionId = null, movementId = null, source = 'pendiente', target = null, id = randomUUID(), auth, key}) {
  return (await c.query(`INSERT INTO inventory_custody_entries(laboratory_id,id,delivery_movement_id,kind,quantity,cause,work_revision,return_id,reason_code,criterion,note,
      evaluation_id,disposal_id,consumption_id,movement_id,source,target,created_by,operation_id)
      VALUES($1,$2,$3,$4,$5::numeric,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19) RETURNING ${folio('MC', 'number')} AS folio`,
  [config.labId, id, delivery, kind, quantity, cause, workRevision, returnId, reasonCode, criterion, note, evaluationId, disposalId, consumptionId, movementId,
    CON_ORIGEN.includes(kind) ? source : null, kind === 'consumo_corregido' ? target : null, auth.user_id, key])).rows[0].folio;
}

// Restricciones vigentes y explícitas de lotes (decisión de David del 2026-10-04: la evaluación manual no las omite y, si
// falta información indispensable, el material sigue retenido). Por lote:
// · INFORMACION_INSUFICIENTE: sin fecha de caducidad registrada; el sistema no puede juzgar su vigencia (ningún lote sin
//   caducidad es elegible para salir hacia producción);
// · LOTE_VENCIDO: vencido a la fecha del laboratorio;
// · LOTE_RETENIDO: retención activa (cuarentena, bloqueo, dañado o recall). Las de un almacén solo cuentan en los almacenes
//   indicados; las de todo el laboratorio y las de un recall, siempre.
// Devuelve una función (lote, almacenes) → [{code, detail}].
const RETENCION = {cuarentena: 'cuarentena', bloqueo: 'bloqueo', danado: 'dañado', recall: 'recall'};
export async function restriccionesDeLotes(c, config, lotIds, fecha) {
  const filas = lotIds.length ? (await c.query(`SELECT l.id,l.code,l.expires_at::text AS expires_at,(l.expires_at IS NULL) AS sin_caducidad,
      (l.expires_at IS NOT NULL AND l.expires_at<$3::date) AS vencido,
      coalesce((SELECT jsonb_agg(jsonb_build_object('kind',CASE WHEN h.recall_id IS NOT NULL THEN 'recall' ELSE h.kind END,'warehouse_id',h.warehouse_id))
        FROM inventory_lot_holds h WHERE h.laboratory_id=l.laboratory_id AND h.lot_id=l.id AND h.released_at IS NULL),'[]'::jsonb) AS holds
    FROM stock_lots l WHERE l.laboratory_id=$1 AND l.id=ANY($2::uuid[])`, [config.labId, lotIds, fecha])).rows : [];
  const por = new Map(filas.map(r => [r.id, r]));
  return (lotId, almacenes = []) => {
    const r = por.get(lotId);
    if (!r) return [];
    const out = [];
    if (r.sin_caducidad) out.push({code: 'INFORMACION_INSUFICIENTE', detail: `el lote ${r.code} no tiene fecha de caducidad registrada`});
    if (r.vencido) out.push({code: 'LOTE_VENCIDO', detail: `el lote ${r.code} venció el ${fechaDiaTexto(r.expires_at)}`});
    const holds = r.holds.filter(h => h.warehouse_id === null || h.kind === 'recall' || almacenes.includes(h.warehouse_id));
    if (holds.length) out.push({code: 'LOTE_RETENIDO', detail: `el lote ${r.code} tiene retención activa (${[...new Set(holds.map(h => RETENCION[h.kind] ?? h.kind))].join(', ')})`});
    return out;
  };
}
export async function exigirSinRestricciones(c, config, {lotId, almacenes = [], accion}) {
  const lista = (await restriccionesDeLotes(c, config, [lotId], await fechaLaboratorio(c, config)))(lotId, almacenes);
  if (lista.length) fail(409, lista[0].code, `${lista.map(x => x.detail).join('; ')}: ${accion}`);
}

// Consumo desde la custodia: registro de consumo sin movimiento de almacén (la base fija la versión del trabajo), entrada
// «consumido» con origen «asignado» y custodia asignado → consumido. La base exige que concuerden
// (inventory_custody_consumption_consistency). `k`: fila de custodia bloqueada; `up`: unidad de producción o null.
// La parte que lleve el real de la línea por encima de su estimado exige el motivo del catálogo (D20, extra.excess_reason_code);
// la que cubra lo aceptado como diferencia exige la constancia de quien consume (extra.acknowledge_accepted_difference).
export async function consumoDeCustodia(c, config, {k, quantity, up = null, extra = {}, nota, auth, key}) {
  const id = randomUUID();
  const sku = (await c.query('SELECT code,unit FROM skus WHERE laboratory_id=$1 AND id=$2', [config.labId, k.sku_id])).rows[0];
  const ex = await excesoDeConsumo(c, config, {workId: k.work_id, skuId: k.sku_id, quantity});
  const motivo = await motivoDeExceso(c, config, {exceso: ex.exceso, motivo: extra.excess_reason_code ?? null, sku, estimado: ex.estimated});
  const cubierto = await constanciaDeCobertura(c, config, {cubierto: ex.cubierto, confirmado: extra.acknowledge_accepted_difference === true, sku,
    workId: k.work_id, skuId: k.sku_id, auth});
  const numero = (await c.query(`INSERT INTO inventory_consumptions(laboratory_id,id,movement_id,delivery_movement_id,order_id,work_id,production_unit_id,sku_id,lot_id,
      warehouse_id,unit,quantity,station_id,staff_id,rework_id,note,created_by,operation_id,excess_quantity,excess_reason_code,covered_accepted_quantity)
    VALUES($1,$2,NULL,$3,$4,$5,$6,$7,$8,$9,$10,$11::numeric,$12,$13,$14,$15,$16,$17,$18::numeric,$19,$20::numeric) RETURNING ${folio('CON', 'number')} AS folio`,
  [config.labId, id, k.delivery_movement_id, k.order_id, k.work_id, up?.id ?? null, k.sku_id, k.lot_id, k.warehouse_id, k.unit, quantity, extra.station_id ?? null,
    extra.staff_id ?? null, extra.rework_id ?? null, extra.note ?? null, auth.user_id, key, motivo ? ex.exceso : '0', motivo, cubierto])).rows[0].folio;
  const entrada = await anotar(c, config, {delivery: k.delivery_movement_id, kind: 'consumido', quantity, consumptionId: id, source: 'asignado',
    note: `${numero}: ${nota}`.slice(0, 1000), auth, key});
  const fila = await moverCustodia(c, config, k.delivery_movement_id, {assigned: `-${quantity}`, consumed: quantity});
  return {consumption_id: id, folio: numero, entrada, fila, excess_quantity: motivo ? ex.exceso : '0.0000', excess_reason_code: motivo,
    covered_accepted_quantity: cubierto};
}

// Reserva lo que falta de un artículo para un trabajo vigente por la vía normal: cancela su reserva pendiente (si la hay) y
// congela en un evento orden_enviada nuevo esa parte pendiente más lo adicional; el despachador la reserva como en la captura.
export async function reservarAdicional(c, config, {orderId, workId, position, skuId, quantity, motivo, auth, key}) {
  const enCurso = (await c.query(`SELECT 1 FROM business_events e WHERE e.laboratory_id=$1 AND e.order_id=$2 AND e.type='orden_enviada' AND e.published_at IS NULL
    AND EXISTS(SELECT 1 FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(e.content->'work_ids')='array' THEN e.content->'work_ids' ELSE '[]'::jsonb END) w
      WHERE w=$3::text) LIMIT 1`, [config.labId, orderId, workId])).rowCount;
  if (enCurso) fail(409, 'DEMANDA_PENDIENTE', 'Inventarios aún no procesa la demanda de material de este trabajo; reintenta en unos segundos');
  const previa = (await c.query(`SELECT id,sku_id,warehouse_id FROM stock_reservations WHERE laboratory_id=$1 AND work_id=$2 AND sku_id=$3
    AND status IN ('reservada','faltante')`, [config.labId, workId, skuId])).rows[0];
  let total = quantity, cancelada = null;
  if (previa) {
    await bloquearClaves(c, config, [{sku_id: previa.sku_id, warehouse_id: previa.warehouse_id}]);
    const r = (await c.query(`SELECT id,status,(quantity-fulfilled)::text AS pendiente FROM stock_reservations WHERE laboratory_id=$1 AND id=$2
      AND status IN ('reservada','faltante') FOR UPDATE`, [config.labId, previa.id])).rows[0];
    if (r) {
      await c.query("UPDATE stock_reservations SET status='cancelada' WHERE laboratory_id=$1 AND id=$2", [config.labId, r.id]);
      await c.query(`INSERT INTO inventory_reservation_actions(laboratory_id,id,reservation_id,action,previous_status,reason,actor_id,operation_id)
        VALUES($1,$2,$3,'cancelada',$4,$5,$6,$7)`, [config.labId, randomUUID(), r.id, r.status, `${motivo}: se reserva de nuevo junto con el material adicional`,
        auth.user_id, key]);
      total = await calcula(c, '($1::numeric+$2::numeric)::numeric(14,4)', [r.pendiente, quantity]);
      cancelada = r.id;
    }
  }
  const w = (await c.query(`SELECT w.id AS work_id,i.category,v.catalog_item_id,v.catalog_item_version,v.quantity::text AS quantity FROM works w
    JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
    JOIN catalog_items i ON (i.laboratory_id,i.id)=(v.laboratory_id,v.catalog_item_id) WHERE w.laboratory_id=$1 AND w.id=$2`, [config.labId, workId])).rows[0];
  const [demanda] = await demandSnapshot(c, config, [w]);
  const sku = (await c.query('SELECT code,unit FROM skus WHERE laboratory_id=$1 AND id=$2', [config.labId, skuId])).rows[0];
  const receta = demanda.lines.find(l => l.sku_id === skuId);
  const linea = {sku_id: skuId, sku_code: sku.code, quantity: total, unit: sku.unit,
    ...(receta ? {per_unit: receta.per_unit, route_node: receta.route_node} : {})};
  const revisionOrden = (await c.query('SELECT revision FROM orders WHERE laboratory_id=$1 AND id=$2', [config.labId, orderId])).rows[0].revision;
  await c.query(`INSERT INTO business_events(laboratory_id,id,order_id,actor_id,operation_id,type,revision,schema_version,content)
    VALUES($1,$2,$3,$4,$5,'orden_enviada',$6,'2',$7)`, [config.labId, randomUUID(), orderId, auth.user_id, key, revisionOrden,
    {work_ids: [workId], demand: [{...demanda, lines: [linea], warnings: [], material_adicional: {motivo, quantity, reservation_cancelled: cancelada}}],
      warehouse_id: await almacenPredeterminado(c, config, {requerido: true}), contract_version: '2', origin: 'material_adicional'}]);
  return {work_id: workId, position, sku_id: skuId, sku_code: sku.code, quantity: total, additional: quantity};
}

// Necesidad de material de un trabajo por artículo (decisión del 2026-10-04: devoluciones según la demanda vigente). Sin
// duplicar nada:
//   necesidad = pendiente de la línea − asignado en custodia − cobertura provisional − reservas abiertas.
// · Pendiente de la línea (inventory_material_line, D20): estimado − consumo que la satisface − diferencias aceptadas en la
//   versión vigente. El estimado es la demanda del ÚLTIMO evento completo del trabajo (el material adicional no la cambia); el
//   consumo que la satisface es lo consumido en la versión vigente menos lo inutilizado. Pérdidas, bajas y lo consumido en una
//   versión anterior no la satisfacen. Una línea atendida por una unidad abierta no tiene pendiente (la demanda en fracción
//   de disco sigue pendiente de decisión, D7).
// Solo cantidades: el costo no interviene.
export const NECESIDAD_SQL = `WITH l AS (SELECT * FROM inventory_material_line($1,$2::uuid,$3::uuid)),
  inutil AS (SELECT coalesce(sum(i.quantity),0) AS q FROM inventory_consumption_inutilizations i JOIN works w ON (w.laboratory_id,w.id)=(i.laboratory_id,i.work_id)
    WHERE i.laboratory_id=$1 AND i.work_id=$2::uuid AND i.sku_id=$3::uuid AND i.work_revision=w.work_revision),
  custodia AS (SELECT coalesce(sum(assigned),0) AS q FROM inventory_delivery_custody WHERE laboratory_id=$1 AND work_id=$2::uuid AND sku_id=$3::uuid),
  cobertura AS (SELECT coalesce((SELECT provisional FROM inventory_work_material_coverage WHERE laboratory_id=$1 AND work_id=$2::uuid AND sku_id=$3::uuid),0) AS q),
  reservado AS (SELECT coalesce(sum(quantity-fulfilled),0) AS q FROM stock_reservations WHERE laboratory_id=$1 AND work_id=$2::uuid AND sku_id=$3::uuid
    AND status IN ('reservada','faltante'))
  SELECT l.estimated::text AS demand,l.consumed::text AS satisfied,l.accepted::text AS accepted,inutil.q::numeric(14,4)::text AS inutilized,
    l.open_unit,custodia.q::numeric(14,4)::text AS assigned,cobertura.q::numeric(14,4)::text AS coverage,reservado.q::numeric(14,4)::text AS reserved,
    greatest(0,l.pending-custodia.q-cobertura.q-reservado.q)::numeric(14,4)::text AS need
  FROM l,inutil,custodia,cobertura,reservado`;
export async function necesidadMaterial(c, config, workId, skuId) {
  return (await c.query(NECESIDAD_SQL, [config.labId, workId, skuId])).rows[0];
}
// Si el trabajo mantiene su necesidad (sustitución, pérdida, no apto o retrabajo), lo que falta se reserva por la vía normal.
// Un trabajo retirado no genera necesidad. Devuelve la reserva adicional o null.
export async function reponerNecesidad(c, config, {work, skuId, motivo, auth, key}) {
  if (work.retirado) return null;
  const n = await necesidadMaterial(c, config, work.id, skuId);
  if (!(await compara(c, n.need, '>', '0'))) return null;
  return reservarAdicional(c, config, {orderId: work.order_id, workId: work.id, position: work.position, skuId, quantity: n.need, motivo, auth, key});
}

// AUD-14 (a) (David, 2026-10-06; H-95, migración 074): devolver como excedente lo asignado a un trabajo (por la UP o al resolver lo
// asignado) registra en el mismo paso una diferencia aceptada «no fue necesario» (D20) por esa cantidad, ligada a la entrada de
// custodia de la devolución, con su bitácora. Así la reposición siguiente (una pérdida, una sustitución) no vuelve a reservar lo
// devuelto. La diferencia cierra, como mucho, lo que la línea tiene pendiente (estimado − real − aceptado): si ya no hay pendiente,
// si la línea la atendió una unidad abierta (D7) o si el trabajo está retirado, no hay nada que cerrar y no se registra. Lo devuelto
// ya se había entregado, así que la reserva abierta de la línea (lo que falta entregar) sigue haciendo falta y no se toca; solo si la
// diferencia deja la línea sin pendiente se aplican los efectos de toda diferencia aceptada que la cierra (aplicarCierre: se libera la
// reserva abierta y no queda necesidad). Se llama después de mover la custodia.
// AUD-109 (David, 2026-10-08; AUD-14 a frente a D20): con consumo registrado en la línea (> 0) la diferencia se acepta como arriba;
// con consumo cero también, salvo que el artículo tenga un requisito técnico registrado para el producto del trabajo o su criterio
// marque el material como no medible: entonces va a revisión técnica antes de cerrar, por el mismo camino de D20 (revisionPorExcedente).
export async function diferenciaPorExcedente(c, config, {work, skuId, unit, cantidad: devuelto, entryId, folioDevolucion, auth, key}) {
  if (work.retirado) return null;
  const l = await lineaDemanda(c, config, work.id, skuId);
  if (l.open_unit || !(await compara(c, l.estimated, '>', '0')) || !(await compara(c, l.pending, '>', '0'))) return null;
  // Lo que otra diferencia de la línea tiene en revisión técnica no se cierra dos veces: lo aceptado más lo que está en revisión
  // nunca supera lo pendiente.
  const enRevision = (await c.query(`SELECT coalesce(sum(d.quantity),0)::numeric(14,4)::text AS q FROM inventory_demand_differences d
    JOIN works w ON (w.laboratory_id,w.id)=(d.laboratory_id,d.work_id) WHERE d.laboratory_id=$1 AND d.work_id=$2 AND d.sku_id=$3 AND d.status='en_revision'
      AND d.work_revision=w.work_revision`, [config.labId, work.id, skuId])).rows[0].q;
  const cantidad = await calcula(c, 'least($1::numeric,$2::numeric-$3::numeric)::numeric(14,4)', [devuelto, l.pending, enRevision]);
  if (!(await compara(c, cantidad, '>', '0'))) return null;
  if (!(await compara(c, l.consumed, '>', '0'))) {
    const razones = await razonesRevisionExcedente(c, config, work.id, skuId);
    if (razones.length) return revisionPorExcedente(c, config, {work, skuId, unit, l, cantidad, enRevision, razones, entryId, folioDevolucion, auth, key});
  }
  const id = randomUUID();
  const reason = `Devolución ${folioDevolucion} por excedente: lo devuelto no fue necesario (AUD-14 a)`.slice(0, 1000);
  const fila = (await c.query(`INSERT INTO inventory_demand_differences(laboratory_id,id,order_id,work_id,sku_id,unit,cause,quantity,estimated,consumed,pending_before,
      reason,requested_by,request_operation_id,review_reasons,requirements,status,return_entry_id)
    VALUES($1,$2,$3,$4,$5,$6,'no_necesario',$7::numeric,$8::numeric,$9::numeric,$10::numeric,$11,$12,$13,'{}','[]','aceptada',$14)
    RETURNING ${folio('DIF', 'number')} AS folio,work_revision::text AS work_revision`,
  [config.labId, id, work.order_id, work.id, skuId, unit, cantidad, l.estimated, l.consumed, l.pending, reason, auth.user_id, key, entryId])).rows[0];
  const cierra = await compara(c, cantidad, '=', l.pending);
  const efectos = cierra ? await aplicarCierre(c, config, {work: {id: work.id, order_id: work.order_id, position: work.position, retirado: false}, skuId,
    folio: fila.folio, causa: 'no_necesario', auth, key}) : {liberada: null, adicional: null};
  await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'diferencia', entityId: id, action: 'diferencia_aceptada',
    data: {folio: fila.folio, work_id: work.id, work_revision: fila.work_revision, cause: 'no_necesario', quantity: cantidad, estimated: l.estimated,
      consumed: l.consumed, origen: 'devolucion_excedente', return: folioDevolucion, reservation_released: efectos.liberada,
      additional_reservation: efectos.adicional}});
  return {difference_id: id, folio: fila.folio, quantity: cantidad, status: 'aceptada'};
}

// AUD-109: razones de revisión técnica de D20, además del consumo cero, que aplican a la línea: requisito técnico registrado
// (calidad.requisitos_tecnicos, para el producto y la cantidad de la versión vigente del trabajo) o material no medible (criterio de
// reutilización con método «no_soportado»). Las mismas comprobaciones que aceptarDiferencia (modulos/inventarios/diferencias.js).
export async function razonesRevisionExcedente(c, config, workId, skuId) {
  const v = (await c.query(`SELECT v.catalog_item_id,v.quantity::text AS quantity FROM works w
    JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision) WHERE w.laboratory_id=$1 AND w.id=$2`,
  [config.labId, workId])).rows[0];
  const requisitos = await requisitosAplicables(c, config, {skuId, productId: v.catalog_item_id, workQuantity: v.quantity});
  const criterio = await criterioAplicable(c, config, skuId);
  return [...(requisitos.length ? [{razon: 'requisito_tecnico', requisitos}] : []), ...(criterio?.metodo_medicion === 'no_soportado' ? [{razon: 'no_medible'}] : [])];
}

// AUD-109: la devolución por excedente sin consumo registrado de un material con requisito técnico o no medible no cierra la línea:
// registra la diferencia «no fue necesario» en revisión técnica (consumo cero más las razones que apliquen), con sus requisitos y el
// aviso a Calidad, como una solicitud de D20; la revisión (revisarDiferencia) la confirma, y entonces cierra con los efectos de
// siempre, o no la confirma y la línea sigue pendiente. Si lo devuelto cubre todo el pendiente de la línea (y ninguna otra
// diferencia espera revisión), es como toda solicitud de D20: sin vínculo a la devolución (consta en el motivo y en la bitácora).
// AUD-118 (David, 2026-10-08; migración 077): si es parcial (lo devuelto es menos que el pendiente, o parte del pendiente ya espera
// revisión en otra diferencia), registra la diferencia por lo devuelto (lo que cabe: `cantidad`), ligada a la entrada de custodia
// de la devolución como la de AUD-14 (a), y también va a revisión técnica. Lo que sigue pendiente queda como hoy: se cierra por D20.
async function revisionPorExcedente(c, config, {work, skuId, unit, l, cantidad, enRevision, razones, entryId, folioDevolucion, auth, key}) {
  const parcial = await compara(c, enRevision, '>', '0') || !(await compara(c, cantidad, '=', l.pending));
  const requisitos = razones.find(r => r.razon === 'requisito_tecnico')?.requisitos ?? [];
  const motivos = ['consumo_cero', ...razones.map(r => r.razon)];
  const id = randomUUID();
  const reason = (parcial
    ? `Devolución parcial ${folioDevolucion} por excedente sin consumo registrado: lo devuelto va a revisión técnica antes de cerrar (AUD-118, D20)`
    : `Devolución ${folioDevolucion} por excedente sin consumo registrado: revisión técnica antes de cerrar (AUD-109, D20)`).slice(0, 1000);
  const fila = (await c.query(`INSERT INTO inventory_demand_differences(laboratory_id,id,order_id,work_id,sku_id,unit,cause,quantity,estimated,consumed,pending_before,
      reason,requested_by,request_operation_id,review_reasons,requirements,status,return_entry_id)
    VALUES($1,$2,$3,$4,$5,$6,'no_necesario',$7::numeric,$8::numeric,$9::numeric,$10::numeric,$11,$12,$13,$14::text[],$15::jsonb,'en_revision',$16)
    RETURNING ${folio('DIF', 'number')} AS folio,work_revision::text AS work_revision`,
  [config.labId, id, work.order_id, work.id, skuId, unit, cantidad, l.estimated, l.consumed, l.pending, reason, auth.user_id, key, motivos,
    JSON.stringify(requisitos), parcial ? entryId : null])).rows[0];
  const oa = (await c.query('SELECT folio FROM order_admin WHERE laboratory_id=$1 AND order_id=$2', [config.labId, work.order_id])).rows[0];
  const sku = (await c.query('SELECT code FROM skus WHERE laboratory_id=$1 AND id=$2', [config.labId, skuId])).rows[0];
  await notify(c, config, {kind: 'inventario.diferencia_revision', severity: 'advertencia', module: MODULO,
    title: `Diferencia ${fila.folio} por revisar (${oa.folio}, trabajo ${work.position})`,
    body: `${sku.code}: ${CAUSAS.no_necesario} · ${cantidad} ${unit} · devolución${parcial ? ' parcial' : ''} ${folioDevolucion} por excedente · revisión por ${motivos.map(r => RAZONES_REVISION[r]).join(', ')}`
      .slice(0, 500),
    entity: 'orden', entityId: work.order_id, audience: 'calidad.revisar_diferencias'});
  await audit(c, config, {actor: auth.user_id, operation: key, module: MODULO, entity: 'diferencia', entityId: id, action: 'diferencia_en_revision',
    data: {folio: fila.folio, order: oa.folio, work_id: work.id, work_revision: fila.work_revision, sku: sku.code, cause: 'no_necesario', quantity: cantidad,
      estimated: l.estimated, consumed: l.consumed, review_reasons: motivos, requirements: requisitos.map(r => r.codigo), origen: 'devolucion_excedente',
      return: folioDevolucion, partial: parcial}});
  return {difference_id: id, folio: fila.folio, quantity: cantidad, status: 'en_revision'};
}
