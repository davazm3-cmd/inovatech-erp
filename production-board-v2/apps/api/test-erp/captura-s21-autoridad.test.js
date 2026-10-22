import {capturarConfiguracion,restaurarConfiguracion,instalarCalendarioSintetico} from './captura-configuracion-fixture.js';
import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {config,owner,USERS,nuevaApp,cliente,sesion} from './helpers.js';
let configuracionPrevia,app,http,rec,admin,labCtx,clinCtx,clinNoRead,clinAdminCtx,adminLabCtx,custA,custB,dentA,dentB,item,priceList;
const lab=config.labId,create='/api/v1/captura/ordenes';
const body=(ctx,cust,den)=>({contract_version:'2',context_id:ctx,customer_id:cust,header:{patient_reference:'Paciente SINTÉTICO S21 '+randomUUID(),requesting_dentist_id:den,dentition:'adulta',received_at:null,requested_due_date:null,instructions:null},sent_items:[],tooth_states:[],works:[{client_work_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',quantity:'1',urgent:false,lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',arch:'superior',coverage:'completa',teeth:[],connectors:[]}]}]});
const post=(s,ctx,url,b)=>http.post(s,url,b,{extraHeaders:{'x-order-context':ctx}});
const get=(s,url,ctx)=>http.raw(s,{url,headers:ctx?{'x-order-context':ctx}:{}});
const counts=async()=>(await owner.query('SELECT (SELECT count(*) FROM orders WHERE laboratory_id=$1)::int o,(SELECT count(*) FROM order_header_versions WHERE laboratory_id=$1)::int h,(SELECT count(*) FROM work_versions WHERE laboratory_id=$1)::int w',[lab])).rows[0];
const sinRequestId=b=>{const {request_id,...rest}=b;return rest;};
const ctxRow=async(id,user,kind,cust,perms,duty=null)=>{
 await owner.query('INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,$4,$5,$6)',[lab,id,user,kind,cust,duty]);
 for(const p of perms)await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[lab,id,p]);
};
before(async()=>{
 configuracionPrevia=await capturarConfiguracion(owner,lab,['comercial.precios','comercial.descuento_dentista','clientes.estados','finanzas.credito','laboratorio.calendario']);await instalarCalendarioSintetico(owner,lab,USERS.admin);
 app=await nuevaApp({dispatcher:false});http=cliente(app);rec=await sesion('recepcion');admin=await sesion('admin');
 const cs=(await owner.query("SELECT cp.code,cd.customer_id,cd.dentist_id FROM customer_dentists cd JOIN customer_profiles cp USING(laboratory_id,customer_id) WHERE cd.laboratory_id=$1 AND cp.code IN('CLN-001','CLN-002') AND cd.active ORDER BY cp.code",[lab])).rows;
 const a=cs.find(x=>x.code==='CLN-001'),b=cs.find(x=>x.code==='CLN-002');
 assert.ok(a&&b,'Semillas CLN-001 y CLN-002 requeridas');
 custA=a.customer_id;dentA=a.dentist_id;custB=b.customer_id;dentB=b.dentist_id;
 labCtx=(await owner.query("SELECT id FROM order_contexts WHERE laboratory_id=$1 AND user_id=$2 AND kind='lab_staff' AND capture_duty='reception'",[lab,USERS.recepcion])).rows[0].id;
 clinCtx=randomUUID();clinNoRead=randomUUID();clinAdminCtx=randomUUID();adminLabCtx=randomUUID();
 await ctxRow(clinCtx,USERS.recepcion,'clinic_staff',custA,['orders.read','orders.create']);
 await ctxRow(clinNoRead,USERS.recepcion,'clinic_staff',custA,['orders.create']);
 await ctxRow(clinAdminCtx,USERS.logistica,'clinic_admin',custA,['orders.read','orders.create','orders.economy.read']);
 await ctxRow(adminLabCtx,USERS.admin,'lab_staff',custA,['orders.read','orders.create','orders.economy.read'],'reception');
 const rev=(await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[lab,custA])).rows[0]?.revision??'0';
 const pol=await http.post(admin,`/api/v1/captura/clientes/${custA}/politicas`,{who_creates_orders:'ambos',clinic_approves_orders:false,visibility:['ordenes'],budget_visibility:'todos',budget_user_id:null,branch_required:false,expected_revision:rev,reason:'Política SINTÉTICA S21'});
 assert.equal(pol.status,200,JSON.stringify(pol.body));
 const r=await http.post(admin,'/api/v1/captura/catalogo',{item_id:null,expected_revision:null,reason:'Prueba SINTÉTICA',concept:{category:'guardas',display_name:'Guarda S21 SINTÉTICA',unit:'conjunto',details_schema_version:'sin-detalles-v1',synthetic:true,enabled:true,concept_class:'principal',charge_unit:'arcada',material_mode:'incluye_material',restoration_kind:'no_aplica',business_days:1,implant_data_policy:null,retention:null,odontogram_symbol:null,odontogram_color:null,allowed_arches:['superior'],double_arch:false,coverages:['completa'],clinical_fields:[],size_axis:null,cut_points:[],separates_extension:null,clasp_includable:null,suggested_proof_codes:[],roles:[],cells:[]}});
 assert.equal(r.status,201,JSON.stringify(r.body));item=r.body.item_id;
 priceList=(await owner.query('SELECT coalesce(cp.price_list_id,(SELECT id FROM price_lists WHERE laboratory_id=$1 AND active AND is_default LIMIT 1))id FROM customer_profiles cp WHERE laboratory_id=$1 AND customer_id=$2',[lab,custA])).rows[0].id;
 await owner.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price)VALUES($1,$2,$3,'unico',900)",[lab,priceList,item]);
 {const c=await owner.connect(),key=randomUUID();try{await c.query('BEGIN');await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','SINTETICO-S21')",[lab,USERS.admin,key]);
  for(const [scope,payload] of[['ordenes.duplicados',{valor:24,unidad:'horas'}],['comercial.precios',{precio_por_segmento:false}],['comercial.descuento_dentista',{activo:false,aplica_sobre_precio_especial:false,tope_pct:'100'}]]){const r=(await c.query('SELECT(coalesce(max(revision),0)+1)::text rev FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[lab,scope])).rows[0].rev;await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[lab,scope,r,JSON.stringify(payload),USERS.admin,key,'Política de prueba SINTÉTICA S21']);await c.query('INSERT INTO settings_current VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision',[lab,scope,r]);}
  await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}'WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[lab,USERS.admin,key]);await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}}
});
after(async()=>{await restaurarConfiguracion(owner,lab,USERS.admin,configuracionPrevia??[]);await app?.close();await owner.end();});
const row=async id=>(await owner.query('SELECT o.customer_id,a.review_status,a.folio,a.approved_at,a.frozen_at,a.frozen_quote_revision::text fqr,a.amount::text amount,o.captured_by,h.requesting_dentist_id FROM orders o JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id) JOIN order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision) WHERE o.laboratory_id=$1 AND o.id=$2',[lab,id])).rows[0];
const noPermitido=(r,campo,{work=false}={})=>{
 assert.equal(r.status,400,JSON.stringify(r.body));assert.equal(r.body.code,'DATOS_INVALIDOS',JSON.stringify(r.body));
 const lista=work?r.body.work_errors:r.body.field_errors;
 const e=(lista??[]).find(x=>x.codigo==='CAMPO_NO_PERMITIDO'&&x.campo===campo);
 assert.ok(e,`falta CAMPO_NO_PERMITIDO ${campo}: ${JSON.stringify(r.body)}`);
 if(work)assert.equal(e.trabajo,1,JSON.stringify(e));
};

test('CA-011 S21: la autoridad la fija el contexto de la cabecera, no el cuerpo',async()=>{
 const b0=body(clinCtx,custA,dentA),ok=await post(rec,clinCtx,create,b0);
 assert.equal(ok.status,201,JSON.stringify(ok.body));
 const f=await row(ok.body.order_id);assert.equal(f.customer_id,custA);assert.equal(f.requesting_dentist_id,dentA);
 const bad={'rol':b=>{b.rol='lab_staff'},'dentist_id':b=>{b.dentist_id=dentB},'header.customer_id':b=>{b.header.customer_id=custB},'header.rol':b=>{b.header.rol='lab_staff'},'capture_duty':b=>{b.capture_duty='reception'},'kind':b=>{b.kind='lab_staff'}};
 for(const [campo,f] of Object.entries(bad)){
  const b=body(clinCtx,custA,dentA);f(b);const antes=await counts();
  noPermitido(await post(rec,clinCtx,create,b),campo);
  assert.deepEqual(await counts(),antes,campo);
 }
 const cruz={'customer_id de CLN-002':b=>{b.customer_id=custB},'requesting_dentist_id de CLN-002':b=>{b.header.requesting_dentist_id=dentB},'context_id de laboratorio en cuerpo, clínica en cabecera':b=>{b.context_id=labCtx}};
 for(const [n,f] of Object.entries(cruz)){
  const b=body(clinCtx,custA,dentA);f(b);const antes=await counts();const r=await post(rec,clinCtx,create,b);
  assert.equal(r.status,403,`${n}: ${JSON.stringify(r.body)}`);assert.equal(r.body.code,'NO_AUTORIZADO',n);assert.deepEqual(await counts(),antes,n);
 }
 {const antes=await counts(),r=await post(rec,labCtx,create,body(clinCtx,custA,dentA));
  assert.equal(r.status,403,`context_id de clínica en cuerpo, laboratorio en cabecera: ${JSON.stringify(r.body)}`);assert.equal(r.body.code,'NO_AUTORIZADO');assert.deepEqual(await counts(),antes);}
 const ctl=await post(rec,labCtx,create,body(labCtx,custB,dentB));
 assert.equal(ctl.status,201,JSON.stringify(ctl.body));assert.equal((await row(ctl.body.order_id)).customer_id,custB);
});

test('CA-012 S21: lectura de orden ajena sin filtrar existencia ni datos',async()=>{
 const rl=await post(rec,labCtx,create,body(labCtx,custB,dentB));assert.equal(rl.status,201,JSON.stringify(rl.body));const B=rl.body.order_id;
 const url=id=>`/api/v1/captura/ordenes/${id}`,malo='no-es-uuid';
 const anon=await app.inject({url:url(B),headers:{'x-order-context':clinCtx}});
 assert.equal(anon.statusCode,401);assert.equal(anon.json().code,'SESION_REQUERIDA');
 const anonBad=await app.inject({url:url(malo)});
 assert.equal(anonBad.statusCode,401);assert.equal(anonBad.json().code,'SESION_REQUERIDA');
 const nop=await get(rec,url(B),clinNoRead),nopNone=await get(rec,url(randomUUID()),clinNoRead),nopBad=await get(rec,url(malo),clinNoRead);
 for(const r of[nop,nopNone,nopBad]){assert.equal(r.status,403,JSON.stringify(r.body));assert.equal(r.body.code,'NO_AUTORIZADO');}
 assert.deepEqual(sinRequestId(nopNone.body),sinRequestId(nop.body));assert.deepEqual(sinRequestId(nopBad.body),sinRequestId(nop.body));
 const bad=await get(rec,url(malo),clinCtx);assert.equal(bad.status,400,JSON.stringify(bad.body));assert.equal(bad.body.code,'DATOS_INVALIDOS');
 const foreign=await get(rec,url(B),clinCtx),none=await get(rec,url(randomUUID()),clinCtx);
 for(const r of[foreign,none]){assert.equal(r.status,404,JSON.stringify(r.body));assert.equal(r.body.code,'NO_ENCONTRADO');}
 assert.deepEqual(sinRequestId(foreign.body),sinRequestId(none.body));
 const d=(await owner.query('SELECT h.patient_reference,cu.display_name AS cliente,cp.code,dn.display_name AS dentista FROM orders o JOIN order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision) JOIN customers cu ON(cu.laboratory_id,cu.id)=(o.laboratory_id,o.customer_id) JOIN customer_profiles cp ON(cp.laboratory_id,cp.customer_id)=(o.laboratory_id,o.customer_id) JOIN dentists dn ON(dn.laboratory_id,dn.id)=(h.laboratory_id,h.requesting_dentist_id) WHERE o.laboratory_id=$1 AND o.id=$2',[lab,B])).rows[0];
 const blob=JSON.stringify([anon.json(),anonBad.json(),nop.body,nopNone.body,nopBad.body,bad.body,foreign.body,none.body]);
 for(const [k,v] of Object.entries(d)){assert.ok(v&&v.length>2,`dato de la orden ajena: ${k}`);assert.ok(!blob.includes(v),`un cuerpo contiene ${k}: ${v}`);}
});

test('CA-013 S21: campos de laboratorio, precio y notas internas se rechazan desde el portal',async()=>{
 const W={precio:'1',price:'1',descuento:'5',discount:'5',porcentaje_urgencia:'20',urgencia_pct:'20',fecha_compromiso:'2026-12-01',fecha_recepcion:'2026-12-01',nota_interna:'x',internal_notes:'x'};
 const H={precio:'1',descuento:'5',porcentaje_urgencia:'20',fecha_compromiso:'2026-12-01',nota_interna:'x'};
 const L={precio:'1',nota_interna:'x',cut_points:[1],clasp:'x'};
 const casos=[
  ...Object.entries(W).map(([k,v])=>[`works[0].${k}`,b=>{b.works[0][k]=v},true]),
  ...Object.entries(H).map(([k,v])=>[`header.${k}`,b=>{b.header[k]=v},false]),
  ...Object.entries(L).map(([k,v])=>[`works[0].lines[0].${k}`,b=>{b.works[0].lines[0][k]=v},true]),
 ];
 for(const [campo,f,work] of casos){
  const b=body(clinCtx,custA,dentA);f(b);const antes=await counts();
  noPermitido(await post(rec,clinCtx,create,b),campo,{work});
  assert.deepEqual(await counts(),antes,campo);
 }
 const b=body(clinCtx,custA,dentA);b.header.received_at='2026-01-02T10:00:00-06:00';const antes=await counts();
 const r=await post(rec,clinCtx,create,b);
 assert.equal(r.status,400,JSON.stringify(r.body));assert.equal(r.body.code,'DATOS_INVALIDOS');
 assert.deepEqual(r.body.field_errors.map(({campo,codigo})=>({campo,codigo})),[{campo:'header.received_at',codigo:'CAMPO_NO_PERMITIDO'}]);
 assert.deepEqual(await counts(),antes);
});

test('CA-013 S21 edición: la edición desde el portal no cambia estado, cliente, aceptación ni importe congelado',async()=>{
 // (a) borrador del portal: edición válida 200 no toca la identidad ni el ciclo.
 const b=body(clinCtx,custA,dentA),c=await post(rec,clinCtx,create,b);assert.equal(c.status,201,JSON.stringify(c.body));
 const id=c.body.order_id,r0=await row(id);
 const e=body(clinCtx,custA,dentA);e.header.patient_reference=b.header.patient_reference;e.header.instructions='Nueva SINTÉTICA';
 e.works[0].client_work_key=b.works[0].client_work_key;e.works[0].work_id=c.body.works[0].work_id;e.works[0].lines[0].line_key=b.works[0].lines[0].line_key;
 e.expected_revision=c.body.revision;e.reason='Corregir SINTÉTICA S21';
 const ed=await post(rec,clinCtx,`${create}/${id}`,e);assert.equal(ed.status,200,JSON.stringify(ed.body));
 assert.deepEqual(await row(id),r0);
 assert.equal((await owner.query('SELECT instructions FROM order_header_versions h JOIN orders o ON(o.laboratory_id,o.id,o.header_revision)=(h.laboratory_id,h.order_id,h.header_revision) WHERE o.laboratory_id=$1 AND o.id=$2',[lab,id])).rows[0].instructions,'Nueva SINTÉTICA');
 // (b) orden enviada y aceptada por el laboratorio: el portal no la puede editar.
 const pb=body(clinAdminCtx,custA,dentA),sess=await sesion('logistica');
 const pv=await post(sess,clinAdminCtx,`${create}/cotizacion-previa`,pb);assert.equal(pv.status,200,JSON.stringify(pv.body));
 const made=await post(sess,clinAdminCtx,create,{...pb,quote_reference:pv.body.quote_reference});assert.equal(made.status,201,JSON.stringify(made.body));const oid=made.body.order_id;
 const scan=await post(sess,clinAdminCtx,`${create}/${oid}/escaneos`,{context_id:clinAdminCtx,url:`https://example.org/s21/${randomUUID()}`,replaces_link_id:null});assert.equal(scan.status,201,JSON.stringify(scan.body));
 const dto=async(s,ctx)=>(await get(s,`${create}/${oid}`,ctx)).body;
 let d=await dto(sess,clinAdminCtx);
 const sent=await post(sess,clinAdminCtx,`${create}/${oid}/enviar`,{context_id:clinAdminCtx,expected_revision:d.revision,attachment_ids:[],scan_link_ids:[scan.body.link_id]});assert.equal(sent.status,200,JSON.stringify(sent.body));
 d=await dto(admin,adminLabCtx);
 const q=await post(admin,adminLabCtx,`${create}/${oid}/cotizacion`,{context_id:adminLabCtx,expected_revision:d.admin_revision,kind:'guardada',reason:null});assert.equal(q.status,201,JSON.stringify(q.body));
 d=await dto(admin,adminLabCtx);
 const fecha=(await owner.query("SELECT((clock_timestamp()AT TIME ZONE $1)::date+7)::text AS date",[config.laboratoryTimezone])).rows[0].date;
 const acc=await post(admin,adminLabCtx,`${create}/${oid}/aceptacion`,{context_id:adminLabCtx,expected_revision:d.admin_revision,expected_order_revision:d.revision,quote_revision:q.body.quote_revision,priority:'normal',site_id:null,observations:null,commitments:d.works.map(w=>({work_id:w.work_id,committed_due_date:fecha,requested_due_date_response:null,reason_code:'otro',reason:'Compromiso SINTÉTICO S21'}))});
 assert.equal(acc.status,200,JSON.stringify(acc.body));
 const antes=await row(oid);assert.ok(antes.approved_at,'la orden debe quedar aceptada');
 const quotesAntes=(await owner.query('SELECT count(*)::int n FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2',[lab,oid])).rows[0].n;
 d=await dto(sess,clinAdminCtx);
 const edit={...pb,expected_revision:d.revision,reason:'Edición SINTÉTICA S21',works:pb.works.map((w,i)=>({...w,work_id:d.works[i].work_id}))};edit.header.instructions='Cambio portal tras aceptación';
 // Decisión 36 (David, 2026-10-21): la autoridad (la clínica no cambia la hora de recepción) se comprueba antes del 409 de estado; el actor conserva la recepción para que siga probándose el 409 PEDIDO_ACEPTADO.
 edit.header.received_at=d.header.received_at;
 const prev=await post(sess,clinAdminCtx,`${create}/${oid}/edicion/vista-previa`,{edit});
 // V-017/V-315: aceptada, la clínica ya no edita (409 PEDIDO_ACEPTADO).
 assert.equal(prev.status,409,JSON.stringify(prev.body));assert.equal(prev.body.code,'PEDIDO_ACEPTADO');
 const ed2=await post(sess,clinAdminCtx,`${create}/${oid}/edicion`,{edit,expected_admin_revision:d.admin_revision,quote_reference:prev.body.quote_reference??'x'.repeat(43)});
 assert.equal(ed2.status,409,JSON.stringify(ed2.body));assert.equal(ed2.body.code,'PEDIDO_ACEPTADO');
 assert.deepEqual(await row(oid),antes);
 assert.equal((await owner.query('SELECT count(*)::int n FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2',[lab,oid])).rows[0].n,quotesAntes);
 assert.notEqual((await owner.query('SELECT h.instructions FROM order_header_versions h JOIN orders o ON(o.laboratory_id,o.id,o.header_revision)=(h.laboratory_id,h.order_id,h.header_revision) WHERE o.laboratory_id=$1 AND o.id=$2',[lab,oid])).rows[0].instructions,'Cambio portal tras aceptación');
});
