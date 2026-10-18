import{reporteClinicoReceiptShape}from'../dominio/captura-motivos-contrato.js';
import {z} from 'zod';
import {uuid,parse} from '../contracts.js';
import {ApiError,authFor} from '../security.js';
import {commandRoute,receiptFrom,readOnly} from '../comun.js';
import {cuerpoEditarBorradorCaptura} from '../dominio/captura-ordenes-contrato.js';
import {autorizarPresupuestoCaptura} from '../dominio/captura-presupuesto-ciclo.js';
import {leerCicloCaptura} from '../dominio/captura-ciclo.js';
import {previsualizarConversionPresupuesto} from '../dominio/captura-conversion-cambios.js';
const version=z.string().regex(/^[1-9][0-9]*$/).max(18),params=z.strictObject({id:uuid});
const schema=z.strictObject({context_id:uuid,expected_revision:version,edit:cuerpoEditarBorradorCaptura});
const receipt=receiptFrom({...reporteClinicoReceiptShape,operation_id:uuid,order_id:uuid,revision:version,clinical_valid:z.boolean(),canReadAmounts:z.boolean(),quote_reference:z.string().nullable(),quote:z.unknown()});
export async function registrar({app,pool,config}){
 const path='/api/v1/captura/ordenes/:id/presupuesto/conversion-preview';
 app.addHook('preValidation',async req=>{
  if(req.routeOptions.url!==path)return;
  await readOnly(pool,async c=>{
   const auth=await authFor(c,config,req.cookies.innovatech_session),p=parse(params,req.params),contextId=parse(uuid,req.headers['x-order-context']??req.body?.context_id);
   if(req.body?.context_id&&req.body.context_id!==contextId)throw new ApiError(403,'NO_AUTORIZADO');
   await autorizarPresupuestoCaptura(c,config,auth,{orderId:p.id,contextId});
  });
 });
 commandRoute(app,pool,config)(path,{name:'vistaPreviaConversionPresupuesto',isolation:'repeatable-read',params,schema,permissions:null,receipt,csrfPrimero:true,
  authorize:async({client:c,auth,params:p,body,lock,operation})=>{
   const {context}=await autorizarPresupuestoCaptura(c,config,auth,{orderId:p.id,contextId:body.context_id,lock});
   if(operation?.result?.canReadAmounts===true&&(!['clinic_admin','independent_dentist'].includes(context.kind)||!context.permissions.includes('orders.economy.read')))throw new ApiError(403,'NO_AUTORIZADO');
  },
  record:async({client:c,params:p,body})=>{
   const item=await leerCicloCaptura(c,config,p.id);
   return{contract_version:2,customer_id:item.customer_id,context_id:body.context_id,requesting_dentist_id:body.edit.header.requesting_dentist_id,capture_schema:'captura-v1',order_id:p.id};
  },
  execute:async({client:c,auth,key,params:p,body})=>{
   const result=await previsualizarConversionPresupuesto(c,config,{auth,key,orderId:p.id,body});
   return{status:200,result:{operation_id:key,...result},reference:p.id};
  },
 });
}
