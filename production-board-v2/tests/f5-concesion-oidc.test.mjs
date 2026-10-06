import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import pg from 'pg';
import {localConfig,ownerDb} from '../apps/api/src/config.js';
import {ids} from './h021-fixtures.mjs';
import {evidenceRun} from './evidence-run.mjs';

// F5 en ENTORNO SINTÉTICO PROPIO (dev/ensayo-piloto/ensayo.sh arrancar: PostgreSQL 55437, Keycloak 58085, API 3104,
// Vite 3004). Login OIDC REAL de dos actores sintéticos del realm propio; la concesión y la revocación se hacen SOLO con el
// procedimiento del operador (dev/ensayo-piloto/f5-resolver.mjs) y el procesamiento con despachar.mjs, como en la guía
// manual; la prueba es también su ensayo en seco. Opt-in: INNOVATECH_F5_ENSAYO=1 con APP_PROFILE=h021-review y
// F5_LOGIN_PASSWORD (contraseña sintética del realm, nunca impresa). Capturas por ejecución (evidence-run.mjs).
const enabled=process.env.INNOVATECH_F5_ENSAYO==='1';
const pb=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const run=evidenceRun('f5-ensayo');
const sh=promisify(execFile);

test('F5 · concesión manual, individual y revocable de inventario.resolver con OIDC real en pila propia',{skip:!enabled,timeout:600000},async t=>{
 const config=localConfig();assert.equal(config.profile,'h021-review');assert.equal(config.db.port,55437);
 const origin=config.origin,api=p=>origin+'/api/v1'+p,L=config.labId;
 const owner=new pg.Pool(ownerDb(config));t.after(()=>owner.end());
 const tool=async(script,args)=>{const {stdout}=await sh(process.execPath,[path.join(pb,'dev/ensayo-piloto',script),...args],{cwd:pb,env:{PATH:process.env.PATH,HOME:process.env.HOME,APP_MODE:'local-synthetic',APP_PROFILE:'h021-review'}});return JSON.parse(stdout);};
 const R={username:'dentista-a',subject:'11111111-1111-4111-8111-111111111111'},C={username:'dentista-b',subject:'22222222-2222-4222-8222-222222222222'};
 const f5=action=>tool('f5-resolver.mjs',[action,'--issuer',config.issuer,'--subject',R.subject]);
 const report={identidades:{resolutor:{issuer:config.issuer,subject:R.subject,usuario:R.username},control:{issuer:config.issuer,subject:C.subject,usuario:C.username}},pasos:{}};
 // Estado inicial: sin inventario.resolver por ningún origen (si quedó de una ejecución anterior, se revoca por el procedimiento).
 let before=await f5('inspeccionar');if(before.antes.inventario_resolver.length) {await f5('revocar');before=await f5('inspeccionar');}
 assert.equal(before.antes.inventario_resolver_efectivo,false);assert.deepEqual(before.antes.por_rol,[]);
 report.pasos.inicial={directos:before.antes.directos,por_rol:before.antes.por_rol};
 const item=(await owner.query("SELECT item_id FROM catalog_item_versions WHERE laboratory_id=$1 AND display_name='Prótesis total sin receta · ENSAYO SINTÉTICO'",[L])).rows[0].item_id;
 const sku=(await owner.query("SELECT id,unit FROM skus WHERE laboratory_id=$1 AND code='SKU-COCR'",[L])).rows[0];
 // ── Login OIDC real (Keycloak propio 58085) ─────────────────────────────────────────────────────────────────────
 const {chromium}=await import('playwright');const browser=await chromium.launch({headless:true});t.after(()=>browser.close());
 async function login(u) {
  const context=await browser.newContext({viewport:{width:1280,height:900}});const page=await context.newPage();page.setDefaultTimeout(20000);
  assert.equal((await context.request.get(api('/session'))).status(),401);
  await page.goto(origin+'/alta-local');await page.getByRole('link',{name:'Iniciar sesión'}).click();
  assert.equal(new URL(page.url()).origin,new URL(config.issuer).origin,'formulario del Keycloak propio');
  await page.locator('#username').fill(u.username);assert.ok(process.env.F5_LOGIN_PASSWORD);await page.locator('#password').fill(process.env.F5_LOGIN_PASSWORD);
  await page.locator('#kc-login').click();await page.waitForURL(origin+'/alta-local');
  const session=await (await context.request.get(api('/session'))).json();
  const ident=(await owner.query('SELECT user_id FROM user_identities WHERE issuer=$1 AND subject=$2',[config.issuer,u.subject])).rows[0];
  assert.equal(session.user_id,ident.user_id,'sesión creada por el callback OIDC para la identidad persistida');
  return {context,page,session,id:ident.user_id};
 }
 const r=await login(R),c=await login(C);
 const h=(who,key,ctx)=>({Origin:origin,'X-CSRF-Token':who.session.csrf_token,'Idempotency-Key':key??randomUUID(),...(ctx?{'X-Order-Context':ctx}:{})});
 const tokenOf=async id=>(await owner.query('SELECT public.event_state_token(laboratory_id,id,published_at,quarantined_at,next_attempt_at,attempt_count,selected_resolution_version,last_error) t FROM business_events WHERE id=$1',[id])).rows[0].t;
 const TOTAL={variant:'total',arch:'upper',colors:{work:{guide:'',tone:''},substrate:{guide:'',tone:''},gum:{guide:'',tone:''}},positions:[]};
 async function orderApi(label) {
  const res=await r.context.request.post(api('/orders'),{headers:h(r,null,ids.own),data:{contract_version:'2',context_id:ids.own,customer_id:ids.independent,
   header:{patient_reference:`PACIENTE F5 ${label} SINTÉTICO`,requesting_dentist_id:ids.dentistA,origin_channel:'ensayo'},
   works:[{client_work_key:randomUUID(),category:'removible',catalog_item_id:item,catalog_item_version:'1',quantity:'1',unit:'conjunto_sintetico',details_schema_version:'dental-v1/total',details:TOTAL}]}});
  assert.equal(res.status(),201,await res.text());return (await res.json()).order_id;
 }
 async function toQuarantine(orderId) {
  const out=await tool('despachar.mjs',['--orden',orderId,'--modo','cuarentena']);
  assert.deepEqual(out.ticks.map(x=>[x.estado.attempt_count,x.estado.cuarentena,x.estado.reservas]),[[1,false,0],[2,false,0],[3,false,0],[4,false,0],[5,true,0]]);
  return out.evento;
 }
 const body=(ev,token,reason)=>({contract_version:'2',event_id:ev,expected_state_token:token,authorized_demand:[{work_id:null,lines:[{sku_id:sku.id,quantity:'1',unit:sku.unit}]}],reason});
 const workOf=async ev=>(await owner.query('SELECT content FROM business_events WHERE id=$1',[ev])).rows[0].content.demand[0].work_id;
 const authorizeApi=async(who,ev,key,reason)=>{const b=body(ev,await tokenOf(ev),reason);b.authorized_demand[0].work_id=await workOf(ev);return who.context.request.post(api('/inventario/resoluciones'),{headers:h(who,key),data:b});};
 const status=async(who,p)=>(await who.context.request.get(api(p))).status();
 const ops=async(actor,key)=>(await owner.query('SELECT status FROM operations WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3',[L,actor,key])).rows;
 const res=async ev=>(await owner.query('SELECT version,authorized_by FROM event_resolutions WHERE event_id=$1 ORDER BY version',[ev])).rows;
 const panel=page=>page.getByRole('region',{name:'Resolución de demanda',exact:true});
 const phase=page=>panel(page).locator('[data-flow-phase]').getAttribute('data-flow-phase');
 const until=async(fn,what,ms=20000)=>{const end=Date.now()+ms;for(;;){if(await fn()) return;if(Date.now()>end) throw new Error('tiempo agotado: '+what);await new Promise(x=>setTimeout(x,25));}};
 const waitPhase=(page,p)=>until(async()=>(await phase(page).catch(()=>null))===p,`fase ${p}`);
 async function prepare(page,reason) {
  await panel(page).getByRole('button',{name:'Preparar resolución',exact:true}).click();
  const d=page.getByRole('group',{name:'Borrador de resolución'});await d.waitFor();
  await d.getByLabel('Buscar SKU',{exact:true}).fill('SKU-COCR');await d.getByRole('button',{name:'Buscar',exact:true}).click();
  await d.getByRole('button',{name:'Añadir SKU-COCR',exact:true}).click();await d.getByLabel('Cantidad de SKU-COCR en trabajo 1',{exact:true}).fill('1');
  await d.getByLabel('Motivo de la resolución',{exact:true}).fill(reason);await d.getByRole('button',{name:'Revisar resolución',exact:true}).click();
  await page.getByRole('group',{name:'Resumen de la resolución'}).waitFor();
 }
 const openEvent=async(page,ev)=>{await page.goto(`${origin}/inventario/cuarentena/${ev}`);};

 // Paso de la guía: orden sintética por la interfaz (usuario) y cuarentena (operador).
 const pr=r.page;
 await pr.goto(origin+'/alta-local');
 await pr.getByLabel('Cliente y contexto autorizado',{exact:true}).selectOption(ids.own);
 await pr.getByLabel('Paciente (referencia sintética)').fill('PACIENTE F5 ENSAYO SINTÉTICO');
 await pr.getByLabel('Dentista solicitante',{exact:true}).selectOption(ids.dentistA);
 await pr.getByLabel('Variante sintética del trabajo 1',{exact:true}).selectOption(item);
 await pr.getByRole('button',{name:'Enviar orden al laboratorio',exact:true}).click();
 await pr.waitForURL(u=>/\/alta-local\/orders\/[a-f0-9-]+$/.test(u.pathname));
 const order1=new URL(pr.url()).pathname.split('/').at(-1);
 await run.shot(pr,'01-orden-sintetica.png');
 const ev1=await toQuarantine(order1);

 await t.test('A sin concesión: consulta y autorización rechazadas por el servidor, sin efectos',async()=>{
  const key=randomUUID();
  const s=[await status(r,'/inventario/eventos/cuarentena'),await status(r,`/inventario/eventos/${ev1}`),(await authorizeApi(r,ev1,key,'A sin permiso')).status()];
  assert.deepEqual(s,[403,403,403]);assert.deepEqual(await ops(r.id,key),[]);assert.deepEqual(await res(ev1),[]);
  await pr.goto(origin+'/inventario/cuarentena');await pr.getByRole('alert',{name:'Acceso denegado'}).waitFor();
  await run.shot(pr,'02-A-sin-concesion.png');report.pasos.A=s;
 });

 await t.test('B tras la concesión: acceso y autorización permitidos (interfaz), procesamiento, reservas y auditoría',async()=>{
  const g=await f5('conceder');assert.equal(g.resultado,'correcto');assert.equal(g.verificacion_otra_conexion.directo_lab,1);
  await pr.goto(origin+'/inventario/cuarentena');
  await pr.getByRole('link',{name:`Abrir evento ${ev1}`}).click();await pr.getByRole('article',{name:`Evento ${ev1}`}).waitFor();
  await prepare(pr,'receta vacía reparada · ensayo F5');
  await panel(pr).getByRole('button',{name:'Autorizar resolución',exact:true}).click();await waitPhase(pr,'confirmada');
  assert.ok((await panel(pr).innerText()).includes('Resolución autorizada (versión 1); consulte el estado de procesamiento.'));
  assert.deepEqual((await res(ev1)).map(x=>[x.version,x.authorized_by]),[[1,r.id]]);
  await run.shot(pr,'03-B-autorizada.png');
  // Operador: procesamiento dirigido; usuario: reservas y auditoría en la interfaz.
  const p=await tool('despachar.mjs',['--orden',order1,'--modo','procesar']);assert.equal(p.ticks[0].estado.publicado,true);assert.equal(p.ticks[0].estado.reservas,1);
  await pr.reload();await pr.getByRole('article',{name:`Evento ${ev1}`}).waitFor();
  await pr.getByRole('button',{name:'Consultar reservas'}).click();
  await pr.getByRole('region',{name:'Reservas del evento'}).locator('tr[data-reservation-id]').first().waitFor();
  const audit=pr.getByRole('region',{name:'Auditoría de reanudaciones',exact:true});await audit.getByRole('button',{name:'Consultar auditoría',exact:true}).click();
  await audit.getByText('ensayo F5',{exact:false}).first().waitFor();
  await run.shot(pr,'04-B-reservas-y-auditoria.png');report.pasos.B={evento:ev1,version:1,reservas:1};
 });

 await t.test('C actor de control sin concesión: continúa sin acceso',async()=>{
  const key=randomUUID();
  const s=[await status(c,'/inventario/eventos/cuarentena'),await status(c,`/inventario/eventos/${ev1}`),(await authorizeApi(c,ev1,key,'C control')).status()];
  assert.deepEqual(s,[403,403,403]);assert.deepEqual(await ops(c.id,key),[]);
  const ci=await tool('f5-resolver.mjs',['inspeccionar','--issuer',config.issuer,'--subject',C.subject]);assert.equal(ci.antes.inventario_resolver.length,0);
  report.pasos.C=s;
 });

 // Preparación de E: intención pendiente (el POST se retiene en el navegador y nunca llega al backend).
 const ev2=await toQuarantine(await orderApi('E'));let keyE;
 await t.test('E-preparación: intención pendiente con referencia local, sin operación en el servidor',async()=>{
  await openEvent(pr,ev2);await pr.getByRole('article',{name:`Evento ${ev2}`}).waitFor();await prepare(pr,'intención pendiente · ensayo F5');
  let held=null,open,settled;const gate=new Promise(x=>open=x),done=new Promise(x=>settled=x);
  const handler=async route=>{held=route.request();try {await gate;await route.abort('failed').catch(()=>{});} finally {settled();}};
  await pr.route('**/api/v1/inventario/resoluciones',handler);
  try {await panel(pr).getByRole('button',{name:'Autorizar resolución',exact:true}).click();await until(()=>held,'POST retenido');}
  finally {open();if(held) await done;await pr.unroute('**/api/v1/inventario/resoluciones',handler);}
  keyE=held.headers()['idempotency-key'];await waitPhase(pr,'incierto');
  assert.deepEqual(await ops(r.id,keyE),[],'nunca llegó al backend');
 });

 // G: petición en curso durante la revocación (serialización observada) y D: revocación.
 const ev3=await toQuarantine(await orderApi('G'));
 await t.test('G y D: una autorización en curso termina antes de que la revocación confirme; después, todo se rechaza',async()=>{
  const holder=await owner.connect();let post,revoke,observed={};
  try {
   await holder.query('BEGIN');await holder.query('SELECT 1 FROM business_events WHERE id=$1 FOR UPDATE',[ev3]);
   const hp=(await holder.query('SELECT pg_backend_pid() p')).rows[0].p;const keyG=randomUUID();observed.clave=keyG;
   post=authorizeApi(r,ev3,keyG,'en curso · ensayo F5');
   await until(async()=>(await owner.query("SELECT count(*)::int n FROM pg_stat_activity WHERE usename='innovatech_api' AND $1=ANY(pg_blocking_pids(pid))",[hp])).rows[0].n===1,'autorización en curso esperando el evento');
   revoke=f5('revocar');
   await until(async()=>(await owner.query("SELECT count(*)::int n FROM pg_stat_activity WHERE usename='innovatech_owner' AND wait_event_type='Lock' AND cardinality(pg_blocking_pids(pid))>0 AND pid<>$1",[hp])).rows[0].n>=1,'revocación esperando a la autorización en curso');
   observed.revocacion_espera=true;
  } finally {await holder.query('ROLLBACK');holder.release();}
  const pr3=await post;observed.autorizacion_en_curso=pr3.status();assert.equal(pr3.status(),200,'la autorización iniciada con permiso confirma');
  const rv=await revoke;assert.equal(rv.resultado,'correcto');observed.revocacion='confirmada después';
  assert.deepEqual((await res(ev3)).map(x=>x.version),[1]);
  // D: las solicitudes nuevas se rechazan; las autorizaciones ya confirmadas no se revierten.
  const key=randomUUID();
  const s=[await status(r,'/inventario/eventos/cuarentena'),await status(r,`/inventario/eventos/${ev1}`),(await authorizeApi(r,ev2,key,'D tras revocar')).status()];
  assert.deepEqual(s,[403,403,403]);assert.deepEqual(await ops(r.id,key),[]);
  assert.deepEqual((await res(ev1)).map(x=>x.version),[1],'la autorización confirmada de ev1 permanece (sin revocación retroactiva)');
  report.pasos.G=observed;report.pasos.D=s;
 });

 await t.test('E tras revocar: la intención conserva su referencia pero no puede consultarse ni cerrarse',async()=>{
  await pr.reload();await pr.getByRole('alert',{name:'Acceso denegado'}).waitFor();
  const refs=await pr.evaluate(()=>Object.keys(localStorage).filter(k=>k.includes(':resolucion:')).map(k=>JSON.parse(localStorage.getItem(k)).operation_id));
  assert.ok(refs.includes(keyE),'referencia local conservada');
  const q=await r.context.request.get(api(`/inventario/resoluciones/operaciones/${keyE}`));
  const cl=await r.context.request.post(api(`/inventario/resoluciones/operaciones/${keyE}/cerrar`),{headers:h(r),data:{contract_version:'1',event_id:ev2,reason:'cierre sin permiso'}});
  assert.deepEqual([q.status(),cl.status()],[403,403]);
  assert.equal((await owner.query('SELECT count(*)::int n FROM resolucion_intent_closures WHERE operation_id=$1',[keyE])).rows[0].n,0);
  await run.shot(pr,'05-E-sin-permiso.png');report.pasos.E={referencia_conservada:true,consulta:q.status(),cierre:cl.status()};
 });

 await t.test('F restitución explícita: la intención se recupera (unknown) y se cierra, sin duplicar efectos',async()=>{
  const g=await f5('conceder');assert.equal(g.resultado,'correcto');
  await openEvent(pr,ev2);await pr.getByRole('article',{name:`Evento ${ev2}`}).waitFor();
  await waitPhase(pr,'incierto');
  await panel(pr).getByRole('button',{name:'Cerrar intención…'}).click();
  await panel(pr).getByLabel('Motivo del cierre',{exact:true}).fill('intención recuperada tras restituir · ensayo F5');
  await panel(pr).getByRole('button',{name:'Confirmar cierre de la intención'}).click();await waitPhase(pr,'cerrada');
  assert.deepEqual(await ops(r.id,keyE),[]);
  assert.equal((await owner.query('SELECT count(*)::int n FROM resolucion_intent_closures WHERE operation_id=$1',[keyE])).rows[0].n,1);
  assert.deepEqual(await res(ev2),[]);assert.deepEqual((await res(ev1)).map(x=>x.version),[1]);assert.deepEqual((await res(ev3)).map(x=>x.version),[1]);
  await run.shot(pr,'06-F-recuperada-y-cerrada.png');
  const fin=await f5('revocar');assert.equal(fin.resultado,'correcto');   // el ensayo termina sin concesión
  report.pasos.F={cierre:1,operaciones:0,resoluciones_ev2:0};
 });
 run.writeJson('informe.json',report);
 console.log('F5',JSON.stringify(report));
});
