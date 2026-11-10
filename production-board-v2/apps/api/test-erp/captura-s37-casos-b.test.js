import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,config,USERS,nuevaApp,cliente,sesion} from './helpers.js';
import {instalarCalendarioSintetico} from './captura-configuracion-fixture.js';
import {prepararContextoSondas,conceptoSonda,definicionSonda,lineaSonda,trabajoSonda,cuerpoSonda} from './captura-paridad-clinica-builder.mjs';

let app,http,admin,env,item,proofCode,elementCode,commitmentDate,reviewer,reviewContext,noReviewer,noReviewContext,portal,portalEnv,portalMoneyEnv;
// S37 T3 CA-207: misma fixture de alta directa que captura-ca161 (cambia configuración global: grupo aislado s37t3_a).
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
 // Registrar como laboratorio pone la recepción (Decisión de David, 2026-10-19): aceptar propone fechas y necesita calendario.
 await instalarCalendarioSintetico(owner,config.labId,USERS.admin);
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');env=await prepararContextoSondas(http,admin);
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


test('CA-207: un comando crea, envía y acepta dos trabajos, cada uno con su fecha deseada y su respuesta (R-237, DEC-CAP-95, R-170); datos comunes una vez',async()=>{
 const plus=(await owner.query("SELECT (($1::date)+1)::text AS d",[commitmentDate])).rows[0].d;
 const clinical=body(({...env,context:reviewContext}));
 clinical.works[0].requested_due_date=commitmentDate;clinical.works[1].requested_due_date=plus;
 const prepared=await http.post(reviewer,'/api/v1/captura/preparaciones',{context_id:reviewContext,customer_id:env.customer_id,requesting_dentist_id:env.dentist_id},{extraHeaders:{'x-order-context':reviewContext}});
 assert.equal(prepared.status,201,JSON.stringify(prepared.body));
 const acceptance={priority:'normal',site_id:null,observations:null,commitments:clinical.works.map((w,i)=>({client_work_key:w.client_work_key,committed_due_date:commitmentDate,
  requested_due_date_response:i===0?'aceptada':'contrapropuesta',reason_code:'otro',reason:'Compromiso S37 SINTÉTICO'}))};
 const before=await snapshots();
 const r=await http.post(reviewer,route,{...clinical,preparation_id:prepared.body.preparation_id,attachment_ids:[],scan_link_ids:[],action:'registrar_aceptar',acceptance},{extraHeaders:{'x-order-context':reviewContext}});
 assert.equal(r.status,201,JSON.stringify(r.body));assert.equal(r.body.review_status,'revisada_conforme');assert.equal(r.body.works.length,2);
 const id=r.body.order_id,after=await snapshots();
 assert.equal(after.orders-before.orders,1,'una sola orden');assert.equal(after.order_header_versions-before.order_header_versions,1,'cliente, dentista y paciente una vez');
 assert.equal(after.works-before.works,2);assert.equal(after.order_sent_items-before.order_sent_items,1,'elementos enviados una vez');
 assert.equal((await owner.query("SELECT count(*)::int n FROM order_reviews WHERE laboratory_id=$1 AND order_id=$2 AND outcome='conforme'",[config.labId,id])).rows[0].n,1);
 const rows=(await owner.query('SELECT requested_due_date::text r,committed_due_date::text c,requested_due_date_response a FROM order_review_works WHERE laboratory_id=$1 AND order_id=$2 ORDER BY requested_due_date',[config.labId,id])).rows;
 assert.deepEqual(rows,[{r:commitmentDate,c:commitmentDate,a:'aceptada'},{r:plus,c:commitmentDate,a:'contrapropuesta'}]);
 assert.equal((await owner.query("SELECT count(*)::int n FROM order_state_changes WHERE laboratory_id=$1 AND order_id=$2 AND kind='envio'",[config.labId,id])).rows[0].n,1);
 const bad=body(({...env,context:reviewContext}));bad.works[0].requested_due_date=commitmentDate;
 const p2=await http.post(reviewer,'/api/v1/captura/preparaciones',{context_id:reviewContext,customer_id:env.customer_id,requesting_dentist_id:env.dentist_id},{extraHeaders:{'x-order-context':reviewContext}});
 const wrong=await http.post(reviewer,route,{...bad,preparation_id:p2.body.preparation_id,attachment_ids:[],scan_link_ids:[],action:'registrar_aceptar',acceptance:{...acceptance,commitments:bad.works.map(w=>({client_work_key:w.client_work_key,committed_due_date:commitmentDate,requested_due_date_response:null,reason_code:'otro',reason:'x S37'}))}},{extraHeaders:{'x-order-context':reviewContext}});
 assert.ok(wrong.status>=400&&wrong.status<500,'responder sin la respuesta a la fecha deseada se rechaza');
 assert.deepEqual(await snapshots(),after,'el rechazo no escribe');
});
