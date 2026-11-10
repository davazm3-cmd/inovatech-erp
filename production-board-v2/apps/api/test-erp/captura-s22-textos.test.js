import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {capturarConfiguracion,restaurarConfiguracion} from './captura-configuracion-fixture.js';
import {config,owner,USERS,nuevaApp,cliente,sesion} from './helpers.js';

// S2-2 · CA-036, CA-037, CA-038 (R-36, R-37, R-38). Todo con datos sintéticos.
let app,http,admin,context,customer,dentist,list,item,configuracionPrevia,portalPrevia,clinicContexts;
const base='/api/v1/captura/ordenes';
const post=(path,body)=>http.post(admin,path,body,{extraHeaders:{'x-order-context':context}});
const read=async id=>{const r=await http.raw(admin,{url:`${base}/${id}`,headers:{'x-order-context':context}});assert.equal(r.status,200,JSON.stringify(r.body));return r.body;};
const cuenta=async(sql,args)=>(await owner.query(sql,args)).rows[0].n;

before(async()=>{
 configuracionPrevia=await capturarConfiguracion(owner,config.labId,['comercial.precios','comercial.descuento_dentista','clientes.estados','finanzas.credito','ordenes.duplicados']);
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');
 const c=await owner.connect();try{await c.query('BEGIN');
  const source=(await c.query("SELECT cd.customer_id,cd.dentist_id,cp.status FROM customer_dentists cd JOIN customer_profiles cp USING(laboratory_id,customer_id) WHERE cd.laboratory_id=$1 AND cp.code='CLN-001' AND cd.active ORDER BY cd.dentist_id LIMIT 1",[config.labId])).rows[0];assert.ok(source);({customer_id:customer,dentist_id:dentist}=source);
  context=randomUUID();
  await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[config.labId,context,USERS.admin,customer]);
  for(const permission of ['orders.read','orders.create','orders.economy.read'])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,context,permission]);
  list=(await c.query('SELECT coalesce(cp.price_list_id,(SELECT id FROM price_lists WHERE laboratory_id=$1 AND is_default AND active LIMIT 1)) AS id FROM customer_profiles cp WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0]?.id;assert.ok(list);
  item=randomUUID();await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'fija')",[config.labId,item]);
  await c.query("INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)VALUES($1,$2,1,'Corona textos S22 SINTÉTICA','pieza','sin-detalles-v1',true,true,'principal','corona-textos-s22-sintetica','pieza','no_aplica','definitiva',0)",[config.labId,item]);
  await c.query("INSERT INTO catalog_item_version_roles(laboratory_id,item_id,version,role,admits_normal,admits_ausente,admits_implante)VALUES($1,$2,1,'unidad',true,false,false)",[config.labId,item]);
  await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price)VALUES($1,$2,$3,'unico',100)",[config.labId,list,item]);
  const op=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','textos-s22-SINTETICO')",[config.labId,USERS.admin,op]);
  for(const [scope,patch] of [['comercial.precios',{redondeo:'ninguno',mostrar_iva_incluido:false}],['comercial.descuento_dentista',{activo:false,aplica_sobre_precio_especial:false,tope_pct:'100'}],['ordenes.duplicados',{valor:24,unidad:'horas'}],['finanzas.credito',{bloquear_con_vencido:false,dias_credito_default:30}],['clientes.estados',{[source.status]:{bloquea_aprobacion:false,descripcion:'Estado SINTÉTICO'}}]]){
   const current=(await c.query('SELECT v.payload FROM settings_current s JOIN settings_versions v ON(v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision)WHERE s.laboratory_id=$1 AND s.scope=$2',[config.labId,scope])).rows[0]?.payload??{};
   const rev=(await c.query('SELECT(coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[config.labId,scope])).rows[0].revision;
   await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[config.labId,scope,rev,JSON.stringify({...current,...patch}),USERS.admin,op,'Ensayo SINTÉTICO de textos S22']);
   await c.query('INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision',[config.labId,scope,rev]);
  }
  await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[config.labId,USERS.admin,op]);await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 portalPrevia=(await owner.query('SELECT who_creates_orders,who_approves_charges,visibility,capture_confirmed_at,clinic_approves_orders,budget_visibility,budget_user_id FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0];
 const revision=(await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customer])).rows[0]?.revision??'0';
 const policy=await http.post(admin,`/api/v1/captura/clientes/${customer}/politicas`,{who_creates_orders:'ambos',clinic_approves_orders:false,visibility:['ordenes'],budget_visibility:'todos',budget_user_id:null,branch_required:false,expected_revision:revision,reason:'Portal textos S22 SINTÉTICO'});
 assert.equal(policy.status,200,JSON.stringify(policy.body));
 // Un contexto de portal por cada tipo de usuario de la clínica (con acceso de lectura a la orden).
 clinicContexts={};
 for(const [name,kind,dentistId] of [['clinic_admin','clinic_admin',null],['clinic_staff','clinic_staff',null],['clinic_dentist','clinic_dentist',dentist]]){
  const user=randomUUID(),ctx=randomUUID();
  await owner.query('INSERT INTO users(laboratory_id,id,display_name)VALUES($1,$2,$3)',[config.labId,user,`Portal ${name} textos S22 SINTÉTICO`]);
  await owner.query('INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id)VALUES($1,$2,$3,$4,$5,$6)',[config.labId,ctx,user,kind,customer,dentistId]);
  await owner.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,'orders.read')",[config.labId,ctx]);
  clinicContexts[name]={session:await sesion(user),context:ctx};
 }
});
after(async()=>{try{
 if(portalPrevia)await owner.query(`UPDATE customer_portal_settings SET who_creates_orders=$3,who_approves_charges=$4,visibility=$5,capture_confirmed_at=$6,clinic_approves_orders=$7,budget_visibility=$8,budget_user_id=$9,revision=revision+1 WHERE laboratory_id=$1 AND customer_id=$2`,[config.labId,customer,portalPrevia.who_creates_orders,portalPrevia.who_approves_charges,portalPrevia.visibility,portalPrevia.capture_confirmed_at,portalPrevia.clinic_approves_orders,portalPrevia.budget_visibility,portalPrevia.budget_user_id]);
 for(const x of Object.values(clinicContexts??{}))await owner.query('UPDATE order_contexts SET active=false WHERE laboratory_id=$1 AND id=$2',[config.labId,x.context]);
 await restaurarConfiguracion(owner,config.labId,USERS.admin,configuracionPrevia??[]);
}finally{await app?.close();await owner.end();}});

