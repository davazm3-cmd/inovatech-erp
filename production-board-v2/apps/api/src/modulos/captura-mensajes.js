import {z} from 'zod';
import {uuid,parse} from '../contracts.js';
import {readRoute,commandRoute,receiptFrom,limitParam,preautorizar,readOnly,labScope} from '../comun.js';
import {authFor,ApiError} from '../security.js';
import {customerContext} from '../customer-access.js';
import {autorizarChat,escribirMensaje,marcarChatLeido,leerChat,contarNoLeidos} from '../dominio/captura-mensajes.js';
const params=z.strictObject({id:uuid});const context=uuid.nullable().optional().default(null);
export async function registrar({app,pool,config}){
 // Autoridad antes del contrato: el hook sólo cubre los dos comandos de este módulo.
 const rutas=new Set(['/api/v1/captura/ordenes/:id/mensajes','/api/v1/captura/ordenes/:id/mensajes/lectura']);
 app.addHook('preValidation',async req=>{
  if(req.method!=='POST'||!rutas.has(req.routeOptions.url))return;
  await preautorizar(pool,config,req,null);
  await readOnly(pool,async c=>{
   const auth=await authFor(c,config,req.cookies.innovatech_session);
   const raw=req.body?.context_id,contextValid=uuid.safeParse(raw),orderValid=uuid.safeParse(req.params?.id);
   if(raw!=null&&contextValid.success){
    const ctx=await customerContext(c,auth,raw);
    if(!ctx.context.permissions.includes('orders.read')&&!labScope(auth,'ordenes.leer'))throw new ApiError(403,'NO_AUTORIZADO');
   }else if(!labScope(auth,'ordenes.leer'))throw new ApiError(403,'NO_AUTORIZADO');
   if(orderValid.success&&(raw==null||contextValid.success))await autorizarChat(c,config,auth,{orderId:req.params.id,contextId:raw??null});
  });
 });
 const read=readRoute(app,pool,config),command=commandRoute(app,pool,config);
 read('/api/v1/captura/ordenes/:id/mensajes',null,async(c,req,auth)=>{
  const {id}=parse(params,req.params),q=parse(z.strictObject({after_seq:z.coerce.number().int().min(0).max(2147483647).optional().default(0),limit:limitParam(200,50)}),req.query??{});
  const contextId=req.headers['x-order-context']?parse(uuid,req.headers['x-order-context']):null;
  return leerChat(c,config,auth,{orderId:id,contextId,after:q.after_seq,limit:q.limit});
 });
 // Contadores para las listas de órdenes (laboratorio y portal). Hasta 100 órdenes por consulta.
 read('/api/v1/captura/mensajes/no-leidos',null,async(c,req,auth)=>{
  const q=parse(z.strictObject({order_ids:z.string().max(4000)}),req.query??{});
  const ids=parse(z.array(uuid).min(1).max(100),[...new Set(q.order_ids.split(',').map(x=>x.trim()).filter(Boolean))]);
  const contextId=req.headers['x-order-context']?parse(uuid,req.headers['x-order-context']):null;
  return contarNoLeidos(c,config,auth,{orderIds:ids,contextId});
 });
 command('/api/v1/captura/ordenes/:id/mensajes',{
  name:'escribirMensajeCaptura',params,permissions:null,schema:z.strictObject({context_id:context,text:z.string(),work_id:uuid.nullable().optional().default(null)}),
  receipt:receiptFrom({operation_id:z.string(),message_id:z.string(),order_id:z.string(),seq:z.string()}),
  authorize:({client:c,auth,params,body,lock})=>autorizarChat(c,config,auth,{orderId:params.id,contextId:body.context_id,lock}),
  execute:({client:c,auth,key,params,body})=>escribirMensaje(c,config,auth,{orderId:params.id,contextId:body.context_id,text:body.text,workId:body.work_id,key})
 });
 command('/api/v1/captura/ordenes/:id/mensajes/lectura',{
  name:'marcarMensajesCapturaLeidos',params,permissions:null,schema:z.strictObject({context_id:context,last_read_seq:z.number().int().min(0).max(2147483647)}),
  receipt:receiptFrom({operation_id:z.string(),order_id:z.string(),last_read_seq:z.string(),revision:z.string()}),
  authorize:({client:c,auth,params,body,lock})=>autorizarChat(c,config,auth,{orderId:params.id,contextId:body.context_id,lock}),
  execute:({client:c,auth,key,params,body})=>marcarChatLeido(c,config,auth,{orderId:params.id,contextId:body.context_id,seq:body.last_read_seq,key})
 });
}
