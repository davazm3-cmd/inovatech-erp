import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {h022Fixture,ids} from './h022-fixtures.mjs';
import {localConfig} from '../apps/api/src/config.js';

const enabled=process.env.H022_TEST==='1';
const restarting=process.env.H022_RESTART_VERIFY==='1';
const permission='payments.manual.record';
const origin=enabled?localConfig().origin:'http://127.0.0.1:3008';
async function json(response,status){const value=await response.json();assert.equal(response.status(),status,JSON.stringify(value));return value;}
function minimal(value){for(const forbidden of ['csrf_token','subject','issuer','patient_reference','password','balance','totalAmount','confirmed_payments'])assert.ok(!JSON.stringify(value).includes('"'+forbidden+'"'),forbidden);}
async function environment(t){
 assert.equal(process.versions.node.split('.')[0],'22');
 const fixture=await h022Fixture();t.after(()=>fixture.db.end());
 const {chromium}=await import('playwright');const browser=await chromium.launch({headless:true});t.after(()=>browser.close());
 const api=path=>origin+'/api/v1'+path;
 async function login(name){const context=await browser.newContext();await context.route('**/*',route=>{const u=new URL(route.request().url());return ['127.0.0.1','localhost'].includes(u.hostname)?route.continue():route.abort('blockedbyclient');});const page=await context.newPage();page.setDefaultTimeout(15000);await page.goto(origin+'/alta-local');await page.getByRole('link',{name:'Iniciar sesión',exact:true}).click();assert.equal(new URL(page.url()).port,new URL(fixture.config.issuer).port);await page.locator('#username').fill(name);assert.ok(process.env.H022_LOGIN_PASSWORD,'Explicit synthetic password required');await page.locator('#password').fill(process.env.H022_LOGIN_PASSWORD);await page.locator('#kc-login').click();await page.waitForURL(origin+'/alta-local');const session=await json(await context.request.get(api('/session')),200);return {context,page,session};}
 const headers=(actor,ctx,key=randomUUID())=>({Origin:origin,'X-CSRF-Token':actor.session.csrf_token,'X-Order-Context':ctx,'Idempotency-Key':key});
 const get=(actor,path,ctx)=>actor.context.request.get(api(path),{headers:{'X-Order-Context':ctx}});
 const change=(actor,ctx,target,body,key=randomUUID())=>actor.context.request.post(api('/manual-payment-grants/'+target),{headers:headers(actor,ctx,key),data:body});
 const command=(enabled,revision)=>({contract_version:'1',permission,enabled,expected_revision:String(revision)});
 return {...fixture,api,login,headers,get,change,command};
}

