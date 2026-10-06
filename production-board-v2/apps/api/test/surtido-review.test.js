import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {createApp} from '../src/app.js';
import {createDispatcher,defaultConsumers} from '../src/dispatcher.js';
import {localConfig,ownerDb} from '../src/config.js';
import {digest,secret} from '../src/security.js';
import {emptyDental} from '../../../shared/dental-model.mjs';
// Revisión de la Fase 3.1 · H2 (tipo conocido sin consumidor), H3 (almacén de reserva contra el
// snapshot de origen) y H4 (estados deterministas). PostgreSQL real, base sintética de regresión,
// fixtures propios: SKU, catálogo dental y lotes creados por la prueba; nada compartido se altera.
const config=localConfig();
const owner=new pg.Pool(ownerDb(config));
const runtime=new pg.Pool({...config.db,max:6});
const L=config.labId,W=config.defaultWarehouseId;
let app,wh,dentist,items,sku;
const headers=u=>({cookie:`innovatech_session=${u.token}`,origin:config.origin,'x-csrf-token':u.csrf});
async function makeUser(name,grants) {
 const id=randomUUID(),token=secret(),csrf=secret();
 await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)',[L,id,name]);
 await owner.query('INSERT INTO user_dentist_links VALUES($1,$2,$3)',[L,id,dentist]);
 for(const [permission,scope] of grants) await owner.query('INSERT INTO user_grants VALUES($1,$2,$3,$4,$5,null)',[randomUUID(),L,id,permission,scope]);
 await owner.query("INSERT INTO sessions(token_hash,laboratory_id,user_id,csrf_token,expires_at) VALUES($1,$2,$3,$4,now()+interval '1 hour')",[digest(token),L,id,csrf]);
 return {id,token,csrf};
}
const work=(item,quantity='1',details={})=>({client_work_key:randomUUID(),category:item.category,catalog_item_id:item.catalog_item_id,catalog_item_version:item.catalog_item_version,quantity,unit:item.unit,details_schema_version:item.details_schema_version,details});
async function createOrder(works) {
 const r=await app.inject({method:'POST',url:'/api/v1/orders',headers:{...headers(wh),'idempotency-key':randomUUID()},payload:{header:{patient_reference:'PACIENTE SINTÉTICO REV 3.1',requesting_dentist_id:dentist,origin_channel:'ensayo'},works}});
 assert.equal(r.statusCode,201,r.body);
 const ev=(await owner.query('SELECT * FROM business_events WHERE laboratory_id=$1 AND order_id=$2',[L,r.json().order_id])).rows[0];
 return {order_id:r.json().order_id,event:ev};
}
async function reserve(works) {
 const o=await createOrder(works);
 const errors=[];const d=createDispatcher(runtime,config,{eventIds:[o.event.id],batch:1,onError:e=>errors.push(e)});
 assert.equal((await d.tick()).published,1,JSON.stringify(errors.map(e=>e.message)));
 const rows=(await owner.query('SELECT r.*,r.quantity::text AS quantity,r.fulfilled::text AS fulfilled FROM stock_reservations r WHERE r.source_event_id=$1 ORDER BY r.id',[o.event.id])).rows;
 return {...o,reservations:rows};
}
async function newLot(skuId,unit,quantity,expiresAt='2099-12-31') {   // fecha explícita: regla H1-C
 const id=randomUUID();
 await owner.query('INSERT INTO stock_lots(laboratory_id,id,sku_id,code,expires_at) VALUES($1,$2,$3,$4,$5::date)',[L,id,skuId,'LOTE-REV-'+id.slice(0,8),expiresAt]);
 if(quantity) await owner.query("INSERT INTO stock_movements(laboratory_id,id,sku_id,lot_id,warehouse_id,movement_type,quantity,unit,actor_id,reason) VALUES($1,$2,$3,$4,$5,'recepcion',$6::numeric,$7,$8,'fixture rev 3.1')",[L,randomUUID(),skuId,id,W,quantity,unit,wh.id]);
 return id;
}
const issue=(key,payload)=>app.inject({method:'POST',url:'/api/v1/inventario/surtidos',headers:{...headers(wh),'idempotency-key':key},payload:{contract_version:'1',...payload}});
const eventRow=async id=>(await owner.query('SELECT * FROM business_events WHERE laboratory_id=$1 AND id=$2',[L,id])).rows[0];
const snapshotState=async(reservationIds,lots)=>({
 movements:(await owner.query('SELECT count(*)::int AS n FROM stock_movements WHERE laboratory_id=$1 AND lot_id=ANY($2::uuid[])',[L,lots])).rows[0].n,
 balances:(await owner.query('SELECT lot_id,on_hand::text AS on_hand FROM stock_balances WHERE laboratory_id=$1 AND lot_id=ANY($2::uuid[]) ORDER BY lot_id',[L,lots])).rows,
 reservations:(await owner.query('SELECT id,fulfilled::text AS fulfilled,status FROM stock_reservations WHERE laboratory_id=$1 AND id=ANY($2::uuid[]) ORDER BY id',[L,reservationIds])).rows,
 surtidos:(await owner.query("SELECT count(*)::int AS n FROM business_events WHERE laboratory_id=$1 AND type='material_surtido' AND order_id=ANY(SELECT order_id FROM stock_reservations WHERE id=ANY($2::uuid[]))",[L,reservationIds])).rows[0].n,
});
// Fixture determinista: SKU propio, variante dental propia (fuera del filtro synthetic-v1 que
// cuenta capture.test.js) y receta propia. La disponibilidad del SKU depende solo de esta prueba.
async function ownSku(perUnit) {
 const skuId=randomUUID(),itemId=randomUUID();
 const c=await owner.connect();
 try {
  await c.query('BEGIN');
  await c.query("INSERT INTO skus(laboratory_id,id,code,display_name,unit,synthetic) VALUES($1,$2,$3,'Material fixture REV 3.1 · SINTÉTICO','g',true)",[L,skuId,'SKU-REV-'+skuId.slice(0,8)]);
  await c.query("INSERT INTO catalog_items(laboratory_id,id,category) VALUES($1,$2,'removible')",[L,itemId]);
  await c.query("INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic) VALUES($1,$2,1,'Prótesis total · fixture REV 3.1','conjunto_sintetico','dental-v1/total',true)",[L,itemId]);
  await c.query("INSERT INTO recipe_versions(laboratory_id,catalog_item_id,catalog_item_version,recipe_version,reason,synthetic) VALUES($1,$2,1,1,'fixture REV 3.1',true)",[L,itemId]);
  await c.query("INSERT INTO recipe_lines(laboratory_id,catalog_item_id,catalog_item_version,recipe_version,line,sku_id,quantity,unit) VALUES($1,$2,1,1,1,$3,$4::numeric,'g')",[L,itemId,skuId,perUnit]);
  await c.query('INSERT INTO recipes(laboratory_id,catalog_item_id,catalog_item_version,current_recipe_version) VALUES($1,$2,1,1)',[L,itemId]);
  await c.query('COMMIT');
 } catch(e) {await c.query('ROLLBACK');throw e;} finally {c.release();}
 const item={category:'removible',catalog_item_id:itemId,catalog_item_version:'1',unit:'conjunto_sintetico',details_schema_version:'dental-v1/total'};
 return {skuId,item,dentalWork:(q='1')=>work(item,q,emptyDental('total'))};
}
before(async()=>{
 app=await createApp(config);
 dentist=(await owner.query('SELECT id FROM dentists ORDER BY id LIMIT 1')).rows[0].id;
 wh=await makeUser('ALMACENISTA REV 3.1',[['ordenes.crear','solicitante_vinculado'],['inventario.surtir','laboratorio']]);
 const catalog=(await app.inject({url:'/api/v1/alta/catalogo',headers:headers(wh)})).json().items.filter(i=>i.details_schema_version==='synthetic-v1');
 items=Object.fromEntries(catalog.map(i=>[i.category,i]));
 sku=Object.fromEntries((await owner.query('SELECT code,id,unit FROM skus WHERE laboratory_id=$1',[L])).rows.map(r=>[r.code,r]));
});
after(async()=>{await app?.close();await owner.end();await runtime.end();});

