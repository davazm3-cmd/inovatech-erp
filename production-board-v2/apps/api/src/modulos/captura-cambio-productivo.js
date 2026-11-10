import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {uuid,textoCaptura,motivoCaptura} from '../contracts.js';
import {commandRoute,receiptFrom,revision,labScope,audit,notify} from '../comun.js';
import {ApiError} from '../security.js';
import {customerContext} from '../customer-access.js';
import {leerOrdenCaptura} from '../dominio/captura-ordenes.js';
import {cuerpoBorradorCaptura} from '../dominio/captura-ordenes-contrato.js';
import {normalizarColoresVersionados} from '../dominio/captura-colores.js';
import {ESQUEMA_COLORES_CAPTURA,validarDetallesPorEsquemaCaptura,proyectarDetallesColoresCaptura} from '../../../../shared/captura-colores-clinicos.mjs';
import {mismoTrabajo} from '../../../../shared/captura-edicion-comparacion.mjs';
import {persistirOdontograma,copiarLineasOdontograma} from '../dominio/captura-odontograma.js';
import {eventoUnidad} from '../dominio/flujo.js';
import {eventoOrden} from '../dominio/ordenes.js';
import {siguientePasoNoIniciado} from '../dominio/captura-cambio-productivo-paso.mjs';

const fail=(code,status=409)=>{throw new ApiError(status,code);};
const workShape=cuerpoBorradorCaptura.shape.works.element.shape;
const schema=z.strictObject({
 context_id:uuid,expected_order_revision:revision,expected_admin_revision:revision,
 expected_work_revision:revision,expected_unit_revision:revision,reason:motivoCaptura().min(1),
 description:workShape.description.optional(),instructions:workShape.instructions.optional(),
 details:workShape.details.optional(),lines:workShape.lines.optional(),
}).refine(v=>v.description!==undefined||v.instructions!==undefined||v.details!==undefined||v.lines!==undefined,'sin cambios');
const params=z.strictObject({id:uuid,workId:uuid});

async function autoridad(c,config,auth,{orderId,contextId,lock=false}) {
 if(!labScope(auth,'ordenes.gestionar')||!labScope(auth,'ordenes.revisar'))fail('NO_AUTORIZADO',403);
 const {context}=await customerContext(c,auth,contextId);
 if(context.kind!=='lab_staff')fail('NO_AUTORIZADO',403);
 const dto=await leerOrdenCaptura(c,config,auth,orderId,contextId,{lock});
 if(dto.cycle.cancelled_at||dto.cycle.delivered_at)fail('ORDEN_CERRADA');
 if(!dto.cycle.frozen_at||dto.cycle.discarded_at)fail('TRANSICION_INVALIDA');
 if(dto.awaiting_clinic_approval)fail('APROBACION_CLINICA_PENDIENTE');
 return dto;
}

