import {avisarCambioCaptura}from '../dominio/captura-avisos-cambio.js';
import {z} from 'zod';
import {authFor} from '../security.js';
import {parse,uuid,motivoCaptura} from '../contracts.js';
import {commandRoute,readOnly,receiptFrom,revision,requireAny} from '../comun.js';
import {montosDeCotizacion} from '../dominio/captura-montos-previos.js';
import {leerAsientosComerciales} from '../dominio/captura-asientos-comerciales.js';
import {autorizarCotizacionCaptura,vistaPreviaCotizacionCaptura,sanearCotizacionParaPortal,guardarCotizacionCaptura,leerCotizacionCaptura,comprobarVigenciaCotizacionCaptura} from '../dominio/captura-cotizacion-registro.js';
export async function registrar({app,pool,config}) {
 app.get('/api/v1/captura/ordenes/:id/cotizacion/preview',{config:{acceso:{sesion:'contexto del portal o ordenes.revisar (autorizarCotizacionCaptura)'}}},async req=>readOnly(pool,async c=>{
  const auth=await authFor(c,config,req.cookies.innovatech_session);
  const{id}=parse(z.strictObject({id:uuid}),req.params);
  const allowed=await autorizarCotizacionCaptura(c,config,auth,{orderId:id,contextId:req.headers['x-order-context']});
  if(!allowed.portal)requireAny(auth,'ordenes.revisar');
  if(allowed.order.cancelled_at)return null;
  if(allowed.budget.isBudget){const saved=await leerCotizacionCaptura(c,config,{orderId:id});if(!saved)return null;await comprobarVigenciaCotizacionCaptura(c,config,{orderId:id,quoteRevision:saved.quote.quote_revision});return saved.quote;}
  const vista=await vistaPreviaCotizacionCaptura(c,config,id,{portal:allowed.portal});
  return allowed.portal?sanearCotizacionParaPortal(vista.quote):{...vista.quote,montos:montosDeCotizacion(vista)};
 }));
 app.get('/api/v1/captura/ordenes/:id/cotizacion',{config:{acceso:{sesion:'contexto del portal o ordenes.revisar (autorizarCotizacionCaptura)'}}},async req=>readOnly(pool,async c=>{
  const auth=await authFor(c,config,req.cookies.innovatech_session);
  const{id}=parse(z.strictObject({id:uuid}),req.params);
  const allowed=await autorizarCotizacionCaptura(c,config,auth,{orderId:id,contextId:req.headers['x-order-context']});
  // Historical quotes stay in the order history; cancellation has no current amount.
  if(allowed.order.cancelled_at)return {current:null,initial:null};
  const current=await leerCotizacionCaptura(c,config,{orderId:id});
  if(current&&allowed.portal)await comprobarVigenciaCotizacionCaptura(c,config,{orderId:id,quoteRevision:current.quote.quote_revision});
  const milestone=(await c.query("SELECT data FROM order_events WHERE laboratory_id=$1 AND order_id=$2 AND type='presupuesto_convertido' ORDER BY at,id LIMIT 1",[config.labId,id])).rows[0];
  const first=milestone?milestone.data.initial_quote_revision:
   (await c.query(`SELECT q.quote_revision::text AS rev FROM orders o JOIN order_quotes q ON(q.laboratory_id,q.order_id)=(o.laboratory_id,o.id)
    WHERE o.laboratory_id=$1 AND o.id=$2 AND o.submitted_at IS NOT NULL AND q.at<=o.submitted_at ORDER BY q.quote_revision DESC LIMIT 1`,[config.labId,id])).rows[0]?.rev??null;
  // El motivo, las claves y los asientos son internos del laboratorio: el portal de la clínica solo recibe el monto de los cargos
  // (en `manual_charges_total` de cada cotización) y nunca la lista de asientos ni los precios escritos por rubro.
  const initial=first?await leerCotizacionCaptura(c,config,{orderId:id,quoteRevision:first}):null;
  // Sin cotización vigente que mostrar (o para el portal) la respuesta no lleva asientos.
  if(!current||allowed.portal)return {current,initial};
  const asientos=await leerAsientosComerciales(c,config,id);
  return {current,initial,
   manual_charges:asientos.cargos.map(g=>({entry_id:g.entry_id,amount:g.amount,reason:g.reason,at:g.at})),
   order_prices:asientos.precios.map(p=>({entry_id:p.entry_id,work_line_key:p.work_line_key,line_kind:p.line_kind,price_key:p.price_key,amount:p.amount,reason:p.reason}))};
 }));
 commandRoute(app,pool,config)('/api/v1/captura/ordenes/:id/cotizacion',{
  name:'guardarCotizacionCaptura',isolation:'repeatable-read',permissions:['ordenes.economia','finanzas.leer'],params:z.strictObject({id:uuid}),
  schema:z.strictObject({context_id:uuid,expected_revision:revision,kind:z.enum(['guardada','recotizacion']),reason:motivoCaptura().min(1).nullable()}),
  receipt:receiptFrom({operation_id:uuid,quote_revision:revision,total:z.string().nullable(),estado:z.enum(['cotizada','sin_cotizar'])}),
  authorize:({auth,body})=>{
   requireAny(auth,'ordenes.economia','finanzas.leer');
   if(body.kind==='recotizacion')requireAny(auth,'ordenes.revisar');
  },
  record:async({client:c,auth,params,body})=>{const {order}=await autorizarCotizacionCaptura(c,config,auth,{orderId:params.id,contextId:body.context_id,write:true});return {contract_version:2,capture_schema:order.capture_schema,order_id:params.id,customer_id:order.customer_id,context_id:body.context_id,requesting_dentist_id:order.requesting_dentist_id};},
  execute:async({client:c,auth,body,key,params})=>{
   const result=await guardarCotizacionCaptura(c,config,{orderId:params.id,auth,key,contextId:body.context_id,kind:body.kind,reason:body.reason,expectedRevision:body.expected_revision});
   const publicOrder=(await c.query('SELECT submitted_at FROM orders WHERE laboratory_id=$1 AND id=$2',[config.labId,params.id])).rows[0];
   if(publicOrder?.submitted_at)await avisarCambioCaptura(c,config,{auth,key,orderId:params.id,financial:true});
   return {status:201,result:{operation_id:key,...result}};
  }
 });
}
