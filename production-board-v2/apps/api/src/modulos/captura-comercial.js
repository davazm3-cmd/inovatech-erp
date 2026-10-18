import {z} from 'zod';
import {authFor} from '../security.js';
import {parseCaptura} from '../captura-errors.js';
import {uuid,textoCaptura,motivoCaptura} from '../contracts.js';
import {commandRoute,receiptFrom,readOnly} from '../comun.js';
import {autorizarCotizacionCaptura} from '../dominio/captura-cotizacion-registro.js';
import {guardarComercial,guardarUrgencia,permisosComerciales} from '../dominio/captura-comercial.js';
import {textoPorcentajeUrgenciaInvalido,textoPorcentajeInvalido,textoMontoDescuentoInvalido} from '../../../../shared/captura-textos-cotizacion.mjs';
const rev=z.string().regex(/^(0|[1-9][0-9]*)$/),text=motivoCaptura().min(1),motivo=motivoCaptura().nullish();
const amount=z.string().regex(/^(?:0|[1-9][0-9]{0,11})(?:\.[0-9]{1,2})?$/);
const pct=decimals=>z.string().regex(new RegExp(`^(?:0|[1-9][0-9]?|100)(?:\\.[0-9]{1,${decimals}})?$`)).refine(v=>!/^100\.[0-9]*[1-9]/.test(v));
const identity={context_id:uuid,expected_revision:rev,work_line_key:uuid,line_kind:z.enum(['concepto','material']),price_key:z.string().regex(/^[a-z0-9][a-z0-9_.-]{0,79}$/)};
const schema=z.discriminatedUnion('action',[
 z.strictObject({...identity,action:z.literal('descuento'),pct:pct(4).nullable(),amount:amount.nullable(),reason_code:z.string().max(80).nullish(),reason:motivo}).refine(v=>(v.pct!==null)!==(v.amount!==null)),
 z.strictObject({...identity,action:z.literal('ajuste'),amount,sign:z.enum(['+','-']),reason:motivoCaptura().optional()}),
 z.strictObject({...identity,action:z.literal('retirar_descuento')}),
 z.strictObject({...identity,action:z.literal('retirar_ajuste')})]);
// V-086: un campo no declarado (p. ej. `total`) es 400 DATOS_INVALIDOS con field_errors[].codigo CAMPO_NO_PERMITIDO.
// S-43: el subcódigo y el texto V-089 se añaden al 400 DATOS_INVALIDOS sin recortar el valor.
const conDetalle=(esquema,{urgencia=false}={})=>z.unknown().transform(valor=>{
 try{return parseCaptura(esquema,valor);}catch(error){
  const campos=error.field_errors??[];
  if(campos.some(f=>f.codigo==='TEXTO_DEMASIADO_LARGO'))error.subcode='TEXTO_DEMASIADO_LARGO';
  if(urgencia)for(const f of campos)if(f.campo==='pct'&&f.codigo==='FORMATO_INVALIDO'){f.mensaje=textoPorcentajeUrgenciaInvalido();error.subcode='FORMATO_INVALIDO';}
  // V-084 y V-085: el descuento por línea da el texto literal de la SPEC en el 400 DATOS_INVALIDOS.
  if(valor?.action==='descuento')for(const f of campos){
   if(f.campo==='pct'&&f.codigo==='FORMATO_INVALIDO'){f.mensaje=textoPorcentajeInvalido();error.subcode='FORMATO_INVALIDO';}
   if(f.campo==='amount'&&f.codigo==='FORMATO_INVALIDO'){f.mensaje=textoMontoDescuentoInvalido();error.subcode='FORMATO_INVALIDO';}
  }
  throw error;}
});
export async function registrar({app,pool,config}){
 const secured={post:(path,handler)=>app.post(path,async(req,reply)=>{
  await readOnly(pool,async c=>permisosComerciales(await authFor(c,config,req.cookies.innovatech_session)));
  return handler(req,reply);
 })};
 const route=commandRoute(secured,pool,config),common={params:z.strictObject({id:uuid}),permissions:['ordenes.revisar'],
  authorize:async({auth})=>permisosComerciales(auth),receipt:receiptFrom({operation_id:uuid,revision:rev})};
 route('/api/v1/captura/ordenes/:id/comercial',{...common,name:'guardarComercialCaptura',schema:conDetalle(schema),
  execute:async({client,auth,key,params,body})=>({status:200,result:await guardarComercial(client,config,{auth,key,orderId:params.id,contextId:body.context_id,body})})});
 route('/api/v1/captura/ordenes/:id/urgencia',{...common,name:'guardarUrgenciaCaptura',
  schema:conDetalle(z.strictObject({context_id:uuid,expected_revision:rev,work_id:uuid,pct:pct(2),reason:text}),{urgencia:true}),
  // El aviso a la clínica (avisarCambioCaptura) exige la operación con orden y contexto, como en la cotización.
  record:async({client,auth,params,body})=>{const {order}=await autorizarCotizacionCaptura(client,config,auth,{orderId:params.id,contextId:body.context_id,write:true});return {contract_version:2,capture_schema:order.capture_schema,order_id:params.id,customer_id:order.customer_id,context_id:body.context_id,requesting_dentist_id:order.requesting_dentist_id};},
  execute:async({client,auth,key,params,body})=>({status:200,result:await guardarUrgencia(client,config,{auth,key,orderId:params.id,contextId:body.context_id,body})})});
}
