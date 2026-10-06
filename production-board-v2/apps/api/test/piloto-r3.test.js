import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {createApp} from '../src/app.js';
import {createDispatcher,defaultConsumers} from '../src/dispatcher.js';
import {inventoryReservationConsumer} from '../src/inventory.js';
import {localConfig,ownerDb} from '../src/config.js';
import {digest,secret} from '../src/security.js';
import {canonical} from '../src/contracts.js';
// Revisión 3 de la matriz A–G: brechas de API sobre PostgreSQL REAL (diseño en
// docs/evidence/aceptacion-piloto-r3/20-disenio-pruebas.md). Sesiones SINTÉTICAS: ninguna de estas
// garantías depende de OIDC y ninguna se presenta como evidencia de autenticación. Fixtures propios
// (prefijo R3-<tag>); dispatcher siempre DIRIGIDO por eventIds; oráculos desde otra conexión (owner);
// barreras por bloqueos reales verificados en pg_stat_activity/pg_locks, nunca sleeps como evidencia.
const config=localConfig();
const owner=new pg.Pool(ownerDb(config));
const runtime=new pg.Pool({...config.db,max:6});
const L=config.labId,W=config.defaultWarehouseId;
const TAG='R3-'+randomUUID().slice(0,8);
const MAX_RESPONSE_BYTES=256*1024;
// Textos prohibidos de la matriz (recorrido F), idénticos a la revisión 2.
const FORBIDDEN_TEXTS=["DEMANDA_CRITICA_VACIA: x'; SELECT * FROM users; --",'DEMANDA_CRITICA_VACIA: at Object.<anonymous> (/srv/app.js:1:1)',
 'DEMANDA_CRITICA_VACIA: password=sintetico-secreto-123','<img src=x onerror=alert(1)>','duplicate key value violates unique constraint "r3_fixture_pkey"'];
const FORBIDDEN_SUBSTRINGS=["x'; SELECT","SELECT * FROM users",'Object.<anonymous>','/srv/app.js','password=','sintetico-secreto-123','<img','onerror','duplicate key','r3_fixture_pkey','last_error'];
const CATALOG={DEMANDA_CRITICA_VACIA:'Un trabajo crítico no tiene demanda de material; requiere una resolución autorizada.',
 POSTCONDICION_RESERVAS:'Las reservas no coincidieron con la demanda y se revirtieron.',ERROR_NO_CLASIFICADO:'Error técnico no clasificado; requiere intervención técnica.'};
let app,a1,a2,wrongScope,items,fixedSku;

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
const RESOLVER=[['ordenes.crear','solicitante_vinculado'],['inventario.resolver','laboratorio']];
const headers=u=>({cookie:`innovatech_session=${u.token}`,origin:config.origin,'x-csrf-token':u.csrf});
const res=r=>({status:r.statusCode,body:r.body,json:()=>JSON.parse(r.body)});
const post=async(u,key,payload)=>res(await app.inject({method:'POST',url:'/api/v1/inventario/resoluciones',headers:{...headers(u),'idempotency-key':key},payload}));
const get=async(u,url)=>res(await app.inject({url,headers:{cookie:`innovatech_session=${u.token}`}}));
const close=async(u,key,payload)=>res(await app.inject({method:'POST',url:`/api/v1/inventario/resoluciones/operaciones/${key}/cerrar`,headers:headers(u),payload}));
const clean=(body,where)=>{for(const f of FORBIDDEN_SUBSTRINGS) assert.ok(!body.includes(f),`${where}: contiene «${f}»`);};
// Detalles literales por esquema: synthetic-v1 exige {}; la variante dental total de los fixtures, su estructura vacía válida.
const TOTAL=()=>({variant:'total',arch:'upper',colors:{work:{guide:'',tone:''},substrate:{guide:'',tone:''},gum:{guide:'',tone:''}},positions:[]});
const work=(item,quantity='1')=>({client_work_key:randomUUID(),category:item.category,catalog_item_id:item.catalog_item_id,catalog_item_version:String(item.catalog_item_version),quantity,unit:item.unit,details_schema_version:item.details_schema_version,details:item.details_schema_version==='dental-v1/total'?TOTAL():{}});
async function order(works,user=a1) {
 const r=await app.inject({method:'POST',url:'/api/v1/orders',headers:{...headers(user),'idempotency-key':randomUUID()},payload:{header:{patient_reference:'PACIENTE SINTÉTICO '+TAG,requesting_dentist_id:user.dentist,origin_channel:'ensayo'},works}});
 assert.equal(r.statusCode,201,r.body);
 return (await owner.query('SELECT * FROM business_events WHERE laboratory_id=$1 AND order_id=$2',[L,r.json().order_id])).rows[0];
}
async function dispatch(ids,opts={}) {const errors=[];const summary=await createDispatcher(runtime,config,{eventIds:ids,batch:ids.length,onError:e=>errors.push(e),...opts}).tick();return {summary,errors};}
const failing=text=>({orden_enviada:[{name:'r3_fail',handle:async()=>{throw new Error(text);}}]});
// Ítem de catálogo del fixture (catálogo sintético, no resultado de negocio). lines: [[skuId,cantidad],…]; [] = receta vacía.
// Variante dental-v1/total (categoría crítica removible), como en la suite V: los filtros synthetic-v1 de otras suites
// NO la ven, de modo que no sustituye sus ítems por categoría. Al terminar el archivo se deshabilitan (sin borrar).
async function fixtureItem(category,lines) {
 assert.equal(category,'removible');
 const itemId=randomUUID();const c=await owner.connect();
 try {
  await c.query('BEGIN');
  await c.query('INSERT INTO catalog_items(laboratory_id,id,category) VALUES($1,$2,$3)',[L,itemId,category]);
  await c.query("INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic) VALUES($1,$2,1,$3,'pieza_sintetica','dental-v1/total',true)",[L,itemId,`Ítem fixture ${TAG}`]);
  await c.query("INSERT INTO recipe_versions(laboratory_id,catalog_item_id,catalog_item_version,recipe_version,reason,synthetic) VALUES($1,$2,1,1,$3,true)",[L,itemId,`receta fixture ${TAG}`]);
  for(let i=0;i<lines.length;i++) await c.query("INSERT INTO recipe_lines(laboratory_id,catalog_item_id,catalog_item_version,recipe_version,line,sku_id,quantity,unit) VALUES($1,$2,1,1,$3,$4,$5::numeric,'g')",[L,itemId,i+1,lines[i][0],lines[i][1]]);
  await c.query('INSERT INTO recipes(laboratory_id,catalog_item_id,catalog_item_version,current_recipe_version) VALUES($1,$2,1,1)',[L,itemId]);
  await c.query('COMMIT');
 } catch(e) {await c.query('ROLLBACK');throw e;} finally {c.release();}
 return {catalog_item_id:itemId,catalog_item_version:'1',category,unit:'pieza_sintetica',details_schema_version:'dental-v1/total'};
}
async function fixtureSkus(n,prefix) {
 const ids=[];
 for(let i=0;i<n;i++){const id=randomUUID();ids.push(id);await owner.query("INSERT INTO skus(laboratory_id,id,code,display_name,unit,synthetic) VALUES($1,$2,$3,'Material fixture R3 · SINTÉTICO','g',true)",[L,id,`${prefix}-${TAG}-${String(i).padStart(3,'0')}`]);}
 return ids;
}
const tokenOf=async id=>(await owner.query('SELECT public.event_state_token(laboratory_id,id,published_at,quarantined_at,next_attempt_at,attempt_count,selected_resolution_version,last_error) t FROM business_events WHERE laboratory_id=$1 AND id=$2',[L,id])).rows[0].t;
const effects=async id=>(await owner.query(`SELECT (SELECT count(*)::int FROM event_resolutions WHERE laboratory_id=$1 AND event_id=$2) resolutions,
 (SELECT count(*)::int FROM resume_audit WHERE laboratory_id=$1 AND event_id=$2) audits,
 (SELECT count(*)::int FROM stock_reservations WHERE laboratory_id=$1 AND source_event_id=$2) reservations,
 (SELECT count(*)::int FROM event_deliveries WHERE laboratory_id=$1 AND event_id=$2) deliveries,
 e.selected_resolution_version sel,e.attempt_count,e.quarantined_at,e.next_attempt_at,e.published_at,
 public.event_state_token(e.laboratory_id,e.id,e.published_at,e.quarantined_at,e.next_attempt_at,e.attempt_count,e.selected_resolution_version,e.last_error) token
 FROM business_events e WHERE e.laboratory_id=$1 AND e.id=$2`,[L,id])).rows[0];
