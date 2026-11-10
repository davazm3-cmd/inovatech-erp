// R9 (respuesta 9 del cuestionario, David 2026-10-22): quien captura agrega sistema y conexión de implante desde la captura.
// Pantalla simple: en la tarjeta del trabajo de Implante, bajo el odontograma, cada diente-implante trae su sistema y su conexión.
// Se agregan ambos desde la captura, quedan elegidos, se registra la orden y tooth_states los conserva.
// Navegador real con datos SINTÉTICOS; solo base y puertos desechables del arnés. NAVEGADOR=firefox usa Firefox.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium,firefox} from 'playwright';
import pg from 'pg';
import {dentistaDeCliente,elegirDentista} from './_selector-dentista.mjs';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';
import {instalarCalendarioSintetico} from '../apps/api/test-erp/captura-configuracion-fixture.js';

const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??'')||!env.ERP_OIDC_PORT)throw Error('Exige base, web y OIDC propios del arnés ERP.');
const MOTOR=env.NAVEGADOR==='firefox'?firefox:chromium;
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`,run=randomUUID().slice(0,6);

test('R9 navegador: agregar sistema y conexión de implante desde la captura y conservarlos en la orden',{timeout:240000},async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig())),item=randomUUID(),nombre=`Corona sobre implante R9 SINTÉTICA ${item.slice(0,6)}`;
 let browser;
 try{
  const U={admin:'a0000000-0000-4000-8000-000000000001',recepcion:'a0000000-0000-4000-8000-000000000009'};
  await instalarCalendarioSintetico(db,LAB_ID,U.admin);
  const ctx=(await db.query("SELECT oc.id,cp.customer_id FROM order_contexts oc JOIN customer_profiles cp ON cp.laboratory_id=oc.laboratory_id WHERE oc.laboratory_id=$1 AND oc.user_id=$2 AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND cp.code='CLN-001' LIMIT 1",[LAB_ID,U.recepcion])).rows[0];
  assert.ok(ctx,'contexto de recepción sembrado');
  const c=await db.connect();
  try{await c.query('BEGIN');
   await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'implante')",[LAB_ID,item]);
   await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)
    VALUES($1,$2,1,$3,'pieza','sin-detalles-v1',true,true,'principal','corona implante r9 sintetica','pieza','no_aplica','definitiva',0)`,[LAB_ID,item,nombre]);
   await c.query("INSERT INTO catalog_item_version_roles VALUES($1,$2,1,'unidad',false,false,true)",[LAB_ID,item]);
   const list=(await c.query('SELECT id FROM price_lists WHERE laboratory_id=$1 AND active AND is_default',[LAB_ID])).rows[0].id;
   await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price)VALUES($1,$2,$3,'unico',900)",[LAB_ID,list,item]);
   await c.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'elementos_enviados',$3,'Modelo de trabajo R9 SINTÉTICO',$4)",[LAB_ID,randomUUID(),`r9_el_${item.slice(0,6)}`,JSON.stringify({tipos_trabajo:['implante'],avisar_si_falta_en:[]})]);
   const op=randomUUID();
   await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','R9-ALTA-SINTETICO')",[LAB_ID,U.admin,op]);
   for(const[scope,payload]of[['comercial.precios',{redondeo:'ninguno',mostrar_iva_incluido:false}],['comercial.descuento_dentista',{activo:false,aplica_sobre_precio_especial:false,tope_pct:'100'}],['ordenes.duplicados',{valor:24,unidad:'horas'}],['finanzas.credito',{bloquear_con_vencido:false,dias_credito_default:30}],['clientes.estados',{activo:{bloquea_aprobacion:false,descripcion:'Estado SINTÉTICO'}}]]){
    const old=(await c.query('SELECT v.payload FROM settings_current s JOIN settings_versions v ON(v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision)WHERE s.laboratory_id=$1 AND s.scope=$2',[LAB_ID,scope])).rows[0]?.payload??{};
    const rev=(await c.query('SELECT(coalesce(max(revision),0)+1)::text AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[LAB_ID,scope])).rows[0].revision;
    await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[LAB_ID,scope,rev,JSON.stringify({...old,...payload}),U.admin,op,'Configuración R9 SINTÉTICA']);
    await c.query('INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,$2,$3)ON CONFLICT(laboratory_id,scope)DO UPDATE SET revision=excluded.revision',[LAB_ID,scope,rev]);
   }
   await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}'WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[LAB_ID,U.admin,op]);
   await c.query('COMMIT');
  }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
  browser=await MOTOR.launch();
  const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(30000);
  await page.goto(`${base}/captura/ordenes?context=${ctx.id}`);await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
  await page.waitForURL(u=>u.port===String(env.ERP_OIDC_PORT));await page.fill('#username','recepcion');await page.fill('#password','Sintetico-local-123!');await page.click('#kc-login');await page.waitForURL(u=>u.toString().startsWith(base));
  const opcionClinica=await dentistaDeCliente(db,ctx.customer_id);await page.getByRole('combobox',{name:/Dentista solicitante/}).waitFor();
  const context=page.getByRole('combobox',{name:/Contexto de captura/});if(await context.count())await context.selectOption(ctx.id);
  await elegirDentista(page,opcionClinica.nombre,{cliente:opcionClinica.cliente});
  await page.getByRole('textbox',{name:/Nombre o referencia del paciente/}).fill(`Paciente R9 SINTÉTICO ${item.slice(0,6)}`);
  await page.getByRole('radiogroup',{name:'Tipo del trabajo 1'}).getByRole('radio',{name:'Implante',exact:true}).check();
  await page.getByRole('combobox',{name:'Material del trabajo 1'}).selectOption(item);
  const trabajo=page.getByRole('article',{name:'Trabajo 1',exact:true});
  await trabajo.getByRole('button',{name:'14',exact:true}).click();
  await page.getByRole('checkbox',{name:'Modelo de trabajo R9 SINTÉTICO'}).check();
  await trabajo.getByLabel('Retención').selectOption('atornillada_directa');
  const sistema=`Sistema R9 SINTÉTICO ${run}`,conexion=`Conexión R9 SINTÉTICA ${run}`;
  const grupo=trabajo.getByRole('group',{name:'Implantes del trabajo 1'});
  const selSistema=grupo.getByRole('combobox',{name:'Sistema del implante 14'}),selConexion=grupo.getByRole('combobox',{name:'Conexión del implante 14'});
  assert.equal(await selConexion.isDisabled(),true,'la conexión espera al sistema');
  await grupo.locator('[data-capture-id="captura.alta-implante-captura.accion-sistema"]').click();
  await grupo.locator('[data-capture-id="captura.alta-implante-captura.campo-nombre"]').fill(sistema);
  await grupo.locator('[data-capture-id="captura.alta-implante-captura.accion-guardar-sistema"]').click();
  await selSistema.locator(`option:has-text("${sistema}")`).waitFor({state:'attached'});
  assert.equal(await selSistema.evaluate(x=>x.selectedOptions[0]?.textContent),sistema);
  assert.equal(await selConexion.isDisabled(),false,'la conexión se habilita con el sistema');
  await grupo.locator('[data-capture-id="captura.alta-implante-captura.accion-conexion"]').click();
  await grupo.locator('[data-capture-id="captura.alta-implante-captura.campo-nombre"]').fill(conexion);
  await grupo.locator('[data-capture-id="captura.alta-implante-captura.accion-guardar-conexion"]').click();
  await selConexion.locator(`option:has-text("${conexion}")`).waitFor({state:'attached'});
  assert.equal(await selConexion.evaluate(x=>x.selectedOptions[0]?.textContent),conexion);
  const filas=(await db.query("SELECT catalog_key,code,label,attributes FROM tech_catalog_items WHERE laboratory_id=$1 AND label=ANY($2)",[LAB_ID,[sistema,conexion]])).rows;
  assert.equal(filas.length,2);
  const fs=filas.find(f=>f.label===sistema),fc=filas.find(f=>f.label===conexion);
  assert.equal(fs.catalog_key,'implante_sistemas');assert.equal(fc.catalog_key,'implante_conexiones');assert.equal(fc.attributes.sistema,fs.code);
  const resp=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/v1/captura/ordenes/alta-directa').catch(()=>null);
  await page.getByTestId('captura-alta-directa-registrar').click();
  const rr=await resp;if(!rr||rr.status()!==201){await page.screenshot({path:'/private/tmp/captura-respuestas/s2b-e2e.png',fullPage:true});assert.fail(`alta ${rr?.status()} ${rr?await rr.text():(await page.locator('[role=alert]').allTextContents()).join(' | ')}`);}
  await page.getByRole('region',{name:'Confirmación de alta'}).waitFor();
  const id=(await db.query('SELECT order_id FROM order_header_versions WHERE laboratory_id=$1 AND patient_reference=$2',[LAB_ID,`Paciente R9 SINTÉTICO ${item.slice(0,6)}`])).rows[0].order_id;
  const dientes=(await db.query("SELECT tooth,state,implant_system_catalog,implant_system_code,implant_connection_catalog,implant_connection_code FROM order_tooth_states WHERE laboratory_id=$1 AND order_id=$2 ORDER BY tooth",[LAB_ID,id])).rows;
  assert.deepEqual(dientes,[{tooth:14,state:'implante',implant_system_catalog:'implante_sistemas',implant_system_code:fs.code,implant_connection_catalog:'implante_conexiones',implant_connection_code:fc.code}]);
  assert.deepEqual(errors,[]);
 }finally{await browser?.close();await db.end();}
});
