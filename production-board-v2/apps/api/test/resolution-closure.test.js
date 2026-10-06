import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import pg from 'pg';
import {createApp} from '../src/app.js';
import {createDispatcher} from '../src/dispatcher.js';
import {localConfig,ownerDb} from '../src/config.js';
import {digest,secret} from '../src/security.js';
// Incremento IV · cierre persistente de intenciones de autorización sobre PostgreSQL REAL (base
// sintética de regresión). Fixtures propios (prefijo CI4-<tag>). Dispatcher solo DIRIGIDO a eventos
// propios. Carreras con conexiones independientes, barreras explícitas (bloqueos reales tomados por
// una conexión «holder») y verificación por PID con pg_blocking_pids; timeouts acotados; liberación en
// finally; verificación final desde otra conexión. Ninguna respuesta de negocio se fabrica: las
// operaciones pasan por el endpoint real y su COMMIT real.
const config=localConfig();
const owner=new pg.Pool(ownerDb(config));
const runtime=new pg.Pool({...config.db,max:6});
const L=config.labId,W=config.defaultWarehouseId;
const TAG='CI4-'+randomUUID().slice(0,8);
let app,a1,a2,plain,scoped,items,sku;
const shared={};

async function makeUser(name,grants) {
 const id=randomUUID(),token=secret(),csrf=secret();
 const dentist=(await owner.query('SELECT id FROM dentists ORDER BY id LIMIT 1')).rows[0].id;
 await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)',[L,id,name]);
 await owner.query('INSERT INTO user_dentist_links VALUES($1,$2,$3)',[L,id,dentist]);
 for(const [permission,scope] of grants) await owner.query('INSERT INTO user_grants VALUES($1,$2,$3,$4,$5,null)',[randomUUID(),L,id,permission,scope]);
 await owner.query("INSERT INTO sessions(token_hash,laboratory_id,user_id,csrf_token,expires_at) VALUES($1,$2,$3,$4,now()+interval '1 hour')",[digest(token),L,id,csrf]);
 return {id,token,csrf,dentist};
}
// Segunda sesión del MISMO actor: el hook onRequest renueva last_seen_at de la sesión usada, y esa
// fila la bloquea FOR SHARE la operación en curso; con otra sesión, la única espera posible del cierre
// es el bloqueo de intención (advisory) que comparte con la operación.
async function secondSession(u) {
 const token=secret(),csrf=secret();
 await owner.query("INSERT INTO sessions(token_hash,laboratory_id,user_id,csrf_token,expires_at) VALUES($1,$2,$3,$4,now()+interval '1 hour')",[digest(token),L,u.id,csrf]);
 return {...u,token,csrf};
}
const headers=(u,{csrf}={})=>u?{cookie:`innovatech_session=${u.token}`,origin:config.origin,'x-csrf-token':csrf??u.csrf}:{origin:config.origin};
const res=r=>({status:r.statusCode,body:r.body,json:()=>JSON.parse(r.body)});
const post=async(u,key,payload)=>res(await app.inject({method:'POST',url:'/api/v1/inventario/resoluciones',headers:{...headers(u),'idempotency-key':key},payload}));
const close=async(u,key,payload,opts)=>res(await app.inject({method:'POST',url:`/api/v1/inventario/resoluciones/operaciones/${key}/cerrar`,headers:headers(u,opts),payload}));
const recover=async(u,key)=>res(await app.inject({url:`/api/v1/inventario/resoluciones/operaciones/${key}`,headers:{cookie:`innovatech_session=${u.token}`}}));
const get=async(u,url)=>res(await app.inject({url,headers:{cookie:`innovatech_session=${u.token}`}}));
const body=(ev,reason='cierre '+TAG)=>({contract_version:'1',event_id:ev.id,reason});
const work=(item)=>({client_work_key:randomUUID(),category:item.category,catalog_item_id:item.catalog_item_id,catalog_item_version:item.catalog_item_version,quantity:'1',unit:item.unit,details_schema_version:item.details_schema_version,details:{}});
async function orderEvent(works,user=a1,key=randomUUID()) {
 const r=await app.inject({method:'POST',url:'/api/v1/orders',headers:{...headers(user),'idempotency-key':key},payload:{header:{patient_reference:'PACIENTE SINTÉTICO '+TAG,requesting_dentist_id:user.dentist,origin_channel:'ensayo'},works}});
 assert.equal(r.statusCode,201,r.body);
 return (await owner.query('SELECT * FROM business_events WHERE laboratory_id=$1 AND order_id=$2',[L,r.json().order_id])).rows[0];
}
async function dispatch(ids,opts={}) {return createDispatcher(runtime,config,{eventIds:ids,batch:ids.length,onError:()=>{},...opts}).tick();}
const failing=text=>({orden_enviada:[{name:'ci4_fail',handle:async()=>{throw new Error(text);}}]});
async function quarantine(id) {assert.equal((await dispatch([id],{maxAttempts:1,consumers:failing('DEMANDA_CRITICA_VACIA: fixture CI4 (preparación de cuarentena)')})).quarantined,1);}
async function criticalEvent() {
 const base=await orderEvent([work(items.fija)]);assert.equal((await dispatch([base.id])).published,1);
 const fija={...base.content.demand[0],lines:[],recipe_version:null,warnings:['empty_recipe_detected']};
 const id=randomUUID();
 await owner.query("INSERT INTO business_events(laboratory_id,id,order_id,actor_id,operation_id,type,revision,schema_version,content) VALUES($1,$2,$3,$4,$5,'orden_enviada',2,'2',$6)",[L,id,base.order_id,base.actor_id,base.operation_id,{...base.content,demand:[fija]}]);
 await quarantine(id);
 return {id,workId:fija.work_id,order_id:base.order_id};
}
const tokenOf=async id=>(await owner.query('SELECT public.event_state_token(laboratory_id,id,published_at,quarantined_at,next_attempt_at,attempt_count,selected_resolution_version,last_error) t FROM business_events WHERE laboratory_id=$1 AND id=$2',[L,id])).rows[0].t;
const v2=(ev,token,reason='autorización '+TAG)=>({contract_version:'2',event_id:ev.id,expected_state_token:token,authorized_demand:[{work_id:ev.workId,lines:[{sku_id:sku['SKU-RESINA'].id,quantity:'1',unit:'g'}]}],reason});
async function authorize(u,ev) {
 if(!(await owner.query('SELECT quarantined_at FROM business_events WHERE id=$1',[ev.id])).rows[0].quarantined_at) await quarantine(ev.id);
 const r=await post(u,randomUUID(),v2(ev,await tokenOf(ev.id)));assert.equal(r.status,200,r.body);return r.json();
}
const effects=async id=>(await owner.query(`SELECT (SELECT count(*)::int FROM event_resolutions WHERE event_id=$1) resolutions,(SELECT count(*)::int FROM resume_audit WHERE event_id=$1) audits,
 (SELECT count(*)::int FROM stock_reservations WHERE source_event_id=$1) reservations,public.event_state_token(laboratory_id,id,published_at,quarantined_at,next_attempt_at,attempt_count,selected_resolution_version,last_error) token
 FROM business_events WHERE laboratory_id=$2 AND id=$1`,[id,L])).rows[0];
