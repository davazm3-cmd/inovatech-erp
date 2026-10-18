import {z} from 'zod';import {uuid,textoCaptura,motivoCaptura} from '../contracts.js';import {commandRoute,receiptFrom,readOnly,preautorizar,labScope} from '../comun.js';
import {authFor,ApiError} from '../security.js';import {customerContext} from '../customer-access.js';
import {autorizarAccionAdjuntoCaptura,aplicarAccionAdjuntoCaptura} from '../dominio/captura-adjuntos.js';
export async function registrar({app,pool,config}){
 const actions={clase:'reclasificar',retiro:'retirar',restauracion:'restaurar'};
 app.addHook('preValidation',async req=>{
  const suffix=req.routeOptions.url?.split('/').at(-1);if(req.method!=='POST'||!req.routeOptions.url?.startsWith('/api/v1/captura/ordenes/:id/archivos/:attachment/')||!actions[suffix])return;
  await preautorizar(pool,config,req,null);await readOnly(pool,async c=>{const auth=await authFor(c,config,req.cookies.innovatech_session),raw=req.body?.context_id;
   if(raw!=null&&uuid.safeParse(raw).success){const resolved=await customerContext(c,auth,raw);if(!resolved.context.permissions.includes('orders.create')&&!labScope(auth,'ordenes.gestionar'))throw new ApiError(403,'NO_AUTORIZADO');}
   else if(!labScope(auth,'ordenes.gestionar'))throw new ApiError(403,'NO_AUTORIZADO');
   if(uuid.safeParse(req.params.id).success&&uuid.safeParse(req.params.attachment).success&&(raw==null||uuid.safeParse(raw).success))await autorizarAccionAdjuntoCaptura(c,config,auth,{orderId:req.params.id,attachmentId:req.params.attachment,contextId:raw??null,action:actions[suffix]});
  });
 });
 const command=commandRoute(app,pool,config),params=z.strictObject({id:uuid,attachment:uuid});
 for(const [suffix,action,name]of [['clase','reclasificar','reclasificarArchivoCaptura'],['retiro','retirar','retirarArchivoCaptura'],['restauracion','restaurar','restaurarArchivoCaptura']])command(`/api/v1/captura/ordenes/:id/archivos/:attachment/${suffix}`,{
  name,params,permissions:null,schema:z.strictObject({context_id:uuid.nullable().optional().default(null),reason:motivoCaptura().optional().default(''),...(action==='reclasificar'?{visibility:z.enum(['compartida','comercial','interna'])}:{})}),
  receipt:receiptFrom({operation_id:z.string(),order_id:z.string(),attachment_id:z.string(),history_id:z.string()}),
  authorize:({client:c,auth,params,body,lock})=>autorizarAccionAdjuntoCaptura(c,config,auth,{orderId:params.id,attachmentId:params.attachment,contextId:body.context_id,action,lock}),
  execute:({client:c,auth,params,body,key})=>aplicarAccionAdjuntoCaptura(c,config,auth,{orderId:params.id,attachmentId:params.attachment,contextId:body.context_id,action,reason:body.reason,visibility:body.visibility,key})
 });
}
