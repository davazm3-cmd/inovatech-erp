import {randomUUID} from 'node:crypto';
import {fail, notify} from '../comun.js';
import {DemandError, validateSnapshot, validateResolutionDemand, effectiveDemand} from '../effective-demand.js';
import {keyAvailability} from '../stock-availability.js';
import {bloquearClaves, calcula, compara, disponibilidad, fechaLaboratorio, MODULO} from './inventarios.js';
import {anotar, bloquearCustodias, moverCustodia} from './custodia.js';

// Ciclo de las reservas según las decisiones de David del 2026-10-04 (migración 048; docs/ERP-PENDIENTES.md §11.16):
//  · D1: la reserva nace al aprobar la orden (reservarAlAprobar; el consumidor del evento no reserva una orden sin aprobar).
//  · D2 (a): al cancelar una orden se liberan sus reservas y su material entregado queda por resolver (cancelarOrdenInventario).
//  · D2 (b): órdenes aprobadas con reservas abiertas que llevan los días configurados sin avance (ordenesSinAvance).
//  · D3: si la existencia utilizable ya no cubre lo protegido, las reservas con la fecha compromiso más lejana pasan solas a
//    «faltante» y se avisa a Almacén (degradarReservas).
// Orden de bloqueo común (dominio/custodia.js): orden → trabajos → custodias → coberturas → claves de inventario → reservas.