const closures=async key=>(await owner.query(`SELECT actor_id,event_id,reason,to_char(closed_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') closed_at FROM resolucion_intent_closures WHERE laboratory_id=$1 AND operation_id=$2 ORDER BY actor_id`,[L,key])).rows;
const operation=async(u,key)=>(await owner.query('SELECT command,status,http_status,result FROM operations WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3',[L,u.id,key])).rows[0]??null;
const waitFor=async(fn,what,ms=4000)=>{const end=Date.now()+ms;for(;;){const v=await fn();if(v) return v;if(Date.now()>end) throw new Error('tiempo agotado: '+what);await new Promise(r=>setTimeout(r,15));}};
const waiters=async()=>(await owner.query("SELECT pid,pg_blocking_pids(pid) AS by,wait_event_type AS wt,wait_event AS we FROM pg_stat_activity WHERE usename='innovatech_api' AND wait_event_type='Lock'")).rows;
const MICRO=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;

before(async()=>{
 app=await createApp(config);
 const base=[['ordenes.crear','solicitante_vinculado'],['inventario.resolver','laboratorio'],['inventario.recibir','laboratorio'],['inventario.surtir','laboratorio']];
 a1=await makeUser('ADMIN 1 '+TAG,base);a2=await makeUser('ADMIN 2 '+TAG,base);
 plain=await makeUser('SIN RESOLVER '+TAG,[['ordenes.crear','solicitante_vinculado'],['inventario.recibir','laboratorio']]);
 scoped=await makeUser('ALCANCE INCORRECTO '+TAG,[['inventario.resolver','solicitante_vinculado']]);
 items=Object.fromEntries((await app.inject({url:'/api/v1/alta/catalogo',headers:headers(a1)})).json().items.filter(i=>i.details_schema_version==='synthetic-v1').map(i=>[i.category,i]));
 sku=Object.fromEntries((await owner.query('SELECT code,id,unit FROM skus WHERE laboratory_id=$1',[L])).rows.map(r=>[r.code,r]));
});
after(async()=>{await app?.close();await owner.end();await runtime.end();});

