import {z} from 'zod';
import {ApiError,authFor,csrf} from './security.js';
import {parse,uuid} from './contracts.js';
import {commandRunner} from './commands.js';
import {projectResolutionReceipt,projectRejection,projectDispatcherError} from './error-projection.js';
import {commandRoute,receiptFrom,audit} from './comun.js';

// Comando autorizarYReanudar (incremento III-A, T1-B). Actor y laboratorio salen del contexto
// autenticado en servidor; el cliente no envía authorized_by, laboratory_id, authorized_at ni versión.
// Permiso: inventario.resolver con alcance laboratorio.
//  - Contrato 2: exige expected_state_token. La función SQL authorize_and_resume_v2 (017) bloquea el evento, compara el
//    token, exige cuarentena y error admitido, valida y persiste. El contrato 1 se retiró (decisión de David, 2026-10-05).
// Toda respuesta (directa, replay y consulta de la operación propia) pasa por projectResolutionReceipt.
const PERMISSION='inventario.resolver';
const line=z.strictObject({sku_id:uuid,quantity:z.string().max(20),unit:z.string().min(1).max(100)});
const work=z.strictObject({work_id:uuid,lines:z.array(line).max(200)});
const common={event_id:uuid,authorized_demand:z.array(work).min(1).max(200),reason:z.string().trim().min(1).max(500)};
export const resolutionBody=z.strictObject({contract_version:z.literal('2'),expected_state_token:z.string().regex(/^v1\.[0-9a-f]{64}$/),...common});

const STATUS={NO_AUTORIZADO:403,EVENTO_INEXISTENTE:404,EVENTO_PUBLICADO:409,EVENTO_NO_ADMITIDO:422,ESTADO_CAMBIADO:409,EVENTO_NO_EN_CUARENTENA:409,
 ERROR_NO_RESOLUBLE:422,TOKEN_INVALIDO:422,SNAPSHOT_INCONSISTENTE:422,RESOLUCION_INCONSISTENTE:422,DEMANDA_CRITICA_VACIA:422};
// Solo un RAISE EXCEPTION de las funciones (SQLSTATE P0001) con un código conocido al inicio es un
// rechazo de negocio. Cualquier otro error es técnico: revierte todo y no se persiste.
function toApiError(e) {
 const code=e?.code==='P0001'&&typeof e.message==='string'?/^([A-Z_]+):/.exec(e.message)?.[1]:null;
 return code&&Object.hasOwn(STATUS,code)?new ApiError(STATUS[code],code,e.message):e;
}
export const resolutionReceipt=projectResolutionReceipt;
export function requireLabPermission(auth,permission) {
 if(!auth.grants.some(g=>g.permission===permission&&g.scope==='laboratorio')) throw new ApiError(403,'NO_AUTORIZADO');
}

// ── Reintento de un evento en cuarentena sin resolución de demanda (H-14: TRX-06 y FUN-22; migración 056) ─────────────
// Mismo permiso que resolver (inventario.resolver) y misma frontera: token de estado leído en la bandeja o el detalle, motivo
// obligatorio, operación idempotente. La función SQL retry_quarantined_event bloquea el evento, compara el token, exige
// cuarentena, rechaza DEMANDA_CRITICA_VACIA (se resuelve con una resolución) y deja la bitácora en event_retries; el comando
// suma su entrada en audit_entries. El evento vuelve a la cola con el contador en cero; el despachador lo procesa.
const RETRY_STATUS={NO_AUTORIZADO:403,EVENTO_INEXISTENTE:404,EVENTO_PUBLICADO:409,ESTADO_CAMBIADO:409,EVENTO_NO_EN_CUARENTENA:409,
 REQUIERE_RESOLUCION:422,TOKEN_INVALIDO:422,MOTIVO_REQUERIDO:422};
function retryError(e) {
 const code=e?.code==='P0001'&&typeof e.message==='string'?/^([A-Z_]+):/.exec(e.message)?.[1]:null;
 return code&&Object.hasOwn(RETRY_STATUS,code)?new ApiError(RETRY_STATUS[code],code,e.message):e;
}
const retryBody=z.strictObject({expected_state_token:z.string().regex(/^v1\.[0-9a-f]{64}$/),reason:z.string().trim().min(1).max(500)});
const retryReceipt=receiptFrom({operation_id:z.string(),event_id:z.string(),order_id:z.string(),
 previous:z.object({attempt_count:z.number(),quarantined_at:z.string().nullable(),next_attempt_at:z.string().nullable(),
  error:z.object({code:z.string(),message:z.string()}).nullable()})});

