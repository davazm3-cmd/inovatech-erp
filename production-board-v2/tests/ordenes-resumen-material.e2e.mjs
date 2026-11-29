import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium, firefox} from 'playwright';
import {owner,config,sesion,nuevaApp,cliente,capturarOrden} from '../apps/api/test-erp/helpers.js';

import {BUSCAR_TABLERO} from './_produccion.mjs';
// «Lo que deja la clínica» en Órdenes → Detalle completo → Resumen (HR-1, 2026-10-22). Son piezas logísticas, no clínicas.
const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??'')||!env.ERP_OIDC_PORT)
 throw new Error('El resumen de material en navegador exige arnés aislado.');
const MOTOR=env.NAVEGADOR==='firefox'?firefox:chromium;
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`;

async function entrar(browser,username){
 const context=await browser.newContext({viewport:{width:1500,height:950},locale:'es-MX'}),page=await context.newPage();page.setDefaultTimeout(30000);
 const errores=[];page.on('pageerror',e=>errores.push(e.message));
 await page.goto(`${base}/`);
 await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
 await page.waitForURL(url=>url.port===String(env.ERP_OIDC_PORT));
 await page.locator('#username').fill(username);await page.locator('#password').fill('Sintetico-local-123!');await page.locator('#kc-login').click();
 await page.waitForURL(url=>url.toString().startsWith(base));
 return {context,page,errores};
}
async function abrirResumen(page,folio){
 await page.goto(`${base}/`);
 await page.getByPlaceholder(BUSCAR_TABLERO).fill(folio);
 await page.locator('table tbody tr').filter({hasText:folio}).first().click();
 await page.getByRole('button',{name:'Detalle completo'}).click();
}

test('Resumen de la orden: «Lo que deja la clínica» lista las piezas y se omite sin piezas',{timeout:240000},async()=>{
 let app,browser,s;
 try{
  app=await nuevaApp({dispatcher:false});const http=cliente(app);
  const recepcion=await sesion('recepcion');
  const folioDe=async id=>(await owner.query('SELECT folio FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,id])).rows[0].folio;
  const con=await capturarOrden(http,recepcion,{patient:`Paciente MATERIAL ${randomUUID().slice(0,8)} SINTÉTICO`});
  const sin=await capturarOrden(http,recepcion,{patient:`Paciente SIN MATERIAL ${randomUUID().slice(0,8)} SINTÉTICO`});
  const rev=(await owner.query('SELECT header_revision FROM orders WHERE laboratory_id=$1 AND id=$2',[config.labId,con.orderId])).rows[0].header_revision;
  await owner.query("INSERT INTO order_sent_items(laboratory_id,order_id,header_revision,item_no,kind,label,other_text) VALUES($1,$2,$3,1,'otro','Otro','Modelo SINTÉTICO A')",[config.labId,con.orderId,rev]);
  await owner.query("INSERT INTO order_sent_items(laboratory_id,order_id,header_revision,item_no,kind,label,other_text) VALUES($1,$2,$3,2,'otro','Otro','Mordida SINTÉTICA B')",[config.labId,con.orderId,rev]);
  const [folioCon,folioSin]=[await folioDe(con.orderId),await folioDe(sin.orderId)];

  browser=await MOTOR.launch();
  s=await entrar(browser,'recepcion');
  await abrirResumen(s.page,folioCon);
  const bloque=s.page.getByTestId('material-dejado');
  await bloque.waitFor();
  assert.match(await bloque.innerText(),/Lo que deja la clínica/);
  const piezas=s.page.getByTestId('material-dejado-pieza');
  assert.equal(await piezas.count(),2);
  const texto=await piezas.allInnerTexts();
  assert.ok(texto[0].includes('Modelo SINTÉTICO A')&&texto[1].includes('Mordida SINTÉTICA B'),texto.join('|'));
  assert.equal(await s.page.getByTestId('material-dejado-destino').first().innerText().then(t=>t.trim()),'Sin registrar');

  await abrirResumen(s.page,folioSin);
  await s.page.getByText('Resumen',{exact:true}).first().waitFor();
  assert.equal(await s.page.getByTestId('material-dejado').count(),0);
  assert.deepEqual(s.errores,[]);
 }finally{await s?.context.close();await browser?.close();await app?.close();await owner.end();}
});
