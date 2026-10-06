// Harness adapted for own H02.1 resources; original assertions retained. See audit provenance.
import {test} from 'node:test';
import {localConfig} from '../apps/api/src/config.js';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {writeFile,access,mkdir} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
const require=createRequire(new URL('../package.json',import.meta.url));
const {chromium}=require('playwright');const {Pool}=require('pg');
const review=process.env.APP_PROFILE==='h021-review';
const output=review?'continuacion-20260925':'salida';
// Salida explícita (INNOVATECH_AUDITOR_OUTPUT, ruta absoluta); por defecto la histórica. Nunca se sobrescribe un
// archivo existente: la evidencia de auditorías anteriores no se reemplaza en silencio.
const outDir=process.env.INNOVATECH_AUDITOR_OUTPUT?pathToFileURL(process.env.INNOVATECH_AUDITOR_OUTPUT.replace(/\/?$/,'/')):new URL(`../../docs/auditoria/H02.1/${output}/`,import.meta.url);
const fresh=async name=>{const u=new URL(name,outDir);if(await access(u).then(()=>true,()=>false))throw Error('AUDITOR_OUTPUT_EXISTS: '+fileURLToPath(u));return u;};
// Contrato vigente (005): detalles dentales literales por esquema; synthetic-v1 exige {}.
const noColor={guide:'',tone:''},colors=()=>({work:{...noColor},substrate:{...noColor},gum:{...noColor}});
const position=(tooth,support,role,absent=null)=>({tooth,absent,support,role,treatments:[],material:'',component:'',confirmed:false});
const DENTAL={'dental-v1/bridge':()=>({variant:'bridge',arch:'lower',colors:colors(),positions:[position(34,'natural','abutment'),position(35,'none','pontic',true)]}),
 'dental-v1/total':()=>({variant:'total',arch:'upper',colors:colors(),positions:[position(11,'none','removable')]}),
 'dental-v1/mixed':()=>({variant:'mixed',arch:'upper',colors:colors(),positions:[position(11,'natural','crown')]})};