export function registerResolutions(app,pool,config) {
 const runCommand=commandRunner(pool,config);
 commandRoute(app,pool,config)('/api/v1/inventario/eventos/:eventId/reintento',{
  name:'reintentarEvento',params:z.strictObject({eventId:uuid}),schema:retryBody,permissions:[PERMISSION],receipt:retryReceipt,
  execute:async({client:c,auth,key,params,body})=>{
   let row;
   try {
    row=(await c.query('SELECT * FROM public.retry_quarantined_event($1,$2,$3,$4,$5)',[params.eventId,auth.user_id,key,body.expected_state_token,body.reason])).rows[0];
   } catch(e) {throw retryError(e);}
   const orderId=(await c.query('SELECT order_id FROM business_events WHERE laboratory_id=$1 AND id=$2',[config.labId,params.eventId])).rows[0].order_id;
   const error=projectDispatcherError(row.previous_last_error);
   await audit(c,config,{actor:auth.user_id,operation:key,module:'inventarios',entity:'evento',entityId:params.eventId,action:'evento_reintentado',
    data:{order_id:orderId,reason:body.reason,previous_attempt_count:row.previous_attempt_count,previous_error:error?.code??null,previous_quarantined_at:row.previous_quarantined_at}});
   return {status:200,reference:orderId,result:{operation_id:key,event_id:params.eventId,order_id:orderId,
    previous:{attempt_count:row.previous_attempt_count,quarantined_at:row.previous_quarantined_at,next_attempt_at:row.previous_next_attempt_at,error}}};
  },
 });
 app.post('/api/v1/inventario/resoluciones',{config:{acceso:{sesion:'inventario.resolver en authorize del comando'}}},(req,reply)=>{
  const body=parse(resolutionBody,req.body),key=parse(uuid,req.headers['idempotency-key']);
  // D2: un rechazo conserva el evento SOLICITADO (cuerpo validado), sin afirmar que exista.
  return runCommand({req,reply,name:'autorizarYReanudar',key,body,receipt:resolutionReceipt,
   rejectionContext:{event_id:body.event_id},
   // Se invoca antes de reservar la clave (operation = previa o null) y después, con bloqueos.
   authorize:async({auth})=>{
    requireLabPermission(auth,PERMISSION);
   },
   execute:async({client:c,auth,key})=>{
    try {
     const row=(await c.query('SELECT * FROM public.authorize_and_resume_v2($1,$2,$3,$4,$5::jsonb,$6)',
      [body.event_id,auth.user_id,key,body.expected_state_token,JSON.stringify(body.authorized_demand),body.reason])).rows[0];
     const orderId=(await c.query('SELECT order_id FROM business_events WHERE laboratory_id=$1 AND id=$2',[config.labId,body.event_id])).rows[0].order_id;
     return {status:200,reference:orderId,result:{operation_id:key,event_id:body.event_id,resolution_version:row.version,
      previous:{selected_resolution_version:row.previous_selected_version,attempt_count:row.previous_attempt_count,last_error:row.previous_last_error,
       quarantined_at:row.previous_quarantined_at,next_attempt_at:row.previous_next_attempt_at}}};
    } catch(e) {throw toApiError(e);}
   },
  });
 });

 // ── Intención propia: identidad laboratorio + actor autenticado + clave + comando ─────────────
 // Estados (una sola convención, la de recepción y surtido): confirmed | rejected | unknown | closed.
 //  - unknown: resultado todavía no determinado (la petición puede no haber llegado o seguir en
 //    curso). No es un rechazo y no caduca por tiempo.
 //  - closed: la intención quedó cerrada; esa clave no puede ejecutarse posteriormente. NO significa
 //    que el evento esté resuelto ni que la orden esté cancelada.
 const closeBody=z.strictObject({contract_version:z.literal('1'),event_id:uuid,reason:z.string().trim().min(1).max(500)});
 const TS='\'YYYY-MM-DD"T"HH24:MI:SS.US"Z"\'';
 async function readIntent(c,actorId,key) {
  const args=[config.labId,actorId,key];
  const own=(await c.query('SELECT command,status,http_status,result FROM operations WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3',args)).rows[0]??null;
  const closure=(await c.query(`SELECT event_id,to_char(closed_at AT TIME ZONE 'UTC',${TS}) AS closed_at,reason FROM resolucion_intent_closures WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3`,args)).rows[0]??null;
  const foreign=(await c.query(`SELECT EXISTS(SELECT 1 FROM surtido_intent_closures WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3)
   OR EXISTS(SELECT 1 FROM recepcion_intent_closures WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3) AS x`,args)).rows[0].x;
  return {own,closure,foreign};
 }
 const reused=()=>new ApiError(409,'OPERACION_REUTILIZADA','La clave pertenece a otra operación o intención.');
 const closed=(key,row)=>({status:'closed',operation_id:key,event_id:row.event_id,closed_at:row.closed_at,reason:row.reason});
 const terminal=own=>own.status==='confirmed'
  ?{status:'confirmed',http_status:own.http_status,receipt:projectResolutionReceipt(own.result)}
  :{status:'rejected',http_status:own.http_status,rejection:projectRejection(own.result)};

 app.get('/api/v1/inventario/resoluciones/operaciones/:operationId',{config:{acceso:{permisos:['inventario.resolver']}}},(req,reply)=>readOnly(pool,async c=>{
  const auth=await authFor(c,config,req.cookies.innovatech_session);requireLabPermission(auth,PERMISSION);
  const {operationId}=parse(z.strictObject({operationId:uuid}),req.params);parse(z.strictObject({}),req.query);
  const {own,closure,foreign}=await readIntent(c,auth.user_id,operationId);
  if(own) {
   if(own.command!=='autorizarYReanudar') throw reused();
   return own.status===null?reply.code(202).send({status:'unknown',operation_id:operationId,code:'DESCONOCIDA_O_EN_CURSO'}):terminal(own);
  }
  if(closure) return closed(operationId,closure);
  if(foreign) throw reused();
  return reply.code(202).send({status:'unknown',operation_id:operationId,code:'DESCONOCIDA_O_EN_CURSO'});
 }));

 // Cierre explícito e idempotente de la intención PROPIA sin payload. Mismo protocolo que surtido y
 // recepción: el bloqueo de intención (intent_key_lock) se comparte con el trigger de operations y de
 // las tablas de cierre, y la decisión se toma bajo ese bloqueo con relectura. Nunca revierte una
 // resolución confirmada: si existe resultado, lo devuelve. Un bloqueo agotado (lock_timeout) o un
 // fallo de conexión revierten todo: no acreditan un cierre. No exige cuarentena: cerrar no autoriza.
 app.post('/api/v1/inventario/resoluciones/operaciones/:operationId/cerrar',{config:{acceso:{sesion:'inventario.resolver, solo operaciones del actor'}}},async req=>{
  const {operationId:key}=parse(z.strictObject({operationId:uuid}),req.params);
  const body=parse(closeBody,req.body);
  const c=await pool.connect();
  try {
   await c.query('BEGIN');await c.query("SET LOCAL lock_timeout='5s'");
   const pre=await authFor(c,config,req.cookies.innovatech_session);csrf(req,pre,config);requireLabPermission(pre,PERMISSION);
   await c.query('SELECT public.intent_key_lock($1,$2,$3)',[config.labId,pre.user_id,key]);
   const auth=await authFor(c,config,req.cookies.innovatech_session,true);csrf(req,auth,config);requireLabPermission(auth,PERMISSION);
   const {own,closure,foreign}=await readIntent(c,auth.user_id,key);
   let result;
   if(own) {
    if(own.command!=='autorizarYReanudar') throw reused();
    if(own.status===null) throw new ApiError(409,'OPERACION_EN_CURSO','La operación sigue en curso.');
    // Confirmada o rechazada CON evento registrado (D2): debe coincidir. Un rechazo histórico sin
    // evento se devuelve marcado como no verificable; nunca se toma el evento de este cierre.
    if((own.status==='confirmed'||typeof own.result?.event_id==='string')&&own.result?.event_id!==body.event_id) throw new ApiError(409,'EVENTO_INCONSISTENTE','La operación corresponde a otro evento.');
    result=terminal(own);
   } else if(closure) {
    if(closure.event_id!==body.event_id) throw new ApiError(409,'EVENTO_INCONSISTENTE','La intención se cerró para otro evento.');
    result=closed(key,closure);
   } else if(foreign) throw reused();
   else {
    const exists=(await c.query('SELECT 1 FROM business_events WHERE laboratory_id=$1 AND id=$2',[config.labId,body.event_id])).rowCount;
    if(!exists) throw new ApiError(404,'EVENTO_INEXISTENTE','Evento inexistente.');
    await c.query('INSERT INTO resolucion_intent_closures(laboratory_id,actor_id,operation_id,event_id,reason) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING',[config.labId,auth.user_id,key,body.event_id,body.reason]);
    result=closed(key,(await readIntent(c,auth.user_id,key)).closure);
   }
   await c.query('COMMIT');return result;
  } catch(e) {
   await c.query('ROLLBACK').catch(()=>{});
   if(e?.code==='P0C03') throw reused();                    // cierre de otra clase de intención
   throw e;
  } finally {c.release();}
 });
}
async function readOnly(pool,fn) {
 const c=await pool.connect();
 try {await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');const result=await fn(c);await c.query('COMMIT');return result;}
 catch(e) {await c.query('ROLLBACK').catch(()=>{});throw e;} finally {c.release();}
}
