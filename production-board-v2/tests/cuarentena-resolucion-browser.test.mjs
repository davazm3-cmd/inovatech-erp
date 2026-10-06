import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {mkdir} from 'node:fs/promises';
import {startStack,origin} from './surtido-browser-stack.mjs';
import {evidenceRun} from './evidence-run.mjs';

// Incremento III-B · preparar, autorizar, recuperar y cerrar desde la interfaz, en NAVEGADOR REAL
// (Chromium) contra backend y PostgreSQL reales. Opt-in: INNOVATECH_CUARENTENA_BROWSER=1 con
// APP_MODE=local-synthetic APP_PROFILE=h021 APP_H021_DATABASE=regression y Node 22. Sesiones
// SINTÉTICAS por cookie (no son evidencia OIDC; eso es el incremento V). Solo se intercepta
// TRANSPORTE (retener, descartar o abortar respuestas reales); nunca se fabrica un resultado.
// El dispatcher solo se ejecuta dirigido a eventos del fixture.
const enabled=process.env.INNOVATECH_CUARENTENA_BROWSER==='1';
// Capturas por ejecución (tests/evidence-run.mjs): nunca en la carpeta histórica de la entrega original.
const run=evidenceRun('cuarentena-III-B');
const RESOLVER=[['inventario.resolver','laboratorio'],['ordenes.crear','solicitante_vinculado']];

