import {customerContext}from '../customer-access.js';
import {ESTADO_GENERAL_SQL,UNIDADES_LATERAL}from './ordenes.js';
import {mensajeDuplicadoCaptura}from '../../../../shared/captura-duplicados-mensajes.mjs';
import {ApiError}from '../security.js';
import {audit,labScope}from '../comun.js';
import {leerOrdenCaptura}from './captura-ordenes.js';
import {autorizarVistaCaptura}from './captura-casos.js';
import {eventoOrden}from './ordenes.js';
import {leerCalendarioCaptura}from './captura-fechas.js';
import {configuracionPendienteCaptura}from './captura-configuracion.js';
import {proponerFechaCaptura}from '../../../../shared/captura-fechas.mjs';
import {coincideTrabajoDuplicado}from '../../../../shared/captura-casos.mjs';
const keySQL=`lower(trim(regexp_replace(regexp_replace(normalize($1::text,NFD),U&'[\\0300-\\036F\\1AB0-\\1AFF\\1DC0-\\1DFF\\20D0-\\20FF\\FE20-\\FE2F]','','g'),U&'[\\0009-\\000D\\0020\\0085\\00A0\\1680\\2000-\\200A\\2028\\2029\\202F\\205F\\3000\\FEFF]+',' ','g')))`;
// Server-only transaction lock; hold until outer transaction commits, not only business SAVEPOINT.
export async function bloquearClaveDuplicadoCaptura(c,config,{dentistId,patientReference}){
 const patientKey=(await c.query(`SELECT ${keySQL} AS key`,[patientReference])).rows[0].key;
 await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['captura.duplicado',config.labId,dentistId,patientKey])]);
 await c.query('SELECT captura_serializar_duplicado($1,$2,$3)',[config.labId,dentistId,patientKey]);return patientKey;
}
async function deadline(c,config,at,policy,calendar){
 if(policy.unidad==='horas')return(await c.query("SELECT ($1::timestamptz+make_interval(hours=>$2::int))::text AS at",[at,policy.valor])).rows[0].at;
 if(policy.unidad==='dias_calendario')return(await c.query("SELECT (($1::timestamptz AT TIME ZONE $3)+make_interval(days=>$2::int)) AT TIME ZONE $3 AS at",[at,policy.valor,config.laboratoryTimezone])).rows[0].at;
 const local=(await c.query("SELECT ($1::timestamptz AT TIME ZONE $2)::date::text AS date,($1::timestamptz AT TIME ZONE $2)::time::text AS time",[at,config.laboratoryTimezone])).rows[0];
 const date=proponerFechaCaptura({received_date:local.date,business_days:policy.valor,calendar:calendar.payload});return(await c.query('SELECT ($1::date+$2::time) AT TIME ZONE $3 AS at',[date,local.time,config.laboratoryTimezone])).rows[0].at;
}
async function worksFor(c,config,id){
 const works=(await c.query(`SELECT w.id AS work_id,ci.category,v.catalog_item_id,v.catalog_item_version,w.work_revision FROM works w JOIN work_versions v ON(v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)JOIN catalog_items ci ON(ci.laboratory_id,ci.id)=(v.laboratory_id,v.catalog_item_id)WHERE w.laboratory_id=$1 AND w.order_id=$2 AND w.retired_at IS NULL ORDER BY w.id`,[config.labId,id])).rows;
 for(const w of works){w.lines=(await c.query('SELECT line_no,line_key,catalog_item_id,catalog_item_version,material_item_id,material_item_version,arch FROM work_lines WHERE laboratory_id=$1 AND work_id=$2 AND work_revision=$3 ORDER BY line_no',[config.labId,w.work_id,w.work_revision])).rows;
  for(const line of w.lines)line.teeth=(await c.query('SELECT tooth FROM work_line_teeth WHERE laboratory_id=$1 AND work_id=$2 AND work_revision=$3 AND line_no=$4 ORDER BY tooth',[config.labId,w.work_id,w.work_revision,line.line_no])).rows;
  if(!w.lines.length)w.lines=[{catalog_item_id:w.catalog_item_id,teeth:[]}];
 }return works;
}
export async function comprobarDuplicadosCaptura(c,config,auth,{orderId,contextId,propuesta=null,originalOrderId=null}){
 const context=(await customerContext(c,auth,contextId)).context,lab=context.kind==='lab_staff';
 const current=await leerOrdenCaptura(c,config,auth,orderId,contextId,{lock:true}),input=propuesta??current;
 const key=await bloquearClaveDuplicadoCaptura(c,config,{dentistId:input.header.requesting_dentist_id,patientReference:input.header.patient_reference});
 const setting=(await c.query("SELECT v.revision::text,v.payload FROM settings_current s JOIN settings_versions v ON(v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision)WHERE s.laboratory_id=$1 AND s.scope='ordenes.duplicados'",[config.labId])).rows[0];
 const policy=setting?.payload;if(!policy||!Number.isInteger(policy.valor)||policy.valor<=0||!['horas','dias_calendario','dias_habiles'].includes(policy.unidad))throw configuracionPendienteCaptura('la ventana de duplicados',lab);
 const calendar=policy.unidad==='dias_habiles'?await leerCalendarioCaptura(c,config,{laboratorio:lab}):null;
 const candidates=(await c.query(`SELECT o.id,a.folio,a.review_status,CASE WHEN a.review_status='borrador'AND a.published_at IS NOT NULL THEN 'presupuesto' ELSE ${ESTADO_GENERAL_SQL.replaceAll('oa.','a.')} END AS general_state,capturer.display_name AS captured_by_name,o.captured_by,coalesce(a.published_at,o.submitted_at) AS first_public_at,h.patient_reference,h.origin_channel FROM orders o LEFT JOIN users capturer ON(capturer.laboratory_id,capturer.id)=(o.laboratory_id,o.captured_by)JOIN order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id) ${UNIDADES_LATERAL} WHERE o.laboratory_id=$1 AND o.id<>$2 AND ($3::uuid IS NULL OR o.id<>$3)AND h.requesting_dentist_id=$4 AND h.patient_comparison_key=$5 AND a.cancelled_at IS NULL AND NOT EXISTS(SELECT 1 FROM order_clinic_approval_requests cr WHERE cr.laboratory_id=o.laboratory_id AND cr.order_id=o.id AND NOT EXISTS(SELECT 1 FROM order_clinic_approvals ca WHERE ca.laboratory_id=cr.laboratory_id AND ca.request_id=cr.id)) AND coalesce(a.published_at,o.submitted_at)IS NOT NULL ORDER BY o.id`,[config.labId,orderId,originalOrderId,input.header.requesting_dentist_id,key])).rows;
 const now=(await c.query('SELECT clock_timestamp() AS now')).rows[0].now,matches=[];
 for(const candidate of candidates){if(new Date(await deadline(c,config,candidate.first_public_at,policy,calendar))<new Date(now))continue;const candidateWorks=await worksFor(c,config,candidate.id);
  if(!input.works.some(w=>candidateWorks.some(other=>coincideTrabajoDuplicado(w,other))))continue;
  let visible=false;try{await autorizarVistaCaptura(c,config,auth,{orderId:candidate.id,contextId});visible=true;}catch(e){if(!(e instanceof ApiError)||![403,404].includes(e.status))throw e;}
  const matchingWorks=candidateWorks.filter(other=>input.works.some(w=>coincideTrabajoDuplicado(w,other))).map(w=>({category:w.category,teeth:[...new Set(w.lines.flatMap(l=>(l.teeth??[]).map(t=>t.tooth)))].sort((a,b)=>a-b),concepts:[...new Set(w.lines.flatMap(l=>[l.catalog_item_id,...(l.material_item_id?[l.material_item_id]:[])]))],arches:[...new Set(w.lines.map(l=>l.arch).filter(Boolean))]}));
  if(visible){for(const w of matchingWorks){w.concept_labels=(await c.query('SELECT DISTINCT cv.display_name FROM works w JOIN work_lines l ON(l.laboratory_id,l.work_id,l.work_revision)=(w.laboratory_id,w.id,w.work_revision)JOIN catalog_item_versions cv ON(cv.laboratory_id,cv.item_id,cv.version)=(l.laboratory_id,l.catalog_item_id,l.catalog_item_version)WHERE w.laboratory_id=$1 AND w.order_id=$2 AND w.retired_at IS NULL AND cv.item_id=ANY($3::uuid[])ORDER BY cv.display_name',[config.labId,candidate.id,w.concepts])).rows.map(x=>x.display_name);}}
  const dateLabel=visible?(await c.query("SELECT to_char($1::timestamptz AT TIME ZONE $2,'DD/MM/YYYY HH24:MI')label",[candidate.first_public_at,config.laboratoryTimezone])).rows[0].label:null;
  matches.push({id:candidate.id,visible,projection:visible?{order_id:candidate.id,can_repeat:lab&&labScope(auth,'ordenes.crear')&&context.permissions.includes('orders.create')&&candidate.general_state==='entregada',works:matchingWorks,folio:candidate.folio,date:candidate.first_public_at,date_label:dateLabel,state:candidate.general_state,...(lab?{captured_by_name:candidate.captured_by_name,channel:candidate.origin_channel}:{patient_reference:candidate.patient_reference})}:null});
 }
 if(!matches.length)return null;
 const details={visible:matches.filter(m=>m.visible).map(m=>m.projection),outside_scope:matches.some(m=>!m.visible),window:policy};
 return {status:409,code:'DUPLICADO',message:mensajeDuplicadoCaptura({side:lab?'laboratorio':'clinica',...details}),details,rejection:{candidateIds:matches.map(m=>m.id),settingRevision:setting.revision}};
}
// Call only with detector-derived server payload, after business rollback, in same command transaction.
export function rechazarDuplicadoCaptura(duplicate){
 if(!duplicate)return;
 const error=new ApiError(duplicate.status,duplicate.code,duplicate.message);
 error.duplicate=duplicate.details;error.duplicateRejection=duplicate.rejection;throw error;
}
export async function registrarRechazoDuplicadoCaptura(c,config,auth,{key,rejection}){
 for(const id of rejection.candidateIds){await eventoOrden(c,config,{orderId:id,actor:auth.user_id,type:'duplicado_bloqueado',title:'Intento de duplicado bloqueado',data:{operation_id:key,settings_revision:rejection.settingRevision}});await audit(c,config,{actor:auth.user_id,operation:key,module:'ordenes',entity:'orden',entityId:id,action:'duplicado_bloqueado',data:{settings_revision:rejection.settingRevision}});}
}

// Read-only warning uses the SAME configured deadline as blocking.
export {deadline as fechaLimiteDuplicadoCaptura};
