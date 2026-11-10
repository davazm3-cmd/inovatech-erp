import {habilitarUrgenciaClientesSintetica} from './captura-configuracion-fixture.js';
import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,config,USERS,nuevaApp,cliente,sesion} from './helpers.js';
import {capturarConfiguracion,restaurarConfiguracion} from './captura-configuracion-fixture.js';
const kinds=['clinic_admin','clinic_staff','clinic_dentist','independent_dentist'];
let app,http,session,clinic,independent,contexts={},orders={},accepted={},drafts={},labContexts={},item,elementCode,previousSettings;
const lab=config.labId;
const read=(kind,id)=>http.raw(session,{url:`/api/v1/captura/ordenes/${id}`,headers:{'x-order-context':contexts[kind]}});
const req=(kind,id,request_kind,revision)=>http.post(session,`/api/v1/captura/ordenes/${id}/solicitudes-cambio`,
 {context_id:contexts[kind],expected_order_revision:revision,request_kind,reason:`Solicitud ${kind} SINTÉTICA`},
 {extraHeaders:{'x-order-context':contexts[kind]}});
const count=id=>owner.query('SELECT count(*)::int AS n FROM order_change_requests WHERE laboratory_id=$1 AND order_id=$2',[lab,id]).then(r=>r.rows[0].n);
before(async()=>{await habilitarUrgenciaClientesSintetica(owner,config.labId,USERS.admin);
 previousSettings=await capturarConfiguracion(owner,lab,['comercial.precios','comercial.descuento_dentista','clientes.independientes','ordenes.duplicados','clientes.estados','finanzas.credito','laboratorio.calendario']);
 app=await nuevaApp({dispatcher:false});http=cliente(app);session=await sesion('admin');
 const eligible=(await owner.query(`SELECT o.id,o.customer_id,h.requesting_dentist_id AS dentist_id,cu.kind FROM orders o
  JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)
  JOIN order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
  JOIN customers cu ON(cu.laboratory_id,cu.id)=(o.laboratory_id,o.customer_id)
  WHERE o.laboratory_id=$1 AND a.approved_at IS NOT NULL AND a.cancelled_at IS NULL AND a.delivered_at IS NULL
  ORDER BY o.id`,[lab])).rows;
 const clinicRows=eligible.filter(row=>row.kind==='clinic'),independentRows=eligible.filter(row=>row.kind==='independent_dentist');
 assert.ok(clinicRows.length>=3&&independentRows.length>=1,'semilla de órdenes aceptadas SINTÉTICAS');
 clinic=clinicRows[0];independent=independentRows[0];
 const sameClinic=clinicRows.filter(row=>row.customer_id===clinic.customer_id);assert.ok(sameClinic.length>=3);
 accepted={clinic_admin:sameClinic[0].id,clinic_staff:sameClinic[1].id,clinic_dentist:sameClinic[2].id,independent_dentist:independent.id};
 const revision=(await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[lab,clinic.customer_id])).rows[0]?.revision??'0';
 const policy=await http.post(session,`/api/v1/captura/clientes/${clinic.customer_id}/politicas`,{who_creates_orders:'ambos',clinic_approves_orders:false,visibility:['ordenes'],budget_visibility:'todos',budget_user_id:null,branch_required:false,expected_revision:revision,reason:'P1–P5 SINTÉTICO'});assert.equal(policy.status,200,JSON.stringify(policy.body));
 const c=await owner.connect();try{await c.query('BEGIN');item=randomUUID();
 await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'fija')",[lab,item]);
 await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)
  VALUES($1,$2,1,'Concepto P1 SINTÉTICO','pieza','sin-detalles-v1',true,true,'principal','concepto-p1-sintetico','pieza','no_aplica','definitiva',0)`,[lab,item]);
 await c.query("INSERT INTO catalog_item_version_roles VALUES($1,$2,1,'unidad',true,false,false)",[lab,item]);
 elementCode=`modelo-p1p5-${randomUUID().slice(0,8)}`;
 await c.query('INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,$3,$4,$5,$6)',
  [lab,randomUUID(),'elementos_enviados',elementCode,'Modelo P1–P5 SINTÉTICO',JSON.stringify({tipos_trabajo:['fija'],avisar_si_falta_en:[]})]);
 const list=(await c.query('SELECT id FROM price_lists WHERE laboratory_id=$1 AND is_default AND active LIMIT 1',[lab])).rows[0];assert.ok(list);
 await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price)VALUES($1,$2,$3,'unico',100)",[lab,list.id,item]);
 for(const kind of kinds){
  const source=kind==='independent_dentist'?independent:clinic,ctx=randomUUID(),id=randomUUID();contexts[kind]=ctx;orders[kind]=id;
  await c.query('INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id)VALUES($1,$2,$3,$4,$5,$6)',[lab,ctx,USERS.admin,kind,source.customer_id,kind==='clinic_dentist'?sameClinic[2].dentist_id:kind==='independent_dentist'?source.dentist_id:null]);
  for(const permission of ['orders.read','orders.create',...(['clinic_admin','independent_dentist'].includes(kind)?['orders.economy.read']:[])])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[lab,ctx,permission]);
  await c.query(`INSERT INTO orders(laboratory_id,id,captured_by,submitted_by,submitted_at,contract_version,customer_id,capture_context_id,submitted_context_id,capture_schema)
   VALUES($1,$2,$3,$3,clock_timestamp(),2,$4,$5,$5,'captura-v1')`,[lab,id,USERS.admin,source.customer_id,ctx]);
  await c.query("INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,patient_reference,requesting_dentist_id,dentition)VALUES($1,$2,1,$4,$3,'adulta')",[lab,id,kind==='clinic_dentist'?sameClinic[2].dentist_id:source.dentist_id,`Paciente P1–P5 ${kind} SINTÉTICO`]);
  await c.query("INSERT INTO order_sent_items(laboratory_id,order_id,header_revision,item_no,kind,label,other_text)VALUES($1,$2,1,1,'otro','Otro','Elemento P1 SINTÉTICO')",[lab,id]);
  const work=randomUUID(),line=randomUUID();
  await c.query('INSERT INTO works(laboratory_id,id,order_id,position)VALUES($1,$2,$3,1)',[lab,work,id]);
  await c.query(`INSERT INTO work_versions(laboratory_id,work_id,work_revision,catalog_item_id,catalog_item_version,quantity,unit,details_schema_version,details,urgent)
   VALUES($1,$2,1,$3,1,1,'pieza','sin-detalles-v1','{}',false)`,[lab,work,item]);
  await c.query("INSERT INTO work_lines(laboratory_id,order_id,header_revision,work_id,work_revision,line_no,line_key,catalog_item_id,catalog_item_version,arch)VALUES($1,$2,1,$3,1,1,$4,$5,1,'superior')",[lab,id,work,line,item]);
  await c.query("INSERT INTO work_line_teeth(laboratory_id,work_id,work_revision,line_no,tooth,role)VALUES($1,$2,1,1,11,'unidad')",[lab,work]);
 }const operation=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','p1-p5-sintetico')",[lab,USERS.admin,operation]);
 for(const [name,source] of [['clinic',clinic],['independent',independent]]){const context=randomUUID();labContexts[name]=context;
  await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[lab,context,USERS.admin,source.customer_id]);
  for(const permission of ['orders.read','orders.create','orders.economy.read'])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[lab,context,permission]);
 }
 for(const [scope,payload] of [['comercial.precios',{redondeo:'ninguno',mostrar_iva_incluido:false}],['comercial.descuento_dentista',{activo:false,aplica_sobre_precio_especial:false,tope_pct:'100'}],['clientes.independientes',{permitir_independientes:true,portal_independientes:true}],['ordenes.duplicados',{valor:24,unidad:'horas'}],['clientes.estados',{activo:{bloquea_aprobacion:false}}],['finanzas.credito',{bloquear_con_vencido:false}],['laboratorio.calendario',{vigente_desde:'2020-01-01',dias_laborables:[1,2,3,4,5],dias_no_laborables:[],dias_abiertos_extraordinarios:[]}]]){
  const rev=(await c.query('SELECT (coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[lab,scope])).rows[0].revision;
  await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[lab,scope,rev,JSON.stringify(payload),USERS.admin,operation,'P1–P5 SINTÉTICO']);
  await c.query('INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision',[lab,scope,rev]);
 }
 await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[lab,USERS.admin,operation]);
 await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
});
after(async()=>{if(process.env.S2A_KEEP_SETTINGS!=='1')await restaurarConfiguracion(owner,lab,USERS.admin,previousSettings??[]);await app?.close();await owner.end();});
test('P1 cuatro portales leen solo su alcance; revocación 403 sin cabecera',async()=>{
 for(const kind of kinds){const positive=await read(kind,orders[kind]);assert.equal(positive.status,200,`${kind}: ${JSON.stringify(positive.body)}`);assert.ok(positive.body.header.patient_reference);
  const alien=await read(kind,kind==='independent_dentist'?orders.clinic_admin:orders.independent_dentist);assert.ok([403,404].includes(alien.status),`${kind}: ${JSON.stringify(alien.body)}`);assert.ok(!('header'in alien.body)&&!('works'in alien.body));}
 for(const kind of kinds){await owner.query("DELETE FROM order_context_grants WHERE laboratory_id=$1 AND context_id=$2 AND permission='orders.read'",[lab,contexts[kind]]);
  const denied=await read(kind,orders[kind]);assert.equal(denied.status,403,`${kind}: ${JSON.stringify(denied.body)}`);assert.ok(!('header'in denied.body)&&!('works'in denied.body));
  await owner.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,'orders.read')",[lab,contexts[kind]]);}
});
test('P5 cuatro portales piden cambio o cancelación aceptada; fuera de alcance y sin create no escriben',async()=>{
 for(const [i,kind] of kinds.entries()){const id=accepted[kind],revision=(await owner.query('SELECT revision::text FROM orders WHERE laboratory_id=$1 AND id=$2',[lab,id])).rows[0].revision;
  const before=await count(id),alien=await req(kind,kind==='independent_dentist'?accepted.clinic_admin:accepted.independent_dentist,'cambio',revision);
  assert.ok([403,404].includes(alien.status),JSON.stringify(alien.body));assert.ok(!('order_id'in alien.body)&&!('status'in alien.body));assert.equal(await count(id),before);
  await owner.query("DELETE FROM order_context_grants WHERE laboratory_id=$1 AND context_id=$2 AND permission='orders.create'",[lab,contexts[kind]]);
  const revoked=await req(kind,id,'cambio',revision);assert.equal(revoked.status,403,JSON.stringify(revoked.body));assert.ok(!('order_id'in revoked.body)&&!('status'in revoked.body));assert.equal(await count(id),before);
  await owner.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,'orders.create')",[lab,contexts[kind]]);
  const request_kind=i%2?'cancelacion':'cambio',created=await req(kind,id,request_kind,revision);assert.equal(created.status,201,`${kind}: ${JSON.stringify(created.body)}`);assert.equal(await count(id),before+1);
  const persisted=(await owner.query('SELECT request_kind,requested_by,reason,status FROM order_change_requests WHERE laboratory_id=$1 AND id=$2',[lab,created.body.request_id])).rows[0];
  assert.equal(persisted.request_kind,request_kind);assert.equal(persisted.requested_by,USERS.admin);assert.equal(persisted.status,'abierta');assert.match(persisted.reason,/SINTÉTICA/);
 }
});
test('P2/P3 cuatro portales crean borrador con urgencia y fecha; sin create no hay orden ni porcentaje portal',async()=>{
 const due=(await owner.query("SELECT (current_date+30)::text AS d")).rows[0].d;
 for(const kind of kinds){const source=kind==='independent_dentist'?independent:clinic,marker=`P2-P3 ${kind} ${randomUUID()} SINTÉTICO`;
  const body={contract_version:'2',context_id:contexts[kind],customer_id:source.customer_id,
   header:{patient_reference:marker,requesting_dentist_id:kind==='clinic_dentist'?(await owner.query('SELECT dentist_id FROM order_contexts WHERE laboratory_id=$1 AND id=$2',[lab,contexts[kind]])).rows[0].dentist_id:source.dentist_id,
    dentition:'adulta',received_at:null,requested_due_date:due,instructions:null},sent_items:[{kind:'catalogo',item_code:elementCode}],tooth_states:[],works:[{
    client_work_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',quantity:'1',description:'Trabajo P3 SINTÉTICO',instructions:null,urgent:true,requested_due_date:null,
    lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',restoration_kind:'definitiva',arch:'superior',teeth:[{tooth:11,role:'unidad'}],connectors:[]}]}]};
  const path='/api/v1/captura/ordenes',count=()=>owner.query('SELECT count(*)::int AS n FROM order_header_versions WHERE laboratory_id=$1 AND patient_reference=$2',[lab,marker]).then(r=>r.rows[0].n);
  await owner.query("DELETE FROM order_context_grants WHERE laboratory_id=$1 AND context_id=$2 AND permission='orders.create'",[lab,contexts[kind]]);
  const denied=await http.post(session,path,body,{extraHeaders:{'x-order-context':contexts[kind]}});assert.equal(denied.status,403,`${kind}: ${JSON.stringify(denied.body)}`);assert.ok(!('order_id'in denied.body));assert.equal(await count(),0);
  await owner.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,'orders.create')",[lab,contexts[kind]]);
  let reference=null;if(['clinic_admin','independent_dentist'].includes(kind)){
   const preview=await http.post(session,'/api/v1/captura/ordenes/cotizacion-previa',body,{extraHeaders:{'x-order-context':contexts[kind]}});
   assert.equal(preview.status,200,`${kind}: ${JSON.stringify(preview.body)}`);reference=preview.body.quote_reference;
  }
  const saved=await http.post(session,path,{...body,...(reference?{quote_reference:reference}:{})},{extraHeaders:{'x-order-context':contexts[kind]}});
  assert.equal(saved.status,201,`${kind}: ${JSON.stringify(saved.body)}`);assert.equal(await count(),1);
  drafts[kind]={id:saved.body.order_id,body,saved:saved.body};
  const dto=await read(kind,saved.body.order_id);assert.equal(dto.status,200,JSON.stringify(dto.body));assert.equal(dto.body.cycle.review_status,'borrador');
  assert.equal(dto.body.header.requested_due_date,due);assert.equal(dto.body.works[0].requested_due_date,null);assert.equal(dto.body.works[0].urgent,true);
  const work=(await owner.query(`SELECT v.urgent_marked_by,wa.urgency_pct FROM works w JOIN work_versions v ON(v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
   LEFT JOIN work_admin wa ON(wa.laboratory_id,wa.work_id)=(w.laboratory_id,w.id) WHERE w.laboratory_id=$1 AND w.order_id=$2`,[lab,saved.body.order_id])).rows[0];
  assert.equal(work.urgent_marked_by,USERS.admin);assert.equal(work.urgency_pct,null);
 }
});
test('P4 cuatro portales corrigen pedido devuelto; antes de devolución y sin create no escriben',async()=>{
 for(const kind of kinds){const {id,body,saved}=drafts[kind],labContext=labContexts[kind==='independent_dentist'?'independent':'clinic'];
  const sent=await http.post(session,`/api/v1/captura/ordenes/${id}/enviar`,{context_id:contexts[kind],expected_revision:saved.revision},{extraHeaders:{'x-order-context':contexts[kind]}});
  assert.equal(sent.status,200,`${kind}: ${JSON.stringify(sent.body)}`);
  const dto=await read(kind,id);assert.equal(dto.status,200);
  const edit={...body,expected_revision:dto.body.revision,reason:`Corrección P4 ${kind} SINTÉTICA`,header:{...body.header,instructions:`Instrucción corregida ${kind} SINTÉTICA`},
   works:body.works.map((work,i)=>({...work,work_id:saved.works[i].work_id}))};
  const path=`/api/v1/captura/ordenes/${id}/edicion`;
  const early=await http.post(session,path,{edit,expected_admin_revision:dto.body.admin_revision,reenviar:true,quote_reference:null},{extraHeaders:{'x-order-context':contexts[kind]}});
  assert.equal(early.status,409,`${kind}: ${JSON.stringify(early.body)}`);assert.equal((await read(kind,id)).body.revision,dto.body.revision);
  const returned=await http.post(session,`/api/v1/captura/ordenes/${id}/devolucion`,{context_id:labContext,expected_revision:dto.body.admin_revision,
   expected_order_revision:dto.body.revision,observations:`Devolver P4 ${kind} SINTÉTICO`},{extraHeaders:{'x-order-context':labContext}});
  assert.equal(returned.status,200,`${kind}: ${JSON.stringify(returned.body)}`);
  const devuelta=await read(kind,id);assert.equal(devuelta.status,200);assert.equal(devuelta.body.cycle.review_status,'requiere_correccion');
  edit.expected_revision=devuelta.body.revision;
  await owner.query("DELETE FROM order_context_grants WHERE laboratory_id=$1 AND context_id=$2 AND permission='orders.create'",[lab,contexts[kind]]);
  const denied=await http.post(session,path,{edit,expected_admin_revision:devuelta.body.admin_revision,reenviar:true,quote_reference:null},{extraHeaders:{'x-order-context':contexts[kind]}});
  assert.equal(denied.status,403,`${kind}: ${JSON.stringify(denied.body)}`);assert.ok(!('order_id'in denied.body));assert.equal((await read(kind,id)).body.revision,devuelta.body.revision);
  await owner.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,'orders.create')",[lab,contexts[kind]]);
  let reference=null;if(['clinic_admin','independent_dentist'].includes(kind)){
   const preview=await http.post(session,`${path}/vista-previa`,{edit},{extraHeaders:{'x-order-context':contexts[kind]}});
   assert.equal(preview.status,200,`${kind}: ${JSON.stringify(preview.body)}`);reference=preview.body.quote_reference;
  }
  const corrected=await http.post(session,path,{edit,expected_admin_revision:devuelta.body.admin_revision,reenviar:true,quote_reference:reference},{extraHeaders:{'x-order-context':contexts[kind]}});
  assert.equal(corrected.status,200,`${kind}: ${JSON.stringify(corrected.body)}`);
  const final=await read(kind,id);assert.equal(final.status,200);assert.equal(final.body.cycle.review_status,'en_revision');assert.equal(final.body.header.instructions,edit.header.instructions);
  assert.equal(BigInt(final.body.revision),BigInt(devuelta.body.revision)+1n);
 }
});
test('P5 órdenes nativas corregidas pueden aceptarse para solicitar cambio desde portal',async()=>{
 const due=(await owner.query("SELECT (current_date+35)::text AS d")).rows[0].d;
 for(const kind of kinds){const id=drafts[kind].id,labContext=labContexts[kind==='independent_dentist'?'independent':'clinic'];
  let state=await read(kind,id);assert.equal(state.status,200);
  const urgency=await http.post(session,`/api/v1/captura/ordenes/${id}/urgencia`,{context_id:labContext,expected_revision:state.body.works[0].admin_revision,
   work_id:state.body.works[0].work_id,pct:'0',reason:'Urgencia P5 SINTÉTICA sin recargo'}, {extraHeaders:{'x-order-context':labContext}});
  assert.equal(urgency.status,200,`${kind}: ${JSON.stringify(urgency.body)}`);
  state=await read(kind,id);
  const quote=await http.post(session,`/api/v1/captura/ordenes/${id}/cotizacion`,{context_id:labContext,expected_revision:state.body.admin_revision,kind:'guardada',reason:'Cotización P5 SINTÉTICA tras fijar urgencia'},{extraHeaders:{'x-order-context':labContext}});
  assert.equal(quote.status,201,`${kind}: ${JSON.stringify(quote.body)}`);
  state=await read(kind,id);
  const acceptedOrder=await http.post(session,`/api/v1/captura/ordenes/${id}/aceptacion`,{context_id:labContext,expected_revision:state.body.admin_revision,
   expected_order_revision:state.body.revision,quote_revision:quote.body.quote_revision,priority:'normal',site_id:null,observations:null,
   commitments:state.body.works.map(work=>({work_id:work.work_id,committed_due_date:due,requested_due_date_response:'contrapropuesta',reason_code:'otro',reason:'Compromiso P5 SINTÉTICO'}))},
   {extraHeaders:{'x-order-context':labContext}});
  assert.equal(acceptedOrder.status,200,`${kind}: quote=${JSON.stringify(quote.body)} acceptance=${JSON.stringify(acceptedOrder.body)}`);
  state=await read(kind,id);assert.ok(state.body.cycle.approved_at,kind);
 }
});
