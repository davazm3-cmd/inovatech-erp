import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {chromium,firefox} from 'playwright';
import {owner,config,sesion,nuevaApp,cliente,capturarOrden,aprobarOrden,procesarEventos} from '../apps/api/test-erp/helpers.js';
import {digitoVerificador} from '../shared/produccion-codigo.mjs';

import {abrirModulo} from './_modulos.mjs';
import {poolRuntime} from '../apps/api/src/conexiones.js';
// Tablet de estación (hoja de ruta, paso 4): la tablet sin registro lo dice; Administración la registra desde Configuración →
// Estaciones → Tablets y fija el PIN del gafete en Personal; en /estacion el técnico se identifica en modo manual con PIN y
// confirmación, y la lectura de la UP queda en la lista.
// MODIFICA datos (captura, aprueba e incorpora una orden; registra una tablet y un PIN). Solo corre con el arnés aislado:
//   node dev/erp/entorno-prueba.mjs --caso estacion_ui --web 3027 --api 3127 -- node --test tests/estacion.e2e.mjs
// Con NAVEGADOR=firefox corre en Firefox (el navegador de David).
const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??'')||!env.ERP_OIDC_PORT)
 throw new Error('La tablet de estación en navegador exige arnés aislado.');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`;
const PIN='482193';

test('Tablet de estación: registro, PIN del gafete, identificación manual y lectura de la UP',{timeout:240000},async()=>{
 let app,browser,runtime;
 try{
  app=await nuevaApp({dispatcher:false});const http=cliente(app);
  runtime=poolRuntime(config, {max:2});
  const recepcion=await sesion('recepcion'),coordinador=await sesion('coordinador');
  const o=await capturarOrden(http,recepcion,{patient:`Paciente ESTACIÓN ${randomUUID().slice(0,8)} SINTÉTICO`});
  await aprobarOrden(http,coordinador,o.orderId,{incorporar:true});
  await procesarEventos(runtime,o.orderId);
  const up=(await owner.query(`SELECT pu.unit_number::text AS n, s.label FROM production_units pu
    JOIN stations s ON s.laboratory_id=pu.laboratory_id AND s.id=pu.station_id
    WHERE pu.laboratory_id=$1 AND pu.order_id=$2 ORDER BY pu.unit_number LIMIT 1`,[config.labId,o.orderId])).rows[0];
  assert.ok(up?.label,'la UP debe quedar en una estación');
  const tecnico=(await owner.query(`SELECT employee_code, display_name FROM staff_members
    WHERE laboratory_id=$1 AND employee_code='EMP-01' AND active`,[config.labId])).rows[0];
  assert.ok(tecnico,'falta el técnico sintético EMP-01');
  const etiqueta=`Tablet e2e ${randomUUID().slice(0,6)}`;

  browser=await (env.NAVEGADOR==='firefox'?firefox:chromium).launch();
  const context=await browser.newContext({viewport:{width:1280,height:900},locale:'es-MX'});
  const page=await context.newPage();page.setDefaultTimeout(30000);
  const errores=[];page.on('pageerror',e=>errores.push(e.message));
  await page.goto(`${base}/`);
  await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
  await page.waitForURL(url=>url.port===String(env.ERP_OIDC_PORT));
  await page.locator('#username').fill('admin-lab');await page.locator('#password').fill('Sintetico-local-123!');await page.locator('#kc-login').click();
  await page.waitForURL(url=>url.toString().startsWith(base));

  await page.goto(`${base}/estacion`);
  await page.getByTestId('estacion-sin-registro').waitFor();

  // Registro de esta tablet (este navegador) en la estación donde está la UP.
  await page.goto(`${base}/`);
  await abrirModulo(page,'Configuración');
  const categorias=page.getByRole('navigation',{name:'Categorías de configuración'});
  await categorias.getByRole('button',{name:'Estaciones y rutas'}).click();
  await page.getByRole('button',{name:`Acciones de ${up.label}`,exact:true}).first().click();
  await page.getByRole('menuitem',{name:'Tablets…'}).click();
  const dlgTablets=page.getByRole('dialog',{name:`Tablets de ${up.label}`});
  await dlgTablets.locator('#tablet-etiqueta').fill(etiqueta);
  await dlgTablets.getByRole('button',{name:'Registrar',exact:true}).click();
  await page.getByText('Tablet registrada').first().waitFor();
  await dlgTablets.getByRole('list',{name:'Tablets registradas'}).getByText(etiqueta).waitFor();
  await dlgTablets.getByRole('button',{name:'Cerrar',exact:true}).last().click();

  // PIN del gafete del técnico.
  await categorias.getByRole('button',{name:'Laboratorio'}).click();
  await page.getByRole('button',{name:`Acciones de ${tecnico.display_name}`,exact:true}).click();
  await page.getByRole('menuitem',{name:'Fijar PIN del gafete…'}).click();
  const dlgPin=page.getByRole('dialog');
  await dlgPin.getByTestId('pin-estado').waitFor();
  await dlgPin.locator('#pin-nuevo').fill(PIN);await dlgPin.locator('#pin-repetido').fill(PIN);
  await dlgPin.getByRole('button',{name:'Guardar PIN'}).click();
  await page.getByText(/PIN del gafete (fijado|cambiado)/).first().waitFor();

  // La tablet ya conoce su estación.
  await page.goto(`${base}/estacion`);
  assert.equal((await page.getByTestId('estacion-nombre').innerText()).trim(),up.label);
  assert.equal((await page.getByTestId('estacion-tecnico').innerText()).trim(),'Escanea su gafete');
  await page.getByText('Todavía no hay lecturas en esta tablet.').waitFor();

  // Gafete en modo manual: pide PIN y confirmación antes de enviar.
  await page.getByRole('button',{name:'Captura manual'}).click();
  const manual=page.getByRole('region',{name:'Captura manual'});
  await manual.getByTestId('manual-codigo').fill(`GAF-${tecnico.employee_code}`);
  await manual.getByRole('button',{name:'Revisar'}).click();
  await manual.getByRole('alert').getByText('Escribe el PIN del gafete (4 a 8 dígitos).').waitFor();
  await manual.getByTestId('manual-pin').fill(PIN);
  await manual.getByRole('button',{name:'Revisar'}).click();
  await manual.getByTestId('manual-confirmar').getByText(`Identificarse con el gafete ${tecnico.employee_code}.`).waitFor();
  await manual.getByRole('button',{name:'Confirmar'}).click();
  await page.getByTestId('estacion-tecnico').getByText(tecnico.display_name).waitFor();

  // Lectura de la UP con el lector (el campo recibe el código corto y Enter).
  await manual.getByRole('button',{name:'Volver al lector'}).click();
  const campo=page.getByTestId('estacion-lectura');
  await campo.fill(`${up.n}-${digitoVerificador(up.n)}`);
  await campo.press('Enter');
  const lecturas=page.getByTestId('estacion-lecturas');
  await lecturas.locator('li[data-resultado="inicio"]').waitFor();
  assert.equal(await lecturas.locator('li[data-resultado="gafete"]').count(),1);
  await page.waitForFunction(()=>document.activeElement?.dataset?.testid==='estacion-lectura');

  const escaneos=(await owner.query(`SELECT ps.source, ps.result FROM production_scans ps JOIN station_devices d
    ON d.laboratory_id=ps.laboratory_id AND d.id=ps.device_id WHERE ps.laboratory_id=$1 AND d.label=$2 ORDER BY ps.at`,[config.labId,etiqueta])).rows;
  assert.deepEqual(escaneos,[{source:'manual',result:'gafete'},{source:'lector',result:'inicio'}]);
  assert.deepEqual(errores,[]);
 }finally{await browser?.close();await app?.close();await runtime?.end();await owner.end();}
});
