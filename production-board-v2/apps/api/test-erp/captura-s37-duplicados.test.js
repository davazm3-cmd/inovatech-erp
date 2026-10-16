// S37-T4 · CA-209, CA-210, CA-211 por HTTP (fixtures SINTÉTICOS).
// Cambia settings_current (ordenes.duplicados, laboratorio.calendario y, en la prueba de los 70 casos, los ámbitos que
// prepara su fixture): correr en un caso/grupo del arnés propio. «Sin ventana» solo se puede probar en una base donde el
// ámbito nunca se configuró (las versiones son de solo agregar): si ya existe, esa prueba queda omitida y lo dice.
import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {config,owner,USERS,nuevaApp,cliente,sesion} from './helpers.js';
import {capturarConfiguracion,restaurarConfiguracion} from './captura-configuracion-fixture.js';
import {prepararParidad70} from './captura-paridad-clinica-api-70-fixture.mjs';
import {casosReferencia} from './captura-paridad-clinica-api-70-casos.mjs';

const path='/api/v1/captura/ordenes';
let app,http,admin,session,ctx,otherCtx,dentist,corona,guarda,servicio,previa,sinVentanaInicial;

const request=(s,c,url,b,key=randomUUID())=>http.post(s,url,b,{key,extraHeaders:{'x-order-context':c.id}});
const line=(item,patch={})=>({line_no:1,line_key:randomUUID(),catalog_item_id:item.item_id,catalog_item_version:item.revision,restoration_kind:null,clinical_data:{},teeth:[],connectors:[],...patch});
const work=(item,lines)=>({client_work_key:randomUUID(),catalog_item_id:item.item_id,catalog_item_version:item.revision,quantity:'1',description:'Descripción SINTÉTICA',instructions:'',urgent:false,requested_due_date:null,lines});
const coronaWork=tooth=>work(corona,[line(corona,{restoration_kind:'definitiva',teeth:[{tooth,role:'unidad',mouth_order:null}]})]);
const guardaWork=arch=>work(guarda,[line(guarda,{arch})]);
const servicioWork=()=>work(servicio,[line(servicio,{quantity:'1'})]);
function body(c,patient,works,dentistId=dentist){return {contract_version:'2',context_id:c.id,customer_id:c.customer_id,header:{patient_reference:patient,requesting_dentist_id:dentistId,dentition:'adulta',received_at:null,requested_due_date:null,instructions:''},tooth_states:[],works};}
async function draft(s,c,patient,works,dentistId=dentist){
 const r=await request(s,c,path,body(c,patient,works,dentistId));assert.equal(r.status,201,JSON.stringify(r.body));
 const scan=await request(s,c,`${path}/${r.body.order_id}/escaneos`,{context_id:c.id,url:'https://example.com/escaneo-sintetico',replaces_link_id:null});assert.equal(scan.status,201,JSON.stringify(scan.body));
 return {...r.body,scan_link_ids:[scan.body.link_id]};
}
const submit=(s,c,d,key=randomUUID())=>request(s,c,`${path}/${d.order_id}/enviar`,{context_id:c.id,expected_revision:d.revision,attachment_ids:[],scan_link_ids:d.scan_link_ids},key);
const nuevoPaciente=etiqueta=>`${etiqueta} SINTÉTICO ${randomUUID()}`;
async function enviada(s,c,patient,works){const d=await draft(s,c,patient,works);const r=await submit(s,c,d);assert.equal(r.status,200,JSON.stringify(r.body));return d;}
// El instante de cada candidata (orders.submitted_at) se retrasa en la base para medir el borde de la ventana; la hora del
// comando sigue siendo la del servidor (R-209).
async function retrasar(orderId,intervalo){
 const c=await owner.connect();try{await c.query('BEGIN');await c.query("SET LOCAL session_replication_role=replica");
  const r=await c.query("UPDATE orders SET submitted_at=submitted_at-$3::interval WHERE laboratory_id=$1 AND id=$2",[config.labId,orderId,intervalo]);assert.equal(r.rowCount,1);await c.query('COMMIT');}
 catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}}
