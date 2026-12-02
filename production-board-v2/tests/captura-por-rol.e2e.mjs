import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import pg from 'pg';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';

import {abrirModulo} from './_modulos.mjs';
const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')
  ||!/^302[1-9]$/.test(env.ERP_WEB_PORT??'')
  ||!/^312[1-9]$/.test(env.ERP_API_PORT??'')
  ||!env.ERP_OIDC_PORT)throw Error('Captura por rol en navegador exige el arnés aislado con base, API, web y OIDC propios.');

const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`;
const adminId='a0000000-0000-4000-8000-000000000001';
const targetId='a0000000-0000-4000-8000-000000000005';

async function login(browser,username){
 const context=await browser.newContext(),page=await context.newPage(),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.goto(base+'/');
 await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
 await page.waitForURL(url=>url.port===String(env.ERP_OIDC_PORT));
 await page.locator('#username').fill(username);
 await page.locator('#password').fill('Sintetico-local-123!');
 await page.locator('#kc-login').click();
 await page.waitForURL(url=>url.toString().startsWith(base));
 return {context,page,errors};
}
async function usuarios(page){
 await page.goto(base+'/');
 await abrirModulo(page,'Configuración');
 await page.getByRole('navigation',{name:'Categorías de configuración'})
  .getByRole('button',{name:'Usuarios, roles y permisos'}).click();
 await page.getByRole('textbox',{name:'Buscar usuarios'}).waitFor();
}
async function buscar(page,search,texto){
 // La búsqueda va al servidor tras 300 ms: se espera su respuesta para no actuar sobre la lista anterior.
 const listo=page.waitForResponse(r=>{const u=new URL(r.url());return u.pathname==='/api/v1/configuracion/usuarios'&&u.searchParams.get('q')===texto.trim();});
 await search.fill(texto);await listo;
}
async function abrirAcciones(page,name){
 const row=page.getByRole('row').filter({hasText:name});
 await row.getByRole('button',{name:`Acciones de ${name}`}).click();
 return row;
}
async function contextos(page){
 const response=await page.request.get(base+'/api/v1/order-contexts');
 assert.equal(response.status(),200);
 return (await response.json()).items;
}

// Captura por rol (David, 2026-10-23; 215): Administración da el rol y la persona captura; no hay «Recepción global» aparte.
test('captura por rol en navegador: el rol que crea órdenes habilita la Captura y quitarlo la retira',{timeout:180000},async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig()));let browser;
 try{
  const users=(await db.query('SELECT id,display_name FROM users WHERE laboratory_id=$1 AND id=ANY($2::uuid[])',[LAB_ID,[adminId,targetId]])).rows;
  const targetName=users.find(user=>user.id===targetId)?.display_name;
  assert.ok(targetName,'la semilla contiene al destinatario sintético');
  browser=await chromium.launch();
  const admin=await login(browser,'admin-lab');
  // Administración captura desde que entra: su rol trae ordenes.crear.
  assert.ok((await contextos(admin.page)).some(item=>item.capture_all_customers&&item.can_capture),'el administrador captura por su rol');
  await usuarios(admin.page);
  const search=admin.page.getByRole('textbox',{name:'Buscar usuarios'});
  await buscar(admin.page,search,targetName);
  const row=admin.page.getByRole('row').filter({hasText:targetName});
  await row.waitFor();
  await abrirAcciones(admin.page,targetName);
  assert.equal(await admin.page.getByRole('menuitem',{name:/recepción global/i}).count(),0,'ya no hay acción aparte');
  await admin.page.getByRole('menuitem',{name:'Gestionar roles…'}).click();
  const roles=admin.page.getByRole('dialog',{name:`Roles de ${targetName}`});
  await roles.getByRole('checkbox',{name:'Atención a clientes'}).check();
  await roles.getByRole('button',{name:'Aplicar 1 cambio'}).click();
  await roles.waitFor({state:'hidden'});

  const recipient=await login(browser,'almacen');
  await recipient.page.getByTestId('aviso-entorno').getByRole('link',{name:'Captura de órdenes'}).click();
  await recipient.page.waitForURL(url=>new URL(url).pathname==='/ordenes');
  const own=(await contextos(recipient.page)).find(item=>item.capture_all_customers);
  assert.equal(own?.can_capture,true,'el rol basta para capturar');
  await recipient.page.goto(`${base}/captura/ordenes?context=${own.context_id}`);
  await recipient.page.getByTestId('captura-alta-directa-registrar').waitFor();

  await abrirAcciones(admin.page,targetName);
  await admin.page.getByRole('menuitem',{name:'Gestionar roles…'}).click();
  await roles.getByRole('checkbox',{name:'Atención a clientes'}).uncheck();
  await roles.getByRole('button',{name:'Aplicar 1 cambio'}).click();
  await roles.waitFor({state:'hidden'});
  assert.equal((await contextos(recipient.page)).find(item=>item.context_id===own.context_id)?.can_capture,false,'sin el rol no captura');
  await recipient.page.reload();
  // Sin ningún contexto que capture, el aviso dice a quién pedirlo, no que elija otro contexto (P-118, 2026-10-27).
  await recipient.page.getByText('Este contexto conserva lectura de órdenes anteriores, pero no permite capturar otra orden. Para capturar, la administración debe darte un rol que cree órdenes en Configuración → Usuarios («Gestionar roles…»).').waitFor();
  assert.equal(await recipient.page.getByText('Elige un contexto del grupo «Para capturar órdenes»',{exact:false}).count(),0);
  assert.equal(await recipient.page.getByTestId('captura-alta-directa-registrar').count(),0);
  assert.deepEqual(admin.errors,[]);
  assert.deepEqual(recipient.errors,[]);
  await admin.context.close();
  await recipient.context.close();
 }finally{await browser?.close();await db.end();}
});
