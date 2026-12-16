import {randomUUID} from 'node:crypto';
import {fail, notify} from '../comun.js';
import {keyAvailability} from '../stock-availability.js';
import {bloquearClaves, calcula, compara, disponibilidad, fechaLaboratorio, MODULO} from './inventarios.js';
import {anotar, bloquearCustodias, moverCustodia} from './custodia.js';
import {bloquearCuenta} from './finanzas.js';
import {diasHabilesAtrasoCaptura} from '../../../../shared/captura-fechas.mjs';
import {retenerPorMaterial} from './espera-material.js';

// Ciclo de las reservas según las decisiones de David del 2026-10-04 (migración 048; docs/ERP-PENDIENTES.md §11.16):
//  · D1: la reserva nace al aprobar la orden (reservarAlAprobar; el consumidor del evento no reserva una orden sin aprobar).
//  · D2 (a): al cancelar una orden se liberan sus reservas y su material entregado queda por resolver (cancelarOrdenInventario).
//  · D2 (b): órdenes aprobadas con reservas abiertas que llevan los días configurados sin avance (ordenesSinAvance).
//  · D3: si la existencia utilizable ya no cubre lo protegido, las reservas con la fecha compromiso más lejana pasan solas a
//    «faltante» y se avisa a Almacén (degradarReservas).
// Orden de bloqueo común (dominio/custodia.js): orden → trabajos → custodias → coberturas → claves de inventario → reservas.
// La cuenta del cliente va justo después de la orden (TRX-05 a, auditoría del 2026-10-06): la aprobación toma orden → cuenta
// (cargo) → claves (reserva), así que la cancelación también toma la cuenta antes que las claves si la orden tiene cargo.

