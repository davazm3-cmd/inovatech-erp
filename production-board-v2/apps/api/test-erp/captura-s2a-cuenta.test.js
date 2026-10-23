import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {owner,config,USERS,nuevaApp,cliente,sesion,capturarOrden,aprobarOrden} from './helpers.js';
import {clinicaNueva,cargoDe,pagar,cancelar,seCobra,atrasar} from './vencidos-comun.js';

let app,http,clinic,independent,actors,internal,finance;
const read=actor=>http.raw(actor.session,{url:'/api/v1/captura/cuenta',headers:{'x-order-context':actor.context}});
before(async()=>{
 const c=await owner.connect();
 try{
  await c.query('BEGIN');
  clinic=(await c.query("SELECT cu.id FROM customers cu WHERE cu.laboratory_id=$1 AND cu.kind='clinic' AND cu.active AND EXISTS(SELECT 1 FROM charges ch WHERE ch.laboratory_id=cu.laboratory_id AND ch.customer_id=cu.id AND ch.kind='orden') ORDER BY cu.id LIMIT 1",[config.labId])).rows[0]?.id;
  independent=(await c.query("SELECT cu.id FROM customers cu WHERE cu.laboratory_id=$1 AND cu.kind='independent_dentist' AND cu.active AND EXISTS(SELECT 1 FROM charges ch WHERE ch.laboratory_id=cu.laboratory_id AND ch.customer_id=cu.id AND ch.kind='orden') ORDER BY cu.id LIMIT 1",[config.labId])).rows[0]?.id;
  assert.ok(clinic&&independent,'cuentas sintéticas con cargos reales de la semilla');
  const dentist=(await c.query('SELECT dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND active LIMIT 1',[config.labId,clinic])).rows[0].dentist_id;
  const independentDentist=(await c.query('SELECT dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND active LIMIT 1',[config.labId,independent])).rows[0].dentist_id;
  actors={};
  for(const [name,kind,customerId,dentistId] of [
   ['admin','clinic_admin',clinic,null],['staff','clinic_staff',clinic,null],
   ['dentist','clinic_dentist',clinic,dentist],['independent','independent_dentist',independent,independentDentist]]){
   const user=randomUUID(),context=randomUUID();
   await c.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)',[config.labId,user,`Cuenta ${name} SINTÉTICO`]);
   await c.query('INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id) VALUES($1,$2,$3,$4,$5,$6)',[config.labId,context,user,kind,customerId,dentistId]);
   for(const permission of ['orders.read',...(['clinic_admin','independent_dentist'].includes(kind)?['orders.economy.read']:[])])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,$3)',[config.labId,context,permission]);
   actors[name]={user,context};
  }
  await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 app=await nuevaApp({dispatcher:false});http=cliente(app);
 for(const actor of Object.values(actors))actor.session=await sesion(actor.user);
 internal=await sesion('admin');
 finance=await sesion('finanzas');
});
after(async()=>{await app?.close();await owner.end();});

async function policy(visibility){
 const current=(await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,clinic])).rows[0];
 const result=await http.post(internal,`/api/v1/captura/clientes/${clinic}/politicas`,{
  who_creates_orders:'ambos',clinic_approves_orders:false,visibility,budget_visibility:'todos',budget_user_id:null,branch_required:false,
  expected_revision:current?.revision??'0',reason:'Prueba de cuenta SINTÉTICA'});
 assert.equal(result.status,200,JSON.stringify(result.body));
}

