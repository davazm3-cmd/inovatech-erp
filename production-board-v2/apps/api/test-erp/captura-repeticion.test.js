import {capturarConfiguracion,restaurarConfiguracion} from './captura-configuracion-fixture.js';
import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {config,owner,USERS,nuevaApp,cliente,sesion} from './helpers.js';
import {resolverTratoRepeticion} from '../../../shared/captura-casos.mjs';
let app,http,tech,reception,admin,calidad;
let configuracionPrevia;
before(async()=>{
 configuracionPrevia=await capturarConfiguracion(owner,config.labId,['comercial.precios','clientes.estados','finanzas.credito']);app=await nuevaApp({dispatcher:false});http=cliente(app);tech=await sesion('tecnico');reception=await sesion('recepcion');admin=await sesion('admin');calidad=await sesion('calidad');});
after(async()=>{
 await restaurarConfiguracion(owner,config.labId,USERS.admin,configuracionPrevia??[]);if(app)await app.close();await owner.end();});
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
  VALUES($1,$2::uuid,1,'Paciente105SINTÉTICO '||$2::uuid::text,$3,'adulta')`,[lab,order,dentist]);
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
async function quote(c,f,{total='100.00',lineAmount='100.00',otherWork=null}={}){
 await c.query(`INSERT INTO order_quotes(laboratory_id,order_id,quote_revision,kind,base_order_revision,priced_customer_id,priced_dentist_id,
  pricing_settings_revision,total,missing_count,created_by,context_id,operation_id)
  VALUES($1,$2,1,'guardada',1,$3,$4,1,$5,0,$6,$7,$8)`,[f.lab,f.order,f.customer,f.dentist,total,USERS.admin,f.context,f.operation]);
 await c.query(`INSERT INTO order_quote_works(laboratory_id,order_id,quote_revision,work_id,work_revision,subtotal,urgency_requested,total)
  VALUES($1,$2,1,$3,1,$4,false,$4)`,[f.lab,f.order,f.work,lineAmount]);
 await c.query(`INSERT INTO order_price_lines(laboratory_id,order_id,quote_revision,line_no,work_id,work_revision,catalog_item_id,catalog_item_version,
  work_line_key,line_kind,price_key,quantity,unit_price,line_amount,price_status)
  VALUES($1,$2,1,1,$3,1,$4,1,$5,'concepto','unico',1,$6,$6,'con_precio')`,[f.lab,f.order,f.work,f.item,f.line,lineAmount]);
 if(otherWork){
  const secondLine=(await c.query('SELECT line_key FROM work_lines WHERE laboratory_id=$1 AND work_id=$2 AND work_revision=1',[f.lab,otherWork])).rows[0].line_key;
  await c.query(`INSERT INTO order_quote_works(laboratory_id,order_id,quote_revision,work_id,work_revision,subtotal,urgency_requested,total)
   VALUES($1,$2,1,$3,1,$4,false,$4)`,[f.lab,f.order,otherWork,lineAmount]);
  await c.query(`INSERT INTO order_price_lines(laboratory_id,order_id,quote_revision,line_no,work_id,work_revision,catalog_item_id,catalog_item_version,
   work_line_key,line_kind,price_key,quantity,unit_price,line_amount,price_status)
   VALUES($1,$2,1,2,$3,1,$4,1,$5,'concepto','unico',1,$6,$6,'con_precio')`,[f.lab,f.order,otherWork,f.item,secondLine,lineAmount]);
 }
 await c.query("UPDATE operations SET status='confirmed',http_status=201,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[f.lab,USERS.admin,f.operation]);
}


test('R202: permiso real de creación antes del cuerpo, no permiso económico simulado',async()=>{
 const r=await http.post(tech,`/api/v1/captura/ordenes/${randomUUID()}/repeticiones`,{invalid:true});
 assert.equal(r.status,403,JSON.stringify(r.body));
});
test('R202/V284: un motivo no fabrica política; descuento requiere porcentaje explícito',()=>{
 const reasonCatalog=[{code:'ensayo',label:'Ensayo SINTÉTICO',active:true,attributes:{causa:'laboratorio'}}];
 const missing=resolverTratoRepeticion({reasonCode:'ensayo',reasonCatalog,settings:{motivos:[]},settingsRevision:'7'});
 assert.equal(missing.error.code,'CONFIGURACION_PENDIENTE');
 const incomplete=resolverTratoRepeticion({reasonCode:'ensayo',reasonCatalog,settings:{motivos:[{codigo:'ensayo',trato:'descuento',pct:null}]},settingsRevision:'7'});
 assert.equal(incomplete.error.code,'CONFIGURACION_PENDIENTE');
});
test('R202: tablas de relación son append-only y FK de trabajos conservan versiones originales',async()=>{
 const constraints=(await owner.query(`SELECT c.conname,pg_get_constraintdef(c.oid) AS definition FROM pg_constraint c
 JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace
 WHERE n.nspname='public' AND t.relname='order_repetition_works'`)).rows;
 assert.ok(constraints.some(c=>c.definition.includes('original_work_revision')&&c.definition.includes('work_versions')));
 const triggers=(await owner.query(`SELECT t.tgname,p.proname FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_proc p ON p.oid=t.tgfoid
 WHERE c.relname IN('order_repetitions','order_repetition_works') AND NOT t.tgisinternal`)).rows;
 assert.equal(triggers.filter(t=>t.proname==='immutable_record').length,2);
});
test('CA202/CA204/CA206: repetición con NC de trabajo entregado y rechazo de NC de otro trabajo',async()=>{
 const c=await owner.connect();let f,context;const otherWork=randomUUID();
 try{
  await c.query('BEGIN');f=await fixture(c);
  await c.query('INSERT INTO works(laboratory_id,id,order_id,position) VALUES($1,$2,$3,2)',[f.lab,otherWork,f.order]);
  await c.query(`INSERT INTO work_versions(laboratory_id,work_id,work_revision,catalog_item_id,catalog_item_version,quantity,unit,details_schema_version,details,urgent)
   SELECT laboratory_id,$2,work_revision,catalog_item_id,catalog_item_version,quantity,unit,details_schema_version,details,urgent
   FROM work_versions WHERE laboratory_id=$1 AND work_id=$3 AND work_revision=1`,[f.lab,otherWork,f.work]);
  await c.query(`INSERT INTO work_lines(laboratory_id,order_id,header_revision,work_id,work_revision,line_no,line_key,catalog_item_id,catalog_item_version,arch)
   SELECT laboratory_id,order_id,header_revision,$2,work_revision,line_no,$3,catalog_item_id,catalog_item_version,arch
   FROM work_lines WHERE laboratory_id=$1 AND work_id=$4 AND work_revision=1`,[f.lab,otherWork,randomUUID(),f.work]);
  await c.query(`INSERT INTO work_line_teeth(laboratory_id,work_id,work_revision,line_no,tooth,role)
   SELECT laboratory_id,$2,work_revision,line_no,12,role FROM work_line_teeth
   WHERE laboratory_id=$1 AND work_id=$3 AND work_revision=1`,[f.lab,otherWork,f.work]);
  await quote(c,f,{total:'200.00',otherWork});
  await c.query("UPDATE order_admin SET current_quote_revision=1,amount=200,amount_source='cotizacion',revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2",[f.lab,f.order]);
  for(const permission of['orders.read','orders.economy.read'])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[f.lab,f.context,permission]);
  const status=(await c.query('SELECT status FROM customer_profiles WHERE laboratory_id=$1 AND customer_id=$2',[f.lab,f.customer])).rows[0].status;
  context=(await c.query("SELECT id FROM order_contexts WHERE laboratory_id=$1 AND user_id=$2 AND customer_id IS NULL AND capture_duty='reception' AND kind='lab_staff' LIMIT 1",[f.lab,USERS.recepcion])).rows[0].id;
  const list=(await c.query('SELECT id FROM price_lists WHERE laboratory_id=$1 AND is_default AND active',[f.lab])).rows[0].id;
  await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price)VALUES($1,$2,$3,'unico',140)",[f.lab,list,f.item]);
  await c.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'motivos_repeticion','ensayo114','Ensayo SINTÉTICO','{\"causa\":\"laboratorio\"}')",[f.lab,randomUUID()]);
  for(const [scope,payload]of[
   ['comercial.precios',{redondeo:'ninguno',mostrar_iva_incluido:false}],
   ['ordenes.repeticion',{motivos:[{codigo:'ensayo114',trato:'descuento',pct:'10'}]}],
   ['ordenes.duplicados',{valor:24,unidad:'horas'}],
   // David 2026-12-06: la repetición captura pruebas en texto libre aunque «Permitir prueba Otro» esté apagado.
   ['ordenes.pruebas',{admite_otro:false,maximo_por_trabajo:null}],
   ['clientes.estados',{[status]:{bloquea_aprobacion:false}}],
   ['finanzas.credito',{dias_credito_default:30,avisar_tope_credito:true,bloquear_con_vencido:false}],
  ]){
   const revision=(await c.query('SELECT(coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[f.lab,scope])).rows[0].revision;
   await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[f.lab,scope,revision,JSON.stringify(payload),USERS.admin,f.operation,'Configuración SINTÉTICA 114']);
   await c.query('INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision',[f.lab,scope,revision]);
  }
  await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 const date=(await owner.query("SELECT((clock_timestamp() AT TIME ZONE $1)::date+7)::text AS date",[config.laboratoryTimezone])).rows[0].date;
 const adminRevision=(await owner.query('SELECT revision::text FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[f.lab,f.order])).rows[0].revision;
 const accepted=await http.post(admin,`/api/v1/captura/ordenes/${f.order}/aceptacion`,{context_id:f.context,expected_revision:adminRevision,expected_order_revision:'1',quote_revision:'1',priority:'normal',site_id:null,observations:null,
  commitments:[f.work,otherWork].map(work_id=>({work_id,committed_due_date:date,requested_due_date_response:null,reason_code:'otro',reason:'Compromiso manual SINTÉTICO 114 sin recepción'}))});
 assert.equal(accepted.status,200,JSON.stringify(accepted.body));
 // Existing synthetic delivery, after the actual native acceptance command.
  const route=(await owner.query(`SELECT r.line_id,n.route_id,n.version,n.ordinal,n.station_id FROM route_nodes n
   JOIN production_routes r ON(r.laboratory_id,r.id)=(n.laboratory_id,n.route_id)
   WHERE n.laboratory_id=$1 ORDER BY n.ordinal LIMIT 1`,[f.lab])).rows[0];assert.ok(route,'A synthetic production route is required');
  await owner.query('INSERT INTO catalog_item_routing(laboratory_id,catalog_item_id,line_id,route_id)VALUES($1,$2,$3,$4)',[f.lab,f.item,route.line_id,route.route_id]);
 const incRev=(await owner.query('SELECT revision::text FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[f.lab,f.order])).rows[0].revision;
 const incKey=randomUUID(),incBody={context_id:f.context,expected_revision:incRev,expected_order_revision:'1',quote_revision:'1',work_ids:null},incPath=`/api/v1/captura/ordenes/${f.order}/incorporacion`;
 const inc=await http.post(admin,incPath,incBody,{key:incKey});assert.equal(inc.status,200,JSON.stringify(inc.body));assert.equal(inc.body.units.length,2);
 assert.deepEqual((await http.post(admin,incPath,incBody,{key:incKey})).body,inc.body);
 assert.equal((await owner.query("SELECT count(*)::int n FROM charges WHERE laboratory_id=$1 AND order_id=$2 AND kind='orden'",[f.lab,f.order])).rows[0].n,1);
 assert.ok((await owner.query('SELECT frozen_at FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[f.lab,f.order])).rows[0].frozen_at);
 await owner.query("UPDATE production_units SET status='entregada',quality_status='aprobada',delivered_at=clock_timestamp(),revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2",[f.lab,f.order]);
 const firstUnit=(await owner.query('SELECT id FROM production_units WHERE laboratory_id=$1 AND work_id=$2',[f.lab,f.work])).rows[0].id;
 const otherUnit=(await owner.query('SELECT id FROM production_units WHERE laboratory_id=$1 AND work_id=$2',[f.lab,otherWork])).rows[0].id;
 const nc=await http.post(calidad,'/api/v1/calidad/no-conformidades',
  {unit_id:firstUnit,severity:'mayor',description:'Defecto observado después de entrega · SINTÉTICO'});
 assert.equal(nc.status,201,JSON.stringify(nc.body));
 const linkedNc=(await owner.query(`SELECT nc.order_id,pu.work_id,pu.status FROM nonconformities nc
  JOIN production_units pu ON (pu.laboratory_id,pu.id)=(nc.laboratory_id,nc.unit_id)
  WHERE nc.laboratory_id=$1 AND nc.id=$2`,[f.lab,nc.body.nc_id])).rows[0];
 assert.deepEqual(linkedNc,{order_id:f.order,work_id:f.work,status:'entregada'});
 const ncRead=(await http.get(calidad,`/api/v1/calidad/no-conformidades?unit_id=${firstUnit}`)).body.items.find(x=>x.id===nc.body.nc_id);
 assert.equal(ncRead.work_id,f.work);

 const before=(await owner.query('SELECT revision::text,header_revision::text FROM orders WHERE laboratory_id=$1 AND id=$2',[f.lab,f.order])).rows[0];
 const newWork=randomUUID(),capture={contract_version:'2',context_id:context,customer_id:f.customer,
  header:{patient_reference:`Paciente105SINTÉTICO ${f.order}`,requesting_dentist_id:f.dentist,dentition:'adulta',received_at:null,requested_due_date:null,instructions:null},
  tooth_states:[],works:[{client_work_key:newWork,catalog_item_id:f.item,catalog_item_version:'1',quantity:'1',urgent:false,
   lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:f.item,catalog_item_version:'1',restoration_kind:'definitiva',teeth:[{tooth:11,role:'unidad'}],connectors:[]}],
   planned_proofs:[{kind:'otro',other_text:'Prueba de metal SINTÉTICA',plan_order:1}]}]};
 const body={capture,original_order_revision:before.revision,reason_code:'ensayo114',nonconformity_id:nc.body.nc_id,
  work_mappings:[{original_work_id:f.work,client_work_key:newWork}]};
 const key=randomUUID(),path=`/api/v1/captura/ordenes/${f.order}/repeticiones`;
 const blank={...body,capture:{...capture,works:[{...capture.works[0],planned_proofs:[{kind:'otro',other_text:'',plan_order:1}]}]}};
 const rejected=await http.post(reception,path,blank,{extraHeaders:{'x-order-context':context}});
 assert.ok(rejected.status>=400&&rejected.status<500,JSON.stringify(rejected.body));
 const created=await http.post(reception,path,body,{key,extraHeaders:{'x-order-context':context}});
 assert.equal(created.status,201,JSON.stringify(created.body));assert.ok(created.body.folio);assert.notEqual(created.body.order_id,f.order);
 assert.equal((await owner.query('SELECT nonconformity_id FROM order_repetitions WHERE laboratory_id=$1 AND order_id=$2',
  [f.lab,created.body.order_id])).rows[0].nonconformity_id,nc.body.nc_id);
 assert.deepEqual((await owner.query('SELECT kind,other_text FROM order_proofs WHERE laboratory_id=$1 AND order_id=$2',[f.lab,created.body.order_id])).rows,[{kind:'otro',other_text:'Prueba de metal SINTÉTICA'}]);
 assert.ok(!('total'in created.body));assert.deepEqual((await http.post(reception,path,body,{key,extraHeaders:{'x-order-context':context}})).body,created.body);
 assert.deepEqual((await owner.query('SELECT revision::text,header_revision::text FROM orders WHERE laboratory_id=$1 AND id=$2',[f.lab,f.order])).rows[0],before);
 const next=(await owner.query(`SELECT a.review_status,a.approved_at,a.frozen_at,q.total::text,
  (SELECT count(*)::int FROM business_events b WHERE b.laboratory_id=o.laboratory_id AND b.order_id=o.id AND b.type='orden_enviada') AS demands
  FROM orders o JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)
  JOIN order_quotes q ON(q.laboratory_id,q.order_id,q.quote_revision)=(a.laboratory_id,a.order_id,a.current_quote_revision)
  WHERE o.laboratory_id=$1 AND o.id=$2`,[f.lab,created.body.order_id])).rows[0];
 assert.equal(next.review_status,'en_revision');assert.equal(next.approved_at,null);assert.equal(next.frozen_at,null);
 assert.equal(next.total,'126.00');assert.equal(next.demands,0);
 // La otra UP pertenece a la misma orden original, pero su trabajo no se repite.
 const otherNc=await http.post(calidad,'/api/v1/calidad/no-conformidades',
  {unit_id:otherUnit,severity:'mayor',description:'Defecto de otro trabajo · SINTÉTICO'});
 assert.equal(otherNc.status,201,JSON.stringify(otherNc.body));
 const wrong=await http.post(reception,path,{...body,nonconformity_id:otherNc.body.nc_id},
  {extraHeaders:{'x-order-context':context}});
 assert.deepEqual([wrong.status,wrong.body.code],[422,'ORIGEN_CALIDAD_INVALIDO']);
 // BAR-11 (David, 2026-12-06): repetir como barra sin el pilar del implante ni color da 422 y no crea la orden.
 const barra=randomUUID(),sfx=randomUUID().slice(0,8),sistema='rep_bar11_sis_'+sfx,conexion='rep_bar11_con_'+sfx;
 {const cc=await owner.connect();try{await cc.query('BEGIN');
 await cc.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'barras')",[f.lab,barra]);
 await cc.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days,implant_data_policy,size_axis)
  VALUES($1,$2,1,'Barra repetición SINTÉTICA','arcada','sin-detalles-v1',true,true,'principal','rep-bar11-'||$3,'arcada','incluye_material','definitiva',0,'obligatorio','sin_tamano')`,[f.lab,barra,sfx]);
 await cc.query("INSERT INTO catalog_item_version_roles(laboratory_id,item_id,version,role,admits_normal,admits_ausente,admits_implante)VALUES($1,$2,1,'anclaje_componente',false,false,true)",[f.lab,barra]);
 await cc.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'implante_sistemas',$3,'Sistema SINTÉTICO','{}'::jsonb)",[f.lab,randomUUID(),sistema]);
 await cc.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'implante_conexiones',$3,'Conexión SINTÉTICA',$4::jsonb)",[f.lab,randomUUID(),conexion,JSON.stringify({sistema})]);
 await cc.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'elementos_enviados',$3,'Modelo SINTÉTICO',$4::jsonb)ON CONFLICT DO NOTHING",[f.lab,randomUUID(),'rep_bar11_'+sfx,JSON.stringify({tipos_trabajo:['barras'],avisar_si_falta_en:[]})]);
  await cc.query('COMMIT');}catch(e){await cc.query('ROLLBACK');throw e;}finally{cc.release();}}
 const implante=tooth=>({tooth,state:'implante',implant_system_catalog:'implante_sistemas',implant_system_code:sistema,implant_connection_catalog:'implante_conexiones',implant_connection_code:conexion});
 const barraWork=randomUUID(),barraCapture={...capture,header:{...capture.header,patient_reference:'Paciente BAR-11 repetición '+sfx},tooth_states:[implante(13),implante(16)],
  works:[{client_work_key:barraWork,catalog_item_id:barra,catalog_item_version:'1',quantity:'1',urgent:false,
   lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:barra,catalog_item_version:'1',arch:'superior',restoration_kind:'definitiva',teeth:[{tooth:13,role:'anclaje_componente'},{tooth:16,role:'anclaje_componente'}],connectors:[]}]}]};
 const ordersBefore=(await owner.query('SELECT count(*)::int n FROM order_repetitions WHERE laboratory_id=$1 AND original_order_id=$2',[f.lab,f.order])).rows[0].n;
 const incompleta=await http.post(reception,path,{...body,nonconformity_id:null,capture:barraCapture,work_mappings:[{original_work_id:f.work,client_work_key:barraWork}]},{extraHeaders:{'x-order-context':context}});
 assert.equal(incompleta.status,422,JSON.stringify(incompleta.body));assert.equal(incompleta.body.code,'DATOS_BARRA_INCOMPLETOS');
 assert.match(incompleta.body.message,/implante 13: falta la altura del pilar del implante y el diámetro del pilar del implante\./);
 assert.match(incompleta.body.message,/elige el color en el colorímetro/);
 assert.equal((await owner.query('SELECT count(*)::int n FROM order_repetitions WHERE laboratory_id=$1 AND original_order_id=$2',[f.lab,f.order])).rows[0].n,ordersBefore,'no se creó la repetición');
});
