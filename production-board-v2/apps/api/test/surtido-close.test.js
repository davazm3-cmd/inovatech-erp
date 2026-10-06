import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {createApp} from '../src/app.js';
import {createDispatcher} from '../src/dispatcher.js';
import {localConfig,ownerDb} from '../src/config.js';
import {digest,secret} from '../src/security.js';
import {emptyDental} from '../../../shared/dental-model.mjs';
// Fase 3.2 · H3. Identidad completa de operación (laboratorio, actor, clave) en la recuperación y
// comprobante compartido por event_id. PostgreSQL real, base sintética de regresión, fixtures
// propios. Dos actores usan EXACTAMENTE la misma clave de idempotencia, como permite el esquema.
const config=localConfig();
const owner=new pg.Pool(ownerDb(config));
const runtime=new pg.Pool({...config.db,max:6});
const L=config.labId,W=config.defaultWarehouseId;
let app,alice,bob,carol,outsider,nopermission,dentist;
const headers=u=>({cookie:`innovatech_session=${u.token}`,origin:config.origin,'x-csrf-token':u.csrf});
async function makeUser(name,grants,link=true) {
 const id=randomUUID(),token=secret(),csrf=secret();
 await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)',[L,id,name]);
 if(link) await owner.query('INSERT INTO user_dentist_links VALUES($1,$2,$3)',[L,id,dentist]);
 for(const [permission,scope,d] of grants) await owner.query('INSERT INTO user_grants VALUES($1,$2,$3,$4,$5,$6)',[randomUUID(),L,id,permission,scope,d??null]);
 await owner.query("INSERT INTO sessions(token_hash,laboratory_id,user_id,csrf_token,expires_at) VALUES($1,$2,$3,$4,now()+interval '1 hour')",[digest(token),L,id,csrf]);
 return {id,token,csrf,name};
}
async function ownSku(perUnit) {
 const skuId=randomUUID(),itemId=randomUUID(),code='SKU-R-'+skuId.slice(0,8);
 const c=await owner.connect();
 try {
  await c.query('BEGIN');
  await c.query("INSERT INTO skus(laboratory_id,id,code,display_name,unit,synthetic) VALUES($1,$2,$3,'Material fixture recuperación 3.2 · SINTÉTICO','g',true)",[L,skuId,code]);
  await c.query("INSERT INTO catalog_items(laboratory_id,id,category) VALUES($1,$2,'removible')",[L,itemId]);
  await c.query("INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic) VALUES($1,$2,1,'Prótesis total · fixture recuperación 3.2','conjunto_sintetico','dental-v1/total',true)",[L,itemId]);
  await c.query("INSERT INTO recipe_versions(laboratory_id,catalog_item_id,catalog_item_version,recipe_version,reason,synthetic) VALUES($1,$2,1,1,'fixture recuperación 3.2',true)",[L,itemId]);
  await c.query("INSERT INTO recipe_lines(laboratory_id,catalog_item_id,catalog_item_version,recipe_version,line,sku_id,quantity,unit) VALUES($1,$2,1,1,1,$3,$4::numeric,'g')",[L,itemId,skuId,perUnit]);
  await c.query('INSERT INTO recipes(laboratory_id,catalog_item_id,catalog_item_version,current_recipe_version) VALUES($1,$2,1,1)',[L,itemId]);
  await c.query('COMMIT');
 } catch(e) {await c.query('ROLLBACK');throw e;} finally {c.release();}
 return {skuId,code,work:(q='1')=>({client_work_key:randomUUID(),category:'removible',catalog_item_id:itemId,catalog_item_version:'1',quantity:q,unit:'conjunto_sintetico',details_schema_version:'dental-v1/total',details:emptyDental('total')})};
}
async function lot(skuId,quantity) {
 const id=randomUUID(),code='LOTE-R-'+id.slice(0,8);
 await owner.query("INSERT INTO stock_lots(laboratory_id,id,sku_id,code,expires_at) VALUES($1,$2,$3,$4,'2099-12-31')",[L,id,skuId,code]);
 await owner.query("INSERT INTO stock_movements(laboratory_id,id,sku_id,lot_id,warehouse_id,movement_type,quantity,unit,actor_id,reason) VALUES($1,$2,$3,$4,$5,'recepcion',$6::numeric,'g',$7,'fixture recuperación 3.2')",[L,randomUUID(),skuId,id,W,quantity,alice.id]);
 return {id,code};
}
async function reserve(works) {
 const r=await app.inject({method:'POST',url:'/api/v1/orders',headers:{...headers(alice),'idempotency-key':randomUUID()},payload:{header:{patient_reference:'PACIENTE SINTÉTICO RECUPERACIÓN',requesting_dentist_id:dentist,origin_channel:'ensayo'},works}});
 assert.equal(r.statusCode,201,r.body);
 const ev=(await owner.query('SELECT id FROM business_events WHERE laboratory_id=$1 AND order_id=$2',[L,r.json().order_id])).rows[0];
 const errors=[];const d=createDispatcher(runtime,config,{eventIds:[ev.id],batch:1,onError:e=>errors.push(e)});
 assert.equal((await d.tick()).published,1,JSON.stringify(errors.map(e=>e.message)));
 const rs=(await owner.query('SELECT id FROM stock_reservations WHERE source_event_id=$1 ORDER BY id',[ev.id])).rows;
 return {order_id:r.json().order_id,rs};
}
const get=(user,url)=>app.inject({method:'GET',url,headers:headers(user)});
const issue=(user,key,payload)=>app.inject({method:'POST',url:'/api/v1/inventario/surtidos',headers:{...headers(user),'idempotency-key':key},payload:{contract_version:'1',...payload}});
const recover=(user,key)=>get(user,`/api/v1/inventario/surtidos/${key}`);
const receiptByEvent=(user,eventId)=>get(user,`/api/v1/inventario/comprobantes/${eventId}`);

