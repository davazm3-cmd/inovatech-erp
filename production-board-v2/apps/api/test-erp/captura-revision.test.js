import {test,before,after} from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';
import {owner,config,USERS,nuevaApp,cliente,sesion} from './helpers.js';
import {capturarConfiguracion,restaurarConfiguracion} from './captura-configuracion-fixture.js';
let app,http,admin,tech,configuracionPrevia;before(async()=>{configuracionPrevia=await capturarConfiguracion(owner,config.labId,['clientes.estados','finanzas.credito','ordenes.duplicados','laboratorio.calendario']);app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');tech=await sesion('tecnico');});after(async()=>{try{await restaurarConfiguracion(owner,config.labId,USERS.admin,configuracionPrevia??[]);}finally{if(app)await app.close();await owner.end();}});
async function fixture(c,{receivedAt=null}={}){
 const lab=config.labId,order=randomUUID(),work=randomUUID(),item=randomUUID(),line=randomUUID();
 const ctx=(await c.query("SELECT oc.id,cd.customer_id FROM order_contexts oc JOIN customer_dentists cd ON cd.laboratory_id=oc.laboratory_id AND cd.active WHERE oc.laboratory_id=$1 AND oc.user_id=$2 AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND oc.customer_id IS NULL ORDER BY cd.customer_id LIMIT 1",[lab,USERS.recepcion])).rows[0];
 const dentist=(await c.query('SELECT dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND active LIMIT 1',[lab,ctx.customer_id])).rows[0].dentist_id;
 await c.query("INSERT INTO catalog_items(laboratory_id,id,category) VALUES($1,$2,'fija')",[lab,item]);
 await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)
  VALUES($1,$2,1,'Concepto105SINTÉTICO','pieza','sin-detalles-v1',true,true,'principal','concepto105','pieza','no_aplica','definitiva',0)`,[lab,item]);
 await c.query("INSERT INTO catalog_item_version_roles VALUES($1,$2,1,'unidad',true,false,false)",[lab,item]);
 await c.query(`INSERT INTO orders(laboratory_id,id,captured_by,submitted_by,contract_version,customer_id,capture_context_id,submitted_context_id,capture_schema)
  VALUES($1,$2,$3,$3,2,$4,$5,$5,'captura-v1')`,[lab,order,USERS.recepcion,ctx.customer_id,ctx.id]);
 await c.query(`INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,patient_reference,requesting_dentist_id,dentition,received_at)
  VALUES($1,$2::uuid,1,'Paciente105SINTÉTICO '||$2::uuid::text,$3,'adulta',$4)`,[lab,order,dentist,receivedAt]);
 await c.query('INSERT INTO works(laboratory_id,id,order_id,position) VALUES($1,$2,$3,1)',[lab,work,order]);
 await c.query(`INSERT INTO work_versions(laboratory_id,work_id,work_revision,catalog_item_id,catalog_item_version,quantity,unit,details_schema_version,details,urgent)
  VALUES($1,$2,1,$3,1,1,'pieza','sin-detalles-v1','{}',false)`,[lab,work,item]);
 await c.query(`INSERT INTO work_lines(laboratory_id,order_id,header_revision,work_id,work_revision,line_no,line_key,catalog_item_id,catalog_item_version,arch)
  VALUES($1,$2,1,$3,1,1,$4,$5,1,'superior')`,[lab,order,work,line,item]);
 await c.query("INSERT INTO work_line_teeth(laboratory_id,work_id,work_revision,line_no,tooth,role) VALUES($1,$2,1,1,11,'unidad')",[lab,work]);
 await c.query("INSERT INTO order_sent_items(laboratory_id,order_id,header_revision,item_no,kind,label,other_text)VALUES($1,$2,1,1,'otro','Otro','Modelo SINTÉTICO')",[lab,order]);
 const context=randomUUID();
 await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id) VALUES($1,$2,$3,'lab_staff',$4)",[lab,context,USERS.admin,ctx.customer_id]);
 const operation=randomUUID();await c.query(`INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)
  VALUES($1,$2,$3,'guardarCotizacionCaptura','105sintetico')`,[lab,USERS.admin,operation]);
 return{lab,order,work,item,line,dentist,context,operation,customer:ctx.customer_id};
}
async function quote(c,f,{total='100.00',lineAmount='100.00'}={}){
 await c.query(`INSERT INTO order_quotes(laboratory_id,order_id,quote_revision,kind,base_order_revision,priced_customer_id,priced_dentist_id,
  pricing_settings_revision,dentist_discount_settings_revision,total,missing_count,created_by,context_id,operation_id)
  VALUES($1,$2,1,'guardada',1,$3,$4,1,1,$5,0,$6,$7,$8)`,[f.lab,f.order,f.customer,f.dentist,total,USERS.admin,f.context,f.operation]);
 await c.query(`INSERT INTO order_quote_works(laboratory_id,order_id,quote_revision,work_id,work_revision,subtotal,urgency_requested,total)
  VALUES($1,$2,1,$3,1,$4,false,$4)`,[f.lab,f.order,f.work,lineAmount]);
 await c.query(`INSERT INTO order_price_lines(laboratory_id,order_id,quote_revision,line_no,work_id,work_revision,catalog_item_id,catalog_item_version,
  work_line_key,line_kind,price_key,quantity,unit_price,line_amount,price_status)
  VALUES($1,$2,1,1,$3,1,$4,1,$5,'concepto','unico',1,$6,$6,'con_precio')`,[f.lab,f.order,f.work,f.item,f.line,lineAmount]);
 await c.query("UPDATE operations SET status='confirmed',http_status=201,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[f.lab,USERS.admin,f.operation]);
}

async function tx(fn){const c=await owner.connect();try{await c.query('BEGIN');await fn(c);}finally{await c.query('ROLLBACK');c.release();}}
test('aceptación de laboratorio se autoriza antes del body inválido',async()=>{
 const r=await http.post(tech,`/api/v1/captura/ordenes/${randomUUID()}/aceptacion`,{invalid:true});assert.equal(r.status,403);
});
async function reviewOperation(c,f){const id=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash) VALUES($1,$2,$3,'aceptarPedidoCaptura','113SINTETICO')",[f.lab,USERS.admin,id]);return id;}
async function createReview(c,f,operation,{orderRevision='1',headerRevision='1',quoteRevision='1'}={}){
 const id=randomUUID();await c.query(`INSERT INTO order_reviews(laboratory_id,id,order_id,outcome,actor_id,operation_id,reviewed_order_revision,reviewed_header_revision,quote_revision)
  VALUES($1,$2,$3,'conforme',$4,$5,$6,$7,$8)`,[f.lab,id,f.order,USERS.admin,operation,orderRevision,headerRevision,quoteRevision]);return id;
}
test('SQL revisión nativa exige cotización vigente y revisiones reales; ningún monto manual',()=>tx(async c=>{
 const f=await fixture(c),operation=await reviewOperation(c,f);
 await c.query('SAVEPOINT missing');await assert.rejects(createReview(c,f,operation),/ACEPTACION_INCOMPLETA/);await c.query('ROLLBACK TO SAVEPOINT missing');
 await quote(c,f);await c.query('UPDATE order_admin SET current_quote_revision=1,revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2',[f.lab,f.order]);
 await c.query('SAVEPOINT stale');await assert.rejects(createReview(c,f,operation,{orderRevision:'2'}),/REVISION_CAMBIO/);await c.query('ROLLBACK TO SAVEPOINT stale');
 const review=await createReview(c,f,operation);
 await c.query('SAVEPOINT incomplete');await assert.rejects(c.query('SET CONSTRAINTS capture_review_works_complete IMMEDIATE'),e=>e.constraint==='ACEPTACION_INCOMPLETA');await c.query('ROLLBACK TO SAVEPOINT incomplete');
 await c.query(`INSERT INTO order_review_works(laboratory_id,review_id,order_id,work_id,work_revision,committed_due_date)
  VALUES($1,$2,$3,$4,1,CURRENT_DATE)`,[f.lab,review,f.order,f.work]);
 await c.query('SET CONSTRAINTS capture_review_works_complete,capture_review_works_row_complete IMMEDIATE');
 const rows=(await c.query('SELECT count(*)::int AS n FROM charges WHERE laboratory_id=$1 AND order_id=$2',[f.lab,f.order])).rows;assert.equal(rows[0].n,0);
}));
test('API acepta pedido completo, conserva revisión/cotización, demanda sólo al aceptar y ningún cargo',async()=>{
 const c=await owner.connect();let f,date;
 try{await c.query('BEGIN');f=await fixture(c);await quote(c,f);
  await c.query('UPDATE order_admin SET current_quote_revision=1,amount=100,amount_source=\'cotizacion\',revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2',[f.lab,f.order]);
  await c.query("INSERT INTO order_sent_items(laboratory_id,order_id,header_revision,item_no,kind,label,other_text) VALUES($1,$2,1,1,'otro','Otro','Elemento SINTÉTICO del ensayo') ON CONFLICT DO NOTHING",[f.lab,f.order]);
  for(const permission of['orders.read','orders.economy.read'])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,$3)',[f.lab,f.context,permission]);
  const status=(await c.query('SELECT status FROM customer_profiles WHERE laboratory_id=$1 AND customer_id=$2',[f.lab,f.customer])).rows[0].status;
  for(const [scope,payload]of[['clientes.estados',{[status]:{bloquea_aprobacion:false}}],['finanzas.credito',{bloquear_con_vencido:false}],['ordenes.duplicados',{valor:24,unidad:'horas'}]]){
   const current=(await c.query('SELECT v.payload FROM settings_current s JOIN settings_versions v USING(laboratory_id,scope,revision) WHERE s.laboratory_id=$1 AND s.scope=$2',[f.lab,scope])).rows[0]?.payload??{};
   const rev=(await c.query('SELECT(coalesce(max(revision),0)+1)::text AS rev FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[f.lab,scope])).rows[0].rev;
   await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason) VALUES($1,$2,$3,$4,$5,$6,$7)',[f.lab,scope,rev,JSON.stringify({...current,...payload}),USERS.admin,f.operation,'Configuración SINTÉTICA de aceptación']);
   await c.query('INSERT INTO settings_current(laboratory_id,scope,revision) VALUES($1,$2,$3) ON CONFLICT(laboratory_id,scope) DO UPDATE SET revision=excluded.revision',[f.lab,scope,rev]);
  }
  date=(await c.query("SELECT((clock_timestamp() AT TIME ZONE $1)::date+7)::text AS date",[config.laboratoryTimezone])).rows[0].date;
  await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 assert.equal((await owner.query('SELECT count(*)::int AS n FROM business_events WHERE laboratory_id=$1 AND order_id=$2',[f.lab,f.order])).rows[0].n,0);
 const adminRevision=(await owner.query('SELECT revision::text FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[f.lab,f.order])).rows[0].revision;
 const body={context_id:f.context,expected_revision:adminRevision,expected_order_revision:'1',quote_revision:'1',priority:'normal',site_id:null,observations:null,
  commitments:[{work_id:f.work,committed_due_date:date,requested_due_date_response:null,reason_code:'otro',reason:'Compromiso manual SINTÉTICO sin recepción'}]};
 const path=`/api/v1/captura/ordenes/${f.order}/aceptacion`,key=randomUUID();
 const accepted=await http.post(admin,path,body,{key});assert.equal(accepted.status,200,JSON.stringify(accepted.body));
 const replay=await http.post(admin,path,body,{key});assert.equal(replay.status,200);assert.deepEqual(replay.body,accepted.body);
 const rows=(await owner.query('SELECT count(*)::int AS n FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND type=\'orden_enviada\'',[f.lab,f.order])).rows;assert.equal(rows[0].n,1);
 const snapshot=(await owner.query('SELECT reviewed_order_revision::text,reviewed_header_revision::text,quote_revision::text FROM order_reviews WHERE laboratory_id=$1 AND id=$2',[f.lab,accepted.body.review_id])).rows[0];
 assert.deepEqual(snapshot,{reviewed_order_revision:'1',reviewed_header_revision:'1',quote_revision:'1'});
 const adminRow=(await owner.query('SELECT review_status,approved_at,frozen_at FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[f.lab,f.order])).rows[0];assert.equal(adminRow.review_status,'revisada_conforme');assert.ok(adminRow.approved_at);assert.equal(adminRow.frozen_at,null);
 assert.equal((await owner.query('SELECT count(*)::int AS n FROM charges WHERE laboratory_id=$1 AND order_id=$2',[f.lab,f.order])).rows[0].n,0);
 const meta=await http.raw(admin,{url:`/api/v1/captura/ordenes/${f.order}/revision`,headers:{'x-order-context':f.context}});assert.equal(meta.status,200,JSON.stringify(meta.body));assert.equal(meta.body.quote.revision,'1');assert.equal(meta.body.quote.complete,true);assert.ok(!('total' in meta.body.quote));assert.equal(meta.body.date_proposals[0].proposed_due_date,null);
 const again=await http.post(admin,path,{...body,expected_revision:accepted.body.revision});assert.equal(again.status,409);assert.equal(again.body.code,'YA_APROBADA');
});

test('CA-224: revisión API identifica el concepto de mayor plazo de la propuesta',async()=>{
 const c=await owner.connect();let f;
 try{await c.query('BEGIN');f=await fixture(c,{receivedAt:new Date().toISOString()});
  await c.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,'orders.read')",[f.lab,f.context]);
  const revision=(await c.query("SELECT(coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope='laboratorio.calendario'",[f.lab])).rows[0].revision;
  const settingOperation=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result)VALUES($1,$2,$3,'guardarConfiguracion','SINTETICO-CA224','confirmed',200,'{}')",[f.lab,USERS.admin,settingOperation]);
  await c.query("INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,'laboratorio.calendario',$2,$3,$4,$5,'Calendario SINTÉTICO CA224')",[f.lab,revision,JSON.stringify({vigente_desde:'2020-01-01',dias_laborables:[1,2,3,4,5],dias_no_laborables:[],dias_abiertos_extraordinarios:[]}),USERS.admin,settingOperation]);
  await c.query("INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,'laboratorio.calendario',$2)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision",[f.lab,revision]);
  await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}'WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[f.lab,USERS.admin,f.operation]);
  await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 const response=await http.raw(admin,{url:`/api/v1/captura/ordenes/${f.order}/revision`,headers:{'x-order-context':f.context}});
 assert.equal(response.status,200,JSON.stringify(response.body));const proposal=response.body.date_proposals[0];
 assert.equal(proposal.proposal_item_id,f.item);assert.equal(proposal.proposal_item_name,'Concepto105SINTÉTICO');assert.equal(proposal.proposal_business_days,0);assert.ok(proposal.proposed_due_date);assert.ok(proposal.proposal_base_date);
});
