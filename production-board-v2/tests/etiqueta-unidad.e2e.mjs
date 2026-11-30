import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium,firefox} from 'playwright';
import {owner,config,sesion,nuevaApp,cliente,capturarOrden,aprobarOrden} from '../apps/api/test-erp/helpers.js';

import {BUSCAR_ORDENES} from './_produccion.mjs';
// Etiqueta de UP (hoja de ruta, paso 3): en el Resumen de la orden, «Etiqueta» abre una ventana con el QR, el Code128, el
// código corto con dígito verificador, el folio y el trabajo, sin paciente ni dentista; «Etiquetas (N)» imprime todas.
// MODIFICA datos (captura, aprueba e incorpora una orden con los comandos reales). Solo corre con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso etiqueta_up_ui --web 3028 --api 3128 -- node --test tests/etiqueta-unidad.e2e.mjs
// Con NAVEGADOR=firefox corre en Firefox (el navegador de David).
const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??'')||!env.ERP_OIDC_PORT)
 throw new Error('La etiqueta en navegador exige arnés aislado.');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`;
const VARIANTE='Corona de zirconio · EJEMPLO';

test('Etiqueta de UP: una o todas, con códigos legibles y sin datos del paciente',{timeout:240000},async()=>{
 let app,browser;
 try{
  app=await nuevaApp({dispatcher:false});const http=cliente(app);
  const recepcion=await sesion('recepcion'),coordinador=await sesion('coordinador');
  const paciente=`Paciente ETIQUETA ${randomUUID().slice(0,8)} SINTÉTICO`;
  const o=await capturarOrden(http,recepcion,{patient:paciente,works:[{variant:VARIANTE,quantity:'1'},{variant:VARIANTE,quantity:'1'}]});
  await aprobarOrden(http,coordinador,o.orderId,{incorporar:true});
  const {folio}=(await owner.query('SELECT folio FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,o.orderId])).rows[0];
  const ups=(await owner.query('SELECT unit_number::text AS n FROM production_units WHERE laboratory_id=$1 AND order_id=$2 ORDER BY unit_number',[config.labId,o.orderId])).rows.map(r=>r.n);
  assert.ok(ups.length>=2,`la orden debe tener al menos dos UP (tiene ${ups.length})`);

  browser=await (env.NAVEGADOR==='firefox'?firefox:chromium).launch();
  const context=await browser.newContext({viewport:{width:1500,height:950},locale:'es-MX'});
  // La ventana de etiquetas llama a print() al cargar; en Firefox el diálogo detiene la página. Se anula antes de abrirla.
  await context.addInitScript(()=>{window.print=()=>{};});
  const page=await context.newPage();page.setDefaultTimeout(30000);
  const errores=[];page.on('pageerror',e=>errores.push(e.message));
  await page.goto(`${base}/`);
  await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
  await page.waitForURL(url=>url.port===String(env.ERP_OIDC_PORT));
  await page.locator('#username').fill('coordinador');await page.locator('#password').fill('Sintetico-local-123!');await page.locator('#kc-login').click();
  await page.waitForURL(url=>url.toString().startsWith(base));
  await page.getByPlaceholder(BUSCAR_ORDENES).fill(folio);
  await page.locator('table tbody tr').filter({hasText:folio}).first().click();
  await page.getByRole('button',{name:'Detalle completo'}).click();
  await page.getByTestId('etiqueta-up').first().waitFor();
  assert.equal(await page.getByTestId('etiqueta-up').count(),ups.length);

  const ventana=async(boton)=>{
   const [pop]=await Promise.all([context.waitForEvent('page'),boton.click()]);
   await pop.waitForFunction(()=>document.querySelectorAll('section.et').length>0);
   const r=await pop.evaluate(()=>({et:document.querySelectorAll('section.et').length,svg:document.querySelectorAll('svg').length,texto:document.body.innerText}));
   await pop.close();return r;
  };
  const {digitoVerificador}=await import('../shared/produccion-codigo.mjs');
  const una=await ventana(page.getByTestId('etiqueta-up').first());
  assert.equal(una.et,1);assert.equal(una.svg,2);
  assert.ok(una.texto.includes(`${ups[0]}-${digitoVerificador(ups[0])}`)&&una.texto.includes(`UP-${ups[0]}`)&&una.texto.includes(folio),una.texto);
  assert.ok(una.texto.includes(VARIANTE),'lleva el trabajo');
  assert.ok(!una.texto.includes(paciente),'no lleva al paciente');

  const todas=await ventana(page.getByTestId('etiquetas-ups'));
  assert.equal(todas.et,ups.length);assert.equal(todas.svg,ups.length*2);
  for(const n of ups)assert.ok(todas.texto.includes(`${n}-${digitoVerificador(n)}`),`falta ${n}`);
  assert.ok(!todas.texto.includes(paciente));
  assert.deepEqual(errores,[]);
 }finally{await browser?.close();await app?.close();await owner.end();}
});
