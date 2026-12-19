import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,config,USERS,nuevaApp,cliente,sesion} from './helpers.js';

let app,http,admin,reception,legacy,global,source,newCustomer,newDentist,inactiveCustomer,inactiveDentist,historyOrder;
const read=(session,path,context)=>http.raw(session,{url:path,headers:{'x-order-context':context}});
const preparations=async()=>Number((await owner.query('SELECT count(*) AS n FROM capture_preparations WHERE laboratory_id=$1',[config.labId])).rows[0].n);

before(async()=>{
 const existing=(await owner.query(`SELECT o.id AS order_id,o.customer_id,cd.dentist_id FROM orders o
  JOIN customers cu ON(cu.laboratory_id,cu.id)=(o.laboratory_id,o.customer_id)
  JOIN order_admin oa ON(oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id)
  JOIN customer_dentists cd ON(cd.laboratory_id,cd.customer_id)=(o.laboratory_id,o.customer_id)
  JOIN dentists d ON(d.laboratory_id,d.id)=(cd.laboratory_id,cd.dentist_id)
  WHERE o.laboratory_id=$1 AND o.contract_version=2 AND o.submitted_at IS NOT NULL
   AND (o.capture_schema IS DISTINCT FROM 'captura-v1' OR oa.published_at IS NOT NULL)
   AND cu.active AND cd.active AND d.active
  ORDER BY o.id,cd.dentist_id LIMIT 1`,[config.labId])).rows[0];
 assert.ok(existing,'se necesita una orden y vínculos sintéticos activos');source=existing;historyOrder=existing.order_id;
 legacy=randomUUID();newCustomer=randomUUID();newDentist=randomUUID();inactiveCustomer=randomUUID();inactiveDentist=randomUUID();
 const c=await owner.connect();try{await c.query('BEGIN');
  await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'lab_staff',$4)",[config.labId,legacy,USERS.admin,source.customer_id]);
  for(const permission of ['orders.read','orders.create'])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[config.labId,legacy,permission]);
  for(const [customer,dentist,active] of [[newCustomer,newDentist,true],[inactiveCustomer,inactiveDentist,false]]){
   await c.query("INSERT INTO customers(laboratory_id,id,kind,display_name,active)VALUES($1,$2,'independent_dentist','CA027 SINTÉTICO',$3)",[config.labId,customer,active]);
   await c.query("INSERT INTO dentists(laboratory_id,id,display_name,active)VALUES($1,$2,'CA027 Dentista SINTÉTICO',true)",[config.labId,dentist]);
   await c.query('INSERT INTO customer_dentists(laboratory_id,customer_id,dentist_id,active)VALUES($1,$2,$3,true)',[config.labId,customer,dentist]);
  }
  await c.query('COMMIT');
 }catch(error){await c.query('ROLLBACK');throw error;}finally{c.release();}
 global=(await owner.query("SELECT id FROM order_contexts WHERE laboratory_id=$1 AND user_id=$2 AND kind='lab_staff' AND customer_id IS NULL AND capture_duty='reception' AND active LIMIT 1",[config.labId,USERS.recepcion])).rows[0]?.id;
 assert.ok(global,'la semilla contiene recepción global explícita');
 app=await nuevaApp({dispatcher:false});http=cliente(app);admin=await sesion('admin');reception=await sesion('recepcion');
});
after(async()=>{
 // La base se comparte: otras pruebas de Captura toman el primer vínculo activo y necesitan una clínica. Estos dos no se quedan.
 await owner.query('UPDATE customer_dentists SET active=false WHERE laboratory_id=$1 AND customer_id=ANY($2::uuid[])',[config.labId,[newCustomer,inactiveCustomer].filter(Boolean)]);
 await app?.close();await owner.end();
});

test('CA-027: contexto fijo antiguo conserva lectura histórica, pero no se ofrece para alta',async()=>{
 const all=await http.get(admin,'/api/v1/order-contexts');assert.equal(all.status,200);
 const old=all.body.items.find(item=>item.context_id===legacy);assert.ok(old);assert.equal(old.can_capture,false);
 const historical=await read(admin,`/api/v1/orders/${historyOrder}`,legacy);assert.equal(historical.status,200,JSON.stringify(historical.body));
 const capture=await http.get(admin,'/api/v1/captura/contextos');assert.equal(capture.status,200);
 assert.equal(capture.body.items.find(item=>item.context_id===legacy)?.can_capture,false,'la lectura histórica conserva el selector');
 const references=await read(admin,`/api/v1/captura/referencias?context_id=${legacy}`,legacy);
 assert.equal(references.status,403,JSON.stringify(references.body));
 const dentists=await read(admin,`/api/v1/alta/solicitantes?customer_id=${source.customer_id}`,legacy);
 assert.equal(dentists.status,403,JSON.stringify(dentists.body));
 const catalog=await read(admin,'/api/v1/alta/catalogo',legacy);
 assert.equal(catalog.status,403,JSON.stringify(catalog.body));
 const initial=await preparations();
 const attempted=await http.post(admin,'/api/v1/captura/preparaciones',{context_id:legacy,customer_id:source.customer_id,requesting_dentist_id:source.dentist_id},{extraHeaders:{'x-order-context':legacy}});
 assert.equal(attempted.status,403,JSON.stringify(attempted.body));assert.equal(await preparations(),initial);
});

test('CA-027: recepción global explícita alcanza cliente nuevo y rechaza cliente inactivo',async()=>{
 const contexts=await http.get(reception,'/api/v1/order-contexts');assert.equal(contexts.status,200);
 assert.equal(contexts.body.items.find(item=>item.context_id===global)?.can_capture,true);
 const captureContexts=await http.get(reception,'/api/v1/captura/contextos');assert.equal(captureContexts.status,200);
 assert.equal(captureContexts.body.items.find(item=>item.context_id===global)?.can_capture,true);
 const refs=await read(reception,`/api/v1/captura/referencias?context_id=${global}&customer_id=${newCustomer}`,global);
 assert.equal(refs.status,200,JSON.stringify(refs.body));
 assert.ok(refs.body.customers.some(item=>item.id===newCustomer));
 assert.ok(!refs.body.customers.some(item=>item.id===inactiveCustomer));
 const initial=await preparations();
 const valid=await http.post(reception,'/api/v1/captura/preparaciones',{context_id:global,customer_id:newCustomer,requesting_dentist_id:newDentist},{extraHeaders:{'x-order-context':global}});
 assert.equal(valid.status,201,JSON.stringify(valid.body));
 const invalid=await http.post(reception,'/api/v1/captura/preparaciones',{context_id:global,customer_id:inactiveCustomer,requesting_dentist_id:inactiveDentist},{extraHeaders:{'x-order-context':global}});
 assert.equal(invalid.status,403,JSON.stringify(invalid.body));assert.equal(await preparations(),initial+1);
});
