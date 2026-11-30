import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';

import {abrirModulo} from './_modulos.mjs';
const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??'')||!env.ERP_OIDC_PORT)
 throw new Error('L17 navegador exige arnés aislado.');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`;
async function login(browser,user){
 const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base+'/');await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
 await page.waitForURL(u=>u.port===String(env.ERP_OIDC_PORT));await page.locator('#username').fill(user);
 await page.locator('#password').fill('Sintetico-local-123!');await page.locator('#kc-login').click();
 await page.waitForURL(u=>u.toString().startsWith(base));return {page,errors};
}

test('L17 navegador: Administración gestiona catálogo y precios en secciones separadas; Recepción carece de acceso',{timeout:120000},async()=>{
 let browser;
 try{
  browser=await chromium.launch();const admin=await login(browser,'admin-lab');
  await abrirModulo(admin.page,'Configuración');
  const nav=admin.page.getByRole('navigation',{name:'Categorías de configuración'});
  await nav.getByRole('button',{name:'Catálogos técnicos'}).click();
  const catalog=admin.page.getByRole('region',{name:'Lo que envía el dentista/clínica'});
  await catalog.getByRole('button',{name:'Agregar'}).waitFor();
  assert.equal(await catalog.getByRole('button',{name:'Agregar'}).isEnabled(),true);
  assert.match(await catalog.innerText(),/Lista definida por el laboratorio|nombres y reglas/i);
  await nav.getByRole('button',{name:'Precios'}).click();
  const prices=admin.page.getByRole('region',{name:'Listas de precios'});
  await prices.waitFor();assert.match(await prices.innerText(),/lista|precio/i);
  const reception=await login(browser,'recepcion');
  assert.equal(await reception.page.getByRole('button',{name:'Configuración',exact:true}).count(),0);
  assert.deepEqual(admin.errors,[]);assert.deepEqual(reception.errors,[]);
 }finally{await browser?.close();}
});