test('01 cierre sin operación y recuperación como closed; el evento no cambia',async()=>{
 const ev=await criticalEvent();const before=await effects(ev.id);const key=randomUUID();
 const r=await close(a1,key,body(ev,'motivo original'));
 assert.equal(r.status,200,r.body);
 const j=r.json();assert.deepEqual(Object.keys(j).sort(),['closed_at','event_id','operation_id','reason','status']);
 assert.deepEqual([j.status,j.operation_id,j.event_id,j.reason],['closed',key,ev.id,'motivo original']);assert.match(j.closed_at,MICRO);
 const g=await recover(a1,key);assert.equal(g.status,200);assert.deepEqual(g.json(),j);
 assert.deepEqual(await closures(key),[{actor_id:a1.id,event_id:ev.id,reason:'motivo original',closed_at:j.closed_at}]);
 assert.deepEqual(await effects(ev.id),before,'no modifica evento, selección, intentos, backoff, reservas ni auditorías');
 assert.equal(await operation(a1,key),null);
 shared.t1={ev,key,closed:j};
});

test('02 petición retenida antes del backend, cierre confirmado y entrega tardía: OPERACION_CERRADA estable y cero resoluciones',async()=>{
 const ev=await criticalEvent();const key=randomUUID();
 // Retención de transporte: la petición se construye con su token vigente y NO se envía hasta después del cierre.
 const held=v2(ev,await tokenOf(ev.id));
 assert.equal((await close(a1,key,body(ev))).json().status,'closed');
 const late=await post(a1,key,held);assert.equal(late.status,409,late.body);assert.equal(late.json().code,'OPERACION_CERRADA');
 const again=await post(a1,key,held);assert.deepEqual([again.status,again.json().code],[409,'OPERACION_CERRADA']);
 assert.equal(await operation(a1,key),null);
 const e=await effects(ev.id);assert.deepEqual([e.resolutions,e.audits],[0,0]);
 console.log('02 retenido: cuerpo del POST v2 en el cliente; entregado tras el cierre →',late.json().code);
});