before(async()=>{
 app=await createApp(config);
 dentist=(await owner.query('SELECT id FROM dentists ORDER BY id LIMIT 1')).rows[0].id;
 const second=(await owner.query('SELECT id FROM dentists ORDER BY id OFFSET 1 LIMIT 1')).rows[0].id;
 alice=await makeUser('ALMACENISTA A RECUPERACIÓN 3.2',[['ordenes.crear','solicitante_vinculado'],['inventario.surtir','laboratorio']]);
 bob=await makeUser('ALMACENISTA B RECUPERACIÓN 3.2',[['inventario.surtir','laboratorio']]);
 carol=await makeUser('ALMACENISTA C RECUPERACIÓN 3.2',[['inventario.surtir','laboratorio']]);
 outsider=await makeUser('ALMACENISTA OTRO DENTISTA RECUPERACIÓN 3.2',[['inventario.surtir','dentista',second]],false);
 nopermission=await makeUser('CAPTURISTA RECUPERACIÓN 3.2',[['ordenes.crear','solicitante_vinculado']]);
});
after(async()=>{await app?.close();await owner.end();await runtime.end();});

const closeKey=(user,key,orderId)=>app.inject({method:'POST',url:`/api/v1/inventario/surtidos/${key}/cerrar`,headers:headers(user),payload:{contract_version:'1',order_id:orderId,reason:'Solicitud perdida; cerrar clave antes de volver a capturar'}});

test('C01 cierre persistente sin payload: replay del cierre y petición tardía no surten; otro actor conserva su clave',async()=>{
 const s=await ownSku('10'),l=await lot(s.skuId,'40'),o=await reserve([s.work()]),key=randomUUID();
 const closed=await closeKey(alice,key,o.order_id);
 assert.equal(closed.statusCode,200,closed.body);assert.equal(closed.json().status,'closed');
 assert.deepEqual((await closeKey(alice,key,o.order_id)).json(),closed.json());
 assert.equal((await recover(alice,key)).json().status,'closed');
 const payload={order_id:o.order_id,warehouse_id:W,lines:[{reservation_id:o.rs[0].id,lot_id:l.id,quantity:'3'}]};
 const late=await issue(alice,key,payload);assert.equal(late.statusCode,409,late.body);assert.equal(late.json().code,'OPERACION_CERRADA');
 assert.equal((await owner.query('SELECT count(*)::int n FROM stock_movements WHERE actor_id=$1 AND operation_id=$2',[alice.id,key])).rows[0].n,0);
 assert.equal((await owner.query('SELECT count(*)::int n FROM operations WHERE actor_id=$1 AND operation_id=$2',[alice.id,key])).rows[0].n,0);
 assert.equal((await issue(bob,key,payload)).statusCode,201);
 const c=await runtime.connect();
 try {
  await c.query('BEGIN');
  await assert.rejects(c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash) VALUES($1,$2,$3,'surtirMaterial','direct-synthetic')",[L,alice.id,key]),e=>e.code==='P0C01');
 } finally {await c.query('ROLLBACK');c.release();}
 await assert.rejects(runtime.query('DELETE FROM surtido_intent_closures WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3',[L,alice.id,key]));
});

