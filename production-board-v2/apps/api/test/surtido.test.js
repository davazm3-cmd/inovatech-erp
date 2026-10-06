import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {createApp} from '../src/app.js';
import {createDispatcher} from '../src/dispatcher.js';
import {localConfig,ownerDb} from '../src/config.js';
import {digest,secret} from '../src/security.js';
import {emptyDental} from '../../../shared/dental-model.mjs';
// Fase 3.1 · surtirMaterial sobre PostgreSQL REAL (base sintética de regresión, perfil h021).
// Fixtures propios: lotes nuevos con recepción conocida por prueba; órdenes y reservas creadas
// por el flujo real (enviarOrden + consumidor). Sincronización de carreras por costura en
// proceso (afterMovement) y estado observado en pg_stat_activity; nunca sleep como evidencia.
const config=localConfig();
const owner=new pg.Pool(ownerDb(config));
const runtime=new pg.Pool({...config.db,max:8});
const L=config.labId,W=config.defaultWarehouseId;
const hooks={current:null};
let app,wh,plain,other,dentist,items,sku,M,N;
const headers=u=>({cookie:`innovatech_session=${u.token}`,origin:config.origin,'x-csrf-token':u.csrf});
const waitFor=async(fn,what,timeout=4000)=>{const t0=Date.now();for(;;){const v=await fn();if(v) return v;if(Date.now()-t0>timeout) throw new Error('timeout esperando '+what);await new Promise(r=>setTimeout(r,20));}};
const gate=()=>{let open,reached;const opened=new Promise(r=>open=r),arrived=new Promise(r=>reached=r);return {opened,arrived,reach:()=>reached(),open:()=>open()};};
const runtimeWaitingOnLock=async()=>(await owner.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE usename='innovatech_api' AND wait_event_type='Lock'")).rows[0].n;
async function makeUser(name,grants,link=true) {
 const id=randomUUID(),token=secret(),csrf=secret();
 await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)',[L,id,name]);
 if(link) await owner.query('INSERT INTO user_dentist_links VALUES($1,$2,$3)',[L,id,dentist]);
 for(const [permission,scope,dentistId] of grants) await owner.query('INSERT INTO user_grants VALUES($1,$2,$3,$4,$5,$6)',[randomUUID(),L,id,permission,scope,dentistId??null]);
 await owner.query("INSERT INTO sessions(token_hash,laboratory_id,user_id,csrf_token,expires_at) VALUES($1,$2,$3,$4,now()+interval '1 hour')",[digest(token),L,id,csrf]);
 return {id,token,csrf};
}
// Fixture propio por suite (regla H1: E y C dependen solo de la prueba): SKU, variante dental y receta.
async function ownSku(perUnit) {
 const skuId=randomUUID(),itemId=randomUUID(),code='SKU-31-'+skuId.slice(0,8);
 const c=await owner.connect();
 try {
  await c.query('BEGIN');
  await c.query("INSERT INTO skus(laboratory_id,id,code,display_name,unit,synthetic) VALUES($1,$2,$3,'Material fixture 3.1 · SINTÉTICO','g',true)",[L,skuId,code]);
  await c.query("INSERT INTO catalog_items(laboratory_id,id,category) VALUES($1,$2,'removible')",[L,itemId]);
  await c.query("INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic) VALUES($1,$2,1,'Prótesis total · fixture 3.1','conjunto_sintetico','dental-v1/total',true)",[L,itemId]);
  await c.query("INSERT INTO recipe_versions(laboratory_id,catalog_item_id,catalog_item_version,recipe_version,reason,synthetic) VALUES($1,$2,1,1,'fixture 3.1',true)",[L,itemId]);
  await c.query("INSERT INTO recipe_lines(laboratory_id,catalog_item_id,catalog_item_version,recipe_version,line,sku_id,quantity,unit) VALUES($1,$2,1,1,1,$3,$4::numeric,'g')",[L,itemId,skuId,perUnit]);
  await c.query('INSERT INTO recipes(laboratory_id,catalog_item_id,catalog_item_version,current_recipe_version) VALUES($1,$2,1,1)',[L,itemId]);
  await c.query('COMMIT');
 } catch(e) {await c.query('ROLLBACK');throw e;} finally {c.release();}
 return {skuId,code,work:(q='1')=>({client_work_key:randomUUID(),category:'removible',catalog_item_id:itemId,catalog_item_version:'1',quantity:q,unit:'conjunto_sintetico',details_schema_version:'dental-v1/total',details:emptyDental('total')})};
}
const work=(item,quantity='1')=>({client_work_key:randomUUID(),category:item.category,catalog_item_id:item.catalog_item_id,catalog_item_version:item.catalog_item_version,quantity,unit:item.unit,details_schema_version:item.details_schema_version,details:{}});
// Orden real → evento → consumidor de reservas. Devuelve reservas por código de SKU.
async function reservedOrder(works) {
 const r=await app.inject({method:'POST',url:'/api/v1/orders',headers:{...headers(wh),'idempotency-key':randomUUID()},payload:{header:{patient_reference:'PACIENTE SINTÉTICO 3.1',requesting_dentist_id:dentist,origin_channel:'ensayo'},works}});
 assert.equal(r.statusCode,201,r.body);
 const orderId=r.json().order_id;
 const ev=(await owner.query('SELECT id FROM business_events WHERE laboratory_id=$1 AND order_id=$2',[L,orderId])).rows[0];
 const errors=[];const d=createDispatcher(runtime,config,{eventIds:[ev.id],batch:1,onError:e=>errors.push(e)});
 assert.equal((await d.tick()).published,1,JSON.stringify(errors.map(e=>e.message)));
 const rows=(await owner.query(`SELECT r.id,r.work_id,r.sku_id,s.code,r.unit,r.quantity::text AS quantity,r.fulfilled::text AS fulfilled,r.status FROM stock_reservations r JOIN skus s ON (s.laboratory_id,s.id)=(r.laboratory_id,r.sku_id) WHERE r.source_event_id=$1`,[ev.id])).rows;
 return {order_id:orderId,event_id:ev.id,by:Object.fromEntries(rows.map(x=>[x.code,x]))};
}
// Lote nuevo con fecha de vencimiento explícita (regla C: sin fecha no es elegible) y recepción inicial.
async function newLot(skuId,quantity,expiresAt='2099-12-31') {
 const id=randomUUID();
 await owner.query('INSERT INTO stock_lots(laboratory_id,id,sku_id,code,expires_at) VALUES($1,$2,$3,$4,$5::date)',[L,id,skuId,'LOTE-3.1-'+id.slice(0,8),expiresAt]);
 if(quantity) await owner.query("INSERT INTO stock_movements(laboratory_id,id,sku_id,lot_id,warehouse_id,movement_type,quantity,unit,actor_id,reason) VALUES($1,$2,$3,$4,$5,'recepcion',$6::numeric,'g',$7,'fixture 3.1')",[L,randomUUID(),skuId,id,W,quantity,wh.id]);
 return id;
}
const issue=(user,key,payload)=>app.inject({method:'POST',url:'/api/v1/inventario/surtidos',headers:{...headers(user),'idempotency-key':key},payload:{contract_version:'1',...payload}});
const onHand=async(_code,lot)=>(await owner.query('SELECT coalesce((SELECT on_hand::text FROM stock_balances WHERE laboratory_id=$1 AND lot_id=$2 AND warehouse_id=$3),\'0\') AS v',[L,lot,W])).rows[0].v;
const reservation=async id=>(await owner.query('SELECT fulfilled::text AS fulfilled,quantity::text AS quantity,status FROM stock_reservations WHERE laboratory_id=$1 AND id=$2',[L,id])).rows[0];
const movements=async key=>(await owner.query('SELECT id,lot_id,quantity::text AS quantity,work_id,order_id FROM stock_movements WHERE laboratory_id=$1 AND operation_id=$2 ORDER BY lot_id',[L,key])).rows;
const eventOf=async key=>(await owner.query("SELECT * FROM business_events WHERE laboratory_id=$1 AND operation_id=$2 AND type='material_surtido'",[L,key])).rows[0];
const operationOf=async key=>(await owner.query('SELECT status,http_status,result FROM operations WHERE laboratory_id=$1 AND operation_id=$2',[L,key])).rows[0];
const line=(reservation_id,lot_id,quantity)=>({reservation_id,lot_id,quantity});

