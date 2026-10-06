import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {createApp} from '../src/app.js';
import {createDispatcher} from '../src/dispatcher.js';
import {localConfig,ownerDb} from '../src/config.js';
import {digest,secret} from '../src/security.js';
// Fase 2.8 · H1, actualizado en III-A (017): contrato de validación de la ruta SQL accesible al runtime,
// authorize_and_resume_v2, ejercido DIRECTAMENTE por SQL como rol runtime, sin pasar por JavaScript.
// La función 014 ya no es invocable por el runtime; v2 exige token vigente, cuarentena y error admitido,
// por lo que cada evento se prepara en cuarentena (consumidor de fixture dirigido) antes de validar. Cada rechazo se comprueba por código estable
// y por estado persistido leído desde otra conexión tras el ROLLBACK: cero resoluciones y
// auditorías nuevas, selección y estado del evento intactos. Datos sintéticos.
const config=localConfig();
const owner=new pg.Pool(ownerDb(config));
const runtime=new pg.Pool({...config.db,max:4});
const L=config.labId;
let app,admin,dentist,items,sku,wid,otherOrderWork;
const headers=u=>({cookie:`innovatech_session=${u.token}`,origin:config.origin,'x-csrf-token':u.csrf});
async function makeUser(name,grants) {
 const id=randomUUID(),token=secret(),csrf=secret();
 await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)',[L,id,name]);
 await owner.query('INSERT INTO user_dentist_links VALUES($1,$2,$3)',[L,id,dentist]);
 for(const [permission,scope] of grants) await owner.query('INSERT INTO user_grants VALUES($1,$2,$3,$4,$5,null)',[randomUUID(),L,id,permission,scope]);
 await owner.query("INSERT INTO sessions(token_hash,laboratory_id,user_id,csrf_token,expires_at) VALUES($1,$2,$3,$4,now()+interval '1 hour')",[digest(token),L,id,csrf]);
 return {id,token,csrf};
}
const work=(item,quantity='1')=>({client_work_key:randomUUID(),category:item.category,catalog_item_id:item.catalog_item_id,catalog_item_version:item.catalog_item_version,quantity,unit:item.unit,details_schema_version:item.details_schema_version,details:{}});
const tokenOf=async id=>(await owner.query('SELECT public.event_state_token(laboratory_id,id,published_at,quarantined_at,next_attempt_at,attempt_count,selected_resolution_version,last_error) t FROM business_events WHERE laboratory_id=$1 AND id=$2',[L,id])).rows[0].t;
async function quarantine(id) {
 const d=createDispatcher(runtime,config,{eventIds:[id],batch:1,maxAttempts:1,onError:()=>{},
  consumers:{orden_enviada:[{name:'h1_fixture',handle:async()=>{throw new Error('DEMANDA_CRITICA_VACIA: fixture H1 (preparación de cuarentena)');}}]}});
 assert.equal((await d.tick()).quarantined,1,'preparación de cuarentena');
}
async function createEvent(works,{prepare=true}={}) {
 const r=await app.inject({method:'POST',url:'/api/v1/orders',headers:{...headers(admin),'idempotency-key':randomUUID()},payload:{header:{patient_reference:'PACIENTE SINTÉTICO H1',requesting_dentist_id:dentist,origin_channel:'ensayo'},works}});
 assert.equal(r.statusCode,201,r.body);
 let ev=(await owner.query('SELECT * FROM business_events WHERE laboratory_id=$1 AND order_id=$2',[L,r.json().order_id])).rows[0];
 if(prepare) {await quarantine(ev.id);ev=(await owner.query('SELECT * FROM business_events WHERE id=$1',[ev.id])).rows[0];}
 return {...ev,byCategory:Object.fromEntries(ev.content.demand.map(w=>[w.category,w]))};
}
// Evento adicional de una orden real con contenido manipulado (owner): ejercita la validación
// del snapshot en la función SQL sin tocar el catálogo compartido.
async function craftedEvent(base,content) {
 const id=randomUUID();
 await owner.query("INSERT INTO business_events(laboratory_id,id,order_id,actor_id,operation_id,type,revision,schema_version,content) VALUES($1,$2,$3,$4,$5,'orden_enviada',2,'2',$6)",[L,id,base.order_id,base.actor_id,base.operation_id,content]);
 await quarantine(id);
 return (await owner.query('SELECT * FROM business_events WHERE id=$1',[id])).rows[0];
}
const state=async id=>(await owner.query(`SELECT (SELECT count(*)::int FROM event_resolutions WHERE event_id=$1) AS resolutions,(SELECT count(*)::int FROM resume_audit WHERE event_id=$1) AS audits,
 selected_resolution_version,attempt_count,last_error,quarantined_at,next_attempt_at,published_at FROM business_events WHERE laboratory_id=$2 AND id=$1`,[id,L])).rows[0];