test('C02 cierre no cancela un surtido confirmado ni cambia un rechazo terminal; exige sesión, CSRF y alcance',async()=>{
 const s=await ownSku('10'),l=await lot(s.skuId,'40'),o=await reserve([s.work()]),key=randomUUID();
 const payload={order_id:o.order_id,warehouse_id:W,lines:[{reservation_id:o.rs[0].id,lot_id:l.id,quantity:'3'}]};
 assert.equal((await issue(alice,key,payload)).statusCode,201);
 const existing=await closeKey(alice,key,o.order_id);assert.equal(existing.statusCode,200,existing.body);assert.equal(existing.json().status,'confirmed');
 assert.equal((await owner.query('SELECT count(*)::int n FROM surtido_intent_closures WHERE actor_id=$1 AND operation_id=$2',[alice.id,key])).rows[0].n,0);
 const rejectedKey=randomUUID();await issue(alice,rejectedKey,{...payload,lines:[{...payload.lines[0],quantity:'11'}]});
 assert.equal((await closeKey(alice,rejectedKey,o.order_id)).json().status,'rejected');
 for(const who of [outsider,nopermission]) assert.equal((await closeKey(who,randomUUID(),o.order_id)).statusCode,403);
 const noCsrf=await app.inject({method:'POST',url:`/api/v1/inventario/surtidos/${randomUUID()}/cerrar`,headers:{cookie:headers(alice).cookie},payload:{contract_version:'1',order_id:o.order_id,reason:'ensayo'}});
 assert.equal(noCsrf.statusCode,403);
});

test('C03 un surtido en curso gana: el cierre espera su clave y recupera confirmado tras el COMMIT',async()=>{
 const s=await ownSku('10'),l=await lot(s.skuId,'40'),o=await reserve([s.work()]),key=randomUUID();
 let release,entered;const gate=new Promise(r=>release=r),arrived=new Promise(r=>entered=r);let pid;
 const a=await createApp(config,{afterMovement:async({client})=>{pid=(await client.query('SELECT pg_backend_pid() pid')).rows[0].pid;entered();await gate;}});
 let issuing,closing;const deadline=setTimeout(()=>release(),4000);
 try {
  issuing=a.inject({method:'POST',url:'/api/v1/inventario/surtidos',headers:{...headers(alice),'idempotency-key':key},payload:{contract_version:'1',order_id:o.order_id,warehouse_id:W,lines:[{reservation_id:o.rs[0].id,lot_id:l.id,quantity:'3'}]}});
  await Promise.race([arrived,new Promise((_,reject)=>setTimeout(()=>reject(new Error('no llegó al movimiento')),3000))]);
  closing=closeKey(alice,key,o.order_id);const start=Date.now();
  while(!(await owner.query("SELECT 1 FROM pg_stat_activity WHERE usename='innovatech_api' AND pg_blocking_pids(pid) @> ARRAY[$1::int]",[pid])).rowCount) {
   if(Date.now()-start>2500) throw new Error('el cierre no esperó la clave en curso');await new Promise(r=>setTimeout(r,20));
  }
  release();const [posted,closed]=await Promise.all([issuing,closing]);assert.equal(posted.statusCode,201,posted.body);assert.equal(closed.json().status,'confirmed',closed.body);
 } finally {clearTimeout(deadline);release();await Promise.allSettled([issuing,closing]);await a.close();}
 assert.equal((await owner.query('SELECT count(*)::int n FROM stock_movements WHERE actor_id=$1 AND operation_id=$2',[alice.id,key])).rows[0].n,1);
});

test('C04 el cierre gana bajo solapamiento: el POST espera al cierre y luego se rechaza sin movimientos',async()=>{
 const s=await ownSku('10'),l=await lot(s.skuId,'40'),o=await reserve([s.work()]),key=randomUUID();
 const c=await runtime.connect();let posting;
 try {
  await c.query('BEGIN');const pid=(await c.query('SELECT pg_backend_pid() pid')).rows[0].pid;
  await c.query("INSERT INTO surtido_intent_closures(laboratory_id,actor_id,operation_id,order_id,reason) VALUES($1,$2,$3,$4,'carrera sintética cierre primero')",[L,alice.id,key,o.order_id]);
  posting=issue(alice,key,{order_id:o.order_id,warehouse_id:W,lines:[{reservation_id:o.rs[0].id,lot_id:l.id,quantity:'3'}]});
  const start=Date.now();
  while(!(await owner.query("SELECT 1 FROM pg_stat_activity WHERE usename='innovatech_api' AND pg_blocking_pids(pid) @> ARRAY[$1::int]",[pid])).rowCount) {
   if(Date.now()-start>2500) throw new Error('el POST no esperó al cierre');await new Promise(r=>setTimeout(r,20));
  }
  await c.query('COMMIT');const r=await posting;assert.equal(r.statusCode,409,r.body);assert.equal(r.json().code,'OPERACION_CERRADA');
 } finally {await c.query('ROLLBACK');c.release();await Promise.allSettled([posting]);}
 assert.equal((await owner.query('SELECT count(*)::int n FROM stock_movements WHERE actor_id=$1 AND operation_id=$2',[alice.id,key])).rows[0].n,0);
});
