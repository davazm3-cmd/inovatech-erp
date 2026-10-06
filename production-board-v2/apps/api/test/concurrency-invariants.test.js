import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {createApp} from '../src/app.js';
import {createDispatcher} from '../src/dispatcher.js';
import {inventoryReservationConsumer,RESERVATION_CONSUMER} from '../src/inventory.js';
import {localConfig,ownerDb} from '../src/config.js';
import {digest,secret} from '../src/security.js';
import {emptyDental} from '../../../shared/dental-model.mjs';
// Fase 2.8 — aceptación sobre PostgreSQL REAL (base sintética de regresión, perfil h021).
// Dos pools (owner y runtime), sincronización por estado observado (pg_stat_activity, filas
// persistidas), nunca por sleep como única evidencia. Todo dato es sintético.
const config=localConfig();
const owner=new pg.Pool(ownerDb(config));
const runtime=new pg.Pool({...config.db,max:8});
const L=config.labId;
let app,admin,plain,dentist,items,sku;
const headers=u=>({cookie:`innovatech_session=${u.token}`,origin:config.origin,'x-csrf-token':u.csrf});
const waitFor=async(fn,what,timeout=4000)=>{const t0=Date.now();for(;;){const v=await fn();if(v) return v;if(Date.now()-t0>timeout) throw new Error('timeout esperando '+what);await new Promise(r=>setTimeout(r,20));}};
const gate=()=>{let open,reached;const opened=new Promise(r=>open=r),arrived=new Promise(r=>reached=r);return {opened,arrived,reach:()=>reached(),open:()=>open()};};
const runtimeWaitingOnLock=async()=>(await owner.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE usename='innovatech_api' AND wait_event_type='Lock'")).rows[0].n;
async function makeUser(name,grants) {
 const id=randomUUID(),token=secret(),csrf=secret();
 await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)',[L,id,name]);
 await owner.query('INSERT INTO user_dentist_links VALUES($1,$2,$3)',[L,id,dentist]);
 for(const [permission,scope] of grants) await owner.query('INSERT INTO user_grants VALUES($1,$2,$3,$4,$5,null)',[randomUUID(),L,id,permission,scope]);
 await owner.query("INSERT INTO sessions(token_hash,laboratory_id,user_id,csrf_token,expires_at) VALUES($1,$2,$3,$4,now()+interval '1 hour')",[digest(token),L,id,csrf]);
 return {id,token,csrf};
}
const work=(item,quantity='1')=>({client_work_key:randomUUID(),category:item.category,catalog_item_id:item.catalog_item_id,catalog_item_version:item.catalog_item_version,quantity,unit:item.unit,details_schema_version:item.details_schema_version,details:{}});
async function createEvent(works) {
 const r=await app.inject({method:'POST',url:'/api/v1/orders',headers:{...headers(admin),'idempotency-key':randomUUID()},payload:{header:{patient_reference:'PACIENTE SINTÉTICO 2.8',requesting_dentist_id:dentist,origin_channel:'ensayo'},works}});
 assert.equal(r.statusCode,201,r.body);
 const ev=(await owner.query('SELECT * FROM business_events WHERE laboratory_id=$1 AND order_id=$2',[L,r.json().order_id])).rows[0];
 const byCategory=Object.fromEntries(ev.content.demand.map(w=>[w.category,w]));
 return {...ev,byCategory};
}
// Incremento III-A: autorizaciones nuevas con contrato 2. El token se lee de la definición SQL única
// en el momento de la llamada; las pruebas que necesitan un token anterior lo pasan explícitamente.
const tokenOf=async id=>(await owner.query('SELECT public.event_state_token(laboratory_id,id,published_at,quarantined_at,next_attempt_at,attempt_count,selected_resolution_version,last_error) t FROM business_events WHERE laboratory_id=$1 AND id=$2',[L,id])).rows[0].t;
const authorize=async(user,key,payload,token)=>app.inject({method:'POST',url:'/api/v1/inventario/resoluciones',headers:{...headers(user),'idempotency-key':key},
 payload:{contract_version:'2',expected_state_token:token??await tokenOf(payload.event_id),...payload}});
// Preparación: el contrato 2 exige cuarentena con error admitido. Consumidor de fixture dirigido que
// falla con DEMANDA_CRITICA_VACIA en el primer intento (maxAttempts 1). No toca recetas ni datos ajenos.
async function ready(ev) {
 const d=createDispatcher(runtime,config,{eventIds:[ev.id],batch:1,maxAttempts:1,onError:()=>{},
  consumers:{orden_enviada:[{name:'ci_fixture',handle:async()=>{throw new Error('DEMANDA_CRITICA_VACIA: fixture CI (preparación de cuarentena)');}}]}});
 assert.equal((await d.tick()).quarantined,1,'preparación de cuarentena');
}
const callV2=(c,ev,op,demand,reason)=>tokenOf(ev.id).then(t=>c.query('SELECT * FROM public.authorize_and_resume_v2($1,$2,$3,$4,$5::jsonb,$6)',[ev.id,admin.id,op,t,JSON.stringify(demand),reason]));
const eventRow=async id=>(await owner.query('SELECT * FROM business_events WHERE laboratory_id=$1 AND id=$2',[L,id])).rows[0];
const reservations=async id=>(await owner.query(`SELECT r.work_id,s.code,r.quantity::text AS quantity,r.unit,r.status FROM stock_reservations r JOIN skus s ON (s.laboratory_id,s.id)=(r.laboratory_id,r.sku_id)
 WHERE r.laboratory_id=$1 AND r.source_event_id=$2 ORDER BY r.work_id,s.code`,[L,id])).rows;
