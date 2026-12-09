import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import pg from 'pg';
import {dentistaDeCliente,elegirDentista,dentistaMostrado,abrirAltaDentista} from './_selector-dentista.mjs';
import {compararDentistas} from '../apps/web/src/components/shared/selector-busqueda.mjs';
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
  const create=async value=>{await abrirAltaDentista(page);await page.getByRole('textbox',{name:'Nombre del nuevo dentista'}).fill(value);await page.getByRole('combobox',{name:'Sucursal del nuevo dentista'}).selectOption(branchId);await page.getByRole('button',{name:'Crear y seleccionar dentista'}).click();await page.getByText('Dentista vinculado y seleccionado. Los datos de la orden permanecen en pantalla.').waitFor();};
  await create(name);
  assert.equal(await patient.inputValue(),'Paciente alta rápida SINTÉTICO');
  let warningText='';page.once('dialog',async dialog=>{warningText=dialog.message();await dialog.accept();});
  await abrirAltaDentista(page);await page.getByRole('textbox',{name:'Nombre del nuevo dentista'}).fill(`Dra. ${name}`);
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
  // Los dentistas del alta rápida se desactivan: otras suites toman «el primer dentista del cliente» y, sin sucursal, fallarían.
  await db.query("UPDATE customer_dentists SET active=false WHERE laboratory_id=$1 AND dentist_id IN(SELECT id FROM dentists WHERE laboratory_id=$1 AND display_name LIKE '%Ana Captura % López SINTÉTICA')",[LAB_ID]);
  await db.query("UPDATE dentists SET active=false WHERE laboratory_id=$1 AND display_name LIKE '%Ana Captura % López SINTÉTICA'",[LAB_ID]);
  await browser.close();await db.end();
 }
});

