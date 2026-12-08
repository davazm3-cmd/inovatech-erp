import{uuid,parse}from'../contracts.js';import{z}from'zod';import{readRoute,requireAny,labToday,labScope,cursorFor,cursorParam,limitParam,page,atText}from'../comun.js';import{faltantesAceptacionCaptura}from'../dominio/captura-revision.js';import{ApiError}from'../security.js';import{customerContext}from'../customer-access.js';import{leerOrdenCaptura}from'../dominio/captura-ordenes.js';import{cargarCatalogoOdontograma}from'../dominio/captura-odontograma.js';import{proponerFechasCaptura}from'../dominio/captura-fechas.js';
// Un solo WHERE para la lista y el conteo (David, 2026-12-08): $1 laboratorio, $2 cliente del contexto, $3 cliente, $4 dentista, $5 canal, $6-$7 enviado, $8-$9 deseada, $10 zona horaria.
const BANDEJA_DESDE=`
   FROM orders o JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)
   JOIN order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
   JOIN customers cu ON(cu.laboratory_id,cu.id)=(o.laboratory_id,o.customer_id)
   LEFT JOIN dentists d ON(d.laboratory_id,d.id)=(h.laboratory_id,h.requesting_dentist_id)
   LEFT JOIN users u ON(u.laboratory_id,u.id)=(o.laboratory_id,o.submitted_by)
   LEFT JOIN LATERAL(SELECT count(*)::int AS works_count,min(coalesce(v.requested_due_date,h.requested_due_date)) AS desired_date,
     (SELECT coalesce(json_agg(json_build_object('type',g.category,'count',g.n)ORDER BY g.category),'[]'::json) FROM(SELECT i2.category,count(*)::int AS n FROM works w2
       JOIN work_versions v2 ON(v2.laboratory_id,v2.work_id,v2.work_revision)=(w2.laboratory_id,w2.id,w2.work_revision) JOIN catalog_items i2 ON(i2.laboratory_id,i2.id)=(v2.laboratory_id,v2.catalog_item_id)
       WHERE w2.laboratory_id=o.laboratory_id AND w2.order_id=o.id GROUP BY i2.category)g) AS work_types
     FROM works w JOIN work_versions v ON(v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision) WHERE w.laboratory_id=o.laboratory_id AND w.order_id=o.id)t ON true
   WHERE o.laboratory_id=$1 AND o.capture_schema='captura-v1' AND o.submitted_at IS NOT NULL AND a.review_status='en_revision'
    AND a.approved_at IS NULL AND a.cancelled_at IS NULL AND a.delivered_at IS NULL AND a.discarded_at IS NULL
    AND($2::uuid IS NULL OR o.customer_id=$2::uuid)
    AND($3::text IS NULL OR position(lower($3::text) IN lower(cu.display_name))>0)
    AND($4::text IS NULL OR position(lower($4::text) IN lower(coalesce(d.display_name,'')))>0)
    AND($5::text IS NULL OR lower(coalesce(h.origin_channel,''))=lower($5::text))
    AND($6::date IS NULL OR(o.submitted_at AT TIME ZONE $10::text)::date>=$6::date)
    AND($7::date IS NULL OR(o.submitted_at AT TIME ZONE $10::text)::date<=$7::date)
    AND($8::date IS NULL OR t.desired_date>=$8::date)
    AND($9::date IS NULL OR t.desired_date<=$9::date)
`;
const parametrosBandeja=(config,ctx,q)=>[config.labId,ctx.customer_id??null,q.cliente??null,q.dentista??null,q.canal??null,q.enviado_desde??null,q.enviado_hasta??null,q.deseada_desde??null,q.deseada_hasta??null,config.laboratoryTimezone];
export async function registrar({app,pool,config}){
 const read=readRoute(app,pool,config);
 read('/api/v1/captura/ordenes/:id/revision',['ordenes.revisar'],async(c,req,auth)=>{
  requireAny(auth,'ordenes.revisar');const id=parse(z.strictObject({id:uuid}),req.params).id,contextId=parse(uuid,req.headers['x-order-context']);const resolved=await customerContext(c,auth,contextId);
  if(resolved.context.kind!=='lab_staff'||!resolved.context.permissions.includes('orders.read'))throw new ApiError(403,'NO_AUTORIZADO');
  const order=await leerOrdenCaptura(c,config,auth,id,contextId),today=await labToday(c,config);
  const quote=(await c.query(`SELECT a.current_quote_revision::text AS revision,coalesce(q.missing_count,0) AS missing_count,coalesce(q.total IS NOT NULL AND q.missing_count=0,false)AS complete,CASE WHEN q.quote_revision IS NULL THEN false ELSE public.captura_cotizacion_vigente(a.laboratory_id,a.order_id,q.quote_revision)END AS fresh FROM order_admin a LEFT JOIN order_quotes q ON(q.laboratory_id,q.order_id,q.quote_revision)=(a.laboratory_id,a.order_id,a.current_quote_revision)WHERE a.laboratory_id=$1 AND a.order_id=$2`,[config.labId,id])).rows[0];
  const dateReasons=(await c.query("SELECT code,label FROM capture_system_reasons WHERE kind='fecha_compromiso' ORDER BY code='otro',label")).rows,sites=(await c.query('SELECT id,display_name,active FROM sites WHERE laboratory_id=$1 AND active ORDER BY display_name,id',[config.labId])).rows;
  let proposals=[],constraints=[];
  if(!order.header.received_at)proposals=order.works.map(w=>({work_id:w.work_id,proposed_due_date:null,aviso:'Falta registrar la recepción'}));
  else try{
   const clinical={dentition:order.header.dentition,tooth_states:order.tooth_states,works:order.works.map(w=>({id:w.work_id,revision:w.work_revision,catalog_item_id:w.catalog_item_id,catalog_item_version:w.catalog_item_version,lines:w.lines}))};
   const catalog=await cargarCatalogoOdontograma(c,config,clinical),trabajos=[];
   for(const work of order.works){const conceptos=[];for(const line of work.lines)for(const[id,version]of[[line.catalog_item_id,line.catalog_item_version],...(line.material_item_id?[[line.material_item_id,line.material_item_version]]:[])]){
    const meta=catalog.get(`${id}/${version}`);let businessDays=meta?.business_days??null;
    if(meta?.charge_unit==='celda'){const cell=(await c.query('SELECT active,business_days FROM removable_size_cells WHERE laboratory_id=$1 AND item_id=$2 AND version=$3 AND extension=$4 AND from_pieces=$5',[config.labId,id,version,line.cell_extension,line.cell_from_pieces])).rows[0];if(!cell?.active)throw new ApiError(409,'CELDA_INACTIVA');businessDays=cell.business_days;}
    conceptos.push({item_id:id,item_version:version,business_days:businessDays,item_name:meta?.display_name??null});
   }trabajos.push({id:work.work_id,tipo:work.category,conceptos});}
   proposals=await proponerFechasCaptura(c,config,{received_at:order.header.received_at,trabajos});
  }catch(e){if(!(e instanceof ApiError)||![409,422].includes(e.status))throw e;constraints.push({code:e.code,message:e.message});}
  // R-164/R-168: la misma lista que usa la aceptación (sin duplicar reglas); solo aplica a una orden que aún espera aceptación.
  const pendiente=order.cycle.review_status==='en_revision'&&!order.cycle.approved_at&&!order.cycle.cancelled_at&&!order.cycle.delivered_at;
  const missing=pendiente?await faltantesAceptacionCaptura(c,config,auth,{dto:order,contextId,quoteRevision:quote.revision}):[];
  // R-102/R-20: precios y situación comercial solo con economía del laboratorio.
  const economy=Boolean(labScope(auth,'ordenes.economia')||labScope(auth,'finanzas.leer'));let economia=null;
  if(economy){
   const lines=(await c.query("SELECT work_id,line_no,display_name,price_status,price_origin,work_line_key,line_kind,price_key FROM order_price_lines WHERE laboratory_id=$1 AND order_id=$2 AND quote_revision=$3 ORDER BY line_no",[config.labId,id,quote.revision])).rows;
   const customer=(await c.query('SELECT status FROM customer_profiles WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,order.customer_id])).rows[0]??null;
   const states=(await c.query("SELECT v.payload FROM settings_current s JOIN settings_versions v ON(v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision) WHERE s.laboratory_id=$1 AND s.scope='clientes.estados'",[config.labId])).rows[0]?.payload??null;
   const entry=customer&&states?states[customer.status]??null:null;
   economia={price_lines:lines,commercial_status:customer?.status??null,commercial_blocks_acceptance:entry?Boolean(entry.bloquea_aprobacion):null};
  }
  return{order,context_id:contextId,quote:{revision:quote.revision,complete:quote.complete,fresh:quote.fresh,missing_count:quote.missing_count},missing,economy:economia,laboratory_today:today,sites,date_reasons:dateReasons,date_proposals:proposals,constraints};
 });
 // R-164: bandeja «Por aceptar»: pedidos enviados que esperan aceptación; nunca borradores ni pedidos en espera de aprobación clínica.
 read('/api/v1/captura/bandeja/por-aceptar',['ordenes.revisar'],async(c,req,auth)=>{
  requireAny(auth,'ordenes.revisar');
  const texto=z.string().trim().min(1).max(80).optional(),fechaF=z.iso.date().optional();
  // §10.21 (decisión de David, 2026-10-21): filtros por cliente, dentista, canal y fecha; se suman al cliente del contexto y se validan aquí.
  const q=parse(z.strictObject({limit:limitParam(50,20),cursor:cursorParam,cliente:texto,dentista:texto,canal:texto,
   enviado_desde:fechaF,enviado_hasta:fechaF,deseada_desde:fechaF,deseada_hasta:fechaF}).refine(f=>!(f.enviado_desde&&f.enviado_hasta&&f.enviado_desde>f.enviado_hasta)&&!(f.deseada_desde&&f.deseada_hasta&&f.deseada_desde>f.deseada_hasta),'rango de fechas invertido'),req.query),contextId=parse(uuid,req.headers['x-order-context']);
  const resolved=await customerContext(c,auth,contextId);
  if(resolved.context.kind!=='lab_staff'||!resolved.context.permissions.includes('orders.read'))throw new ApiError(403,'NO_AUTORIZADO');
  // El paciente sale en la fila: solo a quien ya puede leer órdenes (el nombre se ve en pantalla; L22/AUD-24 solo limita exportar listados).
  if(!labScope(auth,'ordenes.leer'))throw new ApiError(403,'NO_AUTORIZADO');
  const codec=cursorFor({route:'captura.bandeja.por-aceptar'}),after=codec.decode(q.cursor,[/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d{1,6})?\+00$/,/^[0-9a-f-]{36}$/]);
  const rows=(await c.query(`SELECT o.id AS order_id,a.folio,cu.display_name AS customer_name,d.display_name AS dentist_name,h.origin_channel,u.display_name AS submitted_by_name,
    ${atText('o.submitted_at')} AS sent_at,${atText('o.submitted_at')} AS sent_key,
    h.patient_reference AS patient_name,t.works_count,t.work_types,t.desired_date::text AS desired_date
   ${BANDEJA_DESDE}
    AND($11::timestamptz IS NULL OR(o.submitted_at,o.id)>($11::timestamptz,$12::uuid))
   ORDER BY o.submitted_at,o.id LIMIT $13`,[...parametrosBandeja(config,resolved.context,q),after?.[0]??null,after?.[1]??null,q.limit+1])).rows;
  // Total exacto de la bandeja (solo en la primera página): mismo filtro, sin cursor ni límite.
  const total=q.cursor?null:(await c.query(`SELECT count(*)::int AS n ${BANDEJA_DESDE}`,parametrosBandeja(config,resolved.context,q))).rows[0].n;
  const shown=rows.slice(0,q.limit);
  for(const r of shown){
   const order=await leerOrdenCaptura(c,config,auth,r.order_id,contextId);
   const rev=(await c.query('SELECT current_quote_revision::text AS revision FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,r.order_id])).rows[0].revision;
   const missing=await faltantesAceptacionCaptura(c,config,auth,{dto:order,contextId,quoteRevision:rev});
   r.missing_count=missing.length;r.has_missing=missing.length>0;
  }
  return{...page(rows,q.limit,codec,r=>[r.sent_key,r.order_id],['sent_key']),total};
 });
}
