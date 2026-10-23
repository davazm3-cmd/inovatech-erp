import {z} from 'zod';
import {uuid,parse,textoCaptura,motivoCaptura} from '../contracts.js';
import {readRoute,commandRoute,receiptFrom,shortText,readOnly,preautorizar,labScope} from '../comun.js';
import {authFor,ApiError} from '../security.js';
import {customerContext} from '../customer-access.js';
import {autorizarArchivosCaptura} from '../dominio/captura-archivos.js';
import {listarPruebasCaptura,agregarPruebaCaptura,registrarEventoPruebaCaptura} from '../dominio/captura-pruebas.js';
const params=z.strictObject({id:uuid}),context=uuid.nullable().optional().default(null),revision=z.string().regex(/^(0|[1-9][0-9]*)$/).max(18),receipt=receiptFrom({operation_id:z.string(),order_id:z.string(),proof_id:z.string(),revision:z.string(),state:z.string(),attempt:z.number()});
export const pruebaCaptura=z.discriminatedUnion('kind',[z.strictObject({kind:z.literal('catalogo'),proof_code:z.string().min(1).max(40),work_id:uuid,plan_order:z.number().int().min(1).max(32767).optional(),context_id:context}),z.strictObject({kind:z.literal('otro'),other_text:z.string().trim().max(100),work_id:uuid,plan_order:z.number().int().min(1).max(32767).optional(),context_id:context})]);
export async function registrar({app,pool,config}){
 const path='/api/v1/captura/ordenes/:id/pruebas',eventPath=`${path}/:proof/eventos`,read=readRoute(app,pool,config),command=commandRoute(app,pool,config),paths=new Set([path,eventPath]);
 app.addHook('preValidation',async req=>{
  if(req.method!=='POST'||!paths.has(req.routeOptions.url))return;await preautorizar(pool,config,req,null);
  await readOnly(pool,async c=>{const auth=await authFor(c,config,req.cookies.innovatech_session),raw=req.body?.context_id;
   if(raw!=null&&uuid.safeParse(raw).success){const r=await customerContext(c,auth,raw);if(!r.context.permissions.includes('orders.read')&&!labScope(auth,'ordenes.gestionar'))throw new ApiError(403,'NO_AUTORIZADO');}else if(!labScope(auth,'ordenes.gestionar'))throw new ApiError(403,'NO_AUTORIZADO');
   if(uuid.safeParse(req.params.id).success&&(raw==null||uuid.safeParse(raw).success))await autorizarArchivosCaptura(c,config,auth,{orderId:req.params.id,contextId:raw??null,write:req.routeOptions.url===path});
  });
 });
 read(path,null,async(c,req,auth)=>listarPruebasCaptura(c,config,auth,{orderId:parse(params,req.params).id,contextId:req.headers['x-order-context']??null}));
 command(path,{name:'agregarPruebaCaptura',params,permissions:null,schema:pruebaCaptura,receipt,authorize:({client:c,auth,params,body,lock})=>autorizarArchivosCaptura(c,config,auth,{orderId:params.id,contextId:body.context_id,write:true,lock}),execute:({client:c,auth,key,params,body})=>agregarPruebaCaptura(c,config,auth,{orderId:params.id,contextId:body.context_id,key,body})});
 command(eventPath,{name:'registrarEventoPruebaCaptura',params:params.extend({proof:uuid}),permissions:null,schema:z.strictObject({context_id:context,expected_revision:revision,kind:z.enum(['enviada','de_regreso','aprobada','requiere_ajuste','cancelada']),note:motivoCaptura().optional(),channel_code:z.string().min(1).max(40).optional(),on_behalf_dentist_id:uuid.optional()}),receipt,
 authorize:async({client:c,auth,params,body,lock})=>{const access=await autorizarArchivosCaptura(c,config,auth,{orderId:params.id,contextId:body.context_id,lock});if(!access.portal&&!labScope(auth,'ordenes.gestionar'))throw new ApiError(403,'NO_AUTORIZADO');},
 execute:({client:c,auth,key,params,body})=>registrarEventoPruebaCaptura(c,config,auth,{orderId:params.id,contextId:body.context_id,key,proofId:params.proof,body})});
}