// ── D1 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Para cada trabajo vigente se toma su último evento orden_enviada completo (el mismo que fija el estimado de D20; el de
// material adicional no cuenta). Si ese evento aún no se procesó (en curso o en cuarentena), lo reservará el consumidor al
// procesarlo, porque la orden ya estará aprobada. Si ya se procesó, se reserva aquí su demanda efectiva (con la resolución
// autorizada, si la hay) menos lo aceptado en la versión vigente del trabajo (D20). Mismo criterio que el consumidor:
// «reservada» si la cantidad completa cabe en lo libre (L) a la fecha del laboratorio; si no, «faltante». Sin protección
// parcial. Se llama con la fila de order_admin bloqueada (el consumidor toma ese candado compartido: reserva el último en
// llegar).
export async function reservarAlAprobar(c, config, {orderId}) {
  const filas = (await c.query(`SELECT w.id AS work_id,w.work_revision::text AS work_revision,e.id AS event_id,(e.published_at IS NOT NULL) AS procesado
    FROM works w CROSS JOIN LATERAL (SELECT e.id,e.published_at FROM business_events e
      WHERE e.laboratory_id=w.laboratory_id AND e.order_id=w.order_id AND e.type='orden_enviada' AND (e.content->>'origin') IS DISTINCT FROM 'material_adicional'
        AND EXISTS(SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(e.content->'demand')='array' THEN e.content->'demand' ELSE '[]'::jsonb END) d
          WHERE d->>'work_id'=w.id::text)
      ORDER BY e.sequence DESC LIMIT 1) e
    WHERE w.laboratory_id=$1 AND w.order_id=$2 AND w.retired_at IS NULL ORDER BY w.id`, [config.labId, orderId])).rows;
  const enCurso = filas.filter(f => !f.procesado).map(f => f.work_id);
  const porEvento = new Map();
  for (const f of filas.filter(x => x.procesado)) porEvento.set(f.event_id, [...(porEvento.get(f.event_id) ?? []), f]);
  const lineas = [];
  try {
    for (const [eventId, trabajos] of porEvento) {
      const ev = (await c.query('SELECT id,content,selected_resolution_version FROM business_events WHERE laboratory_id=$1 AND id=$2', [config.labId, eventId])).rows[0];
      const snapshot = validateSnapshot(ev.content);
      let autorizada = null;
      if (ev.selected_resolution_version !== null && ev.selected_resolution_version !== undefined) {
        const row = (await c.query('SELECT authorized_demand FROM event_resolutions WHERE laboratory_id=$1 AND event_id=$2 AND version=$3',
          [config.labId, ev.id, ev.selected_resolution_version])).rows[0];
        if (!row) throw new DemandError('RESOLUCION_INCONSISTENTE', `versión seleccionada ${ev.selected_resolution_version} inexistente`);
        autorizada = validateResolutionDemand(row.authorized_demand, snapshot);
      }
      const demanda = effectiveDemand(snapshot, autorizada);
      for (const t of trabajos) {
        for (const l of demanda.find(w => w.work_id === t.work_id)?.lines ?? []) {
          lineas.push({event_id: ev.id, warehouse_id: snapshot.warehouse_id, work_id: t.work_id, work_revision: t.work_revision, sku_id: l.sku_id, unit: l.unit,
            quantity: l.quantity});
        }
      }
    }
  } catch (e) {
    if (e instanceof DemandError) fail(409, 'DEMANDA_INVALIDA', `no se puede reservar la demanda de la orden: ${e.message}`);
    throw e;
  }
  if (!lineas.length) return {reservadas: 0, faltantes: 0, en_curso: enCurso.length, lineas: 0};
  // Lo aceptado (D20) en la versión vigente de cada trabajo ya no se planifica, y lo que ya tiene reserva vigente no se repite.
  for (const l of lineas) {
    const x = (await c.query(`SELECT coalesce((SELECT sum(d.quantity) FROM inventory_demand_differences d WHERE d.laboratory_id=$1 AND d.work_id=$2
        AND d.work_revision=$3::bigint AND d.sku_id=$4 AND d.status='aceptada'),0)::text AS aceptado,
      EXISTS(SELECT 1 FROM stock_reservations r WHERE r.laboratory_id=$1 AND r.work_id=$2 AND r.sku_id=$4 AND r.status<>'cancelada') AS reservada`,
    [config.labId, l.work_id, l.work_revision, l.sku_id])).rows[0];
    l.quantity = x.reservada ? '0' : await calcula(c, 'greatest(0,$1::numeric-$2::numeric)::numeric(14,4)', [l.quantity, x.aceptado]);
  }
  const reservar = lineas.filter(l => !/^0+(\.0+)?$/.test(l.quantity))
    .sort((a, b) => (a.warehouse_id < b.warehouse_id ? -1 : a.warehouse_id > b.warehouse_id ? 1 : a.sku_id < b.sku_id ? -1 : a.sku_id > b.sku_id ? 1 : 0));
  if (!reservar.length) return {reservadas: 0, faltantes: 0, en_curso: enCurso.length, lineas: 0};
  const almacenes = [...new Set(reservar.map(l => l.warehouse_id))];
  const inactivo = (await c.query('SELECT code FROM warehouses WHERE laboratory_id=$1 AND id=ANY($2::uuid[]) AND NOT active ORDER BY code', [config.labId, almacenes])).rows;
  if (inactivo.length) fail(409, 'ALMACEN_INACTIVO', `no se puede reservar: el almacén ${inactivo.map(x => x.code).join(', ')} está inactivo`);
  const skus = [...new Set(reservar.map(l => l.sku_id))];
  const sinActivo = (await c.query('SELECT code FROM skus WHERE laboratory_id=$1 AND id=ANY($2::uuid[]) AND NOT active ORDER BY code', [config.labId, skus])).rows;
  if (sinActivo.length) fail(409, 'ARTICULO_INACTIVO', `no se puede reservar: el artículo ${sinActivo.map(x => x.code).join(', ')} está inactivo`);
  await bloquearClaves(c, config, reservar.map(l => ({sku_id: l.sku_id, warehouse_id: l.warehouse_id})));
  const fecha = await fechaLaboratorio(c, config);
  let reservadas = 0, faltantes = 0;
  for (const l of reservar) {
    const {l: libre} = await keyAvailability(c, config, l.warehouse_id, l.sku_id, fecha);
    const cabe = await compara(c, l.quantity, '<=', libre);
    await c.query(`INSERT INTO stock_reservations(laboratory_id,id,order_id,work_id,sku_id,warehouse_id,quantity,unit,status,source_event_id)
      VALUES($1,$2,$3,$4,$5,$6,$7::numeric,$8,$9,$10)`,
    [config.labId, randomUUID(), orderId, l.work_id, l.sku_id, l.warehouse_id, l.quantity, l.unit, cabe ? 'reservada' : 'faltante', l.event_id]);
    if (cabe) reservadas++; else faltantes++;
  }
  return {reservadas, faltantes, en_curso: enCurso.length, lineas: reservar.length};
}