test('03 carrera: la operación gana el bloqueo y confirma; el cierre devuelve su resultado sin insertar cierre',async()=>{
 const ev=await criticalEvent();const key=randomUUID();const payload=v2(ev,await tokenOf(ev.id));
 const holder=await owner.connect();let pPost,pClose,chain;
 try {
  await holder.query('BEGIN');await holder.query('SELECT 1 FROM business_events WHERE id=$1 FOR UPDATE',[ev.id]);
  const holderPid=(await holder.query('SELECT pg_backend_pid() p')).rows[0].p;
  pPost=post(a1,key,payload);
  const postPid=(await waitFor(async()=>(await waiters()).find(w=>w.by.includes(holderPid)),'POST esperando al holder')).pid;
  pClose=close(await secondSession(a1),key,body(ev,'cierre en carrera'));
  const closeW=await waitFor(async()=>(await waiters()).find(w=>w.by.includes(postPid)),'cierre esperando a la operación');
  assert.equal(closeW.we,'advisory','el cierre espera el bloqueo de intención de la operación');
  chain={holder:holderPid,post:{pid:postPid,bloqueado_por:[holderPid]},cierre:{pid:closeW.pid,bloqueado_por:closeW.by,espera:closeW.we}};
 } finally {await holder.query('ROLLBACK');holder.release();}
 const [p,c]=await Promise.all([pPost,pClose]);
 assert.equal(p.status,200,p.body);assert.equal(c.status,200,c.body);
 assert.deepEqual(c.json(),{status:'confirmed',http_status:200,receipt:p.json()});
 assert.deepEqual(await closures(key),[],'no se insertó cierre');
 const o=await operation(a1,key);assert.deepEqual([o.status,o.result.resolution_version],['confirmed',1]);
 assert.equal((await effects(ev.id)).resolutions,1);
 console.log('03 carrera',JSON.stringify(chain),'→ operación confirmada, cierre devolvió confirmed; filas de cierre: 0');
 shared.t3={ev,key};
});

test('04 carrera: la operación toma el bloqueo pero revierte; el cierre gana después y la clave queda cerrada',async()=>{
 const ev=await criticalEvent();const key=randomUUID();const payload=v2(ev,await tokenOf(ev.id));const before=await effects(ev.id);
 const holder=await owner.connect();let pPost,pClose,chain;
 try {
  await holder.query('BEGIN');await holder.query('SELECT 1 FROM business_events WHERE id=$1 FOR UPDATE',[ev.id]);
  const holderPid=(await holder.query('SELECT pg_backend_pid() p')).rows[0].p;
  pPost=post(a1,key,payload);
  const postPid=(await waitFor(async()=>(await waiters()).find(w=>w.by.includes(holderPid)),'POST esperando al holder')).pid;
  pClose=close(await secondSession(a1),key,body(ev,'cierre tras reversión'));
  const closeW=await waitFor(async()=>(await waiters()).find(w=>w.by.includes(postPid)),'cierre esperando a la operación');
  assert.equal(closeW.we,'advisory','el cierre espera el bloqueo de intención de la operación');
  chain={holder:holderPid,post:{pid:postPid},cierre:{pid:closeW.pid,bloqueado_por:closeW.by,espera:closeW.we}};
  // Reversión real de la operación: se cancela su sentencia en curso (PID concreto); runCommand revierte todo.
  assert.equal((await owner.query('SELECT pg_cancel_backend($1) ok',[postPid])).rows[0].ok,true);
  const p=await pPost;assert.equal(p.status,503,p.body);chain.post.respuesta=p.json().code;
 } finally {await holder.query('ROLLBACK');holder.release();}   // la FK del cierre necesita la fila del evento libre
 const c=await pClose;assert.equal(c.status,200,c.body);assert.equal(c.json().status,'closed');chain.cierre.respuesta='closed';
 assert.equal(await operation(a1,key),null,'la operación revertida no dejó fila');
 assert.equal((await closures(key)).length,1);
 assert.deepEqual(await effects(ev.id),before,'sin resolución, auditoría ni cambio de estado');
 const late=await post(a1,key,payload);assert.deepEqual([late.status,late.json().code],[409,'OPERACION_CERRADA']);
 console.log('04 carrera',JSON.stringify(chain),'→ sin operación; 1 cierre; reintento de la clave: OPERACION_CERRADA');
});

