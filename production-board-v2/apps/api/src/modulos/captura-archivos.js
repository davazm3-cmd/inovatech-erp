import {z} from 'zod';
import {uuid,parse,textoCaptura,motivoCaptura} from '../contracts.js';
import {readRoute,commandRoute,receiptFrom,readOnly,preautorizar,labScope} from '../comun.js';
import {authFor,ApiError} from '../security.js';
import {customerContext} from '../customer-access.js';
import {autorizarArchivosCaptura,listarEnlacesEscaneo,agregarEnlaceEscaneo,retirarEnlaceEscaneo} from '../dominio/captura-archivos.js';
const params=z.strictObject({id:uuid}),context=uuid.nullable().optional().default(null);
export async function registrar({app,pool,config}){
 const read=readRoute(app,pool,config),command=commandRoute(app,pool,config),paths=new Set(['/api/v1/captura/ordenes/:id/escaneos','/api/v1/captura/ordenes/:id/escaneos/:link/retiro']);
 app.addHook('preValidation',async req=>{
  if(req.method!=='POST'||!paths.has(req.routeOptions.url))return;await preautorizar(pool,config,req,null);
  await readOnly(pool,async c=>{const auth=await authFor(c,config,req.cookies.innovatech_session),raw=req.body?.context_id,validContext=uuid.safeParse(raw),validOrder=uuid.safeParse(req.params?.id);
   if(raw!=null&&validContext.success){const r=await customerContext(c,auth,raw);if(!r.context.permissions.includes('orders.create')&&!labScope(auth,'ordenes.gestionar'))throw new ApiError(403,'NO_AUTORIZADO');}
   else if(!labScope(auth,'ordenes.gestionar'))throw new ApiError(403,'NO_AUTORIZADO');
   if(validOrder.success&&(raw==null||validContext.success))await autorizarArchivosCaptura(c,config,auth,{orderId:req.params.id,contextId:raw??null,write:true});
  });
 });
 read('/api/v1/captura/ordenes/:id/escaneos',null,async(c,req,auth)=>{const p=parse(params,req.params);const contextId=req.headers['x-order-context']?parse(uuid,req.headers['x-order-context']):null;return listarEnlacesEscaneo(c,config,auth,{orderId:p.id,contextId});});
 command('/api/v1/captura/ordenes/:id/escaneos',{
  name:'agregarEnlaceEscaneo',params,permissions:null,schema:z.strictObject({context_id:context,url:z.string(),additional:z.boolean().optional().default(false),replaces_link_id:uuid.nullable().optional().default(null)}),
  receipt:receiptFrom({operation_id:z.string(),order_id:z.string(),link_id:z.string(),replaces_link_id:z.string().nullable()}),
  authorize:({client:c,auth,params,body,lock})=>autorizarArchivosCaptura(c,config,auth,{orderId:params.id,contextId:body.context_id,write:true,lock}),
  execute:({client:c,auth,key,params,body})=>agregarEnlaceEscaneo(c,config,auth,{orderId:params.id,contextId:body.context_id,url:body.url,additional:body.additional,replacesId:body.replaces_link_id,key})
 });
 command('/api/v1/captura/ordenes/:id/escaneos/:link/retiro',{
  name:'retirarEnlaceEscaneo',params:z.strictObject({id:uuid,link:uuid}),permissions:null,schema:z.strictObject({context_id:context,reason:motivoCaptura().min(1)}),
  receipt:receiptFrom({operation_id:z.string(),order_id:z.string(),link_id:z.string(),withdrawn:z.boolean()}),
  authorize:({client:c,auth,params,body,lock})=>autorizarArchivosCaptura(c,config,auth,{orderId:params.id,contextId:body.context_id,write:true,lock}),
  execute:({client:c,auth,key,params,body})=>retirarEnlaceEscaneo(c,config,auth,{orderId:params.id,contextId:body.context_id,linkId:params.link,reason:body.reason,key})
 });
}
