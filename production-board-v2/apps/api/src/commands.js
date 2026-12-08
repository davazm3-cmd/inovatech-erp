import {detallesRechazo} from './captura-errors.js';
import {setTimeout as sleep} from 'node:timers/promises';
import {ApiError,authFor,csrf,digest} from './security.js';
import {emisorDe} from './cambios.js';
import {canonical} from './contracts.js';
import {marcarAutor} from './dominio/marca-autor.js';

const column=/^[a-z_]+$/;
// Errores transitorios de PostgreSQL que justifican repetir la transacción completa:
// 40P01 deadlock detectado, 40001 fallo de serialización. Nada más se reintenta.
const transient=new Set(['40P01','40001']);
const attempts=3;
// Reintentos hechos por código (observabilidad): las pruebas de concurrencia comprueban que un orden de bloqueo no produce
// interbloqueos que el reintento ocultaría.
export const reintentosTransitorios=new Map();
// Comandos que solo guardan cortes temporales de lectura (o una vista previa que se deshace): la migración 096 los exime de dejar marca en health_changes.
// La prueba tests/comandos-sin-marca.test.mjs mantiene esta lista igual a la del disparador.
export const COMANDOS_SIN_MARCA=Object.freeze(['consultarOrdenes','consultarProduccion','consultarTrazabilidad','consultarNoConformidades','consultarRetrabajos','consultarConsumoUP','vistaPreviaMontosLaboratorio']);

