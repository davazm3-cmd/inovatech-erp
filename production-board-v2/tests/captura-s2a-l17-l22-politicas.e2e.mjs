import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {owner,config} from '../apps/api/test-erp/helpers.js';

import {abrirModulo, tieneModulo} from './_modulos.mjs';
const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??'')||!env.ERP_OIDC_PORT)
 throw new Error('L18 navegador exige base, web y OIDC del arnés aislado.');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`;
async function login(browser,user,{configuration=true}={}){
 const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base+'/');await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
 await page.waitForURL(u=>u.port===String(env.ERP_OIDC_PORT));
 await page.locator('#username').fill(user);await page.locator('#password').fill('Sintetico-local-123!');
 await page.locator('#kc-login').click();await page.waitForURL(u=>u.toString().startsWith(base));
 if(configuration){await abrirModulo(page,'Configuración');
  await page.getByRole('navigation',{name:'Categorías de configuración'}).getByRole('button',{name:'Usuarios, roles y permisos'}).click();}
 return {page,errors};
}

test('L18 navegador: Administración edita política versionada con motivo; Recepción carece de acción y ayuda',{timeout:120000},async()=>{
 let browser;
 try{
  browser=await chromium.launch();
  const admin=await login(browser,'admin-lab');
  let command=null;admin.page.on('request',request=>{if(request.url().includes('/politicas')&&request.method()==='POST')command=request.postData();});
  const section=admin.page.getByRole('region',{name:'Políticas de captura por clínica'});
  const form=section.getByRole('region',{name:'Políticas de captura'});
  // SPEC-CONFIGURACION RC-21: la pantalla dice quién cambia las políticas sin nombrar el permiso interno.
  await form.getByText('Solo quien administra la configuración').waitFor();
  assert.match(await form.innerText(),/Solo quien administra la configuración cambia las políticas/);
  assert.doesNotMatch(await form.innerText(),/configuracion\.gestionar/);
  const client=(await owner.query("SELECT id FROM customers WHERE laboratory_id=$1 AND kind='clinic' AND active ORDER BY display_name,id LIMIT 1",[config.labId])).rows[0];
  assert.ok(client);
  const original=(await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,client.id])).rows[0].revision;
  await form.getByLabel('Clínica').selectOption(client.id);
  await form.getByText(`Versión vigente: ${original}`).waitFor();
  // Decisión 5 (S2): la sucursal es automática; ya no se elige en la política.
  assert.equal(await form.getByLabel('¿Exigir sucursal?').count(),0,'la política ya no ofrece elegir la sucursal');
  await form.getByText('Sucursal: automática.').waitFor();
  await form.getByLabel('Motivo del cambio').fill('Cambio de política L18 SINTÉTICO');
  await form.getByRole('button',{name:'Guardar nueva versión'}).click();
  await form.getByRole('status').getByText(`Política guardada en versión ${Number(original)+1}.`).waitFor({timeout:8000}).catch(async()=>assert.fail(`Sin acuse: ${await form.innerText()} · cuerpo ${command}`));
  const changed=(await owner.query('SELECT revision::text FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,client.id])).rows[0];
  assert.equal(changed.revision,String(Number(original)+1));
  const denied=await login(browser,'recepcion',{configuration:false});
  assert.equal(await tieneModulo(denied.page,'Configuración'),false);
  assert.equal(await denied.page.getByRole('region',{name:'Políticas de captura por clínica'}).count(),0);
  assert.deepEqual(admin.errors,[]);assert.deepEqual(denied.errors,[]);
 }finally{await browser?.close();await owner.end();}
});
