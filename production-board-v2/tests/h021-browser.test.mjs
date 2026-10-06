import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {h021Fixture,ids} from './h021-fixtures.mjs';
import {localConfig} from '../apps/api/src/config.js';

// Contrato vigente (005): cada variante dental-v1 exige detalles válidos por esquema. Literales escritos
// aquí, sin helpers del producto; synthetic-v1 sigue exigiendo {}. Un esquema desconocido hace fallar la prueba.
const noColor={guide:'',tone:''},colors=()=>({work:{...noColor},substrate:{...noColor},gum:{...noColor}});
const position=(tooth,support,role,absent=null)=>({tooth,absent,support,role,treatments:[],material:'',component:'',confirmed:false});
const DENTAL={
 'dental-v1/bridge':()=>({variant:'bridge',arch:'lower',colors:colors(),positions:[position(34,'natural','abutment'),position(35,'none','pontic',true)]}),
 'dental-v1/total':()=>({variant:'total',arch:'upper',colors:colors(),positions:[position(11,'none','removable')]}),
 'dental-v1/mixed':()=>({variant:'mixed',arch:'upper',colors:colors(),positions:[position(11,'natural','crown')]}),
};
function detailsFor(schema){if(schema==='synthetic-v1')return {};const make=DENTAL[schema];assert.ok(make,`Esquema de detalles sin fixture: ${schema}`);return make();}

const enabled=process.env.INNOVATECH_H021_TEST==='1';
const origin=enabled?localConfig().origin:'http://127.0.0.1:3002';
const marker='H021-SYNTHETIC-TEXT-NOT-FOR-PROJECTION';
async function json(response,status){const value=await response.json();assert.equal(response.status(),status,JSON.stringify(value));return value;}
function noMoney(value){
 assert.ok(!JSON.stringify(value).includes(marker));
 const forbidden=new Set(['total','totalAmount','price','prices','balance','commercial_discount','confirmed_payments','internal_cost','payment_status','economy','economic']);
 function visit(node,path=[]){
  if(!node||typeof node!=='object')return;
  for(const [key,entry] of Object.entries(node)){
   const next=[...path,key];
   // Only the documented top-level (or list item's) operational work count.
   if(key==='total'&&/^(?:items\.\d+\.)?counts\.total$/.test(next.join('.'))){assert.ok(Number.isInteger(entry)&&entry>=0);continue;}
   assert.ok(!forbidden.has(key),`Unexpected commercial field ${next.join('.')}`);visit(entry,next);
  }
 }
 visit(value);
}
function commercialAccess(value,authorized){assert.deepEqual(value.commercial_access,{authorized,content_status:'not_implemented'});noMoney(value);}

