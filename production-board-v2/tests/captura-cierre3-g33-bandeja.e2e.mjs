import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';

// Decisión 33 (David, 2026-10-21): la bandeja «Por aceptar» muestra paciente, trabajos, urgentes y fecha deseada, con sus filtros (§10.21).
// Entra de verdad con la sesión sintética; las filas las responde un interceptor para fijar el contenido (el servidor lo cubre captura-s36-bandeja.test.js).
const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??'')||!/^312[1-9]$/.test(env.ERP_API_PORT??'')||!env.ERP_OIDC_PORT)throw Error('Exige arnés aislado con puertos propios.');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`;
const fila=(n,extra={})=>({order_id:`00000000-0000-4000-8000-00000000000${n}`,folio:`ORD-9000${n}`,sent_at:'2031-03-01 15:00:00+00',origin_channel:'captura_laboratorio',submitted_by_name:'Recepción SINTÉTICA',
 customer_name:'Clínica SINTÉTICA',dentist_name:'Dra. SINTÉTICA',patient_name:`Paciente SINTÉTICO ${n}`,works_count:2,urgent_count:0,work_types:[{type:'fija',count:1},{type:'removible',count:1}],
 desired_date:'2031-03-20',has_missing:false,missing_count:0,...extra});

test('CA-164 navegador: columnas de §10.21 visibles y un filtro de urgencia aplicado',{timeout:240000},async()=>{
 const browser=await chromium.launch(),errors=[];
 try{
  const page=await browser.newPage();page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(30000);
  const consultas=[];
  await page.route('**/api/v1/captura/bandeja/por-aceptar*',async route=>{
   const url=new URL(route.request().url());consultas.push(url.search);
   const items=url.searchParams.get('urgentes')==='si'?[fila(2,{urgent_count:1})]:[fila(1),fila(2,{urgent_count:1})];
   await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({items,next_cursor:null})});
  });
  await page.goto(`${base}/captura/por-aceptar`);await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();await page.waitForURL(u=>u.port===String(env.ERP_OIDC_PORT));
  await page.locator('#username').fill('recepcion');await page.locator('#password').fill('Sintetico-local-123!');await page.locator('#kc-login').click();await page.waitForURL(u=>u.toString().startsWith(base));
  await page.getByRole('heading',{name:'Pedidos por aceptar'}).waitFor();
  const tabla=page.getByRole('table');await tabla.waitFor().catch(async e=>{throw new Error(e.message+' | pantalla: '+(await page.locator('main').innerText()).slice(0,300));});
  for(const col of['Folio','Enviado','Canal','Cliente','Dentista','Paciente','Trabajos','Urgentes','Fecha deseada','Estado'])await tabla.getByRole('columnheader',{name:col,exact:true}).waitFor();
  const r1=tabla.getByRole('row').filter({hasText:'ORD-90001'});
  await r1.getByText('Paciente SINTÉTICO 1').waitFor();await r1.getByText('Fija ×1 y Removible ×1').waitFor();await r1.getByText('Ninguno').waitFor();await r1.getByText('20 de marzo de 2031').waitFor();
  const r2=tabla.getByRole('row').filter({hasText:'ORD-90002'});await r2.getByText('1 de 2').waitFor();
  // Filtro de urgencia: solo queda la fila con urgentes y la consulta lleva el parámetro.
  await page.getByLabel('Urgencia').selectOption('si');await page.getByRole('button',{name:'Filtrar',exact:true}).click();
  await page.waitForFunction(()=>document.querySelectorAll('tbody tr').length===1);
  assert.equal(await tabla.getByRole('row').filter({hasText:'ORD-90001'}).count(),0);
  assert.ok(consultas.some(q=>q.includes('urgentes=si')),JSON.stringify(consultas));
  assert.ok(consultas[0]===''||!consultas[0].includes('urgentes'));
  assert.deepEqual(errors,[]);
 }finally{await browser.close();}
});