const resolutions=async id=>(await owner.query('SELECT version,authorized_demand,authorized_by,reason FROM event_resolutions WHERE laboratory_id=$1 AND event_id=$2 ORDER BY version',[L,id])).rows;
const audits=async id=>(await owner.query('SELECT * FROM resume_audit WHERE laboratory_id=$1 AND event_id=$2 ORDER BY created_at',[L,id])).rows;
const deliveries=async id=>(await owner.query('SELECT consumer,outcome FROM event_deliveries WHERE laboratory_id=$1 AND event_id=$2',[L,id])).rows;
function dispatcher(eventIds,extra={}) {
 const errors=[];
 const d=createDispatcher(runtime,config,{eventIds,batch:1,onError:e=>errors.push(e),...extra});
 return {tick:()=>d.tick(),errors};
}
const consumerWith=hook=>({orden_enviada:[{name:RESERVATION_CONSUMER,handle:(c,cfg,ev)=>inventoryReservationConsumer(c,cfg,ev,hook)}]});
before(async()=>{
 app=await createApp(config);
 dentist=(await owner.query('SELECT id FROM dentists ORDER BY id LIMIT 1')).rows[0].id;
 admin=await makeUser('ADMIN INVENTARIO SINTÉTICO 2.8',[['ordenes.crear','solicitante_vinculado'],['inventario.resolver','laboratorio']]);
 plain=await makeUser('CAPTURISTA SINTÉTICO 2.8',[['ordenes.crear','solicitante_vinculado']]);
 const catalog=(await app.inject({url:'/api/v1/alta/catalogo',headers:headers(admin)})).json().items.filter(i=>i.details_schema_version==='synthetic-v1');
 items=Object.fromEntries(catalog.map(i=>[i.category,i]));
 sku=Object.fromEntries((await owner.query('SELECT code,id,unit FROM skus WHERE laboratory_id=$1',[L])).rows.map(r=>[r.code,r]));
});
after(async()=>{await app?.close();await owner.end();await runtime.end();});

