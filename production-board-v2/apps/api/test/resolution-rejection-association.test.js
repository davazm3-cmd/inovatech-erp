import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {createApp} from '../src/app.js';
import {createDispatcher} from '../src/dispatcher.js';
import {localConfig,ownerDb} from '../src/config.js';
import {digest,secret} from '../src/security.js';
import {canonical} from '../src/contracts.js';
// Deuda D2 · asociación verificable entre un rechazo persistido de autorizarYReanudar y el evento
// solicitado. PostgreSQL REAL, fixtures propios (prefijo D2-<tag>). Los oráculos se leen directamente
// de PostgreSQL (operations, resolucion_intent_closures, event_resolutions), no de la proyección.
const config=localConfig();
const owner=new pg.Pool(ownerDb(config));
const runtime=new pg.Pool({...config.db,max:4});
const L=config.labId;
const TAG='D2-'+randomUUID().slice(0,8);
const FORBIDDEN=['DROP TABLE','SELECT * FROM users','sintetico-secreto-123','Object.<anonymous>'];
let app,a1,a2,items,sku,startedAt;

async function makeUser(name,grants) {
 const id=randomUUID(),token=secret(),csrf=secret();
 const dentist=(await owner.query('SELECT id FROM dentists ORDER BY id LIMIT 1')).rows[0].id;
 await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)',[L,id,name]);
 await owner.query('INSERT INTO user_dentist_links VALUES($1,$2,$3)',[L,id,dentist]);
 for(const [p,s] of grants) await owner.query('INSERT INTO user_grants VALUES($1,$2,$3,$4,$5,null)',[randomUUID(),L,id,p,s]);
 await owner.query("INSERT INTO sessions(token_hash,laboratory_id,user_id,csrf_token,expires_at) VALUES($1,$2,$3,$4,now()+interval '1 hour')",[digest(token),L,id,csrf]);
 return {id,token,csrf,dentist};
}
const headers=u=>({cookie:`innovatech_session=${u.token}`,origin:config.origin,'x-csrf-token':u.csrf});
const res=r=>({status:r.statusCode,body:r.body,json:()=>JSON.parse(r.body)});
const post=async(u,key,payload)=>res(await app.inject({method:'POST',url:'/api/v1/inventario/resoluciones',headers:{...headers(u),'idempotency-key':key},payload}));
const close=async(u,key,eventId)=>res(await app.inject({method:'POST',url:`/api/v1/inventario/resoluciones/operaciones/${key}/cerrar`,headers:headers(u),payload:{contract_version:'1',event_id:eventId,reason:'cierre '+TAG}}));
const recover=async(u,key)=>res(await app.inject({url:`/api/v1/inventario/resoluciones/operaciones/${key}`,headers:{cookie:`innovatech_session=${u.token}`}}));
const clean=(body,where)=>{for(const f of FORBIDDEN) assert.ok(!body.includes(f),`${where}: contiene «${f}»`);};
const work=item=>({client_work_key:randomUUID(),category:item.category,catalog_item_id:item.catalog_item_id,catalog_item_version:item.catalog_item_version,quantity:'1',unit:item.unit,details_schema_version:item.details_schema_version,details:{}});
const dispatch=(ids,opts)=>createDispatcher(runtime,config,{eventIds:ids,batch:ids.length,onError:()=>{},...opts}).tick();
async function criticalEvent() {
 const r=await app.inject({method:'POST',url:'/api/v1/orders',headers:{...headers(a1),'idempotency-key':randomUUID()},payload:{header:{patient_reference:'PACIENTE SINTÉTICO '+TAG,requesting_dentist_id:a1.dentist,origin_channel:'ensayo'},works:[work(items.fija)]}});
 assert.equal(r.statusCode,201,r.body);
 const base=(await owner.query('SELECT * FROM business_events WHERE laboratory_id=$1 AND order_id=$2',[L,r.json().order_id])).rows[0];
 assert.equal((await dispatch([base.id])).published,1);
 const fija={...base.content.demand[0],lines:[],recipe_version:null,warnings:['empty_recipe_detected']};
 const id=randomUUID();
 await owner.query("INSERT INTO business_events(laboratory_id,id,order_id,actor_id,operation_id,type,revision,schema_version,content) VALUES($1,$2,$3,$4,$5,'orden_enviada',2,'2',$6)",[L,id,base.order_id,base.actor_id,base.operation_id,{...base.content,demand:[fija]}]);
 assert.equal((await dispatch([id],{maxAttempts:1,consumers:{orden_enviada:[{name:'d2_fail',handle:async()=>{throw new Error('DEMANDA_CRITICA_VACIA: fixture D2');}}]}})).quarantined,1);
 return {id,workId:fija.work_id};
}
const tokenOf=async id=>(await owner.query('SELECT public.event_state_token(laboratory_id,id,published_at,quarantined_at,next_attempt_at,attempt_count,selected_resolution_version,last_error) t FROM business_events WHERE id=$1',[id])).rows[0].t;
// Cuerpo que el servidor rechaza por negocio (demanda inválida) y persiste como rechazo terminal.
const badBody=async(ev,quantity='x;DROP TABLE users')=>({contract_version:'2',event_id:ev.id,expected_state_token:await tokenOf(ev.id),authorized_demand:[{work_id:ev.workId,lines:[{sku_id:sku.id,quantity,unit:'g'}]}],reason:'rechazo '+TAG});
const stored=async(u,key)=>(await owner.query('SELECT command,status,http_status,result,request_hash FROM operations WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3',[L,u.id,key])).rows[0]??null;
const effects=async(id,key)=>(await owner.query('SELECT (SELECT count(*)::int FROM event_resolutions WHERE event_id=$1) r,(SELECT count(*)::int FROM resume_audit WHERE event_id=$1) a,(SELECT count(*)::int FROM resolucion_intent_closures WHERE operation_id=$2) c',[id,key])).rows[0];
const historicDigest=async()=>(await owner.query("SELECT count(*)::int n,md5(string_agg(operation_id::text||request_hash||result::text,'|' ORDER BY laboratory_id,actor_id,operation_id)) h FROM operations WHERE command='autorizarYReanudar' AND status='rejected' AND created_at<$1",[startedAt])).rows[0];
const fx={};

