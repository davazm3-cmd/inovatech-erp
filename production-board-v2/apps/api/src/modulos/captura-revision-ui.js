import{uuid,parse}from'../contracts.js';import{z}from'zod';import{readRoute,requireAny,labToday}from'../comun.js';import{ApiError}from'../security.js';import{customerContext}from'../customer-access.js';import{leerOrdenCaptura}from'../dominio/captura-ordenes.js';import{cargarCatalogoOdontograma}from'../dominio/captura-odontograma.js';import{proponerFechasCaptura}from'../dominio/captura-fechas.js';
export async function registrar({app,pool,config}){
 const read=readRoute(app,pool,config);
 read('/api/v1/captura/ordenes/:id/revision',['ordenes.revisar'],async(c,req,auth)=>{
  requireAny(auth,'ordenes.revisar');const id=parse(z.strictObject({id:uuid}),req.params).id,contextId=parse(uuid,req.headers['x-order-context']);const resolved=await customerContext(c,auth,contextId);
  if(resolved.context.kind!=='lab_staff'||!resolved.context.permissions.includes('orders.read'))throw new ApiError(403,'NO_AUTORIZADO');
  const order=await leerOrdenCaptura(c,config,auth,id,contextId),today=await labToday(c,config);
  const quote=(await c.query(`SELECT a.current_quote_revision::text AS revision,coalesce(q.missing_count,0) AS missing_count,coalesce(q.total IS NOT NULL AND q.missing_count=0,false)AS complete,CASE WHEN q.quote_revision IS NULL THEN false ELSE public.captura_cotizacion_vigente(a.laboratory_id,a.order_id,q.quote_revision)END AS fresh FROM order_admin a LEFT JOIN order_quotes q ON(q.laboratory_id,q.order_id,q.quote_revision)=(a.laboratory_id,a.order_id,a.current_quote_revision)WHERE a.laboratory_id=$1 AND a.order_id=$2`,[config.labId,id])).rows[0];
  const dateReasons=(await c.query("SELECT code,label FROM capture_system_reasons WHERE kind='fecha_compromiso' ORDER BY code")).rows,sites=(await c.query('SELECT id,display_name,active FROM sites WHERE laboratory_id=$1 AND active ORDER BY display_name,id',[config.labId])).rows;
  let proposals=[],constraints=[];
  if(!order.header.received_at)proposals=order.works.map(w=>({work_id:w.work_id,proposed_due_date:null}));
  else try{
   const clinical={dentition:order.header.dentition,tooth_states:order.tooth_states,works:order.works.map(w=>({id:w.work_id,revision:w.work_revision,catalog_item_id:w.catalog_item_id,catalog_item_version:w.catalog_item_version,lines:w.lines}))};
   const catalog=await cargarCatalogoOdontograma(c,config,clinical),trabajos=[];
   for(const work of order.works){const conceptos=[];for(const line of work.lines)for(const[id,version]of[[line.catalog_item_id,line.catalog_item_version],...(line.material_item_id?[[line.material_item_id,line.material_item_version]]:[])]){
    const meta=catalog.get(`${id}/${version}`);let businessDays=meta?.business_days??null;
    if(meta?.charge_unit==='celda'){const cell=(await c.query('SELECT active,business_days FROM removable_size_cells WHERE laboratory_id=$1 AND item_id=$2 AND version=$3 AND extension=$4 AND from_pieces=$5',[config.labId,id,version,line.cell_extension,line.cell_from_pieces])).rows[0];if(!cell?.active)throw new ApiError(409,'CELDA_INACTIVA');businessDays=cell.business_days;}
    conceptos.push({item_id:id,item_version:version,business_days:businessDays,item_name:meta?.display_name??null});
   }trabajos.push({id:work.work_id,conceptos});}
   proposals=await proponerFechasCaptura(c,config,{received_at:order.header.received_at,trabajos});
  }catch(e){if(!(e instanceof ApiError)||![409,422].includes(e.status))throw e;constraints.push({code:e.code,message:e.message});}
  return{order,context_id:contextId,quote:{revision:quote.revision,complete:quote.complete,fresh:quote.fresh,missing_count:quote.missing_count},laboratory_today:today,sites,date_reasons:dateReasons,date_proposals:proposals,constraints};
 });
}
