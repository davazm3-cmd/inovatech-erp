import{z}from'zod';import{parse,uuid}from'../contracts.js';import{readRoute}from'../comun.js';
import{leerReporteClinicoCaptura}from'../dominio/captura-reporte-clinico.js';
export async function registrar({app,pool,config}){
 readRoute(app,pool,config)('/api/v1/captura/ordenes/:id/reporte-clinico',null,async(c,req,auth)=>{
  const{id}=parse(z.strictObject({id:uuid}),req.params),contextId=parse(uuid,req.headers['x-order-context']);
  return leerReporteClinicoCaptura(c,config,auth,{orderId:id,contextId});
 });
}
