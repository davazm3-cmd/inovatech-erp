// S3: formato de prótesis sobre implante (respuesta 4 del cuestionario, David 2026-10-22). Se captura una corona sobre
// implante con retención cemento-atornillada y los campos del formato, y se vuelven a ver al reabrir la orden.
// Datos SINTÉTICOS. Corre con el arnés aislado (con servidores); NAVEGADOR=firefox usa Firefox.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium,firefox} from 'playwright';
import pg from 'pg';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';
import {instalarCalendarioSintetico} from '../apps/api/test-erp/captura-configuracion-fixture.js';

const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??'')||!env.ERP_OIDC_PORT)throw Error('Exige base, web y OIDC propios del arnés ERP.');
const MOTOR=env.NAVEGADOR==='firefox'?firefox:chromium;
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`;
const CAMPOS=['guia_color','dimension_cervical','altura_pilar','diametro_pilar','altura_gingival','angulacion_pilar','manchas_blancas','caracterizacion_cervical','envia_fotos','requiere_diseno_digital','diseno_digital_folio','envio_en_ruta'];

test('S3 navegador: corona sobre implante con los campos del formato, capturada y vista de nuevo',{timeout:240000},async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig())),item=randomUUID(),nombre=`Corona sobre implante S3 SINTÉTICA ${item.slice(0,6)}`;
 let browser;
 try{
  const U={admin:'a0000000-0000-4000-8000-000000000001',recepcion:'a0000000-0000-4000-8000-000000000009'};
  await instalarCalendarioSintetico(db,LAB_ID,U.admin);
  const ctx=(await db.query("SELECT oc.id,cp.customer_id FROM order_contexts oc JOIN customer_profiles cp ON cp.laboratory_id=oc.laboratory_id WHERE oc.laboratory_id=$1 AND oc.user_id=$2 AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND cp.code='CLN-001' LIMIT 1",[LAB_ID,U.recepcion])).rows[0];
  assert.ok(ctx,'contexto de recepción sembrado');
  const c=await db.connect();
  try{await c.query('BEGIN');
   await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'implante')",[LAB_ID,item]);
   await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days,clinical_fields)
    VALUES($1,$2,1,$3,'pieza','sin-detalles-v1',true,true,'principal','corona implante s3 sintetica','pieza','no_aplica','definitiva',0,$4)`,[LAB_ID,item,nombre,CAMPOS]);
   await c.query("INSERT INTO catalog_item_version_roles VALUES($1,$2,1,'unidad',false,false,true)",[LAB_ID,item]);
   const list=(await c.query('SELECT id FROM price_lists WHERE laboratory_id=$1 AND active AND is_default',[LAB_ID])).rows[0].id;
   await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price)VALUES($1,$2,$3,'unico',900)",[LAB_ID,list,item]);
   await c.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'elementos_enviados',$3,'Modelo de trabajo S3 SINTÉTICO',$4)",[LAB_ID,randomUUID(),`s3_el_${item.slice(0,6)}`,JSON.stringify({tipos_trabajo:['implante'],avisar_si_falta_en:[]})]);
   const op=randomUUID();
   await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','S3-FORMATO-SINTETICO')",[LAB_ID,U.admin,op]);
   for(const[scope,payload]of[['comercial.precios',{precio_por_segmento:false}],['comercial.descuento_dentista',{activo:false,aplica_sobre_precio_especial:false,tope_pct:'100'}],['ordenes.duplicados',{valor:24,unidad:'horas'}],['finanzas.credito',{bloquear_con_vencido:false,dias_credito_default:30}],['clientes.estados',{activo:{bloquea_aprobacion:false,descripcion:'Estado SINTÉTICO'}}]]){
    const old=(await c.query('SELECT v.payload FROM settings_current s JOIN settings_versions v ON(v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision)WHERE s.laboratory_id=$1 AND s.scope=$2',[LAB_ID,scope])).rows[0]?.payload??{};
    const rev=(await c.query('SELECT(coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[LAB_ID,scope])).rows[0].revision;
    await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[LAB_ID,scope,rev,JSON.stringify({...old,...payload}),U.admin,op,'Configuración S3 SINTÉTICA']);
    await c.query('INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision',[LAB_ID,scope,rev]);
   }
   await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}'WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[LAB_ID,U.admin,op]);
   await c.query('COMMIT');
  }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
  browser=await MOTOR.launch();
  const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(30000);
  await page.goto(`${base}/captura/ordenes?context=${ctx.id}`);await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
  await page.waitForURL(u=>u.port===String(env.ERP_OIDC_PORT));await page.fill('#username','recepcion');await page.fill('#password','Sintetico-local-123!');await page.click('#kc-login');await page.waitForURL(u=>u.toString().startsWith(base));
  const context=page.getByRole('combobox',{name:/Contexto de captura/});await context.waitFor();await context.selectOption(ctx.id);
  await page.getByRole('combobox',{name:/Cliente responsable/}).selectOption(ctx.customer_id);
  const dentist=page.getByRole('combobox',{name:/Dentista solicitante/});await dentist.locator('option[value]:not([value=""])').first().waitFor({state:'attached'});
  await dentist.selectOption(await dentist.locator('option[value]:not([value=""])').first().getAttribute('value'));
  await page.getByRole('textbox',{name:/Nombre o referencia del paciente/}).fill(`Paciente S3 SINTÉTICO ${item.slice(0,6)}`);
  await page.getByRole('radiogroup',{name:'Tipo',exact:true}).getByRole('radio',{name:'Implantes',exact:true}).check();
  await page.getByRole('combobox',{name:/Concepto principal/}).selectOption(item);
  const odont=page.getByRole('region',{name:'Odontograma de captura'});
  await page.getByRole('group',{name:'Dentición'}).getByRole('button',{name:'Adulta',exact:true}).click();
  const tooth=n=>odont.getByRole('button',{name:new RegExp(`^Diente ${n},`)});
  await odont.getByRole('group',{name:'Estado de la boca'}).getByRole('button',{name:'Implante',exact:true}).click();await tooth(35).click();
  await odont.getByRole('group',{name:'Acción en el trabajo'}).getByRole('button',{name:'Seleccionar varios',exact:true}).click();await odont.getByRole('combobox',{name:'Papel al seleccionar'}).selectOption('unidad');
  await tooth(35).click();await odont.getByRole('button',{name:'Aplicar a la selección'}).click();
  await page.getByRole('checkbox',{name:'Modelo de trabajo S3 SINTÉTICO'}).check();
  await odont.locator('.captura-linea-dientes li[data-capture-instance="35"] summary').click();
  await odont.getByLabel('Retención de esta línea').selectOption('cemento_atornillada');
  await odont.getByLabel('Guía de color').selectOption('Vita 3D');
  await odont.getByLabel('Dimensión cervical').fill('Cuello ancho SINTÉTICO');
  await odont.getByLabel('Altura del pilar del implante (mm)').fill('4.5');
  await odont.getByLabel('Diámetro del pilar del implante (mm)').fill('5');
  await odont.getByLabel('Altura gingival (mm)').fill('2.25');
  await odont.getByLabel('Angulación del pilar del implante (grados)').selectOption('17');
  for(const [e,v] of [['Manchas blancas','true'],['Caracterización cervical','false'],['Envía fotos','true'],['Requiere diseño digital','true'],['Envío en ruta','false']])await odont.getByLabel(e).selectOption(v);
  await odont.getByLabel('Folio del diseño digital').fill('DD-SINT-1');
  const resp=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/v1/captura/ordenes/alta-directa').catch(()=>null);
  await page.getByTestId('captura-alta-directa-registrar').click();
  const rr=await resp;if(!rr||rr.status()!==201){await page.screenshot({path:'/private/tmp/captura-respuestas/s3-e2e.png',fullPage:true});assert.fail(`alta ${rr?.status()} ${rr?await rr.text():(await page.locator('[role=alert]').allTextContents()).join(' | ')}`);}
  await page.getByRole('region',{name:'Confirmación de alta'}).waitFor();
  const id=(await db.query('SELECT order_id FROM order_header_versions WHERE laboratory_id=$1 AND patient_reference=$2',[LAB_ID,`Paciente S3 SINTÉTICO ${item.slice(0,6)}`])).rows[0].order_id;
  const linea=(await db.query("SELECT retention,clinical_data FROM work_lines WHERE laboratory_id=$1 AND order_id=$2",[LAB_ID,id])).rows[0];
  assert.equal((await db.query('SELECT count(*)::int AS n FROM order_sent_items WHERE laboratory_id=$1 AND order_id=$2',[LAB_ID,id])).rows[0].n>=1,true,'Material que deja guardado');
  assert.equal(linea.retention,'cemento_atornillada');
  assert.equal(linea.clinical_data.guia_color,'Vita 3D');assert.equal(linea.clinical_data.angulacion_pilar,17);assert.equal(linea.clinical_data.altura_gingival,'2.25');assert.equal(linea.clinical_data.envia_fotos,true);assert.equal(linea.clinical_data.envio_en_ruta,false);
  await page.goto(`${base}/captura/ordenes/${id}?context=${ctx.id}`);
  const detalle=page.getByRole('region',{name:'Odontograma de captura'});
  await detalle.getByLabel('Guía de color').waitFor();
  assert.equal(await detalle.getByLabel('Guía de color').inputValue(),'Vita 3D');
  assert.equal(await detalle.getByLabel('Altura del pilar del implante (mm)').inputValue(),'4.5');
  assert.equal(await detalle.getByLabel('Angulación del pilar del implante (grados)').inputValue(),'17');
  assert.equal(await detalle.getByLabel('Retención de esta línea').inputValue(),'cemento_atornillada');
  assert.deepEqual(errors,[]);
 }finally{await browser?.close();await db.end();}
});
