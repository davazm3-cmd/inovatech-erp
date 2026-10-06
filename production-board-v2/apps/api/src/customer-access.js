import {ApiError} from './security.js';
import {resolveOrderContext,authorizeCapture,authorizeCaptureReferences,authorizeOrder} from './order-access.js';

// Authority is fetched afresh on each request, never from browser role attributes.
export async function customerContext(db,auth,id,{lock=false}={}) {
 if(!id) throw new ApiError(403,'CONTEXTO_REQUERIDO');
 const row=(await db.query(`SELECT * FROM order_contexts WHERE laboratory_id=$1 AND user_id=$2 AND id=$3 AND active ${lock?'FOR SHARE':''}`,[auth.laboratory_id,auth.user_id,id])).rows[0];
 if(!row) throw new ApiError(403,'NO_AUTORIZADO');
 let customer=null,dentist=null;
 if(row.customer_id) {
  customer=(await db.query(`SELECT * FROM customers WHERE laboratory_id=$1 AND id=$2 AND active ${lock?'FOR SHARE':''}`,[auth.laboratory_id,row.customer_id])).rows[0];
  if(!customer) throw new ApiError(403,'NO_AUTORIZADO');
 }
 if(row.dentist_id) {
  const link=(await db.query(`SELECT * FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND dentist_id=$3 AND active ${lock?'FOR SHARE':''}`,[auth.laboratory_id,row.customer_id,row.dentist_id])).rows[0];
  dentist=(await db.query(`SELECT * FROM dentists WHERE laboratory_id=$1 AND id=$2 AND active ${lock?'FOR SHARE':''}`,[auth.laboratory_id,row.dentist_id])).rows[0];
  if(!link||!dentist) throw new ApiError(403,'NO_AUTORIZADO');
 }
 if(row.kind==='independent_dentist' && customer?.kind!=='independent_dentist'
  || ['clinic_dentist','clinic_admin'].includes(row.kind) && customer?.kind!=='clinic') throw new ApiError(403,'NO_AUTORIZADO');
 const permissions=(await db.query(`SELECT permission FROM order_context_grants WHERE laboratory_id=$1 AND context_id=$2 ${lock?'FOR SHARE':''}`,[auth.laboratory_id,id])).rows.map(r=>r.permission);
 const orders=(await db.query(`SELECT order_id FROM order_context_orders WHERE laboratory_id=$1 AND context_id=$2 ${lock?'FOR SHARE':''}`,[auth.laboratory_id,id])).rows.map(r=>r.order_id);
 const context=resolveOrderContext({active:true,user_id:auth.user_id,laboratory_id:auth.laboratory_id,contexts:[{
  ...row,active:true,permissions,order_ids:orders,
  // A reception context is restricted to its ONE selected customer.
  ...(row.kind==='lab_staff'?{capture_duty:'reception',capture_customer_ids:[row.customer_id],order_scope:'laboratory'}:{}),
 }]},id);
 return {context,customer,dentist};
}

export async function authorizeNewCustomerOrder(db,auth,body,{lock=false,recovery=false}={}) {
 const resolved=await customerContext(db,auth,body.context_id,{lock});
 if(resolved.customer?.id!==body.customer_id) throw new ApiError(403,'NO_AUTORIZADO');
 const link=(await db.query(`SELECT * FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND dentist_id=$3 AND active ${lock?'FOR SHARE':''}`,[auth.laboratory_id,body.customer_id,body.header.requesting_dentist_id])).rows[0];
 const dentist=(await db.query(`SELECT * FROM dentists WHERE laboratory_id=$1 AND id=$2 AND active ${lock?'FOR SHARE':''}`,[auth.laboratory_id,body.header.requesting_dentist_id])).rows[0];
 const decision=(recovery?authorizeCaptureReferences:authorizeCapture)(resolved.context,{customer:resolved.customer&&{...resolved.customer,dentist_ids:link?[link.dentist_id]:[]},dentist,patient_name:body.header.patient_reference});
 if(!decision.allowed) throw new ApiError(403,'NO_AUTORIZADO');
 return resolved;
}
export async function authorizeStoredOperation(db,auth,operation,{lock=false,selected}={}) {
 if(selected && selected!==operation.context_id) throw new ApiError(403,'NO_AUTORIZADO');
 return authorizeNewCustomerOrder(db,auth,{context_id:operation.context_id,customer_id:operation.customer_id,
  header:{requesting_dentist_id:operation.requesting_dentist_id}},{lock,recovery:true});
}

export function contextOrder(resolved,order) {
 return {...order,order_id:order.id,customer:{id:order.customer_id,kind:order.customer_kind},
  assigned_user_ids:resolved.context.order_ids.includes(order.id)?[resolved.context.user_id]:[]};
}
export function requireCustomerRead(resolved,order) {
 if(!resolved.context.permissions.includes('orders.read')) throw new ApiError(403,'NO_AUTORIZADO');
 const model=contextOrder(resolved,order);
 if(!authorizeOrder(resolved.context,'orders.read',model).allowed) throw new ApiError(404,'NO_ENCONTRADO');
 return model;
}

// SQL predicate mirrors object relationship; apply BEFORE pagination/counts.
export function customerReadScope(resolved) {
 const c=resolved.context;
 if(!c.permissions.includes('orders.read')) throw new ApiError(403,'NO_AUTORIZADO');
 return [c.kind,c.customer_id,c.dentist_id,c.order_ids];
}
export const customerScopeSql=`(o.contract_version=2 AND (
 ($2::text IN ('independent_dentist','clinic_admin','lab_staff') AND o.customer_id=$3::uuid)
 OR ($2::text='clinic_dentist' AND o.customer_id=$3::uuid AND h.requesting_dentist_id=$4::uuid)
 OR ($2::text='technician' AND o.id=ANY($5::uuid[]))))`;
