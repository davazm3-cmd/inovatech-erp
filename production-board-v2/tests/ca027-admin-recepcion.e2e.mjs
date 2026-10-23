import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import pg from 'pg';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';

const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')
  ||!/^302[1-9]$/.test(env.ERP_WEB_PORT??'')
  ||!/^312[1-9]$/.test(env.ERP_API_PORT??'')
  ||!env.ERP_OIDC_PORT)throw Error('CA-027 navegador exige el arnés aislado con base, API, web y OIDC propios.');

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
 await page.getByRole('button',{name:'Configuración',exact:true}).click();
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

test('CA-027 navegador: asignar y retirar recepción global exige permiso de crear, muestra estado y prohíbe automodificación',{timeout:180000},async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig()));let browser;
 try{
  const users=(await db.query('SELECT id,display_name FROM users WHERE laboratory_id=$1 AND id=ANY($2::uuid[])',[LAB_ID,[adminId,targetId]])).rows;
  const targetName=users.find(user=>user.id===targetId)?.display_name;
  const adminName=users.find(user=>user.id===adminId)?.display_name;
  assert.ok(targetName&&adminName,'la semilla contiene administrador y destinatario sintéticos');
  const existing=(await db.query("SELECT id FROM order_contexts WHERE laboratory_id=$1 AND user_id=$2 AND kind='lab_staff' AND customer_id IS NULL AND capture_duty='reception'",[LAB_ID,targetId])).rows;
  assert.equal(existing.length,0,'el destinatario aún no tiene recepción global');
  browser=await chromium.launch();
  const admin=await login(browser,'admin-lab');
  await usuarios(admin.page);
  const search=admin.page.getByRole('textbox',{name:'Buscar usuarios'});
  await buscar(admin.page,search,adminName);
  const selfRow=admin.page.getByRole('row').filter({hasText:adminName});
  await selfRow.waitFor();
  assert.equal(await selfRow.getByRole('button',{name:`Acciones de ${adminName}`}).isDisabled(),true,
   'el administrador no puede cambiar su propia recepción');
  await buscar(admin.page,search,targetName);
  const row=admin.page.getByRole('row').filter({hasText:targetName});
  await row.waitFor();
  assert.equal(await row.getByText(/Recepción global:/).count(),0);

  await abrirAcciones(admin.page,targetName);
  await admin.page.getByRole('menuitem',{name:'Asignar recepción global…'}).click();
  const assign=admin.page.getByRole('dialog',{name:'Asignar recepción global'});
  assert.equal(await assign.getByRole('button',{name:'Asignar',exact:true}).isDisabled(),true);
  await assign.getByRole('textbox',{name:'Motivo'}).fill('Asignación CA027 navegador SINTÉTICA');
  await assign.getByRole('button',{name:'Asignar',exact:true}).click();
  await row.getByText('Recepción global: activa').waitFor();
  const assigned=(await db.query("SELECT id,active FROM order_contexts WHERE laboratory_id=$1 AND user_id=$2 AND kind='lab_staff' AND customer_id IS NULL AND capture_duty='reception'",[LAB_ID,targetId])).rows[0];
  assert.equal(assigned.active,true);
  const recipient=await login(browser,'almacen');
  let own=(await contextos(recipient.page)).find(item=>item.context_id===assigned.id);
  assert.ok(own,'el contexto se ofrece a su destinatario');
  assert.equal(own.can_capture,false,'sin ordenes.crear no hay alta');
  await recipient.page.goto(`${base}/captura/ordenes?context=${assigned.id}`);
  await recipient.page.getByText('Este contexto conserva lectura de órdenes anteriores, pero no permite capturar otra orden. Elija una recepción explícita.').waitFor();
  assert.equal(await recipient.page.getByTestId('captura-alta-directa-registrar').count(),0);

  await abrirAcciones(admin.page,targetName);
  await admin.page.getByRole('menuitem',{name:'Gestionar roles…'}).click();
  const roles=admin.page.getByRole('dialog',{name:`Roles de ${targetName}`});
  await roles.getByRole('checkbox',{name:'Atención a clientes'}).check();
  await roles.getByRole('button',{name:'Aplicar 1 cambio'}).click();
  await roles.waitFor({state:'hidden'});
  own=(await contextos(recipient.page)).find(item=>item.context_id===assigned.id);
  assert.equal(own?.can_capture,true,'el permiso de crear habilita el contexto ya asignado');
  await recipient.page.reload();
  await recipient.page.getByTestId('captura-alta-directa-registrar').waitFor();
  // Se llega a la Captura desde la aplicación, no escribiendo la dirección: el enlace «Captura de órdenes» del tablero lleva
  // a /ordenes, que es la Captura de orden (2026-10-18), y la recepción asignada se elige ahí.
  await recipient.page.goto(base);
  await recipient.page.getByTestId('aviso-entorno').getByRole('link',{name:'Captura de órdenes'}).click();
  await recipient.page.waitForURL(url=>new URL(url).pathname==='/ordenes');
  await recipient.page.getByRole('combobox',{name:/Contexto de captura/}).selectOption(assigned.id);
  await recipient.page.getByTestId('captura-alta-directa-registrar').waitFor();

  await abrirAcciones(admin.page,targetName);
  await admin.page.getByRole('menuitem',{name:'Retirar recepción global…'}).click();
  const revoke=admin.page.getByRole('dialog',{name:'Retirar recepción global'});
  await revoke.getByRole('textbox',{name:'Motivo'}).fill('Retiro CA027 navegador SINTÉTICO');
  await revoke.getByRole('button',{name:'Retirar',exact:true}).click();
  await row.getByText('Recepción global: retirada').waitFor();
  assert.equal((await db.query('SELECT active FROM order_contexts WHERE laboratory_id=$1 AND id=$2',[LAB_ID,assigned.id])).rows[0].active,false);
  assert.equal((await contextos(recipient.page)).some(item=>item.context_id===assigned.id),false);

  await abrirAcciones(admin.page,targetName);
  await admin.page.getByRole('menuitem',{name:'Asignar recepción global…'}).click();
  const restore=admin.page.getByRole('dialog',{name:'Asignar recepción global'});
  await restore.getByRole('textbox',{name:'Motivo'}).fill('Reactivación CA027 navegador SINTÉTICA');
  await restore.getByRole('button',{name:'Asignar',exact:true}).click();
  await row.getByText('Recepción global: activa').waitFor();
  const restored=(await db.query('SELECT id,active FROM order_contexts WHERE laboratory_id=$1 AND id=$2',[LAB_ID,assigned.id])).rows[0];
  assert.equal(restored.id,assigned.id);
  assert.equal(restored.active,true);
  assert.equal((await contextos(recipient.page)).find(item=>item.context_id===assigned.id)?.can_capture,true);
  assert.deepEqual(admin.errors,[]);
  assert.deepEqual(recipient.errors,[]);
  await admin.context.close();
  await recipient.context.close();
 }finally{await browser?.close();await db.end();}
});