test('05 dos cierres concurrentes de la misma intención: una fila y el mismo resultado persistido',async()=>{
 const ev=await criticalEvent();const key=randomUUID();
 const holder=await runtime.connect();let pa,pb,chain;
 try {
  await holder.query('BEGIN');await holder.query('SELECT public.intent_key_lock($1,$2,$3)',[L,a1.id,key]);
  const holderPid=(await holder.query('SELECT pg_backend_pid() p')).rows[0].p;
  pa=close(a1,key,body(ev,'motivo A'));pb=close(a1,key,body(ev,'motivo B'));
  const w=await waitFor(async()=>{const r=(await waiters()).filter(x=>x.pid!==holderPid);return r.length===2&&r;},'dos cierres esperando el bloqueo de intención');
  chain={holder:holderPid,cierres:w.map(x=>({pid:x.pid,bloqueado_por:x.by,espera:x.we}))};
  assert.ok(w.every(x=>x.by.includes(holderPid)||w.some(y=>x.by.includes(y.pid))),'cadena enraizada en el holder');
 } finally {await holder.query('ROLLBACK');holder.release();}
 const [a,b]=await Promise.all([pa,pb]);
 assert.equal(a.status,200);assert.equal(b.status,200);assert.deepEqual(a.json(),b.json());
 const rows=await closures(key);assert.equal(rows.length,1);assert.equal(rows[0].reason,a.json().reason);assert.equal(rows[0].closed_at,a.json().closed_at);
 console.log('05 carrera',JSON.stringify(chain),'→ 1 fila; motivo persistido:',rows[0].reason);
});

test('06 repetición con motivo distinto conserva el primer motivo y la primera fecha; 10 respuesta perdida recuperada sin duplicar',async()=>{
 const {ev,key,closed}=shared.t1;
 const again=await close(a1,key,body(ev,'otro motivo'));assert.equal(again.status,200);assert.deepEqual(again.json(),closed);
 assert.equal((await closures(key)).length,1);
 // 10: respuesta del cierre perdida (no se lee) y consulta posterior.
 const ev2=await criticalEvent();const k=randomUUID();
 await close(a1,k,body(ev2,'respuesta perdida'));
 const g=await recover(a1,k);assert.equal(g.json().status,'closed');
 const r=await close(a1,k,body(ev2,'repetido'));assert.deepEqual(r.json(),g.json());assert.equal((await closures(k)).length,1);
});

test('07 identidad: otro actor aislado; otro comando, otro evento y cierres de otra clase en conflicto estable',async()=>{
 const {ev,key}=shared.t1;
 assert.deepEqual((await recover(a2,key)).json(),{status:'unknown',operation_id:key,code:'DESCONOCIDA_O_EN_CURSO'});
 const own2=await close(a2,key,body(ev,'motivo del actor 2'));assert.equal(own2.json().reason,'motivo del actor 2');
 assert.deepEqual((await closures(key)).map(r=>r.actor_id).sort(),[a1.id,a2.id].sort());
 assert.equal((await recover(a1,key)).json().reason,'motivo original','el cierre del actor 1 no cambia');
 const k3=randomUUID();await orderEvent([work(items.removible)],a1,k3);
 const oc=await close(a1,k3,body(ev));assert.deepEqual([oc.status,oc.json().code],[409,'OPERACION_REUTILIZADA']);assert.deepEqual(await closures(k3),[]);
 const other=await criticalEvent();
 const oe=await close(a1,key,body(other));assert.deepEqual([oe.status,oe.json().code],[409,'EVENTO_INCONSISTENTE']);
 assert.equal((await closures(key)).find(r=>r.actor_id===a1.id).event_id,ev.id);
 const ce=await close(a1,shared.t3.key,body(other));assert.deepEqual([ce.status,ce.json().code],[409,'EVENTO_INCONSISTENTE']);
 // Cierre de recepción y cierre de resolución sobre la misma clave: conflicto en ambos sentidos.
 const k4=randomUUID();
 const rc=await app.inject({method:'POST',url:`/api/v1/inventario/recepciones/intenciones/${k4}/cerrar`,headers:headers(a1),payload:{contract_version:'1',reason:'recepción '+TAG}});
 assert.equal(rc.statusCode,200,rc.body);assert.equal(rc.json().status,'closed');
 const x1=await close(a1,k4,body(ev));assert.deepEqual([x1.status,x1.json().code],[409,'OPERACION_REUTILIZADA']);
 assert.deepEqual([(await recover(a1,k4)).status,(await recover(a1,k4)).json().code],[409,'OPERACION_REUTILIZADA']);
 const x2=await app.inject({method:'POST',url:`/api/v1/inventario/recepciones/intenciones/${key}/cerrar`,headers:headers(a1),payload:{contract_version:'1',reason:'x'}});
 assert.deepEqual([x2.statusCode,x2.json().code],[409,'OPERACION_REUTILIZADA']);
 const x3=await app.inject({method:'POST',url:`/api/v1/inventario/surtidos/${key}/cerrar`,headers:headers(a1),payload:{contract_version:'1',order_id:ev.order_id,reason:'x'}});
 assert.deepEqual([x3.statusCode,x3.json().code],[409,'OPERACION_REUTILIZADA']);
 const counts=(await owner.query('SELECT (SELECT count(*)::int FROM recepcion_intent_closures WHERE actor_id=$1 AND operation_id=$2) r,(SELECT count(*)::int FROM surtido_intent_closures WHERE actor_id=$1 AND operation_id=$2) s',[a1.id,key])).rows[0];
 assert.deepEqual(counts,{r:0,s:0},'sin auditorías contradictorias');
});

