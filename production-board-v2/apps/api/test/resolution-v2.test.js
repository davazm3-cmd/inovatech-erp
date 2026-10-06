import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {createApp} from '../src/app.js';
import {createDispatcher} from '../src/dispatcher.js';
import {inventoryReservationConsumer,RESERVATION_CONSUMER} from '../src/inventory.js';
import {localConfig,ownerDb} from '../src/config.js';
import {digest,secret} from '../src/security.js';
import {canonical} from '../src/contracts.js';
// Incremento III-A · autorización protegida (contrato 2, T1-B) sobre PostgreSQL REAL. Fixtures
// sintéticos propios (prefijo AP-<tag>). Dispatcher siempre DIRIGIDO (eventIds). Sincronización por
// estado observado (pg_stat_activity, pg_blocking_pids), nunca por sleeps como evidencia.
const config=localConfig();
const owner=new pg.Pool(ownerDb(config));
const runtime=new pg.Pool({...config.db,max:6});
const L=config.labId;
const TAG='AP-'+randomUUID().slice(0,8);
const FORBIDDEN=['SELECT * FROM users','sintetico-secreto-123','Object.<anonymous>','/srv/app.js','DROP TABLE','last_error'];
const DANGEROUS="DEMANDA_CRITICA_VACIA: x'; SELECT * FROM users; -- password=sintetico-secreto-123 at Object.<anonymous> (/srv/app.js:1:1)";
let app,a1,a2,plain,items,sku;

