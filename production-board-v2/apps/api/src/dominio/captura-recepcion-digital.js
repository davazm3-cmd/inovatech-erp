import {copiarEstadosOdontograma} from './captura-odontograma.js';
import {copiarElementosCaptura} from './captura-elementos.js';
import {eventoOrden} from './ordenes.js';
import {cargarCatalogoOdontograma} from './captura-odontograma.js';
import {proponerFechasCaptura} from './captura-fechas.js';
import {audit} from '../comun.js';
import {fechaDiaTexto} from '../../../../shared/fechas-texto.js';
/**
 * DEC-CAP-53: en un pedido solo digital (sin elementos físicos enviados, con escaneo completo: enlace vigente o archivo de escaneo)
 * la recepción es el momento en que el laboratorio lo recibe; la registra el servidor y queda editable con motivo (V-062).
 * Solo actúa sobre un pedido enviado, abierto, sin congelar y sin recepción previa (ni en versiones anteriores de la cabecera:
 * si alguien la quitó a propósito no se vuelve a poner sola). Si la versión vigente nació en esta misma transacción (alta y envío en una operación) la recepción se guarda en ella y
 * no sube revision ni header_revision; en otro caso crea una versión nueva. Devuelve {revision|null, header_revision} o null si no aplica.
 */
export async function registrarRecepcionDigital(c,config,{orderId,actor}){
 const lab=config.labId;
 const o=(await c.query(`SELECT o.header_revision::text,o.submitted_at,h.received_at,a.cancelled_at,a.delivered_at,a.discarded_at,a.frozen_at
  FROM orders o JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)
  JOIN order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
  WHERE o.laboratory_id=$1 AND o.id=$2 FOR UPDATE OF o`,[lab,orderId])).rows[0];
 if(!o||!o.submitted_at||o.received_at||o.cancelled_at||o.delivered_at||o.discarded_at||o.frozen_at)return null;
 const q=(await c.query(`SELECT
  EXISTS(SELECT 1 FROM order_header_versions WHERE laboratory_id=$1 AND order_id=$2 AND received_at IS NOT NULL) AS tuvo,
  EXISTS(SELECT 1 FROM order_sent_items WHERE laboratory_id=$1 AND order_id=$2 AND header_revision=$3) AS fisico,
  (EXISTS(SELECT 1 FROM order_scan_links l WHERE l.laboratory_id=$1 AND l.order_id=$2 AND l.withdrawn_at IS NULL AND NOT EXISTS(SELECT 1 FROM order_scan_links n WHERE n.laboratory_id=l.laboratory_id AND n.replaces_link_id=l.id))
   OR EXISTS(SELECT 1 FROM attachments t WHERE t.laboratory_id=$1 AND t.entity='orden' AND t.entity_id=$2 AND t.category='escaneo' AND t.withdrawn_at IS NULL
    AND coalesce((SELECT w.kind='restauracion' FROM attachment_withdrawals w WHERE(w.laboratory_id,w.attachment_id)=(t.laboratory_id,t.id) ORDER BY w.seq DESC LIMIT 1),true))) AS escaneo`,[lab,orderId,o.header_revision])).rows[0];
 if(q.tuvo||q.fisico||!q.escaneo)return null;
 return sellarRecepcion(c,config,{orderId,actor,headerRevision:o.header_revision,origen:'escaneo_completo',title:'Recepción del pedido solo digital',detail:'El laboratorio recibió el escaneo completo.'});
}

/**
 * Decisión de David (2026-10-19, reemplaza DP10): la fecha de recepción de una orden que registra el laboratorio la pone el
 * servidor en el momento del registro; no se captura a mano. Si el trabajo llegó en otro momento se corrige con el ajuste
 * administrativo con motivo. Mismas condiciones que la recepción digital: pedido enviado, abierto, sin congelar, sin recepción
 * vigente ni previa (si alguien la quitó a propósito no se vuelve a poner sola).
 */
export async function registrarRecepcionLaboratorio(c,config,{orderId,actor}){
 const lab=config.labId;
 const o=(await c.query(`SELECT o.header_revision::text,o.submitted_at,h.received_at,a.cancelled_at,a.delivered_at,a.discarded_at,a.frozen_at
  FROM orders o JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)
  JOIN order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
  WHERE o.laboratory_id=$1 AND o.id=$2 FOR UPDATE OF o`,[lab,orderId])).rows[0];
 if(!o||!o.submitted_at||o.received_at||o.cancelled_at||o.delivered_at||o.discarded_at||o.frozen_at)return null;
 if((await c.query('SELECT 1 FROM order_header_versions WHERE laboratory_id=$1 AND order_id=$2 AND received_at IS NOT NULL LIMIT 1',[lab,orderId])).rowCount)return null;
 return sellarRecepcion(c,config,{orderId,actor,headerRevision:o.header_revision,origen:'registro_laboratorio',title:'Recepción registrada',detail:'El sistema registró la recepción al dar de alta la orden.'});
}

