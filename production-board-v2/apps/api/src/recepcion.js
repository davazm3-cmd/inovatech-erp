import {randomUUID,createHash} from 'node:crypto';
import {emisorDe} from './cambios.js';
import {z} from 'zod';
import {reintentarFaltantes} from './dominio/espera-material.js';
import {ApiError,authFor,csrf} from './security.js';
import {parse,uuid} from './contracts.js';
import {commandRunner} from './commands.js';
import {lockStockKeys} from './inventory.js';
import {evaluationInstant} from './stock-availability.js';
import {validateQuantity,DemandError} from './effective-demand.js';
import {searchActiveSkus} from './sku-catalog.js';
import {NO_CADUCA,skusSinCaducidad,caducidadNueva} from './dominio/caducidad.js';
import {ocultosPorConteo,exigirPiezaEntera} from './dominio/inventarios.js';
import {fechaDiaTexto, fechaDiaTextoSql} from '../../../shared/fechas-texto.js';

// Fase 3.3 · recepción de materiales. Entrada general al libro mayor: no se asigna a una orden y no
// cambia reservas (una faltante sigue siendo demanda sin protección). Decisiones confirmadas por el
// usuario (2026-09-27):
//  A. Solo se reciben lotes con vencimiento conocido y vigente a la fecha del laboratorio. D18 (2026-10-04): en una categoría
//     configurada como «no caduca», el lote nuevo puede llegar sin fecha y queda «no caduca» ('infinity'), que es un dato
//     conocido; sin dato (NULL) sigue sin recibirse.
//  B. La referencia es obligatoria e informativa: no impide repetirla en otra recepción.
//  C. inventario.recibir (alcance laboratorio) registra; inventario.leer (alcance laboratorio)
//     consulta recepciones e historial. Ninguno se concede automáticamente.
//  D. Se puede dar de alta un lote con código y vencimiento; si el código ya existe para el SKU se
//     reutiliza su identidad y vencimiento, y un vencimiento distinto se rechaza sin corregir nada.
//
// Protocolo de bloqueo (orden único): 1) identidad de lotes nuevos, INSERT ... ON CONFLICT DO NOTHING
// por (sku_id, código) en orden ascendente: el índice único serializa a quien crea el mismo código,
// aunque sea en otro almacén; 2) lockStockKeys UNA vez para el almacén (advisory por SKU y filas de
// saldo); 3) instante de evaluación; 4) validaciones definitivas; 5) cabecera y movimientos. Nadie
// toma inventario antes que lotes, así que no se forma un ciclo entre ambos recursos.
export const RECEIVE='inventario.recibir',READ='inventario.leer';
const MAX_LINES=100; // límite técnico (bodyLimit 256 KiB), no regla de negocio
const MAX_ON_HAND='9999999999.9999'; // capacidad de stock_balances.on_hand numeric(14,4)
const lotCode=z.string().min(1).max(60).regex(/^[A-Za-z0-9][A-Za-z0-9._\-/]*$/);
const existingLine=z.strictObject({sku_id:uuid,lot_id:uuid,quantity:z.string().max(20)});
// D18 (fase 17): un lote nuevo puede ir sin fecha si su categoría está configurada como «no caduca».
const newLotLine=z.strictObject({sku_id:uuid,new_lot:z.strictObject({code:lotCode,expires_at:z.iso.date().nullable()}),quantity:z.string().max(20)});
const receptionBody=z.strictObject({contract_version:z.literal('1'),warehouse_id:uuid,reference:z.string().trim().min(1).max(200),
 lines:z.array(z.union([existingLine,newLotLine])).min(1).max(MAX_LINES)});
const closeBody=z.strictObject({contract_version:z.literal('1'),reason:z.string().trim().min(1).max(500)});
const STATUS={NO_AUTORIZADO:403,RECEPCION_INCONSISTENTE:422,LOTE_NO_ELEGIBLE:409,LOTE_INCOMPATIBLE:409,CAPACIDAD_EXCEDIDA:409,CADUCIDAD_REQUERIDA:422};
const fail=(code,detail)=>{throw new ApiError(STATUS[code]??422,code,`${code}: ${detail}`);};

export function labScope(auth,permission) {return auth.grants.some(g=>g.permission===permission&&g.scope==='laboratorio');}
function requireAny(auth,...permissions) {if(!permissions.some(p=>labScope(auth,p))) throw new ApiError(403,'NO_AUTORIZADO');}

