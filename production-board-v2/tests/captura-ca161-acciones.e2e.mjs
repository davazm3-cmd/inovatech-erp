import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import pg from 'pg';
import {elegirDentista} from './_selector-dentista.mjs';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';

const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??'')||!/^312[1-9]$/.test(env.ERP_API_PORT??'')||!env.ERP_OIDC_PORT)throw Error('Exige base, web, API y OIDC propios del arnés ERP.');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`,admin='a0000000-0000-4000-8000-000000000001',portal='a0000000-0000-4000-8000-000000000006';
const route='/api/v1/captura/ordenes/alta-directa';

async function setup(db){
 const c=await db.connect(),f={labContext:randomUUID(),portalContext:randomUUID()};
 try{await c.query('BEGIN');
  const customer=(await c.query("SELECT cp.customer_id,cd.dentist_id,d.display_name AS dentist_name FROM customer_profiles cp JOIN customers cu ON(cu.laboratory_id,cu.id)=(cp.laboratory_id,cp.customer_id) JOIN customer_dentists cd ON(cd.laboratory_id,cd.customer_id)=(cp.laboratory_id,cp.customer_id) JOIN dentists d ON(d.laboratory_id,d.id)=(cd.laboratory_id,cd.dentist_id) WHERE cp.laboratory_id=$1 AND cp.code='CLN-001' AND cu.kind='clinic' AND cd.active AND d.active ORDER BY d.display_name,d.id LIMIT 1",[LAB_ID])).rows[0];
  assert.ok(customer);Object.assign(f,{customer:customer.customer_id,dentist:customer.dentist_id,dentistName:customer.dentist_name});
  f.item=(await c.query("SELECT i.id FROM catalog_items i JOIN catalog_item_versions v ON(v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version) WHERE i.laboratory_id=$1 AND v.display_name='Corona (ejemplo)'",[LAB_ID])).rows[0].id;
  const list=(await c.query('SELECT coalesce(cp.price_list_id,(SELECT id FROM price_lists WHERE laboratory_id=$1 AND active AND is_default LIMIT 1)) AS id FROM customer_profiles cp WHERE cp.laboratory_id=$1 AND cp.customer_id=$2',[LAB_ID,f.customer])).rows[0].id;
  await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price)VALUES($1,$2,$3,'unico',125)ON CONFLICT DO NOTHING",[LAB_ID,list,f.item]);
  for(const [context,user,kind,duty] of [[f.labContext,admin,'lab_staff','reception'],[f.portalContext,portal,'clinic_admin',null]]){
   await c.query('INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,$4,$5,$6)',[LAB_ID,context,user,kind,f.customer,duty]);
   for(const permission of ['orders.read','orders.create',...(kind==='clinic_admin'?['orders.economy.read']:[])])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[LAB_ID,context,permission]);
  }
  const op=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','CA161-ACTIONS-SINTETICO')",[LAB_ID,admin,op]);
  for(const [scope,payload] of [['captura.terminacion_cervical',{mostrar:true}],['ordenes.duplicados',{valor:72,unidad:'horas'}],['laboratorio.calendario',{vigente_desde:'2020-01-01',dias_laborables:[1,2,3,4,5],dias_no_laborables:[],dias_abiertos_extraordinarios:[]}],['ordenes.presupuestos',{vigencia_dias:3}],['clientes.estados',{activo:{bloquea_aprobacion:false}}],['finanzas.credito',{bloquear_con_vencido:false}],['comercial.precios',{redondeo:'ninguno',mostrar_iva_incluido:false}]]){
   const revision=(await c.query('SELECT (coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[LAB_ID,scope])).rows[0].revision;
   await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[LAB_ID,scope,revision,payload,admin,op,'CA161 acciones SINTÉTICAS']);
   await c.query('INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision',[LAB_ID,scope,revision]);
  }
  await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[LAB_ID,admin,op]);
  const policyOp=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarPoliticasCaptura','CA161-ACTIONS-PORTAL-SINTETICO')",[LAB_ID,admin,policyOp]);
  const policyRevision=(await c.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[LAB_ID,f.customer])).rows[0].revision;
  await c.query("SELECT capture_save_policy($1,$2,$3,'ambos',false,ARRAY['ordenes']::text[],'todos',NULL,false,$4,'CA161 acciones SINTÉTICAS')",[admin,policyOp,f.customer,policyRevision]);
  await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[LAB_ID,admin,policyOp]);
  await c.query('COMMIT');return f;
 }catch(error){await c.query('ROLLBACK');throw error;}finally{c.release();}
}

async function login(browser,user){
 const page=await browser.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.goto(`${base}/captura/ordenes`);await page.waitForURL(url=>url.port===String(env.ERP_OIDC_PORT));
 await page.fill('#username',user);await page.fill('#password','Sintetico-local-123!');await page.click('#kc-login');await page.waitForURL(url=>url.toString().startsWith(base));
 return {page,errors};
}

async function fillOrder(page,f,context,patient){
 await page.goto(`${base}/captura/ordenes?context=${context}`);
 await page.getByRole('combobox',{name:/Dentista solicitante/}).waitFor();
 const select=page.getByRole('combobox',{name:/Contexto de captura/});if(await select.count()&&await select.inputValue()!==context)await select.selectOption(context);
 await elegirDentista(page,f.dentistName);
 await page.getByRole('textbox',{name:/Nombre o referencia del paciente/}).fill(patient);
 const work=number=>page.getByRole('article',{name:`Trabajo ${number}`,exact:true});
 for(const number of [1,2]){
  if(number===2)await page.getByRole('button',{name:'Agregar trabajo',exact:true}).first().click();
  await work(number).getByRole('radiogroup',{name:`Tipo del trabajo ${number}`,exact:true}).getByRole('radio',{name:'Fija',exact:true}).check();
  await work(number).getByLabel(`Material del trabajo ${number}`,{exact:true}).selectOption(f.item);
  await work(number).getByRole('button',{name:number===1?'11':'21',exact:true}).click();
 }
 const panel=page.getByRole('region',{name:'Archivos y escaneos de la nueva orden'});
 await panel.getByRole('textbox',{name:'Enlace de escaneo'}).fill(`https://example.org/ca161-actions/${randomUUID()}`);
 await panel.getByRole('button',{name:'Agregar enlace de escaneo'}).click();await panel.getByText(/enlace preparado/).waitFor();
}

