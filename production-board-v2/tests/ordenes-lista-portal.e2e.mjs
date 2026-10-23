import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import pg from 'pg';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';

// Lista de órdenes de /ordenes (David, 2026-10-19): es la de la clínica en su portal, con folio, paciente, dentista, fecha y
// estado; la búsqueda se aplica sola. El laboratorio la sigue en el tablero (lo prueba captura-ca027-recepcion.e2e.mjs).
const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??'')||!/^312[1-9]$/.test(env.ERP_API_PORT??'')||!env.ERP_OIDC_PORT)throw Error('Exige arnés aislado con base, web, API y OIDC propios.');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`;
const portalUser='a0000000-0000-4000-8000-000000000006';

test('Lista de órdenes del portal: folio, dentista y estado, búsqueda sin botón',{timeout:120000},async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig()));let browser;
 try{
  const source=(await db.query(`SELECT o.id,o.customer_id,h.patient_reference,oa.folio,d.display_name FROM orders o
   JOIN order_admin oa ON(oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id)
   JOIN order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
   JOIN dentists d ON(d.laboratory_id,d.id)=(o.laboratory_id,h.requesting_dentist_id)
   JOIN customers customer ON(customer.laboratory_id,customer.id)=(o.laboratory_id,o.customer_id)
   WHERE o.laboratory_id=$1 AND o.submitted_at IS NOT NULL AND oa.folio IS NOT NULL AND oa.discarded_at IS NULL
    AND customer.kind='clinic' AND o.capture_schema IS DISTINCT FROM 'captura-v1'
   ORDER BY o.id LIMIT 1`,[LAB_ID])).rows[0];assert.ok(source,'orden sintética con folio');
  const other=(await db.query(`SELECT h.patient_reference FROM orders o
   JOIN order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
   WHERE o.laboratory_id=$1 AND o.customer_id=$2 AND o.id<>$3 AND o.submitted_at IS NOT NULL AND o.capture_schema IS DISTINCT FROM 'captura-v1'
    AND h.patient_reference<>$4 LIMIT 1`,[LAB_ID,source.customer_id,source.id,source.patient_reference])).rows[0];
  assert.ok(other,'otra orden del mismo cliente para comprobar el filtro');
  const context=randomUUID();
  await db.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'clinic_admin',$4)",[LAB_ID,context,portalUser,source.customer_id]);
  await db.query("INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,'orders.read')",[LAB_ID,context]);
  browser=await chromium.launch();const page=await browser.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));page.setDefaultTimeout(30000);
  await page.goto(`${base}/ordenes?context=${context}`);
  await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();await page.waitForURL(url=>url.port===String(env.ERP_OIDC_PORT));
  await page.locator('#username').fill('logistica');await page.locator('#password').fill('Sintetico-local-123!');await page.locator('#kc-login').click();
  await page.waitForURL(url=>url.toString().startsWith(base));
  await page.goto(`${base}/ordenes?context=${context}`);
  const region=page.getByRole('region',{name:'Órdenes autorizadas'});
  await region.getByRole('heading',{name:'Mis órdenes'}).waitFor();
  assert.equal(await region.getByText(/persistid/i).count(),0);
  assert.equal(await region.getByRole('button',{name:'Actualizar órdenes'}).count(),0);
  const search=region.getByRole('textbox',{name:'Buscar paciente'});
  await search.fill(source.patient_reference);
  const row=region.getByRole('row').filter({has:page.getByRole('link',{name:source.patient_reference,exact:true})});
  await row.waitFor();
  assert.match(await row.innerText(),new RegExp(source.folio));
  assert.match(await row.innerText(),new RegExp(source.display_name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')));
  assert.doesNotMatch(await row.innerText(),new RegExp(source.id));
  // Filtrada sola, sin botón: la otra orden del cliente ya no aparece.
  await region.getByRole('link',{name:other.patient_reference,exact:true}).waitFor({state:'detached'});
  assert.deepEqual(errors,[]);
 }finally{await browser?.close();await db.end();}
});
