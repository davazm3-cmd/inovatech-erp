const portalKinds=new Set(['clinic_admin','clinic_staff','clinic_dentist','independent_dentist']);
export function resumenEnvioCaptura({order,context,dirty=false,pending=false,report=null,reportCurrent=false}={}){
 const cycle=order?.cycle??order;
 if(!portalKinds.has(context?.kind)||!context.permissions?.includes('orders.read')||!order?.order_id||!cycle?.folio||cycle.review_status!=='en_revision'||order.awaiting_clinic_approval||dirty)return null;
 if(pending)return{complete:false};
 return{complete:true,folio:cycle.folio,state:'Esperando la aceptación del laboratorio',works:(order.works??[]).map((w,i)=>({key:w.work_id,name:w.display_name??`Trabajo ${i+1}`,quantity:w.quantity})),warnings:reportCurrent?(report?.warnings??[]).map(w=>({message:w.mensaje,work:w.trabajo,tooth:w.diente})):null};
}
