// OIDC, API y base reales; ejecutar solo mediante dev/erp/entorno-prueba.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import pg from 'pg';
import {elegirDentista,opcionesDentista,abrirAltaDentista} from './_selector-dentista.mjs';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';

const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??'')||!/^312[1-9]$/.test(env.ERP_API_PORT??'')||!env.ERP_OIDC_PORT)throw Error('Exige arnés aislado con base, web, API y OIDC propios.');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`;
const reception='a0000000-0000-4000-8000-000000000009';
const logistics='a0000000-0000-4000-8000-000000000006';

async function signIn(browser,username){
 const page=await browser.newPage();
 await page.goto(`${base}/captura/ordenes`);
 await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
 await page.waitForURL(u=>u.port===String(env.ERP_OIDC_PORT));
 await page.locator('#username').fill(username);
 await page.locator('#password').fill('Sintetico-local-123!');
 await page.locator('#kc-login').click();
 await page.waitForURL(u=>u.toString().startsWith(base));
 return page;
}

test('CA-032 · sucursal obligatoria y personal con alcance restringido',{timeout:120000},async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig()));let browser,restaurar=null; // se deshace lo que la prueba cambia en CLN-001 (semilla compartida)
 try{
  const selected=(await db.query(`SELECT oc.id AS context_id,cp.customer_id FROM order_contexts oc
   JOIN customer_profiles cp ON cp.laboratory_id=oc.laboratory_id AND cp.code='CLN-001'
   WHERE oc.laboratory_id=$1 AND oc.user_id=$2 AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND oc.customer_id IS NULL`,[LAB_ID,reception])).rows[0];
  assert.ok(selected,'Contexto de recepción SINTÉTICO de CLN-001');
  const dentist=(await db.query(`SELECT cd.dentist_id FROM customer_dentists cd WHERE cd.laboratory_id=$1 AND cd.customer_id=$2 AND cd.active ORDER BY cd.dentist_id LIMIT 1`,[LAB_ID,selected.customer_id])).rows[0];
  assert.ok(dentist,'Dentista SINTÉTICO de CLN-001');
  const branchId=randomUUID(),restrictedContext=randomUUID(),newName=`Dentista CA032 alcance SINTÉTICO ${randomUUID().slice(0,8)}`;
  const previo={perfil:(await db.query('SELECT branch_required FROM customer_profiles WHERE laboratory_id=$1 AND customer_id=$2',[LAB_ID,selected.customer_id])).rows[0],
   portal:(await db.query('SELECT who_creates_orders,clinic_approves_orders,budget_visibility,capture_confirmed_at,visibility FROM customer_portal_settings WHERE laboratory_id=$1 AND customer_id=$2',[LAB_ID,selected.customer_id])).rows[0],
   rama:(await db.query('SELECT customer_branch_id FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND dentist_id=$3',[LAB_ID,selected.customer_id,dentist.dentist_id])).rows[0]};
  restaurar={customer:selected.customer_id,dentist:dentist.dentist_id,branchId,previo};
  await db.query(`INSERT INTO customer_branches(laboratory_id,id,customer_id,name,address,phone,email,active,revision)
   VALUES($1,$2,$3,'Sucursal alcance CA032 SINTÉTICA',NULL,NULL,NULL,true,1)`,[LAB_ID,branchId,selected.customer_id]);
  await db.query('UPDATE customer_profiles SET branch_required=true,revision=revision+1 WHERE laboratory_id=$1 AND customer_id=$2',[LAB_ID,selected.customer_id]);
  await db.query(`UPDATE customer_portal_settings SET who_creates_orders='ambos',clinic_approves_orders=false,
   budget_visibility='todos',capture_confirmed_at=clock_timestamp(),visibility=ARRAY['ordenes']::text[],revision=revision+1
   WHERE laboratory_id=$1 AND customer_id=$2`,[LAB_ID,selected.customer_id]);
  await db.query('UPDATE customer_dentists SET customer_branch_id=$3 WHERE laboratory_id=$1 AND customer_id=$2 AND dentist_id=$4',[LAB_ID,selected.customer_id,branchId,dentist.dentist_id]);
  await db.query(`INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,dentist_scope_restricted,branch_scope_restricted)
   VALUES($1,$2,$3,'clinic_staff',$4,true,true)`,[LAB_ID,restrictedContext,logistics,selected.customer_id]);
  for(const permission of ['orders.read','orders.create'])await db.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission) VALUES($1,$2,$3)',[LAB_ID,restrictedContext,permission]);
  await db.query('INSERT INTO order_context_dentist_scope(laboratory_id,context_id,customer_id,dentist_id) VALUES($1,$2,$3,$4)',[LAB_ID,restrictedContext,selected.customer_id,dentist.dentist_id]);
  await db.query('INSERT INTO order_context_branch_scope(laboratory_id,context_id,customer_id,branch_id) VALUES($1,$2,$3,$4)',[LAB_ID,restrictedContext,selected.customer_id,branchId]);

  browser=await chromium.launch();
  const receptionPage=await signIn(browser,'recepcion');
  await receptionPage.goto(`${base}/captura/ordenes?context=${selected.context_id}`);
  const dentistRow=(await db.query(`SELECT d.display_name AS nombre,cu.display_name AS cliente FROM dentists d JOIN customers cu ON cu.laboratory_id=d.laboratory_id AND cu.id=$3
   WHERE d.laboratory_id=$1 AND d.id=$2`,[LAB_ID,dentist.dentist_id,selected.customer_id])).rows[0];
  await elegirDentista(receptionPage,dentistRow.nombre,{cliente:dentistRow.cliente});
  await abrirAltaDentista(receptionPage);
  await receptionPage.getByRole('textbox',{name:'Nombre del nuevo dentista'}).fill(newName);
  const branch=receptionPage.getByRole('combobox',{name:'Sucursal del nuevo dentista'});
  await branch.waitFor();assert.equal(await branch.inputValue(),'');
  await receptionPage.getByRole('button',{name:'Crear y seleccionar dentista'}).click();
  await receptionPage.getByRole('alert').getByText('Selecciona la sucursal obligatoria de este dentista.').waitFor();
  assert.equal((await db.query('SELECT count(*)::int AS n FROM dentists WHERE laboratory_id=$1 AND display_name=$2',[LAB_ID,newName])).rows[0].n,0);
  await branch.selectOption(branchId);
  await receptionPage.getByRole('button',{name:'Crear y seleccionar dentista'}).click();
  await receptionPage.getByText('Dentista vinculado y seleccionado. Los datos de la orden permanecen en pantalla.').waitFor();
  const created=(await db.query(`SELECT cd.customer_branch_id,dp.email FROM dentists d
   JOIN customer_dentists cd ON cd.laboratory_id=d.laboratory_id AND cd.dentist_id=d.id
   LEFT JOIN dentist_profiles dp ON dp.laboratory_id=d.laboratory_id AND dp.dentist_id=d.id
   WHERE d.laboratory_id=$1 AND d.display_name=$2`,[LAB_ID,newName])).rows[0];
  assert.equal(created?.customer_branch_id,branchId);assert.equal(created?.email,null);
  await receptionPage.getByText('Ayuda de captura').click();
  const help=receptionPage.getByRole('navigation',{name:'Temas de captura'});
  await help.getByText('Dentistas disponibles al capturar').click();
  assert.match(await help.getByText('En la captura del laboratorio',{exact:false}).innerText(),
   /requiere permiso para gestionar dentistas: crea una ficha sin usuario y avisa si el nombre se parece a otro/);

  const restrictedPage=await signIn(browser,'logistica');
  await restrictedPage.goto(`${base}/captura/ordenes?context=${restrictedContext}`);
  await restrictedPage.getByRole('combobox',{name:/Dentista solicitante/}).waitFor();
  assert.equal(await restrictedPage.getByRole('button',{name:'+ Nuevo dentista'}).count(),0);
  await restrictedPage.getByRole('combobox',{name:/Dentista solicitante/}).click();
  assert.equal(await restrictedPage.getByRole('option',{name:'+ Nuevo dentista'}).count(),0,'sin permiso de gestionar dentistas la lista no ofrece «+ Nuevo dentista»');
  // ARR-06: el listado llega del servidor al abrir el selector; se lee sin texto y se busca también el alta reciente.
  const options=await opcionesDentista(restrictedPage);
  assert.deepEqual(options,[dentistRow.nombre],'El personal ve solo su dentista autorizado (sin la opción vacía)');
  assert.ok(!options.includes(newName),'El alta del laboratorio queda fuera del alcance restringido');
  await restrictedPage.getByRole('combobox',{name:/Dentista solicitante/}).fill(newName);
  await restrictedPage.waitForTimeout(800);await restrictedPage.waitForLoadState('networkidle');
  assert.deepEqual((await restrictedPage.getByRole('listbox',{name:/Dentista solicitante/}).getByRole('option').allTextContents()).filter(t=>t.trim()!=='Selecciona el doctor'),[],'Buscar el alta no la revela al personal restringido');
 }finally{
  if(restaurar){const {customer,dentist,branchId,previo}=restaurar;
   await db.query('UPDATE customer_profiles SET branch_required=$3,revision=revision+1 WHERE laboratory_id=$1 AND customer_id=$2',[LAB_ID,customer,previo.perfil.branch_required]);
   await db.query('UPDATE customer_portal_settings SET who_creates_orders=$3,clinic_approves_orders=$4,budget_visibility=$5,capture_confirmed_at=$6,visibility=$7,revision=revision+1 WHERE laboratory_id=$1 AND customer_id=$2',
    [LAB_ID,customer,previo.portal.who_creates_orders,previo.portal.clinic_approves_orders,previo.portal.budget_visibility,previo.portal.capture_confirmed_at,previo.portal.visibility]);
   await db.query('UPDATE customer_dentists SET customer_branch_id=$3 WHERE laboratory_id=$1 AND customer_id=$2 AND dentist_id=$4',[LAB_ID,customer,previo.rama?.customer_branch_id??null,dentist]);
   await db.query('UPDATE customer_dentists SET customer_branch_id=NULL WHERE laboratory_id=$1 AND customer_branch_id=$2',[LAB_ID,branchId]);
   await db.query('UPDATE customer_branches SET active=false,revision=revision+1 WHERE laboratory_id=$1 AND id=$2',[LAB_ID,branchId]);
  }
  await browser?.close();await db.end();
 }
});
