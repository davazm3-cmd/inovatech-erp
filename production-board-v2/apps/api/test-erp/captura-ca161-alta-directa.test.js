import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,config,USERS,nuevaApp,cliente,sesion} from './helpers.js';
import {instalarCalendarioSintetico} from './captura-configuracion-fixture.js';
import {prepararContextoSondas,conceptoSonda,definicionSonda,lineaSonda,trabajoSonda,cuerpoSonda} from './captura-paridad-clinica-builder.mjs';

let app,http,admin,env,item,proofCode,elementCode,commitmentDate,reviewer,reviewContext,noReviewer,noReviewContext,portal,portalEnv,portalMoneyEnv;
const route='/api/v1/captura/ordenes/alta-directa';
const count=async(table)=>Number((await owner.query(`SELECT count(*) AS n FROM ${table} WHERE laboratory_id=$1`,[config.labId])).rows[0].n);
const snapshots=async()=>Object.fromEntries(await Promise.all([
 'orders','order_header_versions','works','work_versions','work_lines','work_line_teeth',
 'order_proofs','order_sent_items','order_tooth_states',
].map(async table=>[table,await count(table)])));
const body=(scope=env)=>{
 const works=[11,12].map(tooth=>trabajoSonda(item,lineaSonda(item,{arch:'superior',teeth:[{tooth,role:'unidad'}]})));
 works.forEach(w=>w.planned_proofs=[{kind:'catalogo',proof_code:proofCode}]);
 const result=cuerpoSonda(scope,works,{items:[{kind:'catalogo',item_code:elementCode}]});
 result.header.patient_reference=`CA161 alta directa SINTÉTICA ${randomUUID()}`;
 return result;
};
const post=(path,value,options={})=>env.post(path,value,options);
const prepare=async()=>{
 const result=await post('/api/v1/captura/preparaciones',{
  context_id:env.context,customer_id:env.customer_id,requesting_dentist_id:env.dentist_id,
 });
 assert.equal(result.status,201,JSON.stringify(result.body));
 assert.match(result.body.preparation_id,/^[0-9a-f-]{36}$/);
 return result.body.preparation_id;
};
const upload=async preparationId=>{
 const result=await http.raw(admin,{method:'POST',
  url:`/api/v1/captura/preparaciones/${preparationId}/archivos?${new URLSearchParams({nombre:'CA161 SINTÉTICO.pdf',visibilidad:'interna'})}`,
  payload:Buffer.from('%PDF-1.4\nCA161 SINTÉTICO\n%%EOF'),
  headers:{'content-type':'application/octet-stream','idempotency-key':randomUUID(),'x-order-context':env.context},
 });
 assert.equal(result.status,201,JSON.stringify(result.body));
 return result.body.attachment_id;
};
const link=async preparationId=>{
 const result=await post(`/api/v1/captura/preparaciones/${preparationId}/escaneos`,{
  context_id:env.context,url:`https://example.org/ca161/${randomUUID()}`,additional:false,replaces_link_id:null,
 });
 assert.equal(result.status,201,JSON.stringify(result.body));
 return result.body.link_id;
};
const direct=(clinical,preparationId,attachmentIds,scanLinkIds=[],action='registrar',options={})=>post(route,{
 ...clinical,preparation_id:preparationId,attachment_ids:attachmentIds,scan_link_ids:scanLinkIds,action,
},options);

