import {capturarConfiguracion,restaurarConfiguracion} from './captura-configuracion-fixture.js';
import{test,before,after}from'node:test';import assert from'node:assert/strict';import{randomUUID}from'node:crypto';import{owner,config,USERS,nuevaApp,cliente,sesion}from'./helpers.js';
let app,http,admin,f;
let configuracionPrevia;
before(async()=>{
 configuracionPrevia=await capturarConfiguracion(owner,config.labId,['comercial.precios','comercial.descuento_dentista','clientes.estados','finanzas.credito']);app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');
 const c=await owner.connect();
 try{await c.query('BEGIN');f=await fixture(c);
  for(const permission of['orders.read','orders.economy.read'])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,$3)',[f.lab,f.context,permission]);
  const list=(await c.query('SELECT id FROM price_lists WHERE laboratory_id=$1 AND is_default AND active',[f.lab])).rows[0].id;
  await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price) VALUES($1,$2,$3,'unico',100)",[f.lab,list,f.item]);
  for(const [scope,payload]of[['comercial.precios',{redondeo:'ninguno',mostrar_iva_incluido:false}],['comercial.descuento_dentista',{activo:false,aplica_sobre_precio_especial:false,tope_pct:'100'}]]){
   const next=(await c.query('SELECT(coalesce(max(revision),0)+1)::text AS rev FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[f.lab,scope])).rows[0].rev;
   await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason) VALUES($1,$2,$3,$4,$5,$6,$7)',[f.lab,scope,next,JSON.stringify(payload),USERS.admin,f.operation,'Configuración SINTÉTICA del ensayo']);
   await c.query('INSERT INTO settings_current(laboratory_id,scope,revision) VALUES($1,$2,$3) ON CONFLICT(laboratory_id,scope) DO UPDATE SET revision=excluded.revision',[f.lab,scope,next]);
  }
  await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[f.lab,USERS.admin,f.operation]);
  await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}

 const rev=(await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[f.lab,f.customer])).rows[0]?.revision??'0';
 const policy=await http.post(admin,`/api/v1/captura/clientes/${f.customer}/politicas`,{who_creates_orders:'ambos',clinic_approves_orders:false,visibility:['ordenes'],budget_visibility:'todos',budget_user_id:null,branch_required:false,expected_revision:rev,reason:'Política SINTÉTICA CA020'});assert.equal(policy.status,200,JSON.stringify(policy.body));
 const revision=(await owner.query('SELECT revision::text FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[f.lab,f.order])).rows[0].revision;const q=await http.post(admin,`/api/v1/captura/ordenes/${f.order}/cotizacion`,{context_id:f.context,expected_revision:revision,kind:'guardada',reason:null});assert.equal(q.status,201,JSON.stringify(q.body));
});after(async()=>{
 await restaurarConfiguracion(owner,config.labId,USERS.admin,configuracionPrevia??[]);await app?.close();await owner.end();});
async function fixture(c){
 const lab=config.labId,order=randomUUID(),work=randomUUID(),item=randomUUID(),line=randomUUID();
 const ctx=(await c.query("SELECT ctx.id,cp.customer_id FROM order_contexts ctx JOIN customer_profiles cp ON cp.laboratory_id=ctx.laboratory_id WHERE ctx.laboratory_id=$1 AND ctx.user_id=$2 AND ctx.kind='lab_staff' AND ctx.capture_duty='reception' AND ctx.customer_id IS NULL AND cp.code='CLN-001' LIMIT 1",[lab,USERS.recepcion])).rows[0];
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

async function context(kind,{economy=true}={}){const id=randomUUID();await owner.query('INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id)VALUES($1,$2,$3,$4,$5,$6)',[f.lab,id,USERS.admin,kind,f.customer,kind==='clinic_dentist'?f.dentist:null]);await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[f.lab,id,'orders.read']);if(economy){const insertar=owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[f.lab,id,'orders.economy.read']);if(['clinic_staff','clinic_dentist'].includes(kind))await assert.rejects(insertar,/never receive economy grants/);else await insertar;}return id;}
const path=()=>`/api/v1/captura/ordenes/${f.order}/cotizacion`;
async function read(ctx,suffix=''){return http.raw(admin,{url:path()+suffix,headers:{'x-order-context':ctx}});}
test('CA020 roles mixtos: staff/dentista con finanzas global y economía contexto erróneas no leen/cotizan ni ven recargo',async()=>{
 for(const kind of['clinic_staff','clinic_dentist']){const ctx=await context(kind);for(const suffix of['','/preview']){const r=await read(ctx,suffix);assert.equal(r.status,403,JSON.stringify(r.body));assert.equal(r.body.code,'NO_AUTORIZADO');assert.ok(!('current' in r.body));assert.ok(!('total' in r.body));}
 const before=(await owner.query('SELECT count(*)::text n FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2',[f.lab,f.order])).rows[0].n,revision=(await owner.query('SELECT revision::text FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[f.lab,f.order])).rows[0].revision;const save=await http.post(admin,path(),{context_id:ctx,expected_revision:revision,kind:'guardada',reason:null});assert.equal(save.status,403,JSON.stringify(save.body));assert.equal((await owner.query('SELECT count(*)::text n FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2',[f.lab,f.order])).rows[0].n,before);}
});
test('CA020 clinic_admin exige grant actual y política; contexto LAB legítimo mantiene lectura',async()=>{
 const ctx=await context('clinic_admin',{economy:false});assert.equal((await read(ctx)).status,403);const lab=await read(f.context);assert.equal(lab.status,200,JSON.stringify(lab.body));assert.equal(lab.body.current.quote.total,'100.00');
 await owner.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,'orders.economy.read')",[f.lab,ctx]);const allowed=await read(ctx);assert.equal(allowed.status,200,JSON.stringify(allowed.body));assert.equal(allowed.body.current.quote.total,'100.00');await owner.query("DELETE FROM order_context_grants WHERE laboratory_id=$1 AND context_id=$2 AND permission='orders.economy.read'",[f.lab,ctx]);assert.equal((await read(ctx,'/preview')).status,403);
});
