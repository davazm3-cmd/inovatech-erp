import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {uuid,textoCaptura,motivoCaptura} from '../contracts.js';
import {commandRoute,receiptFrom,revision,labScope,audit,notify} from '../comun.js';
import {ApiError} from '../security.js';
import {customerContext} from '../customer-access.js';
import {leerOrdenCaptura} from '../dominio/captura-ordenes.js';
import {copiarEstadosOdontograma} from '../dominio/captura-odontograma.js';
import {copiarElementosCaptura} from '../dominio/captura-elementos.js';
import {eventoUnidad} from '../dominio/flujo.js';
import {eventoOrden,validarFechasCabecera} from '../dominio/ordenes.js';
import {siguientePasoNoIniciado} from '../dominio/captura-cambio-productivo-paso.mjs';
import {mismoInstanteRecepcion} from '../../../../shared/captura-instantes.mjs';
const fail=(code,status=409)=>{throw new ApiError(status,code);};
const schema=z.strictObject({context_id:uuid,expected_order_revision:revision,expected_admin_revision:revision,
 instructions:textoCaptura(10000).nullable().optional(),received_at:z.iso.datetime({offset:true}).nullable().optional(),
 requested_due_date:z.iso.date().nullable().optional(),reason:motivoCaptura().min(1)})
 .refine(v=>v.instructions!==undefined||v.received_at!==undefined||v.requested_due_date!==undefined,'sin cambios');

