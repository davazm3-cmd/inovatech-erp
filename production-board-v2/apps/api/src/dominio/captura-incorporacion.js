import{cargoConAnticipo}from'./pago-anticipado.js';import{ETIQUETA_PAGO_ANTICIPADO}from'../../../../shared/pago-anticipado-textos.mjs';
import {exigirSinSolicitudesCambioCaptura}from './captura-solicitudes-cambio.js';
import{ApiError}from'../security.js';import{requireAny,audit}from'../comun.js';import{customerContext}from'../customer-access.js';import{leerOrdenCaptura}from'./captura-ordenes.js';import{congelarCotizacionCaptura,comprobarVigenciaCotizacionCaptura}from'./captura-cotizacion-registro.js';import{incorporarTrabajos}from'./flujo.js';import{retenerPorMaterial}from'./espera-material.js';import{crearCargoDeOrden,eventoOrden}from'./ordenes.js';import{randomUUID,createHash}from'node:crypto';import{aceptarPedidoCapturaConRevision}from'./captura-revision.js';import{seleccionarTrabajosIncorporacion}from'../../../../shared/captura-incorporacion.mjs';import{rutaAutomaticaTrabajo,registrarAjustesRuta,ajusteRutaManual}from'./ruta-automatica.js';
export async function prepararIncorporacionCaptura(c,config,auth,{orderId,contextId,expectedRevision,expectedOrderRevision,quoteRevision}){
 await exigirSinSolicitudesCambioCaptura(c,config,orderId);
 requireAny(auth,'ordenes.revisar');const ctx=await customerContext(c,auth,contextId,{lock:true});if(ctx.context.kind!=='lab_staff')throw new ApiError(403,'NO_AUTORIZADO');const dto=await leerOrdenCaptura(c,config,auth,orderId,contextId,{lock:true});
 if(dto.admin_revision!==expectedRevision||dto.revision!==expectedOrderRevision)throw new ApiError(409,'REVISION_CAMBIO');if(dto.cycle.cancelled_at||dto.cycle.delivered_at)throw new ApiError(409,'ORDEN_CERRADA');if(dto.cycle.review_status!=='revisada_conforme'||!dto.cycle.approved_at)throw new ApiError(409,'REVISION_PENDIENTE');
 const admin=(await c.query('SELECT current_quote_revision::text,frozen_at,frozen_quote_revision::text,folio FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,orderId])).rows[0];if(admin.current_quote_revision!==quoteRevision)throw new ApiError(409,'COTIZACION_DESACTUALIZADA');
 const quote=await comprobarVigenciaCotizacionCaptura(c,config,{orderId,quoteRevision,complete:true});return{dto,admin,quote};
}
export async function incorporarOrdenCaptura(c,config,auth,{orderId,contextId,expectedRevision,expectedOrderRevision,quoteRevision,workIds=null,rutas=null,key}){
 const{dto,admin,quote}=await prepararIncorporacionCaptura(c,config,auth,{orderId,contextId,expectedRevision,expectedOrderRevision,quoteRevision});
 const mode=(await c.query('SELECT v.mode FROM incorporation_config ic JOIN incorporation_config_versions v ON(v.laboratory_id,v.config_revision)=(ic.laboratory_id,ic.config_revision)WHERE ic.laboratory_id=$1',[config.labId])).rows[0]?.mode;
 const works=(await c.query(`SELECT w.id AS work_id,w.position,v.catalog_item_id,r.route_id,r.line_id,(SELECT pr.code FROM production_routes pr WHERE pr.laboratory_id=r.laboratory_id AND pr.id=r.route_id)AS route_code,EXISTS(SELECT 1 FROM production_units pu WHERE pu.laboratory_id=w.laboratory_id AND pu.work_id=w.id)AS incorporated FROM works w JOIN work_versions v ON(v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)LEFT JOIN catalog_item_routing r ON(r.laboratory_id,r.catalog_item_id)=(v.laboratory_id,v.catalog_item_id)WHERE w.laboratory_id=$1 AND w.order_id=$2 AND w.retired_at IS NULL ORDER BY w.position`,[config.labId,orderId])).rows;
 const selection=seleccionarTrabajosIncorporacion({mode,works,selectedIds:workIds});if(selection.error)throw new ApiError(selection.error.status,selection.error.code);
 {const sinRuta=selection.items.filter(w=>!w.route_id);if(sinRuta.length){// R-177: se nombra el concepto sin ruta.
  const names=(await c.query('SELECT DISTINCT ON(item_id)display_name FROM catalog_item_versions WHERE laboratory_id=$1 AND item_id=ANY($2::uuid[]) ORDER BY item_id,version DESC',[config.labId,sinRuta.map(w=>w.catalog_item_id)])).rows.map(r=>r.display_name);
  throw new ApiError(409,'RUTA_NO_ASIGNADA',`Falta ruta de producción para: ${names.join(', ')}.`);}}
 let charge=(await c.query("SELECT id,folio,amount::text FROM charges WHERE laboratory_id=$1 AND order_id=$2 AND kind='orden'",[config.labId,orderId])).rows[0]??null;
 if(!admin.frozen_at){
  await congelarCotizacionCaptura(c,config,{orderId,auth,quoteRevision,key});
  if(charge)throw new ApiError(409,'CARGO_PREVIO_INCOMPATIBLE');
  // C2 (David, 2026-11-10): con un anticipo vigente que cubre la orden, el cargo lleva el descuento y su pago se aplica primero.
  const anticipo=await cargoConAnticipo(c,config,{orderId,quoteTotal:quote.total});
  if((await c.query('SELECT $1::numeric>0 AS positive',[quote.total])).rows[0].positive)charge=await crearCargoDeOrden(c,config,{orderId,customerId:dto.customer_id,folio:admin.folio,amount:anticipo?.amount??quote.total,actor:auth.user_id,operation:key,pagoPrimero:anticipo?.paymentId??null});
  if(anticipo)await eventoOrden(c,config,{orderId,actor:auth.user_id,type:'pago_anticipado_aplicado',title:`Cargo con ${ETIQUETA_PAGO_ANTICIPADO(anticipo.pct)}`,data:{prepayment_id:anticipo.prepaymentId,descuento:anticipo.descuento,total:anticipo.amount}});
  await eventoOrden(c,config,{orderId,actor:auth.user_id,type:'precio_congelado',title:'Cotización congelada al pasar a producción',data:{quote_revision:quoteRevision}});
 }
 // Ruta elegida a mano al pasar a producción (decisión de David, 2026-11-12, hallazgo 10): solo para trabajos de esta llamada;
 // prevalece sobre la automática, con la misma validación y motivo que el tablero (`ajusteRutaManual`).
 if(rutas?.some(r=>!selection.items.some(w=>w.work_id===r.work_id)))throw new ApiError(422,'TRABAJO_NO_DISPONIBLE');
 // 220 (PRO-57): sin ruta elegida, la ruta se elige sola por el metal y la prueba que indicó el dentista; si nada cumple, la propuesta.
 const lista=[];for(const w of selection.items){const pedida=rutas?.find(r=>r.work_id===w.work_id);
  const ajuste=pedida?await ajusteRutaManual(c,config,{w:{position:w.position,catalog_item_id:w.catalog_item_id,default_route:w.route_id},route:pedida.route_id,reason:pedida.reason?.trim()||undefined}):await rutaAutomaticaTrabajo(c,config,{workId:w.work_id,position:w.position,catalogItemId:w.catalog_item_id});
  lista.push({...w,default_route:w.route_id,default_line:w.line_id,default_code:w.route_code,route_id:pedida?.route_id??ajuste?.route_id??w.route_id,ajuste});}
 const units=await incorporarTrabajos(c,config,{orderId,auth,operation:key,works:lista});
 await registrarAjustesRuta(c,config,{orderId,auth,key,lista,created:units});
 // David (2026-12-07): el material que falta no impide pasar a producción; las unidades esperan «Falta de material».
 await retenerPorMaterial(c,config,{orderId});
 const revision=(await c.query('UPDATE orders SET revision=revision+1 WHERE laboratory_id=$1 AND id=$2 RETURNING revision::text',[config.labId,orderId])).rows[0].revision;
 const adminRevision=(await c.query('UPDATE order_admin SET incorporation_status=$3,revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2 RETURNING revision::text',[config.labId,orderId,selection.remaining?'parcial':'incorporada'])).rows[0].revision;
 await eventoOrden(c,config,{orderId,actor:auth.user_id,type:'orden_en_produccion',title:selection.remaining?'Incorporación parcial a producción':'Orden en producción',data:{unit_ids:units.map(u=>u.unit_id),quote_revision:quoteRevision}});await audit(c,config,{actor:auth.user_id,operation:key,module:'ordenes',entity:'orden',entityId:orderId,action:'orden_en_produccion',data:{unit_ids:units.map(u=>u.unit_id),quote_revision:quoteRevision,first_incorporation:!admin.frozen_at}});
 return{status:200,result:{operation_id:key,order_id:orderId,revision,admin_revision:adminRevision,units:units.map(u=>({unit_id:u.unit_id,unit_code:u.code,work_id:u.work_id,station:u.station}))},reference:orderId};
}
// T11 (SPEC §9.5): «Aceptar y pasar a producción». Compone la aceptación y la incorporación en la misma transacción del
// comando: si el segundo paso falla, el rechazo revierte también la aceptación. La incorporación corre con su propia
// suboperación (comando `incorporarOrdenCaptura`) para conservar su autoridad y su rastro.
export async function aceptarYProducirCaptura(c,config,{auth,key,orderId,body}){
 // CAP-03 A (David, 2026-10-30 y 2026-11-10; reafirmada CX-03, 2026-11-28): «siempre pasa la orden completa». Sin lista entran todos los pendientes;
 // una lista solo vale si es exactamente el conjunto de los trabajos pendientes. Cualquier otra (vacía, parcial, ajena o repetida) se rechaza
 // con 400 ORDEN_COMPLETA antes de escribir. La incorporación parcial `por_trabajos` sigue solo en `incorporarOrdenCaptura` (POST .../incorporacion).
 if(body.work_ids!=null){
  const pendientes=(await c.query('SELECT w.id FROM works w WHERE w.laboratory_id=$1 AND w.order_id=$2 AND w.retired_at IS NULL AND NOT EXISTS(SELECT 1 FROM production_units pu WHERE pu.laboratory_id=w.laboratory_id AND pu.work_id=w.id)',[config.labId,orderId])).rows.map(r=>r.id);
  const pedidos=new Set(body.work_ids);
  if(!body.work_ids.length||pedidos.size!==body.work_ids.length||pedidos.size!==pendientes.length||pendientes.some(id=>!pedidos.has(id)))throw new ApiError(400,'ORDEN_COMPLETA','Aceptar y pasar a producción incluye siempre la orden completa.');
 }
 const {result:accepted,quote_revision:quoteRevisionAceptada}=await aceptarPedidoCapturaConRevision(c,config,{auth,key,orderId,body});
 const dto=await leerOrdenCaptura(c,config,auth,orderId,body.context_id);
 const subKey=randomUUID();
 await c.query(`INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,contract_version,customer_id,context_id,requesting_dentist_id,capture_schema,order_id)
  VALUES($1,$2,$3,'incorporarOrdenCaptura',$4,2,$5,$6,$7,'captura-v1',$8)`,[config.labId,auth.user_id,subKey,createHash('sha256').update(`${key}:incorporarOrdenCaptura`).digest('hex'),dto.customer_id,body.context_id,dto.header.requesting_dentist_id,orderId]);
 const produced=await incorporarOrdenCaptura(c,config,auth,{orderId,contextId:body.context_id,expectedRevision:dto.admin_revision,expectedOrderRevision:dto.revision,quoteRevision:quoteRevisionAceptada,workIds:body.work_ids??null,rutas:body.rutas,key:subKey});
 await c.query("UPDATE operations SET status='confirmed',http_status=200,result=$4,order_id=$5 WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[config.labId,auth.user_id,subKey,produced.result,orderId]);
 return{...accepted,revision:produced.result.revision,admin_revision:produced.result.admin_revision,units:produced.result.units};
}
