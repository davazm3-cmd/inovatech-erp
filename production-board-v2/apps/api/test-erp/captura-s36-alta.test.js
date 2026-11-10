// S36-T4 · CA-159, CA-162 y CA-163 (demanda de material al aceptar). CA-160/CA-161/CA-163 (resto) ya los cubren
// captura-ca161-alta-directa.test.js (S19) y captura-alta-atomica.test.js; aquí solo lo que faltaba. Todo SINTÉTICO.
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

const labPost=(path,value,key)=>http.post(admin,path,value,{key,extraHeaders:{'x-order-context':labClinic.context}});
const ordersTotal=async()=>Number((await owner.query('SELECT count(*) AS n FROM orders WHERE laboratory_id=$1',[config.labId])).rows[0].n);
const demandEvents=async id=>(await owner.query("SELECT content,operation_id FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND type='orden_enviada' ORDER BY revision",[config.labId,id])).rows;
// Receta propia (SKU sintético) para el concepto de la prueba: sin ella la demanda del trabajo queda vacía.
let skuId;
const recetaPropia=async()=>{
 if(skuId)return skuId;skuId=randomUUID();const c=await owner.connect();
 try{await c.query('BEGIN');
  await c.query("INSERT INTO skus(laboratory_id,id,code,display_name,unit,synthetic)VALUES($1,$2,$3,'Material S36 SINTÉTICO','unidad',true)",[config.labId,skuId,'s36-'+randomUUID().slice(0,8)]);
  await c.query("INSERT INTO recipe_versions(laboratory_id,catalog_item_id,catalog_item_version,recipe_version,reason,synthetic,source)VALUES($1,$2,$3,1,'Demanda explícita S36 SINTÉTICA',true,'sintetica')",[config.labId,item.id,item.revision]);
  await c.query("INSERT INTO recipe_lines(laboratory_id,catalog_item_id,catalog_item_version,recipe_version,line,sku_id,quantity,unit)VALUES($1,$2,$3,1,1,$4,2,'unidad')",[config.labId,item.id,item.revision,skuId]);
  await c.query('INSERT INTO recipes(laboratory_id,catalog_item_id,catalog_item_version,current_recipe_version)VALUES($1,$2,$3,1)',[config.labId,item.id,item.revision]);
  await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');skuId=null;throw e;}finally{c.release();}
 return skuId;
};
const acceptRegistered=async orderId=>{
 const dto=(await readAs(admin,labClinic.context,`/api/v1/captura/ordenes/${orderId}`)).body;
 const quote=await labPost(`/api/v1/captura/ordenes/${orderId}/cotizacion`,{context_id:labClinic.context,expected_revision:dto.admin_revision,kind:'guardada',reason:null});
 assert.equal(quote.status,201,JSON.stringify(quote.body));
 const fresh=(await readAs(admin,labClinic.context,`/api/v1/captura/ordenes/${orderId}`)).body;
 return labPost(`/api/v1/captura/ordenes/${orderId}/aceptacion`,{context_id:labClinic.context,expected_revision:fresh.admin_revision,expected_order_revision:fresh.revision,quote_revision:quote.body.quote_revision,priority:'normal',site_id:null,observations:null,
  commitments:fresh.works.map(w=>({work_id:w.work_id,committed_due_date:commitmentDate,requested_due_date_response:null,reason_code:'otro',reason:'Compromiso S36 SINTÉTICO'}))});
};

test('CA-159 S36: misma clave repite sin duplicar; otro cuerpo con la misma clave es 409 OPERACION_REUTILIZADA; la operación no se reinterpreta como alta',async()=>{
 await ensureLabClinic();
 const clinical=body(labClinic),preparation=await prepareFor(admin,labClinic),key=randomUUID();
 const payload={...clinical,preparation_id:preparation,attachment_ids:[],scan_link_ids:[],action:'registrar'};
 const before=await ordersTotal();
 const first=await labPost(route,payload,key);assert.equal(first.status,201,JSON.stringify(first.body));
 const again=await labPost(route,payload,key);assert.equal(again.status,201,JSON.stringify(again.body));
 assert.deepEqual(again.body,first.body);assert.equal(again.body.order_id,first.body.order_id);
 assert.equal(await ordersTotal(),before+1,'dos envíos con la misma clave dejan una sola orden');
 assert.equal((await eventTypes(first.body.order_id)).filter(t=>t==='orden_registrada').length,1);
 const other=await labPost(route,{...payload,header:{...payload.header,patient_reference:'Otro cuerpo SINTÉTICO'}},key);
 assert.equal(other.status,409,JSON.stringify(other.body));assert.equal(other.body.code,'OPERACION_REUTILIZADA');
 assert.equal(await ordersTotal(),before+1);
 // La consulta GET /api/v1/operations/:clave solo revela altas del comando enviarOrden (POST /api/v1/orders, el que usa AltaLocalPage;
 // su recuperación completa la cubre nucleo-alta.test.js). La clave del alta de captura responde 409 y no se reproduce.
 const consulta=await http.raw(admin,{url:`/api/v1/operations/${key}`,headers:{'x-order-context':labClinic.context}});
 assert.equal(consulta.status,409,JSON.stringify(consulta.body));assert.equal(consulta.body.code,'OPERACION_REUTILIZADA');
});

test('CA-162 S36: recepción registra a nombre del dentista; la clínica ve la orden con «orden_registrada» y el canal queda «captura del laboratorio»',async()=>{
 await ensureLabClinic();const clinical=body(labClinic);
 const registered=await labDirect(clinical,'registrar');assert.equal(registered.status,201,JSON.stringify(registered.body));
 const id=registered.body.order_id;
 const header=(await owner.query('SELECT h.origin_channel,h.requesting_dentist_id FROM orders o JOIN order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision) WHERE o.laboratory_id=$1 AND o.id=$2',[config.labId,id])).rows[0];
 assert.equal(header.origin_channel,'captura_laboratorio');assert.equal(header.requesting_dentist_id,labClinic.dentist_id);
 const seen=await readAs(portal,portalEnv.context,`/api/v1/captura/ordenes/${id}`);
 assert.equal(seen.status,200,JSON.stringify(seen.body));assert.equal(seen.body.header.requesting_dentist_id,labClinic.dentist_id);
 const history=await readAs(portal,portalEnv.context,`/api/v1/captura/ordenes/${id}/historia`);
 assert.equal(history.status,200,JSON.stringify(history.body));
 assert.ok(history.body.items.some(e=>e.type==='orden_registrada'),'el portal recibe el evento orden_registrada');
 const listed=await readAs(portal,portalEnv.context,`/api/v1/orders?q=${encodeURIComponent(clinical.header.patient_reference)}`);
 assert.deepEqual(listed.body.items.map(x=>x.order_id),[id]);
});

test('CA-163 S36 (R-178): registrar no emite la demanda; aceptar la emite una vez, congelada y positiva; «Registrar y aceptar» también',async()=>{
 await ensureLabClinic();const sku=await recetaPropia();
 const registered=await labDirect(body(labClinic),'registrar');assert.equal(registered.status,201,JSON.stringify(registered.body));
 assert.equal((await demandEvents(registered.body.order_id)).length,0,'un pedido sin aceptar no emite demanda');
 assert.equal((await owner.query('SELECT count(*)::int AS n FROM stock_reservations WHERE laboratory_id=$1 AND order_id=$2',[config.labId,registered.body.order_id])).rows[0].n,0);
 const accepted=await acceptRegistered(registered.body.order_id);assert.equal(accepted.status,200,JSON.stringify(accepted.body));
 const events=await demandEvents(registered.body.order_id);assert.equal(events.length,1,'la aceptación emite la demanda una sola vez');
 const check=content=>{
  assert.equal(content.demand.length,2);assert.equal(content.work_ids.length,2);
  for(const work of content.demand){
   assert.equal(work.recipe_version,'1');assert.equal(work.lines.length,1);
   assert.equal(work.lines[0].sku_id,sku);assert.ok(Number(work.lines[0].quantity)>0,'cantidad positiva');assert.equal(work.lines[0].unit,'unidad');
  }
 };
 check(events[0].content);
 const clinical=body(labClinic);
 const acceptance={priority:'normal',site_id:null,observations:null,commitments:clinical.works.map(w=>({client_work_key:w.client_work_key,committed_due_date:commitmentDate,requested_due_date_response:null,reason_code:'otro',reason:'Compromiso S36 SINTÉTICO'}))};
 const both=await labDirect(clinical,'registrar_aceptar',{acceptance});assert.equal(both.status,201,JSON.stringify(both.body));
 const bothEvents=await demandEvents(both.body.order_id);assert.equal(bothEvents.length,1,'«Registrar y aceptar» emite la demanda una sola vez');
 check(bothEvents[0].content);
 // Congelada: cambiar la receta después no altera la demanda ya emitida.
 await owner.query('UPDATE recipe_lines SET quantity=9 WHERE laboratory_id=$1 AND sku_id=$2',[config.labId,sku]).catch(()=>{});
 assert.equal(Number((await demandEvents(both.body.order_id))[0].content.demand[0].lines[0].quantity),Number(bothEvents[0].content.demand[0].lines[0].quantity));
});
