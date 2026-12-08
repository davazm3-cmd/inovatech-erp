import {z} from 'zod';
import {authFor} from '../security.js';
import {parseCaptura} from '../captura-errors.js';
import {uuid,motivoCaptura} from '../contracts.js';
import {commandRoute,receiptFrom,readOnly} from '../comun.js';
import {guardarComercial,permisosComerciales} from '../dominio/captura-comercial.js';
import {guardarCargoManual,guardarPrecioRubro} from '../dominio/captura-asientos-comerciales.js';
const rev=z.string().regex(/^(0|[1-9][0-9]*)$/);
const amount=z.string().regex(/^(?:0|[1-9][0-9]{0,11})(?:\.[0-9]{1,2})?$/);
const identity={context_id:uuid,expected_revision:rev,work_line_key:uuid,line_kind:z.enum(['concepto','material']),price_key:z.string().regex(/^[a-z0-9][a-z0-9_.-]{0,79}$/)};
const schema=z.discriminatedUnion('action',[
 z.strictObject({...identity,action:z.literal('ajuste'),amount,sign:z.literal('+'),reason:motivoCaptura().optional()}),
 z.strictObject({...identity,action:z.literal('retirar_descuento')}),
 z.strictObject({...identity,action:z.literal('retirar_ajuste')})]);
// V-086: un campo no declarado (p. ej. `total`) es 400 DATOS_INVALIDOS con field_errors[].codigo CAMPO_NO_PERMITIDO.
// S-43: el subcódigo y el texto V-089 se añaden al 400 DATOS_INVALIDOS sin recortar el valor.
const conDetalle=esquema=>z.unknown().transform(valor=>{
 try{return parseCaptura(esquema,valor);}catch(error){
  const campos=error.field_errors??[];
  if(campos.some(f=>f.codigo==='TEXTO_DEMASIADO_LARGO'))error.subcode='TEXTO_DEMASIADO_LARGO';
  throw error;}
});
// David, 2026-12-07: cargo manual como renglón libre de la orden y precio de un rubro escrito al aceptar.
// Tope razonable (menos de cien millones): un cargo o un precio mayor es casi seguro un error de captura y no debe acercarse al límite numeric(14,2).
const montoPositivo=z.string().regex(/^(?:0|[1-9][0-9]{0,7})(?:\.[0-9]{1,2})?$/,'El monto debe ser menor de 100 000 000.00 y tener a lo sumo dos decimales.').refine(v=>Number(v)>0,'El monto debe ser mayor que cero.');
const schemaCargo=z.discriminatedUnion('action',[
 z.strictObject({context_id:uuid,expected_revision:rev,action:z.literal('agregar'),amount:montoPositivo,reason:motivoCaptura().optional()}),
 z.strictObject({context_id:uuid,expected_revision:rev,action:z.literal('quitar'),entry_id:uuid})]);
const schemaPrecio=z.union([z.strictObject({...identity,action:z.literal('guardar').optional(),amount:montoPositivo,reason:motivoCaptura().optional()}),
 z.strictObject({...identity,action:z.literal('quitar')})]);
export async function registrar({app,pool,config}){
 const secured={post:(path,opts,handler)=>app.post(path,opts,async(req,reply)=>{
  await readOnly(pool,async c=>permisosComerciales(await authFor(c,config,req.cookies.innovatech_session)));
  return handler(req,reply);
 })};
 const route=commandRoute(secured,pool,config),common={params:z.strictObject({id:uuid}),permissions:['ordenes.revisar'],
  authorize:async({auth})=>permisosComerciales(auth),receipt:receiptFrom({operation_id:uuid,revision:rev})};
 route('/api/v1/captura/ordenes/:id/comercial',{...common,name:'guardarComercialCaptura',schema:conDetalle(schema),
  execute:async({client,auth,key,params,body})=>({status:200,result:await guardarComercial(client,config,{auth,key,orderId:params.id,contextId:body.context_id,body})})});
 route('/api/v1/captura/ordenes/:id/cargo-manual',{...common,name:'guardarCargoManualCaptura',schema:conDetalle(schemaCargo),receipt:receiptFrom({operation_id:uuid,revision:rev,entry_id:uuid,quote_revision:rev.nullish()}),
  execute:async({client,auth,key,params,body})=>({status:200,result:await guardarCargoManual(client,config,{auth,key,orderId:params.id,contextId:body.context_id,body})})});
 route('/api/v1/captura/ordenes/:id/precio-rubro',{...common,name:'guardarPrecioRubroCaptura',schema:conDetalle(schemaPrecio),receipt:receiptFrom({operation_id:uuid,revision:rev,entry_id:uuid,quote_revision:rev.nullish()}),
  execute:async({client,auth,key,params,body})=>({status:200,result:await guardarPrecioRubro(client,config,{auth,key,orderId:params.id,contextId:body.context_id,body})})});
}