test('H02.2 real PostgreSQL/OIDC: persisted delegation, scope and coherent history',{skip:!enabled||restarting,timeout:180000},async t=>{
 const e=await environment(t);const {db,config,users,get,change,command}=e;
 const admin=await e.login('sin-vinculo'),reception=await e.login('capturista'),dentist=await e.login('dentista-a');
 const detail=async target=>json(await get(admin,'/manual-payment-grants/'+target,ids.labAdmin),200);
 const current=value=>value.current??value.item??value;
 const beforeBusiness=(await db.query('SELECT (SELECT count(*) FROM orders)::int AS orders,(SELECT count(*) FROM works)::int AS works,(SELECT count(*) FROM business_events)::int AS events,(SELECT count(*) FROM customers)::int AS customers')).rows[0];
 let initial,first,operation,latest;
 await t.test('authorized administrator lists only manageable internal contexts and no clinical/economic payload',async()=>{
  const list=await json(await get(admin,'/manual-payment-grants',ids.labAdmin),200);minimal(list);assert.equal(list.permission,permission);assert.equal(list.payment_execution,'not_implemented');
  assert.ok(list.items.some(x=>x.context_id===ids.receptionA));assert.ok(list.items.some(x=>x.context_id===ids.technician));assert.ok(!list.items.some(x=>[ids.own,ids.adminA,ids.dentistClinicA].includes(x.context_id)));
  initial=current(await detail(ids.receptionA));assert.equal(initial.user_id,users.reception);assert.equal(initial.enabled,false);assert.equal(initial.scope.customer_id,ids.clinicA);
 });
 await t.test('reception and clinic administrator cannot delegate; external and manipulated requests rejected unchanged',async()=>{
  await json(await get(reception,'/manual-payment-grants',ids.receptionA),403);await json(await get(admin,'/manual-payment-grants',ids.adminA),403);
  await json(await change(reception,ids.receptionA,ids.receptionA,command(true,initial.revision)),403);
  await json(await change(admin,ids.adminA,ids.receptionA,command(true,initial.revision)),403);
  await json(await change(dentist,ids.labAdmin,ids.receptionA,command(true,initial.revision)),403);
  for(const target of [ids.own,ids.adminA,ids.dentistClinicA,randomUUID()]){const response=await change(admin,ids.labAdmin,target,command(true,'0'));assert.ok([403,404].includes(response.status()));}
  for(const alteration of [{permission:'payments.manual.delegate'},{role:'lab_admin'},{actor_id:users.dentistA},{laboratory_id:randomUUID()},{scope:{customer_id:ids.clinicB}}])await json(await change(admin,ids.labAdmin,ids.receptionA,{...command(true,initial.revision),...alteration}),400);
  assert.deepEqual(current(await detail(ids.receptionA)),initial);assert.equal((await db.query('SELECT count(*)::int n FROM manual_payment_grant_events')).rows[0].n,0);
 });
 await t.test('grant and same-key concurrent retries yield one effective event with real authenticated actor',async()=>{
  operation=randomUUID();const responses=await Promise.all(Array.from({length:3},()=>change(admin,ids.labAdmin,ids.receptionA,command(true,initial.revision),operation)));
  first=await json(responses[0],200);for(const response of responses.slice(1))assert.deepEqual((await json(response,200)).operation,first.operation);
  assert.equal(first.operation.changed,true);assert.equal(first.current.enabled,true);assert.equal(first.operation.operation_id,operation);
  const events=(await db.query('SELECT actor_id,target_context_id,before_enabled,after_enabled FROM manual_payment_grant_events WHERE operation_id=$1',[operation])).rows;assert.deepEqual(events,[{actor_id:users.staff,target_context_id:ids.receptionA,before_enabled:false,after_enabled:true}]);
  assert.equal((await db.query('SELECT count(*)::int n FROM order_context_grants WHERE context_id=$1 AND permission=$2',[ids.receptionA,permission])).rows[0].n,1);
  const visible=await json(await reception.context.request.get(e.api('/order-contexts')),200);assert.ok(visible.items.find(x=>x.context_id===ids.receptionA).permissions.includes(permission));assert.ok(!visible.items.find(x=>x.context_id===ids.receptionB).permissions.includes(permission));
  const history=await detail(ids.receptionA);assert.ok(history.history.some(x=>x.actor_id===users.staff&&x.operation_id===operation));minimal(history);
 });
 await t.test('already enabled no-op produces a receipt without duplicate grant or effective-change event',async()=>{
  const before=(await db.query('SELECT count(*)::int n FROM manual_payment_grant_events WHERE target_context_id=$1',[ids.receptionA])).rows[0].n;
  const noop=await json(await change(admin,ids.labAdmin,ids.receptionA,command(true,first.current.revision)),200);assert.equal(noop.operation.changed,false);assert.equal(noop.current.revision,first.current.revision);
  assert.equal((await db.query('SELECT count(*)::int n FROM manual_payment_grant_events WHERE target_context_id=$1',[ids.receptionA])).rows[0].n,before);
 });
 await t.test('same key changed payload conflicts; stale revisions and concurrent changes cannot overwrite silently',async()=>{
  await json(await change(admin,ids.labAdmin,ids.receptionA,command(false,initial.revision),operation),409);
  await json(await change(admin,ids.labAdmin,ids.receptionA,command(false,initial.revision)),409);
  const responses=await Promise.all([change(admin,ids.labAdmin,ids.receptionA,command(false,first.current.revision)),change(admin,ids.labAdmin,ids.receptionA,command(false,first.current.revision))]);
  assert.deepEqual(responses.map(x=>x.status()).sort(),[200,409]);latest=current(await detail(ids.receptionA));assert.equal(latest.enabled,false);
  const visible=await json(await reception.context.request.get(e.api('/order-contexts')),200);assert.ok(!visible.items.find(x=>x.context_id===ids.receptionA).permissions.includes(permission));
 });
 await t.test('recovery reports historical result separately from current grant after revocation',async()=>{
  const recovered=await json(await get(admin,'/manual-payment-grant-operations/'+operation,ids.labAdmin),200);assert.equal(recovered.status,'confirmed');assert.deepEqual(recovered.operation,first.operation);assert.equal(recovered.operation.after,true);assert.equal(recovered.current.enabled,false);
  const replay=await json(await change(admin,ids.labAdmin,ids.receptionA,command(true,initial.revision),operation),200);assert.equal(replay.operation.after,true);assert.equal(replay.current.enabled,false);
  await json(await get(reception,'/manual-payment-grant-operations/'+operation,ids.receptionA),403);
 });
 await t.test('database event failure rolls back both grant and operation result',async()=>{
  const failed=randomUUID(),before=current(await detail(ids.receptionA));const count=(await db.query('SELECT count(*)::int n FROM manual_payment_grant_events')).rows[0].n;
  await db.query("CREATE FUNCTION h022_fail_event() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'H022_SYNTHETIC_FAILURE'; END $$");await db.query('CREATE TRIGGER h022_fail_event BEFORE INSERT ON manual_payment_grant_events FOR EACH ROW EXECUTE FUNCTION h022_fail_event()');
  try{await json(await change(admin,ids.labAdmin,ids.receptionA,command(true,before.revision),failed),503);assert.deepEqual(current(await detail(ids.receptionA)),before);assert.equal((await db.query('SELECT count(*)::int n FROM manual_payment_grant_events')).rows[0].n,count);assert.equal((await db.query('SELECT 1 FROM manual_payment_grant_operations WHERE operation_id=$1',[failed])).rowCount,0);}finally{await db.query('DROP TRIGGER h022_fail_event ON manual_payment_grant_events');await db.query('DROP FUNCTION h022_fail_event()');}
 });
 await t.test('technician grant never grants economic or administrative capabilities; clinic dentist excluded',async()=>{
  const technician=current(await detail(ids.technician));await json(await change(admin,ids.labAdmin,ids.technician,command(true,technician.revision)),200);
  const contexts=await json(await admin.context.request.get(e.api('/order-contexts')),200);const tech=contexts.items.find(x=>x.context_id===ids.technician);assert.ok(tech.permissions.includes(permission));assert.ok(!tech.permissions.includes('orders.economy.read'));assert.ok(!tech.permissions.includes('payments.manual.delegate'));
  await json(await get(admin,'/manual-payment-grants',ids.technician),403);
  const external=await json(await dentist.context.request.get(e.api('/order-contexts')),200);assert.ok(!external.items.find(x=>x.context_id===ids.dentistClinicA).permissions.includes(permission));assert.ok(!external.items.find(x=>x.context_id===ids.dentistClinicA).permissions.includes('orders.economy.read'));
 });
 await t.test('persisted administrator revocation affects the next request of the existing session',async()=>{
  await db.query('DELETE FROM order_context_grants WHERE laboratory_id=$1 AND context_id=$2 AND permission=$3',[config.labId,ids.labAdmin,'payments.manual.delegate']);
  try{await json(await get(admin,'/manual-payment-grants',ids.labAdmin),403);await json(await get(admin,'/manual-payment-grants/'+ids.receptionA,ids.labAdmin),403);await json(await change(admin,ids.labAdmin,ids.receptionA,command(true,latest.revision)),403);await json(await get(admin,'/manual-payment-grant-operations/'+operation,ids.labAdmin),403);}finally{await db.query('INSERT INTO order_context_grants VALUES($1,$2,$3)',[config.labId,ids.labAdmin,'payments.manual.delegate']);}
 });
 await t.test('no orders, work, customer or production events changed by administration',async()=>{
  assert.deepEqual((await db.query('SELECT (SELECT count(*) FROM orders)::int AS orders,(SELECT count(*) FROM works)::int AS works,(SELECT count(*) FROM business_events)::int AS events,(SELECT count(*) FROM customers)::int AS customers')).rows[0],beforeBusiness);
 });
});