// Coreografía idempotente compartida por todo comando que escribe.
// Aquí no vive ninguna regla de negocio: eso va en `authorize` y `execute`.
//  - authorize({client,auth,operation,body,lock}) se invoca dos veces: antes de
//    reservar la clave sin locks (rechazo barato) y después con locks (autoritativa).
//    `operation` es la fila almacenada si la clave ya existía, o null.
//  - execute({client,auth,operation,body,key}) devuelve {status,result,reference}.
//    Un ApiError dentro se persiste como rechazo terminal; otro error revierte todo.
//  - rejectionContext (opcional, D2): campos escalares que el COMANDO deriva de su cuerpo validado y
//    que se añaden SOLO al resultado de un rechazo terminal persistido. Nombres [a-z_]+, distintos de
//    code/message/operation_id. Un comando que no lo pasa se comporta exactamente igual que antes.
export function commandRunner(pool,config) {
 const cambios=emisorDe(pool),sinMarca=new Set(COMANDOS_SIN_MARCA);
 // Cada intento es una transacción nueva; la reserva de clave y el negocio se revierten
 // enteros antes de repetir, así el reintento no altera la idempotencia observable.
 return async function runCommand(command) {
  for(let attempt=1;;attempt++) {
   try {return await attemptCommand(command);}
   catch(e) {
    if(e?.code==='P0C01') throw new ApiError(409,'OPERACION_CERRADA','Esta clave fue cerrada sin ejecutarse. Una solicitud tardía no puede ejecutarla.');
    if(!transient.has(e?.code)||attempt>=attempts) throw e;
    reintentosTransitorios.set(e.code,(reintentosTransitorios.get(e.code)??0)+1);
    await sleep(20+Math.random()*80);
   }
  }
 };
 async function attemptCommand({req,reply,name,key,body,record={},authorize,execute,receipt,rejectionContext={},isolation=null,onRejected=null}) {
  const hash=digest(canonical({command:name,body}));
  const c=await pool.connect();
  let anunciado=false;
  try {
   if (isolation !== null && isolation !== 'repeatable-read') throw new Error('Aislamiento de comando inválido');
   await c.query(isolation === 'repeatable-read' ? 'BEGIN ISOLATION LEVEL REPEATABLE READ' : 'BEGIN');await c.query("SET LOCAL lock_timeout='5s'");
   // alConfirmar (P7, sprints 2 y 4b): avisos que solo valen si el negocio de este intento llega a COMMIT (p. ej. «la
   // versión compartida quedó persistida»); se descartan al revertir el savepoint del negocio o la transacción.
   c.transaccion={huellas:new Map(),alConfirmar:[],alRevertir:[]};
   // AUD-15 (H-90, migración 074): la zona del laboratorio (configuración del servidor) para los folios de Calidad que calcula la base.
   await c.query("SELECT set_config('innovatech.zona_laboratorio',$1,true)",[config.laboratoryTimezone]);
   // 1. Autoridad sin locks y operación previa sin locks: nada se reserva aún.
   const pre=await authFor(c,config,req.cookies.innovatech_session);csrf(req,pre,config);
   const args=[config.labId,pre.user_id,key];
   const prior=(await c.query('SELECT * FROM operations WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3',args)).rows[0]||null;
   await authorize({client:c,auth:pre,operation:prior,body,lock:false});
   if(prior && prior.request_hash!==hash) throw new ApiError(409,'OPERACION_REUTILIZADA');
   // 2. Reserva de clave. Las columnas extra vienen del código, nunca de la petición.
   const operationRecord=typeof record==='function'?await record({client:c,auth:pre,operation:prior,body,lock:false}):record;
   const extra=Object.keys(operationRecord);
   if(extra.some(k=>!column.test(k))) throw new Error('Columna de operación inválida');
   const context=Object.keys(rejectionContext);
   if(context.some(k=>!column.test(k)||['code','message','operation_id'].includes(k))) throw new Error('Contexto de rechazo inválido');
   const inserted=await c.query(`INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash${extra.map(k=>','+k).join('')})
    VALUES($1,$2,$3,$4,$5${extra.map((_,i)=>',$'+(i+6)).join('')}) ON CONFLICT DO NOTHING`,[...args,name,hash,...extra.map(k=>operationRecord[k])]);
   // 3. Autoridad autoritativa con share locks; la operación queda bloqueada hasta el commit.
   const auth=await authFor(c,config,req.cookies.innovatech_session,true);csrf(req,auth,config);
   const operation=(await c.query('SELECT * FROM operations WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3 FOR UPDATE',args)).rows[0];
   await authorize({client:c,auth,operation,body,lock:true});
   // 4. Replay: se reproyecta el resultado terminal almacenado, nunca el body actual.
   if(!inserted.rowCount) {
    if(operation.request_hash!==hash) throw new ApiError(409,'OPERACION_REUTILIZADA');
    await c.query('COMMIT');
    return reply.code(operation.http_status).send(receipt(operation.result));
   }
   // 5. Regla de negocio bajo savepoint.
   await c.query('SAVEPOINT business');
   let status,result,reference=null;
   try {
    ({status,result,reference=null}=await execute({client:c,auth,operation,body,key}));
    await c.query("UPDATE operations SET status='confirmed',http_status=$4,result=$5,order_id=$6 WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[...args,status,result,reference]);
   } catch(e) {
    if(!(e instanceof ApiError)) throw e;
    await c.query('ROLLBACK TO SAVEPOINT business');
    c.transaccion.alConfirmar.length=0;
    for(const f of c.transaccion.alRevertir.splice(0))try{f();}catch{/* idem */}
    // Callback del servidor: registra evidencia del rechazo después de revertir el negocio.
    // No se ejecuta en replay y cualquier fallo técnico revierte también la operación.
    if(onRejected)await onRejected({client:c,auth,operation,body,key,error:e});
    status=e.status;result={code:e.code,message:e.message,operation_id:key,...rejectionContext,...detallesRechazo(e)};
    await c.query("UPDATE operations SET status='rejected',http_status=$4,result=$5 WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[...args,status,result]);
   }
   // Confirmado o rechazado, la operación deja marca (salvo los comandos exentos): se anuncia antes del COMMIT, para que
   // ningún lector que vea el commit encuentre la caché sin reserva, y se confirma después.
   if(!sinMarca.has(name)){anunciado=true;cambios.anunciar();}
   await c.query('COMMIT');
   // LIS-30a: el autor de un cambio confirmado lee sus listas exactas durante el atraso (antes de responderle). Quien recibe
   // un 409 también: lo que veía ya cambió, y la relectura que pide su pantalla debe traer el dato nuevo, no la misma foto.
   if(anunciado&&(status<400||status===409))marcarAutor(config,auth.user_id);
   if(anunciado){anunciado=false;cambios.confirmar();}
   c.transaccion.alRevertir.length=0;
   for(const f of c.transaccion.alConfirmar.splice(0))try{f();}catch{/* un aviso nunca afecta a la respuesta */}
   return reply.code(status).send(receipt(result));
  } catch(e) {await c.query('ROLLBACK');for(const f of c.transaccion?.alRevertir?.splice(0)??[])try{f();}catch{/* idem */}throw e;} finally {if(anunciado){anunciado=false;cambios.cancelar();}delete c.transaccion;c.release();}
 }
}
