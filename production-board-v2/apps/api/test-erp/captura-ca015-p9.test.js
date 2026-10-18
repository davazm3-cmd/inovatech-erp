import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,config,USERS,sesion,nuevaApp,cliente,capturarOrden} from './helpers.js';

let app,http,lab,clinicAdmin,staff,dentistUser,independentUser,order,independentOrder,independentContext,contexts;
const pdf=Buffer.from('%PDF-1.4\nP9 SINTÉTICO\n%%EOF');
const base='/api/v1/archivos';
const headers=context=>({'x-order-context':context});
const list=(session,context,orderId=order.orderId)=>http.raw(session,{url:`${base}?entidad=orden&id=${orderId}`,headers:headers(context)});
const content=(session,context,id)=>http.raw(session,{url:`${base}/${id}/contenido?ver=1`,headers:headers(context)});
const upload=(session,context,name,visibility,orderId=order.orderId)=>http.raw(session,{method:'POST',url:`${base}?${new URLSearchParams({entidad:'orden',id:orderId,nombre:name,visibilidad:visibility})}`,payload:pdf,headers:{'content-type':'application/octet-stream','idempotency-key':randomUUID(),...(context?headers(context):{})}});

before(async()=>{
 app=await nuevaApp({dispatcher:false});http=cliente(app);
 lab=await sesion('admin');clinicAdmin=await sesion('admin');staff=await sesion('logistica');
 const dentistId=(await owner.query("SELECT cd.dentist_id FROM customer_dentists cd WHERE cd.laboratory_id=$1 AND cd.customer_id=(SELECT cp.customer_id FROM customer_profiles cp WHERE cp.laboratory_id=$1 AND cp.code='CLN-001') AND cd.active ORDER BY cd.dentist_id LIMIT 1",[config.labId])).rows[0]?.dentist_id;
 assert.ok(dentistId);
 const dentistActor=randomUUID();await owner.query('INSERT INTO users(laboratory_id,id,display_name)VALUES($1,$2,$3)',[config.labId,dentistActor,'Dentista P9 SINTÉTICO']);
 dentistUser=await sesion(dentistActor);
order=await capturarOrden(http,await sesion('recepcion'));
 const independentSource=(await owner.query(`SELECT cp.code,cd.dentist_id,cp.customer_id FROM customer_profiles cp JOIN customers cu ON(cu.laboratory_id,cu.id)=(cp.laboratory_id,cp.customer_id) JOIN customer_dentists cd ON(cd.laboratory_id,cd.customer_id)=(cp.laboratory_id,cp.customer_id) WHERE cp.laboratory_id=$1 AND cu.kind='independent_dentist' AND cp.code LIKE 'IND-%' AND cd.active ORDER BY cp.code LIMIT 1`,[config.labId])).rows[0];
 assert.ok(independentSource,'cliente independiente sintético');
 independentOrder=await capturarOrden(http,await sesion('recepcion'),{customerCode:independentSource.code,patient:`Paciente P9 independiente ${randomUUID()}`});
 const independentActor=randomUUID();independentContext=randomUUID();
 await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)',[config.labId,independentActor,'Independiente P9 SINTÉTICO']);
 await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id)VALUES($1,$2,$3,'independent_dentist',$4,$5)",[config.labId,independentContext,independentActor,independentSource.customer_id,independentSource.dentist_id]);
 for(const permission of ['orders.read','orders.create','orders.economy.read'])await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,independentContext,permission]);
 independentUser=await sesion(independentActor);
 contexts={admin:randomUUID(),staff:randomUUID(),dentist:randomUUID(),readOnly:randomUUID()};
 const connection=await owner.connect();try{await connection.query('BEGIN');
  for(const [name,kind,user] of [['admin','clinic_admin',USERS.admin],['staff','clinic_staff',USERS.logistica],['dentist','clinic_dentist',dentistActor],['readOnly','clinic_staff',USERS.logistica]]){
   await connection.query('INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id)VALUES($1,$2,$3,$4,$5,$6)',[config.labId,contexts[name],user,kind,order.customerId,name==='dentist'?dentistId:null]);
   for(const permission of ['orders.read',...(name==='readOnly'?[]:['orders.create',...(name==='admin'?['orders.economy.read']:[])])])await connection.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,contexts[name],permission]);
  }
  await connection.query('COMMIT');
 }catch(error){await connection.query('ROLLBACK');throw error;}finally{connection.release();}
 const rev=(await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,order.customerId])).rows[0]?.revision??'0';
 const policy=await http.post(lab,`/api/v1/captura/clientes/${order.customerId}/politicas`,{who_creates_orders:'ambos',clinic_approves_orders:false,visibility:['ordenes'],budget_visibility:'todos',budget_user_id:null,branch_required:false,expected_revision:rev,reason:'P9 SINTÉTICO'});
 assert.equal(policy.status,200,JSON.stringify(policy.body));
});
after(async()=>{await app?.close();await owner.end();});