async function sellarRecepcion(c,config,{orderId,actor,headerRevision,origen,title,detail}){
 const lab=config.labId;
 // DEC-CAP-53 (2026-10-16): si la versión vigente se creó en esta misma transacción (alta y envío en una operación), la
 // recepción se guarda en ella, sin versión nueva ni revisión extra. Si no, nace una versión como siempre.
 const aqui=(await c.query('SELECT pg_xact_status(xmin::text::xid8)=\'in progress\' AS misma FROM order_header_versions WHERE laboratory_id=$1 AND order_id=$2 AND header_revision=$3',[lab,orderId,headerRevision])).rows[0].misma;
 if(aqui){
  await c.query('UPDATE order_header_versions SET received_at=clock_timestamp() WHERE laboratory_id=$1 AND order_id=$2 AND header_revision=$3',[lab,orderId,headerRevision]);
  const data={header_revision:headerRevision,origen};
  await audit(c,config,{actor,operation:null,module:'ordenes',entity:'orden',entityId:orderId,action:origen==='escaneo_completo'?'recepcion_digital_registrada':'recepcion_registrada_servidor',data});
  await eventoOrden(c,config,{orderId,actor,type:'cabecera_actualizada',title,detail,data});
  return {revision:null,header_revision:headerRevision};
 }
 const next=String(BigInt(headerRevision)+1n);
 await c.query(`INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,patient_reference,requesting_dentist_id,dentition,origin_channel,origin_reference,received_at,requested_due_date,requested_due_time,instructions,customer_branch_id)
  SELECT laboratory_id,order_id,$4,patient_reference,requesting_dentist_id,dentition,origin_channel,origin_reference,clock_timestamp(),requested_due_date,requested_due_time,instructions,customer_branch_id
  FROM order_header_versions WHERE laboratory_id=$1 AND order_id=$2 AND header_revision=$3`,[lab,orderId,headerRevision,next]);
 await copiarEstadosOdontograma(c,config,{orderId,fromRevision:headerRevision,toRevision:next});
 await copiarElementosCaptura(c,config,{orderId,fromHeader:headerRevision,toHeader:next});
 const revision=(await c.query('UPDATE orders SET revision=revision+1,header_revision=$3 WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text',[lab,orderId,next])).rows[0].revision;
 const data={header_revision:next,origen};
 await audit(c,config,{actor,operation:null,module:'ordenes',entity:'orden',entityId:orderId,action:origen==='escaneo_completo'?'recepcion_digital_registrada':'recepcion_registrada_servidor',data});
 await eventoOrden(c,config,{orderId,actor,type:'cabecera_actualizada',title,detail,data});
 return {revision,header_revision:next};
}

/**
 * V-330 (R-127): al registrar la llegada de un pedido aceptado sin recepción, una línea por trabajo con la propuesta recién calculada
 * junto a la fecha compromiso vigente. No cambia ninguna fecha. Sin calendario o sin días hábiles configurados no hay propuesta ni aviso.
 */
export const textoLlegadaTrabajo=({n,propuesta,fecha})=>`Llegó el trabajo. La propuesta del trabajo ${n} es el ${propuesta==null?propuesta:fechaDiaTexto(propuesta)}; su fecha compromiso es el ${fecha==null?fecha:fechaDiaTexto(fecha)}. Déjala o cámbiala con su motivo.`;
export async function avisosLlegadaTrabajo(c,config,{dto}){
 if(!dto.header.received_at)return [];
 const clinical={dentition:dto.header.dentition,tooth_states:dto.tooth_states,works:dto.works.map(w=>({id:w.work_id,revision:w.work_revision,catalog_item_id:w.catalog_item_id,catalog_item_version:w.catalog_item_version,lines:w.lines}))};
 const catalog=await cargarCatalogoOdontograma(c,config,clinical),trabajos=[];
 for(const work of dto.works){const conceptos=[];for(const line of work.lines)for(const [id,version] of [[line.catalog_item_id,line.catalog_item_version],...(line.material_item_id?[[line.material_item_id,line.material_item_version]]:[])]){
  const meta=catalog.get(`${id}/${version}`);let businessDays=meta?.business_days??null;
  if(meta?.charge_unit==='celda')businessDays=(await c.query('SELECT active,business_days FROM removable_size_cells WHERE laboratory_id=$1 AND item_id=$2 AND version=$3 AND extension=$4 AND from_pieces=$5',[config.labId,id,version,line.cell_extension,line.cell_from_pieces])).rows[0]?.business_days??null;
  conceptos.push({item_id:id,item_version:version,business_days:businessDays,item_name:meta?.display_name??null});
 }trabajos.push({id:work.work_id,tipo:work.category,conceptos});}
 let propuestas;try{propuestas=await proponerFechasCaptura(c,config,{received_at:dto.header.received_at,trabajos});}catch(e){if([409,422].includes(e.status))return [];throw e;}
 const vigentes=new Map((await c.query('SELECT work_id,committed_due_date::text AS fecha FROM work_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,dto.order_id])).rows.map(r=>[r.work_id,r.fecha]));
 return propuestas.map((p,i)=>({work_id:p.work_id,n:i+1,proposed_due_date:p.proposed_due_date,committed_due_date:vigentes.get(p.work_id)??null,message:textoLlegadaTrabajo({n:i+1,propuesta:p.proposed_due_date,fecha:vigentes.get(p.work_id)})}));
}