// ── H2 ────────────────────────────────────────────────────────────────────────────────────
async function issuedEvent() {
 const {skuId,dentalWork}=await ownSku('20');const lot=await newLot(skuId,'g','100');   // SKU propio: E y C controlados
 const o=await reserve([dentalWork()]);
 const key=randomUUID();const r=await issue(key,{order_id:o.order_id,warehouse_id:W,lines:[{reservation_id:o.reservations[0].id,lot_id:lot,quantity:'3'}]});
 assert.equal(r.statusCode,201,r.body);
 return {...o,lot,surtido:await eventRow(r.json().event_id)};
}
test('H2a material_surtido es conocido sin consumidor: el dispatcher no lo selecciona ni lo contabiliza',async()=>{
 const {surtido}=await issuedEvent();
 const errors=[];const d=createDispatcher(runtime,config,{eventIds:[surtido.id],batch:1,onError:e=>errors.push(e)});
 assert.deepEqual(await d.tick(),{events:0,published:0,failed:0,quarantined:0,delivered:0,skipped:0});
 assert.equal(errors.length,0);
 const after=await eventRow(surtido.id);
 assert.equal(after.attempt_count,0);assert.equal(after.next_attempt_at,null);assert.equal(after.published_at,null);assert.equal(after.quarantined_at,null);assert.equal(after.last_error,null);
});
test('H2b un evento ejecutable posterior se procesa aunque haya material_surtido anteriores pendientes',async()=>{
 const {surtido}=await issuedEvent();
 const later=await createOrder([work(items.removible)]);
 assert.ok(BigInt(later.event.sequence)>BigInt(surtido.sequence));
 const errors=[];const d=createDispatcher(runtime,config,{eventIds:[surtido.id,later.event.id],batch:5,onError:e=>errors.push(e)});
 assert.deepEqual(await d.tick(),{events:1,published:1,failed:0,quarantined:0,delivered:1,skipped:0},JSON.stringify(errors.map(e=>e.message)));
 assert.ok((await eventRow(later.event.id)).published_at);assert.equal((await eventRow(surtido.id)).published_at,null);assert.equal((await eventRow(surtido.id)).attempt_count,0);
});
test('H2c un tipo realmente desconocido conserva el error, el backoff y la contabilidad',async()=>{
 const o=await createOrder([work(items.removible)]);
 const id=randomUUID();
 await owner.query("INSERT INTO business_events(laboratory_id,id,order_id,actor_id,operation_id,type,revision,schema_version,content) VALUES($1,$2,$3,$4,$5,'tipo_desconocido_rev',1,'1','{}')",[L,id,o.order_id,o.event.actor_id,o.event.operation_id]);
 const errors=[];const d=createDispatcher(runtime,config,{eventIds:[id],batch:1,onError:e=>errors.push(e)});
 assert.deepEqual(await d.tick(),{events:1,published:0,failed:1,quarantined:0,delivered:0,skipped:0});
 assert.match(errors[0].message,/TIPO_SIN_CONSUMIDOR tipo_desconocido_rev/);
 const after=await eventRow(id);assert.equal(after.attempt_count,1);assert.ok(after.next_attempt_at>new Date());assert.equal(after.published_at,null);
});
test('H2d un consumidor registrado que falla conserva rollback, backoff y cuarentena al quinto intento',async()=>{
 const o=await createOrder([work(items.removible)]);
 const errors=[];
 const d=createDispatcher(runtime,config,{eventIds:[o.event.id],batch:1,onError:e=>errors.push(e),consumers:{orden_enviada:[{name:'inventory_reservation_consumer',async handle(c){
  await c.query("INSERT INTO event_deliveries(laboratory_id,event_id,consumer,outcome) VALUES($1,$2,'efecto_parcial_rev','{}')",[L,o.event.id]);
  throw new Error('fallo sintético H2d');}}]}});
 for(let i=1;i<=5;i++) {
  if(i>1) await owner.query('UPDATE business_events SET next_attempt_at=clock_timestamp() WHERE id=$1',[o.event.id]);   // vence el backoff del propio fixture
  const s=await d.tick();assert.equal(s.events,1,'intento '+i);
  const row=await eventRow(o.event.id);assert.equal(row.attempt_count,i);assert.match(row.last_error,/fallo sintético H2d/);
  assert.equal((await owner.query("SELECT count(*)::int AS n FROM event_deliveries WHERE event_id=$1",[o.event.id])).rows[0].n,0,'efecto revertido en intento '+i);
  if(i<5) {assert.equal(row.quarantined_at,null);assert.ok(row.next_attempt_at>new Date());} else {assert.ok(row.quarantined_at);assert.equal(row.next_attempt_at,null);assert.equal(s.quarantined,1);}
 }
 assert.deepEqual(await d.tick(),{events:0,published:0,failed:0,quarantined:0,delivered:0,skipped:0});
});
test('H2e un material_surtido pendiente se procesa al registrar un consumidor con efecto verificable, sin reescribir su contenido',async()=>{
 const {surtido,lot}=await issuedEvent();
 const before=JSON.stringify(surtido.content);
 const consumers={...defaultConsumers,material_surtido:[{name:'rev31_totales_surtidos',async handle(c,cfg,ev){
  // Efecto: total surtido calculado en numeric desde el contenido congelado, persistido en la entrega.
  const total=(await c.query("SELECT sum((l->>'quantity')::numeric)::text AS t FROM jsonb_array_elements($1::jsonb) l",[JSON.stringify(ev.content.lines)])).rows[0].t;
  return {status:'totalizado',issued_total:total,lot_ids:ev.content.lines.map(l=>l.lot_id)};}}]};
 const errors=[];const d=createDispatcher(runtime,config,{eventIds:[surtido.id],batch:1,onError:e=>errors.push(e),consumers});
 assert.deepEqual(await d.tick(),{events:1,published:1,failed:0,quarantined:0,delivered:1,skipped:0},JSON.stringify(errors.map(e=>e.message)));
 const after=await eventRow(surtido.id);assert.ok(after.published_at);assert.equal(after.attempt_count,0);assert.equal(JSON.stringify(after.content),before);
 const delivery=(await owner.query('SELECT consumer,outcome FROM event_deliveries WHERE event_id=$1',[surtido.id])).rows;
 assert.deepEqual(delivery,[{consumer:'rev31_totales_surtidos',outcome:{status:'totalizado',issued_total:'3.0000',lot_ids:[lot]}}]);
});