// Acuse cerrado: se reproyecta desde el resultado persistido, nunca se reenvía JSON arbitrario.
const text=v=>typeof v==='string'?v:null;
export function receptionReceipt(result) {
 if(result?.code) return {code:result.code,message:result.message,operation_id:result.operation_id};
 return {operation_id:text(result.operation_id),reception_id:text(result.reception_id),received_at:text(result.received_at),lab_date:text(result.lab_date),
  warehouse_id:text(result.warehouse_id),reference:text(result.reference),
  lines:(result.lines||[]).map(l=>({movement_id:text(l.movement_id),sku_id:text(l.sku_id),lot_id:text(l.lot_id),lot_code:text(l.lot_code),lot_expires_at:text(l.lot_expires_at),lot_created:l.lot_created===true,quantity:text(l.quantity),unit:text(l.unit)}))};
}

// Comprobante compartido: DTO explícito desde la cabecera y SUS movimientos. Las cantidades salen de
// stock_movements, nunca del saldo actual.
async function receiptOf(c,config,reception) {
 const lines=(await c.query(`SELECT m.id AS movement_id,m.sku_id,s.code AS sku_code,s.display_name AS sku_name,m.unit,m.lot_id,l.code AS lot_code,
   l.expires_at::text AS lot_expires_at,m.quantity::text AS quantity,(m.lot_id=ANY($5::uuid[])) AS lot_created
  FROM stock_movements m JOIN skus s ON (s.laboratory_id,s.id)=(m.laboratory_id,m.sku_id) JOIN stock_lots l ON (l.laboratory_id,l.id)=(m.laboratory_id,m.lot_id)
  WHERE m.laboratory_id=$1 AND m.actor_id=$2 AND m.operation_id=$3 AND m.movement_type='recepcion' AND m.warehouse_id=$4 ORDER BY s.code,l.code,m.id`,
  [config.labId,reception.actor_id,reception.operation_id,reception.warehouse_id,reception.created_lot_ids])).rows;
 const who=(await c.query('SELECT u.display_name,w.code,w.display_name AS warehouse_name FROM users u,warehouses w WHERE u.laboratory_id=$1 AND u.id=$2 AND w.laboratory_id=$1 AND w.id=$3',
  [config.labId,reception.actor_id,reception.warehouse_id])).rows[0];
 return {reception_id:reception.id,operation_id:reception.operation_id,received_at:reception.received_at,lab_date:reception.lab_date,reference:reception.reference,
  actor:{user_id:reception.actor_id,display_name:who.display_name},warehouse:{warehouse_id:reception.warehouse_id,code:who.code,display_name:who.warehouse_name},lines};
}
const receptionSelect="SELECT id,actor_id,operation_id,warehouse_id,reference,lab_date::text AS lab_date,created_lot_ids,received_at FROM stock_receptions";

async function readOnly(pool,fn) {
 const c=await pool.connect();
 try {await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');const result=await fn(c);await c.query('COMMIT');return result;}
 catch(e) {await c.query('ROLLBACK');throw e;} finally {c.release();}
}
// Cursor opaco y estricto sobre (clave de orden, id) LIGADO a sus filtros: incluye una huella de
// la consulta (ruta + filtros) y se rechaza con CURSOR_INCOMPATIBLE si se reutiliza con otros.
// Los instantes viajan como texto de PostgreSQL para no perder microsegundos en JavaScript.
const fingerprint=filters=>createHash('sha256').update(JSON.stringify(Object.entries(filters).filter(([,v])=>v!==undefined&&v!==null).sort())).digest('base64url').slice(0,22);
const encodeCursor=(parts,fp)=>Buffer.from(JSON.stringify([...parts,fp])).toString('base64url');
function decodeCursor(value,fp,shape) {
 if(value===undefined) return null;
 let parts;
 try {parts=JSON.parse(Buffer.from(value,'base64url').toString());} catch {throw new ApiError(400,'DATOS_INVALIDOS','Cursor inválido.');}
 if(!Array.isArray(parts)||parts.length!==shape.length+1||!parts.every(p=>typeof p==='string')||!shape.every((re,i)=>re.test(parts[i]))) throw new ApiError(400,'DATOS_INVALIDOS','Cursor inválido.');
 if(parts.at(-1)!==fp) throw new ApiError(400,'CURSOR_INCOMPATIBLE','El cursor pertenece a otra consulta; vuelve a la primera página.');
 return parts.slice(0,-1);
}
const AT=/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d{1,6})?\+00$/,ID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const LOT_KEY=/^(\d{4}-\d{2}-\d{2}|infinity)$/,CODE=/^[A-Za-z0-9][A-Za-z0-9._\-/ ]{0,99}$/;
const cursorParam=z.string().max(400).regex(/^[A-Za-z0-9_-]+$/).optional();
const limitParam=z.coerce.number().int().min(1).max(50).optional().default(20);

