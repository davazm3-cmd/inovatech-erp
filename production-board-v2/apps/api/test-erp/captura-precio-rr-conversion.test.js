import {capturarConfiguracion,restaurarConfiguracion} from './captura-configuracion-fixture.js';
import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {config,owner,USERS,nuevaApp,cliente,sesion,esperarBloqueadas} from './helpers.js';
let app,http,admin,portal,portalContext,staffContext,customer;
async function fixture(c){
 const lab=config.labId,order=randomUUID(),work=randomUUID(),item=randomUUID(),line=randomUUID();
 const customer=(await c.query('SELECT customer_id FROM customer_profiles WHERE laboratory_id=$1 AND code=$2',[lab,'CLN-001'])).rows[0].customer_id;
 const ctx={id:randomUUID(),customer_id:customer};
 await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[lab,ctx.id,USERS.admin,customer]);
 for(const p of ['orders.read','orders.create','orders.economy.read'])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[lab,ctx.id,p]);
 const dentist=(await c.query('SELECT dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND active LIMIT 1',[lab,ctx.customer_id])).rows[0].dentist_id;
 await c.query("INSERT INTO catalog_items(laboratory_id,id,category) VALUES($1,$2,'fija')",[lab,item]);
 await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)
  VALUES($1,$2,1,'Concepto105SINTÉTICO','pieza','sin-detalles-v1',true,true,'principal','concepto105','pieza','no_aplica','definitiva',0)`,[lab,item]);
 await c.query("INSERT INTO catalog_item_version_roles VALUES($1,$2,1,'unidad',true,false,false)",[lab,item]);
 await c.query(`INSERT INTO orders(laboratory_id,id,captured_by,submitted_by,submitted_at,contract_version,customer_id,capture_context_id,submitted_context_id,capture_schema)
  VALUES($1,$2,$3,NULL,NULL,2,$4,$5,NULL,'captura-v1')`,[lab,order,USERS.admin,ctx.customer_id,ctx.id]);
 await c.query(`INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,patient_reference,requesting_dentist_id,dentition)
  VALUES($1,$2::uuid,1,'Paciente105SINTÉTICO '||$2::uuid::text,$3,'adulta')`,[lab,order,dentist]);
 await c.query('INSERT INTO works(laboratory_id,id,order_id,position) VALUES($1,$2,$3,1)',[lab,work,order]);
 await c.query(`INSERT INTO work_versions(laboratory_id,work_id,work_revision,catalog_item_id,catalog_item_version,quantity,unit,details_schema_version,details,urgent)
  VALUES($1,$2,1,$3,1,1,'pieza','sin-detalles-v1','{}',false)`,[lab,work,item]);
 await c.query(`INSERT INTO work_lines(laboratory_id,order_id,header_revision,work_id,work_revision,line_no,line_key,catalog_item_id,catalog_item_version,arch)
  VALUES($1,$2,1,$3,1,1,$4,$5,1,'superior')`,[lab,order,work,line,item]);
 await c.query("INSERT INTO work_line_teeth(laboratory_id,work_id,work_revision,line_no,tooth,role) VALUES($1,$2,1,1,11,'unidad')",[lab,work]);
 await c.query("INSERT INTO order_sent_items(laboratory_id,order_id,header_revision,item_no,kind,label,other_text)VALUES($1,$2,1,1,'otro','Otro','Modelo SINTÉTICO')",[lab,order]);
 const context=ctx.id;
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
let configuracionPrevia;
before(async()=>{
 configuracionPrevia=await capturarConfiguracion(owner,config.labId,['comercial.precios','comercial.descuento_dentista','clientes.estados','finanzas.credito']);
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');portal=await sesion('logistica');
 customer=(await owner.query("SELECT customer_id FROM customer_profiles WHERE laboratory_id=$1 AND code='CLN-001'",[config.labId])).rows[0].customer_id;
 portalContext=randomUUID();staffContext=randomUUID();
 await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'clinic_admin',$4),($1,$5,$3,'clinic_staff',$4)",[config.labId,portalContext,USERS.logistica,customer,staffContext]);
 for(const ctx of[portalContext,staffContext])for(const p of['orders.read','orders.create',...(ctx===portalContext?['orders.economy.read']:[])])await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,ctx,p]);
 const revision=(await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0]?.revision??'0';
 const policy=await http.post(admin,`/api/v1/captura/clientes/${customer}/politicas`,{who_creates_orders:'ambos',clinic_approves_orders:false,visibility:['ordenes'],budget_visibility:'todos',budget_user_id:null,branch_required:false,expected_revision:revision,reason:'Configuración SINTÉTICA de conversión118'});assert.equal(policy.status,200,JSON.stringify(policy.body));
});
after(async()=>{
 await restaurarConfiguracion(owner,config.labId,USERS.admin,configuracionPrevia??[]);if(app)await app.close();await owner.end();});
async function budget(){
 const c=await owner.connect();let f;
 try{
  await c.query('BEGIN');f=await fixture(c);await quote(c,f);
  await c.query('UPDATE order_admin SET current_quote_revision=1,revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2',[f.lab,f.order]);
  const list=(await c.query('SELECT coalesce(cp.price_list_id,(SELECT id FROM price_lists WHERE laboratory_id=$1 AND active AND is_default LIMIT 1))AS id FROM customer_profiles cp WHERE laboratory_id=$1 AND customer_id=$2',[f.lab,f.customer])).rows[0].id;
  await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price)VALUES($1,$2,$3,'unico',150)",[f.lab,list,f.item]);f.list=list;
  for(const[scope,payload]of[['ordenes.presupuestos',{vigencia_dias:3}],['ordenes.duplicados',{valor:24,unidad:'horas'}],['comercial.precios',{redondeo:'ninguno',mostrar_iva_incluido:false}],['comercial.descuento_dentista',{activo:false,aplica_sobre_precio_especial:false,tope_pct:'100'}]]){
   const next=(await c.query('SELECT(coalesce(max(revision),0)+1)::text AS rev FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[f.lab,scope])).rows[0].rev;
   await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[f.lab,scope,next,JSON.stringify(payload),USERS.admin,f.operation,'Configuración SINTÉTICA de118']);
   await c.query('INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision',[f.lab,scope,next]);
  }
  await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 const published=await http.post(admin,`/api/v1/captura/ordenes/${f.order}/presupuesto/publicar`,{context_id:f.context,expected_revision:'1',quote_revision:'1'},{extraHeaders:{'x-order-context':f.context}});assert.equal(published.status,200,JSON.stringify(published.body));return{...f,revision:published.body.revision,folio:published.body.folio};
}
function edit(f,context){return{contract_version:'2',context_id:context,customer_id:f.customer,expected_revision:f.revision,reason:'Cambios SINTÉTICOS al convertir',
 header:{patient_reference:'Paciente105SINTÉTICO '+f.order,requesting_dentist_id:f.dentist,dentition:'adulta',received_at:null,requested_due_date:null,instructions:null},tooth_states:[],
 works:[{client_work_key:f.work,work_id:f.work,catalog_item_id:f.item,catalog_item_version:'1',quantity:'1',description:null,instructions:null,urgent:false,requested_due_date:null,
 lines:[{line_no:1,line_key:f.line,catalog_item_id:f.item,catalog_item_version:'1',restoration_kind:'definitiva',teeth:[{tooth:11,role:'unidad'},{tooth:12,role:'unidad'}],connectors:[]}]}]};}
test('118 RR conversion-preview coherente con precio previo; conversión siguiente detecta cambio y mantiene presupuesto',async()=>{
 const f=await budget(),candidate=edit(f,portalContext),path=`/api/v1/captura/ordenes/${f.order}/presupuesto`,headers={'x-order-context':portalContext};
 const request={context_id:portalContext,expected_revision:f.revision,edit:candidate},baseline=await http.post(portal,`${path}/conversion-preview`,request,{extraHeaders:headers});assert.equal(baseline.status,200,JSON.stringify(baseline.body));
 const blocker=await owner.connect();let pending,concurrentSession;
 try{await blocker.query('BEGIN');await blocker.query('SELECT id FROM orders WHERE laboratory_id=$1 AND id=$2 FOR UPDATE',[f.lab,f.order]);concurrentSession=await sesion('logistica');
  pending=http.post(concurrentSession,`${path}/conversion-preview`,request,{extraHeaders:headers}).then(r=>({r}),e=>({e}));
  // El INSERT de operations valida la FK de la orden: también fija el snapshot RR antes de liberar esta fila propia.
  const [wait]=await esperarBloqueadas(e=>e.por.includes(blocker.processID)&&/(orders|INSERT INTO operations)/i.test(e.query),{que:'RR conversión esperando orden propia'});assert.ok(!wait.tablas.includes('sessions'));
  await blocker.query("UPDATE price_list_items SET price=200,revision=revision+1 WHERE laboratory_id=$1 AND price_list_id=$2 AND catalog_item_id=$3 AND price_key='unico'",[f.lab,f.list,f.item]);await blocker.query('COMMIT');const result=await pending;if(result.e)throw result.e;
  const viewed=result.r;assert.equal(viewed.status,200,JSON.stringify(viewed.body));assert.deepEqual(viewed.body.quote,baseline.body.quote);
  const converted=await http.post(concurrentSession,`${path}/convertir`,{context_id:portalContext,expected_revision:f.revision,quote_revision:'1',confirmed:true,confirmation_channel:null,confirmed_by:null,edit:candidate,quote_reference:viewed.body.quote_reference},{extraHeaders:headers});assert.equal(converted.status,409,JSON.stringify(converted.body));assert.equal(converted.body.code,'COTIZACION_CAMBIO');
  const state=(await owner.query('SELECT o.revision::text,o.header_revision::text,o.submitted_at,a.review_status,a.current_quote_revision::text FROM orders o JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)WHERE o.laboratory_id=$1 AND o.id=$2',[f.lab,f.order])).rows[0];assert.equal(state.revision,f.revision);assert.equal(state.header_revision,'1');assert.equal(state.submitted_at,null);assert.equal(state.review_status,'borrador');assert.equal(state.current_quote_revision,'1');
 }finally{await blocker.query('ROLLBACK');if(pending)await pending;blocker.release();}
});
