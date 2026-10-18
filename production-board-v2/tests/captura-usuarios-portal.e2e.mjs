import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import {owner,config,USERS} from '../apps/api/test-erp/helpers.js';
import {createApp} from '../apps/api/src/app.js';

const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??'')||!env.ERP_OIDC_PORT)
 throw new Error('CA-028 navegador exige base, web y OIDC desechables del arnés.');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`,lab=config.labId;
const cookie=(response,name)=>[].concat(response.headers['set-cookie']??[]).find(value=>value.startsWith(`${name}=`))?.split(';')[0];

async function login(browser,user){
 const page=await browser.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.goto(base+'/');await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
 await page.waitForURL(url=>url.port===String(env.ERP_OIDC_PORT));
 await page.locator('#username').fill(user);await page.locator('#password').fill('Sintetico-local-123!');
 await page.locator('#kc-login').click();await page.waitForURL(url=>url.toString().startsWith(base));
 return{page,errors};
}
async function usuarios(page){
 await page.goto(base+'/');await page.getByRole('button',{name:'Configuración',exact:true}).click();
 await page.getByRole('navigation',{name:'Categorías de configuración'}).getByRole('button',{name:'Usuarios, roles y permisos'}).click();
 const section=page.getByRole('region',{name:'Usuarios del portal'});await section.getByRole('button',{name:'Invitar al portal'}).waitFor();return section;
}
function proveedorFalso(){
 const attempts=new Map();return{
  actual:()=>({}),obtener:async()=>({}),calentar(){},cerrar(){},
  urlAutorizacion:(_config,params)=>{attempts.set(params.state,params.nonce);return new URL(`http://proveedor.invalid/auth?state=${params.state}`);},
  canjear:async(_config,url,{expectedState,expectedNonce})=>{
   const state=url.searchParams.get('state');assert.equal(state,expectedState);assert.equal(attempts.get(state),expectedNonce);
   attempts.delete(state);return{sub:`ca028-browser-${randomUUID()}`,amr:['otp']};
  },
  urlCierre:()=>new URL('http://proveedor.invalid/logout'),
 };
}
async function aceptarConOidcFalso(code){
 const app=await createApp({...config,segundoFactor:{exigir:true}},{oidc:proveedorFalso()});
 try{
  const form=await app.inject({method:'POST',url:'/auth/invitacion',payload:`codigo=${encodeURIComponent(code)}`,
   headers:{'content-type':'application/x-www-form-urlencoded',origin:config.origin}});
  assert.equal(form.statusCode,303,form.body);
  const state=new URL(form.headers.location).searchParams.get('state');
  const callback=await app.inject({url:`/auth/callback?code=falso&state=${encodeURIComponent(state)}`,
   headers:{cookie:cookie(form,'innovatech_oidc'),'sec-fetch-mode':'navigate',accept:'text/html'}});
  assert.equal(callback.statusCode,302,callback.body);
 }finally{await app.close();}
}

