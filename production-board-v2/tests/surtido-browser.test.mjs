import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {mkdir} from 'node:fs/promises';
import {evidenceRun} from './evidence-run.mjs';

// Fase 3.2 · recorrido de surtido en NAVEGADOR REAL (Chromium) contra backend y PostgreSQL reales.
// Opt-in: INNOVATECH_SURTIDO_BROWSER=1 con APP_MODE=local-synthetic APP_PROFILE=h021
// APP_H021_DATABASE=regression y Node 22.
//
// Pila efímera propia de la prueba, en puertos libres, que se cierra al terminar:
//   API  127.0.0.1:3112  createApp real (mismo código, misma base sintética de regresión)
//   Web  127.0.0.1:3012  Vite real sirviendo apps/web, con proxy /api y /auth a esa API
// No usa 3002/3102: pertenecen a otra sesión y corren otra versión del código.
//
// LÍMITE DECLARADO: el realm OIDC de ensayo solo admite redirección a 127.0.0.1:3002, así que
// aquí NO se ejercita el inicio de sesión por Keycloak. La sesión se crea en PostgreSQL y se
// entrega al navegador como cookie; el servidor la valida igual que cualquier otra (sesión,
// CSRF, permisos y alcance). El inicio de sesión OIDC lo cubren las suites h021/h022.
const enabled=process.env.INNOVATECH_SURTIDO_BROWSER==='1';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
// Capturas por ejecución (tests/evidence-run.mjs): nunca en la carpeta histórica de la entrega original.
const run=evidenceRun('surtido-3.2');
const API=3112,WEB=3012,origin=`http://127.0.0.1:${WEB}`;