test('H02.1 real PostgreSQL/OIDC and browser: persisted customer authority', {skip:!enabled||process.env.H021_RESTART_VERIFY==='1',timeout:180000},async t=>{
 assert.equal(process.versions.node.split('.')[0],'22');
 const {db,config,users}=await h021Fixture();t.after(()=>db.end());
 const {chromium}=await import('playwright');const browser=await chromium.launch({headless:true});const accounts=[];
 t.after(async()=>{await Promise.all(accounts.map(a=>a.context.close()));await browser.close();});
 const api=p=>origin+'/api/v1'+p;
 async function login(name){const context=await browser.newContext();accounts.push({context});const page=await context.newPage();page.setDefaultTimeout(15000);await page.goto(origin+'/alta-local');await page.getByRole('link',{name:'Iniciar sesión'}).click();assert.equal(new URL(page.url()).port,new URL(config.issuer).port);await page.locator('#username').fill(name);assert.ok(process.env.H021_LOGIN_PASSWORD,'Explicit synthetic login password required');await page.locator('#password').fill(process.env.H021_LOGIN_PASSWORD);await page.locator('#kc-login').click();await page.waitForURL(origin+'/alta-local');const session=await json(await context.request.get(api('/session')),200);return {context,page,session};}
 const a=await login('dentista-a'),b=await login('dentista-b'),r=await login('capturista'),s=await login('sin-vinculo');
 const headers=(actor,ctx,key=randomUUID())=>({Origin:origin,'X-CSRF-Token':actor.session.csrf_token,'Idempotency-Key':key,'X-Order-Context':ctx});
 const get=(actor,path,ctx)=>actor.context.request.get(api(path),{headers:{'X-Order-Context':ctx}});
 const send=(actor,body,key=randomUUID())=>actor.context.request.post(api('/orders'),{headers:headers(actor,body.context_id,key),data:body});
 const catalog=(await json(await get(a,'/alta/catalogo',ids.own),200)).items;
 // Todo el catálogo activo, contrastado por SQL: no se selecciona un subconjunto que admita details:{}.
 const sqlCatalog=(await db.query('SELECT i.id,i.current_version::text AS version,i.category,v.details_schema_version FROM catalog_items i JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version) WHERE i.laboratory_id=$1 AND v.enabled',[config.labId])).rows;
 assert.deepEqual(catalog.map(i=>[i.catalog_item_id,String(i.catalog_item_version),i.category,i.details_schema_version]).sort(),sqlCatalog.map(r=>[r.id,r.version,r.category,r.details_schema_version]).sort());
 for(const schema of ['synthetic-v1',...Object.keys(DENTAL)])assert.ok(catalog.some(i=>i.details_schema_version===schema),`catálogo sin ${schema}`);
 function body(ctx,customer,dentist=ids.dentistA){return {contract_version:'2',context_id:ctx,customer_id:customer,header:{patient_reference:'PACIENTE H021 SINTÉTICO '+randomUUID(),requesting_dentist_id:dentist,instructions:marker,origin_reference:marker},works:catalog.map(item=>({client_work_key:randomUUID(),category:item.category,catalog_item_id:item.catalog_item_id,catalog_item_version:item.catalog_item_version,quantity:'1',unit:item.unit,details_schema_version:item.details_schema_version,details:detailsFor(item.details_schema_version),description:marker,instructions:marker}))};}
 async function form(page,patient){await page.goto(origin+'/alta-local');await page.getByLabel('Cliente y contexto autorizado',{exact:true}).selectOption(ids.receptionA);await page.getByLabel('Paciente (referencia sintética)',{exact:true}).fill(patient);await page.getByLabel('Dentista solicitante',{exact:true}).selectOption(ids.dentistA);await page.getByLabel('Variante sintética del trabajo 1',{exact:true}).selectOption(catalog[0].catalog_item_id);await page.getByLabel('Instrucciones comunes (opcional)',{exact:true}).fill(marker);}
 async function counts(){return (await db.query('SELECT (SELECT count(*) FROM orders)::int AS orders,(SELECT count(*) FROM works)::int AS works,(SELECT count(*) FROM business_events)::int AS events')).rows[0];}
 const key=randomUUID(),command=body(ids.receptionA,ids.clinicA);let receipt,other;

 await t.test('reception persists distinct customer/dentist/author, independent uses own customer',async()=>{
  receipt=await json(await send(r,command,key),201);noMoney(receipt);
  const persistedDetails=(await db.query('SELECT v.details FROM works w JOIN work_versions v ON (v.laboratory_id,v.work_id)=(w.laboratory_id,w.id) WHERE w.laboratory_id=$1 AND w.order_id=$2 ORDER BY w.position',[config.labId,receipt.order_id])).rows.map(x=>x.details);
  assert.deepEqual(persistedDetails,command.works.map(w=>w.details),'details persistidos exactamente por posición');
  const row=(await db.query('SELECT o.customer_id,o.captured_by,o.capture_context_id,h.requesting_dentist_id,h.patient_reference FROM orders o JOIN order_header_versions h ON h.laboratory_id=o.laboratory_id AND h.order_id=o.id AND h.header_revision=o.header_revision WHERE o.id=$1',[receipt.order_id])).rows[0];
  assert.deepEqual(row,{customer_id:ids.clinicA,captured_by:users.reception,capture_context_id:ids.receptionA,requesting_dentist_id:ids.dentistA,patient_reference:command.header.patient_reference});
  const own=await json(await send(a,body(ids.own,ids.independent)),201);assert.equal((await db.query('SELECT customer_id FROM orders WHERE id=$1',[own.order_id])).rows[0].customer_id,ids.independent);commercialAccess(await json(await get(a,'/orders/'+own.order_id,ids.own),200),true);
  other=await json(await send(r,body(ids.receptionB,ids.clinicB,ids.dentistB)),201);
 });
 await t.test('object/context scope, clinic admin, dentist and explicitly related technician',async()=>{
  const admin=await json(await get(s,'/orders/'+receipt.order_id,ids.adminA),200);assert.equal(admin.customer.id,ids.clinicA);commercialAccess(admin,true);
  await json(await get(s,'/orders/'+other.order_id,ids.adminA),404);
  commercialAccess(await json(await get(a,'/orders/'+receipt.order_id,ids.dentistClinicA),200),false);
  await json(await get(a,'/orders/'+receipt.order_id,ids.own),404);await json(await get(b,'/orders/'+receipt.order_id,ids.dentistClinicB),404);
  await db.query('INSERT INTO order_context_orders VALUES($1,$2,$3)',[config.labId,ids.technician,receipt.order_id]);
  commercialAccess(await json(await get(s,'/orders/'+receipt.order_id,ids.technician),200),false);await json(await get(s,'/orders/'+other.order_id,ids.technician),404);
  const list=await json(await get(s,'/orders',ids.adminA),200);assert.ok(list.items.some(o=>o.order_id===receipt.order_id));assert.ok(!list.items.some(o=>o.order_id===other.order_id));noMoney(list);
 });
 await t.test('search and limit-one pagination remain scoped; legacy permissions never expose v2',async()=>{
  const prefix='H021-PAGE-'+randomUUID();const expected=[];
  for(const [ctx,customer,dentist] of [[ids.receptionA,ids.clinicA,ids.dentistA],[ids.receptionA,ids.clinicA,ids.dentistA],[ids.receptionB,ids.clinicB,ids.dentistB]]){
   const input=body(ctx,customer,dentist);input.header.patient_reference=prefix+' '+randomUUID();const saved=await json(await send(r,input),201);if(customer===ids.clinicA)expected.push(saved.order_id);
  }
  const seen=[];let cursor=null;let pages=0;
  do{const query=new URLSearchParams({q:prefix,limit:'1',...(cursor?{cursor}:{})});const page=await json(await get(s,'/orders?'+query,ids.adminA),200);assert.equal(page.items.length,1);assert.equal(page.items[0].customer.id,ids.clinicA);assert.ok(!seen.includes(page.items[0].order_id));seen.push(page.items[0].order_id);noMoney(page);cursor=page.next_cursor;assert.ok(++pages<=2,'Scope applied before pagination');}while(cursor);
  assert.deepEqual(seen.sort(),expected.sort());
  await json(await r.context.request.get(api('/orders/'+receipt.order_id)),404);
  const legacy=await json(await r.context.request.get(api('/orders?q='+encodeURIComponent(prefix))),200);assert.deepEqual(legacy.items,[]);assert.equal(legacy.next_cursor,null);
 });
 await t.test('unrelated customer/dentist/context and browser claims do not write business records',async()=>{
  const before=await counts();
  await json(await send(a,body(ids.dentistClinicA,ids.clinicB)),403);
  await json(await send(a,body(ids.dentistClinicA,ids.clinicA,ids.dentistB)),403);
  await json(await send(a,body(ids.receptionA,ids.clinicA)),403);
  await json(await send(a,{...body(ids.own,ids.independent),role:'lab_admin',captured_by:users.reception}),400);
  await json(await get(a,'/orders/'+receipt.order_id,ids.adminA),403);assert.deepEqual(await counts(),before);
 });
 await t.test('new legacy-shaped command cannot bypass mandatory customer contract',async()=>{
  const before=await counts();const legacy=body(ids.receptionA,ids.clinicA);delete legacy.contract_version;delete legacy.customer_id;delete legacy.context_id;
  const rejected=await json(await r.context.request.post(api('/orders'),{headers:headers(r,ids.receptionA),data:legacy}),400);assert.equal(rejected.code,'CONTRATO_CLIENTE_REQUERIDO');assert.deepEqual(await counts(),before);
  // Removing the context header as well cannot fall back to the historical grants.
  const noHeader=await json(await r.context.request.post(api('/orders'),{headers:{Origin:origin,'X-CSRF-Token':r.session.csrf_token,'Idempotency-Key':randomUUID()},data:legacy}),400);assert.equal(noHeader.code,'CONTRATO_CLIENTE_REQUERIDO');assert.deepEqual(await counts(),before);
 });
 await t.test('four concurrent v2 submissions of one key create exactly one business order',async()=>{
  const input=body(ids.receptionA,ids.clinicA),operation=randomUUID();const responses=await Promise.all(Array.from({length:4},()=>send(r,input,operation)));
  const receipts=await Promise.all(responses.map(response=>json(response,201)));for(const value of receipts){assert.deepEqual(value,receipts[0]);noMoney(value);}
  const persisted=(await db.query('SELECT p.order_id,o.customer_id,(SELECT count(*)::int FROM order_header_versions h WHERE h.laboratory_id=o.laboratory_id AND h.order_id=o.id) AS headers,(SELECT count(*)::int FROM business_events e WHERE e.laboratory_id=o.laboratory_id AND e.order_id=o.id) AS events FROM operations p JOIN orders o ON o.laboratory_id=p.laboratory_id AND o.id=p.order_id WHERE p.laboratory_id=$1 AND p.actor_id=$2 AND p.operation_id=$3',[config.labId,users.reception,operation])).rows;
  assert.deepEqual(persisted,[{order_id:receipts[0].order_id,customer_id:ids.clinicA,headers:1,events:1}]);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM order_header_versions WHERE laboratory_id=$1 AND patient_reference=$2',[config.labId,input.header.patient_reference])).rows[0].n,1);
 });
 await t.test('same key replay/recovery stable; changed customer conflicts, no ownership transfer',async()=>{
  assert.deepEqual(await json(await send(r,command,key),201),receipt);
  assert.deepEqual((await json(await get(r,'/operations/'+key,ids.receptionA),200)).result,receipt);
  await json(await send(r,{...command,customer_id:ids.clinicB,context_id:ids.receptionB},key),409);
  await json(await get(r,'/operations/'+key,ids.receptionB),403);
  assert.equal((await db.query('SELECT customer_id FROM orders WHERE id=$1',[receipt.order_id])).rows[0].customer_id,ids.clinicA);
 });
 await t.test('browser customer selection, real submit and omission notice survive reload',async()=>{
  const patient='PACIENTE H021 NAVEGADOR '+randomUUID();await form(r.page,patient);
  await r.page.getByRole('button',{name:'Enviar orden al laboratorio',exact:true}).click();await r.page.waitForURL(url=>/^\/alta-local\/orders\/[a-f0-9-]+$/.test(url.pathname)&&url.searchParams.get('context')===ids.receptionA);
  await r.page.getByText('Contenido libre no incluido en esta proyección de acceso.',{exact:true}).waitFor();assert.ok(!(await r.page.locator('body').innerText()).includes(marker));
  await r.page.reload();await r.page.getByText(patient,{exact:true}).waitFor();await r.page.getByText('Descripción e instrucciones libres no incluidas en esta proyección de acceso.',{exact:true}).waitFor();
 });
 await t.test('browser lost response after real commit recovers same v2 operation without another POST',async()=>{
  const patient='PACIENTE H021 RESPUESTA PERDIDA '+randomUUID();await form(r.page,patient);
  const storageKey='innovatech.local-order-operation:'+r.session.user_id;let postCount=0,sentKey,persisted,resolveLoss,rejectLoss;
  const lost=new Promise((resolve,reject)=>{resolveLoss=resolve;rejectLoss=reject;});
  await r.page.route('**/api/v1/orders',async route=>{
   if(route.request().method()!=='POST')return route.continue();
   try{postCount++;sentKey=route.request().headers()['idempotency-key'];const reference=await r.page.evaluate(key=>JSON.parse(localStorage.getItem(key)),storageKey);assert.deepEqual(reference,{actor_id:r.session.user_id,operation_id:sentKey,context_id:ids.receptionA});persisted=await json(await route.fetch(),201);await route.abort('failed');resolveLoss();}catch(error){rejectLoss(error);await route.abort('failed').catch(()=>{});}
  });
  try{
   await Promise.all([lost,r.page.getByRole('button',{name:'Enviar orden al laboratorio',exact:true}).click()]);
   await r.page.getByRole('button',{name:'Consultar resultado del envío',exact:true}).waitFor();await r.page.reload();
   const saved=await r.page.evaluate(key=>JSON.parse(localStorage.getItem(key)),storageKey);assert.equal(saved.operation_id,sentKey);assert.equal(saved.context_id,ids.receptionA);
   await r.page.getByRole('button',{name:'Consultar resultado del envío',exact:true}).click();await r.page.getByText(`Envío confirmado. Orden: ${persisted.order_id}. Operación: ${sentKey}.`,{exact:true}).waitFor();
   assert.equal(postCount,1);assert.equal(await r.page.evaluate(key=>localStorage.getItem(key),storageKey),null);
   const recovered=await json(await r.context.request.get(api('/operations/'+sentKey)),200);assert.deepEqual(recovered.result,persisted);noMoney(recovered);
   const rows=(await db.query('SELECT o.id,o.customer_id FROM orders o JOIN operations p ON p.laboratory_id=o.laboratory_id AND p.order_id=o.id WHERE p.laboratory_id=$1 AND p.actor_id=$2 AND p.operation_id=$3',[config.labId,users.reception,sentKey])).rows;assert.deepEqual(rows,[{id:persisted.order_id,customer_id:ids.clinicA}]);
  }finally{await r.page.unroute('**/api/v1/orders');}
 });
 await t.test('persisted revocation with same session; recovery remains minimal without read',async()=>{
  await db.query("DELETE FROM order_context_grants WHERE laboratory_id=$1 AND context_id=$2 AND permission='orders.read'",[config.labId,ids.receptionA]);
  try {
   await json(await get(r,'/orders/'+receipt.order_id,ids.receptionA),403);await json(await get(r,'/orders',ids.receptionA),403);
   noMoney((await json(await get(r,'/operations/'+key,ids.receptionA),200)).result);assert.deepEqual(await json(await send(r,command,key),201),receipt);
   // Browser receives the same current DB revocation, not a mocked session.
   await form(r.page,'PACIENTE H021 ACUSE SIN LECTURA '+randomUUID());const detailRequests=[];const observe=request=>{if(/\/api\/v1\/orders\/[a-f0-9-]+/.test(request.url()))detailRequests.push(request.url());};r.page.on('request',observe);
   try{await r.page.getByRole('button',{name:'Enviar orden al laboratorio',exact:true}).click();await r.page.getByText(/^Envío confirmado\. Orden:/).waitFor();const location=new URL(r.page.url());assert.equal(location.pathname,'/alta-local');assert.equal(location.searchParams.get('context'),ids.receptionA);assert.deepEqual(detailRequests,[]);}finally{r.page.off('request',observe);}
   await db.query("DELETE FROM order_context_grants WHERE laboratory_id=$1 AND context_id=$2 AND permission='orders.create'",[config.labId,ids.receptionA]);
   try{await json(await get(r,'/operations/'+key,ids.receptionA),403);await json(await send(r,command,key),403);}finally{await db.query("INSERT INTO order_context_grants VALUES($1,$2,'orders.create')",[config.labId,ids.receptionA]);}
  }finally{await db.query("INSERT INTO order_context_grants VALUES($1,$2,'orders.read')",[config.labId,ids.receptionA]);}
 });
 await t.test('changed dentist relation never transfers historical order',async()=>{
  await db.query('UPDATE customer_dentists SET active=false WHERE laboratory_id=$1 AND customer_id=$2 AND dentist_id=$3',[config.labId,ids.clinicA,ids.dentistA]);
  try{
   await db.query('INSERT INTO customer_dentists(laboratory_id,customer_id,dentist_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[config.labId,ids.clinicB,ids.dentistA]);
   assert.equal((await db.query('SELECT active FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND dentist_id=$3',[config.labId,ids.clinicB,ids.dentistA])).rows[0].active,true,'Existing fixture relationship must already be active; do not restore an independently revoked relation');
   const movedContext=randomUUID();await db.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id) VALUES($1,$2,$3,'clinic_dentist',$4,$5)",[config.labId,movedContext,users.dentistA,ids.clinicB,ids.dentistA]);
   for(const permission of ['orders.read','orders.create'])await db.query('INSERT INTO order_context_grants VALUES($1,$2,$3)',[config.labId,movedContext,permission]);
   await json(await get(a,'/orders/'+receipt.order_id,ids.dentistClinicA),403);await json(await get(a,'/orders/'+receipt.order_id,movedContext),404);await json(await get(b,'/orders/'+receipt.order_id,ids.dentistClinicB),404);
   const newOrder=await json(await send(a,body(movedContext,ids.clinicB)),201);commercialAccess(await json(await get(a,'/orders/'+newOrder.order_id,movedContext),200),false);
   assert.equal((await db.query('SELECT customer_id FROM orders WHERE id=$1',[newOrder.order_id])).rows[0].customer_id,ids.clinicB);assert.equal((await db.query('SELECT customer_id FROM orders WHERE id=$1',[receipt.order_id])).rows[0].customer_id,ids.clinicA);await json(await get(s,'/orders/'+receipt.order_id,ids.adminA),200);
  }finally{await db.query('UPDATE customer_dentists SET active=true WHERE laboratory_id=$1 AND customer_id=$2 AND dentist_id=$3',[config.labId,ids.clinicA,ids.dentistA]);}
 });
 await t.test('text persisted unchanged, no commercial fixture values or text leakage',async()=>{
  const row=(await db.query('SELECT instructions,origin_reference FROM order_header_versions WHERE order_id=$1',[receipt.order_id])).rows[0];assert.deepEqual(row,{instructions:marker,origin_reference:marker});
  noMoney(await json(await get(r,'/orders/'+receipt.order_id,ids.receptionA),200));
  const works=(await db.query('SELECT v.description,v.instructions FROM work_versions v JOIN works w ON w.laboratory_id=v.laboratory_id AND w.id=v.work_id WHERE w.order_id=$1',[receipt.order_id])).rows;assert.equal(works.length,catalog.length);assert.ok(works.every(w=>w.description===marker&&w.instructions===marker));
 });
 await t.test('database failure during event write rolls back order/works/operation',async()=>{
  const before=await counts(),failedKey=randomUUID();
  await db.query("CREATE FUNCTION h021_test_fail_event() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'H021_SYNTHETIC_FAILURE'; END $$");
  await db.query('CREATE TRIGGER h021_test_fail_event BEFORE INSERT ON business_events FOR EACH ROW EXECUTE FUNCTION h021_test_fail_event()');
  try{await json(await send(r,body(ids.receptionA,ids.clinicA),failedKey),503);assert.deepEqual(await counts(),before);assert.equal((await db.query('SELECT 1 FROM operations WHERE operation_id=$1',[failedKey])).rowCount,0);}finally{await db.query('DROP TRIGGER h021_test_fail_event ON business_events');await db.query('DROP FUNCTION h021_test_fail_event()');}
 });
});

