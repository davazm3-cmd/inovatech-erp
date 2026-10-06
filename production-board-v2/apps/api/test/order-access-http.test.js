import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import {registerOrders} from '../src/orders.js';
import {ApiError} from '../src/security.js';
import {orderBody} from '../src/contracts.js';

const id='00000000-0000-4000-8000-000000000001';
const other='00000000-0000-4000-8000-000000000002';
// In-process HTTP + real handlers/security/projections. Database boundary is a
// synthetic double, NOT evidence of SQL execution, OIDC or PostgreSQL isolation.
async function fixture(t) {
 const state={permissions:['ordenes.leer','ordenes.crear'],active:true,orderId:id,dentistId:id,labId:'SYN-L'};
 const pool={release(){},async connect(){return this;},async query(sql,args=[]) {
  let rows=[];
  if(sql.includes('FROM sessions')) rows=state.active?[{user_id:'SYN-U',laboratory_id:'SYN-L',csrf_token:'SYN-CSRF'}]:[];
  else if(sql.includes('FROM user_grants')) rows=state.permissions.map(permission=>({permission,scope:'dentista',dentist_id:id}));
  else if(sql.includes('FROM user_roles')||sql.includes('FROM user_dentist_links')) rows=[];
  else if(sql.includes('FROM operations')) rows=[{requesting_dentist_id:id,status:'confirmed',http_status:201,result:{operation_id:id,order_id:id,revision:'1',patient_reference:'SECRET',total:'SECRET',works:[]}}];
  else if(sql.includes('FROM dentists')) rows=[{id}];
  else if(sql.includes('FROM orders o')&&sql.includes('o.id=$2')) rows=args[1]===state.orderId?[{id,laboratory_id:state.labId,revision:'1',header_revision:'1',submitted_at:new Date('2026-09-25T00:00:00Z'),header:{patient_reference:'PACIENTE SINTETICO',requesting_dentist_id:state.dentistId,instructions:'SECRET',discount:'SECRET'},total:'SECRET'}]:[];
  else if(sql.includes('FROM orders o')) rows=[{order_id:id,submitted_at:'2026-09-25T00:00:00Z',patient_reference:'PACIENTE SINTETICO',requesting_dentist_id:id,total:'SECRET'}];
  else if(sql.includes('FROM works w')) rows=[{work_id:id,quantity:'1',details:{price:'SECRET'},instructions:'SECRET',description:'SECRET',price:'SECRET'}];
  else if(!/^(BEGIN|COMMIT|ROLLBACK)/.test(sql)) throw new Error(`Unexpected SQL in test: ${sql}`);
  return {rows,rowCount:rows.length};
 }};
 const app=Fastify();await app.register(cookie);
 app.setErrorHandler((e,req,reply)=>{ if(e instanceof ApiError) return reply.code(e.status).send({code:e.code});throw e; });
 registerOrders(app,pool,{labId:'SYN-L',origin:'http://synthetic.invalid'});
 t.after(()=>app.close());
 const get=(url,options={})=>app.inject({method:'GET',url,cookies:{innovatech_session:'synthetic-session'},...options});
 return {state,get};
}
test('HTTP01 list/detail exclude commercial/free JSON fields at server boundary',async t=>{
 const {get}=await fixture(t);
 for(const path of ['/api/v1/orders',`/api/v1/orders/${id}`]) {
  const r=await get(path);assert.equal(r.statusCode,200);assert.equal(r.body.includes('SECRET'),false);
  assert.ok(r.body.includes('PACIENTE SINTETICO'));
 }
 const detail=(await get(`/api/v1/orders/${id}`)).json();
 assert.equal(detail.submitted_at,'2026-09-25T00:00:00.000Z');
 assert.equal(detail.works.length,1);assert.equal(detail.works[0].execution,null);
});
test('HTTP02 revocation and forged client role cannot enable subsequent detail/list',async t=>{
 const {state,get}=await fixture(t);
 assert.equal((await get(`/api/v1/orders/${id}`)).statusCode,200);
 state.permissions=[];
 for(const path of ['/api/v1/orders',`/api/v1/orders/${id}`]) assert.equal((await get(path,{headers:{'x-role':'lab_admin','x-customer-id':id}})).statusCode,403);
 state.active=false;
 assert.equal((await get(`/api/v1/orders/${id}`)).statusCode,401);
});
test('HTTP03 changed order ID returns not found and browser scope query rejected',async t=>{
 const {get}=await fixture(t);
 assert.equal((await get(`/api/v1/orders/${other}`)).statusCode,404);
 assert.equal((await get('/api/v1/orders?role=lab_admin&customer_id='+other)).statusCode,400);
 assert.equal((await get('/api/v1/orders',{cookies:{}})).statusCode,401);
});
test('HTTP04 creator without read can recover minimal receipt; read and revoked recovery denied',async t=>{
 const {state,get}=await fixture(t);state.permissions=['ordenes.crear'];
 const r=await get(`/api/v1/operations/${id}`);assert.equal(r.statusCode,200);
 assert.deepEqual(r.json().result,{operation_id:id,order_id:id,revision:'1',works:[]});
 assert.equal(r.body.includes('SECRET'),false);
 assert.equal((await get(`/api/v1/orders/${id}`)).statusCode,403);
 state.permissions=[];assert.equal((await get(`/api/v1/operations/${id}`)).statusCode,403);
});
test('HTTP05 strict creation rejects browser role, author or customer context before any DB write',async t=>{
 const {get}=await fixture(t);
 const valid={header:{patient_reference:'SYN',requesting_dentist_id:id},works:[{client_work_key:id,category:'fija',catalog_item_id:id,catalog_item_version:'1',quantity:'1',unit:'unit',details_schema_version:'synthetic-v1',details:{}}]};
 assert.equal(orderBody.safeParse(valid).success,true);
 for(const forged of [{role:'lab_admin'},{captured_by:'FORGED'},{customer_id:other}]) {
  const r=await get('/api/v1/orders',{method:'POST',headers:{'idempotency-key':id},payload:{...valid,header:{...valid.header,...forged}}});
  assert.equal(r.statusCode,400);
 }
});
test('HTTP06 server projection refuses out-of-scope dentist or laboratory even if DB boundary returns row',async t=>{
 const {state,get}=await fixture(t);
 state.dentistId=other;
 assert.equal((await get(`/api/v1/orders/${id}`)).statusCode,404);
 state.dentistId=id;state.labId='OTHER';
 assert.equal((await get(`/api/v1/orders/${id}`)).statusCode,404);
});