// Pedido de un trabajo, con escaneo y cotización guardada, ya enviado (queda «en revisión»).
async function pedidoEnviado(label){
 const date=(await owner.query("SELECT((clock_timestamp() AT TIME ZONE $1)::date+7)::text AS d",[config.laboratoryTimezone])).rows[0].d;
 const body={contract_version:'2',context_id:context,customer_id:customer,header:{patient_reference:`Textos S22 ${label} SINTÉTICO ${randomUUID()}`,requesting_dentist_id:dentist,dentition:'adulta',received_at:null,requested_due_date:date,instructions:null},sent_items:[],tooth_states:[],
  works:[{client_work_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',quantity:'1',description:'Trabajo textos S22 SINTÉTICO',instructions:null,urgent:false,requested_due_date:null,lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',restoration_kind:'definitiva',arch:'superior',teeth:[{tooth:11,role:'unidad'}],connectors:[]}]}]};
 const created=await post(base,body);assert.equal(created.status,201,JSON.stringify(created.body));const id=created.body.order_id;
 const scan=await post(`${base}/${id}/escaneos`,{context_id:context,url:'https://example.com/textos-s22-sintetico',replaces_link_id:null});assert.equal(scan.status,201,JSON.stringify(scan.body));
 let state=await read(id);const quoted=await post(`${base}/${id}/cotizacion`,{context_id:context,expected_revision:state.admin_revision,kind:'guardada',reason:null});assert.equal(quoted.status,201,JSON.stringify(quoted.body));
 state=await read(id);const scanIds=(await owner.query('SELECT id FROM order_scan_links WHERE laboratory_id=$1 AND order_id=$2 AND withdrawn_at IS NULL',[config.labId,id])).rows.map(r=>r.id);
 const sent=await post(`${base}/${id}/enviar`,{context_id:context,expected_revision:state.revision,attachment_ids:[],scan_link_ids:scanIds});assert.equal(sent.status,200,JSON.stringify(sent.body));
 return {id,body,state:await read(id)};
}