async function makeUser(name,grants) {
 const id=randomUUID(),token=secret(),csrf=secret();
 const dentist=(await owner.query('SELECT id FROM dentists ORDER BY id LIMIT 1')).rows[0].id;
 await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)',[L,id,name]);
 await owner.query('INSERT INTO user_dentist_links VALUES($1,$2,$3)',[L,id,dentist]);
 const grantIds={};
 for(const [permission,scope] of grants) {grantIds[permission]=randomUUID();await owner.query('INSERT INTO user_grants VALUES($1,$2,$3,$4,$5,null)',[grantIds[permission],L,id,permission,scope]);}
 await owner.query("INSERT INTO sessions(token_hash,laboratory_id,user_id,csrf_token,expires_at) VALUES($1,$2,$3,$4,now()+interval '1 hour')",[digest(token),L,id,csrf]);
 return {id,token,csrf,dentist,grantIds};
}
const headers=u=>({cookie:`innovatech_session=${u.token}`,origin:config.origin,'x-csrf-token':u.csrf});
const post=async(u,key,payload)=>{const r=await app.inject({method:'POST',url:'/api/v1/inventario/resoluciones',headers:{...headers(u),'idempotency-key':key},payload});return {status:r.statusCode,body:r.body,json:()=>JSON.parse(r.body)};};
const get=async(u,url)=>{const r=await app.inject({url,headers:{cookie:`innovatech_session=${u.token}`}});return {status:r.statusCode,body:r.body,json:()=>JSON.parse(r.body)};};
const clean=(body,where)=>{for(const f of FORBIDDEN) assert.ok(!body.includes(f),`${where}: contiene «${f}»`);};
const work=(item,quantity='1')=>({client_work_key:randomUUID(),category:item.category,catalog_item_id:item.catalog_item_id,catalog_item_version:item.catalog_item_version,quantity,unit:item.unit,details_schema_version:item.details_schema_version,details:{}});
async function orderEvent(works,user=a1) {
 const r=await app.inject({method:'POST',url:'/api/v1/orders',headers:{...headers(user),'idempotency-key':randomUUID()},payload:{header:{patient_reference:'PACIENTE SINTÉTICO '+TAG,requesting_dentist_id:user.dentist,origin_channel:'ensayo'},works}});
 assert.equal(r.statusCode,201,r.body);
 return (await owner.query('SELECT * FROM business_events WHERE laboratory_id=$1 AND order_id=$2',[L,r.json().order_id])).rows[0];
}
async function dispatch(ids,opts={}) {const errors=[];const summary=await createDispatcher(runtime,config,{eventIds:ids,batch:ids.length,onError:e=>errors.push(e),...opts}).tick();return {summary,errors};}
const failing=text=>({orden_enviada:[{name:'ap_fail',handle:async()=>{throw new Error(text);}}]});
// Evento con un trabajo crítico sin demanda sobre una orden real. `text`: error del fixture; sin él,
// el consumidor REAL produce DEMANDA_CRITICA_VACIA. `quarantine:false` lo deja pendiente.
async function criticalEvent({text,quarantine=true}={}) {
 const base=await orderEvent([work(items.fija)]);
 assert.equal((await dispatch([base.id])).summary.published,1);
 const fija={...base.content.demand[0],lines:[],recipe_version:null,warnings:['empty_recipe_detected']};
 const id=randomUUID();
 await owner.query("INSERT INTO business_events(laboratory_id,id,order_id,actor_id,operation_id,type,revision,schema_version,content) VALUES($1,$2,$3,$4,$5,'orden_enviada',2,'2',$6)",
  [L,id,base.order_id,base.actor_id,base.operation_id,{...base.content,demand:[fija]}]);
 if(quarantine) assert.equal((await dispatch([id],{maxAttempts:1,...(text?{consumers:failing(text)}:{})})).summary.quarantined,1);
 return {id,workId:fija.work_id,order_id:base.order_id};
}
const tokenOf=async id=>(await owner.query('SELECT public.event_state_token(laboratory_id,id,published_at,quarantined_at,next_attempt_at,attempt_count,selected_resolution_version,last_error) t FROM business_events WHERE laboratory_id=$1 AND id=$2',[L,id])).rows[0].t;
// SKU distinto del de la receta fija (SKU-ZIR-DISCO), que el consumidor real ya reservó para ese
// trabajo en la orden base: una reserva es única por (trabajo, SKU).
const demand=(workId,q='1')=>[{work_id:workId,lines:[{sku_id:sku['SKU-RESINA'].id,quantity:q,unit:'g'}]}];
const v2=(ev,token,d,reason)=>({contract_version:'2',event_id:ev.id,expected_state_token:token,authorized_demand:d??demand(ev.workId),reason:reason??'motivo '+TAG});
const effects=async id=>(await owner.query(`SELECT (SELECT count(*)::int FROM event_resolutions WHERE laboratory_id=$1 AND event_id=$2) resolutions,
 (SELECT count(*)::int FROM resume_audit WHERE laboratory_id=$1 AND event_id=$2) audits,e.selected_resolution_version sel,e.attempt_count,e.quarantined_at IS NOT NULL quarantined,
 public.event_state_token(e.laboratory_id,e.id,e.published_at,e.quarantined_at,e.next_attempt_at,e.attempt_count,e.selected_resolution_version,e.last_error) token
 FROM business_events e WHERE e.laboratory_id=$1 AND e.id=$2`,[L,id])).rows[0];
const op=async(actor,key)=>(await owner.query('SELECT command,status,http_status,result,request_hash FROM operations WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3',[L,actor.id,key])).rows[0]??null;
const waitFor=async(fn,what,ms=8000)=>{const end=Date.now()+ms;for(;;){const v=await fn();if(v) return v;if(Date.now()>end) throw new Error('tiempo agotado: '+what);await new Promise(r=>setTimeout(r,20));}};

before(async()=>{
 app=await createApp(config);
 const grants=[['ordenes.crear','solicitante_vinculado'],['inventario.resolver','laboratorio']];
 a1=await makeUser('ADMIN 1 '+TAG,grants);a2=await makeUser('ADMIN 2 '+TAG,grants);
 plain=await makeUser('SIN RESOLVER '+TAG,[['ordenes.crear','solicitante_vinculado']]);
 items=Object.fromEntries((await app.inject({url:'/api/v1/alta/catalogo',headers:headers(a1)})).json().items.filter(i=>i.details_schema_version==='synthetic-v1').map(i=>[i.category,i]));
 sku=Object.fromEntries((await owner.query('SELECT code,id,unit FROM skus WHERE laboratory_id=$1',[L])).rows.map(r=>[r.code,r]));
});
after(async()=>{await app?.close();await owner.end();await runtime.end();});

