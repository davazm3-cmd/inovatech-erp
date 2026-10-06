import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {mkdir} from 'node:fs/promises';
import {evidenceRun} from './evidence-run.mjs';

// Pila efímera de prueba para el flujo de surtido en navegador real. Herramienta de pruebas: ningún
// código de runtime la importa. Backend real (createApp) en 127.0.0.1:3112 y Vite real en
// 127.0.0.1:3012 contra la base sintética de regresión. No usa 3002/3102, que son de otra sesión.
// LÍMITE: el realm OIDC de ensayo solo redirige a 3002; la sesión se crea en PostgreSQL y se
// entrega al navegador como cookie, que el servidor valida como cualquier otra.
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
// Capturas por ejecución (tests/evidence-run.mjs): nunca en la carpeta histórica de la entrega original.
const API=3112,WEB=3012;
export const origin=`http://127.0.0.1:${WEB}`;

export async function startStack(t,label,{issuer}={}) {
 assert.equal(process.versions.node.split('.')[0],'22');
 const pg=(await import('pg')).default;
 const {createApp}=await import('../apps/api/src/app.js');
 const {createDispatcher}=await import('../apps/api/src/dispatcher.js');
 const {localConfig,ownerDb}=await import('../apps/api/src/config.js');
 const {digest,secret}=await import('../apps/api/src/security.js');
 const {emptyDental}=await import('../shared/dental-model.mjs');
 const base=localConfig();
 assert.equal(base.profile,'h021');assert.match(base.db.database,/_regression$/,'base sintética de regresión requerida');
 if(issuer) assert.match(issuer,/^http:\/\/127\.0\.0\.1:58089\/realms\/surtido-test-[a-f0-9-]+$/);
 const config=Object.freeze({...base,...(issuer?{issuer}:{}),apiPort:API,origin,redirectUri:`${origin}/auth/callback`});
 const L=config.labId,W=config.defaultWarehouseId;
 const owner=new pg.Pool(ownerDb(config)),runtime=new pg.Pool({...config.db,max:4});
 const app=await createApp(config);await app.listen({host:'127.0.0.1',port:API});
 const {createServer}=await import('vite');
 const webRoot=path.join(root,'apps','web');
 const previousCwd=process.cwd();process.chdir(webRoot);   // Tailwind/PostCSS resuelven su configuración desde el cwd
 const vite=await createServer({root:webRoot,configFile:path.join(webRoot,'vite.config.js'),logLevel:'error',clearScreen:false,
  server:{host:'127.0.0.1',port:WEB,strictPort:true,proxy:{'/api':{target:`http://127.0.0.1:${API}`},'/auth':{target:`http://127.0.0.1:${API}`}}}});
 await vite.listen();
 const {chromium}=await import('playwright');const browser=await chromium.launch({headless:true});
 const run=evidenceRun('pila-'+label.toLowerCase());
 const contexts=[];
 // Solo se cierran los procesos creados por la prueba.
 t.after(async()=>{await Promise.all(contexts.map(c=>c.close()));await browser.close();await vite.close();process.chdir(previousCwd);await app.close();await owner.end();await runtime.end();});
 const dentist=(await owner.query('SELECT id FROM dentists ORDER BY id LIMIT 1')).rows[0].id;
 const api=p=>origin+'/api/v1'+p;
 const writeHeaders=(who,key)=>({Origin:origin,'X-CSRF-Token':who.csrf,'Idempotency-Key':key});
 async function actor(name,grants,timeout=15000,oidcIdentity=null) {
  const id=randomUUID(),token=secret();let csrf=secret();
  await owner.query('INSERT INTO users(laboratory_id,id,display_name) VALUES($1,$2,$3)',[L,id,name]);
  await owner.query('INSERT INTO user_dentist_links VALUES($1,$2,$3)',[L,id,dentist]);
  const grantIds={};
  for(const [permission,scope] of grants) {grantIds[permission]=randomUUID();await owner.query('INSERT INTO user_grants VALUES($1,$2,$3,$4,$5,null)',[grantIds[permission],L,id,permission,scope]);}
  if(oidcIdentity) await owner.query('INSERT INTO user_identities(laboratory_id,user_id,issuer,subject) VALUES($1,$2,$3,$4)',[L,id,config.issuer,oidcIdentity.subject]);
  else await owner.query("INSERT INTO sessions(token_hash,laboratory_id,user_id,csrf_token,expires_at) VALUES($1,$2,$3,$4,now()+interval '1 hour')",[digest(token),L,id,csrf]);
  const context=await browser.newContext({viewport:{width:1280,height:900}});contexts.push(context);
  if(!oidcIdentity) await context.addCookies([{name:'innovatech_session',value:token,domain:'127.0.0.1',path:'/',httpOnly:true,sameSite:'Lax'}]);
  const page=await context.newPage();page.setDefaultTimeout(timeout);
  if(oidcIdentity) {
   assert.equal((await context.request.get(api('/session'))).status(),401);
   assert.equal((await owner.query('SELECT count(*)::int n FROM sessions WHERE laboratory_id=$1 AND user_id=$2',[L,id])).rows[0].n,0);
   await page.goto(origin+'/auth/login');
   assert.equal(new URL(page.url()).origin,new URL(config.issuer).origin);
   await page.locator('#username').fill(oidcIdentity.username);
   await page.locator('#password').fill(oidcIdentity.password);
   await page.locator('#kc-login').click();await page.waitForURL(origin+'/alta-local');
   const response=await context.request.get(api('/session'));assert.equal(response.status(),200);
   const session=await response.json();assert.equal(session.user_id,id);csrf=session.csrf_token;
   assert.equal((await owner.query('SELECT count(*)::int n FROM sessions WHERE laboratory_id=$1 AND user_id=$2',[L,id])).rows[0].n,1);
  }
  return {id,name,csrf,context,page,grantIds};
 }
 async function ownSku(perUnit) {
  const skuId=randomUUID(),itemId=randomUUID(),code=`SKU-${label}-`+skuId.slice(0,8);
  const c=await owner.connect();
  try {
   await c.query('BEGIN');
   await c.query('INSERT INTO skus(laboratory_id,id,code,display_name,unit,synthetic) VALUES($1,$2,$3,$4,\'g\',true)',[L,skuId,code,`Material fixture ${label} 3.2 · SINTÉTICO`]);
   await c.query("INSERT INTO catalog_items(laboratory_id,id,category) VALUES($1,$2,'removible')",[L,itemId]);
   await c.query("INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic) VALUES($1,$2,1,$3,'conjunto_sintetico','dental-v1/total',true)",[L,itemId,`Prótesis total · fixture ${label} 3.2`]);
   await c.query("INSERT INTO recipe_versions(laboratory_id,catalog_item_id,catalog_item_version,recipe_version,reason,synthetic) VALUES($1,$2,1,1,$3,true)",[L,itemId,`fixture ${label} 3.2`]);
   await c.query("INSERT INTO recipe_lines(laboratory_id,catalog_item_id,catalog_item_version,recipe_version,line,sku_id,quantity,unit) VALUES($1,$2,1,1,1,$3,$4::numeric,'g')",[L,itemId,skuId,perUnit]);
   await c.query('INSERT INTO recipes(laboratory_id,catalog_item_id,catalog_item_version,current_recipe_version) VALUES($1,$2,1,1)',[L,itemId]);
   await c.query('COMMIT');
  } catch(e) {await c.query('ROLLBACK');throw e;} finally {c.release();}
  return {skuId,code,work:(q='1')=>({client_work_key:randomUUID(),category:'removible',catalog_item_id:itemId,catalog_item_version:'1',quantity:q,unit:'conjunto_sintetico',details_schema_version:'dental-v1/total',details:emptyDental('total')})};
 }
 async function lot(skuId,quantity,who,expiresAt='2099-12-31') {
  const id=randomUUID(),code=`LOTE-${label}-`+id.slice(0,8);
  await owner.query('INSERT INTO stock_lots(laboratory_id,id,sku_id,code,expires_at) VALUES($1,$2,$3,$4,$5::date)',[L,id,skuId,code,expiresAt]);
  if(quantity) await owner.query("INSERT INTO stock_movements(laboratory_id,id,sku_id,lot_id,warehouse_id,movement_type,quantity,unit,actor_id,reason) VALUES($1,$2,$3,$4,$5,'recepcion',$6::numeric,'g',$7,$8)",[L,randomUUID(),skuId,id,W,quantity,who.id,`fixture ${label} 3.2`]);
  return {id,code};
 }
 // Orden real por la API con la sesión indicada y reservas por el consumidor real.
 async function reserve(who,works) {
  const patient=`SURTIDO ${label} `+randomUUID();
  const r=await who.context.request.post(api('/orders'),{headers:writeHeaders(who,randomUUID()),data:{header:{patient_reference:patient,requesting_dentist_id:dentist,origin_channel:'ensayo'},works}});
  assert.equal(r.status(),201,await r.text());const orderId=(await r.json()).order_id;
  const ev=(await owner.query('SELECT id FROM business_events WHERE laboratory_id=$1 AND order_id=$2',[L,orderId])).rows[0];
  const errors=[];const d=createDispatcher(runtime,config,{eventIds:[ev.id],batch:1,onError:e=>errors.push(e)});
  assert.equal((await d.tick()).published,1,JSON.stringify(errors.map(e=>e.message)));
  const rs=(await owner.query('SELECT r.id,r.status,w.position FROM stock_reservations r JOIN works w ON (w.laboratory_id,w.id)=(r.laboratory_id,r.work_id) WHERE r.source_event_id=$1 ORDER BY w.position',[ev.id])).rows;
  return {order_id:orderId,patient,rs};
 }
 const movements=async orderId=>(await owner.query("SELECT id,lot_id,(-quantity)::text AS q,operation_id,actor_id FROM stock_movements WHERE order_id=$1 AND movement_type='surtido' ORDER BY created_at,id",[orderId])).rows;
 const reservation=async id=>(await owner.query('SELECT fulfilled::text AS fulfilled,status FROM stock_reservations WHERE id=$1',[id])).rows[0];
 const onHand=async id=>(await owner.query('SELECT on_hand::text AS v FROM stock_balances WHERE lot_id=$1',[id])).rows[0].v;
 const events=async orderId=>(await owner.query("SELECT id,operation_id,actor_id FROM business_events WHERE order_id=$1 AND type='material_surtido' ORDER BY sequence",[orderId])).rows;
 const shot=(page,name)=>run.shot(page,name);
 const panel=page=>page.getByRole('region',{name:'Surtido de materiales',exact:true});
 async function open(page,orderId) {await page.goto(`${origin}/ordenes/orders/${orderId}`);await panel(page).waitFor();return panel(page);}
 async function choose(page,position,code) {await page.getByRole('checkbox',{name:`Surtir trabajo ${position} · ${code}`,exact:true}).check();await page.getByRole('region',{name:`Lotes de ${code}`,exact:true}).waitFor();}
 const amount=(page,lotCode,position)=>page.getByLabel(`Cantidad del lote ${lotCode} para trabajo ${position}`,{exact:true});
 async function review(page) {await page.getByRole('button',{name:'Revisar resumen',exact:true}).click();await page.getByRole('region',{name:'Resumen del surtido',exact:true}).waitFor();}
 const stored=page=>page.evaluate(()=>Object.fromEntries(Object.entries(localStorage).filter(([k])=>k.includes('surtido'))));
 const visitor=async()=>{const context=await browser.newContext();contexts.push(context);return {context,page:await context.newPage()};};
 return {config,L,W,owner,runtime,api,writeHeaders,actor,ownSku,lot,reserve,movements,reservation,onHand,events,shot,panel,open,choose,amount,review,stored,visitor};
}