const op=async(actor,key)=>(await owner.query('SELECT command,status,http_status,result,request_hash FROM operations WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3',[L,actor.id,key])).rows[0]??null;
const opsOfKey=async key=>(await owner.query('SELECT actor_id,command,status,http_status,result FROM operations WHERE laboratory_id=$1 AND operation_id=$2',[L,key])).rows;
const closuresOfKey=async key=>(await owner.query('SELECT actor_id,event_id,reason FROM resolucion_intent_closures WHERE laboratory_id=$1 AND operation_id=$2',[L,key])).rows;
const waitFor=async(fn,what,ms=10000)=>{const end=Date.now()+ms;for(;;){const v=await fn();if(v) return v;if(Date.now()>end) throw new Error('tiempo agotado: '+what);await new Promise(r=>setTimeout(r,20));}};
const lockWaiters=async()=>(await owner.query("SELECT pid,pg_blocking_pids(pid) AS by,wait_event_type AS wt,wait_event AS we FROM pg_stat_activity WHERE usename='innovatech_api' AND wait_event_type='Lock' AND cardinality(pg_blocking_pids(pid))>0")).rows;
// Evento crítico REAL: ítem con receta vacía, orden real y consumidor REAL hasta cuarentena con la política productiva de intentos (5).
async function realQuarantine(user=a1,{backoffSeconds=0}={}) {
 const item=await fixtureItem('removible',[]);
 const ev=await order([work(item)],user);
 assert.deepEqual([ev.content.demand[0].lines,ev.content.demand[0].warnings],[[],['empty_recipe_detected']]);
 for(let i=1;i<=5;i++) {
  const {summary}=await dispatch([ev.id],{consumers:defaultConsumers,maxAttempts:5,backoffSeconds});
  if(i<5) assert.equal(summary.failed,1);else assert.equal(summary.quarantined,1);
 }
 const row=(await owner.query('SELECT attempt_count,quarantined_at,last_error FROM business_events WHERE id=$1',[ev.id])).rows[0];
 assert.equal(row.attempt_count,5);assert.ok(row.quarantined_at);assert.match(row.last_error,/^DEMANDA_CRITICA_VACIA: /);
 return {id:ev.id,workId:ev.content.demand[0].work_id,order_id:ev.order_id};
}
// Copia de evento crítico con un error de fixture (como resolution-v2): solo para proyección, no para el umbral.
async function fixtureQuarantine(text) {
 const base=await order([work(items.fija)]);
 {const d=await dispatch([base.id]);assert.equal(d.summary.published,1,JSON.stringify(d.errors.map(e=>e.message)));}
 const fija={...base.content.demand[0],lines:[],recipe_version:null,warnings:['empty_recipe_detected']};
 const id=randomUUID();
 await owner.query("INSERT INTO business_events(laboratory_id,id,order_id,actor_id,operation_id,type,revision,schema_version,content) VALUES($1,$2,$3,$4,$5,'orden_enviada',2,'2',$6)",
  [L,id,base.order_id,base.actor_id,base.operation_id,{...base.content,demand:[fija]}]);
 assert.equal((await dispatch([id],{maxAttempts:1,consumers:failing(text)})).summary.quarantined,1);
 return {id,workId:fija.work_id,order_id:base.order_id};
}
const demand=(workId,q='1')=>[{work_id:workId,lines:[{sku_id:fixedSku,quantity:q,unit:'g'}]}];
const v2=(ev,token,d,reason)=>({contract_version:'2',event_id:ev.id,expected_state_token:token,authorized_demand:d??demand(ev.workId),reason:reason??'motivo '+TAG});

before(async()=>{
 app=await createApp(config);
 a1=await makeUser('ADMIN 1 '+TAG,RESOLVER);a2=await makeUser('ADMIN 2 '+TAG,RESOLVER);
 wrongScope=await makeUser('ALCANCE INCORRECTO '+TAG,[['ordenes.crear','solicitante_vinculado'],['inventario.resolver','solicitante_vinculado']]);
 items=Object.fromEntries((await app.inject({url:'/api/v1/alta/catalogo',headers:headers(a1)})).json().items.filter(i=>i.details_schema_version==='synthetic-v1').map(i=>[i.category,i]));
 [fixedSku]=await fixtureSkus(1,'SKU-R3-FIJO');
});
after(async()=>{
 try {await owner.query("UPDATE catalog_item_versions SET enabled=false WHERE laboratory_id=$1 AND display_name=$2 AND enabled",[L,`Ítem fixture ${TAG}`]);}
 finally {await app?.close();await owner.end();await runtime.end();}
});

test('R3-C2 alcance incorrecto de inventario.resolver: 403 en autorización, consulta y recuperación, sin efectos',async()=>{
 const ev=await realQuarantine();const token=await tokenOf(ev.id);const before=await effects(ev.id);const key=randomUUID();
 const r=await post(wrongScope,key,v2(ev,token));assert.equal(r.status,403,r.body);
 assert.equal((await get(wrongScope,`/api/v1/inventario/resoluciones/operaciones/${key}`)).status,403);
 assert.equal((await get(wrongScope,`/api/v1/inventario/eventos/${ev.id}`)).status,403);
 assert.deepEqual(await opsOfKey(key),[]);assert.deepEqual(await effects(ev.id),before);
});