test('VP07/P11: cuenta contextual para administrador e independiente; política, actor y revocación niegan todo el DTO',async()=>{
 await policy(['ordenes','estado_cuenta']);
 for(const name of ['admin','independent']){
  const r=await read(actors[name]);
  assert.equal(r.status,200,`${name}: ${JSON.stringify(r.body)}`);
  assert.equal(r.body.customer.id,name==='admin'?clinic:independent);
  assert.ok('saldo' in r.body.summary && r.body.orders.length>0&&Array.isArray(r.body.payments));
  const total=r.body.orders.reduce((n,row)=>n+Number(row.saldo),0);
  const nonOrder=(await owner.query("SELECT coalesce(sum(ch.amount-coalesce(ap.paid,0)-coalesce(cr.credited,0)),0)::numeric(14,2)::text AS saldo FROM charges ch LEFT JOIN LATERAL(SELECT sum(amount) AS paid FROM payment_applications WHERE laboratory_id=ch.laboratory_id AND charge_id=ch.id) ap ON true LEFT JOIN LATERAL(SELECT sum(amount) AS credited FROM charge_credits WHERE laboratory_id=ch.laboratory_id AND charge_id=ch.id) cr ON true WHERE ch.laboratory_id=$1 AND ch.customer_id=$2 AND ch.kind<>'orden'",[config.labId,r.body.customer.id])).rows[0];
  assert.equal(Number(r.body.summary.saldo),Number((total+Number(nonOrder.saldo)).toFixed(2)),`${name}: saldo de órdenes y otros cargos`);
  const internalAccount=await http.get(internal,`/api/v1/dentistas/estado-cuenta/clientes/${r.body.customer.id}`);
  assert.equal(internalAccount.status,200);
  assert.equal(r.body.summary.saldo,internalAccount.body.resumen.saldo,`${name}: saldo igual al estado de cuenta interno`);
  assert.equal(r.body.summary.vencido,internalAccount.body.resumen.vencido,`${name}: vencido igual al interno`);
  for(const row of r.body.orders){
   const charges=internalAccount.body.cargos.filter(charge=>charge.orden_folio===row.orden_folio);
   assert.ok(charges.length>0,`${name}: orden con cargo interno`);
   for(const [field,of] of [['importe','monto'],['notas_credito','notas_credito'],['saldo','saldo']])
    assert.equal(Number(row[field]),Number(charges.reduce((sum,charge)=>sum+Number(charge[of]),0).toFixed(2)),`${name}: ${field} de ${row.orden_folio}`);
   assert.equal(Number(row.pagos),Number((Number(row.importe)-Number(row.notas_credito)-Number(row.saldo)).toFixed(2)),`${name}: pagos aplicados`);
  }
 }
 const before=await read(actors.admin),internalBefore=await http.get(internal,`/api/v1/dentistas/estado-cuenta/clientes/${clinic}`);
 const charge=internalBefore.body.cargos.find(row=>row.orden_folio&&Number(row.saldo)>=1);
 assert.ok(charge,'cargo de orden con saldo para nota sintética');
 const financeAccount=await http.get(finance,`/api/v1/finanzas/cuentas/${clinic}`);
 assert.equal(financeAccount.status,200);
 const credit=await http.post(finance,'/api/v1/finanzas/notas-credito',{
  charge_id:charge.id,amount:'1.00',reason:'Nota de cuenta portal SINTÉTICA',expected_account_revision:financeAccount.body.revision});
 assert.equal(credit.status,201,JSON.stringify(credit.body));
 const afterCredit=await read(actors.admin),changed=afterCredit.body.orders.find(row=>row.orden_folio===charge.orden_folio);
 assert.equal(afterCredit.status,200);assert.ok(changed);
 assert.equal(Number(changed.notas_credito),Number((Number(before.body.orders.find(row=>row.orden_folio===charge.orden_folio).notas_credito)+1).toFixed(2)));
 assert.equal(Number(afterCredit.body.summary.saldo),Number((Number(before.body.summary.saldo)-1).toFixed(2)));
 const forged=await http.raw(actors.admin.session,{url:'/api/v1/captura/cuenta',headers:{'x-order-context':actors.independent.context}});
 assert.equal(forged.status,403,'no se puede usar contexto de otra identidad');
 for(const name of ['staff','dentist']){
  const r=await read(actors[name]);assert.equal(r.status,403,name);
  assert.doesNotMatch(JSON.stringify(r.body),/saldo|payments|orders|monto/i);
 }
 await policy(['ordenes']);
 const hidden=await read(actors.admin);assert.equal(hidden.status,403);
 assert.doesNotMatch(JSON.stringify(hidden.body),/saldo|payments|orders|monto/i);
 assert.equal((await read(actors.independent)).status,200,'la política de clínica no alcanza al independiente');
 await policy(['ordenes','estado_cuenta']);
 await owner.query("DELETE FROM order_context_grants WHERE laboratory_id=$1 AND context_id=$2 AND permission='orders.economy.read'",[config.labId,actors.admin.context]);
 assert.equal((await read(actors.admin)).status,403,'revocación económica inmediata');
});

test('VP07/P11: una cancelada con saldo se muestra en revisión, sale de vencido y vuelve al decidir cobrar',async()=>{
 const reception=await sesion('recepcion'),coordination=await sesion('coordinador');
 const customer=await clinicaNueva(http,reception,{etiqueta:'S2-A cuenta',visibilidad:['ordenes','estado_cuenta']});
 const selected=(await owner.query('SELECT dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND active LIMIT 1',
  [config.labId,customer.id])).rows[0];
 assert.ok(selected);
 const user=randomUUID(),context=randomUUID();
 await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)',[config.labId,user,'Cuenta en revisión S2-A SINTÉTICO']);
 await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id) VALUES($1,$2,$3,'clinic_admin',$4)",
  [config.labId,context,user,customer.id]);
 for(const permission of ['orders.read','orders.economy.read'])await owner.query(
  'INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,$3)',[config.labId,context,permission]);
 const current=(await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',
  [config.labId,customer.id])).rows[0];
 const policyResult=await http.post(internal,`/api/v1/captura/clientes/${customer.id}/politicas`,{
  who_creates_orders:'ambos',clinic_approves_orders:false,visibility:['ordenes','estado_cuenta'],budget_visibility:'todos',
  budget_user_id:null,branch_required:false,expected_revision:current?.revision??'0',reason:'Cuenta en revisión SINTÉTICA'});
 assert.equal(policyResult.status,200,JSON.stringify(policyResult.body));
 const portal={session:await sesion(user),context};
 const order=await capturarOrden(http,reception,{customerCode:customer.code,patient:'Cuenta por decidir SINTÉTICA'});
 await aprobarOrden(http,coordination,order.orderId);
 const charge=await cargoDe(order.orderId);assert.ok(charge&&Number(charge.importe)>100);
 await pagar(http,finance,customer.id,charge.id,'100.00');
 await atrasar(charge.id);
 const before=await read(portal);assert.equal(before.status,200,JSON.stringify(before.body));
 const balance=(Number(charge.importe)-100).toFixed(2);
 assert.equal(before.body.summary.vencido,balance);
 const cancelled=await cancelar(http,internal,order.orderId,'Cuenta en revisión SINTÉTICA');
 assert.equal(cancelled.credit_note,null);
 const pending=await read(portal);assert.equal(pending.status,200,JSON.stringify(pending.body));
 const row=pending.body.orders.find(item=>item.order_id===order.orderId);assert.ok(row);
 assert.equal(row.saldo_en_revision,balance);
 assert.equal(pending.body.summary.saldo_en_revision,balance);
 assert.equal(pending.body.summary.saldo,balance);
 assert.equal(pending.body.summary.vencido,'0.00');
 await seCobra(http,finance,customer.id,charge.id,'Decisión de cuenta SINTÉTICA');
 const decided=await read(portal);assert.equal(decided.status,200,JSON.stringify(decided.body));
 assert.equal(decided.body.summary.saldo_en_revision,'0.00');
 assert.equal(decided.body.summary.vencido,balance);
 assert.equal(decided.body.orders.find(item=>item.order_id===order.orderId).saldo_en_revision,'0.00');
});