export function registerRecepcion(app,pool,config,{afterReceptionMovement,clock}={}) {
 const runCommand=commandRunner(pool,config);
 app.post('/api/v1/inventario/recepciones',{config:{acceso:{sesion:'inventario.recibir en authorize del comando'}}},(req,reply)=>{
  const body=parse(receptionBody,req.body),key=parse(uuid,req.headers['idempotency-key']);
  // Forma antes de tocar la base: cantidades textuales exactas y sin líneas repetidas.
  try {
   const seen=new Set();
   for(const l of body.lines) {
    validateQuantity(l.quantity,`SKU ${l.sku_id}`);
    const k=l.lot_id?`${l.sku_id}|id:${l.lot_id}`:`${l.sku_id}|code:${l.new_lot.code}`;
    if(seen.has(k)) fail('RECEPCION_INCONSISTENTE',`línea repetida para SKU ${l.sku_id}`);
    seen.add(k);
   }
  } catch(e) {throw e instanceof DemandError?new ApiError(422,'RECEPCION_INCONSISTENTE',e.message.replace(/^RESOLUCION_INCONSISTENTE/,'RECEPCION_INCONSISTENTE')):e;}
  return runCommand({req,reply,name:'recibirMaterial',key,body,receipt:receptionReceipt,
   authorize:async({auth})=>{if(!labScope(auth,RECEIVE)) throw new ApiError(403,'NO_AUTORIZADO');},
   execute:async({client:c,auth,key})=>{
    const warehouse=(await c.query('SELECT id FROM warehouses WHERE laboratory_id=$1 AND id=$2 AND active',[config.labId,body.warehouse_id])).rows[0];
    if(!warehouse) fail('RECEPCION_INCONSISTENTE',`almacén ${body.warehouse_id} inexistente o inactivo`);
    const skuIds=[...new Set(body.lines.map(l=>l.sku_id))];
    const skus=new Map((await c.query('SELECT id,unit FROM skus WHERE laboratory_id=$1 AND id=ANY($2::uuid[]) AND active',[config.labId,skuIds])).rows.map(s=>[s.id,s]));
    for(const id of skuIds) if(!skus.has(id)) fail('RECEPCION_INCONSISTENTE',`SKU ${id} inexistente o inactivo`);
    // D5 (David, 2026-10-30): un artículo de pieza entera no entra en fracciones.
    for(const l of body.lines) await exigirPiezaEntera(c,config,{skuId:l.sku_id,quantity:l.quantity});
    // Lotes existentes: del laboratorio y del SKU de la línea.
    const existingIds=body.lines.filter(l=>l.lot_id).map(l=>l.lot_id);
    const existing=new Map((await c.query('SELECT id,sku_id,code,expires_at::text AS expires_at FROM stock_lots WHERE laboratory_id=$1 AND id=ANY($2::uuid[])',[config.labId,existingIds])).rows.map(l=>[l.id,l]));
    // 1. Identidad de lotes nuevos en orden (sku_id, código). Nunca se sobrescribe un lote existente. Sin fecha solo en una
    //    categoría «no caduca» (D18).
    const created=new Set(),byCode=new Map();
    const sinCaducidad=body.lines.some(l=>l.new_lot&&l.new_lot.expires_at===null)?await skusSinCaducidad(c,config,skuIds):new Set();
    for(const l of body.lines.filter(x=>x.new_lot).sort((a,b)=>a.sku_id<b.sku_id?-1:a.sku_id>b.sku_id?1:a.new_lot.code<b.new_lot.code?-1:a.new_lot.code>b.new_lot.code?1:0)) {
     const expires=caducidadNueva(l.new_lot.expires_at,sinCaducidad.has(l.sku_id));
     if(expires===null) fail('CADUCIDAD_REQUERIDA',`el lote ${l.new_lot.code} necesita fecha de caducidad: su categoría no está configurada como «no caduca»`);
     const inserted=(await c.query('INSERT INTO stock_lots(laboratory_id,id,sku_id,code,expires_at) VALUES($1,$2,$3,$4,$5::date) ON CONFLICT (laboratory_id,sku_id,code) DO NOTHING RETURNING id',
      [config.labId,randomUUID(),l.sku_id,l.new_lot.code,expires])).rows[0];
     const lot=(await c.query('SELECT id,sku_id,code,expires_at::text AS expires_at FROM stock_lots WHERE laboratory_id=$1 AND sku_id=$2 AND code=$3',[config.labId,l.sku_id,l.new_lot.code])).rows[0];
     if(inserted) created.add(lot.id);
     else if(lot.expires_at!==expires) fail('LOTE_INCOMPATIBLE',`el lote ${l.new_lot.code} ya existe para el SKU ${l.sku_id} con vencimiento ${lot.expires_at===NO_CADUCA?'«no caduca»':lot.expires_at?fechaDiaTexto(lot.expires_at):'sin fecha'}, no ${expires===NO_CADUCA?'«no caduca»':fechaDiaTexto(expires)}`);
     byCode.set(`${l.sku_id}|${l.new_lot.code}`,lot);
    }
    const lines=body.lines.map(l=>{
     const lot=l.lot_id?existing.get(l.lot_id):byCode.get(`${l.sku_id}|${l.new_lot.code}`);
     if(!lot) fail('RECEPCION_INCONSISTENTE',`lote ${l.lot_id} inexistente en el laboratorio`);
     if(lot.sku_id!==l.sku_id) fail('RECEPCION_INCONSISTENTE',`lote ${lot.id} no pertenece al SKU ${l.sku_id}`);
     return {sku_id:l.sku_id,lot,quantity:l.quantity,unit:skus.get(l.sku_id).unit};
    });
    const positions=new Set();
    for(const l of lines) {const k=`${l.sku_id}|${l.lot.id}`;if(positions.has(k)) fail('RECEPCION_INCONSISTENTE',`el lote ${l.lot.code} aparece dos veces para el SKU ${l.sku_id}`);positions.add(k);}
    // 2. Inventario una sola vez, en el orden global. 3. Instante tras los bloqueos.
    await lockStockKeys(c,config,warehouse.id,skuIds);
    const {lab_date}=await evaluationInstant(c,config,clock);
    // 4. Vencimiento (decisión A) y capacidad de cada posición, en numeric dentro de PostgreSQL.
    const dates=(await c.query("SELECT x->>'lot_id' AS lot_id,(x->>'expires_at') IS NOT NULL AND (x->>'expires_at')::date>=$1::date AS ok FROM jsonb_array_elements($2::jsonb) x",
     [lab_date,JSON.stringify(lines.map(l=>({lot_id:l.lot.id,expires_at:l.lot.expires_at})))])).rows;
    for(const d of dates) if(!d.ok) {const lot=lines.find(l=>l.lot.id===d.lot_id).lot;fail('LOTE_NO_ELEGIBLE',`lote ${lot.code} ${lot.expires_at?`vencido el ${fechaDiaTexto(lot.expires_at)}`:'sin fecha de vencimiento'} (fecha del laboratorio ${fechaDiaTexto(lab_date)}); solo se reciben lotes vigentes con vencimiento conocido`);}
    const over=(await c.query(`SELECT x->>'lot_id' AS lot_id,(coalesce(b.on_hand,0)+(x->>'quantity')::numeric(14,4))::text AS total
     FROM jsonb_array_elements($3::jsonb) x LEFT JOIN stock_balances b ON (b.laboratory_id,b.sku_id,b.lot_id,b.warehouse_id)=($1,(x->>'sku_id')::uuid,(x->>'lot_id')::uuid,$2)
     WHERE coalesce(b.on_hand,0)+(x->>'quantity')::numeric(14,4)>$4::numeric LIMIT 1`,
     [config.labId,warehouse.id,JSON.stringify(lines.map(l=>({sku_id:l.sku_id,lot_id:l.lot.id,quantity:l.quantity}))),MAX_ON_HAND])).rows[0];
    if(over) fail('CAPACIDAD_EXCEDIDA',`el saldo del lote ${lines.find(l=>l.lot.id===over.lot_id).lot.code} quedaría en ${over.total}, por encima de ${MAX_ON_HAND}`);
    // 5. Cabecera y movimientos positivos; el saldo cambia solo por el trigger del libro mayor.
    const receptionId=randomUUID();
    const header=(await c.query('INSERT INTO stock_receptions(laboratory_id,id,actor_id,operation_id,warehouse_id,reference,lab_date,created_lot_ids) VALUES($1,$2,$3,$4,$5,$6,$7::date,$8::uuid[]) RETURNING received_at',
     [config.labId,receptionId,auth.user_id,key,warehouse.id,body.reference,lab_date,[...created]])).rows[0];
    const out=[];
    for(const l of lines) {
     const id=randomUUID();
     try {
      const q=(await c.query(`INSERT INTO stock_movements(laboratory_id,id,sku_id,lot_id,warehouse_id,movement_type,quantity,unit,actor_id,operation_id,reason)
       VALUES($1,$2,$3,$4,$5,'recepcion',$6::numeric,$7,$8,$9,'recepción '||$10) RETURNING quantity::text AS q`,[config.labId,id,l.sku_id,l.lot.id,warehouse.id,l.quantity,l.unit,auth.user_id,key,receptionId])).rows[0].q;
      out.push({movement_id:id,sku_id:l.sku_id,lot_id:l.lot.id,lot_code:l.lot.code,lot_expires_at:l.lot.expires_at,lot_created:created.has(l.lot.id),quantity:q,unit:l.unit});
     } catch(e) {
      // Defensa: la validación previa bajo bloqueo ya lo impide; un desbordamiento nunca queda sin clasificar.
      if(e?.code==='22003') fail('CAPACIDAD_EXCEDIDA',`el saldo del lote ${l.lot.code} excede ${MAX_ON_HAND}`);
      throw e;
     }
     if(afterReceptionMovement) await afterReceptionMovement({client:c,index:out.length,movement:out.at(-1)});
    }
    // David (2026-12-07): lo que entra cubre las reservas «faltante» de esas claves y libera los trabajos que esperaban.
    for(const k of new Map(lines.map(l=>[l.sku_id,l])).values()) await reintentarFaltantes(c,config,{sku_id:k.sku_id,warehouse_id:warehouse.id,actor:auth.user_id,operation:key});
    return {status:201,reference:null,result:{operation_id:key,reception_id:receptionId,received_at:header.received_at.toISOString(),lab_date,warehouse_id:warehouse.id,reference:body.reference,lines:out}};
   },
  });
 });

 // Recuperación de la intención PROPIA: identidad completa (laboratorio, actor de la sesión, clave).
 // `unknown` no demuestra que la petición haya terminado; `closed` es un cierre sin recepción.
 app.get('/api/v1/inventario/recepciones/intenciones/:operationId',{config:{acceso:{sesion:'inventario.recibir, solo operaciones del actor'}}},(req,reply)=>readOnly(pool,async c=>{
  const key=parse(uuid,req.params.operationId);
  const auth=await authFor(c,config,req.cookies.innovatech_session);
  if(!labScope(auth,RECEIVE)) throw new ApiError(403,'NO_AUTORIZADO');
  const args=[config.labId,auth.user_id,key];
  const closed=(await c.query('SELECT closed_at FROM recepcion_intent_closures WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3',args)).rows[0];
  if(closed) return {status:'closed',operation_id:key,closed_at:closed.closed_at};
  const own=(await c.query('SELECT command,status,result FROM operations WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3',args)).rows[0];
  if(own&&own.command!=='recibirMaterial') throw new ApiError(409,'OPERACION_REUTILIZADA');
  if(own?.status==='rejected') return {status:'rejected',operation_id:key,code:String(own.result?.code??'RECHAZADO'),message:String(own.result?.message??'')};
  if(own?.status!=='confirmed') return reply.code(202).send({status:'unknown',operation_id:key,code:'DESCONOCIDA_O_EN_CURSO'});
  const reception=(await c.query(`${receptionSelect} WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3`,args)).rows[0];
  return {status:'confirmed',receipt:await receiptOf(c,config,reception)};
 }));
 // Cierre explícito e idempotente de la clave propia sin payload. Comparte el bloqueo de identidad
 // con el trigger de operations: una petición tardía con esa clave queda rechazada para siempre.
 // Nunca cancela una recepción confirmada: si existe resultado, lo devuelve.
 app.post('/api/v1/inventario/recepciones/intenciones/:operationId/cerrar',{config:{acceso:{sesion:'inventario.recibir, solo operaciones del actor'}}},async req=>{
  const key=parse(uuid,req.params.operationId),body=parse(closeBody,req.body);
  const c=await pool.connect();
  try {
   await c.query('BEGIN');await c.query("SET LOCAL lock_timeout='5s'");
   const pre=await authFor(c,config,req.cookies.innovatech_session);csrf(req,pre,config);
   await c.query('SELECT public.intent_key_lock($1,$2,$3)',[config.labId,pre.user_id,key]);
   const auth=await authFor(c,config,req.cookies.innovatech_session,true);csrf(req,auth,config);
   if(!labScope(auth,RECEIVE)) throw new ApiError(403,'NO_AUTORIZADO');
   const args=[config.labId,auth.user_id,key];
   const own=(await c.query('SELECT command,status,result FROM operations WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3',args)).rows[0];
   let result;
   if(own) {
    if(own.command!=='recibirMaterial') throw new ApiError(409,'OPERACION_REUTILIZADA');
    if(own.status==='confirmed') result={status:'confirmed',operation_id:key,reception_id:own.result.reception_id};
    else if(own.status==='rejected') result={status:'rejected',operation_id:key,code:own.result.code,message:own.result.message};
    else throw new ApiError(409,'OPERACION_EN_CURSO');
   } else {
    // 018: una clave ya cerrada como intención de resolución no admite este cierre (P0C03).
    await c.query('INSERT INTO recepcion_intent_closures(laboratory_id,actor_id,operation_id,reason) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',[...args,body.reason]).catch(e=>{throw e?.code==='P0C03'?new ApiError(409,'OPERACION_REUTILIZADA','La clave pertenece a otra intención.'):e;});
    const row=(await c.query('SELECT closed_at FROM recepcion_intent_closures WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3',args)).rows[0];
    result={status:'closed',operation_id:key,closed_at:row.closed_at};
   }
   // El cierre de una clave deja marca (tabla con laboratory_id): se anuncia antes del COMMIT y se confirma después.
   const anunciado=result.status==='closed';if(anunciado)emisorDe(pool).anunciar();
   try {await c.query('COMMIT');} catch(e) {if(anunciado)emisorDe(pool).cancelar();throw e;}
   if(anunciado)emisorDe(pool).confirmar();
   return result;
  } catch(e) {await c.query('ROLLBACK');throw e;} finally {c.release();}
 });

 // Q1. Catálogo seleccionable: SKU activos (búsqueda y cursor por código) y almacenes activos.
 app.get('/api/v1/inventario/recepcion/catalogo',{config:{acceso:{sesion:'inventario.recibir (el manejador)'}}},req=>readOnly(pool,async c=>{
  // D1: el cursor ya no transporta el código (skus.code es text sin máximo): es el formato opaco de
  // este módulo, [sku_id del último elemento, huella de la consulta], ligado a q. El código de
  // continuación se resuelve aquí, en la misma transacción; el orden por código no cambia. Un cursor
  // anterior (el código en claro) o ajeno responde 400 controlado: se reinicia desde la primera página.
  const q=parse(z.strictObject({q:z.string().max(100).optional().default(''),limit:limitParam,cursor:cursorParam}),req.query);
  const auth=await authFor(c,config,req.cookies.innovatech_session);requireAny(auth,RECEIVE,READ);
  const fp=fingerprint({route:'catalogo',q:q.q});
  const [afterId]=decodeCursor(q.cursor,fp,[ID])??[];
  let afterCode=null;
  if(afterId) {
   afterCode=(await c.query('SELECT code FROM skus WHERE laboratory_id=$1 AND id=$2',[config.labId,afterId])).rows[0]?.code??null;
   if(afterCode===null) throw new ApiError(400,'DATOS_INVALIDOS','Cursor inválido.');
  }
  const rows=await searchActiveSkus(c,config,{q:q.q,limit:q.limit,afterCode});
  const warehouses=(await c.query('SELECT id AS warehouse_id,code,display_name AS name FROM warehouses WHERE laboratory_id=$1 AND active ORDER BY code',[config.labId])).rows;
  // D18: no_expiry indica si la categoría del artículo está configurada como «no caduca» (el lote nuevo admite ir sin fecha).
  const sinCaducidad=await skusSinCaducidad(c,config,rows.slice(0,q.limit).map(r=>r.sku_id));
  const page=rows.slice(0,q.limit).map(r=>({...r,no_expiry:sinCaducidad.has(r.sku_id)}));
  return {skus:page,next_cursor:rows.length>q.limit?encodeCursor([page.at(-1).sku_id],fp):null,warehouses};
 }));
 // Q2. Lotes del SKU con sus datos persistidos, existencia física en el almacén y si se pueden recibir.
 // Paginados y estables por (vencimiento, con los sin fecha al final; código; id). Límite por
 // petición; el cursor queda ligado al SKU y al almacén de la consulta.
 app.get('/api/v1/inventario/recepcion/lotes',{config:{acceso:{sesion:'inventario.recibir o inventario.leer (el manejador)'}}},req=>readOnly(pool,async c=>{
  const q=parse(z.strictObject({sku_id:uuid,warehouse_id:uuid,limit:z.coerce.number().int().min(1).max(100).optional().default(50),cursor:cursorParam}),req.query);
  const auth=await authFor(c,config,req.cookies.innovatech_session);requireAny(auth,RECEIVE,READ);
  const fp=fingerprint({route:'lotes',sku_id:q.sku_id,warehouse_id:q.warehouse_id});
  const cursor=decodeCursor(q.cursor,fp,[LOT_KEY,CODE,ID]);
  const sku=(await c.query('SELECT id AS sku_id,code,display_name AS name,unit FROM skus WHERE laboratory_id=$1 AND id=$2 AND active',[config.labId,q.sku_id])).rows[0];
  const wh=(await c.query('SELECT id FROM warehouses WHERE laboratory_id=$1 AND id=$2 AND active',[config.labId,q.warehouse_id])).rows[0];
  if(!sku||!wh) throw new ApiError(422,'RECEPCION_INCONSISTENTE','RECEPCION_INCONSISTENTE: SKU o almacén inexistente o inactivo');
  const {at,lab_date}=await evaluationInstant(c,config,clock);
  const rows=(await c.query(`SELECT l.id AS lot_id,l.code,l.expires_at::text AS expires_at,coalesce(l.expires_at,'infinity'::date)::text AS sort_key,coalesce(b.on_hand,0)::text AS on_hand,
    (l.expires_at IS NOT NULL AND l.expires_at>=$4::date) AS receivable,
    CASE WHEN l.expires_at IS NULL THEN 'sin fecha de vencimiento' WHEN l.expires_at<$4::date THEN 'vencido el '||${fechaDiaTextoSql('l.expires_at')} END AS not_receivable_reason
   FROM stock_lots l LEFT JOIN stock_balances b ON (b.laboratory_id,b.lot_id,b.sku_id,b.warehouse_id)=(l.laboratory_id,l.id,l.sku_id,$3)
   WHERE l.laboratory_id=$1 AND l.sku_id=$2
    AND ($5::date IS NULL OR (coalesce(l.expires_at,'infinity'::date),l.code,l.id)>($5::date,$6::text,$7::uuid))
   ORDER BY coalesce(l.expires_at,'infinity'::date),l.code,l.id LIMIT $8`,[config.labId,q.sku_id,q.warehouse_id,lab_date,cursor?.[0]??null,cursor?.[1]??null,cursor?.[2]??null,q.limit+1])).rows;
  const page=rows.slice(0,q.limit),lastRow=page.at(-1);
  // D6 (c): quien cuenta este artículo a ciegas puede recibir en sus lotes, pero sin ver su existencia.
  const ocultos=await ocultosPorConteo(c,config,auth),oculto=!ocultos.visible(sku.sku_id);
  return {evaluated_at:at,lab_date,timezone:config.laboratoryTimezone,sku,warehouse_id:q.warehouse_id,
   lots:page.map(({sort_key,...l})=>(oculto?{...l,on_hand:null}:l)),next_cursor:rows.length>q.limit?encodeCursor([lastRow.sort_key,lastRow.code,lastRow.lot_id],fp):null,
   ...(oculto?{blind_count:ocultos.aviso}:{})};
 }));
 // Q3. Listado paginado de recepciones (más reciente primero, cursor estable por instante e id).
 app.get('/api/v1/inventario/recepciones',{config:{acceso:{sesion:'inventario.leer (el manejador)'}}},req=>readOnly(pool,async c=>{
  const q=parse(z.strictObject({limit:limitParam,cursor:cursorParam}),req.query);
  const auth=await authFor(c,config,req.cookies.innovatech_session);requireAny(auth,READ);
  const fp=fingerprint({route:'recepciones'});
  const cursor=decodeCursor(q.cursor,fp,[AT,ID]);
  const rows=(await c.query(`SELECT r.id AS reception_id,r.operation_id,r.received_at,(r.received_at AT TIME ZONE 'UTC')::text||'+00' AS at_text,r.lab_date::text AS lab_date,r.reference,
    u.display_name AS actor_name,w.code AS warehouse_code,(SELECT count(*)::int FROM stock_movements m WHERE m.laboratory_id=r.laboratory_id AND m.actor_id=r.actor_id AND m.operation_id=r.operation_id AND m.movement_type='recepcion') AS lines
   FROM stock_receptions r JOIN users u ON (u.laboratory_id,u.id)=(r.laboratory_id,r.actor_id) JOIN warehouses w ON (w.laboratory_id,w.id)=(r.laboratory_id,r.warehouse_id)
   WHERE r.laboratory_id=$1 AND ($2::timestamptz IS NULL OR (r.received_at,r.id)<($2::timestamptz,$3::uuid)) ORDER BY r.received_at DESC,r.id DESC LIMIT $4`,
   [config.labId,cursor?.[0]??null,cursor?.[1]??null,q.limit+1])).rows;
  const page=rows.slice(0,q.limit);
  return {items:page.map(({at_text,...r})=>r),next_cursor:rows.length>q.limit?encodeCursor([page.at(-1).at_text,page.at(-1).reception_id],fp):null};
 }));
 // Q4. Comprobante compartido por reception_id.
 app.get('/api/v1/inventario/recepciones/:receptionId',{config:{acceso:{sesion:'inventario.leer (el manejador)'}}},req=>readOnly(pool,async c=>{
  const id=parse(uuid,req.params.receptionId);
  const auth=await authFor(c,config,req.cookies.innovatech_session);requireAny(auth,READ);
  const reception=(await c.query(`${receptionSelect} WHERE laboratory_id=$1 AND id=$2`,[config.labId,id])).rows[0];
  if(!reception) throw new ApiError(404,'RECEPCION_INEXISTENTE');
  return {receipt:await receiptOf(c,config,reception)};
 }));
 // Q5. Historial paginado de movimientos: entradas (cantidad positiva) y salidas (negativa), sin
 // sumar entre SKU ni unidades. Filtros estrictos; al menos uno de SKU, lote o almacén.
 // Tiempo: `desde`/`hasta` son instantes INCLUSIVOS (sin cambios). `dia_desde`/`dia_hasta` son
 // días del laboratorio: [inicio de dia_desde, inicio del día siguiente a dia_hasta), derivados en
 // PostgreSQL con la zona IANA configurada; incluyen todas las fracciones del último día. No se
 // combinan instantes y días en una misma consulta.
 app.get('/api/v1/inventario/movimientos',{config:{acceso:{sesion:'inventario.leer (el manejador)'}}},req=>readOnly(pool,async c=>{
  const q=parse(z.strictObject({sku_id:uuid.optional(),lot_id:uuid.optional(),warehouse_id:uuid.optional(),desde:z.iso.datetime({offset:true}).optional(),hasta:z.iso.datetime({offset:true}).optional(),
   dia_desde:z.iso.date().optional(),dia_hasta:z.iso.date().optional(),limit:limitParam,cursor:cursorParam}),req.query);
  if(!q.sku_id&&!q.lot_id&&!q.warehouse_id) throw new ApiError(400,'DATOS_INVALIDOS','Indica SKU, lote o almacén.');
  if(q.desde&&q.hasta&&Date.parse(q.desde)>Date.parse(q.hasta)) throw new ApiError(400,'DATOS_INVALIDOS','Rango temporal invertido.');
  if((q.dia_desde||q.dia_hasta)&&(q.desde||q.hasta)) throw new ApiError(400,'DATOS_INVALIDOS','Usa instantes (desde/hasta) o días (dia_desde/dia_hasta), no ambos.');
  if(q.dia_desde&&q.dia_hasta&&q.dia_desde>q.dia_hasta) throw new ApiError(400,'DATOS_INVALIDOS','Rango de días invertido.');
  const auth=await authFor(c,config,req.cookies.innovatech_session);requireAny(auth,READ);
  const filters={sku_id:q.sku_id,lot_id:q.lot_id,warehouse_id:q.warehouse_id,desde:q.desde,hasta:q.hasta,dia_desde:q.dia_desde,dia_hasta:q.dia_hasta};
  const fp=fingerprint({route:'movimientos',...filters});
  const cursor=decodeCursor(q.cursor,fp,[AT,ID]);
  const rows=(await c.query(`SELECT m.id AS movement_id,m.created_at AS occurred_at,(m.created_at AT TIME ZONE 'UTC')::text||'+00' AS at_text,m.movement_type,
    CASE WHEN m.quantity>0 THEN 'entrada' ELSE 'salida' END AS direction,m.quantity::text AS quantity,abs(m.quantity)::text AS magnitude,m.unit,
    m.sku_id,s.code AS sku_code,m.lot_id,l.code AS lot_code,m.warehouse_id,w.code AS warehouse_code,m.order_id,u.display_name AS actor_name,r.id AS reception_id,r.reference
   FROM stock_movements m JOIN skus s ON (s.laboratory_id,s.id)=(m.laboratory_id,m.sku_id) JOIN stock_lots l ON (l.laboratory_id,l.id)=(m.laboratory_id,m.lot_id)
   JOIN warehouses w ON (w.laboratory_id,w.id)=(m.laboratory_id,m.warehouse_id) JOIN users u ON (u.laboratory_id,u.id)=(m.laboratory_id,m.actor_id)
   LEFT JOIN stock_receptions r ON m.movement_type='recepcion' AND (r.laboratory_id,r.actor_id,r.operation_id)=(m.laboratory_id,m.actor_id,m.operation_id)
   WHERE m.laboratory_id=$1 AND ($2::uuid IS NULL OR m.sku_id=$2) AND ($3::uuid IS NULL OR m.lot_id=$3) AND ($4::uuid IS NULL OR m.warehouse_id=$4)
    AND ($5::timestamptz IS NULL OR m.created_at>=$5) AND ($6::timestamptz IS NULL OR m.created_at<=$6)
    AND ($10::date IS NULL OR m.created_at>=($10::date::timestamp AT TIME ZONE $12))
    AND ($11::date IS NULL OR m.created_at<(($11::date+1)::timestamp AT TIME ZONE $12))
    AND ($7::timestamptz IS NULL OR (m.created_at,m.id)<($7::timestamptz,$8::uuid)) ORDER BY m.created_at DESC,m.id DESC LIMIT $9`,
   [config.labId,q.sku_id??null,q.lot_id??null,q.warehouse_id??null,q.desde??null,q.hasta??null,cursor?.[0]??null,cursor?.[1]??null,q.limit+1,q.dia_desde??null,q.dia_hasta??null,config.laboratoryTimezone])).rows;
  const page=rows.slice(0,q.limit);
  const echo=Object.fromEntries(Object.entries(filters).filter(([,v])=>v!==undefined));
  if(q.dia_desde||q.dia_hasta) echo.timezone=config.laboratoryTimezone;
  return {filters:echo,items:page.map(({at_text,...r})=>r),next_cursor:rows.length>q.limit?encodeCursor([page.at(-1).at_text,page.at(-1).movement_id],fp):null};
 }));
}