test('CA-028 navegador: clínica solicita; laboratorio invita y cambia ciclo de usuario portal',{timeout:180000},async()=>{
 let browser;try{
  const clinic=(await owner.query("SELECT id,display_name FROM customers WHERE laboratory_id=$1 AND kind='clinic' AND active ORDER BY id LIMIT 1",[lab])).rows[0];assert.ok(clinic);
  const context=randomUUID(),suffix=randomUUID().slice(0,8),requestedEmail=`ca028-solicitud-${suffix}@example.invalid`,portalEmail=`ca028-invitado-${suffix}@example.invalid`,portalName=`Portal E2E SINTÉTICO ${suffix}`;
  await owner.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id)VALUES($1,$2,$3,'clinic_admin',$4)",[lab,context,USERS.logistica,clinic.id]);
  for(const permission of ['orders.read','orders.create'])await owner.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[lab,context,permission]);
  browser=await chromium.launch();
  const clinicBrowser=await login(browser,'logistica'),clinicPage=clinicBrowser.page;
  await clinicPage.goto(`${base}/alta-local?context=${context}`);
  const request=clinicPage.getByRole('region',{name:'Solicitar usuario del portal'});
  await request.getByRole('textbox',{name:'Nombre del personal solicitado'}).fill(`Personal CA028 SINTÉTICO ${suffix}`);
  await request.getByRole('textbox',{name:'Correo del personal solicitado'}).fill(requestedEmail);
  await request.getByRole('textbox',{name:'Motivo de solicitud de acceso'}).fill('Personal autorizado para capturar pedidos de esta clínica');
  await request.getByRole('button',{name:'Solicitar alta'}).click();
  await request.getByRole('status').getByText(/Solicitud registrada para el laboratorio/).waitFor();
  assert.equal((await owner.query('SELECT count(*)::int n FROM capture_portal_user_requests WHERE laboratory_id=$1 AND customer_id=$2 AND email=$3',[lab,clinic.id,requestedEmail])).rows[0].n,1);
  const clinicSession=await(await clinicPage.request.get(base+'/api/v1/session')).json();
  assert.ok(!(await clinicPage.locator('body').innerText()).includes(clinicSession.csrf_token),'el token CSRF no se muestra en la pantalla');
  const adminBrowser=await login(browser,'admin-lab'),admin=adminBrowser.page;let portal=await usuarios(admin);
  await portal.getByText(requestedEmail,{exact:false}).waitFor();
  await portal.getByRole('textbox',{name:'Correo del portal'}).fill(portalEmail);
  await portal.getByRole('textbox',{name:'Nombre del portal'}).fill(portalName);
  await portal.locator('label').filter({hasText:/^Cliente/}).locator('select').selectOption(clinic.id);
  await portal.locator('label').filter({hasText:/^Rol/}).locator('select').selectOption('clinic_admin');
  await portal.getByRole('textbox',{name:'Motivo del alta de portal'}).fill('Alta autorizada de prueba CA028');
  await portal.getByRole('button',{name:'Invitar al portal'}).click();
  const link=portal.locator('input[readonly]');await link.waitFor();const invitationUrl=await link.inputValue();
  const code=new URL(invitationUrl).hash.slice(1);assert.match(code,/^[A-Za-z0-9_-]{43}$/);
  const invitation=(await owner.query('SELECT id,status FROM user_invitations WHERE laboratory_id=$1 AND email=$2',[lab,portalEmail])).rows[0];
  assert.equal(invitation.status,'pendiente');
  await aceptarConOidcFalso(code);
  const record=(await owner.query(`SELECT l.context_id,l.status,u.id AS user_id FROM capture_portal_lifecycle l
   JOIN order_contexts c ON(c.laboratory_id,c.id)=(l.laboratory_id,l.context_id)
   JOIN users u ON(u.laboratory_id,u.id)=(c.laboratory_id,c.user_id)
   WHERE l.laboratory_id=$1 AND l.invitation_id=$2`,[lab,invitation.id])).rows[0];assert.equal(record.status,'activo');
  portal=await usuarios(admin);await portal.getByText(`${portalName} · Administrador de clínica · activo`,{exact:true}).waitFor();
  for(const [button,status] of [['Suspender','suspendido'],['Reactivar','activo'],['Dar de baja','baja']]){
   await portal.getByRole('button',{name:button,exact:true}).click();
   const dialog=portal.getByRole('dialog',{name:'Cambiar estado del portal'});
   await dialog.getByRole('textbox',{name:'Motivo del cambio de estado'}).fill(`${button} CA028 SINTÉTICO`);
   await dialog.getByRole('button',{name:'Confirmar'}).click();
   await portal.getByText(`${portalName} · Administrador de clínica · ${status}`,{exact:true}).waitFor();
  }
  const actions=(await owner.query("SELECT action FROM audit_entries WHERE laboratory_id=$1 AND entity_id=$2 AND action LIKE 'usuario_portal_%' ORDER BY occurred_at",[lab,record.context_id])).rows.map(row=>row.action);
  assert.deepEqual(actions,['usuario_portal_alta','usuario_portal_suspendido','usuario_portal_activo','usuario_portal_baja']);
  assert.deepEqual(clinicBrowser.errors,[]);assert.deepEqual(adminBrowser.errors,[]);
 }finally{await browser?.close();await owner.end();}
});