before(async()=>{
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');env=await prepararContextoSondas(http,admin);
 // Registrar como laboratorio pone la recepción (Decisión de David, 2026-10-19): aceptar propone fechas y necesita calendario.
 await instalarCalendarioSintetico(owner,config.labId,USERS.admin);
 const revision=(await owner.query("SELECT (coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope='ordenes.duplicados'",[config.labId])).rows[0].revision;
 const operation=randomUUID();
 await owner.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result)VALUES($1,$2,$3,'guardarConfiguracion','CA161-DIRECTO-SINTETICO','confirmed',200,'{}')",[config.labId,USERS.admin,operation]);
 await owner.query("INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,'ordenes.duplicados',$2,$3,$4,$5,'Ventana CA161 SINTÉTICA')",[config.labId,revision,{valor:72,unidad:'horas'},USERS.admin,operation]);
 await owner.query("INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision",[config.labId,'ordenes.duplicados',revision]);
 item=await conceptoSonda(env,definicionSonda({display_name:'Dos trabajos directos SINTÉTICOS'}));
 const priceList=(await owner.query('SELECT coalesce(cp.price_list_id,(SELECT id FROM price_lists WHERE laboratory_id=$1 AND active AND is_default LIMIT 1)) AS id FROM customer_profiles cp WHERE cp.laboratory_id=$1 AND cp.customer_id=$2',[config.labId,env.customer_id])).rows[0].id;
 await owner.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price)VALUES($1,$2,$3,'unico',125)",[config.labId,priceList,item.id]);
 proofCode=`ca161-${randomUUID().slice(0,8)}`;elementCode=`ca161-${randomUUID().slice(0,8)}`;
 await owner.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'pruebas',$3,'Prueba directa SINTÉTICA',$4),($1,$5,'elementos_enviados',$6,'Elemento directo SINTÉTICO',$7)",
  [config.labId,randomUUID(),proofCode,JSON.stringify({tipos_trabajo:['fija']}),randomUUID(),elementCode,JSON.stringify({tipos_trabajo:['fija'],avisar_si_falta_en:[]})]);
 const status=(await owner.query('SELECT status FROM customer_profiles WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,env.customer_id])).rows[0].status;
 for(const [scope,payload] of [['clientes.estados',{[status]:{bloquea_aprobacion:false}}],['finanzas.credito',{bloquear_con_vencido:false}],['ordenes.presupuestos',{vigencia_dias:3}],['comercial.precios',{redondeo:'ninguno',mostrar_iva_incluido:false}],['comercial.descuento_dentista',{activo:false,aplica_sobre_precio_especial:false,tope_pct:'100'}]]){
  const rev=(await owner.query('SELECT (coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[config.labId,scope])).rows[0].revision;
  await owner.query("INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,'Política CA161 SINTÉTICA')",[config.labId,scope,rev,payload,USERS.admin,operation]);
  await owner.query('INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision',[config.labId,scope,rev]);
 }
 commitmentDate=(await owner.query('SELECT ((clock_timestamp() AT TIME ZONE $1)::date+7)::text AS value',[config.laboratoryTimezone])).rows[0].value;
 const createLabActor=async(name,permissions)=>{
  const user=USERS[name],context=randomUUID();
  for(const permission of permissions)await owner.query("INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope)VALUES($1,$2,$3,$4,'laboratorio')ON CONFLICT DO NOTHING",[randomUUID(),config.labId,user,permission]);
  await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[config.labId,context,user,env.customer_id]);
  for(const permission of ['orders.read','orders.create'])await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,context,permission]);
  return {session:await sesion(name),context};
 };
 ({session:reviewer,context:reviewContext}=await createLabActor('tecnico',['ordenes.crear','ordenes.revisar']));
 ({session:noReviewer,context:noReviewContext}=await createLabActor('almacen',['ordenes.crear']));
 const clinic=(await owner.query("SELECT cd.customer_id,cd.dentist_id FROM customer_dentists cd JOIN customers c ON(c.laboratory_id,c.id)=(cd.laboratory_id,cd.customer_id) WHERE cd.laboratory_id=$1 AND c.kind='clinic' AND c.active AND cd.active ORDER BY cd.customer_id,cd.dentist_id LIMIT 1",[config.labId])).rows[0];assert.ok(clinic);
 const clinicList=(await owner.query('SELECT coalesce(cp.price_list_id,(SELECT id FROM price_lists WHERE laboratory_id=$1 AND active AND is_default LIMIT 1)) AS id FROM customer_profiles cp WHERE cp.laboratory_id=$1 AND cp.customer_id=$2',[config.labId,clinic.customer_id])).rows[0].id;
 await owner.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price)VALUES($1,$2,$3,'unico',125)ON CONFLICT DO NOTHING",[config.labId,clinicList,item.id]);
 const policyOp=randomUUID(),policyConnection=await owner.connect();
 try{await policyConnection.query('BEGIN');
  await policyConnection.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarPoliticasCaptura','CA161-PORTAL-SINTETICO')",[config.labId,USERS.admin,policyOp]);
  const policyRevision=(await policyConnection.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,clinic.customer_id])).rows[0].revision;
  await policyConnection.query("SELECT capture_save_policy($1,$2,$3,'ambos',false,ARRAY['ordenes']::text[],'todos',NULL,false,$4,'Política CA161 SINTÉTICA')",[USERS.admin,policyOp,clinic.customer_id,policyRevision]);
  await policyConnection.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[config.labId,USERS.admin,policyOp]);
  await policyConnection.query('COMMIT');
 }catch(error){await policyConnection.query('ROLLBACK');throw error;}finally{policyConnection.release();}
 const portalContext=randomUUID();await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'clinic_staff',$4)",[config.labId,portalContext,USERS.logistica,clinic.customer_id]);
 for(const permission of ['orders.read','orders.create'])await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,portalContext,permission]);
 portal=await sesion('logistica');portalEnv={context:portalContext,customer_id:clinic.customer_id,dentist_id:clinic.dentist_id};
 const moneyContext=randomUUID();await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'clinic_admin',$4)",[config.labId,moneyContext,USERS.logistica,clinic.customer_id]);
 for(const permission of ['orders.read','orders.create','orders.economy.read'])await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,moneyContext,permission]);
 portalMoneyEnv={context:moneyContext,customer_id:clinic.customer_id,dentist_id:clinic.dentist_id};
});
after(async()=>{await app?.close();await owner.end();});

test('CA-161 literal: archivo inexistente revierte cabecera, dos trabajos, planes y elementos; éxito devuelve folio',async()=>{
 const clinical=body(),preparationId=await prepare(),attachmentId=await upload(preparationId),linkId=await link(preparationId);
 const beforeCounts=await snapshots();
 const rejected=await direct(clinical,preparationId,[attachmentId,randomUUID()],[linkId,randomUUID()]);
 assert.equal(rejected.status,422,JSON.stringify(rejected.body));
 assert.equal(rejected.body.code,'ARCHIVOS_DESACTUALIZADOS');
 assert.ok(rejected.body.field_errors?.some(x=>x.campo==='attachment_ids'));
 assert.ok(rejected.body.field_errors?.some(x=>x.campo==='scan_link_ids'));
 assert.deepEqual(await snapshots(),beforeCounts,'no se crea orden ni agregado clínico parcial');
 assert.equal((await owner.query('SELECT count(*)::int AS n FROM order_header_versions WHERE laboratory_id=$1 AND patient_reference=$2',[config.labId,clinical.header.patient_reference])).rows[0].n,0);

 const accepted=await direct(clinical,preparationId,[attachmentId],[linkId]);
 assert.equal(accepted.status,201,JSON.stringify(accepted.body));
 assert.ok(accepted.body.folio,JSON.stringify(accepted.body));
 assert.equal(accepted.body.works.length,2);
 const dto=await env.dto(accepted.body.order_id);
 assert.equal(dto.cycle.folio,accepted.body.folio);
 assert.equal(dto.works.length,2);
 assert.deepEqual(dto.works.map(w=>w.lines[0].teeth[0].tooth),[11,12]);
 assert.equal(dto.works.every(w=>w.planned_proofs.length===1),true);
 assert.equal(dto.sent_items.length,1);
 assert.equal(dto.sent_items[0].item_code,elementCode);
});

