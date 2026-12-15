import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {ApiError,allowed} from './security.js';
import {parse,uuid} from './contracts.js';
import {commandRunner} from './commands.js';
import {lockStockKeys} from './inventory.js';
import {validateQuantity,DemandError} from './effective-demand.js';
import {evaluationInstant,keyAvailability,lotEligibilitySql} from './stock-availability.js';
import {exigirPiezaEntera} from './dominio/inventarios.js';
import {fechaDiaTexto} from '../../../shared/fechas-texto.js';

// Fase 3.1 · comando surtirMaterial: el almacenista entrega material reservado para una orden.
// 040 (decisión de David del 2026-10-04): el surtido ENTREGA a la custodia de producción y asigna lo entregado al trabajo
// (inventory_delivery_custody, origen 'surtido'); no lo declara consumido. El consumo descuenta después de esa custodia. El
// movimiento 'surtido', el evento y el comprobante del contrato 1 no cambian.
// Todo en la transacción de runCommand. Protocolo de bloqueo (mismo orden global que el
// consumidor de reservas): lectura sin bloqueo → lockStockKeys UNA vez (advisory por SKU y filas
// de saldo) → reservas FOR UPDATE por id ascendente → relectura y validación bajo bloqueo →
// movimientos (el trigger descuenta el saldo) → reservas → evento. Una línea inválida revierte todo.
//
// REGLAS DE DOMINIO (contrato H1 autorizado):
//  A. 'reservada' protege su pendiente (quantity − fulfilled) por (laboratorio, almacén, SKU), sin lote.
//  B. 'faltante' es demanda sin protección: solo se surte con existencia utilizable libre L.
//  C. Lote elegible: expires_at no nulo y ≥ fecha del laboratorio; vencido o sin fecha no se surte.
//  D. fulfilled < quantity conserva el estado; fulfilled = quantity pasa a 'surtida'.
// Definiciones E, C, L compartidas con el consumidor en stock-availability.js. Por clave K y
// petición: R = solicitado a reservadas, F = solicitado a faltantes; se exige F ≤ max(0, E−C) y
// E − R − F ≥ C − R (cobertura de los demás compromisos). E < C rechaza por déficit.
export const ISSUABLE_STATES=['reservada','faltante'];
export const PERMISSION='inventario.surtir';
const UUID_RE=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MAX_LINES=200; // límite técnico del cuerpo (bodyLimit 256 KiB en app.js), no regla de negocio
const line=z.strictObject({reservation_id:uuid,lot_id:uuid,quantity:z.string().max(20)});
export const surtidoBody=z.strictObject({contract_version:z.literal('1'),order_id:uuid,warehouse_id:uuid,lines:z.array(line).min(1).max(MAX_LINES)});
const STATUS={ORDEN_INEXISTENTE:404,NO_AUTORIZADO:403,SURTIDO_INCONSISTENTE:422,ORIGEN_INCONSISTENTE:422,RESERVA_NO_SURTIBLE:409,CANTIDAD_EXCEDE_PENDIENTE:409,EXISTENCIA_INSUFICIENTE:409,LOTE_NO_ELEGIBLE:409,COBERTURA_INSUFICIENTE:409};
const fail=(code,detail)=>{throw new ApiError(STATUS[code]??422,code,`${code}: ${detail}`);};

// Acuse cerrado: se reconstruye desde el resultado persistido, nunca se reenvía JSON arbitrario.
export function surtidoReceipt(result) {
 if(result?.code) return {code:result.code,message:result.message,operation_id:result.operation_id};
 const s=(v)=>typeof v==='string'?v:null;
 return {operation_id:s(result.operation_id),order_id:s(result.order_id),warehouse_id:s(result.warehouse_id),event_id:s(result.event_id),
  reservations:(result.reservations||[]).map(r=>({reservation_id:s(r.reservation_id),work_id:s(r.work_id),sku_id:s(r.sku_id),unit:s(r.unit),issued:s(r.issued),fulfilled:s(r.fulfilled),quantity:s(r.quantity),status:s(r.status)})),
  movements:(result.movements||[]).map(m=>({movement_id:s(m.movement_id),reservation_id:s(m.reservation_id),lot_id:s(m.lot_id),quantity:s(m.quantity)}))};
}

