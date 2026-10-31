import {ApiError} from '../security.js';
import {autorizarArchivosCaptura} from './captura-archivos.js';
import {audit} from '../comun.js';
import {copiarEstadosOdontograma} from './captura-odontograma.js';
import {textoElementosEsperados,TEXTO_ELEMENTO_REQUERIDO,textoElementoNoValido,TEXTO_OTRO_VACIO,textoListaElementosPendiente,TEXTO_ELEMENTOS_RECIBIDOS,TEXTO_CORRECCION_SIN_SOLICITANTE,textoSolicitanteNoValido} from '../../../../shared/captura-textos-elementos.mjs';
async function nombresTipos(c,config,types){const rows=(await c.query("SELECT code,label FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='tipos_trabajo' AND code=ANY($2::text[])",[config.labId,types])).rows;return new Map(types.map(t=>[t,rows.find(r=>r.code===t)?.label??t]));}
async function nombreSolicitante(c,config,r){return (await c.query(r.kind==='dentista'?'SELECT display_name FROM dentists WHERE laboratory_id=$1 AND id=$2':'SELECT display_name FROM users WHERE laboratory_id=$1 AND id=$2',[config.labId,r.kind==='dentista'?r.dentist_id:r.user_id])).rows[0]?.display_name??'Esa persona';}
export async function tiposOrden(c,config,orderId){return(await c.query(`SELECT DISTINCT i.category FROM works w JOIN work_versions v ON(v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision) JOIN catalog_items i ON(i.laboratory_id,i.id)=(v.laboratory_id,v.catalog_item_id)WHERE w.laboratory_id=$1 AND w.order_id=$2 AND w.retired_at IS NULL`,[config.labId,orderId])).rows.map(x=>x.category);}
export async function listarElementosCaptura(c,config,auth,{orderId,contextId}){
 await autorizarArchivosCaptura(c,config,auth,{orderId,contextId});
 const types=await tiposOrden(c,config,orderId),list=(await c.query("SELECT code,label,attributes FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='elementos_enviados' AND active ORDER BY ordinal,code",[config.labId])).rows.filter(t=>types.some(type=>t.attributes.tipos_trabajo?.includes(type)));
 const items=(await c.query('SELECT e.item_no,e.kind,e.item_catalog,e.item_code,e.label,e.other_text FROM orders o JOIN order_sent_items e ON(e.laboratory_id,e.order_id,e.header_revision)=(o.laboratory_id,o.id,o.header_revision)WHERE o.laboratory_id=$1 AND o.id=$2 ORDER BY item_no',[config.labId,orderId])).rows;
 return {items,available:list.map(({code,label})=>({code,label})),warnings:await avisosElementos(c,config,{types,list,items})};
}
// V-179 · un aviso por tipo de trabajo de la orden; no bloquea. `items` agrupa los códigos faltantes.
async function avisosElementos(c,config,{types,list,items}){
 const names=await nombresTipos(c,config,types),out=[];
 for(const type of types){const missing=list.filter(t=>t.attributes.avisar_si_falta_en?.includes(type)&&!items.some(i=>i.item_code===t.code));
  if(missing.length)out.push({code:`V-179:${type}`,type,items:missing.map(t=>t.code),message:textoElementosEsperados({tipo:names.get(type),elementos:missing.map(t=>t.label)})});}
 return out;
}
export async function copiarElementosCaptura(c,config,{orderId,fromHeader,toHeader}){
 await c.query('INSERT INTO order_sent_items(laboratory_id,order_id,header_revision,item_no,kind,item_catalog,item_code,label,other_text)SELECT laboratory_id,order_id,$4,item_no,kind,item_catalog,item_code,label,other_text FROM order_sent_items WHERE laboratory_id=$1 AND order_id=$2 AND header_revision=$3',[config.labId,orderId,fromHeader,toHeader]);
 await c.query('INSERT INTO order_sent_item_works(laboratory_id,order_id,header_revision,item_no,work_id)SELECT laboratory_id,order_id,$4,item_no,work_id FROM order_sent_item_works WHERE laboratory_id=$1 AND order_id=$2 AND header_revision=$3',[config.labId,orderId,fromHeader,toHeader]);
}
// Captura simplificada (217): lo marcado en cada trabajo se guarda como un solo objeto por orden (Logística lo regresa una
// vez) con los trabajos en que se marcó. `trabajos` es [{work_id,sent_items}] en el orden de la captura.
const claveEnviado=e=>e.kind==='otro'?`otro:${e.other_text.trim().toLowerCase()}`:`cat:${e.item_code}`;
export function unirEnviadosPorTrabajo(trabajos){
 const m=new Map();
 for(const w of trabajos)for(const e of w.sent_items??[]){const k=claveEnviado(e);if(!m.has(k))m.set(k,{item:e,work_ids:[]});const x=m.get(k);if(!x.work_ids.includes(w.work_id))x.work_ids.push(w.work_id);}
 return [...m.values()];
}
// Se llama dentro del MISMO comando que crea/edita la cabecera, después de persistir sus trabajos.
export async function persistirElementosCaptura(c,config,{orderId,headerRevision,items,workIds=null,sourceOrderId=null,esLaboratorio=false}){
 const types=await tiposOrden(c,config,orderId),catalog=(await c.query("SELECT code,label,attributes FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='elementos_enviados' AND active",[config.labId])).rows;
 const prior=(await c.query('SELECT kind,item_code,label FROM order_sent_items WHERE laboratory_id=$1 AND order_id=$2 AND header_revision=(SELECT max(header_revision) FROM order_header_versions WHERE laboratory_id=$1 AND order_id=$2 AND header_revision<$3)',[config.labId,orderId,headerRevision])).rows;
 if(sourceOrderId)prior.push(...(await c.query('SELECT e.kind,e.item_code,e.label FROM order_sent_items e JOIN orders o ON(o.laboratory_id,o.id,o.header_revision)=(e.laboratory_id,e.order_id,e.header_revision)WHERE e.laboratory_id=$1 AND e.order_id=$2',[config.labId,sourceOrderId])).rows);
 if(items.some(item=>!prior.some(old=>old.kind===item.kind&&(old.item_code??null)===(item.item_code??null)))&&types.some(type=>!catalog.some(t=>t.attributes.tipos_trabajo?.includes(type)))){const names=await nombresTipos(c,config,types),sin=types.filter(type=>!catalog.some(t=>t.attributes.tipos_trabajo?.includes(type)));throw new ApiError(409,'CONFIGURACION_PENDIENTE',textoListaElementosPendiente({tipo:sin.map(t=>names.get(t)).join(', '),laboratorio:esLaboratorio}));}
 for(const [i,item]of items.entries()){
  if(item.kind==='otro'&&!item.other_text?.trim())throw new ApiError(422,'CAMPO_OBLIGATORIO',TEXTO_OTRO_VACIO);
  const historical=item.kind==='catalogo'?prior.find(old=>old.kind==='catalogo'&&old.item_code===item.item_code):null;
  const found=item.kind==='catalogo'?(historical?{code:historical.item_code,label:historical.label}:catalog.find(t=>t.code===item.item_code&&types.some(type=>t.attributes.tipos_trabajo?.includes(type)))):null;
  if(item.kind==='catalogo'&&!found){const names=await nombresTipos(c,config,types),known=(await c.query("SELECT label FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='elementos_enviados' AND code=$2",[config.labId,item.item_code])).rows[0];throw new ApiError(422,'ELEMENTO_NO_VALIDO',textoElementoNoValido({elemento:known?.label??item.item_code,tipo:types.map(t=>names.get(t)).join(', ')}));}
  await c.query('INSERT INTO order_sent_items(laboratory_id,order_id,header_revision,item_no,kind,item_catalog,item_code,label,other_text)VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',[config.labId,orderId,headerRevision,i+1,item.kind,item.kind==='catalogo'?'elementos_enviados':null,found?.code??null,found?.label??'Otro',item.kind==='otro'?item.other_text:null]);
  for(const workId of workIds?.[i]??[])await c.query('INSERT INTO order_sent_item_works(laboratory_id,order_id,header_revision,item_no,work_id)VALUES($1,$2,$3,$4,$5)',[config.labId,orderId,headerRevision,i+1,workId]);
 }
}
export async function exigirElementoCaptura(c,config,{orderId,auth=null,contextId=null}){
 const r=(await c.query(`SELECT EXISTS(SELECT 1 FROM order_sent_items e JOIN orders o ON(o.laboratory_id,o.id,o.header_revision)=(e.laboratory_id,e.order_id,e.header_revision)WHERE o.laboratory_id=$1 AND o.id=$2)OR EXISTS(SELECT 1 FROM order_scan_links l WHERE l.laboratory_id=$1 AND l.order_id=$2 AND l.withdrawn_at IS NULL AND NOT EXISTS(SELECT 1 FROM order_scan_links n WHERE n.laboratory_id=l.laboratory_id AND n.replaces_link_id=l.id))OR EXISTS(SELECT 1 FROM attachments a LEFT JOIN LATERAL(SELECT kind FROM attachment_withdrawals w WHERE w.laboratory_id=a.laboratory_id AND w.attachment_id=a.id ORDER BY seq DESC LIMIT 1)last ON true WHERE a.laboratory_id=$1 AND a.entity='orden' AND a.entity_id=$2 AND a.category='escaneo' AND NOT coalesce(last.kind='retiro',a.withdrawn_at IS NOT NULL))AS present`,[config.labId,orderId])).rows[0];
 if(!r.present){const ref=(await c.query('SELECT original_order_id,created_by,context_id FROM order_repetitions WHERE laboratory_id=$1 AND order_id=$2',[config.labId,orderId])).rows[0];if(ref&&auth&&contextId){await autorizarArchivosCaptura(c,config,auth,{orderId:ref.original_order_id,contextId});const original=(await c.query("SELECT EXISTS(SELECT 1 FROM order_scan_links l WHERE laboratory_id=$1 AND order_id=$2 AND withdrawn_at IS NULL AND NOT EXISTS(SELECT 1 FROM order_scan_links n WHERE n.laboratory_id=l.laboratory_id AND n.replaces_link_id=l.id))OR EXISTS(SELECT 1 FROM attachments a LEFT JOIN LATERAL(SELECT kind FROM attachment_withdrawals w WHERE w.laboratory_id=a.laboratory_id AND w.attachment_id=a.id ORDER BY seq DESC LIMIT 1)last ON true WHERE a.laboratory_id=$1 AND a.entity='orden' AND a.entity_id=$2 AND a.category='escaneo'AND NOT coalesce(last.kind='retiro',a.withdrawn_at IS NOT NULL))AS present",[config.labId,ref.original_order_id])).rows[0];if(original.present)return;}}
 if(!r.present)throw new ApiError(422,'ELEMENTO_REQUERIDO',TEXTO_ELEMENTO_REQUERIDO);
}
export async function corregirElementosCaptura(c,config,auth,{orderId,contextId,key,body}){
 const access=await autorizarArchivosCaptura(c,config,auth,{orderId,contextId,write:true,lock:true});
 const o=(await c.query('SELECT revision::text,header_revision::text FROM orders WHERE laboratory_id=$1 AND id=$2 FOR UPDATE',[config.labId,orderId])).rows[0];
 if(o.revision!==body.expected_revision)throw new ApiError(409,'REVISION_CAMBIO');
 const received=(await c.query('SELECT EXISTS(SELECT 1 FROM orders o JOIN order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)WHERE o.laboratory_id=$1 AND o.id=$2 AND h.received_at IS NOT NULL)AS yes',[config.labId,orderId])).rows[0].yes;
 if(received&&access.portal)throw new ApiError(422,'ELEMENTOS_RECIBIDOS',TEXTO_ELEMENTOS_RECIBIDOS);
 if(received&&(!body.requested_by||!body.channel_code||!body.reason?.trim()))throw new ApiError(422,'CAMPO_OBLIGATORIO',TEXTO_CORRECCION_SIN_SOLICITANTE);
 if(!body.reason?.trim())throw new ApiError(422,'CAMPO_OBLIGATORIO');
 if(received){
  const r=body.requested_by,noValido=textoSolicitanteNoValido({persona:await nombreSolicitante(c,config,r)});
  if(r.kind==='dentista'&&r.dentist_id!==access.order.header.requesting_dentist_id)throw new ApiError(422,'SOLICITANTE_NO_VALIDO',noValido);
  if(r.kind==='usuario_clinica'){
   const {customerContext,requireCustomerRead}=await import('../customer-access.js');
   const user={...auth,user_id:r.user_id},resolved=await customerContext(c,user,r.context_id);
   if(!['clinic_admin','clinic_staff'].includes(resolved.context.kind))throw new ApiError(422,'SOLICITANTE_NO_VALIDO',noValido);try{requireCustomerRead(resolved,access.order);}catch(e){if(e instanceof ApiError)throw new ApiError(422,'SOLICITANTE_NO_VALIDO',noValido);throw e;}
  }
  if(!(await c.query("SELECT 1 FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='canales_contacto' AND code=$2 AND active",[config.labId,body.channel_code])).rowCount)throw new ApiError(422,'CANAL_INVALIDO');
 }
 const next=String(BigInt(o.header_revision)+1n);
 await c.query('UPDATE orders SET revision=revision+1,header_revision=$3 WHERE laboratory_id=$1 AND id=$2',[config.labId,orderId,next]);
 await c.query(`INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,patient_reference,requesting_dentist_id,dentition,origin_channel,received_at,requested_due_date,requested_due_time,instructions,customer_branch_id)
 SELECT laboratory_id,order_id,$4,patient_reference,requesting_dentist_id,dentition,origin_channel,received_at,requested_due_date,requested_due_time,instructions,customer_branch_id FROM order_header_versions WHERE laboratory_id=$1 AND order_id=$2 AND header_revision=$3`,[config.labId,orderId,o.header_revision,next]);
 await copiarEstadosOdontograma(c,config,{orderId,fromRevision:o.header_revision,toRevision:next});
 await persistirElementosCaptura(c,config,{orderId,headerRevision:next,items:body.items,esLaboratorio:!access.portal});
 if(received){const r=body.requested_by;await c.query('INSERT INTO order_sent_item_corrections(laboratory_id,order_id,header_revision,requested_by_kind,requested_by_dentist_id,requested_by_user_id,requested_by_context_id,channel_catalog,channel_code,note,captured_by,context_id,operation_id)VALUES($1,$2,$3,$4,$5,$6,$7,\'canales_contacto\',$8,$9,$10,$11,$12)',[config.labId,orderId,next,r.kind,r.dentist_id??null,r.user_id??null,r.context_id??null,body.channel_code,body.reason,auth.user_id,contextId,key]);}
 await audit(c,config,{actor:auth.user_id,operation:key,module:'ordenes',entity:'orden',entityId:orderId,action:'elementos_corregidos',data:{reason:body.reason,header_revision:next}});
 return {status:200,result:{operation_id:key,order_id:orderId,revision:String(BigInt(o.revision)+1n),header_revision:next},reference:orderId};
}
