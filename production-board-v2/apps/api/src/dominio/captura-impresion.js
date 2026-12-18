import {ESTADO_GENERAL_SQL,UNIDADES_LATERAL} from './ordenes.js';
import{proyectarDetallesColoresCaptura}from '../../../../shared/captura-colores-clinicos.mjs';
import {leerCotizacionCaptura} from './captura-cotizacion-registro.js';
import {randomUUID} from 'node:crypto';
import {ApiError} from '../security.js';
import {labScope,isoText,currentSettings} from '../comun.js';
import {dientesDenticion,ordenBoca,arcadaFDI} from '../../../../shared/captura-odontograma.mjs';
import {leerOrdenCaptura,contextoLecturaCaptura} from './captura-ordenes.js';

// Closed clinical projection: no quote, commercial metadata, internal notes or arbitrary object spreading.
export function proyectarHojaProduccion(order,{identity,lines,commitments,scanLinks,caseNumber=null}){
 return {order_id:order.order_id,revision:order.revision,header_revision:order.header_revision,folio:order.cycle.folio,case_number:caseNumber,
  identity,patient:order.header.patient_reference,received_at:order.header.received_at,dentition:order.header.dentition,entry_mode:order.entry_mode_effective??null,
  instructions:order.header.instructions,tooth_states:order.tooth_states,sent_items:order.sent_items.map(x=>({label:x.label,other_text:x.other_text})),scan_links:scanLinks.map(x=>x.url),
  works:order.works.map(w=>({work_id:w.work_id,work_revision:w.work_revision,name:w.display_name,description:w.description,quantity:w.quantity,instructions:w.instructions,details:proyectarDetallesColoresCaptura(w.details),color_labels:(w.color_labels??[]).map(c=>({use:c.use,value:c.value})),cervical_finish_label:w.cervical_finish_label??null,metal_label:w.metal_label??null,requires_design:w.requires_design??null,design_note:w.design_note??null,dentist_questions:w.dentist_questions??null,
   requested_due_date:w.requested_due_date??order.header.requested_due_date,
   requested_due_time:w.requested_due_date?w.requested_due_time??null:order.header.requested_due_time??null,committed_due_date:commitments.get(w.work_id)??null,
   lines:lines.get(w.work_id)??[],proofs:w.planned_proofs.filter(p=>!['cancelada','cerrada_por_cancelacion'].includes(p.state)).map(p=>({label:p.name??null,other_text:p.other_text??null,position:p.plan_order??null}))}))};
}
export async function leerHojaProduccion(c,config,auth,{orderId,contextId,lock=false,clinicalDocument=false}){
 const resolved=await contextoLecturaCaptura(c,auth,contextId);
 if(!clinicalDocument&&(!['lab_staff','lab_admin','technician'].includes(resolved.context.kind)||!labScope(auth,'ordenes.leer')))throw new ApiError(403,'NO_AUTORIZADO');
 const o=await leerOrdenCaptura(c,config,auth,orderId,contextId,{lock});
 const labIdentity=await currentSettings(c,config,'laboratorio.general');
 const identity=(await c.query(`SELECT cu.display_name AS customer,d.display_name AS dentist,b.name AS branch FROM customers cu LEFT JOIN dentists d ON(d.laboratory_id,d.id)=($1,$3) LEFT JOIN customer_branches b ON(b.laboratory_id,b.id)=($1,$4)WHERE(cu.laboratory_id,cu.id)=($1,$2)`,[config.labId,o.customer_id,o.header.requesting_dentist_id,o.header.customer_branch_id])).rows[0];
 const commitments=new Map((await c.query('SELECT work_id,committed_due_date::text FROM work_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,orderId])).rows.map(x=>[x.work_id,x.committed_due_date]));
 const tech=new Map((await c.query('SELECT catalog_key,code,label FROM tech_catalog_items WHERE laboratory_id=$1',[config.labId])).rows.map(x=>[`${x.catalog_key}:${x.code}`,x.label]));
 const displayClinical=value=>value&&typeof value==='object'?(value.code==='otro'?value.other??null:value.catalog_key&&value.code?tech.get(`${value.catalog_key}:${value.code}`)??null:Object.fromEntries(Object.entries(value).map(([k,v])=>[k,displayClinical(v)]))):value;
 const replacementNames=new Map((o.replacement_material_catalog??[]).map(m=>[`${m.id}/${m.revision}`,m.definition.display_name]));
 const lines=new Map();
 for(const w of o.works){const out=[];for(const l of w.lines){
  const names=(await c.query(`SELECT cv.display_name AS concept,mv.display_name AS material FROM catalog_item_versions cv LEFT JOIN catalog_item_versions mv ON(mv.laboratory_id,mv.item_id,mv.version)=($1,$4,$5)WHERE(cv.laboratory_id,cv.item_id,cv.version)=($1,$2,$3)`,[config.labId,l.catalog_item_id,l.catalog_item_version,l.material_item_id,l.material_item_version])).rows[0];
  out.push({line_no:l.line_no,concept:names?.concept??null,material:names?.material??null,arch:l.arch,restoration_kind:l.restoration_kind,clinical_data:displayClinical(l.clinical_data),retention:l.retention,deduced_arch:l.deduced_arch,deduced_extension:l.deduced_extension,deduced_pieces:l.deduced_pieces,bilateral_design:l.bilateral_design,
   teeth:l.teeth.map(t=>({tooth:t.tooth,role:t.role,replacement_material:replacementNames.get(`${t.replacement_material_item_id}/${t.replacement_material_item_version}`)??null,pontic_type:t.pontic_type,abutment_type:t.abutment_type,color:t.shade_other??tech.get(`${t.shade_catalog}:${t.shade_code}`)??null,warning:t.mark_text})),connectors:l.connectors});
 }lines.set(w.work_id,out);}
 const scanLinks=(await c.query(`SELECT url FROM order_scan_links l WHERE laboratory_id=$1 AND order_id=$2 AND withdrawn_at IS NULL AND NOT EXISTS(SELECT 1 FROM order_scan_links n WHERE n.laboratory_id=l.laboratory_id AND n.replaces_link_id=l.id)ORDER BY added_at,id`,[config.labId,orderId])).rows;
 const membership=(await c.query(`SELECT g.group_number::text FROM order_group_members m JOIN order_groups g ON(g.laboratory_id,g.id)=(m.laboratory_id,m.group_id)WHERE m.laboratory_id=$1 AND m.order_id=$2 AND m.action='agregar'AND NOT EXISTS(SELECT 1 FROM order_group_members n WHERE(n.laboratory_id,n.order_id)=(m.laboratory_id,m.order_id)AND n.seq>m.seq)`,[config.labId,orderId])).rows[0];
 identity.laboratory=labIdentity?.payload?.nombre??null;
 const document=proyectarHojaProduccion(o,{identity,lines,commitments,scanLinks,caseNumber:membership?.group_number??null});
 // R-121 y §Fechas: la recepción es un instante; la hoja imprime su día en la zona del laboratorio, no el de UTC.
 document.received_date=o.header.received_at==null?null:(await c.query('SELECT ($1::timestamptz AT TIME ZONE $2)::date::text AS fecha',[o.header.received_at,config.laboratoryTimezone])).rows[0].fecha;
 document.mouth_rows=[...new Set(dientesDenticion(o.header.dentition).map(n=>`${n<50?'permanente':'temporal'}:${arcadaFDI(n)}`))].map(key=>({label:key.startsWith('temporal')?'Temporal':'Permanente',arch:key.split(':')[1],teeth:ordenBoca(dientesDenticion(o.header.dentition).filter(n=>`${n<50?'permanente':'temporal'}:${arcadaFDI(n)}`===key))}));
 document.tooth_states=o.tooth_states.map(t=>({tooth:t.tooth,state:t.state,implant_system:tech.get(`${t.implant_system_catalog}:${t.implant_system_code}`)??null,implant_connection:tech.get(`${t.implant_connection_catalog}:${t.implant_connection_code}`)??null,abutment_height:t.abutment_height??null,abutment_diameter:t.abutment_diameter??null,abutment_reference:t.abutment_reference??null}));return document;
}
export async function registrarHojaProduccion(c,config,auth,{orderId,contextId,expectedRevision,key,kind='impresion'}){
 const document=await leerHojaProduccion(c,config,auth,{orderId,contextId,lock:true});
 if(document.revision!==expectedRevision)throw new ApiError(409,'REVISION_CAMBIO');
 const id=randomUUID();await c.query(`INSERT INTO order_output_log(laboratory_id,id,order_id,order_revision,header_revision,actor_id,context_id,operation_id,kind,subject)VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'hoja_produccion')`,[config.labId,id,orderId,document.revision,document.header_revision,auth.user_id,contextId,key,kind]);
 for(const w of document.works)await c.query('INSERT INTO order_output_works(laboratory_id,output_id,order_id,work_id,work_revision)VALUES($1,$2,$3,$4,$5)',[config.labId,id,orderId,w.work_id,w.work_revision]);
 return {status:200,result:{operation_id:key,order_id:orderId,output_id:id,document},reference:orderId};
}
export async function historiaSalidasCaptura(c,config,auth,{orderId,contextId}){
 await leerHojaProduccion(c,config,auth,{orderId,contextId});
 return {items:(await c.query(`SELECT l.id,l.kind,l.subject,l.attachment_id,l.file_name,l.byte_size,l.order_revision::text,l.actor_id,u.display_name AS actor_name,${isoText('l.at')} AS at FROM order_output_log l JOIN users u ON(u.laboratory_id,u.id)=(l.laboratory_id,l.actor_id)WHERE l.laboratory_id=$1 AND l.order_id=$2 ORDER BY l.at,l.id`,[config.labId,orderId])).rows};
}

export async function leerCasoProduccion(c,config,auth,{orderId,contextId,lock=false}){
 await leerHojaProduccion(c,config,auth,{orderId,contextId});
 const group=(await c.query(`SELECT m.group_id FROM order_group_members m WHERE m.laboratory_id=$1 AND m.order_id=$2 AND m.action='agregar'AND NOT EXISTS(SELECT 1 FROM order_group_members n WHERE(n.laboratory_id,n.order_id)=(m.laboratory_id,m.order_id)AND n.seq>m.seq)`,[config.labId,orderId])).rows[0];
 if(!group)throw new ApiError(409,'ORDEN_SIN_CASO','La orden no pertenece actualmente a un caso.');
 const members=(await c.query(`SELECT m.order_id FROM order_group_members m WHERE m.laboratory_id=$1 AND m.group_id=$2 AND m.action='agregar'AND NOT EXISTS(SELECT 1 FROM order_group_members n WHERE(n.laboratory_id,n.order_id)=(m.laboratory_id,m.order_id)AND n.seq>m.seq)ORDER BY m.order_id`,[config.labId,group.group_id])).rows;
 const orders=[];for(const m of members)orders.push(await leerHojaProduccion(c,config,auth,{orderId:m.order_id,contextId,lock}));
 return {orders};
}
export async function registrarCasoProduccion(c,config,auth,{orderId,contextId,expectedRevisions,key,kind='impresion'}){
 const document=await leerCasoProduccion(c,config,auth,{orderId,contextId,lock:true});
 if(document.orders.length!==expectedRevisions.length||document.orders.some(o=>!expectedRevisions.some(e=>e.order_id===o.order_id&&e.revision===o.revision)))throw new ApiError(409,'REVISION_CAMBIO');
 const outputIds=[];for(const o of document.orders){const id=randomUUID();outputIds.push(id);
 await c.query(`INSERT INTO order_output_log(laboratory_id,id,order_id,order_revision,header_revision,actor_id,context_id,operation_id,kind,subject)VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'hoja_produccion')`,[config.labId,id,o.order_id,o.revision,o.header_revision,auth.user_id,contextId,key,kind]);
 for(const w of o.works)await c.query('INSERT INTO order_output_works(laboratory_id,output_id,order_id,work_id,work_revision)VALUES($1,$2,$3,$4,$5)',[config.labId,id,o.order_id,w.work_id,w.work_revision]);}
 return {status:200,result:{operation_id:key,order_id:orderId,output_ids:outputIds,document},reference:orderId};
}

export async function leerDocumentoClinica(c,config,auth,{orderId,contextId,lock=false}){
 const order=await leerOrdenCaptura(c,config,auth,orderId,contextId,{lock});
 const document=await leerHojaProduccion(c,config,auth,{orderId,contextId,lock,clinicalDocument:true});
 document.document_kind='clinica';document.case_number=null;
 const statuses={borrador:order.cycle.published_at?'Presupuesto':'Borrador',en_revision:'Pedido recibido',requiere_correccion:'Devuelta'};
 // Reuse the existing general-state derivation from actual units, without writing
 // status or replacing the native draft/budget/returned labels.
 const general=(await c.query(`SELECT ${ESTADO_GENERAL_SQL} AS state FROM orders o
  JOIN order_admin oa ON(oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id)
  ${UNIDADES_LATERAL} WHERE o.laboratory_id=$1 AND o.id=$2`,[config.labId,orderId])).rows[0];
 if(!general)throw new ApiError(403,'NO_AUTORIZADO');
 const productionLabels={aprobada:'Aceptada','en-proceso':'En producción',terminada:'Terminada',entregada:'Entregada',cancelada:'Cancelada'};
 document.state=order.cycle.cancelled_at?'Cancelada':order.cycle.delivered_at?'Entregada':statuses[order.cycle.review_status]??productionLabels[general.state]??null;
 // Current authority only; read the pointer that the order actually uses, not latest/new quotation.
 if(order.commercial_access&&!order.cycle.cancelled_at){
  const pointer=(await c.query('SELECT current_quote_revision::text FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,orderId])).rows[0]?.current_quote_revision;
  const saved=pointer?await leerCotizacionCaptura(c,config,{orderId,quoteRevision:pointer}):null;
  document.commercial={quote:saved?{quote_revision:saved.quote.quote_revision,total:saved.quote.total}:null,
   lines:saved?.lines.map(l=>({name:l.display_name,quantity:l.quantity,unit_price:l.unit_price,line_amount:l.line_amount,line_discount_amount:l.line_discount_amount,line_discount_reason:l.line_discount_reason,adjustment_amount:l.adjustment_amount,adjustment_reason:l.adjustment_reason}))??[],
   works:saved?.works.map(w=>({work_id:w.work_id,subtotal:w.subtotal,total:w.total}))??[],manual_charges_total:saved?.manual_charges_total??'0.00'};
 }
 return document;
}
export async function registrarDocumentoClinica(c,config,auth,{orderId,contextId,expectedRevision,key,kind='impresion'}){
 const document=await leerDocumentoClinica(c,config,auth,{orderId,contextId,lock:true});
 if(document.revision!==expectedRevision)throw new ApiError(409,'REVISION_CAMBIO');
 const id=randomUUID();await c.query(`INSERT INTO order_output_log(laboratory_id,id,order_id,order_revision,header_revision,actor_id,context_id,operation_id,kind,subject)VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'detalle_clinico')`,[config.labId,id,orderId,document.revision,document.header_revision,auth.user_id,contextId,key,kind]);
 for(const w of document.works)await c.query('INSERT INTO order_output_works(laboratory_id,output_id,order_id,work_id,work_revision)VALUES($1,$2,$3,$4,$5)',[config.labId,id,orderId,w.work_id,w.work_revision]);
 return {status:200,result:{operation_id:key,order_id:orderId,output_id:id,document},reference:orderId};
}
