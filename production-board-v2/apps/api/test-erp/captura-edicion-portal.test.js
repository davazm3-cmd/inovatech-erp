import {capturarConfiguracion,restaurarConfiguracion} from './captura-configuracion-fixture.js';
import {before,after,test}from 'node:test';import assert from 'node:assert/strict';import {randomUUID}from 'node:crypto';
import {config,owner,USERS,nuevaApp,cliente,sesion}from './helpers.js';
let app,http,admin,portal,ctx,staffCtx,customer,dentist,item,list;
const prefix='Paciente SINTÉTICO127 ',preview='/api/v1/captura/ordenes/cotizacion-previa',create='/api/v1/captura/ordenes';
const post=(s,path,body,key=randomUUID())=>http.post(s,path,body,{key,extraHeaders:{'x-order-context':body.context_id}});
const body=()=>({contract_version:'2',context_id:ctx,customer_id:customer,header:{patient_reference:prefix+randomUUID(),requesting_dentist_id:dentist,dentition:'adulta',received_at:null,requested_due_date:null,instructions:null},sent_items:[],tooth_states:[],works:[{client_work_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',quantity:'1',description:null,instructions:null,requested_due_date:null,lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',restoration_kind:'definitiva',clinical_data:{},teeth:[{tooth:11,role:'unidad'}],connectors:[]}]}]});
let configuracionPrevia;
before(async()=>{
 configuracionPrevia=await capturarConfiguracion(owner,config.labId,['comercial.precios','clientes.estados','finanzas.credito']);
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');portal=await sesion('logistica');
 const d=(await owner.query("SELECT cd.customer_id,cd.dentist_id FROM customer_dentists cd JOIN customer_profiles cp USING(laboratory_id,customer_id)WHERE cd.laboratory_id=$1 AND cp.code='CLN-001'AND cd.active LIMIT 1",[config.labId])).rows[0];customer=d.customer_id;dentist=d.dentist_id;ctx=randomUUID();staffCtx=randomUUID();
 await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'clinic_admin',$4),($1,$5,$3,'clinic_staff',$4)",[config.labId,ctx,USERS.logistica,customer,staffCtx]);
 for(const context of[ctx,staffCtx])for(const p of['orders.read','orders.create',...(context===ctx?['orders.economy.read']:[])])await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,context,p]);
 const rev=(await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0]?.revision??'0';
 const policy=await http.post(admin,`/api/v1/captura/clientes/${customer}/politicas`,{who_creates_orders:'ambos',visibility:['ordenes'],branch_required:false,expected_revision:rev,reason:'Política SINTÉTICA123'});assert.equal(policy.status,200,JSON.stringify(policy.body));
 await owner.query("INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope)VALUES($1,$2,$3,'catalogo.gestionar','laboratorio')",[randomUUID(),config.labId,USERS.admin]);
 const catalog=await http.post(await sesion('admin'),'/api/v1/captura/catalogo',{item_id:null,expected_revision:null,reason:'Concepto SINTÉTICO127',concept:{category:'fija',display_name:'Corona SINTÉTICA123',unit:'conjunto',details_schema_version:'sin-detalles-v1',synthetic:true,enabled:true,concept_class:'principal',charge_unit:'pieza',material_mode:'incluye_material',restoration_kind:'definitiva',business_days:1,implant_data_policy:null,retention:null,odontogram_symbol:null,odontogram_color:null,clinical_fields:[],size_axis:null,cut_points:[],separates_extension:null,clasp_includable:null,suggested_proof_codes:[],roles:[{role:'unidad',admits_normal:true,admits_ausente:false,admits_implante:false}],cells:[]}});assert.equal(catalog.status,201,JSON.stringify(catalog.body));item=catalog.body.item_id;
 await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'elementos_enviados','modelo127','Modelo SINTÉTICO127','{\"tipos_trabajo\":[\"fija\"],\"avisar_si_falta_en\":[]}')",[config.labId,randomUUID()]);
 list=(await owner.query('SELECT coalesce(cp.price_list_id,(SELECT id FROM price_lists WHERE laboratory_id=$1 AND active AND is_default LIMIT 1))id FROM customer_profiles cp WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0].id;assert.ok(list,'Synthetic price list required');
 await owner.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price)VALUES($1,$2,$3,'unico',1100)",[config.labId,list,item]);
 const c=await owner.connect();try{await c.query('BEGIN');const key=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','SINTETICO123')",[config.labId,USERS.admin,key]);
 for(const [scope,payload]of[['ordenes.duplicados',{valor:24,unidad:'horas'}],['comercial.precios',{redondeo:'ninguno',mostrar_iva_incluido:false}]]){const r=(await c.query('SELECT(coalesce(max(revision),0)+1)::text rev FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[config.labId,scope])).rows[0].rev;await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[config.labId,scope,r,JSON.stringify(payload),USERS.admin,key,'Política de prueba SINTÉTICA123']);await c.query('INSERT INTO settings_current VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision',[config.labId,scope,r]);}
 await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}'WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[config.labId,USERS.admin,key]);await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}

});
after(async()=>{
 await restaurarConfiguracion(owner,config.labId,USERS.admin,configuracionPrevia??[]);if(app)await app.close();await owner.end();});
async function publicOrder(){
 const b={...body(),sent_items:[{kind:'catalogo',item_code:'modelo127'}]},p=await post(portal,preview,b);assert.equal(p.status,200,JSON.stringify(p.body));
 const saved=await post(portal,create,{...b,quote_reference:p.body.quote_reference});assert.equal(saved.status,201,JSON.stringify(saved.body));
 const sent=await post(portal,`${create}/${saved.body.order_id}/enviar`,{context_id:ctx,expected_revision:saved.body.revision});assert.equal(sent.status,200,JSON.stringify(sent.body));
 const dto=(await owner.query('SELECT revision::text AS admin_revision FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,saved.body.order_id])).rows[0];
 const edit={...b,expected_revision:sent.body.revision,reason:'Edición SINTÉTICA127',works:b.works.map((w,i)=>({...w,work_id:saved.body.works[i].work_id,lines:w.lines.map(l=>({...l,teeth:[...l.teeth,{tooth:12,role:'unidad'}]}))}))};
 return {id:saved.body.order_id,edit,adminRevision:dto.admin_revision};
}
const editPost=(order,ref,s=portal,key=randomUUID())=>http.post(s,`${create}/${order.id}/edicion`,{edit:order.edit,expected_admin_revision:order.adminRevision,quote_reference:ref},{key,extraHeaders:{'x-order-context':order.edit.context_id}});
const editPreview=order=>http.post(portal,`${create}/${order.id}/edicion/vista-previa`,{edit:order.edit},{extraHeaders:{'x-order-context':ctx}});
test('R173/233 edición preview público no escribe clínica/cotización; aceptación usa precio final exacto',async()=>{
 const o=await publicOrder();const before=(await owner.query('SELECT revision::text,header_revision::text FROM orders WHERE laboratory_id=$1 AND id=$2',[config.labId,o.id])).rows[0];
 const p=await editPreview(o);assert.equal(p.status,200,JSON.stringify(p.body));assert.match(p.body.quote_reference,/^[A-Za-z0-9_-]{43}$/);
 assert.deepEqual((await owner.query('SELECT revision::text,header_revision::text FROM orders WHERE laboratory_id=$1 AND id=$2',[config.labId,o.id])).rows[0],before);
 const count=async()=> (await owner.query('SELECT count(*)::int n FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2',[config.labId,o.id])).rows[0].n;const initial=await count();
 await owner.query("UPDATE price_list_items SET price=price+50,revision=revision+1 WHERE laboratory_id=$1 AND price_list_id=$2 AND catalog_item_id=$3 AND price_key='unico'",[config.labId,list,item]);
 const stale=await editPost(o,p.body.quote_reference);assert.equal(stale.status,409,JSON.stringify(stale.body));assert.equal(stale.body.code,'COTIZACION_CAMBIO');assert.equal(await count(),initial);
 assert.deepEqual((await owner.query('SELECT revision::text,header_revision::text FROM orders WHERE laboratory_id=$1 AND id=$2',[config.labId,o.id])).rows[0],before);
 const fresh=await editPreview(o);assert.equal(fresh.status,200,JSON.stringify(fresh.body));const saved=await editPost(o,fresh.body.quote_reference);assert.equal(saved.status,200,JSON.stringify(saved.body));assert.equal(await count(),initial+1);
 const q=(await owner.query('SELECT total::text,kind,accepted_by,accepted_context_id FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2 ORDER BY quote_revision DESC LIMIT 1',[config.labId,o.id])).rows[0];assert.equal(q.total,fresh.body.quote.total);assert.equal(q.kind,'aceptada_portal');assert.equal(q.accepted_by,USERS.logistica);assert.equal(q.accepted_context_id,ctx);
 assert.equal((await owner.query('SELECT count(*)::int n FROM capture_edit_order_quote_acceptances WHERE laboratory_id=$1 AND order_id=$2',[config.labId,o.id])).rows[0].n,1);
});
test('R173/233 sesión y cuerpo exactos; personal sin economía no puede consultar vista previa',async()=>{
 const o=await publicOrder(),p=await editPreview(o);assert.equal(p.status,200,JSON.stringify(p.body));
 const other=await editPost(o,p.body.quote_reference,await sesion('logistica'));assert.equal(other.status,409,JSON.stringify(other.body));assert.equal(other.body.code,'COTIZACION_REQUERIDA');
 const changed={...o,edit:{...o.edit,header:{...o.edit.header,instructions:'Instrucción distinta SINTÉTICA127'}}};const bad=await editPost(changed,p.body.quote_reference);assert.equal(bad.status,409,JSON.stringify(bad.body));assert.equal(bad.body.code,'COTIZACION_CAMBIO');
 const staff=await http.post(portal,`${create}/${o.id}/edicion/vista-previa`,{edit:{...o.edit,context_id:staffCtx}},{extraHeaders:{'x-order-context':staffCtx}});assert.equal(staff.status,403,JSON.stringify(staff.body));
});
test('R-123: la clínica con la pantalla anterior a la recepción recibe «el laboratorio actualizó la orden» (409); con la orden al día, cambiarla es 403',async()=>{
 const o=await publicOrder(),con=revision=>editPost({...o,edit:{...o.edit,expected_revision:revision,header:{...o.edit.header,received_at:new Date().toISOString()}}},null);
 const vieja=await con(String(Number(o.edit.expected_revision)-1));assert.equal(vieja.status,409,JSON.stringify(vieja.body));assert.equal(vieja.body.code,'REVISION_CAMBIO');assert.match(vieja.body.message,/Vuelve a abrirla/);
 const alDia=await con(o.edit.expected_revision);assert.equal(alDia.status,403,JSON.stringify(alDia.body));
});
test('La orden trae el concepto con el que se guardó, aunque el catálogo ya tenga otra versión',async()=>{
 const o=await publicOrder(),r=await http.raw(portal,{url:`${create}/${o.id}`,headers:{'x-order-context':ctx}});assert.equal(r.status,200,JSON.stringify(r.body));
 const w=r.body.works[0];assert.deepEqual(r.body.saved_concepts.map(x=>[x.id,x.revision,x.display_name]),[[w.catalog_item_id,w.catalog_item_version,w.display_name]]);
});