// ── Autorización e inmutabilidad ─────────────────────────────────────────────────────────
test('CI01 un actor sin permiso no puede autorizar ni reanudar; nada se persiste',async()=>{
 const ev=await createEvent([work(items.fija)]);
 const key=randomUUID();
 const r=await authorize(plain,key,{event_id:ev.id,authorized_demand:[{work_id:ev.byCategory.fija.work_id,lines:[{sku_id:sku['SKU-ZIR-DISCO'].id,quantity:'1',unit:'disco'}]}],reason:'sin permiso'});
 assert.equal(r.statusCode,403,r.body);
 assert.equal((await resolutions(ev.id)).length,0);assert.equal((await audits(ev.id)).length,0);
 assert.equal((await owner.query('SELECT count(*)::int AS n FROM operations WHERE operation_id=$1',[key])).rows[0].n,0);
 assert.equal((await eventRow(ev.id)).selected_resolution_version,null);
});
test('CI02 un evento publicado no admite resoluciones: por el comando y por la ruta SQL',async()=>{
 const ev=await createEvent([work(items.removible)]);
 assert.equal((await dispatcher([ev.id]).tick()).published,1);
 const r=await authorize(admin,randomUUID(),{event_id:ev.id,authorized_demand:[{work_id:ev.byCategory.removible.work_id,lines:[{sku_id:sku['SKU-RESINA'].id,quantity:'1',unit:'g'}]}],reason:'tarde'});
 assert.equal(r.statusCode,409);assert.equal(r.json().code,'EVENTO_PUBLICADO');
 const c=await runtime.connect();
 try {
  await c.query('BEGIN');const op=randomUUID();
  await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash) VALUES($1,$2,$3,'autorizarYReanudar','x')",[L,admin.id,op]);
  await assert.rejects(callV2(c,ev,op,[{work_id:ev.byCategory.removible.work_id,lines:[{sku_id:sku['SKU-RESINA'].id,quantity:'1',unit:'g'}]}],'x'),/EVENTO_PUBLICADO/);
 } finally {await c.query('ROLLBACK');c.release();}
 assert.equal((await resolutions(ev.id)).length,0);
});
test('CI03 una resolución autorizada no se actualiza ni se borra (owner por trigger, runtime por privilegios)',async()=>{
 const ev=await createEvent([work(items.fija)]);await ready(ev);
 const r=await authorize(admin,randomUUID(),{event_id:ev.id,authorized_demand:[{work_id:ev.byCategory.fija.work_id,lines:[{sku_id:sku['SKU-ZIR-DISCO'].id,quantity:'1',unit:'disco'}]}],reason:'base'});
 assert.equal(r.statusCode,200,r.body);
 await assert.rejects(owner.query("UPDATE event_resolutions SET reason='alterado' WHERE event_id=$1",[ev.id]),/immutable historical record/);
 await assert.rejects(owner.query('DELETE FROM event_resolutions WHERE event_id=$1',[ev.id]),/immutable historical record/);
 await assert.rejects(runtime.query("UPDATE event_resolutions SET reason='alterado' WHERE event_id=$1",[ev.id]),/permission denied/);
 await assert.rejects(runtime.query('DELETE FROM event_resolutions WHERE event_id=$1',[ev.id]),/permission denied/);
 await assert.rejects(runtime.query("INSERT INTO event_resolutions(laboratory_id,event_id,version,authorized_demand,authorized_by,reason) VALUES($1,$2,2,'[]',$3,'x')",[L,ev.id,admin.id]),/permission denied/);
 await assert.rejects(owner.query("UPDATE resume_audit SET reason='alterado' WHERE event_id=$1",[ev.id]),/immutable historical record/);
 assert.deepEqual((await resolutions(ev.id)).map(x=>[x.version,x.reason]),[[1,'base']]);
});
test('CI04 las FK compuestas impiden seleccionar resoluciones de otro evento o versiones inexistentes; el runtime no puede cambiar la selección',async()=>{
 const a=await createEvent([work(items.fija)]),b=await createEvent([work(items.fija)]);await ready(a);
 assert.equal((await authorize(admin,randomUUID(),{event_id:a.id,authorized_demand:[{work_id:a.byCategory.fija.work_id,lines:[{sku_id:sku['SKU-ZIR-DISCO'].id,quantity:'1',unit:'disco'}]}],reason:'a'})).statusCode,200);
 await assert.rejects(owner.query('UPDATE business_events SET selected_resolution_version=1 WHERE id=$1',[b.id]),e=>e.code==='23503');
 await assert.rejects(owner.query('UPDATE business_events SET selected_resolution_version=99 WHERE id=$1',[a.id]),e=>e.code==='23503');
 await assert.rejects(runtime.query('UPDATE business_events SET selected_resolution_version=NULL WHERE id=$1',[a.id]),/permission denied/);
 assert.equal((await eventRow(a.id)).selected_resolution_version,1);assert.equal((await eventRow(b.id)).selected_resolution_version,null);
});
test('CI05 dos autorizaciones concurrentes con el mismo estado leído: una gana, la otra ESTADO_CAMBIADO; una nueva lectura produce la versión 2 con auditoría encadenada',async()=>{
 // Cambio de expectativa por el contrato 2 (III-A): antes ambas se aceptaban (versiones 1 y 2, la
 // segunda sustituía en silencio). Se conserva la serialización por la fila del evento y la cadena de
 // versiones y auditorías; la sustitución solo ocurre con una lectura nueva del estado.
 const ev=await createEvent([work(items.fija)]);await ready(ev);
 const payload=q=>({event_id:ev.id,authorized_demand:[{work_id:ev.byCategory.fija.work_id,lines:[{sku_id:sku['SKU-ZIR-DISCO'].id,quantity:q,unit:'disco'}]}],reason:'concurrente '+q});
 const token=await tokenOf(ev.id);
 const [r1,r2]=await Promise.all([authorize(admin,randomUUID(),payload('1'),token),authorize(admin,randomUUID(),payload('3'),token)]);
 assert.deepEqual([r1.statusCode,r2.statusCode].sort(),[200,409],r1.body+r2.body);
 const lost=[r1,r2].find(r=>r.statusCode===409);assert.equal(lost.json().code,'ESTADO_CAMBIADO');
 assert.deepEqual((await resolutions(ev.id)).map(x=>x.version),[1]);assert.equal((await audits(ev.id)).length,1);
 await ready(ev);
 assert.equal((await authorize(admin,randomUUID(),payload('3'))).statusCode,200);
 assert.deepEqual((await resolutions(ev.id)).map(x=>x.version),[1,2]);
 assert.equal((await audits(ev.id)).length,2);
 const row=await eventRow(ev.id);assert.equal(row.selected_resolution_version,2);
 const later=(await audits(ev.id))[1];assert.equal(later.previous_selected_version,1);assert.equal(later.new_selected_version,2);
});
test('CI06 replay del comando: mismo resultado, sin resolución ni auditoría nuevas; misma clave con otro payload se rechaza',async()=>{
 const ev=await createEvent([work(items.fija)]);await ready(ev);
 const key=randomUUID(),payload={event_id:ev.id,authorized_demand:[{work_id:ev.byCategory.fija.work_id,lines:[{sku_id:sku['SKU-ZIR-DISCO'].id,quantity:'1',unit:'disco'}]}],reason:'replay'};
 const token=await tokenOf(ev.id);
 const first=await authorize(admin,key,payload,token);assert.equal(first.statusCode,200,first.body);
 const again=await authorize(admin,key,payload,token);assert.equal(again.statusCode,200);assert.deepEqual(again.json(),first.json());
 assert.equal((await resolutions(ev.id)).length,1);assert.equal((await audits(ev.id)).length,1);
 const other=await authorize(admin,key,{...payload,reason:'otro payload'},token);assert.equal(other.statusCode,409);assert.equal(other.json().code,'OPERACION_REUTILIZADA');
 assert.equal((await resolutions(ev.id)).length,1);
});

