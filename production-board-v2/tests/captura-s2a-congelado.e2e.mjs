import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import pg from 'pg';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';

const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||
 !/^302[1-9]$/.test(env.ERP_WEB_PORT??'')||!/^312[1-9]$/.test(env.ERP_API_PORT??'')||!env.ERP_OIDC_PORT)
 throw new Error('La prueba de congelación exige el arnés aislado con API, web y OIDC.');

test('S2-A VL03: incorporación real congela el desglose que consulta Administración',
 {timeout:180000},async()=>{
  // La suite de circuito crea y congela órdenes con los comandos reales. La
  // misma base desechable permanece disponible para el navegador de esta focal.
  execFileSync(process.execPath,['apps/api/test-erp/captura-incorporacion-circuito.test.js'],
   {cwd:process.cwd(),env,maxBuffer:8*1024*1024});
  const db=new pg.Pool(ownerDb(cargarConfig()));let browser;
  try{
   const frozen=(await db.query(`SELECT o.id AS order_id,o.customer_id,o.capture_context_id AS context_id,q.total::text AS total
    FROM orders o JOIN order_admin a ON(a.laboratory_id,a.order_id)=(o.laboratory_id,o.id)
    JOIN order_quotes q ON(q.laboratory_id,q.order_id,q.quote_revision)=
     (a.laboratory_id,a.order_id,a.frozen_quote_revision)
    JOIN order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=
     (o.laboratory_id,o.id,o.header_revision)
    WHERE o.laboratory_id=$1 AND a.frozen_at IS NOT NULL AND h.patient_reference LIKE 'Circuito SINTÉTICO %'
    ORDER BY a.frozen_at DESC LIMIT 1`,[LAB_ID])).rows[0];
   assert.ok(frozen,'la suite de circuito dejó una cotización congelada real');
   const portalContext=randomUUID(),portalUser='a0000000-0000-4000-8000-000000000006';
   await db.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id) VALUES($1,$2,$3,'clinic_admin',$4)",
    [LAB_ID,portalContext,portalUser,frozen.customer_id]);
   for(const permission of ['orders.read','orders.economy.read'])await db.query(
    'INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,$3)',[LAB_ID,portalContext,permission]);
   const policyRevision=(await db.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',
    [LAB_ID,frozen.customer_id])).rows[0]?.revision??'0';
   const policyOperation=randomUUID(),adminUser='a0000000-0000-4000-8000-000000000001';
   const policyClient=await db.connect();
   try{
    await policyClient.query('BEGIN');
    await policyClient.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash) VALUES($1,$2,$3,'guardarPoliticasCaptura','SINTETICO-S2A-CONGELADO')",
     [LAB_ID,adminUser,policyOperation]);
    await policyClient.query("SELECT capture_save_policy($1,$2,$3,'ambos',false,ARRAY['ordenes']::text[],'todos',NULL,false,$4,'Congelado portal S2-A SINTÉTICO')",
     [adminUser,policyOperation,frozen.customer_id,policyRevision]);
    await policyClient.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",
     [LAB_ID,adminUser,policyOperation]);
    await policyClient.query('COMMIT');
   }catch(error){await policyClient.query('ROLLBACK');throw error;}finally{policyClient.release();}
   browser=await chromium.launch();const context=await browser.newContext(),page=await context.newPage(),errors=[];
   try{
    page.on('pageerror',error=>errors.push(error.message));page.setDefaultTimeout(30000);
    const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`;
    await page.goto(`${base}/captura/ordenes`);
    await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
    await page.waitForURL(url=>url.port===String(env.ERP_OIDC_PORT));
    await page.locator('#username').fill('admin-lab');
    await page.locator('#password').fill('Sintetico-local-123!');
    await page.locator('#kc-login').click();
    await page.waitForURL(url=>url.toString().startsWith(base));
    await page.goto(`${base}/captura/ordenes/${frozen.order_id}?context=${frozen.context_id}`);
    const quote=page.getByRole('region',{name:'Cotización de la orden'});
    await quote.getByText('El precio está congelado. Puedes consultar el desglose.').waitFor();
    const money=new Intl.NumberFormat('es-MX',{style:'currency',currency:'MXN'}).format(Number(frozen.total));
    await quote.getByRole('heading',{name:'Cotización actual'}).waitFor();
    await quote.getByText(`Total: ${money}`,{exact:true}).first().waitFor();
    assert.equal(await quote.getByRole('button',{name:'Recotizar orden'}).count(),0);
    assert.equal(await quote.getByRole('region',{name:'Vista previa'}).count(),0);
    assert.deepEqual(errors,[]);
    const portal=await browser.newContext(),portalPage=await portal.newPage(),portalErrors=[];
    try{
     portalPage.on('pageerror',error=>portalErrors.push(error.message));portalPage.setDefaultTimeout(30000);
     await portalPage.goto(`${base}/captura/ordenes`);
     await portalPage.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
     await portalPage.waitForURL(url=>url.port===String(env.ERP_OIDC_PORT));
     await portalPage.locator('#username').fill('logistica');
     await portalPage.locator('#password').fill('Sintetico-local-123!');
     await portalPage.locator('#kc-login').click();
     await portalPage.waitForURL(url=>url.toString().startsWith(base));
     await portalPage.goto(`${base}/captura/ordenes/${frozen.order_id}?context=${portalContext}`);
     const portalQuote=portalPage.getByRole('region',{name:'Cotización de la orden'});
     await portalQuote.getByRole('heading',{name:'Cotización actual'}).waitFor();
     await portalQuote.getByText(`Total: ${money}`,{exact:true}).first().waitFor();
     await portalQuote.getByText('El precio está congelado. Puedes consultar el desglose.').waitFor();
     assert.equal(await portalQuote.getByRole('button',{name:'Recotizar orden'}).count(),0);
     assert.deepEqual(portalErrors,[]);
    }finally{await portal.close();}
   }finally{await context.close();}
  }finally{await browser?.close();await db.end();}
 });