test('R3-C3 versión reducida: usuario inactivo o sesión revocada reciben 401 en todas las rutas de cuarentena, sin efectos',async()=>{
 const ev=await realQuarantine();const token=await tokenOf(ev.id);
 for(const variant of ['usuario inactivo','sesión revocada']) {
  const u=await makeUser(`C3 ${variant} ${TAG}`,RESOLVER);
  assert.equal((await get(u,`/api/v1/inventario/eventos/${ev.id}`)).status,200,'control: activo antes');
  if(variant==='usuario inactivo') await owner.query('UPDATE users SET active=false WHERE laboratory_id=$1 AND id=$2',[L,u.id]);
  else await owner.query('UPDATE sessions SET revoked=true WHERE laboratory_id=$1 AND user_id=$2',[L,u.id]);
  const before=await effects(ev.id);const key=randomUUID();
  const statuses=[(await get(u,'/api/v1/inventario/eventos/cuarentena')).status,(await get(u,`/api/v1/inventario/eventos/${ev.id}`)).status,
   (await post(u,key,v2(ev,token))).status,(await get(u,`/api/v1/inventario/resoluciones/operaciones/${key}`)).status,
   (await close(u,key,{contract_version:'1',event_id:ev.id,reason:'C3'})).status];
  assert.deepEqual(statuses,[401,401,401,401,401],variant);
  assert.deepEqual([await opsOfKey(key),await closuresOfKey(key)],[[],[]],variant);assert.deepEqual(await effects(ev.id),before,variant);
 }
});

test('R3-C8 nueva falla tras reanudar con la política real (5 intentos y backoff 2^n·base): nueva cuarentena, sin reservas ni entregas parciales, auditoría intacta, versión 1 visible',async()=>{
 const ev=await realQuarantine();
 const firstQuarantine=(await effects(ev.id)).quarantined_at;
 const r=await post(a1,randomUUID(),v2(ev,await tokenOf(ev.id)));assert.equal(r.status,200,r.body);
 const resumed=await effects(ev.id);
 assert.deepEqual([resumed.sel,resumed.attempt_count,resumed.quarantined_at,resumed.next_attempt_at,resumed.published_at,resumed.reservations,resumed.deliveries],[1,0,null,null,null,0,0]);
 const auditBefore=(await owner.query('SELECT * FROM resume_audit WHERE laboratory_id=$1 AND event_id=$2',[L,ev.id])).rows;
 assert.equal(auditBefore.length,1);
 // Consumidor de prueba dirigido: ejecuta la reserva REAL y después falla, de modo que cualquier reserva o entrega parcial sería visible.
 const failAfterReserve={orden_enviada:[{name:'r3_fail_after_reserve',handle:async(c,cfg,event)=>{await inventoryReservationConsumer(c,cfg,event);
  assert.ok((await c.query('SELECT count(*)::int n FROM stock_reservations WHERE laboratory_id=$1 AND source_event_id=$2',[cfg.labId,event.id])).rows[0].n>0,'la reserva real ocurrió dentro del intento');
  throw new Error('FALLO_TRAS_RESERVAR: fixture C8');}}]};
 const base=0.5,trace=[];   // fórmula productiva 2^n·base con base reducida: 1, 2, 4 y 8 s
 for(let k=1;k<=5;k++) {
  const t0=(await owner.query('SELECT clock_timestamp() t')).rows[0].t;
  const {summary}=await dispatch([ev.id],{consumers:failAfterReserve,maxAttempts:5,backoffSeconds:base});
  const t1=(await owner.query('SELECT clock_timestamp() t')).rows[0].t;
  const e=await effects(ev.id);
  assert.deepEqual([e.attempt_count,e.reservations,e.deliveries,e.sel,e.published_at],[k,0,0,1,null],`tick ${k}`);
  assert.deepEqual((await owner.query('SELECT * FROM resume_audit WHERE laboratory_id=$1 AND event_id=$2',[L,ev.id])).rows,auditBefore,`auditoría intacta tras el tick ${k}`);
  trace.push({tick:k,intentos:e.attempt_count,proximo:e.next_attempt_at,cuarentena:e.quarantined_at});
  if(k===5) {assert.equal(summary.quarantined,1);break;}
  assert.equal(summary.failed,1);assert.equal(e.quarantined_at,null);
  const delay=2**k*base*1000;
  assert.ok(e.next_attempt_at.getTime()>=t0.getTime()+delay-5&&e.next_attempt_at.getTime()<=t1.getTime()+delay+5,`backoff 2^${k}·base en el tick ${k}`);
  // Antes del vencimiento (margen de 0,5 s comprobado en la base), un tick dirigido no selecciona el evento.
  const margin=(await owner.query("SELECT next_attempt_at>clock_timestamp()+interval '0.5 second' AS m FROM business_events WHERE id=$1",[ev.id])).rows[0].m;
  assert.ok(margin,`margen suficiente antes del vencimiento (tick ${k})`);
  const early=await dispatch([ev.id],{consumers:failAfterReserve,maxAttempts:5,backoffSeconds:base});
  assert.equal(early.summary.failed+early.summary.published+early.summary.quarantined,0,`sin selección antes del vencimiento (tick ${k})`);
  assert.equal((await effects(ev.id)).attempt_count,k);
  await waitFor(async()=>(await owner.query('SELECT next_attempt_at<=clock_timestamp() AS due FROM business_events WHERE id=$1',[ev.id])).rows[0].due,`vencimiento del backoff ${k}`,delay+5000);
 }
 const last=await effects(ev.id);
 assert.equal(last.attempt_count,5);assert.ok(last.quarantined_at&&last.quarantined_at>firstQuarantine,'nueva cuarentena posterior a la primera');assert.equal(last.next_attempt_at,null);
 assert.match((await owner.query('SELECT last_error FROM business_events WHERE id=$1',[ev.id])).rows[0].last_error,/^FALLO_TRAS_RESERVAR/);
 const o3=(await get(a1,`/api/v1/inventario/eventos/${ev.id}/resoluciones`)).json();
 assert.deepEqual(o3.items.map(i=>[i.version,i.selected]),[[1,true]]);assert.equal(o3.selected_resolution_version,1);
 const o4=(await get(a1,`/api/v1/inventario/eventos/${ev.id}/auditoria`)).json();
 assert.deepEqual(o4.items.map(i=>[i.kind,i.new_selected_version,i.previous_attempt_count]),[['autorizacion',1,5]]);
 console.log('R3-C8',JSON.stringify(trace));
});