test('A dos administradores con el mismo token: bloqueo verificado por PID, una resolución y una auditoría, el otro ESTADO_CAMBIADO',async()=>{
 const ev=await criticalEvent();const token=await tokenOf(ev.id);
 const holder=await owner.connect();let holderPid;
 const k1=randomUUID(),k2=randomUUID();let p1,p2;
 try {
  await holder.query('BEGIN');
  await holder.query('SELECT 1 FROM business_events WHERE laboratory_id=$1 AND id=$2 FOR UPDATE',[L,ev.id]);
  holderPid=(await holder.query('SELECT pg_backend_pid() p')).rows[0].p;
  p1=post(a1,k1,v2(ev,token,demand(ev.workId,'1'),'admin 1'));p2=post(a2,k2,v2(ev,token,demand(ev.workId,'3'),'admin 2'));
  // Cadena de espera del bloqueo de fila: una sesión espera directamente al holder y la otra al holder
  // o a la primera (cola del mismo bloqueo de tupla). Ambas deben estar en esa cadena.
  const blocked=await waitFor(async()=>{
   const r=(await owner.query("SELECT pid,pg_blocking_pids(pid) AS by FROM pg_stat_activity WHERE usename='innovatech_api' AND wait_event_type='Lock' AND cardinality(pg_blocking_pids(pid))>0")).rows;
   const direct=r.filter(x=>x.by.includes(holderPid));
   const chained=r.filter(x=>!x.by.includes(holderPid)&&direct.some(d=>x.by.includes(d.pid)));
   return direct.length>=1&&direct.length+chained.length===2&&r;
  },'dos autorizaciones en la cadena de bloqueo del holder');
  console.log('A holder',holderPid,'esperas',JSON.stringify(blocked.map(b=>({pid:b.pid,bloqueada_por:b.by}))));
 } finally {await holder.query('ROLLBACK');holder.release();}
 const [r1,r2]=await Promise.all([p1,p2]);
 const results=[[a1,k1,r1,'admin 1'],[a2,k2,r2,'admin 2']];
 const winner=results.find(x=>x[2].status===200),loser=results.find(x=>x[2].status!==200);
 assert.ok(winner&&loser,`${r1.status} ${r2.status}`);
 assert.equal(loser[2].status,409);assert.equal(loser[2].json().code,'ESTADO_CAMBIADO');
 assert.equal(winner[2].json().resolution_version,1);
 const res=(await owner.query('SELECT version,authorized_by,reason FROM event_resolutions WHERE event_id=$1',[ev.id])).rows;
 assert.deepEqual(res,[{version:1,authorized_by:winner[0].id,reason:winner[3]}],'una sola resolución, del ganador');
 const aud=(await owner.query('SELECT actor_id,operation_id,new_selected_version,previous_selected_version FROM resume_audit WHERE event_id=$1',[ev.id])).rows;
 assert.deepEqual(aud,[{actor_id:winner[0].id,operation_id:winner[1],new_selected_version:1,previous_selected_version:null}]);
 const lost=await op(loser[0],loser[1]);assert.deepEqual([lost.status,lost.http_status,lost.result.code],['rejected',409,'ESTADO_CAMBIADO']);
 assert.equal((await effects(ev.id)).sel,1);
 console.log('A identidades',JSON.stringify({winner:{actor:winner[0].id,key:winner[1]},loser:{actor:loser[0].id,key:loser[1],code:lost.result.code}}));
});