export async function cambiarCabeceraEnProduccion(c,config,{auth,key,orderId,body}){
 if(!(labScope(auth,'ordenes.gestionar')||labScope(auth,'ordenes.revisar'))||
   (body.instructions!==undefined&&(!labScope(auth,'ordenes.gestionar')||!labScope(auth,'ordenes.revisar'))))fail('NO_AUTORIZADO',403);
 const {context}=await customerContext(c,auth,body.context_id,{lock:true});if(context.kind!=='lab_staff')fail('NO_AUTORIZADO',403);
 const dto=await leerOrdenCaptura(c,config,auth,orderId,body.context_id,{lock:true});
 if(dto.cycle.cancelled_at||dto.cycle.delivered_at)fail('ORDEN_CERRADA');
 if(dto.revision!==body.expected_order_revision||dto.admin_revision!==body.expected_admin_revision)fail('REVISION_CAMBIO');
 if(!dto.cycle.frozen_at||dto.cycle.discarded_at||dto.awaiting_clinic_approval)fail('TRANSICION_INVALIDA');
 const changed={instructions:body.instructions!==undefined&&dto.header.instructions!==body.instructions,
  received_at:body.received_at!==undefined&&!mismoInstanteRecepcion(dto.header.received_at,body.received_at),
  requested_due_date:body.requested_due_date!==undefined&&dto.header.requested_due_date!==body.requested_due_date};
 if(!Object.values(changed).some(Boolean))fail('SIN_CAMBIOS',422);
 await validarFechasCabecera(c,config,{receivedAt:changed.received_at?body.received_at:null,
  requestedDueDate:changed.requested_due_date?body.requested_due_date:null});
 const units=(await c.query(`SELECT pu.id,pu.code,pu.route_id,pu.route_version,pu.node_ordinal,pu.started_at,pu.status,pu.revision::text
   FROM production_units pu WHERE pu.laboratory_id=$1 AND pu.order_id=$2 ORDER BY pu.unit_number FOR UPDATE`,[config.labId,orderId])).rows;
 if(!units.length)fail('TRANSICION_INVALIDA');
 const impacts=[];
 for(const unit of units){
  const nodes=(await c.query('SELECT ordinal,station_id FROM route_nodes WHERE laboratory_id=$1 AND route_id=$2 AND version=$3 ORDER BY ordinal',
   [config.labId,unit.route_id,unit.route_version])).rows;
  const visited=[(await c.query("SELECT coalesce(max(from_node),0) AS last FROM production_unit_events WHERE laboratory_id=$1 AND unit_id=$2 AND type IN('inicio','salida')",[config.labId,unit.id])).rows[0].last];
  const next=siguientePasoNoIniciado({nodes,currentNode:unit.node_ordinal,startedAt:unit.started_at,visitedNodes:visited,status:unit.status});
  if(!next)fail('CAMBIO_PRODUCTIVO_PENDIENTE');impacts.push({unit,next});
 }
 const headerRevision=String(BigInt(dto.header_revision)+1n);
 await c.query(`INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,patient_reference,requesting_dentist_id,
   origin_channel,origin_reference,received_at,requested_due_date,requested_due_time,instructions,dentition,customer_branch_id)
   SELECT laboratory_id,order_id,$4,patient_reference,requesting_dentist_id,origin_channel,origin_reference,
    $5::timestamptz,$6::date,CASE WHEN $6::date IS NOT DISTINCT FROM requested_due_date THEN requested_due_time END,$7,dentition,customer_branch_id
   FROM order_header_versions WHERE laboratory_id=$1 AND order_id=$2 AND header_revision=$3`,
  [config.labId,orderId,dto.header_revision,headerRevision,
   body.received_at===undefined?dto.header.received_at:body.received_at,
   body.requested_due_date===undefined?dto.header.requested_due_date:body.requested_due_date,
   body.instructions===undefined?dto.header.instructions:body.instructions]);
 await copiarEstadosOdontograma(c,config,{orderId,fromRevision:dto.header_revision,toRevision:headerRevision});
 await copiarElementosCaptura(c,config,{orderId,fromHeader:dto.header_revision,toHeader:headerRevision});
 const changeId=randomUUID();
 try{
  await c.query(`INSERT INTO production_header_changes(laboratory_id,id,order_id,base_header_revision,header_revision,reason,actor_id,operation_id)
   VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,[config.labId,changeId,orderId,dto.header_revision,headerRevision,body.reason,auth.user_id,key]);
  for(const {unit,next} of impacts)await c.query(`INSERT INTO production_header_change_units(laboratory_id,change_id,unit_id,effective_node,station_id)
   VALUES($1,$2,$3,$4,$5)`,[config.labId,changeId,unit.id,next.ordinal,next.station_id]);
 }catch(e){if(e?.constraint==='CAMBIO_PRODUCTIVO_PENDIENTE')fail('CAMBIO_PRODUCTIVO_PENDIENTE');throw e;}
 const orderRevision=(await c.query('UPDATE orders SET revision=revision+1,header_revision=$3 WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text',
  [config.labId,orderId,headerRevision])).rows[0].revision;
 const adminRevision=(await c.query('UPDATE order_admin SET revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2 RETURNING revision::text',
  [config.labId,orderId])).rows[0].revision;
 for(const {unit,next} of impacts){
  const unitRevision=(await c.query(`UPDATE production_units SET revision=revision+1
   WHERE laboratory_id=$1 AND id=$2 AND revision=$3 RETURNING revision::text`,
   [config.labId,unit.id,unit.revision])).rows[0]?.revision;
  if(!unitRevision)fail('REVISION_CAMBIO');
  unit.revision=unitRevision;
  await eventoUnidad(c,config,unit,{type:'contenido_cambiado',toNode:next.ordinal,toStation:next.station_id,cause:body.reason,
   actor:auth.user_id,operation:key,data:{change_id:changeId,header_revision:headerRevision,effective_node:next.ordinal}});
  await eventoOrden(c,config,{orderId,actor:auth.user_id,type:'cabecera_productiva_cambiada',title:`Datos actualizados para ${unit.code}`,
   detail:body.reason,stationId:next.station_id,unitId:unit.id,data:{change_id:changeId,header_revision:headerRevision,effective_node:next.ordinal}});
  await notify(c,config,{kind:'produccion.contenido_cambiado',severity:'advertencia',module:'produccion',title:`Datos nuevos para ${unit.code}`,
   body:`Desde el paso ${next.ordinal}. ${body.reason}`.slice(0,2000),entity:'unidad',entityId:unit.id,audience:'produccion.leer'});
 }
 await audit(c,config,{actor:auth.user_id,operation:key,module:'ordenes',entity:'orden',entityId:orderId,action:'cabecera_productiva_actualizada',
  data:{change_id:changeId,base_header_revision:dto.header_revision,header_revision:headerRevision,
   reason:body.reason,changed,impacted_units:impacts.length}});
 return {operation_id:key,order_id:orderId,change_id:changeId,revision:orderRevision,admin_revision:adminRevision,header_revision:headerRevision,
  units:impacts.map(({unit,next})=>({unit_id:unit.id,unit_revision:unit.revision,effective_node:next.ordinal,station_id:next.station_id}))};
}
export async function registrar({app,pool,config}){
 commandRoute(app,pool,config)('/api/v1/captura/ordenes/:id/cabecera-productiva',{
  name:'cambiarCabeceraEnProduccion',params:z.strictObject({id:uuid}),permissions:null,schema,
  receipt:receiptFrom({operation_id:uuid,order_id:uuid,change_id:uuid,revision,admin_revision:revision,header_revision:revision,
   units:z.array(z.strictObject({unit_id:uuid,unit_revision:revision,effective_node:z.number().int().positive(),station_id:uuid}))}),
  authorize:async({client,auth,params,body})=>{if(!(labScope(auth,'ordenes.gestionar')||labScope(auth,'ordenes.revisar'))||
    (body.instructions!==undefined&&(!labScope(auth,'ordenes.gestionar')||!labScope(auth,'ordenes.revisar'))))fail('NO_AUTORIZADO',403);
   const {context}=await customerContext(client,auth,body.context_id);if(context.kind!=='lab_staff')fail('NO_AUTORIZADO',403);
   await leerOrdenCaptura(client,config,auth,params.id,body.context_id);},
  record:async({client,auth,params,body})=>{const dto=await leerOrdenCaptura(client,config,auth,params.id,body.context_id);
   return{contract_version:2,order_id:params.id,customer_id:dto.customer_id,context_id:body.context_id,
    requesting_dentist_id:dto.header.requesting_dentist_id,capture_schema:'captura-v1'};},
  execute:async({client,auth,key,params,body})=>({status:200,result:await cambiarCabeceraEnProduccion(client,config,{auth,key,orderId:params.id,body}),reference:params.id})
 });
}
