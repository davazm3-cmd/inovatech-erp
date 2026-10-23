import {habilitarUrgenciaClientesSintetica} from './captura-configuracion-fixture.js';
import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,config,USERS,nuevaApp,cliente,sesion} from './helpers.js';
import {prepararContextoSondas,conceptoSonda,definicionSonda,lineaSonda,trabajoSonda,cuerpoSonda} from './captura-paridad-clinica-builder.mjs';

let app,http,admin,recepcion,coordinador,economia,env,orderId,workId,lineKey,contexts;
const route=tail=>`/api/v1/captura/ordenes/${orderId}/${tail}`;
const count=async(table)=>Number((await owner.query(`SELECT count(*) AS n FROM ${table} WHERE laboratory_id=$1 AND order_id=$2`,[config.labId,orderId])).rows[0].n);
const snapshot=async()=>({urgencias:await count('capture_urgency_changes'),comercial:await count('capture_commercial_versions'),cotizaciones:await count('order_quotes')});
const post=(session,context,path,body)=>http.post(session,path,{context_id:context,...body},{extraHeaders:{'x-order-context':context}});
const capabilities=async session=>(await http.get(session,'/api/v1/session')).body.lab_capabilities;

before(async()=>{await habilitarUrgenciaClientesSintetica(owner,config.labId,USERS.admin);
 app=await nuevaApp({dispatcher:false});http=cliente(app);
 admin=await sesion('admin');env=await prepararContextoSondas(http,admin);
 const configOp=randomUUID(),configRevision=(await owner.query("SELECT (coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope='ordenes.duplicados'",[config.labId])).rows[0].revision;
 await owner.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result)VALUES($1,$2,$3,'guardarConfiguracion','L6-SINTETICO','confirmed',200,'{}')",[config.labId,USERS.admin,configOp]);
 await owner.query("INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,'ordenes.duplicados',$2,$3,$4,$5,'L6 SINTÉTICA')",[config.labId,configRevision,{valor:72,unidad:'horas'},USERS.admin,configOp]);
 await owner.query("INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,'ordenes.duplicados',$2)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision",[config.labId,configRevision]);
 const item=await conceptoSonda(env,definicionSonda({display_name:'L6 permisos SINTÉTICOS'}),{prices:{unico:'100.00'}});
 const work=trabajoSonda(item,lineaSonda(item,{arch:'superior',teeth:[{tooth:11,role:'unidad'}]}));work.urgent=true;
 const clinical=cuerpoSonda(env,[work]);clinical.header.patient_reference=`L6 SINTÉTICA ${randomUUID()}`;
 const draft=await env.post('/api/v1/captura/ordenes',clinical);assert.equal(draft.status,201,JSON.stringify(draft.body));orderId=draft.body.order_id;
 const scan=await env.post(route('escaneos'),{context_id:env.context,url:`https://example.org/l6/${randomUUID()}`,replaces_link_id:null});
 assert.equal(scan.status,201,JSON.stringify(scan.body));
 const state=await env.dto(orderId);const sent=await env.post(route('enviar'),{context_id:env.context,expected_revision:state.revision,attachment_ids:[],scan_link_ids:[scan.body.link_id]});
 assert.equal(sent.status,200,JSON.stringify(sent.body));
 const publicDto=await env.dto(orderId);workId=publicDto.works[0].work_id;lineKey=publicDto.works[0].lines[0].line_key;
 const quote=await env.post(route('cotizacion'),{context_id:env.context,expected_revision:publicDto.admin_revision,kind:'guardada',reason:null});
 assert.equal(quote.status,201,JSON.stringify(quote.body));
 contexts={recepcion:randomUUID(),coordinador:randomUUID(),almacen:randomUUID()};
 const c=await owner.connect();try{await c.query('BEGIN');
  for(const [name,user] of [['recepcion',USERS.recepcion],['coordinador',USERS.coordinador],['almacen',USERS.almacen]]){
   await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[config.labId,contexts[name],user,env.customer_id]);
   await c.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,'orders.read')",[config.labId,contexts[name]]);
  }
  await c.query("INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope)VALUES($1,$2,$3,'finanzas.leer','laboratorio')",[randomUUID(),config.labId,USERS.almacen]);
  await c.query('COMMIT');
 }catch(error){await c.query('ROLLBACK');throw error;}finally{c.release();}
 [recepcion,coordinador,economia]=await Promise.all([sesion('recepcion'),sesion('coordinador'),sesion('almacen')]);
 const creator=await capabilities(recepcion),reviewer=await capabilities(coordinador),finance=await capabilities(economia);
 assert.ok(creator.includes('ordenes.crear')&&!creator.includes('ordenes.revisar')&&!creator.includes('ordenes.economia')&&!creator.includes('finanzas.leer'));
 assert.ok(reviewer.includes('ordenes.revisar')&&!reviewer.includes('ordenes.economia')&&!reviewer.includes('finanzas.leer'));
 assert.ok(finance.includes('finanzas.leer')&&!finance.includes('ordenes.revisar'));
});
after(async()=>{await app?.close();await owner.end();});

