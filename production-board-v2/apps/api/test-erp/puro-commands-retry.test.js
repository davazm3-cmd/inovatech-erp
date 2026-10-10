import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import {commandRunner} from '../src/commands.js';
import {ApiError} from '../src/security.js';
// Transient PostgreSQL errors (40P01 deadlock, 40001 serialization) retry the WHOLE transaction;
// any other error, including ApiError, is thrown on the first attempt.
function fixture(t,plan) {
 const log=[];let attempt=0;
 const pool={async connect(){return {release(){log.push('release');},async query(sql){
  if(/^(BEGIN|SET LOCAL|COMMIT|ROLLBACK|SAVEPOINT)/.test(sql)){log.push(sql.split(' ')[0]);return {rows:[],rowCount:0};}
  // AUD-15 (H-90, migración 074): cada comando fija la zona del laboratorio para los folios de Calidad.
  if(sql.startsWith("SELECT set_config('innovatech.zona_laboratorio'"))return {rows:[{set_config:'America/Mexico_City'}]};
  if(sql.includes('FROM sessions'))return {rows:[{user_id:'U',laboratory_id:'L',csrf_token:'C'}]};
  if(sql.includes('FROM user_grants')||sql.includes('FROM user_roles')||sql.includes('FROM user_dentist_links'))return {rows:[]};
  if(sql.includes('FROM operations')&&sql.includes('FOR UPDATE'))return {rows:[{request_hash:'x'}]};
  if(sql.includes('FROM operations'))return {rows:[]};
  if(sql.startsWith('INSERT INTO operations'))return {rows:[],rowCount:1};
  if(sql.startsWith('UPDATE operations')){log.push('persist');return {rows:[],rowCount:1};}
  throw new Error('unexpected '+sql);}};}};
 const run=commandRunner(pool,{labId:'L',origin:'http://retry.invalid'});
 const app=Fastify();t.after(()=>app.close());
 app.register(cookie);
 app.setErrorHandler((e,req,reply)=>reply.code(e instanceof ApiError?e.status:500).send({code:e.code||'UNEXPECTED'}));
 app.post('/cmd',(req,reply)=>run({req,reply,name:'enviarOrden',key:'00000000-0000-4000-8000-000000000001',body:{},receipt:r=>r,
  authorize:async()=>{},execute:async()=>{attempt++;const step=plan[attempt-1];if(step){const e=new Error(step);e.code=step;throw e;}return {status:201,result:{ok:true,attempt}};}}));
 const call=()=>app.inject({method:'POST',url:'/cmd',cookies:{innovatech_session:'s'},headers:{origin:'http://retry.invalid','x-csrf-token':'C'},payload:{}});
 return {call,log,attempts:()=>attempt};
}
test('RT01 deadlock then serialization failure are retried; third attempt succeeds after full rollback each time',async t=>{
 const f=fixture(t,['40P01','40001']);
 const r=await f.call();assert.equal(r.statusCode,201);assert.deepEqual(r.json(),{ok:true,attempt:3});
 assert.equal(f.log.filter(x=>x==='ROLLBACK').length,2);assert.equal(f.log.filter(x=>x==='COMMIT').length,1);
 assert.equal(f.log.filter(x=>x==='release').length,3);assert.equal(f.log.filter(x=>x==='persist').length,1);
});
test('RT02 persistent transient error gives up after three attempts and is reported',async t=>{
 const f=fixture(t,['40P01','40P01','40P01','40P01']);
 const r=await f.call();assert.equal(r.statusCode,500);assert.equal(f.attempts(),3);
 assert.equal(f.log.filter(x=>x==='ROLLBACK').length,3);assert.equal(f.log.filter(x=>x==='COMMIT').length,0);
});
test('RT03 non-transient errors are not retried',async t=>{
 const f=fixture(t,['23505']);
 const r=await f.call();assert.equal(r.statusCode,500);assert.equal(f.attempts(),1);assert.equal(f.log.filter(x=>x==='ROLLBACK').length,1);
});