test('Fase 3.2 · flujo de surtido del almacenista en navegador real',{skip:!enabled,timeout:300000},async t=>{
 assert.equal(process.versions.node.split('.')[0],'22');
 const pg=(await import('pg')).default;
 const {createApp}=await import('../apps/api/src/app.js');
 const {createDispatcher}=await import('../apps/api/src/dispatcher.js');
 const {localConfig,ownerDb}=await import('../apps/api/src/config.js');
 const {digest,secret}=await import('../apps/api/src/security.js');
 const {emptyDental}=await import('../shared/dental-model.mjs');
 const base=localConfig();
 assert.equal(base.profile,'h021');assert.match(base.db.database,/_regression$/,'base sintética de regresión requerida');
 const config=Object.freeze({...base,apiPort:API,origin,redirectUri:`${origin}/auth/callback`});
 const L=config.labId,W=config.defaultWarehouseId;
 const owner=new pg.Pool(ownerDb(config)),runtime=new pg.Pool({...config.db,max:4});
 const app=await createApp(config);await app.listen({host:'127.0.0.1',port:API});
 const {createServer}=await import('vite');
 const webRoot=path.join(root,'apps','web');
 // Tailwind y PostCSS resuelven su configuración desde el directorio de trabajo: igual que `npm run dev --prefix apps/web`.
 const previousCwd=process.cwd();process.chdir(webRoot);
 const vite=await createServer({root:webRoot,configFile:path.join(webRoot,'vite.config.js'),logLevel:'error',clearScreen:false,
  server:{host:'127.0.0.1',port:WEB,strictPort:true,proxy:{'/api':{target:`http://127.0.0.1:${API}`},'/auth':{target:`http://127.0.0.1:${API}`}}}});
 await vite.listen();
 const {chromium}=await import('playwright');const browser=await chromium.launch({headless:true});
 const contexts=[];
 t.after(async()=>{await Promise.all(contexts.map(c=>c.close()));await browser.close();await vite.close();process.chdir(previousCwd);await app.close();await owner.end();await runtime.end();});

 const dentist=(await owner.query('SELECT id FROM dentists ORDER BY id LIMIT 1')).rows[0].id;
 async function actor(name,grants) {
  const id=randomUUID(),token=secret(),csrf=secret();
  await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)',[L,id,name]);
  await owner.query('INSERT INTO user_dentist_links VALUES($1,$2,$3)',[L,id,dentist]);
  for(const [permission,scope] of grants) await owner.query('INSERT INTO user_grants VALUES($1,$2,$3,$4,$5,null)',[randomUUID(),L,id,permission,scope]);
  await owner.query("INSERT INTO sessions(token_hash,laboratory_id,user_id,csrf_token,expires_at) VALUES($1,$2,$3,$4,now()+interval '1 hour')",[digest(token),L,id,csrf]);
  const context=await browser.newContext({viewport:{width:1280,height:900}});contexts.push(context);
  await context.addCookies([{name:'innovatech_session',value:token,domain:'127.0.0.1',path:'/',httpOnly:true,sameSite:'Lax'}]);
  const page=await context.newPage();page.setDefaultTimeout(30000);
  return {id,name,csrf,context,page};
 }
 const wh=await actor('ALMACENISTA NAVEGADOR 3.2',[['ordenes.crear','solicitante_vinculado'],['ordenes.leer','solicitante_vinculado'],['inventario.surtir','laboratorio']]);
 const plain=await actor('CAPTURISTA NAVEGADOR 3.2',[['ordenes.crear','solicitante_vinculado'],['ordenes.leer','solicitante_vinculado']]);
 const api=p=>origin+'/api/v1'+p;
 const writeHeaders=(who,key)=>({Origin:origin,'X-CSRF-Token':who.csrf,'Idempotency-Key':key});

 async function ownSku(perUnit) {
  const skuId=randomUUID(),itemId=randomUUID(),code='SKU-B-'+skuId.slice(0,8);
  const c=await owner.connect();
  try {
   await c.query('BEGIN');
   await c.query("INSERT INTO skus(laboratory_id,id,code,display_name,unit,synthetic) VALUES($1,$2,$3,'Material fixture navegador 3.2 · SINTÉTICO','g',true)",[L,skuId,code]);
   await c.query("INSERT INTO catalog_items(laboratory_id,id,category) VALUES($1,$2,'removible')",[L,itemId]);
   await c.query("INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic) VALUES($1,$2,1,'Prótesis total · fixture navegador 3.2','conjunto_sintetico','dental-v1/total',true)",[L,itemId]);
   await c.query("INSERT INTO recipe_versions(laboratory_id,catalog_item_id,catalog_item_version,recipe_version,reason,synthetic) VALUES($1,$2,1,1,'fixture navegador 3.2',true)",[L,itemId]);
   await c.query("INSERT INTO recipe_lines(laboratory_id,catalog_item_id,catalog_item_version,recipe_version,line,sku_id,quantity,unit) VALUES($1,$2,1,1,1,$3,$4::numeric,'g')",[L,itemId,skuId,perUnit]);
   await c.query('INSERT INTO recipes(laboratory_id,catalog_item_id,catalog_item_version,current_recipe_version) VALUES($1,$2,1,1)',[L,itemId]);
   await c.query('COMMIT');
  } catch(e) {await c.query('ROLLBACK');throw e;} finally {c.release();}
  return {skuId,code,work:(q='1')=>({client_work_key:randomUUID(),category:'removible',catalog_item_id:itemId,catalog_item_version:'1',quantity:q,unit:'conjunto_sintetico',details_schema_version:'dental-v1/total',details:emptyDental('total')})};
 }
 async function lot(skuId,quantity,expiresAt='2099-12-31') {
  const id=randomUUID(),code='LOTE-B-'+id.slice(0,8);
  await owner.query('INSERT INTO stock_lots(laboratory_id,id,sku_id,code,expires_at) VALUES($1,$2,$3,$4,$5::date)',[L,id,skuId,code,expiresAt]);
  if(quantity) await owner.query("INSERT INTO stock_movements(laboratory_id,id,sku_id,lot_id,warehouse_id,movement_type,quantity,unit,actor_id,reason) VALUES($1,$2,$3,$4,$5,'recepcion',$6::numeric,'g',$7,'fixture navegador 3.2')",[L,randomUUID(),skuId,id,W,quantity,wh.id]);
  return {id,code};
 }
 // Orden real por la API (misma sesión del almacenista) y reservas por el consumidor real.
 async function reserve(works) {
  const patient='SURTIDO 3.2 '+randomUUID();
  const r=await wh.context.request.post(api('/orders'),{headers:writeHeaders(wh,randomUUID()),data:{header:{patient_reference:patient,requesting_dentist_id:dentist,origin_channel:'ensayo'},works}});
  assert.equal(r.status(),201,await r.text());const orderId=(await r.json()).order_id;
  const ev=(await owner.query('SELECT id FROM business_events WHERE laboratory_id=$1 AND order_id=$2',[L,orderId])).rows[0];
  const errors=[];const d=createDispatcher(runtime,config,{eventIds:[ev.id],batch:1,onError:e=>errors.push(e)});
  assert.equal((await d.tick()).published,1,JSON.stringify(errors.map(e=>e.message)));
  const rs=(await owner.query('SELECT r.id,r.status,w.position FROM stock_reservations r JOIN works w ON (w.laboratory_id,w.id)=(r.laboratory_id,r.work_id) WHERE r.source_event_id=$1 ORDER BY w.position',[ev.id])).rows;
  return {order_id:orderId,patient,rs};
 }
 const movements=async orderId=>(await owner.query("SELECT id,lot_id,(-quantity)::text AS q,operation_id FROM stock_movements WHERE order_id=$1 AND movement_type='surtido' ORDER BY created_at,id",[orderId])).rows;
 const reservation=async id=>(await owner.query('SELECT fulfilled::text AS fulfilled,status FROM stock_reservations WHERE id=$1',[id])).rows[0];
 const onHand=async id=>(await owner.query('SELECT on_hand::text AS v FROM stock_balances WHERE lot_id=$1',[id])).rows[0].v;
 const shot=(page,name)=>run.shot(page,name);
 const panel=page=>page.getByRole('region',{name:'Surtido de materiales',exact:true});
 async function open(who,orderId) {await who.page.goto(`${origin}/ordenes/orders/${orderId}`);await panel(who.page).waitFor();return panel(who.page);}
 async function choose(page,position,code) {await page.getByRole('checkbox',{name:`Surtir trabajo ${position} · ${code}`,exact:true}).check();await page.getByRole('region',{name:`Lotes de ${code}`,exact:true}).waitFor();}
 const amount=(page,lotCode,position)=>page.getByLabel(`Cantidad del lote ${lotCode} para trabajo ${position}`,{exact:true});
 async function confirmFlow(page) {await page.getByRole('button',{name:'Revisar resumen',exact:true}).click();await page.getByRole('region',{name:'Resumen del surtido',exact:true}).waitFor();}

 let b01;
 await t.test('B01 el autorizado abre una orden desde el listado, consulta reservas y lotes, surte un parcial y ve su comprobante',async()=>{
  const s=await ownSku('10');const l1=await lot(s.skuId,'25');const o=await reserve([s.work()]);
  const page=wh.page;
  await page.goto(origin+'/ordenes');
  await page.getByLabel('Buscar paciente').fill(o.patient);
  await page.getByRole('link',{name:o.patient,exact:true}).click();
  await page.getByRole('heading',{name:'Orden persistida',exact:true}).waitFor();
  const region=panel(page);await region.waitFor();
  const row=region.getByRole('table',{name:'Reservas de la orden'}).getByRole('row').nth(1);
  await assert.doesNotReject(row.getByText('10.0000 g').first().waitFor());
  assert.match(await row.innerText(),/Reservada/);
  await shot(page,'01-reservas.png');
  await choose(page,1,s.code);
  const lots=page.getByRole('region',{name:`Lotes de ${s.code}`,exact:true});
  assert.equal(await lots.locator('[data-field="usable"]').innerText(),'25.0000 g');
  assert.equal(await lots.locator('[data-field="committed"]').innerText(),'10.0000 g');
  assert.equal(await lots.locator('[data-field="free"]').innerText(),'15.0000 g');
  assert.equal(await lots.locator('[data-field="free"]').count(),1,'L aparece una sola vez por material');
  await amount(page,l1.code,1).fill('2.5');
  await shot(page,'02-lotes.png');
  await confirmFlow(page);
  assert.match(await page.getByRole('region',{name:'Resumen del surtido'}).innerText(),new RegExp(`lote ${l1.code}: 2\\.5 g`));
  await shot(page,'03-resumen.png');
  assert.equal((await movements(o.order_id)).length,0,'nada se escribe antes de confirmar');
  await page.getByRole('button',{name:'Confirmar surtido',exact:true}).click();
  const receipt=page.getByRole('region',{name:'Comprobante de surtido',exact:true});await receipt.waitFor();
  const text=await receipt.innerText();
  assert.match(text,new RegExp(l1.code));assert.match(text,/2\.5000 g/);assert.match(text,/ALMACENISTA NAVEGADOR 3\.2/);assert.match(text,/acumulado tras el surtido 2\.5000 de 10\.0000; estado Reservada/);
  // El comprobante (setReceipt) y el aviso de éxito (setNotice tras refrescar reservas por red) son
  // transiciones distintas del producto (SurtidoPanel.jsx readReceipt): se espera la segunda, acotada.
  await region.locator('[data-kind="exito"]').waitFor({timeout:10000});
  assert.equal(await region.locator('[data-kind="exito"]').count(),1);
  await shot(page,'04-comprobante.png');
  // Persistido.
  const m=await movements(o.order_id);assert.deepEqual(m.map(x=>[x.lot_id,x.q]),[[l1.id,'2.5000']]);
  assert.deepEqual(await reservation(o.rs[0].id),{fulfilled:'2.5000',status:'reservada'});assert.equal(await onHand(l1.id),'22.5000');
  assert.match(text,new RegExp(m[0].id));
  // Tras el éxito las reservas se refrescan.
  assert.match(await region.getByRole('table',{name:'Reservas de la orden'}).getByRole('row').nth(1).innerText(),/2\.5000 g[\s\S]*7\.5000 g/);
  b01={order:o,lot:l1,sku:s,operation:m[0].operation_id};
 });

 await t.test('B02 una reserva se surte desde dos lotes y el resumen muestra las cantidades y el total correctos',async()=>{
  const s=await ownSku('10');const a=await lot(s.skuId,'6','2098-01-01'),b=await lot(s.skuId,'20','2099-12-31');const o=await reserve([s.work()]);
  const page=wh.page;await open(wh,o.order_id);await choose(page,1,s.code);
  await amount(page,a.code,1).fill('3');await amount(page,b.code,1).fill('4.5');
  await confirmFlow(page);
  const summary=await page.getByRole('region',{name:'Resumen del surtido'}).innerText();
  assert.match(summary,new RegExp(`lote ${a.code}: 3 g`));assert.match(summary,new RegExp(`lote ${b.code}: 4\\.5 g`));
  assert.match(summary,new RegExp(`Total trabajo 1 · ${s.code}: 7\\.5000 g de 10\\.0000 pendientes`));assert.match(summary,new RegExp(`Total ${s.code}: 7\\.5000 g`));
  await shot(page,'05-dos-lotes-resumen.png');
  await page.getByRole('button',{name:'Confirmar surtido',exact:true}).click();
  await page.getByRole('region',{name:'Comprobante de surtido',exact:true}).waitFor();
  assert.deepEqual((await movements(o.order_id)).map(x=>[x.lot_id,x.q]).sort(),[[a.id,'3.0000'],[b.id,'4.5000']].sort());
  assert.deepEqual(await reservation(o.rs[0].id),{fulfilled:'7.5000',status:'reservada'});
  assert.equal(await onHand(a.id),'3.0000');assert.equal(await onHand(b.id),'15.5000');
 });

 await t.test('B03 un usuario sin permiso no puede ejecutar el flujo y la API rechaza el acceso directo',async()=>{
  const s=await ownSku('10');const l1=await lot(s.skuId,'25');const o=await reserve([s.work()]);
  const region=await open(plain,o.order_id);
  assert.match(await region.innerText(),/no incluye el permiso de surtido/);
  assert.equal(await region.getByRole('checkbox').count(),0);assert.equal(await region.getByRole('button',{name:'Revisar resumen'}).count(),0);
  await shot(plain.page,'06-sin-permiso.png');
  for(const url of [`/inventario/ordenes/${o.order_id}/reservas`,`/inventario/ordenes/${o.order_id}/lotes?sku_id=${s.skuId}&warehouse_id=${W}`,`/inventario/ordenes/${o.order_id}/surtidos`]) {
   const r=await plain.context.request.get(api(url));assert.equal(r.status(),403,url);assert.equal((await r.json()).code,'NO_AUTORIZADO');
  }
  const post=await plain.context.request.post(api('/inventario/surtidos'),{headers:writeHeaders(plain,randomUUID()),data:{contract_version:'1',order_id:o.order_id,warehouse_id:W,lines:[{reservation_id:o.rs[0].id,lot_id:l1.id,quantity:'1'}]}});
  assert.equal(post.status(),403);assert.equal((await movements(o.order_id)).length,0);assert.equal(await onHand(l1.id),'25.0000');
 });

 await t.test('B04 tras mostrar disponibilidad otra operación consume el material libre: la confirmación se rechaza sin movimientos y conserva lo capturado',async()=>{
  const s=await ownSku('10');const l1=await lot(s.skuId,'10');
  await reserve([s.work()]);                                   // protegida: C=10
  const b=await reserve([s.work()]),c=await reserve([s.work()]);  // ambas faltante
  assert.equal(b.rs[0].status,'faltante');assert.equal(c.rs[0].status,'faltante');
  const l2=await lot(s.skuId,'4');                            // E=14, C=10, L=4
  const page=wh.page;await open(wh,b.order_id);await choose(page,1,s.code);
  const lots=page.getByRole('region',{name:`Lotes de ${s.code}`,exact:true});
  assert.equal(await lots.locator('[data-field="free"]').innerText(),'4.0000 g');
  await amount(page,l2.code,1).fill('3');await confirmFlow(page);
  // Otra operación real, por la API, consume 3 de las 4 libres.
  const rival=await wh.context.request.post(api('/inventario/surtidos'),{headers:writeHeaders(wh,randomUUID()),data:{contract_version:'1',order_id:c.order_id,warehouse_id:W,lines:[{reservation_id:c.rs[0].id,lot_id:l1.id,quantity:'3'}]}});
  assert.equal(rival.status(),201,await rival.text());
  await page.getByRole('button',{name:'Confirmar surtido',exact:true}).click();
  const alert=panel(page).locator('[data-kind="rechazo"]');await alert.waitFor();
  assert.equal(await alert.getAttribute('data-code'),'COBERTURA_INSUFICIENTE');
  assert.match(await alert.innerText(),/Lo capturado se conserva/);
  // Datos refrescados, captura intacta, sin comprobante ni movimientos.
  assert.equal(await lots.locator('[data-field="free"]').innerText(),'1.0000 g');
  assert.equal(await amount(page,l2.code,1).inputValue(),'3');
  assert.equal(await page.getByRole('region',{name:'Comprobante de surtido'}).count(),0);
  await shot(page,'07-rechazo-por-cambio.png');
  assert.equal((await movements(b.order_id)).length,0);assert.deepEqual(await reservation(b.rs[0].id),{fulfilled:'0.0000',status:'faltante'});assert.equal(await onHand(l2.id),'4.0000');
 });

 await t.test('B05 doble clic o envío repetido no duplica el surtido',async()=>{
  const s=await ownSku('10');const l1=await lot(s.skuId,'25');const o=await reserve([s.work()]);
  const page=wh.page;await open(wh,o.order_id);await choose(page,1,s.code);await amount(page,l1.code,1).fill('2');await confirmFlow(page);
  const posts=[];const listener=r=>{if(r.method()==='POST'&&new URL(r.url()).pathname==='/api/v1/inventario/surtidos') posts.push(r.headers()['idempotency-key']);};
  page.on('request',listener);
  try {
   await page.getByRole('button',{name:'Confirmar surtido',exact:true}).dblclick();
   await page.getByRole('region',{name:'Comprobante de surtido',exact:true}).waitFor();
  } finally {page.off('request',listener);}
  assert.equal(new Set(posts).size,1,'una sola clave de idempotencia');
  assert.deepEqual((await movements(o.order_id)).map(x=>x.q),['2.0000']);assert.deepEqual(await reservation(o.rs[0].id),{fulfilled:'2.0000',status:'reservada'});assert.equal(await onHand(l1.id),'23.0000');
  // Envío repetido por la API con la misma clave y el mismo contenido: mismo resultado, sin efecto nuevo.
  const body={contract_version:'1',order_id:o.order_id,warehouse_id:W,lines:[{reservation_id:o.rs[0].id,lot_id:l1.id,quantity:'2'}]};
  const replay=await wh.context.request.post(api('/inventario/surtidos'),{headers:writeHeaders(wh,posts[0]),data:body});
  assert.equal(replay.status(),201);assert.equal((await movements(o.order_id)).length,1);
 });

 await t.test('B06 se pierde la respuesta después del COMMIT: la intención se conserva y el reintento con la misma clave recupera el resultado sin duplicar',async()=>{
  const s=await ownSku('10');const l1=await lot(s.skuId,'25');const o=await reserve([s.work()]);
  const page=wh.page;await open(wh,o.order_id);await choose(page,1,s.code);await amount(page,l1.code,1).fill('4');await confirmFlow(page);
  const sent=[];let dropped=false;
  const handler=async route=>{
   const request=route.request();
   if(request.method()!=='POST') return route.continue();
   sent.push({key:request.headers()['idempotency-key'],body:request.postData()});
   if(dropped) return route.continue();
   dropped=true;
   const response=await route.fetch();          // el backend real procesa y confirma
   assert.equal(response.status(),201);
   await route.abort('failed');                 // el navegador nunca recibe la respuesta
  };
  await page.route('**/api/v1/inventario/surtidos',handler);
  try {
   await page.getByRole('button',{name:'Confirmar surtido',exact:true}).click();
   const pending=page.getByRole('region',{name:'Surtido pendiente de confirmar',exact:true});await pending.waitFor();
   assert.match(await panel(page).locator('[data-kind="conexion"]').innerText(),/No se confirmó la respuesta/);
   assert.equal(await page.getByRole('region',{name:'Comprobante de surtido'}).count(),0,'sin éxito sin confirmación del servidor');
   // El COMMIT sí ocurrió.
   assert.deepEqual((await movements(o.order_id)).map(x=>x.q),['4.0000']);
   // Mientras es incierto no se puede capturar otra intención.
   assert.equal(await page.getByRole('checkbox',{name:`Surtir trabajo 1 · ${s.code}`,exact:true}).isDisabled(),true);
   assert.equal(await page.getByRole('button',{name:'Revisar resumen'}).count(),0);
   assert.match(await pending.innerText(),new RegExp(sent[0].key));
   await shot(page,'08-respuesta-incierta.png');
   // Solo la referencia queda en el navegador: sin cantidades, sin token.
   const stored=await page.evaluate(()=>Object.entries(localStorage).filter(([k])=>k.includes('surtido')).map(([,v])=>v).join(''));
   assert.match(stored,new RegExp(sent[0].key));assert.ok(!/quantity|lot_id|csrf/.test(stored),stored);
   await page.getByRole('button',{name:'Reintentar el mismo envío',exact:true}).click();
   const receipt=page.getByRole('region',{name:'Comprobante de surtido',exact:true});await receipt.waitFor();
   assert.match(await receipt.innerText(),/4\.0000 g/);assert.match(await receipt.innerText(),new RegExp(sent[0].key));
   await shot(page,'09-recuperado.png');
  } finally {await page.unroute('**/api/v1/inventario/surtidos',handler);}
  assert.equal(new Set(sent.map(x=>x.key)).size,1,'nunca se generó otra clave');
  assert.equal(new Set(sent.map(x=>x.body)).size,1,'el contenido reenviado es idéntico');
  // Replay explícito con la misma clave y el mismo contenido exactos capturados del navegador.
  const replay=await wh.context.request.post(api('/inventario/surtidos'),{headers:{...writeHeaders(wh,sent[0].key),'Content-Type':'application/json'},data:sent[0].body});
  assert.equal(replay.status(),201,await replay.text());assert.equal((await replay.json()).operation_id,sent[0].key);
  assert.deepEqual((await movements(o.order_id)).map(x=>x.q),['4.0000']);assert.deepEqual(await reservation(o.rs[0].id),{fulfilled:'4.0000',status:'reservada'});assert.equal(await onHand(l1.id),'21.0000');
  assert.equal(await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.includes('surtido')).length),0,'referencia liberada tras resolver');
 });

 await t.test('B07 un lote vencido o sin fecha no puede seleccionarse; una petición manipulada la rechaza el backend',async()=>{
  const s=await ownSku('10');const good=await lot(s.skuId,'25'),old=await lot(s.skuId,'9','2020-01-01'),nodate=await lot(s.skuId,'9',null);const o=await reserve([s.work()]);
  const page=wh.page;await open(wh,o.order_id);await choose(page,1,s.code);
  const lots=page.getByRole('region',{name:`Lotes de ${s.code}`,exact:true});
  assert.equal(await amount(page,old.code,1).isDisabled(),true);assert.equal(await amount(page,nodate.code,1).isDisabled(),true);assert.equal(await amount(page,good.code,1).isDisabled(),false);
  const text=await lots.innerText();assert.match(text,/No elegible: vencido el 2020-01-01/);assert.match(text,/No elegible: sin fecha de vencimiento/);
  assert.equal(await lots.locator('[data-field="usable"]').innerText(),'25.0000 g','los lotes no elegibles no cuentan en E');
  await shot(page,'10-lotes-no-elegibles.png');
  for(const bad of [old,nodate]) {
   const r=await wh.context.request.post(api('/inventario/surtidos'),{headers:writeHeaders(wh,randomUUID()),data:{contract_version:'1',order_id:o.order_id,warehouse_id:W,lines:[{reservation_id:o.rs[0].id,lot_id:bad.id,quantity:'1'}]}});
   assert.equal(r.status(),409);assert.equal((await r.json()).code,'LOTE_NO_ELEGIBLE');assert.equal(await onHand(bad.id),'9.0000');
  }
  assert.equal((await movements(o.order_id)).length,0);
 });

 await t.test('B08 el comprobante se consulta de nuevo y conserva su contenido histórico tras un surtido posterior',async()=>{
  const {order:o,lot:l1,operation}=b01;
  const first=await (await wh.context.request.get(api(`/inventario/surtidos/${operation}`))).json();
  // Surtido posterior real sobre la misma reserva.
  const later=await wh.context.request.post(api('/inventario/surtidos'),{headers:writeHeaders(wh,randomUUID()),data:{contract_version:'1',order_id:o.order_id,warehouse_id:W,lines:[{reservation_id:o.rs[0].id,lot_id:l1.id,quantity:'7.5'}]}});
  assert.equal(later.status(),201);assert.deepEqual(await reservation(o.rs[0].id),{fulfilled:'10.0000',status:'surtida'});
  assert.deepEqual(await (await wh.context.request.get(api(`/inventario/surtidos/${operation}`))).json(),first);
  const page=wh.page;await open(wh,o.order_id);
  const history=page.getByRole('region',{name:'Comprobantes de la orden',exact:true});await history.waitFor();
  assert.equal(await history.getByRole('listitem').count(),2);
  await page.getByRole('button',{name:'Ver comprobante 2',exact:true}).click();       // el más antiguo
  const receipt=page.getByRole('region',{name:'Comprobante de surtido',exact:true});await receipt.waitFor();
  const text=await receipt.innerText();
  assert.match(text,new RegExp(operation));assert.match(text,/2\.5000 g/);assert.match(text,/acumulado tras el surtido 2\.5000 de 10\.0000; estado Reservada/);assert.ok(!/7\.5000/.test(text));
  await shot(page,'11-comprobante-historico.png');
  // La reserva ya está surtida: no se puede seleccionar.
  assert.equal(await page.getByRole('checkbox',{name:`Surtir trabajo 1 · ${b01.sku.code}`,exact:true}).isDisabled(),true);
 });
});
