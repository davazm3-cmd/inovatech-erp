import{ApiError}from'../security.js';
import{agregarPruebaCaptura,cancelarPruebaPlanCaptura}from'./captura-pruebas.js';
// The surrounding native command owns order/admin locks and rolls back clinical + plan changes together.
import{comprobarOperacionPlanPublico}from'./captura-plan-edicion-autoridad.js';
export async function aplicarPlanEdicionCaptura(c,config,auth,{orderId,contextId,key,works,mapping}){
 if(!works.some(w=>w.planned_proofs?.length||w.cancelled_proofs?.length))return;
 await comprobarOperacionPlanPublico(c,config,auth,{orderId,contextId,key});
 const byKey=new Map(mapping.map(m=>[m.client_work_key,m.work_id]));
 for(const w of works){const workId=byKey.get(w.client_work_key);if(!workId)throw new ApiError(422,'TRABAJO_AJENO');for(const body of w.cancelled_proofs??[])await cancelarPruebaPlanCaptura(c,config,auth,{orderId,contextId,key,workId,body,publicEdit:true});}
 for(const w of works){const workId=byKey.get(w.client_work_key);for(const proof of w.planned_proofs??[])await agregarPruebaCaptura(c,config,auth,{orderId,contextId,key,body:{...proof,work_id:workId},publicEdit:true,textoLibre:true});}
}
