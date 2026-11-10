import {capturarConfiguracion,restaurarConfiguracion} from './captura-configuracion-fixture.js';
import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {config,owner,USERS,nuevaApp,cliente,sesion} from './helpers.js';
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
// CAP-12 (R-231, V-310): el personal solo ve y convierte un presupuesto con la casilla «Mis dentistas ven los precios» encendida; la tabla es inmutable y se restaura con otra versión.
const casilla=visible=>owner.query(`INSERT INTO customer_price_visibility_versions(laboratory_id,customer_id,revision,dentists_see_prices,context_id,actor_id)
 SELECT $1,$2,COALESCE(MAX(revision),0)+1,$3,$4,$5 FROM customer_price_visibility_versions WHERE laboratory_id=$1 AND customer_id=$2`,[config.labId,customer,visible,staffContext,USERS.admin]);
async function conCasilla(fn){await casilla(true);try{return await fn();}finally{await casilla(false);}}
let configuracionPrevia;
before(async()=>{
 configuracionPrevia=await capturarConfiguracion(owner,config.labId,['comercial.precios','comercial.descuento_dentista','clientes.estados','finanzas.credito']);
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');portal=await sesion('logistica');
 customer=(await owner.query("SELECT customer_id FROM customer_profiles WHERE laboratory_id=$1 AND code='CLN-001'",[config.labId])).rows[0].customer_id;
 portalContext=randomUUID();staffContext=randomUUID();
 await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'clinic_admin',$4),($1,$5,$3,'clinic_staff',$4)",[config.labId,portalContext,USERS.logistica,customer,staffContext]);
 for(const ctx of[portalContext,staffContext])for(const p of['orders.read','orders.create',...(ctx===portalContext?['orders.economy.read']:[])])await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,ctx,p]);
 const revision=(await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0]?.revision??'0';
 const policy=await http.post(admin,`/api/v1/captura/clientes/${customer}/politicas`,{who_creates_orders:'ambos',visibility:['ordenes'],branch_required:false,expected_revision:revision,reason:'Configuración SINTÉTICA de conversión118'});assert.equal(policy.status,200,JSON.stringify(policy.body));
});
after(async()=>{
 await restaurarConfiguracion(owner,config.labId,USERS.admin,configuracionPrevia??[]);if(app)await app.close();await owner.end();});
