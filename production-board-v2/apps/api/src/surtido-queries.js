import {z} from 'zod';
import {emisorDe} from './cambios.js';
import {ApiError,authFor,allowed,csrf} from './security.js';
import {parse,uuid} from './contracts.js';
import {orderHeader,PERMISSION} from './surtido.js';
import {evaluationInstant,availabilityForSkusSql,lotEligibilitySql} from './stock-availability.js';

// Fase 3.2 · consultas del flujo de surtido, acotadas a UNA orden. Solo lectura: cada respuesta
// sale de una transacción REPEATABLE READ READ ONLY (vista consistente, sin bloqueos de
// escritura). Laboratorio y actor salen de la sesión; permiso inventario.surtir con el alcance
// existente, evaluado contra el dentista solicitante de la orden. Cantidades como texto. E, C y L
// provienen de la definición compartida (stock-availability.js). Una consulta orienta: no
// garantiza disponibilidad futura; surtirMaterial decide bajo bloqueo.
const lotsQuery=z.strictObject({sku_id:uuid,warehouse_id:uuid});
const listQuery=z.strictObject({limit:z.coerce.number().int().min(1).max(50).optional().default(20),cursor:z.string().regex(/^[1-9][0-9]{0,17}$/).optional()});
const closeBody=z.strictObject({contract_version:z.literal('1'),order_id:uuid,reason:z.string().trim().min(1).max(500)});

