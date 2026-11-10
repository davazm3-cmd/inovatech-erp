import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,config,USERS,sesion,nuevaApp,cliente} from './helpers.js';

let app,http,lab,staff,manager,orderId,customerId,labContext,staffContext,managerContext;
const base='/api/v1/captura/ordenes';
const file=Buffer.from('%PDF-1.4\nHistoria CA215 SINTÉTICA\n%%EOF');
const history=(session,context,query='')=>http.raw(session,{url:`${base}/${orderId}/historia${query}`,headers:{'x-order-context':context}});
const upload=(visibility)=>http.raw(lab,{method:'POST',url:`/api/v1/archivos?${new URLSearchParams({entidad:'orden',id:orderId,nombre:`CA215-${visibility}.pdf`,visibilidad:visibility})}`,payload:file,headers:{'content-type':'application/octet-stream','idempotency-key':randomUUID()}});
const classify=(id,visibility)=>http.post(lab,`${base}/${orderId}/archivos/${id}/clase`,{reason:`Clase ${visibility} CA215 SINTÉTICA`,visibility});

before(async()=>{
 app=await nuevaApp({dispatcher:false});http=cliente(app);
 lab=await sesion('admin');staff=await sesion('logistica');manager=await sesion('recepcion');
 const c=await owner.connect();try{
  await c.query('BEGIN');
  const ref=(await c.query("SELECT cd.customer_id,cd.dentist_id FROM customer_dentists cd JOIN customer_profiles cp USING(laboratory_id,customer_id) WHERE cd.laboratory_id=$1 AND cp.code='CLN-001' AND cd.active ORDER BY cd.dentist_id LIMIT 1",[config.labId])).rows[0];assert.ok(ref);
  orderId=randomUUID();customerId=ref.customer_id;labContext=randomUUID();staffContext=randomUUID();managerContext=randomUUID();
  await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[config.labId,labContext,USERS.admin,ref.customer_id]);
  await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'clinic_staff',$4),($1,$5,$6,'clinic_admin',$4)",[config.labId,staffContext,USERS.logistica,ref.customer_id,managerContext,USERS.recepcion]);
  for(const [ctx,permission] of [[labContext,'orders.read'],[staffContext,'orders.read'],[managerContext,'orders.read'],[managerContext,'orders.economy.read']])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,ctx,permission]);
  await c.query("INSERT INTO orders(laboratory_id,id,captured_by,submitted_by,submitted_context_id,contract_version,customer_id,capture_context_id,capture_schema)VALUES($1,$2,$3,$3,$5,2,$4,$5,'captura-v1')",[config.labId,orderId,USERS.admin,ref.customer_id,labContext]);
  await c.query("INSERT INTO order_header_versions(laboratory_id,order_id,header_revision,patient_reference,requesting_dentist_id,dentition,instructions)VALUES($1,$2,1,'Historia CA215 SINTÉTICA',$3,'adulta','Ensayo de audiencias')",[config.labId,orderId,ref.dentist_id]);
  const item=randomUUID(),work=randomUUID(),line=randomUUID();
  await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'removible')",[config.labId,item]);
  await c.query("INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)VALUES($1,$2,1,'Servicio CA215 SINTÉTICO','conjunto','sin-detalles-v1',true,true,'principal','servicio ca215 sintetico','cantidad','no_aplica','no_aplica',0)",[config.labId,item]);
  await c.query('INSERT INTO works(laboratory_id,id,order_id,position)VALUES($1,$2,$3,1)',[config.labId,work,orderId]);
  await c.query("INSERT INTO work_versions(laboratory_id,work_id,work_revision,catalog_item_id,catalog_item_version,quantity,unit,details_schema_version,details,urgent)VALUES($1,$2,1,$3,1,1,'conjunto','sin-detalles-v1','{}',false)",[config.labId,work,item]);
  await c.query('INSERT INTO work_lines(laboratory_id,order_id,header_revision,work_id,work_revision,line_no,line_key,catalog_item_id,catalog_item_version,quantity)VALUES($1,$2,1,$3,1,1,$4,$5,1,1)',[config.labId,orderId,work,line,item]);
  await c.query("INSERT INTO order_sent_items(laboratory_id,order_id,header_revision,item_no,kind,label,other_text)VALUES($1,$2,1,1,'otro','Otro','Modelo CA215 SINTÉTICO')",[config.labId,orderId]);
  await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 const revision=(await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customerId])).rows[0].revision;
 const policy=await http.post(lab,`/api/v1/captura/clientes/${customerId}/politicas`,{who_creates_orders:'ambos',clinic_approves_orders:false,visibility:['ordenes'],budget_visibility:'todos',budget_user_id:null,branch_required:false,expected_revision:revision,reason:'Historia CA215 SINTÉTICA'});
 assert.equal(policy.status,200,JSON.stringify(policy.body));
});
after(async()=>{await app?.close();await owner.end();});

