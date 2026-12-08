import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import pg from 'pg';
import {elegirPrimerDentista} from './_selector-dentista.mjs';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';
import {AMBITOS_AVISO_CAPTURA,queAmbitoCaptura} from '../shared/captura-textos-configuracion.mjs';

const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??'')||!/^312[1-9]$/.test(env.ERP_API_PORT??'')||!env.ERP_OIDC_PORT)throw Error('Exige arnés aislado con base, web, API y OIDC propios.');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`;

// CA-005 · R-05 · R-132: recepción no lee la configuración, pero al abrir la captura ve qué falta; y antes de registrar,
// «Lo que envía el dentista/clínica» dice qué tipo no tiene lista y que solo cuenta un enlace o archivo de escaneo.
test('CA-005 navegador: recepción ve lo que falta configurar (sin enlaces) y Administración con enlace a la sección',{timeout:120000},async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig()));let browser,apagados=[];
 try{
  // Sin lista para ningún tipo durante la prueba; se restaura al final.
  apagados=(await db.query("UPDATE tech_catalog_items SET active=false,revision=revision+1 WHERE laboratory_id=$1 AND catalog_key='elementos_enviados' AND active RETURNING id",[LAB_ID])).rows.map(r=>r.id);
  const faltan=(await db.query('SELECT a FROM unnest($2::text[]) a WHERE NOT EXISTS(SELECT 1 FROM settings_current s WHERE s.laboratory_id=$1 AND s.scope=a)',[LAB_ID,AMBITOS_AVISO_CAPTURA])).rows.map(r=>r.a);
  const fija=(await db.query("SELECT label FROM tech_catalog_items WHERE laboratory_id=$1 AND catalog_key='tipos_trabajo' AND code='fija' AND active",[LAB_ID])).rows[0]?.label;
  assert.ok(fija,'el tipo Fija existe en la semilla');
  browser=await chromium.launch();const page=await browser.newPage();page.setDefaultTimeout(30000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(`${base}/`);await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();await page.waitForURL(u=>u.port===String(env.ERP_OIDC_PORT));
  await page.fill('#username','recepcion');await page.fill('#password','Sintetico-local-123!');await page.click('#kc-login');await page.waitForURL(u=>u.toString().startsWith(base));
  const configuracion=[];page.on('response',r=>{if(r.url().includes('/api/v1/configuracion/ajustes'))configuracion.push(r.status());});
  await page.goto(`${base}/ordenes`);
  const aviso=page.locator('[data-capture-id="captura.aviso-configuracion.mensaje-01"]');await aviso.waitFor();
  const texto=await aviso.innerText();
  assert.match(texto,/^Antes de empezar: falta configurar\n/);
  assert.ok(texto.includes(`la lista de lo que envía el dentista/clínica para ${fija}`),texto);
  for(const scope of faltan)assert.ok(texto.includes(queAmbitoCaptura(scope)),`${scope}: ${texto}`);
  assert.deepEqual(configuracion,[],'el aviso no depende de leer la configuración');
  // David (2026-12-08): flota al centro sin empujar el formulario; Recepción no configura, así que no ve enlaces; «Entendido» lo cierra.
  assert.equal(await aviso.locator('[data-capture-id="captura.aviso-configuracion.enlace-01"]').count(),0,'Recepción: sin enlaces');
  assert.ok(texto.includes('Pide a Administración que lo configure.'),texto);
  assert.equal(await aviso.evaluate(n=>getComputedStyle(n.parentElement).position),'fixed','el aviso no ocupa lugar en el flujo');
  await aviso.getByRole('button',{name:'Entendido',exact:true}).click();
  await aviso.waitFor({state:'detached'});
  await elegirPrimerDentista(page);
  await page.getByRole('article',{name:'Trabajo 1',exact:true}).getByRole('radiogroup',{name:'Tipo del trabajo 1'}).getByRole('radio',{name:fija,exact:true}).check();
  await page.getByRole('region',{name:'Lo que envía el dentista/clínica, trabajo 1'}).getByText('El laboratorio no ha configurado qué se envía para este tipo.').waitFor();
  assert.deepEqual(errors,[]);
  // Administración sí configura: cada falta lleva su enlace a la sección y abre Configuración en ella.
  const ctx=await browser.newContext();const adm=await ctx.newPage();adm.setDefaultTimeout(30000);
  await adm.goto(`${base}/`);await adm.getByRole('button',{name:'Iniciar sesión',exact:true}).click();await adm.waitForURL(u=>u.port===String(env.ERP_OIDC_PORT));
  await adm.fill('#username','admin-lab');await adm.fill('#password','Sintetico-local-123!');await adm.click('#kc-login');await adm.waitForURL(u=>u.toString().startsWith(base));
  await adm.goto(`${base}/ordenes`);
  const avisoAdm=adm.locator('[data-capture-id="captura.aviso-configuracion.mensaje-01"]');await avisoAdm.waitFor();
  const enlace=avisoAdm.locator('li[data-capture-instance="elementos_enviados"] a');
  assert.equal(await enlace.getAttribute('href'),'/?modulo=configuracion&pestana=catalogos#config-captura-elementos-enviados');
  assert.equal(await enlace.getAttribute('target'),'_blank');
  await adm.goto(`${base}${await enlace.getAttribute('href')}`);
  await adm.locator('#config-captura-elementos-enviados').waitFor();
  await adm.waitForFunction(()=>{const r=document.getElementById('config-captura-elementos-enviados')?.getBoundingClientRect();return r&&r.top>=0&&r.top<window.innerHeight/2;});
  await ctx.close();
 }finally{
  if(apagados.length)await db.query('UPDATE tech_catalog_items SET active=true,revision=revision+1 WHERE laboratory_id=$1 AND id=ANY($2::uuid[])',[LAB_ID,apagados]);
  await browser?.close();await db.end();
 }
});
