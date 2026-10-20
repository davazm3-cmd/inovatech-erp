import {habilitarUrgenciaClientesSintetica} from './captura-configuracion-fixture.js';
import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,config,USERS,nuevaApp,cliente,sesion} from './helpers.js';
import {capturarConfiguracion,restaurarConfiguracion} from './captura-configuracion-fixture.js';
import {prepararContextoSondas,conceptoSonda,definicionSonda,lineaSonda,trabajoSonda,cuerpoSonda} from './captura-paridad-clinica-builder.mjs';

// S30-T5: cierre de huecos de T1/T2 (R-236 texto opcional con motivo de lista, V-056/V-087/V-327 en aceptación, R-130 al quitar urgencia).
const CODIGO_DESCUENTO='s30t5_prueba';
let app,http,admin,configuracionPrevia,env;
before(async()=>{await habilitarUrgenciaClientesSintetica(owner,config.labId,USERS.admin);
 configuracionPrevia=await capturarConfiguracion(owner,config.labId,['clientes.estados','finanzas.credito','ordenes.duplicados','laboratorio.calendario','comercial.precios','comercial.descuento_dentista']);
 // La tabla de motivos es inmutable: el motivo de lista de descuento solo existe durante esta prueba.
 await owner.query("INSERT INTO capture_system_reasons(kind,code,label)VALUES('descuento',$1,'Prueba S30-T5') ON CONFLICT DO NOTHING",[CODIGO_DESCUENTO]);
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');env=await prepararContextoSondas(http,admin);
});
after(async()=>{
 try{
  const c=await owner.connect();
  try{await c.query('BEGIN');await c.query('ALTER TABLE capture_system_reasons DISABLE TRIGGER immutable_capture_reason');
   await c.query("DELETE FROM capture_system_reasons WHERE kind='descuento' AND code=$1",[CODIGO_DESCUENTO]);
   await c.query('ALTER TABLE capture_system_reasons ENABLE TRIGGER immutable_capture_reason');await c.query('COMMIT');}
  catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
  await restaurarConfiguracion(owner,config.labId,USERS.admin,configuracionPrevia??[]);
 }finally{if(app)await app.close();await owner.end();}
});