test('CA215: archivos por audiencia histórica e impresiones solo en Historia del laboratorio',async()=>{
 const internal=await upload('interna'),shared=await upload('compartida'),commercial=await upload('comercial');
 for(const result of [internal,shared,commercial])assert.equal(result.status,201,JSON.stringify(result.body));
 const firstStaff=await history(staff,staffContext),firstManager=await history(manager,managerContext);
 assert.equal(firstStaff.status,200,JSON.stringify(firstStaff.body));assert.equal(firstManager.status,200,JSON.stringify(firstManager.body));
 assert.equal(firstStaff.body.items.filter(e=>e.type==='archivo_subido').length,1);
 assert.equal(firstManager.body.items.filter(e=>e.type==='archivo_subido').length,2);
 assert.equal('outputs' in firstStaff.body,false);
 const toShared=await classify(internal.body.attachment_id,'compartida');assert.equal(toShared.status,200,JSON.stringify(toShared.body));
 const toInternal=await classify(shared.body.attachment_id,'interna');assert.equal(toInternal.status,200,JSON.stringify(toInternal.body));
 const stillInternal=await classify(internal.body.attachment_id,'interna');assert.equal(stillInternal.status,200,JSON.stringify(stillInternal.body));
 const classified=(await history(staff,staffContext)).body.items.filter(e=>e.type==='archivo_reclasificado');
 assert.equal(classified.length,3,'La clínica conserva el cambio que antes o después fue compartido');
 assert.ok(classified.every(e=>e.title==='Archivo reclasificado'&&e.detail?.includes('CA215 SINTÉTICA')));
 const preview=await http.raw(lab,{url:`${base}/${orderId}/documento-clinica`,headers:{'x-order-context':labContext}});assert.equal(preview.status,200,JSON.stringify(preview.body));
 const print=await http.post(lab,`${base}/${orderId}/documento-clinica/impresion`,{context_id:labContext,expected_revision:preview.body.revision});assert.equal(print.status,200,JSON.stringify(print.body));
 const printAgain=await http.post(lab,`${base}/${orderId}/documento-clinica/impresion`,{context_id:labContext,expected_revision:preview.body.revision});assert.equal(printAgain.status,200,JSON.stringify(printAgain.body));
 const labHistory=await history(lab,labContext);assert.equal(labHistory.status,200,JSON.stringify(labHistory.body));
 assert.ok(labHistory.body.outputs?.some(x=>x.id===print.body.output_id&&x.subject==='detalle_clinico'&&x.kind==='impresion'));
 const page1=await history(lab,labContext,'?limit=1');assert.equal(page1.status,200,JSON.stringify(page1.body));assert.equal(page1.body.outputs.length,1);assert.ok(page1.body.outputs_next_cursor);
 const cursor=page1.body.outputs_next_cursor,page2=await history(lab,labContext,`?only_outputs=1&limit=1&output_before_at=${encodeURIComponent(cursor.at)}&output_before_id=${cursor.id}`);
 assert.equal(page2.status,200,JSON.stringify(page2.body));assert.equal(page2.body.outputs.length,1);assert.notEqual(page2.body.outputs[0].id,page1.body.outputs[0].id);
 const clinicHistory=await history(staff,staffContext);assert.equal('outputs' in clinicHistory.body,false);
 assert.equal((await history(staff,staffContext,'?only_outputs=1')).status,403);
});