test('B dispatcher y autorización: publicado prevalece aunque cambie el token; si la autorización confirma primero, se procesa esa versión',async()=>{
 // (1) El dispatcher bloquea y publica primero.
 const base=await orderEvent([work(items.fija)]);const token=await tokenOf(base.id);
 let reach,open;const arrived=new Promise(r=>reach=r),opened=new Promise(r=>open=r);
 const consumers={orden_enviada:[{name:RESERVATION_CONSUMER,handle:(c,cfg,e)=>inventoryReservationConsumer(c,cfg,e,{afterReservation:async({index})=>{if(index===1){reach();await opened;}}})}]};
 const ticking=dispatch([base.id],{consumers});
 await arrived;
 const key=randomUUID();
 const authorizing=post(a1,key,v2({id:base.id},token,demand(base.content.demand[0].work_id),'carrera'));
 // Revisión 3: la barrera se libera también si la espera falla (sin tick colgado).
 try {await waitFor(async()=>(await owner.query("SELECT count(*)::int n FROM pg_stat_activity WHERE usename='innovatech_api' AND cardinality(pg_blocking_pids(pid))>0")).rows[0].n>=1,'autorización esperando el bloqueo del dispatcher');}
 finally {open();}
 assert.equal((await ticking).summary.published,1);
 const r=await authorizing;assert.equal(r.status,409,r.body);assert.equal(r.json().code,'EVENTO_PUBLICADO');
 assert.notEqual(await tokenOf(base.id),token,'el token también cambió; prevalece EVENTO_PUBLICADO');
 assert.deepEqual([(await effects(base.id)).resolutions,(await effects(base.id)).audits],[0,0]);
 assert.equal((await op(a1,key)).result.code,'EVENTO_PUBLICADO');
 // (2) La autorización confirma primero; el dispatcher usa exactamente esa versión.
 const ev=await criticalEvent();
 const ok=await post(a1,randomUUID(),v2(ev,await tokenOf(ev.id),demand(ev.workId,'2'),'primero'));assert.equal(ok.status,200,ok.body);
 assert.equal((await dispatch([ev.id])).summary.published,1);
 const delivery=(await owner.query('SELECT outcome FROM event_deliveries WHERE event_id=$1',[ev.id])).rows[0].outcome;assert.equal(delivery.resolution_version,1);
 const rows=(await owner.query('SELECT s.code,r.quantity::text q,r.work_id FROM stock_reservations r JOIN skus s ON (s.laboratory_id,s.id)=(r.laboratory_id,r.sku_id) WHERE r.source_event_id=$1',[ev.id])).rows;
 assert.deepEqual(rows,[{code:'SKU-RESINA',q:'2.0000',work_id:ev.workId}]);
});