before(async()=>{
 startedAt=(await owner.query('SELECT now() t')).rows[0].t;
 app=await createApp(config);
 const grants=[['ordenes.crear','solicitante_vinculado'],['inventario.resolver','laboratorio']];
 a1=await makeUser('ADMIN 1 '+TAG,grants);a2=await makeUser('ADMIN 2 '+TAG,grants);
 items=Object.fromEntries((await app.inject({url:'/api/v1/alta/catalogo',headers:headers(a1)})).json().items.filter(i=>i.details_schema_version==='synthetic-v1').map(i=>[i.category,i]));
 sku=(await owner.query("SELECT id FROM skus WHERE laboratory_id=$1 AND code='SKU-RESINA'",[L])).rows[0];
 fx.historic=await historicDigest();
 fx.A=await criticalEvent();fx.B=await criticalEvent();
});
after(async()=>{await app?.close();await owner.end();await runtime.end();});

test('D2-R reproducción: rechazo para A, recuperación y cierre de esa clave indicando B',async()=>{
 const key=randomUUID();const r=await post(a1,key,await badBody(fx.A));
 const row=await stored(a1,key),rec=await recover(a1,key),c=await close(a1,key,fx.B.id),eff=await effects(fx.B.id,key),effA=await effects(fx.A.id,key);
 const observed={post:r.status,claves_guardadas:Object.keys(row.result).sort(),recuperacion:rec.json(),cierre_con_B:{status:c.status,body:c.json()},cierres:eff.c,resoluciones_A:effA.r,resoluciones_B:eff.r};
 console.log('D2 observado',JSON.stringify(observed));
 assert.deepEqual([eff.c,effA.r,eff.r],[0,0,0],'nunca hay cierre ni resolución: no es una autorización cruzada');
 assert.deepEqual([c.status,c.json().code],[409,'EVENTO_INCONSISTENTE'],'contrato D2: el cierre con otro evento es inconsistente');
});
test('D2-A nuevo rechazo persistido para A: event_id en base, POST, recuperación y replay',async()=>{
 const key=randomUUID(),body=await badBody(fx.A);
 const r=await post(a1,key,body);assert.equal(r.status,422,r.body);
 const row=await stored(a1,key);
 assert.deepEqual([row.status,row.http_status,row.result.code,row.result.event_id],['rejected',422,'RESOLUCION_INCONSISTENTE',fx.A.id],'asociación persistida desde el cuerpo validado');
 const expectedDto={operation_id:key,code:'RESOLUCION_INCONSISTENTE',message:'La demanda autorizada no es válida para este evento.',requested_event_id:fx.A.id,event_association:'registrada'};
 assert.deepEqual(r.json(),expectedDto);
 assert.deepEqual((await recover(a1,key)).json(),{status:'rejected',http_status:422,rejection:expectedDto});
 assert.deepEqual((await post(a1,key,body)).json(),expectedDto,'replay');
 fx.rejected={key,body,expectedDto};
});

