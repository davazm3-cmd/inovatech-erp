// La fecha de recepción la pone el servidor al registrar (David, 2026-10-19). Editar la orden sin recargar la página no la borra.
// Prueba en navegador real: únicamente base y puertos propios del arnés.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import pg from 'pg';
import {elegirPrimerDentista} from './_selector-dentista.mjs';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';
const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??''))throw new Error('Exige base y web propias del arnés.');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`;

test('Registrar un borrador y editar la orden sin recargar conserva la fecha de recepción',{timeout:120000},async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig())),contextId=randomUUID();let browser;
 const cabecera=async id=>(await db.query(`SELECT o.header_revision::text,h.received_at,h.patient_reference FROM orders o
  JOIN order_header_versions h ON(h.laboratory_id,h.order_id,h.header_revision)=(o.laboratory_id,o.id,o.header_revision)
  WHERE o.laboratory_id=$1 AND o.id=$2`,[LAB_ID,id])).rows[0];
 try{
  const item=(await db.query("SELECT i.id FROM catalog_items i JOIN catalog_item_versions v ON(v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version) WHERE i.laboratory_id=$1 AND v.display_name='Corona (ejemplo)'",[LAB_ID])).rows[0].id;
  const customer=(await db.query("SELECT customer_id FROM customer_profiles WHERE laboratory_id=$1 AND code='CLN-001'",[LAB_ID])).rows[0].customer_id;
  await db.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,'a0000000-0000-4000-8000-000000000002','lab_staff',$3,'reception')",[LAB_ID,contextId,customer]);
  for(const permission of ['orders.read','orders.create'])await db.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[LAB_ID,contextId,permission]);
  // Registrar exige la ventana de duplicados configurada.
  const operation=randomUUID(),admin='a0000000-0000-4000-8000-000000000001',revision=(await db.query("SELECT (coalesce(max(revision),0)+1)::text revision FROM settings_versions WHERE laboratory_id=$1 AND scope='ordenes.duplicados'",[LAB_ID])).rows[0].revision;
  await db.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash,status,http_status,result)VALUES($1,$2,$3,'guardarConfiguracion','SINTETICO-BROWSER','confirmed',200,'{}')",[LAB_ID,admin,operation]);
  await db.query("INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,'ordenes.duplicados',$2,$3,$4,$5,'Ventana navegador SINTÉTICA')",[LAB_ID,revision,{valor:24,unidad:'horas'},admin,operation]);
  await db.query("INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,'ordenes.duplicados',$2)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision",[LAB_ID,revision]);

  browser=await chromium.launch();const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(`${base}/captura/ordenes`);await page.waitForURL(u=>u.port===String(env.ERP_OIDC_PORT));
  await page.fill('#username','coordinador');await page.fill('#password','Sintetico-local-123!');await page.click('#kc-login');
  await page.waitForURL(u=>u.toString().startsWith(base));
  await page.goto(`${base}/captura/ordenes?context=${contextId}`);
  await elegirPrimerDentista(page);
  const paciente=page.getByRole('textbox',{name:/Nombre o referencia del paciente/});
  await paciente.fill('Paciente recepción SINTÉTICO');
  await page.getByRole('radiogroup',{name:'Tipo del trabajo 1'}).getByRole('radio',{name:'Fija',exact:true}).check();
  await page.getByRole('combobox',{name:'Material del trabajo 1'}).selectOption(item);await page.getByRole('button',{name:'11',exact:true}).click();
  const barra=page.locator('.captura-barra');
  const guardado=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/v1/captura/ordenes');
  await barra.getByRole('button',{name:'Guardar borrador privado',exact:true}).click();
  const saved=await guardado;assert.equal(saved.status(),201,await saved.text());const {order_id}=await saved.json();

  await barra.getByRole('button',{name:'Guardar cambios del borrador',exact:true}).waitFor();
  const archivos=page.getByRole('region',{name:'Archivos y escaneos'});
  await archivos.getByRole('textbox',{name:/Enlace de escaneo/}).fill('https://example.com/escaneo-publico-sintetico');
  const escaneo=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===`/api/v1/captura/ordenes/${order_id}/escaneos`);
  await archivos.getByRole('button',{name:'Agregar enlace de escaneo',exact:true}).click();
  const scan=await escaneo;assert.equal(scan.status(),201,await scan.text());

  const envio=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===`/api/v1/captura/ordenes/${order_id}/enviar`);
  await barra.getByRole('button',{name:'Registrar orden',exact:true}).click();
  const sent=await envio;assert.equal(sent.status(),200,await sent.text());
  const registrada=await cabecera(order_id);assert.ok(registrada.received_at,'el servidor pone la recepción al registrar');

  // Sin recargar la página: el mismo formulario que quedó abierto después de registrar.
  const panel=page.getByRole('region',{name:'Terminar orden para aprobar'});
  await panel.getByRole('button',{name:/^(Editar orden|Terminar orden para aprobar)$/}).click();
  await paciente.fill('Paciente recepción corregido SINTÉTICO');
  const edicion=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname.startsWith(`/api/v1/captura/ordenes/${order_id}`));
  await panel.getByRole('button',{name:'Guardar cambios',exact:true}).click();
  const edited=await edicion;assert.equal(edited.status(),200,await edited.text());
  // El servidor también la protege; por eso se comprueba aparte lo que mandó la pantalla.
  const enviada=edited.request().postDataJSON().edit.header.received_at;
  assert.equal(enviada&&new Date(enviada).getTime(),registrada.received_at.getTime(),'la pantalla manda la recepción registrada');
  const despues=await cabecera(order_id);
  assert.equal(despues.patient_reference,'Paciente recepción corregido SINTÉTICO');
  assert.equal(despues.received_at?.toISOString()??null,registrada.received_at.toISOString(),'la edición conserva la recepción registrada');
  assert.deepEqual(errors,[]);
 }finally{await browser?.close();await db.end();}
});
