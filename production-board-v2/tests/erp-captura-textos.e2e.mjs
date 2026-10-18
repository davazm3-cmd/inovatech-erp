// Browser focal: solo arnés aislado. No datos de trabajo, no truncamiento.
import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium,firefox} from 'playwright';
import pg from 'pg';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';
const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??''))throw new Error('Exige base y web del arnés aislado.');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`;
test('Captura: contadores y bloqueo sin POST ni recorte por exceso',{timeout:120000},async()=>{
 const browser=await(env.NAVEGADOR==='firefox'?firefox:chromium).launch();
 try{
  const page=await browser.newPage();await page.goto(`${base}/alta-local`);
  await page.getByRole('link',{name:'Iniciar sesión'}).click();
  await page.waitForURL(u=>u.port===String(env.ERP_OIDC_PORT||58091));
  await page.fill('#username','recepcion');await page.fill('#password','Sintetico-local-123!');await page.click('#kc-login');
  await page.waitForURL(u=>u.toString().startsWith(base));await page.goto(`${base}/alta-local`);
  const context=page.getByLabel('Cliente y contexto autorizado',{exact:true});
  await page.waitForFunction(()=>document.querySelector('select[aria-label="Cliente y contexto autorizado"]')?.options.length>1);
  const value=await context.locator('option').evaluateAll(xs=>xs.find(x=>x.value&&/Clínica A/.test(x.textContent))?.value??xs.find(x=>x.value)?.value);
  assert.ok(value,'contexto propio sembrado');await context.selectOption(value);
  // Recepción captura para todos los clientes: la pantalla exige elegir explícitamente el cliente de la orden.
  // El selector de cliente aparece tras elegir el contexto: esperar a que haya cliente o solicitantes antes de decidir.
  await page.waitForFunction(()=>document.querySelector('select[aria-label="Cliente de la orden"]')||document.querySelector('select[aria-label="Dentista solicitante"]')?.options.length>1);
  const cliente=page.getByLabel('Cliente de la orden',{exact:true});
  if(await cliente.count()){
   await page.waitForFunction(()=>document.querySelector('select[aria-label="Cliente de la orden"]')?.options.length>1);
   await cliente.selectOption(await cliente.locator('option').evaluateAll(xs=>xs.find(x=>x.value&&/Clínica A/.test(x.textContent))?.value??xs.find(x=>x.value)?.value));
  }
  const solicitante=page.getByLabel('Dentista solicitante',{exact:true});
  await page.waitForFunction(()=>document.querySelector('select[aria-label="Dentista solicitante"]')?.options.length>1);
  await solicitante.selectOption(await solicitante.locator('option').evaluateAll(xs=>xs.find(x=>x.value)?.value));
  const variante=page.getByLabel('Variante del trabajo 1',{exact:true});
  await page.waitForFunction(()=>document.querySelector('select[aria-label="Variante del trabajo 1"]')?.options.length>1);
  await variante.selectOption(await variante.locator('option').evaluateAll(xs=>xs.find(x=>x.value&&x.textContent.includes('Corona de zirconio'))?.value));
  const paciente=page.getByLabel('Paciente (referencia)',{exact:true});await paciente.waitFor({state:'visible'});
  let altas=0;page.on('request',r=>{if(r.method()==='POST'&&new URL(r.url()).pathname==='/api/v1/orders')altas++;});
  await paciente.fill('P'.repeat(301));assert.equal(await paciente.inputValue(),'P'.repeat(301));
  assert.match(await page.locator('#contador-paciente').textContent(),/301 \/ 300/);
  await page.getByRole('button',{name:'Enviar orden al laboratorio',exact:true}).click();
  await page.getByText('El nombre del paciente admite hasta 300 caracteres; lleva 301. Acórtelo para guardar.',{exact:true}).waitFor();assert.equal(altas,0);
  await paciente.fill('Paciente EJEMPLO');
  const comunes=page.getByLabel('Instrucciones comunes (opcional)',{exact:true});await comunes.fill('I'.repeat(10001));
  assert.equal((await comunes.inputValue()).length,10001);assert.match(await page.locator('#contador-instrucciones').textContent(),/10001 \/ 10,000/);
  await page.getByRole('button',{name:'Enviar orden al laboratorio',exact:true}).click();
  await page.getByText('Las instrucciones admiten hasta 10,000 caracteres; llevan 10001. Acórtelas para guardar.',{exact:true}).waitFor();assert.equal(altas,0);
  await comunes.fill('');
  for(const [label,expected] of [
   ['Descripción del trabajo 1 (opcional)','La descripción del trabajo 1 admite hasta 10,000 caracteres; lleva 10001.'],
   ['Instrucciones del trabajo 1 (opcional)','Las instrucciones del trabajo 1 admiten hasta 10,000 caracteres; llevan 10001.']]){
   const campo=page.getByLabel(label,{exact:true});await campo.fill('X'.repeat(10001));
   assert.equal((await campo.inputValue()).length,10001);
   const contador=await campo.getAttribute('aria-describedby');
   assert.match(await page.locator('#'+contador).textContent(),/10001 \/ 10,000/);
   await page.getByRole('button',{name:'Enviar orden al laboratorio',exact:true}).click();
   await page.getByText(expected,{exact:true}).waitFor();assert.equal(altas,0);
   await campo.fill('');
  }
  await paciente.fill('P'.repeat(300));await comunes.fill('  '+'I'.repeat(10000)+'  ');
  await page.getByLabel('Instrucciones del trabajo 1 (opcional)',{exact:true}).fill('   ');
  await page.getByLabel('Descripción del trabajo 1 (opcional)',{exact:true}).fill('  Dos   palabras  ');
  const respuesta=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/v1/orders');
  await page.getByRole('button',{name:'Enviar orden al laboratorio',exact:true}).click();
  const response=await respuesta;assert.equal(response.status(),201,await response.text());
  const acuse=await response.json();assert.ok(acuse.order_id);assert.equal(altas,1);
  const db=new pg.Pool(ownerDb(cargarConfig()));
  try{
   const row=(await db.query(`SELECT h.patient_reference,h.instructions,v.instructions AS trabajo,v.description FROM orders o
    JOIN order_header_versions h ON (h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
    JOIN works w ON (w.laboratory_id,w.order_id)=(o.laboratory_id,o.id)
    JOIN work_versions v ON (v.laboratory_id,v.work_id,v.work_revision)=(w.laboratory_id,w.id,w.work_revision)
    WHERE o.laboratory_id=$1 AND o.id=$2`,[LAB_ID,acuse.order_id])).rows[0];
   assert.deepEqual(row,{patient_reference:'P'.repeat(300),instructions:'I'.repeat(10000),trabajo:'',description:'Dos   palabras'});
  }finally{await db.end();}
  await page.reload();await page.getByText('P'.repeat(300),{exact:true}).waitFor();
  }finally{await browser.close();}
});
