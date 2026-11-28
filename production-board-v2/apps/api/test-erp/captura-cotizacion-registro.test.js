import {capturarConfiguracion,restaurarConfiguracion} from './captura-configuracion-fixture.js';
import{test,before,after}from'node:test';import assert from'node:assert/strict';import{randomUUID}from'node:crypto';
import{owner,config,USERS,nuevaApp,cliente,sesion,capturarOrden}from'./helpers.js';
import{autorizarCotizacionCaptura}from'../src/dominio/captura-cotizacion-registro.js';
import{construirEntradaCotizacionCaptura}from'../src/dominio/captura-cotizacion-registro.js';
let app,http,admin,recepcion;
test('economía no permite leer el borrador privado de otro autor',async()=>{
 const context=randomUUID(),other=randomUUID(),order=randomUUID();
 const db={query:async sql=>({rows:sql.includes('FROM order_contexts')?[{id:context,kind:'lab_staff',active:true}]:
  sql.includes('FROM order_context_grants')?[{permission:'orders.read'},{permission:'orders.economy.read'}]:
  sql.includes('FROM order_context_orders')?[]:sql.includes('FROM orders o')?[{id:order,capture_schema:'captura-v1',captured_by:other,review_status:'borrador',published_at:null,discarded_at:null}]:[]})};
 await assert.rejects(autorizarCotizacionCaptura(db,config,{user_id:USERS.admin,laboratory_id:config.labId,grants:[{permission:'ordenes.economia',scope:'laboratorio'}]},
  {orderId:order,contextId:context}),e=>e.status===404&&e.code==='NO_ENCONTRADO');
});
test('un borrador descartado no expone cotización ni siquiera a su autor con economía',async()=>{
 const context=randomUUID(),order=randomUUID();
 const db={query:async sql=>({rows:sql.includes('FROM order_contexts')?[{id:context,kind:'lab_staff',active:true}]:
  sql.includes('FROM order_context_grants')?[{permission:'orders.read'},{permission:'orders.economy.read'}]:
  sql.includes('FROM order_context_orders')?[]:sql.includes('FROM orders o')?[{id:order,capture_schema:'captura-v1',captured_by:USERS.admin,review_status:'borrador',published_at:null,discarded_at:new Date()}]:[]})};
 await assert.rejects(autorizarCotizacionCaptura(db,config,{user_id:USERS.admin,laboratory_id:config.labId,grants:[{permission:'ordenes.economia',scope:'laboratorio'}]},
  {orderId:order,contextId:context,write:true}),e=>e.status===404&&e.code==='NO_ENCONTRADO');
});
let configuracionPrevia;
before(async()=>{
 configuracionPrevia=await capturarConfiguracion(owner,config.labId,['comercial.precios','clientes.estados','finanzas.credito']);app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');recepcion=await sesion('recepcion');});
after(async()=>{
 await restaurarConfiguracion(owner,config.labId,USERS.admin,configuracionPrevia??[]);if(app)await app.close();await owner.end();});
test('Compatibilidad: aprobación antigua registra legado sin atribuir creador/contexto y sin revisión extra',async()=>{
 const {orderId}=await capturarOrden(http,recepcion);
 const before=(await http.get(admin,`/api/v1/tablero/ordenes/${orderId}`)).body;
 const preview=await http.get(admin,`/api/v1/tablero/ordenes/${orderId}/cotizacion`);assert.equal(preview.status,200);
 const approval=await http.post(admin,`/api/v1/tablero/ordenes/${orderId}/aprobacion`,{expected_revision:before.revision,
  priority:'normal',committed_due_date:preview.body.suggested_committed_due_date,incorporar:false});
 assert.equal(approval.status,200,JSON.stringify(approval.body));
 const q=(await owner.query('SELECT kind,created_by,context_id,operation_id,at,total::text FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2',[config.labId,orderId])).rows[0];
 assert.equal(q.kind,'legado');assert.deepEqual([q.created_by,q.context_id,q.operation_id,q.at],[null,null,null,null]);
 const a=(await owner.query('SELECT revision::text,current_quote_revision::text,amount::text FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,orderId])).rows[0];
 assert.equal(a.revision,String(BigInt(before.revision)+1n));assert.equal(a.current_quote_revision,'1');assert.equal(a.amount,q.total);
 await assert.rejects(owner.query('UPDATE order_quotes SET total=0 WHERE laboratory_id=$1 AND order_id=$2',[config.labId,orderId]));
});
async function fixture(c){
 const lab=config.labId,order=randomUUID(),work=randomUUID(),item=randomUUID(),line=randomUUID();
 const ctx=(await c.query("SELECT oc.id,cd.customer_id FROM order_contexts oc JOIN customer_dentists cd ON cd.laboratory_id=oc.laboratory_id AND cd.active WHERE oc.laboratory_id=$1 AND oc.user_id=$2 AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND oc.customer_id IS NULL ORDER BY cd.customer_id LIMIT 1",[lab,USERS.recepcion])).rows[0];
 const dentist=(await c.query('SELECT dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND active LIMIT 1',[lab,ctx.customer_id])).rows[0].dentist_id;
 await c.query("INSERT INTO catalog_items(laboratory_id,id,category) VALUES($1,$2,'fija')",[lab,item]);
 await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)
  VALUES($1,$2,1,'Concepto105SINTÉTICO','pieza','sin-detalles-v1',true,true,'principal','concepto105','pieza','no_aplica','definitiva',0)`,[lab,item]);
 await c.query("INSERT INTO catalog_item_version_roles VALUES($1,$2,1,'unidad',true,false,false)",[lab,item]);
 await c.query(`INSERT INTO orders(laboratory_id,id,captured_by,submitted_by,contract_version,customer_id,capture_context_id,submitted_context_id,capture_schema)
  VALUES($1,$2,$3,$3,2,$4,$5,$5,'captura-v1')`,[lab,order,USERS.recepcion,ctx.customer_id,ctx.id]);
 await c.query(`INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,patient_reference,requesting_dentist_id,dentition)
  VALUES($1,$2,1,'Paciente105SINTÉTICO',$3,'adulta')`,[lab,order,dentist]);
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
  pricing_settings_revision,total,missing_count,created_by,context_id,operation_id)
  VALUES($1,$2,1,'guardada',1,$3,$4,1,$5,0,$6,$7,$8)`,[f.lab,f.order,f.customer,f.dentist,total,USERS.admin,f.context,f.operation]);
 await c.query(`INSERT INTO order_quote_works(laboratory_id,order_id,quote_revision,work_id,work_revision,subtotal,urgency_requested,total)
  VALUES($1,$2,1,$3,1,$4,false,$4)`,[f.lab,f.order,f.work,lineAmount]);
 await c.query(`INSERT INTO order_price_lines(laboratory_id,order_id,quote_revision,line_no,work_id,work_revision,catalog_item_id,catalog_item_version,
  work_line_key,line_kind,price_key,quantity,unit_price,line_amount,price_status)
  VALUES($1,$2,1,1,$3,1,$4,1,$5,'concepto','unico',1,$6,$6,'con_precio')`,[f.lab,f.order,f.work,f.item,f.line,lineAmount]);
 await c.query("UPDATE operations SET status='confirmed',http_status=201,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[f.lab,USERS.admin,f.operation]);
}
async function transaction(fn){const c=await owner.connect();try{await c.query('BEGIN');await fn(c);}finally{await c.query('ROLLBACK');c.release();}}
test('R113: revisión de orden sin cambio cotizable no invalida cotización',()=>transaction(async c=>{
 const f=await fixture(c);await quote(c,f);await c.query('SET CONSTRAINTS ALL IMMEDIATE');
 await c.query('UPDATE orders SET revision=revision+1 WHERE laboratory_id=$1 AND id=$2',[f.lab,f.order]);
 assert.equal((await c.query('SELECT captura_cotizacion_vigente($1,$2,1) AS valid',[f.lab,f.order])).rows[0].valid,true);
}));
test('R113: cambio de cliente/dentista o versión de trabajo invalida',()=>transaction(async c=>{
 const f=await fixture(c);await quote(c,f);await c.query('SET CONSTRAINTS ALL IMMEDIATE');
 await c.query(`INSERT INTO work_versions(laboratory_id,work_id,work_revision,catalog_item_id,catalog_item_version,quantity,unit,details_schema_version,details,urgent)
  VALUES($1,$2,2,$3,1,1,'pieza','sin-detalles-v1','{}',false)`,[f.lab,f.work,f.item]);
 await c.query('UPDATE works SET work_revision=2 WHERE laboratory_id=$1 AND id=$2',[f.lab,f.work]);
 assert.equal((await c.query('SELECT captura_cotizacion_vigente($1,$2,1) AS valid',[f.lab,f.order])).rows[0].valid,false);
}));
test('R108: suma de trabajos/orden se verifica diferida, no aceptar total libre',()=>transaction(async c=>{
 const f=await fixture(c);await quote(c,f,{total:'101.00',lineAmount:'100.00'});
 await assert.rejects(c.query('SET CONSTRAINTS ALL IMMEDIATE'),/COTIZACION_TOTAL_INVALIDO/);
}));
test('R117: cotización nueva con precio congelado se bloquea',()=>transaction(async c=>{
 const f=await fixture(c);await quote(c,f);await c.query('SET CONSTRAINTS ALL IMMEDIATE');
 await c.query(`UPDATE order_admin SET current_quote_revision=1,amount=100,amount_source='cotizacion',revision=revision+1
  WHERE laboratory_id=$1 AND order_id=$2`,[f.lab,f.order]);
 await c.query(`UPDATE order_admin SET review_status='revisada_conforme',approved_at=clock_timestamp(),approved_by=$3,revision=revision+1
  WHERE laboratory_id=$1 AND order_id=$2`,[f.lab,f.order,USERS.admin]);
 // Forzar congelamiento completo por la misma columna que el comando de producción.
 await c.query(`UPDATE order_admin SET frozen_quote_revision=1,frozen_at=clock_timestamp(),frozen_by=$3,revision=revision+1
  WHERE laboratory_id=$1 AND order_id=$2`,[f.lab,f.order,USERS.admin]);
 await assert.rejects(c.query(`INSERT INTO order_quotes(laboratory_id,order_id,quote_revision,kind,base_order_revision,priced_customer_id,priced_dentist_id,
  pricing_settings_revision,total,missing_count,created_by,context_id,operation_id)
  VALUES($1,$2,2,'guardada',1,$3,$4,1,100,0,$5,$6,$7)`,[f.lab,f.order,f.customer,f.dentist,USERS.admin,f.context,f.operation]),/PRECIO_CONGELADO/);
}));
test('C1: adapter no entrega segmento y sí el descuento heredado por identidad financiera',async()=>{
 const key=randomUUID(),item=randomUUID(),work=randomUUID();
 let inactive=false;
 const prior={work_line_key:key,line_kind:'concepto',price_key:'unico',quote_revision:'2',unit_price:'100.00',
  source_metadata:{id:key+':concepto:unico',concepto_id:item,material_id:null,celda_id:null,descuento_aplicado:{pct:null,monto:'10.00',motivo:'Ensayo',actor_id:USERS.admin,registrado_en:'2026-10-01T12:00:00Z'}}};
 const db={query:async(sql)=>{
  let rows=[];
  if(sql.includes('cp.price_list_id'))rows=[{customer_id:randomUUID(),requesting_dentist_id:randomUUID(),dentist_pct:null}];
  else if(sql.includes('FROM settings_current'))rows=[{revision:'1',payload:{redondeo:'ninguno',mostrar_iva_incluido:false,activo:false,aplica_sobre_precio_especial:false,tope_pct:'100'}}];
  else if(sql.includes('FROM order_price_lines p'))rows=[prior];
  else if(sql.includes('FROM works w'))rows=[{id:work,revision:'1',tipo:'fija',urgent:false}];
  else if(sql.includes('FROM work_lines l'))rows=[{line_key:key,catalog_item_id:item,catalog_item_version:'1',material_item_id:null,quantity:'1',teeth:[{tooth:11,role:'unidad'}]}];
  else if(sql.includes('FROM catalog_item_versions v WHERE'))rows=[{version:'1',charge_unit:'pieza',concept_class:'principal',display_name:'Ensayo',current_enabled:!inactive}];
  return {rows};
 }};
 const built=await construirEntradaCotizacionCaptura(db,config,randomUUID());
 assert.equal('segmento' in built.input,false,'C1: el adapter ya no entrega segmento');
 assert.equal(built.input.trabajos[0].lineas[0].descuento_heredado.monto,'10.00');
 assert.equal(built.input.trabajos[0].lineas[0].descuento_heredado.objetivo.id,prior.source_metadata.id);
 assert.notEqual(built.input.trabajos[0].lineas[0].precio_segmento_retirado,true,'un origen vigente no se marca como segmento retirado');
 inactive=true;prior.unit_price='405.00';prior.source_metadata.origen='especial';prior.source_metadata.origen_referencias={lista_id:null};
 const carried=await construirEntradaCotizacionCaptura(db,config,randomUUID());
 assert.deepEqual(carried.input.trabajos[0].lineas[0].precio_conservado,{precio:'405.00',origen:'especial',referencias:{lista_id:null},quote_revision:'2'});
 assert.equal(carried.metadata.get(prior.source_metadata.id).concept_inactive,true);
 prior.source_metadata.origen='segmento';
 const retirado=await construirEntradaCotizacionCaptura(db,config,randomUUID());
 assert.equal(retirado.input.trabajos[0].lineas[0].precio_segmento_retirado,true,'D5: una línea previa de segmento se marca como retirada');
 prior.source_metadata.origen='segmento_excepcion';
 const retiradoExcepcion=await construirEntradaCotizacionCaptura(db,config,randomUUID());
 assert.equal(retiradoExcepcion.input.trabajos[0].lineas[0].precio_segmento_retirado,true,'D5: una línea previa de excepción de segmento también se marca como retirada');
});
test('API real guarda y lee cotización nativa con cálculo del servidor',async()=>{
 const c=await owner.connect();let f;
 try{await c.query('BEGIN');f=await fixture(c);
  for(const permission of['orders.read','orders.economy.read'])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,$3)',[f.lab,f.context,permission]);
  const list=(await c.query('SELECT id FROM price_lists WHERE laboratory_id=$1 AND is_default AND active',[f.lab])).rows[0].id;
  await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price) VALUES($1,$2,$3,'unico',100)",[f.lab,list,f.item]);
  for(const [scope,payload]of[['comercial.precios',{redondeo:'ninguno',mostrar_iva_incluido:false}]]){
   const next=(await c.query('SELECT(coalesce(max(revision),0)+1)::text AS rev FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[f.lab,scope])).rows[0].rev;
   await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason) VALUES($1,$2,$3,$4,$5,$6,$7)',[f.lab,scope,next,JSON.stringify(payload),USERS.admin,f.operation,'Configuración SINTÉTICA del ensayo']);
   await c.query('INSERT INTO settings_current(laboratory_id,scope,revision) VALUES($1,$2,$3) ON CONFLICT(laboratory_id,scope) DO UPDATE SET revision=excluded.revision',[f.lab,scope,next]);
  }
  await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[f.lab,USERS.admin,f.operation]);
  await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 const path=`/api/v1/captura/ordenes/${f.order}/cotizacion`;
 const revision=(await owner.query('SELECT revision::text FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[f.lab,f.order])).rows[0].revision;
 const save=await http.post(admin,path,{context_id:f.context,expected_revision:revision,kind:'guardada',reason:null});
 assert.equal(save.status,201,JSON.stringify(save.body));assert.equal(save.body.total,'100.00');
 const read=await http.raw(admin,{method:'GET',url:path,headers:{'x-order-context':f.context}});
 assert.equal(read.status,200,JSON.stringify(read.body));assert.equal(read.body.current.quote.total,'100.00');
 assert.equal(read.body.current.lines.length,1);
});
