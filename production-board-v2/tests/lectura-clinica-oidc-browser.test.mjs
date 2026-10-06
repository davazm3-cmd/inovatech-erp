import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {localConfig,ownerDb} from '../apps/api/src/config.js';
import {ids} from './h021-fixtures.mjs';
import {evidenceRun} from './evidence-run.mjs';
import {guides as GUIDES} from '../shared/dental-catalog.mjs';

// O-2 · lectura de datos dentales persistidos con OIDC REAL en la pila PROPIA (dev/ensayo-piloto/ensayo.sh arrancar:
// PostgreSQL 55437, Keycloak 58085, API 3104, Vite 3004). Actores sintéticos del realm propio: dentista-a (contextos own e
// dentistClinicA), dentista-b (dentistClinicB), capturista (receptionA) y sin-vinculo (adminA). Las órdenes de prueba se
// crean con la sesión OIDC de cada actor; no se usan ni modifican órdenes del ensayo manual. Las revocaciones temporales
// (relación cliente–dentista, sesión) se aplican como owner sobre fixtures propios y la relación se restaura al terminar.
// Opt-in: INNOVATECH_O2_BROWSER=1, APP_PROFILE=h021-review y O2_LOGIN_PASSWORD (sintética del realm; nunca impresa).
const enabled=process.env.INNOVATECH_O2_BROWSER==='1';
const run=evidenceRun('o2-lectura-dental');
const BRIDGE={id:'d0310000-0000-4000-8000-000000000001',category:'fija',unit:'conjunto_sintetico',schema:'dental-v1/bridge'};
const TOTAL={id:'d0310000-0000-4000-8000-000000000002',category:'removible',unit:'conjunto_sintetico',schema:'dental-v1/total'};
const MARKERS=['"positions"','"tooth"','"absent"','"material"','"support"','"guide"','"tone"','"arch"','"variant"','Cerámica demo','Resina demo','vita-classical','ips-natural-die'];
const P=(tooth,absent,support,role,material,treatments=['bridge'])=>({tooth,absent,support,role,treatments,material,component:'',confirmed:true});
const DETAILS=a=>({variant:'bridge',arch:'upper',colors:{work:{guide:'vita-classical',tone:'A2'},substrate:{guide:'ips-natural-die',tone:'ND2'},gum:{guide:'',tone:''}},positions:a});
const presence=v=>v===false?'Presente':v===true?'Ausente':'Presencia sin indicar';
const material=v=>v||'Material sin indicar';

