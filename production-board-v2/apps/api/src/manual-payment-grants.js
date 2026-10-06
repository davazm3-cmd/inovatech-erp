import {z} from 'zod';
import {ApiError,authFor,csrf,digest} from './security.js';
import {parse,uuid,canonical} from './contracts.js';
import {customerContext} from './customer-access.js';
import {authorizeManualPaymentGrant} from './order-access.js';

const permission='payments.manual.record';
const bodySchema=z.strictObject({contract_version:z.literal('1'),permission:z.literal(permission),enabled:z.boolean(),expected_revision:z.string().regex(/^(0|[1-9][0-9]*)$/).max(18)});
async function administrator(c,config,req,lock=false) {
 const auth=await authFor(c,config,req.cookies.innovatech_session,lock);
 const selected=parse(uuid,req.headers['x-order-context']);
 if(lock) {
  await c.query('SELECT id FROM order_contexts WHERE laboratory_id=$1 AND id=$2 AND user_id=$3 AND active FOR SHARE',[config.labId,selected,auth.user_id]);
  await c.query("SELECT permission FROM order_context_grants WHERE laboratory_id=$1 AND context_id=$2 AND permission='payments.manual.delegate' FOR SHARE",[config.labId,selected]);
 }
 const resolved=await customerContext(c,auth,selected);
 if(resolved.context.kind!=='lab_admin'||!resolved.context.permissions.includes('payments.manual.delegate')) throw new ApiError(403,'NO_AUTORIZADO');
 return {auth,context:resolved.context};
}
async function target(c,admin,id,lock=false) {
 const row=(await c.query(`SELECT c.*,u.display_name FROM order_contexts c JOIN users u ON (u.laboratory_id,u.id)=(c.laboratory_id,c.user_id)
  WHERE c.laboratory_id=$1 AND c.id=$2 AND c.active AND u.active ${lock?'FOR SHARE OF c,u':''}`,[admin.auth.laboratory_id,id])).rows[0];
 if(!authorizeManualPaymentGrant(admin.context,row).allowed) throw new ApiError(403,'DESTINATARIO_NO_AUTORIZADO');
 // Resolves active customer/link constraints, without borrowing the actor's permissions.
 if(lock && row.customer_id) await c.query('SELECT id FROM customers WHERE laboratory_id=$1 AND id=$2 AND active FOR SHARE',[row.laboratory_id,row.customer_id]);
 await customerContext(c,{user_id:row.user_id,laboratory_id:row.laboratory_id},id);
 return row;
}
async function current(c,admin,id) {
 const row=await target(c,admin,id);
 const data=(await c.query(`SELECT EXISTS(SELECT 1 FROM order_context_grants WHERE laboratory_id=$1 AND context_id=$2 AND permission=$3) AS enabled,
  COALESCE((SELECT revision FROM manual_payment_grant_state WHERE laboratory_id=$1 AND context_id=$2),0)::text AS revision`,[row.laboratory_id,id,permission])).rows[0];
 const orders=(await c.query('SELECT order_id FROM order_context_orders WHERE laboratory_id=$1 AND context_id=$2 ORDER BY order_id',[row.laboratory_id,id])).rows.map(r=>r.order_id);
 return {user_id:row.user_id,display_name:row.display_name,context_id:id,kind:row.kind,scope:{laboratory_id:row.laboratory_id,customer_id:row.customer_id,order_ids:orders},...data};
}
// Closed receipt; never replay arbitrary stored JSON or imply that old state is current.
function receipt(row) {
 const r=row.result;
 return {operation_id:row.operation_id,target_context_id:row.target_context_id,before:r.before,after:r.after,revision:r.revision,changed:r.changed,occurred_at:r.occurred_at};
}
async function readTransaction(pool,fn) {
 const c=await pool.connect();
 try{await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');const result=await fn(c);await c.query('COMMIT');return result;}
 catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}
export function registerManualPaymentGrants(app,pool,config) {
 app.get('/api/v1/manual-payment-grants',req=>readTransaction(pool,async c=>{
  const admin=await administrator(c,config,req);
  const rows=(await c.query(`SELECT c.id FROM order_contexts c JOIN users u ON (u.laboratory_id,u.id)=(c.laboratory_id,c.user_id)
   WHERE c.laboratory_id=$1 AND c.active AND u.active AND c.kind IN ('lab_staff','technician','lab_admin') ORDER BY u.display_name,c.id`,[config.labId])).rows;
  const items=[];
  for(const row of rows) {try{items.push(await current(c,admin,row.id));}catch(e){if(!(e instanceof ApiError)||e.status!==403) throw e;}}
  // En el perfil erp el registro de pagos existe (Finanzas → Pagos); los perfiles heredados conservan su contrato.
  return {items,permission,payment_execution:config.profile==='erp'?'finanzas':'not_implemented'};
 }));
 app.get('/api/v1/manual-payment-grants/:contextId',req=>readTransaction(pool,async c=>{
  const admin=await administrator(c,config,req),id=parse(uuid,req.params.contextId),item=await current(c,admin,id);
  const history=(await c.query(`SELECT e.operation_id,e.actor_id,u.display_name AS actor_name,e.before_enabled AS before,e.after_enabled AS after,e.revision::text,e.occurred_at
   FROM manual_payment_grant_events e JOIN users u ON (u.laboratory_id,u.id)=(e.laboratory_id,e.actor_id)
   WHERE e.laboratory_id=$1 AND e.target_context_id=$2 ORDER BY e.revision DESC`,[config.labId,id])).rows;
  return {...item,history};
 }));
 app.post('/api/v1/manual-payment-grants/:contextId',async req=>{
  const body=parse(bodySchema,req.body),id=parse(uuid,req.params.contextId),key=parse(uuid,req.headers['idempotency-key']);
  const c=await pool.connect();
  try {
   await c.query('BEGIN');await c.query("SET LOCAL lock_timeout='5s'");
   const admin=await administrator(c,config,req,true);csrf(req,admin.auth,config);
   await target(c,admin,id,true);
   const args=[config.labId,admin.auth.user_id,key];
   const hash=digest(canonical({command:'manualPaymentGrant',context_id:admin.context.id,target_context_id:id,body}));
   const inserted=await c.query(`INSERT INTO manual_payment_grant_operations(laboratory_id,actor_id,operation_id,context_id,target_context_id,request_hash)
    VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`,[...args,admin.context.id,id,hash]);
   const operation=(await c.query('SELECT * FROM manual_payment_grant_operations WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3 FOR UPDATE',args)).rows[0];
   if(operation.context_id!==admin.context.id||operation.request_hash!==hash) throw new ApiError(409,'OPERACION_REUTILIZADA');
   if(!inserted.rowCount) {
    const result={operation:receipt(operation),current:await current(c,admin,id)};await c.query('COMMIT');return result;
   }
   await c.query('INSERT INTO manual_payment_grant_state(laboratory_id,context_id) VALUES($1,$2) ON CONFLICT DO NOTHING',[config.labId,id]);
   const state=(await c.query('SELECT revision::text FROM manual_payment_grant_state WHERE laboratory_id=$1 AND context_id=$2 FOR UPDATE',[config.labId,id])).rows[0];
   if(state.revision!==body.expected_revision) throw new ApiError(409,'REVISION_CAMBIO','La concesión cambió; consulte el estado actual antes de confirmar otra operación.');
   const before=(await c.query('SELECT 1 FROM order_context_grants WHERE laboratory_id=$1 AND context_id=$2 AND permission=$3',[config.labId,id,permission])).rowCount>0;
   const changed=before!==body.enabled;
   let revision=state.revision;
   let occurred_at=(await c.query('SELECT now() AS time')).rows[0].time;
   if(changed) {
    if(body.enabled) await c.query('INSERT INTO order_context_grants VALUES($1,$2,$3)',[config.labId,id,permission]);
    else await c.query('DELETE FROM order_context_grants WHERE laboratory_id=$1 AND context_id=$2 AND permission=$3',[config.labId,id,permission]);
    revision=(await c.query('UPDATE manual_payment_grant_state SET revision=revision+1 WHERE laboratory_id=$1 AND context_id=$2 RETURNING revision::text',[config.labId,id])).rows[0].revision;
    occurred_at=(await c.query(`INSERT INTO manual_payment_grant_events(laboratory_id,actor_id,operation_id,target_context_id,before_enabled,after_enabled,revision)
     VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING occurred_at`,[...args,id,before,body.enabled,revision])).rows[0].occurred_at;
   }
   operation.result={before,after:body.enabled,revision,changed,occurred_at};
   await c.query('UPDATE manual_payment_grant_operations SET result=$4 WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3',[...args,operation.result]);
   const result={operation:receipt(operation),current:await current(c,admin,id)};
   await c.query('COMMIT');return result;
  }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 });
 app.get('/api/v1/manual-payment-grant-operations/:key',async(req,reply)=>readTransaction(pool,async c=>{
  const admin=await administrator(c,config,req),key=parse(uuid,req.params.key);
  const op=(await c.query('SELECT * FROM manual_payment_grant_operations WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3',[config.labId,admin.auth.user_id,key])).rows[0];
  if(!op)return reply.code(202).send({status:'unknown',code:'DESCONOCIDA_O_EN_CURSO'});
  if(op.context_id!==admin.context.id)throw new ApiError(403,'NO_AUTORIZADO');
  return {status:'confirmed',operation:receipt(op),current:await current(c,admin,op.target_context_id)};
 }));
}
