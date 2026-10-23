import {ApiError} from '../security.js';
import {z} from 'zod';
import {uuid,parse} from '../contracts.js';
import {readRoute,commandRoute,receiptFrom} from '../comun.js';
import {leerHojaProduccion,registrarHojaProduccion,historiaSalidasCaptura,leerCasoProduccion,registrarCasoProduccion,leerDocumentoClinica,registrarDocumentoClinica} from '../dominio/captura-impresion.js';
const params=z.strictObject({id:uuid});
export async function registrar({app,pool,config}){
 const read=readRoute(app,pool,config),command=commandRoute(app,pool,config);

 const context=req=>parse(uuid,req.headers['x-order-context']);
 read('/api/v1/captura/ordenes/:id/hoja-produccion',null,(c,req,auth)=>leerHojaProduccion(c,config,auth,{orderId:parse(params,req.params).id,contextId:context(req)}));
 read('/api/v1/captura/ordenes/:id/salidas',null,(c,req,auth)=>historiaSalidasCaptura(c,config,auth,{orderId:parse(params,req.params).id,contextId:context(req)}));
 command('/api/v1/captura/ordenes/:id/hoja-produccion/impresion',{
  isolation:'repeatable-read',name:'registrarImpresionCaptura',params,permissions:['ordenes.leer'],schema:z.strictObject({context_id:uuid,expected_revision:z.string().regex(/^[1-9]\d*$/)}),
  receipt:receiptFrom({operation_id:z.string(),order_id:z.string(),output_id:z.string(),document:z.unknown()}),
  authorize:({client:c,auth,params,body})=>leerHojaProduccion(c,config,auth,{orderId:params.id,contextId:body.context_id}),
  execute:({client:c,auth,key,params,body})=>registrarHojaProduccion(c,config,auth,{orderId:params.id,contextId:body.context_id,expectedRevision:body.expected_revision,key})
 });
 command('/api/v1/captura/ordenes/:id/hoja-produccion/descarga',{
  isolation:'repeatable-read',name:'registrarDescargaHojaCaptura',params,permissions:['ordenes.leer'],schema:z.strictObject({context_id:uuid,expected_revision:z.string().regex(/^[1-9]\d*$/)}),
  receipt:receiptFrom({operation_id:z.string(),order_id:z.string(),output_id:z.string(),document:z.unknown()}),
  authorize:({client:c,auth,params,body})=>leerHojaProduccion(c,config,auth,{orderId:params.id,contextId:body.context_id}),
  execute:({client:c,auth,key,params,body})=>registrarHojaProduccion(c,config,auth,{orderId:params.id,contextId:body.context_id,expectedRevision:body.expected_revision,key,kind:'descarga'})
 });

 read('/api/v1/captura/ordenes/:id/caso/hojas-produccion',null,(c,req,auth)=>leerCasoProduccion(c,config,auth,{orderId:parse(params,req.params).id,contextId:context(req)}));
 command('/api/v1/captura/ordenes/:id/caso/hojas-produccion/impresion',{
  isolation:'repeatable-read',name:'registrarImpresionCasoCaptura',params,permissions:['ordenes.leer'],schema:z.strictObject({context_id:uuid,expected_revisions:z.array(z.strictObject({order_id:uuid,revision:z.string().regex(/^[1-9]\d*$/)})).min(1).max(100)}),
  receipt:receiptFrom({operation_id:z.string(),order_id:z.string(),output_ids:z.array(z.string()),document:z.unknown()}),
  authorize:({client:c,auth,params,body})=>leerCasoProduccion(c,config,auth,{orderId:params.id,contextId:body.context_id}),
  execute:({client:c,auth,key,params,body})=>registrarCasoProduccion(c,config,auth,{orderId:params.id,contextId:body.context_id,expectedRevisions:body.expected_revisions,key})
 });
 command('/api/v1/captura/ordenes/:id/caso/hojas-produccion/descarga',{
  isolation:'repeatable-read',name:'registrarDescargaCasoCaptura',params,permissions:['ordenes.leer'],schema:z.strictObject({context_id:uuid,expected_revisions:z.array(z.strictObject({order_id:uuid,revision:z.string().regex(/^[1-9]\d*$/)})).min(1).max(100)}),
  receipt:receiptFrom({operation_id:z.string(),order_id:z.string(),output_ids:z.array(z.string()),document:z.unknown()}),
  authorize:({client:c,auth,params,body})=>leerCasoProduccion(c,config,auth,{orderId:params.id,contextId:body.context_id}),
  execute:({client:c,auth,key,params,body})=>registrarCasoProduccion(c,config,auth,{orderId:params.id,contextId:body.context_id,expectedRevisions:body.expected_revisions,key,kind:'descarga'})
 });

 read('/api/v1/captura/ordenes/:id/documento-clinica',null,(c,req,auth)=>leerDocumentoClinica(c,config,auth,{orderId:parse(params,req.params).id,contextId:context(req)}));
 command('/api/v1/captura/ordenes/:id/documento-clinica/impresion',{
  isolation:'repeatable-read',name:'registrarDocumentoClinicaCaptura',params,permissions:null,schema:z.strictObject({context_id:uuid,expected_revision:z.string().regex(/^[1-9]\d*$/)}),
  receipt:receiptFrom({operation_id:z.string(),order_id:z.string(),output_id:z.string(),document:z.unknown()}),
  authorize:async({client:c,auth,params,body,operation})=>{const current=await leerDocumentoClinica(c,config,auth,{orderId:params.id,contextId:body.context_id});if(operation?.result?.document?.commercial&&!current.commercial)throw new ApiError(403,'NO_AUTORIZADO');return current;},
  execute:({client:c,auth,key,params,body})=>registrarDocumentoClinica(c,config,auth,{orderId:params.id,contextId:body.context_id,expectedRevision:body.expected_revision,key})
 });
 command('/api/v1/captura/ordenes/:id/documento-clinica/descarga',{
  isolation:'repeatable-read',name:'registrarDescargaDocumentoClinicaCaptura',params,permissions:null,schema:z.strictObject({context_id:uuid,expected_revision:z.string().regex(/^[1-9]\d*$/)}),
  receipt:receiptFrom({operation_id:z.string(),order_id:z.string(),output_id:z.string(),document:z.unknown()}),
  authorize:async({client:c,auth,params,body,operation})=>{const current=await leerDocumentoClinica(c,config,auth,{orderId:params.id,contextId:body.context_id});if(operation?.result?.document?.commercial&&!current.commercial)throw new ApiError(403,'NO_AUTORIZADO');return current;},
  execute:({client:c,auth,key,params,body})=>registrarDocumentoClinica(c,config,auth,{orderId:params.id,contextId:body.context_id,expectedRevision:body.expected_revision,key,kind:'descarga'})
 });
}
