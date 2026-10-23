import {ApiError} from './security.js';
import {requireSettings,labScope} from './comun.js';
import {validarPoliticaActor,dentroAlcancePersonal,rechazoCaptura} from './dominio/captura-actores.js';
import {resolveOrderContext,authorizeCapture,authorizeCaptureReferences,authorizeOrder} from './order-access.js';
// Respuesta 27c: casilla «Mis dentistas ven los precios». Sin fila vigente equivale a apagada.
export async function preciosDentistasVisibles(db,labId,customerId) {
 return (await db.query('SELECT dentists_see_prices FROM customer_price_visibility_versions WHERE laboratory_id=$1 AND customer_id=$2 ORDER BY revision DESC LIMIT 1',[labId,customerId])).rows[0]?.dentists_see_prices===true;
}
// V-317: el portal de los dentistas independientes está apagado.
export const TEXTO_V317='Este laboratorio no ofrece el portal a sus dentistas independientes: el laboratorio captura sus pedidos.';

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
  || ['clinic_dentist','clinic_admin','clinic_staff'].includes(row.kind) && customer?.kind!=='clinic') throw new ApiError(403,'NO_AUTORIZADO');
 const permissions=(await db.query(`SELECT permission FROM order_context_grants WHERE laboratory_id=$1 AND context_id=$2 ${lock?'FOR SHARE':''}`,[auth.laboratory_id,id])).rows.map(r=>r.permission);
 // El permiso es virtual: la base nunca lo concede a dentistas ni asistentes (migración 182); lo enciende la casilla de su clínica.
 const prices_visible=['clinic_dentist','clinic_staff'].includes(row.kind)&&row.customer_id?await preciosDentistasVisibles(db,auth.laboratory_id,row.customer_id):false;
 if(prices_visible&&!permissions.includes('orders.economy.read'))permissions.push('orders.economy.read');
 const orders=(await db.query(`SELECT order_id FROM order_context_orders WHERE laboratory_id=$1 AND context_id=$2 ${lock?'FOR SHARE':''}`,[auth.laboratory_id,id])).rows.map(r=>r.order_id);
 const allowed_dentist_ids=row.kind==='clinic_staff'?(await db.query('SELECT dentist_id FROM order_context_dentist_scope WHERE laboratory_id=$1 AND context_id=$2',[auth.laboratory_id,id])).rows.map(r=>r.dentist_id):[];
 const allowed_branch_ids=row.kind==='clinic_staff'?(await db.query('SELECT branch_id FROM order_context_branch_scope WHERE laboratory_id=$1 AND context_id=$2',[auth.laboratory_id,id])).rows.map(r=>r.branch_id):[];
 const context=resolveOrderContext({active:true,user_id:auth.user_id,laboratory_id:auth.laboratory_id,contexts:[{
  ...row,active:true,permissions,prices_visible,order_ids:orders,allowed_dentist_ids,allowed_branch_ids,
  // Internal context checks may carry only identity; missing grants never imply read authority.
  lab_order_read_allowed:row.kind!=='lab_staff'||Array.isArray(auth.grants)&&labScope(auth,'ordenes.leer'),
  // Reception is an explicit server-side duty; a lab_staff context alone cannot grant capture.
  ...(row.kind==='lab_staff'?{capture_customer_ids:row.capture_duty==='reception'&&row.customer_id?[row.customer_id]:[],capture_all_customers:row.capture_duty==='reception'&&!row.customer_id,order_scope:'laboratory'}:{}),
 }]},id);
 return {context,customer,dentist};
}