test('CA-161: el reintento conserva resultado y otra huella con la misma clave se rechaza',async()=>{
 const clinical=body(),preparationId=await prepare(),key=randomUUID();
 const payload={...clinical,preparation_id:preparationId,attachment_ids:[],scan_link_ids:[],action:'registrar'};
 const first=await post(route,payload,{key});assert.equal(first.status,201,JSON.stringify(first.body));
 const retry=await post(route,payload,{key});assert.equal(retry.status,201,JSON.stringify(retry.body));
 assert.deepEqual(retry.body,first.body);
 const reused=await post(route,{...payload,header:{...payload.header,patient_reference:'Otra persona SINTÉTICA'}},{key});
 assert.equal(reused.status,409,JSON.stringify(reused.body));assert.equal(reused.body.code,'OPERACION_REUTILIZADA');
});

test('CA-161: medio de otra preparación y preparación vencida no dejan orden parcial',async()=>{
 const clinical=body(),own=await prepare(),foreign=await prepare(),foreignFile=await upload(foreign);
 const beforeCounts=await snapshots();
 const alien=await direct(clinical,own,[foreignFile]);
 assert.equal(alien.status,422,JSON.stringify(alien.body));
 assert.equal(alien.body.code,'ARCHIVOS_DESACTUALIZADOS');
 assert.ok(alien.body.field_errors?.some(x=>x.campo==='attachment_ids'));
 assert.deepEqual(await snapshots(),beforeCounts);
 // La preparación es inmutable: fabricar un lote vencido en esta base desechable.
 const expiredId=randomUUID();
 await owner.query(`INSERT INTO capture_preparations(laboratory_id,id,actor_id,context_id,customer_id,requesting_dentist_id,operation_id,created_at,expires_at)
  SELECT laboratory_id,$3,actor_id,context_id,customer_id,requesting_dentist_id,operation_id,
   clock_timestamp()-interval '2 days',clock_timestamp()-interval '1 day'
  FROM capture_preparations WHERE laboratory_id=$1 AND id=$2`,[config.labId,own,expiredId]);
 const expired=await direct(clinical,expiredId,[]);
 assert.equal(expired.status,409,JSON.stringify(expired.body));
 assert.equal(expired.body.code,'PREPARACION_VENCIDA');
 assert.deepEqual(await snapshots(),beforeCounts);
});

test('CA-161: rechazo de alta directa conserva un borrador antiguo',async()=>{
 const old=body();
 const draft=await post('/api/v1/captura/ordenes',old);
 assert.equal(draft.status,201,JSON.stringify(draft.body));
 const oldId=draft.body.order_id,oldDto=await env.dto(oldId),oldState=await snapshots();
 const next=body(),preparationId=await prepare(),file=await upload(preparationId);
 const rejected=await direct(next,preparationId,[file,randomUUID()]);
 assert.equal(rejected.status,422,JSON.stringify(rejected.body));
 assert.equal(rejected.body.code,'ARCHIVOS_DESACTUALIZADOS');
 assert.deepEqual(await snapshots(),oldState);
 assert.deepEqual(await env.dto(oldId),oldDto);
});

test('CA-161: dos operaciones simultáneas para la misma preparación confirman una sola orden',async()=>{
 const clinical=body(),preparationId=await prepare(),otherSession=await sesion('admin');
 const payload={...clinical,preparation_id:preparationId,attachment_ids:[],scan_link_ids:[],action:'registrar'};
 const second=()=>http.post(otherSession,route,payload,{extraHeaders:{'x-order-context':env.context}});
 const results=await Promise.all([post(route,payload),second()]);
 assert.deepEqual(results.map(r=>r.status).sort((a,b)=>a-b),[201,409],JSON.stringify(results));
 assert.equal(results.find(r=>r.status===409).body.code,'PREPARACION_CONSUMIDA');
 const committed=results.find(r=>r.status===201).body;
 assert.ok(committed.order_id);assert.ok(committed.folio);assert.equal(committed.works.length,2);
 assert.equal((await owner.query('SELECT count(*)::int AS n FROM order_header_versions WHERE laboratory_id=$1 AND patient_reference=$2',[config.labId,clinical.header.patient_reference])).rows[0].n,1);
});

