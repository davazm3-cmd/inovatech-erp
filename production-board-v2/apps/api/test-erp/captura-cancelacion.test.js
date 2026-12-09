import test,{before,after}from'node:test';import assert from'node:assert/strict';import{randomUUID}from'node:crypto';import{owner,config,sesion,nuevaApp,cliente,USERS}from'./helpers.js';
let app,http,admin,recepcion,coordinacion,o;
before(async()=>{
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');recepcion=await sesion('recepcion');coordinacion=await sesion('coordinador');
 const lab=config.labId,orderId=randomUUID(),contextId=randomUUID(),customer=(await owner.query("SELECT customer_id FROM customer_profiles WHERE laboratory_id=$1 AND code='CLN-001'",[lab])).rows[0].customer_id;
 const dentist=(await owner.query('SELECT dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND active LIMIT 1',[lab,customer])).rows[0].dentist_id;
 const c=await owner.connect();try{await c.query('BEGIN');
 await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'lab_staff',$4)",[lab,contextId,USERS.admin,customer]);
 const coordinatorContext=randomUUID(),receptionContext=randomUUID();
 for(const [id,user] of [[coordinatorContext,USERS.coordinador],[receptionContext,USERS.recepcion]])await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'lab_staff',$4)",[lab,id,user,customer]);
 for(const permission of ['orders.read','orders.create'])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[lab,contextId,permission]);
 for(const id of [coordinatorContext,receptionContext])await c.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,'orders.read')",[lab,id]);
 await c.query("INSERT INTO orders(laboratory_id,id,captured_by,submitted_by,contract_version,customer_id,capture_context_id,submitted_context_id,capture_schema)VALUES($1,$2,$3,$3,2,$4,$5,$5,'captura-v1')",[lab,orderId,USERS.admin,customer,contextId]);
 await c.query("INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,patient_reference,requesting_dentist_id,dentition)VALUES($1,$2,1,'Cancelación SINTÉTICA',$3,'adulta')",[lab,orderId,dentist]);
 const item=randomUUID(),work=randomUUID(),line=randomUUID();
 await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'removible')",[lab,item]);
 await c.query("INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)VALUES($1,$2,1,'Servicio SINTÉTICO','conjunto','sin-detalles-v1',true,true,'principal','servicio sintetico','cantidad','no_aplica','no_aplica',0)",[lab,item]);
 await c.query('INSERT INTO works(laboratory_id,id,order_id,position)VALUES($1,$2,$3,1)',[lab,work,orderId]);
 await c.query("INSERT INTO work_versions(laboratory_id,work_id,work_revision,catalog_item_id,catalog_item_version,quantity,unit,details_schema_version,details)VALUES($1,$2,1,$3,1,1,'conjunto','sin-detalles-v1','{}')",[lab,work,item]);
 await c.query('INSERT INTO work_lines(laboratory_id,order_id,header_revision,work_id,work_revision,line_no,line_key,catalog_item_id,catalog_item_version,quantity)VALUES($1,$2,1,$3,1,1,$4,$5,1,1)',[lab,orderId,work,line,item]);
 await c.query("INSERT INTO order_sent_items(laboratory_id,order_id,header_revision,item_no,kind,label,other_text)VALUES($1,$2,1,1,'otro','Otro','Modelo SINTÉTICO')",[lab,orderId]);
 await c.query(`INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'motivos_cancelacion','cancel-sintetico','Cancelación SINTÉTICA','{"exige_orden_relacionada":false}'),($1,$3,'motivos_correccion_estado','corr-sintetico','Corrección SINTÉTICA','{}')ON CONFLICT(laboratory_id,catalog_key,code)DO NOTHING`,[lab,randomUUID(),randomUUID()]);
 await c.query('COMMIT');o={orderId,contextId,coordinatorContext,receptionContext};}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
});after(async()=>{await app?.close();await owner.end();});