// ── D2 (a) ─────────────────────────────────────────────────────────────────────────────────────────────────────────
// Efecto en Inventarios de cancelar una orden: el material entregado a sus trabajos pasa a «por resolver» (causa
// «cancelacion»: conservar, consumido, perdido o devolución lo decide Almacén, como con un trabajo retirado) y sus reservas
// pendientes se cancelan con acción registrada. Nada vuelve solo al almacén. Devuelve lo hecho para el aviso inmediato.
export async function cancelarOrdenInventario(c, config, {orderId, folio, reason, auth, key}) {
  const trabajos = (await c.query('SELECT id,position,work_revision FROM works WHERE laboratory_id=$1 AND order_id=$2 ORDER BY id FOR UPDATE',
    [config.labId, orderId])).rows;
  const ids = trabajos.map(t => t.id);
  const custodia = await bloquearCustodias(c, config, ids);
  const claves = (await c.query(`SELECT sku_id,warehouse_id FROM stock_reservations WHERE laboratory_id=$1 AND order_id=$2 AND status IN ('reservada','faltante')`,
    [config.labId, orderId])).rows;
  await bloquearClaves(c, config, claves);
  const material = [];
  for (const r of custodia) {
    if (/^0+(\.0+)?$/.test(r.assigned)) continue;
    const t = trabajos.find(x => x.id === r.work_id);
    await anotar(c, config, {delivery: r.delivery_movement_id, kind: 'por_resolver', quantity: r.assigned, cause: 'cancelacion', workRevision: t.work_revision,
      note: `Orden ${folio} cancelada: ${reason}`.slice(0, 1000), auth, key});
    await moverCustodia(c, config, r.delivery_movement_id, {assigned: `-${r.assigned}`, pending: r.assigned});
    material.push({work_id: r.work_id, position: t.position, sku_id: r.sku_id, quantity: r.assigned, unit: r.unit});
  }
  const reservas = (await c.query(`SELECT r.id,r.status,r.sku_id,s.code AS sku_code,(r.quantity-r.fulfilled)::text AS pending,r.unit,w.position
    FROM stock_reservations r JOIN skus s ON (s.laboratory_id,s.id)=(r.laboratory_id,r.sku_id) JOIN works w ON (w.laboratory_id,w.id)=(r.laboratory_id,r.work_id)
    WHERE r.laboratory_id=$1 AND r.order_id=$2 AND r.status IN ('reservada','faltante') ORDER BY r.id FOR UPDATE OF r`, [config.labId, orderId])).rows;
  for (const r of reservas) {
    await c.query("UPDATE stock_reservations SET status='cancelada' WHERE laboratory_id=$1 AND id=$2", [config.labId, r.id]);
    await c.query(`INSERT INTO inventory_reservation_actions(laboratory_id,id,reservation_id,action,previous_status,reason,actor_id,operation_id)
      VALUES($1,$2,$3,'cancelada',$4,$5,$6,$7)`, [config.labId, randomUUID(), r.id, r.status, `Orden ${folio} cancelada (trabajo ${r.position}): ${reason}`.slice(0, 500),
      auth.user_id, key]);
  }
  const codigos = new Map((await c.query('SELECT id,code FROM skus WHERE laboratory_id=$1 AND id=ANY($2::uuid[])', [config.labId, material.map(m => m.sku_id)])).rows
    .map(s => [s.id, s.code]));
  return {
    reservas: reservas.map(r => ({sku_code: r.sku_code, quantity: r.pending, unit: r.unit, status: r.status, position: r.position})),
    material: material.map(m => ({position: m.position, sku_code: codigos.get(m.sku_id), quantity: m.quantity, unit: m.unit})),
  };
}