test('R3-D4 contrato 1 en carrera con su propia clave: rechazo en el paso 1, ninguna operación del contrato 1',async()=>{
 const ev=await realQuarantine();const d=demand(ev.workId);
 // a) Dos POST contrato 1 concurrentes con la misma clave y ninguna operación previa.
 const K=randomUUID(),body1={contract_version:'1',event_id:ev.id,authorized_demand:d,reason:'carrera contrato 1'};
 const [x,y]=await Promise.all([post(a1,K,body1),post(a1,K,body1)]);
 assert.deepEqual([[x.status,x.json().code],[y.status,y.json().code]],[[409,'CONTRATO_RETIRADO'],[409,'CONTRATO_RETIRADO']]);
 assert.deepEqual(await opsOfKey(K),[]);
 // b) Una petición v2 del mismo actor reserva la clave y queda retenida (fila del evento bloqueada por el owner).
 const K2=randomUUID(),before=await effects(ev.id);
 const holder=await owner.connect();let pv2,early;
 try {
  await holder.query('BEGIN');await holder.query('SELECT 1 FROM business_events WHERE laboratory_id=$1 AND id=$2 FOR UPDATE',[L,ev.id]);
  const holderPid=(await holder.query('SELECT pg_backend_pid() p')).rows[0].p;
  pv2=post(a1,K2,v2(ev,before.token,d,'v2 retenida'));
  await waitFor(async()=>(await lockWaiters()).some(w=>w.by.includes(holderPid)),'v2 esperando la fila del evento');
  // Con la clave reservada (sin confirmar) por v2, el contrato 1 con la misma clave se rechaza sin esperar.
  // Segunda sesión del MISMO actor: la v2 mantiene FOR SHARE sobre su fila de sesión (paso 3) y el hook onRequest
  // actualizaría esa misma fila; con otra sesión solo se examina la carrera de la clave.
  const a1b={...a1,token:secret(),csrf:secret()};
  await owner.query("INSERT INTO sessions(token_hash,laboratory_id,user_id,csrf_token,expires_at) VALUES($1,$2,$3,$4,now()+interval '1 hour')",[digest(a1b.token),L,a1.id,a1b.csrf]);
  const t0=Date.now();
  early=await post(a1b,K2,{contract_version:'1',event_id:ev.id,authorized_demand:d,reason:'contrato 1 durante v2'});
  console.log('R3-D4 rechazo del contrato 1 durante la v2 retenida (ms)',Date.now()-t0);
  assert.deepEqual([early.status,early.json().code],[409,'CONTRATO_RETIRADO']);
  assert.ok((await lockWaiters()).some(w=>w.by.includes(holderPid)),'v2 sigue retenida tras el rechazo');
 } finally {await holder.query('ROLLBACK');holder.release();}
 const rv2=await pv2;assert.equal(rv2.status,200,rv2.body);
 const ops=await opsOfKey(K2);
 assert.deepEqual(ops.map(o=>[o.actor_id,o.command,o.status,o.http_status]),[[a1.id,'autorizarYReanudar','confirmed',200]],'una sola operación: la de v2');
 assert.equal(ops[0].result.resolution_version,1);assert.equal((await effects(ev.id)).resolutions,1);
});

test('R3-D5 dos administradores con el mismo token: el replay del perdedor devuelve el mismo 409 sin efectos',async()=>{
 const ev=await realQuarantine();const token=await tokenOf(ev.id);
 const holder=await owner.connect();const k1=randomUUID(),k2=randomUUID();let p1,p2;
 try {
  await holder.query('BEGIN');await holder.query('SELECT 1 FROM business_events WHERE laboratory_id=$1 AND id=$2 FOR UPDATE',[L,ev.id]);
  const holderPid=(await holder.query('SELECT pg_backend_pid() p')).rows[0].p;
  p1=post(a1,k1,v2(ev,token,demand(ev.workId,'1'),'D5 admin 1'));p2=post(a2,k2,v2(ev,token,demand(ev.workId,'2'),'D5 admin 2'));
  await waitFor(async()=>{const r=await lockWaiters();const direct=r.filter(x=>x.by.includes(holderPid));const chained=r.filter(x=>!x.by.includes(holderPid)&&direct.some(dd=>x.by.includes(dd.pid)));return direct.length>=1&&direct.length+chained.length===2;},'dos autorizaciones en espera');
 } finally {await holder.query('ROLLBACK');holder.release();}
 const [r1,r2]=await Promise.all([p1,p2]);
 const all=[[a1,k1,r1,v2(ev,token,demand(ev.workId,'1'),'D5 admin 1')],[a2,k2,r2,v2(ev,token,demand(ev.workId,'2'),'D5 admin 2')]];
 const winner=all.find(x=>x[2].status===200),loser=all.find(x=>x[2].status!==200);
 assert.ok(winner&&loser);assert.deepEqual([loser[2].status,loser[2].json().code],[409,'ESTADO_CAMBIADO']);
 const e1=await effects(ev.id);assert.deepEqual([e1.resolutions,e1.audits],[1,1]);
 const stored=await op(loser[0],loser[1]);
 const replay=await post(loser[0],loser[1],loser[3]);
 assert.equal(replay.status,409);assert.deepEqual(replay.json(),loser[2].json(),'el replay del perdedor devuelve el mismo rechazo');
 assert.deepEqual(await op(loser[0],loser[1]),stored);assert.deepEqual(await effects(ev.id),e1);
});

test('R3-D8 evento en backoff con token leído por la API: 409 EVENTO_NO_EN_CUARENTENA sin efectos de negocio',async()=>{
 const item=await fixtureItem('removible',[]);const ev=await order([work(item)]);
 const {summary}=await dispatch([ev.id],{consumers:defaultConsumers,maxAttempts:5,backoffSeconds:10});assert.equal(summary.failed,1);
 const o2=(await get(a1,`/api/v1/inventario/eventos/${ev.id}`)).json();
 assert.equal(o2.state.attempt_count,1);assert.equal(o2.state.quarantined_at,null);assert.ok(o2.state.next_attempt_at);
 const before=await effects(ev.id);assert.equal(o2.state.state_token,before.token,'token de la API igual al de la fila');
 const key=randomUUID();
 const r=await post(a1,key,v2({id:ev.id},o2.state.state_token,demand(ev.content.demand[0].work_id)));
 assert.deepEqual([r.status,r.json().code],[409,'EVENTO_NO_EN_CUARENTENA']);
 assert.deepEqual(await effects(ev.id),before);
 assert.deepEqual([(await op(a1,key)).status,(await op(a1,key)).http_status],['rejected',409],'el rechazo se persiste como operación');
});

