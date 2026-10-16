import {ApiError} from '../security.js';
import {notify} from '../comun.js';
import {autorizarChat} from './captura-mensajes.js';
/** Revalidates current reading/economic authority; financial totals come solely from saved quotations. */
export async function avisarCambioCaptura(c,config,{auth,key,orderId,side='laboratorio',financial=false,urgencia=null,compromiso=null}){
 if(urgencia)financial=true;
 const intent=(await c.query("SELECT ctx.kind,op.command FROM operations op JOIN order_contexts ctx ON(ctx.laboratory_id,ctx.id,ctx.user_id)=(op.laboratory_id,op.context_id,op.actor_id) WHERE op.laboratory_id=$1 AND op.actor_id=$2 AND op.operation_id=$3 AND op.order_id=$4 AND op.status IS NULL AND ctx.active AND op.command IN('editarCapturaOrden','retirarTrabajoCaptura','restaurarTrabajoCaptura','cancelarTrabajoCaptura','guardarCotizacionCaptura','guardarComercialCaptura','guardarUrgenciaCaptura','resolverSolicitudCambioCaptura','aceptarPedidoCaptura','ajustarAdministracionCaptura')",[config.labId,auth.user_id,key,orderId])).rows[0];
 if(!intent)throw new ApiError(403,'NO_AUTORIZADO');
 const actualSide=['lab_staff','lab_admin','technician'].includes(intent.kind)?'laboratorio':'clinica';
 if(actualSide==='clinica')return notify(c,config,{kind:'orden.corregida',module:'orden',title:'Pedido actualizado',entity:'orden',entityId:orderId,audience:'ordenes.revisar',exceptUserId:auth.user_id});
 const order=(await c.query(`SELECT o.customer_id,o.submitted_by,h.requesting_dentist_id FROM orders o
  JOIN order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
  WHERE o.laboratory_id=$1 AND o.id=$2`,[config.labId,orderId])).rows[0];
 if(!order)throw new ApiError(404,'NO_ENCONTRADO');
 let financialBody=null;
 if(financial&&urgencia){
  // R-130: avisa a quien ve importes con el total real guardado (la última cotización), nunca un total calculado aquí.
  const total=(await c.query('SELECT total::text FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2 ORDER BY quote_revision DESC LIMIT 1',[config.labId,orderId])).rows[0]?.total??null;
  const pct=v=>v==null?'sin fijar':`${String(v).replace(/(\.\d*?)0+$/,'$1').replace(/\.$/,'')} %`,monto=total===null?'Sin cotizar':'$'+total.replace(/\B(?=(\d{3})+(?!\d))/g,',');
  financialBody=`Recargo por urgencia del trabajo ${urgencia.n}: ${pct(urgencia.antes)} → ${pct(urgencia.despues)}. Total guardado de la cotización: ${monto}.`;
 }else if(financial){
  const quotes=(await c.query('SELECT total::text FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2 ORDER BY quote_revision DESC LIMIT 2',[config.labId,orderId])).rows;
  if(quotes.length!==2||quotes[0].total===quotes[1].total)return {recipients:0};
  const amount=v=>{if(v===null)return 'Sin cotizar';const [integer,decimal]=v.split('.');return integer.replace(/\B(?=(\d{3})+(?!\d))/g,',')+(decimal?'.'+decimal:'');};
  financialBody=`Cotización anterior y nueva: ${amount(quotes[1].total)} → ${amount(quotes[0].total)}. No requiere aprobación de la clínica.`;
 }
 const compromisoBody=compromiso?`Trabajo ${compromiso.n}: la fecha compromiso pasó del ${compromiso.antes??'sin fecha'} al ${compromiso.despues}.${compromiso.motivo?` Motivo: ${compromiso.texto??compromiso.motivo}.`:compromiso.texto?` Motivo: ${compromiso.texto}.`:''}`:null;
 let acceptanceBody=null;
 if(intent.command==='aceptarPedidoCaptura'){
  const accepted=(await c.query(`SELECT w.position,v.description FROM order_reviews r
   JOIN order_review_works rw ON(rw.laboratory_id,rw.review_id)=(r.laboratory_id,r.id)
   JOIN works w ON(w.laboratory_id,w.id,w.order_id)=(rw.laboratory_id,rw.work_id,rw.order_id)
   JOIN work_versions v ON(v.laboratory_id,v.work_id,v.work_revision)=(rw.laboratory_id,rw.work_id,rw.work_revision)
   WHERE r.laboratory_id=$1 AND r.order_id=$2 AND r.actor_id=$3 AND r.operation_id=$4 AND r.outcome='conforme'
   ORDER BY w.position`,[config.labId,orderId,auth.user_id,key])).rows;
  if(!accepted.length)throw new ApiError(409,'ACEPTACION_INCOMPLETA');
  const expanded=accepted.map(w=>`Trabajo ${w.position}${w.description?`: ${w.description}`:''}`).join('; ');
  const compact=accepted.map(w=>`Trabajo ${w.position}`).join('; ');
  acceptanceBody=`Trabajos aceptados: ${expanded}`.length<=2000?`Trabajos aceptados: ${expanded}`:`Trabajos aceptados: ${compact}`;
 }
 const workCancellation=intent.command==='cancelarTrabajoCaptura'?(await c.query("SELECT reason_text FROM order_state_changes WHERE laboratory_id=$1 AND order_id=$2 AND actor_id=$3 AND operation_id=$4 AND kind='cancelacion_trabajo'",[config.labId,orderId,auth.user_id,key])).rows[0]:null;
 if(intent.command==='cancelarTrabajoCaptura'&&!workCancellation)throw new ApiError(403,'NO_AUTORIZADO');
 const candidates=(await c.query(`SELECT ctx.id,ctx.user_id,ctx.kind,ctx.dentist_id FROM order_contexts ctx JOIN users u ON(u.laboratory_id,u.id)=(ctx.laboratory_id,ctx.user_id) WHERE ctx.laboratory_id=$1 AND ctx.customer_id=$2 AND ctx.active AND u.active AND ctx.kind IN('independent_dentist','clinic_dentist','clinic_admin','clinic_staff') ORDER BY ctx.user_id,ctx.id`,[config.labId,order.customer_id])).rows;
 const sent=new Set();for(const p of candidates){
  if(sent.has(p.user_id)||p.user_id===auth.user_id)continue;
  if(intent.command==='aceptarPedidoCaptura'&&p.kind!=='clinic_admin'&&p.user_id!==order.submitted_by&&!(p.dentist_id&&p.dentist_id===order.requesting_dentist_id))continue;
  try{const access=await autorizarChat(c,config,{laboratory_id:config.labId,user_id:p.user_id},{orderId,contextId:p.id,lock:true});if(financial&&(!['clinic_admin','independent_dentist'].includes(access.resolved.context.kind)||!access.resolved.context.permissions.includes('orders.economy.read')))continue;}catch(e){if(e instanceof ApiError&&[403,404,409].includes(e.status))continue;throw e;}
  const title=compromiso?'Fecha compromiso actualizada por el laboratorio':intent.command==='cancelarTrabajoCaptura'?'Trabajo cancelado por el laboratorio':intent.command==='aceptarPedidoCaptura'?'Pedido aceptado por el laboratorio':urgencia?'Urgencia actualizada por el laboratorio':financial?'Cotización actualizada por el laboratorio':'Orden actualizada por el laboratorio';
  const kind = intent.command==='aceptarPedidoCaptura'?'captura.pedido_aceptado':'captura.cambio_clinica';
  const id=await notify(c,config,{kind,module:'orden',title,body:compromisoBody??workCancellation?.reason_text??acceptanceBody??financialBody,entity:'orden',entityId:orderId,audienceUserId:p.user_id});
  if(id)await c.query('INSERT INTO capture_change_notice_contexts(laboratory_id,notification_id,order_id,user_id,context_id,actor_id,operation_id,requires_economy)VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[config.labId,id,orderId,p.user_id,p.id,auth.user_id,key,financial]);
  sent.add(p.user_id);
 }
 return {recipients:sent.size};
}