test('VL05: la cuenta interna conserva su DTO solo para el permiso financiero',async()=>{
 const path=`/api/v1/dentistas/estado-cuenta/clientes/${clinic}`;
 for(const name of ['admin','finanzas','direccion']){
  const account=await http.get(await sesion(name),path);
  assert.equal(account.status,200,`${name}: ${JSON.stringify(account.body)}`);
  assert.ok(account.body.resumen&&Array.isArray(account.body.cargos)&&Array.isArray(account.body.movimientos),name);
  assert.equal(account.body.resumen.saldo,(await http.get(internal,path)).body.resumen.saldo,name);
 }
 for(const name of ['recepcion','tecnico']){
  const denied=await http.get(await sesion(name),path);
  assert.equal(denied.status,403,`${name}: ${JSON.stringify(denied.body)}`);
  assert.ok(!('resumen' in denied.body)&&!('cargos' in denied.body)&&!('movimientos' in denied.body),name);
 }
 await owner.query(`DELETE FROM role_permissions rp USING user_roles ur WHERE rp.laboratory_id=$1
  AND ur.laboratory_id=rp.laboratory_id AND ur.role_id=rp.role_id AND ur.user_id=$2
  AND rp.permission=ANY($3::text[])`,[config.labId,USERS.finanzas,['finanzas.leer','ordenes.economia']]);
 const revoked=await http.get(await sesion('finanzas'),path);
 assert.equal(revoked.status,403,'revocación de finanzas.leer');
 assert.ok(!('resumen' in revoked.body)&&!('cargos' in revoked.body)&&!('movimientos' in revoked.body));
});

// Decisión de David (2026-10-22, pendiente 1): la casilla «Mis dentistas ven los precios» (27c) abre el estado de cuenta de la
// clínica a su personal y dentistas, con la misma política de portal; apagada, vuelven a recibir solo 403.
const casilla=visible=>owner.query(`INSERT INTO customer_price_visibility_versions(laboratory_id,customer_id,revision,dentists_see_prices,context_id,actor_id)
 SELECT $1,$2,COALESCE(MAX(revision),0)+1,$3,$4,$5 FROM customer_price_visibility_versions WHERE laboratory_id=$1 AND customer_id=$2`,
 [config.labId,clinic,visible,actors.admin.context,actors.admin.user]);
test('27c: con la casilla encendida el personal y el dentista de la clínica ven el estado de cuenta; apagada, 403',async()=>{
 await policy(['ordenes','estado_cuenta']);
 try{
  await casilla(true);
  const interna=await http.get(internal,`/api/v1/dentistas/estado-cuenta/clientes/${clinic}`);assert.equal(interna.status,200);
  for(const name of ['staff','dentist']){
   const r=await read(actors[name]);
   assert.equal(r.status,200,`${name}: ${JSON.stringify(r.body)}`);
   assert.equal(r.body.customer.id,clinic);
   assert.equal(r.body.summary.saldo,interna.body.resumen.saldo,`${name}: el mismo saldo de la clínica`);
   assert.ok(r.body.orders.length>0&&Array.isArray(r.body.payments),`${name}: órdenes y pagos de la clínica`);
  }
  await policy(['ordenes']);
  for(const name of ['staff','dentist']){
   const r=await read(actors[name]);assert.equal(r.status,403,`${name}: la política de la clínica también los alcanza`);
   assert.doesNotMatch(JSON.stringify(r.body),/saldo|payments|orders|monto/i);
  }
  await policy(['ordenes','estado_cuenta']);
 }finally{await casilla(false);}
 for(const name of ['staff','dentist'])assert.equal((await read(actors[name])).status,403,`${name}: casilla apagada`);
});