test('08 sin sesión, sin permiso, alcance incorrecto, CSRF inválido, cuerpo inválido y evento inexistente: sin efectos',async()=>{
 const ev=await criticalEvent();const key=randomUUID();const before=await effects(ev.id);
 const cases=[['sin sesión',await close(null,key,body(ev)),401,'SESION_REQUERIDA'],['sin permiso',await close(plain,key,body(ev)),403,'NO_AUTORIZADO'],
  ['alcance incorrecto',await close(scoped,key,body(ev)),403,'NO_AUTORIZADO'],['CSRF inválido',await close(a1,key,body(ev),{csrf:'x'}),403,'CSRF_INVALIDO'],
  ['campo extra',await close(a1,key,{...body(ev),actor_id:a2.id}),400,'DATOS_INVALIDOS'],['evento inexistente',await close(a1,key,{...body(ev),event_id:randomUUID()}),404,'EVENTO_INEXISTENTE']];
 for(const [name,r,status,code] of cases) {assert.equal(r.status,status,name+': '+r.body);assert.equal(r.json().code,code,name);}
 assert.equal((await recover(plain,key)).status,403);
 assert.deepEqual(await closures(key),[]);assert.deepEqual(await effects(ev.id),before);
});

test('09 SQL directo como runtime: operación tras cierre, cierre con operación y cierre de otra clase rechazados; UPDATE y DELETE denegados; ACL',async()=>{
 const acl=(await owner.query(`SELECT has_table_privilege('innovatech_api','public.resolucion_intent_closures','SELECT') sel,has_table_privilege('innovatech_api','public.resolucion_intent_closures','INSERT') ins,
  has_table_privilege('innovatech_api','public.resolucion_intent_closures','UPDATE') upd,has_table_privilege('innovatech_api','public.resolucion_intent_closures','DELETE') del,
  has_table_privilege('innovatech_api','public.resolucion_intent_closures','TRUNCATE') trunc,
  coalesce((SELECT bool_or(a.grantee=0) FROM pg_class k,aclexplode(k.relacl) a WHERE k.oid='public.resolucion_intent_closures'::regclass),false) table_public,
  coalesce((SELECT bool_or(a.grantee=0) FROM pg_proc p,aclexplode(p.proacl) a WHERE p.oid='public.guard_intent_exclusion()'::regprocedure),false) guard_public,
  has_function_privilege('innovatech_api','public.authorize_and_resume(uuid,uuid,uuid,uuid,jsonb,text)','EXECUTE') old_api,
  (SELECT count(*)::int FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.member WHERE r.rolname='innovatech_api') memberships`)).rows[0];
 assert.deepEqual(acl,{sel:true,ins:true,upd:false,del:false,trunc:false,table_public:false,guard_public:false,old_api:false,memberships:0});
 console.log('09 ACL',JSON.stringify(acl));
 const {ev,key}=shared.t1;
 const attempt=async(sql,args)=>{const c=await runtime.connect();try {await c.query('BEGIN');await c.query(sql,args);return null;} catch(e) {return e.code;} finally {await c.query('ROLLBACK');c.release();}};
 assert.equal(await attempt("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash) VALUES($1,$2,$3,'autorizarYReanudar','sql')",[L,a1.id,key]),'P0C01');
 assert.equal(await attempt("INSERT INTO resolucion_intent_closures(laboratory_id,actor_id,operation_id,event_id,reason) VALUES($1,$2,$3,$4,'sql')",[L,a1.id,shared.t3.key,shared.t3.ev.id]),'P0C02');
 const k=randomUUID();await owner.query("INSERT INTO recepcion_intent_closures(laboratory_id,actor_id,operation_id,reason) VALUES($1,$2,$3,'recepción fixture CI4')",[L,a1.id,k]);
 assert.equal(await attempt("INSERT INTO resolucion_intent_closures(laboratory_id,actor_id,operation_id,event_id,reason) VALUES($1,$2,$3,$4,'sql')",[L,a1.id,k,ev.id]),'P0C03');
 assert.equal(await attempt("UPDATE resolucion_intent_closures SET reason='x' WHERE operation_id=$1",[key]),'42501');
 assert.equal(await attempt('DELETE FROM resolucion_intent_closures WHERE operation_id=$1',[key]),'42501');
 await assert.rejects(owner.query("UPDATE resolucion_intent_closures SET reason='x' WHERE operation_id=$1",[key]),/immutable historical record/);
 assert.equal((await closures(key)).find(r=>r.actor_id===a1.id).reason,'motivo original');
});