export async function cambiarTrabajoEnProduccion(c,config,{auth,key,orderId,workId,body}) {
 const dto=await autoridad(c,config,auth,{orderId,contextId:body.context_id,lock:true});
 if(dto.revision!==body.expected_order_revision||dto.admin_revision!==body.expected_admin_revision)fail('REVISION_CAMBIO');
 const old=dto.works.find(w=>w.work_id===workId);
 if(!old)fail('NO_ENCONTRADO',404);
 if(old.work_revision!==body.expected_work_revision)fail('REVISION_CAMBIO');
 // Bloquear la UP antes de calcular el límite: un avance concurrente no puede cambiar el paso bajo el comando.
 const unit=(await c.query(`SELECT id,code,route_id,route_version,node_ordinal,started_at,status,revision::text
   FROM production_units WHERE laboratory_id=$1 AND order_id=$2 AND work_id=$3 FOR UPDATE`,[config.labId,orderId,workId])).rows[0];
 if(!unit)fail('TRANSICION_INVALIDA');
 if(unit.revision!==body.expected_unit_revision)fail('REVISION_CAMBIO');
 const nodes=(await c.query(`SELECT ordinal,station_id FROM route_nodes WHERE laboratory_id=$1 AND route_id=$2 AND version=$3 ORDER BY ordinal`,
   [config.labId,unit.route_id,unit.route_version])).rows;
 const visited=[(await c.query("SELECT coalesce(max(from_node),0) AS last FROM production_unit_events WHERE laboratory_id=$1 AND unit_id=$2 AND type IN('inicio','salida')",[config.labId,unit.id])).rows[0].last];
 const next=siguientePasoNoIniciado({nodes,currentNode:unit.node_ordinal,startedAt:unit.started_at,visitedNodes:visited,status:unit.status});
 if(!next)fail('CAMBIO_PRODUCTIVO_PENDIENTE');
 const chosen={...old,
  description:body.description===undefined?old.description:body.description,
  instructions:body.instructions===undefined?old.instructions:body.instructions,
  details:body.details===undefined?structuredClone(old.details):structuredClone(body.details),
  lines:body.lines===undefined?old.lines:body.lines};
 if(old.details_schema_version!==ESQUEMA_COLORES_CAPTURA&&body.details!==undefined)fail('DETALLE_CLINICO_INVALIDO',422);
 const errors=validarDetallesPorEsquemaCaptura(old.details_schema_version,chosen.details);
 if(errors.length)throw new ApiError(422,'DETALLE_CLINICO_INVALIDO',errors[0]);
 chosen.details=proyectarDetallesColoresCaptura(chosen.details);
 await normalizarColoresVersionados(c,config,chosen.details,{previous:old.details});
 if(mismoTrabajo(old,chosen))fail('SIN_CAMBIOS',422);
 const newRevision=String(BigInt(old.work_revision)+1n);
 await c.query(`INSERT INTO work_versions(laboratory_id,work_id,work_revision,catalog_item_id,catalog_item_version,
   description,quantity,unit,instructions,details_schema_version,details,urgent,urgent_marked_by,requested_due_date,requested_due_time,shade,cervical_finish_code,requires_design,design_note,metal_process)
   SELECT laboratory_id,work_id,$4,catalog_item_id,catalog_item_version,$5,quantity,unit,$6,details_schema_version,$7::jsonb,urgent,urgent_marked_by,requested_due_date,requested_due_time,shade,cervical_finish_code,requires_design,design_note,metal_process
   FROM work_versions WHERE laboratory_id=$1 AND work_id=$2 AND work_revision=$3`,
  [config.labId,workId,old.work_revision,newRevision,chosen.description,chosen.instructions,JSON.stringify(chosen.details)]);
 if(body.lines===undefined)await copiarLineasOdontograma(c,config,{workId,fromRevision:old.work_revision,toRevision:newRevision,headerRevision:dto.header_revision});
 else {
  // Revalidar el odontograma entero con la nueva revisión, sin insertar de nuevo el estado de boca de la cabecera.
  const graph={dentition:dto.header.dentition,tooth_states:dto.tooth_states,
   works:dto.works.map(w=>({id:w.work_id,revision:w.work_id===workId?newRevision:w.work_revision,
    catalog_item_id:w.catalog_item_id,catalog_item_version:w.catalog_item_version,
    lines:w.work_id===workId?chosen.lines:w.lines}))};
  await persistirOdontograma(c,config,{orderId,headerRevision:dto.header_revision,captura:graph,
   persistStates:false,skipWorkIds:new Set(dto.works.filter(w=>w.work_id!==workId).map(w=>w.work_id)),
   allowPendingWorkIds:new Set([workId]),allowRetainedClinicalCodes:true});
 }
 // Precio congelado: se compara la huella cotizable realmente presupuestada, no la revisión clínica.
 const frozen=(await c.query('SELECT frozen_quote_revision FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,orderId])).rows[0].frozen_quote_revision;
 const quoted=(await c.query('SELECT work_revision::text FROM order_quote_works WHERE laboratory_id=$1 AND order_id=$2 AND quote_revision=$3 AND work_id=$4',
  [config.labId,orderId,frozen,workId])).rows[0];
 if(!quoted)fail('PRECIO_CONGELADO');
 const changeId=randomUUID();
 try {
  await c.query(`INSERT INTO production_work_changes(laboratory_id,id,order_id,work_id,unit_id,base_work_revision,work_revision,effective_node,station_id,reason,actor_id,operation_id)
   VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,[config.labId,changeId,orderId,workId,unit.id,old.work_revision,newRevision,next.ordinal,next.station_id,body.reason,auth.user_id,key]);
 }catch(e){if(e?.constraint==='CAMBIO_PRODUCTIVO_PENDIENTE')fail('CAMBIO_PRODUCTIVO_PENDIENTE');if(e?.constraint==='PRECIO_CONGELADO')fail('PRECIO_CONGELADO');if(e?.constraint==='CAMBIO_MATERIAL_PENDIENTE')fail('CAMBIO_MATERIAL_PENDIENTE');throw e;}
 await c.query('UPDATE works SET work_revision=$3 WHERE laboratory_id=$1 AND id=$2',[config.labId,workId,newRevision]);
 const unitRevision=(await c.query(`UPDATE production_units SET revision=revision+1
  WHERE laboratory_id=$1 AND id=$2 AND revision=$3 RETURNING revision::text`,
  [config.labId,unit.id,unit.revision])).rows[0]?.revision;
 if(!unitRevision)fail('REVISION_CAMBIO');
 const orderRevision=(await c.query('UPDATE orders SET revision=revision+1 WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text',[config.labId,orderId])).rows[0].revision;
 const adminRevision=(await c.query('UPDATE order_admin SET revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2 RETURNING revision::text',[config.labId,orderId])).rows[0].revision;
 await eventoUnidad(c,config,unit,{type:'contenido_cambiado',toNode:next.ordinal,toStation:next.station_id,cause:body.reason,
  actor:auth.user_id,operation:key,data:{change_id:changeId,base_work_revision:old.work_revision,work_revision:newRevision,effective_node:next.ordinal}});
 await eventoOrden(c,config,{orderId,actor:auth.user_id,type:'contenido_cambiado',title:`Cambio de fabricación de ${unit.code}`,
  detail:body.reason,stationId:next.station_id,unitId:unit.id,data:{change_id:changeId,base_work_revision:old.work_revision,work_revision:newRevision,effective_node:next.ordinal}});
 await audit(c,config,{actor:auth.user_id,operation:key,module:'ordenes',entity:'orden',entityId:orderId,action:'cambio_productivo',
  data:{change_id:changeId,work_id:workId,unit_id:unit.id,base_work_revision:old.work_revision,work_revision:newRevision,
   effective_node:next.ordinal,station_id:next.station_id,reason:body.reason}});
 await notify(c,config,{kind:'produccion.contenido_cambiado',severity:'advertencia',module:'produccion',
  title:`Cambio para ${unit.code}`,body:`Desde el paso ${next.ordinal}. ${body.reason}`.slice(0,2000),entity:'unidad',entityId:unit.id,audience:'produccion.leer'});
 return {operation_id:key,order_id:orderId,work_id:workId,unit_id:unit.id,change_id:changeId,
  revision:orderRevision,admin_revision:adminRevision,work_revision:newRevision,unit_revision:unitRevision,
  effective_node:next.ordinal,station_id:next.station_id};
}

export async function registrar({app,pool,config}) {
 const command=commandRoute(app,pool,config);
 command('/api/v1/captura/ordenes/:id/trabajos/:workId/cambio-productivo',{
  name:'cambiarTrabajoEnProduccion',params,permissions:null,schema,
  receipt:receiptFrom({operation_id:uuid,order_id:uuid,work_id:uuid,unit_id:uuid,change_id:uuid,
   revision,admin_revision:revision,work_revision:revision,unit_revision:revision,effective_node:z.number().int().positive(),station_id:uuid}),
  authorize:async({client,auth,params:p,body,lock})=>{await autoridad(client,config,auth,{orderId:p.id,contextId:body.context_id,lock});},
  record:async({client,auth,params:p,body})=>{const dto=await leerOrdenCaptura(client,config,auth,p.id,body.context_id);
   return {contract_version:2,order_id:p.id,customer_id:dto.customer_id,context_id:body.context_id,requesting_dentist_id:dto.header.requesting_dentist_id,capture_schema:'captura-v1'};},
  execute:async({client,auth,key,params:p,body})=>({status:200,result:await cambiarTrabajoEnProduccion(client,config,{auth,key,orderId:p.id,workId:p.workId,body}),reference:p.id})
 });
}
