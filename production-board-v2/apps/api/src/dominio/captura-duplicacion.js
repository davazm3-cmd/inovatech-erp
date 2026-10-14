import {fechaLimiteDuplicadoCaptura} from './captura-duplicados.js';
import {leerCalendarioCaptura} from './captura-fechas.js';
import {currentSettings} from '../comun.js';
import {randomUUID} from 'node:crypto';
import {ApiError} from '../security.js';
import {customerContext,autorizarActorCaptura} from '../customer-access.js';
import {leerOrdenCaptura} from './captura-ordenes.js';
import {propuestaDuplicacionCaptura} from '../../../../shared/captura-duplicacion.mjs';
export async function leerPropuestaDuplicacionCaptura(c,config,auth,{orderId,contextId}){
 const {context}=await customerContext(c,auth,contextId);
 if(!context.permissions.includes('orders.read')||!context.permissions.includes('orders.create'))throw new ApiError(403,'NO_AUTORIZADO');
 let source;try{source=await leerOrdenCaptura(c,config,auth,orderId,contextId);}catch(e){if(e instanceof ApiError&&[403,404].includes(e.status))throw new ApiError(403,'NO_AUTORIZADO');throw e;}
 await autorizarActorCaptura(c,config,auth,{context_id:contextId,customer_id:source.customer_id,requesting_dentist_id:source.header.requesting_dentist_id},{lock:false});
 const proposal=propuestaDuplicacionCaptura(source,{uuid:randomUUID}),notices=[];
 // Renew only exact configured identities; no substitution by name/price.
 const renew=async(id,previous)=>{
  const v=(await c.query('SELECT v.version::text,v.enabled FROM catalog_items i JOIN catalog_item_versions v ON(v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version)WHERE i.laboratory_id=$1 AND i.id=$2',[config.labId,id])).rows[0];
  if(!v?.enabled){notices.push({code:'CONCEPTO_INACTIVO',item_id:id,message:'Seleccione un concepto vigente antes de guardar.'});return previous;}return v.version;
 };
 for(const w of proposal.works){w.catalog_item_version=await renew(w.catalog_item_id,w.catalog_item_version);for(const l of w.lines){l.catalog_item_version=await renew(l.catalog_item_id,l.catalog_item_version);if(l.material_item_id)l.material_item_version=await renew(l.material_item_id,l.material_item_version);for(const t of l.teeth)if(t.replacement_material_item_id)t.replacement_material_item_version=await renew(t.replacement_material_item_id,t.replacement_material_item_version);}}
 let duplicate_warning=null;
 const publicRow=(await c.query('SELECT coalesce(a.published_at,o.submitted_at) AS at,a.cancelled_at,a.folio FROM orders o JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)WHERE o.laboratory_id=$1 AND o.id=$2',[config.labId,orderId])).rows[0];
 const window=(await currentSettings(c,config,'ordenes.duplicados'))?.payload;
 if(publicRow?.at&&!publicRow.cancelled_at&&publicRow.folio&&window&&Number.isInteger(window.valor)&&window.valor>0&&['horas','dias_calendario','dias_habiles'].includes(window.unidad)){
  const calendar=window.unidad==='dias_habiles'?await leerCalendarioCaptura(c,config):null;
  const until=await fechaLimiteDuplicadoCaptura(c,config,publicRow.at,window,calendar),now=(await c.query('SELECT clock_timestamp() AS now')).rows[0].now;
  if(new Date(until)>=new Date(now))duplicate_warning={code:'V-224',message:`Esta copia es igual a la orden ${publicRow.folio}. Cambie el paciente, los dientes o los conceptos antes de enviarla; si no, no se podrá guardar.`};
 }
 return {proposal,notices,duplicate_warning};
}