export async function authorizeNewCustomerOrder(db,auth,body,{lock=false,recovery=false}={}) {
 if(body.capture_schema==='captura-v1')return autorizarActorCaptura(db,{labId:auth.laboratory_id},auth,{context_id:body.context_id,customer_id:body.customer_id,requesting_dentist_id:body.header.requesting_dentist_id},{lock});
 const resolved=await customerContext(db,auth,body.context_id,{lock});
 if(resolved.context.kind==='lab_staff'&&!labScope(auth,'ordenes.crear'))throw new ApiError(403,'NO_AUTORIZADO');
 const globalReception=resolved.context.kind==='lab_staff'&&resolved.context.capture_all_customers===true;
 const customer=globalReception?(await db.query(`SELECT * FROM customers WHERE laboratory_id=$1 AND id=$2 AND active ${lock?'FOR SHARE':''}`,[auth.laboratory_id,body.customer_id])).rows[0]:resolved.customer;
 if(!customer||customer.id!==body.customer_id) throw new ApiError(403,'NO_AUTORIZADO');
 const link=(await db.query(`SELECT * FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND dentist_id=$3 AND active ${lock?'FOR SHARE':''}`,[auth.laboratory_id,body.customer_id,body.header.requesting_dentist_id])).rows[0];
 const dentist=(await db.query(`SELECT * FROM dentists WHERE laboratory_id=$1 AND id=$2 AND active ${lock?'FOR SHARE':''}`,[auth.laboratory_id,body.header.requesting_dentist_id])).rows[0];
 const decision=(recovery?authorizeCaptureReferences:authorizeCapture)(resolved.context,{customer:{...customer,dentist_ids:link?[link.dentist_id]:[]},dentist,patient_name:body.header.patient_reference});
 if(!decision.allowed) throw new ApiError(403,'NO_AUTORIZADO');
 const branch=customer.kind==='clinic'&&!recovery?await sucursalDeSolicitante(db,auth,customer.id,link,{lock}):null;
 return {...resolved,customer,customer_branch_id:branch?.id??null};
}
export async function authorizeStoredOperation(db,auth,operation,{lock=false,selected}={}) {
 if(selected && selected!==operation.context_id) throw new ApiError(403,'NO_AUTORIZADO');
 if(operation.command==='resolverAprobacionClinica'){
  const resolved=await customerContext(db,auth,operation.context_id,{lock});const ctx=resolved.context;
  if(ctx?.kind!=='clinic_admin'||ctx.customer_id!==operation.customer_id||!ctx.permissions.includes('orders.read')||!(await db.query('SELECT 1 FROM order_clinic_approval_requests WHERE laboratory_id=$1 AND order_id=$2 AND customer_id=$3',[auth.laboratory_id,operation.order_id,ctx.customer_id])).rowCount)throw new ApiError(403,'NO_AUTORIZADO');
  return resolved; // Histórico/replay: no sustituye checks actuales de execute/authorize117.
 }
 return authorizeNewCustomerOrder(db,auth,{context_id:operation.context_id,customer_id:operation.customer_id,
  capture_schema:operation.capture_schema??null,header:{requesting_dentist_id:operation.requesting_dentist_id}},{lock,recovery:true});
}

export function contextOrder(resolved,order) {
 return {...order,order_id:order.id,customer:{id:order.customer_id,kind:order.customer_kind},
  assigned_user_ids:resolved.context.order_ids.includes(order.id)?[resolved.context.user_id]:[]};
}
export function requireCustomerRead(resolved,order) {
 if(!resolved.context.permissions.includes('orders.read')) throw new ApiError(403,'NO_AUTORIZADO');
 if(resolved.context.kind==='lab_staff'&&resolved.context.lab_order_read_allowed!==true)throw new ApiError(403,'NO_AUTORIZADO');
 const model=contextOrder(resolved,order);
 if(!authorizeOrder(resolved.context,'orders.read',model).allowed) throw new ApiError(404,'NO_ENCONTRADO');
 return model;
}

// SQL predicate mirrors object relationship; apply BEFORE pagination/counts.
export function customerReadScope(resolved) {
 const c=resolved.context;
 if(!c.permissions.includes('orders.read')) throw new ApiError(403,'NO_AUTORIZADO');
 if(c.kind==='lab_staff'&&c.lab_order_read_allowed!==true)throw new ApiError(403,'NO_AUTORIZADO');
 return [c.kind,c.customer_id,c.dentist_id,c.order_ids,c.dentist_scope_restricted,c.allowed_dentist_ids??[],c.branch_scope_restricted,c.allowed_branch_ids??[]];
}
export const customerScopeSql=`(o.contract_version=2 AND (
 ($2::text IN ('independent_dentist','clinic_admin') AND o.customer_id=$3::uuid)
 OR ($2::text='lab_staff' AND ($3::uuid IS NULL OR o.customer_id=$3::uuid))
 OR ($2::text='clinic_dentist' AND o.customer_id=$3::uuid AND h.requesting_dentist_id=$4::uuid)
 OR ($2::text='clinic_staff' AND o.customer_id=$3::uuid
 AND (NOT $6::boolean OR h.requesting_dentist_id=ANY($7::uuid[]))
 AND (NOT $8::boolean OR h.customer_branch_id=ANY($9::uuid[])))
 OR ($2::text='technician' AND o.id=ANY($5::uuid[]))))`;

async function sucursalDeSolicitante(db,auth,customerId,link,{lock=false}={}) {
 // Respuesta 26 del cuestionario (David 2026-10-22): la sucursal se exige siempre que la clínica tenga alguna activa; ya no es una elección del laboratorio.
 const hasBranches=(await db.query('SELECT 1 FROM customer_branches WHERE laboratory_id=$1 AND customer_id=$2 AND active LIMIT 1',[auth.laboratory_id,customerId])).rowCount>0;
 if(hasBranches&&!link.customer_branch_id)rechazoCaptura(409,'SUCURSAL_PENDIENTE','Falta configurar la sucursal del dentista solicitante.');
 if(!link.customer_branch_id)return null;
 const branch=(await db.query(`SELECT * FROM customer_branches WHERE laboratory_id=$1 AND customer_id=$2 AND id=$3 AND active ${lock?'FOR SHARE':''}`,[auth.laboratory_id,customerId,link.customer_branch_id])).rows[0];
 if(!branch)throw new ApiError(422,'SUCURSAL_INVALIDA','La sucursal del dentista no está activa.');
 return branch;
}