test('11 fallo antes del COMMIT: otra conexión no ve el cierre y no queda nada tras el fallo',async()=>{
 const ev=await criticalEvent();const key=randomUUID();
 const c=await runtime.connect();
 try {
  await c.query('BEGIN');await c.query('SELECT public.intent_key_lock($1,$2,$3)',[L,a1.id,key]);
  await c.query("INSERT INTO resolucion_intent_closures(laboratory_id,actor_id,operation_id,event_id,reason) VALUES($1,$2,$3,$4,'sin confirmar')",[L,a1.id,key,ev.id]);
  assert.deepEqual(await closures(key),[],'otra conexión no ve la fila no confirmada');
  await assert.rejects(c.query('SELECT 1/0'),e=>e.code==='22012');
 } finally {await c.query('ROLLBACK');c.release();}
 assert.deepEqual(await closures(key),[]);assert.equal((await recover(a1,key)).status,202);
});

test('12 auditoría paginada con autorizaciones y cierres: tipos, identidades y orden contra PostgreSQL; cursor anterior rechazado',async()=>{
 const ev=await criticalEvent();
 await authorize(a1,ev);await close(a1,randomUUID(),body(ev,'cierre 1'));await close(a2,randomUUID(),body(ev,'cierre 2'));
 await authorize(a2,ev);await close(a1,randomUUID(),body(ev,'cierre 3'));await authorize(a1,ev);await close(a2,randomUUID(),body(ev,'cierre 4'));
 const expected=(await owner.query(`SELECT kind,entry_id,actor_id::text FROM (
   SELECT 'autorizacion'::text kind,created_at at,id::text entry_id,actor_id FROM resume_audit WHERE laboratory_id=$1 AND event_id=$2
   UNION ALL SELECT 'cierre_intencion',closed_at,operation_id::text,actor_id FROM resolucion_intent_closures WHERE laboratory_id=$1 AND event_id=$2) x
  ORDER BY at DESC,kind COLLATE "C" DESC,entry_id COLLATE "C" DESC,actor_id DESC`,[L,ev.id])).rows.map(r=>[r.kind,r.entry_id,r.actor_id]);
 const seen=[];let cursor=null,pages=0;
 do {
  const r=await get(a1,`/api/v1/inventario/eventos/${ev.id}/auditoria?limit=3${cursor?`&cursor=${cursor}`:''}`);assert.equal(r.status,200,r.body);
  const j=r.json();seen.push(...j.items);cursor=j.next_cursor;pages++;
 } while(cursor);
 assert.deepEqual(seen.map(i=>[i.kind,i.entry_id,i.actor.user_id]),expected);
 assert.equal(expected.filter(x=>x[0]==='cierre_intencion').length,4);assert.equal(pages,3);
 for(const i of seen.filter(x=>x.kind==='cierre_intencion')) {
  assert.deepEqual(Object.keys(i).sort(),['actor','created_at','entry_id','kind','operation_id','out_of_contract_fields','reason']);
 }
 const h=(await get(a1,`/api/v1/inventario/eventos/${ev.id}`)).json();assert.deepEqual([h.totals.audits,h.totals.closures],[3,4]);
 const oldBind=createHash('sha256').update(JSON.stringify([L,'auditoria',ev.id])).digest('base64url').slice(0,32);
 const oldCursor=Buffer.from(JSON.stringify({v:1,f:oldBind,p:{t:seen[0].created_at,i:seen[0].entry_id}})).toString('base64url');
 const old=await get(a1,`/api/v1/inventario/eventos/${ev.id}/auditoria?cursor=${oldCursor}`);assert.deepEqual([old.status,old.json().code],[400,'CURSOR_INCOMPATIBLE']);
 console.log('12 auditoría',JSON.stringify({entradas:expected.length,paginas:pages,orden:expected.map(x=>x[0])}));
});

