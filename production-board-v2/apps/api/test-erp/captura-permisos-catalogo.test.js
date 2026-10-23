import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {config,owner,nuevaApp,cliente,sesion} from './helpers.js';

let app,http,actor,contextId,otherContextId,hiddenItemId,userId;

before(async()=>{
  userId=randomUUID();const otherUserId=randomUUID();
  contextId=randomUUID();otherContextId=randomUUID();hiddenItemId=randomUUID();
  const customer=(await owner.query("SELECT id FROM customers WHERE laboratory_id=$1 AND kind='clinic' AND active ORDER BY id LIMIT 1",[config.labId])).rows[0]?.id;
  assert.ok(customer);
  await owner.query('INSERT INTO users(laboratory_id,id,display_name)VALUES($1,$2,$3),($1,$4,$5)',
    [config.labId,userId,'Sin permisos catálogo SINTÉTICO',otherUserId,'Otra cuenta SINTÉTICA']);
  await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'clinic_staff',$4),($1,$5,$6,'clinic_staff',$4)",
    [config.labId,contextId,userId,customer,otherContextId,otherUserId]);
  await owner.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,'orders.read')",
    [config.labId,otherContextId]);
  const db=await owner.connect();
  try{
    await db.query('BEGIN');
    await db.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'fija')",[config.labId,hiddenItemId]);
    await db.query("INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,search_key)VALUES($1,$2,1,'Concepto interno SINTÉTICO','pieza','sin-detalles-v1',true,false,'concepto interno sintetico')",[config.labId,hiddenItemId]);
    await db.query('COMMIT');
  }catch(error){await db.query('ROLLBACK');throw error;}finally{db.release();}
  app=await nuevaApp({dispatcher:false});http=cliente(app);actor=await sesion(userId);
});
after(async()=>{await app?.close();await owner.end();});

const catalog=context=>http.raw(actor,{url:'/api/v1/captura/catalogo',headers:{'x-order-context':context}});

test('CA-016/022: catálogo sin importes requiere concesión del contexto seleccionado y responde a revocación',async()=>{
  const denied=await catalog(contextId);
  assert.equal(denied.status,403,JSON.stringify(denied.body));
  assert.equal(denied.body.code,'NO_AUTORIZADO');
  const foreign=await catalog(otherContextId);
  assert.equal(foreign.status,403,JSON.stringify(foreign.body));

  await owner.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,'orders.read')",[config.labId,contextId]);
  const readable=await catalog(contextId);
  assert.equal(readable.status,200,JSON.stringify(readable.body));
  assert.ok(Array.isArray(readable.body.items));
  assert.ok(!/\"(?:price|precio|amount|importe|discount|descuento)\"\s*:/.test(JSON.stringify(readable.body)));

  await owner.query("DELETE FROM order_context_grants WHERE laboratory_id=$1 AND context_id=$2 AND permission='orders.read'",[config.labId,contextId]);
  assert.equal((await catalog(contextId)).status,403);
  await owner.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,'orders.create')",[config.labId,contextId]);
  assert.equal((await catalog(contextId)).status,200);

  await owner.query("INSERT INTO user_grants(id,laboratory_id,user_id,permission,scope)VALUES($1,$2,$3,'configuracion.leer','laboratorio')",
    [randomUUID(),config.labId,userId]);
  const portal=await catalog(contextId);
  assert.equal(portal.status,200,JSON.stringify(portal.body));
  assert.ok(!portal.body.items.some(item=>item.id===hiddenItemId),'el contexto portal no hereda catálogo interno del rol global');
  const laboratory=await http.raw(actor,{url:'/api/v1/captura/catalogo'});
  assert.equal(laboratory.status,200,JSON.stringify(laboratory.body));
  assert.ok(laboratory.body.items.some(item=>item.id===hiddenItemId),'el permiso global conserva la vista interna sin contexto portal');
  assert.equal((await catalog(otherContextId)).status,403,'el permiso global no permite elegir contexto ajeno');
});
