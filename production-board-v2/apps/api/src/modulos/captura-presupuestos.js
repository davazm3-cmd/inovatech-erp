import{reporteClinicoReceiptShape}from'../dominio/captura-motivos-contrato.js';
import {editarPresupuestoParaConversion,aceptarCotizacionConversionPortal} from '../dominio/captura-conversion-cambios.js';
import {registrarPendienteAprobacionClinica} from '../dominio/captura-aprobacion-clinica.js';
import {z} from 'zod';
import {uuid,parse,textoCaptura} from '../contracts.js';
import {ApiError,authFor} from '../security.js';
import {commandRoute,readRoute,receiptFrom,readOnly,requireAny} from '../comun.js';
import {autorizarActorCaptura} from '../customer-access.js';
import {cuerpoEditarBorradorCaptura,archivosDeclaradosCaptura} from '../dominio/captura-ordenes-contrato.js';
import {autorizarPresupuestoCaptura,publicarPresupuestoCaptura,convertirPresupuestoCaptura,leerAccionesPresupuestoCaptura} from '../dominio/captura-presupuesto-ciclo.js';
import {leerCicloCaptura} from '../dominio/captura-ciclo.js';
import {bloquearClaveDuplicadoCaptura,registrarRechazoDuplicadoCaptura} from '../dominio/captura-duplicados.js';
const version=z.string().regex(/^[1-9][0-9]*$/).max(18),params=z.strictObject({id:uuid});
const publication=z.strictObject({context_id:uuid,expected_revision:version,quote_revision:version,...archivosDeclaradosCaptura});
const conversion=z.strictObject({context_id:uuid,expected_revision:version,quote_revision:version.nullable(),confirmed:z.literal(true),
 confirmation_channel:z.enum(['telefono','presencial']).nullable().default(null),confirmed_by:textoCaptura(500).min(1).nullable().default(null),
 edit:cuerpoEditarBorradorCaptura.nullable().default(null),quote_reference:z.string().min(1).max(4096).nullable().default(null),...archivosDeclaradosCaptura});
const receipt=receiptFrom({...reporteClinicoReceiptShape,operation_id:z.string(),order_id:z.string(),revision:z.string(),folio:z.string().nullable(),review_status:z.string(),
 published_at:z.unknown(),quote_valid_until:z.string().nullable(),discarded_at:z.unknown(),initial_quote_revision:z.string().nullable(),awaiting_clinic_approval:z.boolean().optional(),request_id:z.string().optional()});
export async function registrar({app,pool,config,editarPresupuesto=editarPresupuestoParaConversion,aceptarCotizacionPortal=aceptarCotizacionConversionPortal,registrarPendienteAprobacion=registrarPendienteAprobacionClinica}){
 readRoute(app,pool,config)('/api/v1/captura/ordenes/:id/presupuesto/acciones',null,async(c,req,auth)=>{
  const p=parse(params,req.params),q=parse(z.strictObject({context_id:uuid}),req.query);
  if(req.headers['x-order-context']&&req.headers['x-order-context']!==q.context_id)throw new ApiError(403,'NO_AUTORIZADO');
  return leerAccionesPresupuestoCaptura(c,config,auth,{orderId:p.id,contextId:q.context_id});
 });
 const paths=new Map([['/api/v1/captura/ordenes/:id/presupuesto/publicar',true],['/api/v1/captura/ordenes/:id/presupuesto/convertir',false]]);
 app.addHook('preValidation',async req=>{
  if(!paths.has(req.routeOptions.url))return;
  await readOnly(pool,async c=>{
   const auth=await authFor(c,config,req.cookies.innovatech_session),publishing=paths.get(req.routeOptions.url);
   if(publishing){requireAny(auth,'ordenes.crear');requireAny(auth,'ordenes.economia','finanzas.leer');}
   const id=parse(params,req.params).id,contextId=parse(uuid,req.headers['x-order-context']??req.body?.context_id);
   if(req.body?.context_id&&contextId!==req.body.context_id)throw new ApiError(403,'NO_AUTORIZADO');
   await autorizarPresupuestoCaptura(c,config,auth,{orderId:id,contextId,publication:publishing});
  });
 });
 const command=commandRoute(app,pool,config);
 for(const[path,publishing]of paths){
  command(path,{name:publishing?'publicarPresupuestoCaptura':'convertirPresupuestoCaptura',schema:publishing?publication:conversion,params,permissions:null,receipt,csrfPrimero:true,isolation:'repeatable-read',
   authorize:async({client:c,auth,params:p,body,lock})=>{
    const scope=await autorizarPresupuestoCaptura(c,config,auth,{orderId:p.id,contextId:body.context_id,publication:publishing,lock});
    if(!publishing&&body.edit!==null&&body.quote_reference!==null&&(!['clinic_admin','independent_dentist'].includes(scope.context.kind)||!scope.context.permissions.includes('orders.economy.read')))throw new ApiError(403,'NO_AUTORIZADO');
    if(lock){const item=await leerCicloCaptura(c,config,p.id);const next=body.edit?.header;
     await bloquearClaveDuplicadoCaptura(c,config,{dentistId:next?.requesting_dentist_id??item.requesting_dentist_id,
      patientReference:next?.patient_reference??(await c.query('SELECT patient_reference FROM order_header_versions WHERE laboratory_id=$1 AND order_id=$2 AND header_revision=$3',[config.labId,p.id,item.header_revision])).rows[0].patient_reference});}
   },
   record:async({client:c,auth,params:p,body})=>{
    const item=await leerCicloCaptura(c,config,p.id);
    const dentist=body.edit?.header.requesting_dentist_id??item.requesting_dentist_id;
    await autorizarActorCaptura(c,config,auth,{context_id:body.context_id,customer_id:item.customer_id,requesting_dentist_id:dentist},{lock:false});
    return{contract_version:2,customer_id:item.customer_id,context_id:body.context_id,requesting_dentist_id:dentist,capture_schema:'captura-v1',order_id:p.id};
   },
   execute:async({client:c,auth,key,params:p,body})=>{
    const result=publishing?await publicarPresupuestoCaptura(c,config,{auth,key,orderId:p.id,body}):await convertirPresupuestoCaptura(c,config,{auth,key,orderId:p.id,body,editarPresupuesto,aceptarCotizacionPortal,registrarPendienteAprobacion});
    return{status:200,result,reference:p.id};
   },
   onRejected:async({client:c,auth,key,error})=>{if(error instanceof ApiError&&error.duplicateRejection)await registrarRechazoDuplicadoCaptura(c,config,auth,{key,rejection:error.duplicateRejection});},
  });
 }
}