// Llamada SQL directa como runtime, con operación reservada por el propio runtime. Devuelve
// {ok,row} o {ok:false,error}; nunca confirma un rechazo. `commit` confirma los aceptados.
async function callSql(event,demand,{commit=false,actor=admin.id,reason='sql directo'}={}) {
 const c=await runtime.connect();
 try {
  await c.query('BEGIN');
  const op=randomUUID();
  await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash) VALUES($1,$2,$3,'autorizarYReanudar','x')",[L,actor,op]);
  try {
   const row=(await c.query('SELECT * FROM public.authorize_and_resume_v2($1,$2,$3,$4,$5::jsonb,$6)',[event.id,actor,op,await tokenOf(event.id),demand===undefined?null:JSON.stringify(demand),reason])).rows[0];
   if(commit) {await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[L,actor,op]);await c.query('COMMIT');}
   else await c.query('ROLLBACK');
   return {ok:true,row};
  } catch(error) {await c.query('ROLLBACK');return {ok:false,error};}
 } finally {c.release();}
}
async function expectReject(event,demand,code,detail,opts) {
 const before=await state(event.id);
 const r=await callSql(event,demand,opts);
 assert.equal(r.ok,false,`debía rechazar: ${detail}`);
 assert.ok(r.error.message.startsWith(code+':'),`${detail}: código esperado ${code}, obtenido "${r.error.message}"`);
 if(detail) assert.match(r.error.message,detail);
 assert.deepEqual(await state(event.id),before,'estado alterado tras rechazo');
}
const line=(over={})=>({sku_id:sku['SKU-ZIR-DISCO'].id,quantity:'1',unit:'disco',...over});
const without=(obj,key)=>{const o={...obj};delete o[key];return o;};

before(async()=>{
 app=await createApp(config);
 dentist=(await owner.query('SELECT id FROM dentists ORDER BY id LIMIT 1')).rows[0].id;
 admin=await makeUser('ADMIN H1 SINTÉTICO',[['ordenes.crear','solicitante_vinculado'],['inventario.resolver','laboratorio']]);
 const catalog=(await app.inject({url:'/api/v1/alta/catalogo',headers:headers(admin)})).json().items.filter(i=>i.details_schema_version==='synthetic-v1');
 items=Object.fromEntries(catalog.map(i=>[i.category,i]));
 sku=Object.fromEntries((await owner.query('SELECT code,id,unit FROM skus WHERE laboratory_id=$1',[L])).rows.map(r=>[r.code,r]));
 otherOrderWork=(await createEvent([work(items.fija)],{prepare:false})).byCategory.fija.work_id;
});
after(async()=>{await app?.close();await owner.end();await runtime.end();});

