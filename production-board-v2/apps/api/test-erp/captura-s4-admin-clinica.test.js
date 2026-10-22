import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,config,nuevaApp,cliente,sesion} from './helpers.js';

// Respuesta 27c del cuestionario de Captura (David, 2026-10-22): la administración de la clínica decide, con la casilla
// «Mis dentistas ven los precios» (apagada de fábrica), si sus dentistas y asistentes ven importes. Datos SINTÉTICOS.
let app,http,orden,otra,actores={};
const URL='/api/v1/captura/precios-dentistas';
const leer=(a,ctx=a.context)=>http.raw(a.session,{url:`${URL}?context_id=${ctx}`});
const fijar=(a,visible,expected,extra={})=>http.post(a.session,URL,{context_id:a.context,visible,expected_revision:expected,motivo:'Prueba SINTÉTICA de la casilla',...extra});
const detalle=async(a,orderId)=>(await http.raw(a.session,{url:`/api/v1/orders/${orderId}`,headers:{'x-order-context':a.context}}));
const contextos=async a=>(await http.raw(a.session,{url:'/api/v1/order-contexts'})).body;

before(async()=>{
 const c=await owner.connect();
 try{
  await c.query('BEGIN');
  const fila=(await c.query(`SELECT o.id AS order_id,o.customer_id,h.requesting_dentist_id FROM orders o
   JOIN order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
   JOIN order_admin oa ON(oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id)
   JOIN customers cu ON(cu.laboratory_id,cu.id)=(o.laboratory_id,o.customer_id)
   WHERE o.laboratory_id=$1 AND cu.kind='clinic' AND cu.active AND o.contract_version=2 AND oa.review_status<>'borrador' AND oa.discarded_at IS NULL
   AND EXISTS(SELECT 1 FROM customer_dentists cd WHERE cd.laboratory_id=o.laboratory_id AND cd.customer_id=o.customer_id AND cd.dentist_id=h.requesting_dentist_id AND cd.active)
   ORDER BY o.id LIMIT 1`,[config.labId])).rows[0];
  assert.ok(fila,'orden sintética de una clínica con dentista vinculado');
  orden=fila;
  otra=(await c.query(`SELECT cu.id,(SELECT cd.dentist_id FROM customer_dentists cd WHERE cd.laboratory_id=cu.laboratory_id AND cd.customer_id=cu.id AND cd.active LIMIT 1) AS dentist_id
   FROM customers cu WHERE cu.laboratory_id=$1 AND cu.kind='clinic' AND cu.active AND cu.id<>$2 AND EXISTS(SELECT 1 FROM customer_dentists cd WHERE cd.laboratory_id=cu.laboratory_id AND cd.customer_id=cu.id AND cd.active) ORDER BY cu.id LIMIT 1`,[config.labId,fila.customer_id])).rows[0];
  assert.ok(otra,'segunda clínica sintética');
  for(const [name,kind,customerId,dentistId] of [
   ['admin','clinic_admin',fila.customer_id,null],['staff','clinic_staff',fila.customer_id,null],['dentist','clinic_dentist',fila.customer_id,fila.requesting_dentist_id],
   ['otraAdmin','clinic_admin',otra.id,null],['otraDentist','clinic_dentist',otra.id,otra.dentist_id]]){
   const user=randomUUID(),context=randomUUID();
   await c.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)',[config.labId,user,`S4 ${name} SINTÉTICO`]);
   await c.query('INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id) VALUES($1,$2,$3,$4,$5,$6)',[config.labId,context,user,kind,customerId,dentistId]);
   for(const permission of ['orders.read',...(kind==='clinic_admin'?['orders.create','orders.economy.read']:[])])
    await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,$3)',[config.labId,context,permission]);
   actores[name]={user,context};
  }
  await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 app=await nuevaApp({dispatcher:false});http=cliente(app);
 for(const a of Object.values(actores))a.session=await sesion(a.user);
});
after(async()=>{await app?.close();await owner.end();});

test('27c: apagada de fábrica, solo la administración ve importes; el dentista y el asistente no',async()=>{
 const estado=await leer(actores.admin);
 assert.equal(estado.status,200,JSON.stringify(estado.body));
 assert.deepEqual([estado.body.dentists_see_prices,estado.body.revision],[false,'0'],'sin valor de fábrica: apagada');
 const admin=await detalle(actores.admin,orden.order_id);
 assert.equal(admin.status,200,JSON.stringify(admin.body));
 assert.equal(admin.body.commercial_access.authorized,true,'la administración siempre ve importes');
 for(const name of ['dentist','staff']){
  const r=await detalle(actores[name],orden.order_id);
  if(r.status===200)assert.equal(r.body.commercial_access.authorized,false,`${name} no ve importes con la casilla apagada`);
  else assert.ok([403,404].includes(r.status),`${name}: ${r.status}`);
  const ctx=await contextos(actores[name]);
  assert.ok(!JSON.stringify(ctx).includes('orders.economy.read'),`${name}: sin permiso económico en sus contextos`);
 }
});