test('O-2 · lectura de datos dentales con OIDC real en pila propia',{skip:!enabled,timeout:600000},async t=>{
 const config=localConfig();assert.equal(config.profile,'h021-review');assert.equal(config.db.port,55437);
 const origin=config.origin,api=p=>origin+'/api/v1'+p,L=config.labId;
 const owner=new pg.Pool(ownerDb(config));t.after(()=>owner.end());
 const report={actores:{},casos:{}};
 const {chromium}=await import('playwright');const browser=await chromium.launch({headless:true});t.after(()=>browser.close());
 const USERS={a:{username:'dentista-a',subject:'11111111-1111-4111-8111-111111111111'},b:{username:'dentista-b',subject:'22222222-2222-4222-8222-222222222222'},
  rec:{username:'capturista',subject:'33333333-3333-4333-8333-333333333333'},adm:{username:'sin-vinculo',subject:'44444444-4444-4444-8444-444444444444'}};
 async function login(key) {
  const u=USERS[key];const context=await browser.newContext({viewport:{width:1280,height:900}});const page=await context.newPage();page.setDefaultTimeout(20000);
  await page.goto(origin+'/alta-local');await page.getByRole('link',{name:'Iniciar sesión'}).click();
  assert.equal(new URL(page.url()).origin,new URL(config.issuer).origin,'formulario del Keycloak propio');
  await page.locator('#username').fill(u.username);assert.ok(process.env.O2_LOGIN_PASSWORD);await page.locator('#password').fill(process.env.O2_LOGIN_PASSWORD);
  await page.locator('#kc-login').click();await page.waitForURL(origin+'/alta-local');
  const session=await (await context.request.get(api('/session'))).json();
  const ident=(await owner.query('SELECT user_id FROM user_identities WHERE issuer=$1 AND subject=$2',[config.issuer,u.subject])).rows[0];
  assert.equal(session.user_id,ident.user_id,'sesión emitida por el callback OIDC para la identidad persistida');
  report.actores[key]={usuario:u.username,subject:u.subject,user_id:ident.user_id};
  return {context,page,session,id:ident.user_id};
 }
 async function order(who,ctx,customer,positions,label) {
  const r=await who.context.request.post(api('/orders'),{headers:{Origin:origin,'X-CSRF-Token':who.session.csrf_token,'Idempotency-Key':randomUUID(),'X-Order-Context':ctx},
   data:{contract_version:'2',context_id:ctx,customer_id:customer,header:{patient_reference:`PACIENTE O2 ${label} SINTÉTICO`,requesting_dentist_id:ids.dentistA,origin_channel:'ensayo'},
    works:[{client_work_key:randomUUID(),category:BRIDGE.category,catalog_item_id:BRIDGE.id,catalog_item_version:'1',quantity:'1',unit:BRIDGE.unit,details_schema_version:BRIDGE.schema,details:DETAILS(positions)}]}});
  assert.equal(r.status(),201,await r.text());return (await r.json()).order_id;
 }
 const oracle=async id=>(await owner.query(`SELECT w.id work_id,w.work_revision::text,v.details FROM works w JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
  WHERE w.laboratory_id=$1 AND w.order_id=$2 ORDER BY w.position`,[L,id])).rows.map(r=>({work_id:r.work_id,work_revision:r.work_revision,
   details:{variant:r.details.variant,arch:r.details.arch,colors:r.details.colors,positions:r.details.positions.map(({confirmed,...p})=>{void confirmed;return p;})}}));
 // Abre el detalle y devuelve la respuesta HTTP real del detalle (status y cuerpo) junto con la página.
 async function open(who,orderId,ctx) {
  const wait=who.page.waitForResponse(r=>new URL(r.url()).pathname===`/api/v1/orders/${orderId}`&&r.request().method()==='GET');
  await who.page.goto(`${origin}/alta-local/orders/${orderId}?context=${ctx}`);
  const resp=await wait;const body=await resp.text();return {status:resp.status(),body};
 }
 const dentalSection=page=>page.getByRole('region',{name:'Datos dentales guardados'});
 async function screenPositions(page) {
  const out={};for(const tooth of [14,15,16]) {const el=page.locator(`[aria-label="Detalle posición ${tooth}"]`);
   out[tooth]={presencia:await el.locator('[data-field="presence"]').innerText(),material:await el.locator('[data-field="material"]').innerText()};}
  return out;
 }
 async function assertAuthorized(who,orderId,ctx,name) {
  const r=await open(who,orderId,ctx);assert.equal(r.status,200,`${name}: ${r.body}`);
  const body=JSON.parse(r.body);const got=body.works.map(w=>({status:w.clinical_details_status,work_id:w.work_id,work_revision:w.work_revision,details:w.details}));
  const exp=await oracle(orderId);
  assert.deepEqual(got,exp.map(e=>({status:'authorized',...e})),`${name}: respuesta igual a PostgreSQL`);
  await dentalSection(who.page).waitFor();
  const screen=await screenPositions(who.page);
  const expected=Object.fromEntries(exp[0].details.positions.map(p=>[p.tooth,{presencia:presence(p.absent),material:`Material de restauración: ${material(p.material)}`}]));
  assert.deepEqual(screen,expected,`${name}: pantalla coherente con PostgreSQL`);
  assert.equal(await who.page.locator(`[data-work-revision="${exp[0].work_revision}"]`).count(),1,`${name}: revisión vigente visible`);
  report.casos[name]={http:r.status,estado:'authorized',pantalla:screen,postgres:exp[0].details.positions.map(p=>({tooth:p.tooth,absent:p.absent,material:p.material}))};
  await run.shot(who.page,`${Object.keys(report.casos).length.toString().padStart(2,'0')}-${name}.png`);
 }
 const noData=async(page,name)=>{assert.equal(await dentalSection(page).count(),0,`${name}: sin sección dental`);
  const text=await page.locator('body').innerText();for(const m of ['Cerámica demo','Resina demo','Presencia sin indicar','Material sin indicar']) assert.ok(!text.includes(m),`${name}: pantalla contiene ${m}`);};
 async function assertNotAuthorized(who,orderId,ctx,name) {
  const r=await open(who,orderId,ctx);assert.equal(r.status,200,`${name}: HTTP 200 con lectura operativa (${r.body})`);
  const body=JSON.parse(r.body);assert.ok(body.works.every(w=>w.clinical_details_status==='not_authorized'&&!('details' in w)),`${name}: not_authorized`);
  for(const m of MARKERS) assert.ok(!r.body.includes(m),`${name}: respuesta HTTP contiene ${m}`);
  await who.page.getByText('Este contexto no tiene acceso a los datos dentales.').first().waitFor();await noData(who.page,name);
  report.casos[name]={http:r.status,estado:'not_authorized'};await run.shot(who.page,`${Object.keys(report.casos).length.toString().padStart(2,'0')}-${name}.png`);
 }
 async function assertDenied(who,orderId,ctx,status,name) {
  const r=await open(who,orderId,ctx);assert.equal(r.status,status,`${name}: ${r.body}`);for(const m of MARKERS) assert.ok(!r.body.includes(m),`${name}: ${m}`);
  await who.page.getByText('No se pudo cargar la orden').waitFor();await noData(who.page,name);
  report.casos[name]={http:r.status};await run.shot(who.page,`${Object.keys(report.casos).length.toString().padStart(2,'0')}-${name}.png`);
 }
 const selectContext=async(page,ctx)=>page.getByLabel('Cliente y contexto autorizado',{exact:true}).selectOption(ctx);

 const a=await login('a'),b=await login('b'),rec=await login('rec'),adm=await login('adm');
 // Órdenes propias de esta ejecución (presencia true/false/null; material indicado y vacío).
 const OI=await order(a,ids.own,ids.independent,[P(14,false,'natural','abutment','Cerámica demo'),P(15,true,'none','pontic','Resina demo'),P(16,null,'natural','abutment','',[])],'INDEPENDIENTE');
 const OC=await order(a,ids.dentistClinicA,ids.clinicA,[P(14,null,'natural','abutment',''),P(15,true,'none','pontic',''),P(16,false,'natural','abutment','Resina demo')],'CLÍNICA A');
 const OR=await order(rec,ids.receptionA,ids.clinicA,[P(14,false,'natural','abutment','Resina demo'),P(15,null,'none','pontic','Cerámica demo'),P(16,true,'implant','abutment','',[])],'RECEPCIÓN');
 report.ordenes={independiente:OI,clinica_a:OC,recepcion:OR};

 await t.test('Positivos independent_dentist y clinic_dentist: respuesta y pantalla iguales a PostgreSQL (presencia y material, también sin indicar)',async()=>{
  await assertAuthorized(a,OI,ids.own,'independent-dentist');
  await assertAuthorized(a,OC,ids.dentistClinicA,'clinic-dentist');
  await assertAuthorized(a,OR,ids.dentistClinicA,'solicitante-de-orden-capturada-por-recepcion');
 });
 await t.test('Recepción que capturó y administrador de clínica: HTTP 200 operativo, not_authorized, sin datos en red ni pantalla',async()=>{
  await assertNotAuthorized(rec,OR,ids.receptionA,'recepcion-que-capturo');
  await assertNotAuthorized(rec,OC,ids.receptionA,'recepcion-del-cliente');
  await assertNotAuthorized(adm,OC,ids.adminA,'administrador-de-clinica');
 });
 await t.test('Otro dentista y mismo dentista en otro cliente: sin datos',async()=>{
  await assertDenied(b,OC,ids.dentistClinicB,404,'otro-dentista');
  await assertDenied(a,OC,ids.own,404,'mismo-dentista-otro-cliente');
 });
 await t.test('Cambio de contexto tras mostrar datos: se retiran',async()=>{
  await assertAuthorized(a,OC,ids.dentistClinicA,'antes-de-cambiar-contexto');
  const wait=a.page.waitForResponse(r=>new URL(r.url()).pathname===`/api/v1/orders/${OC}`&&r.request().headers()['x-order-context']===ids.own);
  await selectContext(a.page,ids.own);assert.equal((await wait).status(),404);
  await a.page.getByText('No se pudo cargar la orden').waitFor();await noData(a.page,'tras-cambiar-contexto');
  report.casos['tras-cambiar-contexto']={http:404};await run.shot(a.page,'10-tras-cambiar-contexto.png');
 });
 await t.test('Revocación de la relación cliente–dentista tras mostrar datos: 403 y retirada',async()=>{
  await assertAuthorized(a,OC,ids.dentistClinicA,'antes-de-revocar');
  await owner.query('UPDATE customer_dentists SET active=false WHERE laboratory_id=$1 AND customer_id=$2 AND dentist_id=$3',[L,ids.clinicA,ids.dentistA]);
  try {
   await selectContext(a.page,ids.own);await a.page.getByText('No se pudo cargar la orden').waitFor();
   const wait=a.page.waitForResponse(r=>new URL(r.url()).pathname===`/api/v1/orders/${OC}`&&r.request().headers()['x-order-context']===ids.dentistClinicA);
   await selectContext(a.page,ids.dentistClinicA);const resp=await wait;assert.equal(resp.status(),403);
   for(const m of MARKERS) assert.ok(!(await resp.text()).includes(m));
   await a.page.getByText('No se pudo cargar la orden').waitFor();await noData(a.page,'tras-revocar-relacion');
   report.casos['tras-revocar-relacion']={http:403};await run.shot(a.page,'12-tras-revocar-relacion.png');
  } finally {await owner.query('UPDATE customer_dentists SET active=true WHERE laboratory_id=$1 AND customer_id=$2 AND dentist_id=$3',[L,ids.clinicA,ids.dentistA]);}
 });
 // ── H-O2-1 · guía guardada sin tono ─────────────────────────────────────────────────────────────────────────────
 // Etiqueta esperada calculada en la prueba a partir del catálogo compartido (nombres), independiente del formateador.
 const guideName=id=>GUIDES.find(g=>g.id===id)?.name;
 const expectedColor=c=>!c.guide&&!c.tone?'Sin indicar':c.tone?`${guideName(c.guide)} · ${c.tone}`:`${guideName(c.guide)} · Tono sin indicar`;
 await t.test('H-O2-1 formateador: guía+tono, guía sin tono y ambos vacíos en trabajo, sustrato y encía; referencias desconocidas explícitas',async()=>{
  const page=a.page;await page.goto(origin+'/alta-local');
  const cases=[['work',{guide:'vita-classical',tone:'A2'}],['work',{guide:'vita-classical',tone:''}],['work',{guide:'',tone:''}],
   ['substrate',{guide:'ips-natural-die',tone:'ND3'}],['substrate',{guide:'ips-natural-die',tone:''}],['substrate',{guide:'',tone:''}],
   ['gum',{guide:'gum-a',tone:'E-01'}],['gum',{guide:'gum-b',tone:''}],['gum',{guide:'',tone:''}]];
  const got=await page.evaluate(async cs=>{const m=await import('/src/lib/dentalPreview.js');return cs.map(([,c])=>m.colorLabel(c));},cases);
  assert.deepEqual(got,cases.map(([,c])=>expectedColor(c)),'tres estados por uso');
  const unknown=await page.evaluate(async()=>{const m=await import('/src/lib/dentalPreview.js');return [m.colorLabel({guide:'ceramic-a',tone:'C-01'}),m.colorLabel({guide:'vita-classical',tone:'Z9'})];});
  assert.deepEqual(unknown,['Sin indicar · catálogo anterior: requiere reselección','VITA classical A1–D4 · tono no reconocido: requiere reselección'],'referencias desconocidas explícitas');
  // dentalSheet (consumidor del detalle persistido y de la vista previa): cabecera y valores heredados por posición.
  const sheet=await page.evaluate(async()=>{const m=await import('/src/lib/dentalPreview.js');const s=m.dentalSheet({works:[
   {id:'b',quantity:1,variant:'bridge',arch:'upper',colors:{work:{guide:'vita-classical',tone:''},substrate:{guide:'ips-natural-die',tone:''},gum:{guide:'',tone:''}},positions:[{tooth:14,absent:false,support:'natural',role:'abutment',treatments:[],material:'',component:''}]},
   {id:'t',quantity:1,variant:'total',arch:'upper',colors:{work:{guide:'',tone:''},substrate:{guide:'',tone:''},gum:{guide:'gum-b',tone:''}},positions:[]}]});
   return s.works.map(w=>({baseWork:w.baseWork,baseSubstrate:w.baseSubstrate,gum:w.gum,pos:w.positions.map(p=>({workColor:p.workColor,substrate:p.substrate}))}));});
  assert.deepEqual(sheet,[{baseWork:'VITA classical A1–D4 · Tono sin indicar',baseSubstrate:'IPS Natural Die Material · Tono sin indicar',gum:'No aplica',
    pos:[{workColor:'VITA classical A1–D4 · Tono sin indicar · heredado del trabajo',substrate:'IPS Natural Die Material · Tono sin indicar · heredado del trabajo'}]},
   {baseWork:'Sin indicar',baseSubstrate:'No aplica',gum:'Encía demo · guía B · Tono sin indicar · trabajo / arcada superior',pos:[]}]);
  report.casos['HO2-1-formateador']={etiquetas:got,desconocidas:unknown};
 });
 await t.test('H-O2-1 consumidores de captura y vista previa: selección de guía sin tono, con tono y retirada',async()=>{
  const page=a.page;await page.goto(`${origin}/alta-local?context=${ids.own}`);
  await page.getByLabel('Variante sintética del trabajo 1',{exact:true}).selectOption(BRIDGE.id);
  const ed=page.getByRole('region',{name:/Datos dentales/});await ed.waitFor();await ed.getByLabel('Arcada').selectOption('upper');
  await ed.getByRole('button',{name:'Posición dental 14',exact:true}).click();
  const live=use=>page.getByRole('group',{name:use,exact:true}).locator('[aria-live="polite"]');
  const seen={};
  await page.getByLabel('Guía de trabajo',{exact:true}).selectOption('vita-classical');seen.trabajo_sin_tono=await live('Trabajo').innerText();
  await page.getByLabel('Guía de sustrato',{exact:true}).selectOption('ips-natural-die');seen.sustrato_sin_tono=await live('Sustrato').innerText();
  await ed.getByRole('button',{name:'Posición dental 14',exact:true}).click();const dlg=page.getByRole('dialog');await dlg.waitFor();
  seen.dialogo=await dlg.getByRole('region',{name:'Colores heredados'}).innerText();await dlg.getByRole('button',{name:'Cancelar'}).click();await dlg.waitFor({state:'detached'});
  await page.getByLabel('Tono de trabajo',{exact:true}).selectOption('A2');seen.trabajo_con_tono=await live('Trabajo').innerText();
  await page.getByLabel('Guía de trabajo',{exact:true}).selectOption('');seen.trabajo_vacio=await live('Trabajo').innerText();
  assert.equal(seen.trabajo_sin_tono,'VITA classical A1–D4 · Tono sin indicar');assert.equal(seen.sustrato_sin_tono,'IPS Natural Die Material · Tono sin indicar');
  assert.ok(seen.dialogo.includes('VITA classical A1–D4 · Tono sin indicar')&&seen.dialogo.includes('IPS Natural Die Material · Tono sin indicar'),'diálogo de posición');
  assert.equal(seen.trabajo_con_tono,'VITA classical A1–D4 · A2');assert.equal(seen.trabajo_vacio,'Sin indicar');
  // Encía (variante total) en captura.
  page.once('dialog',d=>d.accept());
  await page.getByLabel('Variante sintética del trabajo 1',{exact:true}).selectOption('d0310000-0000-4000-8000-000000000002');await ed.waitFor();
  await page.getByLabel('Guía de encía',{exact:true}).selectOption('gum-b');seen.encia_sin_tono=await live('Encía').innerText();
  assert.equal(seen.encia_sin_tono,'Encía demo · guía B · Tono sin indicar');
  await run.shot(page,'20-HO2-1-captura.png');
  // Vista previa sin persistencia: referencia desconocida del ejemplo conservada; guía nueva sin tono visible.
  await page.goto(origin+'/captura-dental-preview');const pv=page.getByRole('group',{name:'Trabajo',exact:true}).first();await pv.waitFor();
  seen.vista_previa_desconocida=await pv.locator('[aria-live="polite"]').innerText();
  await pv.getByLabel('Guía de trabajo',{exact:true}).selectOption('vita-classical');seen.vista_previa_sin_tono=await pv.locator('[aria-live="polite"]').innerText();
  assert.equal(seen.vista_previa_desconocida,'Sin indicar · catálogo anterior: requiere reselección');assert.equal(seen.vista_previa_sin_tono,'VITA classical A1–D4 · Tono sin indicar');
  report.casos['HO2-1-consumidores']=seen;await run.shot(page,'21-HO2-1-vista-previa.png');
 });
 await t.test('H-O2-1 detalle persistido con OIDC real: pantalla = respuesta API = PostgreSQL en los tres estados de trabajo, sustrato y encía',async()=>{
  const C=(guide,tone)=>({guide,tone});const E=C('','');const pos14=[P(14,false,'natural','abutment','Cerámica demo')];
  const bridge=(work,substrate)=>({variant:'bridge',arch:'upper',colors:{work,substrate,gum:E},positions:pos14});
  const total=(work,gum)=>({variant:'total',arch:'upper',colors:{work,substrate:E,gum},positions:[]});
  const specs=[['puente-completo-sustrato-sin-tono',BRIDGE,bridge(C('vita-classical','A2'),C('ips-natural-die',''))],
   ['puente-trabajo-sin-tono-sustrato-completo',BRIDGE,bridge(C('vita-classical',''),C('ips-natural-die','ND3'))],
   ['puente-sin-colores',BRIDGE,bridge(E,E)],
   ['total-completo',TOTAL,total(C('acrylic-a','D-01'),C('gum-a','E-01'))],
   ['total-guias-sin-tono',TOTAL,total(C('acrylic-b',''),C('gum-b',''))],
   ['total-sin-colores',TOTAL,total(E,E)]];
  report.casos['HO2-1-detalle']={};
  for(const [name,item,details] of specs) {
   const r=await a.context.request.post(api('/orders'),{headers:{Origin:origin,'X-CSRF-Token':a.session.csrf_token,'Idempotency-Key':randomUUID(),'X-Order-Context':ids.own},
    data:{contract_version:'2',context_id:ids.own,customer_id:ids.independent,header:{patient_reference:`PACIENTE HO2-1 ${name} SINTÉTICO`,requesting_dentist_id:ids.dentistA,origin_channel:'ensayo'},
     works:[{client_work_key:randomUUID(),category:item.category,catalog_item_id:item.id,catalog_item_version:'1',quantity:'1',unit:item.unit,details_schema_version:item.schema,details}]}});
   assert.equal(r.status(),201,await r.text());const orderId=(await r.json()).order_id;
   const http=await open(a,orderId,ids.own);assert.equal(http.status,200);const apiColors=JSON.parse(http.body).works[0].details.colors;
   const db=(await owner.query(`SELECT v.details->'colors' c FROM works w JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision) WHERE w.laboratory_id=$1 AND w.order_id=$2`,[L,orderId])).rows[0].c;
   assert.deepEqual(apiColors,db,`${name}: API = PostgreSQL`);assert.deepEqual(db,details.colors,`${name}: PostgreSQL = enviado`);
   await dentalSection(a.page).waitFor();const text=(await dentalSection(a.page).innerText()).split('\n').map(l=>l.trim());
   const hasNatural=details.positions.some(p=>p.support==='natural');
   const exp={trabajo:`Trabajo: ${expectedColor(db.work)}`,sustrato:`Sustrato: ${hasNatural?expectedColor(db.substrate):'No aplica'}`,encia:`Encía: ${details.variant==='total'?`${expectedColor(db.gum)} · trabajo / arcada superior`:'No aplica'}`};
   for(const [k,v] of Object.entries(exp)) assert.ok(text.includes(v),`${name}: pantalla ${k} «${v}»`);
   if(hasNatural) {const ptext=await a.page.locator('[aria-label="Detalle posición 14"]').innerText();
    assert.ok(ptext.includes(`Trabajo: ${expectedColor(db.work)} · heredado del trabajo`)&&ptext.includes(`Sustrato: ${expectedColor(db.substrate)} · heredado del trabajo`),`${name}: posición 14`);}
   assert.ok(!text.some(l=>/^(Trabajo|Sustrato): Sin indicar$/.test(l))||(!db.work.guide&&!db.substrate.guide),`${name}: ninguna guía guardada se oculta como «Sin indicar»`);
   report.casos['HO2-1-detalle'][name]={orden:orderId,postgres:db,pantalla:exp};await run.shot(a.page,`22-HO2-1-${name}.png`);
  }
 });
 // ── Respuestas tardías con señales explícitas (sin esperas fijas) ───────────────────────────────────────────────
 // 1) la respuesta real se obtiene y queda retenida; 2) el cambio de contexto u orden termina (respuesta nueva y pantalla);
 // 3) la respuesta anterior se libera, se entrega y la aplicación consume su cuerpo (marca x-o2-retenida registrada por
 // Response.json y una tarea posterior), más dos fotogramas; 4) solo entonces se comprueba la pantalla.
 const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
 await a.context.addInitScript(()=>{window.__o2Consumidas=[];const json=Response.prototype.json;
  Response.prototype.json=function(){const retenida=this.headers.get('x-o2-retenida');const p=json.call(this);
   if(retenida) p.then(()=>setTimeout(()=>window.__o2Consumidas.push(retenida),0),()=>setTimeout(()=>window.__o2Consumidas.push(retenida),0));return p;};});
 async function withHeld(label,fn) {
  const fetched=deferred(),release=deferred(),fulfilled=deferred();let pending=true;
  const url=u=>u.pathname===`/api/v1/orders/${OC}`;
  const hold=async route=>{
   if(!pending||route.request().headers()['x-order-context']!==ids.dentistClinicA) return route.continue();pending=false;
   const resp=await route.fetch();const body=await resp.text();fetched.resolve({status:resp.status(),body});
   await release.promise;await route.fulfill({response:resp,headers:{...resp.headers(),'x-o2-retenida':label}});fulfilled.resolve();};
  await a.page.route(url,hold);
  try {
   await fn({
    retained:async()=>{const f=await fetched.promise;assert.equal(f.status,200);assert.ok(f.body.includes('"authorized"'),'la respuesta retenida contiene datos dentales autorizados');return f;},
    deliver:async()=>{release.resolve();await fulfilled.promise;
     await a.page.waitForFunction(l=>window.__o2Consumidas.includes(l),label);
     await a.page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));},
   });
  } finally {release.resolve();await a.page.unroute(url,hold);}
 }
 await t.test('Respuestas retenidas del contexto u orden anterior entregadas después del cambio: no alteran ni revelan',async()=>{
  // (a) misma orden, cambio de contexto mientras la respuesta autorizada sigue retenida.
  await withHeld('mismo-pedido',async({retained,deliver})=>{
   await a.page.goto(`${origin}/alta-local/orders/${OC}?context=${ids.dentistClinicA}`);
   await retained();                                                                    // señal 1
   const changed=a.page.waitForResponse(r=>new URL(r.url()).pathname===`/api/v1/orders/${OC}`&&r.request().headers()['x-order-context']===ids.own);
   await selectContext(a.page,ids.own);assert.equal((await changed).status(),404);
   await a.page.getByText('No se pudo cargar la orden').waitFor();                      // señal 2
   await deliver();                                                                     // señal 3
   await noData(a.page,'retenida-mismo-pedido');                                        // 4
   assert.equal(await a.page.getByText('No se pudo cargar la orden').count(),1,'el estado del contexto nuevo se mantiene');
   await run.shot(a.page,'13-retenida-cambio-contexto.png');
  });
  // (b) respuesta autorizada de la orden OC retenida mientras se navega a la orden OI en su contexto.
  await withHeld('otra-orden',async({retained,deliver})=>{
   await a.page.goto(`${origin}/alta-local/orders/${OC}?context=${ids.dentistClinicA}`);
   await retained();                                                                    // señal 1
   const shown=a.page.waitForResponse(r=>new URL(r.url()).pathname===`/api/v1/orders/${OI}`);
   await a.page.evaluate(([oi,ctx])=>{window.history.pushState({},'',`/alta-local/orders/${oi}?context=${ctx}`);window.dispatchEvent(new PopStateEvent('popstate'));},[OI,ids.own]);
   assert.equal((await shown).status(),200);await dentalSection(a.page).waitFor();       // señal 2
   const before=await screenPositions(a.page);
   await deliver();                                                                     // señal 3
   const visibleOrder=await a.page.locator('dt:text-is("Identificador de orden") + dd').innerText();
   assert.equal(visibleOrder,OI,'la respuesta tardía de otra orden no sustituye al detalle actual');
   const screen=await screenPositions(a.page);assert.deepEqual(screen,before,'el detalle vigente no cambia');
   assert.deepEqual(screen[16],{presencia:'Presencia sin indicar',material:'Material de restauración: Material sin indicar'},'siguen los datos de OI');
   report.casos['retenida-otra-orden']={orden_visible:visibleOrder};await run.shot(a.page,'14-retenida-otra-orden.png');
  });
 });
 await t.test('Sesión revocada tras mostrar datos: 401, retirada y pantalla de inicio de sesión',async()=>{
  await assertAuthorized(a,OI,ids.own,'antes-de-revocar-sesion');
  await owner.query('UPDATE sessions SET revoked=true WHERE laboratory_id=$1 AND user_id=$2 AND NOT revoked',[L,a.id]);
  const wait=a.page.waitForResponse(r=>new URL(r.url()).pathname===`/api/v1/orders/${OI}`&&r.request().headers()['x-order-context']===ids.dentistClinicA);
  await selectContext(a.page,ids.dentistClinicA);assert.equal((await wait).status(),401);
  await a.page.getByRole('link',{name:'Iniciar sesión'}).waitFor();await noData(a.page,'tras-revocar-sesion');
  report.casos['tras-revocar-sesion']={http:401};await run.shot(a.page,'16-tras-revocar-sesion.png');
 });
 await t.test('Cierre de sesión tras mostrar datos: retirada',async()=>{
  const a2=await login('a');await assertAuthorized(a2,OI,ids.own,'antes-de-cerrar-sesion');
  await a2.page.getByRole('button',{name:'Cerrar sesión'}).click();await a2.page.getByRole('link',{name:'Iniciar sesión'}).waitFor();
  await noData(a2.page,'tras-cerrar-sesion');assert.equal((await a2.context.request.get(api(`/orders/${OI}`),{headers:{'X-Order-Context':ids.own}})).status(),401);
  report.casos['tras-cerrar-sesion']={http_posterior:401};await run.shot(a2.page,'18-tras-cerrar-sesion.png');
 });
 run.writeJson('informe.json',report);
 console.log('O2',JSON.stringify(report));
});