test('C SQL directo como runtime: función antigua inaccesible, token, cuarentena, error, permiso; positivo; ACL',async()=>{
 const acl=(await owner.query(`SELECT has_function_privilege('innovatech_api','public.authorize_and_resume(uuid,uuid,uuid,uuid,jsonb,text)','EXECUTE') old_api,
  has_function_privilege('innovatech_api','public.authorize_and_resume_v2(uuid,uuid,uuid,text,jsonb,text)','EXECUTE') v2_api,
  coalesce((SELECT bool_or(a.grantee=0) FROM pg_proc p,aclexplode(p.proacl) a WHERE p.oid='public.authorize_and_resume(uuid,uuid,uuid,uuid,jsonb,text)'::regprocedure),false) old_public,
  coalesce((SELECT bool_or(a.grantee=0) FROM pg_proc p,aclexplode(p.proacl) a WHERE p.oid='public.authorize_and_resume_v2(uuid,uuid,uuid,text,jsonb,text)'::regprocedure),false) v2_public,
  (SELECT count(*)::int FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.member WHERE r.rolname='innovatech_api') memberships`)).rows[0];
 assert.deepEqual(acl,{old_api:false,v2_api:true,old_public:false,v2_public:false,memberships:0});
 const q=await criticalEvent(),pending=await criticalEvent({quarantine:false}),other=await criticalEvent({text:'fallo libre '+TAG});
 async function call(ev,actor,token,{fn='v2',commit=false,d}={}) {
  const c=await runtime.connect();
  try {
   await c.query('BEGIN');const key=randomUUID();
   await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash) VALUES($1,$2,$3,'autorizarYReanudar','sql')",[L,actor.id,key]);
   const payload=JSON.stringify(d??demand(ev.workId));
   const row=fn==='old'?(await c.query('SELECT * FROM public.authorize_and_resume($1,$2,$3,$4,$5::jsonb,$6)',[L,ev.id,actor.id,key,payload,'sql'])).rows[0]
    :(await c.query('SELECT * FROM public.authorize_and_resume_v2($1,$2,$3,$4,$5::jsonb,$6)',[ev.id,actor.id,key,token,payload,'sql'])).rows[0];
   if(commit) {await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[L,actor.id,key]);await c.query('COMMIT');}
   else await c.query('ROLLBACK');
   return {ok:true,row};
  } catch(error) {await c.query('ROLLBACK');return {ok:false,error};} finally {c.release();}
 }
 const reject=async(label,ev,args,expected)=>{
  const before=await effects(ev.id);const r=await call(ev,...args);
  assert.equal(r.ok,false,label);
  if(expected==='42501') assert.equal(r.error.code,'42501',label);
  else {assert.equal(r.error.code,'P0001',label);assert.ok(r.error.message.startsWith(expected+':'),`${label}: ${r.error.message}`);}
  assert.deepEqual(await effects(ev.id),before,`${label}: sin efectos`);
 };
 await reject('función antigua',q,[a1,null,{fn:'old'}],'42501');
 await reject('token ausente',q,[a1,null],'TOKEN_INVALIDO');
 await reject('token inválido',q,[a1,'v1.nohex'],'TOKEN_INVALIDO');
 await reject('token obsoleto',q,[a1,'v1.'+'a'.repeat(64)],'ESTADO_CAMBIADO');
 await reject('sin cuarentena',pending,[a1,await tokenOf(pending.id)],'EVENTO_NO_EN_CUARENTENA');
 await reject('error no admitido',other,[a1,await tokenOf(other.id)],'ERROR_NO_RESOLUBLE');
 await reject('sin permiso',q,[plain,await tokenOf(q.id)],'NO_AUTORIZADO');
 await reject('demanda inválida',q,[a1,await tokenOf(q.id),{d:[{work_id:q.workId,lines:[]}]}],'RESOLUCION_INCONSISTENTE');
 const stale=await tokenOf(q.id);
 const good=await call(q,a1,stale,{commit:true});assert.equal(good.ok,true,String(good.error?.message));assert.equal(good.row.version,1);
 const e=await effects(q.id);assert.deepEqual([e.resolutions,e.audits,e.sel,e.attempt_count,e.quarantined],[1,1,1,0,false]);
 await reject('token de un estado anterior',q,[a1,stale],'ESTADO_CAMBIADO');
});

test('D idempotencia del contrato 2: replay secuencial y concurrente con un solo efecto; misma clave con otro payload rechazada',async()=>{
 const ev=await criticalEvent();const body=v2(ev,await tokenOf(ev.id));const key=randomUUID();
 const [c1,c2]=await Promise.all([post(a1,key,body),post(a1,key,body)]);
 assert.equal(c1.status,200,c1.body);assert.equal(c2.status,200,c2.body);assert.deepEqual(c1.json(),c2.json());
 const again=await post(a1,key,body);assert.equal(again.status,200);assert.deepEqual(again.json(),c1.json());
 const e=await effects(ev.id);assert.deepEqual([e.resolutions,e.audits],[1,1]);
 assert.equal((await owner.query('SELECT count(*)::int n FROM operations WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3',[L,a1.id,key])).rows[0].n,1);
 const other=await post(a1,key,{...body,reason:'otro payload'});assert.equal(other.status,409);assert.equal(other.json().code,'OPERACION_REUTILIZADA');
 assert.deepEqual(await effects(ev.id),e);
});

