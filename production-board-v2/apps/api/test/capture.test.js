import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createApp} from '../src/app.js';
import {localConfig,ownerDb} from '../src/config.js';
import {digest,secret} from '../src/security.js';
const config=localConfig();
const owner=new pg.Pool(ownerDb(config));
let app,auth,body,user,grantIds=[],armed=false;
const headers=()=>({cookie:`innovatech_session=${auth.token}`,origin:config.origin,'x-csrf-token':auth.csrf});
const send=(key,payload=body)=>app.inject({method:'POST',url:'/api/v1/orders',headers:{...headers(),'idempotency-key':key},payload});
const counts=async()=>Object.fromEntries(await Promise.all(['orders','works','order_header_versions','work_versions','work_assignments','business_events','operations'].map(async t=>[t,Number((await owner.query(`SELECT count(*) FROM ${t}`)).rows[0].count)])));
before(async()=>{
 app=await createApp(config,{afterWork:async({index})=>{if(armed&&index===0) throw new Error('Synthetic failure after first work');}});
 const dentist=(await owner.query('SELECT id FROM dentists ORDER BY id LIMIT 1')).rows[0].id;
 user=randomUUID();
 await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)',[config.labId,user,'USUARIO API SINTÉTICO']);
 await owner.query('INSERT INTO user_dentist_links VALUES($1,$2,$3)',[config.labId,user,dentist]);
 for(const permission of ['ordenes.crear','ordenes.leer']) {
  const id=randomUUID();grantIds.push(id);
  await owner.query("INSERT INTO user_grants VALUES($1,$2,$3,$4,'solicitante_vinculado',null)",[id,config.labId,user,permission]);
 }
 auth={token:secret(),csrf:secret()};
 await owner.query("INSERT INTO sessions(token_hash,laboratory_id,user_id,csrf_token,expires_at) VALUES($1,$2,$3,$4,now()+interval '1 hour')",[digest(auth.token),config.labId,user,auth.csrf]);
 const catalog=(await app.inject({url:'/api/v1/alta/catalogo',headers:headers()})).json().items.filter(w=>w.details_schema_version==='synthetic-v1');
 assert.equal(catalog.length,6);
 body={header:{patient_reference:'PACIENTE SINTÉTICO API',requesting_dentist_id:dentist,origin_channel:'ensayo'},
 works:catalog.map(w=>({client_work_key:randomUUID(),category:w.category,catalog_item_id:w.catalog_item_id,catalog_item_version:w.catalog_item_version,quantity:'2',unit:w.unit,details_schema_version:w.details_schema_version,details:{}}))};
});
after(async()=>{await app?.close();await owner.end();});
test('OIDC niega callback sin estado/cookie, estado alterado y replay',async()=>{
 assert.equal((await app.inject({url:'/auth/callback?code=falso&state=falso'})).statusCode,400);
 const login=await app.inject({url:'/auth/login'});assert.equal(login.statusCode,302);
 const url=new URL(login.headers.location);assert.equal(url.searchParams.get('code_challenge_method'),'S256');assert.ok(url.searchParams.get('nonce'));
 const cookie=login.headers['set-cookie'].split(';')[0];
 assert.equal((await app.inject({url:'/auth/callback?code=falso&state=alterado',headers:{cookie}})).statusCode,400);
 assert.equal((await app.inject({url:'/auth/callback?code=falso&state='+url.searchParams.get('state'),headers:{cookie}})).statusCode,400);
});
// O-3: el callback rechazado sigue siendo 400 y sin sesión; en una navegación se presenta la página de recuperación
// (fija, sin valores del intento, acción explícita a /auth/login) y fuera de navegación se conserva el JSON.
test('OIDC callback rechazado: página de recuperación en navegación, JSON fuera de ella, sin sesión ni reutilización',async()=>{
 const nav={accept:'text/html,application/xhtml+xml','sec-fetch-mode':'navigate'};
 const sessions=async()=>(await owner.query('SELECT count(*)::int n FROM sessions')).rows[0].n;const before=await sessions();
 const json=await app.inject({url:'/auth/callback?code=falso-json&state=falso-json'});
 assert.deepEqual([json.statusCode,json.json().code],[400,'OIDC_INVALIDO']);
 const page=async res=>{
  assert.equal(res.statusCode,400);assert.match(res.headers['content-type'],/^text\/html/);
  assert.match(res.headers['content-security-policy'],/default-src 'none'/);assert.equal(res.headers['cache-control'],'no-store');
  assert.ok(res.body.includes('<a href="/auth/login">Iniciar sesión de nuevo</a>'));assert.ok(!/<script|http-equiv="refresh"/i.test(res.body),'sin redirección automática');
  for(const f of ['falso-nav','alterado-nav','code=','state=','OIDC_INVALIDO']) assert.ok(!res.body.includes(f),`sin «${f}»`);
  assert.ok(!String(res.headers['set-cookie']||'').includes('innovatech_session='),'no se emite sesión');
 };
 await page(await app.inject({url:'/auth/callback?code=falso-nav&state=falso-nav',headers:nav}));
 const login=await app.inject({url:'/auth/login'});const cookie=login.headers['set-cookie'].split(';')[0];
 const state=new URL(login.headers.location).searchParams.get('state');
 await page(await app.inject({url:'/auth/callback?code=falso-nav&state=alterado-nav',headers:{...nav,cookie}}));
 // El intento quedó consumido por el callback fallido: el mismo navegador con el estado correcto también se rechaza.
 await page(await app.inject({url:`/auth/callback?code=falso-nav&state=${state}`,headers:{...nav,cookie}}));
 assert.equal(await sessions(),before,'ningún callback rechazado crea sesión');
});
test('creación no exige lectura/revisión, seis trabajos atómicos y consulta tras reiniciar API',async()=>{
 await owner.query('DELETE FROM user_grants WHERE id=$1',[grantIds[1]]);
 const result=await send(randomUUID());assert.equal(result.statusCode,201,result.body);
 const id=result.json().order_id;
 assert.equal((await app.inject({url:'/api/v1/orders/'+id,headers:headers()})).statusCode,403);
 await owner.query("INSERT INTO user_grants VALUES($1,$2,$3,'ordenes.leer','solicitante_vinculado',null)",[grantIds[1],config.labId,user]);
 await app.close();app=await createApp(config,{afterWork:async({index})=>{if(armed&&index===0)throw new Error('Synthetic failure');}});
 const read=await app.inject({url:'/api/v1/orders/'+id,headers:headers()});assert.equal(read.statusCode,200,read.body);
 assert.equal(read.json().works.length,6);assert.equal(read.json().header.requesting_dentist_id,body.header.requesting_dentist_id);
 assert.equal(read.json().captured_by,user);assert.ok(read.json().works.every(w=>w.execution===null));
});
test('fallo intermedio revierte cabecera/trabajos/evento/acuse; misma clave permite reintentar',async()=>{
 const before=await counts(),key=randomUUID();armed=true;
 const failed=await send(key);armed=false;assert.equal(failed.statusCode,503);
 assert.deepEqual(await counts(),before);
 assert.equal((await app.inject({url:'/api/v1/operations/'+key,headers:headers()})).statusCode,202);
 assert.equal((await send(key)).statusCode,201);
});
test('solicitudes concurrentes misma clave confirman una sola orden; payload diferente rechaza',async()=>{
 const before=await counts(),key=randomUUID();
 const responses=await Promise.all(Array.from({length:8},()=>send(key)));
 for(const r of responses) assert.equal(r.statusCode,201,r.body);
 assert.equal(new Set(responses.map(r=>r.json().order_id)).size,1);
 const now=await counts();assert.equal(now.orders-before.orders,1);assert.equal(now.works-before.works,6);
 assert.equal((await send(key,{...body,header:{...body.header,patient_reference:'OTRO SINTÉTICO'}})).statusCode,409);
 const recovered=await app.inject({url:'/api/v1/operations/'+key,headers:headers()});
 assert.deepEqual(recovered.json().result,responses[0].json());
});
test('rechazo terminal no escribe negocio y su reintento devuelve mismo rechazo',async()=>{
 const before=await counts(),key=randomUUID(),invalid=structuredClone(body);invalid.works[1].category='fija';
 if(body.works[1].category==='fija')invalid.works[1].category='guardas';
 const result=await send(key,invalid);assert.equal(result.statusCode,422,result.body);
 const now=await counts();assert.equal(now.orders,before.orders);assert.equal(now.works,before.works);assert.equal(now.operations,before.operations+1);
 assert.deepEqual((await send(key,invalid)).json(),result.json());
});
test('identidades manipuladas, fecha inválida, permisos revocados y replay están protegidos',async()=>{
 const id=randomUUID();assert.equal((await send(id)).statusCode,201);
 assert.equal((await send(randomUUID(),{...body,captured_by:user})).statusCode,400);
 assert.equal((await send(randomUUID(),{...body,header:{...body.header,requested_due_date:'2026-02-30'}})).statusCode,400);
 await owner.query('DELETE FROM user_grants WHERE id=$1',[grantIds[0]]);
 assert.equal((await send(id)).statusCode,403);
 assert.equal((await app.inject({url:'/api/v1/operations/'+id,headers:headers()})).statusCode,403);
 await owner.query("INSERT INTO user_grants VALUES($1,$2,$3,'ordenes.crear','solicitante_vinculado',null)",[grantIds[0],config.labId,user]);
 await owner.query('UPDATE users SET active=false WHERE laboratory_id=$1 AND id=$2',[config.labId,user]);
 assert.equal((await app.inject({url:'/api/v1/session',headers:headers()})).statusCode,401);
 await owner.query('UPDATE users SET active=true WHERE laboratory_id=$1 AND id=$2',[config.labId,user]);
});
test('runtime no puede modificar permisos/historia; FK y orden vacía se rechazan',async()=>{
 const runtime=new pg.Pool(config.db);
 try {
  await assert.rejects(runtime.query('UPDATE users SET active=false WHERE id=$1',[user]),/runtime cannot edit/);
  await assert.rejects(runtime.query('DELETE FROM user_grants WHERE user_id=$1',[user]),/permission denied/);
  await assert.rejects(runtime.query("UPDATE order_header_versions SET patient_reference='alterado'"),/permission denied/);
  await assert.rejects(runtime.query('INSERT INTO orders(laboratory_id,id,captured_by,submitted_by) VALUES($1,$2,$3,$3)',[config.labId,randomUUID(),user]));
 }finally{await runtime.end();}
});