// David, 2026-12-08: «+ Nuevo dentista» es la primera opción de la lista de «Nombre del doctor» y el formulario pregunta «¿Dónde trabaja?».
test('«+ Nuevo dentista» desde la lista: clínica elegida en el formulario e independiente',{timeout:120000},async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig())),browser=await chromium.launch();
 const S=env.ERP_CAPTURAS_DIR,creados=[];
 try{
  const selected=(await db.query(`SELECT oc.id AS context_id,cp.customer_id,cu.display_name AS cliente FROM order_contexts oc JOIN customer_profiles cp ON cp.laboratory_id=oc.laboratory_id
   JOIN customers cu ON(cu.laboratory_id,cu.id)=(cp.laboratory_id,cp.customer_id)
   WHERE oc.laboratory_id=$1 AND oc.user_id='a0000000-0000-4000-8000-000000000009' AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND oc.customer_id IS NULL AND cp.code='CLN-001'`,[LAB_ID])).rows[0];
  assert.ok(selected,'Recepción global y cliente CLN-001 SINTÉTICOS');
  const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.setViewportSize({width:1440,height:1000});
  await page.goto(`${base}/captura/ordenes`);await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
  await page.waitForURL(u=>u.port===String(env.ERP_OIDC_PORT));await page.fill('#username','recepcion');await page.fill('#password','Sintetico-local-123!');await page.click('#kc-login');
  await page.waitForURL(u=>u.toString().startsWith(base));await page.goto(`${base}/captura/ordenes?context=${selected.context_id}`);
  const caja=page.getByRole('combobox',{name:/Dentista solicitante/});await caja.waitFor();
  // Sin doctor elegido: la lista abre con «Selecciona el doctor» y, justo debajo, «+ Nuevo dentista». El botón de la línea de «Cliente» ya no existe.
  await caja.click();
  const opciones=page.getByRole('listbox',{name:/Dentista solicitante/}).getByRole('option');
  await opciones.nth(1).waitFor();
  assert.equal((await opciones.nth(0).innerText()).trim(),'Selecciona el doctor');assert.equal((await opciones.nth(1).innerText()).trim(),'+ Nuevo dentista');
  assert.equal(await page.getByRole('button',{name:'+ Nuevo dentista'}).count(),0,'el botón suelto desapareció: un solo lugar');
  for(let i=0;i<50&&(await opciones.count())<4;i++)await page.waitForTimeout(100); // la lista llega del servidor
  const doctores=(await opciones.allInnerTexts()).slice(2).map(t=>({nombre:t.trim()}));
  assert.ok(doctores.length>=2);assert.deepEqual(doctores.map(x=>x.nombre),[...doctores].sort(compararDentistas).map(x=>x.nombre),'los doctores van en orden alfabético sin título, bajo «Selecciona el doctor» y «+ Nuevo dentista»');
  if(S)await page.screenshot({path:`${S}/nuevo-dentista-1-lista.png`});
  const nuevo=async()=>{await opciones.nth(1).click();};
  const patient=page.getByRole('textbox',{name:/Nombre o referencia del paciente/});await patient.fill('Paciente nuevo dentista SINTÉTICO');
  const creado=page.getByText('Dentista vinculado y seleccionado. Los datos de la orden permanecen en pantalla.');
  // Clínica elegida desde el formulario (sin haber elegido doctor antes).
  const nombreClinica=`Dr. Clínica ${randomUUID().slice(0,8)} SINTÉTICO`;creados.push(nombreClinica);
  await caja.click();await nuevo();
  await page.getByRole('radio',{name:'En una clínica'}).waitFor();assert.equal(await page.getByRole('radio',{name:'En una clínica'}).isChecked(),true);
  await page.getByRole('combobox',{name:'Clínica del nuevo dentista'}).selectOption(selected.customer_id);
  await page.getByRole('textbox',{name:'Nombre del nuevo dentista'}).fill(nombreClinica);
  if(S)await page.getByTestId('captura-alta-rapida-dentista').screenshot({path:`${S}/nuevo-dentista-3-clinica.png`});
  assert.equal(await page.getByRole('combobox',{name:/Dentista solicitante/}).isDisabled(),true,'con el alta abierta el selector de doctor queda deshabilitado');
  await page.getByRole('button',{name:'Crear y seleccionar dentista'}).click();await creado.waitFor();
  assert.equal(await patient.inputValue(),'Paciente nuevo dentista SINTÉTICO');
  const c1=(await db.query(`SELECT cd.customer_id,(SELECT count(*)::int FROM customers x JOIN customer_dentists y ON(y.laboratory_id,y.customer_id)=(x.laboratory_id,x.id) WHERE y.dentist_id=d.id AND x.kind='independent_dentist') AS cuentas
   FROM dentists d JOIN customer_dentists cd ON(cd.laboratory_id,cd.dentist_id)=(d.laboratory_id,d.id) WHERE d.laboratory_id=$1 AND d.display_name=$2`,[LAB_ID,nombreClinica])).rows;
  assert.deepEqual(c1.map(r=>[r.customer_id,r.cuentas]),[[selected.customer_id,0]],'queda ligado a la clínica elegida, sin cuenta propia');
  await page.getByText(new RegExp(`^Cliente: ${selected.cliente}`)).waitFor();
  assert.ok((await dentistaMostrado(page)).startsWith(`${nombreClinica} · `));
  // Independiente: cuenta propia con su mismo nombre y estado «activo» (regla de la importación, ARR-06, David 2026-11-09).
  const nombreIndep=`Dr. Independiente ${randomUUID().slice(0,8)} SINTÉTICO`;creados.push(nombreIndep);
  await caja.click();await nuevo();
  await page.getByRole('radio',{name:'Independiente'}).check();
  assert.equal(await page.getByRole('combobox',{name:'Clínica del nuevo dentista'}).count(),0,'independiente no pide clínica');
  await page.waitForFunction(()=>[...document.querySelectorAll('input[name="alta-donde"]')].every(x=>!x.disabled));
  await page.waitForTimeout(400);
  if(S)await page.getByTestId('captura-alta-rapida-dentista').screenshot({path:`${S}/nuevo-dentista-4-independiente.png`});
  await page.getByRole('textbox',{name:'Nombre del nuevo dentista'}).fill(nombreIndep);
  await page.getByRole('button',{name:'Crear y seleccionar dentista'}).click();await creado.waitFor();
  assert.equal(await patient.inputValue(),'Paciente nuevo dentista SINTÉTICO');
  await page.getByText(new RegExp(`^Cliente: ${nombreIndep}`)).waitFor();
  const c2=(await db.query(`SELECT x.kind,x.display_name,p.status FROM dentists d JOIN customer_dentists cd ON(cd.laboratory_id,cd.dentist_id)=(d.laboratory_id,d.id)
   JOIN customers x ON(x.laboratory_id,x.id)=(cd.laboratory_id,cd.customer_id) JOIN customer_profiles p ON(p.laboratory_id,p.customer_id)=(x.laboratory_id,x.id)
   WHERE d.laboratory_id=$1 AND d.display_name=$2`,[LAB_ID,nombreIndep])).rows;
  assert.deepEqual(c2,[{kind:'independent_dentist',display_name:nombreIndep,status:'activo'}]);
  assert.equal((await dentistaMostrado(page)).trim(),nombreIndep,"un independiente se muestra solo con su nombre");
  assert.deepEqual(errors,[]);
 }finally{
  // Los dentistas de la prueba se desactivan para que otras suites que toman «el primer dentista del cliente» no los encuentren.
  if(creados.length){
   await db.query('UPDATE customer_dentists SET active=false WHERE laboratory_id=$1 AND dentist_id IN(SELECT id FROM dentists WHERE laboratory_id=$1 AND display_name=ANY($2::text[]))',[LAB_ID,creados]);
   await db.query('UPDATE dentists SET active=false WHERE laboratory_id=$1 AND display_name=ANY($2::text[])',[LAB_ID,creados]);
  }
  await browser.close();await db.end();
 }
});