// Preparación owner que reproduce FIELMENTE el contrato 1 anterior: misma huella canónica, operación
// reservada, función 014 (el owner conserva EXECUTE) y resultado con el formato de resolutions.js previo.
async function historicConfirmed(actor,ev,d,reason) {
 const key=randomUUID(),body={contract_version:'1',event_id:ev.id,authorized_demand:d,reason};
 const c=await owner.connect();
 try {
  await c.query('BEGIN');
  await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash) VALUES($1,$2,$3,'autorizarYReanudar',$4)",[L,actor.id,key,digest(canonical({command:'autorizarYReanudar',body}))]);
  const row=(await c.query('SELECT * FROM public.authorize_and_resume($1,$2,$3,$4,$5::jsonb,$6)',[L,ev.id,actor.id,key,JSON.stringify(d),reason])).rows[0];
  const result={operation_id:key,event_id:ev.id,resolution_version:row.version,previous:{selected_resolution_version:row.previous_selected_version,attempt_count:row.previous_attempt_count,
   last_error:row.previous_last_error,quarantined_at:row.previous_quarantined_at,next_attempt_at:row.previous_next_attempt_at}};
  await c.query("UPDATE operations SET status='confirmed',http_status=200,result=$4,order_id=$5 WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[L,actor.id,key,result,ev.order_id]);
  await c.query('COMMIT');
 } catch(e) {await c.query('ROLLBACK');throw e;} finally {c.release();}
 return {key,body};
}
async function historicRejected(actor,ev,d,code,status,message) {
 const key=randomUUID(),body={contract_version:'1',event_id:ev.id,authorized_demand:d,reason:'histórico rechazado'};
 await owner.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result) VALUES($1,$2,$3,'autorizarYReanudar',$4,'rejected',$5,$6)",
  [L,actor.id,key,digest(canonical({command:'autorizarYReanudar',body})),status,{code,message,operation_id:key}]);
 return {key,body};
}

