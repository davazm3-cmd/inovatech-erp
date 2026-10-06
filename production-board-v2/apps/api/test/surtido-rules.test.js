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
// Fase 3.1 · reglas H1 (reserva protegida, faltante sin protección, elegibilidad de lotes por
// fecha del laboratorio, estados tras surtido). PostgreSQL real, base sintética de regresión.
// Cada prueba crea su propio SKU, variante, receta y lotes con fecha explícita: E y C dependen
// solo de la prueba. Oráculo independiente para E, C y L escrito aquí, no importado del código.
// Tiempo: las pruebas P09, P10 y P11 usan un instante controlado por costura en proceso (clock),
// nunca por HTTP ni cambiando el reloj del sistema; el resto corre con el reloj real.
const config=localConfig();
const owner=new pg.Pool(ownerDb(config));
const runtime=new pg.Pool({...config.db,max:8});
const L=config.labId,W=config.defaultWarehouseId,TZ=config.laboratoryTimezone;
const hooks={after:null,clock:null};
let app,wh,dentist;
const headers=u=>({cookie:`innovatech_session=${u.token}`,origin:config.origin,'x-csrf-token':u.csrf});
const waitFor=async(fn,what,timeout=4000)=>{const t0=Date.now();for(;;){const v=await fn();if(v) return v;if(Date.now()-t0>timeout) throw new Error('timeout esperando '+what);await new Promise(r=>setTimeout(r,20));}};
const gate=()=>{let open,reached;const opened=new Promise(r=>open=r),arrived=new Promise(r=>reached=r);return {opened,arrived,reach:()=>reached(),open:()=>open()};};
async function makeUser(name,grants) {
 const id=randomUUID(),token=secret(),csrf=secret();
 await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)',[L,id,name]);
 await owner.query('INSERT INTO user_dentist_links VALUES($1,$2,$3)',[L,id,dentist]);
 for(const [permission,scope] of grants) await owner.query('INSERT INTO user_grants VALUES($1,$2,$3,$4,$5,null)',[randomUUID(),L,id,permission,scope]);
 await owner.query("INSERT INTO sessions(token_hash,laboratory_id,user_id,csrf_token,expires_at) VALUES($1,$2,$3,$4,now()+interval '1 hour')",[digest(token),L,id,csrf]);
 return {id,token,csrf};
}
// SKU propio con receta de `perUnit` gramos por unidad de trabajo, en una variante dental propia.
async function ownSku(perUnit) {
 const skuId=randomUUID(),itemId=randomUUID();
 const c=await owner.connect();
 try {
  await c.query('BEGIN');
  await c.query("INSERT INTO skus(laboratory_id,id,code,display_name,unit,synthetic) VALUES($1,$2,$3,'Material fixture H1 · SINTÉTICO','g',true)",[L,skuId,'SKU-H1-'+skuId.slice(0,8)]);
  await c.query("INSERT INTO catalog_items(laboratory_id,id,category) VALUES($1,$2,'removible')",[L,itemId]);
  await c.query("INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic) VALUES($1,$2,1,'Prótesis total · fixture H1','conjunto_sintetico','dental-v1/total',true)",[L,itemId]);
  await c.query("INSERT INTO recipe_versions(laboratory_id,catalog_item_id,catalog_item_version,recipe_version,reason,synthetic) VALUES($1,$2,1,1,'fixture H1',true)",[L,itemId]);
  await c.query("INSERT INTO recipe_lines(laboratory_id,catalog_item_id,catalog_item_version,recipe_version,line,sku_id,quantity,unit) VALUES($1,$2,1,1,1,$3,$4::numeric,'g')",[L,itemId,skuId,perUnit]);
  await c.query('INSERT INTO recipes(laboratory_id,catalog_item_id,catalog_item_version,current_recipe_version) VALUES($1,$2,1,1)',[L,itemId]);
  await c.query('COMMIT');
 } catch(e) {await c.query('ROLLBACK');throw e;} finally {c.release();}
 const item={category:'removible',catalog_item_id:itemId,catalog_item_version:'1',unit:'conjunto_sintetico',details_schema_version:'dental-v1/total'};
 return {skuId,work:(q='1')=>({client_work_key:randomUUID(),category:'removible',catalog_item_id:itemId,catalog_item_version:'1',quantity:q,unit:item.unit,details_schema_version:item.details_schema_version,details:emptyDental('total')})};
}
// Lote con fecha explícita (null = sin fecha) y recepción inicial en el libro mayor.
async function lot(skuId,quantity,expiresAt='2099-12-31') {
 const id=randomUUID();
 await owner.query('INSERT INTO stock_lots(laboratory_id,id,sku_id,code,expires_at) VALUES($1,$2,$3,$4,$5::date)',[L,id,skuId,'LOTE-H1-'+id.slice(0,8),expiresAt]);
 if(quantity) await owner.query("INSERT INTO stock_movements(laboratory_id,id,sku_id,lot_id,warehouse_id,movement_type,quantity,unit,actor_id,reason) VALUES($1,$2,$3,$4,$5,'recepcion',$6::numeric,'g',$7,'fixture H1')",[L,randomUUID(),skuId,id,W,quantity,wh.id]);
 return id;
}
async function reserve(works) {
 const r=await app.inject({method:'POST',url:'/api/v1/orders',headers:{...headers(wh),'idempotency-key':randomUUID()},payload:{header:{patient_reference:'PACIENTE SINTÉTICO H1',requesting_dentist_id:dentist,origin_channel:'ensayo'},works}});
 assert.equal(r.statusCode,201,r.body);
 const ev=(await owner.query('SELECT id FROM business_events WHERE laboratory_id=$1 AND order_id=$2',[L,r.json().order_id])).rows[0];
 const errors=[];
 const d=createDispatcher(runtime,config,{eventIds:[ev.id],batch:1,onError:e=>errors.push(e),consumers:{orden_enviada:[{name:RESERVATION_CONSUMER,handle:(c,cfg,e)=>inventoryReservationConsumer(c,cfg,e,{clock:hooks.clock})}]}});
 assert.equal((await d.tick()).published,1,JSON.stringify(errors.map(e=>e.message)));
 const rows=(await owner.query('SELECT id,work_id,sku_id,status,quantity::text AS quantity,fulfilled::text AS fulfilled FROM stock_reservations WHERE source_event_id=$1 ORDER BY id',[ev.id])).rows;
 return {order_id:r.json().order_id,rs:rows,r:rows[0]};
}
const issue=(key,payload)=>app.inject({method:'POST',url:'/api/v1/inventario/surtidos',headers:{...headers(wh),'idempotency-key':key},payload:{contract_version:'1',...payload}});
const line=(reservation_id,lot_id,quantity)=>({reservation_id,lot_id,quantity});
// Oráculo del contrato: E = on_hand de lotes elegibles a la fecha; C = pendiente de reservadas; L = max(0, E−C).
async function ecl(skuId,labDate=null) {
 const date=labDate??(await owner.query('SELECT (clock_timestamp() AT TIME ZONE $1)::date::text AS d',[TZ])).rows[0].d;
 return (await owner.query(`SELECT e::text AS e,c::text AS c,greatest(0,e-c)::text AS l FROM (SELECT
  (SELECT coalesce(sum(b.on_hand),0) FROM stock_balances b JOIN stock_lots lo ON (lo.laboratory_id,lo.id)=(b.laboratory_id,b.lot_id) WHERE b.laboratory_id=$1 AND b.warehouse_id=$2 AND b.sku_id=$3 AND lo.expires_at IS NOT NULL AND lo.expires_at>=$4::date) AS e,
  (SELECT coalesce(sum(quantity-fulfilled),0) FROM stock_reservations WHERE laboratory_id=$1 AND warehouse_id=$2 AND sku_id=$3 AND status='reservada') AS c) x`,[L,W,skuId,date])).rows[0];
}
const onHand=async lotId=>(await owner.query("SELECT coalesce((SELECT on_hand::text FROM stock_balances WHERE lot_id=$1),'0') AS v",[lotId])).rows[0].v;
const reservation=async id=>(await owner.query('SELECT fulfilled::text AS fulfilled,quantity::text AS quantity,status FROM stock_reservations WHERE id=$1',[id])).rows[0];
const movementsOf=async key=>(await owner.query('SELECT count(*)::int AS n FROM stock_movements WHERE operation_id=$1',[key])).rows[0].n;
async function expectReject(key,payload,code,skuId,lots) {
 const before={ecl:await ecl(skuId),lots:await Promise.all(lots.map(onHand)),rs:await Promise.all(payload.lines.map(l=>reservation(l.reservation_id)))};
 const r=await issue(key,payload);
 assert.equal(r.statusCode,409,r.body);assert.equal(r.json().code,code,r.body);
 assert.deepEqual({ecl:await ecl(skuId),lots:await Promise.all(lots.map(onHand)),rs:await Promise.all(payload.lines.map(l=>reservation(l.reservation_id)))},before,'efectos tras el rechazo');
 assert.equal(await movementsOf(key),0);
 return r;
}
// Carrera controlada: la primera petición se detiene tras su primer movimiento con los bloqueos
// tomados y publica el pid de su conexión; la segunda debe estar bloqueada por ese pid concreto.
async function race(first,second) {
 const g=gate();let armed=true,firstPid=null;
 hooks.after=async({client,index})=>{if(armed&&index===1){armed=false;firstPid=(await client.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;g.reach();await g.opened;}};
 try {
  const p1=first();await g.arrived;
  const p2=second();
  const waiter=await waitFor(async()=>(await owner.query("SELECT pid FROM pg_stat_activity WHERE usename='innovatech_api' AND pid<>$1 AND wait_event_type='Lock' AND pg_blocking_pids(pid) @> ARRAY[$1::int]",[firstPid])).rows[0],'segunda conexión bloqueada por la primera');
  assert.notEqual(waiter.pid,firstPid);
  g.open();
  return Promise.all([p1,p2]);
 } finally {g.open();hooks.after=null;}
}
before(async()=>{
 app=await createApp(config,{afterMovement:ctx=>hooks.after?.(ctx),clock:()=>hooks.clock?.()});
 dentist=(await owner.query('SELECT id FROM dentists ORDER BY id LIMIT 1')).rows[0].id;
 wh=await makeUser('ALMACENISTA H1 SINTÉTICO',[['ordenes.crear','solicitante_vinculado'],['inventario.surtir','laboratorio']]);
});
after(async()=>{await app?.close();await owner.end();await runtime.end();});

test('P01 E=10: A queda reservada y B faltante; B no puede surtir ni 1',async()=>{
 const {skuId,work}=await ownSku('10');const l1=await lot(skuId,'10');
 const A=await reserve([work()]),B=await reserve([work()]);
 assert.equal(A.r.status,'reservada');assert.equal(B.r.status,'faltante');
 assert.deepEqual(await ecl(skuId),{e:'10.0000',c:'10.0000',l:'0'});
 await expectReject(randomUUID(),{order_id:B.order_id,warehouse_id:W,lines:[line(B.r.id,l1,'1')]},'COBERTURA_INSUFICIENTE',skuId,[l1]);
});
test('P02 y P13 una recepción elegible de 4 permite surtir 4 a la faltante, nunca 5; la faltante conserva su estado y no crea compromiso',async()=>{
 const {skuId,work}=await ownSku('10');const l1=await lot(skuId,'10');
 const A=await reserve([work()]),B=await reserve([work()]);assert.equal(B.r.status,'faltante');
 const l2=await lot(skuId,'4');
 assert.deepEqual(await ecl(skuId),{e:'14.0000',c:'10.0000',l:'4.0000'});
 // Se pide contra l1 (10 físicas) para que el límite físico no sea el que decide: F=5 > L=4 → cobertura.
 await expectReject(randomUUID(),{order_id:B.order_id,warehouse_id:W,lines:[line(B.r.id,l1,'5')]},'COBERTURA_INSUFICIENTE',skuId,[l1,l2]);
 const ok=await issue(randomUUID(),{order_id:B.order_id,warehouse_id:W,lines:[line(B.r.id,l2,'4')]});
 assert.equal(ok.statusCode,201,ok.body);
 assert.deepEqual(await reservation(B.r.id),{fulfilled:'4.0000',quantity:'10.0000',status:'faltante'});
 assert.deepEqual(await ecl(skuId),{e:'10.0000',c:'10.0000',l:'0'});   // C intacto: la faltante no protege
 assert.equal(await onHand(l2),'0.0000');assert.equal((await reservation(A.r.id)).status,'reservada');
});
test('P03 dos faltantes concurrentes compiten por 4 unidades libres: el total entregado no excede 4',async()=>{
 const {skuId,work}=await ownSku('10');const l1=await lot(skuId,'10');
 await reserve([work()]);const B1=await reserve([work()]),B2=await reserve([work()]);
 assert.equal(B1.r.status,'faltante');assert.equal(B2.r.status,'faltante');
 await lot(skuId,'4');                                        // E=14, C=10 → L=4 libres
 // Ambas piden 3 contra l1 (10 físicas): la segunda no cabe por cobertura, no por existencia del lote.
 const [r1,r2]=await race(()=>issue(randomUUID(),{order_id:B1.order_id,warehouse_id:W,lines:[line(B1.r.id,l1,'3')]}),()=>issue(randomUUID(),{order_id:B2.order_id,warehouse_id:W,lines:[line(B2.r.id,l1,'3')]}));
 assert.equal(r1.statusCode,201,r1.body);assert.equal(r2.statusCode,409,r2.body);assert.equal(r2.json().code,'COBERTURA_INSUFICIENTE');
 assert.equal(await onHand(l1),'7.0000');assert.equal((await reservation(B1.r.id)).fulfilled,'3.0000');assert.equal((await reservation(B2.r.id)).fulfilled,'0.0000');
 assert.deepEqual(await ecl(skuId),{e:'11.0000',c:'10.0000',l:'1.0000'});
});
test('P04 petición mixta R=5 y F=4 con E=14, C=10: acepta y deja E=5, C=5',async()=>{
 const {skuId,work}=await ownSku('10');const l1=await lot(skuId,'10');
 const A=await reserve([work()]),B=await reserve([work()]);const l2=await lot(skuId,'4');
 assert.deepEqual(await ecl(skuId),{e:'14.0000',c:'10.0000',l:'4.0000'});
 // Las dos reservas son de órdenes distintas: el comando surte una orden por petición. Se prueba la
 // mezcla con una orden que tiene una reserva reservada y otra faltante (dos trabajos, misma orden).
 const {skuId:s2,work:w2}=await ownSku('10');const m1=await lot(s2,'10');
 const AB=await reserve([w2(),w2()]);   // primer trabajo: reservada (10 ≤ 10); segundo: faltante (10 > 0)
 assert.deepEqual(AB.rs.map(x=>x.status).sort(),['faltante','reservada']);
 const m2=await lot(s2,'4');
 const res=AB.rs.find(x=>x.status==='reservada'),fal=AB.rs.find(x=>x.status==='faltante');
 const ok=await issue(randomUUID(),{order_id:AB.order_id,warehouse_id:W,lines:[line(res.id,m1,'5'),line(fal.id,m2,'4')]});
 assert.equal(ok.statusCode,201,ok.body);
 assert.deepEqual(await ecl(s2),{e:'5.0000',c:'5.0000',l:'0'});
 assert.deepEqual(await reservation(res.id),{fulfilled:'5.0000',quantity:'10.0000',status:'reservada'});
 assert.deepEqual(await reservation(fal.id),{fulfilled:'4.0000',quantity:'10.0000',status:'faltante'});
 void A;void B;void l1;void l2;
});
test('P05 petición mixta R=5 y F=5 con E=14, C=10: rechaza sin efectos',async()=>{
 const {skuId,work}=await ownSku('10');const m1=await lot(skuId,'10');
 const AB=await reserve([work(),work()]);const m2=await lot(skuId,'5');
 const res=AB.rs.find(x=>x.status==='reservada'),fal=AB.rs.find(x=>x.status==='faltante');
 assert.deepEqual(await ecl(skuId),{e:'15.0000',c:'10.0000',l:'5.0000'});
 // E=15 aquí; para E=14 exacto se surte 1 de la reservada antes (E=14, C=9) y luego R=5, F=5: 14−5 ≥ 9 pasa.
 // El ejemplo del contrato exige E=14, C=10: se construye con lote de 4.
 const {skuId:s3,work:w3}=await ownSku('10');const n1=await lot(s3,'10');const AB3=await reserve([w3(),w3()]);const n2=await lot(s3,'4');
 const res3=AB3.rs.find(x=>x.status==='reservada'),fal3=AB3.rs.find(x=>x.status==='faltante');
 assert.deepEqual(await ecl(s3),{e:'14.0000',c:'10.0000',l:'4.0000'});
 const rej=await expectReject(randomUUID(),{order_id:AB3.order_id,warehouse_id:W,lines:[line(res3.id,n1,'5'),line(fal3.id,n2,'4'),line(fal3.id,n1,'1')]},'COBERTURA_INSUFICIENTE',s3,[n1,n2]);
 assert.match(rej.json().message,/E=14\.0000.*C=10\.0000.*R=5\.0000.*F=5\.0000/);
 void m1;void m2;void res;void fal;
});
test('P06 varias líneas y lotes se agregan por reserva, por posición y por SKU',async()=>{
 const {skuId,work}=await ownSku('10');const l1=await lot(skuId,'6'),l2=await lot(skuId,'8');
 const A=await reserve([work()]);assert.equal(A.r.status,'reservada');
 // por posición: 4+3 al lote de 6 excede aunque cada línea quepa → líneas repetidas se rechazan; se usa otra reserva del mismo SKU
 const AB=await reserve([work(),work()]);   // ambas faltante (L=4 tras A)
 const [x,y]=AB.rs;
 await expectReject(randomUUID(),{order_id:AB.order_id,warehouse_id:W,lines:[line(x.id,l1,'3'),line(y.id,l1,'3')]},'COBERTURA_INSUFICIENTE',skuId,[l1,l2]);   // F=6 > L=4
 const r=await issue(randomUUID(),{order_id:A.order_id,warehouse_id:W,lines:[line(A.r.id,l1,'6'),line(A.r.id,l2,'4')]});
 assert.equal(r.statusCode,201,r.body);
 assert.deepEqual(await reservation(A.r.id),{fulfilled:'10.0000',quantity:'10.0000',status:'surtida'});
 assert.equal(await onHand(l1),'0.0000');assert.equal(await onHand(l2),'4.0000');
 assert.deepEqual(await ecl(skuId),{e:'4.0000',c:'0',l:'4.0000'});
});
test('P07 lote vencido: no respalda una nueva reservada y no admite surtido',async()=>{
 const {skuId,work}=await ownSku('10');const old=await lot(skuId,'10','2020-01-01');
 const A=await reserve([work()]);assert.equal(A.r.status,'faltante');
 assert.deepEqual(await ecl(skuId),{e:'0',c:'0',l:'0'});
 const r=await issue(randomUUID(),{order_id:A.order_id,warehouse_id:W,lines:[line(A.r.id,old,'1')]});
 assert.equal(r.statusCode,409,r.body);assert.equal(r.json().code,'LOTE_NO_ELEGIBLE');assert.match(r.json().message,/vencid/);
 assert.equal(await onHand(old),'10.0000');
});
test('P08 lote sin fecha: mismo resultado, con error explícito',async()=>{
 const {skuId,work}=await ownSku('10');const nd=await lot(skuId,'10',null);
 const A=await reserve([work()]);assert.equal(A.r.status,'faltante');
 const r=await issue(randomUUID(),{order_id:A.order_id,warehouse_id:W,lines:[line(A.r.id,nd,'1')]});
 assert.equal(r.statusCode,409,r.body);assert.equal(r.json().code,'LOTE_NO_ELEGIBLE');assert.match(r.json().message,/sin fecha de vencimiento/);
 assert.equal(await onHand(nd),'10.0000');
});
test('P09 lote que vence hoy es elegible; mañana no (instante controlado en la zona configurada)',async()=>{
 const {skuId,work}=await ownSku('10');const today=await lot(skuId,'10','2026-09-30');
 hooks.clock=()=>'2026-09-30T18:00:00Z';   // 12:00 en America/Mexico_City → fecha 2026-09-30
 try {
  const A=await reserve([work()]);assert.equal(A.r.status,'reservada');
  assert.equal((await issue(randomUUID(),{order_id:A.order_id,warehouse_id:W,lines:[line(A.r.id,today,'2')]})).statusCode,201);
  hooks.clock=()=>'2026-10-01T18:00:00Z';   // 12:00 del día siguiente → el lote ya no es elegible
  const r=await issue(randomUUID(),{order_id:A.order_id,warehouse_id:W,lines:[line(A.r.id,today,'2')]});
  assert.equal(r.statusCode,409,r.body);assert.equal(r.json().code,'LOTE_NO_ELEGIBLE');
  assert.equal(await onHand(today),'8.0000');assert.equal((await reservation(A.r.id)).fulfilled,'2.0000');
 } finally {hooks.clock=null;}
});
test('P10 la función de fecha compartida produce la fecha correcta a ambos lados de medianoche (instantes explícitos)',async()=>{
 const {labDateSql}=await import('../src/stock-availability.js');
 const at=async(instant,tz)=>(await runtime.query(labDateSql,[instant,tz])).rows[0].lab_date;
 assert.equal(await at('2026-09-27T05:59:59Z','America/Mexico_City'),'2026-09-26');
 assert.equal(await at('2026-09-27T06:00:00Z','America/Mexico_City'),'2026-09-27');
 assert.equal(await at('2026-09-27T05:59:59Z','Etc/UTC'),'2026-09-27');
 assert.equal(await at('2026-09-27T06:00:00Z',TZ),(await runtime.query("SELECT ('2026-09-27T06:00:00Z'::timestamptz AT TIME ZONE $1)::date::text AS d",[TZ])).rows[0].d);
 await assert.rejects(runtime.query(labDateSql,['2026-09-27T06:00:00Z','Zona/Inexistente']));
});
test('P11 E<C por vencimiento: rechazo por déficit sin reasignar ni alterar compromisos',async()=>{
 const {skuId,work}=await ownSku('10');const soon=await lot(skuId,'10','2026-09-30'),later=await lot(skuId,'3','2099-12-31');
 hooks.clock=()=>'2026-09-30T18:00:00Z';
 try {
  const A=await reserve([work()]);assert.equal(A.r.status,'reservada');   // E=13, C=10
  hooks.clock=()=>'2026-10-01T18:00:00Z';                                  // E=3 < C=10
  assert.deepEqual(await ecl(skuId,'2026-10-01'),{e:'3.0000',c:'10.0000',l:'0'});
  const r=await issue(randomUUID(),{order_id:A.order_id,warehouse_id:W,lines:[line(A.r.id,later,'1')]});
  assert.equal(r.statusCode,409,r.body);assert.equal(r.json().code,'COBERTURA_INSUFICIENTE');
  assert.deepEqual(await reservation(A.r.id),{fulfilled:'0.0000',quantity:'10.0000',status:'reservada'});
  assert.equal(await onHand(soon),'10.0000');assert.equal(await onHand(later),'3.0000');
 } finally {hooks.clock=null;}
});
test('P12 parcial de reservada: conserva estado y reduce su pendiente protegido',async()=>{
 const {skuId,work}=await ownSku('10');const l1=await lot(skuId,'10');
 const A=await reserve([work()]);
 assert.equal((await issue(randomUUID(),{order_id:A.order_id,warehouse_id:W,lines:[line(A.r.id,l1,'4')]})).statusCode,201);
 assert.deepEqual(await reservation(A.r.id),{fulfilled:'4.0000',quantity:'10.0000',status:'reservada'});
 assert.deepEqual(await ecl(skuId),{e:'6.0000',c:'6.0000',l:'0'});
});
test('P14 surtido completo: surtida; un intento posterior se rechaza',async()=>{
 const {skuId,work}=await ownSku('10');const l1=await lot(skuId,'10');
 const A=await reserve([work()]);
 assert.equal((await issue(randomUUID(),{order_id:A.order_id,warehouse_id:W,lines:[line(A.r.id,l1,'10')]})).statusCode,201);
 assert.deepEqual(await reservation(A.r.id),{fulfilled:'10.0000',quantity:'10.0000',status:'surtida'});
 const r=await issue(randomUUID(),{order_id:A.order_id,warehouse_id:W,lines:[line(A.r.id,l1,'1')]});
 assert.equal(r.statusCode,409);assert.equal(r.json().code,'RESERVA_NO_SURTIBLE');
});
test('P15 replay concurrente con la misma clave: un único efecto',async()=>{
 const {skuId,work}=await ownSku('10');const l1=await lot(skuId,'10');
 const A=await reserve([work()]);const key=randomUUID(),payload={order_id:A.order_id,warehouse_id:W,lines:[line(A.r.id,l1,'3')]};
 const rs=await Promise.all(Array.from({length:8},()=>issue(key,payload)));
 for(const r of rs) assert.equal(r.statusCode,201,r.body);
 assert.equal(new Set(rs.map(r=>r.body)).size,1);assert.equal(await movementsOf(key),1);
 assert.equal(await onHand(l1),'7.0000');assert.equal((await reservation(A.r.id)).fulfilled,'3.0000');
});
test('P16 fallo tras el primer movimiento: rollback de todos los efectos',async()=>{
 const {skuId,work}=await ownSku('10');const l1=await lot(skuId,'5'),l2=await lot(skuId,'5');
 const A=await reserve([work()]);const key=randomUUID();
 hooks.after=({index})=>{if(index===1) throw new Error('fallo sintético H1');};
 try {assert.equal((await issue(key,{order_id:A.order_id,warehouse_id:W,lines:[line(A.r.id,l1,'2'),line(A.r.id,l2,'2')]})).statusCode,503);}
 finally {hooks.after=null;}
 assert.equal(await movementsOf(key),0);assert.equal(await onHand(l1),'5.0000');assert.equal(await onHand(l2),'5.0000');
 assert.deepEqual(await reservation(A.r.id),{fulfilled:'0.0000',quantity:'10.0000',status:'reservada'});
 assert.equal((await owner.query("SELECT count(*)::int AS n FROM business_events WHERE operation_id=$1 AND type='material_surtido'",[key])).rows[0].n,0);
});
test('P17 peticiones multilínea inversas bajo solapamiento: respetan el protocolo de bloqueos',async()=>{
 const {skuId:s1,work:w1}=await ownSku('10');const {skuId:s2,work:w2}=await ownSku('10');
 const a1=await lot(s1,'10'),a2=await lot(s2,'10');
 const A=await reserve([w1(),w2()]);assert.deepEqual(A.rs.map(x=>x.status),['reservada','reservada']);
 const [x,y]=A.rs;
 const [r1,r2]=await race(()=>issue(randomUUID(),{order_id:A.order_id,warehouse_id:W,lines:[line(x.id,x.sku_id===s1?a1:a2,'2'),line(y.id,y.sku_id===s1?a1:a2,'2')]}),
  ()=>issue(randomUUID(),{order_id:A.order_id,warehouse_id:W,lines:[line(y.id,y.sku_id===s1?a1:a2,'2'),line(x.id,x.sku_id===s1?a1:a2,'2')]}));
 assert.equal(r1.statusCode,201,r1.body);assert.equal(r2.statusCode,201,r2.body);
 assert.equal((await reservation(x.id)).fulfilled,'4.0000');assert.equal((await reservation(y.id)).fulfilled,'4.0000');
 assert.equal(await onHand(a1),'6.0000');assert.equal(await onHand(a2),'6.0000');
});