test('H02.2 after recorded service restart: current revocation, grant, history and replay survive',{skip:!enabled||!restarting,timeout:60000},async t=>{
 const e=await environment(t);const actor=await e.login('sin-vinculo');
 const detail=await json(await e.get(actor,'/manual-payment-grants/'+ids.receptionA,ids.labAdmin),200);const current=detail.current??detail.item??detail;assert.equal(current.enabled,false);
 const technician=await json(await e.get(actor,'/manual-payment-grants/'+ids.technician,ids.labAdmin),200);assert.equal((technician.current??technician.item??technician).enabled,true);
 const original=(await e.db.query('SELECT operation_id,result FROM manual_payment_grant_operations WHERE target_context_id=$1 ORDER BY created_at LIMIT 1',[ids.receptionA])).rows[0];assert.ok(original);
 const recovery=await json(await e.get(actor,'/manual-payment-grant-operations/'+original.operation_id,ids.labAdmin),200);assert.equal(recovery.current.enabled,false);assert.equal(recovery.operation.after,true);
 assert.ok(detail.history.length>=2);
 const before=(await e.db.query('SELECT count(*)::int n FROM manual_payment_grant_events')).rows[0].n;
 const replay=await json(await e.change(actor,ids.labAdmin,ids.receptionA,e.command(true,'0'),original.operation_id),200);
 assert.deepEqual(replay.operation,recovery.operation);assert.equal(replay.current.enabled,false);
 assert.equal((await e.db.query('SELECT count(*)::int n FROM manual_payment_grant_events')).rows[0].n,before);
});

