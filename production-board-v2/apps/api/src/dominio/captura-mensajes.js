import {leerAutoridadPresupuestoCaptura} from './captura-presupuesto-policy.js';
import {randomUUID} from 'node:crypto';
import {ApiError} from '../security.js';
import {customerContext,requireCustomerRead} from '../customer-access.js';
import {labScope,notify,audit,isoText} from '../comun.js';
import {eventoOrden} from './ordenes.js';
import {longitudTexto} from '../../../../shared/captura-textos.mjs';
const PORTAL=['independent_dentist','clinic_dentist','clinic_admin','clinic_staff'];
const ROLE={independent_dentist:'Dentista independiente',clinic_dentist:'Dentista de la clínica',clinic_admin:'Administración de la clínica',clinic_staff:'Personal de la clínica'};
export function validarTextoMensaje(texto){
 if(typeof texto!=='string')throw new ApiError(400,'DATOS_INVALIDOS','El mensaje debe ser texto.');
 const limpio=texto.trim();if(!limpio)throw new ApiError(422,'CAMPO_OBLIGATORIO','Escriba el mensaje.');
 if(longitudTexto(limpio)>2000)throw new ApiError(400,'TEXTO_DEMASIADO_LARGO',`El mensaje admite hasta 2,000 caracteres; lleva ${longitudTexto(limpio)}. Acórtelo para enviarlo.`);
 return limpio;
}
export async function autorizarChat(c,config,auth,{orderId,contextId=null,lock=false}){
 if(auth.laboratory_id!==config.labId)throw new ApiError(403,'NO_AUTORIZADO');
 const resolved=contextId?await customerContext(c,auth,contextId,{lock}):null;
 const portal=resolved&&PORTAL.includes(resolved.context.kind);
 if(portal&&!resolved.context.permissions.includes('orders.read')||!portal&&!labScope(auth,'ordenes.leer'))throw new ApiError(403,'NO_AUTORIZADO');
 const row=(await c.query(`SELECT o.id,o.customer_id,o.submitted_by,o.captured_by,o.capture_schema,o.capture_context_id,cu.kind AS customer_kind,h.requesting_dentist_id,h.customer_branch_id,
  oa.folio,oa.review_status,oa.published_at,oa.discarded_at,oa.cancelled_at,oa.delivered_at,oa.revision FROM orders o JOIN customers cu ON(cu.laboratory_id,cu.id)=(o.laboratory_id,o.customer_id)
  JOIN order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
  JOIN order_admin oa ON(oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id) WHERE o.laboratory_id=$1 AND o.id=$2 ${lock?'FOR SHARE OF o':''}`,[config.labId,orderId])).rows[0];
 if(!row)throw new ApiError(portal?403:404,portal?'NO_AUTORIZADO':'NO_ENCONTRADO');
 const order={...row,laboratory_id:config.labId,header:{requesting_dentist_id:row.requesting_dentist_id,customer_branch_id:row.customer_branch_id}};
 if(resolved){try{requireCustomerRead(resolved,order);}catch(e){if(e instanceof ApiError)throw new ApiError(403,'NO_AUTORIZADO');throw e;}}
 if(row.review_status==='borrador'&&!row.published_at&&row.captured_by!==auth.user_id||row.discarded_at&&row.captured_by!==auth.user_id)throw new ApiError(403,'NO_AUTORIZADO');
 if(portal&&row.customer_kind==='clinic'){
  const p=(await c.query(`SELECT capture_confirmed_at,visibility FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2 ${lock?'FOR SHARE':''}`,[config.labId,row.customer_id])).rows[0];
  if(!p?.capture_confirmed_at||!p.visibility?.includes('ordenes'))throw new ApiError(409,'CONFIGURACION_PENDIENTE','El laboratorio aún no termina de configurar esta función. Comuníquese con el laboratorio.');
  const budget=await leerAutoridadPresupuestoCaptura(c,config,{order:row,context:resolved.context,userId:auth.user_id,orderReadAllowed:true,lock});
  if(budget.isBudget&&!budget.canViewBudget)throw new ApiError(403,'NO_AUTORIZADO');
 }
 if(row.review_status==='borrador'&&!row.published_at)throw new ApiError(409,'TRANSICION_INVALIDA','La orden está borrador: no se puede usar el chat.');
 if(row.discarded_at)throw new ApiError(409,'TRANSICION_INVALIDA','La orden está descartada: no se puede usar el chat.');
 return {order,resolved,side:portal?'clinica':'laboratorio',role:portal?ROLE[resolved.context.kind]:null};
}
export async function escribirMensaje(c,config,auth,{orderId,contextId,text,workId=null,key}){
 const access=await autorizarChat(c,config,auth,{orderId,contextId,lock:true}),body=validarTextoMensaje(text);
 const row=(await c.query('SELECT cancelled_at,delivered_at FROM order_admin WHERE laboratory_id=$1 AND order_id=$2 FOR UPDATE',[config.labId,orderId])).rows[0];
 if(row.cancelled_at||row.delivered_at)throw new ApiError(409,'ORDEN_CERRADA','La orden está cerrada: el chat es de solo lectura.');
 if(workId&&!(await c.query('SELECT 1 FROM works WHERE laboratory_id=$1 AND order_id=$2 AND id=$3',[config.labId,orderId,workId])).rowCount)throw new ApiError(422,'TRABAJO_INCOMPATIBLE','El trabajo debe pertenecer a esta orden.');
 const labels=access.side==='laboratorio'?(await c.query('SELECT r.label FROM user_roles ur JOIN roles r ON(r.laboratory_id,r.id)=(ur.laboratory_id,ur.role_id) WHERE ur.laboratory_id=$1 AND ur.user_id=$2 ORDER BY r.label FOR SHARE OF ur',[config.labId,auth.user_id])).rows.map(r=>r.label):[];
 const role=access.role??(labels.join(', ')||'Acceso del laboratorio');
 const seq=(await c.query('SELECT coalesce(max(seq),0)+1 AS seq FROM order_messages WHERE laboratory_id=$1 AND order_id=$2',[config.labId,orderId])).rows[0].seq,id=randomUUID();
 await c.query('INSERT INTO order_messages(laboratory_id,id,order_id,work_id,seq,side,author_id,context_id,operation_id,author_name,author_role,body) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)',[config.labId,id,orderId,workId,seq,access.side,auth.user_id,access.side==='clinica'?contextId:null,key,auth.display_name,role,body]);
 await eventoOrden(c,config,{orderId,actor:auth.user_id,type:'mensaje_enviado',title:'Mensaje enviado',data:{message_id:id,seq,side:access.side,...(workId?{work_id:workId}:{})}});
 await audit(c,config,{actor:auth.user_id,operation:key,module:'ordenes',entity:'orden',entityId:orderId,action:'mensaje_enviado',data:{message_id:id,seq,side:access.side}});
 // Nunca el texto ni el paciente en eventos, auditoría o avisos.
 if(access.side==='clinica')await notify(c,config,{kind:'captura.mensaje_laboratorio',module:'orden',title:`Nuevo mensaje en ${access.order.folio}`.slice(0,200),body:`Escribió ${auth.display_name}`.slice(0,2000),entity:'orden',entityId:orderId,audience:'ordenes.revisar',exceptUserId:auth.user_id});
 else{
  const candidates=(await c.query(`SELECT ctx.id,ctx.user_id FROM order_contexts ctx JOIN users u ON(u.laboratory_id,u.id)=(ctx.laboratory_id,ctx.user_id)
   WHERE ctx.laboratory_id=$1 AND ctx.customer_id=$2 AND ctx.active AND u.active AND ctx.kind IN('independent_dentist','clinic_dentist','clinic_admin','clinic_staff')
    AND(ctx.user_id=$3 OR ctx.dentist_id=$4) ORDER BY ctx.user_id,ctx.id`,[config.labId,access.order.customer_id,access.order.submitted_by,access.order.requesting_dentist_id])).rows;
  const sent=new Set();for(const p of candidates){if(sent.has(p.user_id)||p.user_id===auth.user_id)continue;
   const target={laboratory_id:config.labId,user_id:p.user_id};try{await autorizarChat(c,config,target,{orderId,contextId:p.id,lock:true});}catch(e){if(e instanceof ApiError&&[403,404,409].includes(e.status))continue;throw e;}
   const notificationId=await notify(c,config,{kind:'captura.mensaje_clinica',module:'orden',title:`Nuevo mensaje en ${access.order.folio}`.slice(0,200),body:`Escribió ${auth.display_name}`.slice(0,2000),entity:'orden',entityId:orderId,audienceUserId:p.user_id});
   if(notificationId)await c.query('INSERT INTO order_message_notice_contexts(laboratory_id,notification_id,message_id,user_id,context_id) VALUES($1,$2,$3,$4,$5)',[config.labId,notificationId,id,p.user_id,p.id]);sent.add(p.user_id);
  }
 }
 return {status:201,result:{operation_id:key,message_id:id,order_id:orderId,seq:String(seq)},reference:orderId};
}
export async function marcarChatLeido(c,config,auth,{orderId,contextId,seq,key}){
 await autorizarChat(c,config,auth,{orderId,contextId,lock:true});await c.query('SELECT order_id FROM order_admin WHERE laboratory_id=$1 AND order_id=$2 FOR SHARE',[config.labId,orderId]);
 const maximum=(await c.query('SELECT coalesce(max(seq),0)::int AS n FROM order_messages WHERE laboratory_id=$1 AND order_id=$2',[config.labId,orderId])).rows[0].n;
 if(seq>maximum)throw new ApiError(422,'LECTURA_FUTURA','La marca de lectura no puede pasar del último mensaje del hilo.');
 await c.query(`INSERT INTO order_message_reads(laboratory_id,order_id,user_id,last_read_seq) VALUES($1,$2,$3,$4)
 ON CONFLICT(laboratory_id,order_id,user_id) DO UPDATE SET last_read_seq=EXCLUDED.last_read_seq,revision=order_message_reads.revision+1
 WHERE order_message_reads.last_read_seq<EXCLUDED.last_read_seq`,[config.labId,orderId,auth.user_id,seq]);
 const r=(await c.query('SELECT last_read_seq,revision::text FROM order_message_reads WHERE laboratory_id=$1 AND order_id=$2 AND user_id=$3',[config.labId,orderId,auth.user_id])).rows[0];
 return {status:200,result:{operation_id:key,order_id:orderId,last_read_seq:String(r.last_read_seq),revision:r.revision},reference:orderId};
}
export async function leerChat(c,config,auth,{orderId,contextId,after=0,limit=50}){
 const a=await autorizarChat(c,config,auth,{orderId,contextId});
 const r=(await c.query('SELECT last_read_seq FROM order_message_reads WHERE laboratory_id=$1 AND order_id=$2 AND user_id=$3',[config.labId,orderId,auth.user_id])).rows[0];
 const last=r?.last_read_seq??0;
 const items=(await c.query(`SELECT id,seq,side,author_id,author_name,author_role,body,work_id,${isoText('at')} AS at FROM order_messages WHERE laboratory_id=$1 AND order_id=$2 AND seq>$3 ORDER BY seq LIMIT $4`,[config.labId,orderId,after,limit+1])).rows;
 const totals=(await c.query('SELECT coalesce(max(seq),0)::int AS last_seq,count(*) FILTER(WHERE seq>$3 AND author_id<>$4)::int AS unread_count FROM order_messages WHERE laboratory_id=$1 AND order_id=$2',[config.labId,orderId,last,auth.user_id])).rows[0];
 const page=items.slice(0,limit);return {items:page,last_read_seq:last,...totals,next_seq:items.length>limit?page.at(-1).seq:null,can_write:!a.order.cancelled_at&&!a.order.delivered_at};
}
// Conteo de no leídos por orden para las listas (lectura pura: nunca marca leído). Cada orden pasa por la misma
// autorización del hilo; las que el actor no puede abrir (borrador privado, descartada, ajena o heredada sin captura)
// se omiten sin revelar por qué.
export async function contarNoLeidos(c,config,auth,{orderIds,contextId=null}){
 const visibles=[];
 for(const orderId of orderIds){
  try{await autorizarChat(c,config,auth,{orderId,contextId});visibles.push(orderId);}
  catch(e){if(e instanceof ApiError&&[403,404,409].includes(e.status))continue;throw e;}
 }
 if(!visibles.length)return {items:[]};
 const rows=(await c.query(`SELECT m.order_id,count(*) FILTER(WHERE m.seq>coalesce(r.last_read_seq,0) AND m.author_id<>$3)::int AS unread_count,max(m.seq)::int AS last_seq
  FROM order_messages m LEFT JOIN order_message_reads r ON(r.laboratory_id,r.order_id,r.user_id)=(m.laboratory_id,m.order_id,$3)
  WHERE m.laboratory_id=$1 AND m.order_id=ANY($2::uuid[]) GROUP BY m.order_id`,[config.labId,visibles,auth.user_id])).rows;
 const by=new Map(rows.map(r=>[r.order_id,r]));
 return {items:visibles.map(id=>({order_id:id,unread_count:by.get(id)?.unread_count??0,last_seq:by.get(id)?.last_seq??0}))};
}
// Predicate de notices cerrado: se evalúa antes de contar/paginar/marcar. $1 lab, $2 user, $3 permisoslab.
export const CHAT_NOTICE_VISIBLE_SQL=`(
 (n.kind<>'captura.mensaje_laboratorio' OR 'ordenes.leer'=ANY($3::text[]))
 AND(n.kind NOT IN('captura.mensaje_clinica','captura.cambio_clinica','captura.pedido_aceptado','captura.solicitud_cambio_aplicada','captura.solicitud_cambio_rechazada','captura.solicitud_cambio_retirada') OR EXISTS(
 SELECT 1 FROM (
  SELECT m.laboratory_id,m.notification_id,m.user_id,m.context_id,msg.order_id,false AS requires_economy FROM order_message_notice_contexts m JOIN order_messages msg ON(msg.laboratory_id,msg.id)=(m.laboratory_id,m.message_id)
  UNION ALL SELECT laboratory_id,notification_id,user_id,context_id,order_id,requires_economy FROM capture_change_notice_contexts
 UNION ALL SELECT laboratory_id,notification_id,user_id,context_id,order_id,false AS requires_economy FROM capture_request_notice_contexts
 )mc JOIN orders oo ON(oo.laboratory_id,oo.id)=(mc.laboratory_id,mc.order_id)
 JOIN order_header_versions hh ON(hh.laboratory_id,hh.order_id,hh.header_revision)=(oo.laboratory_id,oo.id,oo.header_revision)
 JOIN order_contexts ctx ON(ctx.laboratory_id,ctx.id,ctx.user_id)=(mc.laboratory_id,mc.context_id,mc.user_id)
 JOIN customers cu ON(cu.laboratory_id,cu.id)=(oo.laboratory_id,oo.customer_id)
 WHERE EXISTS(SELECT 1 FROM order_admin oa WHERE oa.laboratory_id=oo.laboratory_id AND oa.order_id=oo.id AND oa.discarded_at IS NULL AND(oa.review_status<>'borrador' OR oa.published_at IS NOT NULL)) AND mc.laboratory_id=n.laboratory_id AND mc.notification_id=n.id AND mc.user_id=$2 AND ctx.active AND cu.active AND ctx.customer_id=oo.customer_id
 AND EXISTS(SELECT 1 FROM order_context_grants g WHERE(g.laboratory_id,g.context_id)=(ctx.laboratory_id,ctx.id) AND g.permission='orders.read')
 AND(NOT mc.requires_economy OR(ctx.kind IN('clinic_admin','independent_dentist') AND EXISTS(SELECT 1 FROM order_context_grants eg WHERE eg.laboratory_id=ctx.laboratory_id AND eg.context_id=ctx.id AND eg.permission='orders.economy.read'))
  OR(ctx.kind IN('clinic_dentist','clinic_staff') AND COALESCE((SELECT v.dentists_see_prices FROM customer_price_visibility_versions v WHERE v.laboratory_id=ctx.laboratory_id AND v.customer_id=ctx.customer_id ORDER BY v.revision DESC LIMIT 1),false)))
 AND(cu.kind<>'clinic' OR EXISTS(SELECT 1 FROM customer_portal_settings ps WHERE(ps.laboratory_id,ps.customer_id)=(cu.laboratory_id,cu.id) AND ps.capture_confirmed_at IS NOT NULL AND 'ordenes'=ANY(ps.visibility) AND (NOT EXISTS(SELECT 1 FROM order_admin oa WHERE oa.laboratory_id=oo.laboratory_id AND oa.order_id=oo.id AND oa.review_status='borrador' AND oa.published_at IS NOT NULL) OR ctx.kind='clinic_admin' OR COALESCE((SELECT v.dentists_see_prices FROM customer_price_visibility_versions v WHERE v.laboratory_id=ctx.laboratory_id AND v.customer_id=ctx.customer_id ORDER BY v.revision DESC LIMIT 1),false))))
 AND(ctx.kind='clinic_admin' OR(ctx.kind='independent_dentist' AND cu.kind='independent_dentist' AND EXISTS(SELECT 1 FROM customer_dentists cd JOIN dentists dd ON(dd.laboratory_id,dd.id)=(cd.laboratory_id,cd.dentist_id) WHERE cd.laboratory_id=ctx.laboratory_id AND cd.customer_id=ctx.customer_id AND cd.dentist_id=ctx.dentist_id AND cd.active AND dd.active)) OR(ctx.kind='clinic_dentist' AND ctx.dentist_id=hh.requesting_dentist_id
 AND EXISTS(SELECT 1 FROM customer_dentists cd JOIN dentists dd ON(dd.laboratory_id,dd.id)=(cd.laboratory_id,cd.dentist_id) WHERE cd.laboratory_id=ctx.laboratory_id AND cd.customer_id=ctx.customer_id AND cd.dentist_id=ctx.dentist_id AND cd.active AND dd.active))
 OR(ctx.kind='clinic_staff' AND(NOT ctx.dentist_scope_restricted OR EXISTS(SELECT 1 FROM order_context_dentist_scope ds WHERE(ds.laboratory_id,ds.context_id,ds.dentist_id)=(ctx.laboratory_id,ctx.id,hh.requesting_dentist_id)))
 AND(NOT ctx.branch_scope_restricted OR EXISTS(SELECT 1 FROM order_context_branch_scope bs WHERE(bs.laboratory_id,bs.context_id,bs.branch_id)=(ctx.laboratory_id,ctx.id,hh.customer_branch_id)))))
 )))`;
export async function puedeAbrirAvisosChat(c,config,auth){return (await c.query(`SELECT 1 FROM order_contexts ctx JOIN order_context_grants g ON(g.laboratory_id,g.context_id)=(ctx.laboratory_id,ctx.id) WHERE ctx.laboratory_id=$1 AND ctx.user_id=$2 AND ctx.active AND ctx.kind IN('independent_dentist','clinic_dentist','clinic_admin','clinic_staff') AND g.permission='orders.read' LIMIT 1`,[config.labId,auth.user_id])).rowCount>0;}
