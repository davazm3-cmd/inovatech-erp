// S40-T4 · CA-104 y CA-233 por HTTP con datos SINTÉTICOS.
// CA-104: quién y cuándo ajustó o descontó una cotización queda en la bitácora y lo ve quien debe verlo.
// CA-233: borrador del dentista independiente y orden del personal de clínica ante un precio que cambió.
import {capturarConfiguracion,restaurarConfiguracion} from './captura-configuracion-fixture.js';
import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,config,USERS,nuevaApp,cliente,sesion} from './helpers.js';
let app,http,admin,tech,portal;

let configuracionPrevia;
before(async()=>{
 configuracionPrevia=await capturarConfiguracion(owner,config.labId,['comercial.precios','comercial.descuento_dentista','clientes.estados','finanzas.credito','ordenes.duplicados','clientes.independientes']);app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');tech=await sesion('tecnico');portal=await sesion('logistica');});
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
  for(const [scope,payload]of[['comercial.precios',{precio_por_segmento:false}],['comercial.descuento_dentista',{activo:false,aplica_sobre_precio_especial:false,tope_pct:'100'}]]){
   const rev=(await c.query('SELECT(coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[f.lab,scope])).rows[0].revision;
   await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason) VALUES($1,$2,$3,$4,$5,$6,$7)',[f.lab,scope,rev,JSON.stringify(payload),USERS.admin,f.operation,'Ensayo S29 SINTÉTICO']);
   await c.query('INSERT INTO settings_current(laboratory_id,scope,revision) VALUES($1,$2,$3) ON CONFLICT(laboratory_id,scope) DO UPDATE SET revision=excluded.revision',[f.lab,scope,rev]);
  }
  await c.query("UPDATE operations SET status='confirmed',http_status=201,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[f.lab,USERS.admin,f.operation]);
  await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 return f;
}

const base='/api/v1/captura/ordenes';
const comercial=f=>`${base}/${f.order}/comercial`;
const leer=(s,f,ctx,sufijo='')=>http.raw(s,{url:`${base}/${f.order}${sufijo}`,headers:{'x-order-context':ctx}});
const descuento=(f,extra={})=>({context_id:f.context,expected_revision:'0',work_line_key:f.line,line_kind:'concepto',price_key:'unico',action:'descuento',pct:'10',amount:null,reason_code:'otro',reason:'Descuento SINTÉTICO S40',...extra});
async function contextoSinEconomia(f){const id=randomUUID();
 await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'clinic_staff',$4)",[f.lab,id,USERS.logistica,f.customer]);
 await owner.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,'orders.read')",[f.lab,id]);return id;}
test('CA-104: descuento y ajuste quedan con quién y cuándo en bitácora inmutable, auditoría y línea; solo la economía lo ve',async()=>{
 const f=await prepararApi(900),path=comercial(f);
 const antes=Date.now()-5000;
 const doble=await http.post(admin,path,descuento(f,{amount:'5.00'}));assert.equal(doble.status,422,JSON.stringify(doble.body));assert.equal(doble.body.code,'DESCUENTO_DOBLE');assert.equal(doble.body.message,'Use porcentaje o monto en el descuento, no los dos.','V-082 literal (decisión de David, 2026-10-21)');
 const largo=await http.post(admin,path,descuento(f,{pct:'10.12345'}));assert.equal(largo.status,400,JSON.stringify(largo.body));
 const sinMotivo=await http.post(admin,path,descuento(f,{reason_code:undefined,reason:undefined}));assert.equal(sinMotivo.status,422,JSON.stringify(sinMotivo.body));assert.equal(sinMotivo.body.code,'MOTIVO_REQUERIDO');
 assert.equal((await owner.query('SELECT count(*)::int n FROM capture_commercial_versions WHERE laboratory_id=$1 AND order_id=$2',[f.lab,f.order])).rows[0].n,0,'los rechazos no dejan bitácora');
 const desc=await http.post(admin,path,descuento(f));
 assert.equal(desc.status,200,JSON.stringify(desc.body));
 const aj=await http.post(admin,path,{context_id:f.context,expected_revision:String(desc.body.revision),work_line_key:f.line,line_kind:'concepto',price_key:'unico',action:'ajuste',amount:'50.00',sign:'+',reason:'Ajuste SINTÉTICO S40'});
 assert.equal(aj.status,200,JSON.stringify(aj.body));
 const versiones=(await owner.query('SELECT revision::text,actor_id,at,discount,adjustments FROM capture_commercial_versions WHERE laboratory_id=$1 AND order_id=$2 ORDER BY revision',[f.lab,f.order])).rows;
 assert.equal(versiones.length,2);
 for(const v of versiones){assert.equal(v.actor_id,USERS.admin);assert.ok(v.at.getTime()>=antes&&v.at.getTime()<=Date.now()+5000,'la hora de la bitácora es la de la operación');}
 assert.equal(Number(versiones[0].discount.pct),10);assert.match(JSON.stringify(versiones[0].discount),/Descuento SINTÉTICO S40/);
 assert.match(JSON.stringify(versiones[1].adjustments),/Ajuste SINTÉTICO S40/);
 const inmutable=await owner.query("UPDATE capture_commercial_versions SET actor_id=actor_id WHERE laboratory_id=$1 AND order_id=$2",[f.lab,f.order]).then(()=>null,e=>e);
 assert.ok(inmutable,'la bitácora comercial no admite UPDATE');
 const auditoria=(await owner.query("SELECT actor_id,occurred_at,data FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2 AND action='comercial_modificado' ORDER BY occurred_at",[f.lab,f.order])).rows;
 assert.equal(auditoria.length,2);for(const a of auditoria){assert.equal(a.actor_id,USERS.admin);assert.ok(a.occurred_at);}
 assert.equal(auditoria[0].data.action,'descuento');assert.equal(auditoria[1].data.action,'ajuste');
 const detalle=await leer(admin,f,f.context);assert.equal(detalle.status,200,JSON.stringify(detalle.body));
 const guardada=await http.post(admin,`${base}/${f.order}/cotizacion`,{context_id:f.context,expected_revision:detalle.body.admin_revision,kind:'guardada',reason:'Cotización SINTÉTICA S40'},{extraHeaders:{'x-order-context':f.context}});
 assert.equal(guardada.status,201,JSON.stringify(guardada.body));
 const linea=(await owner.query('SELECT line_discount_by,line_discount_at,line_discount_pct::text,line_discount_reason,line_amount::text FROM order_price_lines WHERE laboratory_id=$1 AND order_id=$2 AND quote_revision=$3',[f.lab,f.order,guardada.body.quote_revision])).rows[0];
 assert.equal(linea.line_discount_by,USERS.admin);assert.ok(linea.line_discount_at);assert.equal(Number(linea.line_discount_pct),10);assert.match(linea.line_discount_reason,/Descuento SINTÉTICO S40/);
 const vista=await leer(admin,f,f.context,'/cotizacion');assert.equal(vista.status,200,JSON.stringify(vista.body));

 const renglon=vista.body.current.lines[0];
 assert.equal(renglon.line_amount,'860.00');assert.equal(renglon.line_discount_pct,'10.0000');assert.equal(renglon.line_discount_amount,'90.00');
 assert.equal(renglon.line_discount_by,USERS.admin);assert.ok(Date.parse(renglon.line_discount_at)>=antes,'la línea guarda cuándo se descontó');assert.match(renglon.line_discount_reason,/Descuento SINTÉTICO S40/);
 assert.equal(renglon.source_metadata.descuento_aplicado.actor_id,USERS.admin);assert.equal(renglon.source_metadata.descuento_aplicado.motivo_codigo,'otro');
 assert.equal(renglon.source_metadata.ajustes_aplicados[0].actor_id,USERS.admin);assert.match(renglon.source_metadata.ajustes_aplicados[0].motivo,/Ajuste SINTÉTICO S40/);
 const sinEconomia=await leer(await sesion('logistica'),f,(await contextoSinEconomia(f)),'/cotizacion');assert.equal(sinEconomia.status,403,JSON.stringify(sinEconomia.body));assert.doesNotMatch(JSON.stringify(sinEconomia.body),/Descuento SINTÉTICO|line_discount/);
 const tecnico=await http.post(tech,path,descuento(f));assert.equal(tecnico.status,403,JSON.stringify(tecnico.body));
 const historia=await leer(admin,f,f.context,'/historia');assert.equal(historia.status,200,JSON.stringify(historia.body));
 // Decisiones 19 y 45 (David, 2026-10-21): descuento, ajuste y cotización guardada salen de la bitácora en «Historia» para quien ve importes.
 const comerciales=historia.body.items.filter(e=>e.type==='comercial_modificado');
 assert.equal(comerciales.length,2,'la historia trae el descuento y el ajuste');
 assert.ok(comerciales.some(e=>/Descuento aplicado · 10 %.*Descuento SINTÉTICO S40/.test(e.detail)),JSON.stringify(comerciales));
 assert.ok(comerciales.some(e=>/Ajuste aplicado · \+50.*Ajuste SINTÉTICO S40/.test(e.detail)),JSON.stringify(comerciales));
 assert.ok(comerciales.every(e=>e.actor_id===USERS.admin&&e.audience==='clinica_importes'&&e.at));
 const guardadas=historia.body.items.filter(e=>e.type==='cotizacion_guardada');
 assert.equal(guardadas.length,1);assert.match(guardadas[0].detail,/Cotización SINTÉTICA S40/);
 assert.equal((await owner.query("SELECT count(*)::int n FROM order_events WHERE laboratory_id=$1 AND order_id=$2 AND type='cotizacion_guardada'",[f.lab,f.order])).rows[0].n,0,'cotizacion_guardada no se escribe como evento');
 // La clínica sin importes no los ve: se comprueba en captura-s38-historia-visible (esta orden no tiene política de portal).
});

let ctx,staffCtx,customer,dentist,item,list,prefix='Paciente SINTÉTICO233 ';
const preview='/api/v1/captura/ordenes/cotizacion-previa',create='/api/v1/captura/ordenes';
const post=(s,path,body,key=randomUUID())=>http.post(s,path,body,{key,extraHeaders:{'x-order-context':body.context_id}});
const bodyOrden=(c=ctx,cust=customer,dent=dentist)=>({contract_version:'2',context_id:c,customer_id:cust,header:{patient_reference:prefix+randomUUID(),requesting_dentist_id:dent,dentition:'adulta',received_at:null,requested_due_date:null,instructions:null},sent_items:[],tooth_states:[],works:[{client_work_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',quantity:'1',description:null,instructions:null,urgent:false,requested_due_date:null,lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',restoration_kind:'definitiva',clinical_data:{},teeth:[{tooth:11,role:'unidad'}],connectors:[]}]}]});
async function prepararPortal(){
 const d=(await owner.query("SELECT cd.customer_id,cd.dentist_id FROM customer_dentists cd JOIN customer_profiles cp USING(laboratory_id,customer_id)WHERE cd.laboratory_id=$1 AND cp.code='CLN-001'AND cd.active LIMIT 1",[config.labId])).rows[0];customer=d.customer_id;dentist=d.dentist_id;ctx=randomUUID();staffCtx=randomUUID();
 await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'clinic_admin',$4),($1,$5,$3,'clinic_staff',$4)",[config.labId,ctx,USERS.logistica,customer,staffCtx]);
 for(const context of[ctx,staffCtx])for(const p of['orders.read','orders.create',...(context===ctx?['orders.economy.read']:[])])await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,context,p]);
 const rev=(await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0]?.revision??'0';
 const policy=await http.post(admin,`/api/v1/captura/clientes/${customer}/politicas`,{who_creates_orders:'ambos',clinic_approves_orders:false,visibility:['ordenes'],budget_visibility:'todos',budget_user_id:null,branch_required:false,expected_revision:rev,reason:'Política SINTÉTICA123'});assert.equal(policy.status,200,JSON.stringify(policy.body));
 await owner.query("INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope)VALUES($1,$2,$3,'catalogo.gestionar','laboratorio')",[randomUUID(),config.labId,USERS.admin]);
 const catalog=await http.post(await sesion('admin'),'/api/v1/captura/catalogo',{item_id:null,expected_revision:null,reason:'Concepto SINTÉTICO123',concept:{category:'fija',display_name:'Corona SINTÉTICA233',unit:'conjunto',details_schema_version:'sin-detalles-v1',synthetic:true,enabled:true,concept_class:'principal',charge_unit:'pieza',material_mode:'incluye_material',restoration_kind:'definitiva',business_days:1,implant_data_policy:null,retention:null,odontogram_symbol:null,odontogram_color:null,allowed_arches:[],double_arch:null,coverages:[],clinical_fields:[],size_axis:null,cut_points:[],separates_extension:null,clasp_includable:null,suggested_proof_codes:[],roles:[{role:'unidad',admits_normal:true,admits_ausente:false,admits_implante:false}],cells:[]}});assert.equal(catalog.status,201,JSON.stringify(catalog.body));item=catalog.body.item_id;
 await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'elementos_enviados','modelo233','Modelo SINTÉTICO233','{\"tipos_trabajo\":[\"fija\"],\"avisar_si_falta_en\":[]}')",[config.labId,randomUUID()]);
 list=(await owner.query('SELECT coalesce(cp.price_list_id,(SELECT id FROM price_lists WHERE laboratory_id=$1 AND active AND is_default LIMIT 1))id FROM customer_profiles cp WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0].id;assert.ok(list,'Synthetic price list required');
 await owner.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price)VALUES($1,$2,$3,'unico',1100)",[config.labId,list,item]);
 const c=await owner.connect();try{await c.query('BEGIN');const key=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','SINTETICO123')",[config.labId,USERS.admin,key]);
 for(const [scope,payload]of[['ordenes.duplicados',{valor:24,unidad:'horas'}],['comercial.precios',{precio_por_segmento:false}],['comercial.descuento_dentista',{activo:false,aplica_sobre_precio_especial:false,tope_pct:'100'}]]){const r=(await c.query('SELECT(coalesce(max(revision),0)+1)::text rev FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[config.labId,scope])).rows[0].rev;await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[config.labId,scope,r,JSON.stringify(payload),USERS.admin,key,'Política de prueba SINTÉTICA123']);await c.query('INSERT INTO settings_current VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision',[config.labId,scope,r]);}
 await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}'WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[config.labId,USERS.admin,key]);await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}

test('CA-233: dentista independiente (borrador y envío con precio cambiado) y personal de clínica (sin precio ni aceptación)',async()=>{
 await prepararPortal();
 const ind=(await owner.query("SELECT cu.id AS customer_id,cd.dentist_id,coalesce(cp.price_list_id,(SELECT id FROM price_lists WHERE laboratory_id=$1 AND active AND is_default LIMIT 1))list FROM customers cu JOIN customer_dentists cd ON(cd.laboratory_id,cd.customer_id)=(cu.laboratory_id,cu.id) LEFT JOIN customer_profiles cp ON(cp.laboratory_id,cp.customer_id)=(cu.laboratory_id,cu.id) WHERE cu.laboratory_id=$1 AND cu.kind='independent_dentist' AND cu.active AND cd.active ORDER BY cu.id LIMIT 1",[config.labId])).rows[0];
 assert.ok(ind,'se requiere dentista independiente sintético');
 const ajuste=(await http.get(admin,'/api/v1/configuracion/ajustes/clientes.independientes')).body;
 const habilita=await http.post(admin,'/api/v1/configuracion/ajustes/clientes.independientes',{expected_revision:ajuste.revision,payload:{...ajuste.payload,portal_independientes:true},reason:'CA-233 habilitación SINTÉTICA'});assert.equal(habilita.status,200,JSON.stringify(habilita.body));
 const ctxInd=randomUUID(),ctxLab=randomUUID();
 await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id)VALUES($1,$2,$3,'independent_dentist',$4,$5)",[config.labId,ctxInd,USERS.logistica,ind.customer_id,ind.dentist_id]);
 await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[config.labId,ctxLab,USERS.admin,ind.customer_id]);
 for(const [c,gs]of[[ctxInd,['orders.read','orders.create','orders.economy.read']],[ctxLab,['orders.read','orders.economy.read']]])for(const g of gs)await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,c,g]);
 const precio=p=>owner.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price)VALUES($1,$2,$3,'unico',$4)ON CONFLICT(laboratory_id,price_list_id,catalog_item_id,price_key)DO UPDATE SET price=excluded.price,revision=price_list_items.revision+1",[config.labId,ind.list,item,p]);
 await precio(1100);
 // Borrador del independiente: ve el precio al capturar y guardar ya es aceptarlo.
 const b={...bodyOrden(ctxInd,ind.customer_id,ind.dentist_id),sent_items:[{kind:'catalogo',item_code:'modelo233'}]},p=await post(portal,preview,b);assert.equal(p.status,200,JSON.stringify(p.body));assert.equal(p.body.quote.total,'1100.00');
 const borrador=await post(portal,create,{...b,quote_reference:p.body.quote_reference});assert.equal(borrador.status,201,JSON.stringify(borrador.body));assert.ok(!('total'in borrador.body));
 const id=borrador.body.order_id;
 const inicial=(await owner.query("SELECT quote_revision::text,kind,accepted_by,accepted_context_id,accepted_at,total::text FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2",[config.labId,id])).rows;
 assert.equal(inicial.length,1);assert.equal(inicial[0].kind,'aceptada_portal');assert.equal(inicial[0].accepted_by,USERS.logistica);assert.equal(inicial[0].accepted_context_id,ctxInd);assert.ok(inicial[0].accepted_at);assert.equal(inicial[0].total,'1100.00');
 assert.equal((await owner.query('SELECT submitted_at FROM orders WHERE laboratory_id=$1 AND id=$2',[config.labId,id])).rows[0].submitted_at,null,'sigue siendo borrador');
 // El precio sube y envía sin volver a ver: 409 con la lista, y nada se guarda.
 await precio(1150);
 const envio={context_id:ctxInd,expected_revision:borrador.body.revision},path=`${create}/${id}/enviar`;
 const viejo=await post(portal,path,envio);assert.equal(viejo.status,409,JSON.stringify(viejo.body));assert.equal(viejo.body.code,'COTIZACION_CAMBIO');
 assert.match(viejo.body.message,/^Los precios cambiaron desde que los vio: .*1,100\.00 → 1,150\.00.*\. Revíselos; al guardar, acepta los nuevos\.$/);
 const tras=(await owner.query("SELECT o.revision::text,o.submitted_at,a.folio,(SELECT count(*)::int FROM order_quotes q WHERE(q.laboratory_id,q.order_id)=(o.laboratory_id,o.id))n FROM orders o JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)WHERE o.laboratory_id=$1 AND o.id=$2",[config.labId,id])).rows[0];
 assert.equal(tras.revision,borrador.body.revision);assert.equal(tras.submitted_at,null);assert.equal(tras.folio,null);assert.equal(tras.n,1,'nada se guardó con el 409');
 const importes=await post(portal,path,{...envio,total:'1'});assert.equal(importes.status,400,JSON.stringify(importes.body));
 // Acepta los 1,150 y el laboratorio ve la inicial (1,100) junto a la nueva (1,150).
 const renovada=await post(portal,`${create}/${id}/cotizacion-portal/preview`,envio);assert.equal(renovada.status,200,JSON.stringify(renovada.body));assert.equal(renovada.body.quote.total,'1150.00');
 const enviada=await post(portal,path,{...envio,quote_reference:renovada.body.quote_reference});assert.equal(enviada.status,200,JSON.stringify(enviada.body));assert.ok(enviada.body.folio);
 const quotes=(await owner.query("SELECT quote_revision::text,kind,total::text,accepted_by,accepted_at FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2 ORDER BY quote_revision",[config.labId,id])).rows;
 assert.deepEqual(quotes.map(q=>[q.kind,q.total]),[['aceptada_portal','1100.00'],['aceptada_portal','1150.00']]);assert.ok(quotes.every(q=>q.accepted_by===USERS.logistica&&q.accepted_at));
 const lab=await leer(admin,{order:id},ctxLab,'/cotizacion');assert.equal(lab.status,200,JSON.stringify(lab.body));
 assert.equal(lab.body.current.quote.total,'1150.00');assert.equal(lab.body.initial?.quote.total,'1100.00',JSON.stringify(lab.body.initial));
 // Personal de la clínica: pide sin ver precio, sin aceptación, y el envío no se frena por el precio.
 await precio(1100);
 const sb={...bodyOrden(staffCtx),sent_items:[{kind:'catalogo',item_code:'modelo233'}]};assert.equal((await post(portal,preview,sb)).status,403);
 const pedido=await post(portal,create,sb);assert.equal(pedido.status,201,JSON.stringify(pedido.body));
 const detalle=await leer(portal,{order:pedido.body.order_id},staffCtx);assert.equal(detalle.status,200,JSON.stringify(detalle.body));assert.doesNotMatch(JSON.stringify(detalle.body),/"(?:total|amount|unit_price)"\s*:\s*"?\d/);
 assert.equal((await leer(portal,{order:pedido.body.order_id},staffCtx,'/cotizacion')).status,403);
 await precio(1250);
 const sale=await post(portal,`${create}/${pedido.body.order_id}/enviar`,{context_id:staffCtx,expected_revision:pedido.body.revision});assert.equal(sale.status,200,JSON.stringify(sale.body));assert.ok(sale.body.folio);
 assert.equal((await owner.query("SELECT count(*)::int n FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2 AND kind='aceptada_portal'",[config.labId,pedido.body.order_id])).rows[0].n,0,'el personal no acepta costo');
});

