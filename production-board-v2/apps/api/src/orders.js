import {randomUUID} from 'node:crypto';
import {ApiError,authFor,allowed,requirePermission,readScope} from './security.js';
import {parse,orderBody,customerOrderBody,uuid,pageQuery} from './contracts.js';
import {storedOrderProjection,operationReceipt} from './order-projections.js';
import {authorizeNewCustomerOrder,authorizeStoredOperation,customerContext,customerReadScope,customerScopeSql,requireCustomerRead} from './customer-access.js';
import {authorizeOrder,authorizeClinicalDetails} from './order-access.js';
import {commandRunner} from './commands.js';
import {demandSnapshot} from './inventory.js';

export function registerOrders(app,pool,config,{afterWork}={}) {
 const runCommand=commandRunner(pool,config);
 app.post('/api/v1/orders',(req,reply)=>{
  const v2=req.body?.contract_version!==undefined;
  const body=parse(v2?customerOrderBody:orderBody,req.body), key=parse(uuid,req.headers['idempotency-key']);
  if(v2 && req.headers['x-order-context'] && req.headers['x-order-context']!==body.context_id) throw new ApiError(403,'NO_AUTORIZADO');
  return runCommand({req,reply,name:'enviarOrden',key,body,receipt:operationReceipt,
   record:v2?{requesting_dentist_id:body.header.requesting_dentist_id,contract_version:2,customer_id:body.customer_id,context_id:body.context_id}
    :{requesting_dentist_id:body.header.requesting_dentist_id},
   authorize:async({client,auth,operation,lock})=>{
    if(operation) {
     // Existing key is interpreted using its ORIGINAL contract, never today's body.
     if(operation.contract_version===2) await authorizeStoredOperation(client,auth,operation,{lock});
     else if(!allowed(auth,'ordenes.crear',operation.requesting_dentist_id)) throw new ApiError(403,'NO_AUTORIZADO');
    } else if(v2) await authorizeNewCustomerOrder(client,auth,body,{lock});
    else {
     // Creation does not need an existing order/read permission.
     requirePermission(auth,'ordenes.crear');
     if(!config.allowLegacyCreation) throw new ApiError(400,'CONTRATO_CLIENTE_REQUERIDO');
    }
    const dentist=operation?.requesting_dentist_id??body.header.requesting_dentist_id;
    if(!(await client.query(`SELECT id FROM dentists WHERE laboratory_id=$1 AND id=$2 AND active ${lock?'FOR SHARE':''}`,[config.labId,dentist])).rowCount) throw new ApiError(403,'NO_AUTORIZADO');
   },
   execute:async({client:c,auth,key})=>{
    for(const work of body.works) {
     const item=(await c.query(`SELECT i.category,i.current_version,v.* FROM catalog_items i JOIN catalog_item_versions v
      ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version)
      WHERE i.laboratory_id=$1 AND i.id=$2 FOR SHARE OF i,v`,[config.labId,work.catalog_item_id])).rows[0];
     if(!item) throw new ApiError(422,'DATOS_INVALIDOS','Variante inexistente.');
     if(item.current_version!==work.catalog_item_version) throw new ApiError(409,'CATALOGO_CAMBIO');
     if(!item.enabled||!item.synthetic||item.category!==work.category||item.unit!==work.unit||item.details_schema_version!==work.details_schema_version) throw new ApiError(422,'DATOS_INVALIDOS','Variante, unidad o schema incompatible.');
    }
    const orderId=randomUUID(),h=body.header;
    if(v2) await c.query('INSERT INTO orders(laboratory_id,id,captured_by,submitted_by,contract_version,customer_id,capture_context_id) VALUES($1,$2,$3,$3,2,$4,$5)',[config.labId,orderId,auth.user_id,body.customer_id,body.context_id]);
    else await c.query('INSERT INTO orders(laboratory_id,id,captured_by,submitted_by) VALUES($1,$2,$3,$3)',[config.labId,orderId,auth.user_id]);
    await c.query(`INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,patient_reference,requesting_dentist_id,
     origin_channel,origin_reference,received_at,requested_due_date,instructions) VALUES($1,$2,1,$3,$4,$5,$6,$7,$8,$9)`,
     [config.labId,orderId,h.patient_reference,h.requesting_dentist_id,h.origin_channel,h.origin_reference,h.received_at,h.requested_due_date,h.instructions]);
    const works=[];
    for(let i=0;i<body.works.length;i++) {
     const w=body.works[i],id=randomUUID();
     await c.query('INSERT INTO works(laboratory_id,id,order_id,position) VALUES($1,$2,$3,$4)',[config.labId,id,orderId,i+1]);
     await c.query(`INSERT INTO work_versions(laboratory_id,work_id,work_revision,catalog_item_id,catalog_item_version,description,quantity,unit,instructions,details_schema_version,details)
      VALUES($1,$2,1,$3,$4,$5,$6,$7,$8,$9,$10)`,[config.labId,id,w.catalog_item_id,w.catalog_item_version,w.description,w.quantity,w.unit,w.instructions,w.details_schema_version,w.details]);
     await c.query("INSERT INTO work_assignments VALUES($1,$2,1,'pendiente','CATALOGO_SINTETICO_SIN_RUTA_OPERATIVA')",[config.labId,id]);
     works.push({client_work_key:w.client_work_key,work_id:id,work_revision:'1',category:w.category,catalog_item_id:w.catalog_item_id,catalog_item_version:w.catalog_item_version,quantity:w.quantity});
     // Test seam supplied only to an in-process test instance; no HTTP/environment fault switch.
     if(afterWork) await afterWork({index:i,orderId,client:c});
    }
    // Demanda congelada en el evento (schema 2): el inventario reacciona a esta instantánea,
    // nunca a la receta que esté vigente cuando se procese.
    const demand=await demandSnapshot(c,config,works);
    await c.query("INSERT INTO business_events(laboratory_id,id,order_id,actor_id,operation_id,type,revision,schema_version,content) VALUES($1,$2,$3,$4,$5,'orden_enviada',1,'2',$6)",[config.labId,randomUUID(),orderId,auth.user_id,key,{work_ids:works.map(w=>w.work_id),demand,warehouse_id:config.defaultWarehouseId??null,synthetic:true,...(v2?{contract_version:'2',customer_id:body.customer_id,context_id:body.context_id}: {})}]);
    return {status:201,result:{operation_id:key,order_id:orderId,revision:'1',header_revision:'1',works:works.map(w=>({client_work_key:w.client_work_key,work_id:w.work_id,work_revision:w.work_revision}))},reference:orderId};
   },
  });
 });
 app.get('/api/v1/operations/:operationId',async(req,reply)=>{
  const key=parse(uuid,req.params.operationId),auth=await authFor(pool,config,req.cookies.innovatech_session);
  const row=(await pool.query('SELECT * FROM operations WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3',[config.labId,auth.user_id,key])).rows[0];
  if(!row) {
   if(req.headers['x-order-context']) {
    const {context}=await customerContext(pool,auth,parse(uuid,req.headers['x-order-context']));
    if(!context.permissions.includes('orders.create')) throw new ApiError(403,'NO_AUTORIZADO');
   } else requirePermission(auth,'ordenes.crear');
   return reply.code(202).send({status:'unknown',code:'DESCONOCIDA_O_EN_CURSO'});
  }
  if(row.contract_version===2) await authorizeStoredOperation(pool,auth,row,{selected:req.headers['x-order-context']});
  else if(!allowed(auth,'ordenes.crear',row.requesting_dentist_id)) throw new ApiError(403,'NO_AUTORIZADO');
  const dentist=await pool.query('SELECT 1 FROM dentists WHERE laboratory_id=$1 AND id=$2 AND active',[config.labId,row.requesting_dentist_id]);
  if(!dentist.rowCount) throw new ApiError(403,'NO_AUTORIZADO');
  return {status:row.status,http_status:row.http_status,result:operationReceipt(row.result)};
 });
 app.get('/api/v1/orders',async(req)=>{
  const query=parse(pageQuery,req.query),auth=await authFor(pool,config,req.cookies.innovatech_session);
  if(req.headers['x-order-context']) {
   const resolved=await customerContext(pool,auth,parse(uuid,req.headers['x-order-context']));
   const rows=(await pool.query(`SELECT o.*,c.kind AS customer_kind,h.patient_reference,h.requesting_dentist_id FROM orders o
    JOIN customers c ON (c.laboratory_id,c.id)=(o.laboratory_id,o.customer_id)
    JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
    WHERE o.laboratory_id=$1 AND ${customerScopeSql}
    AND ($6::uuid IS NULL OR o.id>$6) AND h.patient_reference ILIKE $7 ORDER BY o.id LIMIT $8`,
    [config.labId,...customerReadScope(resolved),query.cursor||null,`%${query.q}%`,query.limit+1])).rows;
   const page=rows.slice(0,query.limit);
   return {items:page.map(r=>({order_id:r.id,submitted_at:r.submitted_at,customer:{id:r.customer_id,kind:r.customer_kind},header:{patient_reference:r.patient_reference,requesting_dentist_id:r.requesting_dentist_id},aggregate_state:'en_revision'})),next_cursor:rows.length>query.limit?page.at(-1).id:null};
  }
  requirePermission(auth,'ordenes.leer');const scope=readScope(auth,'ordenes.leer');
  const rows=(await pool.query(`SELECT o.id AS order_id,o.submitted_at,h.patient_reference,h.requesting_dentist_id FROM orders o
   JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
   WHERE o.laboratory_id=$1 AND o.contract_version=1 AND ($2::boolean OR h.requesting_dentist_id=ANY($3::uuid[]))
   AND ($4::uuid IS NULL OR o.id>$4) AND h.patient_reference ILIKE $5 ORDER BY o.id LIMIT $6`,
   [config.labId,scope.all,scope.dentists,query.cursor||null,`%${query.q}%`,query.limit+1])).rows;
  const more=rows.length>query.limit;const page=rows.slice(0,query.limit);
  return {items:page.map(r=>({order_id:r.order_id,submitted_at:r.submitted_at,header:{patient_reference:r.patient_reference,requesting_dentist_id:r.requesting_dentist_id},aggregate_state:'en_revision'})),next_cursor:more?page.at(-1).order_id:null};
 });
 app.get('/api/v1/orders/:id',async(req)=>{
  const id=parse(uuid,req.params.id),c=await pool.connect();
  try {
   await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
   const auth=await authFor(c,config,req.cookies.innovatech_session);
   const resolved=req.headers['x-order-context']?await customerContext(c,auth,parse(uuid,req.headers['x-order-context'])):null;
   if(!resolved) requirePermission(auth,'ordenes.leer');
   const scope=readScope(auth,'ordenes.leer');
   const order=(await c.query(`SELECT o.*,cu.kind AS customer_kind,to_jsonb(h)-'laboratory_id'-'order_id'-'header_revision' AS header FROM orders o
    LEFT JOIN customers cu ON (cu.laboratory_id,cu.id)=(o.laboratory_id,o.customer_id)
    JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
    WHERE o.laboratory_id=$1 AND o.id=$2 AND (($5::boolean AND o.contract_version=2) OR (NOT $5::boolean AND o.contract_version=1 AND ($3::boolean OR h.requesting_dentist_id=ANY($4::uuid[]))))`,[config.labId,id,scope.all,scope.dentists,!!resolved])).rows[0];
   if(!order) throw new ApiError(404,'NO_ENCONTRADO');
   const model=resolved?requireCustomerRead(resolved,order):null;
   const works=(await c.query(`SELECT w.id AS work_id,w.position,w.work_revision,v.catalog_item_id,v.catalog_item_version,
    i.category,v.description,v.quantity::text,v.unit,v.instructions,v.details_schema_version,v.details FROM works w
    JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
    JOIN catalog_items i ON (i.laboratory_id,i.id)=(v.laboratory_id,v.catalog_item_id)
    WHERE w.laboratory_id=$1 AND w.order_id=$2 AND w.retired_at IS NULL ORDER BY w.position`,[config.labId,id])).rows;
   // O-2: la autorización clínica se evalúa con el contexto resuelto y la cabecera vigente, en esta misma transacción.
   const result=storedOrderProjection(auth,order,works,resolved,resolved?authorizeClinicalDetails(resolved.context,model):null);
   if(resolved) result.commercial_access={authorized:authorizeOrder(resolved.context,'orders.economy.read',model).allowed,content_status:'not_implemented'};
   await c.query('COMMIT');
   return result;
  } catch(e) {await c.query('ROLLBACK');throw e;} finally {c.release();}
 });
}
