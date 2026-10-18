import {z} from 'zod';
import {uuid,parse,textoCaptura,motivoCaptura} from '../contracts.js';
import {readRoute,commandRoute,receiptFrom} from '../comun.js';
import {autorizarVistaCaptura,leerArchivoVista,cambiarArchivoVista,historiaArchivoVista,autorizarGrupoCaptura,agruparOrdenesCaptura,quitarOrdenGrupo,leerCasoCaptura,leerMetadataCasoCaptura} from '../dominio/captura-casos.js';
const params=z.strictObject({id:uuid}),context=uuid.nullable().optional().default(null);
const archiveReceipt=receiptFrom({operation_id:z.string(),order_id:z.string(),archived:z.boolean(),seq:z.string()});
export async function registrar({app,pool,config}){
 const read=readRoute(app,pool,config),command=commandRoute(app,pool,config);
 const contextFrom=req=>req.headers['x-order-context']?parse(uuid,req.headers['x-order-context']):null;
 read('/api/v1/captura/ordenes/:id/archivo-vista',null,async(c,req,auth)=>leerArchivoVista(c,config,auth,{orderId:parse(params,req.params).id,contextId:contextFrom(req)}));
 read('/api/v1/captura/ordenes/:id/archivo-vista/historia',['ordenes.leer'],async(c,req,auth)=>historiaArchivoVista(c,config,auth,{orderId:parse(params,req.params).id}));
 for(const [suffix,name,action]of[['archivar','archivarOrden','archivar'],['restaurar','restaurarOrdenArchivada','restaurar']])command(`/api/v1/captura/ordenes/:id/archivo-vista/${suffix}`,{
  name,params,permissions:null,schema:z.strictObject({context_id:context}),receipt:archiveReceipt,
  authorize:({client:c,auth,params,body,lock})=>autorizarVistaCaptura(c,config,auth,{orderId:params.id,contextId:body.context_id,lock}),
  execute:({client:c,auth,key,params,body})=>cambiarArchivoVista(c,config,auth,{orderId:params.id,contextId:body.context_id,action,key})
 });
 read('/api/v1/captura/ordenes/:id/caso',null,async(c,req,auth)=>leerMetadataCasoCaptura(c,config,auth,{orderId:parse(params,req.params).id,contextId:contextFrom(req)}));
 read('/api/v1/captura/casos/:id',null,async(c,req,auth)=>leerCasoCaptura(c,config,auth,{groupId:parse(params,req.params).id,contextId:contextFrom(req)}));
 command('/api/v1/captura/casos',{
  name:'agruparOrdenes',permissions:['ordenes.gestionar','ordenes.leer'],schema:z.strictObject({order_ids:z.array(uuid).min(1).max(100).refine(ids=>new Set(ids).size===ids.length,'órdenes repetidas'),group_id:uuid.nullable().optional().default(null)}),
  receipt:receiptFrom({operation_id:z.string(),group_id:z.string(),group_number:z.string(),order_ids:z.array(z.string())}),
  authorize:({client:c,auth,body,lock})=>autorizarGrupoCaptura(c,config,auth,body.order_ids,{lock}),
  execute:({client:c,auth,key,body})=>agruparOrdenesCaptura(c,config,auth,{orderIds:body.order_ids,groupId:body.group_id,key})
 });
 command('/api/v1/captura/casos/:id/quitar',{
  name:'quitarDeGrupo',params,permissions:['ordenes.gestionar','ordenes.leer'],schema:z.strictObject({order_id:uuid,reason:motivoCaptura().min(1)}),
  receipt:receiptFrom({operation_id:z.string(),group_id:z.string(),order_id:z.string()}),
  authorize:({client:c,auth,body,lock})=>autorizarGrupoCaptura(c,config,auth,[body.order_id],{lock}),
  execute:({client:c,auth,key,params,body})=>quitarOrdenGrupo(c,config,auth,{orderId:body.order_id,groupId:params.id,reason:body.reason,key})
 });
}