// Decisión de David (2026-10-21, opción a): la línea de precio guarda quién, cuándo y motivo del ajuste y el código de motivo del descuento.
test('CA-104: el ajuste guarda quién, cuándo y motivo en columnas de la línea de precio (adjustment_by/at/reason, line_discount_reason_code)',async()=>{
 const f=await prepararApi(900),path=comercial(f);
 assert.equal((await http.post(admin,path,descuento(f))).status,200);
 const detalle=await leer(admin,f,f.context);
 const aj=await http.post(admin,path,{context_id:f.context,expected_revision:'1',work_line_key:f.line,line_kind:'concepto',price_key:'unico',action:'ajuste',amount:'50.00',sign:'+',reason:'Ajuste SINTÉTICO S40'});assert.equal(aj.status,200,JSON.stringify(aj.body));
 const q=await http.post(admin,`${base}/${f.order}/cotizacion`,{context_id:f.context,expected_revision:detalle.body.admin_revision,kind:'guardada',reason:'Cotización SINTÉTICA S40'},{extraHeaders:{'x-order-context':f.context}});assert.equal(q.status,201,JSON.stringify(q.body));
 const l=(await owner.query('SELECT adjustment_by,adjustment_at,adjustment_reason,line_discount_reason_code FROM order_price_lines WHERE laboratory_id=$1 AND order_id=$2 AND quote_revision=$3',[f.lab,f.order,q.body.quote_revision])).rows[0];
 assert.equal(l.adjustment_by,USERS.admin);assert.ok(l.adjustment_at);assert.match(l.adjustment_reason,/Ajuste SINTÉTICO S40/);assert.equal(l.line_discount_reason_code,'otro');
});