async function fixture(c,{receivedAt=null,urgent=false,days=0}={}){
 const lab=config.labId,order=randomUUID(),work=randomUUID(),item=randomUUID(),line=randomUUID();
 const ctx=(await c.query("SELECT oc.id,cd.customer_id FROM order_contexts oc JOIN customer_dentists cd ON cd.laboratory_id=oc.laboratory_id AND cd.active WHERE oc.laboratory_id=$1 AND oc.user_id=$2 AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND oc.customer_id IS NULL ORDER BY cd.customer_id LIMIT 1",[lab,USERS.recepcion])).rows[0];
 const dentist=(await c.query('SELECT dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND active LIMIT 1',[lab,ctx.customer_id])).rows[0].dentist_id;
 await c.query("INSERT INTO catalog_items(laboratory_id,id,category) VALUES($1,$2,'fija')",[lab,item]);
 await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)
  VALUES($1,$2,1,'Concepto305SINTÉTICO','pieza','sin-detalles-v1',true,true,'principal','concepto305','pieza','no_aplica','definitiva',$3)`,[lab,item,days]);
 await c.query("INSERT INTO catalog_item_version_roles VALUES($1,$2,1,'unidad',true,false,false)",[lab,item]);
 await c.query(`INSERT INTO orders(laboratory_id,id,captured_by,submitted_by,contract_version,customer_id,capture_context_id,submitted_context_id,capture_schema)
  VALUES($1,$2,$3,$3,2,$4,$5,$5,'captura-v1')`,[lab,order,USERS.recepcion,ctx.customer_id,ctx.id]);
 await c.query(`INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,patient_reference,requesting_dentist_id,dentition,received_at)
  VALUES($1,$2::uuid,1,'Paciente305SINTÉTICO '||$2::uuid::text,$3,'adulta',$4)`,[lab,order,dentist,receivedAt]);
 await c.query('INSERT INTO works(laboratory_id,id,order_id,position) VALUES($1,$2,$3,1)',[lab,work,order]);
 await c.query(`INSERT INTO work_versions(laboratory_id,work_id,work_revision,catalog_item_id,catalog_item_version,quantity,unit,details_schema_version,details,urgent)
  VALUES($1,$2,1,$3,1,1,'pieza','sin-detalles-v1','{}',$4)`,[lab,work,item,urgent]);
 await c.query(`INSERT INTO work_lines(laboratory_id,order_id,header_revision,work_id,work_revision,line_no,line_key,catalog_item_id,catalog_item_version,arch)
  VALUES($1,$2,1,$3,1,1,$4,$5,1,'superior')`,[lab,order,work,line,item]);
 await c.query("INSERT INTO work_line_teeth(laboratory_id,work_id,work_revision,line_no,tooth,role) VALUES($1,$2,1,1,11,'unidad')",[lab,work]);
 await c.query("INSERT INTO order_sent_items(laboratory_id,order_id,header_revision,item_no,kind,label,other_text)VALUES($1,$2,1,1,'otro','Otro','Modelo SINTÉTICO')",[lab,order]);
 const context=randomUUID();
 await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id) VALUES($1,$2,$3,'lab_staff',$4)",[lab,context,USERS.admin,ctx.customer_id]);
 for(const permission of['orders.read','orders.economy.read'])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,$3)',[lab,context,permission]);
 const operation=randomUUID();await c.query(`INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)
  VALUES($1,$2,$3,'guardarCotizacionCaptura','305sintetico')`,[lab,USERS.admin,operation]);
 return{lab,order,work,item,line,dentist,context,operation,customer:ctx.customer_id};
}
async function cotizar(c,f,{urgencia=false}={}){
 await c.query(`INSERT INTO order_quotes(laboratory_id,order_id,quote_revision,kind,base_order_revision,priced_customer_id,priced_dentist_id,
  pricing_settings_revision,dentist_discount_settings_revision,total,missing_count,created_by,context_id,operation_id)
  VALUES($1,$2,1,'guardada',1,$3,$4,1,1,100,0,$5,$6,$7)`,[f.lab,f.order,f.customer,f.dentist,USERS.admin,f.context,f.operation]);
 await c.query(`INSERT INTO order_quote_works(laboratory_id,order_id,quote_revision,work_id,work_revision,subtotal,urgency_requested,total) VALUES($1,$2,1,$3,1,100,$4,100)`,[f.lab,f.order,f.work,urgencia]);
 await c.query(`INSERT INTO order_price_lines(laboratory_id,order_id,quote_revision,line_no,work_id,work_revision,catalog_item_id,catalog_item_version,work_line_key,line_kind,price_key,quantity,unit_price,line_amount,price_status)
  VALUES($1,$2,1,1,$3,1,$4,1,$5,'concepto','unico',1,100,100,'con_precio')`,[f.lab,f.order,f.work,f.item,f.line]);
 await c.query("UPDATE operations SET status='confirmed',http_status=201,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[f.lab,USERS.admin,f.operation]);
 await c.query("UPDATE order_admin SET current_quote_revision=1,amount=100,amount_source='cotizacion',revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2",[f.lab,f.order]);
}
async function ajustes(c,f){
 const status=(await c.query('SELECT status FROM customer_profiles WHERE laboratory_id=$1 AND customer_id=$2',[f.lab,f.customer])).rows[0].status;
 const dias=[1,2,3,4,5];
 for(const [scope,payload]of[['clientes.estados',{[status]:{bloquea_aprobacion:false}}],['finanzas.credito',{bloquear_con_vencido:false}],['ordenes.duplicados',{valor:24,unidad:'horas'}],
  ['laboratorio.calendario',{vigente_desde:'2020-01-01',dias_laborables:dias,dias_no_laborables:[],dias_abiertos_extraordinarios:[]}]]){
  const actual=(await c.query('SELECT v.payload FROM settings_current s JOIN settings_versions v USING(laboratory_id,scope,revision) WHERE s.laboratory_id=$1 AND s.scope=$2',[f.lab,scope])).rows[0]?.payload??{};
  const rev=(await c.query('SELECT(coalesce(max(revision),0)+1)::text AS rev FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[f.lab,scope])).rows[0].rev;
  const op=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result)VALUES($1,$2,$3,'guardarConfiguracion','SINTETICO-305','confirmed',200,'{}')",[f.lab,USERS.admin,op]);
  await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason) VALUES($1,$2,$3,$4,$5,$6,$7)',[f.lab,scope,rev,JSON.stringify(scope==='laboratorio.calendario'?payload:{...actual,...payload}),USERS.admin,op,'Configuración SINTÉTICA S30-T5']);
  await c.query('INSERT INTO settings_current(laboratory_id,scope,revision) VALUES($1,$2,$3) ON CONFLICT(laboratory_id,scope) DO UPDATE SET revision=excluded.revision',[f.lab,scope,rev]);
 }
}
async function preparar(opciones,{urgencia=false}={}){
 const c=await owner.connect();let f;
 try{await c.query('BEGIN');f=await fixture(c,opciones);await cotizar(c,f,{urgencia});await ajustes(c,f);await c.query('COMMIT');}
 catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 return f;
}
const hoy=async()=>(await owner.query("SELECT (clock_timestamp() AT TIME ZONE $1)::date::text AS d",[config.laboratoryTimezone])).rows[0].d;
const suma=async(dias)=>(await owner.query("SELECT ((clock_timestamp() AT TIME ZONE $1)::date+$2::int)::text AS d",[config.laboratoryTimezone,dias])).rows[0].d;
const rutaAceptacion=f=>`/api/v1/captura/ordenes/${f.order}/aceptacion`;
const cuerpoAceptacion=async(f,compromisos)=>({context_id:f.context,expected_revision:(await owner.query('SELECT revision::text FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[f.lab,f.order])).rows[0].revision,
 expected_order_revision:'1',quote_revision:'1',priority:'normal',site_id:null,observations:null,commitments:compromisos});

test('V-087: aceptar con un trabajo urgente sin % es 409 ACEPTACION_INCOMPLETA con subcódigo y texto',async()=>{
 const f=await preparar({receivedAt:new Date().toISOString(),urgent:true},{urgencia:true});
 const r=await http.post(admin,rutaAceptacion(f),await cuerpoAceptacion(f,[{work_id:f.work,committed_due_date:await suma(7),requested_due_date_response:null,reason_code:'otro',reason:'Compromiso SINTÉTICO'}]));
 assert.equal(r.status,409,JSON.stringify(r.body));assert.equal(r.body.code,'ACEPTACION_INCOMPLETA');assert.equal(r.body.subcode,'URGENCIA_SIN_PORCENTAJE',JSON.stringify(r.body));
 const e=r.body.acceptance_errors.find(x=>x.code==='URGENCIA_SIN_PORCENTAJE');assert.ok(e,JSON.stringify(r.body));
 assert.ok(e.message.includes('1')&&!e.message.includes('?'),e.message);
});

test('V-056/V-327: compromiso distinto de la propuesta sin motivo es AVISO_SIN_MOTIVO con plazo y concepto, sin «?»',async()=>{
 const f=await preparar({receivedAt:new Date().toISOString(),days:3});
 const r=await http.post(admin,rutaAceptacion(f),await cuerpoAceptacion(f,[{work_id:f.work,committed_due_date:await hoy(),requested_due_date_response:null,reason_code:null,reason:null}]));
 assert.equal(r.status,409,JSON.stringify(r.body));
 const e=r.body.acceptance_errors.find(x=>x.code==='AVISO_SIN_MOTIVO');assert.ok(e,JSON.stringify(r.body));
 assert.ok(!e.message.includes('?'),e.message);assert.ok(e.message.includes('3 días hábiles de «Concepto305SINTÉTICO»'),e.message);
});

test('R-236: aceptar y ajustar el compromiso con motivo de la lista y sin texto guarda el motivo sin texto',async()=>{
 const f=await preparar({receivedAt:new Date().toISOString()});
 const aceptada=await http.post(admin,rutaAceptacion(f),await cuerpoAceptacion(f,[{work_id:f.work,committed_due_date:await suma(7),requested_due_date_response:null,reason_code:'urgencia',reason:null}]));
 assert.equal(aceptada.status,200,JSON.stringify(aceptada.body));
 const ruta=`/api/v1/captura/ordenes/${f.order}/ajustes-administrativos`;
 const meta=await http.raw(admin,{url:ruta,headers:{'x-order-context':f.context}});assert.equal(meta.status,200,JSON.stringify(meta.body));
 const ok=await http.post(admin,ruta,{context_id:f.context,kind:'compromiso',expected_revision:meta.body.revision,expected_admin_revision:meta.body.admin_revision,work_id:f.work,committed_due_date:await suma(8),reason_code:'urgencia'},{extraHeaders:{'x-order-context':f.context}});
 assert.equal(ok.status,200,JSON.stringify(ok.body));
 const fila=(await owner.query('SELECT reason_code,reason_label,reason FROM work_commitment_changes WHERE laboratory_id=$1 AND work_id=$2 ORDER BY at DESC,id DESC LIMIT 1',[f.lab,f.work])).rows[0];
 assert.equal(fila.reason_code,'urgencia');assert.ok(fila.reason_label);assert.equal(fila.reason,null);
 const otro=await http.post(admin,ruta,{context_id:f.context,kind:'compromiso',expected_revision:meta.body.revision,expected_admin_revision:String(BigInt(meta.body.admin_revision)+1n),work_id:f.work,committed_due_date:await suma(9),reason_code:'otro'},{extraHeaders:{'x-order-context':f.context}});
 assert.equal(otro.status,422,JSON.stringify(otro.body));assert.equal(otro.body.code,'MOTIVO_REQUERIDO');
});

test('R-236: descuento con motivo de la lista y sin texto se guarda; «Otro» sigue exigiendo texto',async()=>{
 const f=await preparar({});
 const ruta=`/api/v1/captura/ordenes/${f.order}/comercial`;
 const cuerpo=extra=>({context_id:f.context,expected_revision:'0',work_line_key:f.line,line_kind:'concepto',price_key:'unico',action:'descuento',pct:'10',amount:null,reason_code:CODIGO_DESCUENTO,reason:null,...extra});
 const otro=await http.post(admin,ruta,cuerpo({reason_code:'otro'}));assert.equal(otro.status,422,JSON.stringify(otro.body));assert.equal(otro.body.code,'MOTIVO_REQUERIDO');
 const ok=await http.post(admin,ruta,cuerpo({}));assert.equal(ok.status,200,JSON.stringify(ok.body));
 const d=(await owner.query('SELECT discount FROM capture_commercial_versions WHERE laboratory_id=$1 AND order_id=$2',[f.lab,f.order])).rows[0].discount;
 assert.equal(d.motivo_codigo,CODIGO_DESCUENTO);assert.equal(d.motivo_etiqueta,'Prueba S30-T5');assert.ok(!d.motivo);
});

test('R-130/CA-130: al quitar la urgencia el % se vacía y la auditoría conserva el anterior',async()=>{
 const item=await conceptoSonda(env,definicionSonda());
 const line=lineaSonda(item,{arch:'superior',teeth:[{tooth:11,role:'unidad'}]});
 const body=cuerpoSonda(env,[{...trabajoSonda(item,line),urgent:true}]);
 const saved=await env.post('/api/v1/captura/ordenes',body);assert.equal(saved.status,201,JSON.stringify(saved.body));
 const id=saved.body.order_id,workId=saved.body.works[0].work_id;
 // work_admin nace al fijar el % (capture_guardar_urgencia); aquí se siembra igual con el propietario.
 await owner.query('INSERT INTO work_admin(laboratory_id,work_id,order_id,urgency_pct,urgency_set_by,urgency_set_at) VALUES($1,$2,$3,30,$4,clock_timestamp())',[config.labId,workId,id,USERS.admin]);
 const dto=await env.dto(id);
 const next=structuredClone(body);next.expected_revision=dto.revision;next.reason='Quitar urgencia SINTÉTICA';next.works[0].work_id=workId;next.works[0].urgent=false;
 const r=await env.post(`/api/v1/captura/ordenes/${id}`,next);assert.equal(r.status,200,JSON.stringify(r.body));
 const a=(await owner.query('SELECT urgency_pct,urgency_set_by,urgency_set_at FROM work_admin WHERE laboratory_id=$1 AND work_id=$2',[config.labId,workId])).rows[0];
 assert.deepEqual([a.urgency_pct,a.urgency_set_by,a.urgency_set_at],[null,null,null]);
 const aud=(await owner.query("SELECT data FROM audit_entries WHERE laboratory_id=$1 AND action='urgencia_porcentaje_modificado' AND entity_id=$2",[config.labId,workId])).rows;
 assert.equal(aud.length,1);assert.equal(Number(aud[0].data.antes.pct),30);assert.equal(aud[0].data.despues.pct,null);
});