test('Incremento III-B · resolución desde la interfaz en navegador real',{skip:!enabled,timeout:900000},async t=>{
 const s=await startStack(t,'CRB');const {owner,runtime,config,L,W}=s;
 const {createDispatcher}=await import('../apps/api/src/dispatcher.js');
 const tag=randomUUID().slice(0,8);
 const shot=(page,name)=>run.shot(page,name);
 const until=async(fn,what,ms=20000)=>{const end=Date.now()+ms;for(;;){if(await fn()) return;if(Date.now()>end) throw new Error('tiempo agotado: '+what);await new Promise(r=>setTimeout(r,25));}};
 const settle=page=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
 const report={};

 // ── Fixtures propios ──────────────────────────────────────────────────────────────────────
 const fixture=await s.actor('FIXTURE RESOLUCIÓN CRB',RESOLVER);
 const m=await s.ownSku('1');
 const skus=[];
 for(let i=0;i<25;i++) {const id=randomUUID(),code=`SKU-CRB-${tag}-${String(i).padStart(2,'0')}`;await owner.query("INSERT INTO skus(laboratory_id,id,code,display_name,unit,synthetic) VALUES($1,$2,$3,'Material fixture III-B · SINTÉTICO','g',true)",[L,id,code]);skus.push({id,code});}
 const failing=text=>({orden_enviada:[{name:'crb_fail',handle:async()=>{throw new Error(text);}}]});
 const dispatch=(ids,opts={})=>createDispatcher(runtime,config,{eventIds:ids,batch:ids.length,onError:()=>{},...opts}).tick();
 const quarantine=async(id,text='DEMANDA_CRITICA_VACIA: fixture CRB (preparación de cuarentena)')=>assert.equal((await dispatch([id],{maxAttempts:1,consumers:failing(text)})).quarantined,1);
 const tokenOf=async id=>(await owner.query('SELECT public.event_state_token(laboratory_id,id,published_at,quarantined_at,next_attempt_at,attempt_count,selected_resolution_version,last_error) t FROM business_events WHERE laboratory_id=$1 AND id=$2',[L,id])).rows[0].t;
 async function criticalEvent({works=1,content,text}={}) {
  const r=await s.reserve(fixture,Array.from({length:works},()=>m.work()));
  const base=(await owner.query("SELECT * FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND type='orden_enviada'",[L,r.order_id])).rows[0];
  const target=works-1;
  const c=content?content(base):{...base.content,demand:base.content.demand.map((d,i)=>i===target?{...d,category:'fija',lines:[],recipe_version:null,warnings:['empty_recipe_detected']}:d)};
  const id=randomUUID();
  await owner.query("INSERT INTO business_events(laboratory_id,id,order_id,actor_id,operation_id,type,revision,schema_version,content) VALUES($1,$2,$3,$4,$5,'orden_enviada',2,'2',$6)",[L,id,base.order_id,base.actor_id,base.operation_id,c]);
  await quarantine(id,...(text?[text]:[]));
  return {id,order_id:base.order_id,works:base.content.demand.map(d=>d.work_id),ordinal:works};
 }
 async function apiAuthorize(who,ev,sku=skus[24]) {
  const r=await who.context.request.post(s.api('/inventario/resoluciones'),{headers:s.writeHeaders(who,randomUUID()),data:{contract_version:'2',event_id:ev.id,expected_state_token:await tokenOf(ev.id),
   authorized_demand:[{work_id:ev.works[ev.ordinal-1],lines:[{sku_id:sku.id,quantity:'1',unit:'g'}]}],reason:'autorización de fixture CRB'}});
  assert.equal(r.status(),200,await r.text());
 }
 const db={
  resolutions:async id=>(await owner.query('SELECT version,authorized_by,authorized_demand,reason FROM event_resolutions WHERE laboratory_id=$1 AND event_id=$2 ORDER BY version',[L,id])).rows,
  audits:async id=>(await owner.query('SELECT actor_id,operation_id,new_selected_version FROM resume_audit WHERE laboratory_id=$1 AND event_id=$2 ORDER BY created_at',[L,id])).rows,
  selected:async id=>(await owner.query('SELECT selected_resolution_version v,published_at IS NOT NULL published FROM business_events WHERE id=$1',[id])).rows[0],
  op:async(actorId,key)=>(await owner.query('SELECT status,http_status,result FROM operations WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3',[L,actorId,key])).rows[0]??null,
  ops:async actorId=>(await owner.query("SELECT operation_id,status FROM operations WHERE laboratory_id=$1 AND actor_id=$2 AND command='autorizarYReanudar' ORDER BY created_at",[L,actorId])).rows,
  closures:async key=>(await owner.query('SELECT actor_id,event_id,reason FROM resolucion_intent_closures WHERE laboratory_id=$1 AND operation_id=$2',[L,key])).rows,
  reservations:async id=>(await owner.query('SELECT r.id,r.quantity::text q FROM stock_reservations r JOIN works w ON (w.laboratory_id,w.id)=(r.laboratory_id,r.work_id) WHERE r.source_event_id=$1 ORDER BY w.position,r.sku_id,r.id',[id])).rows,
 };
 // ── Interfaz ──────────────────────────────────────────────────────────────────────────────
 function watch(page) {
  const log={posts:[],closes:[],consults:[]};
  page.on('request',r=>{const u=new URL(r.url());
   if(r.method()==='POST'&&u.pathname==='/api/v1/inventario/resoluciones') log.posts.push({key:r.headers()['idempotency-key'],body:r.postData()});
   if(r.method()==='POST'&&u.pathname.endsWith('/cerrar')) log.closes.push(u.pathname.split('/').at(-2));
   if(r.method()==='GET'&&u.pathname.startsWith('/api/v1/inventario/resoluciones/operaciones/')) log.consults.push(u.pathname.split('/').at(-1));});
  return log;
 }
 const panel=page=>page.getByRole('region',{name:'Resolución de demanda',exact:true});
 const phase=page=>panel(page).locator('[data-flow-phase]').getAttribute('data-flow-phase');
 // Diagnóstico: al agotar el tiempo se informa la última fase observada y las referencias locales.
 const waitPhase=async(page,p,ms)=>{let last=null;try {await until(async()=>(last=await phase(page).catch(()=>null))===p,`fase ${p}`,ms);}
  catch(e) {const r=await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.includes(':resolucion:')).length).catch(()=>'?');throw new Error(`${e.message}; última fase observada: ${last}; referencias locales: ${r}`);}};
 const openEvent=async(page,id)=>{await page.goto(`${origin}/inventario/cuarentena/${id}`);await page.getByRole('article',{name:`Evento ${id}`}).waitFor();};
 async function prepare(page,{sku=skus[0],quantity='2.5000',reason='motivo CRB',ordinal=1}={}) {
  await panel(page).getByRole('button',{name:'Preparar resolución',exact:true}).click();
  const draft=page.getByRole('group',{name:'Borrador de resolución'});await draft.waitFor();
  assert.equal(await draft.getByRole('checkbox',{name:`Incluir trabajo ${ordinal}`}).isChecked(),true,'trabajo que requiere cobertura preincluido');
  await draft.getByLabel('Buscar SKU',{exact:true}).fill(sku.code);await draft.getByRole('button',{name:'Buscar',exact:true}).click();
  await draft.getByRole('button',{name:`Añadir ${sku.code}`,exact:true}).click();
  await draft.getByLabel(`Cantidad de ${sku.code} en trabajo ${ordinal}`,{exact:true}).fill(quantity);
  await draft.getByLabel('Motivo de la resolución',{exact:true}).fill(reason);
  await draft.getByRole('button',{name:'Revisar resolución',exact:true}).click();
  await page.getByRole('group',{name:'Resumen de la resolución'}).waitFor();
 }
 const authorizeButton=page=>panel(page).getByRole('button',{name:'Autorizar resolución',exact:true});
 const refs=page=>page.evaluate(()=>Object.keys(localStorage).filter(k=>k.includes(':resolucion:')).map(k=>JSON.parse(localStorage.getItem(k))));
 async function intercept(page,pattern,fn) {await page.route(pattern,fn);return ()=>page.unroute(pattern,fn).catch(()=>{});}

 const admin=await s.actor('ADMIN RESOLUCIÓN CRB',RESOLVER,20000);const page=admin.page;const log=watch(page);

 await t.test('B01 preparar, revisar y autorizar: una resolución, una auditoría y la versión seleccionada',async()=>{
  const ev=await criticalEvent();const token=await tokenOf(ev.id);
  await openEvent(page,ev.id);await prepare(page,{quantity:'2.5000',reason:'motivo B01'});
  await shot(page,'B01-resumen.png');
  await authorizeButton(page).click();await waitPhase(page,'confirmada');
  assert.equal(await panel(page).getByRole('status').filter({hasText:'Resolución autorizada'}).first().innerText(),'Resolución autorizada (versión 1); consulte el estado de procesamiento.');
  const [post]=log.posts.slice(-1);const body=JSON.parse(post.body);
  assert.deepEqual(body,{contract_version:'2',event_id:ev.id,expected_state_token:token,authorized_demand:[{work_id:ev.works[0],lines:[{sku_id:skus[0].id,quantity:'2.5000',unit:'g'}]}],reason:'motivo B01'});
  const res=await db.resolutions(ev.id);assert.equal(res.length,1);assert.deepEqual([res[0].version,res[0].authorized_by,res[0].reason],[1,admin.id,'motivo B01']);
  assert.deepEqual(res[0].authorized_demand,body.authorized_demand);
  assert.deepEqual(await db.audits(ev.id),[{actor_id:admin.id,operation_id:post.key,new_selected_version:1}]);
  assert.equal((await db.selected(ev.id)).v,1);
  assert.deepEqual(await refs(page),[],'referencia olvidada tras resultado definitivo');
  report.B01={key:post.key,version:1};
  // B02 · procesamiento posterior dirigido al evento propio.
  assert.equal(await panel(page).locator('[data-processing]').count(),0,'sin estado de procesamiento hasta una lectura posterior');
  await panel(page).getByRole('button',{name:'Actualizar estado del evento'}).click();
  await until(async()=>(await panel(page).locator('[data-processing]').getAttribute('data-processing').catch(()=>null))==='pendiente','pendiente tras autorizar');
  assert.equal((await dispatch([ev.id])).published,1);
  await panel(page).getByRole('button',{name:'Actualizar estado del evento'}).click();
  await until(async()=>(await panel(page).locator('[data-processing]').getAttribute('data-processing').catch(()=>null))==='procesado','procesado');
  assert.ok((await panel(page).innerText()).includes('Resolución autorizada (versión 1)'),'la autorización se distingue del procesamiento');
  await page.getByRole('button',{name:'Consultar reservas'}).click();
  const expected=await db.reservations(ev.id);assert.equal(expected.length,1);
  await page.getByRole('region',{name:'Reservas del evento'}).locator(`tr[data-reservation-id="${expected[0].id}"]`).waitFor();
  assert.equal(await page.getByRole('region',{name:'Reservas del evento'}).locator('td[data-field="quantity"]').innerText(),'2.5000');
  await shot(page,'B02-procesado.png');
 });

 await t.test('B03 doble activación: una intención, una autorización',async()=>{
  const ev=await criticalEvent();await openEvent(page,ev.id);await prepare(page);
  const before=log.posts.length;const held=[];
  const release=await intercept(page,'**/api/v1/inventario/resoluciones',async route=>{const r=await route.fetch();await new Promise(open=>held.push(open));await route.fulfill({response:r});});
  try {
   await authorizeButton(page).evaluate(b=>{b.click();b.click();});
   await until(()=>held.length===1,'POST retenido');await settle(page);
   assert.equal(log.posts.length-before,1,'una sola petición');held.forEach(o=>o());
   await waitPhase(page,'confirmada');
  } finally {held.forEach(o=>o());await release();}
  assert.equal((await db.resolutions(ev.id)).length,1);assert.equal((await db.audits(ev.id)).length,1);
  // Revisión 3 (C10): una sola operación del actor para ese evento.
  assert.equal((await owner.query("SELECT count(*)::int n FROM operations WHERE laboratory_id=$1 AND actor_id=$2 AND command='autorizarYReanudar' AND result->>'event_id'=$3",[L,admin.id,ev.id])).rows[0].n,1);
  report.B03={posts:log.posts.length-before,resolutions:1,operaciones:1};
 });

 await t.test('B04 dos administradores con el mismo token: uno gana, el otro ESTADO_CAMBIADO y conserva el borrador sin actualizar el token',async()=>{
  const ev=await criticalEvent();const token=await tokenOf(ev.id);
  const other=await s.actor('ADMIN 2 RESOLUCIÓN CRB',RESOLVER,20000);const p2=other.page;const log2=watch(p2);
  await openEvent(page,ev.id);await prepare(page,{reason:'gana A'});
  await openEvent(p2,ev.id);await prepare(p2,{sku:skus[1],reason:'pierde B'});
  await authorizeButton(page).click();await waitPhase(page,'confirmada');
  await authorizeButton(p2).click();await waitPhase(p2,'rechazada');
  assert.equal(await panel(p2).locator('[data-rejection-code]').getAttribute('data-rejection-code'),'ESTADO_CAMBIADO');
  assert.equal(JSON.parse(log2.posts[0].body).expected_state_token,token,'B envió el token con el que preparó');
  await panel(p2).getByRole('button',{name:'Preparar otra intención'}).click();
  await panel(p2).getByRole('button',{name:'Revisar borrador con el estado actual'}).waitFor();
  assert.equal(log2.posts.length,1,'sin reenvío automático');
  await p2.getByRole('button',{name:'Actualizar evento'}).click();await p2.getByRole('article',{name:`Evento ${ev.id}`}).waitFor();
  assert.equal(await panel(p2).getByRole('button',{name:'Revisar borrador con el estado actual'}).isDisabled(),true,'el evento ya no admite resolución: el borrador no se reactiva');
  assert.equal(log2.posts.length,1);
  const res=await db.resolutions(ev.id);assert.deepEqual(res.map(r=>[r.version,r.authorized_by,r.reason]),[[1,admin.id,'gana A']]);
  assert.equal((await db.op(other.id,log2.posts[0].key)).result.code,'ESTADO_CAMBIADO');
  await shot(p2,'B04-estado-cambiado.png');
 });

 await t.test('B05 el evento se publica antes del envío: EVENTO_PUBLICADO, sin autorización adicional',async()=>{
  const ev=await criticalEvent();await openEvent(page,ev.id);await prepare(page);
  await apiAuthorize(fixture,ev);assert.equal((await dispatch([ev.id])).published,1);
  const before=log.posts.length;
  await authorizeButton(page).click();await waitPhase(page,'rechazada');
  assert.equal(await panel(page).locator('[data-rejection-code]').getAttribute('data-rejection-code'),'EVENTO_PUBLICADO');
  assert.equal(log.posts.length-before,1);
  const res=await db.resolutions(ev.id);assert.deepEqual(res.map(r=>r.authorized_by),[fixture.id],'solo la autorización del fixture');
  // Revisión 3 (C6/D6): texto visible y selección sin cambios.
  assert.ok((await panel(page).innerText()).includes('El evento ya fue procesado; consulte su estado. No se intentará otra autorización.'));
  assert.deepEqual(await db.selected(ev.id),{v:1,published:true},'selección de la autorización del fixture, sin cambios');
 });

 await t.test('B06 respuesta del POST perdida después del COMMIT: recuperación confirmed sin segunda versión',async()=>{
  const ev=await criticalEvent();await openEvent(page,ev.id);await prepare(page);
  let discarded=null;const postsBefore=log.posts.length;
  const release=await intercept(page,'**/api/v1/inventario/resoluciones',async route=>{const r=await route.fetch();discarded=r.status();await route.abort('failed');});
  try {await authorizeButton(page).focus();await page.keyboard.press('Enter');await page.keyboard.press('Enter');await waitPhase(page,'incierto');} finally {await release();}
  assert.equal(log.posts.length-postsBefore,1,'activación con teclado repetida: una sola intención y una sola petición');
  assert.equal(discarded,200,'el servidor confirmó; la respuesta se descartó en el transporte');
  assert.ok(!(await panel(page).innerText()).includes('Resolución autorizada'),'sin éxito supuesto');
  assert.equal((await refs(page)).length,1,'referencia conservada');
  const before=log.posts.length;
  await panel(page).getByRole('button',{name:'Consultar resultado'}).click();await waitPhase(page,'confirmada');
  assert.equal(log.posts.length,before,'sin reenvío');
  assert.equal((await db.resolutions(ev.id)).length,1);
  report.B06={descartada:discarded,recuperada:'confirmed'};
  // B13 · confirmación conservada si falla el refresco posterior.
  const release2=await intercept(page,'**/api/v1/inventario/eventos/*',route=>new URL(route.request().url()).pathname===`/api/v1/inventario/eventos/${ev.id}`?route.abort('failed'):route.fallback());
  try {
   await panel(page).getByRole('button',{name:'Actualizar estado del evento'}).click();
   await panel(page).getByText('La información del evento no pudo actualizarse; la autorización sigue confirmada.').waitFor();
   assert.ok((await panel(page).innerText()).includes('Resolución autorizada (versión 1)'));
   await shot(page,'B13-refresco-fallido.png');
  } finally {await release2();}
 });

 await t.test('B07 POST retenido antes del backend, recarga sin payload, unknown y cierre explícito; entrega tardía rechazada',async()=>{
  const ev=await criticalEvent();await openEvent(page,ev.id);await prepare(page);
  // Cronología diagnóstica SANEADA (sin cabeceras, cookies, CSRF ni cuerpos): se escribe siempre y,
  // en fallo, se acompaña de captura. No se usa la traza de Playwright porque registra cabeceras.
  const t0=Date.now(),timeline=[],mark=(kind,x={})=>timeline.push({ms:Date.now()-t0,kind,...x});
  const route=u=>{const q=new URL(u).pathname;return q.startsWith('/api/v1/inventario/resoluciones')?q.replace(/[0-9a-f-]{36}/g,'<id>'):null;};
  const onReq=q=>{const r=route(q.url());if(r) mark('peticion',{metodo:q.method(),ruta:r});};
  const onFail=q=>{const r=route(q.url());if(r) mark('peticion_fallida',{metodo:q.method(),ruta:r,error:q.failure()?.errorText??null});};
  const onRes=async x=>{const r=route(x.url());if(!r) return;let negocio=null;try {const j=await x.json();negocio=j.status??j.code??null;} catch {}mark('respuesta',{metodo:x.request().method(),ruta:r,http:x.status(),negocio});};
  const onConsole=m=>{if(m.type()==='error') mark('consola_error',{texto:m.text().slice(0,200)});};
  const onPageError=e=>mark('error_pagina',{texto:String(e.message).slice(0,200)});
  page.on('request',onReq);page.on('requestfailed',onFail);page.on('response',onRes);page.on('console',onConsole);page.on('pageerror',onPageError);
  let polling=true,lastPhase;const poller=(async()=>{while(polling){const f=await phase(page).catch(()=>null);if(f!==lastPhase){lastPhase=f;mark('fase',{fase:f});}await new Promise(r=>setTimeout(r,25));}})();
  const reference=async key=>page.evaluate(([actor,ev,k])=>{const v=localStorage.getItem(`innovatech.local-order-operation:resolucion:${actor}:${ev}`);if(v===null) return {existe:false};try {return {existe:true,misma_clave:JSON.parse(v).operation_id===k};} catch {return {existe:true,legible:false};}},[admin.id,ev.id,key]).catch(()=>({existe:'?'}));
  let key=null,ok=false;
  try {
   // Retención con barrera explícita: el manejador NO devuelve la ruta sin gestionarla (Playwright la
   // continuaría hacia la red al retirar el interceptor: causa demostrada de la intermitencia, ver
   // docs/evidence/aceptacion-piloto-cierre). Al liberar la barrera se aborta; nunca se continúa.
   let heldRequest=null,openGate;const gate=new Promise(r=>openGate=r);let settled;const handled=new Promise(r=>settled=r);
   const handler=async route=>{heldRequest=route.request();mark('interceptor_retiene');try {await gate;await route.abort('failed').catch(()=>{});mark('interceptor_aborta');} finally {settled();}};
   await page.route('**/api/v1/inventario/resoluciones',handler);
   let late;
   try {
    await authorizeButton(page).click();await until(()=>heldRequest,'POST retenido');
    key=heldRequest.headers()['idempotency-key'];late={body:heldRequest.postData(),csrf:heldRequest.headers()['x-csrf-token']};
    mark('referencia_antes_de_recargar',await reference(key));
    mark('recarga_inicio');await page.reload();await page.getByRole('article',{name:`Evento ${ev.id}`}).waitFor();mark('recarga_fin');
   } finally {openGate();if(heldRequest) await handled;await page.unroute('**/api/v1/inventario/resoluciones',handler).catch(()=>{});mark('interceptor_retirado');}
   assert.equal(await db.op(admin.id,key),null,'la petición retenida nunca llegó al backend');
   mark('operacion_en_bd',{existe:false});mark('referencia_tras_recargar',await reference(key));
   await waitPhase(page,'incierto');
   assert.ok((await panel(page).innerText()).includes('resultado todavía no determinado'));
   assert.ok((await panel(page).innerText()).includes('no se reconstruye ni se reenvía'));
   await panel(page).getByRole('button',{name:'Cerrar intención…'}).click();
   assert.ok((await panel(page).innerText()).includes('Cerrar esta intención impide que su clave se ejecute posteriormente. No resuelve el evento ni cancela la orden. Si la autorización ya terminó, se mostrará su resultado.'));
   await panel(page).getByLabel('Motivo del cierre',{exact:true}).fill('petición perdida en la red');
   await shot(page,'B07-confirmar-cierre.png');
   await panel(page).getByRole('button',{name:'Confirmar cierre de la intención'}).click();await waitPhase(page,'cerrada');
   assert.deepEqual(await db.closures(key),[{actor_id:admin.id,event_id:ev.id,reason:'petición perdida en la red'}]);
   const r=await page.context().request.post(s.api('/inventario/resoluciones'),{headers:{'Content-Type':'application/json','X-CSRF-Token':late.csrf,'Idempotency-Key':key,Origin:origin},data:late.body});
   mark('entrega_tardia',{http:r.status()});
   assert.deepEqual([r.status(),(await r.json()).code],[409,'OPERACION_CERRADA'],'entrega tardía de la misma petición rechazada');
   assert.equal((await db.resolutions(ev.id)).length,0);assert.equal(await db.op(admin.id,key),null);
   report.B07={key,cierre:'closed',tardia:'OPERACION_CERRADA'};ok=true;
  } finally {
   polling=false;await poller;
   page.off('request',onReq);page.off('requestfailed',onFail);page.off('response',onRes);page.off('console',onConsole);page.off('pageerror',onPageError);
   // Captura de fallo y cronología en el directorio de la ejecución (creación exclusiva, sin sobrescritura).
   if(!ok) await run.shot(page,'B07-fallo.png').catch(()=>{});
   run.writeJson('B07-cronologia.json',{corrida:run.dir.split('/').at(-1),resultado:ok?'aprobada':'fallida',evento:ev.id,clave:key,cronologia:timeline});
  }
 });

 await t.test('B08 la autorización gana antes del cierre: la pantalla muestra confirmed, nunca intención cerrada',async()=>{
  const ev=await criticalEvent();await openEvent(page,ev.id);await prepare(page);
  const release=await intercept(page,'**/api/v1/inventario/resoluciones',async route=>{await route.fetch();await route.abort('failed');});
  try {await authorizeButton(page).click();await waitPhase(page,'incierto');} finally {await release();}
  await panel(page).getByRole('button',{name:'Cerrar intención…'}).click();
  await panel(page).getByLabel('Motivo del cierre',{exact:true}).fill('intento de cierre');
  await panel(page).getByRole('button',{name:'Confirmar cierre de la intención'}).click();await waitPhase(page,'confirmada');
  assert.ok(!(await panel(page).innerText()).includes('Intención cerrada'));
  const key=log.posts.at(-1).key;assert.deepEqual(await db.closures(key),[]);assert.equal((await db.resolutions(ev.id)).length,1);
 });

 await t.test('B09 respuesta del cierre perdida después del COMMIT: recuperación closed y un solo cierre',async()=>{
  const ev=await criticalEvent();await openEvent(page,ev.id);await prepare(page);
  const r1=await intercept(page,'**/api/v1/inventario/resoluciones',route=>route.abort('failed'));   // no llega al backend
  try {await authorizeButton(page).click();await waitPhase(page,'incierto');} finally {await r1();}
  const key=log.posts.at(-1).key;let closeStatus=null;
  const r2=await intercept(page,'**/api/v1/inventario/resoluciones/operaciones/*/cerrar',async route=>{const r=await route.fetch();closeStatus=r.status();await route.abort('failed');});
  try {
   await panel(page).getByRole('button',{name:'Cerrar intención…'}).click();
   await panel(page).getByLabel('Motivo del cierre',{exact:true}).fill('cierre con respuesta perdida');
   await panel(page).getByRole('button',{name:'Confirmar cierre de la intención'}).click();await waitPhase(page,'cierre_incierto');
  } finally {await r2();}
  assert.equal(closeStatus,200);
  assert.ok(!(await panel(page).innerText()).includes('Intención cerrada'),'no se declara closed sin respuesta');
  await panel(page).getByRole('button',{name:'Consultar resultado'}).click();await waitPhase(page,'cerrada');
  assert.equal((await db.closures(key)).length,1);
 });

 await t.test('B10 fallo de consulta, 403 y sesión vencida: sin reenvío, sin rechazo inventado y referencia conservada',async()=>{
  const who=await s.actor('ADMIN CONSULTA CRB',RESOLVER,20000);const p=who.page;const l=watch(p);
  const ev=await criticalEvent();await openEvent(p,ev.id);await prepare(p);
  const r1=await intercept(p,'**/api/v1/inventario/resoluciones',route=>route.abort('failed'));
  try {await authorizeButton(p).click();await waitPhase(p,'incierto');} finally {await r1();}
  const key=l.posts[0].key;
  const r2=await intercept(p,'**/api/v1/inventario/resoluciones/operaciones/*',route=>route.abort('failed'));
  try {await panel(p).getByRole('button',{name:'Consultar resultado'}).click();await waitPhase(p,'fallo_consulta');} finally {await r2();}
  assert.ok((await panel(p).innerText()).includes('la referencia se conserva'));assert.ok(!(await panel(p).innerText()).includes('rechazada'));
  assert.deepEqual((await refs(p)).map(r=>r.operation_id),[key]);
  await owner.query('DELETE FROM user_grants WHERE id=$1',[who.grantIds['inventario.resolver']]);
  await panel(p).getByRole('button',{name:'Consultar resultado'}).click();
  await p.getByRole('alert',{name:'Acceso denegado'}).waitFor();
  assert.equal(await p.getByRole('region',{name:'Resolución de demanda'}).count(),0,'datos protegidos retirados');
  assert.deepEqual((await refs(p)).map(r=>r.operation_id),[key],'referencia conservada tras 403');
  await owner.query('UPDATE sessions SET revoked=true WHERE laboratory_id=$1 AND user_id=$2',[L,who.id]);
  await p.reload();await p.getByText('Sesión ausente o vencida. Identifíquese con el proveedor OIDC local de ensayo.').waitFor();
  assert.deepEqual((await refs(p)).map(r=>r.operation_id),[key],'referencia conservada tras sesión vencida');
  assert.equal(l.posts.length,1,'nunca se reenvió');assert.equal(await db.op(who.id,key),null);
  await shot(p,'B10-sesion-vencida.png');
 });

 await t.test('B11 cambio de actor y navegación con respuestas retenidas: aislamiento de intenciones',async()=>{
  const a=await s.actor('ADMIN A CRB',RESOLVER,20000),b=await s.actor('ADMIN B CRB',RESOLVER,20000);
  const e1=await criticalEvent(),e2=await criticalEvent();const pa=a.page,la=watch(pa);
  await openEvent(pa,e1.id);await prepare(pa);
  const r1=await intercept(pa,'**/api/v1/inventario/resoluciones',route=>route.abort('failed'));
  try {await authorizeButton(pa).click();await waitPhase(pa,'incierto');} finally {await r1();}
  const keyA=la.posts[0].key;
  // Navegación: la consulta automática de e1 queda retenida; se abre e2; se libera e1.
  const held=[];
  const r2=await intercept(pa,'**/api/v1/inventario/resoluciones/operaciones/*',async route=>{const r=await route.fetch();await new Promise(o=>held.push(o));await route.fulfill({response:r}).catch(()=>{});});
  try {
   await pa.reload();await until(()=>held.length===1,'consulta de e1 retenida');
   await pa.evaluate(id=>{history.pushState({},'',`/inventario/cuarentena/${id}`);dispatchEvent(new PopStateEvent('popstate'));},e2.id);
   await pa.getByRole('article',{name:`Evento ${e2.id}`}).waitFor();
   held.forEach(o=>o());await settle(pa);
   assert.equal(await phase(pa),'inactivo','e2 intacto');assert.equal(await pa.locator('[data-outcome]').count(),0);
  } finally {held.forEach(o=>o());await r2();}
  // Cambio de actor en el mismo navegador: la sesión B no recupera ni cierra la intención de A.
  const cookieB=(await b.context.cookies()).find(c=>c.name==='innovatech_session');
  await a.context.addCookies([{...cookieB}]);
  const before=la.consults.length;
  await pa.goto(`${origin}/inventario/cuarentena/${e1.id}`);await pa.getByRole('article',{name:`Evento ${e1.id}`}).waitFor();
  assert.equal(await phase(pa),'inactivo','B no presenta la intención de A');
  assert.equal(la.consults.length,before,'B no consulta la clave de A');assert.equal(la.closes.length,0);
  assert.deepEqual((await refs(pa)).map(r=>[r.actor_id,r.operation_id]),[[a.id,keyA]],'la referencia de A permanece, ligada a A');
  report.B11={keyA,aislamiento:true};
 });

 await t.test('B12 trabajos y SKU en varias páginas; snapshot inválido y límite del comando explicados',async()=>{
  const ev=await criticalEvent({works:55});
  await openEvent(page,ev.id);
  await panel(page).getByRole('button',{name:'Preparar resolución',exact:true}).click();
  const draft=page.getByRole('group',{name:'Borrador de resolución'});await draft.waitFor();
  const ids=await draft.locator('tr[data-draft-work]').evaluateAll(r=>r.map(x=>x.getAttribute('data-draft-work')));
  assert.deepEqual(ids,ev.works,'55 trabajos de dos páginas, sin duplicados');assert.equal(new Set(ids).size,55);
  assert.equal(await draft.getByRole('checkbox',{name:'Incluir trabajo 55'}).isChecked(),true);
  await draft.getByLabel('Buscar SKU',{exact:true}).fill(`SKU-CRB-${tag}-`);await draft.getByRole('button',{name:'Buscar',exact:true}).click();
  await draft.getByRole('button',{name:`Añadir ${skus[0].code}`}).waitFor();
  await draft.locator('[data-paginator="skus"]').click();await draft.getByRole('button',{name:`Añadir ${skus[24].code}`}).waitFor();
  const listed=await draft.locator('li[data-sku-id]').evaluateAll(r=>r.map(x=>x.getAttribute('data-sku-id')));
  assert.deepEqual(listed,skus.map(k=>k.id),'25 SKU de dos páginas, sin duplicados');
  await draft.getByRole('button',{name:`Añadir ${skus[23].code}`}).click();
  await draft.getByLabel(`Cantidad de ${skus[23].code} en trabajo 55`).fill('0.0001');
  await draft.getByLabel('Motivo de la resolución').fill('motivo B12');await draft.getByRole('button',{name:'Revisar resolución'}).click();
  await authorizeButton(page).click();await waitPhase(page,'confirmada');
  assert.deepEqual((await db.resolutions(ev.id))[0].authorized_demand,[{work_id:ev.works[54],lines:[{sku_id:skus[23].id,quantity:'0.0001',unit:'g'}]}]);
  // Snapshot inválido: detalle consultable y preparación bloqueada con explicación.
  const bad=await criticalEvent({content:()=>({demand:[1],work_ids:[]})});await openEvent(page,bad.id);
  await panel(page).getByText('El snapshot del evento no es utilizable para preparar una resolución; el detalle sigue consultable.').waitFor();
  assert.equal(await panel(page).getByRole('button',{name:'Preparar resolución'}).count(),0);
  // Límite del comando: un trabajo con 201 líneas no se incluye (sin truncar).
  const big=await criticalEvent({works:2,content:base=>({...base.content,demand:[{...base.content.demand[0],lines:Array.from({length:201},(_,i)=>({sku_id:randomUUID(),sku_code:`X-${i}`,quantity:'1',unit:'g',per_unit:'1',route_node:null}))},
   {...base.content.demand[1],category:'fija',lines:[],recipe_version:null,warnings:['empty_recipe_detected']}]})});
  await openEvent(page,big.id);await panel(page).getByRole('button',{name:'Preparar resolución',exact:true}).click();
  await page.getByRole('group',{name:'Borrador de resolución'}).getByRole('checkbox',{name:'Incluir trabajo 1'}).click();   // click, no check(): la casilla NO debe cambiar (bloqueo)
  await panel(page).getByText('El trabajo 1 tiene 201 líneas; el comando admite 200.').waitFor();
  assert.equal(await page.getByRole('group',{name:'Borrador de resolución'}).getByRole('checkbox',{name:'Incluir trabajo 1'}).isChecked(),false);
  await shot(page,'B12-limite.png');
 });

 await t.test('B14 rechazo definitivo, cierre con fallo transitorio e intención nueva: transiciones y claves distintas',async()=>{
  const ev=await criticalEvent();await openEvent(page,ev.id);await prepare(page,{reason:'intento 1'});
  const start=log.posts.length;
  await apiAuthorize(fixture,ev);                                        // el estado cambia antes del envío
  await authorizeButton(page).click();await waitPhase(page,'rechazada');
  assert.equal(await panel(page).locator('[data-rejection-code]').getAttribute('data-rejection-code'),'ESTADO_CAMBIADO');
  await quarantine(ev.id);                                               // nueva cuarentena real dirigida
  await panel(page).getByRole('button',{name:'Preparar otra intención'}).click();
  await page.getByRole('button',{name:'Actualizar evento'}).click();await page.getByRole('article',{name:`Evento ${ev.id}`}).waitFor();
  await panel(page).getByRole('button',{name:'Revisar borrador con el estado actual'}).click();
  await page.getByRole('group',{name:'Borrador de resolución'}).getByRole('button',{name:'Revisar resolución'}).click();
  const r1=await intercept(page,'**/api/v1/inventario/resoluciones',route=>route.abort('failed'));
  try {await authorizeButton(page).click();await waitPhase(page,'incierto');} finally {await r1();}
  let failedClose=0;
  const r2=await intercept(page,'**/api/v1/inventario/resoluciones/operaciones/*/cerrar',async route=>{if(failedClose++===0) return route.abort('failed');return route.fallback();});
  try {
   await panel(page).getByRole('button',{name:'Cerrar intención…'}).click();
   await panel(page).getByLabel('Motivo del cierre',{exact:true}).fill('cierre con fallo transitorio');
   await panel(page).getByRole('button',{name:'Confirmar cierre de la intención'}).click();await waitPhase(page,'cierre_incierto');
   await panel(page).getByRole('button',{name:'Reintentar el mismo cierre'}).click();await waitPhase(page,'cerrada');
  } finally {await r2();}
  await panel(page).getByRole('button',{name:'Preparar otra intención'}).click();
  await prepare(page,{sku:skus[2],reason:'intento 3'});
  await authorizeButton(page).click();await waitPhase(page,'confirmada');
  const keys=log.posts.slice(start).map(p=>p.key);
  assert.equal(keys.length,3);assert.equal(new Set(keys).size,3,'claves distintas por intención');
  assert.deepEqual(log.closes.slice(-2),[keys[1],keys[1]],'el reintento del cierre usó la misma clave');
  assert.equal((await db.op(admin.id,keys[0])).result.code,'ESTADO_CAMBIADO');
  assert.deepEqual((await db.closures(keys[1])).map(c=>c.reason),['cierre con fallo transitorio']);assert.equal(await db.op(admin.id,keys[1]),null);
  assert.equal((await db.op(admin.id,keys[2])).status,'confirmed');
  report.B14={claves:keys,estados:['rechazada ESTADO_CAMBIADO','cerrada','confirmada']};
  await shot(page,'B14-confirmada.png');
 });
  // ── Revisión 3: brechas de interfaz (diseño en docs/evidence/aceptacion-piloto-r3/20-disenio-pruebas.md) ──────
 await t.test('B15 (C7) resolución que deja de ser válida: mensaje de dominio sin texto SQL y sin efectos',async()=>{
  const ev=await criticalEvent();const id=randomUUID(),code=`SKU-CRB-C7-${tag}`;
  await owner.query("INSERT INTO skus(laboratory_id,id,code,display_name,unit,synthetic) VALUES($1,$2,$3,'Material fixture C7 · SINTÉTICO','g',true)",[L,id,code]);
  await openEvent(page,ev.id);await prepare(page,{sku:{id,code},reason:'motivo C7'});
  await owner.query('UPDATE skus SET active=false WHERE laboratory_id=$1 AND id=$2',[L,id]);   // catálogo: el SKU deja de estar activo
  await authorizeButton(page).click();await waitPhase(page,'rechazada');
  const code409=await panel(page).locator('[data-rejection-code]').getAttribute('data-rejection-code');
  const text=await panel(page).innerText();
  assert.equal(code409,'RESOLUCION_INCONSISTENTE');assert.ok(text.includes('La demanda autorizada no es válida para este evento.'));
  for(const f of ['SELECT','INSERT','violates','sku_id','P0001','inactivo']) assert.ok(!text.includes(f),`sin texto técnico «${f}»`);
  assert.deepEqual([(await db.resolutions(ev.id)).length,(await db.audits(ev.id)).length],[0,0]);
  await shot(page,'B15-C7-dominio.png');
 });

 await t.test('B16 (C9) concesión revocada con el formulario abierto: al autorizar, 403, acceso denegado y datos retirados, sin efectos',async()=>{
  const ev=await criticalEvent();const who=await s.actor('ADMIN C9 CRB',RESOLVER,20000);const p9=who.page;const log9=watch(p9);
  await openEvent(p9,ev.id);await prepare(p9,{reason:'motivo C9'});
  await owner.query('DELETE FROM user_grants WHERE id=$1',[who.grantIds['inventario.resolver']]);
  const responses=[];p9.on('response',r=>{if(r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/v1/inventario/resoluciones') responses.push(r.status());});
  await authorizeButton(p9).click();
  await p9.getByRole('alert',{name:'Acceso denegado'}).waitFor();
  assert.deepEqual(responses,[403]);
  assert.equal(await p9.getByRole('article',{name:`Evento ${ev.id}`}).count(),0,'la vista del evento se retiró');
  assert.equal(await p9.getByRole('region',{name:'Resolución de demanda'}).count(),0,'datos protegidos retirados');
  assert.equal(await db.op(who.id,log9.posts[0].key),null,'sin operación');
  assert.deepEqual([(await db.resolutions(ev.id)).length,(await db.audits(ev.id)).length],[0,0]);
  await shot(p9,'B16-C9-denegado.png');
 });

 await t.test('B17 (D9) error no resoluble: el detalle lo explica y no ofrece preparar',async()=>{
  const ev=await criticalEvent({text:'fallo libre no resoluble CRB '+tag});
  await openEvent(page,ev.id);
  await page.getByText('No es candidata a resolución.',{exact:false}).first().waitFor();
  assert.equal(await panel(page).getByRole('button',{name:'Preparar resolución',exact:true}).count(),0);
  assert.equal(await page.locator('[data-event-state]').getAttribute('data-event-state'),'cuarentena');
  await shot(page,'B17-D9-no-resoluble.png');
 });

 await t.test('B18 (G5) el estado cambia entre páginas de la preparación: se explica y no se ofrece autorizar',async()=>{
  const ev=await criticalEvent({works:55});
  await openEvent(page,ev.id);
  const before=(await db.ops(admin.id)).length;
  let held=false,open,settled=()=>{};const gate=new Promise(r=>open=r),handled=new Promise(r=>settled=r);
  const pattern=`**/api/v1/inventario/eventos/${ev.id}/trabajos?*`;
  // Barrera explícita: la página 2 se retiene y, al liberarse, se continúa hacia el servidor (lee el estado NUEVO).
  const handler=async route=>{if(!new URL(route.request().url()).searchParams.has('cursor')) return route.fallback();held=true;try {await gate;await route.continue();} finally {settled();}};
  await page.route(pattern,handler);
  try {
   await panel(page).getByRole('button',{name:'Preparar resolución',exact:true}).click();
   await until(()=>held,'página 2 retenida');
   await apiAuthorize(fixture,ev);          // otro actor cambia el estado mientras la página 2 está retenida
  } finally {open();if(held) await handled;await page.unroute(pattern,handler);}
  await panel(page).getByText('El estado del evento cambió durante la preparación; actualice el evento y vuelva a preparar.').waitFor();
  assert.equal(await authorizeButton(page).count(),0,'no se ofrece autorizar');
  assert.equal(await page.getByRole('group',{name:'Resumen de la resolución'}).count(),0);
  assert.equal((await db.ops(admin.id)).length,before,'ninguna operación del actor de la interfaz');
  await shot(page,'B18-G5-estado-cambiado.png');
 });

 await t.test('B19 (C8) tras reanudar y volver a cuarentena, la versión 1 sigue visible como seleccionada',async()=>{
  const ev=await criticalEvent();await apiAuthorize(fixture,ev);
  const failAgain={orden_enviada:[{name:'crb_refail',handle:async()=>{throw new Error('FALLO_TRAS_REANUDAR: fixture CRB');}}]};
  for(let i=1;i<=5;i++) {const r=await dispatch([ev.id],{maxAttempts:5,backoffSeconds:0,consumers:failAgain});assert.equal(i<5?r.failed:r.quarantined,1,`tick ${i}`);}
  await openEvent(page,ev.id);
  assert.equal(await page.locator('[data-event-state]').getAttribute('data-event-state'),'cuarentena');
  const versions=page.getByRole('region',{name:'Versiones de resolución'});
  await versions.getByRole('button',{name:'Consultar versiones'}).click();
  const row=versions.locator('tr[data-version="1"]');await row.waitFor();
  assert.match(await row.innerText(),/^1\s+Sí/);
  assert.deepEqual(await db.selected(ev.id),{v:1,published:false});
  await shot(page,'B19-C8-version-visible.png');
 });
 console.log('III-B',JSON.stringify(report));
});