test('CA-161: consulta más de 200 IDs sin truncar y rechaza el exceso sobre la política',async()=>{
 const clinical=body(),preparationId=await prepare(),first=await upload(preparationId);
 // Reproduce un lote permitido por una política de prueba amplia sin 201 subidas HTTP repetitivas.
 const extra=Array.from({length:201},()=>randomUUID());
 await owner.query(`INSERT INTO capture_prepared_files(laboratory_id,preparation_id,id,file_name,media_type,byte_size,sha256,visibility,category,upload_operation_id)
  SELECT f.laboratory_id,f.preparation_id,x.id,f.file_name,f.media_type,f.byte_size,f.sha256,f.visibility,f.category,f.upload_operation_id
  FROM capture_prepared_files f CROSS JOIN unnest($3::uuid[]) AS x(id)
  WHERE f.laboratory_id=$1 AND f.preparation_id=$2 AND f.id=$4`,[config.labId,preparationId,extra,first]);
 await owner.query(`INSERT INTO capture_prepared_file_contents(laboratory_id,preparation_id,attachment_id,content)
  SELECT c.laboratory_id,c.preparation_id,x.id,c.content
  FROM capture_prepared_file_contents c CROSS JOIN unnest($3::uuid[]) AS x(id)
  WHERE c.laboratory_id=$1 AND c.preparation_id=$2 AND c.attachment_id=$4`,[config.labId,preparationId,extra,first]);
 const list=await http.raw(admin,{url:`/api/v1/captura/preparaciones/${preparationId}`,headers:{'x-order-context':env.context}});
 assert.equal(list.status,200,JSON.stringify(list.body));
 assert.equal(list.body.files.length,202);
 const ids=list.body.files.map(file=>file.id);
 assert.equal(new Set(ids).size,202);
 const beforeCounts=await snapshots();
 const rejected=await direct(clinical,preparationId,ids);
 assert.equal(rejected.status,409,JSON.stringify(rejected.body));
 assert.equal(rejected.body.code,'LIMITE_ARCHIVOS');
 assert.deepEqual(await snapshots(),beforeCounts);
});

test('L2 control: captura con solo crear guarda borrador sin plan ni elementos',async()=>{
 const clinical=body({...env,context:noReviewContext});
 clinical.works.forEach(work=>{delete work.planned_proofs;});
 clinical.sent_items=[];
 const saved=await http.post(noReviewer,'/api/v1/captura/ordenes',clinical,{extraHeaders:{'x-order-context':noReviewContext}});
 assert.equal(saved.status,201,JSON.stringify(saved.body));
 assert.equal(saved.body.works.length,2);
});

test('L2: captura con solo crear guarda borrador privado con pruebas planificadas',async()=>{
 const capabilities=(await http.get(noReviewer,'/api/v1/session')).body.lab_capabilities;
 assert.ok(capabilities.includes('ordenes.crear'));
 assert.ok(!capabilities.includes('ordenes.gestionar')&&!capabilities.includes('ordenes.revisar'));
 const clinical=body({...env,context:noReviewContext});
 const saved=await http.post(noReviewer,'/api/v1/captura/ordenes',clinical,{extraHeaders:{'x-order-context':noReviewContext}});
 assert.equal(saved.status,201,JSON.stringify(saved.body));
 assert.equal(saved.body.works.length,2);
 const dto=await http.raw(noReviewer,{url:`/api/v1/captura/ordenes/${saved.body.order_id}`,headers:{'x-order-context':noReviewContext}});
 assert.equal(dto.status,200,JSON.stringify(dto.body));
 assert.equal(dto.body.works.every(work=>work.planned_proofs.length===1),true);
 assert.equal(dto.body.cycle.review_status,'borrador');
 assert.equal(dto.body.cycle.submitted_at??null,null);
});

test('R-160: publicar presupuesto crea cabecera, dos trabajos, cotización y folio en un comando',async()=>{
 const restricted=body({...env,context:reviewContext});
 const staged=await http.post(reviewer,'/api/v1/captura/preparaciones',{
  context_id:reviewContext,customer_id:env.customer_id,requesting_dentist_id:env.dentist_id,
 },{extraHeaders:{'x-order-context':reviewContext}});
 assert.equal(staged.status,201,JSON.stringify(staged.body));
 const beforeCounts=await snapshots();
 const denied=await http.post(reviewer,route,{...restricted,preparation_id:staged.body.preparation_id,
  attachment_ids:[],scan_link_ids:[],action:'publicar'},{extraHeaders:{'x-order-context':reviewContext}});
 assert.equal(denied.status,403,JSON.stringify(denied.body));assert.equal(denied.body.code,'NO_AUTORIZADO');
 assert.deepEqual(await snapshots(),beforeCounts);
 const clinical=body(),preparationId=await prepare();
 const result=await direct(clinical,preparationId,[],[],'publicar');
 assert.equal(result.status,201,JSON.stringify(result.body));
 assert.ok(result.body.folio);assert.equal(result.body.works.length,2);
 assert.equal(result.body.review_status,'borrador');assert.ok(result.body.published_at);
 const dto=await env.dto(result.body.order_id);
 assert.equal(dto.works.length,2);assert.equal(dto.cycle.folio,result.body.folio);
 assert.ok(dto.cycle.published_at);
 const quotes=(await owner.query('SELECT kind,total::text FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2',[config.labId,result.body.order_id])).rows;
 assert.equal(quotes.length,1);assert.equal(quotes[0].kind,'guardada');assert.ok(Number(quotes[0].total)>0);
 assert.equal((await owner.query("SELECT count(*)::int AS n FROM order_state_changes WHERE laboratory_id=$1 AND order_id=$2 AND kind='publicacion'",[config.labId,result.body.order_id])).rows[0].n,1);
});