test('27c: solo la administración lee y cambia la casilla; dentista y asistente reciben 403',async()=>{
 for(const name of ['dentist','staff']){
  assert.equal((await leer(actores[name])).status,403,`${name} no lee la casilla`);
  assert.equal((await fijar(actores[name],true,'0')).status,403,`${name} no cambia la casilla`);
 }
 assert.equal((await leer(actores.admin,actores.otraAdmin.context)).status,403,'contexto ajeno');
 assert.equal((await fijar(actores.admin,true,'0',{context_id:actores.otraAdmin.context})).status,403,'no cambia la clínica de otro');
 assert.deepEqual((await leer(actores.admin)).body.dentists_see_prices,false);
});

test('27c: al encender la casilla el dentista y el asistente ven importes; otra clínica no cambia; queda bitácora y versión',async()=>{
 const on=await fijar(actores.admin,true,'0');
 assert.equal(on.status,200,JSON.stringify(on.body));
 assert.deepEqual([on.body.dentists_see_prices,on.body.revision],[true,'1']);
 for(const name of ['dentist','staff']){
  const r=await detalle(actores[name],orden.order_id);
  assert.equal(r.status,200,`${name}: ${JSON.stringify(r.body)}`);
  assert.equal(r.body.commercial_access.authorized,true,`${name} ve importes con la casilla encendida`);
  assert.ok(JSON.stringify(await contextos(actores[name])).includes('orders.economy.read'));
 }
 const virtual=(await owner.query("SELECT 1 FROM order_context_grants WHERE laboratory_id=$1 AND context_id=ANY($2) AND permission='orders.economy.read'",[config.labId,[actores.dentist.context,actores.staff.context]])).rowCount;
 assert.equal(virtual,0,'el permiso es virtual: la base nunca lo concede a dentistas ni asistentes');
 const otraClinica=await http.raw(actores.otraDentist.session,{url:'/api/v1/order-contexts'});
 assert.ok(!JSON.stringify(otraClinica.body).includes('orders.economy.read'),'otra clínica sigue apagada');
 assert.equal((await leer(actores.otraAdmin)).body.dentists_see_prices,false);
 const v=(await owner.query('SELECT revision::text,dentists_see_prices,actor_id,context_id FROM customer_price_visibility_versions WHERE laboratory_id=$1 AND customer_id=$2 ORDER BY revision',[config.labId,orden.customer_id])).rows;
 assert.deepEqual(v.map(r=>[r.revision,r.dentists_see_prices]),[['1',true]]);
 assert.equal(v[0].actor_id,actores.admin.user);assert.equal(v[0].context_id,actores.admin.context);
 const bit=(await owner.query("SELECT action,data FROM audit_entries WHERE laboratory_id=$1 AND module='captura' AND entity='precios_dentistas' AND entity_id=$2 ORDER BY id",[config.labId,orden.customer_id])).rows;
 assert.equal(bit.length,1);assert.equal(bit[0].action,'precios_dentistas_encendido');
 await assert.rejects(owner.query('UPDATE customer_price_visibility_versions SET dentists_see_prices=false WHERE laboratory_id=$1',[config.labId]),'la versión es inmutable');
});

test('27c: revisión obsoleta 409; apagar vuelve a ocultar importes y deja segunda versión y bitácora',async()=>{
 const stale=await fijar(actores.admin,false,'0');
 assert.equal(stale.status,409,JSON.stringify(stale.body));
 const off=await fijar(actores.admin,false,'1');
 assert.equal(off.status,200,JSON.stringify(off.body));assert.equal(off.body.revision,'2');
 const r=await detalle(actores.dentist,orden.order_id);
 if(r.status===200)assert.equal(r.body.commercial_access.authorized,false);
 assert.ok(!JSON.stringify(await contextos(actores.dentist)).includes('orders.economy.read'));
 const bit=(await owner.query("SELECT action FROM audit_entries WHERE laboratory_id=$1 AND module='captura' AND entity='precios_dentistas' AND entity_id=$2 ",[config.labId,orden.customer_id])).rows.map(x=>x.action).sort();
 assert.deepEqual(bit,['precios_dentistas_apagado','precios_dentistas_encendido']);
 const sinCuerpo=await http.post(actores.admin.session,URL,{context_id:actores.admin.context,visible:'si',expected_revision:'2'});
 assert.equal(sinCuerpo.status,400);
});