// ── H3 ────────────────────────────────────────────────────────────────────────────────────
// Estados inconsistentes construidos por el owner con fixtures propios: un evento de origen
// adicional (publicado) con snapshot alterado y una reserva que lo referencia.
async function craftedReservation(order,realEvent,contentPatch,warehouseId=W) {
 const evId=randomUUID();
 const content={...realEvent.content,...contentPatch};
 await owner.query("INSERT INTO business_events(laboratory_id,id,order_id,actor_id,operation_id,type,revision,schema_version,content,published_at) VALUES($1,$2,$3,$4,$5,'orden_enviada',2,'2',$6,now())",[L,evId,realEvent.order_id,realEvent.actor_id,realEvent.operation_id,content]);
 const workId=(await owner.query('SELECT id FROM works WHERE laboratory_id=$1 AND order_id=$2 ORDER BY position LIMIT 1',[L,order])).rows[0].id;
 const rid=randomUUID();
 await owner.query("INSERT INTO stock_reservations(laboratory_id,id,order_id,work_id,sku_id,warehouse_id,quantity,unit,status,source_event_id) VALUES($1,$2,$3,$4,$5,$6,20,'g','reservada',$7)",[L,rid,order,workId,sku['SKU-RESINA'].id,warehouseId,evId]);
 return {reservation_id:rid,event_id:evId};
}
async function expectOriginReject(order,rid,lot,detail) {
 const before=await snapshotState([rid],[lot]);
 const key=randomUUID();
 const r=await issue(key,{order_id:order,warehouse_id:W,lines:[{reservation_id:rid,lot_id:lot,quantity:'1'}]});
 assert.equal(r.statusCode,422,detail+': '+r.body);assert.equal(r.json().code,'ORIGEN_INCONSISTENTE',detail);
 assert.deepEqual(await snapshotState([rid],[lot]),before,detail+': efectos tras el rechazo');
 const op=(await owner.query('SELECT status,result FROM operations WHERE laboratory_id=$1 AND operation_id=$2',[L,key])).rows[0];
 assert.equal(op.status,'rejected');assert.equal(op.result.code,'ORIGEN_INCONSISTENTE');
}
test('H3a caso coherente: reserva, solicitud y snapshot de origen coinciden y el surtido se acepta',async()=>{
 const {skuId,dentalWork}=await ownSku('20');const lot=await newLot(skuId,'g','50');
 const o=await reserve([dentalWork()]);
 assert.equal(o.reservations[0].warehouse_id,W);assert.equal(o.event.content.warehouse_id,W);
 const r=await issue(randomUUID(),{order_id:o.order_id,warehouse_id:W,lines:[{reservation_id:o.reservations[0].id,lot_id:lot,quantity:'2'}]});
 assert.equal(r.statusCode,201,r.body);
});
test('H3b reserva y solicitud coinciden, pero el snapshot de origen apunta a otro almacén existente: rechazo sin efectos',async()=>{
 const o=await createOrder([work(items.removible)]);const lot=await newLot(sku['SKU-RESINA'].id,'g','50');
 const otherWarehouse=randomUUID();
 await owner.query("INSERT INTO warehouses(laboratory_id,id,code,display_name) VALUES($1,$2,$3,'Almacén fixture REV 3.1 · SINTÉTICO')",[L,otherWarehouse,'ALMACEN-REV-'+otherWarehouse.slice(0,8)]);
 const {reservation_id}=await craftedReservation(o.order_id,o.event,{warehouse_id:otherWarehouse});
 await expectOriginReject(o.order_id,reservation_id,lot,'snapshot con otro almacén');
});
test('H3c snapshot sin destino válido, origen de otra orden y origen inexistente',async()=>{
 const lot=await newLot(sku['SKU-RESINA'].id,'g','50');
 // Una orden por caso: stock_reservations es única por (trabajo, SKU).
 const a=await createOrder([work(items.removible)]);
 const missing=await craftedReservation(a.order_id,a.event,{warehouse_id:undefined});
 await expectOriginReject(a.order_id,missing.reservation_id,lot,'snapshot sin warehouse_id');
 const b=await createOrder([work(items.removible)]);
 const bogus=await craftedReservation(b.order_id,b.event,{warehouse_id:'no-es-uuid'});
 await expectOriginReject(b.order_id,bogus.reservation_id,lot,'snapshot con warehouse_id inválido');
 const o=await createOrder([work(items.removible)]),other=await createOrder([work(items.removible)]);
 const foreign=await craftedReservation(o.order_id,other.event,{});   // reserva de la orden o cuyo origen es el evento de otra orden
 await expectOriginReject(o.order_id,foreign.reservation_id,lot,'origen de otra orden');
 // Origen inexistente: la clave foránea lo impide al insertar la reserva; se muestra el rechazo real.
 const fresh=await createOrder([work(items.removible)]);
 await assert.rejects(owner.query("INSERT INTO stock_reservations(laboratory_id,id,order_id,work_id,sku_id,warehouse_id,quantity,unit,status,source_event_id) SELECT $1,$2,$3,id,$4,$5,1,'g','reservada',$6 FROM works WHERE order_id=$3 LIMIT 1",[L,randomUUID(),fresh.order_id,sku['SKU-RESINA'].id,W,randomUUID()]),e=>e.code==='23503');
});