test('R-160: portal envía orden nueva con dos trabajos y enlace preparado sin borrador expuesto',async()=>{
 const clinical=body(portalEnv);
 const prepareResult=await http.post(portal,'/api/v1/captura/preparaciones',{
  context_id:portalEnv.context,customer_id:portalEnv.customer_id,requesting_dentist_id:portalEnv.dentist_id,
 },{extraHeaders:{'x-order-context':portalEnv.context}});
 assert.equal(prepareResult.status,201,JSON.stringify(prepareResult.body));const preparationId=prepareResult.body.preparation_id;
 const linkResult=await http.post(portal,`/api/v1/captura/preparaciones/${preparationId}/escaneos`,{
  context_id:portalEnv.context,url:`https://example.org/ca161/portal/${randomUUID()}`,additional:false,replaces_link_id:null,
 },{extraHeaders:{'x-order-context':portalEnv.context}});
 assert.equal(linkResult.status,201,JSON.stringify(linkResult.body));
 const result=await http.post(portal,route,{...clinical,preparation_id:preparationId,attachment_ids:[],scan_link_ids:[linkResult.body.link_id],action:'enviar'},
  {extraHeaders:{'x-order-context':portalEnv.context}});
 assert.equal(result.status,201,JSON.stringify(result.body));
 assert.equal(result.body.review_status,'en_revision');assert.ok(result.body.folio);assert.equal(result.body.works.length,2);
 const order=(await owner.query('SELECT submitted_at FROM orders WHERE laboratory_id=$1 AND id=$2',[config.labId,result.body.order_id])).rows[0];assert.ok(order.submitted_at);
 assert.equal((await owner.query("SELECT count(*)::int AS n FROM order_state_changes WHERE laboratory_id=$1 AND order_id=$2 AND kind='envio'",[config.labId,result.body.order_id])).rows[0].n,1);
});

test('R-160: acciones de alta no cruzan autoridad portal y laboratorio',async()=>{
 const portalClinical=body(portalEnv),portalBatch=await http.post(portal,'/api/v1/captura/preparaciones',{
  context_id:portalEnv.context,customer_id:portalEnv.customer_id,requesting_dentist_id:portalEnv.dentist_id,
 },{extraHeaders:{'x-order-context':portalEnv.context}});
 assert.equal(portalBatch.status,201,JSON.stringify(portalBatch.body));
 const labClinical=body(),labBatch=await prepare(),beforeCounts=await snapshots();
 const portalRegistrar=await http.post(portal,route,{...portalClinical,preparation_id:portalBatch.body.preparation_id,
  attachment_ids:[],scan_link_ids:[],action:'registrar'},{extraHeaders:{'x-order-context':portalEnv.context}});
 assert.equal(portalRegistrar.status,403,JSON.stringify(portalRegistrar.body));assert.equal(portalRegistrar.body.code,'NO_AUTORIZADO');
 const labEnviar=await direct(labClinical,labBatch,[],[],'enviar');
 assert.equal(labEnviar.status,403,JSON.stringify(labEnviar.body));assert.equal(labEnviar.body.code,'NO_AUTORIZADO');
 assert.deepEqual(await snapshots(),beforeCounts);
});

test('R-160: portal monetario exige cotización vigente, revierte cambio y acepta una sola cotización',async()=>{
 const clinical=body(portalMoneyEnv),headers={'x-order-context':portalMoneyEnv.context};
 const prepareMoney=async()=>{const result=await http.post(portal,'/api/v1/captura/preparaciones',{
  context_id:portalMoneyEnv.context,customer_id:portalMoneyEnv.customer_id,requesting_dentist_id:portalMoneyEnv.dentist_id,
 },{extraHeaders:headers});assert.equal(result.status,201,JSON.stringify(result.body));return result.body.preparation_id;};
 const preview=async()=>{const result=await http.post(portal,'/api/v1/captura/ordenes/cotizacion-previa',clinical,{extraHeaders:headers});assert.equal(result.status,200,JSON.stringify(result.body));assert.ok(result.body.quote_reference);return result.body.quote_reference;};
 const firstBatch=await prepareMoney(),staleRef=await preview(),beforeCounts=await snapshots();
 const list=(await owner.query('SELECT coalesce(cp.price_list_id,(SELECT id FROM price_lists WHERE laboratory_id=$1 AND active AND is_default LIMIT 1)) AS id FROM customer_profiles cp WHERE cp.laboratory_id=$1 AND cp.customer_id=$2',[config.labId,portalMoneyEnv.customer_id])).rows[0].id;
 await owner.query("UPDATE price_list_items SET price=price+1,revision=revision+1 WHERE laboratory_id=$1 AND price_list_id=$2 AND catalog_item_id=$3 AND price_key='unico'",[config.labId,list,item.id]);
 const stale=await http.post(portal,route,{...clinical,preparation_id:firstBatch,attachment_ids:[],scan_link_ids:[],action:'enviar',quote_reference:staleRef},{extraHeaders:headers});
 assert.equal(stale.status,409,JSON.stringify(stale.body));assert.equal(stale.body.code,'COTIZACION_CAMBIO');assert.deepEqual(await snapshots(),beforeCounts);
 const freshRef=await preview();
 const sent=await http.post(portal,route,{...clinical,preparation_id:firstBatch,attachment_ids:[],scan_link_ids:[],action:'enviar',quote_reference:freshRef},{extraHeaders:headers});
 assert.equal(sent.status,201,JSON.stringify(sent.body));assert.ok(sent.body.folio);assert.equal(sent.body.works.length,2);
 const quotes=(await owner.query('SELECT kind FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2',[config.labId,sent.body.order_id])).rows;
 assert.deepEqual(quotes.map(quote=>quote.kind),['aceptada_portal']);
});

