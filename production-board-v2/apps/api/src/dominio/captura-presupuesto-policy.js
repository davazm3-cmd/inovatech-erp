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
 // CAP-12 (David, 2026-11-09; R-231): el administrador de la clínica siempre ve el presupuesto; su personal y sus dentistas solo con la casilla «Mis dentistas ven los precios» (212). Sin ella, V-310.
 const allowed=context.prices_visible===true;
 return {...result,canViewBudget:allowed,canReadAmounts:allowed};
}
export async function leerAutoridadPresupuestoCaptura(c,config,{order,context,userId,orderReadAllowed,lock=false}){
 let policy=null;
 if(esPresupuestoPublicadoCaptura(order)&&order.customer_kind==='clinic'&&['clinic_admin','clinic_staff','clinic_dentist'].includes(context?.kind))policy=(await c.query(`SELECT capture_confirmed_at FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2 ${lock?'FOR SHARE':''}`,[config.labId,order.customer_id])).rows[0];
 return autoridadPresupuestoCaptura({order,context,userId,policy,orderReadAllowed});
}