const state=async()=> (await owner.query('SELECT revision::text,amount::text,cancelled_at FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,o.orderId])).rows[0];
const body=async code=>({context_id:o.contextId,expected_revision:(await state()).revision,reason_code:code,reason_text:'Motivo SINTÉTICO'});
test('R193 y CA-015/016 L9/L10 (David, 2026-12-08, ACC-01): Recepción y Coordinación cancelan pero no administran',async()=>{
 const view=async(session,context)=>http.raw(session,{url:`/api/v1/captura/ordenes/${o.orderId}/estado`,headers:{'x-order-context':context}});
 const reception=await view(recepcion,o.receptionContext),coordinator=await view(coordinacion,o.coordinatorContext);
 assert.equal(reception.status,200,JSON.stringify(reception.body));assert.equal(coordinator.status,200,JSON.stringify(coordinator.body));
 assert.equal(reception.body.capabilities.cancelar.allowed,true);assert.equal(coordinator.body.capabilities.cancelar.allowed,true);
 for(const action of ['descancelar','reabrir','anular_devolucion']){assert.equal(coordinator.body.capabilities[action].allowed,false,action);assert.equal(reception.body.capabilities[action].allowed,false,'Recepción '+action);}
 const initial=await state(),payload=await body('cancel-sintetico');
 // Recepción tampoco administra: descancelar, reabrir y anular devolución siguen en 403.
 for(const suffix of ['descancelacion','reabrir-revision','anular-devolucion']){
  const denied=await http.post(recepcion,`/api/v1/captura/ordenes/${o.orderId}/${suffix}`,{...await body('corr-sintetico'),context_id:o.receptionContext});
  assert.equal(denied.status,403,`Recepción ${suffix}: ${JSON.stringify(denied.body)}`);assert.equal(denied.body.code,'NO_AUTORIZADO');assert.deepEqual(await state(),initial);
 }
 for(const suffix of ['descancelacion','reabrir-revision','anular-devolucion']){
  const blocked=await http.post(coordinacion,`/api/v1/captura/ordenes/${o.orderId}/${suffix}`,{...await body('corr-sintetico'),context_id:o.coordinatorContext});
  assert.equal(blocked.status,403,`${suffix}: ${JSON.stringify(blocked.body)}`);assert.equal(blocked.body.code,'NO_AUTORIZADO');assert.ok(!('order_id' in blocked.body));assert.deepEqual(await state(),initial);
 }
 // Recepción cancela (ACC-01); Coordinación, ya autorizada, recibe ORDEN_CANCELADA porque el estado ya no lo permite.
 const allowed=await http.post(recepcion,`/api/v1/captura/ordenes/${o.orderId}/cancelacion`,{...payload,context_id:o.receptionContext});
 assert.equal(allowed.status,200,JSON.stringify(allowed.body));assert.ok((await state()).cancelled_at);
 const replay=await http.post(recepcion,`/api/v1/captura/ordenes/${o.orderId}/cancelacion`,{...payload,context_id:o.receptionContext},{key:allowed.key});assert.deepEqual(replay.body,allowed.body);
 const yaCancelada=await http.post(coordinacion,`/api/v1/captura/ordenes/${o.orderId}/cancelacion`,{...await body('cancel-sintetico'),context_id:o.coordinatorContext});assert.equal(yaCancelada.status,409,JSON.stringify(yaCancelada.body));assert.equal(yaCancelada.body.code,'ORDEN_CANCELADA');
 assert.equal((await state()).amount,null);assert.equal((await owner.query("SELECT count(*)::int n FROM order_state_changes WHERE laboratory_id=$1 AND order_id=$2 AND kind='cancelacion'",[config.labId,o.orderId])).rows[0].n,1);
});
test('R197198: recepción sin permiso administrar no descancela; administración preserva historia',async()=>{const denied=await http.post(recepcion,`/api/v1/captura/ordenes/${o.orderId}/descancelacion`,await body('corr-sintetico'));assert.equal(denied.status,403);const snapshot=async()=>({changes:(await owner.query("SELECT * FROM order_state_changes WHERE laboratory_id=$1 AND order_id=$2 AND kind='cancelacion' ORDER BY order_revision",[config.labId,o.orderId])).rows,events:(await owner.query("SELECT * FROM order_events WHERE laboratory_id=$1 AND order_id=$2 AND type='orden_cancelada' ORDER BY at,id",[config.labId,o.orderId])).rows});
 const historyOf=async()=>{const h=await http.raw(admin,{url:`/api/v1/captura/ordenes/${o.orderId}/historia?limit=50`,headers:{'x-order-context':o.contextId}});assert.equal(h.status,200,JSON.stringify(h.body));return h.body.items;};
 const detail=async()=>{const d=await http.raw(admin,{url:`/api/v1/captura/ordenes/${o.orderId}`,headers:{'x-order-context':o.contextId}});assert.equal(d.status,200,JSON.stringify(d.body));return d.body;};
 const before=await snapshot();assert.equal(before.changes.length,1);assert.ok(before.events.length>=1);assert.ok((await detail()).cycle.cancelled_at,'antes de descancelar la cancelación está vigente');
 assert.ok((await historyOf()).some(e=>e.type==='orden_cancelada'));
 const r=await http.post(admin,`/api/v1/captura/ordenes/${o.orderId}/descancelacion`,await body('corr-sintetico'));assert.equal(r.status,200,JSON.stringify(r.body));assert.equal((await state()).cancelled_at,null);
 // CA-198: la cancelación sigue intacta en la historia; ningún registro se borró ni se modificó.
 assert.deepEqual(await snapshot(),before,'las filas de cancelación (estado y eventos) son idénticas tras descancelar');
 const items=await historyOf(),cancelIndex=items.findIndex(e=>e.type==='orden_cancelada'),uncancelIndex=items.findIndex(e=>e.type==='orden_descancelada');
 assert.ok(cancelIndex>=0,'la cancelación sigue en la historia');assert.ok(uncancelIndex>=0,'se agregó el registro de descancelación');assert.ok(uncancelIndex<cancelIndex,'la historia (más reciente primero) muestra la descancelación posterior a la cancelación');
 assert.equal((await detail()).cycle.cancelled_at,null,'la cancelación ya no está vigente en el estado de la orden');
 assert.deepEqual((await owner.query("SELECT kind FROM order_state_changes WHERE laboratory_id=$1 AND order_id=$2 AND kind IN('cancelacion','descancelacion')ORDER BY order_revision",[config.labId,o.orderId])).rows.map(x=>x.kind),['cancelacion','descancelacion']);});
test('R196: relacionado mismo cliente exigido; no inventa catálogo ni permite autorrelación',async()=>{await owner.query(`INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'motivos_cancelacion','duplicada-sintetica','Duplicada SINTÉTICA','{"exige_orden_relacionada":true}')ON CONFLICT DO NOTHING`,[config.labId,randomUUID()]);const missing=await http.post(admin,`/api/v1/captura/ordenes/${o.orderId}/cancelacion`,await body('duplicada-sintetica'));assert.equal(missing.status,422);const self=await http.post(admin,`/api/v1/captura/ordenes/${o.orderId}/cancelacion`,{...await body('duplicada-sintetica'),related_order_id:o.orderId});assert.equal(self.status,422);const missingReason=await http.post(admin,`/api/v1/captura/ordenes/${o.orderId}/cancelacion`,await body(randomUUID()));assert.equal(missingReason.status,422);assert.equal((await state()).cancelled_at,null);});
