import {capturarConfiguracion,restaurarConfiguracion} from './captura-configuracion-fixture.js';
import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,config,USERS,nuevaApp,cliente,sesion} from './helpers.js';
import {resolverTratoRepeticion} from '../../../shared/captura-casos.mjs';
import {requireSettings} from '../src/comun.js';
let app,http,admin,tech;
let configuracionPrevia;
before(async()=>{
 configuracionPrevia=await capturarConfiguracion(owner,config.labId,['comercial.precios','comercial.descuento_dentista','ordenes.repeticion','clientes.estados','finanzas.credito']);app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');tech=await sesion('tecnico');});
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

// Este archivo cambia ajustes compartidos (comercial.precios, ordenes.repeticion): corre en grupo aislado.
async function ajustar(scope,payload){
 const c=await owner.connect();
 try{await c.query('BEGIN');
  const operation=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash) VALUES($1,$2,$3,'guardarConfiguracion','s29config')",[config.labId,USERS.admin,operation]);
  const rev=(await c.query('SELECT(coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[config.labId,scope])).rows[0].revision;
  await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason) VALUES($1,$2,$3,$4,$5,$6,$7)',[config.labId,scope,rev,JSON.stringify(payload),USERS.admin,operation,'Ensayo CA-111 SINTÉTICO']);
  await c.query('INSERT INTO settings_current(laboratory_id,scope,revision) VALUES($1,$2,$3) ON CONFLICT(laboratory_id,scope) DO UPDATE SET revision=excluded.revision',[config.labId,scope,rev]);
  await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[config.labId,USERS.admin,operation]);
  await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}
test('CA-111: con comercial.precios vacío la cotización da 409 CONFIGURACION_PENDIENTE y no se supone un valor',async()=>{
 const f=await prepararApi(900);
 await ajustar('comercial.precios',{});
 const url=`/api/v1/captura/ordenes/${f.order}/cotizacion/preview`;
 const vista=await http.raw(admin,{method:'GET',url,headers:{'x-order-context':f.context}});
 assert.equal(vista.status,409,JSON.stringify(vista.body));assert.equal(vista.body.code,'CONFIGURACION_PENDIENTE');
 await ajustar('comercial.precios',{redondeo:'ninguno',mostrar_iva_incluido:false});
 const ok=await http.raw(admin,{method:'GET',url,headers:{'x-order-context':f.context}});
 assert.equal(ok.status,200,JSON.stringify(ok.body));
});
test('CA-111: ordenes.repeticion vacío o sin fijar da 409 CONFIGURACION_PENDIENTE sin suponer trato',async()=>{
 const motivos=[{code:'ensayo111',label:'Ensayo SINTÉTICO',active:true,attributes:{causa:'laboratorio'}}];
 await ajustar('ordenes.repeticion',{});
 const c=await owner.connect();
 try{
  const actual=await requireSettings(c,config,'ordenes.repeticion');
  const trato=resolverTratoRepeticion({reasonCode:'ensayo111',reasonCatalog:motivos,settings:actual.payload,settingsRevision:actual.revision});
  assert.equal(trato.error?.code,'CONFIGURACION_PENDIENTE');assert.equal(trato.error?.status,409);
  await assert.rejects(requireSettings(c,config,'ordenes.repeticion_sin_fijar'),e=>e.status===409&&e.code==='CONFIGURACION_PENDIENTE');
 }finally{c.release();}
});