test('CA-036 S22: editar y vaciar las instrucciones crea una revisión de cabecera cada vez, con actor y motivo',async()=>{
 const f=await pedidoEnviado('instrucciones');
 const editar=async(instrucciones,reason)=>{
  const d=await read(f.id);
  const edit={...f.body,expected_revision:d.revision,works:f.body.works.map((w,i)=>({...w,work_id:d.works[i].work_id})),
   header:{...f.body.header,instructions:instrucciones}};
  if(reason!==undefined)edit.reason=reason;
  return post(`${base}/${f.id}/edicion`,{edit,expected_admin_revision:d.admin_revision,reenviar:false,quote_reference:null});
 };
 const cabeceras=()=>cuenta('SELECT count(*)::int n FROM order_header_versions WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id]);
 const vigente=async()=>(await owner.query(`SELECT h.header_revision::text AS rev,h.instructions FROM orders o JOIN order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision) WHERE o.laboratory_id=$1 AND o.id=$2`,[config.labId,f.id])).rows[0];
 const antes=await cabeceras();
 // R-36: «Cada cambio crea una versión con autor y motivo»; el motivo es obligatorio (cuerpoEditarBorradorCaptura.reason, 1 a 500).
 const sinMotivo=await editar('Instrucciones sin motivo SINTÉTICAS');
 assert.equal(sinMotivo.status,400,JSON.stringify(sinMotivo.body));assert.equal(sinMotivo.body.code,'DATOS_INVALIDOS');assert.match(sinMotivo.body.message,/edit\.reason/);
 assert.equal(await cabeceras(),antes,'el rechazo no guarda una versión');
 const primera=await editar('Instrucciones de la clínica SINTÉTICAS',' Motivo S22 uno ');
 assert.equal(primera.status,200,JSON.stringify(primera.body));
 const v1=await vigente();assert.equal(v1.instructions,'Instrucciones de la clínica SINTÉTICAS');
 assert.equal(await cabeceras(),antes+1);
 const segunda=await editar('','Motivo S22 dos');
 assert.equal(segunda.status,200,JSON.stringify(segunda.body));
 const v2=await vigente();assert.equal(v2.instructions,'','vaciar se guarda vacío');
 assert.equal(await cabeceras(),antes+2);
 assert.equal(Number(v2.rev),Number(v1.rev)+1);
 // Las versiones anteriores siguen disponibles con su texto.
 const textos=(await owner.query('SELECT instructions FROM order_header_versions WHERE laboratory_id=$1 AND order_id=$2 ORDER BY header_revision',[config.labId,f.id])).rows.map(r=>r.instructions);
 assert.deepEqual(textos.slice(-2),['Instrucciones de la clínica SINTÉTICAS','']);
 // Auditoría: actor y motivo (data->>'reason') de cada edición.
 // (El producto escribe dos filas por edición con la misma operación: guardarOrdenCaptura y editarOrdenCapturaNativa; se agrupa por operación.)
 const audit=(await owner.query(`SELECT operation_id,actor_id,data->>'reason' AS reason FROM audit_entries WHERE laboratory_id=$1 AND entity='orden' AND entity_id=$2 AND action='orden_editada' ORDER BY occurred_at,id`,[config.labId,f.id])).rows;
 const porOperacion=[...Map.groupBy(audit,a=>a.operation_id).values()];
 assert.equal(porOperacion.length,2,JSON.stringify(audit));
 assert.deepEqual(porOperacion.map(g=>[...new Set(g.map(a=>a.reason))]),[['Motivo S22 uno'],['Motivo S22 dos']]);
 assert.ok(audit.every(a=>a.actor_id===USERS.admin),'el actor queda en auditoría');
});

test('CA-037 S22: devolución con observaciones de 4000 se guarda íntegra; 4001 da 400 y no guarda nada',async()=>{
 const f=await pedidoEnviado('devolucion');
 const url=`${base}/${f.id}/devolucion`;
 const cuerpo=texto=>({context_id:context,expected_revision:f.state.admin_revision,expected_order_revision:f.state.revision,observations:texto});
 const estado=async()=>({reviews:await cuenta('SELECT count(*)::int n FROM order_reviews WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id]),
  events:await cuenta("SELECT count(*)::int n FROM order_events WHERE laboratory_id=$1 AND order_id=$2 AND type='pedido_devuelto'",[config.labId,f.id]),
  audit:await cuenta("SELECT count(*)::int n FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2 AND action='pedido_devuelto'",[config.labId,f.id]),
  review_status:(await owner.query('SELECT review_status FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id])).rows[0].review_status});
 const antes=await estado();
 const largo=await post(url,cuerpo('D'.repeat(4001)));
 assert.equal(largo.status,400,JSON.stringify(largo.body));
 assert.equal(largo.body.code,'DATOS_INVALIDOS');assert.equal(largo.body.subcode,'TEXTO_DEMASIADO_LARGO');
 assert.deepEqual(await estado(),antes,'4001 no guarda nada');
 const marca='OBSERVACIONES-S22-';const texto=marca+'o'.repeat(4000-marca.length);
 const ok=await post(url,cuerpo(texto));
 assert.equal(ok.status,200,JSON.stringify(ok.body));
 const review=(await owner.query('SELECT outcome,observations FROM order_reviews WHERE laboratory_id=$1 AND id=$2',[config.labId,ok.body.review_id])).rows[0];
 assert.equal(review.outcome,'requiere_correccion');assert.equal(review.observations.length,4000);assert.equal(review.observations,texto);
 // La clínica las ve (detalle e historia del portal) y la orden no tiene un campo «observaciones» aparte.
 for(const [name,actor] of Object.entries(clinicContexts)){
  const historia=await http.raw(actor.session,{url:`${base}/${f.id}/historia`,headers:{'x-order-context':actor.context}});
  assert.equal(historia.status,200,`${name}: ${JSON.stringify(historia.body)}`);
  assert.ok(JSON.stringify(historia.body).includes(texto.slice(0,200)),`${name}: la clínica ve las observaciones en la historia`);
 }
 const columnas=(await owner.query(`SELECT table_name,column_name FROM information_schema.columns WHERE table_schema='public' AND table_name IN('orders','order_admin','order_header_versions','works','work_versions') AND column_name ILIKE '%observ%'`)).rows;
 assert.deepEqual(columnas,[],'la orden no tiene un campo «observaciones» aparte');
});

test('CA-038 S22: nota interna de 4000 se guarda y no viaja al portal; 4001 se rechaza sin guardar',async()=>{
 const f=await pedidoEnviado('nota');
 const url=`/api/v1/tablero/ordenes/${f.id}/notas`;
 const nota=body=>({body,category:'operativa',type:'aviso',priority:'normal'});
 const notas=()=>cuenta('SELECT count(*)::int n FROM order_notes WHERE laboratory_id=$1 AND order_id=$2',[config.labId,f.id]);
 const marca='NOTA-INTERNA-S22-SECRETA-';const texto=marca+'n'.repeat(4000-marca.length);
 const ok=await http.post(admin,url,nota(texto));
 assert.equal(ok.status,201,JSON.stringify(ok.body));
 assert.equal((await owner.query('SELECT body FROM order_notes WHERE laboratory_id=$1 AND id=$2',[config.labId,ok.body.note_id])).rows[0].body.length,4000);
 assert.equal(await notas(),1);
 const largo=await http.post(admin,url,nota('N'.repeat(4001)));
 assert.equal(largo.status,400,JSON.stringify(largo.body));
 assert.equal(largo.body.code,'DATOS_INVALIDOS');assert.equal(largo.body.subcode,'TEXTO_DEMASIADO_LARGO');
 assert.equal(await notas(),1,'4001 no guarda nada');
 // Ningún contexto de portal recibe la nota, ni en el detalle, ni en la lista, ni en la historia.
 for(const [name,actor] of Object.entries(clinicContexts)){
  const h={'x-order-context':actor.context};
  const respuestas={
   detalle:await http.raw(actor.session,{url:`${base}/${f.id}`,headers:h}),
   historia:await http.raw(actor.session,{url:`${base}/${f.id}/historia`,headers:h}),
   contextos:await http.raw(actor.session,{url:'/api/v1/captura/contextos',headers:h}),
   tableroDetalle:await http.raw(actor.session,{url:`/api/v1/tablero/ordenes/${f.id}`,headers:h}),
   tableroLista:await http.raw(actor.session,{url:'/api/v1/tablero/ordenes?limit=100',headers:h}),
   notas:await http.raw(actor.session,{url,headers:h})};
  assert.equal(respuestas.detalle.status,200,`${name}: ${JSON.stringify(respuestas.detalle.body)}`);
  assert.equal(respuestas.historia.status,200,`${name}: ${JSON.stringify(respuestas.historia.body)}`);
  assert.equal(respuestas.notas.status,403,`${name}: ${JSON.stringify(respuestas.notas.body)}`);
  for(const [que,r] of Object.entries(respuestas))assert.ok(!JSON.stringify(r.body).includes('NOTA-INTERNA-S22'),`${name}/${que}: la nota no viaja`);
 }
 // El laboratorio sí la lee.
 const lab=await http.get(admin,url);assert.equal(lab.status,200);assert.ok(lab.body.items.some(n=>n.body===texto));
});

test('CA-037 S22: el mensaje de las observaciones de 4001 es el de V-355',async()=>{
 const f=await pedidoEnviado('devolucion-mensaje');
 const r=await post(`${base}/${f.id}/devolucion`,{context_id:context,expected_revision:f.state.admin_revision,expected_order_revision:f.state.revision,observations:'D'.repeat(4001)});
 assert.equal(r.status,400,JSON.stringify(r.body));
 assert.equal(r.body.message,'Las observaciones admiten hasta 4,000 caracteres; llevan 4001.','V-355');
});

test('CA-038 S22: el mensaje de la nota interna de 4001 es el de V-033',async()=>{
 const f=await pedidoEnviado('nota-mensaje');
 const r=await http.post(admin,`/api/v1/tablero/ordenes/${f.id}/notas`,{body:'N'.repeat(4001),category:'operativa',type:'aviso',priority:'normal'});
 assert.equal(r.status,400,JSON.stringify(r.body));
 assert.equal(r.body.message,'La nota interna admite hasta 4,000 caracteres; lleva 4001.','V-033');
});
