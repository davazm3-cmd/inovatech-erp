import {z} from 'zod';
import {uuid,parse} from '../contracts.js';
import {ApiError} from '../security.js';
import {readRoute} from '../comun.js';
import {leerHistoriaAprobacionClinica} from '../dominio/captura-aprobacion-historia.js';
export async function registrar({app,pool,config}){
 readRoute(app,pool,config)('/api/v1/captura/ordenes/:id/aprobacion-clinica/historia',null,async(c,req,auth)=>{
 const {id}=parse(z.strictObject({id:uuid}),req.params),{context_id}=parse(z.strictObject({context_id:uuid}),req.query);
 if(req.headers['x-order-context']&&req.headers['x-order-context']!==context_id)throw new ApiError(403,'NO_AUTORIZADO');
 return leerHistoriaAprobacionClinica(c,config,auth,{orderId:id,contextId:context_id});
 });
}