// ── Concurrencia con el dispatcher ───────────────────────────────────────────────────────
test('CI07 si el dispatcher bloquea y publica primero, la autorización espera en el bloqueo y luego se rechaza',async()=>{
 const ev=await createEvent([work(items.fija)]);
 const g=gate();
 const d=dispatcher([ev.id],{consumers:consumerWith({afterReservation:async({index})=>{if(index===1){g.reach();await g.opened;}}})});
 const ticking=d.tick();
 await g.arrived;                                   // el consumidor está dentro de la transacción, evento bloqueado
 const authorizing=authorize(admin,randomUUID(),{event_id:ev.id,authorized_demand:[{work_id:ev.byCategory.fija.work_id,lines:[{sku_id:sku['SKU-ZIR-DISCO'].id,quantity:'1',unit:'disco'}]}],reason:'carrera'});
 try {   // Revisión 3: la barrera se libera también si una comprobación falla (sin tick colgado).
  await waitFor(async()=>await runtimeWaitingOnLock()>=1,'sesión runtime esperando el bloqueo del evento');
  assert.equal((await eventRow(ev.id)).published_at,null);
 } finally {g.open();}
 const summary=await ticking;assert.equal(summary.published,1,JSON.stringify(d.errors.map(e=>e.message)));
 const r=await authorizing;assert.equal(r.statusCode,409,r.body);assert.equal(r.json().code,'EVENTO_PUBLICADO');
 assert.equal((await resolutions(ev.id)).length,0);assert.equal((await audits(ev.id)).length,0);
 assert.ok((await eventRow(ev.id)).published_at);assert.equal((await reservations(ev.id)).length,2);
});
test('CI08 si la autorización confirma primero, el dispatcher usa exactamente la versión vinculada y conserva los trabajos no sustituidos',async()=>{
 const ev=await createEvent([work(items.fija,'2'),work(items.removible)]);await ready(ev);
 const r=await authorize(admin,randomUUID(),{event_id:ev.id,authorized_demand:[{work_id:ev.byCategory.fija.work_id,lines:[{sku_id:sku['SKU-ZIR-DISCO'].id,quantity:'1',unit:'disco'}]}],reason:'solo un disco'});
 assert.equal(r.statusCode,200,r.body);
 const d=dispatcher([ev.id]);assert.equal((await d.tick()).published,1,JSON.stringify(d.errors.map(e=>e.message)));
 const [delivery]=await deliveries(ev.id);assert.equal(delivery.outcome.resolution_version,1);assert.deepEqual(delivery.outcome.resolution.replaced_works,[ev.byCategory.fija.work_id]);
 assert.deepEqual((await reservations(ev.id)).map(x=>[x.work_id,x.code,x.quantity]).sort(),[
  [ev.byCategory.fija.work_id,'SKU-ZIR-DISCO','1.0000'],[ev.byCategory.removible.work_id,'SKU-RESINA','20.0000']].sort());
});
test('CI09 no se mezclan versiones: con v1 y v2 autorizadas solo se procesa la seleccionada (v2)',async()=>{
 const ev=await createEvent([work(items.fija),work(items.implante)]);await ready(ev);
 assert.equal((await authorize(admin,randomUUID(),{event_id:ev.id,authorized_demand:[{work_id:ev.byCategory.fija.work_id,lines:[{sku_id:sku['SKU-ZIR-DISCO'].id,quantity:'1',unit:'disco'}]}],reason:'v1'})).statusCode,200);
 await ready(ev);
 assert.equal((await authorize(admin,randomUUID(),{event_id:ev.id,authorized_demand:[{work_id:ev.byCategory.fija.work_id,lines:[{sku_id:sku['SKU-COCR'].id,quantity:'3',unit:'g'}]}],reason:'v2'})).statusCode,200);
 assert.equal((await eventRow(ev.id)).selected_resolution_version,2);
 assert.equal((await dispatcher([ev.id]).tick()).published,1);
 const rows=await reservations(ev.id);
 assert.deepEqual(rows.filter(x=>x.work_id===ev.byCategory.fija.work_id).map(x=>[x.code,x.quantity]),[['SKU-COCR','3.0000']]);
 assert.deepEqual(rows.filter(x=>x.work_id===ev.byCategory.implante.work_id).map(x=>[x.code,x.quantity]),[['SKU-COCR','8.0000'],['SKU-TORNILLO','1.0000']]);
 assert.equal((await deliveries(ev.id))[0].outcome.resolution_version,2);
});