test('R3-D9 error no resoluble por HTTP: no candidato y 422 ERROR_NO_RESOLUBLE sin efectos',async()=>{
 for(const text of ['fallo libre sin código '+TAG,'POSTCONDICION_RESERVAS: diferencia fixture '+TAG]) {
  const ev=await fixtureQuarantine(text);
  const o2=(await get(a1,`/api/v1/inventario/eventos/${ev.id}`)).json();assert.equal(o2.resolution_admitted,false,text);
  const before=await effects(ev.id);const key=randomUUID();
  const r=await post(a1,key,v2(ev,o2.state.state_token));
  assert.deepEqual([r.status,r.json().code],[422,'ERROR_NO_RESOLUBLE'],text);
  assert.deepEqual(await effects(ev.id),before,text);
 }
});

test('R3-D10 contrato vigente (017): SQL directo del runtime sin token sobre un evento en backoff se rechaza sin efectos',async()=>{
 const item=await fixtureItem('removible',[]);const ev=await order([work(item)]);
 assert.equal((await dispatch([ev.id],{consumers:defaultConsumers,maxAttempts:5,backoffSeconds:10})).summary.failed,1);
 const before=await effects(ev.id);
 for(const [label,sql,args,check] of [
  ['v2 sin token','SELECT * FROM public.authorize_and_resume_v2($1,$2,$3,$4,$5::jsonb,$6)',k=>[ev.id,a1.id,k,null,JSON.stringify(demand(ev.content.demand[0].work_id)),'sql'],e=>e.code==='P0001'&&e.message.startsWith('TOKEN_INVALIDO:')],
  ['función antigua sin token','SELECT * FROM public.authorize_and_resume($1,$2,$3,$4,$5::jsonb,$6)',k=>[L,ev.id,a1.id,k,JSON.stringify(demand(ev.content.demand[0].work_id)),'sql'],e=>e.code==='42501'],
 ]) {
  const c=await runtime.connect();
  try {
   await c.query('BEGIN');const k=randomUUID();
   await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash) VALUES($1,$2,$3,'autorizarYReanudar','sql')",[L,a1.id,k]);
   await assert.rejects(c.query(sql,args(k)),check,label);
  } finally {await c.query('ROLLBACK');c.release();}
  assert.deepEqual(await effects(ev.id),before,label);
 }
});

test('R3-E4 el cierre retiene la clave en su transacción: el POST espera el bloqueo de intención y recibe OPERACION_CERRADA',async()=>{
 const ev=await realQuarantine();const token=await tokenOf(ev.id);const K=randomUUID();const before=await effects(ev.id);
 const holder=await owner.connect();let pPost;
 try {
  await holder.query('BEGIN');
  // Acción de cierre por SQL (fixture): el disparador guard_intent_exclusion toma intent_key_lock de (actor, K).
  await holder.query('INSERT INTO resolucion_intent_closures(laboratory_id,actor_id,operation_id,event_id,reason) VALUES($1,$2,$3,$4,$5)',[L,a1.id,K,ev.id,'cierre retenido E4']);
  const holderPid=(await holder.query('SELECT pg_backend_pid() p')).rows[0].p;
  pPost=post(a1,K,v2(ev,token));
  const w=await waitFor(async()=>(await lockWaiters()).find(x=>x.by.includes(holderPid)),'POST esperando al cierre');
  const lock=(await owner.query("SELECT locktype FROM pg_locks WHERE pid=$1 AND NOT granted",[w.pid])).rows.map(r=>r.locktype);
  assert.deepEqual(lock,['advisory'],'espera el bloqueo de intención (advisory)');
  await holder.query('COMMIT');
 } catch(e) {await holder.query('ROLLBACK').catch(()=>{});throw e;} finally {holder.release();}
 const r=await pPost;assert.deepEqual([r.status,r.json().code],[409,'OPERACION_CERRADA']);
 assert.equal((await closuresOfKey(K)).length,1);assert.deepEqual(await opsOfKey(K),[]);
 const after=await effects(ev.id);assert.deepEqual([after.resolutions,after.audits,after.token],[before.resolutions,before.audits,before.token]);
});

test('R3-E6 el cierre de A no impide que B autorice con la misma clave',async()=>{
 const ev=await realQuarantine();const K=randomUUID();
 const c=await close(a1,K,{contract_version:'1',event_id:ev.id,reason:'E6 cierre de A'});assert.equal(c.json().status,'closed',c.body);
 const r=await post(a2,K,v2(ev,await tokenOf(ev.id)));assert.equal(r.status,200,r.body);
 assert.deepEqual((await closuresOfKey(K)).map(x=>x.actor_id),[a1.id]);
 assert.deepEqual((await opsOfKey(K)).map(o=>[o.actor_id,o.status]),[[a2.id,'confirmed']]);
});

test('R3-E7 clave de recibirMaterial: el cierre de resolución y O8 responden OPERACION_REUTILIZADA sin cierre',async()=>{
 const rec=await makeUser('RECEPTOR E7 '+TAG,[...RESOLVER,['inventario.recibir','laboratorio'],['inventario.leer','laboratorio']]);
 const [skuId]=await fixtureSkus(1,'SKU-R3-E7');const K=randomUUID();
 const received=await app.inject({method:'POST',url:'/api/v1/inventario/recepciones',headers:{...headers(rec),'idempotency-key':K},
  payload:{contract_version:'1',warehouse_id:W,reference:'E7 '+TAG,lines:[{sku_id:skuId,new_lot:{code:'LOTE-E7-'+TAG,expires_at:'2099-12-31'},quantity:'1'}]}});
 assert.equal(received.statusCode,201,received.body);assert.equal((await op(rec,K)).command,'recibirMaterial');
 const ev=await realQuarantine();
 const c=await close(rec,K,{contract_version:'1',event_id:ev.id,reason:'E7'});assert.deepEqual([c.status,c.json().code],[409,'OPERACION_REUTILIZADA']);
 const o8=await get(rec,`/api/v1/inventario/resoluciones/operaciones/${K}`);assert.deepEqual([o8.status,o8.json().code],[409,'OPERACION_REUTILIZADA']);
 assert.deepEqual(await closuresOfKey(K),[]);
});

test('R3-E10 cierres de surtido y recepción quedan en sus tablas y no en la de resoluciones',async()=>{
 const kr=randomUUID(),ks=randomUUID();
 const u=await makeUser('ALMACÉN E10 '+TAG,[...RESOLVER,['inventario.recibir','laboratorio'],['inventario.surtir','laboratorio'],['inventario.leer','laboratorio']]);
 const rc=await app.inject({method:'POST',url:`/api/v1/inventario/recepciones/intenciones/${kr}/cerrar`,headers:headers(u),payload:{contract_version:'1',reason:'E10 recepción '+TAG}});
 assert.equal(rc.json().status,'closed',rc.body);
 const ev=await fixtureQuarantine('DEMANDA_CRITICA_VACIA: E10 '+TAG);
 const sc=await app.inject({method:'POST',url:`/api/v1/inventario/surtidos/${ks}/cerrar`,headers:headers(u),payload:{contract_version:'1',order_id:ev.order_id,reason:'E10 surtido '+TAG}});
 assert.equal(sc.json().status,'closed',sc.body);
 const counts=(await owner.query(`SELECT (SELECT count(*)::int FROM recepcion_intent_closures WHERE actor_id=$1 AND operation_id=$2) r,(SELECT count(*)::int FROM surtido_intent_closures WHERE actor_id=$1 AND operation_id=$3) s,
  (SELECT count(*)::int FROM resolucion_intent_closures WHERE operation_id IN ($2,$3)) n`,[u.id,kr,ks])).rows[0];
 assert.deepEqual(counts,{r:1,s:1,n:0});
});