test('R189: vista previa no registra; GET heredado y POST autorizado registran cada descarga sin registrar rechazos',async()=>{
 const uploaded=await upload('compartida');assert.equal(uploaded.status,201,JSON.stringify(uploaded.body));
 const id=uploaded.body.attachment_id,url=`/api/v1/archivos/${id}/contenido`;
 const count=async()=>Number((await owner.query("SELECT count(*) AS n FROM order_output_log WHERE laboratory_id=$1 AND attachment_id=$2",[config.labId,id])).rows[0].n);
 const preview=await http.raw(staff,{url:`${url}?ver=1`,headers:{'x-order-context':staffContext}});
 assert.equal(preview.status,200,JSON.stringify(preview.body));assert.equal(await count(),0);
 const legacy=await http.raw(lab,{url});assert.equal(legacy.status,200,JSON.stringify(legacy.body));
 assert.equal(legacy.headers['x-content-sha256'],uploaded.body.sha256);assert.equal(await count(),1);
 const post=await http.raw(staff,{method:'POST',url:`/api/v1/archivos/${id}/descarga`,headers:{'x-order-context':staffContext}});
 assert.equal(post.status,200,JSON.stringify(post.body));assert.equal(await count(),2);
 // Logística tiene además permiso de laboratorio; el GET heredado sin contexto sigue autorizado y auditado.
 assert.equal((await http.raw(staff,{url})).status,200);assert.equal(await count(),3);
 assert.equal((await http.raw(staff,{method:'POST',url:`/api/v1/archivos/${id}/descarga`,headers:{'x-order-context':staffContext,'x-csrf-token':'invalid'}})).status,403);
 const revoked=await classify(id,'interna');assert.equal(revoked.status,200,JSON.stringify(revoked.body));
 assert.equal((await http.raw(staff,{method:'POST',url:`/api/v1/archivos/${id}/descarga`,headers:{'x-order-context':staffContext}})).status,404);
 assert.equal(await count(),3);
 const rows=(await owner.query("SELECT kind,subject,context_id,file_name,byte_size,sha256 FROM order_output_log WHERE laboratory_id=$1 AND attachment_id=$2 ORDER BY at,id",[config.labId,id])).rows;
 assert.equal(rows.length,3);assert.ok(rows.every(r=>r.kind==='descarga'&&r.subject==='archivo'));
 assert.equal(rows.filter(r=>r.context_id===null).length,2);assert.equal(rows.filter(r=>r.context_id===staffContext).length,1);
 assert.ok(rows.every(r=>r.file_name==='CA215-compartida.pdf'&&Number(r.byte_size)===file.length&&r.sha256===uploaded.body.sha256));
 const visible=(await history(lab,labContext)).body.outputs;assert.ok(visible.some(x=>x.attachment_id===id&&x.file_name==='CA215-compartida.pdf'));
 const commercial=await upload('comercial');assert.equal(commercial.status,201,JSON.stringify(commercial.body));
 const commercialUrl=`/api/v1/archivos/${commercial.body.attachment_id}/contenido`;
 assert.equal((await http.raw(staff,{url:commercialUrl,headers:{'x-order-context':staffContext}})).status,404);
 assert.equal((await http.raw(manager,{url:commercialUrl,headers:{'x-order-context':managerContext}})).status,200);
 const document=await http.raw(lab,{url:`${base}/${orderId}/documento-clinica`,headers:{'x-order-context':labContext}});
 assert.equal(document.status,200,JSON.stringify(document.body));
 const saved=await http.post(lab,`${base}/${orderId}/documento-clinica/descarga`,{context_id:labContext,expected_revision:document.body.revision});
 assert.equal(saved.status,200,JSON.stringify(saved.body));
 assert.equal((await owner.query('SELECT kind,subject FROM order_output_log WHERE laboratory_id=$1 AND id=$2',[config.labId,saved.body.output_id])).rows[0].kind,'descarga');
 const listed=(await history(lab,labContext)).body.outputs.find(x=>x.id===saved.body.output_id);
 assert.equal(listed.subject,'detalle_clinico');assert.equal(listed.work_ids.length,1);
});

test('CA-015/016 VP08: Historia del portal no filtra notas internas',async()=>{
 const privateText='Nota de Historia S2-A SINTÉTICA';
 const created=await http.post(lab,`/api/v1/tablero/ordenes/${orderId}/notas`,{
  body:privateText,category:'operativa',type:'aviso',priority:'normal'});
 assert.equal(created.status,201,JSON.stringify(created.body));
 const internal=await history(lab,labContext);
 assert.equal(internal.status,200,JSON.stringify(internal.body));
 assert.ok(internal.body.items.some(e=>e.type==='nota_creada'&&e.detail===privateText));
 for(const [session,context] of [[staff,staffContext],[manager,managerContext]]){
  const external=await history(session,context);
  assert.equal(external.status,200,JSON.stringify(external.body));
  assert.ok(!external.body.items.some(e=>e.type==='nota_creada'));
  assert.doesNotMatch(JSON.stringify(external.body),/Nota de Historia S2-A SINTÉTICA/);
 }
});