before(async()=>{
 app=await createApp(config,{afterMovement:ctx=>hooks.current?.(ctx)});
 dentist=(await owner.query('SELECT id FROM dentists ORDER BY id LIMIT 1')).rows[0].id;
 const secondDentist=(await owner.query('SELECT id FROM dentists ORDER BY id OFFSET 1 LIMIT 1')).rows[0].id;
 wh=await makeUser('ALMACENISTA SINTÉTICO 3.1',[['ordenes.crear','solicitante_vinculado'],['inventario.surtir','laboratorio']]);
 plain=await makeUser('CAPTURISTA SINTÉTICO 3.1',[['ordenes.crear','solicitante_vinculado']]);
 other=await makeUser('ALMACENISTA OTRO DENTISTA 3.1',[['inventario.surtir','dentista',secondDentist]],false);
 const catalog=(await app.inject({url:'/api/v1/alta/catalogo',headers:headers(wh)})).json().items.filter(i=>i.details_schema_version==='synthetic-v1');
 items=Object.fromEntries(catalog.map(i=>[i.category,i]));
 sku=Object.fromEntries((await owner.query('SELECT code,id,unit FROM skus WHERE laboratory_id=$1',[L])).rows.map(r=>[r.code,r]));
 M=await ownSku('20');N=await ownSku('8');
});
after(async()=>{await app?.close();await owner.end();await runtime.end();});