// Revisión F3/F5 (matriz texto × vía explícita). Cada texto recorre TODAS las vías que su contrato permite:
//  - error resoluble (DEMANDA_CRITICA_VACIA): O1, O2, POST 200, replay, O8, cierre (devuelve el resultado), O4;
//  - error no resoluble (ERROR_NO_CLASIFICADO): O1, O2, POST 422 ERROR_NO_RESOLUBLE, replay del rechazo con la misma
//    clave y cuerpo, O8 de la operación propia, cierre sobre la operación terminada (rechazo proyectado, sin cierre),
//    O4 vacío. Una auditoría con ese error NO puede producirla una autorización vigente (017 exige error admitido);
//    su proyección O4 se prueba con un fixture HISTÓRICO propio del contrato 1 (función 014, que no exigía cuarentena
//    ni error admitido; mismo patrón declarado que historicConfirmed de resolution-v2.test.js), sin habilitar nada.
// Evidencia: instantánea exacta (instantes como texto UTC con microsegundos) antes y después de cada lectura/replay.
// El único cambio legítimo es el de autorizar: last_error, contador, cuarentena y siguiente intento se limpian y su
// valor previo exacto se TRASLADA a resume_audit y operations.result; nada cambia tras lecturas, replays ni cierres.
const US=`'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'`;
const evidence=async id=>(await owner.query(`SELECT e.last_error,e.attempt_count,e.selected_resolution_version sel,
 to_char(e.quarantined_at AT TIME ZONE 'UTC',${US}) quarantined_at,to_char(e.next_attempt_at AT TIME ZONE 'UTC',${US}) next_attempt_at,
 to_char(e.published_at AT TIME ZONE 'UTC',${US}) published_at,md5(e.content::text) content,
 (SELECT count(*)::int FROM event_resolutions r WHERE r.laboratory_id=e.laboratory_id AND r.event_id=e.id) resolutions,
 (SELECT count(*)::int FROM resolucion_intent_closures c WHERE c.laboratory_id=e.laboratory_id AND c.event_id=e.id) closures,
 (SELECT count(*)::int FROM stock_reservations s WHERE s.laboratory_id=e.laboratory_id AND s.source_event_id=e.id) reservations,
 (SELECT json_agg(json_build_object('operation_id',a.operation_id,'previous_selected_version',a.previous_selected_version,'new_selected_version',a.new_selected_version,
   'previous_attempt_count',a.previous_attempt_count,'previous_last_error',a.previous_last_error,'previous_quarantined_at',to_char(a.previous_quarantined_at AT TIME ZONE 'UTC',${US}),
   'previous_next_attempt_at',to_char(a.previous_next_attempt_at AT TIME ZONE 'UTC',${US})) ORDER BY a.id) FROM resume_audit a WHERE a.laboratory_id=e.laboratory_id AND a.event_id=e.id) audits
 FROM business_events e WHERE e.laboratory_id=$1 AND e.id=$2`,[L,id])).rows[0];