test('CA-015/016 L6: crear, revisar y economía aislados no cambian urgencia ni descuentos',async()=>{
 const initial=await snapshot(),cases=[
  [recepcion,contexts.recepcion,'crear'],[coordinador,contexts.coordinador,'revisar'],[economia,contexts.almacen,'economía'],
 ];
 for(const [session,context,label] of cases){
  const urgent=await post(session,context,route('urgencia'),{expected_revision:'0',work_id:workId,pct:'10',reason:`L6 ${label} SINTÉTICO`});
  assert.equal(urgent.status,403,`${label} urgencia: ${JSON.stringify(urgent.body)}`);
  assert.equal(urgent.body.code,'NO_AUTORIZADO');assert.ok(!('revision' in urgent.body));
  const discount=await post(session,context,route('comercial'),{expected_revision:'0',work_line_key:lineKey,line_kind:'concepto',price_key:'unico',action:'descuento',pct:'10',amount:null,reason_code:'otro',reason:`L6 ${label} SINTÉTICO`});
  assert.equal(discount.status,403,`${label} descuento: ${JSON.stringify(discount.body)}`);
  assert.equal(discount.body.code,'NO_AUTORIZADO');assert.ok(!('revision' in discount.body));
  assert.deepEqual(await snapshot(),initial,`${label} no escribe hechos económicos`);
 }
 const urgency=await env.post(route('urgencia'),{context_id:env.context,expected_revision:'0',work_id:workId,pct:'10',reason:'L6 Administración SINTÉTICA'});
 assert.equal(urgency.status,200,JSON.stringify(urgency.body));
 const discount=await env.post(route('comercial'),{context_id:env.context,expected_revision:'0',work_line_key:lineKey,line_kind:'concepto',price_key:'unico',action:'descuento',pct:'10',amount:null,reason_code:'otro',reason:'L6 Administración SINTÉTICA'});
 assert.equal(discount.status,200,JSON.stringify(discount.body));
 const final=await snapshot();assert.equal(final.urgencias,initial.urgencias+1);assert.equal(final.comercial,initial.comercial+1);
});

test('CA-015/016 L6: recotizar requiere revisar y economía; guardar cotización solo economía',async()=>{
 const initial=await snapshot();
 const readAccess=async(session,context)=>{
  const result=await http.raw(session,{url:`/api/v1/captura/ordenes/${orderId}`,headers:{'x-order-context':context}});
  assert.equal(result.status,200,JSON.stringify(result.body));
  return result.body.commercialAccess;
 };
 const financeAccess=await readAccess(economia,contexts.almacen),adminAccess=await readAccess(admin,env.context);
 assert.equal(financeAccess.canQuote,true,'economía puede guardar cotización inicial');
 assert.equal(financeAccess.canPreview,false,'economía sin revisión no solicita la previa');
 assert.equal(financeAccess.canRequote,false,'sin revisión no se ofrece recotización');
 assert.equal(adminAccess.canQuote,true);assert.equal(adminAccess.canPreview,true);assert.equal(adminAccess.canRequote,true);
 for(const [session,context,label] of [[recepcion,contexts.recepcion,'crear'],[coordinador,contexts.coordinador,'revisar']]){
  const result=await post(session,context,route('cotizacion'),{expected_revision:'0',kind:'recotizacion',reason:`L6 ${label} SINTÉTICO`});
  assert.equal(result.status,403,`${label}: ${JSON.stringify(result.body)}`);assert.equal(result.body.code,'NO_AUTORIZADO');
  assert.deepEqual(await snapshot(),initial);
 }
 const adminRevision=async()=>String((await owner.query('SELECT revision FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,orderId])).rows[0].revision);
 const economyOnly=await post(economia,contexts.almacen,route('cotizacion'),{expected_revision:await adminRevision(),kind:'recotizacion',reason:'L6 solo economía SINTÉTICA'});
 assert.equal(economyOnly.status,403,JSON.stringify(economyOnly.body));assert.equal(economyOnly.body.code,'NO_AUTORIZADO');
 assert.deepEqual(await snapshot(),initial,'recotización negada sin escritura');
 const saved=await post(economia,contexts.almacen,route('cotizacion'),{expected_revision:await adminRevision(),kind:'guardada',reason:'L6 guardar cotización SINTÉTICA'});
 assert.equal(saved.status,201,JSON.stringify(saved.body));
 assert.equal((await snapshot()).cotizaciones,initial.cotizaciones+1);
 const recotized=await env.post(route('cotizacion'),{context_id:env.context,expected_revision:await adminRevision(),kind:'recotizacion',reason:'L6 Administración recotiza SINTÉTICA'});
 assert.equal(recotized.status,201,JSON.stringify(recotized.body));
 assert.equal((await snapshot()).cotizaciones,initial.cotizaciones+2);
});

test('CA-015/016 VL04: cotización previa exige revisión y economía; revisión sola conserva conceptos sin importe',async()=>{
 const preview=async(session,context)=>http.raw(session,{url:route('cotizacion/preview'),
  headers:{'x-order-context':context}});
 const review=async(session,context)=>http.raw(session,{url:route('revision'),
  headers:{'x-order-context':context}});
 const full=await preview(admin,env.context);
 assert.equal(full.status,200,JSON.stringify(full.body));
 assert.ok('total' in full.body);
 const coordination=await review(coordinador,contexts.coordinador);
 assert.equal(coordination.status,200,JSON.stringify(coordination.body));
 assert.ok(coordination.body.order.works.some(work=>work.display_name),
  'Coordinación conserva conceptos clínicos');
 assert.ok('missing_count' in coordination.body.quote);
 assert.doesNotMatch(JSON.stringify(coordination.body),/"(?:total|unit_price|line_amount)"\s*:/);
 const reception=await review(recepcion,contexts.recepcion);
 assert.equal(reception.status,403);
 assert.ok(!('order' in reception.body)&&!('quote' in reception.body));
 for(const [session,context,name] of [[coordinador,contexts.coordinador,'solo revisión'],
  [economia,contexts.almacen,'solo economía']]){
  const denied=await preview(session,context);
  assert.equal(denied.status,403,`${name}: ${JSON.stringify(denied.body)}`);
  assert.ok(!('total' in denied.body)&&!('trabajos' in denied.body),name);
 }
});
