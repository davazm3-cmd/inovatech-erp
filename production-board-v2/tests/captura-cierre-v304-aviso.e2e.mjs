import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {owner,config} from '../apps/api/test-erp/helpers.js';

// Punto 4 de CAPTURA-DECISIONES-CIERRE (David, 2026-10-21): V-304 [L] es un aviso en la ficha de la clínica que nombra la
// clínica y las políticas del portal sin elegir; no frena la captura del laboratorio y desaparece al guardarlas.
const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??'')||!env.ERP_OIDC_PORT)
 throw new Error('V-304 navegador exige base, web y OIDC del arnés aislado.');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`;

test('V-304 navegador: la ficha de la clínica avisa qué políticas del portal faltan y el aviso se va al guardarlas',{timeout:120000},async()=>{
 let browser;
 try{
  const clinica=(await owner.query(`SELECT c.id,c.display_name FROM customers c JOIN customer_portal_settings p USING(laboratory_id)
   WHERE p.customer_id=c.id AND c.laboratory_id=$1 AND c.kind='clinic' AND c.active AND p.capture_confirmed_at IS NULL
   ORDER BY c.display_name,c.id LIMIT 1`,[config.labId])).rows[0];
  assert.ok(clinica,'la semilla trae una clínica con políticas del portal sin elegir');
  browser=await chromium.launch();
  const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'/');await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
  await page.waitForURL(u=>u.port===String(env.ERP_OIDC_PORT));
  await page.locator('#username').fill('admin-lab');await page.locator('#password').fill('Sintetico-local-123!');
  await page.locator('#kc-login').click();await page.waitForURL(u=>u.toString().startsWith(base));
  await page.getByRole('button',{name:'Configuración',exact:true}).click();
  await page.getByRole('navigation',{name:'Categorías de configuración'}).getByRole('button',{name:'Usuarios, roles y permisos'}).click();
  const form=page.getByRole('region',{name:'Políticas de captura por clínica'}).getByRole('region',{name:'Políticas de captura'});
  await form.getByText('Solo quien tiene').waitFor();
  await form.getByLabel('Clínica').selectOption(clinica.id);
  const aviso=form.getByTestId('politicas-portal-pendientes');
  await aviso.waitFor();
  assert.equal(await aviso.innerText(),
   `Falta elegir en el portal de ${clinica.display_name}: Quién pide, La clínica aprueba sus pedidos, Quién ve los presupuestos. El laboratorio sigue capturando para esta clínica; solo su portal espera estas políticas.`);
  await form.getByLabel('Quién crea órdenes').selectOption('dentistas');
  await form.getByLabel('¿La clínica aprueba órdenes?').selectOption('false');
  await form.getByLabel('Quién ve presupuestos').selectOption('todos');
  // Decisión 5 (S2): la sucursal es automática; ya no se elige en la política.
  assert.equal(await form.getByLabel('¿Exigir sucursal?').count(),0,'la política ya no ofrece elegir la sucursal');
  await form.getByText('Sucursal: automática.').waitFor();
  await form.getByLabel('Motivo del cambio').fill('Políticas del portal V-304 SINTÉTICO');
  await form.getByRole('button',{name:'Guardar nueva versión'}).click();
  await form.getByRole('status').getByText(/Política guardada en versión \d+\./).waitFor({timeout:8000});
  await aviso.waitFor({state:'detached',timeout:8000});
  const guardada=(await owner.query('SELECT capture_confirmed_at IS NOT NULL AS confirmada FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[config.labId,clinica.id])).rows[0];
  assert.equal(guardada.confirmada,true);
  assert.deepEqual(errors,[]);
 }finally{await browser?.close();await owner.end();}
});