test('H02.2 browser: confirmation, cancellation, pending response, persisted result and live denial',{skip:!enabled||restarting,timeout:180000},async t=>{
 const e=await environment(t);const actor=await e.login('sin-vinculo');const {page}=actor;
 await page.goto(origin+'/');
 await page.getByRole('button',{name:'Configuración',exact:true}).click();
 await page.getByRole('complementary').filter({has:page.getByPlaceholder('Buscar configuración…')}).getByRole('button',{name:'Usuarios, roles y permisos',exact:true}).click();
 const section=page.getByRole('region',{name:'Concesión de pagos manuales'});
 await section.getByLabel('Contexto administrativo',{exact:true}).selectOption(ids.labAdmin);
 const row=section.getByTestId('manual-grant-'+ids.receptionA);
 await row.getByRole('button',{name:'Conceder facultad',exact:true}).waitFor();
 const eventCount=async()=>Number((await e.db.query('SELECT count(*)::int n FROM manual_payment_grant_events WHERE target_context_id=$1',[ids.receptionA])).rows[0].n);
 const initial=await eventCount();
 await t.test('explicit identity/action/scope confirmation; cancellation writes nothing',async()=>{
  await row.getByRole('button',{name:'Conceder facultad',exact:true}).click();const dialog=page.getByRole('dialog',{name:'Confirmar cambio de concesión'});await dialog.waitFor();
  assert.ok((await dialog.innerText()).includes('Capturista SINTÉTICO'));assert.ok((await dialog.innerText()).includes(permission));
  await dialog.getByRole('button',{name:'Cancelar',exact:true}).click();await dialog.waitFor({state:'hidden'});assert.equal(await eventCount(),initial);
 });
 await t.test('lost response after actual commit has no false success; recovery reads persisted current state',async()=>{
  let sentKey,posts=0,resolveLost,rejectLost,release,arrived;const gate=new Promise(resolve=>{release=resolve;});const incoming=new Promise(resolve=>{arrived=resolve;});const lost=new Promise((resolve,reject)=>{resolveLost=resolve;rejectLost=reject;});
  await page.route('**/api/v1/manual-payment-grants/'+ids.receptionA,async route=>{
   if(route.request().method()!=='POST')return route.continue();
   try{posts++;sentKey=route.request().headers()['idempotency-key'];arrived();await gate;await json(await route.fetch(),200);await route.abort('failed');resolveLost();}catch(error){rejectLost(error);await route.abort('failed').catch(()=>{});}
  });
  try{
   await row.getByRole('button',{name:'Conceder facultad',exact:true}).click();await Promise.all([incoming,page.getByRole('dialog').getByRole('button',{name:'Confirmar cambio',exact:true}).click()]);
   await section.getByText('Consultando o confirmando con el servidor…',{exact:true}).waitFor();assert.equal(await row.getByRole('button',{name:'Conceder facultad',exact:true}).isDisabled(),true);assert.equal(await eventCount(),initial);assert.ok(!(await section.innerText()).includes(`Operación ${sentKey} confirmada.`));release();await lost;
   await section.getByRole('button',{name:'Consultar operación pendiente',exact:true}).waitFor();assert.ok(!(await section.innerText()).includes(`Operación ${sentKey} confirmada.`));assert.equal(await eventCount(),initial+1);
   await section.getByRole('button',{name:'Consultar operación pendiente',exact:true}).click();await row.getByRole('button',{name:'Retirar facultad',exact:true}).waitFor();assert.equal(posts,1);
   const current=await json(await e.get(actor,'/manual-payment-grants/'+ids.receptionA,ids.labAdmin),200);assert.equal((current.current??current.item??current).enabled,true);
  }finally{release();await page.unroute('**/api/v1/manual-payment-grants/'+ids.receptionA);}
 });
 await t.test('revocation persists through consultation and administrator privilege withdrawal denies open screen',async()=>{
  await row.getByRole('button',{name:'Retirar facultad',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'Confirmar cambio',exact:true}).click();await row.getByRole('button',{name:'Conceder facultad',exact:true}).waitFor();
  await row.getByRole('button',{name:'Consultar estado e historial',exact:true}).click();
  const current=await json(await e.get(actor,'/manual-payment-grants/'+ids.receptionA,ids.labAdmin),200);assert.equal((current.current??current.item??current).enabled,false);
  await e.db.query('DELETE FROM order_context_grants WHERE laboratory_id=$1 AND context_id=$2 AND permission=$3',[e.config.labId,ids.labAdmin,'payments.manual.delegate']);
  try{const before=await eventCount();await row.getByRole('button',{name:'Conceder facultad',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'Confirmar cambio',exact:true}).click();await section.getByRole('alert').waitFor();assert.equal(await eventCount(),before);}finally{await e.db.query('INSERT INTO order_context_grants VALUES($1,$2,$3)',[e.config.labId,ids.labAdmin,'payments.manual.delegate']);}
 });
});