// ── D2 (b) ─────────────────────────────────────────────────────────────────────────────────────────────────────────
// Último avance de una orden: lo más reciente de su bitácora de flujo (aprobación, incorporación, avance de unidades,
// correcciones, cambios de datos…; las notas internas y los archivos no son avance) o de sus movimientos de material.
export const ULTIMO_AVANCE_SQL = alias => `greatest(
  (SELECT max(e.at) FROM order_events e WHERE e.laboratory_id=${alias}.laboratory_id AND e.order_id=${alias}.order_id
    AND e.type NOT LIKE 'nota\\_%' AND e.type NOT LIKE 'archivo\\_%'),
  (SELECT max(m.created_at) FROM stock_movements m WHERE m.laboratory_id=${alias}.laboratory_id AND m.order_id=${alias}.order_id))`;

// Órdenes aprobadas, sin entregar ni cancelar, con reservas abiertas y al menos `dias` días (fecha del laboratorio) sin avance.
// Nada se libera solo: la lista es para que quien puede cancelar decida.
export async function ordenesSinAvance(c, config, {dias, fecha, verPacientes = false}) {
  return (await c.query(`SELECT x.*,($3::date-(x.ultimo AT TIME ZONE $4)::date) AS dias FROM (
      SELECT oa.order_id,oa.folio,oa.priority,oa.committed_due_date::text AS committed_due_date,cu.display_name AS customer,d.display_name AS dentist,
        ${verPacientes ? 'h.patient_reference' : 'NULL::text'} AS patient,${ULTIMO_AVANCE_SQL('oa')} AS ultimo,
        (SELECT e.title FROM order_events e WHERE e.laboratory_id=oa.laboratory_id AND e.order_id=oa.order_id AND e.type NOT LIKE 'nota\\_%'
          AND e.type NOT LIKE 'archivo\\_%' ORDER BY e.at DESC,e.id DESC LIMIT 1) AS ultimo_evento,
        r.abiertas,r.faltantes,r.articulos,
        EXISTS(SELECT 1 FROM production_units pu WHERE pu.laboratory_id=oa.laboratory_id AND pu.order_id=oa.order_id) AS en_produccion
      FROM order_admin oa JOIN orders o ON (o.laboratory_id,o.id)=(oa.laboratory_id,oa.order_id)
      JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
      JOIN dentists d ON (d.laboratory_id,d.id)=(h.laboratory_id,h.requesting_dentist_id)
      LEFT JOIN customers cu ON (cu.laboratory_id,cu.id)=(o.laboratory_id,o.customer_id)
      CROSS JOIN LATERAL (SELECT count(*) FILTER (WHERE sr.status IN ('reservada','faltante'))::int AS abiertas,count(*) FILTER (WHERE sr.status='faltante')::int AS faltantes,
          string_agg(DISTINCT s.code,', ' ORDER BY s.code) FILTER (WHERE sr.status IN ('reservada','faltante')) AS articulos
        FROM stock_reservations sr JOIN skus s ON (s.laboratory_id,s.id)=(sr.laboratory_id,sr.sku_id)
        WHERE sr.laboratory_id=oa.laboratory_id AND sr.order_id=oa.order_id) r
      WHERE oa.laboratory_id=$1 AND oa.approved_at IS NOT NULL AND oa.delivered_at IS NULL AND oa.cancelled_at IS NULL AND r.abiertas>0) x
    WHERE ($3::date-(x.ultimo AT TIME ZONE $4)::date)>=$2::int ORDER BY x.ultimo,x.folio LIMIT 500`,
  [config.labId, dias, fecha, config.laboratoryTimezone])).rows.map(({ultimo, ...r}) => ({...r, ultimo_avance: ultimo.toISOString()}));
}

