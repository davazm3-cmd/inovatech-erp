import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {mkdtemp,writeFile,readFile,rm,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {startStack,origin} from './surtido-browser-stack.mjs';
import {openReception,chooseMaterial,addNewLot,reviewReception,recDb} from './recepcion-browser-helpers.mjs';
import {evidenceRun} from './evidence-run.mjs';

// Incremento V · aceptación integral del recorrido de cuarentena con OIDC REAL. Keycloak efímero
// propio (contenedor, realm único, 127.0.0.1:58089, sin volumen) detenido al terminar; API 3112 y
// Vite 3012 del arnés existente, cuyo issuer se sustituye por el efímero. Las sesiones las crea el
// callback OIDC real: esta suite NO inserta sesiones ni inyecta cookies. El dispatcher solo se
// ejecuta dirigido a eventos propios con el consumidor REAL. Costura declarada: backoffSeconds 0
// (opción existente de createDispatcher) para no esperar el backoff real; intentos y transacciones
// son reales. Solo se intercepta transporte. No se registran contraseñas, cookies, tokens ni CSRF.
const enabled=process.env.INNOVATECH_CUARENTENA_OIDC==='1';
// Capturas por ejecución (tests/evidence-run.mjs): nunca en la carpeta histórica de la entrega original.
const run=evidenceRun('cuarentena-V');
const RESOLVER=[['ordenes.crear','solicitante_vinculado'],['ordenes.leer','solicitante_vinculado'],['inventario.resolver','laboratorio']];
const LECTOR=[['ordenes.crear','solicitante_vinculado'],['ordenes.leer','solicitante_vinculado'],['inventario.leer','laboratorio']];
// Revisión 3 (recorrido A): almacenista con recepción, surtido y lectura de inventario.
const ALMACEN=[['ordenes.crear','solicitante_vinculado'],['ordenes.leer','solicitante_vinculado'],['inventario.surtir','laboratorio'],['inventario.recibir','laboratorio'],['inventario.leer','laboratorio']];

test('Incremento V · cuarentena con OIDC real',{skip:!enabled,timeout:900000},async t=>{
 const docker=promisify(execFile),id=randomUUID(),realmName='surtido-test-'+id,container='innovatech-oidc-test-'+id;
 const dir=await mkdtemp(path.join(tmpdir(),'innovatech-oidc-test-'));let started=false;
 t.after(async()=>{try {if(started) await docker('docker',['stop','--time','5',container]);} finally {await rm(dir,{recursive:true,force:true});}});
 const password='Sintetico-local-'+randomUUID().slice(0,8)+'!';   // solo en el realm temporal; nunca en evidencias
 const users={a:{subject:randomUUID(),username:'resolutor-a',password},b:{subject:randomUUID(),username:'resolutor-b',password},l:{subject:randomUUID(),username:'lector',password},s:{subject:randomUUID(),username:'almacenista',password}};
 const realm=JSON.parse(await readFile(new URL('../dev/keycloak/innovatech-h021-realm.json',import.meta.url),'utf8'));
 realm.realm=realmName;realm.displayName='Cuarentena OIDC · prueba efímera';
 realm.clients[0].redirectUris=[origin+'/auth/callback'];realm.clients[0].webOrigins=[origin];realm.clients[0].attributes['post.logout.redirect.uris']=origin+'/*';
 realm.users=Object.values(users).map(u=>({id:u.subject,username:u.username,firstName:u.username,lastName:'Sintético',email:`${u.username}@example.invalid`,emailVerified:true,enabled:true,requiredActions:[],credentials:[{type:'password',value:u.password,temporary:false}]}));
 await writeFile(path.join(dir,'realm.json'),JSON.stringify(realm),{mode:0o644});
 await docker('docker',['run','--detach','--rm','--pull=never','--name',container,'-p','127.0.0.1:58089:8080','--mount',`type=bind,source=${dir},target=/opt/keycloak/data/import,readonly`,
  'quay.io/keycloak/keycloak:26.7.4','start-dev','--import-realm','--hostname=http://127.0.0.1:58089']);started=true;
 const issuer='http://127.0.0.1:58089/realms/'+realmName,deadline=Date.now()+150000;
 for(;;) {
  try {const r=await fetch(issuer+'/.well-known/openid-configuration',{signal:AbortSignal.timeout(2000)});if(r.ok) break;} catch { /* arranque en curso */ }
  if(Date.now()>deadline) throw new Error('Keycloak de prueba no quedó disponible');await new Promise(r=>setTimeout(r,1000));
 }
 const s=await startStack(t,'V',{issuer});const {owner,runtime,config,L}=s;
 assert.equal(config.issuer,issuer,'el backend usa exclusivamente el Keycloak efímero');
 const {createDispatcher,defaultConsumers}=await import('../apps/api/src/dispatcher.js');
 const tag=randomUUID().slice(0,8);
 const shot=(page,name)=>run.shot(page,name);
 const until=async(fn,what,ms=20000)=>{const end=Date.now()+ms;for(;;){if(await fn()) return;if(Date.now()>end) throw new Error('tiempo agotado: '+what);await new Promise(r=>setTimeout(r,25));}};
 const report={issuer_origin:new URL(issuer).origin,fixtures:{},interceptaciones:[]};

 // ── Fixtures del propietario (identificados en el informe) ────────────────────────────────
 // Ítem crítico (removible) con variante dental-v1/total y versión de receta SIN líneas: receta vacía
 // real del catálogo; no usa el filtro synthetic-v1 que otras suites cuentan.
 const itemId=randomUUID(),skuId=randomUUID(),skuCode=`SKU-V-${tag}`,itemName=`Prótesis total sin receta · fixture V ${tag}`;
 {const c=await owner.connect();
  try {
   await c.query('BEGIN');
   await c.query("INSERT INTO catalog_items(laboratory_id,id,category) VALUES($1,$2,'removible')",[L,itemId]);
   await c.query("INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic) VALUES($1,$2,1,$3,'conjunto_sintetico','dental-v1/total',true)",[L,itemId,itemName]);
   await c.query("INSERT INTO recipe_versions(laboratory_id,catalog_item_id,catalog_item_version,recipe_version,reason,synthetic) VALUES($1,$2,1,1,$3,true)",[L,itemId,`receta vacía fixture V ${tag}`]);
   await c.query('INSERT INTO recipes(laboratory_id,catalog_item_id,catalog_item_version,current_recipe_version) VALUES($1,$2,1,1)',[L,itemId]);
   await c.query("INSERT INTO skus(laboratory_id,id,code,display_name,unit,synthetic) VALUES($1,$2,$3,'Material fixture V · SINTÉTICO','g',true)",[L,skuId,skuCode]);
   await c.query('COMMIT');
  } catch(e) {await c.query('ROLLBACK');throw e;} finally {c.release();}}
 report.fixtures={catalog_item:itemId,variante:'removible · dental-v1/total',receta:'versión 1 sin líneas',sku:skuCode};
 // Actores OIDC: usuario, vínculo al dentista, concesiones explícitas e identidad (issuer, subject).
 const who={a:await s.actor('RESOLUTOR A V',RESOLVER,20000,users.a),b:await s.actor('RESOLUTOR B V',RESOLVER,20000,users.b),l:await s.actor('LECTOR V',LECTOR,20000,users.l),s:await s.actor('ALMACENISTA V',ALMACEN,20000,users.s)};
 report.fixtures.actores={a:'inventario.resolver lab + ordenes.crear/leer vinculado',b:'igual que A',l:'inventario.leer lab + ordenes.crear/leer vinculado (sin inventario.resolver)'};
 // Prueba de que la sesión viene del callback OIDC: identidad del issuer efímero y cookie = sesión persistida.
 async function assertOidcSession(actor,expectedSessions=1) {
  const ident=(await owner.query('SELECT issuer,subject FROM user_identities WHERE laboratory_id=$1 AND user_id=$2',[L,actor.id])).rows;
  assert.deepEqual(ident.map(r=>r.issuer),[issuer]);
  const cookie=(await actor.context.cookies()).find(c=>c.name==='innovatech_session');assert.ok(cookie,'cookie emitida por el callback');
  const hash=createHash('sha256').update(cookie.value).digest('hex');
  const rows=(await owner.query('SELECT token_hash,revoked,extract(epoch FROM expires_at-created_at)::int AS lifetime FROM sessions WHERE laboratory_id=$1 AND user_id=$2 ORDER BY created_at',[L,actor.id])).rows;
  if(expectedSessions!==null) assert.equal(rows.length,expectedSessions,'sesiones creadas solo por el callback');
  const mine=rows.find(r=>r.token_hash===hash&&!r.revoked);
  assert.ok(mine,'la cookie corresponde a una sesión creada por el login');
  // El callback OIDC crea sesiones de 8 h (oidc.js); las sesiones sintéticas del arnés duran 1 h.
  assert.equal(mine.lifetime,8*3600,'sesión emitida por el callback OIDC, no inyectada');
 }
 for(const k of ['a','b','l','s']) await assertOidcSession(who[k]);
 // Login real en el Keycloak efímero. Con sesión SSO previa del MISMO usuario, Keycloak (prompt=login)
 // muestra la reautenticación con el usuario fijo y solo pide la contraseña; se verifica quién es.
 async function login(page,u) {
  await page.goto(origin+'/auth/login');
  assert.equal(new URL(page.url()).origin,new URL(issuer).origin,'formulario del Keycloak efímero');
  await page.locator('#password').waitFor();
  if(await page.locator('#username').isEditable().catch(()=>false)) await page.locator('#username').fill(u.username);
  else {                                                          // reautenticación: usuario fijo en un campo de solo lectura u oculto
   const shown=await page.evaluate(()=>[...document.querySelectorAll('input')].filter(i=>i.type!=='password').map(i=>i.value));
   assert.ok(shown.includes(u.username),`reautenticación del mismo usuario (${u.username})`);
  }
  await page.locator('#password').fill(u.password);await page.locator('#kc-login').click();
  await page.waitForURL(origin+'/alta-local');
 }
 // Cambio de actor: cierre de la sesión LOCAL (POST /auth/logout, revoca solo la sesión de la
 // aplicación) y cierre de la sesión SSO en Keycloak por su endpoint end_session con confirmación.
 async function logout(page,{sso=false}={}) {
  await page.goto(origin+'/alta-local');await page.getByRole('button',{name:'Cerrar sesión'}).click();
  await page.getByRole('link',{name:'Iniciar sesión'}).waitFor();
  if(sso) {
   await page.goto(issuer+'/protocol/openid-connect/logout');
   await page.locator('#kc-logout').click();
   await page.waitForLoadState('load');
  }
 }

 const US=`'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'`;
 // ── Base de datos (otra conexión) ─────────────────────────────────────────────────────────
 const db={
  event:async orderId=>(await owner.query("SELECT * FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND type='orden_enviada'",[L,orderId])).rows[0],
  row:async id=>(await owner.query('SELECT * FROM business_events WHERE id=$1',[id])).rows[0],
  resolutions:async id=>(await owner.query('SELECT version,authorized_by,authorized_demand,reason FROM event_resolutions WHERE laboratory_id=$1 AND event_id=$2 ORDER BY version',[L,id])).rows,
  audits:async id=>(await owner.query('SELECT actor_id,operation_id,new_selected_version,previous_attempt_count,previous_last_error,previous_quarantined_at FROM resume_audit WHERE laboratory_id=$1 AND event_id=$2',[L,id])).rows,
  opsFor:async(actorId,eventId)=>(await owner.query("SELECT operation_id,status,http_status,result FROM operations WHERE laboratory_id=$1 AND actor_id=$2 AND command='autorizarYReanudar' AND (result->>'event_id'=$3 OR status IS DISTINCT FROM 'confirmed')",[L,actorId,eventId])).rows,
  op:async(actorId,key)=>(await owner.query('SELECT status,result FROM operations WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3',[L,actorId,key])).rows[0]??null,
  closures:async key=>(await owner.query('SELECT actor_id,event_id,reason FROM resolucion_intent_closures WHERE laboratory_id=$1 AND operation_id=$2',[L,key])).rows,
  reservations:async id=>(await owner.query('SELECT r.id,r.sku_id,r.work_id,r.quantity::text q,r.status FROM stock_reservations r WHERE r.laboratory_id=$1 AND r.source_event_id=$2 ORDER BY r.id',[L,id])).rows,
  delivery:async id=>(await owner.query('SELECT outcome FROM event_deliveries WHERE laboratory_id=$1 AND event_id=$2',[L,id])).rows,
  // Revisión B5: valores persistidos EXACTOS; instantes como texto UTC con microsegundos (sin pasar por Date).
  exact:async id=>(await owner.query(`SELECT attempt_count,last_error,to_char(quarantined_at AT TIME ZONE 'UTC',${US}) quarantined_at,
   to_char(next_attempt_at AT TIME ZONE 'UTC',${US}) next_attempt_at,selected_resolution_version,to_char(published_at AT TIME ZONE 'UTC',${US}) published_at
   FROM business_events WHERE id=$1`,[id])).rows[0],
  auditsExact:async id=>(await owner.query(`SELECT actor_id,operation_id,reason,previous_selected_version,new_selected_version,previous_attempt_count,previous_last_error,
   to_char(previous_quarantined_at AT TIME ZONE 'UTC',${US}) previous_quarantined_at,to_char(previous_next_attempt_at AT TIME ZONE 'UTC',${US}) previous_next_attempt_at
   FROM resume_audit WHERE laboratory_id=$1 AND event_id=$2`,[L,id])).rows,
  token:async id=>(await owner.query('SELECT public.event_state_token(laboratory_id,id,published_at,quarantined_at,next_attempt_at,attempt_count,selected_resolution_version,last_error) t FROM business_events WHERE id=$1',[id])).rows[0].t,
 };
 // Consumidor REAL, dirigido, hasta cuarentena: cada tick es un intento real en su transacción.
 async function toQuarantine(eventId) {
  const ticks=[];
  for(let i=0;i<5;i++) {
   const summary=await createDispatcher(runtime,config,{eventIds:[eventId],batch:1,consumers:defaultConsumers,backoffSeconds:0,maxAttempts:5,onError:()=>{}}).tick();
   ticks.push(summary.quarantined?'cuarentena':summary.failed?'fallo':'otro');
   // Revisión 3 (B3): comprobación tras CADA intento real.
   const row=await db.row(eventId);
   assert.equal(row.attempt_count,i+1,`intento ${i+1}`);assert.equal((await db.reservations(eventId)).length,0,`sin reservas tras el intento ${i+1}`);
   assert.equal((await db.delivery(eventId)).length,0,`sin entregas tras el intento ${i+1}`);assert.equal(row.published_at,null);
   if(i<4) {assert.equal(row.quarantined_at,null);assert.ok(row.next_attempt_at,`reintento programado tras el intento ${i+1}`);}
   else {assert.ok(row.quarantined_at);assert.equal(row.next_attempt_at,null);}
  }
  return ticks;
 }
 // Orden por la API con la sesión OIDC del actor (recorridos V02–V07); V01 la captura por la interfaz.
 async function orderViaApi(actor) {
  const csrf=(await (await actor.context.request.get(s.api('/session'))).json()).csrf_token;
  const dentist=(await owner.query('SELECT dentist_id FROM user_dentist_links WHERE laboratory_id=$1 AND user_id=$2',[L,actor.id])).rows[0].dentist_id;
  const r=await actor.context.request.post(s.api('/orders'),{headers:{Origin:origin,'X-CSRF-Token':csrf,'Idempotency-Key':randomUUID()},data:{header:{patient_reference:`PACIENTE V ${tag} ${randomUUID()}`,requesting_dentist_id:dentist,origin_channel:'ensayo'},
   works:[{client_work_key:randomUUID(),category:'removible',catalog_item_id:itemId,catalog_item_version:'1',quantity:'1',unit:'conjunto_sintetico',details_schema_version:'dental-v1/total',details:{variant:'total',arch:'upper',colors:{work:{guide:'',tone:''},substrate:{guide:'',tone:''},gum:{guide:'',tone:''}},positions:[]}}]}});
  assert.equal(r.status(),201,await r.text());
  const ev=await db.event((await r.json()).order_id);
  assert.deepEqual(await toQuarantine(ev.id),['fallo','fallo','fallo','fallo','cuarentena']);
  return ev;
 }
 // ── Interfaz ──────────────────────────────────────────────────────────────────────────────
 const panel=page=>page.getByRole('region',{name:'Resolución de demanda',exact:true});
 const phase=page=>panel(page).locator('[data-flow-phase]').getAttribute('data-flow-phase');
 const waitPhase=(page,p)=>until(async()=>(await phase(page).catch(()=>null))===p,`fase ${p}`);
 const openEvent=async(page,id)=>{await page.goto(`${origin}/inventario/cuarentena/${id}`);await page.getByRole('article',{name:`Evento ${id}`}).waitFor();};
 async function prepare(page,{quantity='3.5000',reason='motivo V'}={}) {
  await panel(page).getByRole('button',{name:'Preparar resolución',exact:true}).click();
  const draft=page.getByRole('group',{name:'Borrador de resolución'});await draft.waitFor();
  assert.equal(await draft.getByRole('checkbox',{name:'Incluir trabajo 1'}).isChecked(),true);
  await draft.getByLabel('Buscar SKU',{exact:true}).fill(skuCode);await draft.getByRole('button',{name:'Buscar',exact:true}).click();
  await draft.getByRole('button',{name:`Añadir ${skuCode}`,exact:true}).click();
  await draft.getByLabel(`Cantidad de ${skuCode} en trabajo 1`,{exact:true}).fill(quantity);
  await draft.getByLabel('Motivo de la resolución',{exact:true}).fill(reason);
  await draft.getByRole('button',{name:'Revisar resolución',exact:true}).click();
  await page.getByRole('group',{name:'Resumen de la resolución'}).waitFor();
 }
 const authorizeButton=page=>panel(page).getByRole('button',{name:'Autorizar resolución',exact:true});
 const refs=page=>page.evaluate(()=>Object.keys(localStorage).filter(k=>k.includes(':resolucion:')).map(k=>JSON.parse(localStorage.getItem(k))));
 function watch(page) {
  const log={posts:[],closes:[],consults:[]};
  page.on('request',r=>{const u=new URL(r.url());
   if(r.method()==='POST'&&u.pathname==='/api/v1/inventario/resoluciones') log.posts.push({key:r.headers()['idempotency-key'],body:r.postData()});
   if(r.method()==='POST'&&u.pathname.endsWith('/cerrar')) log.closes.push(u.pathname.split('/').at(-2));
   if(r.method()==='GET'&&u.pathname.startsWith('/api/v1/inventario/resoluciones/operaciones/')) log.consults.push(u.pathname.split('/').at(-1));});
  return log;
 }
 async function closeFromUi(page,reason) {
  await panel(page).getByRole('button',{name:'Cerrar intención…'}).click();
  await panel(page).getByLabel('Motivo del cierre',{exact:true}).fill(reason);
  await panel(page).getByRole('button',{name:'Confirmar cierre de la intención'}).click();
 }
 const pa=who.a.page,la=watch(pa);

 await t.test('V01 recorrido principal: login OIDC → orden por la interfaz → cuarentena real → resolución → procesamiento de la versión autorizada → reservas',async()=>{
  // Orden capturada y enviada desde la interfaz con la sesión OIDC.
  const dentist=(await owner.query('SELECT dentist_id FROM user_dentist_links WHERE laboratory_id=$1 AND user_id=$2',[L,who.a.id])).rows[0].dentist_id;
  const patient=`PACIENTE V01 ${tag}`;
  await pa.goto(origin+'/alta-local');
  await pa.getByLabel('Paciente (referencia sintética)').fill(patient);
  await pa.getByLabel('Dentista solicitante',{exact:true}).selectOption(dentist);
  await pa.getByLabel('Variante sintética del trabajo 1',{exact:true}).selectOption(itemId);
  await pa.getByLabel('Cantidad del trabajo 1').fill('1');
  await pa.getByRole('button',{name:'Enviar orden al laboratorio',exact:true}).click();
  await pa.waitForURL(u=>/\/orders\/[a-f0-9-]+$/.test(u.pathname));
  const orderId=new URL(pa.url()).pathname.split('/').at(-1);
  await shot(pa,'V01-01-orden-enviada.png');
  const ev=await db.event(orderId);assert.ok(ev,'evento real de la orden');
  const original=structuredClone(ev.content);
  assert.equal(ev.actor_id,who.a.id);assert.equal(ev.schema_version,'2');
  assert.deepEqual([original.demand.length,original.demand[0].category,original.demand[0].lines,original.demand[0].warnings],[1,'removible',[],['empty_recipe_detected']]);
  // Procesamiento real dirigido hasta cuarentena.
  const ticks=await toQuarantine(ev.id);assert.deepEqual(ticks,['fallo','fallo','fallo','fallo','cuarentena']);
  const q=await db.row(ev.id);
  assert.deepEqual([q.attempt_count,q.published_at,q.next_attempt_at],[5,null,null]);assert.ok(q.quarantined_at);assert.match(q.last_error,/^DEMANDA_CRITICA_VACIA: /);
  assert.equal((await db.reservations(ev.id)).length,0);
  // Bandeja → detalle → preparar → revisar → autorizar.
  await pa.goto(origin+'/inventario/cuarentena');
  // Revisión 3 (B4): mensaje de catálogo y candidatura en la bandeja y en el detalle (contrato vigente: error-projection.js).
  const trow=pa.locator(`tr[data-event-id="${ev.id}"]`);await trow.waitFor();
  assert.equal(await trow.locator('[data-error-code]').getAttribute('data-error-code'),'DEMANDA_CRITICA_VACIA');
  assert.ok((await trow.innerText()).includes('Un trabajo crítico no tiene demanda de material; requiere una resolución autorizada.'));
  assert.ok((await trow.innerText()).includes('Candidata (informativo)'));
  await pa.getByRole('link',{name:`Abrir evento ${ev.id}`}).click();await pa.getByRole('article',{name:`Evento ${ev.id}`}).waitFor();
  const detailText=await pa.getByRole('article',{name:`Evento ${ev.id}`}).innerText();
  assert.ok(detailText.includes('Un trabajo crítico no tiene demanda de material; requiere una resolución autorizada.'));assert.ok(detailText.includes('Candidata a resolución (informativo).'));
  assert.equal(await pa.locator('[data-event-state]').getAttribute('data-event-state'),'cuarentena');
  const token=await db.token(ev.id);
  // Revisión B5: estado previo EXACTO conservado antes de autorizar (el token lo cubre: si cambiara, la autorización se rechazaría).
  const pre=await db.exact(ev.id);
  assert.equal(pre.last_error,q.last_error);assert.equal(pre.attempt_count,5);assert.equal(pre.selected_resolution_version,null);
  assert.match(pre.quarantined_at,/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/);assert.equal(pre.next_attempt_at,null);assert.equal(pre.published_at,null);
  report.B5={previo:pre};
  await prepare(pa,{quantity:'3.5000',reason:'receta vacía reparada · V01'});
  await shot(pa,'V01-02-resumen.png');
  await authorizeButton(pa).click();await waitPhase(pa,'confirmada');
  const post=la.posts.at(-1);assert.equal(JSON.parse(post.body).expected_state_token,token);
  // Revisión 3 (B5): texto exacto y ninguna reserva antes del tick.
  assert.ok((await panel(pa).innerText()).includes('Resolución autorizada (versión 1); consulte el estado de procesamiento.'));
  assert.equal((await db.reservations(ev.id)).length,0,'autorizar no reserva');
  // Autorización confirmada ≠ evento procesado.
  await panel(pa).getByRole('button',{name:'Actualizar estado del evento'}).click();
  await until(async()=>(await panel(pa).locator('[data-processing]').getAttribute('data-processing').catch(()=>null))==='pendiente','pendiente');
  const ops=await db.opsFor(who.a.id,ev.id);assert.deepEqual(ops.map(o=>[o.operation_id,o.status]),[[post.key,'confirmed']],'una sola operación de autorización');
  const res=await db.resolutions(ev.id);
  assert.deepEqual(res.map(r=>[r.version,r.authorized_by,r.reason]),[[1,who.a.id,'receta vacía reparada · V01']]);
  assert.deepEqual(res[0].authorized_demand,[{work_id:original.demand[0].work_id,lines:[{sku_id:skuId,quantity:'3.5000',unit:'g'}]}]);
  // Revisión B5: todos los campos previos que registra resume_audit (012: selección, contador, error, cuarentena, siguiente intento) = valores previos exactos.
  const aud=await db.auditsExact(ev.id);assert.equal(aud.length,1);
  assert.deepEqual(aud[0],{actor_id:who.a.id,operation_id:post.key,reason:'receta vacía reparada · V01',previous_selected_version:pre.selected_resolution_version,new_selected_version:1,
   previous_attempt_count:pre.attempt_count,previous_last_error:pre.last_error,previous_quarantined_at:pre.quarantined_at,previous_next_attempt_at:pre.next_attempt_at},'B5: estado previo exacto en la auditoría');
  // Oráculo SQL independiente del formato: igualdad de timestamptz a precisión completa contra el valor previo.
  assert.deepEqual((await owner.query('SELECT previous_quarantined_at=$3::timestamptz AS q,previous_next_attempt_at IS NOT DISTINCT FROM $4::timestamptz AS n,previous_last_error=$5 AS e FROM resume_audit WHERE laboratory_id=$1 AND event_id=$2',
   [L,ev.id,pre.quarantined_at,pre.next_attempt_at,pre.last_error])).rows[0],{q:true,n:true,e:true});
  // El mismo estado previo, exacto, en el resultado almacenado de la operación (evidencia sin proyectar).
  assert.deepEqual((await db.op(who.a.id,post.key)).result.previous,{selected_resolution_version:pre.selected_resolution_version,attempt_count:pre.attempt_count,
   last_error:pre.last_error,quarantined_at:pre.quarantined_at,next_attempt_at:pre.next_attempt_at},'B5: estado previo exacto en operations.result');
  // Estado posterior completo del contrato (014): selección 1, contador 0, sin cuarentena, sin error y siguiente intento inmediato (NULL = elegible).
  // last_error se LIMPIA en business_events: su texto exacto se trasladó a resume_audit y operations.result (comprobado arriba).
  const after=await db.exact(ev.id);
  assert.deepEqual(after,{attempt_count:0,last_error:null,quarantined_at:null,next_attempt_at:null,selected_resolution_version:1,published_at:null},'B5: estado posterior');
  report.B5.auditoria=aud[0];report.B5.posterior=after;
  // Procesamiento exclusivo de ese evento con el consumidor real.
  const done=await createDispatcher(runtime,config,{eventIds:[ev.id],batch:1,consumers:defaultConsumers,onError:()=>{}}).tick();assert.equal(done.published,1);
  const [delivery]=await db.delivery(ev.id);assert.equal(delivery.outcome.resolution_version,1,'se consumió exactamente la versión autorizada');
  assert.ok((await db.row(ev.id)).published_at,'publicado');
  const rs=await db.reservations(ev.id);
  assert.deepEqual(rs.map(r=>[r.sku_id,r.work_id,r.q]),[[skuId,original.demand[0].work_id,'3.5000']]);
  await panel(pa).getByRole('button',{name:'Actualizar estado del evento'}).click();
  await until(async()=>(await panel(pa).locator('[data-processing]').getAttribute('data-processing').catch(()=>null))==='procesado','procesado');
  await pa.getByRole('button',{name:'Consultar reservas'}).click();
  await pa.getByRole('region',{name:'Reservas del evento'}).locator(`tr[data-reservation-id="${rs[0].id}"]`).waitFor();
  assert.equal(await pa.getByRole('region',{name:'Reservas del evento'}).locator('td[data-field="quantity"]').innerText(),'3.5000');
  assert.deepEqual((await db.row(ev.id)).content,original,'snapshot original intacto');
  await shot(pa,'V01-03-procesado.png');
  // Revisión 3 (B7): replay con la MISMA clave y el MISMO cuerpo usando la sesión OIDC, tras el procesamiento.
  const snapshotB7=[(await db.resolutions(ev.id)).length,(await db.audits(ev.id)).length,(await db.reservations(ev.id)).map(r=>r.id),(await db.opsFor(who.a.id,ev.id)).length];
  const csrfA=(await (await who.a.context.request.get(s.api('/session'))).json()).csrf_token;
  const replay=await who.a.context.request.post(s.api('/inventario/resoluciones'),{headers:{Origin:origin,'X-CSRF-Token':csrfA,'Idempotency-Key':post.key,'Content-Type':'application/json'},data:post.body});
  assert.equal(replay.status(),200);
  const stored=await (await who.a.context.request.get(s.api(`/inventario/resoluciones/operaciones/${post.key}`))).json();
  assert.deepEqual(await replay.json(),stored.receipt,'mismo recibo');
  assert.deepEqual([(await db.resolutions(ev.id)).length,(await db.audits(ev.id)).length,(await db.reservations(ev.id)).map(r=>r.id),(await db.opsFor(who.a.id,ev.id)).length],snapshotB7,'sin versión, auditoría, reservas ni operaciones nuevas');
  report.V01={order_id:orderId,event_id:ev.id,intentos:ticks,operacion:post.key,version:1,reserva:rs[0].id,cantidad:rs[0].q,estado_reserva:rs[0].status};
 });

 await t.test('V02 respuesta de autorización perdida después del COMMIT: recarga y recuperación confirmed',async()=>{
  const ev=await orderViaApi(who.a);await openEvent(pa,ev.id);await prepare(pa);
  let discarded=null;const before=la.posts.length;
  const handler=async route=>{const r=await route.fetch();discarded=r.status();await route.abort('failed');};
  await pa.route('**/api/v1/inventario/resoluciones',handler);
  try {await authorizeButton(pa).click();await waitPhase(pa,'incierto');} finally {await pa.unroute('**/api/v1/inventario/resoluciones',handler);}
  assert.equal(discarded,200);report.interceptaciones.push({caso:'V02',ruta:'POST /inventario/resoluciones',accion:'route.fetch (COMMIT en el servidor) y abort de la respuesta'});
  await pa.reload();await pa.getByRole('article',{name:`Evento ${ev.id}`}).waitFor();await waitPhase(pa,'confirmada');
  assert.equal(la.posts.length-before,1,'ninguna autorización nueva');
  assert.equal((await db.resolutions(ev.id)).length,1);assert.equal((await db.opsFor(who.a.id,ev.id)).length,1);
  assert.equal((await db.audits(ev.id)).length,1,'revisión 3 (C5): una auditoría');
 });

 await t.test('V03 autorización retenida antes del backend: recarga, unknown, cierre desde la interfaz y entrega tardía rechazada',async()=>{
  const ev=await orderViaApi(who.a);await openEvent(pa,ev.id);await prepare(pa);
  // Barrera explícita: un manejador que no gestiona la ruta NO la retiene (al retirar el interceptor
  // Playwright la continúa hacia la red; ver docs/evidence/aceptacion-piloto-cierre). Se aborta al liberar.
  let held=null,openGate,settled;const gate=new Promise(r=>openGate=r),handled=new Promise(r=>settled=r);
  const handler=async route=>{held=route.request();try {await gate;await route.abort('failed').catch(()=>{});} finally {settled();}};
  await pa.route('**/api/v1/inventario/resoluciones',handler);
  try {await authorizeButton(pa).click();await until(()=>held,'POST retenido');await pa.reload();await pa.getByRole('article',{name:`Evento ${ev.id}`}).waitFor();}
  finally {openGate();if(held) await handled;await pa.unroute('**/api/v1/inventario/resoluciones',handler);}
  const key=held.headers()['idempotency-key'],body=held.postData(),csrf=held.headers()['x-csrf-token'];
  assert.equal(await db.op(who.a.id,key),null,'la petición retenida nunca llegó al backend');
  report.interceptaciones.push({caso:'V03',ruta:'POST /inventario/resoluciones',accion:'retenida en el navegador con barrera y abortada tras la recarga, sin enviar; entregada tras el cierre con la misma clave y cuerpo'});
  await waitPhase(pa,'incierto');
  assert.ok((await panel(pa).innerText()).includes('resultado todavía no determinado'));
  await closeFromUi(pa,'petición perdida · V03');await waitPhase(pa,'cerrada');
  const late=await pa.context().request.post(s.api('/inventario/resoluciones'),{headers:{'Content-Type':'application/json','X-CSRF-Token':csrf,'Idempotency-Key':key,Origin:origin},data:body});
  assert.deepEqual([late.status(),(await late.json()).code],[409,'OPERACION_CERRADA']);
  assert.deepEqual(await db.closures(key),[{actor_id:who.a.id,event_id:ev.id,reason:'petición perdida · V03'}]);
  assert.equal((await db.resolutions(ev.id)).length,0);assert.equal(await db.op(who.a.id,key),null);
  await shot(pa,'V03-cerrada.png');
 });

 await t.test('V04 respuesta del cierre perdida: la pantalla no inventa éxito y la consulta recupera closed',async()=>{
  const ev=await orderViaApi(who.a);await openEvent(pa,ev.id);await prepare(pa);
  const h1=route=>route.abort('failed');
  await pa.route('**/api/v1/inventario/resoluciones',h1);
  try {await authorizeButton(pa).click();await waitPhase(pa,'incierto');} finally {await pa.unroute('**/api/v1/inventario/resoluciones',h1);}
  const key=la.posts.at(-1).key;let closeStatus=null;
  const h2=async route=>{const r=await route.fetch();closeStatus=r.status();await route.abort('failed');};
  await pa.route('**/api/v1/inventario/resoluciones/operaciones/*/cerrar',h2);
  try {await closeFromUi(pa,'cierre con respuesta perdida · V04');await waitPhase(pa,'cierre_incierto');} finally {await pa.unroute('**/api/v1/inventario/resoluciones/operaciones/*/cerrar',h2);}
  assert.equal(closeStatus,200);assert.ok(!(await panel(pa).innerText()).includes('Intención cerrada'));
  report.interceptaciones.push({caso:'V04',ruta:'POST …/cerrar',accion:'route.fetch (COMMIT del cierre) y abort de la respuesta; POST de autorización abortado antes del backend'});
  await panel(pa).getByRole('button',{name:'Consultar resultado'}).click();await waitPhase(pa,'cerrada');
  assert.equal((await db.closures(key)).length,1);assert.equal((await db.resolutions(ev.id)).length,0);
 });

 // ── Revisión 3 (diseño en docs/evidence/aceptacion-piloto-r3/20-disenio-pruebas.md) ─────────────────────────────
 await t.test('V08 (B6) demanda mixta en el recorrido real: el trabajo sustituido usa la resolución y el otro, su snapshot',async()=>{
  const m=await s.ownSku('2');const recipeWork=m.work();
  const csrf=(await (await who.a.context.request.get(s.api('/session'))).json()).csrf_token;
  const dentist=(await owner.query('SELECT dentist_id FROM user_dentist_links WHERE laboratory_id=$1 AND user_id=$2',[L,who.a.id])).rows[0].dentist_id;
  const critical={client_work_key:randomUUID(),category:'removible',catalog_item_id:itemId,catalog_item_version:'1',quantity:'1',unit:'conjunto_sintetico',details_schema_version:'dental-v1/total',details:{variant:'total',arch:'upper',colors:{work:{guide:'',tone:''},substrate:{guide:'',tone:''},gum:{guide:'',tone:''}},positions:[]}};
  const r=await who.a.context.request.post(s.api('/orders'),{headers:{Origin:origin,'X-CSRF-Token':csrf,'Idempotency-Key':randomUUID()},data:{header:{patient_reference:`PACIENTE V08 ${tag}`,requesting_dentist_id:dentist,origin_channel:'ensayo'},works:[critical,recipeWork]}});
  assert.equal(r.status(),201,await r.text());
  const ev=await db.event((await r.json()).order_id);const snap=structuredClone(ev.content);
  assert.deepEqual(snap.demand.map(d=>d.lines.length),[0,1]);
  assert.deepEqual(await toQuarantine(ev.id),['fallo','fallo','fallo','fallo','cuarentena']);
  await openEvent(pa,ev.id);await prepare(pa,{quantity:'1.2500',reason:'demanda mixta · V08'});
  await authorizeButton(pa).click();await waitPhase(pa,'confirmada');
  assert.deepEqual((await db.resolutions(ev.id))[0].authorized_demand,[{work_id:snap.demand[0].work_id,lines:[{sku_id:skuId,quantity:'1.2500',unit:'g'}]}],'solo el trabajo 1');
  assert.equal((await createDispatcher(runtime,config,{eventIds:[ev.id],batch:1,consumers:defaultConsumers,onError:()=>{}}).tick()).published,1);
  const rs=await db.reservations(ev.id);
  const byWork=Object.fromEntries(rs.map(x=>[x.work_id,[x.sku_id,x.q]]));
  assert.deepEqual(byWork[snap.demand[0].work_id],[skuId,'1.2500'],'trabajo sustituido: línea de la resolución');
  assert.deepEqual(byWork[snap.demand[1].work_id],[snap.demand[1].lines[0].sku_id,Number(snap.demand[1].lines[0].quantity).toFixed(4)],'trabajo no sustituido: línea del snapshot');
  assert.equal(rs.length,2);assert.deepEqual((await db.row(ev.id)).content,snap);
  report.V08={event_id:ev.id,reservas:rs.length};
 });

 await t.test('V09 (C4) dos administradores OIDC autorizan a la vez con barrera: uno confirma y el otro ESTADO_CAMBIADO, con sus textos',async()=>{
  const ev=await orderViaApi(who.a);const pb=who.b.page,lb=watch(pb);
  await openEvent(pa,ev.id);await prepare(pa,{reason:'C4 administrador A'});
  await openEvent(pb,ev.id);await prepare(pb,{quantity:'2.0000',reason:'C4 administrador B'});
  const holder=await owner.connect();
  try {
   await holder.query('BEGIN');await holder.query('SELECT 1 FROM business_events WHERE laboratory_id=$1 AND id=$2 FOR UPDATE',[L,ev.id]);
   const holderPid=(await holder.query('SELECT pg_backend_pid() p')).rows[0].p;
   await authorizeButton(pa).click();await authorizeButton(pb).click();
   await until(async()=>{const r=(await owner.query("SELECT pid,pg_blocking_pids(pid) AS by FROM pg_stat_activity WHERE usename='innovatech_api' AND wait_event_type='Lock' AND cardinality(pg_blocking_pids(pid))>0")).rows;
    const direct=r.filter(x=>x.by.includes(holderPid));const chained=r.filter(x=>!x.by.includes(holderPid)&&direct.some(d=>x.by.includes(d.pid)));return direct.length>=1&&direct.length+chained.length===2;},'dos autorizaciones OIDC en espera');
  } finally {await holder.query('ROLLBACK');holder.release();}
  await until(async()=>{const x=await phase(pa).catch(()=>null),y=await phase(pb).catch(()=>null);return ['confirmada','rechazada'].includes(x)&&['confirmada','rechazada'].includes(y)&&x!==y;},'resultados finales distintos');
  const pages=[[pa,who.a,la],[pb,who.b,lb]];
  const [win,lose]=[(await phase(pa))==='confirmada'?pages[0]:pages[1],(await phase(pa))==='confirmada'?pages[1]:pages[0]];
  assert.ok((await panel(win[0]).innerText()).includes('Resolución autorizada (versión 1); consulte el estado de procesamiento.'));
  assert.equal(await panel(lose[0]).locator('[data-rejection-code]').getAttribute('data-rejection-code'),'ESTADO_CAMBIADO');
  assert.ok((await panel(lose[0]).innerText()).includes('El borrador se conserva para revisarlo; actualice el evento antes de preparar una intención nueva.'));
  const res=await db.resolutions(ev.id);assert.deepEqual(res.map(r=>[r.version,r.authorized_by]),[[1,win[1].id]]);
  assert.equal((await db.audits(ev.id)).length,1);
  const lost=await db.op(lose[1].id,lose[2].posts.at(-1).key);assert.deepEqual([lost.status,lost.result.code],['rejected','ESTADO_CAMBIADO']);
  await shot(lose[0],'V09-perdedor.png');
  report.V09={event_id:ev.id,ganador:win[1].id,perdedor:lose[1].id};
 });

 await t.test('V10 (A2–A8) recorrido de inventario completo en un solo login OIDC: orden por la interfaz, faltantes, recepción, surtido parcial y completo, comprobantes',async()=>{
  const ps=who.s.page,rdb=recDb(owner,L);
  const skA=await s.ownSku('4'),skB=await s.ownSku('2');const itemA=skA.work().catalog_item_id,itemB=skB.work().catalog_item_id;
  const dentist=(await owner.query('SELECT dentist_id FROM user_dentist_links WHERE laboratory_id=$1 AND user_id=$2',[L,who.s.id])).rows[0].dentist_id;
  // A2: orden por la interfaz con dos trabajos de receta.
  await ps.goto(origin+'/alta-local');
  await ps.getByLabel('Paciente (referencia sintética)').fill(`PACIENTE V10 ${tag}`);
  await ps.getByLabel('Dentista solicitante',{exact:true}).selectOption(dentist);
  await ps.getByLabel('Variante sintética del trabajo 1',{exact:true}).selectOption(itemA);
  await ps.getByRole('button',{name:'Agregar trabajo'}).click();
  await ps.getByLabel('Variante sintética del trabajo 2',{exact:true}).selectOption(itemB);
  await ps.getByRole('button',{name:'Enviar orden al laboratorio',exact:true}).click();
  await ps.waitForURL(u=>/\/orders\/[a-f0-9-]+$/.test(u.pathname));
  const orderId=new URL(ps.url()).pathname.split('/').at(-1);
  const evs=(await owner.query("SELECT * FROM business_events WHERE laboratory_id=$1 AND order_id=$2 AND type='orden_enviada'",[L,orderId])).rows;
  assert.equal(evs.length,1,'exactamente un evento orden_enviada');const ev=evs[0];assert.equal(ev.schema_version,'2');assert.equal(ev.actor_id,who.s.id);
  assert.deepEqual(ev.content.demand.map(d=>d.lines.map(l=>[l.sku_id,Number(l.quantity)])),[[[skA.skuId,4]],[[skB.skuId,2]]],'snapshot igual a las recetas vigentes');
  // A3: tick dirigido con el consumidor real.
  assert.equal((await createDispatcher(runtime,config,{eventIds:[ev.id],batch:1,consumers:defaultConsumers,onError:()=>{}}).tick()).published,1);
  assert.equal((await db.delivery(ev.id)).length,1,'una sola entrega');
  const rs=(await owner.query('SELECT r.id,r.sku_id,r.work_id,r.quantity::text q,r.status,r.fulfilled::text f FROM stock_reservations r JOIN works w ON (w.laboratory_id,w.id)=(r.laboratory_id,r.work_id) WHERE r.source_event_id=$1 ORDER BY w.position',[ev.id])).rows;
  assert.deepEqual(rs.map(r=>[r.sku_id,r.work_id,Number(r.q),r.status,Number(r.f)]),[[skA.skuId,ev.content.demand[0].work_id,4,'faltante',0],[skB.skuId,ev.content.demand[1].work_id,2,'faltante',0]],'reservas iguales a la demanda línea a línea');
  // A4: faltante visible en el panel.
  const region=await s.open(ps,orderId);const table=region.getByRole('table',{name:'Reservas de la orden'});
  await table.getByRole('row').nth(2).waitFor();
  assert.match(await table.getByRole('row').nth(1).innerText(),/Faltante/);assert.match(await table.getByRole('row').nth(2).innerText(),/Faltante/);
  await shot(ps,'V10-A4-faltantes.png');
  // A5: recepción por la interfaz.
  const lotCode='V10-'+tag;
  await openReception(ps);await chooseMaterial(ps,s.W,skA.code);await addNewLot(ps,lotCode,'2099-12-31','10');await reviewReception(ps,'REMISIÓN OIDC V10');
  const posted=ps.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/v1/inventario/recepciones');
  await ps.getByRole('button',{name:'Confirmar recepción',exact:true}).click();
  const receptionKey=(await posted).request().headers()['idempotency-key'];
  await ps.getByRole('region',{name:'Comprobante de recepción',exact:true}).waitFor();
  assert.equal((await rdb.receptionsOf(who.s.id,receptionKey)).length,1,'stock_receptions');
  const [lot]=await rdb.lotByCode(skA.skuId,lotCode);
  assert.deepEqual(await rdb.receptionMovements(who.s.id,receptionKey),[{lot_id:lot.id,q:'10.0000'}]);assert.equal(await rdb.onHand(lot.id,s.W),'10.0000');
  const otherBefore=(await owner.query('SELECT * FROM stock_reservations WHERE id=$1',[rs[1].id])).rows[0];
  // A6 y A7: surtido parcial y completo por la interfaz.
  const receipts=[];
  for(const [q,expected] of [['2.5','2.5000'],['1.5','4.0000']]) {
   await s.open(ps,orderId);await s.choose(ps,1,skA.code);await s.amount(ps,lotCode,1).fill(q);await s.review(ps);
   await ps.getByRole('button',{name:'Confirmar surtido',exact:true}).click();
   const issued=ps.getByRole('region',{name:'Comprobante de surtido',exact:true});await issued.waitFor();receipts.push(await issued.innerText());
   assert.equal((await s.reservation(rs[0].id)).fulfilled,expected);
   assert.deepEqual((await owner.query('SELECT * FROM stock_reservations WHERE id=$1',[rs[1].id])).rows[0],otherBefore,'la otra reserva no se toca');
  }
  assert.deepEqual(await s.reservation(rs[0].id),{fulfilled:'4.0000',status:'surtida'});
  const moves=await s.movements(orderId);
  assert.deepEqual(moves.map(m=>m.q),['2.5000','1.5000']);assert.equal(moves.reduce((a,m)=>a+Number(m.q),0),4,'suma de salidas igual a lo reservado');
  // A8: cada comprobante referencia su movimiento por identidad; historial coherente.
  moves.forEach((m,i)=>assert.ok(receipts[i].includes(m.id),`comprobante ${i+1} con su movimiento`));
  await openReception(ps);await chooseMaterial(ps,s.W,skA.code);
  await ps.getByRole('button',{name:'Consultar historial',exact:true}).click();
  const hist=ps.getByRole('table',{name:'Movimientos',exact:true});await hist.waitFor();
  assert.equal(await hist.locator('tbody tr[data-direction="entrada"]').count(),1);assert.equal(await hist.locator('tbody tr[data-direction="salida"]').count(),2);
  assert.match(await hist.innerText(),new RegExp(orderId));
  await shot(ps,'V10-A8-historial.png');
  report.V10={order_id:orderId,event_id:ev.id,reservas:rs.map(r=>r.id),movimientos:moves.map(m=>m.id)};
 });

 await t.test('V05 usuario OIDC sin inventario.resolver: ruta directa y llamadas manipuladas rechazadas, cero efectos',async()=>{
  const ev=await orderViaApi(who.a);const before=await db.token(ev.id);
  const pl=who.l.page;
  await pl.goto(`${origin}/inventario/cuarentena/${ev.id}`);await pl.getByRole('alert',{name:'Acceso denegado'}).waitFor();
  assert.equal(await pl.getByRole('article').count(),0);
  const session=await (await who.l.context.request.get(s.api('/session'))).json();
  assert.equal(session.capabilities.includes('inventario.resolver'),false);
  const key=randomUUID(),req=who.l.context.request,h={Origin:origin,'X-CSRF-Token':session.csrf_token};
  const calls=[await req.get(s.api(`/inventario/eventos/${ev.id}`)),await req.get(s.api('/inventario/eventos/cuarentena')),await req.get(s.api('/inventario/resoluciones/skus?q=SKU')),
   await req.post(s.api('/inventario/resoluciones'),{headers:{...h,'Idempotency-Key':key},data:{contract_version:'2',event_id:ev.id,expected_state_token:before,authorized_demand:[{work_id:ev.content.demand[0].work_id,lines:[{sku_id:skuId,quantity:'1',unit:'g'}]}],reason:'manipulada'}}),
   await req.post(s.api(`/inventario/resoluciones/operaciones/${key}/cerrar`),{headers:h,data:{contract_version:'1',event_id:ev.id,reason:'manipulada'}}),
   await req.get(s.api(`/inventario/resoluciones/operaciones/${key}`))];
  assert.deepEqual(calls.map(c=>c.status()),[403,403,403,403,403,403]);
  assert.equal(await db.op(who.l.id,key),null);assert.deepEqual(await db.closures(key),[]);
  assert.equal((await db.resolutions(ev.id)).length,0);assert.equal(await db.token(ev.id),before,'evento intacto');
  await shot(pl,'V05-acceso-denegado.png');
 });

 await t.test('V06 cambio de actor en el mismo navegador por login real: la intención de A no se presenta a B y A la recupera',async()=>{
  const ev=await orderViaApi(who.a);await openEvent(pa,ev.id);await prepare(pa);
  const h1=route=>route.abort('failed');
  await pa.route('**/api/v1/inventario/resoluciones',h1);
  try {await authorizeButton(pa).click();await waitPhase(pa,'incierto');} finally {await pa.unroute('**/api/v1/inventario/resoluciones',h1);}
  const keyA=la.posts.at(-1).key;
  await logout(pa,{sso:true});await login(pa,users.b);                 // mismo navegador; B se autentica en el Keycloak efímero
  assert.equal((await (await pa.context().request.get(s.api('/session'))).json()).user_id,who.b.id);
  const consults=la.consults.length,closes=la.closes.length;
  await openEvent(pa,ev.id);
  assert.equal(await phase(pa),'inactivo','B no presenta la intención de A');
  assert.equal(la.consults.length,consults,'B no consulta la clave de A');assert.equal(la.closes.length,closes,'B no la cierra');
  assert.deepEqual((await refs(pa)).map(r=>[r.actor_id,r.operation_id]),[[who.a.id,keyA]]);
  await logout(pa,{sso:true});await login(pa,users.a);
  await assertOidcSession(who.a,null);
  await openEvent(pa,ev.id);await waitPhase(pa,'incierto');
  assert.ok(la.consults.slice(consults).includes(keyA),'A consulta su propia intención al volver');
  await closeFromUi(pa,'cierre tras cambio de actor · V06');await waitPhase(pa,'cerrada');
  assert.deepEqual((await db.closures(keyA)).map(c=>c.actor_id),[who.a.id]);
  const sessions=(await owner.query('SELECT revoked FROM sessions WHERE laboratory_id=$1 AND user_id=$2 ORDER BY created_at',[L,who.a.id])).rows.map(r=>r.revoked);
  assert.ok(sessions.length>=2&&sessions.at(-1)===false,'A obtuvo una sesión nueva por login real');
  report.V06={clave_A:keyA,sesiones_A:sessions};
 });

 await t.test('V07 vencimiento real de la sesión local: datos retirados, referencia conservada y recuperación tras autenticarse de nuevo',async()=>{
  const ev=await orderViaApi(who.a);await openEvent(pa,ev.id);await prepare(pa);
  const h1=route=>route.abort('failed');
  await pa.route('**/api/v1/inventario/resoluciones',h1);
  try {await authorizeButton(pa).click();await waitPhase(pa,'incierto');} finally {await pa.unroute('**/api/v1/inventario/resoluciones',h1);}
  const key=la.posts.at(-1).key;
  // Sesión LOCAL de A envejecida más allá de la regla de inactividad del servidor (30 min, security.js).
  // No revoca la sesión SSO de Keycloak ni es un logout global.
  const cookie=(await pa.context().cookies()).find(c=>c.name==='innovatech_session');
  const hash=createHash('sha256').update(cookie.value).digest('hex');
  const aged=await owner.query("UPDATE sessions SET last_seen_at=now()-interval '31 minutes' WHERE token_hash=$1 AND user_id=$2 AND NOT revoked",[hash,who.a.id]);assert.equal(aged.rowCount,1);
  await panel(pa).getByRole('button',{name:'Consultar resultado'}).click();
  await pa.getByRole('alert',{name:'Sesión requerida'}).waitFor();
  assert.equal(await pa.getByRole('article').count(),0);assert.equal(await pa.getByRole('region',{name:'Resolución de demanda'}).count(),0);
  assert.deepEqual((await refs(pa)).map(r=>r.operation_id).filter(k=>k===key),[key],'referencia conservada');
  await shot(pa,'V07-sesion-vencida.png');
  await login(pa,users.a);                                               // nueva autenticación real del mismo actor
  await assertOidcSession(who.a,null);
  await openEvent(pa,ev.id);await waitPhase(pa,'incierto');
  await panel(pa).getByRole('button',{name:'Consultar resultado'}).click();await waitPhase(pa,'incierto');
  await closeFromUi(pa,'cierre tras reautenticación · V07');await waitPhase(pa,'cerrada');
  assert.equal((await db.closures(key)).length,1);assert.equal((await db.resolutions(ev.id)).length,0);
  report.V07={clave:key,sesion_invalidada:'sesión local de A: last_seen_at − 31 min (regla de inactividad de 30 min); Keycloak intacto'};
 });
 console.log('V',JSON.stringify(report));
});