test('R-160: registrar y aceptar exige revisar, permite revisor sin economía y confirma dos compromisos',async()=>{
 const reviewerCapabilities=(await http.get(reviewer,'/api/v1/session')).body.lab_capabilities;
 assert.ok(reviewerCapabilities.includes('ordenes.crear'));assert.ok(reviewerCapabilities.includes('ordenes.revisar'));
 assert.ok(!reviewerCapabilities.includes('ordenes.gestionar'));
 assert.ok(!reviewerCapabilities.includes('ordenes.economia')&&!reviewerCapabilities.includes('finanzas.leer'));
 const noReviewCapabilities=(await http.get(noReviewer,'/api/v1/session')).body.lab_capabilities;
 assert.ok(noReviewCapabilities.includes('ordenes.crear'));assert.ok(!noReviewCapabilities.includes('ordenes.revisar'));
 const scope=context=>({...env,context});
 const rejectedClinical=body(scope(noReviewContext));
 const prepareNoReview=await http.post(noReviewer,'/api/v1/captura/preparaciones',{
  context_id:noReviewContext,customer_id:env.customer_id,requesting_dentist_id:env.dentist_id,
 },{extraHeaders:{'x-order-context':noReviewContext}});
 assert.equal(prepareNoReview.status,201,JSON.stringify(prepareNoReview.body));
 const acceptance=clinical=>({priority:'normal',site_id:null,observations:null,commitments:clinical.works.map(work=>({
  client_work_key:work.client_work_key,committed_due_date:commitmentDate,requested_due_date_response:null,
  reason_code:'otro',reason:'Compromiso manual CA161 SINTÉTICO',
 }))});
 const beforeCounts=await snapshots();
 const denied=await http.post(noReviewer,route,{...rejectedClinical,preparation_id:prepareNoReview.body.preparation_id,
  attachment_ids:[],scan_link_ids:[],action:'registrar_aceptar',acceptance:acceptance(rejectedClinical)},
  {extraHeaders:{'x-order-context':noReviewContext}});
 assert.equal(denied.status,403,JSON.stringify(denied.body));assert.equal(denied.body.code,'NO_AUTORIZADO');
 assert.deepEqual(await snapshots(),beforeCounts);

 const clinical=body(scope(reviewContext)),prepared=await http.post(reviewer,'/api/v1/captura/preparaciones',{
  context_id:reviewContext,customer_id:env.customer_id,requesting_dentist_id:env.dentist_id,
 },{extraHeaders:{'x-order-context':reviewContext}});
 assert.equal(prepared.status,201,JSON.stringify(prepared.body));
 const result=await http.post(reviewer,route,{...clinical,preparation_id:prepared.body.preparation_id,
  attachment_ids:[],scan_link_ids:[],action:'registrar_aceptar',acceptance:acceptance(clinical)},
  {extraHeaders:{'x-order-context':reviewContext}});
 assert.equal(result.status,201,JSON.stringify(result.body));assert.equal(result.body.review_status,'revisada_conforme');
 assert.ok(result.body.folio);assert.equal(result.body.works.length,2);
 const id=result.body.order_id;
 assert.equal((await owner.query("SELECT count(*)::int AS n FROM order_reviews WHERE laboratory_id=$1 AND order_id=$2 AND outcome='conforme'",[config.labId,id])).rows[0].n,1);
 assert.equal((await owner.query('SELECT count(*)::int AS n FROM order_review_works WHERE laboratory_id=$1 AND order_id=$2',[config.labId,id])).rows[0].n,2);
 assert.equal((await owner.query("SELECT count(*)::int AS n FROM order_state_changes WHERE laboratory_id=$1 AND order_id=$2 AND kind='envio'",[config.labId,id])).rows[0].n,1);
});

// S19 · CA-160/CA-163: el laboratorio captura para la clínica del portal y cada lado consulta lo del otro.
// Se crea en la primera prueba S19: los before de nivel superior no garantizan esperar al que prepara el portal.
let labClinic;
const ensureLabClinic=async()=>{if(labClinic)return labClinic;
 const context=randomUUID();
 await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[config.labId,context,USERS.admin,portalEnv.customer_id]);
 for(const permission of ['orders.read','orders.create','orders.economy.read'])await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,context,permission]);
 labClinic={context,customer_id:portalEnv.customer_id,dentist_id:portalEnv.dentist_id};return labClinic;
};
const asLab=(path,value)=>http.post(admin,path,value,{extraHeaders:{'x-order-context':labClinic.context}});
const readAs=(session,context,url)=>http.raw(session,{url,headers:{'x-order-context':context}});
const prepareFor=async(session,scope)=>{const r=await http.post(session,'/api/v1/captura/preparaciones',{context_id:scope.context,customer_id:scope.customer_id,requesting_dentist_id:scope.dentist_id},{extraHeaders:{'x-order-context':scope.context}});assert.equal(r.status,201,JSON.stringify(r.body));return r.body.preparation_id;};
const labDirect=async(clinical,action,extra={})=>asLab(route,{...clinical,preparation_id:await prepareFor(admin,labClinic),attachment_ids:[],scan_link_ids:[],action,...extra});
const eventTypes=async id=>(await owner.query('SELECT type FROM order_events WHERE laboratory_id=$1 AND order_id=$2 ORDER BY at,id',[config.labId,id])).rows.map(r=>r.type);
const inbox=async patient=>{const cut=await http.post(admin,'/api/v1/tablero/ordenes/consultas',{estado:'en-revision',q:patient});assert.equal(cut.status,201,JSON.stringify(cut.body));
 const page=await http.get(admin,`/api/v1/tablero/ordenes?consulta_id=${cut.body.consulta_id}`);assert.equal(page.status,200,JSON.stringify(page.body));return page.body.items.map(x=>x.order_id);};