async function readOnly(pool,fn) {
 const c=await pool.connect();
 try {await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');const result=await fn(c);await c.query('COMMIT');return result;}
 catch(e) {await c.query('ROLLBACK');throw e;} finally {c.release();}
}
async function authorizedOrder(c,config,req,orderId) {
 const auth=await authFor(c,config,req.cookies.innovatech_session);
 // Sin el permiso no se revela si la orden existe.
 if(!auth.grants.some(g=>g.permission===PERMISSION)) throw new ApiError(403,'NO_AUTORIZADO');
 const order=await orderHeader(c,config,orderId);
 if(!allowed(auth,PERMISSION,order.requesting_dentist_id)) throw new ApiError(403,'NO_AUTORIZADO');
 return {auth,order};
}
// Comprobante: DTO explícito desde datos persistidos. Cantidades surtidas desde stock_movements;
// estado y acumulado de cada reserva EN ESE MOMENTO desde el contenido congelado del evento,
// nunca desde el estado actual de la reserva. No depende de published_at.
async function receiptOf(c,config,event) {
 const lines=(await c.query(`SELECT m.id AS movement_id,m.work_id,w.position AS work_position,m.sku_id,s.code AS sku_code,s.display_name AS sku_name,
   m.lot_id,l.code AS lot_code,l.expires_at::text AS lot_expires_at,(-m.quantity)::text AS quantity,m.unit,m.warehouse_id
  FROM stock_movements m JOIN skus s ON (s.laboratory_id,s.id)=(m.laboratory_id,m.sku_id)
  JOIN stock_lots l ON (l.laboratory_id,l.id)=(m.laboratory_id,m.lot_id) JOIN works w ON (w.laboratory_id,w.id)=(m.laboratory_id,m.work_id)
  WHERE m.laboratory_id=$1 AND m.operation_id=$2 AND m.actor_id=$3 AND m.order_id=$4 AND m.movement_type='surtido' ORDER BY w.position,s.code,l.code,m.id`,
  [config.labId,event.operation_id,event.actor_id,event.order_id])).rows;
 const frozen=new Map((Array.isArray(event.content?.lines)?event.content.lines:[]).map(l=>[l.movement_id,l]));
 const actor=(await c.query('SELECT id,display_name FROM users WHERE laboratory_id=$1 AND id=$2',[config.labId,event.actor_id])).rows[0];
 const warehouse=(await c.query('SELECT id,code,display_name FROM warehouses WHERE laboratory_id=$1 AND id=$2',[config.labId,event.content?.warehouse_id])).rows[0]||null;
 const skuById=new Map(lines.map(l=>[l.sku_id,l]));const text=v=>typeof v==='string'?v:null;
 return {operation_id:event.operation_id,event_id:event.id,order_id:event.order_id,issued_at:event.created_at,lab_date:text(event.content?.lab_date),
  actor:{user_id:actor.id,display_name:actor.display_name},
  warehouse:warehouse&&{warehouse_id:warehouse.id,code:warehouse.code,display_name:warehouse.display_name},
  reservations:(Array.isArray(event.content?.reservations)?event.content.reservations:[]).map(r=>({reservation_id:text(r.reservation_id),work_id:text(r.work_id),sku_id:text(r.sku_id),
   sku_code:skuById.get(r.sku_id)?.sku_code??null,sku_name:skuById.get(r.sku_id)?.sku_name??null,unit:text(r.unit),issued:text(r.issued),fulfilled_after:text(r.fulfilled),quantity:text(r.quantity),status_after:text(r.status)})),
  lines:lines.map(l=>({movement_id:l.movement_id,reservation_id:text(frozen.get(l.movement_id)?.reservation_id),work_id:l.work_id,work_position:l.work_position,sku_id:l.sku_id,sku_code:l.sku_code,sku_name:l.sku_name,
   lot_id:l.lot_id,lot_code:l.lot_code,lot_expires_at:l.lot_expires_at,quantity:l.quantity,unit:l.unit})),
  dispatch:{event_type:'material_surtido',published:Boolean(event.published_at)}};
}

export function registerSurtidoQueries(app,pool,config,{clock}={}) {
 // Cierre explícito e idempotente de la clave propia, sin necesitar el payload original.
 // El trigger de operations comparte este bloqueo y rechaza futuras peticiones tardías.
 app.post('/api/v1/inventario/surtidos/:operationId/cerrar',{config:{acceso:{sesion:'permiso de surtido, solo operaciones del actor'}}},async req=>{
  const key=parse(uuid,req.params.operationId),body=parse(closeBody,req.body);
  const c=await pool.connect();
  try {
   await c.query('BEGIN');await c.query("SET LOCAL lock_timeout='5s'");
   const pre=await authFor(c,config,req.cookies.innovatech_session);csrf(req,pre,config);
   await c.query('SELECT public.intent_key_lock($1,$2,$3)',[config.labId,pre.user_id,key]);
   const auth=await authFor(c,config,req.cookies.innovatech_session,true);csrf(req,auth,config);
   const order=await orderHeader(c,config,body.order_id);
   if(!allowed(auth,PERMISSION,order.requesting_dentist_id)) throw new ApiError(403,'NO_AUTORIZADO');
   const args=[config.labId,auth.user_id,key];
   const own=(await c.query('SELECT command,status,result,order_id FROM operations WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3',args)).rows[0];
   let result;
   if(own) {
    if(own.command!=='surtirMaterial') throw new ApiError(409,'OPERACION_REUTILIZADA');
    if(own.order_id&&own.order_id!==body.order_id) throw new ApiError(409,'ORDEN_INCONSISTENTE');
    if(own.status==='confirmed') result={status:'confirmed',operation_id:key,event_id:own.result.event_id};
    else if(own.status==='rejected') result={status:'rejected',operation_id:key,code:own.result.code,message:own.result.message};
    else throw new ApiError(409,'OPERACION_EN_CURSO');
   } else {
    // 018: una clave ya cerrada como intención de resolución no admite este cierre (P0C03).
    await c.query('INSERT INTO surtido_intent_closures(laboratory_id,actor_id,operation_id,order_id,reason) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING',[...args,body.order_id,body.reason]).catch(e=>{throw e?.code==='P0C03'?new ApiError(409,'OPERACION_REUTILIZADA','La clave pertenece a otra intención.'):e;});
    const row=(await c.query('SELECT order_id,closed_at FROM surtido_intent_closures WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3',args)).rows[0];
    if(row.order_id!==body.order_id) throw new ApiError(409,'ORDEN_INCONSISTENTE');
    result={status:'closed',operation_id:key,order_id:row.order_id,closed_at:row.closed_at};
   }
   // El cierre de una clave deja marca (tabla con laboratory_id): se anuncia antes del COMMIT y se confirma después.
   const anunciado=result.status==='closed';if(anunciado)emisorDe(pool).anunciar();
   try {await c.query('COMMIT');} catch(e) {if(anunciado)emisorDe(pool).cancelar();throw e;}
   if(anunciado)emisorDe(pool).confirmar();
   return result;
  } catch(e) {await c.query('ROLLBACK');throw e;} finally {c.release();}
 });
 // Q1. Reservas de la orden.
 app.get('/api/v1/inventario/ordenes/:orderId/reservas',{config:{acceso:{sesion:'permiso de surtido (el manejador)'}}},req=>readOnly(pool,async c=>{
  const orderId=parse(uuid,req.params.orderId);await authorizedOrder(c,config,req,orderId);
  const {at,lab_date}=await evaluationInstant(c,config,clock);
  const rows=(await c.query(`SELECT r.id AS reservation_id,r.work_id,w.position AS work_position,r.sku_id,s.code AS sku_code,s.display_name AS sku_name,r.unit,
    r.warehouse_id,wh.code AS warehouse_code,wh.display_name AS warehouse_name,r.quantity::text AS quantity,r.fulfilled::text AS fulfilled,(r.quantity-r.fulfilled)::text AS pending,r.status
   FROM stock_reservations r JOIN works w ON (w.laboratory_id,w.id)=(r.laboratory_id,r.work_id) JOIN skus s ON (s.laboratory_id,s.id)=(r.laboratory_id,r.sku_id)
   JOIN warehouses wh ON (wh.laboratory_id,wh.id)=(r.laboratory_id,r.warehouse_id)
   WHERE r.laboratory_id=$1 AND r.order_id=$2 ORDER BY w.position,s.code,r.id`,[config.labId,orderId])).rows;
  return {order_id:orderId,evaluated_at:at,lab_date,timezone:config.laboratoryTimezone,reservations:rows};
 }));
 // Q2. Lotes para surtido de un SKU y almacén que correspondan a una reserva de la orden.
 app.get('/api/v1/inventario/ordenes/:orderId/lotes',{config:{acceso:{sesion:'permiso de surtido (el manejador)'}}},req=>readOnly(pool,async c=>{
  const orderId=parse(uuid,req.params.orderId),q=parse(lotsQuery,req.query);await authorizedOrder(c,config,req,orderId);
  const belongs=(await c.query('SELECT 1 FROM stock_reservations WHERE laboratory_id=$1 AND order_id=$2 AND sku_id=$3 AND warehouse_id=$4 LIMIT 1',[config.labId,orderId,q.sku_id,q.warehouse_id])).rowCount;
  if(!belongs) throw new ApiError(422,'SURTIDO_INCONSISTENTE','SURTIDO_INCONSISTENTE: el SKU y el almacén no corresponden a una reserva de la orden');
  const {at,lab_date}=await evaluationInstant(c,config,clock);
  const availability=(await c.query(availabilityForSkusSql,[config.labId,q.warehouse_id,[q.sku_id],lab_date])).rows[0];
  const sku=(await c.query('SELECT id,code,display_name,unit FROM skus WHERE laboratory_id=$1 AND id=$2',[config.labId,q.sku_id])).rows[0];
  const lotIds=(await c.query('SELECT id FROM stock_lots WHERE laboratory_id=$1 AND sku_id=$2',[config.labId,q.sku_id])).rows.map(r=>r.id);
  const eligibility=new Map((await c.query(lotEligibilitySql,[config.labId,lotIds,lab_date,q.warehouse_id])).rows.map(r=>[r.id,r]));
  const lots=(await c.query(`SELECT l.id AS lot_id,l.code,l.expires_at::text AS expires_at,coalesce(b.on_hand,0)::text AS on_hand
   FROM stock_lots l LEFT JOIN stock_balances b ON (b.laboratory_id,b.lot_id,b.sku_id,b.warehouse_id)=(l.laboratory_id,l.id,l.sku_id,$3)
   WHERE l.laboratory_id=$1 AND l.sku_id=$2 ORDER BY l.expires_at NULLS LAST,l.code,l.id`,[config.labId,q.sku_id,q.warehouse_id])).rows
   .map(l=>({...l,eligible:eligibility.get(l.lot_id).eligible,ineligible_reason:eligibility.get(l.lot_id).eligible?null:eligibility.get(l.lot_id).reason}));
  // E, C y L se devuelven UNA vez por clave (laboratorio, almacén, SKU); no son por lote.
  return {order_id:orderId,evaluated_at:at,lab_date,timezone:config.laboratoryTimezone,
   key:{warehouse_id:q.warehouse_id,sku_id:sku.id,sku_code:sku.code,sku_name:sku.display_name,unit:sku.unit,usable:availability.e,committed:availability.c,free:availability.l},lots};
 }));
 // Q3. Listado paginado de comprobantes de la orden, del más reciente al más antiguo (orden estable por secuencia).
 app.get('/api/v1/inventario/ordenes/:orderId/surtidos',{config:{acceso:{sesion:'permiso de surtido (el manejador)'}}},req=>readOnly(pool,async c=>{
  const orderId=parse(uuid,req.params.orderId),q=parse(listQuery,req.query);await authorizedOrder(c,config,req,orderId);
  const rows=(await c.query(`SELECT e.id AS event_id,e.operation_id,e.created_at AS issued_at,e.sequence::text AS sequence,u.display_name AS actor_name,
    jsonb_array_length(e.content->'lines') AS lines
   FROM business_events e JOIN users u ON (u.laboratory_id,u.id)=(e.laboratory_id,e.actor_id)
   WHERE e.laboratory_id=$1 AND e.order_id=$2 AND e.type='material_surtido' AND ($3::bigint IS NULL OR e.sequence<$3::bigint) ORDER BY e.sequence DESC LIMIT $4`,
   [config.labId,orderId,q.cursor??null,q.limit+1])).rows;
  const page=rows.slice(0,q.limit);
  return {order_id:orderId,items:page.map(({sequence,...item})=>item),next_cursor:rows.length>q.limit?page.at(-1).sequence:null};
 }));
 // RECUPERACIÓN de la intención PROPIA. Identidad completa de la operación, igual que runCommand:
 // (laboratorio del servidor, actor de la sesión, clave solicitada), acotada a surtirMaterial.
 // Dos actores pueden usar la misma clave: aquí nunca se devuelve la operación de otro.
 // `unknown` significa que ESTE actor no tiene resultado registrado con esa clave; no demuestra
 // que una petición suya no esté en curso ni que no vaya a confirmar después.
 app.get('/api/v1/inventario/surtidos/:operationId',{config:{acceso:{sesion:'permiso de surtido (el manejador)'}}},(req,reply)=>readOnly(pool,async c=>{
  const operationId=parse(uuid,req.params.operationId);
  const auth=await authFor(c,config,req.cookies.innovatech_session);
  if(!auth.grants.some(g=>g.permission===PERMISSION)) throw new ApiError(403,'NO_AUTORIZADO');
  const own=(await c.query("SELECT status,result FROM operations WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3 AND command='surtirMaterial'",[config.labId,auth.user_id,operationId])).rows[0];
  const closed=(await c.query('SELECT order_id,closed_at FROM surtido_intent_closures WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3',[config.labId,auth.user_id,operationId])).rows[0];
  if(closed) {
   const order=await orderHeader(c,config,closed.order_id);
   if(!allowed(auth,PERMISSION,order.requesting_dentist_id)) throw new ApiError(403,'NO_AUTORIZADO');
   return {status:'closed',operation_id:operationId,...closed};
  }
  if(own?.status==='rejected') return {status:'rejected',operation_id:operationId,code:String(own.result?.code??'RECHAZADO'),message:String(own.result?.message??'')};
  if(own?.status!=='confirmed') return reply.code(202).send({status:'unknown',operation_id:operationId,code:'DESCONOCIDA_O_EN_CURSO'});
  const events=(await c.query("SELECT * FROM business_events WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3 AND type='material_surtido'",[config.labId,auth.user_id,operationId])).rows;
  if(events.length!==1) throw new ApiError(409,'COMPROBANTE_INCONSISTENTE',`COMPROBANTE_INCONSISTENTE: ${events.length} eventos para la operación confirmada`);
  const order=await orderHeader(c,config,events[0].order_id);
  if(!allowed(auth,PERMISSION,order.requesting_dentist_id)) throw new ApiError(403,'NO_AUTORIZADO');
  return {status:'confirmed',receipt:await receiptOf(c,config,events[0])};
 }));
 // COMPROBANTE COMPARTIDO por event_id (clave primaria con el laboratorio): inequívoco entre
 // actores. Lo consulta cualquier usuario con inventario.surtir y alcance sobre la orden del evento.
 app.get('/api/v1/inventario/comprobantes/:eventId',{config:{acceso:{sesion:'permiso de surtido (el manejador)'}}},req=>readOnly(pool,async c=>{
  const eventId=parse(uuid,req.params.eventId);
  const auth=await authFor(c,config,req.cookies.innovatech_session);
  if(!auth.grants.some(g=>g.permission===PERMISSION)) throw new ApiError(403,'NO_AUTORIZADO');
  const event=(await c.query("SELECT * FROM business_events WHERE laboratory_id=$1 AND id=$2 AND type='material_surtido'",[config.labId,eventId])).rows[0];
  if(!event) throw new ApiError(404,'COMPROBANTE_INEXISTENTE');
  const order=await orderHeader(c,config,event.order_id);
  if(!allowed(auth,PERMISSION,order.requesting_dentist_id)) throw new ApiError(403,'NO_AUTORIZADO');
  return {receipt:await receiptOf(c,config,event)};
 }));
}