test('S01 actor sin permiso, o con alcance de otro dentista, no surte: sin operación, movimientos ni cambios',async()=>{
 const o=await reservedOrder([M.work()]);const lot=await newLot(M.skuId,'100');
 for(const user of [plain,other]) {
  const key=randomUUID();
  const r=await issue(user,key,{order_id:o.order_id,warehouse_id:W,lines:[line(o.by[M.code].id,lot,'5')]});
  assert.equal(r.statusCode,403,r.body);
  assert.equal(await operationOf(key),undefined);assert.equal((await movements(key)).length,0);
 }
 assert.equal(await onHand(M.code,lot),'100.0000');assert.equal((await reservation(o.by[M.code].id)).fulfilled,'0.0000');
});
test('S02 identificadores ajenos o incompatibles se rechazan como rechazo terminal sin efectos',async()=>{
 const a=await reservedOrder([M.work()]),b=await reservedOrder([M.work(),N.work()]);
 const resina=await newLot(M.skuId,'100'),cocr=await newLot(N.skuId,'100');
 const cases=[
  ['reserva de otra orden',{order_id:a.order_id,warehouse_id:W,lines:[line(b.by[M.code].id,resina,'1')]},422,'SURTIDO_INCONSISTENTE'],
  ['almacén distinto',{order_id:a.order_id,warehouse_id:randomUUID(),lines:[line(a.by[M.code].id,resina,'1')]},422,'SURTIDO_INCONSISTENTE'],
  ['lote de otro SKU',{order_id:a.order_id,warehouse_id:W,lines:[line(a.by[M.code].id,cocr,'1')]},422,'SURTIDO_INCONSISTENTE'],
  ['lote inexistente',{order_id:a.order_id,warehouse_id:W,lines:[line(a.by[M.code].id,randomUUID(),'1')]},422,'SURTIDO_INCONSISTENTE'],
  ['reserva inexistente',{order_id:a.order_id,warehouse_id:W,lines:[line(randomUUID(),resina,'1')]},422,'SURTIDO_INCONSISTENTE'],
  ['orden inexistente',{order_id:randomUUID(),warehouse_id:W,lines:[line(a.by[M.code].id,resina,'1')]},404,'ORDEN_INEXISTENTE'],
 ];
 for(const [name,payload,status,code] of cases) {
  const key=randomUUID();const r=await issue(wh,key,payload);
  assert.equal(r.statusCode,status,name+': '+r.body);assert.equal(r.json().code,code,name);
  assert.equal((await movements(key)).length,0,name);
  if(status!==404) {const op=await operationOf(key);assert.equal(op.status,'rejected',name);assert.equal(op.result.code,code,name);}
 }
 assert.equal(await onHand(M.code,resina),'100.0000');assert.equal(await onHand(N.code,cocr),'100.0000');
 assert.equal((await reservation(a.by[M.code].id)).fulfilled,'0.0000');assert.equal((await reservation(b.by[M.code].id)).fulfilled,'0.0000');
});
test('S03 cantidades inválidas, campos desconocidos y líneas duplicadas se rechazan antes de escribir',async()=>{
 const o=await reservedOrder([M.work()]);const lot=await newLot(M.skuId,'100');const rid=o.by[M.code].id;
 for(const q of ['0','0.0000','-1','1e3','1.00001','12345678901','.5','abc','']) {
  const key=randomUUID();const r=await issue(wh,key,{order_id:o.order_id,warehouse_id:W,lines:[line(rid,lot,q)]});
  assert.equal(r.statusCode,422,q+': '+r.body);assert.equal(r.json().code,'SURTIDO_INCONSISTENTE',q);assert.equal(await operationOf(key),undefined,q);
 }
 for(const [name,payload] of [['cantidad numérica',{order_id:o.order_id,warehouse_id:W,lines:[{reservation_id:rid,lot_id:lot,quantity:5}]}],
  ['campo desconocido',{order_id:o.order_id,warehouse_id:W,lines:[{...line(rid,lot,'1'),sku_id:M.skuId}]}],
  ['actor desde el cliente',{order_id:o.order_id,warehouse_id:W,actor_id:wh.id,lines:[line(rid,lot,'1')]}],['sin líneas',{order_id:o.order_id,warehouse_id:W,lines:[]}]]) {
  const r=await issue(wh,randomUUID(),payload);assert.equal(r.statusCode,400,name+': '+r.body);
 }
 const dup=await issue(wh,randomUUID(),{order_id:o.order_id,warehouse_id:W,lines:[line(rid,lot,'1'),line(rid,lot,'2')]});
 assert.equal(dup.statusCode,422);assert.match(dup.json().message,/línea repetida/);
 assert.equal(await onHand(M.code,lot),'100.0000');assert.equal((await reservation(rid)).fulfilled,'0.0000');
});
test('S04 surtido parcial: movimiento negativo, saldo y fulfilled exactos, estado sin cambio; una reserva faltante también se surte con existencia real',async()=>{
 const o=await reservedOrder([M.work()]);const lot=await newLot(M.skuId,'100');const rid=o.by[M.code].id;
 const key=randomUUID();
 const r=await issue(wh,key,{order_id:o.order_id,warehouse_id:W,lines:[line(rid,lot,'5.25')]});
 assert.equal(r.statusCode,201,r.body);
 const initial=o.by[M.code].status;   // 'reservada' o 'faltante' según la disponibilidad global del entorno; el parcial no lo cambia
 assert.deepEqual(r.json().reservations,[{reservation_id:rid,work_id:o.by[M.code].work_id,sku_id:M.skuId,unit:'g',issued:'5.2500',fulfilled:'5.2500',quantity:'20.0000',status:initial}]);
 assert.deepEqual((await movements(key)).map(m=>[m.lot_id,m.quantity,m.work_id,m.order_id]),[[lot,'-5.2500',o.by[M.code].work_id,o.order_id]]);
 assert.equal(await onHand(M.code,lot),'94.7500');
 assert.deepEqual(await reservation(rid),{fulfilled:'5.2500',quantity:'20.0000',status:initial});
 // Reserva 'faltante' (1000 discos no disponibles al reservar) y un lote nuevo con 3 discos.
 const big=await reservedOrder([M.work('1000')]);assert.equal(big.by[M.code].status,'faltante');
 const zir=await newLot(M.skuId,'3');
 const r2=await issue(wh,randomUUID(),{order_id:big.order_id,warehouse_id:W,lines:[line(big.by[M.code].id,zir,'2')]});
 assert.equal(r2.statusCode,201,r2.body);
 assert.deepEqual(await reservation(big.by[M.code].id),{fulfilled:'2.0000',quantity:'20000.0000',status:'faltante'});
 assert.equal(await onHand(M.code,zir),'1.0000');
});
test('S05 surtido completo: la reserva pasa a surtida y no admite más surtidos',async()=>{
 const o=await reservedOrder([M.work()]);const lot=await newLot(M.skuId,'100');const rid=o.by[M.code].id;
 assert.equal((await issue(wh,randomUUID(),{order_id:o.order_id,warehouse_id:W,lines:[line(rid,lot,'5')]})).statusCode,201);
 const done=await issue(wh,randomUUID(),{order_id:o.order_id,warehouse_id:W,lines:[line(rid,lot,'15')]});
 assert.equal(done.statusCode,201,done.body);assert.equal(done.json().reservations[0].status,'surtida');
 assert.deepEqual(await reservation(rid),{fulfilled:'20.0000',quantity:'20.0000',status:'surtida'});assert.equal(await onHand(M.code,lot),'80.0000');
 const more=await issue(wh,randomUUID(),{order_id:o.order_id,warehouse_id:W,lines:[line(rid,lot,'1')]});
 assert.equal(more.statusCode,409);assert.equal(more.json().code,'RESERVA_NO_SURTIBLE');assert.equal(await onHand(M.code,lot),'80.0000');
});
test('S06 una reserva repartida entre dos lotes: agregación por reserva y descuento por posición',async()=>{
 const o=await reservedOrder([M.work()]);const a=await newLot(M.skuId,'10'),b=await newLot(M.skuId,'50');const rid=o.by[M.code].id;
 const key=randomUUID();
 const r=await issue(wh,key,{order_id:o.order_id,warehouse_id:W,lines:[line(rid,a,'10'),line(rid,b,'10')]});
 assert.equal(r.statusCode,201,r.body);
 assert.deepEqual(await reservation(rid),{fulfilled:'20.0000',quantity:'20.0000',status:'surtida'});
 assert.equal(await onHand(M.code,a),'0.0000');assert.equal(await onHand(M.code,b),'40.0000');
 assert.deepEqual((await movements(key)).map(m=>m.quantity).sort(),['-10.0000','-10.0000']);
});
test('S07 varias reservas contra un mismo lote: el límite se aplica a la suma, no a cada línea',async()=>{
 // SKU propio de la prueba: con el SKU compartido del archivo, C y E dependerían de las pruebas anteriores.
 const K=await ownSku('20');const lot=await newLot(K.skuId,'30');
 const c=await reservedOrder([K.work(),K.work()]);   // E=30: primer trabajo reservada (20 ≤ 30), segundo faltante (20 > 10)
 const res=(await owner.query("SELECT id FROM stock_reservations WHERE order_id=$1 AND status='reservada'",[c.order_id])).rows[0].id;
 const fal=(await owner.query("SELECT id FROM stock_reservations WHERE order_id=$1 AND status='faltante'",[c.order_id])).rows[0].id;
 const over=await issue(wh,randomUUID(),{order_id:c.order_id,warehouse_id:W,lines:[line(res,lot,'20'),line(fal,lot,'20')]});
 assert.equal(over.statusCode,409,over.body);assert.equal(over.json().code,'EXISTENCIA_INSUFICIENTE');assert.equal(await onHand(K.code,lot),'30.0000');
 // Regla H1 6d: E=30, C=20. R=15, F=10 cumple E−R−F=5 ≥ C−R=5 y F ≤ L=10.
 const ok=await issue(wh,randomUUID(),{order_id:c.order_id,warehouse_id:W,lines:[line(res,lot,'15'),line(fal,lot,'10')]});
 assert.equal(ok.statusCode,201,ok.body);assert.equal(await onHand(K.code,lot),'5.0000');
 assert.equal((await reservation(res)).fulfilled,'15.0000');assert.equal((await reservation(fal)).fulfilled,'10.0000');
});
test('S08 cantidad superior a la pendiente se rechaza, también cuando se reparte entre lotes',async()=>{
 const o=await reservedOrder([M.work()]);const a=await newLot(M.skuId,'100'),b=await newLot(M.skuId,'100');const rid=o.by[M.code].id;
 const single=await issue(wh,randomUUID(),{order_id:o.order_id,warehouse_id:W,lines:[line(rid,a,'25')]});
 assert.equal(single.statusCode,409);assert.equal(single.json().code,'CANTIDAD_EXCEDE_PENDIENTE');
 const split=await issue(wh,randomUUID(),{order_id:o.order_id,warehouse_id:W,lines:[line(rid,a,'15'),line(rid,b,'10')]});
 assert.equal(split.statusCode,409);assert.equal(split.json().code,'CANTIDAD_EXCEDE_PENDIENTE');
 assert.equal(await onHand(M.code,a),'100.0000');assert.equal(await onHand(M.code,b),'100.0000');assert.equal((await reservation(rid)).fulfilled,'0.0000');
});
test('S09 existencias insuficientes: lote corto y lote sin saldo',async()=>{
 const o=await reservedOrder([M.work()]);const short=await newLot(M.skuId,'5'),empty=await newLot(M.skuId,null);const rid=o.by[M.code].id;
 for(const [lot,q] of [[short,'10'],[empty,'1']]) {
  const r=await issue(wh,randomUUID(),{order_id:o.order_id,warehouse_id:W,lines:[line(rid,lot,q)]});
  assert.equal(r.statusCode,409,r.body);assert.equal(r.json().code,'EXISTENCIA_INSUFICIENTE');
 }
 assert.equal(await onHand(M.code,short),'5.0000');assert.equal(await onHand(M.code,empty),'0');assert.equal((await reservation(rid)).fulfilled,'0.0000');
});
test('S10 fallo tras el primer movimiento: rollback de movimientos, saldos, reservas y evento; sin operación persistida',async()=>{
 const o=await reservedOrder([M.work()]);const a=await newLot(M.skuId,'100'),b=await newLot(M.skuId,'100');const rid=o.by[M.code].id;
 const key=randomUUID();
 hooks.current=({index})=>{if(index===1) throw new Error('fallo sintético tras el primer movimiento');};
 try {
  const r=await issue(wh,key,{order_id:o.order_id,warehouse_id:W,lines:[line(rid,a,'5'),line(rid,b,'5')]});
  assert.equal(r.statusCode,503,r.body);
 } finally {hooks.current=null;}
 assert.equal((await movements(key)).length,0);assert.equal(await onHand(M.code,a),'100.0000');assert.equal(await onHand(M.code,b),'100.0000');
 assert.deepEqual(await reservation(rid),{fulfilled:'0.0000',quantity:'20.0000',status:o.by[M.code].status});
 assert.equal(await eventOf(key),undefined);assert.equal(await operationOf(key),undefined);
 // La clave sigue utilizable: el reintento surte.
 assert.equal((await issue(wh,key,{order_id:o.order_id,warehouse_id:W,lines:[line(rid,a,'5'),line(rid,b,'5')]})).statusCode,201);
 assert.equal((await reservation(rid)).fulfilled,'10.0000');
});
test('S11 replay secuencial y ocho concurrentes con la misma clave: un solo surtido efectivo, mismo acuse',async()=>{
 const o=await reservedOrder([M.work()]);const lot=await newLot(M.skuId,'100');const rid=o.by[M.code].id;
 const key=randomUUID(),payload={order_id:o.order_id,warehouse_id:W,lines:[line(rid,lot,'4')]};
 const responses=await Promise.all(Array.from({length:8},()=>issue(wh,key,payload)));
 for(const r of responses) assert.equal(r.statusCode,201,r.body);
 assert.equal(new Set(responses.map(r=>r.body)).size,1);
 const again=await issue(wh,key,payload);assert.equal(again.statusCode,201);assert.equal(again.body,responses[0].body);
 assert.equal((await movements(key)).length,1);assert.equal(await onHand(M.code,lot),'96.0000');
 assert.deepEqual(await reservation(rid),{fulfilled:'4.0000',quantity:'20.0000',status:o.by[M.code].status});
 assert.equal((await owner.query("SELECT count(*)::int AS n FROM business_events WHERE operation_id=$1 AND type='material_surtido'",[key])).rows[0].n,1);
});
test('S12 misma clave con payload distinto se rechaza sin efectos',async()=>{
 const o=await reservedOrder([M.work()]);const lot=await newLot(M.skuId,'100');const rid=o.by[M.code].id;
 const key=randomUUID();
 assert.equal((await issue(wh,key,{order_id:o.order_id,warehouse_id:W,lines:[line(rid,lot,'1')]})).statusCode,201);
 const other=await issue(wh,key,{order_id:o.order_id,warehouse_id:W,lines:[line(rid,lot,'2')]});
 assert.equal(other.statusCode,409);assert.equal(other.json().code,'OPERACION_REUTILIZADA');
 assert.equal(await onHand(M.code,lot),'99.0000');assert.equal((await reservation(rid)).fulfilled,'1.0000');
});
// Carrera controlada. La primera petición se detiene tras su primer movimiento con los bloqueos
// tomados y publica el pid de su conexión; la segunda debe aparecer en pg_stat_activity esperando
// un bloqueo cuyo bloqueador es exactamente ese pid (pg_blocking_pids). Con timeout, y la barrera
// se libera siempre en finally aunque una aserción falle, para no dejar la primera petición colgada.
async function race(first,second) {
 const g=gate();let armed=true,firstPid=null;
 hooks.current=async({client,index})=>{if(armed&&index===1){armed=false;firstPid=(await client.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;g.reach();await g.opened;}};
 try {
  const p1=first();await g.arrived;
  assert.ok(firstPid,'pid de la primera conexión');
  const p2=second();
  const waiter=await waitFor(async()=>(await owner.query("SELECT pid,wait_event_type FROM pg_stat_activity WHERE usename='innovatech_api' AND pid<>$1 AND wait_event_type='Lock' AND pg_blocking_pids(pid) @> ARRAY[$1::int]",[firstPid])).rows[0],'segunda conexión bloqueada por la primera');
  assert.equal(waiter.wait_event_type,'Lock');assert.notEqual(waiter.pid,firstPid);
  g.open();
  return Promise.all([p1,p2]);
 } finally {g.open();hooks.current=null;}
}
test('S13 dos operaciones sobre la misma reserva: ninguna sobrepasa el pendiente',async()=>{
 const o=await reservedOrder([M.work()]);const lot=await newLot(M.skuId,'100');const rid=o.by[M.code].id;
 const [r1,r2]=await race(()=>issue(wh,randomUUID(),{order_id:o.order_id,warehouse_id:W,lines:[line(rid,lot,'15')]}),()=>issue(wh,randomUUID(),{order_id:o.order_id,warehouse_id:W,lines:[line(rid,lot,'15')]}));
 assert.equal(r1.statusCode,201,r1.body);assert.equal(r2.statusCode,409,r2.body);assert.equal(r2.json().code,'CANTIDAD_EXCEDE_PENDIENTE');
 assert.deepEqual(await reservation(rid),{fulfilled:'15.0000',quantity:'20.0000',status:o.by[M.code].status});assert.equal(await onHand(M.code,lot),'85.0000');
});
test('S14 dos operaciones sobre el mismo stock: ninguna produce saldo negativo',async()=>{
 const a=await reservedOrder([M.work()]),b=await reservedOrder([M.work()]);const lot=await newLot(M.skuId,'30');
 const [r1,r2]=await race(()=>issue(wh,randomUUID(),{order_id:a.order_id,warehouse_id:W,lines:[line(a.by[M.code].id,lot,'20')]}),()=>issue(wh,randomUUID(),{order_id:b.order_id,warehouse_id:W,lines:[line(b.by[M.code].id,lot,'20')]}));
 assert.equal(r1.statusCode,201,r1.body);assert.equal(r2.statusCode,409,r2.body);assert.equal(r2.json().code,'EXISTENCIA_INSUFICIENTE');
 assert.equal(await onHand(M.code,lot),'10.0000');
 assert.equal((await reservation(a.by[M.code].id)).fulfilled,'20.0000');assert.equal((await reservation(b.by[M.code].id)).fulfilled,'0.0000');
});
test('S15 peticiones multilínea en orden inverso bajo solapamiento: sin deadlock y resultado consistente',async()=>{
 const o=await reservedOrder([M.work(),N.work()]);const resina=await newLot(M.skuId,'100'),cocr=await newLot(N.skuId,'100');
 const rr=o.by[M.code].id,rc=o.by[N.code].id;
 const [r1,r2]=await race(()=>issue(wh,randomUUID(),{order_id:o.order_id,warehouse_id:W,lines:[line(rr,resina,'5'),line(rc,cocr,'2')]}),()=>issue(wh,randomUUID(),{order_id:o.order_id,warehouse_id:W,lines:[line(rc,cocr,'2'),line(rr,resina,'5')]}));
 assert.equal(r1.statusCode,201,r1.body);assert.equal(r2.statusCode,201,r2.body);
 assert.equal((await reservation(rr)).fulfilled,'10.0000');assert.equal((await reservation(rc)).fulfilled,'4.0000');
 assert.equal(await onHand(M.code,resina),'90.0000');assert.equal(await onHand(N.code,cocr),'96.0000');
});
// Expectativa actualizada por H2 (revisión 3.1): material_surtido es un tipo conocido sin consumidor
// activo; el dispatcher no lo selecciona ni lo contabiliza, en lugar de fallar hasta la cuarentena.
test('S16 evento material_surtido con contenido exacto; el dispatcher lo deja pendiente sin intentos ni efectos',async()=>{
 const o=await reservedOrder([M.work()]);const lot=await newLot(M.skuId,'100');const rid=o.by[M.code].id;
 const key=randomUUID();const r=await issue(wh,key,{order_id:o.order_id,warehouse_id:W,lines:[line(rid,lot,'7')]});
 assert.equal(r.statusCode,201,r.body);
 const ev=await eventOf(key);const [m]=await movements(key);
 assert.equal(ev.schema_version,'1');assert.equal(ev.actor_id,wh.id);assert.equal(ev.operation_id,key);assert.equal(ev.order_id,o.order_id);assert.equal(ev.id,r.json().event_id);
 const labDate=(await owner.query('SELECT (clock_timestamp() AT TIME ZONE $1)::date::text AS d',[config.laboratoryTimezone])).rows[0].d;
 assert.deepEqual(ev.content,{order_id:o.order_id,warehouse_id:W,lab_date:labDate,synthetic:true,
  reservations:[{reservation_id:rid,work_id:o.by[M.code].work_id,sku_id:M.skuId,unit:'g',issued:'7.0000',fulfilled:'7.0000',quantity:'20.0000',status:o.by[M.code].status}],
  lines:[{movement_id:m.id,reservation_id:rid,work_id:o.by[M.code].work_id,sku_id:M.skuId,lot_id:lot,quantity:'7.0000',unit:'g'}]});
 const errors=[];const d=createDispatcher(runtime,config,{eventIds:[ev.id],batch:1,onError:e=>errors.push(e)});
 assert.deepEqual(await d.tick(),{events:0,published:0,failed:0,quarantined:0,delivered:0,skipped:0});
 assert.equal(errors.length,0);
 const after=(await owner.query('SELECT attempt_count,published_at,quarantined_at,next_attempt_at,last_error FROM business_events WHERE id=$1',[ev.id])).rows[0];
 assert.equal(after.attempt_count,0);assert.equal(after.published_at,null);assert.equal(after.quarantined_at,null);assert.equal(after.next_attempt_at,null);assert.equal(after.last_error,null);
 assert.equal(await onHand(M.code,lot),'93.0000');assert.equal((await reservation(rid)).fulfilled,'7.0000');
});
