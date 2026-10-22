import {cargarEsperaClinica,exigirAccesoEsperaClinica,ESPERA_CLINICA_SQL,SOLICITANTE_ESPERA_SQL} from './dominio/captura-espera-clinica.js';
import {randomUUID} from 'node:crypto';
import {ApiError,authFor} from './security.js';
import {parse,customerOrderBody,uuid,pageQuery,validarCantidadTrabajo} from './contracts.js';
import {preautorizar} from './comun.js';
import {storedOrderProjection,operationReceipt} from './order-projections.js';
import {authorizeNewCustomerOrder,authorizeStoredOperation,customerContext,customerReadScope,customerScopeSql,requireCustomerRead} from './customer-access.js';
import {authorizeOrder,authorizeClinicalDetails} from './order-access.js';
import {commandRunner} from './commands.js';
import {demandSnapshot} from './inventory.js';
import {avisarMaterialPorFaltar,fechaLaboratorio} from './dominio/inventarios.js';
import {almacenPredeterminado} from './almacen.js';
import {exigirCatalogoDentalPermitido} from './dental-contract.js';
import {ESTADO_GENERAL_SQL,UNIDADES_LATERAL,validarFechasCabecera} from './dominio/ordenes.js';
import {estadoParaClinica} from './dominio/crm.js';

// Las rutas de captura son del contrato 2: siempre con el contexto de captura elegido (cabecera X-Order-Context).
export function contextoRequerido(req) {
 if(!req.headers['x-order-context']) throw new ApiError(400,'CONTEXTO_REQUERIDO','Elige el contexto de captura (cliente).');
 return parse(uuid,req.headers['x-order-context']);
}

