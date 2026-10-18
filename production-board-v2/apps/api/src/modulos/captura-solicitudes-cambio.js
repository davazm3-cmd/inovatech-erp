import{reporteClinicoReceiptShape}from'../dominio/captura-motivos-contrato.js';
import {bloquearEnviosDe}from '../dominio/flujo.js';
import {aplicarSolicitudCancelacionCaptura}from '../dominio/captura-cancelacion-integracion.js';
import {aplicarSolicitudCambioCaptura}from '../dominio/captura-aplicar-solicitud.js';
import {compromisoActualizacionCaptura}from './captura-revision.js';
import {z}from 'zod';
import {uuid,textoCaptura,motivoCaptura}from '../contracts.js';
import {ApiError,authFor}from '../security.js';
import {readRoute,commandRoute,receiptFrom,readOnly,preautorizar}from '../comun.js';
import {cuerpoEditarBorradorCaptura}from '../dominio/captura-ordenes-contrato.js';
import {autorizarSolicitudCambioCaptura,listarSolicitudesCambioCaptura,solicitarCambioCaptura,decidirSolicitudCambioCaptura}from '../dominio/captura-solicitudes-cambio.js';
const revision=z.string().regex(/^[1-9][0-9]*$/).max(18),reason=motivoCaptura().min(1),params=z.strictObject({id:uuid});
export const solicitarCambioSchema=z.strictObject({context_id:uuid,expected_order_revision:revision,request_kind:z.enum(['cambio','cancelacion']),reason,attachment_ids:z.array(uuid).max(100).optional(),requested_changes:cuerpoEditarBorradorCaptura.omit({context_id:true,customer_id:true,expected_revision:true,reason:true}).optional()}).refine(v=>v.request_kind!=='cancelacion'||v.requested_changes===undefined);
export const resolverCambioSchema=z.strictObject({context_id:uuid,expected_revision:revision,expected_order_revision:revision.optional(),status:z.enum(['aplicada','rechazada']),reason,cancellation:z.strictObject({reason_code:z.string().min(1).max(80),reason_text:reason,related_order_id:uuid.nullable().default(null)}).nullable().default(null),acceptance_commitments:z.array(compromisoActualizacionCaptura).default([])}).refine(v=>v.status!=='aplicada'||Boolean(v.expected_order_revision));
export async function registrar({app,pool,config,applyChange=aplicarSolicitudCambioCaptura,applyCancellation=aplicarSolicitudCancelacionCaptura}){
 const read=readRoute(app,pool,config),command=commandRoute(app,pool,config),path='/api/v1/captura/ordenes/:id/solicitudes-cambio';
 const paths=new Set([path,`${path}/:request/retirar`,`${path}/:request/resolver`]);
 app.addHook('preValidation',async req=>{if(!paths.has(req.routeOptions.url))return;
  if(req.method==='POST'){await preautorizar(pool,config,req,null);const selected=req.headers['x-order-context'];if(selected&&selected!==req.body?.context_id)throw new ApiError(403,'NO_AUTORIZADO');}
  await readOnly(pool,async c=>{const auth=await authFor(c,config,req.cookies.innovatech_session);if(uuid.safeParse(req.params.id).success&&uuid.safeParse(req.method==='POST'?req.body?.context_id:req.headers['x-order-context']).success)await autorizarSolicitudCambioCaptura(c,config,auth,{orderId:req.params.id,contextId:req.method==='POST'?req.body.context_id:req.headers['x-order-context'],action:req.method!=='POST'?'leer':req.routeOptions.url===path?'solicitar':req.routeOptions.url.endsWith('/retirar')?'retirar':'resolver'});});
 });
 const receipt=receiptFrom({...reporteClinicoReceiptShape,operation_id:z.string(),order_id:z.string(),request_id:z.string(),revision:z.string(),status:z.enum(['abierta','aplicada','rechazada','retirada'])});
 read(path,null,(c,req,auth)=>listarSolicitudesCambioCaptura(c,config,auth,{orderId:req.params.id,contextId:req.headers['x-order-context']??null}));
 const authorize=action=>async({client:c,auth,params:p,body,lock})=>{if(lock&&action==='resolver'&&body.status==='aplicada'){const r=(await c.query('SELECT request_kind FROM order_change_requests WHERE laboratory_id=$1 AND order_id=$2 AND id=$3',[config.labId,p.id,p.request])).rows[0];if(r?.request_kind==='cancelacion')await bloquearEnviosDe(c,config,{orderId:p.id});}return autorizarSolicitudCambioCaptura(c,config,auth,{orderId:p.id,contextId:body.context_id,action,lock});};
 command(path,{name:'solicitarCambioCaptura',params,permissions:null,schema:solicitarCambioSchema,receipt,authorize:authorize('solicitar'),execute:({client:c,auth,key,params:p,body})=>solicitarCambioCaptura(c,config,auth,{orderId:p.id,key,body})});
 for(const [suffix,name,action,schema]of[
  ['retirar','retirarSolicitudCambioCaptura','retirar',z.strictObject({context_id:uuid,expected_revision:revision})],
  ['resolver','resolverSolicitudCambioCaptura','resolver',resolverCambioSchema]
 ])command(`${path}/:request/${suffix}`,{name,params:params.extend({request:uuid}),permissions:null,isolation:'repeatable-read',schema,receipt,record:async({client,params:p,body})=>{const o=(await client.query("SELECT customer_id FROM orders WHERE laboratory_id=$1 AND id=$2",[config.labId,p.id])).rows[0];return {contract_version:2,order_id:p.id,customer_id:o.customer_id,context_id:body.context_id};},authorize:authorize(action),execute:({client:c,auth,key,params:p,body})=>decidirSolicitudCambioCaptura(c,config,auth,{orderId:p.id,requestId:p.request,key,body:action==='retirar'?{...body,status:'retirada'}:body,applyChange,applyCancellation})});
}