async function ventana(valor,unidad){
 const revision=BigInt((await owner.query("SELECT max(revision)::text rev FROM settings_versions WHERE laboratory_id=$1 AND scope='ordenes.duplicados'",[config.labId])).rows[0].rev??'0')+1n,key=randomUUID();
 await owner.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result)VALUES($1,$2,$3,'guardarConfiguracion','SINTETICO','confirmed',200,'{}')",[config.labId,USERS.admin,key]);
 await owner.query("INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,'ordenes.duplicados',$2,$3,$4,$5,'Ventana SINTÉTICA para prueba S37-T4')",[config.labId,revision,{valor,unidad},USERS.admin,key]);
 await owner.query("INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,'ordenes.duplicados',$2)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision",[config.labId,revision.toString()]);
}
async function calendarioSintetico(){
 const revision=BigInt((await owner.query("SELECT max(revision)::text rev FROM settings_versions WHERE laboratory_id=$1 AND scope='laboratorio.calendario'",[config.labId])).rows[0].rev??'0')+1n,key=randomUUID();
 await owner.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result)VALUES($1,$2,$3,'guardarConfiguracion','SINTETICO','confirmed',200,'{}')",[config.labId,USERS.admin,key]);
 await owner.query("INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,'laboratorio.calendario',$2,$3,$4,$5,'Calendario SINTÉTICO S37-T4')",[config.labId,revision,JSON.stringify({vigente_desde:'2020-01-01',dias_laborables:[1,2,3,4,5],dias_no_laborables:[],dias_abiertos_extraordinarios:[]}),USERS.admin,key]);
 await owner.query("INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,'laboratorio.calendario',$2)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision",[config.labId,revision.toString()]);
}
// Publicación nativa fijada en la base (mismo estado que deja publicar; patrón de captura-s36-presupuestos).
async function publicarDirecto(orderId){
 const key=randomUUID(),c=await owner.connect();
 try{await c.query('BEGIN');
 await c.query(`INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,requesting_dentist_id,order_id,contract_version,customer_id,context_id,capture_schema)
  VALUES($1,$2,$3,'publicarPresupuestoCaptura','S37SINTETICO',$4,$5,2,$6,$7,'captura-v1')`,[config.labId,USERS.admin,key,dentist,orderId,ctx.customer_id,otherCtx.id]);
 const rev=(await c.query('UPDATE orders SET revision=revision+1 WHERE laboratory_id=$1 AND id=$2 RETURNING revision',[config.labId,orderId])).rows[0].revision;
 await c.query('UPDATE order_admin SET published_at=clock_timestamp(),published_by=$3,quote_valid_until=current_date+5,revision=revision+1 WHERE laboratory_id=$1 AND order_id=$2',[config.labId,orderId,USERS.admin]);
 await c.query(`INSERT INTO order_state_changes(laboratory_id,id,order_id,order_revision,kind,from_state,to_state,side,actor_id,context_id,operation_id)
  VALUES($1,$2,$3,$4,'publicacion','borrador','presupuesto','laboratorio',$5,$6,$7)`,[config.labId,randomUUID(),orderId,rev,USERS.admin,otherCtx.id,key]);
 await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[config.labId,USERS.admin,key]); await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}
const concepto=(name,patch)=>({item_id:null,expected_revision:null,reason:'Prueba S37-T4 SINTÉTICA',concept:{category:'fija',display_name:name,unit:'conjunto',details_schema_version:'sin-detalles-v1',synthetic:true,enabled:true,concept_class:'principal',charge_unit:'pieza',material_mode:'incluye_material',restoration_kind:'definitiva',business_days:1,implant_data_policy:null,retention:null,odontogram_symbol:null,odontogram_color:null,allowed_arches:[],double_arch:null,coverages:[],clinical_fields:[],size_axis:null,cut_points:[],separates_extension:null,clasp_includable:null,suggested_proof_codes:[],roles:[{role:'unidad',admits_normal:true,admits_ausente:false,admits_implante:false}],cells:[],...patch}});