async function historicConfirmedR3(actor,ev,d,reason) {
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

test('R3-F proyección y evidencia: matriz texto × vía con mensajes de catálogo exactos y traslado exacto de la evidencia',async()=>{
 const cases=[['conocido normal','DEMANDA_CRITICA_VACIA: fixture normal '+TAG,'DEMANDA_CRITICA_VACIA'],['desconocido','fallo desconocido '+TAG,'ERROR_NO_CLASIFICADO'],
  ...FORBIDDEN_TEXTS.map((text,i)=>[`prohibido ${i+1}`,text,text.startsWith('DEMANDA_CRITICA_VACIA')?'DEMANDA_CRITICA_VACIA':'ERROR_NO_CLASIFICADO'])];
 const matrix=[];
 const unchanged=async(id,ref,where)=>assert.deepEqual(await evidence(id),ref,`${where}: evidencia persistida sin cambios`);
 for(const [label,text,code] of cases) {
  const ev=await fixtureQuarantine(text);
  const expected={code,message:CATALOG[code]};const vias={};
  const e0=await evidence(ev.id);
  // F5 antes de cualquier consulta: el texto original se conserva exacto.
  assert.equal(e0.last_error,text,`${label}: last_error exacto`);assert.deepEqual([e0.resolutions,e0.closures,e0.reservations,e0.audits],[0,0,0,null]);
  // O1: se recorre la bandeja hasta encontrar el evento.
  let row=null,cursor=null,pages=0;
  do {const r=await get(a1,`/api/v1/inventario/eventos/cuarentena?limit=50${cursor?`&cursor=${cursor}`:''}`);clean(r.body,`${label} O1`);const j=r.json();row=j.items.find(i=>i.event_id===ev.id);cursor=j.next_cursor;pages++;} while(!row&&cursor&&pages<100);
  assert.ok(row,`${label}: evento en la bandeja`);assert.deepEqual(row.error,expected,`${label} O1`);vias.O1='catálogo';
  const o2=await get(a1,`/api/v1/inventario/eventos/${ev.id}`);clean(o2.body,`${label} O2`);assert.deepEqual(o2.json().error,expected,`${label} O2`);vias.O2='catálogo';
  await unchanged(ev.id,e0,`${label} tras O1/O2`);
  const key=randomUUID();const body=v2(ev,o2.json().state.state_token);
  const r=await post(a1,key,body);clean(r.body,`${label} autorización`);
  if(code!=='DEMANDA_CRITICA_VACIA') {
   // ── Rechazo: la evidencia del evento no cambia en ningún paso ──
   assert.deepEqual([r.status,r.json().code],[422,'ERROR_NO_RESOLUBLE']);vias.POST='422 ERROR_NO_RESOLUBLE';
   assert.deepEqual(r.json(),{operation_id:key,code:'ERROR_NO_RESOLUBLE',message:'El error del evento no admite una resolución de demanda.',requested_event_id:ev.id,event_association:'registrada'});
   await unchanged(ev.id,e0,`${label} tras el rechazo`);
   const stored=await op(a1,key);assert.deepEqual([stored.command,stored.status,stored.http_status],['autorizarYReanudar','rejected',422]);
   const replay=await post(a1,key,body);clean(replay.body,`${label} replay`);
   assert.deepEqual([replay.status,replay.json()],[422,r.json()],`${label}: replay idéntico`);vias.replay='422 idéntico';
   const o8=await get(a1,`/api/v1/inventario/resoluciones/operaciones/${key}`);clean(o8.body,`${label} O8`);
   assert.deepEqual(o8.json(),{status:'rejected',http_status:422,rejection:r.json()},`${label} O8`);vias.O8='rejected proyectado';
   const cl=await close(a1,key,{contract_version:'1',event_id:ev.id,reason:'F cierre sobre rechazo'});clean(cl.body,`${label} cierre`);
   assert.deepEqual([cl.status,cl.json()],[200,{status:'rejected',http_status:422,rejection:r.json()}],`${label}: el cierre devuelve el rechazo proyectado`);vias.cierre='rejected proyectado, sin cierre';
   assert.deepEqual(await closuresOfKey(key),[],`${label}: no se inserta un cierre`);
   const o4=await get(a1,`/api/v1/inventario/eventos/${ev.id}/auditoria`);clean(o4.body,`${label} O4`);assert.deepEqual(o4.json().items,[],`${label}: O4 sin autorizaciones`);vias.O4='vacío (sin autorización vigente posible)';
   assert.deepEqual(await op(a1,key),stored,`${label}: operación almacenada intacta`);assert.equal((await opsOfKey(key)).length,1);
   await unchanged(ev.id,e0,`${label} tras replay, O8, cierre y O4`);
   // ── O4 histórico: fixture propio del contrato 1 (función 014 por el owner) sobre otro evento con el MISMO texto ──
   const h=await fixtureQuarantine(text);const h0=await evidence(h.id);assert.equal(h0.last_error,text);
   const hc=await historicConfirmedR3(a1,h,demand(h.workId),'histórico F '+TAG);
   const h1=await evidence(h.id);
   // Cambio legítimo (014): selección 1, contador 0, sin cuarentena ni error; el valor previo exacto se traslada a la auditoría y al resultado.
   assert.deepEqual({...h1,audits:null},{...h0,last_error:null,attempt_count:0,sel:1,quarantined_at:null,next_attempt_at:null,resolutions:1,audits:null});
   assert.deepEqual(h1.audits,[{operation_id:hc.key,previous_selected_version:h0.sel,new_selected_version:1,previous_attempt_count:h0.attempt_count,previous_last_error:text,
    previous_quarantined_at:h0.quarantined_at,previous_next_attempt_at:h0.next_attempt_at}],`${label}: traslado exacto a resume_audit`);
   const hstored=await op(a1,hc.key);assert.equal(hstored.result.previous.last_error,text,`${label}: traslado exacto a operations.result`);
   const ho4=await get(a1,`/api/v1/inventario/eventos/${h.id}/auditoria`);clean(ho4.body,`${label} O4 histórico`);assert.deepEqual(ho4.json().items[0].previous_error,expected,`${label} O4 histórico`);
   const hr=await post(a1,hc.key,hc.body);clean(hr.body,`${label} replay histórico`);assert.equal(hr.status,200);assert.deepEqual(hr.json().previous.error,expected);
   const ho8=await get(a1,`/api/v1/inventario/resoluciones/operaciones/${hc.key}`);clean(ho8.body,`${label} O8 histórico`);assert.deepEqual(ho8.json().receipt,hr.json());
   const hcl=await close(a1,hc.key,{contract_version:'1',event_id:h.id,reason:'F cierre histórico'});clean(hcl.body,`${label} cierre histórico`);
   assert.deepEqual([hcl.json().status,hcl.json().receipt],['confirmed',hr.json()]);assert.deepEqual(await closuresOfKey(hc.key),[]);
   assert.deepEqual(await evidence(h.id),h1,`${label}: evidencia histórica intacta tras O4, replay, O8 y cierre`);assert.deepEqual(await op(a1,hc.key),hstored);
   vias.O4_historico='catálogo (fixture 014)';vias.replay_historico='200 proyectado';vias.O8_historico='confirmed proyectado';vias.cierre_historico='confirmed, sin cierre';
   matrix.push({label,code,vias});continue;
  }
  // ── Autorización: único cambio legítimo, con traslado exacto de la evidencia ──
  assert.equal(r.status,200,r.body);assert.deepEqual(r.json().previous.error,expected,`${label} POST`);vias.POST='200 catálogo';
  const e1=await evidence(ev.id);
  assert.deepEqual({...e1,audits:null},{...e0,last_error:null,attempt_count:0,sel:1,quarantined_at:null,next_attempt_at:null,resolutions:1,audits:null},`${label}: cambio legítimo de autorizar`);
  assert.deepEqual(e1.audits,[{operation_id:key,previous_selected_version:e0.sel,new_selected_version:1,previous_attempt_count:e0.attempt_count,previous_last_error:text,
   previous_quarantined_at:e0.quarantined_at,previous_next_attempt_at:e0.next_attempt_at}],`${label}: traslado exacto a resume_audit`);
  const stored=await op(a1,key);
  assert.deepEqual(stored.result.previous,{selected_resolution_version:e0.sel,attempt_count:e0.attempt_count,last_error:text,quarantined_at:e0.quarantined_at,next_attempt_at:e0.next_attempt_at},`${label}: traslado exacto a operations.result`);
  const replay=await post(a1,key,body);clean(replay.body,`${label} replay`);assert.deepEqual(replay.json(),r.json());vias.replay='200 idéntico';
  const o8=await get(a1,`/api/v1/inventario/resoluciones/operaciones/${key}`);clean(o8.body,`${label} O8`);assert.deepEqual(o8.json().receipt,r.json());vias.O8='confirmed proyectado';
  const cl=await close(a1,key,{contract_version:'1',event_id:ev.id,reason:'F cierre con resultado'});clean(cl.body,`${label} cierre`);
  assert.equal(cl.json().status,'confirmed');assert.deepEqual(cl.json().receipt,r.json(),`${label}: el cierre devuelve el resultado proyectado`);vias.cierre='confirmed, sin cierre';
  assert.deepEqual(await closuresOfKey(key),[]);
  const o4=await get(a1,`/api/v1/inventario/eventos/${ev.id}/auditoria`);clean(o4.body,`${label} O4`);assert.deepEqual(o4.json().items[0].previous_error,expected,`${label} O4`);vias.O4='catálogo';
  await unchanged(ev.id,e1,`${label} tras replay, O8, cierre y O4`);assert.deepEqual(await op(a1,key),stored,`${label}: operación almacenada intacta`);
  matrix.push({label,code,vias});
 }
 console.log('R3-F',JSON.stringify(matrix));
});

test('R3-G1/G2 snapshot real 200×60 y resolución 200×200 (40 000 líneas): paginación completa, sin repetidos ni huecos, cada respuesta < 256 KiB',{timeout:900000},async()=>{
 const recipeSkus=await fixtureSkus(60,'SKU-R3-G1');
 const item=await fixtureItem('removible',recipeSkus.map((s,i)=>[s,`${i+1}.0001`]));
 const N=200;const ev=await order(Array.from({length:N},()=>work(item)));
 const demandDb=ev.content.demand;assert.equal(demandDb.length,N);
 const sizes=[];const sized=r=>{const n=Buffer.byteLength(r.body,'utf8');sizes.push(n);assert.ok(n<MAX_RESPONSE_BYTES,`respuesta de ${n} bytes`);return r.json();};
 const o2=sized(await get(a1,`/api/v1/inventario/eventos/${ev.id}`));
 assert.deepEqual([o2.snapshot.works_total,o2.snapshot.lines_total],[N,N*60]);
 const works=[];let cursor=null;
 do {const j=sized(await get(a1,`/api/v1/inventario/eventos/${ev.id}/trabajos?limit=50${cursor?`&cursor=${cursor}`:''}`));works.push(...j.items);cursor=j.next_cursor;} while(cursor);
 assert.deepEqual(works.map(w=>[w.ordinal,w.work_id,w.lines_total]),demandDb.map((d,i)=>[i+1,d.work_id,60]));
 for(const w of works) {
  const lines=[];let c=null;
  do {const j=sized(await get(a1,`/api/v1/inventario/eventos/${ev.id}/trabajos/${w.ordinal}/lineas?limit=50${c?`&cursor=${c}`:''}`));lines.push(...j.items);c=j.next_cursor;} while(c);
  assert.deepEqual(lines.map(l=>[l.ordinal??l.line_ordinal,l.sku_id,l.quantity]),demandDb[w.ordinal-1].lines.map((l,i)=>[i+1,l.sku_id,l.quantity]),`trabajo ${w.ordinal}`);
 }
 // G2: 40 000 líneas. No producible por HTTP (bodyLimit 256 KiB): fixture del owner con la función VIGENTE y una operación reservada.
 assert.equal((await dispatch([ev.id],{maxAttempts:1,consumers:failing('DEMANDA_CRITICA_VACIA: fixture G2 '+TAG)})).summary.quarantined,1);
 const resolutionSkus=await fixtureSkus(200,'SKU-R3-G2');
 const big=demandDb.map(d=>({work_id:d.work_id,lines:resolutionSkus.map((s,i)=>({sku_id:s,quantity:`${(i%9)+1}.5`,unit:'g'}))}));
 const key=randomUUID();const c=await owner.connect();
 try {
  await c.query('BEGIN');
  await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash) VALUES($1,$2,$3,'autorizarYReanudar','fixture-G2-owner')",[L,a1.id,key]);
  await c.query('SELECT * FROM public.authorize_and_resume_v2($1,$2,$3,$4,$5::jsonb,$6)',[ev.id,a1.id,key,await tokenOf(ev.id),JSON.stringify(big),'G2 fixture 40 000 líneas']);
  await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[L,a1.id,key]);
  await c.query('COMMIT');
 } catch(e) {await c.query('ROLLBACK');throw e;} finally {c.release();}
 const stored=(await owner.query('SELECT authorized_demand FROM event_resolutions WHERE laboratory_id=$1 AND event_id=$2 AND version=1',[L,ev.id])).rows[0].authorized_demand;
 const o3=sized(await get(a1,`/api/v1/inventario/eventos/${ev.id}/resoluciones`));
 assert.deepEqual([o3.items[0].version,o3.items[0].works_total,o3.items[0].lines_total],[1,200,40000]);
 const got=[];cursor=null;let pages=0;
 do {const j=sized(await get(a1,`/api/v1/inventario/eventos/${ev.id}/resoluciones/1/lineas?limit=50${cursor?`&cursor=${cursor}`:''}`));got.push(...j.items);cursor=j.next_cursor;pages++;} while(cursor);
 const expected=stored.flatMap((w,wi)=>w.lines.map((l,li)=>[wi+1,w.work_id,li+1,l.sku_id,l.quantity]));
 assert.equal(got.length,40000);
 assert.deepEqual(got.map(l=>[l.work_ordinal,l.work_id,l.line_ordinal,l.sku_id,l.quantity]),expected);
 console.log('R3-G1/G2',JSON.stringify({trabajos:N,lineas_snapshot:N*60,lineas_resolucion:got.length,paginas_O3a:pages,respuestas:sizes.length,max_bytes:Math.max(...sizes)}));
});

