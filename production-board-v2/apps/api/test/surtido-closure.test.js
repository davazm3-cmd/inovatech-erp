import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import {createApp} from '../src/app.js';
import {createDispatcher} from '../src/dispatcher.js';
import {registerSurtido} from '../src/surtido.js';
import {labDateSql,evaluationInstant} from '../src/stock-availability.js';
import {localConfig,ownerDb} from '../src/config.js';
import {ApiError,digest,secret} from '../src/security.js';
import {emptyDental} from '../../../shared/dental-model.mjs';
// Cierre de la Fase 3.1 · Z1 (zona horaria confirmada), T1 (agregados R y F sin límite individual)
// y T2 (un único instante del que se derivan at y lab_date). PostgreSQL real, base sintética de
// regresión, fixtures propios. Las reservas de T1 se obtienen por el flujo real (orden → evento →
// consumidor); solo SKU, receta, lotes y recepciones se preparan por SQL del owner.
const config=localConfig();
const owner=new pg.Pool(ownerDb(config));
const runtime=new pg.Pool({...config.db,max:6});
const L=config.labId,W=config.defaultWarehouseId,TZ=config.laboratoryTimezone;
let app,wh,dentist;
const headers=u=>({cookie:`innovatech_session=${u.token}`,origin:config.origin,'x-csrf-token':u.csrf});
async function makeUser(name,grants) {
 const id=randomUUID(),token=secret(),csrf=secret();
 await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)',[L,id,name]);
 await owner.query('INSERT INTO user_dentist_links VALUES($1,$2,$3)',[L,id,dentist]);
 for(const [permission,scope] of grants) await owner.query('INSERT INTO user_grants VALUES($1,$2,$3,$4,$5,null)',[randomUUID(),L,id,permission,scope]);
 await owner.query("INSERT INTO sessions(token_hash,laboratory_id,user_id,csrf_token,expires_at) VALUES($1,$2,$3,$4,now()+interval '1 hour')",[digest(token),L,id,csrf]);
 return {id,token,csrf};
}
async function ownSku(perUnit) {
 const skuId=randomUUID(),itemId=randomUUID();
 const c=await owner.connect();
 try {
  await c.query('BEGIN');
  await c.query("INSERT INTO skus(laboratory_id,id,code,display_name,unit,synthetic) VALUES($1,$2,$3,'Material fixture cierre 3.1 · SINTÉTICO','g',true)",[L,skuId,'SKU-CI-'+skuId.slice(0,8)]);
  await c.query("INSERT INTO catalog_items(laboratory_id,id,category) VALUES($1,$2,'removible')",[L,itemId]);
  await c.query("INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic) VALUES($1,$2,1,'Prótesis total · fixture cierre 3.1','conjunto_sintetico','dental-v1/total',true)",[L,itemId]);
  await c.query("INSERT INTO recipe_versions(laboratory_id,catalog_item_id,catalog_item_version,recipe_version,reason,synthetic) VALUES($1,$2,1,1,'fixture cierre 3.1',true)",[L,itemId]);
  await c.query("INSERT INTO recipe_lines(laboratory_id,catalog_item_id,catalog_item_version,recipe_version,line,sku_id,quantity,unit) VALUES($1,$2,1,1,1,$3,$4::numeric,'g')",[L,itemId,skuId,perUnit]);
  await c.query('INSERT INTO recipes(laboratory_id,catalog_item_id,catalog_item_version,current_recipe_version) VALUES($1,$2,1,1)',[L,itemId]);
  await c.query('COMMIT');
 } catch(e) {await c.query('ROLLBACK');throw e;} finally {c.release();}
 return {skuId,work:(q='1')=>({client_work_key:randomUUID(),category:'removible',catalog_item_id:itemId,catalog_item_version:'1',quantity:q,unit:'conjunto_sintetico',details_schema_version:'dental-v1/total',details:emptyDental('total')})};
}
async function lot(skuId,quantity,expiresAt='2099-12-31') {
 const id=randomUUID();
 await owner.query('INSERT INTO stock_lots(laboratory_id,id,sku_id,code,expires_at) VALUES($1,$2,$3,$4,$5::date)',[L,id,skuId,'LOTE-CI-'+id.slice(0,8),expiresAt]);
 await owner.query("INSERT INTO stock_movements(laboratory_id,id,sku_id,lot_id,warehouse_id,movement_type,quantity,unit,actor_id,reason) VALUES($1,$2,$3,$4,$5,'recepcion',$6::numeric,'g',$7,'fixture cierre 3.1')",[L,randomUUID(),skuId,id,W,quantity,wh.id]);
 return id;
}
async function order(works,inject=app) {
 const r=await inject.inject({method:'POST',url:'/api/v1/orders',headers:{...headers(wh),'idempotency-key':randomUUID()},payload:{header:{patient_reference:'PACIENTE SINTÉTICO CIERRE',requesting_dentist_id:dentist,origin_channel:'ensayo'},works}});
 assert.equal(r.statusCode,201,r.body);
 return {order_id:r.json().order_id,event_id:(await owner.query('SELECT id FROM business_events WHERE laboratory_id=$1 AND order_id=$2',[L,r.json().order_id])).rows[0].id};
}
async function reserve(works,pool=runtime) {
 const o=await order(works);const errors=[];
 const d=createDispatcher(pool,config,{eventIds:[o.event_id],batch:1,onError:e=>errors.push(e)});
 assert.equal((await d.tick()).published,1,JSON.stringify(errors.map(e=>e.message)));
 const rs=(await owner.query('SELECT id,work_id,sku_id,status,quantity::text AS quantity FROM stock_reservations WHERE source_event_id=$1 ORDER BY id',[o.event_id])).rows;
 return {...o,rs};
}
const issue=(key,payload,target=app)=>target.inject({method:'POST',url:'/api/v1/inventario/surtidos',headers:{...headers(wh),'idempotency-key':key},payload:{contract_version:'1',...payload}});
const line=(reservation_id,lot_id,quantity)=>({reservation_id,lot_id,quantity});
// Pool real con espía del SQL emitido por la aplicación; restaura el cliente al liberarlo.
function spyPool(seen) {
 return {async connect(){const c=await runtime.connect();const query=c.query,release=c.release;
  c.query=(sql,args)=>{seen.push(String(sql));return query.call(c,sql,args);};
  c.release=(...a)=>{c.query=query;c.release=release;return release.apply(c,a);};return c;}};
}
function lockThenInstant(seen,what) {
 const locks=seen.map((s,i)=>s.includes('stock_key_lock')?i:-1).filter(i=>i>=0);
 const rowLocks=seen.map((s,i)=>s.includes('FROM stock_balances WHERE (laboratory_id,sku_id,lot_id,warehouse_id)')&&s.includes('FOR UPDATE')?i:-1).filter(i=>i>=0);
 // Sentencias que derivan la fecha de evaluación (AT TIME ZONE). La selección del dispatcher también
 // usa clock_timestamp() para su backoff; esa no deriva lab_date y no es objeto de T2.
 const instants=seen.map((s,i)=>s.includes('AT TIME ZONE')?i:-1).filter(i=>i>=0);
 assert.ok(locks.length>=1,what+': sin advisory locks');assert.ok(rowLocks.length>=1,what+': sin bloqueo de saldos');
 assert.equal(instants.length,1,what+': exactamente una sentencia deriva la fecha de evaluación');
 assert.equal(seen[instants[0]].split('clock_timestamp').length-1,1,what+': clock_timestamp() aparece una sola vez en la sentencia');
 assert.ok(instants[0]>Math.max(...locks,...rowLocks),what+': el instante se captura después de los bloqueos de inventario');
}
before(async()=>{
 app=await createApp(config);
 dentist=(await owner.query('SELECT id FROM dentists ORDER BY id LIMIT 1')).rows[0].id;
 wh=await makeUser('ALMACENISTA CIERRE 3.1',[['ordenes.crear','solicitante_vinculado'],['inventario.surtir','laboratorio']]);
});
after(async()=>{await app?.close();await owner.end();await runtime.end();});

