// R231 / SPEC §3.3 y §4.3. This helper never grants order scope, context activity,
// orders.read, file-class visibility, mutation or general economic permissions.
// All inputs must be authoritative server rows after ordinary order-read scope.
export function esPresupuestoPublicadoCaptura(order){return order?.capture_schema==='captura-v1'&&order.review_status==='borrador'&&Boolean(order.published_at)&&!order.discarded_at;}
export function autoridadPresupuestoCaptura({order,context,userId,policy,orderReadAllowed=false}){
 const result={isBudget:esPresupuestoPublicadoCaptura(order),canViewBudget:false,canReadAmounts:false};
 if(!result.isBudget||!orderReadAllowed||!context?.permissions?.includes('orders.read')||!context.active&&context.active!==undefined)return result;
 if(context.kind==='independent_dentist')return {...result,canViewBudget:true,canReadAmounts:true};
 if(!['clinic_admin','clinic_staff','clinic_dentist'].includes(context.kind)||order.customer_kind!=='clinic'||!policy?.capture_confirmed_at)return result;
 if(context.kind==='clinic_admin')return {...result,canViewBudget:true,canReadAmounts:true};
 const allowed=policy.budget_visibility==='todos'||policy.budget_visibility==='designada'&&policy.budget_user_id===userId;
 // Respuesta 27c (David, 2026-10-22): ver el presupuesto sigue la regla de la clínica; ver sus importes exige además la casilla «Mis dentistas ven los precios».
 return {...result,canViewBudget:allowed,canReadAmounts:allowed&&context.prices_visible===true};
}
export async function leerAutoridadPresupuestoCaptura(c,config,{order,context,userId,orderReadAllowed,lock=false}){
 let policy=null;
 if(esPresupuestoPublicadoCaptura(order)&&order.customer_kind==='clinic'&&['clinic_admin','clinic_staff','clinic_dentist'].includes(context?.kind))policy=(await c.query(`SELECT capture_confirmed_at,budget_visibility,budget_user_id FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2 ${lock?'FOR SHARE':''}`,[config.labId,order.customer_id])).rows[0];
 return autoridadPresupuestoCaptura({order,context,userId,policy,orderReadAllowed});
}
