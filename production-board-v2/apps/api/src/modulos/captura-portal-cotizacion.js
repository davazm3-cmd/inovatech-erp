import{reporteClinicoReceiptShape}from'../dominio/captura-motivos-contrato.js';
import {leerOrdenCaptura}from '../dominio/captura-ordenes.js';
import {z}from 'zod';
import {ApiError,authFor}from '../security.js';
import {uuid}from '../contracts.js';
import {commandRoute,receiptFrom,readOnly,preautorizar}from '../comun.js';
import {conCotizacionSaneada}from '../dominio/captura-cotizacion-registro.js';
import {cuerpoBorradorCaptura}from '../dominio/captura-ordenes-contrato.js';
import {autoridadMontosLaboratorio,previsualizarMontosNuevoPedido}from '../dominio/captura-montos-previos.js';
import {autoridadCostoNuevoPortal,previsualizarNuevoPedidoPortal,previsualizarCostoEnvioPortal}from '../dominio/captura-portal-cotizacion.js';
export async function registrar({app,pool,config}){
 const path='/api/v1/captura/ordenes/cotizacion-previa';
 app.addHook('preValidation',async req=>{if(req.routeOptions.url!==path)return;await preautorizar(pool,config,req,null);
  const ctx=req.headers['x-order-context'];if(ctx&&ctx!==req.body?.context_id)throw new ApiError(403,'NO_AUTORIZADO');
  await readOnly(pool,async c=>{const auth=await authFor(c,config,req.cookies.innovatech_session);if(uuid.safeParse(req.body?.context_id).success&&uuid.safeParse(req.body?.customer_id).success&&uuid.safeParse(req.body?.header?.requesting_dentist_id).success){const a=await autoridadCostoNuevoPortal(c,config,auth,req.body);if(!a.monetary)throw new ApiError(403,'NO_AUTORIZADO');}});
 });
 commandRoute(app,pool,config)(path,{name:'vistaPreviaNuevoPedidoPortal',isolation:'repeatable-read',permissions:null,schema:cuerpoBorradorCaptura,
  authorize:async({client:c,auth,body,lock})=>{const a=await autoridadCostoNuevoPortal(c,config,auth,body,{lock});if(!a.monetary)throw new ApiError(403,'NO_AUTORIZADO');},
  record:async({client:c,auth,body})=>{const a=await autoridadCostoNuevoPortal(c,config,auth,body);return{contract_version:2,customer_id:a.customer.id,context_id:a.context.id,requesting_dentist_id:a.dentist.id,capture_schema:'captura-v1',order_id:null};},
  receipt:receiptFrom({...reporteClinicoReceiptShape,quote_reference:z.string(),quote:z.unknown()}),execute:async({client:c,auth,key,body})=>({status:200,result:conCotizacionSaneada(await previsualizarNuevoPedidoPortal(c,config,{auth,key,body})),reference:null})
 });
 // David, 2026-12-07: monto de cada rubro mientras el laboratorio con economía captura un pedido nuevo. Sin referencia ni aceptación.
 commandRoute(app,pool,config)('/api/v1/captura/ordenes/montos-previos',{name:'vistaPreviaMontosLaboratorio',isolation:'repeatable-read',permissions:['ordenes.economia','finanzas.leer'],schema:cuerpoBorradorCaptura,
  authorize:async({client:c,auth,body,lock})=>{await autoridadMontosLaboratorio(c,config,auth,body,{lock});},
  record:async({client:c,auth,body})=>{const a=await autoridadMontosLaboratorio(c,config,auth,body);return{contract_version:2,customer_id:a.customer.id,context_id:a.context.id,requesting_dentist_id:a.dentist.id,capture_schema:'captura-v1',order_id:null};},
  receipt:receiptFrom({...reporteClinicoReceiptShape,montos:z.unknown()}),execute:async({client:c,auth,key,body})=>({status:200,result:await previsualizarMontosNuevoPedido(c,config,{auth,key,body}),reference:null})
 });
 const authorizeSaved=async({client:c,auth,params,body,lock})=>{const dto=await leerOrdenCaptura(c,config,auth,params.id,body.context_id,{lock});const a=await autoridadCostoNuevoPortal(c,config,auth,{context_id:body.context_id,customer_id:dto.customer_id,header:dto.header},{lock});if(!a.monetary)throw new ApiError(403,'NO_AUTORIZADO');return dto;};
 commandRoute(app,pool,config)('/api/v1/captura/ordenes/:id/cotizacion-portal/preview',{name:'vistaPreviaCostoEnvioPortal',isolation:'repeatable-read',permissions:null,params:z.strictObject({id:uuid}),schema:z.strictObject({context_id:uuid,expected_revision:z.string().regex(/^[1-9][0-9]*$/).max(18)}),authorize:authorizeSaved,
 record:async ctx=>{const dto=await authorizeSaved(ctx);return{contract_version:2,customer_id:dto.customer_id,context_id:ctx.body.context_id,requesting_dentist_id:dto.header.requesting_dentist_id,capture_schema:'captura-v1',order_id:ctx.params.id};},
 receipt:receiptFrom({quote_reference:z.string(),quote:z.unknown()}),execute:async({client:c,auth,key,params,body})=>({status:200,result:conCotizacionSaneada(await previsualizarCostoEnvioPortal(c,config,{auth,key,orderId:params.id,body})),reference:params.id})});

}