// SQL through the real restricted runtime role. Not an HTTP/OIDC integration claim.
test('H02.2 runtime privileges: delegation and history are not mutable by runtime SQL',{skip:!enabled||restarting,timeout:30000},async t=>{
 const {db,config}=await h022Fixture();t.after(()=>db.end());const {default:pg}=await import('pg');const runtime=new pg.Pool(config.db);t.after(()=>runtime.end());
 const before=(await db.query('SELECT context_id,permission FROM order_context_grants ORDER BY context_id,permission')).rows;
 async function denied(sql,args,code){const c=await runtime.connect();try{await c.query('BEGIN');await assert.rejects(c.query(sql,args),error=>error.code===code);}finally{await c.query('ROLLBACK');c.release();}}
 await denied('INSERT INTO order_context_grants VALUES($1,$2,$3)',[config.labId,ids.receptionA,'payments.manual.delegate'],'P0001');
 await denied('INSERT INTO order_context_grants VALUES($1,$2,$3)',[config.labId,ids.receptionA,'orders.economy.read'],'P0001');
 await denied('INSERT INTO order_context_grants VALUES($1,$2,$3)',[config.labId,ids.dentistClinicA,permission],'P0001');
 await denied('DELETE FROM order_context_grants WHERE laboratory_id=$1 AND context_id=$2 AND permission=$3',[config.labId,ids.labAdmin,'payments.manual.delegate'],'P0001');
 const event=(await db.query('SELECT operation_id FROM manual_payment_grant_events LIMIT 1')).rows[0];assert.ok(event,'Persisted prior H022 effective event required');
 await denied('UPDATE manual_payment_grant_events SET occurred_at=now() WHERE operation_id=$1',[event.operation_id],'42501');
 await denied('DELETE FROM manual_payment_grant_events WHERE operation_id=$1',[event.operation_id],'42501');
 assert.deepEqual((await db.query('SELECT context_id,permission FROM order_context_grants ORDER BY context_id,permission')).rows,before);
});

test('H02.2 grants preserve existing H02.1 business records byte-for-byte',{skip:!enabled||process.env.H022_EXISTING_ORDERS!=='1',timeout:60000},async t=>{
 const e=await environment(t);const actor=await e.login('sin-vinculo');
 const tables=['orders','works','order_header_versions','work_versions','work_assignments','business_events','customers','customer_dentists','order_contexts'];
 const snapshot=async()=>Object.fromEntries(await Promise.all(tables.map(async table=>[table,(await e.db.query(`SELECT row_to_json(t)::text AS value FROM ${table} t ORDER BY row_to_json(t)::text`)).rows])));
 const before=await snapshot();assert.ok(before.orders.length,'Run H02.1 against this own synthetic DB first');
 const current=await json(await e.get(actor,'/manual-payment-grants/'+ids.receptionA,ids.labAdmin),200);
 const changed=await json(await e.change(actor,ids.labAdmin,ids.receptionA,e.command(!current.enabled,current.revision)),200);
 await json(await e.change(actor,ids.labAdmin,ids.receptionA,e.command(current.enabled,changed.current.revision)),200);
 assert.deepEqual(await snapshot(),before);
});
