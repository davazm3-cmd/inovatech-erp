import {capturarConfiguracion,restaurarConfiguracion} from './captura-configuracion-fixture.js';
import {before,after,test}from 'node:test';import assert from 'node:assert/strict';import {randomUUID}from 'node:crypto';
import {config,owner,USERS,nuevaApp,cliente,sesion}from './helpers.js';
let app,http,admin,portal,ctx,staffCtx,customer,dentist,item,list;
const prefix='Paciente SINTÉTICO123 ',preview='/api/v1/captura/ordenes/cotizacion-previa',create='/api/v1/captura/ordenes';
const post=(s,path,body,key=randomUUID())=>http.post(s,path,body,{key,extraHeaders:{'x-order-context':body.context_id}});
const body=()=>({contract_version:'2',context_id:ctx,customer_id:customer,header:{patient_reference:prefix+randomUUID(),requesting_dentist_id:dentist,dentition:'adulta',received_at:null,requested_due_date:null,instructions:null},sent_items:[],tooth_states:[],works:[{client_work_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',quantity:'1',description:null,instructions:null,urgent:false,requested_due_date:null,lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',restoration_kind:'definitiva',clinical_data:{},teeth:[{tooth:11,role:'unidad'}],connectors:[]}]}]});
let configuracionPrevia;
before(async()=>{
 configuracionPrevia=await capturarConfiguracion(owner,config.labId,['comercial.precios','comercial.descuento_dentista','clientes.estados','finanzas.credito']);
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');portal=await sesion('logistica');
 const d=(await owner.query("SELECT cd.customer_id,cd.dentist_id FROM customer_dentists cd JOIN customer_profiles cp USING(laboratory_id,customer_id)WHERE cd.laboratory_id=$1 AND cp.code='CLN-001'AND cd.active LIMIT 1",[config.labId])).rows[0];customer=d.customer_id;dentist=d.dentist_id;ctx=randomUUID();staffCtx=randomUUID();
 await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'clinic_admin',$4),($1,$5,$3,'clinic_staff',$4)",[config.labId,ctx,USERS.logistica,customer,staffCtx]);
 for(const context of[ctx,staffCtx])for(const p of['orders.read','orders.create',...(context===ctx?['orders.economy.read']:[])])await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,context,p]);
 const rev=(await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0]?.revision??'0';
 const policy=await http.post(admin,`/api/v1/captura/clientes/${customer}/politicas`,{who_creates_orders:'ambos',clinic_approves_orders:false,visibility:['ordenes'],budget_visibility:'todos',budget_user_id:null,branch_required:false,expected_revision:rev,reason:'Política SINTÉTICA123'});assert.equal(policy.status,200,JSON.stringify(policy.body));
 await owner.query("INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope)VALUES($1,$2,$3,'catalogo.gestionar','laboratorio')",[randomUUID(),config.labId,USERS.admin]);
 const catalog=await http.post(await sesion('admin'),'/api/v1/captura/catalogo',{item_id:null,expected_revision:null,reason:'Concepto SINTÉTICO123',concept:{category:'fija',display_name:'Corona SINTÉTICA123',unit:'conjunto',details_schema_version:'sin-detalles-v1',synthetic:true,enabled:true,concept_class:'principal',charge_unit:'pieza',material_mode:'incluye_material',restoration_kind:'definitiva',business_days:1,implant_data_policy:null,retention:null,odontogram_symbol:null,odontogram_color:null,allowed_arches:[],double_arch:null,coverages:[],clinical_fields:[],size_axis:null,cut_points:[],separates_extension:null,clasp_includable:null,suggested_proof_codes:[],roles:[{role:'unidad',admits_normal:true,admits_ausente:false,admits_implante:false}],cells:[]}});assert.equal(catalog.status,201,JSON.stringify(catalog.body));item=catalog.body.item_id;
 await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'elementos_enviados','modelo123','Modelo SINTÉTICO123','{\"tipos_trabajo\":[\"fija\"],\"avisar_si_falta_en\":[]}')",[config.labId,randomUUID()]);
 list=(await owner.query('SELECT coalesce(cp.price_list_id,(SELECT id FROM price_lists WHERE laboratory_id=$1 AND active AND is_default LIMIT 1))id FROM customer_profiles cp WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0].id;assert.ok(list,'Synthetic price list required');
 await owner.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price)VALUES($1,$2,$3,'unico',1100)",[config.labId,list,item]);
 const c=await owner.connect();try{await c.query('BEGIN');const key=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','SINTETICO123')",[config.labId,USERS.admin,key]);
 for(const [scope,payload]of[['ordenes.duplicados',{valor:24,unidad:'horas'}],['comercial.precios',{precio_por_segmento:false}],['comercial.descuento_dentista',{activo:false,aplica_sobre_precio_especial:false,tope_pct:'100'}]]){const r=(await c.query('SELECT(coalesce(max(revision),0)+1)::text rev FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[config.labId,scope])).rows[0].rev;await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[config.labId,scope,r,JSON.stringify(payload),USERS.admin,key,'Política de prueba SINTÉTICA123']);await c.query('INSERT INTO settings_current VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision',[config.labId,scope,r]);}
 await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}'WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[config.labId,USERS.admin,key]);await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}

});
after(async()=>{
 await restaurarConfiguracion(owner,config.labId,USERS.admin,configuracionPrevia??[]);if(app)await app.close();await owner.end();});
test('R233 preview real no deja orden/folio/trabajos; guardar aceptada_portal y replay único',async()=>{
 const b=body(),p=await post(portal,preview,b);assert.equal(p.status,200,JSON.stringify(p.body));assert.match(p.body.quote_reference,/^[A-Za-z0-9_-]{43}$/);
 assert.equal((await owner.query('SELECT count(*)::int n FROM order_header_versions WHERE laboratory_id=$1 AND patient_reference=$2',[config.labId,b.header.patient_reference])).rows[0].n,0);
 const hash=(await owner.query('SELECT reference_hash,order_id FROM capture_new_order_quote_previews WHERE laboratory_id=$1 AND actor_id=$2 ORDER BY created_at DESC LIMIT 1',[config.labId,USERS.logistica])).rows[0];assert.equal(hash.order_id,null);assert.notEqual(hash.reference_hash,p.body.quote_reference);
 const sendBody={...b,quote_reference:p.body.quote_reference},key=randomUUID(),saved=await post(portal,create,sendBody,key);assert.equal(saved.status,201,JSON.stringify(saved.body));assert.deepEqual((await post(portal,create,sendBody,key)).body,saved.body);
 const q=(await owner.query('SELECT kind,accepted_by,accepted_context_id,total::text FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2',[config.labId,saved.body.order_id])).rows;assert.equal(q.length,1);assert.equal(q[0].kind,'aceptada_portal');assert.equal(q[0].accepted_by,USERS.logistica);assert.equal(q[0].accepted_context_id,ctx);
 assert.ok(!('total'in saved.body));
});
test('R233 precio cambia y cuerpo cambia: rechazo atómico sin alta; referencia renovada guarda precio visto',async()=>{
 const b=body(),p=await post(portal,preview,b);assert.equal(p.status,200,JSON.stringify(p.body));
 await owner.query("UPDATE price_list_items SET price=1150,revision=revision+1 WHERE laboratory_id=$1 AND price_list_id=$2 AND catalog_item_id=$3 AND price_key='unico'",[config.labId,list,item]);
 const rejected=await post(portal,create,{...b,quote_reference:p.body.quote_reference});assert.equal(rejected.status,409,JSON.stringify(rejected.body));assert.equal(rejected.body.code,'COTIZACION_CAMBIO');
 assert.match(rejected.body.message,/^Los precios cambiaron desde que los vio: .*1,100\.00 → 1,150\.00.*\. Revíselos; al guardar, acepta los nuevos\.$/);
 assert.equal((await owner.query('SELECT count(*)::int n FROM order_header_versions WHERE laboratory_id=$1 AND patient_reference=$2',[config.labId,b.header.patient_reference])).rows[0].n,0);
 const fresh=await post(portal,preview,b);assert.equal(fresh.status,200,JSON.stringify(fresh.body));const changed=await post(portal,create,{...b,header:{...b.header,instructions:'Cambio clínico SINTÉTICO'},quote_reference:fresh.body.quote_reference});assert.equal(changed.status,409,JSON.stringify(changed.body));assert.equal(changed.body.code,'COTIZACION_CAMBIO');const saved=await post(portal,create,{...b,quote_reference:fresh.body.quote_reference});assert.equal(saved.status,201,JSON.stringify(saved.body));
 const q=(await owner.query('SELECT total::text FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2',[config.labId,saved.body.order_id])).rows[0];assert.equal(q.total,fresh.body.quote.total);
});
test('R233 referencia de otra sesión, clínica ajena e importes son rechazados',async()=>{
 const b=body(),p=await post(portal,preview,b);assert.equal(p.status,200,JSON.stringify(p.body));
 const other=await post(await sesion('logistica'),create,{...b,quote_reference:p.body.quote_reference});assert.equal(other.status,409,JSON.stringify(other.body));assert.equal(other.body.code,'COTIZACION_REQUERIDA');
 const foreign=await post(portal,preview,{...b,customer_id:randomUUID()});assert.equal(foreign.status,403,JSON.stringify(foreign.body));
 assert.equal((await post(portal,create,{...b,total:'1',quote_reference:p.body.quote_reference})).status,400);
});
test('R233 personal sin dinero conserva alta sin cotización ni referencia',async()=>{
 const b={...body(),context_id:staffCtx};assert.equal((await post(portal,preview,b)).status,403);
 const saved=await post(portal,create,b);assert.equal(saved.status,201,JSON.stringify(saved.body));assert.equal((await owner.query('SELECT count(*)::int n FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2',[config.labId,saved.body.order_id])).rows[0].n,0);
 assert.equal((await post(portal,create,{...body(),context_id:staffCtx,quote_reference:'a'.repeat(43)})).status,403);
});

test('R233 envío revalida costo actual; renovación server no cambia clínica; aceptación exacta postenvío y replay',async()=>{
 const b={...body(),sent_items:[{kind:'catalogo',item_code:'modelo123'}]},p=await post(portal,preview,b);assert.equal(p.status,200,JSON.stringify(p.body));
 const saved=await post(portal,create,{...b,quote_reference:p.body.quote_reference});assert.equal(saved.status,201,JSON.stringify(saved.body));
 const id=saved.body.order_id,path=`${create}/${id}/enviar`,sendBody={context_id:ctx,expected_revision:saved.body.revision};
 await owner.query("UPDATE price_list_items SET price=price+50,revision=revision+1 WHERE laboratory_id=$1 AND price_list_id=$2 AND catalog_item_id=$3 AND price_key='unico'",[config.labId,list,item]);
 const stale=await post(portal,path,sendBody);assert.equal(stale.status,409,JSON.stringify(stale.body));assert.equal(stale.body.code,'COTIZACION_CAMBIO');
 const old=(await owner.query('SELECT o.revision::text,o.submitted_at,a.folio,(SELECT count(*)::int FROM order_quotes q WHERE(q.laboratory_id,q.order_id)=(o.laboratory_id,o.id))n FROM orders o JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)WHERE o.laboratory_id=$1 AND o.id=$2',[config.labId,id])).rows[0];assert.equal(old.revision,saved.body.revision);assert.equal(old.submitted_at,null);assert.equal(old.folio,null);assert.equal(old.n,1);
 const renewal=await post(portal,`${create}/${id}/cotizacion-portal/preview`,sendBody);assert.equal(renewal.status,200,JSON.stringify(renewal.body));
 const key=randomUUID(),finalBody={...sendBody,quote_reference:renewal.body.quote_reference},sent=await post(portal,path,finalBody,key);assert.equal(sent.status,200,JSON.stringify(sent.body));assert.ok(sent.body.folio);assert.equal(sent.body.review_status,'en_revision');assert.deepEqual((await post(portal,path,finalBody,key)).body,sent.body);
 const q=(await owner.query('SELECT base_order_revision::text,total::text,kind FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2 ORDER BY quote_revision DESC LIMIT 1',[config.labId,id])).rows[0];assert.equal(q.base_order_revision,sent.body.revision);assert.equal(q.total,renewal.body.quote.total);assert.equal(q.kind,'aceptada_portal');
 assert.equal((await owner.query('SELECT count(*)::int n FROM production_units WHERE laboratory_id=$1 AND order_id=$2',[config.labId,id])).rows[0].n,0);
});


test('CA116 aviso financiero: totales guardados, sólo economía vigente, replay único y revocación efectiva',async()=>{
 await owner.query("UPDATE price_list_items SET price=1100,revision=revision+1 WHERE laboratory_id=$1 AND price_list_id=$2 AND catalog_item_id=$3 AND price_key='unico'",[config.labId,list,item]);
 const laboratory=randomUUID(),staff=randomUUID();
 await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'lab_staff',$4),($1,$5,$6,'clinic_staff',$4)",[config.labId,laboratory,USERS.admin,customer,staff,USERS.recepcion]);
 for(const [context,grants]of[[laboratory,['orders.read','orders.create']],[staff,['orders.read']]])for(const grant of grants)await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,context,grant]);
 const b={...body(),sent_items:[{kind:'catalogo',item_code:'modelo123'}]},view=await post(portal,preview,b);assert.equal(view.status,200,JSON.stringify(view.body));
 const created=await post(portal,create,{...b,quote_reference:view.body.quote_reference});assert.equal(created.status,201,JSON.stringify(created.body));const id=created.body.order_id;
 const renewed=await post(portal,`${create}/${id}/cotizacion-portal/preview`,{context_id:ctx,expected_revision:created.body.revision});assert.equal(renewed.status,200,JSON.stringify(renewed.body));
 const sent=await post(portal,`${create}/${id}/enviar`,{context_id:ctx,expected_revision:created.body.revision,quote_reference:renewed.body.quote_reference});assert.equal(sent.status,200,JSON.stringify(sent.body));
 await owner.query("UPDATE price_list_items SET price=1150,revision=revision+1 WHERE laboratory_id=$1 AND price_list_id=$2 AND catalog_item_id=$3 AND price_key='unico'",[config.labId,list,item]);
 const dto=await http.raw(admin,{url:`${create}/${id}`,headers:{'x-order-context':laboratory}});assert.equal(dto.status,200,JSON.stringify(dto.body));
 const key=randomUUID(),url=`${create}/${id}/cotizacion`,payload={context_id:laboratory,expected_revision:dto.body.admin_revision,kind:'recotizacion',reason:'Cambio de precio SINTÉTICO CA116'};
 const priorNoticeIds=new Set((await owner.query("SELECT id FROM notifications WHERE laboratory_id=$1 AND entity_id=$2 AND kind='captura.cambio_clinica'",[config.labId,id])).rows.map(row=>row.id));
 const changed=await post(admin,url,payload,key);assert.equal(changed.status,201,JSON.stringify(changed.body));assert.deepEqual((await post(admin,url,payload,key)).body,changed.body);
 const notices=(await owner.query("SELECT n.id,n.body,n.audience_user_id,m.context_id,m.requires_economy FROM notifications n JOIN capture_change_notice_contexts m ON(m.laboratory_id,m.notification_id)=(n.laboratory_id,n.id)WHERE n.laboratory_id=$1 AND n.entity_id=$2 AND n.kind='captura.cambio_clinica'",[config.labId,id])).rows.filter(row=>!priorNoticeIds.has(row.id));
 assert.equal(new Set(notices.map(n=>n.audience_user_id)).size,notices.length,'un aviso por usuario autorizado');
 const ownNotice=notices.find(n=>n.audience_user_id===USERS.logistica);assert.ok(ownNotice,'la clínica autora recibe su aviso');
 assert.ok(!notices.some(n=>n.context_id===staff),'CA-116: el personal de la clínica no recibe el aviso');
 assert.ok(notices.every(n=>n.requires_economy===true),'cada aviso financiero exige permiso económico vigente');
 // Decisión 17 (David, 2026-10-21): los importes llevan siempre «$» y dos decimales.
 assert.match(ownNotice.body,/\$1,100\.00 → \$1,150\.00/);assert.doesNotMatch(ownNotice.body,/Paciente|SINTÉTICO|aprobación pendiente/);
 let visible=await http.raw(portal,{url:'/api/v1/avisos?limit=100'});assert.equal(visible.status,200,JSON.stringify(visible.body));assert.ok(visible.body.items.some(n=>n.id===ownNotice.id));
 await owner.query("DELETE FROM order_context_grants WHERE laboratory_id=$1 AND context_id=$2 AND permission='orders.economy.read'",[config.labId,ownNotice.context_id]);
 visible=await http.raw(portal,{url:'/api/v1/avisos?limit=100'});assert.equal(visible.status,200,JSON.stringify(visible.body));assert.ok(!visible.body.items.some(n=>n.id===ownNotice.id));
 const marked=await http.post(portal,'/api/v1/avisos/lectura',{ids:[ownNotice.id],leido:true});assert.equal(marked.status,200,JSON.stringify(marked.body));assert.equal(marked.body.changed,'0');
 await owner.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,'orders.economy.read')",[config.labId,ownNotice.context_id]);
 assert.equal((await owner.query('SELECT count(*)::int n FROM production_units WHERE laboratory_id=$1 AND order_id=$2',[config.labId,id])).rows[0].n,0);
});
