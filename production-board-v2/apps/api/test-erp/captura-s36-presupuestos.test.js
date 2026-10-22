// S36-T1 · CA-165, CA-166 por HTTP. CA-167 (conversión sin cambios, con un trabajo más del administrador y del personal)
// ya está cubierto en captura-conversion-cambios.test.js ('CA-167: ...'); no se duplica aquí.
import {fechaLargaCaptura} from '../../../shared/captura-formato.mjs';
import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,config,USERS,nuevaApp,cliente,sesion} from './helpers.js';
import {capturarConfiguracion,restaurarConfiguracion} from './captura-configuracion-fixture.js';
import {validarConversionPresupuesto} from '../src/dominio/captura-presupuesto-ciclo.js';
let app,http,tech,admin,previa,presupuestosAusente;
before(async()=>{
 previa=await capturarConfiguracion(owner,config.labId,['ordenes.presupuestos','ordenes.duplicados']);
 presupuestosAusente=!previa.some(s=>s.scope==='ordenes.presupuestos');
 app=await nuevaApp({dispatcher:false});http=cliente(app);tech=await sesion('tecnico');admin=await sesion('admin');
});
after(async()=>{await restaurarConfiguracion(owner,config.labId,USERS.admin,previa??[]);if(app)await app.close();await owner.end();});
async function fixture(c,patient=null){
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
  VALUES($1,$2::uuid,1,coalesce($4::text,'Presupuesto SINTÉTICO '||$2::uuid::text),$3,'adulta')`,[lab,order,dentist,patient]);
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
async function configurar(c,f,scope,payload){
 const next=(await c.query('SELECT(coalesce(max(revision),0)+1)::text AS rev FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[f.lab,scope])).rows[0].rev;
 await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[f.lab,scope,next,JSON.stringify(payload),USERS.admin,f.operation,'Configuración SINTÉTICA S36-T1']);
 await c.query('INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision',[f.lab,scope,next]);
}
// Presupuesto con cotización guardada, listo para publicar. `scopes` son los ámbitos de configuración que se fijan.
// Publicación nativa fijada en la base (mismo estado que deja publicar), para vigencias que por la API no se pueden dar
// (publicado_at y vigencia son inmutables y la vigencia mínima es de 1 día): `dias` negativo = ya vencido.
async function publicarDirecto(c,f,dias){
 const key=randomUUID();
 await c.query(`INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,requesting_dentist_id,order_id,contract_version,customer_id,context_id,capture_schema)
  VALUES($1,$2,$3,'publicarPresupuestoCaptura','S36SINTETICO',$4,$5,2,$6,$7,'captura-v1')`,[f.lab,USERS.admin,key,f.dentist,f.order,f.customer,f.context]);
 await c.query('UPDATE orders SET revision=revision+1 WHERE laboratory_id=$1 AND id=$2',[f.lab,f.order]);
 await c.query('UPDATE order_admin SET published_at=clock_timestamp(),published_by=$3,quote_valid_until=current_date+$4::int,revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2',[f.lab,f.order,USERS.admin,dias]);
 await c.query(`INSERT INTO order_state_changes(laboratory_id,id,order_id,order_revision,kind,from_state,to_state,side,actor_id,context_id,operation_id)
  VALUES($1,$2,$3,2,'publicacion','borrador','presupuesto','laboratorio',$4,$5,$6)`,[f.lab,randomUUID(),f.order,USERS.admin,f.context,key]);
 await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[f.lab,USERS.admin,key]);
 await c.query('SET CONSTRAINTS ALL IMMEDIATE');
}
async function preparar({directo=null,scopes=[['ordenes.presupuestos',{vigencia_dias:3}],['ordenes.duplicados',{valor:24,unidad:'horas'}]],patient=null}={}){
 const c=await owner.connect();let f;
 try{
  await c.query('BEGIN');f=await fixture(c,patient);await quote(c,f);
  await c.query('UPDATE order_admin SET current_quote_revision=1,revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2',[f.lab,f.order]);
  for(const[scope,payload]of scopes)await configurar(c,f,scope,payload);
  if(directo!==null)await publicarDirecto(c,f,directo);
  await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 f.path=`/api/v1/captura/ordenes/${f.order}/presupuesto`;f.headers={extraHeaders:{'x-order-context':f.context}};return f;
}
const publicar=(f,session=admin)=>http.post(session,`${f.path}/publicar`,{context_id:f.context,expected_revision:'1',quote_revision:'1'},f.headers);
const convertir=(f,revision,extra={},context=f.context)=>http.post(admin,`${f.path}/convertir`,{context_id:context,expected_revision:revision,quote_revision:'1',confirmed:true,
 confirmation_channel:'telefono',confirmed_by:'Confirmante SINTÉTICO',...extra},{extraHeaders:{'x-order-context':context}});

// V-312 · sin vigencia configurada no se publica. Un ámbito sin configurar no se puede borrar (versiones de solo agregar):
// la prueba corre solo si la base del arnés aún no lo tiene; si no, queda omitida y lo dice.
test('CA-165/V-312: publicar sin la vigencia de presupuestos configurada responde 409 CONFIGURACION_PENDIENTE',async t=>{
 if(!presupuestosAusente)return t.skip('ordenes.presupuestos ya estaba configurado en esta base; usar un --caso nuevo');
 const f=await preparar({scopes:[['ordenes.duplicados',{valor:24,unidad:'horas'}]]});
 const r=await publicar(f);
 assert.equal(r.status,409,JSON.stringify(r.body));assert.equal(r.body.code,'CONFIGURACION_PENDIENTE');
 assert.equal(r.body.message,'Falta configurar la vigencia de los presupuestos.');
 const row=(await owner.query('SELECT published_at FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[f.lab,f.order])).rows[0];
 assert.equal(row.published_at,null);
});
test('CA-165: publicar sin permiso de economía/pedidos del laboratorio se rechaza 403 y no publica',async()=>{
 const f=await preparar();
 const r=await publicar(f,tech);
 assert.equal(r.status,403,JSON.stringify(r.body));
 assert.equal((await owner.query('SELECT published_at FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[f.lab,f.order])).rows[0].published_at,null);
});
test('CA-165: publicar da folio, vigencia, quién y cuándo; sin cargo, producción ni demanda',async()=>{
 const f=await preparar();
 const r=await publicar(f);
 assert.equal(r.status,200,JSON.stringify(r.body));assert.ok(r.body.folio);assert.match(r.body.quote_valid_until,/^\d{4}-\d{2}-\d{2}$/);assert.ok(r.body.published_at);
 const row=(await owner.query(`SELECT published_by,published_at IS NOT NULL AS published,review_status,
  (quote_valid_until-(published_at AT TIME ZONE $3)::date)::int AS days,
  (SELECT count(*)::int FROM charges WHERE laboratory_id=$1 AND order_id=$2)charges,
  (SELECT count(*)::int FROM production_units WHERE laboratory_id=$1 AND order_id=$2)units,
  (SELECT count(*)::int FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND type='orden_enviada')demands
  FROM order_admin WHERE laboratory_id=$1 AND order_id=$2`,[f.lab,f.order,config.laboratoryTimezone])).rows[0];
 assert.deepEqual({...row},{published_by:USERS.admin,published:true,review_status:'borrador',days:3,charges:0,units:0,demands:0});
});
test('CA-165/V-311: convertir un presupuesto vencido responde 409 TRANSICION_INVALIDA con el texto del laboratorio',async()=>{
 const f=await preparar({directo:-5});
 const row=(await owner.query("SELECT folio,quote_valid_until::text d FROM order_admin WHERE laboratory_id=$1 AND order_id=$2",[f.lab,f.order])).rows[0];
 const v=await convertir(f,'2');
 assert.equal(v.status,409,JSON.stringify(v.body));assert.equal(v.body.code,'TRANSICION_INVALIDA');
 assert.equal(v.body.message,`El presupuesto ${row.folio} venció el ${fechaLargaCaptura(row.d)}: ya no se convierte.`);
 assert.equal((await owner.query('SELECT review_status FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[f.lab,f.order])).rows[0].review_status,'borrador');
});
test('V-311: el texto para la clínica nombra la fecha y no cita folio; vence el día siguiente a la vigencia',()=>{
 const item={capture_schema:'captura-v1',revision:'3',review_status:'borrador',published_at:'2026-10-01T00:00:00Z',quote_valid_until:'2026-10-11',folio:'PRE-1',discarded_at:null,cancelled_at:null,delivered_at:null};
 const input={expectedRevision:'3',today:'2026-10-12',confirmed:true,side:'clinica',channel:null,confirmedBy:null};
 assert.throws(()=>validarConversionPresupuesto(item,input),e=>e.status===409&&e.code==='TRANSICION_INVALIDA'&&e.message==='Este presupuesto venció el 11 de octubre de 2026. Pida al laboratorio uno nuevo.');
});
test('CA-166: sin permiso de pedir, 403; revisión vieja, REVISION_CAMBIO; ya convertido, TRANSICION_INVALIDA',async()=>{
 const f=await preparar(),r=await publicar(f);assert.equal(r.status,200,JSON.stringify(r.body));
 const readOnly=randomUUID();
 await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[f.lab,readOnly,USERS.admin,f.customer]);
 await owner.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,'orders.read')",[f.lab,readOnly]);
 const denied=await convertir(f,r.body.revision,{},readOnly);
 assert.equal(denied.status,403,JSON.stringify(denied.body));
 const stale=await convertir(f,String(Number(r.body.revision)-1));
 assert.equal(stale.status,409,JSON.stringify(stale.body));assert.equal(stale.body.code,'REVISION_CAMBIO');
 const ok=await convertir(f,r.body.revision);assert.equal(ok.status,200,JSON.stringify(ok.body));
 const twice=await convertir(f,ok.body.revision);
 assert.equal(twice.status,409,JSON.stringify(twice.body));assert.equal(twice.body.code,'TRANSICION_INVALIDA');
});
test('CA-166: el laboratorio convierte registrando canal y quién confirmó; sin ellos, 422',async()=>{
 const f=await preparar(),r=await publicar(f);assert.equal(r.status,200,JSON.stringify(r.body));
 const missing=await convertir(f,r.body.revision,{confirmation_channel:null,confirmed_by:null});
 assert.equal(missing.status,422,JSON.stringify(missing.body));assert.equal(missing.body.code,'CONFIRMACION_REQUERIDA');
 const ok=await convertir(f,r.body.revision,{confirmation_channel:'presencial',confirmed_by:'Confirmante S36 SINTÉTICO'});
 assert.equal(ok.status,200,JSON.stringify(ok.body));assert.equal(ok.body.order_id,f.order);assert.equal(ok.body.folio,r.body.folio);assert.equal(ok.body.review_status,'en_revision');
 const audit=(await owner.query("SELECT data FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2 AND action='presupuesto_convertido'",[f.lab,f.order])).rows[0].data;
 assert.equal(audit.confirmation_channel,'presencial');assert.equal(audit.confirmed_by,'Confirmante S36 SINTÉTICO');assert.equal(audit.edited,false);
});
test('CA-166: un presupuesto que duplica otra orden responde 409 DUPLICADO y no se convierte',async()=>{
 const patient='Duplicado S36 SINTÉTICO '+randomUUID();
 const b=await preparar({patient});
 const published=await publicar(b);assert.equal(published.status,200,JSON.stringify(published.body));
 // La otra orden, con el mismo dentista, paciente y trabajo, ya es pública (después de la nuestra, que publicó sin choque).
 await preparar({patient,directo:3});
 const r=await convertir(b,published.body.revision);
 assert.equal(r.status,409,JSON.stringify(r.body));assert.equal(r.body.code,'DUPLICADO');
 assert.equal((await owner.query('SELECT review_status FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[b.lab,b.order])).rows[0].review_status,'borrador');
});