test('D2-B cierre con el mismo evento: el rechazo original, cero cierres y operación intacta',async()=>{
 const {key,expectedDto}=fx.rejected;const before=await stored(a1,key);
 const c=await close(a1,key,fx.A.id);assert.equal(c.status,200,c.body);
 assert.deepEqual(c.json(),{status:'rejected',http_status:422,rejection:expectedDto});
 assert.deepEqual(await stored(a1,key),before);assert.deepEqual(await effects(fx.A.id,key),{r:0,a:0,c:0});
});

test('D2-C cierre indicando otro evento: 409 EVENTO_INCONSISTENTE sin efectos',async()=>{
 const {key}=fx.rejected;const before=await stored(a1,key);
 const c=await close(a1,key,fx.B.id);
 assert.deepEqual([c.status,c.json().code],[409,'EVENTO_INCONSISTENTE'],c.body);
 assert.deepEqual(await stored(a1,key),before);assert.deepEqual(await effects(fx.B.id,key),{r:0,a:0,c:0});assert.deepEqual(await effects(fx.A.id,key),{r:0,a:0,c:0});
});

test('D2-D replay concurrente: una operación y asociación estable',async()=>{
 const key=randomUUID(),body=await badBody(fx.A);
 const [x,y]=await Promise.all([post(a1,key,body),post(a1,key,body)]);
 assert.deepEqual([x.status,y.status],[422,422]);assert.deepEqual(x.json(),y.json());
 assert.equal((await owner.query('SELECT count(*)::int n FROM operations WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3',[L,a1.id,key])).rows[0].n,1);
 assert.equal((await stored(a1,key)).result.event_id,fx.A.id);
});

test('D2-E misma clave con otro payload o evento: OPERACION_REUTILIZADA sin sustituir asociación ni resultado',async()=>{
 const {key,body}=fx.rejected;const before=await stored(a1,key);
 for(const other of [{...body,reason:'otro motivo'},{...(await badBody(fx.B))}]) {
  const r=await post(a1,key,other);assert.deepEqual([r.status,r.json().code],[409,'OPERACION_REUTILIZADA']);
 }
 assert.deepEqual(await stored(a1,key),before);
});

test('D2-F otro actor con la misma clave: aislamiento, no revela el rechazo ajeno',async()=>{
 const {key}=fx.rejected;
 const g=await recover(a2,key);assert.deepEqual([g.status,g.json()],[202,{status:'unknown',operation_id:key,code:'DESCONOCIDA_O_EN_CURSO'}]);
 assert.ok(!g.body.includes('RESOLUCION_INCONSISTENTE'));
 assert.equal(await stored(a2,key),null);
});