test('orden y acuse sobreviven a terminar un proceso backend y arrancar otro',async()=>{
 const key=randomUUID(),created=await send(key);assert.equal(created.statusCode,201);
 const id=created.json().order_id;
 async function start() {
  const source=`import {createApp} from ${JSON.stringify(new URL('../src/app.js',import.meta.url).href)};
   import {localConfig} from ${JSON.stringify(new URL('../src/config.js',import.meta.url).href)};
   const app=await createApp(localConfig());await app.listen({host:'127.0.0.1',port:0});
   console.log(app.server.address().port);
   process.on('SIGTERM',async()=>{await app.close();process.exit(0)});`;
  const child=spawn(process.execPath,['--input-type=module','-e',source],{env:{APP_MODE:'local-synthetic',...(process.env.APP_PROFILE?{APP_PROFILE:process.env.APP_PROFILE}:{}),...(process.env.APP_H021_DATABASE?{APP_H021_DATABASE:process.env.APP_H021_DATABASE}:{})},stdio:['ignore','pipe','pipe']});
  let errors='';child.stderr.on('data',b=>{errors+=b});
  const port=await new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>{child.kill();reject(new Error('Backend start timeout '+errors));},15000);
   child.stdout.once('data',b=>{clearTimeout(timer);resolve(Number(String(b).trim()));});
   child.once('exit',code=>{clearTimeout(timer);if(code)reject(new Error(errors));});
  });
  return {child,port};
 }
 for(let i=0;i<2;i++) {
  const {child,port}=await start();
  try {
   const detail=await fetch(`http://127.0.0.1:${port}/api/v1/orders/${id}`,{headers:headers()});
   assert.equal(detail.status,200);assert.equal((await detail.json()).works.length,6);
   const operation=await fetch(`http://127.0.0.1:${port}/api/v1/operations/${key}`,{headers:headers()});
   assert.deepEqual((await operation.json()).result,created.json());
  } finally {const exit=once(child,'exit');child.kill('SIGTERM');await exit;}
 }
});
