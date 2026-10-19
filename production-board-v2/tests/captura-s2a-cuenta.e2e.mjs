import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import pg from 'pg';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';

const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||
 !/^302[1-9]$/.test(env.ERP_WEB_PORT??'')||!/^312[1-9]$/.test(env.ERP_API_PORT??'')||!env.ERP_OIDC_PORT)
 throw new Error('La prueba de cuenta exige el arnés aislado.');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`,portalUser='a0000000-0000-4000-8000-000000000006',adminUser='a0000000-0000-4000-8000-000000000001';

test('VP07/P11 navegador: solo administrador habilitado e independiente ven cuenta',{timeout:180000},async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig()));let browser;
 try{
  const c=await db.connect();let fixture;
  try{
   await c.query('BEGIN');
   const clinic=(await c.query("SELECT cu.id FROM customers cu WHERE cu.laboratory_id=$1 AND cu.kind='clinic' AND cu.active AND EXISTS(SELECT 1 FROM charges ch WHERE ch.laboratory_id=cu.laboratory_id AND ch.customer_id=cu.id AND ch.kind='orden') ORDER BY cu.id LIMIT 1",[LAB_ID])).rows[0].id;
   const independent=(await c.query("SELECT cu.id FROM customers cu WHERE cu.laboratory_id=$1 AND cu.kind='independent_dentist' AND cu.active AND EXISTS(SELECT 1 FROM charges ch WHERE ch.laboratory_id=cu.laboratory_id AND ch.customer_id=cu.id AND ch.kind='orden') ORDER BY cu.id LIMIT 1",[LAB_ID])).rows[0].id;
   const dentist=(await c.query('SELECT dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND active LIMIT 1',[LAB_ID,clinic])).rows[0].dentist_id;
   const independentDentist=(await c.query('SELECT dentist_id FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND active LIMIT 1',[LAB_ID,independent])).rows[0].dentist_id;
   const contexts={};
   for(const [name,kind,customer,dentistId] of [
    ['admin','clinic_admin',clinic,null],['staff','clinic_staff',clinic,null],
    ['dentist','clinic_dentist',clinic,dentist],['independent','independent_dentist',independent,independentDentist]]){
    const id=randomUUID();contexts[name]=id;
    await c.query('INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_id) VALUES($1,$2,$3,$4,$5,$6)',[LAB_ID,id,portalUser,kind,customer,dentistId]);
    // R-25 (migración 182): la base no concede economía al personal ni al dentista de clínica.
    for(const permission of ['orders.read','orders.create',...(['clinic_staff','clinic_dentist'].includes(kind)?[]:['orders.economy.read'])])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,$3)',[LAB_ID,id,permission]);
   }
   const revision=(await c.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[LAB_ID,clinic])).rows[0]?.revision??'0';
   const operation=randomUUID();
   await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash) VALUES($1,$2,$3,'guardarPoliticasCaptura','SINTETICO-S2A-CUENTA')",[LAB_ID,adminUser,operation]);
   await c.query("SELECT capture_save_policy($1,$2,$3,'ambos',false,ARRAY['ordenes','estado_cuenta']::text[],'todos',NULL,false,$4,'Cuenta navegador SINTÉTICA')",[adminUser,operation,clinic,revision]);
   await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[LAB_ID,adminUser,operation]);
   await c.query('COMMIT');fixture={contexts,clinic};
  }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
  browser=await chromium.launch();const context=await browser.newContext(),page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(30000);
  await page.goto(`${base}/captura/ordenes`);await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
  await page.waitForURL(u=>u.port===String(env.ERP_OIDC_PORT));await page.locator('#username').fill('logistica');
  await page.locator('#password').fill('Sintetico-local-123!');await page.locator('#kc-login').click();
  await page.waitForURL(u=>u.toString().startsWith(base));
  for(const name of ['admin','staff','dentist','independent']){
   const allowed=['admin','independent'].includes(name);
   const response=allowed?page.waitForResponse(r=>new URL(r.url()).pathname==='/api/v1/captura/cuenta'):null;
   await page.goto(`${base}/captura/ordenes?context=${fixture.contexts[name]}`);
   const region=page.getByRole('region',{name:'Estado de cuenta'});
   if(allowed){
    const result=await response;assert.equal(result.status(),200,name);
    await region.waitFor();await region.getByRole('heading',{name:'Órdenes con cargos'}).waitFor();
    assert.match(await region.innerText(),/Saldo:/);
    assert.ok(await region.getByRole('row').count()>1,`${name}: órdenes sintéticas con cargos visibles`);
    if(name==='admin'){
     await page.getByText('Ayuda de captura').click();
     assert.equal(await page.getByText('Estado de cuenta del portal').count(),1);
    }
   }else{
    await page.getByRole('combobox',{name:/Contexto de captura/}).locator(`option[value="${fixture.contexts[name]}"]`).waitFor({state:'attached'});
    assert.equal(await region.count(),0,name);
   }
  }
  assert.deepEqual(errors,[]);await context.close();
 }finally{await browser?.close();await db.end();}
});
