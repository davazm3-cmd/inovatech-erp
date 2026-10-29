import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import pg from 'pg';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';

const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??'')||!/^312[1-9]$/.test(env.ERP_API_PORT??'')||!env.ERP_OIDC_PORT)throw Error('Exige base, web, API y OIDC propios del arnés ERP.');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`;
const RECEPCION='a0000000-0000-4000-8000-000000000009';

async function entrar(browser,db){
 const selected=(await db.query("SELECT oc.id AS context_id,cp.customer_id FROM order_contexts oc JOIN customer_profiles cp ON cp.laboratory_id=oc.laboratory_id WHERE oc.laboratory_id=$1 AND oc.user_id=$2 AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND oc.active AND oc.customer_id IS NULL AND cp.code='CLN-001' ORDER BY oc.id LIMIT 1",[LAB_ID,RECEPCION])).rows[0];
 assert.ok(selected);
 const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(`${base}/captura/ordenes?context=${selected.context_id}`);
 await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();await page.waitForURL(u=>u.port===String(env.ERP_OIDC_PORT),{timeout:90000});
 await page.fill('#username','recepcion');await page.fill('#password','Sintetico-local-123!');await page.click('#kc-login');await page.waitForURL(u=>u.toString().startsWith(base),{timeout:90000});
 const context=page.getByRole('combobox',{name:/Contexto de captura/});await context.waitFor();
 await page.waitForFunction(()=>[...document.querySelectorAll('select')].some(s=>s.closest('label')?.textContent.startsWith('Contexto de captura')&&s.options.length>1));
 await context.selectOption(selected.context_id);
 await page.getByRole('combobox',{name:/Cliente responsable/}).selectOption(selected.customer_id);
 return {page,errors,selected};
}

// Campos que piden o permiten editar un folio/referencia externa: por etiqueta, nombre accesible, id, name, placeholder o marca de captura.
async function camposDeFolio(page){
 return page.evaluate(()=>{
  const patron=/folio|referencia externa|origin_reference|origen del pedido|n[uú]mero de pedido/i,hallados=[];
  for(const el of document.querySelectorAll('input:not([type=hidden]):not([type=file]),textarea,select,[contenteditable="true"]')){
   const etiquetas=[...(el.labels??[])].map(l=>l.textContent).join(' ');
   const texto=[etiquetas,el.getAttribute('aria-label'),el.id,el.getAttribute('name'),el.getAttribute('placeholder'),el.getAttribute('data-capture-id'),el.getAttribute('data-help-id'),el.closest('label')?.textContent.slice(0,80)].filter(Boolean).join(' | ');
   if(patron.test(texto))hallados.push(texto.slice(0,200));
  }
  return hallados;
 });
}

test('CA-032 navegador: dentista parecido avisa (V-048), cancelar no crea, confirmar conserva lo escrito y lo elige',{timeout:180000},async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig())),browser=await chromium.launch(),sufijo=randomUUID().slice(0,8);
 try{
  const {page,errors,selected}=await entrar(browser,db);
  const branchId=randomUUID();
  await db.query("INSERT INTO customer_branches(laboratory_id,id,customer_id,name,address,phone,email,active,revision) VALUES($1,$2,$3,'Sucursal S45 SINTÉTICA',NULL,NULL,NULL,true,1)",[LAB_ID,branchId,selected.customer_id]);
  await db.query('UPDATE customer_profiles SET branch_required=true,revision=revision+1 WHERE laboratory_id=$1 AND customer_id=$2',[LAB_ID,selected.customer_id]);
  await page.reload();
  await page.getByRole('combobox',{name:/Contexto de captura/}).selectOption(selected.context_id);
  await page.getByRole('combobox',{name:/Cliente responsable/}).selectOption(selected.customer_id);
  const patient=page.getByRole('textbox',{name:/Nombre o referencia del paciente/}),instr=page.getByLabel('Instrucciones generales');
  await patient.fill('Paciente S45 dentista SINTÉTICO');await instr.fill('Instrucciones S45 que no deben perderse');
  await page.getByRole('group',{name:'Dentición'}).getByRole('button',{name:'Adulta',exact:true}).click();
  const nombre=`Ana S45 ${sufijo} López SINTÉTICA`,parecido=`Dra. ${nombre}`;
  const abrir=async valor=>{
   await page.getByRole('button',{name:'+ Nuevo dentista'}).click();
   await page.getByRole('textbox',{name:'Nombre del nuevo dentista'}).fill(valor);
   await page.getByRole('combobox',{name:'Sucursal del nuevo dentista'}).selectOption(branchId);
  };
  const conservado=async()=>{assert.equal(await patient.inputValue(),'Paciente S45 dentista SINTÉTICO');assert.equal(await instr.inputValue(),'Instrucciones S45 que no deben perderse');};
  // 1) Alta sin parecido: sin diálogo.
  let dialogosPrevios=0;const contar=()=>{dialogosPrevios++;};page.on('dialog',contar);
  await abrir(nombre);await page.getByRole('button',{name:'Crear y seleccionar dentista'}).click();
  await page.getByText('Dentista vinculado y seleccionado. Los datos de la orden permanecen en pantalla.').waitFor();
  page.off('dialog',contar);assert.equal(dialogosPrevios,0,'el primer alta no debe avisar');
  await conservado();
  const dentista=page.getByRole('combobox',{name:/Dentista solicitante/});
  assert.equal(await dentista.locator('option:checked').textContent(),nombre);
  const cuenta=async()=>(await db.query("SELECT count(*)::int AS n FROM dentists WHERE laboratory_id=$1 AND display_name=ANY($2::text[])",[LAB_ID,[nombre,parecido]])).rows[0].n;
  assert.equal(await cuenta(),1);
  // 2) Parecido y se rechaza el aviso: no se crea otro y la captura queda intacta.
  let texto='';page.once('dialog',async d=>{texto=d.message();assert.equal(d.type(),'confirm');await d.dismiss();});
  await abrir(parecido);await page.getByRole('button',{name:'Crear y seleccionar dentista'}).click();
  await page.waitForTimeout(500);
  const cliente=(await db.query('SELECT display_name FROM customers WHERE laboratory_id=$1 AND id=$2',[LAB_ID,selected.customer_id])).rows[0].display_name;
  assert.equal(texto,`Ya existe un dentista parecido en ${cliente}: ${nombre}. ¿Es el mismo?`); // V-048 literal
  assert.equal(await cuenta(),1,'rechazar el aviso no crea dentista');
  await conservado();
  assert.equal(await dentista.locator('option:checked').textContent(),nombre);
  // 3) Parecido y se acepta: se crea, queda elegido y la captura conserva lo escrito.
  page.once('dialog',d=>d.accept());
  await page.getByRole('button',{name:'Crear y seleccionar dentista'}).click();
  await page.getByText('Dentista vinculado y seleccionado. Los datos de la orden permanecen en pantalla.').waitFor();
  await page.waitForFunction(esperado=>[...document.querySelectorAll('select')].some(x=>x.closest('label')?.textContent.startsWith('Dentista solicitante')&&x.selectedOptions[0]?.textContent===esperado),parecido);
  assert.equal(await dentista.locator('option:checked').textContent(),parecido);
  await conservado();
  const filas=(await db.query("SELECT d.display_name,dp.email,cd.customer_id,cd.customer_branch_id FROM dentists d JOIN customer_dentists cd ON(cd.laboratory_id,cd.dentist_id)=(d.laboratory_id,d.id) LEFT JOIN dentist_profiles dp ON(dp.laboratory_id,dp.dentist_id)=(d.laboratory_id,d.id) WHERE d.laboratory_id=$1 AND d.display_name=ANY($2::text[])",[LAB_ID,[nombre,parecido]])).rows;
  assert.equal(filas.length,2);assert.ok(filas.every(f=>f.customer_id===selected.customer_id&&f.email===null));
  assert.deepEqual(errors,[]);
 }finally{await browser.close();await db.end();}
});

test('CA-035 navegador: ninguna pantalla de captura pide folio externo; el folio solo se muestra asignado por el sistema',{timeout:180000},async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig())),browser=await chromium.launch(),item=randomUUID(),patient=`CA035 navegador SINTÉTICO ${randomUUID()}`;
 try{
  const c=await db.connect();
  try{await c.query('BEGIN');
   await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'servicios')",[LAB_ID,item]);
   await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days,service_group)
    VALUES($1,$2,1,'Servicio CA035 SINTÉTICO','conjunto','sin-detalles-v1',true,true,'principal','servicio ca035 sintetico','cantidad','no_aplica','no_aplica',0,'digital')`,[LAB_ID,item]);
   const op=randomUUID(),revision=(await c.query("SELECT (coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope='ordenes.duplicados'",[LAB_ID])).rows[0].revision;
   await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,'a0000000-0000-4000-8000-000000000001',$2,'guardarConfiguracion','CA035-BROWSER-SINTETICO')",[LAB_ID,op]);
   await c.query("INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,'ordenes.duplicados',$2,$3,'a0000000-0000-4000-8000-000000000001',$4,'Ventana CA035 SINTÉTICA')",[LAB_ID,revision,{valor:72,unidad:'horas'},op]);
   await c.query("INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,'ordenes.duplicados',$2)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision",[LAB_ID,revision]);
   await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}'WHERE laboratory_id=$1 AND operation_id=$2",[LAB_ID,op]);
   await c.query('COMMIT');
  }catch(error){await c.query('ROLLBACK');throw error;}finally{c.release();}
  const {page,errors,selected}=await entrar(browser,db);
  const dentist=page.getByRole('combobox',{name:/Dentista solicitante/});await dentist.locator('option[value]:not([value=""])').first().waitFor({state:'attached'});
  await dentist.selectOption(await dentist.locator('option[value]:not([value=""])').first().getAttribute('value'));
  // Pantalla 1: captura nueva vacía. Sin campo de folio; el único rótulo de folio, si hay, no es editable.
  assert.deepEqual(await camposDeFolio(page),[],'captura nueva');
  assert.equal(await page.getByRole('textbox',{name:/folio/i}).count(),0);
  await page.getByRole('textbox',{name:/Nombre o referencia del paciente/}).fill(patient);
  await page.getByRole('group',{name:'Dentición'}).getByRole('button',{name:'Adulta',exact:true}).click();
  await page.getByRole('heading',{name:'Trabajo 1',exact:true}).locator('..').getByRole('radiogroup',{name:'Tipo',exact:true}).getByRole('radio',{name:'Servicios',exact:true}).check();
  await page.getByRole('heading',{name:'Trabajo 1',exact:true}).locator('..').getByRole('combobox',{name:'Concepto principal'}).selectOption(item);
  const odont=page.getByRole('region',{name:'Odontograma de captura'});
  await odont.getByLabel('Cantidad de esta línea',{exact:false}).fill('1');
  const panel=page.getByRole('region',{name:'Archivos y escaneos de la nueva orden'});
  await panel.getByRole('combobox',{name:'Clase de los archivos a agregar'}).selectOption('interna');
  await panel.getByLabel('Elegir archivos').setInputFiles({name:'CA035-navegador.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4\nCA035 SINTÉTICO\n%%EOF')});
  await panel.getByRole('button',{name:'Subir archivo'}).click();await panel.getByText('CA035-navegador.pdf · preparado').waitFor();
  await panel.getByRole('textbox',{name:'Enlace de escaneo'}).fill(`https://example.org/ca035/${randomUUID()}`);
  await panel.getByRole('button',{name:'Agregar enlace de escaneo'}).click();await panel.getByText(/enlace preparado/).waitFor();
  // Pantalla 2: formulario completo, con trabajo y paneles abiertos.
  assert.deepEqual(await camposDeFolio(page),[],'captura con trabajo');
  // El registro no envía folio ni referencia de origen.
  const pendiente=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/v1/captura/ordenes/alta-directa');
  let cuerpo=null;page.on('request',r=>{if(r.method()==='POST'&&new URL(r.url()).pathname==='/api/v1/captura/ordenes/alta-directa')cuerpo=r.postDataJSON();});
  await page.getByTestId('captura-alta-directa-registrar').click();
  const resp=await pendiente;assert.equal(resp.status(),201,await resp.text());
  const recibo=await resp.json();assert.ok(recibo.folio);
  const claves=JSON.stringify(cuerpo);
  assert.doesNotMatch(claves,/folio|origin_reference|external/i,'el cuerpo del alta no lleva folio externo');
  // Pantalla 4: confirmación; muestra el folio del sistema como texto, no como campo.
  const confirmacion=page.getByRole('region',{name:'Confirmación de alta'});await confirmacion.getByText(`Folio: ${recibo.folio}`).waitFor();
  assert.deepEqual(await camposDeFolio(page),[],'confirmación de alta');
  // Pantalla 5: la orden ya registrada (estado del ciclo) tampoco ofrece campo de folio.
  await page.goto(`${base}/captura/ordenes/${recibo.order_id}?context=${selected.context_id}`);
  await page.getByText(recibo.folio).first().waitFor();
  assert.deepEqual(await camposDeFolio(page),[],'orden registrada');
  // Pantalla 6: bandeja por aceptar.
  await page.goto(`${base}/captura/por-aceptar?context=${selected.context_id}`);
  await page.getByRole('heading').first().waitFor();
  assert.deepEqual(await camposDeFolio(page),[],'bandeja por aceptar');
  const enBase=(await db.query('SELECT origin_reference FROM order_header_versions WHERE laboratory_id=$1 AND patient_reference=$2',[LAB_ID,patient])).rows;
  assert.equal(enBase.length,1);assert.equal(enBase[0].origin_reference,null);
  assert.deepEqual(errors,[]);
 }finally{await browser.close();await db.end();}
});
