import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {createApp} from '../src/app.js';
import {createDispatcher} from '../src/dispatcher.js';
import {localConfig,ownerDb} from '../src/config.js';
import {digest,secret} from '../src/security.js';
import {emptyDental} from '../../../shared/dental-model.mjs';
// Fase 3.3 · recepción de materiales sobre PostgreSQL REAL (base sintética de regresión).
// Fixtures propios y deterministas: SKU, receta, lotes y almacenes creados por cada prueba.
// Carreras con conexiones reales: la primera petición se detiene con sus bloqueos tomados y
// publica el pid de su conexión; se verifica que la segunda está bloqueada por ESE pid.
const config=localConfig();
const owner=new pg.Pool(ownerDb(config));
const runtime=new pg.Pool({...config.db,max:6});
const L=config.labId,W=config.defaultWarehouseId;
const hooks={after:null,clock:null,issue:null};
let app,rec,bob,recOnly,reader,plain,recDentist,dentist;
const headers=u=>({cookie:`innovatech_session=${u.token}`,origin:config.origin,'x-csrf-token':u.csrf});
const gate=()=>{let open,reached;const opened=new Promise(r=>open=r),arrived=new Promise(r=>reached=r);return {opened,arrived,reach:()=>reached(),open:()=>open()};};
const waitFor=async(fn,what,timeout=5000)=>{const t0=Date.now();for(;;){const v=await fn();if(v) return v;if(Date.now()-t0>timeout) throw new Error('timeout esperando '+what);await new Promise(r=>setTimeout(r,20));}};
async function makeUser(name,grants,link=true) {
 const id=randomUUID(),token=secret(),csrf=secret();
 await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)',[L,id,name]);
 if(link) await owner.query('INSERT INTO user_dentist_links VALUES($1,$2,$3)',[L,id,dentist]);
 for(const [permission,scope,d] of grants) await owner.query('INSERT INTO user_grants VALUES($1,$2,$3,$4,$5,$6)',[randomUUID(),L,id,permission,scope,d??null]);
 await owner.query("INSERT INTO sessions(token_hash,laboratory_id,user_id,csrf_token,expires_at) VALUES($1,$2,$3,$4,now()+interval '1 hour')",[digest(token),L,id,csrf]);
 return {id,token,csrf,name};
}
async function ownSku(perUnit='10') {
 const skuId=randomUUID(),itemId=randomUUID(),code='SKU-RC-'+skuId.slice(0,8);
 const c=await owner.connect();
 try {
  await c.query('BEGIN');
  await c.query("INSERT INTO skus(laboratory_id,id,code,display_name,unit,synthetic) VALUES($1,$2,$3,'Material fixture recepción 3.3 · SINTÉTICO','g',true)",[L,skuId,code]);
  await c.query("INSERT INTO catalog_items(laboratory_id,id,category) VALUES($1,$2,'removible')",[L,itemId]);
  await c.query("INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic) VALUES($1,$2,1,'Prótesis total · fixture recepción 3.3','conjunto_sintetico','dental-v1/total',true)",[L,itemId]);
  await c.query("INSERT INTO recipe_versions(laboratory_id,catalog_item_id,catalog_item_version,recipe_version,reason,synthetic) VALUES($1,$2,1,1,'fixture recepción 3.3',true)",[L,itemId]);
  await c.query("INSERT INTO recipe_lines(laboratory_id,catalog_item_id,catalog_item_version,recipe_version,line,sku_id,quantity,unit) VALUES($1,$2,1,1,1,$3,$4::numeric,'g')",[L,itemId,skuId,perUnit]);
  await c.query('INSERT INTO recipes(laboratory_id,catalog_item_id,catalog_item_version,current_recipe_version) VALUES($1,$2,1,1)',[L,itemId]);
  await c.query('COMMIT');
 } catch(e) {await c.query('ROLLBACK');throw e;} finally {c.release();}
 return {skuId,code,work:(q='1')=>({client_work_key:randomUUID(),category:'removible',catalog_item_id:itemId,catalog_item_version:'1',quantity:q,unit:'conjunto_sintetico',details_schema_version:'dental-v1/total',details:emptyDental('total')})};
}
// Lote preexistente creado por el owner (fixture), opcionalmente con recepción inicial.
async function ownerLot(skuId,expiresAt='2099-12-31',quantity=null,warehouse=W) {
 const id=randomUUID(),code='LOTE-RC-'+id.slice(0,8);
 await owner.query('INSERT INTO stock_lots(laboratory_id,id,sku_id,code,expires_at) VALUES($1,$2,$3,$4,$5::date)',[L,id,skuId,code,expiresAt]);
 if(quantity) await owner.query("INSERT INTO stock_movements(laboratory_id,id,sku_id,lot_id,warehouse_id,movement_type,quantity,unit,actor_id,reason) VALUES($1,$2,$3,$4,$5,'recepcion',$6::numeric,'g',$7,'fixture recepción 3.3')",[L,randomUUID(),skuId,id,warehouse,quantity,rec.id]);
 return {id,code};
}
async function ownWarehouse() {
 const id=randomUUID();
 await owner.query("INSERT INTO warehouses(laboratory_id,id,code,display_name) VALUES($1,$2,$3,'Almacén fixture recepción 3.3 · SINTÉTICO')",[L,id,'ALMACEN-RC-'+id.slice(0,8)]);
 return id;
}
const receive=(user,key,payload)=>app.inject({method:'POST',url:'/api/v1/inventario/recepciones',headers:{...headers(user),'idempotency-key':key},payload:{contract_version:'1',warehouse_id:W,reference:'REMISIÓN SINTÉTICA 001',...payload}});
const get=(user,url)=>app.inject({method:'GET',url,headers:user?headers(user):{}});
const close=(user,key,reason='Respuesta perdida; se cierra la clave sin recibir')=>app.inject({method:'POST',url:`/api/v1/inventario/recepciones/intenciones/${key}/cerrar`,headers:headers(user),payload:{contract_version:'1',reason}});
const newLot=(sku,code,expires_at='2099-12-31',quantity='10')=>({sku_id:sku.skuId??sku,new_lot:{code,expires_at},quantity});
const oldLot=(sku,lot,quantity='10')=>({sku_id:sku.skuId??sku,lot_id:lot.id,quantity});
const onHand=async(lotId,warehouse=W)=>(await owner.query("SELECT coalesce((SELECT on_hand::text FROM stock_balances WHERE lot_id=$1 AND warehouse_id=$2),'none') AS v",[lotId,warehouse])).rows[0].v;
const movementsOf=async(actor,key)=>(await owner.query("SELECT lot_id,quantity::text AS q,movement_type,order_id FROM stock_movements WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3 ORDER BY lot_id",[L,actor.id,key])).rows;
const operationOf=async(actor,key)=>(await owner.query('SELECT status,result FROM operations WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3',[L,actor.id,key])).rows[0];
const receptionOf=async(actor,key)=>(await owner.query('SELECT id,reference FROM stock_receptions WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3',[L,actor.id,key])).rows[0];
const lotByCode=async(skuId,code)=>(await owner.query('SELECT id,expires_at::text AS expires_at FROM stock_lots WHERE laboratory_id=$1 AND sku_id=$2 AND code=$3',[L,skuId,code])).rows;
async function reserve(works) {
 const r=await app.inject({method:'POST',url:'/api/v1/orders',headers:{...headers(rec),'idempotency-key':randomUUID()},payload:{header:{patient_reference:'PACIENTE SINTÉTICO RECEPCIÓN',requesting_dentist_id:dentist,origin_channel:'ensayo'},works}});
 assert.equal(r.statusCode,201,r.body);
 const ev=(await owner.query('SELECT id FROM business_events WHERE laboratory_id=$1 AND order_id=$2',[L,r.json().order_id])).rows[0];
 const errors=[];const d=createDispatcher(runtime,config,{eventIds:[ev.id],batch:1,onError:e=>errors.push(e)});
 assert.equal((await d.tick()).published,1,JSON.stringify(errors.map(e=>e.message)));
 const rs=(await owner.query('SELECT id,status FROM stock_reservations WHERE source_event_id=$1 ORDER BY id',[ev.id])).rows;
 return {order_id:r.json().order_id,rs};
}
const issue=(key,payload)=>app.inject({method:'POST',url:'/api/v1/inventario/surtidos',headers:{...headers(rec),'idempotency-key':key},payload:{contract_version:'1',warehouse_id:W,...payload}});
// Carrera: `first` se detiene tras su primer movimiento (con bloqueos tomados) mediante `slot`; la
// segunda debe quedar esperando un bloqueo cuyo bloqueador es exactamente el pid de la primera.
async function race(slot,first,second) {
 const g=gate();let armed=true,pid=null;
 hooks[slot]=async({client,index})=>{if(armed&&index===1){armed=false;pid=(await client.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;g.reach();await g.opened;}};
 try {
  const p1=first();await g.arrived;
  const p2=second();
  const waiter=await waitFor(async()=>(await owner.query("SELECT pid FROM pg_stat_activity WHERE usename='innovatech_api' AND pid<>$1 AND wait_event_type='Lock' AND pg_blocking_pids(pid) @> ARRAY[$1::int]",[pid])).rows[0],'segunda conexión bloqueada por la primera');
  assert.notEqual(waiter.pid,pid);
  g.open();
  return await Promise.all([p1,p2]);
 } finally {g.open();hooks[slot]=null;}
}
before(async()=>{
 app=await createApp(config,{afterReceptionMovement:ctx=>hooks.after?.(ctx),afterMovement:ctx=>hooks.issue?.(ctx),clock:()=>hooks.clock?.()});
 dentist=(await owner.query('SELECT id FROM dentists ORDER BY id LIMIT 1')).rows[0].id;
 const second=(await owner.query('SELECT id FROM dentists ORDER BY id OFFSET 1 LIMIT 1')).rows[0].id;
 rec=await makeUser('ALMACENISTA RECEPCIÓN 3.3',[['ordenes.crear','solicitante_vinculado'],['inventario.recibir','laboratorio'],['inventario.leer','laboratorio'],['inventario.surtir','laboratorio']]);
 bob=await makeUser('ALMACENISTA B RECEPCIÓN 3.3',[['inventario.recibir','laboratorio'],['inventario.leer','laboratorio']]);
 recOnly=await makeUser('RECEPTOR SIN LECTURA 3.3',[['inventario.recibir','laboratorio']]);
 reader=await makeUser('CONSULTA INVENTARIO 3.3',[['inventario.leer','laboratorio']]);
 plain=await makeUser('CAPTURISTA RECEPCIÓN 3.3',[['ordenes.crear','solicitante_vinculado'],['inventario.surtir','laboratorio']]);
 recDentist=await makeUser('RECEPTOR ALCANCE DENTISTA 3.3',[['inventario.recibir','dentista',second]],false);
});
after(async()=>{await app?.close();await owner.end();await runtime.end();});

test('R01 recepción correcta con lote nuevo y lote existente: movimientos positivos, saldos por el libro mayor y comprobante exacto',async()=>{
 const s=await ownSku();const old=await ownerLot(s.skuId,'2099-06-30',null);
 const key=randomUUID(),code='NUEVO-'+key.slice(0,8);
 const r=await receive(rec,key,{reference:'REMISIÓN SINTÉTICA R01',lines:[newLot(s,code,'2099-12-31','12.5'),oldLot(s,old,'7')]});
 assert.equal(r.statusCode,201,r.body);
 const [created]=await lotByCode(s.skuId,code);assert.equal(created.expires_at,'2099-12-31');
 const body=r.json();assert.equal(body.operation_id,key);assert.equal(body.reference,'REMISIÓN SINTÉTICA R01');assert.equal(body.warehouse_id,W);
 assert.deepEqual(body.lines.map(l=>[l.lot_id,l.lot_code,l.lot_created,l.quantity,l.unit]).sort(),[[created.id,code,true,'12.5000','g'],[old.id,old.code,false,'7.0000','g']].sort());
 assert.deepEqual(await movementsOf(rec,key),[{lot_id:created.id,q:'12.5000',movement_type:'recepcion',order_id:null},{lot_id:old.id,q:'7.0000',movement_type:'recepcion',order_id:null}].sort((a,b)=>a.lot_id<b.lot_id?-1:1));
 assert.equal(await onHand(created.id),'12.5000');assert.equal(await onHand(old.id),'7.0000');
 const header=await receptionOf(rec,key);assert.equal(header.id,body.reception_id);
 // Recuperación propia y comprobante compartido coinciden con lo persistido.
 const own=await get(rec,`/api/v1/inventario/recepciones/intenciones/${key}`);assert.equal(own.statusCode,200,own.body);assert.equal(own.json().status,'confirmed');
 const shared=await get(reader,`/api/v1/inventario/recepciones/${body.reception_id}`);assert.equal(shared.statusCode,200,shared.body);
 const receipt=shared.json().receipt;assert.deepEqual(own.json().receipt,receipt);
 assert.deepEqual(Object.keys(receipt).sort(),['actor','lab_date','lines','operation_id','received_at','reception_id','reference','warehouse']);
 assert.deepEqual([receipt.reception_id,receipt.operation_id,receipt.actor.user_id,receipt.actor.display_name,receipt.reference,receipt.warehouse.warehouse_id],[body.reception_id,key,rec.id,rec.name,'REMISIÓN SINTÉTICA R01',W]);
 assert.deepEqual(receipt.lines.map(l=>[l.sku_code,l.lot_code,l.lot_expires_at,l.lot_created,l.quantity,l.unit]).sort(),[[s.code,code,'2099-12-31',true,'12.5000','g'],[s.code,old.code,'2099-06-30',false,'7.0000','g']].sort());
 assert.ok(!/request_hash|csrf|token/.test(shared.body));
});
test('R02 sin permiso, con alcance distinto de laboratorio, solo lectura o sin sesión: rechazo sin efectos',async()=>{
 const s=await ownSku();
 for(const who of [plain,reader,recDentist]) {
  const key=randomUUID(),code='DENEGADO-'+key.slice(0,8);
  const r=await receive(who,key,{lines:[newLot(s,code)]});
  assert.equal(r.statusCode,403,who.name+': '+r.body);assert.equal(r.json().code,'NO_AUTORIZADO');
  assert.equal(await operationOf(who,key),undefined);assert.deepEqual(await lotByCode(s.skuId,code),[]);
 }
 const anon=await app.inject({method:'POST',url:'/api/v1/inventario/recepciones',headers:{origin:config.origin,'idempotency-key':randomUUID()},payload:{contract_version:'1',warehouse_id:W,reference:'X',lines:[newLot(s,'ANON-1')]}});
 assert.equal(anon.statusCode,401);assert.deepEqual(await lotByCode(s.skuId,'ANON-1'),[]);
});
test('R03 SKU, lote o almacén incompatibles se rechazan como rechazo terminal sin efectos',async()=>{
 const a=await ownSku(),b=await ownSku();const lotB=await ownerLot(b.skuId);const lotA=await ownerLot(a.skuId);
 await owner.query('UPDATE skus SET active=false WHERE id=$1',[b.skuId]).catch(()=>{});
 const inactive=await ownWarehouse();await owner.query('UPDATE warehouses SET active=false WHERE id=$1',[inactive]);
 const cases=[
  ['lote de otro SKU',{lines:[{sku_id:a.skuId,lot_id:lotB.id,quantity:'1'}]},/no pertenece al SKU/],
  ['lote inexistente',{lines:[{sku_id:a.skuId,lot_id:randomUUID(),quantity:'1'}]},/inexistente/],
  ['SKU inexistente',{lines:[newLot(randomUUID(),'X-1')]},/SKU .* inexistente/],
  ['almacén inactivo',{warehouse_id:inactive,lines:[newLot(a,'X-2')]},/almacén .* inexistente o inactivo/],
  ['almacén inexistente',{warehouse_id:randomUUID(),lines:[newLot(a,'X-3')]},/almacén/],
  ['misma posición dos veces',{lines:[oldLot(a,lotA,'1'),newLot(a,lotA.code,'2099-12-31','1')]},/aparece dos veces|vencimiento/],
 ];
 for(const [name,payload,re] of cases) {
  const key=randomUUID();const r=await receive(rec,key,payload);
  assert.ok([422,409].includes(r.statusCode),name+': '+r.body);assert.match(r.json().message,re,name);
  const op=await operationOf(rec,key);assert.equal(op.status,'rejected',name);
  assert.deepEqual(await movementsOf(rec,key),[],name);assert.equal(await receptionOf(rec,key),undefined,name);
 }
 assert.equal(await onHand(lotA.id),'none');
});
test('R04 cantidades inválidas y campos no admitidos se rechazan antes de escribir',async()=>{
 const s=await ownSku();
 for(const q of ['0','0.0000','-1','1e3','1.00001','12345678901','.5','']) {
  const key=randomUUID();const r=await receive(rec,key,{lines:[newLot(s,'Q-'+key.slice(0,8),'2099-12-31',q)]});
  assert.equal(r.statusCode,422,q+': '+r.body);assert.equal(r.json().code,'RECEPCION_INCONSISTENTE');assert.equal(await operationOf(rec,key),undefined);
 }
 const base={lines:[newLot(s,'CAMPOS-1')]};
 for(const [name,payload] of [['cantidad numérica',{lines:[{...newLot(s,'N-1'),quantity:5}]}],['actor',{...base,actor_id:rec.id}],['laboratorio',{...base,laboratory_id:L}],
  ['unidad en línea',{lines:[{...newLot(s,'U-1'),unit:'g'}]}],['orden',{...base,order_id:randomUUID()}],['saldo',{lines:[{...newLot(s,'S-1'),on_hand:'10'}]}],
  ['referencia vacía',{...base,reference:'   '}],['sin referencia',{lines:base.lines,reference:undefined}],['código con espacios',{lines:[newLot(s,'CON ESPACIO')]}],
  ['lote y alta a la vez',{lines:[{...newLot(s,'AMBOS'),lot_id:randomUUID()}]}],['fecha inválida',{lines:[newLot(s,'F-1','2099-02-30')]}],
  ['demasiadas líneas',{lines:Array.from({length:101},(_,i)=>newLot(s,'L-'+i))}],['sin líneas',{lines:[]}]]) {
  const key=randomUUID();const r=await receive(rec,key,payload);assert.equal(r.statusCode,400,name+': '+r.body);assert.equal(await operationOf(rec,key),undefined,name);
 }
 const dup=await receive(rec,randomUUID(),{lines:[newLot(s,'DUP-1'),newLot(s,'DUP-1')]});assert.equal(dup.statusCode,422);assert.match(dup.json().message,/línea repetida/);
 assert.deepEqual(await lotByCode(s.skuId,'CAMPOS-1'),[]);
});
test('R05 vencimiento: solo lotes vigentes con fecha; reutilización del código y rechazo de un vencimiento distinto',async()=>{
 const s=await ownSku();
 const expired=await ownerLot(s.skuId,'2020-01-01'),undated=await ownerLot(s.skuId,null);
 for(const [lot,re] of [[expired,/vencido el 2020-01-01/],[undated,/sin fecha de vencimiento/]]) {
  const key=randomUUID();const r=await receive(rec,key,{lines:[oldLot(s,lot,'1')]});
  assert.equal(r.statusCode,409,r.body);assert.equal(r.json().code,'LOTE_NO_ELEGIBLE');assert.match(r.json().message,re);assert.equal(await onHand(lot.id),'none');
 }
 const past=await receive(rec,randomUUID(),{lines:[newLot(s,'PASADO-1','2021-05-05')]});
 assert.equal(past.statusCode,409);assert.equal(past.json().code,'LOTE_NO_ELEGIBLE');assert.deepEqual(await lotByCode(s.skuId,'PASADO-1'),[],'el lote vencido no se crea');
 hooks.clock=()=>'2026-09-30T18:00:00Z';   // 12:00 en America/Mexico_City → 2026-09-30
 try {
  const today=await receive(rec,randomUUID(),{lines:[newLot(s,'HOY-1','2026-09-30','3')]});assert.equal(today.statusCode,201,today.body);
  hooks.clock=()=>'2026-10-01T18:00:00Z';
  const tomorrow=await receive(rec,randomUUID(),{lines:[newLot(s,'HOY-1','2026-09-30','3')]});
  assert.equal(tomorrow.statusCode,409,tomorrow.body);assert.equal(tomorrow.json().code,'LOTE_NO_ELEGIBLE');
 } finally {hooks.clock=null;}
 const [hoy]=await lotByCode(s.skuId,'HOY-1');assert.equal(await onHand(hoy.id),'3.0000');
 // Mismo código y mismo vencimiento: reutiliza la identidad. Otro vencimiento: LOTE_INCOMPATIBLE sin cambios.
 assert.equal((await receive(rec,randomUUID(),{lines:[newLot(s,'REUSO-1','2099-01-01','2')]})).statusCode,201);
 const reuse=await receive(rec,randomUUID(),{lines:[newLot(s,'REUSO-1','2099-01-01','3')]});assert.equal(reuse.statusCode,201);assert.equal(reuse.json().lines[0].lot_created,false);
 const clash=await receive(rec,randomUUID(),{lines:[newLot(s,'REUSO-1','2098-01-01','4')]});
 assert.equal(clash.statusCode,409);assert.equal(clash.json().code,'LOTE_INCOMPATIBLE');assert.match(clash.json().message,/2099-01-01/);
 const lots=await lotByCode(s.skuId,'REUSO-1');assert.equal(lots.length,1);assert.equal(lots[0].expires_at,'2099-01-01');assert.equal(await onHand(lots[0].id),'5.0000');
});
test('R06 y R07 replay secuencial y ocho concurrentes: un único efecto; misma clave con otro payload se rechaza',async()=>{
 const s=await ownSku();const key=randomUUID(),payload={lines:[newLot(s,'REPLAY-'+key.slice(0,8),'2099-12-31','4')]};
 const rs=await Promise.all(Array.from({length:8},()=>receive(rec,key,payload)));
 for(const r of rs) assert.equal(r.statusCode,201,r.body);
 assert.equal(new Set(rs.map(r=>r.body)).size,1);
 const again=await receive(rec,key,payload);assert.equal(again.body,rs[0].body);
 assert.equal((await movementsOf(rec,key)).length,1);const [lot]=await lotByCode(s.skuId,payload.lines[0].new_lot.code);assert.equal(await onHand(lot.id),'4.0000');
 assert.equal((await owner.query('SELECT count(*)::int AS n FROM stock_receptions WHERE operation_id=$1',[key])).rows[0].n,1);
 const other=await receive(rec,key,{lines:[{...payload.lines[0],quantity:'5'}]});assert.equal(other.statusCode,409);assert.equal(other.json().code,'OPERACION_REUTILIZADA');
 assert.equal(await onHand(lot.id),'4.0000');
});
test('R08 dos actores con la misma clave: operaciones distintas y comprobantes sin confusión',async()=>{
 const s=await ownSku();const key=randomUUID();
 const a=await receive(rec,key,{reference:'REMISIÓN A',lines:[newLot(s,'ACTOR-A','2099-12-31','1')]});
 const b=await receive(bob,key,{reference:'REMISIÓN B',lines:[newLot(s,'ACTOR-B','2099-12-31','2')]});
 assert.equal(a.statusCode,201,a.body);assert.equal(b.statusCode,201,b.body);assert.notEqual(a.json().reception_id,b.json().reception_id);
 for(let i=0;i<2;i++) {
  const ra=(await get(rec,`/api/v1/inventario/recepciones/intenciones/${key}`)).json().receipt,rb=(await get(bob,`/api/v1/inventario/recepciones/intenciones/${key}`)).json().receipt;
  assert.deepEqual([ra.reception_id,ra.actor.user_id,ra.reference,ra.lines.map(l=>l.quantity)],[a.json().reception_id,rec.id,'REMISIÓN A',['1.0000']]);
  assert.deepEqual([rb.reception_id,rb.actor.user_id,rb.reference,rb.lines.map(l=>l.quantity)],[b.json().reception_id,bob.id,'REMISIÓN B',['2.0000']]);
 }
 const none=await get(recOnly,`/api/v1/inventario/recepciones/intenciones/${key}`);assert.equal(none.statusCode,202);assert.equal(none.json().status,'unknown');assert.ok(!none.body.includes('REMISIÓN'));
});
test('R09 fallo tras el primer movimiento: rollback de toda la recepción, incluido el lote creado',async()=>{
 const s=await ownSku();const old=await ownerLot(s.skuId,'2099-12-31','5');const key=randomUUID(),code='ROLLBACK-'+key.slice(0,8);
 hooks.after=({index})=>{if(index===1) throw new Error('fallo sintético tras el primer movimiento');};
 try {assert.equal((await receive(rec,key,{lines:[newLot(s,code,'2099-12-31','3'),oldLot(s,old,'2')]})).statusCode,503);}
 finally {hooks.after=null;}
 assert.deepEqual(await movementsOf(rec,key),[]);assert.equal(await receptionOf(rec,key),undefined);assert.equal(await operationOf(rec,key),undefined);
 assert.deepEqual(await lotByCode(s.skuId,code),[]);assert.equal(await onHand(old.id),'5.0000');
 const retry=await receive(rec,key,{lines:[newLot(s,code,'2099-12-31','3'),oldLot(s,old,'2')]});assert.equal(retry.statusCode,201,retry.body);assert.equal(await onHand(old.id),'7.0000');
});
test('R10 dos primeras recepciones concurrentes sobre una posición sin saldo previo',async()=>{
 const s=await ownSku();const lot=await ownerLot(s.skuId);assert.equal(await onHand(lot.id),'none');
 const [r1,r2]=await race('after',()=>receive(rec,randomUUID(),{lines:[oldLot(s,lot,'3')]}),()=>receive(bob,randomUUID(),{lines:[oldLot(s,lot,'4')]}));
 assert.equal(r1.statusCode,201,r1.body);assert.equal(r2.statusCode,201,r2.body);assert.equal(await onHand(lot.id),'7.0000');
 assert.equal((await owner.query("SELECT count(*)::int AS n FROM stock_movements WHERE lot_id=$1 AND movement_type='recepcion'",[lot.id])).rows[0].n,2);
});
test('R11 recepciones concurrentes al mismo lote y almacén con saldo previo, y lotes múltiples en orden inverso',async()=>{
 const s=await ownSku(),t=await ownSku();const a=await ownerLot(s.skuId,'2099-12-31','10'),b=await ownerLot(t.skuId,'2099-12-31','10');
 const [r1,r2]=await race('after',()=>receive(rec,randomUUID(),{lines:[oldLot(s,a,'1')]}),()=>receive(bob,randomUUID(),{lines:[oldLot(s,a,'2')]}));
 assert.equal(r1.statusCode,201);assert.equal(r2.statusCode,201);assert.equal(await onHand(a.id),'13.0000');
 const [x,y]=await race('after',()=>receive(rec,randomUUID(),{lines:[oldLot(s,a,'1'),oldLot(t,b,'1')]}),()=>receive(bob,randomUUID(),{lines:[oldLot(t,b,'2'),oldLot(s,a,'2')]}));
 assert.equal(x.statusCode,201,x.body);assert.equal(y.statusCode,201,y.body);assert.equal(await onHand(a.id),'16.0000');assert.equal(await onHand(b.id),'13.0000');
});
test('R12 y R18 recepción concurrente con surtido: resultados según el orden de confirmación; la faltante sigue faltante',async()=>{
 // A) La recepción confirma primero: la faltante puede surtirse después con la existencia libre nueva.
 const s=await ownSku('5');const lot=await ownerLot(s.skuId);
 const o=await reserve([s.work()]);assert.equal(o.rs[0].status,'faltante');
 const [rr,ri]=await race('after',()=>receive(rec,randomUUID(),{lines:[oldLot(s,lot,'10')]}),()=>issue(randomUUID(),{order_id:o.order_id,lines:[{reservation_id:o.rs[0].id,lot_id:lot.id,quantity:'5'}]}));
 assert.equal(rr.statusCode,201,rr.body);assert.equal(ri.statusCode,201,ri.body);assert.equal(await onHand(lot.id),'5.0000');
 assert.deepEqual((await owner.query('SELECT status,fulfilled::text AS f FROM stock_reservations WHERE id=$1',[o.rs[0].id])).rows[0],{status:'surtida',f:'5.0000'});
 // B) El surtido confirma primero con existencia previa; la recepción espera y se suma después.
 const t=await ownSku('5');const lot2=await ownerLot(t.skuId,'2099-12-31','5');
 const o2=await reserve([t.work()]);assert.equal(o2.rs[0].status,'reservada');
 const [si,sr]=await race('issue',()=>issue(randomUUID(),{order_id:o2.order_id,lines:[{reservation_id:o2.rs[0].id,lot_id:lot2.id,quantity:'5'}]}),()=>receive(rec,randomUUID(),{lines:[oldLot(t,lot2,'10')]}));
 assert.equal(si.statusCode,201,si.body);assert.equal(sr.statusCode,201,sr.body);assert.equal(await onHand(lot2.id),'10.0000');
 // R18: una recepción sin surtido no convierte la faltante en reservada.
 const u=await ownSku('5');const o3=await reserve([u.work()]);assert.equal(o3.rs[0].status,'faltante');
 assert.equal((await receive(rec,randomUUID(),{lines:[newLot(u,'R18-'+o3.order_id.slice(0,8),'2099-12-31','50')]})).statusCode,201);
 assert.deepEqual((await owner.query('SELECT status,fulfilled::text AS f FROM stock_reservations WHERE id=$1',[o3.rs[0].id])).rows[0],{status:'faltante',f:'0.0000'});
});
test('R13 creación concurrente del mismo lote en almacenes distintos: una identidad; un vencimiento discrepante se rechaza',async()=>{
 const s=await ownSku();const w2=await ownWarehouse();
 const code='CONC-'+randomUUID().slice(0,8);
 const [r1,r2]=await race('after',()=>receive(rec,randomUUID(),{lines:[newLot(s,code,'2099-12-31','1')]}),()=>receive(bob,randomUUID(),{warehouse_id:w2,lines:[newLot(s,code,'2099-12-31','2')]}));
 assert.equal(r1.statusCode,201,r1.body);assert.equal(r2.statusCode,201,r2.body);
 const lots=await lotByCode(s.skuId,code);assert.equal(lots.length,1);
 assert.deepEqual([r1.json().lines[0].lot_created,r2.json().lines[0].lot_created],[true,false]);
 assert.deepEqual([r1.json().lines[0].lot_id,r2.json().lines[0].lot_id],[lots[0].id,lots[0].id]);
 assert.equal(await onHand(lots[0].id,W),'1.0000');assert.equal(await onHand(lots[0].id,w2),'2.0000');
 const code2='CONC-'+randomUUID().slice(0,8);
 const [c1,c2]=await race('after',()=>receive(rec,randomUUID(),{lines:[newLot(s,code2,'2099-12-31','1')]}),()=>receive(bob,randomUUID(),{warehouse_id:w2,lines:[newLot(s,code2,'2098-06-30','2')]}));
 assert.equal(c1.statusCode,201,c1.body);assert.equal(c2.statusCode,409,c2.body);assert.equal(c2.json().code,'LOTE_INCOMPATIBLE');
 const l2=await lotByCode(s.skuId,code2);assert.deepEqual(l2.map(l=>l.expires_at),['2099-12-31']);assert.equal(await onHand(l2[0].id,w2),'none');
});
test('R14 un saldo por encima de numeric(14,4) se rechaza explícitamente sin efectos parciales',async()=>{
 const s=await ownSku();const big=await ownerLot(s.skuId,'2099-12-31','9999999999.0000'),small=await ownerLot(s.skuId,'2099-12-31','1');
 const key=randomUUID();
 const r=await receive(rec,key,{lines:[oldLot(s,small,'5'),oldLot(s,big,'1')]});
 assert.equal(r.statusCode,409,r.body);assert.equal(r.json().code,'CAPACIDAD_EXCEDIDA');assert.match(r.json().message,/10000000000\.0000/);
 assert.equal((await operationOf(rec,key)).status,'rejected');assert.deepEqual(await movementsOf(rec,key),[]);
 assert.equal(await onHand(big.id),'9999999999.0000');assert.equal(await onHand(small.id),'1.0000');
 const edge=await receive(rec,randomUUID(),{lines:[oldLot(s,big,'0.9999')]});assert.equal(edge.statusCode,201,edge.body);assert.equal(await onHand(big.id),'9999999999.9999');
});
test('R15 y R16 el comprobante no cambia con movimientos posteriores; historial paginado sin duplicados ni saltos',async()=>{
 const s=await ownSku('2');const key=randomUUID(),code='HIST-'+key.slice(0,8);
 const first=await receive(rec,key,{reference:'REMISIÓN HISTORIAL',lines:[newLot(s,code,'2099-12-31','10')]});assert.equal(first.statusCode,201);
 const id=first.json().reception_id;const before=(await get(reader,`/api/v1/inventario/recepciones/${id}`)).json();
 const [lot]=await lotByCode(s.skuId,code);
 for(const q of ['1','2','3']) assert.equal((await receive(rec,randomUUID(),{lines:[newLot(s,code,'2099-12-31',q)]})).statusCode,201);
 const o=await reserve([s.work()]);
 assert.equal((await issue(randomUUID(),{order_id:o.order_id,lines:[{reservation_id:o.rs[0].id,lot_id:lot.id,quantity:'2'}]})).statusCode,201);
 assert.deepEqual((await get(reader,`/api/v1/inventario/recepciones/${id}`)).json(),before,'el comprobante histórico no cambia');
 const seen=[];let cursor=null,pages=0;
 do {
  const r=await get(reader,`/api/v1/inventario/movimientos?lot_id=${lot.id}&limit=2${cursor?`&cursor=${cursor}`:''}`);assert.equal(r.statusCode,200,r.body);
  seen.push(...r.json().items);cursor=r.json().next_cursor;assert.ok(++pages<=4);
 } while(cursor);
 assert.equal(seen.length,5);assert.equal(new Set(seen.map(m=>m.movement_id)).size,5);
 const all=(await owner.query('SELECT id FROM stock_movements WHERE lot_id=$1 ORDER BY created_at DESC,id DESC',[lot.id])).rows.map(r=>r.id);
 assert.deepEqual(seen.map(m=>m.movement_id),all,'mismo conjunto y mismo orden que la base');
 assert.deepEqual(seen.map(m=>[m.direction,m.movement_type,m.quantity]),[['salida','surtido','-2.0000'],['entrada','recepcion','3.0000'],['entrada','recepcion','2.0000'],['entrada','recepcion','1.0000'],['entrada','recepcion','10.0000']]);
 assert.equal(seen[4].reference,'REMISIÓN HISTORIAL');assert.equal(seen[0].order_id,o.order_id);
 const future=await get(reader,`/api/v1/inventario/movimientos?lot_id=${lot.id}&desde=2099-01-01T00:00:00Z`);assert.deepEqual(future.json().items,[]);
});
test('R17 recuperación de respuesta perdida y cierre seguro sin payload, incluida la petición tardía y la carrera cierre-ejecución',async()=>{
 const s=await ownSku();
 // Confirmada: la recuperación devuelve el comprobante y el cierre no la cancela.
 const done=randomUUID();assert.equal((await receive(rec,done,{lines:[newLot(s,'REC-'+done.slice(0,8))]})).statusCode,201);
 const closeDone=await close(rec,done);assert.equal(closeDone.statusCode,200);assert.equal(closeDone.json().status,'confirmed');
 assert.equal((await get(rec,`/api/v1/inventario/recepciones/intenciones/${done}`)).json().status,'confirmed');
 // Desconocida: se cierra; la petición tardía queda rechazada y sin efectos; el cierre es idempotente.
 const lost=randomUUID(),code='TARDIA-'+lost.slice(0,8);
 const unknown=await get(rec,`/api/v1/inventario/recepciones/intenciones/${lost}`);assert.equal(unknown.statusCode,202);assert.equal(unknown.json().status,'unknown');
 const closed=await close(rec,lost);assert.equal(closed.statusCode,200,closed.body);assert.equal(closed.json().status,'closed');
 assert.equal((await close(rec,lost)).json().closed_at,closed.json().closed_at);
 const late=await receive(rec,lost,{lines:[newLot(s,code)]});assert.equal(late.statusCode,409,late.body);assert.equal(late.json().code,'OPERACION_CERRADA');
 assert.deepEqual(await lotByCode(s.skuId,code),[]);assert.deepEqual(await movementsOf(rec,lost),[]);
 assert.equal((await get(rec,`/api/v1/inventario/recepciones/intenciones/${lost}`)).json().status,'closed');
 // El cierre de un actor no afecta la misma clave de otro.
 assert.equal((await receive(bob,lost,{lines:[newLot(s,'BOB-'+lost.slice(0,8))]})).statusCode,201);
 // Sin permiso no se cierra.
 assert.equal((await close(reader,randomUUID())).statusCode,403);
 // Carrera: la recepción en curso tiene la clave; el cierre espera ese bloqueo y encuentra la recepción confirmada.
 const racing=randomUUID();
 const [posted,closing]=await race('after',()=>receive(rec,racing,{lines:[newLot(s,'CARRERA-'+racing.slice(0,8))]}),()=>close(rec,racing));
 assert.equal(posted.statusCode,201,posted.body);assert.equal(closing.statusCode,200,closing.body);assert.equal(closing.json().status,'confirmed');
 assert.equal((await owner.query('SELECT count(*)::int AS n FROM recepcion_intent_closures WHERE operation_id=$1',[racing])).rows[0].n,0);
 // La otra dirección: el cierre confirma primero dentro de su transacción y la petición espera y se rechaza.
 const second=randomUUID();const c=await runtime.connect();
 try {
  await c.query('BEGIN');await c.query('SELECT public.intent_key_lock($1,$2,$3)',[L,rec.id,second]);
  await c.query("INSERT INTO recepcion_intent_closures(laboratory_id,actor_id,operation_id,reason) VALUES($1,$2,$3,'cierre manual en transacción')",[L,rec.id,second]);
  const pid=(await c.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
  const posting=receive(rec,second,{lines:[newLot(s,'ESPERA-'+second.slice(0,8))]});
  await waitFor(async()=>(await owner.query("SELECT 1 FROM pg_stat_activity WHERE usename='innovatech_api' AND pid<>$1 AND wait_event_type='Lock' AND pg_blocking_pids(pid) @> ARRAY[$1::int]",[pid])).rowCount,'recepción bloqueada por el cierre');
  await c.query('COMMIT');
  const r=await posting;assert.equal(r.statusCode,409,r.body);assert.equal(r.json().code,'OPERACION_CERRADA');
 } finally {await c.query('ROLLBACK').catch(()=>{});c.release();}
 assert.deepEqual(await lotByCode(s.skuId,'ESPERA-'+second.slice(0,8)),[]);
});
test('Q1-Q5 consultas: autorización, filtros estrictos, lotes recibibles, listado paginado y comprobante compartido',async()=>{
 const s=await ownSku();const old=await ownerLot(s.skuId,'2020-01-01','4'),nodate=await ownerLot(s.skuId,null),good=await ownerLot(s.skuId,'2099-12-31','6');
 const cat=`/api/v1/inventario/recepcion/catalogo?q=${s.code}`;
 for(const who of [rec,recOnly,reader]) {const r=await get(who,cat);assert.equal(r.statusCode,200,r.body);assert.deepEqual(r.json().skus.map(x=>[x.sku_id,x.unit]),[[s.skuId,'g']]);assert.ok(r.json().warehouses.some(w=>w.warehouse_id===W));}
 for(const who of [plain,recDentist]) assert.equal((await get(who,cat)).statusCode,403);
 assert.equal((await get(null,cat)).statusCode,401);
 const lots=await get(recOnly,`/api/v1/inventario/recepcion/lotes?sku_id=${s.skuId}&warehouse_id=${W}`);assert.equal(lots.statusCode,200,lots.body);
 const by=Object.fromEntries(lots.json().lots.map(l=>[l.lot_id,l]));
 assert.deepEqual([by[good.id].receivable,by[good.id].on_hand,by[old.id].receivable,by[old.id].not_receivable_reason,by[nodate.id].receivable,by[nodate.id].not_receivable_reason],[true,'6.0000',false,'vencido el 2020-01-01',false,'sin fecha de vencimiento']);
 assert.equal(lots.json().timezone,'America/Mexico_City');
 assert.equal((await get(rec,`/api/v1/inventario/recepcion/lotes?sku_id=${s.skuId}&warehouse_id=${randomUUID()}`)).statusCode,422);
 assert.equal((await get(rec,`/api/v1/inventario/recepcion/lotes?sku_id=${s.skuId}&warehouse_id=${W}&laboratory_id=${L}`)).statusCode,400);
 // Q3 y Q4 exigen inventario.leer: quien solo recibe no los consulta.
 const keys=[];for(let i=0;i<3;i++){const k=randomUUID();keys.push(k);assert.equal((await receive(rec,k,{reference:'LISTA '+i,lines:[oldLot(s,good,'1')]})).statusCode,201);}
 const ids=[];for(const k of keys) ids.push((await receptionOf(rec,k)).id);
 assert.equal((await get(recOnly,'/api/v1/inventario/recepciones')).statusCode,403);assert.equal((await get(recOnly,`/api/v1/inventario/recepciones/${ids[0]}`)).statusCode,403);
 assert.equal((await get(recOnly,`/api/v1/inventario/movimientos?lot_id=${good.id}`)).statusCode,403);
 const seen=[];let cursor=null;
 for(let i=0;i<6&&seen.filter(x=>ids.includes(x.reception_id)).length<3;i++) {
  const r=await get(reader,`/api/v1/inventario/recepciones?limit=1${cursor?`&cursor=${cursor}`:''}`);assert.equal(r.statusCode,200,r.body);seen.push(...r.json().items);cursor=r.json().next_cursor;
 }
 assert.deepEqual(seen.filter(x=>ids.includes(x.reception_id)).map(x=>x.reception_id),[...ids].reverse());assert.equal(new Set(seen.map(x=>x.reception_id)).size,seen.length);
 assert.deepEqual(Object.keys(seen[0]).sort(),['actor_name','lab_date','lines','operation_id','received_at','reception_id','reference','warehouse_code']);
 assert.equal((await get(reader,`/api/v1/inventario/recepciones/${randomUUID()}`)).statusCode,404);
 for(const url of ['/api/v1/inventario/recepciones?cursor=abc','/api/v1/inventario/recepciones?limit=500','/api/v1/inventario/movimientos','/api/v1/inventario/movimientos?lot_id=x',
  `/api/v1/inventario/movimientos?lot_id=${good.id}&desde=2026-10-01T00:00:00Z&hasta=2026-09-01T00:00:00Z`,`/api/v1/inventario/movimientos?lot_id=${good.id}&order_id=${randomUUID()}`])
  assert.equal((await get(reader,url)).statusCode,400,url);
});
