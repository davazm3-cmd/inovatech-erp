import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {createApp} from '../src/app.js';
import {createDispatcher} from '../src/dispatcher.js';
import {localConfig,ownerDb} from '../src/config.js';
import {digest,secret} from '../src/security.js';
import {emptyDental} from '../../../shared/dental-model.mjs';
// Fase 3.2 · consultas del flujo de surtido sobre PostgreSQL REAL (base sintética de regresión).
// Fixtures propios y deterministas: SKU, variante, receta y lotes con fecha explícita por prueba.
// Cada prueba comprueba contenido y alcance, no solo el código HTTP.
const config=localConfig();
const owner=new pg.Pool(ownerDb(config));
const runtime=new pg.Pool({...config.db,max:6});
const L=config.labId,W=config.defaultWarehouseId;
let app,wh,plain,other,dentist;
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
 const skuId=randomUUID(),itemId=randomUUID(),code='SKU-Q-'+skuId.slice(0,8);
 const c=await owner.connect();
 try {
  await c.query('BEGIN');
  await c.query("INSERT INTO skus(laboratory_id,id,code,display_name,unit,synthetic) VALUES($1,$2,$3,'Material fixture consultas 3.2 · SINTÉTICO','g',true)",[L,skuId,code]);
  await c.query("INSERT INTO catalog_items(laboratory_id,id,category) VALUES($1,$2,'removible')",[L,itemId]);
  await c.query("INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic) VALUES($1,$2,1,'Prótesis total · fixture consultas 3.2','conjunto_sintetico','dental-v1/total',true)",[L,itemId]);
  await c.query("INSERT INTO recipe_versions(laboratory_id,catalog_item_id,catalog_item_version,recipe_version,reason,synthetic) VALUES($1,$2,1,1,'fixture consultas 3.2',true)",[L,itemId]);
  await c.query("INSERT INTO recipe_lines(laboratory_id,catalog_item_id,catalog_item_version,recipe_version,line,sku_id,quantity,unit) VALUES($1,$2,1,1,1,$3,$4::numeric,'g')",[L,itemId,skuId,perUnit]);
  await c.query('INSERT INTO recipes(laboratory_id,catalog_item_id,catalog_item_version,current_recipe_version) VALUES($1,$2,1,1)',[L,itemId]);
  await c.query('COMMIT');
 } catch(e) {await c.query('ROLLBACK');throw e;} finally {c.release();}
 return {skuId,code,work:(q='1')=>({client_work_key:randomUUID(),category:'removible',catalog_item_id:itemId,catalog_item_version:'1',quantity:q,unit:'conjunto_sintetico',details_schema_version:'dental-v1/total',details:emptyDental('total')})};
}
async function lot(skuId,quantity,expiresAt='2099-12-31') {
 const id=randomUUID(),code='LOTE-Q-'+id.slice(0,8);
 await owner.query('INSERT INTO stock_lots(laboratory_id,id,sku_id,code,expires_at) VALUES($1,$2,$3,$4,$5::date)',[L,id,skuId,code,expiresAt]);
 if(quantity) await owner.query("INSERT INTO stock_movements(laboratory_id,id,sku_id,lot_id,warehouse_id,movement_type,quantity,unit,actor_id,reason) VALUES($1,$2,$3,$4,$5,'recepcion',$6::numeric,'g',$7,'fixture consultas 3.2')",[L,randomUUID(),skuId,id,W,quantity,wh.id]);
 return {id,code};
}
async function reserve(works) {
 const r=await app.inject({method:'POST',url:'/api/v1/orders',headers:{...headers(wh),'idempotency-key':randomUUID()},payload:{header:{patient_reference:'PACIENTE SINTÉTICO CONSULTAS',requesting_dentist_id:dentist,origin_channel:'ensayo'},works}});
 assert.equal(r.statusCode,201,r.body);
 const ev=(await owner.query('SELECT id FROM business_events WHERE laboratory_id=$1 AND order_id=$2',[L,r.json().order_id])).rows[0];
 const errors=[];const d=createDispatcher(runtime,config,{eventIds:[ev.id],batch:1,onError:e=>errors.push(e)});
 assert.equal((await d.tick()).published,1,JSON.stringify(errors.map(e=>e.message)));
 const rs=(await owner.query('SELECT r.id,r.work_id,r.sku_id,r.status,w.position FROM stock_reservations r JOIN works w ON (w.laboratory_id,w.id)=(r.laboratory_id,r.work_id) WHERE r.source_event_id=$1 ORDER BY w.position',[ev.id])).rows;
 return {order_id:r.json().order_id,rs};
}
const get=(user,url)=>app.inject({method:'GET',url,headers:user?headers(user):{}});
const issue=(user,key,payload)=>app.inject({method:'POST',url:'/api/v1/inventario/surtidos',headers:{...headers(user),'idempotency-key':key},payload:{contract_version:'1',...payload}});
const isText=v=>typeof v==='string'&&/^(0|[1-9][0-9]*)(\.[0-9]+)?$/.test(v);