test('D2-G rechazo histórico sin event_id: marcado no verificable; resultado y huella idénticos tras consultar, reproducir y pedir cierre',async()=>{
 // Preparación owner con el formato EXACTO anterior a D2: {code,message,operation_id}, sin event_id.
 const key=randomUUID(),body={contract_version:'2',event_id:fx.A.id,expected_state_token:await tokenOf(fx.A.id),authorized_demand:[{work_id:fx.A.workId,lines:[]}],reason:'histórico '+TAG};
 await owner.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result) VALUES($1,$2,$3,'autorizarYReanudar',$4,'rejected',422,$5)",
  [L,a1.id,key,digest(canonical({command:'autorizarYReanudar',body})),{code:'RESOLUCION_INCONSISTENTE',message:'RESOLUCION_INCONSISTENTE: histórico',operation_id:key}]);
 const before=await stored(a1,key);
 const dto={operation_id:key,code:'RESOLUCION_INCONSISTENTE',message:'La demanda autorizada no es válida para este evento.',requested_event_id:null,event_association:'no_verificable'};
 assert.deepEqual((await recover(a1,key)).json(),{status:'rejected',http_status:422,rejection:dto});
 assert.deepEqual((await post(a1,key,body)).json(),dto,'replay histórico');
 for(const ev of [fx.A.id,fx.B.id]) {const c=await close(a1,key,ev);assert.deepEqual([c.status,c.json()],[200,{status:'rejected',http_status:422,rejection:dto}],'no inventa ni toma el evento del cierre');}
 assert.deepEqual(await stored(a1,key),before,'resultado y huella intactos');
 assert.equal((await effects(fx.A.id,key)).c,0,'no se inserta un cierre para suplir el dato');
});

test('D2-H fallo técnico: ninguna operación ni asociación parcial visible desde otra conexión',async()=>{
 const key=randomUUID(),body=await badBody(fx.A);
 const holder=await owner.connect();let pending,pid;
 try {
  await holder.query('BEGIN');await holder.query('SELECT 1 FROM business_events WHERE id=$1 FOR UPDATE',[fx.A.id]);
  const hp=(await holder.query('SELECT pg_backend_pid() p')).rows[0].p;
  pending=post(a1,key,body);
  const end=Date.now()+5000;
  while(!pid) {pid=(await owner.query("SELECT pid FROM pg_stat_activity WHERE usename='innovatech_api' AND $1=ANY(pg_blocking_pids(pid))",[hp])).rows[0]?.pid;if(Date.now()>end) throw new Error('POST no bloqueado');}
  assert.equal(await stored(a1,key),null,'nada visible mientras la transacción está abierta');
  assert.equal((await owner.query('SELECT pg_cancel_backend($1) ok',[pid])).rows[0].ok,true);
  const r=await pending;assert.equal(r.status,503,r.body);
 } finally {await holder.query('ROLLBACK');holder.release();}
 assert.equal(await stored(a1,key),null,'sin operación rechazada ficticia');
 assert.deepEqual((await recover(a1,key)).json().status,'unknown');
});

test('D2-I error crudo: nunca en POST, replay, recuperación ni cierre; evidencia almacenada intacta',async()=>{
 const key=randomUUID(),body=await badBody(fx.A,'x;DROP TABLE users');
 const bodies=[(await post(a1,key,body)).body,(await post(a1,key,body)).body,(await recover(a1,key)).body,(await close(a1,key,fx.A.id)).body,(await close(a1,key,fx.B.id)).body];
 bodies.forEach((b,i)=>clean(b,'respuesta '+i));
 assert.ok((await stored(a1,key)).result.message.includes('DROP TABLE'),'el mensaje original se conserva como evidencia');
});

test('D2-J confirmadas, unknown y closed conservan sus contratos',async()=>{
 const ev=await criticalEvent();const key=randomUUID();
 const body={contract_version:'2',event_id:ev.id,expected_state_token:await tokenOf(ev.id),authorized_demand:[{work_id:ev.workId,lines:[{sku_id:sku.id,quantity:'1',unit:'g'}]}],reason:'confirmada '+TAG};
 const ok=await post(a1,key,body);assert.equal(ok.status,200,ok.body);assert.deepEqual(Object.keys(ok.json()).sort(),['event_id','operation_id','previous','resolution_version']);
 assert.deepEqual((await close(a1,key,ev.id)).json(),{status:'confirmed',http_status:200,receipt:ok.json()});
 assert.deepEqual([(await close(a1,key,fx.B.id)).status],[409]);
 const unknown=randomUUID();assert.equal((await recover(a1,unknown)).status,202);
 const cl=await close(a1,unknown,fx.B.id);assert.equal(cl.json().status,'closed');assert.equal((await recover(a1,unknown)).json().status,'closed');
});

test('D2-Z evidencia histórica anterior a la prueba intacta (rechazos de autorizarYReanudar)',async()=>{
 assert.deepEqual(await historicDigest(),fx.historic);
 console.log('D2 históricos',JSON.stringify(fx.historic));
});