before(async()=>{
 previa=await capturarConfiguracion(owner,config.labId,['ordenes.duplicados','laboratorio.calendario']);sinVentanaInicial=!previa.some(x=>x.scope==='ordenes.duplicados');
 await owner.query("INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope)VALUES($1,$2,$3,'catalogo.gestionar','laboratorio')",[randomUUID(),config.labId,USERS.admin]);
 ctx=(await owner.query("SELECT oc.id,cp.customer_id FROM order_contexts oc JOIN customer_profiles cp ON cp.laboratory_id=oc.laboratory_id WHERE oc.laboratory_id=$1 AND oc.user_id=$2 AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND oc.customer_id IS NULL AND cp.code='CLN-001'",[config.labId,USERS.recepcion])).rows[0];assert.ok(ctx);
 dentist=(await owner.query('SELECT dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND active ORDER BY dentist_id LIMIT 1',[config.labId,ctx.customer_id])).rows[0].dentist_id;
 otherCtx={id:randomUUID(),customer_id:ctx.customer_id};
 await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[config.labId,otherCtx.id,USERS.admin,ctx.customer_id]);
 for(const permission of ['orders.read','orders.create'])await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,otherCtx.id,permission]);
 app=await nuevaApp({dispatcher:false});http=cliente(app);session=await sesion('recepcion');admin=await sesion('admin');
 const crear=async c=>{const r=await http.post(admin,'/api/v1/captura/catalogo',c);assert.equal(r.status,201,JSON.stringify(r.body));return r.body;};
 corona=await crear(concepto('Corona S37 SINTÉTICA',{}));
 guarda=await crear(concepto('Guarda S37 SINTÉTICA',{category:'guardas',charge_unit:'arcada',material_mode:'incluye_material',restoration_kind:'no_aplica',allowed_arches:['superior','inferior'],double_arch:false,roles:[]}));
 servicio=await crear(concepto('Servicio S37 SINTÉTICO',{category:'servicios',service_group:'digital',charge_unit:'cantidad',material_mode:'no_aplica',restoration_kind:'no_aplica',roles:[]}));
});
after(async()=>{try{if(app)await app.close();await restaurarConfiguracion(owner,config.labId,USERS.admin,previa);}finally{await owner.end();}});

// ---- CA-211 · sin ventana (debe ir antes de cualquier configuración) ----
test('CA-211/V-223: sin ventana configurada, enviar responde 409 CONFIGURACION_PENDIENTE y no envía',async t=>{
 if(!sinVentanaInicial)return t.skip('el ámbito ordenes.duplicados ya estaba configurado en esta base (versiones de solo agregar): probar en base nueva');
 const d=await draft(session,ctx,nuevoPaciente('Sin ventana'),[coronaWork(11)]);
 const r=await submit(session,ctx,d);assert.equal(r.status,409,JSON.stringify(r.body));assert.equal(r.body.code,'CONFIGURACION_PENDIENTE');
 assert.match(r.body.message,/ventana de duplicados/);
 assert.equal((await owner.query('SELECT submitted_at FROM orders WHERE laboratory_id=$1 AND id=$2',[config.labId,d.order_id])).rows[0].submitted_at,null);
});

