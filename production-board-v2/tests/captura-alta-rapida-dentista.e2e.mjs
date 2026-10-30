import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import pg from 'pg';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';

const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??''))throw Error('Exige base y web propias del arnés.');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`;

test('CA-032 · alta rápida avisa homónimo y conserva la orden escrita',{timeout:120000},async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig())),browser=await chromium.launch();
 try{
  const selected=(await db.query(`SELECT oc.id AS context_id,cp.customer_id FROM order_contexts oc JOIN customer_profiles cp ON cp.laboratory_id=oc.laboratory_id
   WHERE oc.laboratory_id=$1 AND oc.user_id='a0000000-0000-4000-8000-000000000009' AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND cp.code='CLN-001'`,[LAB_ID])).rows[0];
  assert.ok(selected);
  const branchId=randomUUID();
  await db.query(`INSERT INTO customer_branches(laboratory_id,id,customer_id,name,address,phone,email,active,revision)
   VALUES($1,$2,$3,'Sucursal CA032 SINTÉTICA',NULL,NULL,NULL,true,1)`,[LAB_ID,branchId,selected.customer_id]);
  await db.query('UPDATE customer_profiles SET branch_required=true,revision=revision+1 WHERE laboratory_id=$1 AND customer_id=$2',[LAB_ID,selected.customer_id]);
  const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(`${base}/captura/ordenes`);await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
  await page.waitForURL(u=>u.port===String(env.ERP_OIDC_PORT));await page.fill('#username','recepcion');await page.fill('#password','Sintetico-local-123!');await page.click('#kc-login');
  await page.waitForURL(u=>u.toString().startsWith(base));await page.goto(`${base}/captura/ordenes?context=${selected.context_id}`);
  await page.getByRole('combobox',{name:/Dentista solicitante/}).waitFor();
  const existente=(await db.query('SELECT cd.dentist_id FROM customer_dentists cd WHERE cd.laboratory_id=$1 AND cd.customer_id=$2 AND cd.active ORDER BY cd.dentist_id LIMIT 1',[LAB_ID,selected.customer_id])).rows[0];assert.ok(existente,'Dentista SINTÉTICO de CLN-001');
  await page.getByRole('combobox',{name:/Dentista solicitante/}).selectOption(`${selected.customer_id}|${existente.dentist_id}`);
  const patient=page.getByRole('textbox',{name:/Nombre o referencia del paciente/});await patient.fill('Paciente alta rápida SINTÉTICO');
  const name=`Ana Captura ${randomUUID().slice(0,8)} López SINTÉTICA`;
  const create=async value=>{await page.getByRole('button',{name:'+ Nuevo dentista'}).click();await page.getByRole('textbox',{name:'Nombre del nuevo dentista'}).fill(value);await page.getByRole('combobox',{name:'Sucursal del nuevo dentista'}).selectOption(branchId);await page.getByRole('button',{name:'Crear y seleccionar dentista'}).click();await page.getByText('Dentista vinculado y seleccionado. Los datos de la orden permanecen en pantalla.').waitFor();};
  await create(name);
  assert.equal(await patient.inputValue(),'Paciente alta rápida SINTÉTICO');
  let warningText='';page.once('dialog',async dialog=>{warningText=dialog.message();await dialog.accept();});
  await page.getByRole('button',{name:'+ Nuevo dentista'}).click();await page.getByRole('textbox',{name:'Nombre del nuevo dentista'}).fill(`Dra. ${name}`);
  await page.getByRole('combobox',{name:'Sucursal del nuevo dentista'}).selectOption(branchId);
  await page.getByRole('button',{name:'Crear y seleccionar dentista'}).click();
  assert.match(warningText,/Ya existe un dentista parecido/);assert.match(warningText,new RegExp(name));
  await page.waitForFunction(expected=>[...document.querySelectorAll('select')].some(s=>s.closest('label')?.textContent.includes('Nombre del doctor')&&s.selectedOptions[0]?.textContent.startsWith(`${expected} · `)),`Dra. ${name}`);
  assert.equal(await patient.inputValue(),'Paciente alta rápida SINTÉTICO');
  assert.ok((await page.getByRole('combobox',{name:/Dentista solicitante/}).locator('option:checked').textContent()).startsWith(`Dra. ${name} · `));
  const rows=(await db.query(`SELECT d.id,d.display_name,dp.email,cd.customer_id,cd.customer_branch_id FROM dentists d JOIN customer_dentists cd ON(cd.laboratory_id,cd.dentist_id)=(d.laboratory_id,d.id)
   LEFT JOIN dentist_profiles dp ON(dp.laboratory_id,dp.dentist_id)=(d.laboratory_id,d.id) WHERE d.laboratory_id=$1 AND d.display_name=ANY($2::text[]) ORDER BY d.display_name`,[LAB_ID,[name,`Dra. ${name}`]])).rows;
  assert.equal(rows.length,2);assert.ok(rows.every(r=>r.customer_id===selected.customer_id&&r.customer_branch_id===branchId&&r.email===null),JSON.stringify(rows));
  assert.deepEqual(errors,[]);
 }finally{await browser.close();await db.end();}
});
