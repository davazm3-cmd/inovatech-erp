import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {mkdir} from 'node:fs/promises';
import {startStack,origin} from './surtido-browser-stack.mjs';
import {evidenceRun} from './evidence-run.mjs';

// Incremento II · interfaz de cuarentena (solo lectura) en NAVEGADOR REAL (Chromium) contra backend
// y PostgreSQL reales. Opt-in: INNOVATECH_CUARENTENA_BROWSER=1 con APP_MODE=local-synthetic
// APP_PROFILE=h021 APP_H021_DATABASE=regression y Node 22. Arnés existente sin cambios (API 3112,
// Vite 3012). Sesiones SINTÉTICAS por cookie: no cuentan como evidencia OIDC (incremento V).
// El dispatcher solo se ejecuta DIRIGIDO a eventos del fixture. Barreras de transporte: respuestas
// reales del backend retenidas y liberadas explícitamente; esperas con límite, sin sleeps.
const enabled=process.env.INNOVATECH_CUARENTENA_BROWSER==='1';
// Capturas por ejecución (tests/evidence-run.mjs): nunca en la carpeta histórica de la entrega original.
const run=evidenceRun('cuarentena-II');
const RESOLVER=[['inventario.resolver','laboratorio'],['ordenes.crear','solicitante_vinculado']];
const FORBIDDEN=['SELECT * FROM users','sintetico-secreto-123','onerror','Object.<anonymous>'];

