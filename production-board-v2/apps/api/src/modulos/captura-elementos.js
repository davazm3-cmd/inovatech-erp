import {z} from 'zod';
import {uuid,parse,textoCaptura,motivoCaptura} from '../contracts.js';
import {textoLimiteOtro} from '../../../../shared/captura-textos-elementos.mjs';
import {readRoute,commandRoute,receiptFrom,readOnly,preautorizar,labScope} from '../comun.js';
import {authFor,ApiError} from '../security.js';
import {customerContext} from '../customer-access.js';
import {autorizarArchivosCaptura} from '../dominio/captura-archivos.js';
import {listarElementosCaptura,corregirElementosCaptura} from '../dominio/captura-elementos.js';
const params=z.strictObject({id:uuid});
export const elementoCaptura=z.discriminatedUnion('kind',[z.strictObject({kind:z.literal('catalogo'),item_code:z.string().min(1).max(40)}),z.strictObject({kind:z.literal('otro'),other_text:textoCaptura(100,textoLimiteOtro)})]);
export async function registrar({app,pool,config}){
 const path='/api/v1/captura/ordenes/:id/elementos',read=readRoute(app,pool,config),command=commandRoute(app,pool,config);
 app.addHook('preValidation',async req=>{
  if(req.method!=='POST'||req.routeOptions.url!==path)return;await preautorizar(pool,config,req,null);
  await readOnly(pool,async c=>{const auth=await authFor(c,config,req.cookies.innovatech_session),raw=req.body?.context_id;
   if(raw!=null&&uuid.safeParse(raw).success){const r=await customerContext(c,auth,raw);if(!r.context.permissions.includes('orders.create')&&!labScope(auth,'ordenes.gestionar'))throw new ApiError(403,'NO_AUTORIZADO');}else if(!labScope(auth,'ordenes.gestionar'))throw new ApiError(403,'NO_AUTORIZADO');
   if(uuid.safeParse(req.params.id).success&&(raw==null||uuid.safeParse(raw).success))await autorizarArchivosCaptura(c,config,auth,{orderId:req.params.id,contextId:raw??null,write:true});
  });
 });
 read(path,null,async(c,req,auth)=>listarElementosCaptura(c,config,auth,{orderId:parse(params,req.params).id,contextId:req.headers['x-order-context']??null}));
 command(path,{name:'corregirElementosCaptura',params,permissions:null,schema:z.strictObject({context_id:uuid.nullable().optional().default(null),expected_revision:z.string().regex(/^[1-9][0-9]*$/).max(18),reason:motivoCaptura().optional().default(''),items:z.array(elementoCaptura).max(32767),channel_code:z.string().min(1).max(40).optional(),requested_by:z.discriminatedUnion('kind',[z.strictObject({kind:z.literal('dentista'),dentist_id:uuid}),z.strictObject({kind:z.literal('usuario_clinica'),user_id:uuid,context_id:uuid})]).optional()}),
 receipt:receiptFrom({operation_id:z.string(),order_id:z.string(),revision:z.string(),header_revision:z.string()}),
 authorize:({client:c,auth,params,body,lock})=>autorizarArchivosCaptura(c,config,auth,{orderId:params.id,contextId:body.context_id,write:true,lock}),
 execute:({client:c,auth,key,params,body})=>corregirElementosCaptura(c,config,auth,{orderId:params.id,contextId:body.context_id,key,body})});
}
