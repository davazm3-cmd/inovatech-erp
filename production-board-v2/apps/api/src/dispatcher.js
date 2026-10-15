import {RESERVATION_CONSUMER,inventoryReservationConsumer} from './inventory.js';
import {notify} from './comun.js';
import {emisorDe} from './cambios.js';
import {projectDispatcherError} from './error-projection.js';

export const defaultConsumers={orden_enviada:[{name:RESERVATION_CONSUMER,handle:inventoryReservationConsumer}]};
// Tipos CONOCIDOS emitidos por comandos que todavía no tienen consumidor activo. Se emiten en la
// transacción del comando y quedan en el outbox sin publicar, sin intentos ni cuarentena, hasta
// que un consumidor se registre para ellos; entonces se procesan con su contenido original.
// Un tipo que no esté ni aquí ni en `consumers` es desconocido y sigue fallando.
export const deferredTypes=['material_surtido'];

// Outbox con una transacción por evento y ciclo atómico:
//   BEGIN → SELECT ... FOR UPDATE SKIP LOCKED (un evento vencido, sin publicar, sin cuarentena)
//   → SAVEPOINT business_logic → consumidores (idempotentes por entrega) → entregas
//   → éxito: published_at=now(), errores previos limpios
//   → fallo: ROLLBACK TO SAVEPOINT y, EN LA MISMA TRANSACCIÓN, attempt_count+1, last_error,
//     next_attempt_at con backoff exponencial (2^intento × 10 s) medido con clock_timestamp(),
//     el instante real del error y no el inicio de la transacción, o quarantined_at al llegar
//     a maxAttempts → COMMIT.
// El bloqueo de fila del evento no se libera hasta el COMMIT que también lleva la contabilidad
// del intento: no existe ventana en que el evento esté libre con un fallo sin registrar.
// Sin consumidores para el tipo, o con demanda inválida, el evento FALLA: nada se publica
// en silencio. Un tick procesa hasta `batch` eventos, uno tras otro.
// H-14 (TRX-06, auditoría del 2026-10-06):
//  · un error pasajero de PostgreSQL (TRANSITORIO: interbloqueo, serialización, lock_timeout, conexión, arranque o apagado del
//    servidor) no cuenta como intento: el evento sigue pendiente, conserva el error y vuelve a intentarse tras el retroceso que
//    le toca a su contador actual. Nunca llega a la cuarentena por contención. statement_timeout (57014) SÍ cuenta: una
//    consulta que siempre tarda demasiado fallaría siempre, y debe llegar a la cuarentena (con su aviso y su reintento) en
//    lugar de reintentarse sin fin;
//  · al entrar en cuarentena, un aviso (inventario.evento_cuarentena) para quien puede resolverla (inventario.resolver). El
//    aviso va en su propio savepoint: si fallara, la contabilidad del intento se confirma igual.
export const TRANSITORIO=/^(40001|40P01|55P03|57P0[123]|53300|08[0-9A-Z]{3})$/;
export const esTransitorio=e=>typeof e?.code==='string'&&TRANSITORIO.test(e.code);
async function avisarCuarentena(c,config,event,error) {
 const p=projectDispatcherError(error);
 await c.query('SAVEPOINT aviso_cuarentena');
 try {
  const folio=event.order_id?(await c.query('SELECT folio FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,event.order_id])).rows[0]?.folio:null;
  await notify(c,config,{kind:'inventario.evento_cuarentena',severity:'critica',module:'inventarios',
   title:`Evento en cuarentena${folio?` · orden ${folio}`:''}`.slice(0,200),
   body:`${p?.message??'Error técnico no clasificado.'} El procesador no volverá a tomarlo: revise la bandeja de cuarentena de Inventarios (resolver o reintentar).`.slice(0,2000),
   entity:event.order_id?'orden':null,entityId:event.order_id??null,audience:'inventario.resolver'});
  await c.query('RELEASE SAVEPOINT aviso_cuarentena');
 } catch(e) {await c.query('ROLLBACK TO SAVEPOINT aviso_cuarentena');console.error('[dispatcher] aviso de cuarentena no registrado',e);}
}
// `eventIds` restringe la selección a esos eventos (procesamiento dirigido y pruebas); sin él se
// procesa todo el outbox del laboratorio.
export function createDispatcher(pool,config,{consumers=defaultConsumers,deferred=deferredTypes,intervalMs=5000,batch=10,maxAttempts=5,backoffSeconds=10,eventIds=null,onError=e=>console.error('[dispatcher]',e)}={}) {
 let timer=null,inflight=null,stopped=true;
 // Excluidos de la selección: conocidos sin consumidor registrado en ESTE dispatcher.
 const excluded=deferred.filter(t=>!(consumers[t]?.length));
 async function processOne() {
  const c=await pool.connect();
  let anunciado=false;
  try {
   await c.query('BEGIN');await c.query("SET LOCAL lock_timeout='5s'");
   const event=(await c.query(`SELECT * FROM business_events WHERE laboratory_id=$1 AND published_at IS NULL AND quarantined_at IS NULL
    AND (next_attempt_at IS NULL OR next_attempt_at<=clock_timestamp()) AND ($2::uuid[] IS NULL OR id=ANY($2::uuid[]))
    AND NOT (type=ANY($3::text[])) ORDER BY sequence LIMIT 1 FOR UPDATE SKIP LOCKED`,[config.labId,eventIds,excluded])).rows[0];
   if(!event) {await c.query('ROLLBACK');return null;}
   let delivered=0,skipped=0,result;
   await c.query('SAVEPOINT business_logic');
   try {
    const handlers=consumers[event.type]||[];
    if(!handlers.length) throw new Error(`TIPO_SIN_CONSUMIDOR ${event.type}`);
    for(const consumer of handlers) {
     const prior=await c.query('SELECT 1 FROM event_deliveries WHERE laboratory_id=$1 AND event_id=$2 AND consumer=$3',[config.labId,event.id,consumer.name]);
     if(prior.rowCount) {skipped++;continue;}
     const outcome=await consumer.handle(c,config,event);
     // Duplicado aquí significa otra entrega concurrente: el savepoint revierte todo lo hecho.
     await c.query('INSERT INTO event_deliveries(laboratory_id,event_id,consumer,outcome) VALUES($1,$2,$3,$4)',[config.labId,event.id,consumer.name,outcome]);
     delivered++;
    }
    await c.query('UPDATE business_events SET published_at=now(),last_error=NULL,next_attempt_at=NULL WHERE laboratory_id=$1 AND id=$2',[config.labId,event.id]);
    await c.query('RELEASE SAVEPOINT business_logic');
    result={event,status:'published',delivered,skipped};
   } catch(e) {
    await c.query('ROLLBACK TO SAVEPOINT business_logic');
    const transient=esTransitorio(e);
    const row=transient
     // Pasajero: el contador no cambia (nunca lleva a la cuarentena) y el siguiente intento espera el retroceso del contador actual.
     ?(await c.query(`UPDATE business_events SET last_error=$3,next_attempt_at=clock_timestamp()+(power(2,attempt_count+1)*$4)*interval '1 second'
      WHERE laboratory_id=$1 AND id=$2 RETURNING attempt_count,quarantined_at,next_attempt_at`,
      [config.labId,event.id,String(e?.message??e).slice(0,2000),backoffSeconds])).rows[0]
     :(await c.query(`UPDATE business_events SET attempt_count=attempt_count+1,last_error=$3,
      next_attempt_at=CASE WHEN attempt_count+1>=$4 THEN NULL ELSE clock_timestamp()+(power(2,attempt_count+1)*$5)*interval '1 second' END,
      quarantined_at=CASE WHEN attempt_count+1>=$4 THEN clock_timestamp() ELSE NULL END
      WHERE laboratory_id=$1 AND id=$2 RETURNING attempt_count,quarantined_at,next_attempt_at`,
      [config.labId,event.id,String(e?.message??e).slice(0,2000),maxAttempts,backoffSeconds])).rows[0];
    const status=row?.quarantined_at?'quarantined':'failed';
    if(status==='quarantined') await avisarCuarentena(c,config,event,String(e?.message??e));
    onError(Object.assign(e,{event_id:event.id,event_type:event.type,attempt_count:row?.attempt_count,next_attempt_at:row?.next_attempt_at,status,transient}));
    result={event,status,delivered:0,skipped:0};
   }
   // La entrega deja marca (business_events, event_deliveries y lo que escriban los consumidores): se anuncia antes del
   // COMMIT y se confirma después, como un comando.
   anunciado=true;emisorDe(pool).anunciar();
   await c.query('COMMIT');
   anunciado=false;emisorDe(pool).confirmar();
   return result;
  } catch(e) {await c.query('ROLLBACK').catch(()=>{});throw e;} finally {if(anunciado)emisorDe(pool).cancelar();c.release();}
 }
 async function tick() {
  const summary={events:0,published:0,failed:0,quarantined:0,delivered:0,skipped:0};
  for(let i=0;i<batch;i++) {
   const r=await processOne();
   if(!r) break;
   summary.events++;summary.delivered+=r.delivered;summary.skipped+=r.skipped;
   summary[r.status]++;
  }
  return summary;
 }
 async function loop() {
  while(!stopped) {
   inflight=tick().catch(onError);await inflight;inflight=null;
   if(stopped) break;
   await new Promise(resolve=>{timer=setTimeout(resolve,intervalMs);});
  }
 }
 return {
  tick,
  start() {if(!stopped) return;stopped=false;loop();},
  async stop() {stopped=true;if(timer) clearTimeout(timer);if(inflight) await inflight;},
  get running() {return !stopped;},
 };
}
