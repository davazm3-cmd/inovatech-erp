import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import pg from 'pg';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';
import {AMBITOS_AVISO_CAPTURA,queAmbitoCaptura} from '../shared/captura-textos-configuracion.mjs';
import {textoElementosSinLista} from '../shared/captura-textos-elementos.mjs';

const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??'')||!/^312[1-9]$/.test(env.ERP_API_PORT??'')||!env.ERP_OIDC_PORT)throw Error('Exige arnés aislado con base, web, API y OIDC propios.');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`;

// CA-005 · R-05 · R-132: recepción no lee la configuración, pero al abrir la captura ve qué falta; y antes de registrar,
// «Lo que envía la clínica» dice qué tipo no tiene lista y que solo cuenta un enlace o archivo de escaneo.
test('CA-005 navegador: recepción ve lo que falta configurar, también la lista de lo que envía la clínica',{timeout:120000},async()=>{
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
  assert.match(texto,/^Antes de empezar: falta configurar /);
  assert.ok(texto.includes(`la lista de lo que envía la clínica para ${fija}`),texto);
  for(const scope of faltan)assert.ok(texto.includes(queAmbitoCaptura(scope)),`${scope}: ${texto}`);
  assert.deepEqual(configuracion,[],'el aviso no depende de leer la configuración');
  await page.getByLabel('Cliente responsable').selectOption({index:1});
  await page.locator('.captura-trabajos > article').first().getByRole('radiogroup',{name:'Tipo',exact:true}).getByRole('radio',{name:fija,exact:true}).check();
  const elementos=page.locator('fieldset[data-help-id="captura.elementos"]');
  await elementos.getByRole('alert').filter({hasText:textoElementosSinLista({tipo:[fija],laboratorio:true})}).waitFor();
  assert.deepEqual(errors,[]);
 }finally{
  if(apagados.length)await db.query('UPDATE tech_catalog_items SET active=true,revision=revision+1 WHERE laboratory_id=$1 AND id=ANY($2::uuid[])',[LAB_ID,apagados]);
  await browser?.close();await db.end();
 }
});
