import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import pg from 'pg';
import {dentistaDeCliente,elegirDentista,dentistaMostrado} from './_selector-dentista.mjs';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';

const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??''))throw Error('Exige base y web propias del arnés.');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`;

test('CA-032 · alta rápida avisa homónimo y conserva la orden escrita',{timeout:120000},async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig())),browser=await chromium.launch();
 let restaurar=null; // la prueba cambia al cliente de la semilla compartida; se deshace al terminar para no afectar a otras suites
 try{
  const selected=(await db.query(`SELECT oc.id AS context_id,cp.customer_id FROM order_contexts oc JOIN customer_profiles cp ON cp.laboratory_id=oc.laboratory_id
   WHERE oc.laboratory_id=$1 AND oc.user_id='a0000000-0000-4000-8000-000000000009' AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND cp.code='CLN-001'`,[LAB_ID])).rows[0];
  assert.ok(selected);
  const branchId=randomUUID();
  const previa=(await db.query('SELECT branch_required FROM customer_profiles WHERE laboratory_id=$1 AND customer_id=$2',[LAB_ID,selected.customer_id])).rows[0].branch_required;
  restaurar={customer:selected.customer_id,branchId,previa};
  await db.query(`INSERT INTO customer_branches(laboratory_id,id,customer_id,name,address,phone,email,active,revision)
   VALUES($1,$2,$3,'Sucursal CA032 SINTÉTICA',NULL,NULL,NULL,true,1)`,[LAB_ID,branchId,selected.customer_id]);
  await db.query('UPDATE customer_profiles SET branch_required=true,revision=revision+1 WHERE laboratory_id=$1 AND customer_id=$2',[LAB_ID,selected.customer_id]);
  const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(`${base}/captura/ordenes`);await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
  await page.waitForURL(u=>u.port===String(env.ERP_OIDC_PORT));await page.fill('#username','recepcion');await page.fill('#password','Sintetico-local-123!');await page.click('#kc-login');
  await page.waitForURL(u=>u.toString().startsWith(base));await page.goto(`${base}/captura/ordenes?context=${selected.context_id}`);
  await page.getByRole('combobox',{name:/Dentista solicitante/}).waitFor();
  const existente=await dentistaDeCliente(db,selected.customer_id);assert.ok(existente,'Dentista SINTÉTICO de CLN-001');
  await elegirDentista(page,existente.nombre,{cliente:existente.cliente});
  const patient=page.getByRole('textbox',{name:/Nombre o referencia del paciente/});await patient.fill('Paciente alta rápida SINTÉTICO');
  const name=`Ana Captura ${randomUUID().slice(0,8)} López SINTÉTICA`;
  const create=async value=>{await page.getByRole('button',{name:'+ Nuevo dentista'}).click();await page.getByRole('textbox',{name:'Nombre del nuevo dentista'}).fill(value);await page.getByRole('combobox',{name:'Sucursal del nuevo dentista'}).selectOption(branchId);await page.getByRole('button',{name:'Crear y seleccionar dentista'}).click();await page.getByText('Dentista vinculado y seleccionado. Los datos de la orden permanecen en pantalla.').waitFor();};
  await create(name);
  assert.equal(await patient.inputValue(),'Paciente alta rápida SINTÉTICO');
  let warningText='';page.once('dialog',async dialog=>{warningText=dialog.message();await dialog.accept();});
  await page.getByRole('button',{name:'+ Nuevo dentista'}).click();await page.getByRole('textbox',{name:'Nombre del nuevo dentista'}).fill(`Dra. ${name}`);
  await page.getByRole('combobox',{name:'Sucursal del nuevo dentista'}).selectOption(branchId);
  await page.getByRole('button',{name:'Crear y seleccionar dentista'}).click();
  for(let i=0;i<100&&!warningText;i++)await page.waitForTimeout(100); // el aviso llega tras buscar parecidos en el servidor
  assert.match(warningText,/Ya existe un dentista parecido/);assert.match(warningText,new RegExp(name));
  await page.waitForFunction(expected=>[...document.querySelectorAll('input')].some(x=>x.getAttribute('aria-label')==='Dentista solicitante'&&x.value.startsWith(`${expected} · `)),`Dra. ${name}`);
  assert.equal(await patient.inputValue(),'Paciente alta rápida SINTÉTICO');
  assert.ok((await dentistaMostrado(page)).startsWith(`Dra. ${name} · `));
  const rows=(await db.query(`SELECT d.id,d.display_name,dp.email,cd.customer_id,cd.customer_branch_id FROM dentists d JOIN customer_dentists cd ON(cd.laboratory_id,cd.dentist_id)=(d.laboratory_id,d.id)
   LEFT JOIN dentist_profiles dp ON(dp.laboratory_id,dp.dentist_id)=(d.laboratory_id,d.id) WHERE d.laboratory_id=$1 AND d.display_name=ANY($2::text[]) ORDER BY d.display_name`,[LAB_ID,[name,`Dra. ${name}`]])).rows;
  assert.equal(rows.length,2);assert.ok(rows.every(r=>r.customer_id===selected.customer_id&&r.customer_branch_id===branchId&&r.email===null),JSON.stringify(rows));
  assert.deepEqual(errors,[]);
 }finally{
  if(restaurar){
   await db.query('UPDATE customer_profiles SET branch_required=$3,revision=revision+1 WHERE laboratory_id=$1 AND customer_id=$2',[LAB_ID,restaurar.customer,restaurar.previa]);
   await db.query('UPDATE customer_dentists SET customer_branch_id=NULL WHERE laboratory_id=$1 AND customer_branch_id=$2',[LAB_ID,restaurar.branchId]);
   await db.query('UPDATE customer_branches SET active=false,revision=revision+1 WHERE laboratory_id=$1 AND id=$2',[LAB_ID,restaurar.branchId]);
  }
  await browser.close();await db.end();
 }
});
