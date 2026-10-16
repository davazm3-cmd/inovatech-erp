import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,config,USERS,nuevaApp,cliente,sesion,capturarOrden} from './helpers.js';

let app,http,lab,actors,orders,files;
const payload=Buffer.from('%PDF-1.4\nArchivo S2-A SINTÉTICO\n%%EOF');
const list=(actor,orderId)=>http.raw(actor.session,{url:`/api/v1/archivos?entidad=orden&id=${orderId}&incluir_retirados=1`,
 headers:{'x-order-context':actor.context}});
const content=(actor,id)=>http.raw(actor.session,{url:`/api/v1/archivos/${id}/contenido`,headers:{'x-order-context':actor.context}});

before(async()=>{
 app=await nuevaApp({dispatcher:false});http=cliente(app);lab=await sesion('admin');
 const reception=await sesion('recepcion');
 const independentCode=(await owner.query(`SELECT cp.code FROM customer_profiles cp JOIN customers cu
  ON (cu.laboratory_id,cu.id)=(cp.laboratory_id,cp.customer_id)
  WHERE cp.laboratory_id=$1 AND cu.kind='independent_dentist' AND cp.code IS NOT NULL AND cu.active
  ORDER BY cp.code LIMIT 1`,[config.labId])).rows[0]?.code;
 assert.ok(independentCode,'independiente sintético con código');
 orders={clinic:await capturarOrden(http,reception,{customerCode:'CLN-001',patient:'Archivos clínica S2-A SINTÉTICO'}),
  independent:await capturarOrden(http,reception,{customerCode:independentCode,patient:'Archivos independiente S2-A SINTÉTICO'})};
 const dentist=(await owner.query('SELECT requesting_dentist_id FROM order_header_versions WHERE laboratory_id=$1 AND order_id=$2 AND header_revision=1',
  [config.labId,orders.clinic.orderId])).rows[0].requesting_dentist_id;
 const independentDentist=(await owner.query('SELECT requesting_dentist_id FROM order_header_versions WHERE laboratory_id=$1 AND order_id=$2 AND header_revision=1',
  [config.labId,orders.independent.orderId])).rows[0].requesting_dentist_id;
 actors={};
 for(const [name,kind,customer,dentistId] of [
  ['admin','clinic_admin',orders.clinic.customerId,null],
  ['staff','clinic_staff',orders.clinic.customerId,null],
  ['dentist','clinic_dentist',orders.clinic.customerId,dentist],
  ['independent','independent_dentist',orders.independent.customerId,independentDentist]]){
  const user=randomUUID(),context=randomUUID();
  await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)',[config.labId,user,`Archivos ${name} S2-A SINTÉTICO`]);
  await owner.query('INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id) VALUES($1,$2,$3,$4,$5,$6)',
   [config.labId,context,user,kind,customer,dentistId]);
  for(const permission of ['orders.read',...(['clinic_admin','independent_dentist'].includes(kind)?['orders.economy.read']:[])])await owner.query(
   'INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,$3)',[config.labId,context,permission]);
  actors[name]={context,session:await sesion(user)};
 }
 const current=(await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',
  [config.labId,orders.clinic.customerId])).rows[0];
 const policy=await http.post(lab,`/api/v1/captura/clientes/${orders.clinic.customerId}/politicas`,{
  who_creates_orders:'ambos',clinic_approves_orders:false,visibility:['ordenes'],budget_visibility:'todos',
  budget_user_id:null,branch_required:false,expected_revision:current?.revision??'0',reason:'Archivos S2-A SINTÉTICOS'});
 assert.equal(policy.status,200,JSON.stringify(policy.body));
 files={};
 for(const [scope,order] of Object.entries(orders)){
  files[scope]={};
  for(const visibility of ['compartida','comercial','interna']){
   const uploaded=await http.raw(lab,{method:'POST',url:`/api/v1/archivos?${new URLSearchParams({entidad:'orden',id:order.orderId,
    nombre:`${scope}-${visibility}-S2A.pdf`,visibilidad:visibility})}`,payload,
    headers:{'content-type':'application/octet-stream','idempotency-key':randomUUID()}});
   assert.equal(uploaded.status,201,`${scope}/${visibility}: ${JSON.stringify(uploaded.body)}`);
   files[scope][visibility]=uploaded.body.attachment_id;
  }
 }
});
after(async()=>{await app?.close();await owner.end();});

