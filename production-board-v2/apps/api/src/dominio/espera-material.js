import {createHash, randomUUID} from 'node:crypto';
import {audit} from '../comun.js';
import {usuarioSistema} from '../usuario-sistema.js';
import {bloquearClaves, compara, disponibilidad, fechaLaboratorio} from './inventarios.js';
import {liberarEspera, ponerEnEspera} from './flujo.js';

// David (2026-12-07, manda sobre la SPEC): «Quítalo, el sistema internamente debe validar que exista el material y aun si no
// hay deja guardar la orden pero la detiene en producción por falta de material». Se liberan solos al llegar el material.
//  · Guardar, aceptar e incorporar nunca fallan por material: lo que no alcanza queda como reserva «faltante».
//  · Retener: las unidades de producción de una orden con reservas «faltante» quedan en la espera que ya existe (194), con el
//    motivo exacto de MOTIVO_FALTA_MATERIAL y a nombre de la cuenta «Sistema (planificador)» (AUD-121).
//  · Liberar: cuando un movimiento positivo del libro mayor deja existencia libre, las «faltante» de esa clave pasan a
//    «reservada» en orden FIFO (fecha de aprobación de la orden) y, si la orden ya no tiene ninguna, sus unidades en espera
//    por material se liberan. Va en la misma transacción que la entrada: así no queda una ventana en que el material ya está
//    y el trabajo sigue detenido, y no hace falta un consumidor aparte. Las esperas con otro motivo no se tocan.
export const MOTIVO_FALTA_MATERIAL = 'Falta de material';

// Operación propia del sistema (la espera exige una operación de quien la pone). Sin cuenta del sistema (base sin migrar) usa al
// actor y la operación del llamador, si los hay.
async function operacionSistema(c, config, command, respaldo) {
  const actor = await usuarioSistema(c, config.labId);
  if (!actor) return respaldo?.actor ? {actor: respaldo.actor, operation: respaldo.operation} : null;
  const operation = randomUUID();
  await c.query(`INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result) VALUES($1,$2,$3,$4,$5,'confirmed',200,$6)`,
    [config.labId, actor, operation, command, createHash('sha256').update(`${command}:${operation}`).digest('hex'), {operation_id: operation}]);
  return {actor, operation};
}

const unidadesAbiertas = (c, config, orderId, filtro) => c.query(`SELECT id,code,order_id,node_ordinal,station_id,on_hold_at,hold_reason FROM production_units
  WHERE laboratory_id=$1 AND order_id=$2 AND status IN ('en_flujo','lista') ${filtro} ORDER BY id FOR UPDATE`, [config.labId, orderId]).then(r => r.rows);

// Retiene en producción las unidades de la orden si tiene reservas «faltante». Devuelve cuántas quedaron en espera.
export async function retenerPorMaterial(c, config, {orderId, respaldo = null}) {
  const falta = (await c.query("SELECT 1 FROM stock_reservations WHERE laboratory_id=$1 AND order_id=$2 AND status='faltante' LIMIT 1", [config.labId, orderId])).rowCount;
  if (!falta) return 0;
  const unidades = await unidadesAbiertas(c, config, orderId, 'AND on_hold_at IS NULL');
  if (!unidades.length) return 0;
  const op = await operacionSistema(c, config, 'retenerPorMaterial', respaldo);
  if (!op) return 0;
  for (const unit of unidades) await ponerEnEspera(c, config, {unit, auth: {user_id: op.actor}, operation: op.operation, motivo: MOTIVO_FALTA_MATERIAL});
  await audit(c, config, {actor: op.actor, operation: op.operation, module: 'ordenes', entity: 'orden', entityId: orderId, action: 'orden_retenida_por_material',
    data: {unidades: unidades.map(u => u.code)}});
  return unidades.length;
}

// Libera las unidades de la orden retenidas por material si ya no le queda ninguna reserva «faltante».
export async function liberarPorMaterial(c, config, {orderId, respaldo = null}) {
  if ((await c.query("SELECT 1 FROM stock_reservations WHERE laboratory_id=$1 AND order_id=$2 AND status='faltante' LIMIT 1", [config.labId, orderId])).rowCount) return 0;
  const unidades = (await unidadesAbiertas(c, config, orderId, 'AND on_hold_at IS NOT NULL')).filter(u => u.hold_reason === MOTIVO_FALTA_MATERIAL);
  if (!unidades.length) return 0;
  const op = await operacionSistema(c, config, 'liberarPorMaterial', respaldo);
  if (!op) return 0;
  for (const unit of unidades) await liberarEspera(c, config, {unit, auth: {user_id: op.actor}, operation: op.operation, nota: 'El material llegó'});
  await audit(c, config, {actor: op.actor, operation: op.operation, module: 'ordenes', entity: 'orden', entityId: orderId, action: 'orden_liberada_por_material',
    data: {unidades: unidades.map(u => u.code)}});
  return unidades.length;
}

// Entra material en una clave (almacén, artículo): reintenta sus reservas «faltante» en orden FIFO y libera lo que quedó cubierto.
// Mismo criterio que la creación (cantidad pendiente completa ≤ L, sin protección parcial); FIFO estricto: si la más antigua no
// cabe, las siguientes esperan, para que una orden grande no se quede sin material por las chicas que llegaron después.
// El llamador ya tiene (o aquí se toma) el candado de la clave; actor y operación son los del comando que metió el material.
export async function reintentarFaltantes(c, config, {sku_id, warehouse_id, actor, operation}) {
  if (!(await c.query("SELECT 1 FROM stock_reservations WHERE laboratory_id=$1 AND sku_id=$2 AND warehouse_id=$3 AND status='faltante' LIMIT 1",
    [config.labId, sku_id, warehouse_id])).rowCount) return {ordenes: 0, liberadas: 0};
  await bloquearClaves(c, config, [{sku_id, warehouse_id}]);
  const fecha = await fechaLaboratorio(c, config);
  const faltantes = (await c.query(`SELECT r.id,r.order_id,(r.quantity-r.fulfilled)::text AS pending FROM stock_reservations r
    JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(r.laboratory_id,r.order_id)
    WHERE r.laboratory_id=$1 AND r.sku_id=$2 AND r.warehouse_id=$3 AND r.status='faltante' ORDER BY oa.approved_at NULLS LAST,r.created_at,r.id FOR UPDATE OF r`,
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
  let liberadas = 0;
  for (const orderId of ordenes) liberadas += await liberarPorMaterial(c, config, {orderId, respaldo: {actor, operation}});
  return {ordenes: ordenes.size, liberadas};
}