export async function orderHeader(client,config,orderId) {
 const row=(await client.query(`SELECT o.id,h.requesting_dentist_id FROM orders o
  JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
  WHERE o.laboratory_id=$1 AND o.id=$2`,[config.labId,orderId])).rows[0];
 if(!row) fail('ORDEN_INEXISTENTE',orderId);
 return row;
}

export function registerSurtido(app,pool,config,{afterMovement,clock}={}) {
 const runCommand=commandRunner(pool,config);
 app.post('/api/v1/inventario/surtidos',{config:{acceso:{sesion:'permiso de surtido en authorize del comando'}}},(req,reply)=>{
  const body=parse(surtidoBody,req.body),key=parse(uuid,req.headers['idempotency-key']);
  // Validación de forma antes de tocar la base: cantidades textuales exactas y sin duplicados.
  try {
   const seen=new Set();
   for(const l of body.lines) {
    validateQuantity(l.quantity,`reserva ${l.reservation_id} lote ${l.lot_id}`);
    const k=l.reservation_id+'|'+l.lot_id;
    if(seen.has(k)) fail('SURTIDO_INCONSISTENTE',`línea repetida para reserva ${l.reservation_id} y lote ${l.lot_id}`);
    seen.add(k);
   }
  } catch(e) {throw e instanceof DemandError?new ApiError(422,'SURTIDO_INCONSISTENTE',e.message):e;}
  return runCommand({req,reply,name:'surtirMaterial',key,body,receipt:surtidoReceipt,
   // Alcance del permiso según las concesiones existentes (laboratorio, dentista o solicitante
   // vinculado) evaluado contra el dentista solicitante de la orden. Se repite bajo bloqueo.
   authorize:async({client,auth})=>{
    const order=await orderHeader(client,config,body.order_id);
    if(!allowed(auth,PERMISSION,order.requesting_dentist_id)) throw new ApiError(403,'NO_AUTORIZADO');
   },
   execute:async({client:c,auth,key})=>{
    const ids=[...new Set(body.lines.map(l=>l.reservation_id))];
    // 1. Lectura sin bloqueo solo para conocer las claves de inventario.
    const pre=(await c.query('SELECT id,sku_id,work_id FROM stock_reservations WHERE laboratory_id=$1 AND order_id=$2 AND warehouse_id=$3 AND id=ANY($4::uuid[])',[config.labId,body.order_id,body.warehouse_id,ids])).rows;
    if(pre.length!==ids.length) fail('SURTIDO_INCONSISTENTE',`${ids.length} reservas solicitadas, ${pre.length} pertenecen a la orden ${body.order_id} en el almacén ${body.warehouse_id}`);
    // 040: el surtido crea la custodia de producción de cada entrega. Los trabajos se bloquean ANTES que el inventario (orden
    // común con la corrección, la resolución y la devolución: trabajo → custodias → claves de inventario → reservas).
    await c.query('SELECT 1 FROM works WHERE laboratory_id=$1 AND id=ANY($2::uuid[]) ORDER BY id FOR UPDATE',[config.labId,[...new Set(pre.map(r=>r.work_id))]]);
    // 2-3. Bloqueo de inventario una sola vez, en el orden global.
    await lockStockKeys(c,config,body.warehouse_id,[...new Set(pre.map(r=>r.sku_id))]);
    // Un único instante de evaluación DESPUÉS de los bloqueos de inventario; de él sale la fecha
    // del laboratorio usada en toda la elegibilidad de esta operación.
    const {lab_date}=await evaluationInstant(c,config,clock);
    // 4-5. Reservas bajo bloqueo, en orden estable, y valores definitivos.
    const reservations=(await c.query(`SELECT r.id,r.work_id,r.sku_id,r.unit,r.status,r.warehouse_id,r.source_event_id,r.quantity::text AS quantity,r.fulfilled::text AS fulfilled,(r.quantity-r.fulfilled)::text AS pending
     FROM stock_reservations r WHERE r.laboratory_id=$1 AND r.order_id=$2 AND r.warehouse_id=$3 AND r.id=ANY($4::uuid[]) ORDER BY r.id FOR UPDATE`,[config.labId,body.order_id,body.warehouse_id,ids])).rows;
    if(reservations.length!==ids.length) fail('SURTIDO_INCONSISTENTE','las reservas cambiaron durante el bloqueo');
    const byId=new Map(reservations.map(r=>[r.id,r]));
    // Origen: cada reserva debe nacer de un evento orden_enviada de la misma orden y laboratorio cuyo
    // snapshot congeló el mismo almacén. Lectura sin bloqueo: el contenido del evento es inmutable
    // por trigger, y tomar su fila FOR UPDATE aquí invertiría el orden que usa el dispatcher
    // (evento antes que inventario). Sin fallback a la configuración ni a recetas.
    const origins=(await c.query(`SELECT id,order_id,type,schema_version,jsonb_typeof(content->'warehouse_id') AS wh_type,content->>'warehouse_id' AS warehouse_id
     FROM business_events WHERE laboratory_id=$1 AND id=ANY($2::uuid[])`,[config.labId,[...new Set(reservations.map(r=>r.source_event_id))]])).rows;
    const originById=new Map(origins.map(e=>[e.id,e]));
    for(const r of reservations) {
     const e=originById.get(r.source_event_id);
     if(!e) fail('ORIGEN_INCONSISTENTE',`reserva ${r.id}: evento de origen ${r.source_event_id} inexistente en el laboratorio`);
     if(e.type!=='orden_enviada'||e.schema_version!=='2') fail('ORIGEN_INCONSISTENTE',`reserva ${r.id}: origen ${e.id} de tipo ${e.type} schema ${e.schema_version}`);
     if(e.order_id!==body.order_id) fail('ORIGEN_INCONSISTENTE',`reserva ${r.id}: origen ${e.id} pertenece a la orden ${e.order_id}, no a ${body.order_id}`);
     if(e.wh_type!=='string'||!UUID_RE.test(e.warehouse_id)) fail('ORIGEN_INCONSISTENTE',`reserva ${r.id}: origen ${e.id} sin almacén válido en el snapshot`);
     if(e.warehouse_id!==r.warehouse_id) fail('ORIGEN_INCONSISTENTE',`reserva ${r.id}: almacén ${r.warehouse_id} distinto del congelado en el origen ${e.warehouse_id}`);
     if(r.warehouse_id!==body.warehouse_id) fail('ORIGEN_INCONSISTENTE',`reserva ${r.id}: almacén solicitado ${body.warehouse_id} distinto del de la reserva`);
    }
    for(const r of reservations) if(!ISSUABLE_STATES.includes(r.status)) fail('RESERVA_NO_SURTIBLE',`reserva ${r.id} en estado ${r.status}`);
    // DEF-INV-11: no se surte para un trabajo ya entregado (todas sus UP entregadas).
    const entregado=(await c.query(`SELECT pu.work_id FROM production_units pu WHERE pu.laboratory_id=$1 AND pu.work_id=ANY($2::uuid[])
     GROUP BY pu.work_id HAVING bool_and(pu.status='entregada') LIMIT 1`,[config.labId,[...new Set(reservations.map(r=>r.work_id))]])).rows[0];
    if(entregado) fail('RESERVA_NO_SURTIBLE',`el trabajo ${entregado.work_id} ya se entregó: su material no se surte`);
    // Lotes: cada uno del SKU de su reserva y del laboratorio, y ELEGIBLE a la fecha del laboratorio.
    const lots=(await c.query(lotEligibilitySql,[config.labId,[...new Set(body.lines.map(l=>l.lot_id))],lab_date,body.warehouse_id])).rows;
    const lotById=new Map(lots.map(l=>[l.id,l]));
    for(const l of body.lines) {
     const r=byId.get(l.reservation_id),lot=lotById.get(l.lot_id);
     if(!lot) fail('SURTIDO_INCONSISTENTE',`lote ${l.lot_id} inexistente en el laboratorio`);
     if(lot.sku_id!==r.sku_id) fail('SURTIDO_INCONSISTENTE',`lote ${l.lot_id} no pertenece al SKU ${r.sku_id} de la reserva ${r.id}`);
     if(!lot.eligible) fail('LOTE_NO_ELEGIBLE',`lote ${l.lot_id} ${lot.reason} (fecha del laboratorio ${fechaDiaTexto(lab_date)})`);
     await exigirPiezaEntera(c,config,{skuId:r.sku_id,quantity:l.quantity}); // D5
    }
    // 6. Límites agregados, sumados y comparados en numeric dentro de PostgreSQL.
    const requested=JSON.stringify(body.lines.map(l=>({reservation_id:l.reservation_id,lot_id:l.lot_id,quantity:l.quantity,sku_id:byId.get(l.reservation_id).sku_id,status:byId.get(l.reservation_id).status})));
    const overPending=(await c.query(`SELECT r.id,(r.quantity-r.fulfilled)::text AS pending,sum((x->>'quantity')::numeric)::text AS requested
     FROM jsonb_array_elements($2::jsonb) x JOIN stock_reservations r ON r.laboratory_id=$1 AND r.id=(x->>'reservation_id')::uuid
     GROUP BY r.id,r.quantity,r.fulfilled HAVING sum((x->>'quantity')::numeric)>(r.quantity-r.fulfilled) ORDER BY r.id LIMIT 1`,[config.labId,requested])).rows[0];
    if(overPending) fail('CANTIDAD_EXCEDE_PENDIENTE',`reserva ${overPending.id}: solicitado ${overPending.requested}, pendiente ${overPending.pending}`);
    const overStock=(await c.query(`SELECT x.sku_id,x.lot_id,x.requested::text AS requested,coalesce(b.on_hand,0)::text AS on_hand
     FROM (SELECT (x->>'sku_id')::uuid AS sku_id,(x->>'lot_id')::uuid AS lot_id,sum((x->>'quantity')::numeric) AS requested FROM jsonb_array_elements($3::jsonb) x GROUP BY 1,2) x
     LEFT JOIN stock_balances b ON (b.laboratory_id,b.sku_id,b.lot_id,b.warehouse_id)=($1,x.sku_id,x.lot_id,$2)
     WHERE x.requested>coalesce(b.on_hand,0) ORDER BY x.sku_id,x.lot_id LIMIT 1`,[config.labId,body.warehouse_id,requested])).rows[0];
    if(overStock) fail('EXISTENCIA_INSUFICIENTE',`SKU ${overStock.sku_id} lote ${overStock.lot_id}: solicitado ${overStock.requested}, existencia ${overStock.on_hand}`);
    // c) y d) por clave K: F ≤ max(0, E−C) y E − R − F ≥ C − R, con E y C de la definición compartida.
    // R y F son AGREGADOS entre reservas: cada cantidad individual es numeric(14,4), pero la suma se
    // conserva como numeric sin precisión restringida (12000000000.0000 no cabe en numeric(14,4)).
    const perKey=(await c.query(`SELECT (x->>'sku_id')::uuid AS sku_id,
      coalesce(sum((x->>'quantity')::numeric(14,4)) FILTER (WHERE x->>'status'='reservada'),0.0000)::text AS r,
      coalesce(sum((x->>'quantity')::numeric(14,4)) FILTER (WHERE x->>'status'='faltante'),0.0000)::text AS f
     FROM jsonb_array_elements($1::jsonb) x GROUP BY 1 ORDER BY 1`,[requested])).rows;
    for(const k of perKey) {
     const {e,c:committed}=await keyAvailability(c,config,body.warehouse_id,k.sku_id,lab_date);
     const check=(await c.query('SELECT ($4::numeric<=greatest(0,$1::numeric-$2::numeric)) AS free_ok,($1::numeric-$3::numeric-$4::numeric>=$2::numeric-$3::numeric) AS coverage_ok',[e,committed,k.r,k.f])).rows[0];
     if(!check.free_ok||!check.coverage_ok) fail('COBERTURA_INSUFICIENTE',`SKU ${k.sku_id}: E=${e} C=${committed} R=${k.r} F=${k.f}; ${check.coverage_ok?'la existencia libre no cubre a las faltantes':'la existencia elegible no cubre los compromisos protegidos'}`);
    }
    // 7. Movimientos: uno por línea, negativo; el trigger del libro mayor descuenta el saldo.
    const movements=[];
    for(const l of body.lines) {
     const r=byId.get(l.reservation_id),id=randomUUID();
     try {
      await c.query(`INSERT INTO stock_movements(laboratory_id,id,sku_id,lot_id,warehouse_id,movement_type,quantity,unit,order_id,work_id,actor_id,operation_id,reason)
       VALUES($1,$2,$3,$4,$5,'surtido',-($6::numeric),$7,$8,$9,$10,$11,'surtido de reserva '||$12)`,
       [config.labId,id,r.sku_id,l.lot_id,body.warehouse_id,l.quantity,r.unit,body.order_id,r.work_id,auth.user_id,key,r.id]);
     } catch(e) {
      // Disparador de Inventarios (026): retención creada entre la validación y la salida.
      if(e.code==='P0I01') fail('LOTE_NO_ELEGIBLE',`lote ${l.lot_id} retenido`);
      throw e;
     }
     // Cantidad congelada con la escala del libro mayor (numeric(14,4)), no el texto del cliente.
     const stored=(await c.query('SELECT (-quantity)::text AS q FROM stock_movements WHERE laboratory_id=$1 AND id=$2',[config.labId,id])).rows[0].q;
     // 040: lo surtido queda en custodia de producción, asignado al trabajo (no consumido), con el valor de su salida.
     await c.query(`INSERT INTO inventory_delivery_custody(laboratory_id,delivery_movement_id,order_id,work_id,sku_id,lot_id,warehouse_id,unit,delivered,assigned)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::numeric,$9::numeric)`,[config.labId,id,body.order_id,r.work_id,r.sku_id,l.lot_id,body.warehouse_id,r.unit,stored]);
     movements.push({movement_id:id,reservation_id:r.id,work_id:r.work_id,sku_id:r.sku_id,lot_id:l.lot_id,quantity:stored,unit:r.unit});
     // Costura de prueba en proceso (como afterWork); sin interruptor HTTP.
     if(afterMovement) await afterMovement({client:c,index:movements.length,movement:movements.at(-1)});
    }
    // 8. Reservas: fulfilled avanza por la suma; 'surtida' solo al completarse.
    const updated=[];
    for(const r of reservations) {
     const row=(await c.query(`UPDATE stock_reservations SET fulfilled=fulfilled+s.issued,status=CASE WHEN fulfilled+s.issued=quantity THEN 'surtida' ELSE status END
      FROM (SELECT sum((x->>'quantity')::numeric) AS issued FROM jsonb_array_elements($3::jsonb) x WHERE (x->>'reservation_id')::uuid=$2) s
      WHERE laboratory_id=$1 AND id=$2 RETURNING id,work_id,sku_id,unit,s.issued::numeric(14,4)::text AS issued,fulfilled::text AS fulfilled,quantity::text AS quantity,status`,[config.labId,r.id,requested])).rows[0];
     updated.push({reservation_id:row.id,work_id:row.work_id,sku_id:row.sku_id,unit:row.unit,issued:row.issued,fulfilled:row.fulfilled,quantity:row.quantity,status:row.status});
    }
    // 9. Evento congelado en la misma transacción (schema 1). Sin consumidor registrado hoy:
    //    es un tipo conocido diferido (dispatcher.deferredTypes): queda en el outbox sin intentos
    //    ni cuarentena hasta que exista consumidor; entonces se procesa con este contenido.
    const eventId=randomUUID();
    await c.query("INSERT INTO business_events(laboratory_id,id,order_id,actor_id,operation_id,type,revision,schema_version,content) VALUES($1,$2,$3,$4,$5,'material_surtido',1,'1',$6)",
     [config.labId,eventId,body.order_id,auth.user_id,key,{order_id:body.order_id,warehouse_id:body.warehouse_id,lab_date,reservations:updated,lines:movements}]);
    return {status:201,reference:body.order_id,result:{operation_id:key,order_id:body.order_id,warehouse_id:body.warehouse_id,event_id:eventId,reservations:updated,movements}};
   },
  });
 });
}
