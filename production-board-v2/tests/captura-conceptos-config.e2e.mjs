import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import pg from 'pg';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';

import {abrirModulo} from './_modulos.mjs';
// Configuración › Catálogos técnicos › Conceptos de captura (David, 2026-10-18): Administración da de alta un concepto en dos
// pasos (decisión de David, 2026-10-21, R-62): nombre, tipo, unidad y precio; después el resto en el editor completo. La lista
// lo marca «Listo para capturar» y una edición guarda la versión 3 sin perder campos.
const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??'')||!env.ERP_OIDC_PORT)
 throw new Error('Exige base y web propias del arnés.');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`;

test('Conceptos de captura: alta en dos pasos, estado en la lista y nueva versión al editar',{timeout:180000},async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig())),nombre=`Corona de pantalla SINTÉTICA ${randomUUID().slice(0,6)}`;let browser;
 try{
  browser=await chromium.launch();const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'/');await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
  await page.waitForURL(u=>u.port===String(env.ERP_OIDC_PORT));await page.fill('#username','admin-lab');
  await page.fill('#password','Sintetico-local-123!');await page.click('#kc-login');await page.waitForURL(u=>u.toString().startsWith(base));
  await abrirModulo(page,'Configuración');
  await page.getByRole('navigation',{name:'Categorías de configuración'}).getByRole('button',{name:'Catálogos técnicos'}).click();
  const zona=page.getByTestId('conceptos-captura');await zona.waitFor();
  assert.match(await page.getByTestId('aviso-datos-conceptos-captura').innerText(),/Nada viene precargado/);

  // Paso 1 (decisión de David, 2026-10-21, R-62): nombre, tipo, unidad de cobro y precio; el concepto nace deshabilitado.
  await zona.getByRole('button',{name:'Nuevo concepto'}).click();
  await zona.getByText('Nuevo concepto · paso 1 de 2').waitFor();
  await zona.getByRole('button',{name:'Dar de alta y seguir'}).click();
  await zona.getByText('Explica el alta en 1 a 500 caracteres.').waitFor();
  await zona.getByLabel('Nombre',{exact:true}).fill(nombre);
  await zona.getByLabel('Unidad de cobro',{exact:true}).selectOption('pieza');
  await zona.getByLabel('Precio · Lista general · EJEMPLO').fill('1,250');
  await zona.getByLabel('Motivo del alta').fill('Alta corta desde la pantalla de conceptos');
  await zona.getByRole('button',{name:'Dar de alta y seguir'}).click();
  await zona.getByText(/sin signos ni separadores/).waitFor();
  await zona.getByLabel('Precio · Lista general · EJEMPLO').fill('1250.50');
  await zona.getByRole('button',{name:'Dar de alta y seguir'}).click();

  // Paso 2: el editor completo abre la versión 1, deshabilitada, con el aviso de que el resto no viene precargado.
  await zona.getByText(`${nombre} · versión 1`).waitFor();
  assert.match(await zona.innerText(),/Paso 2 de 2: .* Completa el resto aquí; nada viene precargado\./);
  const id=(await db.query('SELECT v.item_id FROM catalog_item_versions v WHERE v.laboratory_id=$1 AND v.display_name=$2',[LAB_ID,nombre])).rows[0]?.item_id;
  assert.ok(id,'el concepto quedó en la base');
  const v1=(await db.query(`SELECT v.enabled,v.charge_unit,i.category,v.concept_class FROM catalog_items i JOIN catalog_item_versions v
    ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version) WHERE i.laboratory_id=$1 AND i.id=$2`,[LAB_ID,id])).rows[0];
  assert.deepEqual(v1,{enabled:false,charge_unit:'pieza',category:'fija',concept_class:null});
  const precio=(await db.query(`SELECT p.price::text FROM price_list_items p JOIN price_lists l ON (l.laboratory_id,l.id)=(p.laboratory_id,p.price_list_id)
    WHERE p.laboratory_id=$1 AND p.catalog_item_id=$2 AND l.code='GENERAL'`,[LAB_ID,id])).rows;
  assert.deepEqual(precio.map(r=>r.price),['1250.50'],'solo la lista llenada recibe precio');
  assert.equal(Number((await db.query('SELECT count(*) FROM price_list_items WHERE laboratory_id=$1 AND catalog_item_id=$2',[LAB_ID,id])).rows[0].count),1);

  const guardar=zona.getByRole('button',{name:'Guardar nueva versión'});
  await zona.getByLabel('Clase',{exact:true}).selectOption('principal');
  await zona.getByLabel('Material',{exact:true}).selectOption('pide_material');
  await zona.getByLabel('Restauración',{exact:true}).selectOption('definitiva');
  await zona.getByLabel('Días hábiles de fabricación').fill('5');
  await zona.getByLabel('Pieza individual: admits_normal').check();
  await zona.getByLabel(/^Habilitado/).check();
  await zona.getByText('Listo para capturar.').waitFor();
  await zona.getByLabel('Motivo del cambio').fill('Completar el concepto');
  await guardar.click();

  const fila=zona.getByRole('row').filter({hasText:nombre});await fila.waitFor();
  assert.match(await fila.innerText(),/Listo para capturar/);assert.match(await fila.innerText(),/versión 2/);

  await fila.getByRole('button',{name:'Editar'}).click();
  await zona.getByLabel('Días hábiles de fabricación').fill('7');
  await zona.getByLabel('Motivo del cambio').fill('Ajuste de días');
  await zona.getByRole('button',{name:'Guardar nueva versión'}).click();
  await zona.getByRole('row').filter({hasText:nombre}).filter({hasText:'versión 3'}).waitFor();
  const v=(await db.query(`SELECT v.business_days,v.charge_unit,v.material_mode,(SELECT count(*)::int FROM catalog_item_version_roles r
    WHERE (r.laboratory_id,r.item_id,r.version)=(v.laboratory_id,v.item_id,v.version)) AS roles FROM catalog_items i JOIN catalog_item_versions v
    ON (v.laboratory_id,v.item_id,v.version)=(i.laboratory_id,i.id,i.current_version) WHERE i.laboratory_id=$1 AND i.id=$2`,[LAB_ID,id])).rows[0];
  assert.deepEqual(v,{business_days:7,charge_unit:'pieza',material_mode:'pide_material',roles:1});
  assert.deepEqual(errors,[]);
 }finally{await browser?.close();await db.end();}
});