export function registerOrders(app,pool,config,{afterWork}={}) {
 const runCommand=commandRunner(pool,config);
 app.post('/api/v1/orders',async(req,reply)=>{
  await preautorizar(pool,config,req);
  // Toda alta es del contrato 2 (cliente responsable y contexto de captura); el alta sin cliente se retiró.
  if(req.body?.contract_version===undefined) throw new ApiError(400,'CONTRATO_CLIENTE_REQUERIDO','El alta exige el contrato 2: cliente y contexto de captura.');
  const body=parse(customerOrderBody,req.body), key=parse(uuid,req.headers['idempotency-key']);
  if(req.headers['x-order-context'] && req.headers['x-order-context']!==body.context_id) throw new ApiError(403,'NO_AUTORIZADO');
  return runCommand({req,reply,name:'enviarOrden',key,body,receipt:operationReceipt,
   record:{requesting_dentist_id:body.header.requesting_dentist_id,contract_version:2,customer_id:body.customer_id,context_id:body.context_id},
   authorize:async({client,auth,operation,lock})=>{
    if(operation) {
     // Una clave existente solo se reproduce si es un alta de orden del contrato 2; cualquier otra es otra operación
     // (operations.contract_version vale 1 por omisión para los demás comandos).
     if(operation.command!=='enviarOrden'||operation.contract_version!==2) throw new ApiError(409,'OPERACION_REUTILIZADA');
     await authorizeStoredOperation(client,auth,operation,{lock});
    } else await authorizeNewCustomerOrder(client,auth,body,{lock});
    const dentist=operation?.requesting_dentist_id??body.header.requesting_dentist_id;
    if(!(await client.query(`SELECT id FROM dentists WHERE laboratory_id=$1 AND id=$2 AND active ${lock?'FOR SHARE':''}`,[config.labId,dentist])).rowCount) throw new ApiError(403,'NO_AUTORIZADO');
   },
   execute:async({client:c,auth,key})=>{
    const authority=await authorizeNewCustomerOrder(c,auth,body,{lock:true});
    // AUD-01: escala y rango de la cantidad, después de autorizar (rechazo terminal 422; contracts.js).
    body.works.forEach((work,i)=>validarCantidadTrabajo(work.quantity,`trabajo ${i+1}`));
    // FUN-12 (H-23): fuera de desarrollo no se guardan datos dentales del catálogo de prueba (dental-contract.js).
    exigirCatalogoDentalPermitido(config,body.works);
    // H-92 (SPEC R-123): la fecha de recepción la registra el laboratorio; desde el contexto de un dentista o de una clínica no se
    // admite (en un pedido del portal nace vacía). V-050 y V-051: la deseada no es anterior a hoy ni la de recepción posterior a hoy,
    // en la zona del laboratorio. Después de autorizar: rechazo terminal 422, como la cantidad.
    if(body.header.received_at!==null) {
     const tipo=(await c.query('SELECT kind FROM order_contexts WHERE laboratory_id=$1 AND user_id=$2 AND id=$3',[config.labId,auth.user_id,body.context_id])).rows[0]?.kind;
     if(tipo!=='lab_staff') throw new ApiError(422,'CAMPO_NO_PERMITIDO','La fecha de recepción la registra el laboratorio.');
    }
    await validarFechasCabecera(c,config,{requestedDueDate:body.header.requested_due_date,receivedAt:body.header.received_at});
    for(const work of body.works) {
     const item=(await c.query(`SELECT i.category,i.current_version,v.* FROM catalog_items i JOIN catalog_item_versions v
      ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version)
      WHERE i.laboratory_id=$1 AND i.id=$2 FOR SHARE OF i,v`,[config.labId,work.catalog_item_id])).rows[0];
     if(!item) throw new ApiError(422,'DATOS_INVALIDOS','Variante inexistente.');
     if(item.current_version!==work.catalog_item_version) throw new ApiError(409,'CATALOGO_CAMBIO');
     if(!item.enabled||item.category!==work.category||item.unit!==work.unit||item.details_schema_version!==work.details_schema_version) throw new ApiError(422,'DATOS_INVALIDOS','Variante, unidad o schema incompatible.');
    }
    const orderId=randomUUID(),h=body.header;
    await c.query('INSERT INTO orders(laboratory_id,id,captured_by,submitted_by,contract_version,customer_id,capture_context_id) VALUES($1,$2,$3,$3,2,$4,$5)',[config.labId,orderId,auth.user_id,body.customer_id,body.context_id]);
    await c.query(`INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,patient_reference,requesting_dentist_id,
     origin_channel,origin_reference,received_at,requested_due_date,instructions,customer_branch_id) VALUES($1,$2,1,$3,$4,$5,$6,$7,$8,$9,$10)`,
     [config.labId,orderId,h.patient_reference,h.requesting_dentist_id,h.origin_channel,h.origin_reference,h.received_at,h.requested_due_date,h.instructions,authority.customer_branch_id]);
    const works=[];
    for(let i=0;i<body.works.length;i++) {
     const w=body.works[i],id=randomUUID();
     await c.query('INSERT INTO works(laboratory_id,id,order_id,position) VALUES($1,$2,$3,$4)',[config.labId,id,orderId,i+1]);
     await c.query(`INSERT INTO work_versions(laboratory_id,work_id,work_revision,catalog_item_id,catalog_item_version,description,quantity,unit,instructions,details_schema_version,details)
      VALUES($1,$2,1,$3,$4,$5,$6,$7,$8,$9,$10)`,[config.labId,id,w.catalog_item_id,w.catalog_item_version,w.description,w.quantity,w.unit,w.instructions,w.details_schema_version,w.details]);
     await c.query("INSERT INTO work_assignments VALUES($1,$2,1,'pendiente','RUTA_OPERATIVA_PENDIENTE')",[config.labId,id]);
     works.push({client_work_key:w.client_work_key,work_id:id,work_revision:'1',category:w.category,catalog_item_id:w.catalog_item_id,catalog_item_version:w.catalog_item_version,quantity:w.quantity});
     // Test seam supplied only to an in-process test instance; no HTTP/environment fault switch.
     if(afterWork) await afterWork({index:i,orderId,client:c});
    }
    // Demanda congelada en el evento (schema 2): el inventario reacciona a esta instantánea,
    // nunca a la receta que esté vigente cuando se procese.
    const demand=await demandSnapshot(c,config,works);
    await c.query("INSERT INTO business_events(laboratory_id,id,order_id,actor_id,operation_id,type,revision,schema_version,content) VALUES($1,$2,$3,$4,$5,'orden_enviada',1,'2',$6)",[config.labId,randomUUID(),orderId,auth.user_id,key,{work_ids:works.map(w=>w.work_id),demand,warehouse_id:await almacenPredeterminado(c,config,{requerido:true}),contract_version:'2',customer_id:body.customer_id,context_id:body.context_id}]);
    // Paso 5: la demanda vigente ya existe (disparador del evento); se avisa a Surtido si el material no alcanza.
    await avisarMaterialPorFaltar(c,config,demand.flatMap(d=>d.lines),await fechaLaboratorio(c,config));
    return {status:201,result:{operation_id:key,order_id:orderId,revision:'1',header_revision:'1',works:works.map(w=>({client_work_key:w.client_work_key,work_id:w.work_id,work_revision:w.work_revision}))},reference:orderId};
   },
  });
 });
 app.get('/api/v1/operations/:operationId',async(req,reply)=>{
  const key=parse(uuid,req.params.operationId),auth=await authFor(pool,config,req.cookies.innovatech_session);
  const row=(await pool.query('SELECT * FROM operations WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3',[config.labId,auth.user_id,key])).rows[0];
  const contexto=contextoRequerido(req);
  if(!row) {
   const {context}=await customerContext(pool,auth,contexto);
   if(!context.permissions.includes('orders.create')) throw new ApiError(403,'NO_AUTORIZADO');
   return reply.code(202).send({status:'unknown',code:'DESCONOCIDA_O_EN_CURSO'});
  }
  // Solo el resultado de un alta de orden del contrato 2; la clave de otro comando no se revela por aquí.
  if(row.command!=='enviarOrden'||row.contract_version!==2) throw new ApiError(409,'OPERACION_REUTILIZADA');
  await authorizeStoredOperation(pool,auth,row,{selected:contexto});
  const dentist=await pool.query('SELECT 1 FROM dentists WHERE laboratory_id=$1 AND id=$2 AND active',[config.labId,row.requesting_dentist_id]);
  if(!dentist.rowCount) throw new ApiError(403,'NO_AUTORIZADO');
  return {status:row.status,http_status:row.http_status,result:operationReceipt(row.result)};
 });
 app.get('/api/v1/orders',async(req)=>{
  const query=parse(pageQuery,req.query),auth=await authFor(pool,config,req.cookies.innovatech_session);
  {
   const resolved=await customerContext(pool,auth,contextoRequerido(req));
   // H-34: el estado de cada orden es el del tablero (ESTADO_GENERAL_SQL), con el nombre que ve la clínica. AUD-106 (David,
   // 2026-10-08; R-188): «Devuelta» y «Aceptada» separadas de «En revisión» (estadoParaClinica, con el estado de la revisión).
   const rows=(await pool.query(`SELECT o.*,c.kind AS customer_kind,h.patient_reference,h.requesting_dentist_id,${ESTADO_GENERAL_SQL} AS estado_general,
    oa.review_status,oa.discarded_at,oa.published_at,CASE WHEN ${ESPERA_CLINICA_SQL} THEN NULL ELSE oa.folio END AS folio_lista,d.display_name AS dentist_name FROM orders o
    JOIN customers c ON (c.laboratory_id,c.id)=(o.laboratory_id,o.customer_id)
    JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
    LEFT JOIN dentists d ON (d.laboratory_id,d.id)=(o.laboratory_id,h.requesting_dentist_id)
    JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id)
    ${UNIDADES_LATERAL}
    WHERE o.laboratory_id=$1 AND ${customerScopeSql}
    AND(NOT ${ESPERA_CLINICA_SQL} OR($14::text IN('clinic_admin','clinic_staff','clinic_dentist')AND o.customer_id=$3::uuid AND($14::text='clinic_admin' OR ${SOLICITANTE_ESPERA_SQL}=$13::uuid)))
    AND(o.capture_schema IS DISTINCT FROM 'captura-v1' OR(
     (oa.discarded_at IS NULL OR o.captured_by=$13)
     AND(oa.review_status<>'borrador' OR(${ESPERA_CLINICA_SQL} AND($14::text='clinic_admin' OR ${SOLICITANTE_ESPERA_SQL}=$13::uuid)) OR o.captured_by=$13 OR oa.published_at IS NOT NULL AND(
      $14::text=ANY(ARRAY['lab_staff','lab_admin','technician']) OR c.kind='independent_dentist'
      OR EXISTS(SELECT 1 FROM customer_portal_settings ps WHERE ps.laboratory_id=o.laboratory_id AND ps.customer_id=o.customer_id
       AND ps.capture_confirmed_at IS NOT NULL AND 'ordenes'=ANY(ps.visibility)
       AND($14::text='clinic_admin' OR ps.budget_visibility='todos' OR ps.budget_visibility='designada' AND ps.budget_user_id=$13))))))
    AND ($15::text='todas' OR ($15::text='descartada' AND oa.discarded_at IS NOT NULL) OR ($15::text IN('activa','archivada') AND oa.discarded_at IS NULL))
    AND ($15::text IN('todas','descartada') OR ($15::text='archivada')=coalesce((SELECT ar.action='archivar' FROM order_archive_events ar WHERE(ar.laboratory_id,ar.order_id,ar.user_id)=(o.laboratory_id,o.id,$13::uuid)ORDER BY ar.seq DESC LIMIT 1),false))
    AND ($10::uuid IS NULL OR o.id>$10) AND h.patient_reference ILIKE $11 ORDER BY o.id LIMIT $12`,
    [config.labId,...customerReadScope(resolved),query.cursor||null,`%${query.q}%`,query.limit+1,auth.user_id,resolved.context.kind,query.vista])).rows;
   const page=rows.slice(0,query.limit);
   return {items:page.map(r=>({order_id:r.id,capture_schema:r.capture_schema,submitted_at:r.submitted_at,customer:{id:r.customer_id,kind:r.customer_kind},folio:r.folio_lista,header:{patient_reference:r.patient_reference,requesting_dentist_id:r.requesting_dentist_id},dentist_name:r.dentist_name,aggregate_state:estadoParaClinica(r.estado_general,r.review_status)})),next_cursor:rows.length>query.limit?page.at(-1).id:null};
  }
 });
 app.get('/api/v1/orders/:id',async(req)=>{
  const id=parse(uuid,req.params.id),c=await pool.connect();
  try {
   await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
   const auth=await authFor(c,config,req.cookies.innovatech_session);
   const resolved=await customerContext(c,auth,contextoRequerido(req));
   let order=(await c.query(`SELECT o.*,cu.kind AS customer_kind,to_jsonb(h)-'laboratory_id'-'order_id'-'header_revision' AS header,
    ${ESTADO_GENERAL_SQL} AS estado_general,oa.review_status,oa.discarded_at,oa.published_at FROM orders o
    LEFT JOIN customers cu ON (cu.laboratory_id,cu.id)=(o.laboratory_id,o.customer_id)
    JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
    JOIN order_admin oa ON (oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id)
    ${UNIDADES_LATERAL}
    WHERE o.laboratory_id=$1 AND o.id=$2 AND o.contract_version=2`,[config.labId,id])).rows[0];
   if(!order) throw new ApiError(404,'NO_ENCONTRADO');
   order=await cargarEsperaClinica(c,config,order);exigirAccesoEsperaClinica(order,resolved.context,auth.user_id);if(order.clinic_approval_pending)order.folio=null;
   if(!order.clinic_approval_pending&&order.capture_schema==='captura-v1'&&order.review_status==='borrador'&&order.published_at
    &&!['lab_staff','lab_admin','technician','independent_dentist'].includes(resolved.context.kind)){
    const p=(await c.query('SELECT capture_confirmed_at,visibility,budget_visibility,budget_user_id FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,order.customer_id])).rows[0];
    if(!p?.capture_confirmed_at||!p.visibility?.includes('ordenes'))throw new ApiError(404,'NO_ENCONTRADO');
    if(!(resolved.context.kind==='clinic_admin'||p.budget_visibility==='todos'||p.budget_visibility==='designada'&&p.budget_user_id===auth.user_id))throw new ApiError(403,'NO_AUTORIZADO'); // V-310 (CA-231): como V-003; el texto lo pone el cliente
   }
   const model=requireCustomerRead(resolved,order);
   const works=(await c.query(`SELECT w.id AS work_id,w.position,w.work_revision,v.catalog_item_id,v.catalog_item_version,
    i.category,v.description,v.quantity::text,v.unit,v.instructions,v.details_schema_version,v.details FROM works w
    JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
    JOIN catalog_items i ON (i.laboratory_id,i.id)=(v.laboratory_id,v.catalog_item_id)
    WHERE w.laboratory_id=$1 AND w.order_id=$2 AND w.retired_at IS NULL ORDER BY w.position`,[config.labId,id])).rows;
   // O-2: la autorización clínica se evalúa con el contexto resuelto y la cabecera vigente, en esta misma transacción.
   const result=storedOrderProjection(auth,order,works,resolved,authorizeClinicalDetails(resolved.context,model));
   // AUD-106: la proyección nombra el estado del tablero (estadoExterno); la devuelta se distingue aquí con el estado de la revisión,
   // igual que en la lista y en el portal de Dentistas.
   result.aggregate_state=estadoParaClinica(order.estado_general,order.review_status);
   result.commercial_access={authorized:authorizeOrder(resolved.context,'orders.economy.read',model).allowed,content_status:'not_implemented'};
   await c.query('COMMIT');
   return result;
  } catch(e) {await c.query('ROLLBACK');throw e;} finally {c.release();}
 });
}