test('13 cierres de recepción y surtido siguen bloqueando sus peticiones tardías',async()=>{
 const k=randomUUID();
 const rc=await app.inject({method:'POST',url:`/api/v1/inventario/recepciones/intenciones/${k}/cerrar`,headers:headers(a1),payload:{contract_version:'1',reason:'cierre de recepción '+TAG}});
 assert.equal(rc.json().status,'closed');
 const late=await app.inject({method:'POST',url:'/api/v1/inventario/recepciones',headers:{...headers(a1),'idempotency-key':k},
  payload:{contract_version:'1',warehouse_id:W,reference:'tardía '+TAG,lines:[{sku_id:randomUUID(),lot_id:randomUUID(),quantity:'1'}]}});
 assert.deepEqual([late.statusCode,late.json().code],[409,'OPERACION_CERRADA']);
 const ev=await criticalEvent();const ks=randomUUID();
 const sc=await app.inject({method:'POST',url:`/api/v1/inventario/surtidos/${ks}/cerrar`,headers:headers(a1),payload:{contract_version:'1',order_id:ev.order_id,reason:'cierre de surtido '+TAG}});
 assert.equal(sc.statusCode,200,sc.body);assert.equal(sc.json().status,'closed');
 const c=await runtime.connect();
 try {await c.query('BEGIN');await assert.rejects(c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash) VALUES($1,$2,$3,'surtirMaterial','x')",[L,a1.id,ks]),e=>e.code==='P0C01');}
 finally {await c.query('ROLLBACK');c.release();}
});

test('14 autorización v2 y recuperación siguen conservando resultados y proyecciones',async()=>{
 const ev=await criticalEvent();const key=randomUUID();const payload=v2(ev,await tokenOf(ev.id));
 const r=await post(a1,key,payload);assert.equal(r.status,200,r.body);assert.ok(!r.body.includes('last_error'));
 assert.deepEqual((await post(a1,key,payload)).json(),r.json());
 assert.deepEqual((await recover(a1,key)).json(),{status:'confirmed',http_status:200,receipt:r.json()});
 const c=await close(a1,key,body(ev));assert.deepEqual(c.json(),{status:'confirmed',http_status:200,receipt:r.json()});
 const stale=await post(a1,randomUUID(),payload);assert.equal(stale.json().code,'ESTADO_CAMBIADO');
 const sc=await close(a1,stale.json().operation_id,body(ev));assert.deepEqual([sc.json().status,sc.json().rejection.code],['rejected','ESTADO_CAMBIADO']);
});
