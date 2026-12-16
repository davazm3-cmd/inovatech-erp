import {createHash, randomUUID} from 'node:crypto';
import {audit} from '../comun.js';
import {ApiError} from '../security.js';
import {usuarioSistema} from '../usuario-sistema.js';
import {bloquearClaves, compara, disponibilidad, fechaLaboratorio} from './inventarios.js';
import {liberarEspera, ponerEnEspera} from './flujo.js';

// David (2026-12-07, manda sobre la SPEC): «Quítalo, el sistema internamente debe validar que exista el material y aun si no
// hay deja guardar la orden pero la detiene en producción por falta de material». Se liberan solos al llegar el material.
//  · Guardar, aceptar e incorporar nunca fallan por material: lo que no alcanza queda como reserva «faltante».
//  · Retener: las unidades de producción de una orden con reservas «faltante» quedan en la espera que ya existe (194), con el
//    motivo exacto de MOTIVO_FALTA_MATERIAL y a nombre de la cuenta «Sistema (planificador)» (AUD-121).
//  · Orden: primero las órdenes con prioridad Alta y después las demás (David, 2026-12-08: «Prioridad alta, cuando llega el material
//    tienen prioridad sobre las demas»); dentro de cada grupo, por fecha de aprobación.
//  · Liberar: cuando un movimiento positivo del libro mayor deja existencia libre, las «faltante» de esa clave pasan a
//    «reservada» en orden FIFO (fecha de aprobación de la orden) y, si la orden ya no tiene ninguna, sus unidades en espera
//    por material se liberan. Va en la misma transacción que la entrada: así no queda una ventana en que el material ya está
//    y el trabajo sigue detenido, y no hace falta un consumidor aparte. Las esperas con otro motivo no se tocan.
export const MOTIVO_FALTA_MATERIAL = 'Falta de material';

// Operación propia del sistema (la espera exige una operación de quien la pone). Sin la cuenta del sistema (base sin migrar ni
// instalar) falla con un error claro: la acción nunca se atribuye a una persona.
async function operacionSistema(c, config, command) {
  const actor = await usuarioSistema(c, config.labId);
  if (!actor) throw new ApiError(409, 'USUARIO_SISTEMA_AUSENTE', 'falta la cuenta «Sistema (planificador)»: migra o instala la base para retener y liberar trabajos por material');
  const operation = randomUUID();
  await c.query(`INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result) VALUES($1,$2,$3,$4,$5,'confirmed',200,$6)`,
    [config.labId, actor, operation, command, createHash('sha256').update(`${command}:${operation}`).digest('hex'), {operation_id: operation}]);
  return {actor, operation};
}

// Unidades abiertas de la orden, con candado sin esperar: el consumo y la cancelación toman la unidad y después las claves de
// inventario, y aquí ya se tienen las claves (orden inverso), así que una unidad ocupada se omite en vez de arriesgar un
// interbloqueo. Devuelve las bloqueadas y cuántas se omitieron.
async function unidadesAbiertas(c, config, orderId, filtro, params = []) {
  const base = `FROM production_units WHERE laboratory_id=$1 AND order_id=$2 AND status IN ('en_flujo','lista') ${filtro}`;
  const total = (await c.query(`SELECT count(*)::int AS n ${base}`, [config.labId, orderId, ...params])).rows[0].n;
  const rows = (await c.query(`SELECT id,code,work_id,order_id,node_ordinal,station_id,on_hold_at,on_hold_by,hold_reason ${base} ORDER BY id FOR UPDATE SKIP LOCKED`,
    [config.labId, orderId, ...params])).rows;
  return {rows, omitidas: total - rows.length};
}

