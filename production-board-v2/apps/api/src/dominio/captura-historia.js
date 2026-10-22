import {ApiError} from '../security.js';
import {customerContext} from '../customer-access.js';
import {isoText} from '../comun.js';
import {leerOrdenCaptura} from './captura-ordenes.js';

const LAB=new Set(['lab_staff','lab_admin','technician']);
const TITLES={pedido_enviado:'Pedido enviado',orden_registrada:'Orden registrada',orden_editada:'Orden editada',orden_corregida:'Pedido corregido y reenviado',pedido_devuelto:'Pedido devuelto para corrección',revision_con_observaciones:'Pedido devuelto para corrección',pedido_aceptado:'Pedido aceptado',orden_en_produccion:'Orden en producción',orden_incorporada:'Orden incorporada a producción',orden_cancelada:'Orden cancelada',orden_descancelada:'Orden reactivada',orden_entregada:'Orden entregada',trabajo_cancelado:'Trabajo cancelado',trabajo_retirado:'Trabajo retirado',trabajo_restaurado:'Trabajo restaurado',archivo_subido:'Archivo subido',archivo_retirado:'Archivo retirado',archivo_restaurado:'Archivo restaurado',archivo_reclasificado:'Archivo reclasificado',nota_creada:'Nota interna',exportacion_exocad:'Exportación exocad',duplicado_bloqueado:'Intento de duplicado bloqueado',comercial_modificado:'Descuento o ajuste de línea',cotizacion_guardada:'Cotización guardada'};
const LABELS={patient_reference:'Nombre o referencia del paciente',requesting_dentist_id:'Dentista solicitante',dentition:'Dentición',received_at:'Recepción',requested_due_date:'Fecha deseada',requested_due_time:'Hora deseada',instructions:'Instrucciones',description:'Descripción',quantity:'Cantidad',urgent:'Urgente',urgent_marked_by:'Urgencia marcada por',lines:'Líneas clínicas',sent_items:'Elementos enviados',tooth_states:'Estado dental'};
// Texto de la entrada de bitácora comercial: qué se hizo y con qué motivo (sin inventar reglas: solo lo registrado).
const ACCIONES_COMERCIALES={descuento:'Descuento aplicado',retirar_descuento:'Descuento retirado',ajuste:'Ajuste aplicado',retirar_ajuste:'Ajuste retirado'};
function detalleComercial(type,data){
 if(type==='cotizacion_guardada')return data?.reason??null;
 const d=data?.discount,a=data?.adjustments?.[0],partes=[ACCIONES_COMERCIALES[data?.action]??'Cambio comercial'];
 if(data?.action==='descuento'&&d)partes.push(d.pct!=null?`${d.pct} %`:d.monto!=null?`monto ${d.monto}`:'');
 if(data?.action==='ajuste'&&a)partes.push(`${a.signo==='mas'?'+':'-'}${a.monto}`);
 const motivo=data?.action==='descuento'?d?.motivo??d?.motivo_etiqueta:data?.action==='ajuste'?a?.motivo:null;
 return partes.filter(Boolean).join(' · ')+(motivo?`. Motivo: ${motivo}`:'');
}
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export function diferenciasHistoriaCaptura(before,after){
 if(!before||!after)return [];
 const items=[];
 const add=(scope,field,a,b)=>{if(!eq(a,b))items.push({scope,field:LABELS[field]??field,before:a??null,after:b??null});};
 for(const field of Object.keys({...before.header,...after.header}))add('Orden',field,before.header?.[field],after.header?.[field]);
 for(const field of ['sent_items','tooth_states'])add('Orden',field,before[field],after[field]);
 const old=new Map((before.works??[]).map(w=>[w.work_id,w])),now=new Map((after.works??[]).map(w=>[w.work_id,w]));
 for(const id of new Set([...old.keys(),...now.keys()])){
  const a=old.get(id),b=now.get(id),scope=`Trabajo ${id}`;
  if(!a||!b){add(scope,'Vigencia',a??null,b??null);continue;}
  for(const field of ['description','quantity','instructions','urgent','urgent_marked_by','requested_due_date','requested_due_time','lines'])add(scope,field,a[field],b[field]);
 }
 return items;
}

