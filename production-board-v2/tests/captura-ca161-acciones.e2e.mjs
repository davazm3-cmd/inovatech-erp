import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import pg from 'pg';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';

const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??'')||!/^312[1-9]$/.test(env.ERP_API_PORT??'')||!env.ERP_OIDC_PORT)throw Error('Exige base, web, API y OIDC propios del arnés ERP.');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`,admin='a0000000-0000-4000-8000-000000000001',portal='a0000000-0000-4000-8000-000000000006';
const route='/api/v1/captura/ordenes/alta-directa';

async function setup(db){
 const c=await db.connect(),f={item:randomUUID(),labContext:randomUUID(),portalContext:randomUUID()};
 try{await c.query('BEGIN');
  const customer=(await c.query("SELECT cp.customer_id,cd.dentist_id FROM customer_profiles cp JOIN customers cu ON(cu.laboratory_id,cu.id)=(cp.laboratory_id,cp.customer_id) JOIN customer_dentists cd ON(cd.laboratory_id,cd.customer_id)=(cp.laboratory_id,cp.customer_id) WHERE cp.laboratory_id=$1 AND cp.code='CLN-001' AND cu.kind='clinic' AND cd.active LIMIT 1",[LAB_ID])).rows[0];
  assert.ok(customer);Object.assign(f,{customer:customer.customer_id,dentist:customer.dentist_id});
  await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'servicios')",[LAB_ID,f.item]);
  await c.query("INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days,service_group)VALUES($1,$2,1,'Servicio CA161 acciones SINTÉTICO','conjunto','sin-detalles-v1',true,true,'principal','servicio ca161 acciones sintetico','cantidad','no_aplica','no_aplica',0,'digital')",[LAB_ID,f.item]);
  const list=(await c.query('SELECT coalesce(cp.price_list_id,(SELECT id FROM price_lists WHERE laboratory_id=$1 AND active AND is_default LIMIT 1)) AS id FROM customer_profiles cp WHERE cp.laboratory_id=$1 AND cp.customer_id=$2',[LAB_ID,f.customer])).rows[0].id;
  await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price)VALUES($1,$2,$3,'unico',125)",[LAB_ID,list,f.item]);
  for(const [context,user,kind,duty] of [[f.labContext,admin,'lab_staff','reception'],[f.portalContext,portal,'clinic_admin',null]]){
   await c.query('INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,$4,$5,$6)',[LAB_ID,context,user,kind,f.customer,duty]);
   for(const permission of ['orders.read','orders.create',...(kind==='clinic_admin'?['orders.economy.read']:[])])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[LAB_ID,context,permission]);
  }
  const op=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','CA161-ACTIONS-SINTETICO')",[LAB_ID,admin,op]);
  for(const [scope,payload] of [['ordenes.duplicados',{valor:72,unidad:'horas'}],['laboratorio.calendario',{vigente_desde:'2020-01-01',dias_laborables:[1,2,3,4,5],dias_no_laborables:[],dias_abiertos_extraordinarios:[]}],['ordenes.presupuestos',{vigencia_dias:3}],['clientes.estados',{activo:{bloquea_aprobacion:false}}],['finanzas.credito',{bloquear_con_vencido:false}],['comercial.precios',{precio_por_segmento:false}],['comercial.descuento_dentista',{activo:false,aplica_sobre_precio_especial:false,tope_pct:'100'}]]){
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
 await page.goto(`${base}/captura/ordenes`);await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();await page.waitForURL(url=>url.port===String(env.ERP_OIDC_PORT));
 await page.fill('#username',user);await page.fill('#password','Sintetico-local-123!');await page.click('#kc-login');await page.waitForURL(url=>url.toString().startsWith(base));
 return {page,errors};
}

async function fillOrder(page,f,context,patient){
 await page.goto(`${base}/captura/ordenes?context=${context}`);
 const select=page.getByRole('combobox',{name:/Contexto de captura/});await select.locator(`option[value="${context}"]`).waitFor({state:'attached'});if(await select.inputValue()!==context)await select.selectOption(context);
 const customer=page.getByRole('combobox',{name:/Cliente responsable/});if(await customer.count())await customer.selectOption(f.customer);
 const dentist=page.getByRole('combobox',{name:/Dentista solicitante/});await dentist.locator(`option[value="${f.dentist}"]`).waitFor({state:'attached'});await dentist.selectOption(f.dentist);
 await page.getByRole('textbox',{name:/Nombre o referencia del paciente/}).fill(patient);
 await page.getByRole('group',{name:'Dentición'}).getByRole('button',{name:'Adulta',exact:true}).click();
 const work=number=>page.getByRole('heading',{name:`Trabajo ${number}`,exact:true}).locator('..');
 const odont=page.getByRole('region',{name:'Odontograma de captura'});
 for(const number of [1,2]){
  if(number===2)await page.getByRole('button',{name:'Agregar trabajo',exact:true}).click();
  await work(number).getByRole('radiogroup',{name:'Tipo',exact:true}).getByRole('radio',{name:'Servicios',exact:true}).check();
  await work(number).getByRole('combobox',{name:'Concepto principal'}).selectOption(f.item);
  await odont.getByRole('group',{name:'Trabajo activo'}).getByRole('button',{name:new RegExp(`^${`Trabajo ${number}`}( ·|$)`)}).click();
  await odont.getByLabel('Cantidad de esta línea',{exact:false}).fill('1');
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
  const date=(await db.query('SELECT ((clock_timestamp() AT TIME ZONE $1)::date+7)::text AS value',[cargarConfig().laboratoryTimezone])).rows[0].value;
  const acceptedPatient=`CA161 aceptada SINTÉTICA ${randomUUID()}`;await fillOrder(lab.page,f,f.labContext,acceptedPatient);
  const acceptance=lab.page.getByRole('region',{name:'Registrar y aceptar ahora'});await acceptance.waitFor();
  for(const number of [1,2]){
   const group=acceptance.getByRole('group',{name:`Trabajo ${number}`});await group.getByLabel('Fecha compromiso').fill(date);
   await group.getByLabel('Motivo de fecha').selectOption('otro');await group.getByLabel('Explicación del motivo').fill('Compromiso CA161 navegador SINTÉTICO');
  }
  await acceptance.getByLabel('Prioridad').selectOption('normal');
  const accepted=await send(lab.page,'captura-alta-directa-registrar-aceptar','registrar_aceptar',acceptedPatient);
  assert.equal((await db.query("SELECT count(*)::int AS n FROM order_state_changes WHERE laboratory_id=$1 AND order_id=$2 AND kind='envio'",[LAB_ID,accepted.order_id])).rows[0].n,1);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM order_review_works WHERE laboratory_id=$1 AND order_id=$2',[LAB_ID,accepted.order_id])).rows[0].n,2);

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
