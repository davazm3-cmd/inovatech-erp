// S31-T1 (CA-132, CA-133, CA-135): textos literales de la SPEC en los errores y avisos de los elementos enviados.
// Nota: la prueba «tipo sin lista» desactiva y restaura filas del catálogo global elementos_enviados; va en grupo aislado.
import {capturarConfiguracion,restaurarConfiguracion} from './captura-configuracion-fixture.js';
import {before,after,test} from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';
import {config,owner,USERS,nuevaApp,cliente,sesion} from './helpers.js';
import {prepararContextoSondas,conceptoSonda,definicionSonda,lineaSonda,trabajoSonda,cuerpoSonda,crearSonda} from './captura-paridad-clinica-builder.mjs';
import {textoLimiteOtro,textoElementosEsperados,TEXTO_ELEMENTO_REQUERIDO,textoElementoNoValido,TEXTO_OTRO_VACIO,textoListaElementosPendiente,TEXTO_ELEMENTOS_RECIBIDOS,TEXTO_CORRECCION_SIN_SOLICITANTE,textoSolicitanteNoValido} from '../../../shared/captura-textos-elementos.mjs';
let labClinica,staffContext,app,http,admin,portal,env,item,customer,portalContext,previa,modelo,canal,tipoFija,otroDentista,dentistaClinica;
const path=id=>`/api/v1/captura/ordenes/${id}`;
async function orden({items=[],received=false}={}){
 const b=cuerpoSonda(env,[trabajoSonda(item,lineaSonda(item,{arch:'superior',teeth:[{tooth:11,role:'unidad'}]}))],{items});
 if(received)b.header.received_at=new Date().toISOString();
 const r=await crearSonda(env,b);return {id:r.order_id,revision:r.revision};
}
async function ordenClinica({received=false}={}){
 // Orden ya enviada que la clínica ve en el portal. El laboratorio que registra pone la recepción (Decisión de David,
 // 2026-10-19); la que aún no llega es un pedido del portal con un elemento físico (DEC-CAP-53: sin recepción sola).
 const e={...env,context:received?labClinica:staffContext,customer_id:customer,dentist_id:dentistaClinica},b=cuerpoSonda(e,[trabajoSonda(item,lineaSonda(item,{arch:'superior',teeth:[{tooth:11,role:'unidad'}]}))],{items:[{kind:'catalogo',item_code:modelo.code}]});
 const who=received?admin:portal,h={'x-order-context':e.context},r=await http.post(who,'/api/v1/captura/ordenes',b,{extraHeaders:h});assert.equal(r.status,201,JSON.stringify(r.body));
 const s=await http.post(who,`/api/v1/captura/ordenes/${r.body.order_id}/enviar`,{context_id:e.context,expected_revision:r.body.revision,attachment_ids:[],scan_link_ids:[]},{extraHeaders:h});assert.equal(s.status,200,JSON.stringify(s.body));
 const o=(await owner.query('SELECT o.revision::text r,h.received_at IS NOT NULL AS recibida FROM orders o JOIN order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision) WHERE o.laboratory_id=$1 AND o.id=$2',[config.labId,r.body.order_id])).rows[0];
 assert.equal(o.recibida,received);
 return {id:r.body.order_id,revision:o.r};
}
const elementos=(id,body,who=admin,ctx=env.context)=>http.post(who,`${path(id)}/elementos`,{context_id:ctx,...body},{extraHeaders:{'x-order-context':ctx}});
before(async()=>{
 previa=await capturarConfiguracion(owner,config.labId,['comercial.precios','comercial.descuento_dentista','clientes.estados','finanzas.credito','ordenes.duplicados']);
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');portal=await sesion('logistica');env=await prepararContextoSondas(http,admin);
 const rev=(await owner.query("SELECT (coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope='ordenes.duplicados'",[config.labId])).rows[0].revision,op=randomUUID();
 await owner.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result)VALUES($1,$2,$3,'guardarConfiguracion','S31-SINTETICO','confirmed',200,'{}')",[config.labId,USERS.admin,op]);
 await owner.query("INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,'ordenes.duplicados',$2,$3,$4,$5,'Ventana S31 SINTÉTICA')",[config.labId,rev,{valor:72,unidad:'horas'},USERS.admin,op]);
 await owner.query("INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,'ordenes.duplicados',$2)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision",[config.labId,rev]);
 item=await conceptoSonda(env,definicionSonda({display_name:'Elementos S31 SINTÉTICO'}));
 tipoFija=(await owner.query("SELECT label FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='tipos_trabajo' AND code='fija'",[config.labId])).rows[0]?.label??'fija';
 modelo={code:'s31-mod-'+randomUUID().slice(0,8),label:'Modelo S31 SINTÉTICO'};const guarda={code:'s31-gua-'+randomUUID().slice(0,8),label:'Placa S31 SINTÉTICA'};modelo.guarda=guarda;
 await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'elementos_enviados',$3,$4,$5),($1,$6,'elementos_enviados',$7,$8,$9)",
  [config.labId,randomUUID(),modelo.code,modelo.label,JSON.stringify({tipos_trabajo:['fija'],avisar_si_falta_en:['fija']}),randomUUID(),guarda.code,guarda.label,JSON.stringify({tipos_trabajo:['guardas'],avisar_si_falta_en:[]})]);
 canal='s31-'+randomUUID().slice(0,8);
 await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label)VALUES($1,$2,'canales_contacto',$3,'Canal S31 SINTÉTICO')",[config.labId,randomUUID(),canal]);
 customer=(await owner.query("SELECT customer_id FROM customer_profiles WHERE laboratory_id=$1 AND code='CLN-001'",[config.labId])).rows[0].customer_id;
 dentistaClinica=(await owner.query('SELECT dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND active ORDER BY dentist_id LIMIT 1',[config.labId,customer])).rows[0].dentist_id;
 otroDentista=(await owner.query('SELECT id FROM dentists WHERE laboratory_id=$1 AND id<>$2 ORDER BY id LIMIT 1',[config.labId,env.dentist_id])).rows[0]?.id;
 portalContext=randomUUID();staffContext=randomUUID();labClinica=randomUUID();
 await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[config.labId,labClinica,USERS.admin,customer]);
 for(const p of['orders.read','orders.create','orders.economy.read'])await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,labClinica,p]);
 await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'clinic_staff',$4)",[config.labId,staffContext,USERS.logistica,customer]);
 for(const p of['orders.read','orders.create'])await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,staffContext,p]);
 await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'clinic_admin',$4)",[config.labId,portalContext,USERS.logistica,customer]);
 for(const p of['orders.read','orders.create','orders.economy.read'])await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,portalContext,p]);
 const revision=(await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0]?.revision??'0';
 const policy=await http.post(admin,`/api/v1/captura/clientes/${customer}/politicas`,{who_creates_orders:'ambos',clinic_approves_orders:false,visibility:['ordenes'],budget_visibility:'todos',budget_user_id:null,branch_required:false,expected_revision:revision,reason:'Política SINTÉTICA S31'});assert.equal(policy.status,200,JSON.stringify(policy.body));
});
after(async()=>{await restaurarConfiguracion(owner,config.labId,USERS.admin,previa??[]);await app?.close();await owner.end();});