// ── Demanda y precisión ──────────────────────────────────────────────────────────────────
test('CI10 cambiar la receta vigente no altera un evento congelado ni uno resuelto',async()=>{
 // Fixture propio: variante dental (fuera del filtro synthetic-v1 que cuenta capture.test.js) con su
 // propia receta. Toda la preparación va en UNA transacción sobre un cliente reservado.
 const itemId=randomUUID();
 const setup=await owner.connect();
 try {
  await setup.query('BEGIN');
  await setup.query("INSERT INTO catalog_items(laboratory_id,id,category) VALUES($1,$2,'removible')",[L,itemId]);
  await setup.query("INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic) VALUES($1,$2,1,'Prótesis total · fixture CI10 SINTÉTICO','conjunto_sintetico','dental-v1/total',true)",[L,itemId]);
  await setup.query("INSERT INTO recipe_versions(laboratory_id,catalog_item_id,catalog_item_version,recipe_version,reason,synthetic) VALUES($1,$2,1,1,'CI10 receta inicial',true)",[L,itemId]);
  await setup.query("INSERT INTO recipe_lines(laboratory_id,catalog_item_id,catalog_item_version,recipe_version,line,sku_id,quantity,unit) VALUES($1,$2,1,1,1,$3,20,'g')",[L,itemId,sku['SKU-RESINA'].id]);
  await setup.query('INSERT INTO recipes(laboratory_id,catalog_item_id,catalog_item_version,current_recipe_version) VALUES($1,$2,1,1)',[L,itemId]);
  await setup.query('COMMIT');
 } catch(e) {await setup.query('ROLLBACK');throw e;} finally {setup.release();}
 const item={category:'removible',catalog_item_id:itemId,catalog_item_version:'1',unit:'conjunto_sintetico',details_schema_version:'dental-v1/total'};
 const dentalWork=()=>({...work(item),details:emptyDental('total')});
 const frozen=await createEvent([dentalWork()]),resolved=await createEvent([dentalWork()]);await ready(resolved);
 assert.deepEqual(frozen.byCategory.removible.lines.map(l=>[l.sku_code,l.quantity]),[['SKU-RESINA','20.0000']]);
 assert.equal((await authorize(admin,randomUUID(),{event_id:resolved.id,authorized_demand:[{work_id:resolved.byCategory.removible.work_id,lines:[{sku_id:sku['SKU-ZIR-DISCO'].id,quantity:'1',unit:'disco'}]}],reason:'resuelto'})).statusCode,200);
 const pointer=async()=>(await owner.query('SELECT current_recipe_version::text AS v FROM recipes WHERE laboratory_id=$1 AND catalog_item_id=$2 AND catalog_item_version=1',[L,itemId])).rows[0].v;
 const initial=await pointer();
 // Cambio de receta: nueva versión append-only y puntero, en una transacción sobre un cliente reservado.
 const change=await owner.connect();
 try {
  await change.query('BEGIN');
  await change.query("INSERT INTO recipe_versions(laboratory_id,catalog_item_id,catalog_item_version,recipe_version,reason,synthetic) VALUES($1,$2,1,2,'CI10 receta cambiada',true)",[L,itemId]);
  await change.query("INSERT INTO recipe_lines(laboratory_id,catalog_item_id,catalog_item_version,recipe_version,line,sku_id,quantity,unit) VALUES($1,$2,1,2,1,$3,5,'disco')",[L,itemId,sku['SKU-ZIR-DISCO'].id]);
  await change.query('UPDATE recipes SET current_recipe_version=2 WHERE laboratory_id=$1 AND catalog_item_id=$2 AND catalog_item_version=1',[L,itemId]);
  await change.query('COMMIT');
 } catch(e) {await change.query('ROLLBACK');throw e;} finally {change.release();}
 try {
  assert.equal(await pointer(),'2');
  const df=dispatcher([frozen.id]),dr=dispatcher([resolved.id]);
  assert.equal((await df.tick()).published,1,JSON.stringify(df.errors.map(e=>e.message)));assert.equal((await dr.tick()).published,1,JSON.stringify(dr.errors.map(e=>e.message)));
  assert.deepEqual((await reservations(frozen.id)).map(x=>[x.code,x.quantity]),[['SKU-RESINA','20.0000']]);
  assert.deepEqual((await reservations(resolved.id)).map(x=>[x.code,x.quantity]),[['SKU-ZIR-DISCO','1.0000']]);
 } finally {
  await owner.query('UPDATE recipes SET current_recipe_version=$3 WHERE laboratory_id=$1 AND catalog_item_id=$2 AND catalog_item_version=1',[L,itemId,initial]);
 }
 assert.equal(await pointer(),initial);
});
test('CI12 resoluciones inválidas se rechazan antes de persistir, por el comando y por la ruta SQL',async()=>{
 const ev=await createEvent([work(items.fija),work(items.removible)]);await ready(ev);
 const fija=ev.byCategory.fija.work_id,rem=ev.byCategory.removible.work_id,zir=sku['SKU-ZIR-DISCO'].id,res=sku['SKU-RESINA'].id;
 const cases=[
  ['trabajo ajeno',[{work_id:randomUUID(),lines:[{sku_id:zir,quantity:'1',unit:'disco'}]}],422,/ajeno al evento/],
  ['trabajo repetido',[{work_id:fija,lines:[{sku_id:zir,quantity:'1',unit:'disco'}]},{work_id:fija,lines:[{sku_id:zir,quantity:'1',unit:'disco'}]}],422,/work_id repetido/],
  ['SKU duplicado',[{work_id:fija,lines:[{sku_id:zir,quantity:'1',unit:'disco'},{sku_id:zir,quantity:'2',unit:'disco'}]}],422,/repetido en trabajo/],
  ['cantidad cero',[{work_id:fija,lines:[{sku_id:zir,quantity:'0',unit:'disco'}]}],422,/no positiva/],
  ['exceso de precisión',[{work_id:fija,lines:[{sku_id:zir,quantity:'1.00001',unit:'disco'}]}],422,/cantidad inválida/],
  ['exponente',[{work_id:fija,lines:[{sku_id:zir,quantity:'1e3',unit:'disco'}]}],422,/cantidad inválida/],
  ['SKU inexistente',[{work_id:fija,lines:[{sku_id:randomUUID(),quantity:'1',unit:'disco'}]}],422,/inexistente/],
  ['unidad incompatible',[{work_id:fija,lines:[{sku_id:zir,quantity:'1',unit:'g'}]}],422,/incompatible/],
  ['crítico vaciado',[{work_id:rem,lines:[]}],422,/quedaría sin líneas/],
  ['campo de identidad',[{work_id:rem,category:'servicios',lines:[{sku_id:res,quantity:'1',unit:'g'}]}],400,/./],
 ];
 for(const [name,demand,status,re] of cases) {
  const r=await authorize(admin,randomUUID(),{event_id:ev.id,authorized_demand:demand,reason:name});
  assert.equal(r.statusCode,status,name+': '+r.body);
  if(status===422) {assert.equal(r.json().code,'RESOLUCION_INCONSISTENTE',name);}
 }
 assert.equal((await resolutions(ev.id)).length,0);assert.equal((await audits(ev.id)).length,0);assert.equal((await eventRow(ev.id)).selected_resolution_version,null);
 const rejected=(await owner.query("SELECT count(*)::int AS n FROM operations WHERE laboratory_id=$1 AND actor_id=$2 AND command='autorizarYReanudar' AND status='rejected' AND result->>'code'='RESOLUCION_INCONSISTENTE'",[L,admin.id])).rows[0].n;
 assert.ok(rejected>=9,'rechazos terminales persistidos: '+rejected);
 // Ruta SQL directa con el validador JavaScript saltado: la función rechaza igual.
 const c=await runtime.connect();
 try {
  for(const [demand,re] of [[[{work_id:fija,lines:[{sku_id:zir,quantity:'1',unit:'disco'},{sku_id:zir,quantity:'2',unit:'disco'}]}],/RESOLUCION_INCONSISTENTE: SKU .* repetido/],
   [[{work_id:fija,lines:[{sku_id:zir,quantity:'1.00001',unit:'disco'}]}],/cantidad inválida/],[[{work_id:rem,lines:[]}],/quedaría sin líneas/],
   [[{work_id:fija,lines:[{sku_id:zir,quantity:'1',unit:'disco'}]},{work_id:rem,lines:[]}],/quedaría sin líneas/],
   [[{work_id:fija,category:'servicios',lines:[]}],/solo work_id .*y lines/]]) {
   await c.query('BEGIN');const op=randomUUID();
   try {
    await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash) VALUES($1,$2,$3,'autorizarYReanudar','x')",[L,admin.id,op]);
    await assert.rejects(callV2(c,ev,op,demand,'sql'),re);
   } finally {await c.query('ROLLBACK');}   // nunca devolver al pool una transacción abortada
  }
 } finally {c.release();}
 assert.equal((await resolutions(ev.id)).length,0);
});
test('CI13 "2" y "2.0000" son la misma cantidad: la postcondición compara en numeric y persiste 2.0000',async()=>{
 for(const q of ['2','2.0000']) {
  const ev=await createEvent([work(items.fija)]);await ready(ev);
  assert.equal((await authorize(admin,randomUUID(),{event_id:ev.id,authorized_demand:[{work_id:ev.byCategory.fija.work_id,lines:[{sku_id:sku['SKU-ZIR-DISCO'].id,quantity:q,unit:'disco'}]}],reason:'q='+q})).statusCode,200);
  const d=dispatcher([ev.id]);assert.equal((await d.tick()).published,1,JSON.stringify(d.errors.map(e=>e.message)));
  assert.deepEqual((await reservations(ev.id)).map(x=>[x.code,x.quantity]),[['SKU-ZIR-DISCO','2.0000']]);
 }
});
// Snapshot crítico vacío: mismo contenido que produce enviarOrden para una variante sin receta
// (ver INV02), insertado por el owner como evento adicional de una orden real para no alterar el
// catálogo sintético compartido que otras suites cuentan.
async function emptyCriticalEvent() {
 const base=await createEvent([work(items.fija)]);
 await owner.query("UPDATE business_events SET published_at=now() WHERE id=$1",[base.id]);
 const fija={...base.byCategory.fija,lines:[],recipe_version:null,warnings:['empty_recipe_detected']};
 const id=randomUUID();
 await owner.query("INSERT INTO business_events(laboratory_id,id,order_id,actor_id,operation_id,type,revision,schema_version,content) VALUES($1,$2,$3,$4,$5,'orden_enviada',2,'2',$6)",
  [L,id,base.order_id,base.actor_id,base.operation_id,{...base.content,demand:[fija]}]);
 const ev=await eventRow(id);return {...ev,byCategory:{fija}};
}
test('CI14 un trabajo crítico sin demanda efectiva falla sin consultar recetas y queda contabilizado',async()=>{
 const ev=await emptyCriticalEvent();
 assert.deepEqual(ev.byCategory.fija.lines,[]);assert.deepEqual(ev.content.demand[0].warnings,['empty_recipe_detected']);
 const seen=[];
 const spyPool={async connect(){const c=await runtime.connect();const q=c.query.bind(c);c.query=(sql,args)=>{seen.push(String(sql));return q(sql,args);};return c;}};
 const errors=[];
 const d=createDispatcher(spyPool,config,{eventIds:[ev.id],batch:1,onError:e=>errors.push(e)});
 assert.deepEqual(await d.tick(),{events:1,published:0,failed:1,quarantined:0,delivered:0,skipped:0});
 assert.ok(seen.length>5);assert.equal(seen.filter(s=>/recipe/i.test(s)).length,0,'el consumidor no debe leer recetas');
 const row=await eventRow(ev.id);
 assert.equal(row.attempt_count,1);assert.match(row.last_error,/DEMANDA_CRITICA_VACIA/);assert.ok(row.next_attempt_at>new Date());assert.equal(row.published_at,null);
 assert.equal((await reservations(ev.id)).length,0);assert.equal((await deliveries(ev.id)).length,0);
 // Cambio de expectativa por el contrato 2 (III-A): en backoff (sin cuarentena) la autorización se
 // rechaza sin efectos. Se conserva la reparación explícita tras la cuarentena real del consumidor.
 const repair={event_id:ev.id,authorized_demand:[{work_id:ev.byCategory.fija.work_id,lines:[{sku_id:sku['SKU-ZIR-DISCO'].id,quantity:'1',unit:'disco'}]}],reason:'receta reparada a mano'};
 const early=await authorize(admin,randomUUID(),repair);assert.equal(early.statusCode,409,early.body);assert.equal(early.json().code,'EVENTO_NO_EN_CUARENTENA');
 assert.equal((await resolutions(ev.id)).length,0);assert.equal((await audits(ev.id)).length,0);
 await owner.query("UPDATE business_events SET next_attempt_at=clock_timestamp()-interval '1 second' WHERE id=$1",[ev.id]);   // fixture propio (patrón CI18)
 const dq=dispatcher([ev.id],{maxAttempts:2});assert.equal((await dq.tick()).quarantined,1);
 assert.match((await eventRow(ev.id)).last_error,/^DEMANDA_CRITICA_VACIA/);
 assert.equal((await authorize(admin,randomUUID(),repair)).statusCode,200);
 const after=await eventRow(ev.id);assert.equal(after.attempt_count,0);assert.equal(after.next_attempt_at,null);assert.equal(after.last_error,null);assert.equal(after.quarantined_at,null);
 const [audit]=await audits(ev.id);assert.equal(audit.previous_attempt_count,2);assert.match(audit.previous_last_error,/DEMANDA_CRITICA_VACIA/);assert.ok(audit.previous_quarantined_at);
 assert.equal((await dispatcher([ev.id]).tick()).published,1);
 assert.deepEqual((await reservations(ev.id)).map(x=>[x.code,x.quantity]),[['SKU-ZIR-DISCO','1.0000']]);
});