// ── Z1 ────────────────────────────────────────────────────────────────────────────────────
test('Z1 la zona operativa confirmada es America/Mexico_City; sin zona válida el servidor no arranca ni evalúa fechas',async()=>{
 assert.equal(TZ,'America/Mexico_City');
 for(const bad of [undefined,null,'','Zona/Inexistente','UTC+6','CST']) {
  await assert.rejects(createApp({...config,laboratoryTimezone:bad}).then(a=>a.close().then(()=>{throw new Error('arrancó con zona '+bad);})),/ZONA_HORARIA/,'arranque con '+bad);
 }
 const c=await runtime.connect();
 try {await assert.rejects(evaluationInstant(c,{...config,laboratoryTimezone:undefined}),/ZONA_HORARIA_NO_CONFIGURADA/);} finally {c.release();}
});

// ── T1 ────────────────────────────────────────────────────────────────────────────────────
async function verifyBigIssue(o,l1,l2,key,response,expectedStatusBefore) {
 assert.equal(response.statusCode,201,response.body);
 assert.deepEqual(response.json().reservations.map(r=>[r.issued,r.fulfilled,r.quantity,r.status]),[['6000000000.0000','6000000000.0000','6000000000.0000','surtida'],['6000000000.0000','6000000000.0000','6000000000.0000','surtida']]);
 // Desde otra conexión: movimientos, saldos, reservas y evento.
 assert.deepEqual((await owner.query('SELECT quantity::text AS q FROM stock_movements WHERE operation_id=$1 ORDER BY id',[key])).rows.map(r=>r.q),['-6000000000.0000','-6000000000.0000']);
 assert.deepEqual((await owner.query('SELECT on_hand::text AS v FROM stock_balances WHERE lot_id=ANY($1::uuid[]) ORDER BY lot_id',[[l1,l2]])).rows.map(r=>r.v),['0.0000','0.0000']);
 assert.deepEqual((await owner.query('SELECT fulfilled::text AS f,status FROM stock_reservations WHERE order_id=$1 ORDER BY id',[o.order_id])).rows,[{f:'6000000000.0000',status:'surtida'},{f:'6000000000.0000',status:'surtida'}]);
 const ev=(await owner.query("SELECT content FROM business_events WHERE operation_id=$1 AND type='material_surtido'",[key])).rows[0].content;
 assert.deepEqual(ev.lines.map(l=>l.quantity),['6000000000.0000','6000000000.0000']);assert.deepEqual(ev.reservations.map(r=>r.issued),['6000000000.0000','6000000000.0000']);
 assert.equal((await owner.query("SELECT (sum((l->>'quantity')::numeric))::text AS t FROM jsonb_array_elements($1::jsonb) l",[JSON.stringify(ev.lines)])).rows[0].t,'12000000000.0000');
 assert.deepEqual(o.rs.map(r=>r.status),[expectedStatusBefore,expectedStatusBefore]);
}
test('T1-R dos reservas reservada del mismo SKU: cada cantidad cabe en numeric(14,4), la suma R=12000000000.0000 no; el surtido se acepta exacto',async()=>{
 const {skuId,work}=await ownSku('6000000000');
 const l1=await lot(skuId,'6000000000'),l2=await lot(skuId,'6000000000');   // E=12000000000 antes de reservar
 const o=await reserve([work(),work()]);
 assert.deepEqual(o.rs.map(r=>[r.quantity,r.status]),[['6000000000.0000','reservada'],['6000000000.0000','reservada']]);
 const key=randomUUID();
 const r=await issue(key,{order_id:o.order_id,warehouse_id:W,lines:[line(o.rs[0].id,l1,'6000000000'),line(o.rs[1].id,l2,'6000000000')]});
 await verifyBigIssue(o,l1,l2,key,r,'reservada');
});
test('T1-F dos reservas faltante del mismo SKU con existencia libre posterior: F=12000000000.0000 se acepta exacto',async()=>{
 const {skuId,work}=await ownSku('6000000000');
 const o=await reserve([work(),work()]);                                     // E=0 al reservar → faltante
 assert.deepEqual(o.rs.map(r=>[r.quantity,r.status]),[['6000000000.0000','faltante'],['6000000000.0000','faltante']]);
 const l1=await lot(skuId,'6000000000'),l2=await lot(skuId,'6000000000');   // después: E=12000000000, C=0, L=12000000000
 const key=randomUUID();
 const r=await issue(key,{order_id:o.order_id,warehouse_id:W,lines:[line(o.rs[0].id,l1,'6000000000'),line(o.rs[1].id,l2,'6000000000')]});
 await verifyBigIssue(o,l1,l2,key,r,'faltante');
});
test('T1 las cantidades individuales fuera del contrato siguen rechazándose; una cobertura insuficiente con sumas grandes también',async()=>{
 const {skuId,work}=await ownSku('6000000000');
 const o=await reserve([work(),work()]);const l1=await lot(skuId,'6000000000'),l2=await lot(skuId,'5000000000');
 for(const q of ['10000000000','12000000000.0000','9999999999.99999','1e10']) {
  const r=await issue(randomUUID(),{order_id:o.order_id,warehouse_id:W,lines:[line(o.rs[0].id,l1,q)]});
  assert.equal(r.statusCode,422,q+': '+r.body);assert.equal(r.json().code,'SURTIDO_INCONSISTENTE');
 }
 // F=11000000000 cabe físicamente (6e9 y 5e9) y excede L=11000000000? No: L=11000000000 → se acepta 6e9+5e9.
 // Se pide 6e9 + 5e9 a dos faltantes con E=11e9: válido. Un tercero excedería; aquí se comprueba el rechazo por posición.
 const over=await issue(randomUUID(),{order_id:o.order_id,warehouse_id:W,lines:[line(o.rs[0].id,l1,'6000000000'),line(o.rs[1].id,l2,'6000000000')]});
 assert.equal(over.statusCode,409,over.body);assert.equal(over.json().code,'EXISTENCIA_INSUFICIENTE');
 assert.deepEqual((await owner.query('SELECT on_hand::text AS v FROM stock_balances WHERE lot_id=ANY($1::uuid[]) ORDER BY on_hand',[[l1,l2]])).rows.map(r=>r.v),['5000000000.0000','6000000000.0000']);
});