async function budget({quoteTotal='100.00',initialPrice='150'}={}){
 const c=await owner.connect();let f;
 try{
  await c.query('BEGIN');f=await fixture(c);await quote(c,f,{total:quoteTotal,lineAmount:quoteTotal});
  await c.query('UPDATE order_admin SET current_quote_revision=1,revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2',[f.lab,f.order]);
  const list=(await c.query('SELECT coalesce(cp.price_list_id,(SELECT id FROM price_lists WHERE laboratory_id=$1 AND active AND is_default LIMIT 1))AS id FROM customer_profiles cp WHERE laboratory_id=$1 AND customer_id=$2',[f.lab,f.customer])).rows[0].id;
  await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price)VALUES($1,$2,$3,'unico',$4)",[f.lab,list,f.item,initialPrice]);f.list=list;
  for(const[scope,payload]of[['ordenes.presupuestos',{vigencia_dias:3}],['ordenes.duplicados',{valor:24,unidad:'horas'}],['comercial.precios',{redondeo:'ninguno',mostrar_iva_incluido:false}],['comercial.descuento_dentista',{activo:false,aplica_sobre_precio_especial:false,tope_pct:'100'}]]){
   const next=(await c.query('SELECT(coalesce(max(revision),0)+1)::text AS rev FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[f.lab,scope])).rows[0].rev;
   await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[f.lab,scope,next,JSON.stringify(payload),USERS.admin,f.operation,'Configuración SINTÉTICA de118']);
   await c.query('INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision',[f.lab,scope,next]);
  }
  await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 const published=await http.post(admin,`/api/v1/captura/ordenes/${f.order}/presupuesto/publicar`,{context_id:f.context,expected_revision:'1',quote_revision:'1'},{extraHeaders:{'x-order-context':f.context}});assert.equal(published.status,200,JSON.stringify(published.body));return{...f,revision:published.body.revision,folio:published.body.folio};
}
test('CA-167: la clínica convierte sin cambios y conserva la cotización publicada de 1100',async()=>{
 const f=await budget({quoteTotal:'1100.00',initialPrice:'1100'}),headers={'x-order-context':portalContext};
 const actions=await http.raw(portal,{url:`/api/v1/captura/ordenes/${f.order}/presupuesto/acciones?context_id=${portalContext}`,headers});
 assert.equal(actions.status,200,JSON.stringify(actions.body));assert.equal(actions.body.capabilities.canConvert,true);assert.equal(actions.body.capabilities.canEditOnConversion,true);
 const readOnly=randomUUID();await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'clinic_admin',$4)",[f.lab,readOnly,USERS.logistica,f.customer]);
 for(const permission of ['orders.read','orders.economy.read'])await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[f.lab,readOnly,permission]);
 const denied=await http.post(portal,`/api/v1/captura/ordenes/${f.order}/presupuesto/convertir`,{
  context_id:readOnly,expected_revision:f.revision,quote_revision:'1',confirmed:true,confirmation_channel:null,confirmed_by:null,edit:null,quote_reference:null,
 },{extraHeaders:{'x-order-context':readOnly}});
 assert.equal(denied.status,403,JSON.stringify(denied.body));
 const converted=await http.post(portal,`/api/v1/captura/ordenes/${f.order}/presupuesto/convertir`,{
  context_id:portalContext,expected_revision:f.revision,quote_revision:'1',confirmed:true,
  confirmation_channel:null,confirmed_by:null,edit:null,quote_reference:null,
 },{extraHeaders:headers});
 assert.equal(converted.status,200,JSON.stringify(converted.body));
 assert.equal(converted.body.folio,f.folio);assert.equal(converted.body.initial_quote_revision,'1');
 const quotes=(await owner.query('SELECT quote_revision::text,total::text FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2',[f.lab,f.order])).rows;
 assert.deepEqual(quotes,[{quote_revision:'1',total:'1100.00'}]);
 const quoteRead=await http.raw(portal,{url:`/api/v1/captura/ordenes/${f.order}/cotizacion`,headers});
 assert.equal(quoteRead.status,200,JSON.stringify(quoteRead.body));
 assert.equal(quoteRead.body.current.quote.total,'1100.00');
});
function edit(f,context){return{contract_version:'2',context_id:context,customer_id:f.customer,expected_revision:f.revision,reason:'Cambios SINTÉTICOS al convertir',
 header:{patient_reference:'Paciente105SINTÉTICO '+f.order,requesting_dentist_id:f.dentist,dentition:'adulta',received_at:null,requested_due_date:null,instructions:null},tooth_states:[],
 works:[{client_work_key:f.work,work_id:f.work,catalog_item_id:f.item,catalog_item_version:'1',quantity:'1',description:null,instructions:null,urgent:false,requested_due_date:null,
 lines:[{line_no:1,line_key:f.line,catalog_item_id:f.item,catalog_item_version:'1',restoration_kind:'definitiva',teeth:[{tooth:11,role:'unidad'},{tooth:12,role:'unidad'}],connectors:[]}]}]};}