// ── D1 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
// La demanda de cada trabajo vigente es su demanda vigente (definición única en SQL, migración 055: inventory_work_demand):
// la de su último evento orden_enviada completo (el que fija el estimado de D20; el de material adicional no cuenta), con la
// resolución autorizada que ese evento tenga seleccionada. Si ese evento aún no se procesó (en curso, en reintento o en
// cuarentena), lo reservará el consumidor al procesarlo, porque la orden ya estará aprobada. Si ya se procesó (el consumidor
// validó su contenido y su resolución), se reservan aquí sus líneas menos lo aceptado en la versión vigente del trabajo (D20).
// Mismo criterio que el consumidor: «reservada» si la cantidad completa cabe en lo libre (L) a la fecha del laboratorio; si no,
// «faltante». Sin protección parcial. Se llama con la fila de order_admin bloqueada (el consumidor toma ese candado
// compartido: reserva el último en llegar).
export async function reservarAlAprobar(c, config, {orderId}) {
  const filas = (await c.query(`SELECT w.id AS work_id,w.work_revision::text AS work_revision,ev.event_id,ev.published AS procesado,ev.warehouse_id
    FROM works w CROSS JOIN LATERAL public.inventory_work_demand_event(w.laboratory_id,w.id) ev
    WHERE w.laboratory_id=$1 AND w.order_id=$2 AND w.retired_at IS NULL ORDER BY w.id`, [config.labId, orderId])).rows;
  const enCurso = filas.filter(f => !f.procesado).map(f => f.work_id);
  const lineas = [];
  for (const f of filas.filter(x => x.procesado)) {
    const demanda = (await c.query(`SELECT d.sku_id,d.unit,d.quantity::text AS quantity FROM public.inventory_work_demand($1,$2) d
      WHERE d.kind='linea' ORDER BY d.sku_id`, [config.labId, f.work_id])).rows;
    for (const l of demanda) {
      if (!l.sku_id || l.quantity === null || !f.warehouse_id) fail(409, 'DEMANDA_INVALIDA', `no se puede reservar la demanda del trabajo ${f.work_id}: su evento está fuera de contrato`);
      lineas.push({event_id: f.event_id, warehouse_id: f.warehouse_id, work_id: f.work_id, work_revision: f.work_revision, sku_id: l.sku_id, unit: l.unit,
        quantity: l.quantity});
    }
  }
  if (!lineas.length) return {reservadas: 0, faltantes: 0, en_curso: enCurso.length, lineas: 0};
  // Lo aceptado (D20) en la versión vigente de cada trabajo ya no se planifica, y lo que ya tiene reserva vigente no se repite.
  for (const l of lineas) {
    const x = (await c.query(`SELECT coalesce((SELECT sum(d.quantity) FROM inventory_demand_differences d WHERE d.laboratory_id=$1 AND d.work_id=$2
        AND d.work_revision=$3::bigint AND d.sku_id=$4 AND d.status='aceptada'
        AND NOT EXISTS(SELECT 1 FROM inventory_difference_reviews v WHERE v.laboratory_id=d.laboratory_id AND v.difference_id=d.id AND v.outcome='revocada')),0)::text AS aceptado,
      EXISTS(SELECT 1 FROM stock_reservations r WHERE r.laboratory_id=$1 AND r.work_id=$2 AND r.sku_id=$4 AND r.status<>'cancelada') AS reservada`,
    [config.labId, l.work_id, l.work_revision, l.sku_id])).rows[0];
    l.quantity = x.reservada ? '0' : await calcula(c, 'greatest(0,$1::numeric-$2::numeric)::numeric(14,4)', [l.quantity, x.aceptado]);
  }
  const reservar = lineas.filter(l => !/^0+(\.0+)?$/.test(l.quantity))
    .sort((a, b) => (a.warehouse_id < b.warehouse_id ? -1 : a.warehouse_id > b.warehouse_id ? 1 : a.sku_id < b.sku_id ? -1 : a.sku_id > b.sku_id ? 1 : 0));
  if (!reservar.length) return {reservadas: 0, faltantes: 0, en_curso: enCurso.length, lineas: 0};
  const almacenes = [...new Set(reservar.map(l => l.warehouse_id))];
  // David (2026-12-07): ni un almacén ni un artículo inactivo detienen la aprobación; la demanda queda como «faltante» y el
  // trabajo espera en producción por falta de material (dominio/espera-material.js).
  const sinAlmacen = new Set((await c.query('SELECT id FROM warehouses WHERE laboratory_id=$1 AND id=ANY($2::uuid[]) AND NOT active', [config.labId, almacenes])).rows.map(x => x.id));
  const skus = [...new Set(reservar.map(l => l.sku_id))];
  const sinActivo = new Set((await c.query('SELECT id FROM skus WHERE laboratory_id=$1 AND id=ANY($2::uuid[]) AND NOT active', [config.labId, skus])).rows.map(x => x.id));
  await bloquearClaves(c, config, reservar.map(l => ({sku_id: l.sku_id, warehouse_id: l.warehouse_id})));
  const fecha = await fechaLaboratorio(c, config);
  let reservadas = 0, faltantes = 0;
  for (const l of reservar) {
    const {l: libre} = await keyAvailability(c, config, l.warehouse_id, l.sku_id, fecha);
    const cabe = !sinAlmacen.has(l.warehouse_id) && !sinActivo.has(l.sku_id) && await compara(c, l.quantity, '<=', libre);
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
export async function cancelarOrdenInventario(c, config, {orderId, folio, reason, auth, key, workId = null}) {
  // TRX-05 (a): la nota de crédito de D28 bloquea la cuenta del cliente después de esto; tomarla aquí, antes que las claves,
  // evita el interbloqueo con la aprobación de otra orden del mismo cliente y del mismo material (cuenta → claves).
  const cargo = (await c.query("SELECT customer_id FROM charges WHERE laboratory_id=$1 AND order_id=$2 AND kind='orden' ORDER BY created_at LIMIT 1",
    [config.labId, orderId])).rows[0];
  if (cargo) await bloquearCuenta(c, config, cargo.customer_id);
  const trabajos = (await c.query('SELECT id,position,work_revision FROM works WHERE laboratory_id=$1 AND order_id=$2 AND ($3::uuid IS NULL OR id=$3) ORDER BY id FOR UPDATE',
    [config.labId, orderId, workId])).rows;
  const ids = trabajos.map(t => t.id);
  const custodia = await bloquearCustodias(c, config, ids);
  const claves = (await c.query(`SELECT sku_id,warehouse_id FROM stock_reservations WHERE laboratory_id=$1 AND order_id=$2 AND ($3::uuid IS NULL OR work_id=$3) AND status IN ('reservada','faltante')`,
    [config.labId, orderId, workId])).rows;
  await bloquearClaves(c, config, claves);
  const material = [];
  for (const r of custodia) {
    if (/^0+(\.0+)?$/.test(r.assigned)) continue;
    const t = trabajos.find(x => x.id === r.work_id);
    await anotar(c, config, {delivery: r.delivery_movement_id, kind: 'por_resolver', quantity: r.assigned, cause: 'cancelacion', workRevision: t.work_revision,
    note: `${workId ? 'Trabajo de la orden' : 'Orden'} ${folio} cancelad${workId ? 'o' : 'a'}: ${reason}`, auth, key});
    await moverCustodia(c, config, r.delivery_movement_id, {assigned: `-${r.assigned}`, pending: r.assigned});
    material.push({work_id: r.work_id, position: t.position, sku_id: r.sku_id, quantity: r.assigned, unit: r.unit});
  }
  const reservas = (await c.query(`SELECT r.id,r.status,r.sku_id,s.code AS sku_code,(r.quantity-r.fulfilled)::text AS pending,r.unit,w.position
    FROM stock_reservations r JOIN skus s ON (s.laboratory_id,s.id)=(r.laboratory_id,r.sku_id) JOIN works w ON (w.laboratory_id,w.id)=(r.laboratory_id,r.work_id)
    WHERE r.laboratory_id=$1 AND r.order_id=$2 AND ($3::uuid IS NULL OR r.work_id=$3) AND r.status IN ('reservada','faltante') ORDER BY r.id FOR UPDATE OF r`, [config.labId, orderId, workId])).rows;
  // R-220: la acción ya identifica la reserva y la operación; guardar el motivo
  // íntegro evita que el prefijo consuma el límite de 500 caracteres.
  for (const r of reservas) {
    await c.query("UPDATE stock_reservations SET status='cancelada' WHERE laboratory_id=$1 AND id=$2", [config.labId, r.id]);
    await c.query(`INSERT INTO inventory_reservation_actions(laboratory_id,id,reservation_id,action,previous_status,reason,actor_id,operation_id)
      VALUES($1,$2,$3,'cancelada',$4,$5,$6,$7)`, [config.labId, randomUUID(), r.id, r.status, reason,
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
// INV-12 (d) (laboratorio, 2026-11-19: «Después de 1 día habil»; D-1, David, 2026-11-26): con el calendario laboral del
// laboratorio (`laboratorio.calendario`, el de Captura) los días se cuentan hábiles: los días abiertos después del último
// avance, hasta hoy. Sin calendario válido se conservan los días naturales, como el atraso de las órdenes (respuesta 18).
// Los días hábiles nunca superan a los naturales, así que la consulta filtra primero por días naturales.
export function diasSinAvance({ultimoDia, hoy, naturales, calendario = null}) {
  if (!calendario) return {dias: naturales, habiles: false};
  try { return {dias: diasHabilesAtrasoCaptura({vencimiento: ultimoDia, hoy, calendar: calendario}), habiles: true}; }
  catch { return {dias: naturales, habiles: false}; }
}
export async function ordenesSinAvance(c, config, {dias, fecha, verPacientes = false, calendario = null}) {
  const filas = (await c.query(`SELECT x.*,($3::date-(x.ultimo AT TIME ZONE $4)::date) AS dias,(x.ultimo AT TIME ZONE $4)::date::text AS ultimo_dia FROM (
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
  [config.labId, dias, fecha, config.laboratoryTimezone])).rows;
  return filas.map(({ultimo, ultimo_dia, dias: naturales, ...r}) => {
    const d = diasSinAvance({ultimoDia: ultimo_dia, hoy: fecha, naturales, calendario});
    return {...r, dias: d.dias, dias_habiles: d.habiles, ultimo_avance: ultimo.toISOString()};
  }).filter(r => r.dias >= dias);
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
      aqui.push({reservation_id: r.id, order_id: r.order_id, folio: r.folio, quantity: r.pending, unit: r.unit, committed_due_date: r.committed_due_date});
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
  // David (2026-12-08): si vuelve a faltar material, el sistema vuelve a detener el trabajo.
  for (const orderId of new Set(degradadas.map(x => x.order_id))) await retenerPorMaterial(c, config, {orderId});
  return degradadas.map(({order_id, ...resto}) => resto);
}

// Claves con reservas protegidas de un artículo (todas sus bodegas) o de unos lotes: lo que una retención o un recall pueden
// dejar sin cobertura.
export async function clavesConReservas(c, config, {skuIds = [], warehouseId = null}) {
  if (!skuIds.length) return [];
  return (await c.query(`SELECT DISTINCT sku_id,warehouse_id FROM stock_reservations WHERE laboratory_id=$1 AND sku_id=ANY($2::uuid[]) AND status='reservada'
    AND ($3::uuid IS NULL OR warehouse_id=$3)`, [config.labId, skuIds, warehouseId])).rows;
}
