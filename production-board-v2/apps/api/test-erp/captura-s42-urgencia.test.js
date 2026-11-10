import {capturarConfiguracion,restaurarConfiguracion} from './captura-configuracion-fixture.js';
import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,config,USERS,nuevaApp,cliente,sesion} from './helpers.js';
let app,http,admin,tech,enviada=true;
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
 await c.query(`INSERT INTO orders(laboratory_id,id,captured_by,submitted_by,contract_version,customer_id,capture_context_id,submitted_context_id,capture_schema,submitted_at)
  VALUES($1,$2,$3,CASE WHEN $6 THEN $3::uuid END,2,$4,$5,CASE WHEN $6 THEN $5::uuid END,'captura-v1',CASE WHEN $6 THEN clock_timestamp() END)`,[lab,order,USERS.recepcion,ctx.customer_id,ctx.id,enviada]);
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
const urgencia=f=>`/api/v1/captura/ordenes/${f.order}/urgencia`;
const cuerpoUrg=(f,extra={})=>({context_id:f.context,expected_revision:'0',work_id:f.work,pct:'30.5',reason:'Urgencia SINTÉTICA',...extra});
// CA-130 / R-130 (S42): al marcar o cambiar el % de urgencia se avisa a quien ve importes en la clínica.
async function destinatario(f,{economia}){
 const user=randomUUID(),ctx=randomUUID();
 const portal=await owner.query("UPDATE customer_portal_settings SET capture_confirmed_at=coalesce(capture_confirmed_at,clock_timestamp()),visibility=ARRAY(SELECT DISTINCT unnest(visibility||ARRAY['ordenes'])),budget_visibility='todos',budget_user_id=NULL,revision=revision+1 WHERE laboratory_id=$1 AND customer_id=$2",[f.lab,f.customer]);
 assert.equal(portal.rowCount,1);
 await owner.query("INSERT INTO users(laboratory_id,id,display_name)VALUES($1,$2,'Clínica urgencia SINTÉTICA')",[f.lab,user]);
 await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'clinic_admin',$4)",[f.lab,ctx,user,f.customer]);
 for(const p of economia?['orders.read','orders.economy.read']:['orders.read'])await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[f.lab,ctx,p]);
 return {user,ctx};
}
const avisos=(f,user)=>owner.query("SELECT n.title,n.body,m.requires_economy FROM notifications n JOIN capture_change_notice_contexts m ON(m.laboratory_id,m.notification_id)=(n.laboratory_id,n.id) WHERE m.laboratory_id=$1 AND m.order_id=$2 AND m.user_id=$3 ORDER BY n.created_at",[f.lab,f.order,user]).then(r=>r.rows);
test('CA-130: marcar % avisa solo a la clínica que ve importes (decisión 23); sin permiso económico no recibe',async()=>{
 const f=await prepararApi(900,true);
 const con=await destinatario(f,{economia:true}),sin=await destinatario(f,{economia:false});
 const ok=await http.post(admin,urgencia(f),cuerpoUrg(f));assert.equal(ok.status,200,JSON.stringify(ok.body));
 const a=await avisos(f,con.user);assert.equal(a.length,1,JSON.stringify(a));
 // Decisión 23 de cierre (David, 2026-10-21): «Urgencia fijada · {folio}» / «{n} % en {trabajo}».
 assert.match(a[0].title,/^Urgencia fijada · \S+$/);assert.equal(a[0].requires_economy,true);
 assert.equal(a[0].body,'30.5 % en Trabajo 1');
 assert.deepEqual(await avisos(f,sin.user),[]);
});
test('CA-130: cambiar el % de nuevo avisa otra vez con el % nuevo (decisión 23)',async()=>{
 const f=await prepararApi(900,true);
 const con=await destinatario(f,{economia:true});
 const uno=await http.post(admin,urgencia(f),cuerpoUrg(f,{pct:'30'}));assert.equal(uno.status,200,JSON.stringify(uno.body));const rev=uno.body.revision;
 const dos=await http.post(admin,urgencia(f),cuerpoUrg(f,{pct:'25',expected_revision:rev}));assert.equal(dos.status,200,JSON.stringify(dos.body));
 const a=await avisos(f,con.user);assert.equal(a.length,2,JSON.stringify(a));
 assert.equal(a[0].body,'30 % en Trabajo 1');assert.equal(a[1].body,'25 % en Trabajo 1');assert.match(a[1].title,/^Urgencia fijada · \S+$/);
});
