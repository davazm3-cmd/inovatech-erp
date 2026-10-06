import test from 'node:test';
import assert from 'node:assert/strict';
import {createDispatcher,deferredTypes} from '../src/dispatcher.js';
// Pure double for the atomic cycle: one transaction per event, selection honours backoff and
// quarantine, savepoint isolates business effects, failure bookkeeping happens INSIDE the same
// transaction before COMMIT, unknown types fail, and publication clears previous errors.
function fixture(events,{delivered=new Set(),fail=new Set(),attempts={}}={}) {
 const log=[];const queue=[...events];
 const pool={async connect(){return {release(){log.push('release');},async query(sql,args=[]){
  const head=sql.split(' ').slice(0,3).join(' ').replace(/ business_logic$/,'');
  if(/^(BEGIN|SET LOCAL|COMMIT|ROLLBACK|SAVEPOINT|RELEASE)/.test(sql)){log.push(head);return {rows:[]};}
  if(sql.includes('FROM business_events')){assert.ok(sql.includes('published_at IS NULL AND quarantined_at IS NULL')&&sql.includes('next_attempt_at IS NULL OR next_attempt_at<=clock_timestamp()')&&sql.includes('LIMIT 1 FOR UPDATE SKIP LOCKED'));const e=queue.shift();return {rows:e?[e]:[]};}
  if(sql.includes('FROM event_deliveries'))return {rowCount:delivered.has(args[1])?1:0,rows:[]};
  if(sql.startsWith('INSERT INTO event_deliveries')){log.push('deliver '+args[1]);return {rows:[]};}
  if(sql.startsWith('UPDATE business_events SET published_at')){assert.ok(sql.includes('last_error=NULL,next_attempt_at=NULL'));log.push('publish '+args[1]);return {rows:[]};}
  if(sql.startsWith('UPDATE business_events SET attempt_count')){assert.ok(sql.includes("clock_timestamp()+(power(2,attempt_count+1)*$5)*interval '1 second'")&&!sql.includes('now()'));const n=(attempts[args[1]]||0)+1;attempts[args[1]]=n;log.push(`attempt ${args[1]} ${n} ${args[2]}`);return {rows:[{attempt_count:n,quarantined_at:n>=args[3]?new Date():null,next_attempt_at:n>=args[3]?null:new Date(Date.now()+2**n*args[4]*1000)}]};}
  throw new Error('unexpected '+sql);}};}};
 const consumers={orden_enviada:[{name:'c1',async handle(c,config,event){if(fail.has(event.id)) throw new Error('boom '+event.id);return {ok:event.id};}}]};
 const errors=[];
 const d=createDispatcher(pool,{labId:'L'},{consumers,intervalMs:5,batch:10,maxAttempts:5,backoffSeconds:10,onError:e=>errors.push(e)});
 return {d,log,errors,attempts};
}
const ev=(id,type='orden_enviada')=>({id,type,laboratory_id:'L',order_id:'O',schema_version:'2',content:{demand:[]}});
const flow=log=>log.filter(l=>/^(BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE|deliver|publish|attempt)/.test(l));
test('DP01 success: BEGIN, SAVEPOINT, deliver, publish, RELEASE, COMMIT per event; delivered consumer skipped but published',async()=>{
 const {d,log}=fixture([ev('E1'),ev('E2')],{delivered:new Set(['E2'])});
 const s=await d.tick();
 assert.deepEqual(s,{events:2,published:2,failed:0,quarantined:0,delivered:1,skipped:1});
 assert.deepEqual(flow(log),['BEGIN','SAVEPOINT','deliver E1','publish E1','RELEASE SAVEPOINT','COMMIT','BEGIN','SAVEPOINT','publish E2','RELEASE SAVEPOINT','COMMIT','BEGIN','ROLLBACK']);
});
test('DP02 failure: ROLLBACK TO SAVEPOINT, attempt recorded, then COMMIT in the SAME transaction; later events unaffected',async()=>{
 const {d,log,errors}=fixture([ev('E1'),ev('E2'),ev('E3')],{fail:new Set(['E2'])});
 const s=await d.tick();
 assert.deepEqual(s,{events:3,published:2,failed:1,quarantined:0,delivered:2,skipped:0});
 const e2=flow(log).slice(6,12);
 assert.deepEqual(e2,['BEGIN','SAVEPOINT','ROLLBACK TO SAVEPOINT','attempt E2 1 boom E2','COMMIT','BEGIN']);
 assert.equal(errors[0].status,'failed');assert.equal(errors[0].attempt_count,1);
 assert.ok(errors[0].next_attempt_at-Date.now()>15000&&errors[0].next_attempt_at-Date.now()<=20000,'backoff 2^1*10s');
});
test('DP03 fifth failure quarantines with no next attempt',async()=>{
 const {d,errors,attempts}=fixture([ev('E9')],{fail:new Set(['E9']),attempts:{E9:4}});
 assert.deepEqual(await d.tick(),{events:1,published:0,failed:0,quarantined:1,delivered:0,skipped:0});
 assert.equal(attempts.E9,5);assert.equal(errors[0].status,'quarantined');assert.equal(errors[0].next_attempt_at,null);
});
test('DP04 unknown event type is never published: it fails and enters the retry cycle',async()=>{
 const {d,log,errors}=fixture([ev('E9','otro_tipo')]);
 assert.deepEqual(await d.tick(),{events:1,published:0,failed:1,quarantined:0,delivered:0,skipped:0});
 assert.equal(log.filter(l=>l.startsWith('publish')).length,0);assert.match(errors[0].message,/TIPO_SIN_CONSUMIDOR otro_tipo/);
});
test('DP05 start/stop controls the loop',async()=>{
 const {d,log}=fixture([]);
 assert.equal(d.running,false);d.start();assert.equal(d.running,true);d.start();
 await new Promise(r=>setTimeout(r,20));await d.stop();assert.equal(d.running,false);
 assert.ok(log.filter(l=>l==='ROLLBACK').length>=2);
});
test('DP06 deferred known types are excluded from selection unless this dispatcher registers a consumer for them',async()=>{
 assert.deepEqual(deferredTypes,['material_surtido']);
 const seen=[];
 const pool={async connect(){return {release(){},async query(sql,args=[]){
  if(sql.includes('FROM business_events')){seen.push(args[2]);return {rows:[]};}
  return {rows:[]};}};}};
 await createDispatcher(pool,{labId:'L'},{consumers:{orden_enviada:[{name:'c',handle:async()=>({})}]}}).tick();
 await createDispatcher(pool,{labId:'L'},{consumers:{orden_enviada:[{name:'c',handle:async()=>({})}],material_surtido:[{name:'m',handle:async()=>({})}]}}).tick();
 assert.deepEqual(seen,[['material_surtido'],[]]);
});