test('R3-G3 snapshot malformado: estado inválido y ningún valor crudo en O2, O2a ni O2b',async()=>{
 const base=await order([work(items.fija)]);{const d0=await dispatch([base.id]);assert.equal(d0.summary.published,1,JSON.stringify(d0.errors.map(e=>e.message)));}
 const raw={cat:'VALOR-CRUDO-G3-CATEGORIA-'+TAG,sku:'VALOR-CRUDO-G3-SKU-'+TAG,q:'1e5',unit:'VALOR-CRUDO-G3-UNIDAD-'+TAG,w:'VALOR-CRUDO-G3-WAREHOUSE-'+TAG};
 const id=randomUUID();const d=base.content.demand[0];
 await owner.query("INSERT INTO business_events(laboratory_id,id,order_id,actor_id,operation_id,type,revision,schema_version,content) VALUES($1,$2,$3,$4,$5,'orden_enviada',2,'2',$6)",
  [L,id,base.order_id,base.actor_id,base.operation_id,{...base.content,warehouse_id:raw.w,demand:[{...d,category:raw.cat,lines:[{sku_id:raw.sku,quantity:raw.q,unit:{crudo:raw.unit}}]}]}]);
 assert.equal((await dispatch([id],{maxAttempts:1,consumers:failing('DEMANDA_CRITICA_VACIA: G3 '+TAG)})).summary.quarantined,1);
 const bodies=[(await get(a1,`/api/v1/inventario/eventos/${id}`)),(await get(a1,`/api/v1/inventario/eventos/${id}/trabajos`)),(await get(a1,`/api/v1/inventario/eventos/${id}/trabajos/1/lineas`))];
 const [o2]=bodies.map(b=>b.json());assert.equal(o2.snapshot.status,'invalido');assert.equal(o2.resolution_admitted,false);
 for(const b of bodies) {assert.equal(b.status,200,b.body);for(const v of Object.values(raw)) assert.ok(!b.body.includes(v),`valor crudo «${v}» expuesto`);}
 const line=bodies[2].json().items[0];assert.deepEqual([line.sku_id,line.quantity,line.unit],[null,null,null]);
 for(const f of ['sku_id','quantity','unit']) assert.ok(line.invalid_fields.includes(f),`campo ${f} marcado como inválido`);
 const o2a=bodies[1].json();assert.ok(o2a.items.length===0||o2a.items.some(w=>w.element_status==='invalido'||(w.invalid_fields??[]).length>0),'trabajo marcado como inválido');
});