// Retiene en producción las unidades de los trabajos de la orden a los que les falta material (reserva «faltante» de ese
// trabajo). No retiene una unidad cuya espera por material alguien liberó a mano mientras siga el mismo faltante. Devuelve cuántas quedaron en espera.
// Una unidad ocupada por otra operación se omite (la retención nunca puede tirar la reserva ni la incorporación); la recoge el
// barrido de `reintentarFaltantes` en la siguiente entrada de material de ese trabajo.
export async function retenerPorMaterial(c, config, {orderId}) {
  const falta = (await c.query("SELECT 1 FROM stock_reservations WHERE laboratory_id=$1 AND order_id=$2 AND status='faltante' LIMIT 1", [config.labId, orderId])).rowCount;
  if (!falta) return 0;
  // David (2026-12-08): «SI vuelve a faltar material el sistema lo vuelve a detener». La liberación manual exime a la unidad solo del
  // faltante en curso: se vuelve a retener si, después de esa liberación, aparece un faltante nuevo de su trabajo (una reserva creada
  // «faltante» o una que se degradó a «faltante»).
  // Instante comparable: la reserva guarda `created_at` con now() (inicio de su transacción) y el evento de la liberación, clock_timestamp();
  // se compara con el `created_at` de la operación de la liberación, que también es now() de su transacción.
  const HUMANA = `SELECT max(o.created_at) FROM production_unit_events e JOIN users u ON (u.laboratory_id,u.id)=(e.laboratory_id,e.actor_id)
    JOIN operations o ON (o.laboratory_id,o.actor_id,o.operation_id)=(e.laboratory_id,e.actor_id,e.operation_id)
    WHERE e.laboratory_id=$1 AND e.unit_id=production_units.id AND e.type='espera_liberada' AND e.cause=$3 AND u.system_kind IS NULL`;
  const {rows: unidades, omitidas} = await unidadesAbiertas(c, config, orderId, `AND on_hold_at IS NULL
    AND work_id IN (SELECT work_id FROM stock_reservations r WHERE r.laboratory_id=$1 AND r.order_id=$2 AND r.status='faltante')
    AND ((${HUMANA}) IS NULL OR EXISTS(SELECT 1 FROM stock_reservations r WHERE r.laboratory_id=$1 AND r.work_id=production_units.work_id AND r.status='faltante'
      AND (r.created_at>(${HUMANA}) OR EXISTS(SELECT 1 FROM inventory_reservation_actions a WHERE a.laboratory_id=$1 AND a.reservation_id=r.id
        AND a.action='degradada' AND a.created_at>(${HUMANA})))))`, [MOTIVO_FALTA_MATERIAL]);
  if (!unidades.length) return 0;
  const op = await operacionSistema(c, config, 'retenerPorMaterial');
  for (const unit of unidades) await ponerEnEspera(c, config, {unit, auth: {user_id: op.actor}, operation: op.operation, motivo: MOTIVO_FALTA_MATERIAL});
  await audit(c, config, {actor: op.actor, operation: op.operation, module: 'ordenes', entity: 'orden', entityId: orderId, action: 'orden_retenida_por_material',
    data: {unidades: unidades.map(u => u.code), omitidas}});
  return unidades.length;
}

// Libera las unidades que el sistema retuvo por material (misma cuenta y motivo exacto; una espera manual con ese texto no se
// toca) cuando a su trabajo ya no le queda ninguna reserva «faltante».
export async function liberarPorMaterial(c, config, {orderId, nota = 'El material llegó'}) {
  const sistema = await usuarioSistema(c, config.labId);
  if (!sistema) return 0;
  const {rows, omitidas} = await unidadesAbiertas(c, config, orderId, `AND on_hold_at IS NOT NULL AND hold_reason=$3 AND on_hold_by=$4
    AND NOT EXISTS(SELECT 1 FROM stock_reservations r WHERE r.laboratory_id=$1 AND r.order_id=$2 AND r.work_id=production_units.work_id AND r.status='faltante')`,
  [MOTIVO_FALTA_MATERIAL, sistema]);
  if (!rows.length) return 0;
  const op = await operacionSistema(c, config, 'liberarPorMaterial');
  for (const unit of rows) await liberarEspera(c, config, {unit, auth: {user_id: op.actor}, operation: op.operation, nota});
  await audit(c, config, {actor: op.actor, operation: op.operation, module: 'ordenes', entity: 'orden', entityId: orderId, action: 'orden_liberada_por_material',
    data: {unidades: rows.map(u => u.code), omitidas}});
  return rows.length;
}