function editWithAnotherWork(f,context){
 const candidate=edit(f,context);candidate.works[0].lines[0].teeth=[{tooth:11,role:'unidad'}];
 const added=structuredClone(candidate.works[0]);added.client_work_key=randomUUID();delete added.work_id;
 added.lines[0].line_key=randomUUID();added.lines[0].teeth=[{tooth:21,role:'unidad'}];
 candidate.works.push(added);return candidate;
}
test('CA-167: administración agrega un trabajo y acepta el nuevo total 2200',async()=>{
 const f=await budget({quoteTotal:'1100.00',initialPrice:'1100'}),candidate=editWithAnotherWork(f,portalContext),headers={'x-order-context':portalContext};
 const path=`/api/v1/captura/ordenes/${f.order}/presupuesto`,preview=await http.post(portal,`${path}/conversion-preview`,{context_id:portalContext,expected_revision:f.revision,edit:candidate},{extraHeaders:headers});
 assert.equal(preview.status,200,JSON.stringify(preview.body));assert.equal(preview.body.quote.total,'2200.00');
 const body={context_id:portalContext,expected_revision:f.revision,quote_revision:'1',confirmed:true,confirmation_channel:null,confirmed_by:null,edit:candidate,quote_reference:preview.body.quote_reference};
 const converted=await http.post(portal,`${path}/convertir`,body,{extraHeaders:headers});assert.equal(converted.status,200,JSON.stringify(converted.body));
 assert.equal(converted.body.initial_quote_revision,'2');assert.equal(converted.body.folio,f.folio);
 const history=(await owner.query('SELECT quote_revision::text,kind,total::text,accepted_context_id FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2 ORDER BY quote_revision',[f.lab,f.order])).rows;
 assert.deepEqual(history.map(row=>[row.quote_revision,row.kind,row.total]),[['1','guardada','1100.00'],['2','aceptada_portal','2200.00']]);
 assert.equal(history[1].accepted_context_id,portalContext);
 const detail=await http.raw(portal,{url:`/api/v1/captura/ordenes/${f.order}`,headers});assert.equal(detail.status,200,JSON.stringify(detail.body));assert.equal(detail.body.works.length,2);
 const quoteRead=await http.raw(portal,{url:`/api/v1/captura/ordenes/${f.order}/cotizacion`,headers});assert.equal(quoteRead.status,200,JSON.stringify(quoteRead.body));assert.equal(quoteRead.body.current.quote.total,'2200.00');
});
test('CA-167: personal agrega un trabajo, no ve importes y laboratorio cotiza después',async()=>{
 const f=await budget({quoteTotal:'1100.00',initialPrice:'1100'}),candidate=editWithAnotherWork(f,staffContext),headers={'x-order-context':staffContext};
 const path=`/api/v1/captura/ordenes/${f.order}/presupuesto`;
 // Sin la casilla el personal no ve el presupuesto: V-310.
 const sinCasilla=await http.post(portal,`${path}/conversion-preview`,{context_id:staffContext,expected_revision:f.revision,edit:candidate},{extraHeaders:headers});assert.equal(sinCasilla.status,403,JSON.stringify(sinCasilla.body));assert.equal(sinCasilla.body.code,'NO_AUTORIZADO');
 const{preview,converted}=await conCasilla(async()=>{
 const preview=await http.post(portal,`${path}/conversion-preview`,{context_id:staffContext,expected_revision:f.revision,edit:candidate},{extraHeaders:headers});
 assert.equal(preview.status,200,JSON.stringify(preview.body));assert.equal(preview.body.canReadAmounts,false);assert.equal(preview.body.quote_reference,null);assert.ok(!('quote'in preview.body));
 const converted=await http.post(portal,`${path}/convertir`,{context_id:staffContext,expected_revision:f.revision,quote_revision:'1',confirmed:true,edit:candidate,quote_reference:null},{extraHeaders:headers});
 return{preview,converted};});
 assert.equal(converted.status,200,JSON.stringify(converted.body));assert.equal(converted.body.initial_quote_revision,null);assert.ok(!('total'in converted.body));
 const state=(await owner.query('SELECT current_quote_revision,amount FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[f.lab,f.order])).rows[0];assert.deepEqual(state,{current_quote_revision:null,amount:null});
 const staffRead=await http.raw(portal,{url:`/api/v1/captura/ordenes/${f.order}`,headers});assert.equal(staffRead.status,200,JSON.stringify(staffRead.body));assert.equal(staffRead.body.works.length,2);assert.equal(staffRead.body.commercial_access,false);
 const staffQuote=await http.raw(portal,{url:`/api/v1/captura/ordenes/${f.order}/cotizacion`,headers});assert.equal(staffQuote.status,403,JSON.stringify(staffQuote.body));
 const labHeaders={'x-order-context':f.context},labRead=await http.raw(admin,{url:`/api/v1/captura/ordenes/${f.order}`,headers:labHeaders});assert.equal(labRead.status,200,JSON.stringify(labRead.body));
 const quoted=await http.post(admin,`/api/v1/captura/ordenes/${f.order}/cotizacion`,{context_id:f.context,expected_revision:labRead.body.admin_revision,kind:'guardada',reason:'Nueva cotización SINTÉTICA CA167'},{extraHeaders:labHeaders});assert.equal(quoted.status,201,JSON.stringify(quoted.body));
 const labQuote=await http.raw(admin,{url:`/api/v1/captura/ordenes/${f.order}/cotizacion`,headers:labHeaders});assert.equal(labQuote.status,200,JSON.stringify(labQuote.body));assert.equal(labQuote.body.current.quote.total,'2200.00');
 const afterStaff=await http.raw(portal,{url:`/api/v1/captura/ordenes/${f.order}/cotizacion`,headers});assert.equal(afterStaff.status,403,JSON.stringify(afterStaff.body));
});
test('R233: quote reference is opaque/session-bound; preview rolls clinical edits back',async()=>{
 const f=await budget(),body={context_id:portalContext,expected_revision:f.revision,edit:edit(f,portalContext)};
 const preview=await http.post(portal,`/api/v1/captura/ordenes/${f.order}/presupuesto/conversion-preview`,body,{extraHeaders:{'x-order-context':portalContext}});
 assert.equal(preview.status,200,JSON.stringify(preview.body));assert.equal(preview.body.canReadAmounts,true);assert.equal(preview.body.quote.total,'300.00');assert.match(preview.body.quote_reference,/^[A-Za-z0-9_-]{43}$/);
 const state=(await owner.query('SELECT revision::text,header_revision::text FROM orders WHERE laboratory_id=$1 AND id=$2',[f.lab,f.order])).rows[0];assert.deepEqual(state,{revision:f.revision,header_revision:'1'});
 const stored=(await owner.query('SELECT reference_hash,financial_hash FROM capture_quote_previews WHERE laboratory_id=$1 AND order_id=$2',[f.lab,f.order])).rows[0];assert.ok(stored);assert.notEqual(stored.reference_hash,preview.body.quote_reference);
});
test('R233/CA167: price changes reject atomically; new viewed price persists accepted_portal and becomes initial',async()=>{
 const f=await budget(),candidate=edit(f,portalContext),path=`/api/v1/captura/ordenes/${f.order}/presupuesto`,headers={'x-order-context':portalContext};
 const preview=await http.post(portal,`${path}/conversion-preview`,{context_id:portalContext,expected_revision:f.revision,edit:candidate},{extraHeaders:headers});assert.equal(preview.status,200,JSON.stringify(preview.body));
 await owner.query("UPDATE price_list_items SET price=200,revision=revision+1 WHERE laboratory_id=$1 AND price_list_id=$2 AND catalog_item_id=$3 AND price_key='unico'",[f.lab,f.list,f.item]);
 const body={context_id:portalContext,expected_revision:f.revision,quote_revision:'1',confirmed:true,confirmation_channel:null,confirmed_by:null,edit:candidate,quote_reference:preview.body.quote_reference};
 const stale=await http.post(portal,`${path}/convertir`,body,{extraHeaders:headers});assert.equal(stale.status,409,JSON.stringify(stale.body));assert.equal(stale.body.code,'COTIZACION_CAMBIO');
 assert.equal((await owner.query('SELECT revision::text FROM orders WHERE laboratory_id=$1 AND id=$2',[f.lab,f.order])).rows[0].revision,f.revision);
 assert.equal((await owner.query('SELECT count(*)::int n FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2',[f.lab,f.order])).rows[0].n,1);
 const fresh=await http.post(portal,`${path}/conversion-preview`,{context_id:portalContext,expected_revision:f.revision,edit:candidate},{extraHeaders:headers});assert.equal(fresh.status,200,JSON.stringify(fresh.body));assert.equal(fresh.body.quote.total,'400.00');
 const converted=await http.post(portal,`${path}/convertir`,{...body,quote_reference:fresh.body.quote_reference},{extraHeaders:headers});assert.equal(converted.status,200,JSON.stringify(converted.body));assert.equal(converted.body.folio,f.folio);assert.equal(converted.body.initial_quote_revision,'2');
 const q=(await owner.query('SELECT kind,total::text,accepted_by,accepted_context_id,accepted_at FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2 AND quote_revision=2',[f.lab,f.order])).rows[0];assert.equal(q.kind,'aceptada_portal');assert.equal(q.total,'400.00');assert.equal(q.accepted_by,USERS.logistica);assert.equal(q.accepted_context_id,portalContext);assert.ok(q.accepted_at);
 const history=await http.raw(portal,{url:`/api/v1/captura/ordenes/${f.order}/cotizacion`,headers});assert.equal(history.status,200,JSON.stringify(history.body));assert.equal(history.body.initial.quote.quote_revision,'2');
});
test('R167: staff edited preview/conversion never receives prices or financial reference',async()=>{
 const f=await budget(),candidate=edit(f,staffContext),path=`/api/v1/captura/ordenes/${f.order}/presupuesto`,headers={'x-order-context':staffContext};
 const{preview,converted}=await conCasilla(async()=>{
 const preview=await http.post(portal,`${path}/conversion-preview`,{context_id:staffContext,expected_revision:f.revision,edit:candidate},{extraHeaders:headers});assert.equal(preview.status,200,JSON.stringify(preview.body));assert.equal(preview.body.canReadAmounts,false);assert.equal(preview.body.quote_reference,null);assert.ok(!('quote'in preview.body));
 const converted=await http.post(portal,`${path}/convertir`,{context_id:staffContext,expected_revision:f.revision,quote_revision:'1',confirmed:true,edit:candidate,quote_reference:null},{extraHeaders:headers});assert.equal(converted.status,200,JSON.stringify(converted.body));assert.equal(converted.body.initial_quote_revision,null);assert.ok(!('total'in converted.body));
 return{preview,converted};});
 const state=(await owner.query('SELECT current_quote_revision,amount FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[f.lab,f.order])).rows[0];assert.deepEqual(state,{current_quote_revision:null,amount:null});
 assert.equal((await owner.query('SELECT count(*)::int n FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2',[f.lab,f.order])).rows[0].n,1);
});
