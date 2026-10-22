import {habilitarUrgenciaClientesSintetica} from './captura-configuracion-fixture.js';
import {capturarConfiguracion,restaurarConfiguracion} from './captura-configuracion-fixture.js';
import {before,after,test}from 'node:test';import assert from 'node:assert/strict';import {randomUUID}from 'node:crypto';
import {config,owner,USERS,nuevaApp,cliente,sesion}from './helpers.js';
let app,http,admin,portal,ctx,staffCtx,customer,dentist,item,list;
const elementCode='modelo-urgencia-'+randomUUID().slice(0,8);
const prefix='Paciente SINTÉTICO127 ',preview='/api/v1/captura/ordenes/cotizacion-previa',create='/api/v1/captura/ordenes';
const post=(s,path,body,key=randomUUID())=>http.post(s,path,body,{key,extraHeaders:{'x-order-context':body.context_id}});
const body=()=>({contract_version:'2',context_id:ctx,customer_id:customer,header:{patient_reference:prefix+randomUUID(),requesting_dentist_id:dentist,dentition:'adulta',received_at:null,requested_due_date:null,instructions:null},sent_items:[],tooth_states:[],works:[{client_work_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',quantity:'1',description:null,instructions:null,urgent:false,requested_due_date:null,lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',restoration_kind:'definitiva',clinical_data:{},teeth:[{tooth:11,role:'unidad'}],connectors:[]}]}]});
let configuracionPrevia;
before(async()=>{await habilitarUrgenciaClientesSintetica(owner,config.labId,USERS.admin);
 configuracionPrevia=await capturarConfiguracion(owner,config.labId,['comercial.precios','comercial.descuento_dentista','clientes.estados','finanzas.credito']);
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');portal=await sesion('logistica');
 const d=(await owner.query("SELECT cd.customer_id,cd.dentist_id FROM customer_dentists cd JOIN customer_profiles cp USING(laboratory_id,customer_id)WHERE cd.laboratory_id=$1 AND cp.code='CLN-001'AND cd.active LIMIT 1",[config.labId])).rows[0];customer=d.customer_id;dentist=d.dentist_id;ctx=randomUUID();staffCtx=randomUUID();
 await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'clinic_admin',$4),($1,$5,$3,'clinic_staff',$4)",[config.labId,ctx,USERS.logistica,customer,staffCtx]);
 for(const context of[ctx,staffCtx])for(const p of['orders.read','orders.create',...(context===ctx?['orders.economy.read']:[])])await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,context,p]);
 const rev=(await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0]?.revision??'0';
 const policy=await http.post(admin,`/api/v1/captura/clientes/${customer}/politicas`,{who_creates_orders:'ambos',clinic_approves_orders:false,visibility:['ordenes'],budget_visibility:'todos',budget_user_id:null,branch_required:false,expected_revision:rev,reason:'Política SINTÉTICA123'});assert.equal(policy.status,200,JSON.stringify(policy.body));
 // Respuesta 26 (David 2026-10-22): con sucursales activas la sucursal del dentista es obligatoria; otras pruebas pueden haberlas creado, así que se vincula al dentista a una vigente.
 await owner.query('UPDATE customer_dentists SET customer_branch_id=(SELECT id FROM customer_branches WHERE laboratory_id=$1 AND customer_id=$2 AND active ORDER BY id LIMIT 1) WHERE laboratory_id=$1 AND customer_id=$2 AND dentist_id=$3 AND customer_branch_id IS NULL AND EXISTS(SELECT 1 FROM customer_branches WHERE laboratory_id=$1 AND customer_id=$2 AND active)',[config.labId,customer,dentist]);
 await owner.query("INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope)VALUES($1,$2,$3,'catalogo.gestionar','laboratorio')",[randomUUID(),config.labId,USERS.admin]);
 const catalog=await http.post(await sesion('admin'),'/api/v1/captura/catalogo',{item_id:null,expected_revision:null,reason:'Concepto SINTÉTICO127',concept:{category:'fija',display_name:'Corona SINTÉTICA123',unit:'conjunto',details_schema_version:'sin-detalles-v1',synthetic:true,enabled:true,concept_class:'principal',charge_unit:'pieza',material_mode:'incluye_material',restoration_kind:'definitiva',business_days:1,implant_data_policy:null,retention:null,odontogram_symbol:null,odontogram_color:null,allowed_arches:[],double_arch:null,coverages:[],clinical_fields:[],size_axis:null,cut_points:[],separates_extension:null,clasp_includable:null,suggested_proof_codes:[],roles:[{role:'unidad',admits_normal:true,admits_ausente:false,admits_implante:false}],cells:[]}});assert.equal(catalog.status,201,JSON.stringify(catalog.body));item=catalog.body.item_id;
 await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'elementos_enviados',$3,'Modelo SINTÉTICO127','{\"tipos_trabajo\":[\"fija\"],\"avisar_si_falta_en\":[]}')",[config.labId,randomUUID(),elementCode]);
 list=(await owner.query('SELECT coalesce(cp.price_list_id,(SELECT id FROM price_lists WHERE laboratory_id=$1 AND active AND is_default LIMIT 1))id FROM customer_profiles cp WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0].id;assert.ok(list,'Synthetic price list required');
 await owner.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price)VALUES($1,$2,$3,'unico',1100)",[config.labId,list,item]);
 const c=await owner.connect();try{await c.query('BEGIN');const key=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','SINTETICO123')",[config.labId,USERS.admin,key]);
 for(const [scope,payload]of[['ordenes.duplicados',{valor:24,unidad:'horas'}],['comercial.precios',{precio_por_segmento:false}],['comercial.descuento_dentista',{activo:false,aplica_sobre_precio_especial:false,tope_pct:'100'}]]){const r=(await c.query('SELECT(coalesce(max(revision),0)+1)::text rev FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[config.labId,scope])).rows[0].rev;await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[config.labId,scope,r,JSON.stringify(payload),USERS.admin,key,'Política de prueba SINTÉTICA123']);await c.query('INSERT INTO settings_current VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision',[config.labId,scope,r]);}
 await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}'WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[config.labId,USERS.admin,key]);await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}

});
after(async()=>{
 await restaurarConfiguracion(owner,config.labId,USERS.admin,configuracionPrevia??[]);if(app)await app.close();await owner.end();});
async function publicOrder({urgent=false}={}){
 const seed=body();const b={...seed,works:seed.works.map(w=>({...w,urgent})),sent_items:[{kind:'catalogo',item_code:elementCode}]},p=await post(portal,preview,b);assert.equal(p.status,200,JSON.stringify(p.body));
 const saved=await post(portal,create,{...b,quote_reference:p.body.quote_reference});assert.equal(saved.status,201,JSON.stringify(saved.body));
 const sent=await post(portal,`${create}/${saved.body.order_id}/enviar`,{context_id:ctx,expected_revision:saved.body.revision});assert.equal(sent.status,200,JSON.stringify(sent.body));
 const dto=(await owner.query('SELECT revision::text AS admin_revision FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,saved.body.order_id])).rows[0];
 const edit={...b,expected_revision:sent.body.revision,reason:'Edición SINTÉTICA127',works:b.works.map((w,i)=>({...w,work_id:saved.body.works[i].work_id,lines:w.lines.map(l=>({...l,teeth:[...l.teeth,{tooth:12,role:'unidad'}]}))}))};
 return {id:saved.body.order_id,edit,adminRevision:dto.admin_revision};
}
const editPost=(order,ref,s=portal,key=randomUUID())=>http.post(s,`${create}/${order.id}/edicion`,{edit:order.edit,expected_admin_revision:order.adminRevision,quote_reference:ref},{key,extraHeaders:{'x-order-context':order.edit.context_id}});
const editPreview=order=>http.post(portal,`${create}/${order.id}/edicion/vista-previa`,{edit:order.edit},{extraHeaders:{'x-order-context':ctx}});
let labCtx;
async function labContext(){
 if(labCtx)return labCtx;labCtx=randomUUID();
 await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'lab_staff',$4)",[config.labId,labCtx,USERS.admin,customer]);
 for(const permission of ['orders.read','orders.create','orders.economy.read'])await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,labCtx,permission]);
 return labCtx;
}
test('R233 urgencia laboratorio preservada, portal no suma ni recibe porcentaje; LAB completa posteriormente',async()=>{
 const o=await publicOrder({urgent:true}),lc=await labContext();
 const work=o.edit.works[0].work_id;
 const marked=(await owner.query('SELECT urgent_marked_by FROM work_versions WHERE laboratory_id=$1 AND work_id=$2 ORDER BY work_revision DESC LIMIT 1',[config.labId,work])).rows[0];assert.equal(marked.urgent_marked_by,USERS.logistica,'la marca clínica corresponde al usuario real del portal');
 const rev=(await owner.query('SELECT coalesce((SELECT revision FROM capture_commercial_state WHERE laboratory_id=$1 AND order_id=$2),0)::text revision',[config.labId,o.id])).rows[0].revision;
 const urgency=await post(admin,`${create}/${o.id}/urgencia`,{context_id:lc,expected_revision:rev,work_id:work,pct:'20',reason:'Urgencia SINTÉTICA128'});assert.equal(urgency.status,200,JSON.stringify(urgency.body));
 const p=await editPreview(o);assert.equal(p.status,200,JSON.stringify(p.body));assert.equal(p.body.quote.total,null);assert.equal(p.body.quote.trabajos[0].urgencia_pct,null);assert.equal(p.body.quote.trabajos[0].recargo,null);assert.ok(!JSON.stringify(p.body).includes('source_urgency_pct'));
 // Decisión 22 (David, 2026-10-21): fijar el % de urgencia guarda una cotización nueva y sube la revisión administrativa; la edición del portal parte de la revisión vigente.
 const adminRevisionVigente=(await owner.query('SELECT revision::text FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,o.id])).rows[0].revision;assert.notEqual(adminRevisionVigente,o.adminRevision,'fijar el % guarda una cotización y sube la revisión');o.adminRevision=adminRevisionVigente;
 const saved=await editPost(o,p.body.quote_reference);assert.equal(saved.status,200,JSON.stringify(saved.body));
 const wa=(await owner.query('SELECT urgency_pct::text FROM work_admin WHERE laboratory_id=$1 AND work_id=$2',[config.labId,work])).rows[0];assert.equal(wa.urgency_pct,'20.00');
 const actors=(await owner.query('SELECT v.urgent_marked_by,wa.urgency_set_by FROM works w JOIN work_versions v ON(v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision) JOIN work_admin wa ON(wa.laboratory_id,wa.work_id)=(w.laboratory_id,w.id) WHERE w.laboratory_id=$1 AND w.id=$2',[config.labId,work])).rows[0];assert.equal(actors.urgent_marked_by,USERS.logistica);assert.equal(actors.urgency_set_by,USERS.admin);
 const q=(await owner.query("SELECT q.quote_revision::text,q.total::text,q.missing_count,qw.urgency_pct::text,qw.source_urgency_pct::text,public.captura_cotizacion_vigente(q.laboratory_id,q.order_id,q.quote_revision)vigente FROM order_quotes q JOIN order_quote_works qw USING(laboratory_id,order_id,quote_revision) WHERE q.laboratory_id=$1 AND q.order_id=$2 ORDER BY q.quote_revision DESC LIMIT 1",[config.labId,o.id])).rows[0];assert.equal(q.total,null);assert.ok(q.missing_count>0);assert.equal(q.urgency_pct,null);assert.equal(q.source_urgency_pct,'20.00');assert.equal(q.vigente,true);
 const ar=(await owner.query('SELECT revision::text FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,o.id])).rows[0].revision;
 const full=await post(admin,`${create}/${o.id}/cotizacion`,{context_id:lc,expected_revision:ar,kind:'guardada',reason:'Cotización completa SINTÉTICA128'});assert.equal(full.status,201,JSON.stringify(full.body));assert.notEqual(full.body.total,null);
 assert.equal((await owner.query('SELECT source_urgency_pct,urgency_pct::text FROM order_quote_works WHERE laboratory_id=$1 AND order_id=$2 AND quote_revision=$3',[config.labId,o.id,full.body.quote_revision])).rows[0].source_urgency_pct,null);
 assert.equal((await owner.query('SELECT total FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2 AND quote_revision=$3',[config.labId,o.id,q.quote_revision])).rows[0].total,null);
});
test('R173/233 devuelta reenviada acepta referencia127 propia sobre versiones actuales y conserva folio',async()=>{
 const o=await publicOrder(),lc=await labContext();const revision=(await owner.query('SELECT revision::text FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,o.id])).rows[0].revision;
 const returned=await post(admin,`${create}/${o.id}/devolucion`,{context_id:lc,expected_revision:revision,expected_order_revision:o.edit.expected_revision,observations:'Corrección clínica SINTÉTICA128'});assert.equal(returned.status,200,JSON.stringify(returned.body));
 const state=(await owner.query('SELECT o.revision::text,a.revision::text admin_revision,a.folio FROM orders o JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)WHERE o.laboratory_id=$1 AND o.id=$2',[config.labId,o.id])).rows[0];o.edit.expected_revision=state.revision;o.adminRevision=state.admin_revision;
 for(const reason of [undefined,'   ']){
  const edit={...o.edit,...(reason===undefined?{reason:undefined}:{reason})};
  const missing=await http.post(portal,`${create}/${o.id}/edicion`,{edit,expected_admin_revision:o.adminRevision,reenviar:true,quote_reference:null},{extraHeaders:{'x-order-context':ctx}});
  assert.equal(missing.status,422,JSON.stringify(missing.body));assert.equal(missing.body.code,'MOTIVO_REQUERIDO');
 }
 const unchanged=(await owner.query('SELECT o.revision::text,a.revision::text admin_revision,a.review_status FROM orders o JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)WHERE o.laboratory_id=$1 AND o.id=$2',[config.labId,o.id])).rows[0];
 assert.deepEqual(unchanged,{revision:state.revision,admin_revision:state.admin_revision,review_status:'requiere_correccion'});
 // No changed financial inputs: an actual resend still accepts the current preview.
 o.edit.works[0].lines[0].teeth=[{tooth:11,role:'unidad'}];o.edit.header.instructions='Corrección textual SINTÉTICA128';
 const p=await editPreview(o);assert.equal(p.status,200,JSON.stringify(p.body));
 const result=await http.post(portal,`${create}/${o.id}/edicion`,{edit:o.edit,expected_admin_revision:o.adminRevision,reenviar:true,quote_reference:p.body.quote_reference},{extraHeaders:{'x-order-context':ctx}});assert.equal(result.status,200,JSON.stringify(result.body));assert.equal(result.body.review_status,'en_revision');assert.equal(result.body.folio,state.folio);
 assert.equal((await owner.query('SELECT count(*)::int n FROM capture_edit_order_quote_acceptances WHERE laboratory_id=$1 AND order_id=$2',[config.labId,o.id])).rows[0].n,1);
 assert.equal((await owner.query('SELECT count(*)::int n FROM production_units WHERE laboratory_id=$1 AND order_id=$2',[config.labId,o.id])).rows[0].n,0);
});