// Run only AFTER an independently recorded stop/start of the application/DB stack.
// This verifies existing identities; it does not claim to restart services itself.
test('H02.1 post-restart verification of existing persisted customer/order', {skip:!enabled||process.env.H021_RESTART_VERIFY!=='1',timeout:60000},async t=>{
 assert.equal(process.versions.node.split('.')[0],'22');
 const {db,config}=await h021Fixture();t.after(()=>db.end());
 const row=(await db.query('SELECT o.id,o.customer_id,o.capture_context_id,h.patient_reference FROM orders o JOIN order_header_versions h ON h.laboratory_id=o.laboratory_id AND h.order_id=o.id AND h.header_revision=o.header_revision WHERE o.laboratory_id=$1 AND o.capture_context_id=$2 ORDER BY o.created_at LIMIT 1',[config.labId,ids.receptionA])).rows[0];assert.ok(row,'Existing pre-restart order required');assert.equal(row.customer_id,ids.clinicA);
 const {chromium}=await import('playwright');const browser=await chromium.launch({headless:true});t.after(()=>browser.close());const context=await browser.newContext();const page=await context.newPage();await page.goto(origin+'/alta-local');await page.getByRole('link',{name:'Iniciar sesión'}).click();await page.locator('#username').fill('capturista');assert.ok(process.env.H021_LOGIN_PASSWORD);await page.locator('#password').fill(process.env.H021_LOGIN_PASSWORD);await page.locator('#kc-login').click();await page.waitForURL(origin+'/alta-local');
 const detail=await json(await context.request.get(origin+'/api/v1/orders/'+row.id,{headers:{'X-Order-Context':ids.receptionA}}),200);assert.equal(detail.order_id,row.id);assert.equal(detail.customer.id,row.customer_id);assert.equal(detail.header.patient_reference,row.patient_reference);noMoney(detail);
 const contexts=await json(await context.request.get(origin+'/api/v1/order-contexts'),200);assert.ok(contexts.items.some(c=>c.context_id===row.capture_context_id&&c.customer.id===row.customer_id));
});