// Captura nueva: cliente explícito, políticas y sucursal leídos de la base.
// Compatible con contextos de recepción antiguos fijos y nuevos globales.
// Contexto y cliente, sin dentista: base de autorizarActorCaptura y del rechazo de un pedido sin dentista (CA-031).
export async function autorizarContextoClienteCaptura(db,config,auth,{context_id,customer_id},{lock=false}={}) {
 if(config.labId!==auth.laboratory_id)throw new ApiError(403,'NO_AUTORIZADO');
 const resolved=await customerContext(db,auth,context_id,{lock});
 const ctx=resolved.context;
 if(!ctx?.permissions.includes('orders.create')||ctx.kind==='lab_staff'&&!labScope(auth,'ordenes.crear'))throw new ApiError(403,'NO_AUTORIZADO');
 if(ctx.customer_id&&ctx.customer_id!==customer_id)throw new ApiError(403,'NO_AUTORIZADO');
 if(!ctx.customer_id&&!(ctx.kind==='lab_staff'&&ctx.capture_all_customers))throw new ApiError(403,'NO_AUTORIZADO');
 const customer=(await db.query(`SELECT * FROM customers WHERE laboratory_id=$1 AND id=$2 AND active ${lock?'FOR UPDATE':''}`,[auth.laboratory_id,customer_id])).rows[0];
 if(!customer)throw new ApiError(403,'NO_AUTORIZADO');
 return {ctx,customer};
}
export async function autorizarActorCaptura(db,config,auth,{context_id,customer_id,requesting_dentist_id},{lock=false}={}) {
 const {ctx,customer}=await autorizarContextoClienteCaptura(db,config,auth,{context_id,customer_id},{lock});
 const link=(await db.query(`SELECT * FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND dentist_id=$3 AND active ${lock?'FOR SHARE':''}`,[auth.laboratory_id,customer_id,requesting_dentist_id])).rows[0];
 const dentist=(await db.query(`SELECT * FROM dentists WHERE laboratory_id=$1 AND id=$2 AND active ${lock?'FOR SHARE':''}`,[auth.laboratory_id,requesting_dentist_id])).rows[0];
 const model=dentist?{...dentist,customer_branch_id:link?.customer_branch_id}:null;
 if(ctx.kind==='lab_staff'&&(!link||!model)){ // V-043 [L]: el laboratorio recibe el motivo; la clínica sigue en 403.
  const nombre=dentist?.display_name??(await db.query('SELECT display_name FROM dentists WHERE laboratory_id=$1 AND id=$2',[auth.laboratory_id,requesting_dentist_id])).rows[0]?.display_name??'El dentista';
  throw new ApiError(422,'DENTISTA_NO_VINCULADO',`${nombre} no está vinculado a ${customer.display_name} o está inactivo. Elija otro dentista o revise el vínculo en Dentistas.`);
 }
 if(!link||!model||!authorizeCaptureReferences(ctx,{customer:{...customer,dentist_ids:[requesting_dentist_id]},dentist:model}).allowed||!dentroAlcancePersonal(ctx,requesting_dentist_id,link.customer_branch_id))throw new ApiError(403,'NO_AUTORIZADO');
 const n=Number((await db.query('SELECT count(*) AS n FROM customer_dentists WHERE laboratory_id=$1 AND dentist_id=$2 AND active',[auth.laboratory_id,requesting_dentist_id])).rows[0].n);
 if(n!==1)rechazoCaptura(409,'VINCULO_MULTIPLE','El dentista tiene más de un cliente activo; el laboratorio debe dejar uno solo.');
 if(customer.kind==='independent_dentist'&&ctx.kind==='independent_dentist'){
  const independientes=(await requireSettings(db,config,'clientes.independientes')).payload;
  if(!independientes.portal_independientes)rechazoCaptura(422,'OPCION_NO_DISPONIBLE',TEXTO_V317);
 }
 let policy=null,branch=null;
 if(customer.kind==='clinic') {
  policy=(await db.query('SELECT * FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[auth.laboratory_id,customer_id])).rows[0];
  validarPoliticaActor(ctx,customer,policy);
  branch=await sucursalDeSolicitante(db,auth,customer_id,link,{lock});
 }
 return {context:ctx,customer,dentist:model,branch,policy,customer_branch_id:branch?.id??null,capture_schema:'captura-v1'};
}