const hiddenFromPortal=async id=>{
 assert.equal((await readAs(portal,portalEnv.context,`/api/v1/captura/ordenes/${id}`)).status,404);
 assert.equal((await readAs(portal,portalEnv.context,`/api/v1/orders/${id}`)).status,404);
};

test('CA-160 S19: borrador y presupuesto según economía, «Por aceptar» y aceptación con sus dos eventos en un solo comando',async()=>{
 await ensureLabClinic();const draft=body(labClinic),saved=await asLab('/api/v1/captura/ordenes',draft);
 assert.equal(saved.status,201,JSON.stringify(saved.body));
 await hiddenFromPortal(saved.body.order_id);
 const list=await readAs(portal,portalEnv.context,`/api/v1/orders?q=${encodeURIComponent(draft.header.patient_reference)}`);
 assert.equal(list.status,200,JSON.stringify(list.body));assert.deepEqual(list.body.items,[]);

 const budget=body(labClinic),published=await labDirect(budget,'publicar');
 assert.equal(published.status,201,JSON.stringify(published.body));assert.ok(published.body.published_at);
 // R-231 (CAP-12): con «Mis dentistas ven los precios» apagada, el personal no ve el presupuesto; el administrador sí.
 const hidden=await readAs(portal,portalEnv.context,`/api/v1/orders/${published.body.order_id}`);
 assert.equal(hidden.status,403,JSON.stringify(hidden.body));
 const seen=await readAs(portal,portalMoneyEnv.context,`/api/v1/orders/${published.body.order_id}`);
 assert.equal(seen.status,200,JSON.stringify(seen.body));
 const listed=await readAs(portal,portalMoneyEnv.context,`/api/v1/orders?q=${encodeURIComponent(budget.header.patient_reference)}`);
 assert.deepEqual(listed.body.items.map(x=>x.order_id),[published.body.order_id]);

 const registered=body(labClinic),reg=await labDirect(registered,'registrar');
 assert.equal(reg.status,201,JSON.stringify(reg.body));assert.equal(reg.body.review_status,'en_revision');
 const regDto=await readAs(admin,labClinic.context,`/api/v1/captura/ordenes/${reg.body.order_id}`);
 assert.equal(regDto.status,200,JSON.stringify(regDto.body));assert.equal(regDto.body.cycle.status_label,'Por aceptar');
 assert.deepEqual(await inbox(registered.header.patient_reference),[reg.body.order_id]);
 assert.deepEqual((await eventTypes(reg.body.order_id)).filter(t=>t==='pedido_aceptado'),[]);

 const accepted=body(labClinic),acceptance={priority:'normal',site_id:null,observations:null,commitments:accepted.works.map(work=>({
  client_work_key:work.client_work_key,committed_due_date:commitmentDate,requested_due_date_response:null,reason_code:'otro',reason:'Compromiso S19 SINTÉTICO'}))};
 const key=randomUUID(),both=await http.post(admin,route,{...accepted,preparation_id:await prepareFor(admin,labClinic),attachment_ids:[],scan_link_ids:[],action:'registrar_aceptar',acceptance},
  {key,extraHeaders:{'x-order-context':labClinic.context}});
 assert.equal(both.status,201,JSON.stringify(both.body));assert.equal(both.body.review_status,'revisada_conforme');assert.equal(both.body.operation_id,key);
 const types=await eventTypes(both.body.order_id);
 assert.equal(types.filter(t=>t==='orden_registrada').length,1,types.join());assert.equal(types.filter(t=>t==='pedido_aceptado').length,1,types.join());
 const acceptedDto=await readAs(admin,labClinic.context,`/api/v1/captura/ordenes/${both.body.order_id}`);
 assert.equal(acceptedDto.body.cycle.status,'aceptada');
 assert.deepEqual(await inbox(accepted.header.patient_reference),[]);
});