before(async()=>{
 app=await createApp(config);
 dentist=(await owner.query('SELECT id FROM dentists ORDER BY id LIMIT 1')).rows[0].id;
 const second=(await owner.query('SELECT id FROM dentists ORDER BY id OFFSET 1 LIMIT 1')).rows[0].id;
 wh=await makeUser('ALMACENISTA CONSULTAS 3.2',[['ordenes.crear','solicitante_vinculado'],['inventario.surtir','laboratorio']]);
 plain=await makeUser('CAPTURISTA CONSULTAS 3.2',[['ordenes.crear','solicitante_vinculado'],['ordenes.leer','solicitante_vinculado']]);
 other=await makeUser('ALMACENISTA OTRO DENTISTA 3.2',[['inventario.surtir','dentista',second]],false);
});
after(async()=>{await app?.close();await owner.end();await runtime.end();});

test('A01 y A05 el autorizado consulta las reservas de una orden de su alcance; cantidades como texto según contrato',async()=>{
 const {skuId,code,work}=await ownSku('10');await lot(skuId,'25');
 const o=await reserve([work(),work('2')]);          // 10 (reservada: 10 ≤ 25) y 20 (faltante: 20 > 15)
 const r=await get(wh,`/api/v1/inventario/ordenes/${o.order_id}/reservas`);
 assert.equal(r.statusCode,200,r.body);const body=r.json();
 assert.deepEqual(Object.keys(body).sort(),['evaluated_at','lab_date','order_id','reservations','timezone']);
 assert.equal(body.order_id,o.order_id);assert.equal(body.timezone,'America/Mexico_City');assert.match(body.lab_date,/^\d{4}-\d{2}-\d{2}$/);assert.ok(!Number.isNaN(Date.parse(body.evaluated_at)));
 assert.deepEqual(body.reservations.map(x=>({...x,warehouse_name:undefined})),[
  {reservation_id:o.rs[0].id,work_id:o.rs[0].work_id,work_position:1,sku_id:skuId,sku_code:code,sku_name:'Material fixture consultas 3.2 · SINTÉTICO',unit:'g',warehouse_id:W,warehouse_code:'ALMACEN-PRINCIPAL',warehouse_name:undefined,quantity:'10.0000',fulfilled:'0.0000',pending:'10.0000',status:'reservada'},
  {reservation_id:o.rs[1].id,work_id:o.rs[1].work_id,work_position:2,sku_id:skuId,sku_code:code,sku_name:'Material fixture consultas 3.2 · SINTÉTICO',unit:'g',warehouse_id:W,warehouse_code:'ALMACEN-PRINCIPAL',warehouse_name:undefined,quantity:'20.0000',fulfilled:'0.0000',pending:'20.0000',status:'faltante'}]);
 for(const x of body.reservations) for(const k of ['quantity','fulfilled','pending']) assert.ok(isText(x[k]),k);
 // Sin datos internos: ni sesión, ni operaciones, ni auditoría.
 assert.ok(!/csrf|token_hash|request_hash|last_error|attempt_count/.test(r.body));
});
test('A02 y A03 sin permiso, con alcance de otro dentista o sin sesión no se accede a ninguna consulta',async()=>{
 const {skuId,work}=await ownSku('10');await lot(skuId,'25');const o=await reserve([work()]);
 const key=randomUUID();assert.equal((await issue(wh,key,{order_id:o.order_id,warehouse_id:W,lines:[{reservation_id:o.rs[0].id,lot_id:(await lot(skuId,'5')).id,quantity:'1'}]})).statusCode,201);
 const eventId=(await owner.query("SELECT id FROM business_events WHERE operation_id=$1 AND type='material_surtido'",[key])).rows[0].id;
 const urls=[`/api/v1/inventario/ordenes/${o.order_id}/reservas`,`/api/v1/inventario/ordenes/${o.order_id}/lotes?sku_id=${skuId}&warehouse_id=${W}`,`/api/v1/inventario/ordenes/${o.order_id}/surtidos`,`/api/v1/inventario/comprobantes/${eventId}`];
 for(const url of urls) {
  for(const user of [plain,other]) {const r=await get(user,url);assert.equal(r.statusCode,403,url+' '+r.body);assert.equal(r.json().code,'NO_AUTORIZADO');assert.ok(!r.body.includes(skuId));}
  assert.equal((await get(null,url)).statusCode,401,url);
  assert.equal((await get(wh,url)).statusCode,200,url);
 }
 // Recuperación (Fase 3.2 H3): identidad completa. Sin permiso, 403; con permiso pero sin operación
 // propia con esa clave, unknown sin revelar nada del surtido ajeno; el emisor la recupera.
 const recovery=`/api/v1/inventario/surtidos/${key}`;
 assert.equal((await get(plain,recovery)).statusCode,403);assert.equal((await get(null,recovery)).statusCode,401);
 const foreign=await get(other,recovery);assert.equal(foreign.statusCode,202);assert.deepEqual(foreign.json(),{status:'unknown',operation_id:key,code:'DESCONOCIDA_O_EN_CURSO'});
 assert.equal((await get(wh,recovery)).json().receipt.event_id,eventId);
 // Sin el permiso no se revela si la orden existe: mismo 403 para una orden inexistente.
 assert.equal((await get(plain,`/api/v1/inventario/ordenes/${randomUUID()}/reservas`)).statusCode,403);
 assert.equal((await get(wh,`/api/v1/inventario/ordenes/${randomUUID()}/reservas`)).statusCode,404);
});
test('A04 identificadores incompatibles o mal formados se rechazan',async()=>{
 const a=await ownSku('10'),b=await ownSku('10');await lot(a.skuId,'25');await lot(b.skuId,'25');
 const o=await reserve([a.work()]);
 const otherWarehouse=randomUUID();
 for(const [name,url,status,code] of [
  ['SKU de otra orden',`/api/v1/inventario/ordenes/${o.order_id}/lotes?sku_id=${b.skuId}&warehouse_id=${W}`,422,'SURTIDO_INCONSISTENTE'],
  ['almacén ajeno a la reserva',`/api/v1/inventario/ordenes/${o.order_id}/lotes?sku_id=${a.skuId}&warehouse_id=${otherWarehouse}`,422,'SURTIDO_INCONSISTENTE'],
  ['sku_id mal formado',`/api/v1/inventario/ordenes/${o.order_id}/lotes?sku_id=x&warehouse_id=${W}`,400,'DATOS_INVALIDOS'],
  ['filtro desconocido',`/api/v1/inventario/ordenes/${o.order_id}/lotes?sku_id=${a.skuId}&warehouse_id=${W}&laboratory_id=${randomUUID()}`,400,'DATOS_INVALIDOS'],
  ['orden mal formada','/api/v1/inventario/ordenes/no-uuid/reservas',400,'DATOS_INVALIDOS'],
  ['límite fuera de rango',`/api/v1/inventario/ordenes/${o.order_id}/surtidos?limit=500`,400,'DATOS_INVALIDOS'],
  ['cursor inválido',`/api/v1/inventario/ordenes/${o.order_id}/surtidos?cursor=abc`,400,'DATOS_INVALIDOS'],
  ['operación mal formada','/api/v1/inventario/surtidos/no-uuid',400,'DATOS_INVALIDOS'],
 ]) {const r=await get(wh,url);assert.equal(r.statusCode,status,name+': '+r.body);assert.equal(r.json().code,code,name);}
});
test('A06 lotes vigentes, vencidos y sin fecha con elegibilidad correcta; E, C y L una sola vez por clave',async()=>{
 const {skuId,code,work}=await ownSku('10');
 const good=await lot(skuId,'25','2099-12-31'),old=await lot(skuId,'7','2020-01-01'),nodate=await lot(skuId,'3',null),empty=await lot(skuId,null,'2098-01-01');
 const o=await reserve([work()]);                      // E=25 (solo el vigente), reservada 10 → C=10, L=15
 const r=await get(wh,`/api/v1/inventario/ordenes/${o.order_id}/lotes?sku_id=${skuId}&warehouse_id=${W}`);
 assert.equal(r.statusCode,200,r.body);const body=r.json();
 assert.deepEqual(body.key,{warehouse_id:W,sku_id:skuId,sku_code:code,sku_name:'Material fixture consultas 3.2 · SINTÉTICO',unit:'g',usable:'25.0000',committed:'10.0000',free:'15.0000'});
 assert.equal(body.timezone,'America/Mexico_City');
 const by=Object.fromEntries(body.lots.map(l=>[l.lot_id,l]));
 assert.deepEqual(by[good.id],{lot_id:good.id,code:good.code,expires_at:'2099-12-31',on_hand:'25.0000',eligible:true,ineligible_reason:null});
 assert.deepEqual(by[old.id],{lot_id:old.id,code:old.code,expires_at:'2020-01-01',on_hand:'7.0000',eligible:false,ineligible_reason:'vencido el 2020-01-01'});
 assert.deepEqual(by[nodate.id],{lot_id:nodate.id,code:nodate.code,expires_at:null,on_hand:'3.0000',eligible:false,ineligible_reason:'sin fecha de vencimiento'});
 assert.deepEqual(by[empty.id],{lot_id:empty.id,code:empty.code,expires_at:'2098-01-01',on_hand:'0',eligible:true,ineligible_reason:null});
 assert.equal(body.lots.length,4);
 // Ningún lote repite L ni lleva disponibilidad propia.
 for(const l of body.lots) assert.deepEqual(Object.keys(l).sort(),['code','eligible','expires_at','ineligible_reason','lot_id','on_hand']);
});
test('A07, A08 y A09 el comprobante coincide con movimientos y evento persistidos, no cambia con surtidos posteriores y no depende de published_at',async()=>{
 const {skuId,code,work}=await ownSku('10');const l1=await lot(skuId,'6'),l2=await lot(skuId,'20');
 const o=await reserve([work()]);const rid=o.rs[0].id;
 const key=randomUUID();
 assert.equal((await issue(wh,key,{order_id:o.order_id,warehouse_id:W,lines:[{reservation_id:rid,lot_id:l1.id,quantity:'2.5'},{reservation_id:rid,lot_id:l2.id,quantity:'1.25'}]})).statusCode,201);
 const first=await get(wh,`/api/v1/inventario/surtidos/${key}`);assert.equal(first.statusCode,200,first.body);
 const receipt=first.json().receipt;assert.equal(first.json().status,'confirmed');
 // Contra lo persistido.
 const movements=(await owner.query('SELECT id,lot_id,(-quantity)::text AS q,unit,work_id,order_id,actor_id FROM stock_movements WHERE operation_id=$1 ORDER BY id',[key])).rows;
 const event=(await owner.query("SELECT * FROM business_events WHERE operation_id=$1 AND type='material_surtido'",[key])).rows[0];
 assert.equal(event.published_at,null);assert.equal(receipt.dispatch.published,false);           // A09: diferido y consultable
 assert.equal(receipt.event_id,event.id);assert.equal(receipt.operation_id,key);assert.equal(receipt.order_id,o.order_id);
 assert.equal(new Date(receipt.issued_at).toISOString(),event.created_at.toISOString());assert.equal(receipt.lab_date,event.content.lab_date);
 assert.deepEqual(receipt.actor,{user_id:wh.id,display_name:wh.name});
 assert.deepEqual(receipt.warehouse,{warehouse_id:W,code:'ALMACEN-PRINCIPAL',display_name:receipt.warehouse.display_name});
 assert.deepEqual(receipt.lines.map(l=>[l.movement_id,l.lot_id,l.quantity,l.unit,l.work_id]).sort(),movements.map(m=>[m.id,m.lot_id,m.q,m.unit,m.work_id]).sort());
 assert.deepEqual(receipt.lines.map(l=>[l.lot_code,l.quantity,l.sku_code,l.reservation_id,l.lot_expires_at,l.work_position]).sort(),[[l1.code,'2.5000',code,rid,'2099-12-31',1],[l2.code,'1.2500',code,rid,'2099-12-31',1]].sort());
 assert.deepEqual(receipt.reservations,[{reservation_id:rid,work_id:o.rs[0].work_id,sku_id:skuId,sku_code:code,sku_name:'Material fixture consultas 3.2 · SINTÉTICO',unit:'g',issued:'3.7500',fulfilled_after:'3.7500',quantity:'10.0000',status_after:'reservada'}]);
 assert.deepEqual(event.content.lines.map(l=>l.movement_id).sort(),movements.map(m=>m.id).sort());
 // DTO explícito: sin datos internos de la operación ni del outbox.
 assert.deepEqual(Object.keys(receipt).sort(),['actor','dispatch','event_id','issued_at','lab_date','lines','operation_id','order_id','reservations','warehouse']);
 assert.ok(!/request_hash|attempt_count|last_error|csrf|synthetic/.test(first.body));
 // A08: un surtido posterior no altera el comprobante anterior.
 const key2=randomUUID();
 assert.equal((await issue(wh,key2,{order_id:o.order_id,warehouse_id:W,lines:[{reservation_id:rid,lot_id:l2.id,quantity:'6.25'}]})).statusCode,201);
 assert.equal((await owner.query('SELECT fulfilled::text AS f,status FROM stock_reservations WHERE id=$1',[rid])).rows[0].f,'10.0000');
 const again=await get(wh,`/api/v1/inventario/surtidos/${key}`);assert.deepEqual(again.json().receipt,receipt);
 const second=(await get(wh,`/api/v1/inventario/surtidos/${key2}`)).json().receipt;
 assert.deepEqual(second.reservations.map(r=>[r.issued,r.fulfilled_after,r.status_after]),[['6.2500','10.0000','surtida']]);
 // Rechazo terminal y operación desconocida: mismo vocabulario que la recuperación existente.
 const rejectedKey=randomUUID();
 assert.equal((await issue(wh,rejectedKey,{order_id:o.order_id,warehouse_id:W,lines:[{reservation_id:rid,lot_id:l2.id,quantity:'1'}]})).statusCode,409);
 const rejected=await get(wh,`/api/v1/inventario/surtidos/${rejectedKey}`);assert.equal(rejected.statusCode,200);
 assert.deepEqual(rejected.json(),{status:'rejected',operation_id:rejectedKey,code:'RESERVA_NO_SURTIBLE',message:rejected.json().message});
 const unknown=await get(wh,`/api/v1/inventario/surtidos/${randomUUID()}`);assert.equal(unknown.statusCode,202);assert.equal(unknown.json().status,'unknown');
});
test('A10 el listado de comprobantes pagina con orden estable del más reciente al más antiguo',async()=>{
 const {skuId,work}=await ownSku('10');const l1=await lot(skuId,'50');
 const o=await reserve([work()]);const keys=[];
 for(const q of ['1','2','3']) {const k=randomUUID();keys.push(k);assert.equal((await issue(wh,k,{order_id:o.order_id,warehouse_id:W,lines:[{reservation_id:o.rs[0].id,lot_id:l1.id,quantity:q}]})).statusCode,201);}
 const seen=[];let cursor=null,pages=0;
 do {
  const r=await get(wh,`/api/v1/inventario/ordenes/${o.order_id}/surtidos?limit=2${cursor?`&cursor=${cursor}`:''}`);assert.equal(r.statusCode,200,r.body);
  const page=r.json();assert.ok(page.items.length<=2);seen.push(...page.items);cursor=page.next_cursor;assert.ok(++pages<=3);
 } while(cursor);
 assert.deepEqual(seen.map(i=>i.operation_id),[...keys].reverse());
 assert.deepEqual(Object.keys(seen[0]).sort(),['actor_name','event_id','issued_at','lines','operation_id']);
 assert.equal(seen[0].actor_name,wh.name);assert.equal(seen[0].lines,1);
 const all=(await get(wh,`/api/v1/inventario/ordenes/${o.order_id}/surtidos`)).json();assert.equal(all.items.length,3);assert.equal(all.next_cursor,null);
});