test('27c: los avisos con importes llegan a dentistas y asistentes solo con la casilla encendida',async()=>{
 // Se siembra el aviso directamente (sin las guardas de la operación) para probar solo la regla de lectura.
 const c=await owner.connect();const ids={};
 try{
  await c.query('BEGIN');await c.query("SET LOCAL session_replication_role='replica'");
  const actor=randomUUID(),operation=randomUUID();
  for(const name of ['dentist','staff']){
   const id=randomUUID();ids[name]=id;
   await c.query("INSERT INTO notifications(laboratory_id,id,kind,severity,module,title,body,entity,entity_id,audience_user_id) VALUES($1,$2,'captura.cambio_clinica','info','orden','Cotización actualizada por el laboratorio','Aviso SINTÉTICO','orden',$3,$4)",[config.labId,id,orden.order_id,actores[name].user]);
   await c.query('INSERT INTO capture_change_notice_contexts(laboratory_id,notification_id,order_id,user_id,context_id,actor_id,operation_id,requires_economy) VALUES($1,$2,$3,$4,$5,$6,$7,true)',[config.labId,id,orden.order_id,actores[name].user,actores[name].context,actor,operation]);
  }
  await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 const ve=async name=>{const r=await http.raw(actores[name].session,{url:'/api/v1/avisos?limit=100'});assert.equal(r.status,200,JSON.stringify(r.body));return r.body.items.some(n=>n.id===ids[name]);};
 assert.equal(await ve('dentist'),false,'apagada: el dentista no recibe avisos con importes');
 assert.equal(await ve('staff'),false,'apagada: el asistente no recibe avisos con importes');
 const on=await fijar(actores.admin,true,'2');assert.equal(on.status,200,JSON.stringify(on.body));
 assert.equal(await ve('dentist'),true,'encendida: el dentista recibe el aviso');
 assert.equal(await ve('staff'),true,'encendida: el asistente recibe el aviso');
 const off=await fijar(actores.admin,false,'3');assert.equal(off.status,200,JSON.stringify(off.body));
 assert.equal(await ve('dentist'),false,'apagada de nuevo: deja de verlo');
});

test('27c: la casilla abre la LECTURA de la cotización y el DTO de Captura; cotizar y aceptar siguen cerrados',async()=>{
 const base='/api/v1/captura/ordenes';
 const get=(a,ruta='')=>http.raw(a.session,{url:`${base}/${orden.order_id}${ruta}`,headers:{'x-order-context':a.context}});
 const escribir=async a=>[
  (await http.post(a.session,`${base}/${orden.order_id}/cotizacion`,{context_id:a.context,expected_revision:'1',kind:'guardada',reason:null},{extraHeaders:{'x-order-context':a.context}})).status,
  (await http.post(a.session,`${base}/${orden.order_id}/cotizacion-portal/preview`,{context_id:a.context,expected_revision:'1'},{extraHeaders:{'x-order-context':a.context}})).status];
 for(const name of ['dentist','staff']){
  const cot=await get(actores[name],'/cotizacion');
  assert.equal(cot.status,403,`apagada: ${name} no lee la cotización`);
  assert.equal(cot.body.code??cot.body.error?.code,'NO_AUTORIZADO');
  const dto=await detalle(actores[name],orden.order_id);
  if(dto.status===200)assert.notEqual(dto.body.commercial_access.authorized,true,`apagada: ${name} sin acceso comercial`);
 }
 const on=await fijar(actores.admin,true,'4');assert.equal(on.status,200,JSON.stringify(on.body));
 try{
  // El dentista solo ve las órdenes que solicitó: la sembrada es suya; el asistente sin restricción de alcance ve la de su clínica.
  for(const name of ['dentist','staff']){
   const cot=await get(actores[name],'/cotizacion');
   assert.equal(cot.status,200,`encendida: ${name} lee la cotización: ${JSON.stringify(cot.body)}`);
   // El DTO de /captura/ordenes/:id (commercial_access booleano) lo cubre CA-188 *_casilla de captura-s37-matrices; la orden sembrada es previa a Captura.
   const dto=await detalle(actores[name],orden.order_id);
   assert.equal(dto.status,200,JSON.stringify(dto.body));
   assert.equal(dto.body.commercial_access.authorized,true,`encendida: ${name} DTO con commercial_access`);
   // Cotizar es 403 estricto; la vista previa de la aceptación lee solo órdenes de Captura (la sembrada es previa: 404), y su 403 con casilla
   // encendida lo cubren las matrices CA-188 de captura-s37-matrices y captura-portal-cotizacion.
   const [cotizar,previa]=await escribir(actores[name]);
   assert.equal(cotizar,403,`${name} sigue sin cotizar`);assert.ok([403,404].includes(previa),`${name} sigue sin aceptar: ${previa}`);
  }
  const ajena=await http.raw(actores.otraDentist.session,{url:`${base}/${orden.order_id}/cotizacion`,headers:{'x-order-context':actores.otraDentist.context}});
  assert.ok([403,404].includes(ajena.status),'otra clínica no lee la cotización');
 }finally{
  const off=await fijar(actores.admin,false,'5');assert.equal(off.status,200,JSON.stringify(off.body));
 }
 const cot=await get(actores.dentist,'/cotizacion');
 assert.equal(cot.status,403,'apagada de nuevo: 403');
 assert.ok(!JSON.stringify(cot.body).match(/unit_price|"total"/),'sin importes');
});
