import {z}from'zod';import{uuid,parse}from'../contracts.js';import{readRoute,requireAny,labScope,labToday}from'../comun.js';import{ApiError}from'../security.js';import{customerContext}from'../customer-access.js';import{leerOrdenCaptura}from'../dominio/captura-ordenes.js';import{llegoATerminada}from'../dominio/ordenes.js';
// Root binds actual adapter availability at registration. No request/query/configuration factory can enable it.
export async function registrar({app,pool,config,workChangeAdapterCapabilities=async({auth,order})=>({notice:true,acceptance:!order.cycle.frozen_at&&labScope(auth,'ordenes.revisar')&&(labScope(auth,'ordenes.economia')||labScope(auth,'finanzas.leer'))})}){
 const read=readRoute(app,pool,config);
 read('/api/v1/captura/ordenes/:id/trabajos/acciones',['ordenes.gestionar'],async(c,req,auth)=>{
  const orderId=parse(uuid,req.params.id),contextId=parse(uuid,req.headers['x-order-context']);requireAny(auth,'ordenes.gestionar');
  const resolved=await customerContext(c,auth,contextId);if(resolved.context.kind!=='lab_staff')throw new ApiError(403,'NO_AUTORIZADO');
  const dto=await leerOrdenCaptura(c,config,auth,orderId,contextId);
  const terminated=await llegoATerminada(c,config,orderId);
  const units=(await c.query('SELECT work_id FROM production_units WHERE laboratory_id=$1 AND order_id=$2',[config.labId,orderId])).rows;
  const works=(await c.query(`SELECT w.id AS work_id,w.work_revision::text,w.retired_at,w.position,v.description,v.requested_due_date::text,wa.committed_due_date::text,cv.display_name,
   (SELECT kind FROM order_state_changes s WHERE(s.laboratory_id,s.order_id,s.work_id)=(w.laboratory_id,w.order_id,w.id)ORDER BY at DESC,id DESC LIMIT 1)AS last_change
   FROM works w JOIN work_versions v ON(v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
   LEFT JOIN work_admin wa ON(wa.laboratory_id,wa.order_id,wa.work_id)=(w.laboratory_id,w.order_id,w.id)
   JOIN catalog_item_versions cv ON(cv.laboratory_id,cv.item_id,cv.version)=(v.laboratory_id,v.catalog_item_id,v.catalog_item_version)
   WHERE w.laboratory_id=$1 AND w.order_id=$2 ORDER BY w.position`,[config.labId,orderId])).rows;
  const adapter=typeof workChangeAdapterCapabilities==='function'?await workChangeAdapterCapabilities({client:c,config,auth,orderId,contextId,order:dto}):{acceptance:false,notice:false};
  const closed=Boolean(dto.awaiting_clinic_approval||terminated||dto.cycle.delivered_at||dto.cycle.cancelled_at||dto.cycle.discarded_at);
  const adapterMissing=Boolean(dto.cycle.approved_at&&adapter.acceptance!==true||dto.cycle.review_status!=='borrador'&&adapter.notice!==true);
  const activeCount=works.filter(w=>!w.retired_at).length;
  const reasons=async key=>(await c.query('SELECT code,label FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key=$2 AND active ORDER BY ordinal,code',[config.labId,key])).rows;
  return {order_id:orderId,order_revision:dto.revision,admin_revision:dto.admin_revision,closed,adapter_pending:adapterMissing,requires_acceptance:Boolean(dto.cycle.approved_at),header_requested_due_date:dto.header.requested_due_date,header_received_at:dto.header.received_at,laboratory_today:await labToday(c,config),date_reasons:(await c.query("SELECT code,label FROM capture_system_reasons WHERE kind='fecha_compromiso' ORDER BY code='otro',label")).rows,
   items:works.map(w=>({work_id:w.work_id,work_revision:w.work_revision,position:w.position,name:w.display_name,description:w.description,requested_due_date:w.requested_due_date,committed_due_date:w.committed_due_date,retired:Boolean(w.retired_at),
    can_retire:!closed&&!adapterMissing&&!w.retired_at&&activeCount>1&&!units.some(u=>u.work_id===w.work_id),
    can_restore:!closed&&!adapterMissing&&Boolean(w.retired_at)&&units.length===0&&w.last_change==='retiro_trabajo'})),
   retire_reasons:await reasons('motivos_cancelacion'),restore_reasons:await reasons('motivos_correccion_estado')};
 });
}