// ── Atomicidad e idempotencia ────────────────────────────────────────────────────────────
test('CI15 una discrepancia de cobertura o un conflicto de identidad revierte los efectos del consumidor',async()=>{
 // (a) fila extra insertada dentro de la transacción → postcondición detecta cobertura de más.
 const a=await createEvent([work(items.removible)]);
 const da=dispatcher([a.id],{consumers:consumerWith({afterReservation:async({client,event})=>{
  await client.query("INSERT INTO stock_reservations(laboratory_id,id,order_id,work_id,sku_id,warehouse_id,quantity,unit,status,source_event_id) VALUES($1,$2,$3,$4,$5,$6,1,'unidad','faltante',$7)",
   [L,randomUUID(),event.order_id,event.content.work_ids[0],sku['SKU-TORNILLO'].id,event.content.warehouse_id,event.id]);}})});
 assert.equal((await da.tick()).failed,1);assert.match(da.errors[0].message,/POSTCONDICION_RESERVAS.*extra 1/);
 assert.equal((await reservations(a.id)).length,0);assert.equal((await deliveries(a.id)).length,0);assert.equal((await eventRow(a.id)).published_at,null);
 // (b) conflicto de identidad preexistente (misma work/sku con otra cantidad): sin ON CONFLICT, falla y revierte.
 const b=await createEvent([work(items.removible)]);
 await owner.query("INSERT INTO stock_reservations(laboratory_id,id,order_id,work_id,sku_id,warehouse_id,quantity,unit,status,source_event_id) VALUES($1,$2,$3,$4,$5,$6,99,'g','faltante',$7)",
  [L,randomUUID(),b.order_id,b.byCategory.removible.work_id,sku['SKU-RESINA'].id,b.content.warehouse_id,b.id]);
 const db=dispatcher([b.id]);assert.equal((await db.tick()).failed,1);assert.match(db.errors[0].message,/duplicate key/);
 assert.deepEqual((await reservations(b.id)).map(x=>x.quantity),['99.0000']);assert.equal((await deliveries(b.id)).length,0);
 assert.equal((await eventRow(b.id)).attempt_count,1);
});
test('CI16 un fallo tras insertar parte de las reservas no deja reservas ni entrega parciales, y persiste su contabilidad',async()=>{
 const ev=await createEvent([work(items.implante)]);   // dos líneas: CoCr y tornillo
 const d=dispatcher([ev.id],{consumers:consumerWith({afterReservation:async({index})=>{if(index===1) throw new Error('fallo sintético tras la primera reserva');}})});
 assert.deepEqual(await d.tick(),{events:1,published:0,failed:1,quarantined:0,delivered:0,skipped:0});
 assert.equal((await reservations(ev.id)).length,0);assert.equal((await deliveries(ev.id)).length,0);
 const row=await eventRow(ev.id);assert.equal(row.published_at,null);assert.equal(row.attempt_count,1);assert.match(row.last_error,/fallo sintético/);assert.ok(row.next_attempt_at>new Date());
});
test('CI17 la contabilidad del fallo se confirma antes de liberar el bloqueo del evento',async()=>{
 const ev=await createEvent([work(items.fija)]);
 const g=gate();
 const d=dispatcher([ev.id],{consumers:consumerWith({afterReservation:async({index})=>{if(index===1){g.reach();await g.opened;throw new Error('fallo sintético bajo bloqueo');}}})});
 const ticking=d.tick();
 await g.arrived;
 const b=await runtime.connect();
 try {
  await b.query('BEGIN');
  await assert.rejects(b.query('SELECT attempt_count FROM business_events WHERE laboratory_id=$1 AND id=$2 FOR UPDATE NOWAIT',[L,ev.id]),e=>e.code==='55P03');
  await b.query('ROLLBACK');await b.query('BEGIN');
  const blocked=b.query('SELECT attempt_count,last_error FROM business_events WHERE laboratory_id=$1 AND id=$2 FOR UPDATE',[L,ev.id]);
  try {await waitFor(async()=>await runtimeWaitingOnLock()>=1,'lector bloqueado por el dispatcher');}
  finally {g.open();}   // revisión 3: liberación garantizada
  const summary=await ticking;assert.equal(summary.failed,1);
  const seen=(await blocked).rows[0];   // se desbloquea con el COMMIT que también llevó el intento
  assert.equal(seen.attempt_count,1);assert.match(seen.last_error,/fallo sintético bajo bloqueo/);
 } finally {await b.query('ROLLBACK');b.release();}
 assert.equal((await reservations(ev.id)).length,0);
});
test('CI18 un evento con backoff futuro no se selecciona; vencido, se procesa',async()=>{
 const ev=await createEvent([work(items.removible)]);
 await owner.query("UPDATE business_events SET next_attempt_at=clock_timestamp()+interval '1 hour' WHERE id=$1",[ev.id]);
 assert.deepEqual(await dispatcher([ev.id]).tick(),{events:0,published:0,failed:0,quarantined:0,delivered:0,skipped:0});
 await owner.query("UPDATE business_events SET next_attempt_at=clock_timestamp()-interval '1 second' WHERE id=$1",[ev.id]);
 assert.equal((await dispatcher([ev.id]).tick()).published,1);
});
test('CI19 reprocesar un evento confirmado no duplica efectos: entrega previa → consumidor omitido; publicado → no seleccionable',async()=>{
 const pre=await createEvent([work(items.removible)]);
 await owner.query("INSERT INTO event_deliveries(laboratory_id,event_id,consumer,outcome) VALUES($1,$2,$3,'{\"status\":\"reserved\",\"simulated\":true}')",[L,pre.id,RESERVATION_CONSUMER]);
 assert.deepEqual(await dispatcher([pre.id]).tick(),{events:1,published:1,failed:0,quarantined:0,delivered:0,skipped:1});
 assert.equal((await reservations(pre.id)).length,0);assert.equal((await deliveries(pre.id)).length,1);
 const ev=await createEvent([work(items.removible)]);
 assert.equal((await dispatcher([ev.id]).tick()).published,1);
 const before=await reservations(ev.id);assert.equal(before.length,1);
 assert.deepEqual(await dispatcher([ev.id]).tick(),{events:0,published:0,failed:0,quarantined:0,delivered:0,skipped:0});
 assert.deepEqual(await reservations(ev.id),before);assert.equal((await deliveries(ev.id)).length,1);
 await assert.rejects(owner.query("INSERT INTO event_deliveries(laboratory_id,event_id,consumer,outcome) VALUES($1,$2,$3,'{}')",[L,ev.id,RESERVATION_CONSUMER]),e=>e.code==='23505');
});