// Entra material en una clave (almacén, artículo): reintenta sus reservas «faltante» en orden FIFO y libera lo que quedó cubierto.
// Mismo criterio que la creación (cantidad pendiente completa ≤ L, sin protección parcial); FIFO estricto: si la más antigua no
// cabe, las siguientes esperan, para que una orden grande no se quede sin material por las chicas que llegaron después.
// El llamador ya tiene (o aquí se toma) el candado de la clave; actor y operación son los del comando que metió el material.
async function restablecerFaltantes(c, config, {sku_id, warehouse_id, actor, operation}) {
  if (!(await c.query("SELECT 1 FROM stock_reservations WHERE laboratory_id=$1 AND sku_id=$2 AND warehouse_id=$3 AND status='faltante' LIMIT 1",
    [config.labId, sku_id, warehouse_id])).rowCount) return new Set();
  await bloquearClaves(c, config, [{sku_id, warehouse_id}]);
  const fecha = await fechaLaboratorio(c, config);
  const faltantes = (await c.query(`SELECT r.id,r.order_id,(r.quantity-r.fulfilled)::text AS pending FROM stock_reservations r
    JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(r.laboratory_id,r.order_id)
    WHERE r.laboratory_id=$1 AND r.sku_id=$2 AND r.warehouse_id=$3 AND r.status='faltante' ORDER BY (oa.priority='alta') DESC,oa.approved_at NULLS LAST,r.created_at,r.id FOR UPDATE OF r`,
  [config.labId, sku_id, warehouse_id])).rows;
  const ordenes = new Set();
  for (const r of faltantes) {
    const d = (await disponibilidad(c, config, warehouse_id, [sku_id], fecha)).get(sku_id);
    if (!(await compara(c, r.pending, '<=', d.l))) break;
    await c.query("UPDATE stock_reservations SET status='reservada' WHERE laboratory_id=$1 AND id=$2", [config.labId, r.id]);
    await c.query(`INSERT INTO inventory_reservation_actions(laboratory_id,id,reservation_id,action,previous_status,reason,actor_id,operation_id)
      VALUES($1,$2,$3,'protegida','faltante','Entró material que cubre la reserva',$4,$5)`, [config.labId, randomUUID(), r.id, actor, operation]);
    ordenes.add(r.order_id);
  }
  return ordenes;
}

// Una entrada de material en una clave: restablece sus reservas «faltante» (FIFO) y libera las unidades que el sistema retuvo por
// material. El barrido de liberación no depende de lo restablecido ahora: también recoge las unidades que una entrada anterior dejó
// retenidas porque estaban ocupadas por otra operación (SKIP LOCKED) o cuya reserva ya se había restablecido. Son las unidades
// retenidas por el sistema, de trabajos con reserva en esta clave y sin ninguna `faltante`.
export async function reintentarFaltantes(c, config, {sku_id, warehouse_id, actor, operation}) {
  const ordenes = await restablecerFaltantes(c, config, {sku_id, warehouse_id, actor, operation});
  const sistema = await usuarioSistema(c, config.labId);
  if (sistema) {
    const pendientes = (await c.query(`SELECT DISTINCT pu.order_id FROM production_units pu WHERE pu.laboratory_id=$1 AND pu.on_hold_at IS NOT NULL
      AND pu.hold_reason=$2 AND pu.on_hold_by=$3 AND pu.status IN ('en_flujo','lista')
      AND EXISTS(SELECT 1 FROM stock_reservations r WHERE r.laboratory_id=pu.laboratory_id AND r.work_id=pu.work_id AND r.sku_id=$4 AND r.warehouse_id=$5 AND r.status<>'cancelada')
      AND NOT EXISTS(SELECT 1 FROM stock_reservations r WHERE r.laboratory_id=pu.laboratory_id AND r.work_id=pu.work_id AND r.status='faltante')`,
    [config.labId, MOTIVO_FALTA_MATERIAL, sistema, sku_id, warehouse_id])).rows;
    for (const p of pendientes) ordenes.add(p.order_id);
  }
  let liberadas = 0;
  for (const orderId of ordenes) liberadas += await liberarPorMaterial(c, config, {orderId});
  // A la inversa: unidades sin espera cuyo trabajo sigue con una reserva «faltante» en esta clave (se omitieron al retener por estar
  // ocupadas). Una entrada que no alcanza a cubrir también las recoge; la que una persona liberó a mano no se retiene (retenerPorMaterial).
  const sinRetener = (await c.query(`SELECT DISTINCT pu.order_id FROM production_units pu WHERE pu.laboratory_id=$1 AND pu.on_hold_at IS NULL AND pu.status IN ('en_flujo','lista')
    AND EXISTS(SELECT 1 FROM stock_reservations r WHERE r.laboratory_id=pu.laboratory_id AND r.work_id=pu.work_id AND r.sku_id=$2 AND r.warehouse_id=$3 AND r.status='faltante')`,
  [config.labId, sku_id, warehouse_id])).rows;
  for (const o of sinRetener) await retenerPorMaterial(c, config, {orderId: o.order_id});
  return {ordenes: ordenes.size, liberadas};
}