// EVIDENCIA DE ESTADO HISTÓRICO PREPARADO (revisión 3, D1/D2): la creación por contrato 1 está retirada y no se
// restaura; historicConfirmed reproduce la estructura persistida del contrato anterior (huella canónica, función 014,
// formato de resultado previo). No es un recorrido actual de creación por contrato 1.
test('E contrato 1 histórico: replay confirmado y rechazado proyectados sin ejecutar; revocación 403; petición nueva retirada; evidencia intacta',async()=>{
 const h=await makeUser('HISTÓRICO '+TAG,[['ordenes.crear','solicitante_vinculado'],['inventario.resolver','laboratorio']]);
 const ev=await criticalEvent({text:DANGEROUS});
 const conf=await historicConfirmed(h,ev,demand(ev.workId),'histórico confirmado');
 const pub=await criticalEvent({quarantine:false});await dispatch([pub.id],{consumers:{orden_enviada:[{name:'ap_ok',handle:async()=>({})}]}});
 const rej=await historicRejected(h,pub,demand(pub.workId),'EVENTO_PUBLICADO',409,'El evento ya fue publicado; no admite resoluciones.');
 const rejBad=await historicRejected(h,ev,demand(ev.workId,'x'),'RESOLUCION_INCONSISTENTE',422,'RESOLUCION_INCONSISTENTE: cantidad inválida "x;DROP TABLE users" (trabajo 1, SKU 2)');
 const storedBefore=[await op(h,conf.key),await op(h,rej.key),await op(h,rejBad.key)];
 const effBefore=await effects(ev.id);
 const opsOf=async()=>(await owner.query('SELECT operation_id,command,status,http_status,request_hash,result FROM operations WHERE laboratory_id=$1 AND actor_id=$2 ORDER BY operation_id',[L,h.id])).rows;
 assert.equal(storedBefore[0].request_hash,digest(canonical({command:'autorizarYReanudar',body:conf.body})),'huella del contrato anterior');
 assert.equal(storedBefore[0].command,'autorizarYReanudar');
 const r1=await post(h,conf.key,conf.body);assert.equal(r1.status,200,r1.body);clean(r1.body,'replay confirmado');
 assert.deepEqual(r1.json(),{operation_id:conf.key,event_id:ev.id,resolution_version:1,previous:{selected_resolution_version:null,attempt_count:1,
  quarantined_at:storedBefore[0].result.previous.quarantined_at,next_attempt_at:null,error:{code:'DEMANDA_CRITICA_VACIA',message:'Un trabajo crítico no tiene demanda de material; requiere una resolución autorizada.'}}});
 const r2=await post(h,rej.key,rej.body);assert.equal(r2.status,409);assert.deepEqual(r2.json(),{operation_id:rej.key,code:'EVENTO_PUBLICADO',message:'El evento ya fue procesado; no admite resoluciones.',requested_event_id:null,event_association:'no_verificable'});   // D2: histórico sin evento
 const r3=await post(h,rejBad.key,rejBad.body);assert.equal(r3.status,422);clean(r3.body,'replay rechazado');assert.equal(r3.json().message,'La demanda autorizada no es válida para este evento.');
 assert.deepEqual(await effects(ev.id),effBefore,'el replay no ejecuta la función ni añade filas');
 const opsAfterReplay=await opsOf();assert.equal(opsAfterReplay.length,3,'ninguna operación nueva por los replays');
 // Misma clave con otro payload y clave de otro comando.
 assert.equal((await post(h,conf.key,{...conf.body,reason:'alterado'})).json().code,'OPERACION_REUTILIZADA');
 const orderKey=randomUUID();
 const ord=await app.inject({method:'POST',url:'/api/v1/orders',headers:{...headers(h),'idempotency-key':orderKey},payload:{header:{patient_reference:'PACIENTE '+TAG,requesting_dentist_id:h.dentist,origin_channel:'ensayo'},works:[work(items.removible)]}});
 assert.equal(ord.statusCode,201);
 assert.equal((await post(h,orderKey,conf.body)).json().code,'OPERACION_REUTILIZADA');
 // Petición nueva con contrato 1: retirada sin filas.
 const fresh=randomUUID();
 const r4=await post(h,fresh,{...conf.body,reason:'nuevo intento contrato 1'});
 assert.equal(r4.status,409);assert.equal(r4.json().code,'CONTRATO_RETIRADO');
 assert.equal(await op(h,fresh),null);assert.deepEqual(await effects(ev.id),effBefore);
 // Evidencia histórica intacta (resultado y huella).
 assert.deepEqual([await op(h,conf.key),await op(h,rej.key),await op(h,rejBad.key)],storedBefore);
 assert.ok(storedBefore[0].result.previous.last_error.includes('SELECT * FROM users'));
 // Permiso revocado: el replay exige autorización vigente.
 await owner.query('DELETE FROM user_grants WHERE id=$1',[h.grantIds['inventario.resolver']]);
 const opsBefore403=await opsOf();
 assert.equal((await post(h,conf.key,conf.body)).status,403);
 assert.deepEqual(await effects(ev.id),effBefore,'D2: sin efectos tras el 403');assert.deepEqual(await opsOf(),opsBefore403,'D2: operaciones intactas tras el 403');
});

test('F proyección: POST, replay y recuperación sin texto crudo; rechazos con mensaje de catálogo; evidencia intacta',async()=>{
 const ev=await criticalEvent({text:DANGEROUS});const key=randomUUID();const body=v2(ev,await tokenOf(ev.id));
 const r=await post(a1,key,body);assert.equal(r.status,200,r.body);clean(r.body,'POST');
 assert.deepEqual(r.json().previous.error,{code:'DEMANDA_CRITICA_VACIA',message:'Un trabajo crítico no tiene demanda de material; requiere una resolución autorizada.'});
 assert.match(r.json().previous.quarantined_at,/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/,'microsegundos conservados');
 const replay=await post(a1,key,body);clean(replay.body,'replay');assert.deepEqual(replay.json(),r.json());
 const rec=await get(a1,`/api/v1/inventario/resoluciones/operaciones/${key}`);clean(rec.body,'recuperación');
 assert.deepEqual(rec.json(),{status:'confirmed',http_status:200,receipt:r.json()});
 assert.ok((await op(a1,key)).result.previous.last_error.includes('sintetico-secreto-123'),'evidencia almacenada intacta');
 const bad=await criticalEvent({text:DANGEROUS});const bk=randomUUID();
 const rb=await post(a1,bk,v2(bad,await tokenOf(bad.id),demand(bad.workId,'x;DROP TABLE users')));
 assert.equal(rb.status,422,rb.body);clean(rb.body,'rechazo');assert.deepEqual(rb.json(),{operation_id:bk,code:'RESOLUCION_INCONSISTENTE',message:'La demanda autorizada no es válida para este evento.',requested_event_id:bad.id,event_association:'registrada'});   // D2
 assert.ok((await op(a1,bk)).result.message.includes('DROP TABLE'),'el mensaje original se conserva como evidencia');
 const rbRec=await get(a1,`/api/v1/inventario/resoluciones/operaciones/${bk}`);clean(rbRec.body,'recuperación de rechazo');
 assert.deepEqual(rbRec.json(),{status:'rejected',http_status:422,rejection:rb.json()});
});

