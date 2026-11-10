import {capturarConfiguracion,restaurarConfiguracion} from './captura-configuracion-fixture.js';
import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,config,USERS,nuevaApp,cliente,sesion} from './helpers.js';
let app,http,admin,tech;
let configuracionPrevia;
before(async()=>{
 configuracionPrevia=await capturarConfiguracion(owner,config.labId,['comercial.precios','comercial.descuento_dentista','clientes.estados','finanzas.credito']);app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');tech=await sesion('tecnico');});
after(async()=>{
 await restaurarConfiguracion(owner,config.labId,USERS.admin,configuracionPrevia??[]);if(app)await app.close();await owner.end();});
async function fixture(c,urgente=false){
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
  VALUES($1,$2,1,$3,1,1,'pieza','sin-detalles-v1','{}',$4)`,[lab,work,item,urgente]);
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


async function tx(fn){const c=await owner.connect();try{await c.query('BEGIN');await fn(c);}finally{await c.query('ROLLBACK');c.release();}}
const REVISAR='ordenes.revisar';
async function prepararApi(precio,urgente=false){
 const c=await owner.connect();let f;
 try{await c.query('BEGIN');f=await fixture(c,urgente);
  for(const permission of['orders.read','orders.economy.read'])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,$3)',[f.lab,f.context,permission]);
  const list=(await c.query('SELECT id FROM price_lists WHERE laboratory_id=$1 AND active AND is_default',[f.lab])).rows[0].id;
  await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price) VALUES($1,$2,$3,'unico',$4)",[f.lab,list,f.item,precio]);
  for(const [scope,payload]of[['comercial.precios',{redondeo:'ninguno',mostrar_iva_incluido:false}],['comercial.descuento_dentista',{activo:false,aplica_sobre_precio_especial:false,tope_pct:'100'}]]){
   const rev=(await c.query('SELECT(coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[f.lab,scope])).rows[0].revision;
   await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason) VALUES($1,$2,$3,$4,$5,$6,$7)',[f.lab,scope,rev,JSON.stringify(payload),USERS.admin,f.operation,'Ensayo S29 SINTÉTICO']);
   await c.query('INSERT INTO settings_current(laboratory_id,scope,revision) VALUES($1,$2,$3) ON CONFLICT(laboratory_id,scope) DO UPDATE SET revision=excluded.revision',[f.lab,scope,rev]);
  }
  await c.query("UPDATE operations SET status='confirmed',http_status=201,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[f.lab,USERS.admin,f.operation]);
  await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 return f;
}
async function congelar(f){
 // Paso a producción: cotización registrada, revisada y congelada, por las mismas columnas que el comando de producción.
 const c=await owner.connect();
 try{await c.query('BEGIN');
  const operacion=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash) VALUES($1,$2,$3,'guardarCotizacionCaptura','s29sintetico')",[f.lab,USERS.admin,operacion]);
  await c.query(`INSERT INTO order_quotes(laboratory_id,order_id,quote_revision,kind,base_order_revision,priced_customer_id,priced_dentist_id,pricing_settings_revision,dentist_discount_settings_revision,total,missing_count,created_by,context_id,operation_id)
   VALUES($1,$2,1,'guardada',1,$3,$4,1,1,100,0,$5,$6,$7)`,[f.lab,f.order,f.customer,f.dentist,USERS.admin,f.context,operacion]);
  await c.query(`INSERT INTO order_quote_works(laboratory_id,order_id,quote_revision,work_id,work_revision,subtotal,urgency_requested,total) VALUES($1,$2,1,$3,1,100,true,100)`,[f.lab,f.order,f.work]);
  await c.query(`INSERT INTO order_price_lines(laboratory_id,order_id,quote_revision,line_no,work_id,work_revision,catalog_item_id,catalog_item_version,work_line_key,line_kind,price_key,quantity,unit_price,line_amount,price_status)
   VALUES($1,$2,1,1,$3,1,$4,1,$5,'concepto','unico',1,100,100,'con_precio')`,[f.lab,f.order,f.work,f.item,f.line]);
  await c.query("UPDATE operations SET status='confirmed',http_status=201,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[f.lab,USERS.admin,operacion]);
  await c.query('SET CONSTRAINTS ALL IMMEDIATE');
  await c.query("UPDATE order_admin SET current_quote_revision=1,amount=100,amount_source='cotizacion',revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2",[f.lab,f.order]);
  await c.query("UPDATE order_admin SET review_status='revisada_conforme',approved_at=clock_timestamp(),approved_by=$3,revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2",[f.lab,f.order,USERS.admin]);
  await c.query('UPDATE order_admin SET frozen_quote_revision=1,frozen_at=clock_timestamp(),frozen_by=$3,revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2',[f.lab,f.order,USERS.admin]);
  await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}
const comercial=f=>`/api/v1/captura/ordenes/${f.order}/comercial`;
const ajuste=(f,extra={})=>({context_id:f.context,expected_revision:'0',work_line_key:f.line,line_kind:'concepto',price_key:'unico',action:'ajuste',amount:'150.00',sign:'+',reason:'Ajuste SINTÉTICO',...extra});
const urgencia=f=>`/api/v1/captura/ordenes/${f.order}/urgencia`;
const cuerpoUrg=(f,extra={})=>({context_id:f.context,expected_revision:'0',work_id:f.work,pct:'30.5',reason:'Urgencia SINTÉTICA',...extra});
const vista=(f)=>http.raw(admin,{method:'GET',url:`/api/v1/captura/ordenes/${f.order}/cotizacion/preview`,headers:{'x-order-context':f.context}});
test('CA-130: 30.5 % sobre 900 da 1,174.50; evento, auditoría y sin % queda pendiente V-087',async()=>{
 const f=await prepararApi(900,true);
 const antes=await vista(f);assert.equal(antes.status,200,JSON.stringify(antes.body));assert.equal(antes.body.total,null,JSON.stringify(antes.body));
 assert.ok(JSON.stringify(antes.body).includes('URGENCIA_SIN_PORCENTAJE'),JSON.stringify(antes.body));
 const ok=await http.post(admin,urgencia(f),cuerpoUrg(f));assert.equal(ok.status,200,JSON.stringify(ok.body));
 const despues=await vista(f);assert.equal(despues.status,200,JSON.stringify(despues.body));assert.equal(despues.body.total,'1174.50',JSON.stringify(despues.body));
 const eventos=(await owner.query("SELECT data FROM order_events WHERE laboratory_id=$1 AND order_id=$2 AND type='urgencia_fijada'",[f.lab,f.order])).rows;
 assert.equal(eventos.length,1);assert.equal(Number(eventos[0].data.despues.pct),30.5);
 const auditoria=(await owner.query("SELECT 1 FROM audit_entries WHERE laboratory_id=$1 AND action='urgencia_porcentaje_modificado' AND entity_id=$2",[f.lab,f.work])).rowCount;
 assert.equal(auditoria,1);
});
test('CA-130: % en trabajo no urgente da 422 URGENCIA_NO_MARCADA con V-088',async()=>{
 const f=await prepararApi(900,false);
 const r=await http.post(admin,urgencia(f),cuerpoUrg(f));assert.equal(r.status,422,JSON.stringify(r.body));assert.equal(r.body.code,'URGENCIA_NO_MARCADA');
 assert.equal(r.body.message,'El trabajo 1 no está marcado como urgente; no lleva recargo.');
});
test('CA-130: 100.01 y 30.125 se rechazan sin recortar: 400 con FORMATO_INVALIDO y V-089',async()=>{
 const f=await prepararApi(900,true);
 for(const pct of['100.01','30.125']){
  const r=await http.post(admin,urgencia(f),cuerpoUrg(f,{pct}));assert.equal(r.status,400,JSON.stringify(r.body));
  assert.ok(r.body.field_errors.some(e=>e.campo==='pct'&&e.codigo==='FORMATO_INVALIDO'&&e.mensaje==='El % de recargo va de 0 a 100, con hasta 2 decimales.'),JSON.stringify(r.body));
 }
 assert.equal((await owner.query("SELECT count(*)::int n FROM order_events WHERE laboratory_id=$1 AND order_id=$2 AND type='urgencia_fijada'",[f.lab,f.order])).rows[0].n,0);
});
const desc=(f,extra={})=>({context_id:f.context,expected_revision:'0',work_line_key:f.line,line_kind:'concepto',price_key:'unico',action:'descuento',pct:'10',amount:null,reason_code:'otro',reason:'Motivo SINTÉTICO',...extra});
test('CA-236: descuento sin motivo, fuera de lista, «Otro» sin texto y 501 caracteres',async()=>{
 const f=await prepararApi(900),path=comercial(f);
 const sin=await http.post(admin,path,desc(f,{reason_code:null,reason:null}));assert.equal(sin.status,422,JSON.stringify(sin.body));assert.equal(sin.body.code,'MOTIVO_REQUERIDO');
 const fuera=await http.post(admin,path,desc(f,{reason_code:'inventado'}));assert.equal(fuera.status,422,JSON.stringify(fuera.body));assert.equal(fuera.body.code,'MOTIVO_FUERA_DE_LISTA');
 assert.equal(fuera.body.message,'Ese motivo no está en la lista. Elija uno de la lista o «Otro».');
 const otro=await http.post(admin,path,desc(f,{reason:null}));assert.equal(otro.status,422,JSON.stringify(otro.body));assert.equal(otro.body.code,'MOTIVO_REQUERIDO');
 assert.equal(otro.body.message,'Eligió «Otro»: escriba el motivo (hasta 500 caracteres).');
 const blanco=await http.post(admin,path,desc(f,{reason:'   '}));assert.equal(blanco.status,422,JSON.stringify(blanco.body));assert.equal(blanco.body.code,'MOTIVO_REQUERIDO');
 const largo=await http.post(admin,path,desc(f,{reason:'x'.repeat(501)}));assert.equal(largo.status,400,JSON.stringify(largo.body));
 assert.ok(largo.body.field_errors.some(e=>e.codigo==='TEXTO_DEMASIADO_LARGO'),JSON.stringify(largo.body));
 assert.equal(largo.body.subcode,'TEXTO_DEMASIADO_LARGO');
 assert.equal((await owner.query('SELECT count(*)::int n FROM capture_commercial_versions WHERE laboratory_id=$1 AND order_id=$2',[f.lab,f.order])).rows[0].n,0);
 const ok=await http.post(admin,path,desc(f));assert.equal(ok.status,200,JSON.stringify(ok.body));
 const fila=(await owner.query('SELECT discount FROM capture_commercial_versions WHERE laboratory_id=$1 AND order_id=$2',[f.lab,f.order])).rows[0].discount;
 assert.equal(fila.motivo_codigo,'otro');assert.equal(fila.motivo,'Motivo SINTÉTICO');assert.ok(fila.actor_id&&fila.registrado_en);
});