test('CA-163 S19: borradores de clínica y laboratorio privados, fuera de «Por aceptar» y de duplicados; folio al enviar y demanda al aceptar',async()=>{
 await ensureLabClinic();const patient=`CA163 S19 SINTÉTICO ${randomUUID()}`;
 const clinicDraft=body(portalEnv);clinicDraft.header.patient_reference=patient;clinicDraft.header.requesting_dentist_id=portalEnv.dentist_id;
 const fromClinic=await http.post(portal,'/api/v1/captura/ordenes',clinicDraft,{extraHeaders:{'x-order-context':portalEnv.context}});
 assert.equal(fromClinic.status,201,JSON.stringify(fromClinic.body));
 const own=await readAs(portal,portalEnv.context,`/api/v1/captura/ordenes/${fromClinic.body.order_id}`);
 assert.equal(own.status,200,JSON.stringify(own.body));assert.equal(own.body.cycle.review_status,'borrador');assert.equal(own.body.cycle.folio??null,null);
 assert.equal((await readAs(admin,labClinic.context,`/api/v1/captura/ordenes/${fromClinic.body.order_id}`)).status,404);
 const labList=await readAs(admin,labClinic.context,`/api/v1/orders?q=${encodeURIComponent(patient)}`);
 assert.equal(labList.status,200,JSON.stringify(labList.body));assert.deepEqual(labList.body.items,[]);
 assert.deepEqual(await inbox(patient),[]);

 const labDraft=body(labClinic);labDraft.header.patient_reference=`${patient} laboratorio`;
 const fromLab=await asLab('/api/v1/captura/ordenes',labDraft);assert.equal(fromLab.status,201,JSON.stringify(fromLab.body));
 await hiddenFromPortal(fromLab.body.order_id);
 assert.equal((await owner.query('SELECT count(*)::int AS n FROM business_events WHERE laboratory_id=$1 AND order_id=ANY($2::uuid[])',[config.labId,[fromClinic.body.order_id,fromLab.body.order_id]])).rows[0].n,0);

 assert.equal((await owner.query('SELECT count(*)::int AS n FROM stock_reservations WHERE laboratory_id=$1 AND order_id=ANY($2::uuid[])',[config.labId,[fromClinic.body.order_id,fromLab.body.order_id]])).rows[0].n,0);
 // Descartar y restaurar: el cuerpo solo lleva contexto y revisión (sin motivo) y cada acción queda registrada.
 const asPortal=(path,value)=>http.post(portal,path,value,{extraHeaders:{'x-order-context':portalEnv.context}});
 for(const action of ['descartar','restaurar']){
  const dto=(await readAs(portal,portalEnv.context,`/api/v1/captura/ordenes/${fromClinic.body.order_id}`)).body;
  const r=await asPortal(`/api/v1/captura/ordenes/${fromClinic.body.order_id}/${action}`,{context_id:portalEnv.context,expected_revision:dto.revision});
  assert.equal(r.status,200,JSON.stringify(r.body));
 }
 assert.deepEqual((await owner.query("SELECT kind FROM order_state_changes WHERE laboratory_id=$1 AND order_id=$2 AND kind IN('descarte','restauracion') ORDER BY order_revision",[config.labId,fromClinic.body.order_id])).rows.map(r=>r.kind),['descarte','restauracion']);
 const ownTypes=await eventTypes(fromClinic.body.order_id);
 assert.ok(ownTypes.includes('borrador_descartado')&&ownTypes.includes('borrador_restaurado'),ownTypes.join());
 // Mismo paciente y dentista que el borrador de la clínica: el borrador no cuenta como duplicado.
 const same=body(labClinic);same.header.patient_reference=patient;
 const registered=await labDirect(same,'registrar');
 assert.equal(registered.status,201,JSON.stringify(registered.body));assert.ok(registered.body.folio);
 assert.equal((await eventTypes(fromClinic.body.order_id)).filter(t=>t==='duplicado_bloqueado').length,0);

 const before=await readAs(portal,portalEnv.context,`/api/v1/captura/ordenes/${fromClinic.body.order_id}`);
 const links=[];const scan=await http.post(portal,`/api/v1/captura/ordenes/${fromClinic.body.order_id}/escaneos`,{context_id:portalEnv.context,url:`https://example.org/ca163/${randomUUID()}`,replaces_link_id:null},{extraHeaders:{'x-order-context':portalEnv.context}});
 assert.equal(scan.status,201,JSON.stringify(scan.body));links.push(scan.body.link_id);
 const current=await readAs(portal,portalEnv.context,`/api/v1/captura/ordenes/${fromClinic.body.order_id}`);
 const sent=await http.post(portal,`/api/v1/captura/ordenes/${fromClinic.body.order_id}/enviar`,{context_id:portalEnv.context,expected_revision:current.body.revision,attachment_ids:[],scan_link_ids:links},{extraHeaders:{'x-order-context':portalEnv.context}});
 assert.equal(before.body.cycle.folio??null,null);
 // El borrador de la clínica comparte paciente y dentista con la orden ya registrada: al enviarse, entra la regla de duplicados.
 assert.equal(sent.status,409,JSON.stringify(sent.body));assert.equal(sent.body.code,'DUPLICADO');

 assert.equal((await owner.query("SELECT count(*)::int AS n FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND type='orden_enviada'",[config.labId,registered.body.order_id])).rows[0].n,0);
 const accepted=await http.post(admin,`/api/v1/captura/ordenes/${registered.body.order_id}/aceptacion`,await (async()=>{
  const dto=(await readAs(admin,labClinic.context,`/api/v1/captura/ordenes/${registered.body.order_id}`)).body;
  const quote=await asLab(`/api/v1/captura/ordenes/${registered.body.order_id}/cotizacion`,{context_id:labClinic.context,expected_revision:dto.admin_revision,kind:'guardada',reason:null});
  assert.equal(quote.status,201,JSON.stringify(quote.body));
  const fresh=(await readAs(admin,labClinic.context,`/api/v1/captura/ordenes/${registered.body.order_id}`)).body;
  return {context_id:labClinic.context,expected_revision:fresh.admin_revision,expected_order_revision:fresh.revision,quote_revision:quote.body.quote_revision,priority:'normal',site_id:null,observations:null,
   commitments:fresh.works.map(w=>({work_id:w.work_id,committed_due_date:commitmentDate,requested_due_date_response:null,reason_code:'otro',reason:'Compromiso S19 SINTÉTICO'}))};
 })(),{extraHeaders:{'x-order-context':labClinic.context}});
 assert.equal(accepted.status,200,JSON.stringify(accepted.body));
 assert.equal((await owner.query("SELECT count(*)::int AS n FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND type='orden_enviada'",[config.labId,registered.body.order_id])).rows[0].n,1);
});