test('VL07/08, VP09/10/11: archivo compartido, comercial e interno por actor, alcance y revocación',async()=>{
 for(const [name,actor] of Object.entries(actors)){
  const scope=name==='independent'?'independent':'clinic',orderId=orders[scope].orderId;
  const allowed=name==='admin'||name==='independent'?['compartida','comercial']:['compartida'];
  const response=await list(actor,orderId);
  assert.equal(response.status,200,`${name}: ${JSON.stringify(response.body)}`);
  const ids=response.body.items.map(item=>item.id);
  assert.deepEqual(ids.slice().sort(),allowed.map(className=>files[scope][className]).sort(),name);
  for(const className of ['compartida','comercial','interna']){
   const result=await content(actor,files[scope][className]);
   assert.equal(result.status,allowed.includes(className)?200:404,`${name}/${className}: ${result.status}`);
   if(result.status===200)assert.equal(result.body,payload.toString('utf8'),`${name}/${className}`);
   else assert.doesNotMatch(JSON.stringify(result.body),/Archivo S2-A SINTÉTICO/);
  }
  const other=scope==='clinic'?'independent':'clinic';
  const outside=await list(actor,orders[other].orderId);
  assert.equal(outside.status,403,`${name}: orden de otro cliente`);
  assert.ok(!('items' in outside.body),name);
 }
 const labList=await http.get(lab,`/api/v1/archivos?entidad=orden&id=${orders.clinic.orderId}&incluir_retirados=1`);
 assert.equal(labList.status,200);
 assert.deepEqual(labList.body.items.map(item=>item.id).sort(),Object.values(files.clinic).sort(),
  'Administración del laboratorio lee las tres clases');
 const chatPath=`/api/v1/captura/ordenes/${orders.clinic.orderId}/mensajes`;
 for(const name of ['admin','recepcion','coordinador','tecnico','calidad','finanzas','logistica','direccion']){
  const session=await sesion(name);
  const chat=await http.get(session,chatPath);
  assert.equal(chat.status,200,`${name}: chat de orden`);
  const written=await http.post(session,chatPath,{text:`Chat laboratorio ${name} S2-A SINTÉTICO`});
  assert.equal(written.status,201,`${name}: ${JSON.stringify(written.body)}`);
  assert.ok(!('body' in written.body),`${name}: el recibo no devuelve el hilo`);
 }
 const labChat=await http.get(lab,chatPath);
 assert.equal(labChat.status,200);
 assert.equal(labChat.body.items.filter(item=>item.body?.startsWith('Chat laboratorio')).length,8);
 const removeRole=async(user,permissions)=>owner.query(`DELETE FROM role_permissions rp USING user_roles ur
  WHERE rp.laboratory_id=$1 AND ur.laboratory_id=rp.laboratory_id AND ur.role_id=rp.role_id
   AND ur.user_id=$2 AND rp.permission=ANY($3::text[])`,[config.labId,USERS[user],permissions]);
 for(const [name,keep,remove] of [
  ['tecnico','produccion.leer',['ordenes.leer','calidad.leer']],
  ['calidad','calidad.leer',['ordenes.leer','produccion.leer']],
 ]){
  const session=await sesion(name);
  await removeRole(name,remove);
  const result=await http.get(session,`/api/v1/archivos?entidad=orden&id=${orders.clinic.orderId}&incluir_retirados=1`);
  assert.equal(result.status,200,`${name}: ${keep}: ${JSON.stringify(result.body)}`);
  assert.deepEqual(result.body.items.map(item=>item.id).sort(),[files.clinic.compartida,files.clinic.interna].sort(),name);
  for(const className of ['compartida','interna'])assert.equal((await http.get(session,
   `/api/v1/archivos/${files.clinic[className]}/contenido`)).status,200,`${name}/${className}`);
  assert.equal((await http.get(session,`/api/v1/archivos/${files.clinic.comercial}/contenido`)).status,404,name);
  await removeRole(name,[keep]);
  const denied=await http.get(session,`/api/v1/archivos?entidad=orden&id=${orders.clinic.orderId}&incluir_retirados=1`);
  assert.equal(denied.status,403,`${name}: sin ninguna vía de lectura`);
  assert.ok(!('items' in denied.body),name);
  const deniedChat=await http.get(session,chatPath);
  assert.equal(deniedChat.status,403,`${name}: chat sin ordenes.leer`);
  assert.ok(!('items' in deniedChat.body),name);
  const before=(await owner.query('SELECT count(*)::int AS n FROM order_messages WHERE laboratory_id=$1 AND order_id=$2',
   [config.labId,orders.clinic.orderId])).rows[0].n;
  const deniedWrite=await http.post(session,chatPath,{text:`Denegado ${name} S2-A SINTÉTICO`});
  assert.equal(deniedWrite.status,403,`${name}: escritura de chat revocada`);
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM order_messages WHERE laboratory_id=$1 AND order_id=$2',
   [config.labId,orders.clinic.orderId])).rows[0].n,before,`${name}: sin escritura`);
 }
 const reception=await sesion('recepcion'),finance=await sesion('finanzas');
 const readLab=async session=>http.get(session,`/api/v1/archivos?entidad=orden&id=${orders.clinic.orderId}&incluir_retirados=1`);
 const receptionList=await readLab(reception),financeList=await readLab(finance);
 assert.equal(receptionList.status,200);assert.equal(financeList.status,200);
 assert.deepEqual(receptionList.body.items.map(item=>item.id).sort(),[files.clinic.compartida,files.clinic.interna].sort());
 assert.deepEqual(financeList.body.items.map(item=>item.id).sort(),Object.values(files.clinic).sort());
 await removeRole('finanzas',['ordenes.economia','finanzas.leer']);
 const financeWithoutEconomy=await readLab(finance);
 assert.equal(financeWithoutEconomy.status,200);
 assert.deepEqual(financeWithoutEconomy.body.items.map(item=>item.id).sort(),[files.clinic.compartida,files.clinic.interna].sort(),
  'Finanzas conserva lectura operativa y pierde clase comercial al revocar economía');
 for(const [name,actor] of Object.entries(actors)){
  await owner.query("DELETE FROM order_context_grants WHERE laboratory_id=$1 AND context_id=$2 AND permission='orders.economy.read'",
   [config.labId,actor.context]);
  const afterEconomy=await list(actor,orders[name==='independent'?'independent':'clinic'].orderId);
  assert.equal(afterEconomy.status,200,`${name}: lectura clínica sin economía`);
  assert.ok(!afterEconomy.body.items.some(item=>item.id===files[name==='independent'?'independent':'clinic'].comercial),name);
  await owner.query("DELETE FROM order_context_grants WHERE laboratory_id=$1 AND context_id=$2 AND permission='orders.read'",
   [config.labId,actor.context]);
  const denied=await list(actor,orders[name==='independent'?'independent':'clinic'].orderId);
  assert.equal(denied.status,403,`${name}: revocación de lectura`);
  assert.ok(!('items' in denied.body),name);
 }
});
