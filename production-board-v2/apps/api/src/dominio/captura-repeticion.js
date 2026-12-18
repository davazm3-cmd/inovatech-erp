import {randomUUID} from 'node:crypto';
import {ApiError} from '../security.js';
import {requireAny,audit} from '../comun.js';
import {requireSettingsCaptura,configuracionPendienteCaptura} from './captura-configuracion.js';
import {autorizarActorCaptura} from '../customer-access.js';
import {leerOrdenCaptura,guardarOrdenCaptura} from './captura-ordenes.js';
import {exigirDatosBarraCaptura} from './captura-barras.js';
import {autorizarArchivosCaptura,listarEnlacesEscaneo} from './captura-archivos.js';
import {aplicarAccionCiclo} from './captura-ciclo.js';
import {guardarCotizacionRepeticionCaptura} from './captura-cotizacion-registro.js';
import {comprobarDuplicadosCaptura} from './captura-duplicados.js';
import {resolverTratoRepeticion,errorOrigenRepeticionCaptura} from '../../../../shared/captura-casos.mjs';
import {eventoOrden} from './ordenes.js';
const fail=(code,status=409,message=code)=>{throw new ApiError(status,code,message);};
// This link index grants no file access. The generic file list/content routes must
// reauthorize the original and apply each attachment's current classification.
export async function listarReferenciasRepeticion(c,config,auth,{orderId,contextId}){
 await autorizarArchivosCaptura(c,config,auth,{orderId,contextId});
 const relation=(await c.query('SELECT original_order_id FROM order_repetitions WHERE laboratory_id=$1 AND order_id=$2',[config.labId,orderId])).rows[0];
 if(!relation)return {items:[]};
 await autorizarArchivosCaptura(c,config,auth,{orderId:relation.original_order_id,contextId});
 const scans=await listarEnlacesEscaneo(c,config,auth,{orderId:relation.original_order_id,contextId});
 return {original_order_id:relation.original_order_id,files_list:{entity:'orden',entity_id:relation.original_order_id,context_id:contextId},scan_links:scans.items};
}
export async function leerOriginalRepeticion(c,config,auth,{originalOrderId,contextId}){
 requireAny(auth,'ordenes.crear');
 const original=await autorizarArchivosCaptura(c,config,auth,{orderId:originalOrderId,contextId,lock:true,laboratoryPermissions:['ordenes.crear']});
 if(original.portal||original.resolved.context.kind!=='lab_staff')fail('NO_AUTORIZADO',403);
 if(original.order.cancelled_at){
  const folio=(await c.query('SELECT folio FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,originalOrderId])).rows[0]?.folio;
  const invalid=errorOrigenRepeticionCaptura({cancelled:true,folio,works:[]});fail(invalid.code,invalid.status,invalid.message);
 }
 if(original.order.capture_schema!=='captura-v1')fail('CONFIGURACION_PENDIENTE',409,'La orden original es histórica y no tiene líneas clínicas nativas. Requiere reconstrucción autorizada; no se inventa su odontograma.');
 return leerOrdenCaptura(c,config,auth,originalOrderId,contextId,{lock:true});
}
export async function crearRepeticionCaptura(c,config,{auth,key,originalOrderId,body}){
 const capture=body.capture,source=await leerOriginalRepeticion(c,config,auth,{originalOrderId,contextId:capture.context_id});
 if(source.revision!==body.original_order_revision)fail('REVISION_CAMBIO');
 if(source.customer_id!==capture.customer_id)fail('CLIENTE_DISTINTO',422,`La orden ${source.cycle.folio??'sin folio'} es de otro cliente.`);
 await autorizarActorCaptura(c,config,auth,{context_id:capture.context_id,customer_id:source.customer_id,requesting_dentist_id:capture.header.requesting_dentist_id},{lock:true});
 const sourceMap=new Map(source.works.map(w=>[w.work_id,w]));
 if(new Set(body.work_mappings.map(m=>m.original_work_id)).size!==body.work_mappings.length||new Set(body.work_mappings.map(m=>m.client_work_key)).size!==body.work_mappings.length
  ||body.work_mappings.length!==capture.works.length||capture.works.some(w=>!body.work_mappings.some(m=>m.client_work_key===w.client_work_key)))fail('TRABAJO_ORIGINAL_INVALIDO',422);
 const selected=[];
 for(const mapping of body.work_mappings){
  const work=sourceMap.get(mapping.original_work_id);if(!work)fail('TRABAJO_ORIGINAL_INVALIDO',422);
  const delivered=(await c.query(`SELECT EXISTS(SELECT 1 FROM production_units WHERE laboratory_id=$1 AND work_id=$2 AND status='entregada')
   AND NOT EXISTS(SELECT 1 FROM production_units WHERE laboratory_id=$1 AND work_id=$2 AND status NOT IN('entregada','cancelada')) AS delivered`,[config.labId,work.work_id])).rows[0].delivered;
  selected.push({...work,delivered,number:source.works.findIndex(w=>w.work_id===work.work_id)+1});
 }
 const invalid=errorOrigenRepeticionCaptura({cancelled:Boolean(source.cycle.cancelled_at),folio:source.cycle.folio,works:selected});if(invalid)fail(invalid.code,invalid.status,invalid.message);
 // Una NC/retrabajo de otra línea de la misma orden no explica los trabajos elegidos.
 // El disparador diferido replica esta condición para inserciones fuera de esta API.
 const selectedWorkIds=body.work_mappings.map(m=>m.original_work_id);
 if(body.nonconformity_id){
  const linked=(await c.query(`SELECT 1 FROM nonconformities nc JOIN production_units pu
   ON (pu.laboratory_id,pu.id)=(nc.laboratory_id,nc.unit_id)
   WHERE nc.laboratory_id=$1 AND nc.id=$2 AND nc.order_id=$3 AND pu.work_id=ANY($4::uuid[])`,
   [config.labId,body.nonconformity_id,originalOrderId,selectedWorkIds])).rowCount;
  if(!linked)fail('ORIGEN_CALIDAD_INVALIDO',422,'La no conformidad debe corresponder a un trabajo original elegido.');
 }
 if(body.rework_id){
  const linked=(await c.query(`SELECT 1 FROM reworks rw JOIN production_units pu
   ON (pu.laboratory_id,pu.id)=(rw.laboratory_id,rw.unit_id)
   WHERE rw.laboratory_id=$1 AND rw.id=$2 AND rw.order_id=$3 AND pu.work_id=ANY($4::uuid[])`,
   [config.labId,body.rework_id,originalOrderId,selectedWorkIds])).rowCount;
  if(!linked)fail('ORIGEN_CALIDAD_INVALIDO',422,'El retrabajo debe corresponder a un trabajo original elegido.');
 }
 const reasons=(await c.query("SELECT code,label,attributes,active FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='motivos_repeticion' AND active",[config.labId])).rows;
 if(!reasons.length)throw configuracionPendienteCaptura('el catálogo de motivos de repetición');
 const settings=await requireSettingsCaptura(c,config,'ordenes.repeticion');
 const treatment=resolverTratoRepeticion({reasonCode:body.reason_code,reasonCatalog:reasons,settings:settings.payload,settingsRevision:settings.revision});
 if(treatment.error)fail(treatment.error.code,treatment.error.status,treatment.error.message);
 const prepared={...capture,works:capture.works.map(w=>{const {planned_proofs,...clinical}=w;return clinical;})};
 // PRO-19 c (274): si la repetición no dice la entrada, conserva la de la orden original (sus escaneos no se copian).
 if(prepared.header.entry_mode==null)prepared.header={...prepared.header,entry_mode:source.entry_mode_effective??null};
 if(prepared.sent_items===undefined)prepared.sent_items=source.sent_items.map(s=>s.kind==='catalogo'?{kind:'catalogo',item_code:s.item_code}:{kind:'otro',other_text:s.other_text});
 const created=await guardarOrdenCaptura(c,config,{auth,key,body:prepared,sourceElementOrderId:originalOrderId});
 // BAR-11 (David, 2026-12-06): la repetición envía la orden (se revisa antes de cotizar y de buscar duplicados); una barra sale con implantes, pilar del implante y color.
 exigirDatosBarraCaptura(await leerOrdenCaptura(c,config,auth,created.order_id,capture.context_id));
 await c.query(`INSERT INTO order_repetitions(laboratory_id,order_id,original_order_id,reason_code,reason_label,reason_text,
  charge_treatment,discount_pct,settings_revision,nonconformity_id,rework_id,created_by,context_id,operation_id)
  VALUES($1,$2,$3,$4,$5,$6,$7,$8::numeric,$9,$10,$11,$12,$13,$14)`,[config.labId,created.order_id,originalOrderId,treatment.reason_code,treatment.reason_label,body.reason_text,
  treatment.charge_treatment,treatment.discount_pct,settings.revision,body.nonconformity_id,body.rework_id,auth.user_id,capture.context_id,key]);
 for(const mapping of body.work_mappings){
  const original=sourceMap.get(mapping.original_work_id),next=created.works.find(w=>w.client_work_key===mapping.client_work_key);
  await c.query(`INSERT INTO order_repetition_works(laboratory_id,order_id,original_order_id,original_work_id,original_work_revision,new_work_id)
   VALUES($1,$2,$3,$4,$5,$6)`,[config.labId,created.order_id,originalOrderId,original.work_id,original.work_revision,next.work_id]);
  const input=capture.works.find(w=>w.client_work_key===mapping.client_work_key);
  const proofs=input.planned_proofs??original.planned_proofs.filter(p=>!['cancelada','cerrada_por_cancelacion'].includes(p.state)).map(p=>p.kind==='catalogo'?{kind:'catalogo',proof_code:p.proof_code,plan_order:p.plan_order}:{kind:'otro',other_text:p.other_text,plan_order:p.plan_order});
  for(const [i,proof]of proofs.entries()){
   const id=randomUUID();await c.query(`INSERT INTO order_proofs(laboratory_id,id,order_id,work_id,kind,proof_catalog,proof_code,other_text,name,plan_order,created_by,context_id,operation_id)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,[config.labId,id,created.order_id,next.work_id,proof.kind,proof.kind==='catalogo'?'pruebas':null,proof.proof_code??null,proof.other_text??null,proof.kind==='otro'?'Otro':'Prueba',proof.plan_order??i+1,auth.user_id,capture.context_id,key]);
   await audit(c,config,{actor:auth.user_id,operation:key,module:'ordenes',entity:'orden',entityId:created.order_id,action:'prueba_copiada_repeticion',data:{proof_id:id,original_work_id:original.work_id,new_work_id:next.work_id}});
  }
 }
 const quote=await guardarCotizacionRepeticionCaptura(c,config,{orderId:created.order_id,auth,key,contextId:capture.context_id,kind:'guardada',reason:null});
 const duplicate=await comprobarDuplicadosCaptura(c,config,auth,{orderId:created.order_id,contextId:capture.context_id,originalOrderId});
 if(duplicate){const error=new ApiError(duplicate.status,duplicate.code);error.duplicate=duplicate.details;error.duplicateRejection=duplicate.rejection;throw error;}
 const sent=await aplicarAccionCiclo(c,config,{auth,key,orderId:created.order_id,expected_revision:created.revision,action:'enviar',context_id:capture.context_id});
 await audit(c,config,{actor:auth.user_id,operation:key,module:'ordenes',entity:'orden',entityId:created.order_id,action:'repeticion_creada',data:{original_order_id:originalOrderId,reason_code:treatment.reason_code,settings_revision:settings.revision,work_mappings:body.work_mappings}});
 await eventoOrden(c,config,{orderId:created.order_id,actor:auth.user_id,type:'repeticion_creada',title:'Orden de repetición creada',data:{original_order_id:originalOrderId,reason_code:treatment.reason_code}});
 const admin=(await c.query('SELECT revision::text AS revision FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,created.order_id])).rows[0];
 return {warnings:created.warnings,suggestions:created.suggestions,operation_id:key,order_id:created.order_id,revision:sent.revision,header_revision:created.header_revision,admin_revision:admin.revision,folio:sent.folio,quote_revision:quote.quote_revision,works:created.works};
}
