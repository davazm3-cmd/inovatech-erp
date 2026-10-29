// CA-071 y CA-082 en navegador real: solo base y puertos desechables del arnés ERP.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import pg from 'pg';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';

const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??''))throw Error('Exige base y web propios del arnés ERP.');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`;

async function sembrar(db){
 const removible=randomUUID(),guarda=randomUUID(),c=await db.connect();
 try{await c.query('BEGIN');
  await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'removible')",[LAB_ID,removible]);
  await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days,size_axis,removable_clinical_mode,odontogram_symbol,odontogram_color)
   VALUES($1,$2,1,'Total S45 SINTÉTICA','arcada','sin-detalles-v1',true,true,'principal','total-s45','arcada','incluye_material','no_aplica',0,'sin_tamano','total','■','#123456')`,[LAB_ID,removible]);
  for(const[role,normal,absent]of[['diente_repuesto',false,true],['pilar_removible',true,false]])await c.query('INSERT INTO catalog_item_version_roles(laboratory_id,item_id,version,role,admits_normal,admits_ausente,admits_implante)VALUES($1,$2,1,$3,$4,$5,false)',[LAB_ID,removible,role,normal,absent]);
  await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'guardas')",[LAB_ID,guarda]);
  await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days,allowed_arches,double_arch,coverages,clinical_fields,suggested_proof_codes)
   VALUES($1,$2,1,'Guarda S45 SINTÉTICA','guarda','sin-detalles-v1',true,true,'principal','guarda-s45','arcada','incluye_material','no_aplica',0,ARRAY['superior','inferior'],false,ARRAY['completa']::text[],ARRAY[]::text[],ARRAY[]::text[])`,[LAB_ID,guarda]);
  await c.query('COMMIT');
 }catch(error){await c.query('ROLLBACK');throw error;}finally{c.release();}
 const capture=(await db.query("SELECT oc.id,cp.customer_id FROM order_contexts oc JOIN customer_profiles cp ON cp.laboratory_id=oc.laboratory_id WHERE oc.laboratory_id=$1 AND oc.user_id='a0000000-0000-4000-8000-000000000009' AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND oc.active AND oc.customer_id IS NULL AND cp.code='CLN-001' ORDER BY oc.id LIMIT 1",[LAB_ID])).rows[0];
 assert.ok(capture);
 return{removible,guarda,capture};
}

async function entrar(browser,capture){
 const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(`${base}/captura/ordenes`);await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
 await page.waitForURL(u=>u.port===String(env.ERP_OIDC_PORT));await page.fill('#username','recepcion');await page.fill('#password','Sintetico-local-123!');await page.click('#kc-login');await page.waitForURL(u=>u.toString().startsWith(base));
 const context=page.getByRole('combobox',{name:/Contexto de captura/});await context.waitFor();
 await page.waitForFunction(()=>[...document.querySelectorAll('select')].some(s=>s.closest('label')?.textContent.startsWith('Contexto de captura')&&s.options.length>1));
 await context.selectOption(capture.id);
 await page.getByRole('combobox',{name:/Cliente responsable/}).selectOption(capture.customer_id);
 return{page,errors};
}
const elegirConcepto=async(page,tipo,id)=>{
 await page.getByRole('radiogroup',{name:'Tipo',exact:true}).locator(`input[value="${tipo}"]`).check();
 await page.waitForFunction(i=>[...document.querySelectorAll('select')].some(s=>s.closest('label')?.textContent.startsWith('Concepto principal')&&[...s.options].some(o=>o.value===i)),id);
 await page.getByRole('combobox',{name:/Concepto principal/}).selectOption(id);
};

test('CA-071/R-71: dientes de las dos arcadas en una sola prótesis; la pantalla propone dos prótesis y no guarda',{timeout:120000},async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig())),browser=await chromium.launch();
 try{
  const {removible,capture}=await sembrar(db);
  const {page,errors}=await entrar(browser,capture);
  await elegirConcepto(page,'removible',removible);
  const odont=page.getByRole('region',{name:'Odontograma de captura'});
  await odont.getByRole('group',{name:'Dentición'}).getByRole('button',{name:'Adulta',exact:true}).click();
  const tooth=n=>odont.getByRole('button',{name:new RegExp(`^Diente ${n},`)});
  await odont.getByRole('group',{name:'Estado de la boca'}).getByRole('button',{name:'Ausente',exact:true}).click();await tooth(16).click();await tooth(36).click();
  await odont.getByRole('group',{name:'Acción en el trabajo'}).getByRole('button',{name:'Seleccionar varios',exact:true}).click();await odont.getByRole('combobox',{name:'Papel al seleccionar'}).selectOption('diente_repuesto');
  await tooth(16).click();await tooth(36).click();await odont.getByRole('button',{name:'Aplicar a la selección'}).click();
  assert.match(await tooth(16).getAttribute('aria-label'),/en línea activa/);assert.match(await tooth(36).getAttribute('aria-label'),/en línea activa/);
  await page.getByLabel('Nombre o referencia del paciente').fill('Paciente SINTÉTICO S45');
  const dentista=page.getByRole('combobox',{name:/Dentista solicitante/});
  await dentista.selectOption({index:1});
  await page.getByRole('combobox',{name:'Arcada de la línea'}).selectOption('superior');
  const antes=(await db.query('SELECT count(*)::int n FROM orders WHERE laboratory_id=$1',[LAB_ID])).rows[0].n;
  await page.locator('.captura-barra').getByRole('button',{name:'Guardar borrador privado'}).click();
  const alerta=page.locator('[data-capture-id="captura.captura-orden-page.error-01"]');await alerta.waitFor();
  const texto=await alerta.textContent();
  assert.ok(texto.includes('Marcó dientes de las dos arcadas en una sola prótesis. ¿Son dos prótesis? Use «Ambas» para separarlas.'),texto);
  assert.equal((await db.query('SELECT count(*)::int n FROM orders WHERE laboratory_id=$1',[LAB_ID])).rows[0].n,antes,'no se crea orden con una prótesis de dos arcadas');
  assert.deepEqual(errors,[]);
 }finally{await browser.close();await db.end();}
});

test('CA-082/R-82: la guarda muestra solo su arcada, sugiere la arcada con V-174 y bloquea la otra arcada con V-173',{timeout:120000},async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig())),browser=await chromium.launch();
 try{
  const {guarda,capture}=await sembrar(db);
  const {page,errors}=await entrar(browser,capture);
  await elegirConcepto(page,'guardas',guarda);
  const odont=page.getByRole('region',{name:'Odontograma de captura'});
  await odont.getByRole('group',{name:'Dentición'}).getByRole('button',{name:'Adulta',exact:true}).click();
  const tooth=n=>odont.getByRole('button',{name:new RegExp(`^Diente ${n},`)}),visibles=()=>odont.getByRole('button',{name:/^Diente \d+,/}).count();
  const sugerencia=odont.getByRole('status',{name:'Sugerencia de arcada'}),arcada=page.getByRole('combobox',{name:'Arcada de la línea'});
  const marcar=async n=>{await odont.getByRole('group',{name:'Acción en el trabajo'}).getByRole('button',{name:'Seleccionar varios',exact:true}).click();await odont.getByRole('combobox',{name:'Papel al seleccionar'}).selectOption('');await tooth(n).click();await odont.getByRole('button',{name:'Aplicar a la selección'}).click();};
  const UNA_SUP='Por los dientes marcados, esta guarda es superior.',DOS='Marcó dientes de las dos arcadas: se proponen dos guardas, una superior y una inferior.';
  // Sin arcada elegida se ven las dos; el 16 propone superior.
  await arcada.selectOption('');assert.equal(await visibles(),32);assert.equal(await sugerencia.count(),0);
  await marcar(16);await sugerencia.waitFor();assert.equal((await sugerencia.textContent()).trim(),UNA_SUP);
  // Con la arcada coincidente la sugerencia desaparece y solo se ve esa arcada.
  await arcada.selectOption('superior');assert.equal(await sugerencia.count(),0);
  assert.equal(await visibles(),16);assert.equal(await tooth(36).count(),0);assert.equal(await tooth(18).count(),1);
  // Arcada elegida distinta de la de los dientes: V-173 bloquea diente por diente (decisión de David, 2026-10-21).
  const bloqueo=odont.getByRole('alert',{name:'Dientes de la otra arcada'});
  await arcada.selectOption('inferior');assert.equal(await sugerencia.count(),0);
  assert.equal((await bloqueo.textContent()).trim(),'El diente 16 es superior y esta guarda es inferior. Quítelo o páselo a una guarda de esa arcada.');
  assert.equal(await tooth(16).count(),1,'el diente marcado de la otra arcada sigue visible para poder quitarlo');assert.equal(await tooth(36).count(),1);
  // Dientes de las dos arcadas: propone dos guardas.
  await arcada.selectOption('');await marcar(36);assert.equal((await sugerencia.textContent()).trim(),DOS);assert.equal(await bloqueo.count(),0);
  await arcada.selectOption('superior');assert.equal(await sugerencia.count(),0);
  assert.equal((await bloqueo.textContent()).trim(),'El diente 36 es inferior y esta guarda es superior. Quítelo o páselo a una guarda de esa arcada.');
  assert.deepEqual(errors,[]);
 }finally{await browser.close();await db.end();}
});

test('CA-071/R-71: «Ambas» en removible crea dos trabajos (superior e inferior); la inferior queda sin variante y al guardar se pide su concepto sin copiar la superior',{timeout:120000},async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig())),browser=await chromium.launch();
 try{
  const {removible,capture}=await sembrar(db);
  const {page,errors}=await entrar(browser,capture);
  await elegirConcepto(page,'removible',removible);
  const obras=page.locator('.captura-trabajos > article');assert.equal(await obras.count(),1);
  await page.getByRole('button',{name:'Ambas arcadas: crear dos prótesis'}).click();
  assert.equal(await obras.count(),2);
  await obras.first().getByText('Ambas arcadas son dos prótesis, una superior y una inferior.').waitFor();
  const concepto=i=>obras.nth(i).getByRole('combobox',{name:/Concepto principal/});
  const activo=page.getByRole('combobox',{name:'Trabajo activo'});// solo el trabajo activo va abierto (maqueta)
  await activo.selectOption({index:0});assert.equal(await concepto(0).inputValue(),removible);
  await activo.selectOption({index:1});assert.equal(await concepto(1).inputValue(),'','la segunda prótesis no hereda tipo ni variante');
  assert.equal(await obras.nth(1).getByRole('radiogroup',{name:'Tipo',exact:true}).getByRole('radio',{checked:true}).getAttribute('value'),'removible');
  await page.getByRole('combobox',{name:'Trabajo activo'}).selectOption({index:0});
  assert.equal(await page.getByRole('combobox',{name:'Arcada de la línea'}).inputValue(),'superior');
  await page.getByLabel('Nombre o referencia del paciente').fill('Paciente SINTÉTICO S45');
  await page.getByRole('combobox',{name:/Dentista solicitante/}).selectOption({index:1});
  await page.getByRole('region',{name:'Odontograma de captura'}).getByRole('group',{name:'Dentición'}).getByRole('button',{name:'Adulta',exact:true}).click();
  const antes=(await db.query('SELECT count(*)::int n FROM orders WHERE laboratory_id=$1',[LAB_ID])).rows[0].n;
  await page.locator('.captura-barra').getByRole('button',{name:'Guardar borrador privado'}).click();
  const alerta=page.locator('[data-capture-id="captura.captura-orden-page.error-01"],[data-capture-id="captura.captura-orden-page.error-detalle"]');await alerta.first().waitFor();
  assert.match((await alerta.allTextContents()).join(' | '),/Seleccione el concepto principal del trabajo 2\./);
  assert.equal((await db.query('SELECT count(*)::int n FROM orders WHERE laboratory_id=$1',[LAB_ID])).rows[0].n,antes,'no se crea orden ni se copia la superior a la inferior');
  await activo.selectOption({index:1});assert.equal(await concepto(1).inputValue(),'');
  assert.deepEqual(errors,[]);
 }finally{await browser.close();await db.end();}
});
