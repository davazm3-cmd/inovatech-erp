import {capturarConfiguracion,restaurarConfiguracion,instalarCalendarioSintetico} from './captura-configuracion-fixture.js';
import {before,after,test}from 'node:test';import assert from 'node:assert/strict';import {randomUUID}from 'node:crypto';
import {config,owner,USERS,nuevaApp,cliente,sesion}from './helpers.js';
let app,http,admin,portal,ctx,staffCtx,customer,dentist,item,list;
const elementCode='modelo-urgencia-'+randomUUID().slice(0,8);
const prefix='Paciente SINTÉTICO127 ',preview='/api/v1/captura/ordenes/cotizacion-previa',create='/api/v1/captura/ordenes';
const post=(s,path,body,key=randomUUID())=>http.post(s,path,body,{key,extraHeaders:{'x-order-context':body.context_id}});
const body=()=>({contract_version:'2',context_id:ctx,customer_id:customer,header:{patient_reference:prefix+randomUUID(),requesting_dentist_id:dentist,dentition:'adulta',received_at:null,requested_due_date:null,instructions:null},sent_items:[],tooth_states:[],works:[{client_work_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',quantity:'1',description:null,instructions:null,urgent:false,requested_due_date:null,lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',restoration_kind:'definitiva',clinical_data:{},teeth:[{tooth:11,role:'unidad'}],connectors:[]}]}]});
let configuracionPrevia;
before(async()=>{
 configuracionPrevia=await capturarConfiguracion(owner,config.labId,['comercial.precios','comercial.descuento_dentista','clientes.estados','finanzas.credito','laboratorio.calendario']);await instalarCalendarioSintetico(owner,config.labId,USERS.admin);
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');portal=await sesion('logistica');
 const d=(await owner.query("SELECT cd.customer_id,cd.dentist_id FROM customer_dentists cd JOIN customer_profiles cp USING(laboratory_id,customer_id)WHERE cd.laboratory_id=$1 AND cp.code='CLN-001'AND cd.active LIMIT 1",[config.labId])).rows[0];customer=d.customer_id;dentist=d.dentist_id;ctx=randomUUID();staffCtx=randomUUID();
 await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'clinic_admin',$4),($1,$5,$3,'clinic_staff',$4)",[config.labId,ctx,USERS.logistica,customer,staffCtx]);
 for(const context of[ctx,staffCtx])for(const p of['orders.read','orders.create',...(context===ctx?['orders.economy.read']:[])])await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,context,p]);
 const rev=(await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0]?.revision??'0';
 const policy=await http.post(admin,`/api/v1/captura/clientes/${customer}/politicas`,{who_creates_orders:'ambos',clinic_approves_orders:false,visibility:['ordenes'],budget_visibility:'todos',budget_user_id:null,branch_required:false,expected_revision:rev,reason:'Política SINTÉTICA S42R'});assert.equal(policy.status,200,JSON.stringify(policy.body));
 await owner.query("INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope)VALUES($1,$2,$3,'catalogo.gestionar','laboratorio')",[randomUUID(),config.labId,USERS.admin]);
 const catalog=await http.post(await sesion('admin'),'/api/v1/captura/catalogo',{item_id:null,expected_revision:null,reason:'Concepto SINTÉTICO127',concept:{category:'fija',display_name:'Corona SINTÉTICA S42R',unit:'conjunto',details_schema_version:'sin-detalles-v1',synthetic:true,enabled:true,concept_class:'principal',charge_unit:'pieza',material_mode:'incluye_material',restoration_kind:'definitiva',business_days:1,implant_data_policy:null,retention:null,odontogram_symbol:null,odontogram_color:null,allowed_arches:[],double_arch:null,coverages:[],clinical_fields:[],size_axis:null,cut_points:[],separates_extension:null,clasp_includable:null,suggested_proof_codes:[],roles:[{role:'unidad',admits_normal:true,admits_ausente:false,admits_implante:false}],cells:[]}});assert.equal(catalog.status,201,JSON.stringify(catalog.body));item=catalog.body.item_id;
 await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'elementos_enviados',$3,'Modelo SINTÉTICO127','{\"tipos_trabajo\":[\"fija\"],\"avisar_si_falta_en\":[]}')",[config.labId,randomUUID(),elementCode]);
 list=(await owner.query('SELECT coalesce(cp.price_list_id,(SELECT id FROM price_lists WHERE laboratory_id=$1 AND active AND is_default LIMIT 1))id FROM customer_profiles cp WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0].id;assert.ok(list,'Synthetic price list required');
 await owner.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price)VALUES($1,$2,$3,'unico',1100)",[config.labId,list,item]);
 const c=await owner.connect();try{await c.query('BEGIN');const key=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','SINTETICO123')",[config.labId,USERS.admin,key]);
 for(const [scope,payload]of[['ordenes.duplicados',{valor:24,unidad:'horas'}],['comercial.precios',{precio_por_segmento:false}],['comercial.descuento_dentista',{activo:false,aplica_sobre_precio_especial:false,tope_pct:'100'}]]){const r=(await c.query('SELECT(coalesce(max(revision),0)+1)::text rev FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[config.labId,scope])).rows[0].rev;await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[config.labId,scope,r,JSON.stringify(payload),USERS.admin,key,'Política de prueba SINTÉTICA S42R']);await c.query('INSERT INTO settings_current VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision',[config.labId,scope,r]);}
 await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}'WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[config.labId,USERS.admin,key]);await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}

});
after(async()=>{
 await restaurarConfiguracion(owner,config.labId,USERS.admin,configuracionPrevia??[]);if(app)await app.close();await owner.end();});
// DEC-CAP-53: el portal no crea con escaneo en la misma operación (alta, escaneo y envío son tres operaciones),
// así que la versión 1 nace sin recepción y el envío del pedido solo digital agrega la versión 2 con received_at.
const versiones=async id=>(await owner.query('SELECT header_revision::text h,received_at IS NOT NULL AS recibida FROM order_header_versions WHERE laboratory_id=$1 AND order_id=$2 ORDER BY header_revision',[config.labId,id])).rows;
test('DEC-CAP-53 portal: pedido solo digital (sin elementos físicos) con escaneo y envío registra la recepción en una versión nueva',async()=>{
 const b=body(),p=await post(portal,preview,b);assert.equal(p.status,200,JSON.stringify(p.body));
 const saved=await post(portal,create,{...b,quote_reference:p.body.quote_reference});assert.equal(saved.status,201,JSON.stringify(saved.body));
 const id=saved.body.order_id;assert.deepEqual(await versiones(id),[{h:'1',recibida:false}]);
 const esc=await post(portal,`${create}/${id}/escaneos`,{context_id:ctx,url:'https://escaneos.ejemplo.test/s42-portal',replaces_link_id:null});assert.equal(esc.status,201,JSON.stringify(esc.body));
 const rev=(await owner.query('SELECT revision::text r FROM orders WHERE laboratory_id=$1 AND id=$2',[config.labId,id])).rows[0].r;
 const sent=await post(portal,`${create}/${id}/enviar`,{context_id:ctx,expected_revision:rev,scan_link_ids:[esc.body.link_id]});assert.equal(sent.status,200,JSON.stringify(sent.body));
 assert.deepEqual(await versiones(id),[{h:'1',recibida:false},{h:'2',recibida:true}]);
 const o=(await owner.query('SELECT header_revision::text h,revision::text r FROM orders WHERE laboratory_id=$1 AND id=$2',[config.labId,id])).rows[0];assert.equal(o.h,'2');assert.equal(String(sent.body.revision),o.r);
});
test('DEC-CAP-53 portal: con un elemento físico enviado no se registra recepción automática',async()=>{
 const b={...body(),sent_items:[{kind:'catalogo',item_code:elementCode}]},p=await post(portal,preview,b);assert.equal(p.status,200,JSON.stringify(p.body));
 const saved=await post(portal,create,{...b,quote_reference:p.body.quote_reference});assert.equal(saved.status,201,JSON.stringify(saved.body));const id=saved.body.order_id;
 const esc=await post(portal,`${create}/${id}/escaneos`,{context_id:ctx,url:'https://escaneos.ejemplo.test/s42-portal-fisico',replaces_link_id:null});assert.equal(esc.status,201,JSON.stringify(esc.body));
 const rev=(await owner.query('SELECT revision::text r FROM orders WHERE laboratory_id=$1 AND id=$2',[config.labId,id])).rows[0].r;
 const sent=await post(portal,`${create}/${id}/enviar`,{context_id:ctx,expected_revision:rev,scan_link_ids:[esc.body.link_id]});assert.equal(sent.status,200,JSON.stringify(sent.body));
 assert.deepEqual(await versiones(id),[{h:'1',recibida:false}]);
});