test('V-179: el aviso lleva el texto literal por tipo y no bloquea',async()=>{
 const o=await orden();const read=await http.raw(admin,{url:`${path(o.id)}/elementos`,headers:{'x-order-context':env.context}});assert.equal(read.status,200,JSON.stringify(read.body));
 const w=read.body.warnings.find(x=>x.type==='fija');assert.ok(w&&w.items.includes(modelo.code));
 assert.equal(w.message,textoElementosEsperados({tipo:tipoFija,elementos:read.body.available.filter(a=>w.items.includes(a.code)).map(a=>a.label)}));
 assert.match(w.message,/^Para .*, el laboratorio pide .*\. Este pedido no los marca como enviados\.$/);
});
test('V-201: ELEMENTO_NO_VALIDO y «solo Guardas»',async()=>{
 const o=await orden();
 const r=await elementos(o.id,{expected_revision:o.revision,reason:'Corrección SINTÉTICA',items:[{kind:'catalogo',item_code:modelo.guarda.code}]});
 assert.equal(r.status,422,JSON.stringify(r.body));assert.equal(r.body.code,'ELEMENTO_NO_VALIDO');assert.equal(r.body.message,textoElementoNoValido({elemento:modelo.guarda.label,tipo:tipoFija}));
 const desconocido=await elementos(o.id,{expected_revision:o.revision,reason:'Corrección SINTÉTICA',items:[{kind:'catalogo',item_code:'no-existe-s31'}]});
 assert.equal(desconocido.status,422);assert.equal(desconocido.body.code,'ELEMENTO_NO_VALIDO');assert.equal(desconocido.body.message,textoElementoNoValido({elemento:'no-existe-s31',tipo:tipoFija}));
});
test('V-202 y V-037: «Otro» vacío y de 101 caracteres',async()=>{
 const o=await orden();
 const vacio=await elementos(o.id,{expected_revision:o.revision,reason:'Corrección SINTÉTICA',items:[{kind:'otro',other_text:'   '}]});
 assert.equal(vacio.status,422,JSON.stringify(vacio.body));assert.equal(vacio.body.code,'CAMPO_OBLIGATORIO');assert.equal(vacio.body.message,TEXTO_OTRO_VACIO);
 const largo=await elementos(o.id,{expected_revision:o.revision,reason:'Corrección SINTÉTICA',items:[{kind:'otro',other_text:'x'.repeat(101)}]});
 assert.equal(largo.status,400,JSON.stringify(largo.body));assert.ok(JSON.stringify(largo.body).includes(textoLimiteOtro(101)),JSON.stringify(largo.body));
 const alta=cuerpoSonda(env,[trabajoSonda(item,lineaSonda(item,{arch:'superior',teeth:[{tooth:11,role:'unidad'}]}))],{items:[{kind:'otro',other_text:''}]});
 // S42-T4: el alta ya no lo rechaza por esquema: responde el dominio con V-202.
 const r=await env.post('/api/v1/captura/ordenes',alta);assert.equal(r.status,422,JSON.stringify(r.body));assert.equal(r.body.code,'CAMPO_OBLIGATORIO');assert.equal(r.body.message,TEXTO_OTRO_VACIO);
});
test('V-203: tipo sin lista de elementos da CONFIGURACION_PENDIENTE ([L] y [C])',async()=>{
 const o=await orden(),o2=await ordenClinica();
 const filas=(await owner.query("SELECT id FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='elementos_enviados' AND active AND attributes->'tipos_trabajo' ? 'fija'",[config.labId])).rows.map(x=>x.id);
 try{
  await owner.query('UPDATE tech_catalog_items SET active=false,revision=revision+1 WHERE laboratory_id=$1 AND id=ANY($2::uuid[])',[config.labId,filas]);
  const l=await elementos(o.id,{expected_revision:o.revision,reason:'Corrección SINTÉTICA',items:[{kind:'otro',other_text:'Registro SINTÉTICO'}]});
  assert.equal(l.status,409,JSON.stringify(l.body));assert.equal(l.body.code,'CONFIGURACION_PENDIENTE');assert.equal(l.body.message,textoListaElementosPendiente({tipo:tipoFija,laboratorio:true}));
  const c=await elementos(o2.id,{expected_revision:o2.revision,reason:'Corrección SINTÉTICA',items:[{kind:'otro',other_text:'Registro SINTÉTICO'}]},portal,staffContext);
  assert.equal(c.status,409,JSON.stringify(c.body));assert.equal(c.body.code,'CONFIGURACION_PENDIENTE');assert.equal(c.body.message,textoListaElementosPendiente({tipo:tipoFija,laboratorio:false}));
 }finally{await owner.query('UPDATE tech_catalog_items SET active=true,revision=revision+1 WHERE laboratory_id=$1 AND id=ANY($2::uuid[])',[config.labId,filas]);}
});
test('V-200: ELEMENTO_REQUERIDO al enviar; el borrador sin elementos sí se guarda',async()=>{
 const o=await orden();const d=await env.dto(o.id);assert.equal(d.sent_items?.length??0,0);
 const r=await env.post(`${path(o.id)}/enviar`,{context_id:env.context,expected_revision:d.revision,attachment_ids:[],scan_link_ids:[]});
 assert.equal(r.status,422,JSON.stringify(r.body));assert.equal(r.body.code,'ELEMENTO_REQUERIDO');assert.equal(r.body.message,TEXTO_ELEMENTO_REQUERIDO);
});
test('V-338/V-339/V-340: corrección tras recepción',async()=>{
 const o=await orden({received:true});

 const oc=await ordenClinica({received:true});
 const clinica=await elementos(oc.id,{expected_revision:oc.revision,items:[{kind:'otro',other_text:'Registro SINTÉTICO'}]},portal,staffContext);
 assert.equal(clinica.status,422,JSON.stringify(clinica.body));assert.equal(clinica.body.code,'ELEMENTOS_RECIBIDOS');assert.equal(clinica.body.message,TEXTO_ELEMENTOS_RECIBIDOS);
 // requested_by ausente: el esquema lo deja opcional; responde el dominio con CAMPO_OBLIGATORIO y el texto de la SPEC.
 const sin=await elementos(o.id,{expected_revision:o.revision,reason:'Nota SINTÉTICA',channel_code:canal,items:[{kind:'otro',other_text:'Registro SINTÉTICO'}]});
 assert.equal(sin.status,422,JSON.stringify(sin.body));assert.equal(sin.body.code,'CAMPO_OBLIGATORIO');assert.equal(sin.body.message,TEXTO_CORRECCION_SIN_SOLICITANTE);
 const sinCanal=await elementos(o.id,{expected_revision:o.revision,reason:'Nota SINTÉTICA',requested_by:{kind:'dentista',dentist_id:env.dentist_id},items:[{kind:'otro',other_text:'Registro SINTÉTICO'}]});
 assert.equal(sinCanal.body.code,'CAMPO_OBLIGATORIO');assert.equal(sinCanal.body.message,TEXTO_CORRECCION_SIN_SOLICITANTE);
 const sinNota=await elementos(o.id,{expected_revision:o.revision,channel_code:canal,requested_by:{kind:'dentista',dentist_id:env.dentist_id},items:[{kind:'otro',other_text:'Registro SINTÉTICO'}]});
 assert.equal(sinNota.body.code,'CAMPO_OBLIGATORIO');assert.equal(sinNota.body.message,TEXTO_CORRECCION_SIN_SOLICITANTE);
 if(otroDentista){
  const nombre=(await owner.query('SELECT display_name FROM dentists WHERE laboratory_id=$1 AND id=$2',[config.labId,otroDentista])).rows[0].display_name;
  const mal=await elementos(o.id,{expected_revision:o.revision,reason:'Nota SINTÉTICA',channel_code:canal,requested_by:{kind:'dentista',dentist_id:otroDentista},items:[{kind:'otro',other_text:'Registro SINTÉTICO'}]});
  assert.equal(mal.status,422,JSON.stringify(mal.body));assert.equal(mal.body.code,'SOLICITANTE_NO_VALIDO');assert.equal(mal.body.message,textoSolicitanteNoValido({persona:nombre}));
 }
 const nombreAdmin=(await owner.query('SELECT display_name FROM users WHERE laboratory_id=$1 AND id=$2',[config.labId,USERS.admin])).rows[0].display_name;
 const noClinica=await elementos(o.id,{expected_revision:o.revision,reason:'Nota SINTÉTICA',channel_code:canal,requested_by:{kind:'usuario_clinica',user_id:USERS.admin,context_id:env.context},items:[{kind:'otro',other_text:'Registro SINTÉTICO'}]});
 assert.equal(noClinica.status,422,JSON.stringify(noClinica.body));assert.equal(noClinica.body.code,'SOLICITANTE_NO_VALIDO');assert.equal(noClinica.body.message,textoSolicitanteNoValido({persona:nombreAdmin}));
});
test('CA-135: versión nueva con solicitante y canal, historia conservada',async()=>{
 const o=await orden({received:true,items:[{kind:'catalogo',item_code:modelo.code}]});
 const ok=await elementos(o.id,{expected_revision:o.revision,reason:'Nota SINTÉTICA',channel_code:canal,requested_by:{kind:'dentista',dentist_id:env.dentist_id},items:[{kind:'otro',other_text:'Registro SINTÉTICO'}]});
 assert.equal(ok.status,200,JSON.stringify(ok.body));
 const c=(await owner.query('SELECT header_revision::text,requested_by_kind,requested_by_dentist_id,channel_code,note FROM order_sent_item_corrections WHERE laboratory_id=$1 AND order_id=$2',[config.labId,o.id])).rows;
 assert.deepEqual(c,[{header_revision:ok.body.header_revision,requested_by_kind:'dentista',requested_by_dentist_id:env.dentist_id,channel_code:canal,note:'Nota SINTÉTICA'}]);
 const n=(await owner.query('SELECT header_revision::text h,count(*)::int n FROM order_sent_items WHERE laboratory_id=$1 AND order_id=$2 GROUP BY 1 ORDER BY 1',[config.labId,o.id])).rows;
 assert.equal(n.length,2);assert.equal(n[1].h,ok.body.header_revision);
});