// ---- CA-209 · bordes de la ventana ----
test('CA-209: con 72 horas, la candidata de 71 horas bloquea y la de 73 no',async()=>{
 await ventana(72,'horas');
 const p71=nuevoPaciente('Borde 71h'),p73=nuevoPaciente('Borde 73h');
 const a71=await enviada(session,ctx,p71,[coronaWork(11)]),a73=await enviada(session,ctx,p73,[coronaWork(11)]);
 await retrasar(a71.order_id,'71 hours');await retrasar(a73.order_id,'73 hours');
 const b71=await draft(session,ctx,p71,[coronaWork(11)]),r71=await submit(session,ctx,b71);
 assert.equal(r71.status,409,JSON.stringify(r71.body));assert.equal(r71.body.code,'DUPLICADO');assert.equal(r71.body.duplicate.window.valor,72);assert.equal(r71.body.duplicate.window.unidad,'horas');assert.match(r71.body.message,/72 horas/);
 const b73=await draft(session,ctx,p73,[coronaWork(11)]),r73=await submit(session,ctx,b73);assert.equal(r73.status,200,JSON.stringify(r73.body));
});
test('CA-209: la ventana en días calendario se cuenta en esa unidad',async()=>{
 await ventana(3,'dias_calendario');
 const dentro=nuevoPaciente('Calendario dentro'),fuera=nuevoPaciente('Calendario fuera');
 const a=await enviada(session,ctx,dentro,[coronaWork(11)]),b=await enviada(session,ctx,fuera,[coronaWork(11)]);
 await retrasar(a.order_id,'2 days 22 hours');await retrasar(b.order_id,'3 days 2 hours');
 const r1=await submit(session,ctx,await draft(session,ctx,dentro,[coronaWork(11)]));assert.equal(r1.status,409,JSON.stringify(r1.body));assert.equal(r1.body.code,'DUPLICADO');assert.match(r1.body.message,/3 días calendario/);
 const r2=await submit(session,ctx,await draft(session,ctx,fuera,[coronaWork(11)]));assert.equal(r2.status,200,JSON.stringify(r2.body));
});
test('CA-209: la ventana en días hábiles se cuenta en esa unidad (extremos independientes del día de la semana)',async()=>{
 await calendarioSintetico();await ventana(2,'dias_habiles');
 const dentro=nuevoPaciente('Hábiles dentro'),fuera=nuevoPaciente('Hábiles fuera');
 const a=await enviada(session,ctx,dentro,[coronaWork(11)]),b=await enviada(session,ctx,fuera,[coronaWork(11)]);
 await retrasar(a.order_id,'1 day');await retrasar(b.order_id,'30 days');
 const r1=await submit(session,ctx,await draft(session,ctx,dentro,[coronaWork(11)]));assert.equal(r1.status,409,JSON.stringify(r1.body));assert.equal(r1.body.code,'DUPLICADO');assert.match(r1.body.message,/2 días hábiles/);
 const r2=await submit(session,ctx,await draft(session,ctx,fuera,[coronaWork(11)]));assert.equal(r2.status,200,JSON.stringify(r2.body));
});

// ---- CA-209 · llave: arcada y trabajos de la misma orden ----
test('CA-209: la guarda inferior no es duplicado de la superior; repetir la misma arcada sí',async()=>{
 await ventana(72,'horas');const p=nuevoPaciente('Guardas');
 await enviada(session,ctx,p,[guardaWork('superior')]);
 const inferior=await submit(session,ctx,await draft(session,ctx,p,[guardaWork('inferior')]));assert.equal(inferior.status,200,JSON.stringify(inferior.body));
 const igual=await submit(session,ctx,await draft(session,ctx,p,[guardaWork('superior')]));assert.equal(igual.status,409,JSON.stringify(igual.body));assert.equal(igual.body.code,'DUPLICADO');
 assert.match(igual.body.message,/arcada superior/);
});
test('CA-209/DEC-CAP-52 h: una orden con dos trabajos iguales se guarda y se envía',async()=>{
 await ventana(72,'horas');const d=await draft(session,ctx,nuevoPaciente('Dos iguales'),[servicioWork(),servicioWork()]);
 const r=await submit(session,ctx,d);assert.equal(r.status,200,JSON.stringify(r.body));
 assert.equal((await owner.query('SELECT count(*)::int n FROM works WHERE laboratory_id=$1 AND order_id=$2 AND retired_at IS NULL',[config.labId,d.order_id])).rows[0].n,2);
});

