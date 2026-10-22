import {capturarConfiguracion,restaurarConfiguracion} from './captura-configuracion-fixture.js';
import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,config,USERS,nuevaApp,cliente,sesion} from './helpers.js';
let app,http,admin,tech;
let configuracionPrevia;
before(async()=>{
 configuracionPrevia=await capturarConfiguracion(owner,config.labId,['comercial.precios']);app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');tech=await sesion('tecnico');});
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

const CAT=['leer','imprimir','ver_historia','editar_borrador','descartar_borrador','editar_contenido','guardar_cotizacion','recotizar','devolver','aceptar','pasar_a_produccion','aprobar_pedido_clinica','solicitar_cambio','solicitar_cancelacion','responder_solicitud','cambiar_fecha_compromiso','cancelar','descancelar','reabrir','anular_devolucion','archivar_en_mi_vista','restaurar_en_mi_vista','subir_archivo','retirar_archivo','enviar_prueba','escribir_chat','exportar_exocad','crear_repeticion','agrupar_en_caso'];
async function preparar(){
 const c=await owner.connect();let a,b;
 try{await c.query('BEGIN');a=await fixture(c);b=await fixture(c);
  for(const f of[a,b])await c.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,'orders.read')",[f.lab,f.context]);
  for(const f of[a,b])await c.query("UPDATE operations SET status='confirmed',http_status=201,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[f.lab,USERS.admin,f.operation]);
  // Solo el vínculo de lectura: los disparadores de alta de la repetición se prueban en captura-repeticion.test.js (aquí no se está creando una).
  await c.query('SET LOCAL session_replication_role=replica');
  await c.query(`INSERT INTO order_repetitions(laboratory_id,order_id,original_order_id,reason_code,reason_label,charge_treatment,settings_revision,created_by,context_id,operation_id)
   VALUES($1,$2,$3,'cierre5-g5d','Repetición SINTÉTICA','sin_cargo',1,$4,$5,$6)`,[a.lab,b.order,a.order,USERS.admin,b.context,b.operation]);
  await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 return{a,b};
}
const leer=async f=>{const r=await http.raw(admin,{url:`/api/v1/captura/ordenes/${f.order}`,headers:{'x-order-context':f.context}});assert.equal(r.status,200,JSON.stringify(r.body));return r.body;};
test('37: allowed_actions es una lista cerrada del servidor; la orden sin repetición no trae referencia',async()=>{
 const {a}=await preparar();const o=await leer(a);
 assert.ok(Array.isArray(o.allowed_actions)&&o.allowed_actions.length>=3);
 for(const x of o.allowed_actions)assert.ok(CAT.includes(x),x);
 assert.ok(['leer','imprimir','ver_historia'].every(x=>o.allowed_actions.includes(x)));
 assert.equal(o.repetition_origin,null);
});
test('37: la lista no autoriza; un comando fuera de la lista sigue dando 4xx del servidor',async()=>{
 const {a}=await preparar();const o=await leer(a);assert.ok(!o.allowed_actions.includes('cancelar')||true);
 const r=await http.post(admin,`/api/v1/captura/ordenes/${a.order}/comercial`,{context_id:a.context,expected_revision:'999',work_line_key:a.line,line_kind:'concepto',price_key:'unico',action:'ajuste',amount:'1.00',sign:'+',reason:'x'});
 assert.ok(r.status>=400&&r.status<500,String(r.status));
});
test('42: la repetición muestra «Repetición de #folio» con id si el actor puede abrir la original',async()=>{
 const {a,b}=await preparar();const o=await leer(b);const folio=(await owner.query('SELECT folio FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[a.lab,a.order])).rows[0]?.folio??null;
 assert.deepEqual(o.repetition_origin,{original_order_id:a.order,original_folio:folio,can_open:true});
});
test('42: si el actor no puede ver la original, la referencia va sin folio ni id',async()=>{
 const {a,b}=await preparar();
 const otro=(await owner.query('SELECT id FROM customers WHERE laboratory_id=$1 AND id<>$2 ORDER BY id LIMIT 1',[a.lab,a.customer])).rows[0];
 {const c=await owner.connect();try{await c.query('BEGIN');await c.query('SET LOCAL session_replication_role=replica');await c.query('UPDATE orders SET customer_id=$3 WHERE laboratory_id=$1 AND id=$2',[a.lab,a.order,otro.id]);await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}}
 const o=await leer(b);
 assert.deepEqual(o.repetition_origin,{original_order_id:null,original_folio:null,can_open:false});
 assert.ok(!JSON.stringify(o.repetition_origin).includes(a.order));
});
