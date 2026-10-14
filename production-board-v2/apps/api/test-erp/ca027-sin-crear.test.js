import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,config,USERS,nuevaApp,cliente,sesion} from './helpers.js';

let app,http,actor,context,customer,dentist,order,user;

before(async()=>{
 user=randomUUID();
 await owner.query("INSERT INTO users(laboratory_id,id,display_name,active)VALUES($1,$2,'CA027 Sin permisos SINTÉTICO',true)",[config.labId,user]);
 const authority=(await owner.query(`SELECT EXISTS(
   SELECT 1 FROM user_grants WHERE laboratory_id=$1 AND user_id=$2 AND permission IN('ordenes.crear','ordenes.leer') AND scope='laboratorio'
   UNION ALL SELECT 1 FROM user_roles ur JOIN role_permissions rp ON (rp.laboratory_id,rp.role_id)=(ur.laboratory_id,ur.role_id)
   WHERE ur.laboratory_id=$1 AND ur.user_id=$2 AND rp.permission IN('ordenes.crear','ordenes.leer') AND rp.scope='laboratorio') AS allowed`,
  [config.labId,user])).rows[0];
 assert.equal(authority.allowed,false,'la cuenta sintética carece de ordenes.crear y ordenes.leer');
 const relation=(await owner.query(`SELECT cd.customer_id,cd.dentist_id FROM customer_dentists cd
  JOIN customers c ON (c.laboratory_id,c.id)=(cd.laboratory_id,cd.customer_id)
  JOIN dentists d ON (d.laboratory_id,d.id)=(cd.laboratory_id,cd.dentist_id)
  WHERE cd.laboratory_id=$1 AND cd.active AND c.active AND d.active LIMIT 1`,[config.labId])).rows[0];
 assert.ok(relation);customer=relation.customer_id;dentist=relation.dentist_id;context=randomUUID();
 order=(await owner.query(`SELECT o.id FROM orders o JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)
  WHERE o.laboratory_id=$1 AND o.contract_version=2 AND o.submitted_at IS NOT NULL
  AND (o.capture_schema IS DISTINCT FROM 'captura-v1' OR a.published_at IS NOT NULL) LIMIT 1`,[config.labId])).rows[0]?.id;
 assert.ok(order,'se requiere orden sintética visible');
 await owner.query(`INSERT INTO order_contexts(laboratory_id,id,user_id,kind,capture_duty,active)
  VALUES($1,$2,$3,'lab_staff','reception',true)`,[config.labId,context,user]);
 await owner.query(`INSERT INTO order_context_grants(laboratory_id,context_id,permission)
  VALUES($1,$2,'orders.read'),($1,$2,'orders.create')`,[config.labId,context]);
 app=await nuevaApp({dispatcher:false});http=cliente(app);actor=await sesion(user);
});
after(async()=>{await app?.close();await owner.end();});

test('CA-027: contexto de recepción sin ordenes.crear no habilita captura',async()=>{
 const general=await http.get(actor,'/api/v1/order-contexts');
 assert.equal(general.status,200,JSON.stringify(general.body));
 assert.equal(general.body.items.find(item=>item.context_id===context)?.can_capture,false);
 const capture=await http.get(actor,'/api/v1/captura/contextos');
 assert.equal(capture.status,200,JSON.stringify(capture.body));
 assert.equal(capture.body.items.find(item=>item.context_id===context)?.can_capture,false);
 const headers={'x-order-context':context};
 const references=await http.raw(actor,{url:`/api/v1/captura/referencias?context_id=${context}&customer_id=${customer}`,headers});
 assert.equal(references.status,403,JSON.stringify(references.body));
 const orders=await http.raw(actor,{url:'/api/v1/orders',headers});
 assert.equal(orders.status,403,JSON.stringify(orders.body));
 const detail=await http.raw(actor,{url:`/api/v1/orders/${order}`,headers});
 assert.equal(detail.status,403,JSON.stringify(detail.body));
 const captureDetail=await http.raw(actor,{url:`/api/v1/captura/ordenes/${order}`,headers});
 assert.equal(captureDetail.status,403,JSON.stringify(captureDetail.body));
 for(const path of [
  `/api/v1/alta/solicitantes?customer_id=${customer}`,
  '/api/v1/alta/catalogo',
  '/api/v1/captura/catalogo',
  '/api/v1/captura/colores',
 ]){
  const result=await http.raw(actor,{url:path,headers});
  assert.equal(result.status,403,`${path}: ${JSON.stringify(result.body)}`);
 }
 const beforeCount=Number((await owner.query('SELECT count(*) AS n FROM capture_preparations WHERE laboratory_id=$1',[config.labId])).rows[0].n);
 const attempt=await http.post(actor,'/api/v1/captura/preparaciones',
  {context_id:context,customer_id:customer,requesting_dentist_id:dentist},
  {extraHeaders:{'x-order-context':context}});
 assert.equal(attempt.status,403,JSON.stringify(attempt.body));
 const afterCount=Number((await owner.query('SELECT count(*) AS n FROM capture_preparations WHERE laboratory_id=$1',[config.labId])).rows[0].n);
 assert.equal(afterCount,beforeCount);
});

test('CA-027: Recepción real con ordenes.crear y ordenes.leer conserva referencias y lectura de órdenes',async()=>{
 const reception=await sesion('recepcion');
 const receptionContext=(await owner.query(`SELECT id FROM order_contexts WHERE laboratory_id=$1 AND user_id=$2
  AND kind='lab_staff' AND customer_id IS NULL AND capture_duty='reception' AND active`,[config.labId,USERS.recepcion])).rows[0]?.id;
 assert.ok(receptionContext);
 const headers={'x-order-context':receptionContext};
 const contexts=await http.get(reception,'/api/v1/captura/contextos');
 assert.equal(contexts.body.items.find(item=>item.context_id===receptionContext)?.can_capture,true);
 const references=await http.raw(reception,{url:`/api/v1/captura/referencias?context_id=${receptionContext}&customer_id=${customer}`,headers});
 assert.equal(references.status,200,JSON.stringify(references.body));
 const orders=await http.raw(reception,{url:'/api/v1/orders',headers});
 assert.equal(orders.status,200,JSON.stringify(orders.body));
 const detail=await http.raw(reception,{url:`/api/v1/orders/${order}`,headers});
 assert.equal(detail.status,200,JSON.stringify(detail.body));
 for(const path of [
  `/api/v1/alta/solicitantes?customer_id=${customer}`,
  '/api/v1/alta/catalogo',
  '/api/v1/captura/catalogo',
  '/api/v1/captura/colores',
 ]){
  const result=await http.raw(reception,{url:path,headers});
  assert.equal(result.status,200,`${path}: ${JSON.stringify(result.body)}`);
 }
});