function detailsFor(schema){if(schema==='synthetic-v1')return {};assert.ok(DENTAL[schema],`Esquema sin fixture: ${schema}`);return DENTAL[schema]();}
const origin=review?'http://127.0.0.1:3004':'http://127.0.0.1:3002',lab='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const marker='AUDIT-H03-SYNTHETIC-DO-NOT-DISCLOSE';
const evidence={runtime:process.version,origin,checks:[]};
const note=(name,data)=>evidence.checks.push({name,...data});
async function result(response,status){const data=await response.json();assert.equal(response.status(),status,JSON.stringify(data));return data;}
function closed(value){assert.equal(JSON.stringify(value).includes(marker),false);}
test('H01/H03 regression on H02.1, derived from snapshot S', {skip:process.env.INNOVATECH_AUDITOR_REGRESSION!=='1',timeout:180000}, async t=>{
 const database=process.env.H021_REGRESSION_DB||'innovatech_alta_local_v2_test_h021_regression';
 if(database!=='innovatech_alta_local_v2_test_h021_regression'&&!/^innovatech_alta_local_v2_test_h021_audit_[a-f0-9]{8}$/.test(database))throw Error('AUDITOR_TEST_DATABASE_NOT_ALLOWED');
 const db=new Pool({host:'127.0.0.1',port:localConfig().db.port,database,user:'innovatech_owner',password:process.env.AUDIT_TEST_DB_PASSWORD});
 const browser=await chromium.launch({headless:true});const contexts=[];
 await mkdir(outDir,{recursive:true});const evidenceFile=await fresh('auditor-integration-evidence.json'),omissionShot=await fresh('auditor-detail-omission.png'),noReadShot=await fresh('auditor-receipt-no-read.png');
 t.after(async()=>{await writeFile(evidenceFile,JSON.stringify(evidence,null,2),{flag:'wx'});await Promise.all(contexts.map(c=>c.close()));await browser.close();await db.end();});
 evidence.postgresql=(await db.query('select version()')).rows[0].version;
 async function login(user){const context=await browser.newContext();contexts.push(context);const page=await context.newPage();page.setDefaultTimeout(20000);await page.goto(origin+'/alta-local');await page.getByRole('link',{name:'Iniciar sesión'}).click();assert.equal(new URL(page.url()).port,new URL(localConfig().issuer).port);await page.locator('#username').fill(user);await page.locator('#password').fill(process.env.AUDIT_TEST_LOGIN_PASSWORD);await page.locator('#kc-login').click();await page.waitForURL(origin+'/alta-local');const session=await result(await context.request.get(origin+'/api/v1/session'),200);return {context,page,session};}
 const a=await login('dentista-a');note('real OIDC login',{user_id:a.session.user_id});
 const request=a.context.request,base=origin+'/api/v1';
 const headers=key=>({'Origin':origin,'X-CSRF-Token':a.session.csrf_token,'Idempotency-Key':key});
 const dentists=await result(await request.get(base+'/alta/solicitantes'),200);const dentist=dentists.items[0].requesting_dentist_id;
 const catalog=await result(await request.get(base+'/alta/catalogo'),200);
 // Criterio original: el alta cubre TODO el catálogo (6 ítems en el snapshot S; hoy 6 más 3 variantes dentales de la 005).
 // Catálogo preparado contrastado de forma independiente por SQL; se conserva la cobertura completa.
 const sqlCatalog=(await db.query('SELECT i.id,i.category,v.details_schema_version FROM catalog_items i JOIN catalog_item_versions v ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version) WHERE i.laboratory_id=$1 AND v.enabled',[lab])).rows;
 assert.deepEqual(catalog.items.map(w=>[w.catalog_item_id,w.category,w.details_schema_version]).sort(),sqlCatalog.map(r=>[r.id,r.category,r.details_schema_version]).sort());
 assert.deepEqual([...new Set(catalog.items.map(w=>w.category))].sort(),['fija','guardas','implante','ortodoncia','removible','servicios']);
 for(const schema of ['synthetic-v1',...Object.keys(DENTAL)])assert.ok(catalog.items.some(w=>w.details_schema_version===schema),`catálogo sin ${schema}`);
 const body={header:{patient_reference:'PACIENTE AUDITORIA H03',requesting_dentist_id:dentist,instructions:marker+' HEADER',origin_reference:marker+' REFERENCE'},works:catalog.items.map((w,i)=>({client_work_key:randomUUID(),category:w.category,catalog_item_id:w.catalog_item_id,catalog_item_version:w.catalog_item_version,quantity:'2',unit:w.unit,description:marker+' DESCRIPTION '+i,instructions:marker+' WORK '+i,details_schema_version:w.details_schema_version,details:detailsFor(w.details_schema_version)}))};
 const expectedItems=body.works.map(w=>w.catalog_item_id);
 const key=randomUUID();let receipt,before;
 const get=path=>request.get(base+path);const send=(k=key,b=body)=>request.post(base+'/orders',{headers:headers(k),data:b});
 async function texts(){return {header:(await db.query('SELECT instructions,origin_reference FROM order_header_versions WHERE laboratory_id=$1 AND order_id=$2',[lab,receipt.order_id])).rows,works:(await db.query('SELECT v.description,v.instructions,v.details FROM works w JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision) WHERE w.laboratory_id=$1 AND w.order_id=$2 ORDER BY w.position',[lab,receipt.order_id])).rows};}
 await t.test('real alta multitrabajo, persisted exact text, detail/recovery/replay preserve content',async()=>{
  receipt=await result(await send(),201);closed(receipt);assert.equal(receipt.works.length,expectedItems.length);assert.deepEqual(receipt.works.map(w=>w.client_work_key),body.works.map(w=>w.client_work_key));
  const stored=(await db.query('SELECT v.catalog_item_id,v.details FROM works w JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision) WHERE w.laboratory_id=$1 AND w.order_id=$2 ORDER BY w.position',[lab,receipt.order_id])).rows;
  assert.deepEqual(stored.map(r=>r.catalog_item_id),expectedItems,'exactamente los trabajos enviados, en orden y sin adicionales');assert.deepEqual(stored.map(r=>r.details),body.works.map(w=>w.details));before=await texts();assert.equal(before.header[0].instructions,body.header.instructions);assert.equal(before.header[0].origin_reference,body.header.origin_reference);assert.deepEqual(before.works.map(w=>[w.description,w.instructions]),body.works.map(w=>[w.description,w.instructions]));
  const detail=await result(await get('/orders/'+receipt.order_id),200);closed(detail);assert.equal(detail.works.length,expectedItems.length);assert.deepEqual(await texts(),before);
  const recovery=await result(await get('/operations/'+key),200);assert.deepEqual(recovery.result,receipt);assert.deepEqual(await texts(),before);
  assert.deepEqual(await result(await send(),201),receipt);assert.deepEqual(await texts(),before);
  assert.equal((await db.query('select count(*)::int AS n from orders')).rows[0].n,1);
  evidence.text_before=before;evidence.text_after=await texts();evidence.receipt=receipt;note('multitrabajo/detail/recovery/replay',{statuses:[201,200,200,201],works:expectedItems.length,catalog_items:expectedItems,orders:1,text_unchanged:true});
 });
 await t.test('browser visibly announces omission, protected text absent',async()=>{
  await a.page.goto(origin+'/alta-local/orders/'+receipt.order_id);
  await a.page.getByText('Contenido libre no incluido en esta proyección de acceso.',{exact:true}).waitFor();
  assert.equal(await a.page.getByText('Descripción e instrucciones libres no incluidas en esta proyección de acceso.',{exact:true}).count(),expectedItems.length);
  assert.ok(!(await a.page.locator('body').innerText()).includes(marker));
  await a.page.screenshot({path:fileURLToPath(omissionShot),fullPage:true});note('browser omission',{visible:true,protected_text_present:false});
 });
 let grants;
 await t.test('persisted read revocation after login denies detail, permits closed receipt/replay',async()=>{
  grants=(await db.query("DELETE FROM user_grants WHERE laboratory_id=$1 AND user_id=$2 AND permission='ordenes.leer' RETURNING *",[lab,a.session.user_id])).rows;assert.ok(grants.length);
  await result(await get('/orders/'+receipt.order_id),403);await result(await get('/orders'),403);
  assert.deepEqual((await result(await get('/operations/'+key),200)).result,receipt);assert.deepEqual(await result(await send(),201),receipt);assert.deepEqual(await texts(),before);
  note('DB read revocation same login',{detail:403,list:403,recovery:200,replay:201});
 });
 await t.test('browser creator without read submits and stays on capture, no detail request',async()=>{
  await a.page.goto(origin+'/alta-local');await a.page.getByLabel('Paciente (referencia sintética)').fill('PACIENTE SYN SIN LECTURA');await a.page.getByLabel('Dentista solicitante',{exact:true}).selectOption(dentist);await a.page.getByLabel('Variante sintética del trabajo 1',{exact:true}).selectOption(catalog.items[0].catalog_item_id);
  const requests=[];a.page.on('request',r=>requests.push(r.url()));const response=a.page.waitForResponse(r=>r.request().method()==='POST'&&r.url()===base+'/orders');await a.page.getByRole('button',{name:'Enviar orden al laboratorio'}).click();await result(await response,201);await a.page.getByText(/Envío confirmado\. Orden:/).waitFor();
  assert.equal(a.page.url(),origin+'/alta-local');assert.equal(requests.some(u=>/\/api\/v1\/orders\/[0-9a-f-]+/.test(u)),false);await a.page.screenshot({path:fileURLToPath(noReadShot),fullPage:true});note('browser create without read',{url:a.page.url(),automatic_detail_requests:0});
 });
 await t.test('stored broad operation result cannot bypass current projection',async()=>{
  const broadKey=randomUUID();const original=(await db.query('SELECT * FROM operations WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3',[lab,a.session.user_id,key])).rows[0];
  const broad={...receipt,operation_id:broadKey,instructions:marker,total:marker,works:receipt.works.map(w=>({...w,details:{nested:[marker]}}))};
  await db.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,requesting_dentist_id,order_id,status,http_status,result) VALUES($1,$2,$3,'enviarOrden',$4,$5,$6,'confirmed',201,$7)",[lab,a.session.user_id,broadKey,original.request_hash,dentist,receipt.order_id,broad]);
  const recovered=await result(await get('/operations/'+broadKey),200);closed(recovered);const replay=await result(await send(broadKey),201);closed(replay);assert.deepEqual(recovered.result,replay);
  assert.deepEqual((await db.query('SELECT result FROM operations WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3',[lab,a.session.user_id,broadKey])).rows[0].result,broad);assert.deepEqual(await texts(),before);
  note('synthetic broad stored receipt',{operation_id:broadKey,recovery:200,replay:201,stored_result_unchanged:true});
 });
 await t.test('persisted creation revocation denies recovery/replay/new creation without fresh login',async()=>{
  await db.query("DELETE FROM user_grants WHERE laboratory_id=$1 AND user_id=$2 AND permission='ordenes.crear'",[lab,a.session.user_id]);
  for(const r of [await get('/operations/'+key),await send(),await send(randomUUID())]){closed(await result(r,403));}assert.deepEqual(await texts(),before);note('DB create revocation same login',{recovery:403,replay:403,new_create:403});
 });
 await t.test('second real OIDC identity cannot inherit first order or receipt',async()=>{
  const b=await login('dentista-b');assert.notEqual(a.session.user_id,b.session.user_id);await result(await b.context.request.get(base+'/orders/'+receipt.order_id),404);await result(await b.context.request.get(base+'/operations/'+key),202);
  const list=await result(await b.context.request.get(base+'/orders'),200);assert.equal(list.items.length,0);note('second OIDC identity',{detail:404,recovery:202,list_count:0});
 });
});