// ---- CA-211 · qué órdenes cuentan ----
test('CA-211: contra cancelada y borrador no bloquea; contra presupuesto y archivada sí (DEC-CAP-52 b)',async()=>{
 await ventana(72,'horas');
 // Cancelada: se envía, se cancela con motivo configurado y otra igual se envía.
 await owner.query(`INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,gen_random_uuid(),'motivos_cancelacion','s37-sintetico','Cancelación S37 SINTÉTICA','{"exige_orden_relacionada":false}')ON CONFLICT(laboratory_id,catalog_key,code)DO NOTHING`,[config.labId]);
 const pc=nuevoPaciente('Cancelada'),cancelada=await enviada(session,ctx,pc,[coronaWork(11)]);
 const adminRev=(await owner.query('SELECT revision::text r FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,cancelada.order_id])).rows[0].r;
 const canc=await request(admin,otherCtx,`${path}/${cancelada.order_id}/cancelacion`,{context_id:otherCtx.id,expected_revision:adminRev,reason_code:'s37-sintetico',reason_text:'Cancelación SINTÉTICA S37'});assert.equal(canc.status,200,JSON.stringify(canc.body));
 const rc=await submit(session,ctx,await draft(session,ctx,pc,[coronaWork(11)]));assert.equal(rc.status,200,JSON.stringify(rc.body));
 // Borrador: no cuenta.
 const pb=nuevoPaciente('Borrador');await draft(session,ctx,pb,[coronaWork(11)]);
 const rb=await submit(session,ctx,await draft(session,ctx,pb,[coronaWork(11)]));assert.equal(rb.status,200,JSON.stringify(rb.body));
 // Presupuesto: borrador con published_at (misma marca que deja la publicación nativa).
 const pp=nuevoPaciente('Presupuesto'),presupuesto=await draft(session,ctx,pp,[coronaWork(11)]);
 await publicarDirecto(presupuesto.order_id);
 const rp=await submit(session,ctx,await draft(session,ctx,pp,[coronaWork(11)]));assert.equal(rp.status,409,JSON.stringify(rp.body));assert.equal(rp.body.code,'DUPLICADO');assert.match(rp.body.message,/presupuesto/);
 // Archivada en la vista de quien la envió: sigue contando.
 const pa=nuevoPaciente('Archivada'),archivada=await enviada(session,ctx,pa,[coronaWork(11)]);
 const arch=await request(session,ctx,`${path}/${archivada.order_id}/archivo-vista/archivar`,{context_id:ctx.id});assert.equal(arch.status,200,JSON.stringify(arch.body));assert.equal(arch.body.archived,true);
 const ra=await submit(session,ctx,await draft(session,ctx,pa,[coronaWork(11)]));assert.equal(ra.status,409,JSON.stringify(ra.body));assert.equal(ra.body.code,'DUPLICADO');
});

// ---- CA-210 · quién ve qué ----
async function portalContext(customerId,{economia=false}={}){
 const u=randomUUID(),c={id:randomUUID(),customer_id:customerId};
 await owner.query("INSERT INTO users(laboratory_id,id,display_name)VALUES($1,$2,'Portal S37 SINTÉTICO')",[config.labId,u]);
 await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'clinic_staff',$4)",[config.labId,c.id,u,customerId]);
 for(const p of ['orders.read','orders.create',...(economia?['orders.economy.read']:[])])await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,c.id,p]);
 const rev=(await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,customerId])).rows[0]?.revision??'0';
 const pol=await http.post(admin,`/api/v1/captura/clientes/${customerId}/politicas`,{who_creates_orders:'ambos',clinic_approves_orders:false,visibility:['ordenes'],budget_visibility:'todos',budget_user_id:null,branch_required:false,expected_revision:rev,reason:'Portal S37 SINTÉTICO'});assert.equal(pol.status,200,JSON.stringify(pol.body));
 return {c,session:await sesion(u)};
}
const sinImportes=value=>assert.ok(!/(price|precio|total|importe|amount|subtotal|monto)/i.test(JSON.stringify(value)),'la proyección no debe traer importes: '+JSON.stringify(value));
test('CA-210: laboratorio ve folio, fecha, estado, quién capturó, canal y trabajos; el portal sin dinero ve lo mismo sin importes ni datos internos; la original conserva duplicado_bloqueado',async()=>{
 await ventana(72,'horas');const patient=nuevoPaciente('Visibilidad');const original=await enviada(session,ctx,patient,[coronaWork(11)]);
 const folio=(await owner.query('SELECT folio FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,original.order_id])).rows[0].folio;
 // Laboratorio.
 const lab=await submit(session,ctx,await draft(session,ctx,patient,[coronaWork(11)]));assert.equal(lab.status,409,JSON.stringify(lab.body));assert.equal(lab.body.code,'DUPLICADO');
 const lp=lab.body.duplicate.visible[0];assert.equal(lp.folio,folio);assert.ok(lp.date&&lp.date_label&&lp.state&&lp.captured_by_name&&lp.channel,JSON.stringify(lp));
 assert.deepEqual(lp.works.map(w=>({category:w.category,teeth:w.teeth})),[{category:'fija',teeth:[11]}]);assert.ok(lp.works[0].concept_labels.includes('Corona S37 SINTÉTICA'));sinImportes(lp);
 assert.ok(lab.body.message.includes(folio));assert.match(lab.body.message,/^No se puede guardar: ya existe la orden /);
 // Portal con acceso a la original (sin ver dinero).
 const {c:pc,session:ps}=await portalContext(ctx.customer_id);
 const portal=await submit(ps,pc,await draft(ps,pc,patient,[coronaWork(11)]));assert.equal(portal.status,409,JSON.stringify(portal.body));assert.equal(portal.body.code,'DUPLICADO');assert.equal(portal.body.duplicate.outside_scope,false);
 const pp=portal.body.duplicate.visible[0];assert.equal(pp.folio,folio);assert.ok(pp.date&&pp.state);assert.equal(pp.patient_reference,patient);assert.ok(!('captured_by_name'in pp));assert.ok(!('channel'in pp));assert.equal(pp.works[0].teeth[0],11);sinImportes(pp);
 assert.match(portal.body.message,/^No se puede enviar: ya tiene el pedido /);sinImportes(portal.body.message);
 // Evento en la original: lo ve el laboratorio y no el portal.
 const actividad=`/api/v1/tablero/ordenes/${original.order_id}/actividad`;
 assert.ok(JSON.stringify((await http.get(admin,actividad)).body).includes('duplicado_bloqueado'));
 assert.equal((await http.get(ps,actividad)).status,403);
});
test('CA-209/210: un pedido del portal igual a una captura del laboratorio se bloquea; enviados a la vez, uno se guarda y el otro recibe 409',async()=>{
 await ventana(72,'horas');const patient=nuevoPaciente('Entre canales');
 const {c:pc,session:ps}=await portalContext(ctx.customer_id);
 const a=await draft(session,ctx,patient,[coronaWork(11)]),b=await draft(ps,pc,patient,[coronaWork(11)]);
 const [ra,rb]=await Promise.all([submit(session,ctx,a),submit(ps,pc,b)]);
 assert.deepEqual([ra.status,rb.status].sort(),[200,409],JSON.stringify([ra.body,rb.body]));
 assert.equal((ra.status===409?ra:rb).body.code,'DUPLICADO');
});

// ---- CA-209 · los 70 casos ----
test('CA-209/A-01/A-02: los 70 casos no bloquean (016/017 y 049/050 no cuentan); CASO-001 repetido bloquea; la guarda inferior de CASO-046 no',{timeout:1_800_000},async()=>{
 const portal=await sesion('logistica');const fixture=await prepararParidad70(http,admin,portal);
 await ventana(72,'horas');
 const enviarCaso=async(caso,mutar=b=>b)=>{
  const {env,body}=await fixture.bodyFor(caso);mutar(body);
  const created=await env.post(path,body);
  if(created.status!==201)return {caso,stage:'crear',status:created.status,code:created.body.code,env,body};
  const ids=[];if(!body.sent_items.length){const scan=await env.post(`${path}/${created.body.order_id}/escaneos`,{context_id:env.context,url:'https://example.com/s37-sintetico',replaces_link_id:null});assert.equal(scan.status,201,JSON.stringify(scan.body));ids.push(scan.body.link_id);}
  const dto=await env.dto(created.body.order_id);
  const sent=await env.post(`${path}/${created.body.order_id}/enviar`,{context_id:env.context,expected_revision:dto.revision,attachment_ids:[],scan_link_ids:ids});
  return {caso,stage:'enviar',status:sent.status,code:sent.body.code,message:sent.body.message,order_id:created.body.order_id,env,body};
 };
 const resultados=[];
 for(const caso of casosReferencia)resultados.push(await enviarCaso(caso,b=>{b.header.patient_reference=caso.paciente;}));
 const duplicados=resultados.filter(r=>r.code==='DUPLICADO');
 assert.deepEqual(duplicados.map(r=>r.caso.id),[],'ningún caso debe bloquearse por duplicado');
 const otros=resultados.filter(r=>r.status!==200&&r.status!==201).map(r=>`${r.caso.id}:${r.stage}:${r.status}:${r.code}`);
 // Los casos que no se envían lo hacen por otra razón (fuente clínica incompleta A-14, arcada por servicio): se informan, no se ocultan.
 console.log(`S37-T4 70 casos: enviados ${resultados.filter(r=>r.stage==='enviar'&&r.status===200).length}, no enviados por otra razón ${otros.length}: ${otros.join(', ')}`);
 assert.equal(resultados.length,70);
 const por=id=>resultados.find(r=>r.caso.id===id);
 for(const id of ['CASO-016','CASO-017','CASO-049','CASO-050'])assert.ok(!por(id).code||por(id).code!=='DUPLICADO',id);
 // A-02: CASO-001 otra vez, paciente sin acentos y en minúsculas.
 const c001=por('CASO-001');assert.equal(c001.status,200,JSON.stringify(c001.message));
 const folio001=(await owner.query('SELECT folio FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,c001.order_id])).rows[0].folio;
 const sinAcentos=c001.caso.paciente.normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();assert.notEqual(sinAcentos,c001.caso.paciente);
 const otra=await enviarCaso(c001.caso,b=>{b.header.patient_reference='  '+sinAcentos+'  ';});
 assert.equal(otra.status,409,JSON.stringify(otra));assert.equal(otra.code,'DUPLICADO');assert.ok(otra.message.includes(folio001));
 // Guarda: CASO-046 va por la arcada del caso; la misma guarda en la otra arcada no es duplicado.
 const c046=por('CASO-046');
 if(c046.status===200){
  const mismo=await enviarCaso(c046.caso,b=>{b.header.patient_reference=c046.caso.paciente;});assert.equal(mismo.status,409,'la misma arcada sí es duplicado: '+JSON.stringify(mismo.message));
  const arcada=c046.body.works.flatMap(w=>w.lines.map(l=>l.arch)).find(Boolean);assert.ok(arcada,'CASO-046 trae arcada');
  const contraria=arcada==='superior'?'inferior':'superior';
  const inferior=await enviarCaso(c046.caso,b=>{b.header.patient_reference=c046.caso.paciente;for(const w of b.works)for(const l of w.lines)if(l.arch)l.arch=contraria;});
  assert.equal(inferior.status,200,JSON.stringify(inferior.message));
 }else assert.fail('CASO-046 no se pudo enviar: '+JSON.stringify({status:c046.status,code:c046.code}));
});