test('G recuperación de la operación propia: confirmada, rechazada, unknown, otro actor, otro comando y respuesta perdida',async()=>{
 const ev=await criticalEvent();const key=randomUUID();const body=v2(ev,await tokenOf(ev.id));
 await post(a1,key,body);                                                    // respuesta «perdida»: no se lee
 const rec=await get(a1,`/api/v1/inventario/resoluciones/operaciones/${key}`);assert.equal(rec.status,200);assert.equal(rec.json().status,'confirmed');
 const replay=await post(a1,key,body);assert.deepEqual(replay.json(),rec.json().receipt);
 assert.equal((await effects(ev.id)).resolutions,1,'sin segunda versión');
 const other=await get(a2,`/api/v1/inventario/resoluciones/operaciones/${key}`);assert.equal(other.status,202);
 assert.deepEqual(other.json(),{status:'unknown',operation_id:key,code:'DESCONOCIDA_O_EN_CURSO'});
 assert.equal((await get(a1,`/api/v1/inventario/resoluciones/operaciones/${randomUUID()}`)).status,202);
 const stale=await post(a1,randomUUID(),body);assert.equal(stale.json().code,'ESTADO_CAMBIADO');
 const sr=await get(a1,`/api/v1/inventario/resoluciones/operaciones/${stale.json().operation_id}`);assert.deepEqual([sr.json().status,sr.json().rejection.code],['rejected','ESTADO_CAMBIADO']);
 const orderKey=randomUUID();
 const ord=await app.inject({method:'POST',url:'/api/v1/orders',headers:{...headers(a1),'idempotency-key':orderKey},payload:{header:{patient_reference:'PACIENTE '+TAG,requesting_dentist_id:a1.dentist,origin_channel:'ensayo'},works:[work(items.removible)]}});
 assert.equal(ord.statusCode,201);
 const oc=await get(a1,`/api/v1/inventario/resoluciones/operaciones/${orderKey}`);assert.equal(oc.status,409);assert.equal(oc.json().code,'OPERACION_REUTILIZADA');
 assert.equal((await get(plain,`/api/v1/inventario/resoluciones/operaciones/${key}`)).status,403);
});

test('H rollback: un fallo antes de completar no deja resolución, auditoría ni selección parciales (verificado desde otra conexión)',async()=>{
 const ev=await criticalEvent();const before=await effects(ev.id);
 const c=await runtime.connect();
 try {
  await c.query('BEGIN');const key=randomUUID();
  await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash) VALUES($1,$2,$3,'autorizarYReanudar','sql')",[L,a1.id,key]);
  const row=(await c.query('SELECT * FROM public.authorize_and_resume_v2($1,$2,$3,$4,$5::jsonb,$6)',[ev.id,a1.id,key,before.token,JSON.stringify(demand(ev.workId)),'rollback'])).rows[0];
  assert.equal(row.version,1);
  assert.deepEqual(await effects(ev.id),before,'otra conexión no ve efectos no confirmados');
  await assert.rejects(c.query('SELECT 1/0'),e=>e.code==='22012');
 } finally {await c.query('ROLLBACK');c.release();}
 assert.deepEqual(await effects(ev.id),before,'sin efectos parciales tras el fallo');
});