export async function leerHistoriaCaptura(c,config,auth,{orderId,contextId,beforeAt=null,beforeId=null,limit=50,onlyOutputs=false,outputBeforeAt=null,outputBeforeId=null}){
 const dto=await leerOrdenCaptura(c,config,auth,orderId,contextId);
 const {context}=await customerContext(c,auth,contextId),lab=LAB.has(context.kind),money=dto.commercial_access===true;
 if(Boolean(beforeAt)!==Boolean(beforeId)||Boolean(outputBeforeAt)!==Boolean(outputBeforeId))throw new ApiError(400,'DATOS_INVALIDOS');
 if(onlyOutputs&&!lab)throw new ApiError(403,'NO_AUTORIZADO');
 // Decisiones de David (2026-10-21): descuento, ajuste y cotización guardada se leen de la bitácora (audit_entries) y solo los ve el
 // laboratorio o quien ve importes (19, 45); la clínica ve los eventos de borrador solo si el borrador lo movió la clínica (46).
 const rows=onlyOutputs?[]:(await c.query(`SELECT * FROM (
  SELECT e.id,e.type,e.title,e.detail,e.data,e.portal_audience,${isoText('e.at')} AS at,e.at AS at_raw,e.actor_id,u.display_name AS actor,
   h.before_data,h.after_data
  FROM order_events e LEFT JOIN users u ON(u.laboratory_id,u.id)=(e.laboratory_id,e.actor_id)
  LEFT JOIN capture_order_history_edits h ON(h.laboratory_id,h.order_id,h.actor_id,h.operation_id::text)=
   (e.laboratory_id,e.order_id,e.actor_id,e.data->>'operation_id')
  WHERE e.laboratory_id=$1 AND e.order_id=$2
   AND($5::boolean OR e.portal_audience='clinica' OR($6::boolean AND e.portal_audience='clinica_importes'))
   AND($5::boolean OR e.type NOT IN('borrador_creado','borrador_guardado','borrador_descartado','borrador_restaurado')
    OR EXISTS(SELECT 1 FROM order_state_changes s WHERE s.laboratory_id=e.laboratory_id AND s.order_id=e.order_id
     AND s.operation_id::text=e.data->>'operation_id' AND s.side='clinica'))
  UNION ALL
  SELECT a.id,a.action AS type,CASE a.action WHEN 'cotizacion_guardada' THEN 'Cotización guardada' ELSE 'Descuento o ajuste de línea' END AS title,
   NULL::text AS detail,a.data,'clinica_importes' AS portal_audience,${isoText('a.occurred_at')} AS at,a.occurred_at AS at_raw,a.actor_id,u.display_name AS actor,
   NULL::jsonb AS before_data,NULL::jsonb AS after_data
  FROM audit_entries a LEFT JOIN users u ON(u.laboratory_id,u.id)=(a.laboratory_id,a.actor_id)
  WHERE a.laboratory_id=$1 AND a.module='ordenes' AND a.entity='orden' AND a.entity_id=$2
   AND a.action IN('comercial_modificado','cotizacion_guardada') AND($5::boolean OR $6::boolean)
 ) x WHERE($3::timestamptz IS NULL OR(x.at_raw,x.id)<($3::timestamptz,$4::uuid))
  ORDER BY x.at_raw DESC,x.id DESC LIMIT $7`,[config.labId,orderId,beforeAt,beforeId,lab,money,limit+1])).rows;
 const page=rows.slice(0,limit),items=[];
 for(const e of page){
  if(e.type==='comercial_modificado'||e.type==='cotizacion_guardada')e.detail=detalleComercial(e.type,e.data);
  const item={id:e.id,type:e.type,title:lab?e.title:TITLES[e.type]??'Cambio en la orden',at:e.at,actor:e.actor??'Sistema',actor_id:e.actor_id,
   audience:e.portal_audience,changes:diferenciasHistoriaCaptura(e.before_data,e.after_data)};
  if(lab){item.detail=e.detail;item.data=e.data;}
  else if(['pedido_devuelto','revision_con_observaciones','trabajo_cancelado','comercial_modificado','cotizacion_guardada'].includes(e.type))item.detail=e.detail;
  else if(typeof e.data?.reason==='string'&&['orden_editada','orden_corregida','orden_cancelada','orden_descancelada','estado_corregido','trabajo_retirado','trabajo_restaurado','archivo_retirado','archivo_restaurado','archivo_reclasificado'].includes(e.type))item.detail=e.data.reason;
  if(e.type==='pedido_aceptado'&&typeof e.data?.review_id==='string'){
   item.commitments=(await c.query(`SELECT w.position,rw.committed_due_date::text AS committed_due_date FROM order_review_works rw
    JOIN works w ON(w.laboratory_id,w.id,w.order_id)=(rw.laboratory_id,rw.work_id,rw.order_id)
    WHERE rw.laboratory_id=$1 AND rw.order_id=$2 AND rw.review_id::text=$3 ORDER BY w.position`,[config.labId,orderId,e.data.review_id])).rows;
  }
  items.push(item);
 }
 // Las salidas son un registro de solo alta independiente de order_events. Se
 // muestran únicamente al laboratorio, con cursor y límite propios.
 const outputRows=lab&&(!beforeAt||onlyOutputs)?(await c.query(`SELECT l.id,l.kind,l.subject,l.order_revision::text AS order_revision,l.attachment_id,l.file_name,l.byte_size,
  coalesce(ow.work_ids,ARRAY[]::uuid[]) AS work_ids,
  l.actor_id,u.display_name AS actor,${isoText('l.at')} AS at
  FROM order_output_log l JOIN users u ON(u.laboratory_id,u.id)=(l.laboratory_id,l.actor_id)
  LEFT JOIN LATERAL(SELECT array_agg(w.work_id ORDER BY w.work_id) AS work_ids FROM order_output_works w WHERE(w.laboratory_id,w.output_id)=(l.laboratory_id,l.id))ow ON true
  WHERE l.laboratory_id=$1 AND l.order_id=$2
   AND($3::timestamptz IS NULL OR(l.at,l.id)<($3::timestamptz,$4::uuid))
  ORDER BY l.at DESC,l.id DESC LIMIT $5`,[config.labId,orderId,outputBeforeAt,outputBeforeId,limit+1])).rows:undefined;
 const outputs=outputRows?.slice(0,limit),outputTail=outputs?.at(-1);
 let cancelled_quotes;
 if(money&&dto.cycle.cancelled_at&&!beforeAt&&!onlyOutputs){
  const quotes=(await c.query(`SELECT q.quote_revision::text AS revision,q.kind,q.total::text AS total,q.reason,
   ${isoText('q.at')} AS at,coalesce(u.display_name,'Sistema') AS actor
   FROM order_quotes q LEFT JOIN users u ON(u.laboratory_id,u.id)=(q.laboratory_id,q.created_by)
   WHERE q.laboratory_id=$1 AND q.order_id=$2 ORDER BY q.quote_revision`,[config.labId,orderId])).rows;
  const lines=(await c.query(`SELECT quote_revision::text AS revision,line_no,display_name,quantity::text AS quantity,
   unit_price::text AS unit_price,gross_amount::text AS gross_amount,line_discount_amount::text AS line_discount_amount,
   adjustment_amount::text AS adjustment_amount,line_amount::text AS line_amount,price_status
   FROM order_price_lines WHERE laboratory_id=$1 AND order_id=$2 ORDER BY quote_revision,line_no`,[config.labId,orderId])).rows;
  const works=(await c.query(`SELECT qw.quote_revision::text AS revision,qw.work_id,w.position,qw.subtotal::text AS subtotal,
   qw.dentist_discount_amount::text AS dentist_discount_amount,qw.urgency_amount::text AS urgency_amount,qw.total::text AS total
   FROM order_quote_works qw JOIN works w ON(w.laboratory_id,w.id)=(qw.laboratory_id,qw.work_id)
   WHERE qw.laboratory_id=$1 AND qw.order_id=$2 ORDER BY qw.quote_revision,w.position`,[config.labId,orderId])).rows;
  cancelled_quotes=quotes.map(q=>({...q,lines:lines.filter(l=>l.revision===q.revision),works:works.filter(w=>w.revision===q.revision)}));
 }
 const tail=items.at(-1);return {items,has_more:rows.length>limit,next_cursor:rows.length>limit?{at:tail.at,id:tail.id}:null,time_zone:config.laboratoryTimezone,
  ...(outputs?{outputs,outputs_next_cursor:outputRows.length>limit?{at:outputTail.at,id:outputTail.id}:null}:{}),
  ...(cancelled_quotes?{cancelled_quotes}:{})};
}
