import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,config,USERS,nuevaApp,cliente,sesion} from './helpers.js';
import {validarConversionPresupuesto} from '../src/dominio/captura-presupuesto-ciclo.js';
let app,http,tech,admin;
before(async()=>{app=await nuevaApp({dispatcher:false});http=cliente(app);tech=await sesion('tecnico');admin=await sesion('admin');});
after(async()=>{if(app)await app.close();await owner.end();});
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
  VALUES($1,$2::uuid,1,'Presupuesto SINTÉTICO '||$2::uuid::text,$3,'adulta')`,[lab,order,dentist]);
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


const item={capture_schema:'captura-v1',revision:'3',review_status:'borrador',published_at:'2026-10-01T00:00:00Z',quote_valid_until:'2026-10-11',discarded_at:null,cancelled_at:null,delivered_at:null};
const input={expectedRevision:'3',today:'2026-10-11',confirmed:true,side:'clinica',channel:null,confirmedBy:null};
test('V311: el último día vale, el siguiente vence con TRANSICION_INVALIDA',()=>{
 assert.doesNotThrow(()=>validarConversionPresupuesto(item,input));
 assert.throws(()=>validarConversionPresupuesto(item,{...input,today:'2026-10-12'}),e=>e.status===409&&e.code==='TRANSICION_INVALIDA');
});
test('CA166: CAS rechaza cambios concurrentes y repetir conversión rechaza estado',()=>{
 assert.throws(()=>validarConversionPresupuesto(item,{...input,expectedRevision:'2'}),e=>e.code==='REVISION_CAMBIO');
 assert.throws(()=>validarConversionPresupuesto({...item,review_status:'en_revision'},input),e=>e.code==='TRANSICION_INVALIDA');
});
test('R166: el laboratorio exige canal y confirmante; portal no inventa confirmación externa',()=>{
 assert.throws(()=>validarConversionPresupuesto(item,{...input,side:'laboratorio'}),e=>e.code==='CONFIRMACION_REQUERIDA');
 assert.doesNotThrow(()=>validarConversionPresupuesto(item,{...input,side:'laboratorio',channel:'telefono',confirmedBy:'Confirmante SINTÉTICO'}));
 assert.throws(()=>validarConversionPresupuesto(item,{...input,channel:'telefono',confirmedBy:'Confirmante'}),e=>e.status===400&&e.code==='DATOS_INVALIDOS');
});
test('R-220: quién confirmó admite 500 puntos de código y rechaza 501 sin truncar',()=>{
 const valid={...input,side:'laboratorio',channel:'telefono',confirmedBy:'😀'.repeat(500)};
 assert.doesNotThrow(()=>validarConversionPresupuesto(item,valid));
 assert.throws(()=>validarConversionPresupuesto(item,{...valid,confirmedBy:valid.confirmedBy+'x'}),e=>e.status===400&&e.code==='TEXTO_DEMASIADO_LARGO'&&/501/.test(e.message));
});
test('CA160: publicar se autoriza antes de un body inválido',async()=>{
 const result=await http.post(tech,`/api/v1/captura/ordenes/${randomUUID()}/presupuesto/publicar`,{invalid:true});
 assert.equal(result.status,403,JSON.stringify(result.body));
});
test('CA165/166: publicar y convertir conservan orden/folio/cotización; no demanda, cargo ni producción',async()=>{
 const c=await owner.connect();let f;
 try{
  await c.query('BEGIN');f=await fixture(c);await quote(c,f);
  await c.query('UPDATE order_admin SET current_quote_revision=1,revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2',[f.lab,f.order]);
  for(const[scope,payload]of[['ordenes.presupuestos',{vigencia_dias:3}],['ordenes.duplicados',{valor:24,unidad:'horas'}]]){
   const next=(await c.query('SELECT(coalesce(max(revision),0)+1)::text AS rev FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[f.lab,scope])).rows[0].rev;
   await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[f.lab,scope,next,JSON.stringify(payload),USERS.admin,f.operation,'Configuración SINTÉTICA de presupuesto']);
   await c.query('INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision',[f.lab,scope,next]);
  }
  await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 const path=`/api/v1/captura/ordenes/${f.order}/presupuesto`,key=randomUUID();
 const publication={context_id:f.context,expected_revision:'1',quote_revision:'1'};
 const published=await http.post(admin,`${path}/publicar`,publication,{key,extraHeaders:{'x-order-context':f.context}});
 assert.equal(published.status,200,JSON.stringify(published.body));assert.ok(published.body.folio);assert.ok(published.body.quote_valid_until);
 assert.deepEqual((await http.post(admin,`${path}/publicar`,publication,{key,extraHeaders:{'x-order-context':f.context}})).body,published.body);
 const conversion={context_id:f.context,expected_revision:published.body.revision,quote_revision:'1',confirmed:true,confirmation_channel:'telefono',confirmed_by:'Confirmante SINTÉTICO'};
 const converted=await http.post(admin,`${path}/convertir`,conversion,{extraHeaders:{'x-order-context':f.context}});
 assert.equal(converted.status,200,JSON.stringify(converted.body));assert.equal(converted.body.order_id,f.order);assert.equal(converted.body.folio,published.body.folio);assert.equal(converted.body.initial_quote_revision,'1');
 const counts=(await owner.query(`SELECT
 (SELECT count(*)::int FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2)quotes,
 (SELECT count(*)::int FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND type='orden_enviada')demands,
 (SELECT count(*)::int FROM charges WHERE laboratory_id=$1 AND order_id=$2)charges,
 (SELECT count(*)::int FROM production_units WHERE laboratory_id=$1 AND order_id=$2)units`,[f.lab,f.order])).rows[0];
 assert.deepEqual(counts,{quotes:1,demands:0,charges:0,units:0});
 const current=(await owner.query('SELECT current_quote_revision::text,approved_at,frozen_at,review_status FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[f.lab,f.order])).rows[0];
 assert.deepEqual(current,{current_quote_revision:'1',approved_at:null,frozen_at:null,review_status:'en_revision'});
 const twice=await http.post(admin,`${path}/convertir`,{...conversion,expected_revision:converted.body.revision},{extraHeaders:{'x-order-context':f.context}});
 assert.equal(twice.status,409);assert.equal(twice.body.code,'TRANSICION_INVALIDA');
});