async function fixtureP(c){
 const lab=config.labId,order=randomUUID(),work=randomUUID(),item=randomUUID(),line=randomUUID();
 const customer=(await c.query('SELECT customer_id FROM customer_profiles WHERE laboratory_id=$1 AND code=$2',[lab,'CLN-001'])).rows[0].customer_id;
 const ctx={id:randomUUID(),customer_id:customer};
 await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[lab,ctx.id,USERS.admin,customer]);
 for(const p of ['orders.read','orders.create','orders.economy.read'])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[lab,ctx.id,p]);
 const dentist=(await c.query('SELECT dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND active LIMIT 1',[lab,ctx.customer_id])).rows[0].dentist_id;
 await c.query("INSERT INTO catalog_items(laboratory_id,id,category) VALUES($1,$2,'fija')",[lab,item]);
 await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)
  VALUES($1,$2,1,'ConceptoS31SINTÉTICO','pieza','sin-detalles-v1',true,true,'principal','conceptos31','pieza','no_aplica','definitiva',0)`,[lab,item]);
 await c.query("INSERT INTO catalog_item_version_roles VALUES($1,$2,1,'unidad',true,false,false)",[lab,item]);
 await c.query(`INSERT INTO orders(laboratory_id,id,captured_by,submitted_by,submitted_at,contract_version,customer_id,capture_context_id,submitted_context_id,capture_schema)
  VALUES($1,$2,$3,NULL,NULL,2,$4,$5,NULL,'captura-v1')`,[lab,order,USERS.admin,ctx.customer_id,ctx.id]);
 await c.query(`INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,patient_reference,requesting_dentist_id,dentition)
  VALUES($1,$2::uuid,1,'Paciente105SINTÉTICO '||$2::uuid::text,$3,'adulta')`,[lab,order,dentist]);
 await c.query('INSERT INTO works(laboratory_id,id,order_id,position) VALUES($1,$2,$3,1)',[lab,work,order]);
 await c.query(`INSERT INTO work_versions(laboratory_id,work_id,work_revision,catalog_item_id,catalog_item_version,quantity,unit,details_schema_version,details,urgent)
  VALUES($1,$2,1,$3,1,1,'pieza','sin-detalles-v1','{}',false)`,[lab,work,item]);
 await c.query(`INSERT INTO work_lines(laboratory_id,order_id,header_revision,work_id,work_revision,line_no,line_key,catalog_item_id,catalog_item_version,arch)
  VALUES($1,$2,1,$3,1,1,$4,$5,1,'superior')`,[lab,order,work,line,item]);
 await c.query("INSERT INTO work_line_teeth(laboratory_id,work_id,work_revision,line_no,tooth,role) VALUES($1,$2,1,1,11,'unidad')",[lab,work]);
 const context=ctx.id;
 const operation=randomUUID();await c.query(`INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)
  VALUES($1,$2,$3,'guardarCotizacionCaptura','105sintetico')`,[lab,USERS.admin,operation]);
 return{lab,order,work,item,line,dentist,context,operation,customer:ctx.customer_id};
}
async function quoteP(c,f,{total='100.00',lineAmount='100.00'}={}){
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
async function budgetP({quoteTotal='100.00',initialPrice='150'}={}){
 const c=await owner.connect();let f;
 try{
  await c.query('BEGIN');f=await fixtureP(c);await quoteP(c,f,{total:quoteTotal,lineAmount:quoteTotal});
  await c.query('UPDATE order_admin SET current_quote_revision=1,revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2',[f.lab,f.order]);
  const list=(await c.query('SELECT coalesce(cp.price_list_id,(SELECT id FROM price_lists WHERE laboratory_id=$1 AND active AND is_default LIMIT 1))AS id FROM customer_profiles cp WHERE laboratory_id=$1 AND customer_id=$2',[f.lab,f.customer])).rows[0].id;
  await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price)VALUES($1,$2,$3,'unico',$4)",[f.lab,list,f.item,initialPrice]);f.list=list;
  for(const[scope,payload]of[['ordenes.presupuestos',{vigencia_dias:3}],['ordenes.duplicados',{valor:24,unidad:'horas'}],['comercial.precios',{redondeo:'ninguno',mostrar_iva_incluido:false}],['comercial.descuento_dentista',{activo:false,aplica_sobre_precio_especial:false,tope_pct:'100'}]]){
   const next=(await c.query('SELECT(coalesce(max(revision),0)+1)::text AS rev FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[f.lab,scope])).rows[0].rev;
   await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[f.lab,scope,next,JSON.stringify(payload),USERS.admin,f.operation,'Configuración SINTÉTICA de118']);
   await c.query('INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision',[f.lab,scope,next]);
  }
  await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 const published=await http.post(admin,`/api/v1/captura/ordenes/${f.order}/presupuesto/publicar`,{context_id:f.context,expected_revision:'1',quote_revision:'1'},{extraHeaders:{'x-order-context':f.context}});assert.equal(published.status,200,JSON.stringify(published.body));return{...f,revision:published.body.revision,folio:published.body.folio};
}
test('V-200/V-292: convertir un presupuesto sin elementos da ELEMENTO_REQUERIDO; el presupuesto sin elementos sí se publica',async()=>{
 const f=await budgetP({quoteTotal:'100.00',initialPrice:'100'});
 const r=await http.post(portal,`${path(f.order)}/presupuesto/convertir`,{context_id:portalContext,expected_revision:f.revision,quote_revision:'1',confirmed:true,confirmation_channel:null,confirmed_by:null,edit:null,quote_reference:null},{extraHeaders:{'x-order-context':portalContext}});
 assert.equal(r.status,422,JSON.stringify(r.body));assert.equal(r.body.code,'DATOS_INVALIDOS');assert.equal(r.body.subcode,'ELEMENTO_REQUERIDO');assert.equal(r.body.message,TEXTO_ELEMENTO_REQUERIDO);assert.equal(r.body.field_errors[0].mensaje,TEXTO_ELEMENTO_REQUERIDO);
});
