import {before, after, test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner, config, nuevaApp, cliente, sesion, capturarOrden} from './helpers.js';

let app, http, order, independentOrder, sessions, portal, portalContext, portalActors;
const path = () => `/api/v1/tablero/ordenes/${order.orderId}/notas`;
const note = {body:'Nota privada S2-A SINTÉTICA',category:'operativa',type:'aviso',priority:'normal'};

before(async () => {
  app = await nuevaApp({dispatcher:false});
  http = cliente(app);
  sessions = Object.fromEntries(await Promise.all(
    ['admin','recepcion','coordinador','tecnico','calidad','finanzas','logistica','direccion']
      .map(async name => [name, await sesion(name)])));
  order = await capturarOrden(http,sessions.recepcion,{patient:'Notas S2-A SINTÉTICO'});
  const independentCode=(await owner.query(`SELECT cp.code FROM customer_profiles cp JOIN customers cu
    ON (cu.laboratory_id,cu.id)=(cp.laboratory_id,cp.customer_id)
    WHERE cp.laboratory_id=$1 AND cu.kind='independent_dentist' AND cp.code IS NOT NULL AND cu.active
    ORDER BY cp.code LIMIT 1`,[config.labId])).rows[0]?.code;
  assert.ok(independentCode);
  independentOrder=await capturarOrden(http,sessions.recepcion,{customerCode:independentCode,patient:'Notas independiente S2-A SINTÉTICO'});
  const portalUser = randomUUID();
  portalContext = randomUUID();
  await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)',
    [config.labId,portalUser,'Portal notas S2-A SINTÉTICO']);
  await owner.query(`INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)
    VALUES($1,$2,$3,'clinic_admin',$4)`,[config.labId,portalContext,portalUser,order.customerId]);
  await owner.query(`INSERT INTO order_context_grants(laboratory_id,context_id,permission)
    VALUES($1,$2,'orders.read')`,[config.labId,portalContext]);
  portal = await sesion(portalUser);
  const dentist=(await owner.query('SELECT requesting_dentist_id FROM order_header_versions WHERE laboratory_id=$1 AND order_id=$2 AND header_revision=1',
    [config.labId,order.orderId])).rows[0].requesting_dentist_id;
  const independentDentist=(await owner.query('SELECT requesting_dentist_id FROM order_header_versions WHERE laboratory_id=$1 AND order_id=$2 AND header_revision=1',
    [config.labId,independentOrder.orderId])).rows[0].requesting_dentist_id;
  portalActors={admin:{session:portal,context:portalContext,orderId:order.orderId}};
  for(const [name,kind,customerId,dentistId,orderId] of [
    ['staff','clinic_staff',order.customerId,null,order.orderId],
    ['dentist','clinic_dentist',order.customerId,dentist,order.orderId],
    ['independent','independent_dentist',independentOrder.customerId,independentDentist,independentOrder.orderId]]){
    const user=randomUUID(),context=randomUUID();
    await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)',
      [config.labId,user,`Notas portal ${name} S2-A SINTÉTICO`]);
    await owner.query('INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id) VALUES($1,$2,$3,$4,$5,$6)',
      [config.labId,context,user,kind,customerId,dentistId]);
    await owner.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,'orders.read')",
      [config.labId,context]);
    portalActors[name]={session:await sesion(user),context,orderId};
  }
});
after(async () => {await app?.close();await owner.end();});

test('CA-015/016 VL06/L15/VP08: notas privadas según permiso, sin escritura en rechazos',async () => {
  const rowCount = async () => (await owner.query(`SELECT count(*)::int AS n FROM order_notes
    WHERE laboratory_id=$1 AND order_id=$2`,[config.labId,order.orderId])).rows[0].n;
  let expectedCount = 0;
  for(const name of ['admin','recepcion','coordinador','tecnico','calidad']){
    const result = await http.post(sessions[name],path(),{...note,body:`${note.body} ${name}`});
    assert.equal(result.status,201,`${name}: ${JSON.stringify(result.body)}`);
    expectedCount++;
    assert.equal(await rowCount(),expectedCount,`${name}: nota persistida`);
  }
  for(const name of ['finanzas','logistica','direccion']){
    const result = await http.post(sessions[name],path(),note);
    assert.equal(result.status,403,`${name}: ${JSON.stringify(result.body)}`);
    assert.ok(!('note_id' in result.body),name);
    assert.equal(await rowCount(),expectedCount,`${name}: rechazo sin escritura`);
  }
  for(const name of Object.keys(sessions)){
    const result = await http.get(sessions[name],path());
    assert.equal(result.status,200,`${name}: ${JSON.stringify(result.body)}`);
    assert.equal(result.body.items.length,expectedCount,name);
  }
  const portalRead = await http.raw(portal,{url:path(),headers:{'x-order-context':portalContext}});
  assert.equal(portalRead.status,403,JSON.stringify(portalRead.body));
  assert.doesNotMatch(JSON.stringify(portalRead.body),/Nota privada S2-A SINTÉTICA/);
  const portalWrite = await http.post(portal,path(),note,{extraHeaders:{'x-order-context':portalContext}});
  assert.equal(portalWrite.status,403,JSON.stringify(portalWrite.body));
  assert.equal(await rowCount(),expectedCount,'el portal no escribe notas internas');
  const independentNote=await http.post(sessions.admin,`/api/v1/tablero/ordenes/${independentOrder.orderId}/notas`,
    {...note,body:'Nota privada independiente S2-A SINTÉTICA'});
  assert.equal(independentNote.status,201,JSON.stringify(independentNote.body));
  for(const [name,actor] of Object.entries(portalActors)){
    const url=`/api/v1/tablero/ordenes/${actor.orderId}/notas`;
    const read=await http.raw(actor.session,{url,headers:{'x-order-context':actor.context}});
    assert.equal(read.status,403,`${name}: ${JSON.stringify(read.body)}`);
    assert.ok(!('items' in read.body),name);
    assert.doesNotMatch(JSON.stringify(read.body),/Nota privada/);
    const before=(await owner.query('SELECT count(*)::int AS n FROM order_notes WHERE laboratory_id=$1 AND order_id=$2',
      [config.labId,actor.orderId])).rows[0].n;
    const denied=await http.post(actor.session,url,note,{extraHeaders:{'x-order-context':actor.context}});
    assert.equal(denied.status,403,`${name}: ${JSON.stringify(denied.body)}`);
    const after=(await owner.query('SELECT count(*)::int AS n FROM order_notes WHERE laboratory_id=$1 AND order_id=$2',
      [config.labId,actor.orderId])).rows[0].n;
    assert.equal(after,before,`${name}: sin escritura`);
  }
});