test('Incremento II · bandeja de cuarentena en navegador real',{skip:!enabled,timeout:600000},async t=>{
 const s=await startStack(t,'CQB');const {owner,runtime,config,L,W}=s;
 const {createDispatcher}=await import('../apps/api/src/dispatcher.js');
 const tag=randomUUID().slice(0,8);
 const shot=(page,name)=>run.shot(page,name);
 const until=async(fn,what,ms=20000)=>{const end=Date.now()+ms;for(;;){if(await fn()) return;if(Date.now()>end) throw new Error('tiempo agotado: '+what);await new Promise(r=>setTimeout(r,25));}};
 const settle=page=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
 const doubleActivate=loc=>loc.evaluate(b=>{b.click();b.click();});
 // Barrera: retiene respuestas REALES (route.fetch) de las peticiones que cumplen `match`.
 async function barrier(page,pattern,match) {
  const st={requests:[],held:[],delivered:0,hold:true,abortNext:false};
  const handler=async route=>{
   const u=new URL(route.request().url());
   if(!match(u)) return route.fallback();
   const id=u.pathname+u.search;st.requests.push(id);
   if(st.abortNext) {st.abortNext=false;await route.abort('failed');st.delivered++;return;}
   const response=await route.fetch();
   if(st.hold) await new Promise(open=>st.held.push({id,open}));
   await route.fulfill({response});st.delivered++;
  };
  await page.route(pattern,handler);
  st.release=(pred=()=>true)=>{const out=st.held.filter(h=>pred(h.id));st.held=st.held.filter(h=>!pred(h.id));out.forEach(h=>h.open());return out.length;};
  st.remove=async()=>{st.hold=false;st.release();await page.unroute(pattern,handler);};
  return st;
 }
 // Monitor por página: ninguna escritura ni endpoint de autorización/cierre desde la interfaz.
 const writes=[],apiBodies=[];
 function watch(page) {
  page.on('request',r=>{const u=new URL(r.url());if(r.method()!=='GET'||u.pathname==='/api/v1/inventario/resoluciones'||/\/cerrar$|\/resoluciones\/operaciones\//.test(u.pathname)) writes.push(`${r.method()} ${u.pathname}`);});
  page.on('response',async r=>{if(new URL(r.url()).pathname.startsWith('/api/')) {try {apiBodies.push(await r.text());} catch {/* navegación en curso */}}});
  return page;
 }
 const clean=async page=>{const text=await page.locator('main').innerText();for(const f of FORBIDDEN) assert.ok(!text.includes(f),`pantalla contiene «${f}»`);
  assert.equal(await page.locator('main img').count(),0,'sin imágenes inyectadas');assert.equal(await page.evaluate(()=>window.__cqb),undefined);};

 // ── Fixtures propios ──────────────────────────────────────────────────────────────────────
 const fixture=await s.actor('FIXTURE CUARENTENA CQB',RESOLVER);          // solo llamadas de API del fixture
 const admin=await s.actor('ADMIN CUARENTENA CQB',RESOLVER,20000);
 const m=await s.ownSku('1');
 const eventOf=async orderId=>(await owner.query("SELECT * FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND type='orden_enviada' ORDER BY sequence LIMIT 1",[L,orderId])).rows[0];
 const base=await eventOf((await s.reserve(fixture,[m.work()])).order_id);                         // procesado
 const many=await eventOf((await s.reserve(fixture,Array.from({length:25},()=>m.work()))).order_id); // 25 trabajos y reservas
 async function insertEvent(from,type,schema,content) {
  const id=randomUUID();
  await owner.query('INSERT INTO business_events(laboratory_id,id,order_id,actor_id,operation_id,type,revision,schema_version,content) VALUES($1,$2,$3,$4,$5,$6,1,$7,$8::jsonb)',
   [L,id,from.order_id,from.actor_id,from.operation_id,type,schema,JSON.stringify(content)]);
  return id;
 }
 const failing=text=>({orden_enviada:[{name:'cqb_fail',handle:async()=>{throw new Error(text);}}]});
 async function dispatch(ids,opts={}) {const errors=[];return createDispatcher(runtime,config,{eventIds:ids,batch:ids.length,onError:e=>errors.push(e),...opts}).tick();}
 const quarantine=async(ids,text)=>assert.equal((await dispatch(ids,{maxAttempts:1,...(text?{consumers:failing(text)}:{})})).quarantined,ids.length);
 const critical={...base.content,demand:[{...base.content.demand[0],category:'fija',lines:[],recipe_version:null,warnings:['empty_recipe_detected']}]};
 const skus=[];
 for(let i=0;i<60;i++) {const id=randomUUID(),code=`SKU-CQB-${tag}-${String(i).padStart(2,'0')}`;await owner.query("INSERT INTO skus(laboratory_id,id,code,display_name,unit,synthetic) VALUES($1,$2,$3,'Material fixture cuarentena II · SINTÉTICO','g',true)",[L,id,code]);skus.push({id,code});}
 const ev={};
 ev.pending=await insertEvent(base,'orden_enviada','2',base.content);
 ev.backoff=await insertEvent(base,'orden_enviada','2',base.content);await dispatch([ev.backoff],{consumers:failing('fallo CQB backoff'),maxAttempts:5,backoffSeconds:3600});
 ev.deferred=await insertEvent(base,'material_surtido','1',{});
 ev.known=await insertEvent(base,'orden_enviada','2',critical);await quarantine([ev.known]);          // consumidor REAL
 ev.unclassified=await insertEvent(base,'orden_enviada','2',critical);await quarantine([ev.unclassified],'fallo libre CQB sin código');
 ev.dangerous=await insertEvent(base,'orden_enviada','2',critical);
 await quarantine([ev.dangerous],"DEMANDA_CRITICA_VACIA: x'; SELECT * FROM users; -- sintetico-secreto-123 at Object.<anonymous> <img src=x onerror=window.__cqb=1>");
 ev.html=await insertEvent(base,'orden_enviada','2',critical);await quarantine([ev.html],'<img src=x onerror=window.__cqb=1>');
 ev.invalid=await insertEvent(base,'orden_enviada','2',{demand:[1,{work_id:'no-uuid',lines:'x'}],work_ids:[]});await quarantine([ev.invalid]);
 const [w1,w2]=many.content.demand.map(d=>d.work_id);
 const lineSet=q=>skus.map(k=>({sku_id:k.id,sku_code:k.code,quantity:q,unit:'g',per_unit:q,route_node:null}));
 ev.lines=await insertEvent(many,'orden_enviada','2',{warehouse_id:W,work_ids:[w1,w2],demand:[{work_id:w1,category:'removible',warnings:[],lines:lineSet('1.5000')},{work_id:w2,category:'removible',warnings:[],lines:lineSet('2.2500')}]});
 await quarantine([ev.lines],'fallo CQB líneas');
 ev.values=await insertEvent(base,'orden_enviada','2',{warehouse_id:W,work_ids:[w1],demand:[{work_id:w1,category:'removible',warnings:[],lines:[
  {sku_id:skus[0].id,quantity:'2.5000',unit:'g',sku_code:null,per_unit:null,route_node:null},{sku_id:skus[1].id,quantity:'0.0001',unit:'g',sku_code:7},{sku_id:skus[2].id,quantity:'9999999999.9999',unit:'g',sku_code:'X'.repeat(120)}]}]});
 await quarantine([ev.values],'fallo CQB valores');
 // Evento con 22 versiones autorizadas por el comando existente (fixture por API, fuera de la interfaz).
 ev.versions=await insertEvent(base,'orden_enviada','2',critical);
 const demand=[{work_id:base.content.demand[0].work_id,lines:skus.map(k=>({sku_id:k.id,quantity:'1.2500',unit:'g'}))}];
 // III-A: contrato 2. Cada autorización parte de una cuarentena con error admitido (consumidor de
 // fixture dirigido) y usa el token vigente de la definición SQL única.
 const tokenOf=async id=>(await owner.query('SELECT public.event_state_token(laboratory_id,id,published_at,quarantined_at,next_attempt_at,attempt_count,selected_resolution_version,last_error) t FROM business_events WHERE laboratory_id=$1 AND id=$2',[L,id])).rows[0].t;
 for(let i=1;i<=22;i++) {
  await quarantine([ev.versions],'DEMANDA_CRITICA_VACIA: fixture CQB (preparación de cuarentena)');
  const r=await fixture.context.request.post(s.api('/inventario/resoluciones'),{headers:s.writeHeaders(fixture,randomUUID()),data:{contract_version:'2',event_id:ev.versions,expected_state_token:await tokenOf(ev.versions),authorized_demand:demand,reason:`motivo CQB ${i}`}});
  assert.equal(r.status(),200,await r.text());
 }
 ev.token=await insertEvent(base,'orden_enviada','2',base.content);await dispatch([ev.token],{consumers:failing('fallo CQB token'),maxAttempts:5,backoffSeconds:0});
 const sql={
  queue:async n=>(await owner.query('SELECT id FROM business_events WHERE laboratory_id=$1 AND published_at IS NULL AND quarantined_at IS NOT NULL ORDER BY sequence DESC LIMIT $2',[L,n])).rows.map(r=>r.id),
  reservations:async id=>(await owner.query(`SELECT r.id,r.quantity::text AS q,r.fulfilled::text AS f FROM stock_reservations r JOIN works w ON (w.laboratory_id,w.id)=(r.laboratory_id,r.work_id) WHERE r.laboratory_id=$1 AND r.source_event_id=$2 ORDER BY w.position,r.sku_id,r.id`,[L,id])).rows,
  audits:async id=>(await owner.query('SELECT id FROM resume_audit WHERE laboratory_id=$1 AND event_id=$2 ORDER BY created_at DESC,id DESC',[L,id])).rows.map(r=>r.id),
  counts:async()=>(await owner.query(`SELECT (SELECT count(*) FROM operations)::int o,(SELECT count(*) FROM event_resolutions)::int r,(SELECT count(*) FROM resume_audit)::int a,(SELECT count(*) FROM stock_reservations)::int s,
   (SELECT count(*) FROM event_deliveries)::int d,(SELECT count(*) FROM business_events)::int e,(SELECT count(*) FROM stock_movements)::int m`)).rows[0],
 };
 const page=watch(admin.page);
 const region=name=>page.getByRole('region',{name,exact:true});
 const rows=(name,attr)=>region(name).locator('tbody tr').evaluateAll((rs,a)=>rs.map(r=>r.getAttribute(a)),attr);
 const openEvent=async id=>{await page.goto(`${origin}/inventario/cuarentena/${id}`);await page.getByRole('article',{name:`Evento ${id}`}).waitFor();};
 const apiJson=async(who,p)=>{const r=await who.context.request.get(s.api(p));return {status:r.status(),json:r.status()===200?await r.json():null};};
 const report={};

 await t.test('B01 acceso autorizado: navegación, bandeja y detalle coinciden con la API y PostgreSQL',async()=>{
  await page.goto(`${origin}/alta-local`);
  await page.getByRole('link',{name:'Cuarentena de inventario',exact:true}).click();
  await page.waitForURL(/\/inventario\/cuarentena$/);
  await region('Bandeja de cuarentena').locator('tbody tr').first().waitFor();
  const expected=await sql.queue(20);
  assert.deepEqual(await rows('Bandeja de cuarentena','data-event-id'),expected);
  const api=await apiJson(admin,'/inventario/eventos/cuarentena?limit=20');
  assert.deepEqual(api.json.items.map(i=>i.event_id),expected);
  const row=region('Bandeja de cuarentena').locator(`tr[data-event-id="${ev.values}"]`);
  if(await row.count()) {await page.getByRole('link',{name:`Abrir evento ${ev.values}`}).click();await page.getByRole('article',{name:`Evento ${ev.values}`}).waitFor();}
  else await openEvent(ev.values);
  const h=(await apiJson(admin,`/inventario/eventos/${ev.values}`)).json;
  const article=page.getByRole('article',{name:`Evento ${ev.values}`});
  assert.equal(await page.locator('[data-event-state]').getAttribute('data-event-state'),h.state.state);
  assert.equal(await article.getAttribute('data-state-token'),h.state.state_token);
  assert.equal(await region('Estado actual').locator('[data-error-code]').getAttribute('data-error-code'),h.error.code);
  assert.ok((await region('Datos del evento').innerText()).includes(h.event.order_id));
  await shot(page,'B01-bandeja-detalle.png');
 });

 await t.test('B02 autorización: sin sesión, sin permiso, alcance incorrecto, ruta directa, revocación y 401 sin repoblar',async()=>{
  const root=origin;
  const guest=await s.visitor();watch(guest.page);
  await guest.page.goto(`${root}/inventario/cuarentena/${ev.known}`);
  await guest.page.getByText('Sesión ausente o vencida. Identifíquese con el proveedor OIDC local de ensayo.').waitFor();
  assert.equal(await guest.page.locator('tbody tr').count(),0);
  const reader=await s.actor('LECTOR SIN RESOLVER CQB',[['inventario.leer','laboratorio'],['ordenes.crear','solicitante_vinculado']],15000);watch(reader.page);
  await reader.page.goto(`${root}/alta-local`);await reader.page.getByRole('heading',{name:'Innovatech · Órdenes'}).waitFor();
  await reader.page.getByRole('button',{name:'Cerrar sesión'}).waitFor();
  assert.equal(await reader.page.getByRole('link',{name:'Cuarentena de inventario'}).count(),0,'sin la capacidad no hay acceso en la navegación');
  await reader.page.goto(`${root}/inventario/cuarentena/${ev.known}`);
  await reader.page.getByRole('alert',{name:'Acceso denegado'}).waitFor();
  assert.equal(await reader.page.locator('tbody tr').count(),0);await shot(reader.page,'B02-acceso-denegado.png');
  const scoped=await s.actor('RESOLVER ALCANCE INCORRECTO CQB',[['inventario.resolver','solicitante_vinculado']],15000);watch(scoped.page);
  await scoped.page.goto(`${root}/inventario/cuarentena`);await scoped.page.getByRole('alert',{name:'Acceso denegado'}).waitFor();
  // Revocación con la pantalla abierta y una respuesta real retenida que llega después del 403.
  const revoked=await s.actor('ADMIN REVOCADO CQB',RESOLVER,15000);const rp=watch(revoked.page);
  await rp.goto(`${root}/inventario/cuarentena/${ev.versions}`);await rp.getByRole('article',{name:`Evento ${ev.versions}`}).waitFor();
  const b=await barrier(rp,'**/api/v1/inventario/eventos/**',u=>u.pathname.endsWith('/auditoria'));
  try {
   await rp.getByRole('button',{name:'Consultar auditoría'}).click();
   await until(()=>b.held.length===1,'auditoría retenida');
   await owner.query('DELETE FROM user_grants WHERE id=$1',[revoked.grantIds['inventario.resolver']]);
   await rp.getByRole('button',{name:'Actualizar bandeja'}).click();
   await rp.getByRole('alert',{name:'Acceso denegado'}).waitFor();
   b.release();await until(()=>b.delivered===1,'respuesta tardía entregada');await settle(rp);
   assert.equal(await rp.locator('[data-audit-id]').count(),0,'la respuesta tardía no repuebla datos');
   assert.equal(await rp.locator('tbody tr').count(),0);assert.equal(await rp.getByRole('article').count(),0);
  } finally {await b.remove();}
  // 401: sesión revocada con la pantalla abierta.
  const expired=await s.actor('ADMIN SESIÓN VENCIDA CQB',RESOLVER,15000);const ep=watch(expired.page);
  await ep.goto(`${root}/inventario/cuarentena/${ev.known}`);await ep.getByRole('article',{name:`Evento ${ev.known}`}).waitFor();
  await owner.query('UPDATE sessions SET revoked=true WHERE laboratory_id=$1 AND user_id=$2',[L,expired.id]);
  await ep.getByRole('button',{name:'Actualizar evento'}).click();
  await ep.getByRole('alert',{name:'Sesión requerida'}).waitFor();
  assert.equal(await ep.getByRole('article').count(),0);assert.equal(await ep.locator('tbody tr').count(),0);
 });

 await t.test('B03 estados y errores: cinco estados, error conocido y no clasificado, texto peligroso oculto, snapshot inválido consultable',async()=>{
  const states={[base.id]:'procesado',[ev.pending]:'pendiente',[ev.backoff]:'backoff',[ev.known]:'cuarentena',[ev.deferred]:'diferido'};
  for(const [id,state] of Object.entries(states)) {
   await openEvent(id);assert.equal(await page.locator('[data-event-state]').getAttribute('data-event-state'),state,id);
  }
  await openEvent(ev.deferred);assert.ok((await region('Estado actual').innerText()).includes('Tipo diferido: espera a que exista un consumidor para su tipo. No es un error.'));
  await openEvent(ev.backoff);assert.ok((await region('Estado actual').innerText()).includes('el momento real depende del ciclo del procesador'));
  await openEvent(base.id);assert.ok((await region('Estado actual').innerText()).includes('No significa envío a un broker externo.'));
  await openEvent(ev.known);
  assert.equal(await region('Estado actual').locator('[data-error-code]').getAttribute('data-error-code'),'DEMANDA_CRITICA_VACIA');
  assert.ok((await region('Estado actual').innerText()).includes('Candidata a resolución (informativo).'));
  assert.equal(await page.getByRole('button',{name:/autoriz|reanud|publicar|cerrar intención/i}).count(),0,'sin acciones fuera de alcance');
  await openEvent(ev.unclassified);assert.equal(await region('Estado actual').locator('[data-error-code]').getAttribute('data-error-code'),'ERROR_NO_CLASIFICADO');
  for(const id of [ev.dangerous,ev.html]) {await openEvent(id);await clean(page);}
  assert.equal(await region('Estado actual').locator('[data-error-code]').getAttribute('data-error-code'),'ERROR_NO_CLASIFICADO');
  await openEvent(ev.invalid);
  assert.ok((await region('Datos del evento').innerText()).includes('Inválido'));
  await page.getByRole('button',{name:'Consultar trabajos'}).click();
  await region('Trabajos del snapshot').locator('tbody tr').nth(1).waitFor();
  assert.deepEqual(await rows('Trabajos del snapshot','data-ordinal'),['1','2']);
  assert.equal(await region('Trabajos del snapshot').locator('[data-value-state="invalido"]').count()>=2,true);
  await shot(page,'B03-snapshot-invalido.png');
  // La cola completa (con los textos peligrosos) tampoco los expone.
  await page.goto(`${origin}/inventario/cuarentena`);await region('Bandeja de cuarentena').locator('tbody tr').first().waitFor();await clean(page);
 });

 await t.test('B04 paginación: doble activación, una petición e incorporación por cursor, identidad y orden contra PostgreSQL',async()=>{
  await page.goto(`${origin}/inventario/cuarentena`);
  const queue=region('Bandeja de cuarentena');await queue.locator('tbody tr').first().waitFor();
  const b=await barrier(page,'**/api/v1/inventario/eventos/**',u=>u.searchParams.has('cursor'));
  try {
   const more=queue.locator('[data-paginator="bandeja"]');
   await doubleActivate(more);await until(()=>b.held.length>=1,'página 2 retenida');await settle(page);
   assert.equal(await more.getAttribute('aria-busy'),'true');
   b.release();await until(()=>b.delivered===b.requests.length,'entregas');await settle(page);
   assert.equal(b.requests.length,1,`peticiones de la página 2: ${b.requests.length}`);
   const doubleQueue=b.requests.length;
   b.hold=false;await more.click();await until(async()=>(await queue.locator('tbody tr').count())===60,'página 3');
   const got=await rows('Bandeja de cuarentena','data-event-id');
   assert.deepEqual(got,await sql.queue(60));assert.equal(new Set(got).size,60);
   report.bandeja={requests_on_double_activation:doubleQueue,rows_after_page3:got.length,unique:new Set(got).size};
   // Trabajos (25) y reservas (≥25) de una orden real.
   b.requests.length=0;b.delivered=0;b.hold=true;
   await openEvent(many.id);
   await page.getByRole('button',{name:'Consultar trabajos'}).click();await region('Trabajos del snapshot').locator('tbody tr').nth(19).waitFor();
   await doubleActivate(region('Trabajos del snapshot').locator('[data-paginator="trabajos"]'));
   await until(()=>b.held.length>=1,'trabajos 2 retenida');b.release();await until(()=>b.delivered===b.requests.length,'entregas');await settle(page);
   const works=await region('Trabajos del snapshot').locator('tbody tr td:nth-child(2)').allInnerTexts();
   assert.equal(b.requests.length,1);assert.deepEqual(works,many.content.demand.map(d=>d.work_id));
   report.trabajos={requests:b.requests.length,rows:works.length,unique:new Set(works).size};
   b.hold=false;
   await page.getByRole('button',{name:'Consultar reservas'}).click();await region('Reservas del evento').locator('tbody tr').nth(19).waitFor();
   await region('Reservas del evento').locator('[data-paginator="reservas"]').click();
   const expectedRes=await sql.reservations(many.id);
   await until(async()=>(await region('Reservas del evento').locator('tbody tr').count())===expectedRes.length,'reservas completas');
   assert.deepEqual(await rows('Reservas del evento','data-reservation-id'),expectedRes.map(r=>r.id));
   // Versiones (22) y auditoría (22) de un evento con resoluciones reales.
   await openEvent(ev.versions);
   await page.getByRole('button',{name:'Consultar versiones'}).click();await region('Versiones de resolución').locator('tbody tr').nth(9).waitFor();
   b.hold=true;b.requests.length=0;b.delivered=0;
   await doubleActivate(region('Versiones de resolución').locator('[data-paginator="resoluciones"]'));
   await until(()=>b.held.length>=1,'versiones 2 retenida');b.release();await until(()=>b.delivered===b.requests.length,'entregas');await settle(page);
   assert.equal(b.requests.length,1);b.hold=false;
   await region('Versiones de resolución').locator('[data-paginator="resoluciones"]').click();
   await until(async()=>(await region('Versiones de resolución').locator('tbody tr').count())===22,'22 versiones');
   assert.deepEqual(await rows('Versiones de resolución','data-version'),Array.from({length:22},(_,i)=>String(22-i)));
   await page.getByRole('button',{name:'Consultar auditoría'}).click();await region('Auditoría de reanudaciones').locator('tbody tr').nth(19).waitFor();
   await region('Auditoría de reanudaciones').locator('[data-paginator="auditoria"]').click();
   await until(async()=>(await region('Auditoría de reanudaciones').locator('tbody tr').count())===22,'22 auditorías');
   assert.deepEqual(await rows('Auditoría de reanudaciones','data-audit-id'),await sql.audits(ev.versions));
   // Contenido de la versión 22: 60 líneas en dos páginas.
   await page.getByRole('button',{name:'Ver contenido de la versión 22'}).click();
   await region('Contenido de la versión 22').locator('tbody tr').nth(49).waitFor();
   await region('Contenido de la versión 22').locator('[data-paginator="version"]').click();
   await until(async()=>(await region('Contenido de la versión 22').locator('tbody tr').count())===60,'60 líneas');
   assert.deepEqual(await region('Contenido de la versión 22').locator('td[data-field="sku_id"]').allInnerTexts(),skus.map(k=>k.id));
  } finally {await b.remove();console.log('B04',JSON.stringify(report));}
 });

 await t.test('B05 respuestas tardías: evento, trabajo y versión; una petición antigua no libera la exclusión nueva',async()=>{
  // Evento A retenido, se abre B, se libera A: B intacto.
  const b=await barrier(page,'**/api/v1/inventario/eventos/**',u=>u.pathname.endsWith(`/${ev.known}`));
  try {
   await page.goto(`${origin}/inventario/cuarentena/${ev.known}`);
   await until(()=>b.held.length===1,'cabecera A retenida');
   await page.evaluate(id=>{history.pushState({},'',`/inventario/cuarentena/${id}`);dispatchEvent(new PopStateEvent('popstate'));},ev.unclassified);
   await page.getByRole('article',{name:`Evento ${ev.unclassified}`}).waitFor();
   b.release();await until(()=>b.delivered===1,'A entregada');await settle(page);
   assert.equal(await page.getByRole('article').count(),1);
   assert.equal(await page.getByRole('article').getAttribute('aria-label'),`Evento ${ev.unclassified}`);
  } finally {await b.remove();}
  // Trabajo 1 (más) retenido; se cambia al trabajo 2; la exclusión de 2 no la libera la respuesta de 1.
  await openEvent(ev.lines);
  await page.getByRole('button',{name:'Consultar trabajos'}).click();await region('Trabajos del snapshot').locator('tbody tr').nth(1).waitFor();
  await page.getByRole('button',{name:'Ver líneas del trabajo 1'}).click();await region('Líneas del trabajo 1').locator('tbody tr').nth(49).waitFor();
  const lb=await barrier(page,'**/api/v1/inventario/eventos/**',u=>u.pathname.includes('/trabajos/')&&u.searchParams.has('cursor'));
  const five={};
  try {
   await region('Líneas del trabajo 1').locator('[data-paginator="lineas"]').click();await until(()=>lb.held.length===1,'más de 1 retenida');
   await page.getByRole('button',{name:'Ver líneas del trabajo 2'}).click();await region('Líneas del trabajo 2').locator('tbody tr').nth(49).waitFor();
   const more2=region('Líneas del trabajo 2').locator('[data-paginator="lineas"]');
   await doubleActivate(more2);await until(()=>lb.held.length===2,'más de 2 retenida');
   assert.equal(lb.requests.length,2,'una petición de 1 y una de 2');
   lb.release(id=>id.includes('/trabajos/1/'));await until(()=>lb.delivered===1,'1 entregada');await settle(page);
   await doubleActivate(more2);await settle(page);
   assert.equal(lb.requests.length,2,'la respuesta antigua no liberó la exclusión de 2');
   lb.release();await until(()=>lb.delivered===2,'2 entregada');await settle(page);
   const qty=await region('Líneas del trabajo 2').locator('td[data-field="quantity"]').allInnerTexts();
   assert.equal(qty.length,60);assert.ok(qty.every(v=>v==='2.2500'),'solo filas del trabajo 2');
   assert.deepEqual(await region('Líneas del trabajo 2').locator('td[data-field="sku_id"]').allInnerTexts(),skus.map(k=>k.id));
   five.lineas={requests:lb.requests.length,rows:qty.length};
  } finally {await lb.remove();}
  // Versión 22 retenida; se cambia a la 21: la 21 intacta.
  await openEvent(ev.versions);
  await page.getByRole('button',{name:'Consultar versiones'}).click();await region('Versiones de resolución').locator('tbody tr').nth(1).waitFor();
  const vb=await barrier(page,'**/api/v1/inventario/eventos/**',u=>u.pathname.endsWith('/resoluciones/22/lineas'));
  try {
   await page.getByRole('button',{name:'Ver contenido de la versión 22'}).click();await until(()=>vb.held.length===1,'v22 retenida');
   await page.getByRole('button',{name:'Ver contenido de la versión 21'}).click();await region('Contenido de la versión 21').locator('tbody tr').nth(49).waitFor();
   vb.release();await until(()=>vb.delivered===1,'v22 entregada');await settle(page);
   assert.equal(await page.getByRole('region',{name:'Contenido de la versión 22'}).count(),0);
   assert.equal(await region('Contenido de la versión 21').locator('tbody tr').count(),50);
  } finally {await vb.remove();console.log('B05',JSON.stringify(five));}
 });

 await t.test('B06 fallo de transporte: filas y cursor conservados, reintento sin duplicar, sin escrituras de negocio',async()=>{
  const before=await sql.counts();
  await openEvent(many.id);
  await page.getByRole('button',{name:'Consultar reservas'}).click();await region('Reservas del evento').locator('tbody tr').nth(19).waitFor();
  const b=await barrier(page,'**/api/v1/inventario/eventos/**',u=>u.pathname.endsWith('/reservas')&&u.searchParams.has('cursor'));
  try {
   b.hold=false;b.abortNext=true;
   await region('Reservas del evento').locator('[data-paginator="reservas"]').click();
   await region('Reservas del evento').getByText('Fallo de transporte al consultar. Puede reintentar.').waitFor();
   assert.equal(await region('Reservas del evento').locator('tbody tr').count(),20,'filas conservadas');
   await region('Reservas del evento').getByRole('button',{name:'Reintentar'}).click();
   const expected=await sql.reservations(many.id);
   await until(async()=>(await region('Reservas del evento').locator('tbody tr').count())===expected.length,'reintento completo');
   const got=await rows('Reservas del evento','data-reservation-id');
   assert.deepEqual(got,expected.map(r=>r.id));assert.equal(new Set(got).size,got.length);
   assert.equal(b.requests.length,2,'una petición abortada y una reintentada con el mismo cursor');assert.equal(b.requests[0],b.requests[1]);
  } finally {await b.remove();}
  assert.deepEqual(await sql.counts(),before,'consultar no escribe datos de negocio');
 });

 await t.test('B07 cambio de estado: aviso al consultar otra sección y actualización coherente',async()=>{
  await openEvent(ev.token);
  const t1=await page.getByRole('article').getAttribute('data-state-token');
  await dispatch([ev.token],{consumers:failing('fallo CQB token'),maxAttempts:5,backoffSeconds:0});     // flujo real dirigido
  await page.getByRole('button',{name:'Consultar trabajos'}).click();
  await page.getByText('El estado del evento cambió; actualice.').waitFor();
  await shot(page,'B07-aviso-cambio.png');
  await page.getByRole('button',{name:'Actualizar evento'}).click();
  await page.getByRole('article',{name:`Evento ${ev.token}`}).waitFor();
  const h=(await apiJson(admin,`/inventario/eventos/${ev.token}`)).json;
  assert.equal(await page.getByRole('article').getAttribute('data-state-token'),h.state.state_token);assert.notEqual(h.state.state_token,t1);
  assert.equal(await page.getByText('El estado del evento cambió; actualice.').count(),0);
  assert.equal(await region('Trabajos del snapshot').locator('tbody tr').count(),0,'secciones anteriores invalidadas');
  await page.getByRole('button',{name:'Consultar trabajos'}).waitFor();
  assert.equal(await region('Estado actual').locator('dt:text-is("Intentos") + dd').innerText(),String(h.state.attempt_count));assert.equal(h.state.attempt_count,2);
 });

 await t.test('B08 valores exactos, nulos e inválidos diferenciados, secciones vacías, teclado y ninguna escritura',async()=>{
  await openEvent(ev.values);
  await page.getByRole('button',{name:'Consultar trabajos'}).click();
  await page.getByRole('button',{name:'Ver líneas del trabajo 1'}).click();
  const lines=region('Líneas del trabajo 1');await lines.locator('tbody tr').nth(2).waitFor();
  assert.deepEqual(await lines.locator('td[data-field="quantity"]').allInnerTexts(),['2.5000','0.0001','9999999999.9999'],'cantidades exactas como texto');
  const code=f=>lines.locator(`tbody tr:nth-child(${f}) td[data-field="sku_code"] span`).getAttribute('data-value-state');
  assert.deepEqual([await code(1),await code(2),await code(3)],['nulo','invalido','fuera_de_contrato']);
  assert.deepEqual([await lines.locator('tbody tr:nth-child(1) td[data-field="sku_code"]').innerText(),await lines.locator('tbody tr:nth-child(2) td[data-field="sku_code"]').innerText(),await lines.locator('tbody tr:nth-child(3) td[data-field="sku_code"]').innerText()],['Sin valor','Valor inválido','Fuera de contrato']);
  // Reservas: cantidad y surtido exactos frente a PostgreSQL.
  await openEvent(base.id);await page.getByRole('button',{name:'Consultar reservas'}).click();
  const res=region('Reservas del evento');await res.locator('tbody tr').first().waitFor();
  const expected=await sql.reservations(base.id);
  assert.deepEqual(await res.locator('td[data-field="quantity"]').allInnerTexts(),expected.map(r=>r.q));
  assert.deepEqual(await res.locator('td[data-field="fulfilled"]').allInnerTexts(),expected.map(r=>r.f));
  // Secciones vacías, activadas con el teclado. (IV: la auditoría incluye cierres de intención; su texto vacío lo refleja.)
  await openEvent(ev.pending);
  for(const [button,section,text] of [['Consultar versiones','Versiones de resolución','El evento no tiene resoluciones.'],['Consultar auditoría','Auditoría de reanudaciones','Sin reanudaciones ni cierres registrados.'],['Consultar reservas','Reservas del evento','El evento no ha creado reservas.']]) {
   const target=page.getByRole('button',{name:button,exact:true});
   let focused=false;
   for(let i=0;i<60&&!focused;i++) {await page.keyboard.press('Tab');focused=await target.evaluate(el=>el===document.activeElement);}
   assert.ok(focused,`${button} alcanzable con Tab`);
   await page.keyboard.press('Enter');await region(section).getByText(text).waitFor();
  }
  await shot(page,'B08-secciones-vacias.png');
  assert.deepEqual(writes,[],'la interfaz no emitió escrituras ni llamó a autorización o cierre');
  for(const body of apiBodies) for(const f of FORBIDDEN) assert.ok(!body.includes(f),`respuesta de API contiene «${f}»`);
  console.log('B08',JSON.stringify({apiResponses:apiBodies.length,writes:writes.length}));
 });
});