async function send(page,testId,action,patient){
 const pending=page.waitForResponse(response=>response.request().method()==='POST'&&new URL(response.url()).pathname===route);
 await page.getByTestId(testId).click();const response=await pending;assert.equal(response.status(),201,await response.text());
 const receipt=await response.json();assert.equal(receipt.works.length,2);assert.ok(receipt.folio);assert.equal(receipt.review_status,action==='registrar_aceptar'?'revisada_conforme':action==='publicar'?'borrador':'en_revision');
 const confirmation=page.getByRole('region',{name:'Confirmación de alta'});await confirmation.getByText(`Folio: ${receipt.folio}`).waitFor();assert.equal(await confirmation.getByRole('list',{name:'Trabajos registrados'}).getByRole('listitem').count(),2);
 return receipt;
}

test('R-160/CA-225 navegador: altas explícitas y Volver sin conversión',{timeout:240000},async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig()));let browser;
 try{
  const f=await setup(db);browser=await chromium.launch();const lab=await login(browser,'admin-lab'),clinic=await login(browser,'logistica');
  // «Registrar y aceptar» ya no es un botón aparte (David, 2026-12-06), y desde el 2026-12-18 (David) quien puede aceptar registra
  // aceptada la orden que levanta el laboratorio con «Registrar orden»: sin fecha propia, el compromiso es la fecha propuesta.
  const registeredPatient=`CA161 registrada SINTÉTICA ${randomUUID()}`;await fillOrder(lab.page,f,f.labContext,registeredPatient);
  assert.equal(await lab.page.getByRole('region',{name:'Registrar y aceptar ahora'}).count(),0);
  assert.equal(await lab.page.getByTestId('captura-alta-directa-registrar-aceptar').count(),0);
  // Terminación «Otra» con su descripción y nota interna desde la creación (David, 2026-12-06).
  const t1=lab.page.getByRole('article',{name:'Trabajo 1',exact:true});
  await t1.getByRole('combobox',{name:'Terminación cervical del trabajo 1'}).selectOption({label:'Otra'});
  await t1.getByRole('textbox',{name:'Describe la terminación, trabajo 1'}).fill('Chaflán invertido SINTÉTICO');
  await lab.page.getByRole('region',{name:'Notas internas'}).getByRole('textbox',{name:'Notas internas'}).fill('Aviso de recepción SINTÉTICO');
  // Prioridad Alta y pruebas en texto libre (David, 2026-12-06).
  await lab.page.getByRole('combobox',{name:'Prioridad de la orden'}).selectOption('alta');
  assert.equal(await t1.getByText('Número de pruebas').count(),0);
  await t1.getByRole('checkbox',{name:'Este trabajo requiere pruebas'}).check();
  await t1.getByRole('textbox',{name:'Qué pruebas requiere el trabajo 1'}).fill('Prueba de estructura SINTÉTICA');
  const registered=await send(lab.page,'captura-alta-directa-registrar','registrar_aceptar',registeredPatient);
  assert.deepEqual((await db.query('SELECT body,type FROM order_notes WHERE laboratory_id=$1 AND order_id=$2',[LAB_ID,registered.order_id])).rows,[{body:'Aviso de recepción SINTÉTICO',type:'aviso'}]);
  assert.deepEqual((await db.query('SELECT v.cervical_finish_other FROM works w JOIN work_versions v ON(v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision) WHERE w.laboratory_id=$1 AND w.order_id=$2 ORDER BY w.position',[LAB_ID,registered.order_id])).rows.map(r=>r.cervical_finish_other),['Chaflán invertido SINTÉTICO',null]);
  assert.equal((await db.query("SELECT count(*)::int AS n FROM order_state_changes WHERE laboratory_id=$1 AND order_id=$2 AND kind='envio'",[LAB_ID,registered.order_id])).rows[0].n,1);
  assert.equal((await db.query('SELECT priority FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[LAB_ID,registered.order_id])).rows[0].priority,'alta');
  assert.deepEqual((await db.query("SELECT kind,other_text FROM order_proofs p JOIN works w ON(w.laboratory_id,w.id)=(p.laboratory_id,p.work_id) WHERE p.laboratory_id=$1 AND p.order_id=$2 AND w.position=1",[LAB_ID,registered.order_id])).rows,[{kind:'otro',other_text:'Prueba de estructura SINTÉTICA'}]);
  assert.equal((await db.query("SELECT count(*)::int AS n FROM order_reviews WHERE laboratory_id=$1 AND order_id=$2 AND outcome='conforme'",[LAB_ID,registered.order_id])).rows[0].n,1);
  assert.equal((await db.query("SELECT count(*)::int AS n FROM work_admin wa JOIN works w ON(w.laboratory_id,w.id)=(wa.laboratory_id,wa.work_id) WHERE w.laboratory_id=$1 AND w.order_id=$2 AND wa.committed_due_date IS NOT NULL",[LAB_ID,registered.order_id])).rows[0].n,2);

  // «Se solicita aprobación por parte de Coordinación» (David, 2026-12-18): queda Por aceptar, el motivo va a notas internas y
  // Coordinación (produccion.supervisar) recibe un aviso fijo; quien lo pide no lo recibe.
  const requestedPatient=`CA161 solicitud SINTÉTICA ${randomUUID()}`;await fillOrder(lab.page,f,f.labContext,requestedPatient);
  await lab.page.getByTestId('captura-solicitar-aprobacion').click();
  await lab.page.getByTestId('captura-solicitud-motivo').fill('Duda con el color SINTÉTICA');
  const requested=await send(lab.page,'captura-solicitud-enviar','registrar',requestedPatient);
  assert.deepEqual((await db.query('SELECT body,category FROM order_notes WHERE laboratory_id=$1 AND order_id=$2',[LAB_ID,requested.order_id])).rows,
   [{body:'Se solicita aprobación por parte de Coordinación: Duda con el color SINTÉTICA',category:'coordinacion'}]);
  assert.deepEqual((await db.query("SELECT audience_permission,audience_except_user_id,body FROM notifications WHERE laboratory_id=$1 AND kind='captura.aprobacion_solicitada' AND entity_id=$2",[LAB_ID,requested.order_id])).rows,
   [{audience_permission:'produccion.supervisar',audience_except_user_id:admin,body:'Duda con el color SINTÉTICA'}]);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM order_reviews WHERE laboratory_id=$1 AND order_id=$2',[LAB_ID,requested.order_id])).rows[0].n,0);

  const publishedPatient=`CA161 publicada SINTÉTICA ${randomUUID()}`;await fillOrder(lab.page,f,f.labContext,publishedPatient);
  const published=await send(lab.page,'captura-alta-directa-publicar','publicar',publishedPatient);
  assert.ok(published.published_at);assert.equal((await db.query('SELECT count(*)::int AS n FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2',[LAB_ID,published.order_id])).rows[0].n,1);
  await lab.page.getByRole('region',{name:'Confirmación de alta'}).getByText(/Válido hasta:/).waitFor();

  await lab.page.goto(`${base}/captura/ordenes/${published.order_id}?context=${f.labContext}`);
  const budgetActions=lab.page.getByRole('region',{name:'Acciones del presupuesto'});
  let accidentalConversions=0;
  lab.page.on('request',request=>{if(request.method()==='POST'&&new URL(request.url()).pathname.includes(`/captura/ordenes/${published.order_id}/`))accidentalConversions++;});
  await budgetActions.getByRole('button',{name:'Convertir en pedido',exact:true}).click();
  const confirmation=budgetActions.getByRole('group',{name:'Confirmar conversión'});
  await confirmation.getByRole('combobox',{name:'Canal de confirmación'}).selectOption('telefono');
  await confirmation.getByRole('textbox',{name:'Quién confirmó'}).fill('Confirmación local SINTÉTICA sin envío');
  await confirmation.getByRole('button',{name:'Volver',exact:true}).click();
  assert.equal(await confirmation.count(),0,'Volver cierra la confirmación local');
  assert.equal(accidentalConversions,0,'Volver no envía conversión ni otro comando');
  assert.equal((await db.query('SELECT count(*)::int n FROM order_reviews WHERE laboratory_id=$1 AND order_id=$2',[LAB_ID,published.order_id])).rows[0].n,0);

  const sentPatient=`CA161 portal SINTÉTICA ${randomUUID()}`;await fillOrder(clinic.page,f,f.portalContext,sentPatient);
  const cost=clinic.page.getByRole('region',{name:'Costo antes de guardar o enviar'});
  const pending=clinic.page.waitForResponse(response=>response.request().method()==='POST'&&new URL(response.url()).pathname==='/api/v1/captura/ordenes/cotizacion-previa');
  await cost.getByRole('button',{name:'Consultar el costo actual'}).click();const preview=await pending;assert.equal(preview.status(),200,await preview.text());
  await cost.getByRole('checkbox').check();
  const sent=await send(clinic.page,'captura-alta-directa-enviar','enviar',sentPatient);
  const portalQuotes=(await db.query('SELECT kind FROM order_quotes WHERE laboratory_id=$1 AND order_id=$2',[LAB_ID,sent.order_id])).rows;
  assert.deepEqual(portalQuotes.map(quote=>quote.kind),['aceptada_portal']);
  assert.deepEqual(lab.errors,[]);assert.deepEqual(clinic.errors,[]);
 }finally{await browser?.close();await db.end();}
});
