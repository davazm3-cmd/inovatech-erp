import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import pg from 'pg';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';

const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??'')||!/^312[1-9]$/.test(env.ERP_API_PORT??'')||!env.ERP_OIDC_PORT)throw Error('Exige arnés aislado con base, web, API y OIDC propios.');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`;
const ADMIN='a0000000-0000-4000-8000-000000000001';

test('CA-027 navegador: contexto antiguo permite leer, sin ofrecer alta en ambos editores',{timeout:120000},async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig()));let browser;
 try{
  const source=(await db.query(`SELECT o.id,o.customer_id,h.patient_reference FROM orders o
   JOIN order_admin oa ON(oa.laboratory_id,oa.order_id)=(o.laboratory_id,o.id)
   JOIN order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
   JOIN customers customer ON(customer.laboratory_id,customer.id)=(o.laboratory_id,o.customer_id)
   WHERE o.laboratory_id=$1 AND o.contract_version=2 AND o.submitted_at IS NOT NULL
    AND customer.kind='clinic'
    AND (o.capture_schema IS DISTINCT FROM 'captura-v1' OR oa.published_at IS NOT NULL)
   ORDER BY o.id LIMIT 1`,[LAB_ID])).rows[0];assert.ok(source);
  const context=randomUUID();
  await db.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'lab_staff',$4)",[LAB_ID,context,ADMIN,source.customer_id]);
  for(const permission of ['orders.read','orders.create'])await db.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[LAB_ID,context,permission]);
  browser=await chromium.launch();const page=await browser.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto(`${base}/captura/ordenes?context=${context}`);
  await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();await page.waitForURL(url=>url.port===String(env.ERP_OIDC_PORT));
  await page.locator('#username').fill('admin-lab');await page.locator('#password').fill('Sintetico-local-123!');await page.locator('#kc-login').click();
  await page.waitForURL(url=>url.toString().startsWith(base));
  await page.getByRole('combobox',{name:/Contexto de captura/}).selectOption(context);
  await page.getByText('Este contexto conserva lectura de órdenes anteriores, pero no permite capturar otra orden. Elige una recepción explícita.').waitFor();
  assert.equal(await page.getByTestId('captura-alta-directa-registrar').count(),0);
  const fields=page.getByRole('group',{name:'Datos de la orden'});
  assert.notEqual(await fields.getAttribute('disabled'),null,await fields.evaluate(element=>element.outerHTML.slice(0,200)));
  assert.equal(await page.getByRole('textbox',{name:/Nombre o referencia del paciente/}).isDisabled(),true);
  assert.equal(await page.getByRole('button',{name:'+ Nuevo dentista'}).count(),0);
  // /ordenes es la misma Captura (la alta local se retiró el 2026-10-18) y, debajo, la lista de órdenes del contexto.
  await page.goto(`${base}/ordenes?context=${context}`);
  await page.getByRole('combobox',{name:/Contexto de captura/}).selectOption(context);
  await page.getByText('Este contexto conserva lectura de órdenes anteriores, pero no permite capturar otra orden. Elige una recepción explícita.').waitFor();
  assert.equal(await page.getByTestId('captura-alta-directa-registrar').count(),0);
  // La lista de órdenes es la de la clínica en su portal; bajo la Captura el laboratorio no ve ni el selector ni la nota (David, 2026-12-05).
  assert.equal(await page.getByRole('note').filter({hasText:'tablero de órdenes'}).count(),0);
  assert.equal(await page.getByLabel('Cliente y contexto autorizado',{exact:true}).count(),0);
  assert.equal(await page.getByRole('region',{name:'Órdenes autorizadas'}).count(),0);
  // La lectura del contexto antiguo se conserva en el detalle de seguimiento.
  await page.goto(`${base}/ordenes/orders/${source.id}?context=${context}`);
  await page.getByText(source.patient_reference,{exact:true}).first().waitFor();
  assert.deepEqual(errors,[]);
 }finally{await browser?.close();await db.end();}
});