// ── H4 ────────────────────────────────────────────────────────────────────────────────────
test('H4 fixtures deterministas: una reserva nace reservada y otra faltante por el flujo real; el parcial autorizado por el contrato se surte',async()=>{
 const {skuId,dentalWork}=await ownSku('20');
 const lot=await newLot(skuId,'g','30');                    // disponible 30; la primera orden reserva 20 → reservada
 const first=await reserve([dentalWork()]);
 assert.deepEqual(first.reservations.map(r=>[r.sku_id,r.quantity,r.status]),[[skuId,'20.0000','reservada']]);
 const second=await reserve([dentalWork()]);                // disponible 30−20=10 < 20 → faltante
 assert.deepEqual(second.reservations.map(r=>[r.sku_id,r.quantity,r.status]),[[skuId,'20.0000','faltante']]);
 // Surtido parcial de la 'reservada': definido por el contrato (quantity ≤ pendiente; estado sin cambio).
 const r=await issue(randomUUID(),{order_id:first.order_id,warehouse_id:W,lines:[{reservation_id:first.reservations[0].id,lot_id:lot,quantity:'5'}]});
 assert.equal(r.statusCode,201,r.body);
 assert.deepEqual(r.json().reservations.map(x=>[x.fulfilled,x.status]),[['5.0000','reservada']]);
 assert.equal((await owner.query('SELECT on_hand::text AS v FROM stock_balances WHERE lot_id=$1',[lot])).rows[0].v,'25.0000');
 // La política de surtido de la 'faltante' (H1-B) está pendiente de decisión: aquí solo se verifica la preparación.
 assert.equal((await owner.query('SELECT status FROM stock_reservations WHERE id=$1',[second.reservations[0].id])).rows[0].status,'faltante');
});