test('CA-015/016 P9: clases, lectura y descarga siguen rol y contexto incluso con concesión económica errónea',async()=>{
 const shared=await upload(lab,null,'Compartido P9.pdf','compartida');assert.equal(shared.status,201,JSON.stringify(shared.body));
 const commercial=await upload(lab,null,'Comercial P9.pdf','comercial');assert.equal(commercial.status,201,JSON.stringify(commercial.body));
 const internal=await upload(lab,null,'Interno P9.pdf','interna');assert.equal(internal.status,201,JSON.stringify(internal.body));
 const ids={shared:shared.body.attachment_id,commercial:commercial.body.attachment_id,internal:internal.body.attachment_id};
 for(const [name,session] of [['admin',clinicAdmin],['staff',staff],['dentist',dentistUser],['readOnly',staff]]){
  const seen=await list(session,contexts[name]);assert.equal(seen.status,200,JSON.stringify(seen.body));
  const values=seen.body.items.map(item=>item.id);
  assert.ok(values.includes(ids.shared),`${name}: compartido visible`);
  assert.equal(values.includes(ids.commercial),name==='admin',`${name}: comercial según rol`);
  assert.ok(!values.includes(ids.internal),`${name}: interno ausente de la lista`);
  assert.equal((await content(session,contexts[name],ids.shared)).status,200);
  assert.equal((await content(session,contexts[name],ids.commercial)).status,name==='admin'?200:404);
  assert.equal((await content(session,contexts[name],ids.internal)).status,404);
 }
 for(const [name,session] of [['admin',clinicAdmin],['staff',staff],['dentist',dentistUser],['readOnly',staff]]){
  const own=await upload(session,contexts[name],`Propio ${name} P9.pdf`,'compartida');
  assert.equal(own.status,name==='readOnly'?403:201,JSON.stringify(own.body));
  const money=await upload(session,contexts[name],`Precio ${name} P9.pdf`,'comercial');
  assert.equal(money.status,name==='admin'?201:403,JSON.stringify(money.body));
  const secret=await upload(session,contexts[name],`Interno ${name} P9.pdf`,'interna');assert.equal(secret.status,403,JSON.stringify(secret.body));
 }
 const independentShared=await upload(independentUser,independentContext,'Compartido independiente P9.pdf','compartida',independentOrder.orderId);
 assert.equal(independentShared.status,201,JSON.stringify(independentShared.body));
 const independentMoney=await upload(independentUser,independentContext,'Comercial independiente P9.pdf','comercial',independentOrder.orderId);
 assert.equal(independentMoney.status,201,JSON.stringify(independentMoney.body));
 const independentInternal=await upload(independentUser,independentContext,'Interno independiente P9.pdf','interna',independentOrder.orderId);
 assert.equal(independentInternal.status,403,JSON.stringify(independentInternal.body));
 const independentVisible=(await list(independentUser,independentContext,independentOrder.orderId)).body.items.map(item=>item.id);
 assert.ok(independentVisible.includes(independentShared.body.attachment_id));assert.ok(independentVisible.includes(independentMoney.body.attachment_id));
});