// ── D3 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Si en una clave (almacén, artículo) lo protegido por reservas «reservada» (C) ya no cabe en la existencia utilizable (E:
// lotes vigentes sin retención), pasan solas a «faltante» las reservas con la fecha compromiso más lejana (sin fecha, primero;
// a igual fecha, la más reciente) hasta que lo protegido vuelve a caber. Cada una deja su acción «degradada» con el motivo, y
// Almacén recibe un aviso por clave. Lo llaman los comandos que reducen E sin pasar por la verificación de cobertura (merma,
// baja, retención, recall y corrección de captura) y la revisión de reservas (caducidades). El llamador ya bloqueó las claves
// o las bloquea esta función (orden global de bloqueo).
export async function degradarReservas(c, config, {claves, fecha = null, motivo, actor, operation}) {
  const unicas = [...new Map(claves.map(k => [`${k.sku_id}|${k.warehouse_id}`, {sku_id: k.sku_id, warehouse_id: k.warehouse_id}])).values()];
  if (!unicas.length) return [];
  await bloquearClaves(c, config, unicas);
  const hoy = fecha ?? await fechaLaboratorio(c, config);
  const degradadas = [];
  for (const k of unicas) {
    const d = (await disponibilidad(c, config, k.warehouse_id, [k.sku_id], hoy)).get(k.sku_id);
    if (await compara(c, d.c, '<=', d.e)) continue;
    const candidatas = (await c.query(`SELECT r.id,r.order_id,oa.folio,(r.quantity-r.fulfilled)::text AS pending,r.unit,oa.committed_due_date::text AS committed_due_date
      FROM stock_reservations r JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(r.laboratory_id,r.order_id)
      WHERE r.laboratory_id=$1 AND r.sku_id=$2 AND r.warehouse_id=$3 AND r.status='reservada' AND r.quantity>r.fulfilled
      ORDER BY oa.committed_due_date DESC NULLS FIRST,r.created_at DESC,r.id DESC FOR UPDATE OF r`, [config.labId, k.sku_id, k.warehouse_id])).rows;
    let protegido = d.c;
    const aqui = [];
    for (const r of candidatas) {
      if (await compara(c, protegido, '<=', d.e)) break;
      await c.query("UPDATE stock_reservations SET status='faltante' WHERE laboratory_id=$1 AND id=$2", [config.labId, r.id]);
      await c.query(`INSERT INTO inventory_reservation_actions(laboratory_id,id,reservation_id,action,previous_status,reason,actor_id,operation_id)
        VALUES($1,$2,$3,'degradada','reservada',$4,$5,$6)`, [config.labId, randomUUID(), r.id,
        `Existencia utilizable ${d.e} por debajo de lo comprometido ${d.c}: ${motivo}`.slice(0, 500), actor, operation]);
      protegido = await calcula(c, '($1::numeric-$2::numeric)::numeric(14,4)', [protegido, r.pending]);
      aqui.push({reservation_id: r.id, folio: r.folio, quantity: r.pending, unit: r.unit, committed_due_date: r.committed_due_date});
    }
    if (!aqui.length) continue;
    const s = (await c.query(`SELECT (SELECT code FROM skus WHERE laboratory_id=$1 AND id=$2) AS sku,(SELECT code FROM warehouses WHERE laboratory_id=$1 AND id=$3) AS wh`,
      [config.labId, k.sku_id, k.warehouse_id])).rows[0];
    await notify(c, config, {kind: 'inventario.reserva_faltante', severity: 'advertencia', module: MODULO,
      title: `${aqui.length} reserva(s) de ${s.sku} pasaron a faltante (${s.wh})`.slice(0, 200),
      body: `Utilizable ${d.e} contra comprometido ${d.c} (${motivo}). Órdenes: ${aqui.map(x => `${x.folio} ${x.quantity} ${x.unit}`).join(', ')}`.slice(0, 2000),
      entity: 'articulo', entityId: k.sku_id, audience: 'inventario.surtir'});
    degradadas.push(...aqui.map(x => ({...x, sku_id: k.sku_id, sku_code: s.sku, warehouse_id: k.warehouse_id, warehouse_code: s.wh})));
  }
  return degradadas;
}

// Claves con reservas protegidas de un artículo (todas sus bodegas) o de unos lotes: lo que una retención o un recall pueden
// dejar sin cobertura.
export async function clavesConReservas(c, config, {skuIds = [], warehouseId = null}) {
  if (!skuIds.length) return [];
  return (await c.query(`SELECT DISTINCT sku_id,warehouse_id FROM stock_reservations WHERE laboratory_id=$1 AND sku_id=ANY($2::uuid[]) AND status='reservada'
    AND ($3::uuid IS NULL OR warehouse_id=$3)`, [config.labId, skuIds, warehouseId])).rows;
}