// ── T2 ────────────────────────────────────────────────────────────────────────────────────
test('T2a sin instante inyectado: at y lab_date salen del mismo instante, en la zona confirmada',async()=>{
 const c=await runtime.connect();
 try {
  const before=(await c.query('SELECT clock_timestamp() AS t')).rows[0].t;
  const {at,lab_date}=await evaluationInstant(c,config);
  const afterT=(await c.query('SELECT clock_timestamp() AS t')).rows[0].t;
  assert.ok(at>=before&&at<=afterT,'el instante devuelto está entre las dos lecturas del reloj');
  assert.equal(lab_date,(await c.query('SELECT ($1::timestamptz AT TIME ZONE $2)::date::text AS d',[at,'America/Mexico_City'])).rows[0].d);
 } finally {c.release();}
 assert.equal(labDateSql.split('clock_timestamp').length-1,1,'una sola evaluación del reloj en la consulta');
 assert.match(labDateSql,/MATERIALIZED/);
});
test('T2b dos lados de medianoche en America/Mexico_City, y T2c rechazo de zona inválida',async()=>{
 const at=async(instant,tz)=>(await runtime.query(labDateSql,[instant,tz])).rows[0];
 assert.equal((await at('2026-09-27T05:59:59Z',TZ)).lab_date,'2026-09-26');
 assert.equal((await at('2026-09-27T06:00:00Z',TZ)).lab_date,'2026-09-27');
 const injected=await at('2026-09-27T06:00:00Z',TZ);assert.equal(injected.at.toISOString(),'2026-09-27T06:00:00.000Z');
 await assert.rejects(runtime.query(labDateSql,['2026-09-27T06:00:00Z','Zona/Inexistente']),/time zone/);
});
test('T2d el consumidor de reservas y surtirMaterial capturan el instante después de lockStockKeys, una sola vez',async()=>{
 const {skuId,work}=await ownSku('10');const l1=await lot(skuId,'10');
 const seenConsumer=[];
 const o=await reserve([work()],spyPool(seenConsumer));
 lockThenInstant(seenConsumer,'consumidor de reservas');
 // surtirMaterial real (mismo registerSurtido) sobre un Fastify de prueba cuyo pool es el espía.
 const seenIssue=[];
 const spied=Fastify();await spied.register(cookie);
 spied.setErrorHandler((e,req,reply)=>reply.code(e instanceof ApiError?e.status:503).send({code:e.code||'ERROR',message:e.message}));
 registerSurtido(spied,spyPool(seenIssue),config);
 try {
  const r=await issue(randomUUID(),{order_id:o.order_id,warehouse_id:W,lines:[line(o.rs[0].id,l1,'4')]},spied);
  assert.equal(r.statusCode,201,r.body);
 } finally {await spied.close();}
 lockThenInstant(seenIssue,'surtirMaterial');
 assert.equal((await owner.query('SELECT on_hand::text AS v FROM stock_balances WHERE lot_id=$1',[l1])).rows[0].v,'6.0000');
});