test('H1-C1 una línea sin quantity se rechaza por SQL directo sin dejar efectos',async()=>{
 const ev=await createEvent([work(items.fija)]);wid=ev.byCategory.fija.work_id;
 await expectReject(ev,[{work_id:wid,lines:[without(line(),'quantity')]}],'RESOLUCION_INCONSISTENTE',/quantity/);
});
test('H1 contenedor: SQL NULL, JSON null, objeto, array vacío',async()=>{
 const ev=await createEvent([work(items.fija)]);
 await expectReject(ev,undefined,'RESOLUCION_INCONSISTENTE',/lista no vacía/);
 await expectReject(ev,null,'RESOLUCION_INCONSISTENTE',/lista no vacía/);
 await expectReject(ev,{},'RESOLUCION_INCONSISTENTE',/lista no vacía/);
 await expectReject(ev,[],'RESOLUCION_INCONSISTENTE',/lista no vacía/);
 await expectReject(ev,[null],'RESOLUCION_INCONSISTENTE',/solo work_id .*y lines/);
 await expectReject(ev,['x'],'RESOLUCION_INCONSISTENTE',/solo work_id .*y lines/);
});
test('H1 trabajo: work_id ausente o nulo, lines ausente o nulo, repetido, ajeno, campo extra',async()=>{
 const ev=await createEvent([work(items.fija)]);const w=ev.byCategory.fija.work_id;
 await expectReject(ev,[{lines:[line()]}],'RESOLUCION_INCONSISTENTE',/work_id/);
 await expectReject(ev,[{work_id:null,lines:[line()]}],'RESOLUCION_INCONSISTENTE',/work_id/);
 await expectReject(ev,[{work_id:w}],'RESOLUCION_INCONSISTENTE',/lines/);
 await expectReject(ev,[{work_id:w,lines:null}],'RESOLUCION_INCONSISTENTE',/lines/);
 await expectReject(ev,[{work_id:w,lines:{}}],'RESOLUCION_INCONSISTENTE',/lines/);
 await expectReject(ev,[{work_id:w,lines:[line()]},{work_id:w,lines:[line()]}],'RESOLUCION_INCONSISTENTE',/repetido/);
 await expectReject(ev,[{work_id:otherOrderWork,lines:[line()]}],'RESOLUCION_INCONSISTENTE',/ajeno al evento/);
 await expectReject(ev,[{work_id:'no-uuid',lines:[line()]}],'RESOLUCION_INCONSISTENTE',/work_id inválido/);
 await expectReject(ev,[{work_id:w,category:'servicios',lines:[line()]}],'RESOLUCION_INCONSISTENTE',/solo work_id .*y lines/);
});
test('H1 línea: sku_id, quantity y unit ausentes o nulos; tipos incorrectos; campo extra',async()=>{
 const ev=await createEvent([work(items.fija)]);const w=ev.byCategory.fija.work_id;
 for(const key of ['sku_id','quantity','unit']) {
  await expectReject(ev,[{work_id:w,lines:[without(line(),key)]}],'RESOLUCION_INCONSISTENTE',new RegExp(key));
  await expectReject(ev,[{work_id:w,lines:[line({[key]:null})]}],'RESOLUCION_INCONSISTENTE',new RegExp(key));
 }
 await expectReject(ev,[{work_id:w,lines:[line({quantity:1})]}],'RESOLUCION_INCONSISTENTE',/quantity/);
 await expectReject(ev,[{work_id:w,lines:[line({unit:''})]}],'RESOLUCION_INCONSISTENTE',/unit/);
 await expectReject(ev,[{work_id:w,lines:[null]}],'RESOLUCION_INCONSISTENTE',/línea/);
 await expectReject(ev,[{work_id:w,lines:[line({warehouse_id:randomUUID()})]}],'RESOLUCION_INCONSISTENTE',/solo sku_id, quantity y unit/);
});
test('H1 decimal: cero, negativo, exponente, once enteros, cinco decimales, formatos ajenos',async()=>{
 const ev=await createEvent([work(items.fija)]);const w=ev.byCategory.fija.work_id;
 for(const q of ['0','0.0000','-1','1e3','1E3','12345678901','1.00001','.5','5.','01','Infinity','NaN','1,5',' 1','']) {
  await expectReject(ev,[{work_id:w,lines:[line({quantity:q})]}],'RESOLUCION_INCONSISTENTE',/cantidad/);
 }
});
test('H1 identidad: SKU duplicado, inexistente o inactivo, unidad incompatible',async()=>{
 const ev=await createEvent([work(items.fija)]);const w=ev.byCategory.fija.work_id;
 await expectReject(ev,[{work_id:w,lines:[line(),line({quantity:'2'})]}],'RESOLUCION_INCONSISTENTE',/repetido/);
 await expectReject(ev,[{work_id:w,lines:[line({sku_id:randomUUID()})]}],'RESOLUCION_INCONSISTENTE',/inexistente/);
 await expectReject(ev,[{work_id:w,lines:[line({unit:'g'})]}],'RESOLUCION_INCONSISTENTE',/incompatible/);
});
test('H1 snapshot: conjuntos distintos, trabajo repetido, trabajo de otra orden, categoría inválida, almacén inválido, líneas sin cantidad',async()=>{
 const base=await createEvent([work(items.fija)]);const w=base.byCategory.fija;
 const ok=[{work_id:w.work_id,lines:[line()]}];
 const cases=[
  ['work_ids con un id de más',{...base.content,work_ids:[w.work_id,randomUUID()]},/work_ids|demand/],
  ['demand con trabajo repetido',{...base.content,demand:[w,w]},/repetido/],
  ['trabajo de otra orden',{...base.content,work_ids:[otherOrderWork],demand:[{...w,work_id:otherOrderWork}]},/pertenec|orden/],
  ['categoría inválida',{...base.content,demand:[{...w,category:'otra'}]},/categor/],
  ['almacén inexistente',{...base.content,warehouse_id:randomUUID()},/almac/i],
  ['almacén ausente',without(base.content,'warehouse_id'),/warehouse_id|almac/i],
  ['línea del snapshot sin cantidad',{...base.content,demand:[{...w,lines:[without(w.lines[0],'quantity')]}]},/cantidad|quantity/],
  ['SKU repetido en el snapshot',{...base.content,demand:[{...w,lines:[w.lines[0],w.lines[0]]}]},/repetido/],
  ['demand sin lines',{...base.content,demand:[without(w,'lines')]},/lines/],
 ];
 for(const [name,content,re] of cases) {
  const ev=await craftedEvent(base,content);
  const wanted=name==='trabajo de otra orden'?[{work_id:otherOrderWork,lines:[line()]}]:ok;
  await expectReject(ev,wanted,'SNAPSHOT_INCONSISTENTE',re);
 }
});
test('H1 cobertura: crítico vacío sin reparación se rechaza; reparación válida y resolución parcial se aceptan y procesan',async()=>{
 const base=await createEvent([work(items.fija),work(items.removible)],{prepare:false});
 const fija=base.byCategory.fija,rem=base.byCategory.removible;
 const emptyFija={...fija,lines:[],recipe_version:null,warnings:['empty_recipe_detected']};
 const ev=await craftedEvent(base,{...base.content,demand:[emptyFija,rem]});
 await owner.query('UPDATE business_events SET published_at=now() WHERE id=$1',[base.id]);
 await expectReject(ev,[{work_id:rem.work_id,lines:[{sku_id:sku['SKU-RESINA'].id,quantity:'5',unit:'g'}]}],'RESOLUCION_INCONSISTENTE',/sigue sin demanda efectiva/);
 const repaired=await callSql(ev,[{work_id:fija.work_id,lines:[line({quantity:'2'})]}],{commit:true,reason:'reparación'});
 assert.equal(repaired.ok,true,String(repaired.error?.message));assert.equal(repaired.row.version,1);
 const s=await state(ev.id);assert.equal(s.resolutions,1);assert.equal(s.audits,1);assert.equal(s.selected_resolution_version,1);
 const errors=[];const d=createDispatcher(runtime,config,{eventIds:[ev.id],batch:1,onError:e=>errors.push(e)});
 assert.equal((await d.tick()).published,1,JSON.stringify(errors.map(e=>e.message)));
 const rows=(await owner.query(`SELECT s.code,r.quantity::text AS quantity,r.work_id FROM stock_reservations r JOIN skus s ON (s.laboratory_id,s.id)=(r.laboratory_id,r.sku_id) WHERE r.source_event_id=$1 ORDER BY s.code`,[ev.id])).rows;
 assert.deepEqual(rows.map(x=>[x.code,x.quantity,x.work_id]),[['SKU-RESINA','20.0000',rem.work_id],['SKU-ZIR-DISCO','2.0000',fija.work_id]]);
});
test('H1 controles positivos de cantidad: "2", "2.0000", "0.0001", "9999999999.9999"',async()=>{
 for(const q of ['2','2.0000','0.0001','9999999999.9999']) {
  const ev=await createEvent([work(items.fija)]);
  const r=await callSql(ev,[{work_id:ev.byCategory.fija.work_id,lines:[line({quantity:q})]}],{commit:true,reason:'q='+q});
  assert.equal(r.ok,true,q+': '+String(r.error?.message));
  const stored=(await owner.query('SELECT authorized_demand->0->\'lines\'->0->>\'quantity\' AS q FROM event_resolutions WHERE event_id=$1 AND version=1',[ev.id])).rows[0].q;
  assert.equal(stored,q);
 }
});
test('H1 ACL (017): el runtime no ejecuta la función 014 ni la ejecuta PUBLIC; solo authorize_and_resume_v2 y el token',async()=>{
 const acl=(await owner.query(`SELECT has_function_privilege('innovatech_api','public.authorize_and_resume(uuid,uuid,uuid,uuid,jsonb,text)','EXECUTE') old_api,
  has_function_privilege('innovatech_api','public.authorize_and_resume_v2(uuid,uuid,uuid,text,jsonb,text)','EXECUTE') v2_api,
  has_function_privilege('innovatech_api','public.event_state_token(uuid,uuid,timestamptz,timestamptz,timestamptz,integer,integer,text)','EXECUTE') token_api,
  has_function_privilege('innovatech_api','public.validate_demand_line(uuid,jsonb,text,text,boolean)','EXECUTE') validator_api,
  coalesce((SELECT bool_or(a.grantee=0) FROM pg_proc p,aclexplode(p.proacl) a WHERE p.proname IN ('authorize_and_resume','authorize_and_resume_v2','validate_demand_line','event_state_token') AND p.pronamespace='public'::regnamespace),false) any_public`)).rows[0];
 assert.deepEqual(acl,{old_api:false,v2_api:true,token_api:true,validator_api:false,any_public:false});
 const ev=await createEvent([work(items.fija)]);
 const c=await runtime.connect();
 try {
  await c.query('BEGIN');const op=randomUUID();
  await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash) VALUES($1,$2,$3,'autorizarYReanudar','x')",[L,admin.id,op]);
  await assert.rejects(c.query('SELECT * FROM public.authorize_and_resume($1,$2,$3,$4,$5::jsonb,$6)',[L,ev.id,admin.id,op,JSON.stringify([{work_id:ev.byCategory.fija.work_id,lines:[line()]}]),'x']),e=>e.code==='42501');
 } finally {await c.query('ROLLBACK');c.release();}
 assert.equal((await state(ev.id)).resolutions,0);
});
