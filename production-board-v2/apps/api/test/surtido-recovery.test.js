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

test('H3a-H3f e H3i dos actores con la misma clave: cada uno recupera solo su operación; los comprobantes se comparten por event_id con alcance sobre la orden',async()=>{
 const s=await ownSku('10');const l1=await lot(s.skuId,'40');
 const oa=await reserve([s.work()]),ob=await reserve([s.work()]);
 const key=randomUUID();                                                       // MISMA clave para ambos actores
 const ra=await issue(alice,key,{order_id:oa.order_id,warehouse_id:W,lines:[{reservation_id:oa.rs[0].id,lot_id:l1.id,quantity:'3'}]});
 const rb=await issue(bob,key,{order_id:ob.order_id,warehouse_id:W,lines:[{reservation_id:ob.rs[0].id,lot_id:l1.id,quantity:'7'}]});
 assert.equal(ra.statusCode,201,ra.body);assert.equal(rb.statusCode,201,rb.body);  // H3c: ambas válidas
 const rows=(await owner.query("SELECT actor_id,order_id,status FROM operations WHERE laboratory_id=$1 AND operation_id=$2 AND command='surtirMaterial' ORDER BY created_at",[L,key])).rows;
 assert.deepEqual(rows.map(r=>[r.actor_id,r.order_id,r.status]),[[alice.id,oa.order_id,'confirmed'],[bob.id,ob.order_id,'confirmed']]);
 const events=(await owner.query("SELECT id,actor_id,order_id FROM business_events WHERE laboratory_id=$1 AND operation_id=$2 AND type='material_surtido'",[L,key])).rows;
 const ea=events.find(e=>e.actor_id===alice.id),eb=events.find(e=>e.actor_id===bob.id);assert.equal(events.length,2);assert.notEqual(ea.id,eb.id);
 for(let i=0;i<3;i++) {                                                        // H3i: repetido
  const a=await recover(alice,key),b=await recover(bob,key);
  assert.equal(a.statusCode,200,a.body);assert.equal(b.statusCode,200,b.body);
  assert.equal(a.json().status,'confirmed');assert.equal(b.json().status,'confirmed');
  const A=a.json().receipt,B=b.json().receipt;
  assert.deepEqual([A.event_id,A.order_id,A.actor.user_id,A.operation_id,A.lines.map(l=>l.quantity)],[ea.id,oa.order_id,alice.id,key,['3.0000']]);
  assert.deepEqual([B.event_id,B.order_id,B.actor.user_id,B.operation_id,B.lines.map(l=>l.quantity)],[eb.id,ob.order_id,bob.id,key,['7.0000']]);
  assert.ok(!a.body.includes(ob.order_id)&&!a.body.includes(eb.id),'A no ve nada de B');
  assert.ok(!b.body.includes(oa.order_id)&&!b.body.includes(ea.id),'B no ve nada de A');
 }
 // H3e: comprobante compartido por event_id, para quien tiene alcance sobre la orden (también otro actor).
 for(const [reader,event,order,actor,q] of [[bob,ea,oa,alice,'3.0000'],[alice,eb,ob,bob,'7.0000'],[carol,ea,oa,alice,'3.0000'],[carol,eb,ob,bob,'7.0000']]) {
  const r=await receiptByEvent(reader,event.id);assert.equal(r.statusCode,200,r.body);
  const rec=r.json().receipt;assert.deepEqual(Object.keys(r.json()),['receipt']);
  assert.deepEqual([rec.event_id,rec.order_id,rec.actor.user_id,rec.operation_id,rec.lines.map(l=>l.quantity)],[event.id,order.order_id,actor.id,key,[q]]);
  assert.deepEqual(Object.keys(rec).sort(),['actor','dispatch','event_id','issued_at','lab_date','lines','operation_id','order_id','reservations','warehouse']);
 }
 // H3f: sin alcance sobre la orden o sin permiso, rechazo aunque se conozca event_id.
 for(const reader of [outsider,nopermission]) for(const event of [ea,eb]) {
  const r=await receiptByEvent(reader,event.id);assert.equal(r.statusCode,403,r.body);assert.equal(r.json().code,'NO_AUTORIZADO');assert.ok(!r.body.includes(event.id));
 }
 assert.equal((await receiptByEvent(alice,randomUUID())).statusCode,404);
 assert.equal((await receiptByEvent(alice,'no-uuid')).statusCode,400);
 // El listado de cada orden da el event_id correcto.
 const list=(await get(carol,`/api/v1/inventario/ordenes/${oa.order_id}/surtidos`)).json();
 assert.deepEqual(list.items.map(i=>[i.event_id,i.operation_id]),[[ea.id,key]]);
 // Persistido: un movimiento por actor, con su cantidad.
 assert.deepEqual((await owner.query('SELECT actor_id,order_id,(-quantity)::text AS q FROM stock_movements WHERE operation_id=$1 ORDER BY created_at',[key])).rows,[{actor_id:alice.id,order_id:oa.order_id,q:'3.0000'},{actor_id:bob.id,order_id:ob.order_id,q:'7.0000'}]);
});
test('H3g un actor sin operación propia no recibe como confirmada la de otro con la misma clave',async()=>{
 const s=await ownSku('10');const l1=await lot(s.skuId,'40');const o=await reserve([s.work()]);
 const key=randomUUID();
 assert.equal((await issue(alice,key,{order_id:o.order_id,warehouse_id:W,lines:[{reservation_id:o.rs[0].id,lot_id:l1.id,quantity:'2'}]})).statusCode,201);
 for(const reader of [carol,bob,outsider]) for(let i=0;i<2;i++) {
  const r=await recover(reader,key);
  assert.equal(r.statusCode,202,reader.name+': '+r.body);
  assert.deepEqual(r.json(),{status:'unknown',operation_id:key,code:'DESCONOCIDA_O_EN_CURSO'});
  assert.ok(!r.body.includes(o.order_id));
 }
 assert.equal((await recover(nopermission,key)).statusCode,403);
 assert.equal((await recover(alice,key)).json().receipt.order_id,o.order_id);
});
test('H3h rechazo propio y confirmado ajeno con la misma clave no se confunden',async()=>{
 const s=await ownSku('10');const l1=await lot(s.skuId,'40');
 const oa=await reserve([s.work()]),ob=await reserve([s.work()]);
 const key=randomUUID();
 // Bob confirma; Alice, con la misma clave, recibe un rechazo terminal propio (excede el pendiente).
 assert.equal((await issue(bob,key,{order_id:ob.order_id,warehouse_id:W,lines:[{reservation_id:ob.rs[0].id,lot_id:l1.id,quantity:'4'}]})).statusCode,201);
 const rejected=await issue(alice,key,{order_id:oa.order_id,warehouse_id:W,lines:[{reservation_id:oa.rs[0].id,lot_id:l1.id,quantity:'11'}]});
 assert.equal(rejected.statusCode,409,rejected.body);assert.equal(rejected.json().code,'CANTIDAD_EXCEDE_PENDIENTE');
 for(let i=0;i<2;i++) {
  const a=await recover(alice,key);assert.equal(a.statusCode,200,a.body);
  assert.deepEqual([a.json().status,a.json().operation_id,a.json().code],['rejected',key,'CANTIDAD_EXCEDE_PENDIENTE']);
  assert.ok(!a.body.includes(ob.order_id),'el rechazo propio no expone el surtido ajeno');
  const b=await recover(bob,key);assert.equal(b.statusCode,200,b.body);
  assert.deepEqual([b.json().status,b.json().receipt.order_id,b.json().receipt.actor.user_id,b.json().receipt.lines.map(l=>l.quantity)],['confirmed',ob.order_id,bob.id,['4.0000']]);
 }
 assert.equal((await owner.query("SELECT count(*)::int AS n FROM stock_movements WHERE operation_id=$1 AND movement_type='surtido'",[key])).rows[0].n,1);
 assert.equal((await owner.query('SELECT fulfilled::text AS f FROM stock_reservations WHERE id=$1',[oa.rs[0].id])).rows[0].f,'0.0000');
});
