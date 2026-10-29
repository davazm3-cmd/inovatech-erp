// Navegador real: solo base y puertos desechables del arnés ERP.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import pg from 'pg';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';

const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??''))throw Error('Exige base y web propios del arnés ERP.');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`;

test('CA-049–054/224: selección y resultados deducidos de puente y removible en navegador',{timeout:120000},async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig())),corona=randomUUID(),puente=randomUUID(),removible=randomUUID();
 try{
  const c=await db.connect();
  try{await c.query('BEGIN');
   for(const [item,name,category,charge,roles] of [
    [corona,'Corona UX SINTÉTICA','fija','pieza',[['unidad',true,false,false]]],
    [puente,'Puente UX SINTÉTICO','fija','unidad_puente',[['pilar_puente',true,false,false],['pontico',true,true,false]]],
    [removible,'Removible UX SINTÉTICO','removible','celda',[['diente_repuesto',false,true,false],['pilar_removible',true,false,false]]]
   ]){
    await c.query('INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,$3)',[LAB_ID,item,category]);
    await c.query(`INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days,odontogram_symbol,odontogram_color)
      VALUES($1,$2,1,$3,'pieza','sin-detalles-v1',true,true,'principal',$4,$5,'incluye_material','definitiva',0,'■','#123456')`,[LAB_ID,item,name,name.toLowerCase().replaceAll(' ','-'),charge]);
    for(const [role,normal,absent,implant] of roles)await c.query('INSERT INTO catalog_item_version_roles(laboratory_id,item_id,version,role,admits_normal,admits_ausente,admits_implante)VALUES($1,$2,1,$3,$4,$5,$6)',[LAB_ID,item,role,normal,absent,implant]);
   }
   await c.query('COMMIT');
  }catch(error){await c.query('ROLLBACK');throw error;}finally{c.release();}
  const capture=(await db.query("SELECT oc.id,cp.customer_id FROM order_contexts oc JOIN customer_profiles cp ON cp.laboratory_id=oc.laboratory_id WHERE oc.laboratory_id=$1 AND oc.user_id='a0000000-0000-4000-8000-000000000009' AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND cp.code='CLN-001' LIMIT 1",[LAB_ID])).rows[0];assert.ok(capture);
  const browser=await chromium.launch();
  try{
   const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.goto(`${base}/captura/ordenes`);await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
   await page.waitForURL(u=>u.port===String(env.ERP_OIDC_PORT));await page.fill('#username','recepcion');await page.fill('#password','Sintetico-local-123!');await page.click('#kc-login');await page.waitForURL(u=>u.toString().startsWith(base));
   const context=page.getByRole('combobox',{name:/Contexto de captura/});await context.waitFor();await context.selectOption(capture.id);
   await page.getByRole('combobox',{name:/Cliente responsable/}).selectOption(capture.customer_id);
   await page.getByRole('radiogroup',{name:'Tipo',exact:true}).getByRole('radio',{name:'Fija',exact:true}).check();
   await page.getByRole('combobox',{name:/Concepto principal/}).selectOption(corona);
   const odont=page.getByRole('region',{name:'Odontograma de captura'});
   await odont.getByRole('group',{name:'Dentición'}).getByRole('button',{name:'Adulta',exact:true}).click();
   const tooth=n=>odont.getByRole('button',{name:new RegExp(`^Diente ${n},`)});
   await odont.getByRole('group',{name:'Estado de la boca'}).getByRole('button',{name:'Ausente',exact:true}).click();await tooth(13).click();
   assert.match(await tooth(13).getAttribute('aria-label'),/ausente/);
   await odont.getByRole('group',{name:'Acción en el trabajo'}).getByRole('button',{name:'Seleccionar varios',exact:true}).click();await odont.getByRole('combobox',{name:'Papel al seleccionar'}).selectOption('unidad');
   await tooth(14).click();await tooth(16).click({modifiers:['Shift']});await tooth(13).click();
   for(const n of [13,14,15,16])assert.equal(await tooth(n).getAttribute('aria-pressed'),'true',`Shift incluye ${n}`);
   await tooth(16).click();await odont.getByRole('button',{name:'Aplicar a la selección'}).click();
   await odont.getByText(/Se aplicó «[^»]+» a 2 de 3 dientes/).waitFor();await odont.getByText(/No se aplicó a: 13: El diente está ausente\./).waitFor();
   assert.match(await tooth(14).getAttribute('aria-label'),/en línea activa/);assert.match(await tooth(15).getAttribute('aria-label'),/en línea activa/);
   await odont.getByRole('button',{name:'Deshacer acción del editor'}).click();assert.doesNotMatch(await tooth(14).getAttribute('aria-label'),/en línea activa/);

   // Arrastre real con el botón principal: la selección aún no escribe en la línea.
   await tooth(22).evaluate(e=>e.scrollIntoView({block:'center'}));
   const start=await tooth(21).boundingBox(),end=await tooth(23).boundingBox();assert.ok(start&&end);
   await page.mouse.move(start.x+start.width/2,start.y+start.height/2);await page.mouse.down();await page.mouse.move(end.x+end.width/2,end.y+end.height/2,{steps:18});await page.mouse.up();
   for(const n of [21,22,23])assert.equal(await tooth(n).getAttribute('aria-pressed'),'true',`arrastre incluye ${n}`);
   await odont.getByRole('button',{name:'Borrar selección'}).last().click();
   await odont.getByRole('button',{name:'Arcada superior',exact:true}).click();assert.equal(await tooth(14).getAttribute('aria-pressed'),'true');
   await odont.getByRole('button',{name:'Borrar selección'}).last().click();await odont.getByRole('button',{name:'Todos',exact:true}).click();assert.equal(await tooth(41).getAttribute('aria-pressed'),'true');
   await odont.getByRole('button',{name:'Borrar selección'}).last().click();

   // CA-053: cuadrante 1 = 11 a 18; quitar uno con clic. CA-052: 13 a 33 no salta de arcada.
   await odont.getByRole('button',{name:'Cuadrante 1',exact:true}).click();for(const n of [11,12,18])assert.equal(await tooth(n).getAttribute('aria-pressed'),'true');assert.equal(await tooth(21).getAttribute('aria-pressed'),'false');
   await tooth(18).click();assert.equal(await tooth(18).getAttribute('aria-pressed'),'false');
   await odont.getByRole('button',{name:'Borrar selección'}).last().click();
   // Arcada completa (maqueta, 2026-10-28): «Arcada inferior» = 31 a 48, sin tocar la superior.
   await odont.getByRole('button',{name:'Arcada inferior',exact:true}).click();for(const n of [31,38,41,48])assert.equal(await tooth(n).getAttribute('aria-pressed'),'true');assert.equal(await tooth(11).getAttribute('aria-pressed'),'false');
   await odont.getByRole('button',{name:'Borrar selección'}).last().click();
   await tooth(13).click();await tooth(33).click({modifiers:['Shift']});assert.equal(await tooth(33).getAttribute('aria-pressed'),'false');assert.equal(await tooth(13).getAttribute('aria-pressed'),'true');assert.equal(await tooth(22).getAttribute('aria-pressed'),'false','13 a 33 no cruza de arcada');
   await odont.getByRole('button',{name:'Borrar selección'}).last().click();

   await tooth(14).click();await odont.getByRole('button',{name:'Aplicar a la selección'}).click();
   await tooth(15).click();await tooth(16).click();await tooth(13).click();
   await odont.getByRole('combobox',{name:'Copiar desde diente'}).selectOption('14');await odont.getByRole('button',{name:'Copiar a la selección'}).click();
   await odont.getByText(/Se aplicó «[^»]+» a 2 de 3 dientes/).waitFor();assert.match(await tooth(16).getAttribute('aria-label'),/en línea activa/);
   const abrirDiente=n=>odont.locator(`.captura-linea-dientes li[data-capture-instance="${n}"] summary`).click();
   await abrirDiente(14);await odont.getByRole('button',{name:'Quitar diente 14 de esta línea'}).click();const warning=odont.getByRole('alertdialog',{name:'Confirmar cambio del odontograma'});
   await warning.getByText(/Se quitará el diente 14/).waitFor();await warning.getByRole('button',{name:'Conservar datos'}).click();assert.match(await tooth(14).getAttribute('aria-label'),/en línea activa/);
   await odont.getByRole('button',{name:'Quitar todos los dientes'}).click();await warning.getByText(/Se quitarán 3 dientes/).waitFor();await warning.getByRole('button',{name:'Confirmar y continuar'}).click();assert.doesNotMatch(await tooth(14).getAttribute('aria-label'),/en línea activa/);
   await odont.getByRole('button',{name:'Deshacer acción del editor'}).click();assert.match(await tooth(14).getAttribute('aria-label'),/en línea activa/);
   // David (2026-10-18): en «Marcar», cuadrante y rango marcan directo en el trabajo activo; «Borrar selección» quita sus dientes.
   await odont.getByRole('group',{name:'Acción en el trabajo'}).getByRole('button',{name:'Marcar en el trabajo',exact:true}).click();
   await odont.getByRole('button',{name:'Cuadrante 2',exact:true}).click();for(const n of [21,24,28])assert.match(await tooth(n).getAttribute('aria-label'),/en línea activa/,`cuadrante 2 marca ${n}`);
   await odont.getByRole('combobox',{name:'Desde',exact:true}).selectOption('31');await odont.getByRole('combobox',{name:'Hasta',exact:true}).selectOption('33');
   for(const n of [31,32,33])assert.match(await tooth(n).getAttribute('aria-label'),/en línea activa/,`rango marca ${n}`);
   await odont.getByRole('button',{name:'Borrar selección'}).last().click();await odont.getByText(/Se quitaron 14 dientes/).waitFor();assert.equal(await warning.count(),0,'sin confirmación');
   for(const n of [14,21,33])assert.doesNotMatch(await tooth(n).getAttribute('aria-label'),/en línea activa/);
   await odont.getByRole('button',{name:'Deshacer acción del editor'}).click();assert.match(await tooth(21).getAttribute('aria-label'),/en línea activa/);

   page.once('dialog',dialog=>dialog.accept());await page.getByRole('combobox',{name:/Concepto principal/}).selectOption(puente);
   await odont.getByRole('group',{name:'Estado de la boca'}).getByRole('button',{name:'Ausente',exact:true}).click();await tooth(15).click();await odont.getByRole('group',{name:'Acción en el trabajo'}).getByRole('button',{name:'Seleccionar varios',exact:true}).click();
   await odont.getByRole('combobox',{name:'Papel al seleccionar'}).selectOption('');await tooth(14).click();await tooth(15).click();await tooth(16).click();await odont.getByRole('button',{name:'Aplicar a la selección'}).click();
   await abrirDiente(14);await abrirDiente(15);assert.equal(await odont.getByRole('combobox',{name:'Papel del diente 14'}).inputValue(),'pilar_puente');assert.equal(await odont.getByRole('combobox',{name:'Papel del diente 15'}).inputValue(),'pontico');
   await odont.getByRole('button',{name:'Proponer conectores entre vecinos'}).click();await odont.getByRole('button',{name:'Confirmar conectores propuestos'}).click();
   const drawing=odont.getByRole('img',{name:/Puente con dientes/});await drawing.waitFor();assert.equal(await drawing.locator('line').count(),2);assert.match(await drawing.getAttribute('aria-label'),/conectores/);
   assert.match(await odont.locator('[data-capture-id="captura.odontograma-captura.mensaje-16"]').textContent(),/Orden de boca: 16–15–14/);
   assert.equal(await odont.getByRole('textbox',{name:/Orden de boca/}).count(),0,'el orden deducido no se teclea');
   const type=page.getByRole('radiogroup',{name:'Tipo',exact:true}),tipo=v=>type.getByRole('radio',{name:{fija:'Fija',removible:'Removible'}[v],exact:true}),tipoActual=async()=>(await type.getByRole('radio',{checked:true}).getAttribute('value'));
   page.once('dialog',async dialog=>{assert.match(dialog.message(),/el concepto principal/);assert.match(dialog.message(),/3 diente\(s\), 2 papel\(es\) de diente/);assert.match(dialog.message(),/podrá deshacerlo antes de guardar/);await dialog.dismiss();});
   await tipo('removible').click();assert.equal(await tipoActual(),'fija');assert.match(await tooth(14).getAttribute('aria-label'),/en línea activa/);
   page.once('dialog',async dialog=>{assert.match(dialog.message(),/podrá deshacerlo antes de guardar/);await dialog.accept();});
   await tipo('removible').click();assert.equal(await tipoActual(),'removible');assert.doesNotMatch(await tooth(14).getAttribute('aria-label'),/en línea activa/);
   await page.getByRole('button',{name:'Volver a Fija'}).click();assert.equal(await tipoActual(),'fija');assert.match(await tooth(14).getAttribute('aria-label'),/en línea activa/);
   page.once('dialog',dialog=>dialog.accept());await tipo('removible').click();await page.getByRole('combobox',{name:/Concepto principal/}).selectOption(removible);
   await odont.getByRole('group',{name:'Estado de la boca'}).getByRole('button',{name:'Ausente',exact:true}).click();await tooth(16).click();await tooth(17).click();
   await odont.getByRole('group',{name:'Acción en el trabajo'}).getByRole('button',{name:'Seleccionar varios',exact:true}).click();await odont.getByRole('combobox',{name:'Papel al seleccionar'}).selectOption('diente_repuesto');await tooth(16).click();await tooth(17).click();await odont.getByRole('button',{name:'Aplicar a la selección'}).click();
   const deduced=odont.locator('[data-capture-id="captura.odontograma-captura.mensaje-18"]');assert.match(await deduced.textContent(),/Deducido de dientes repuestos, ganchos y diseño bilateral: superior · unilateral · 2 piezas repuestas/);
   assert.equal(await odont.getByRole('textbox',{name:/Deducido|Extensión|Piezas repuestas/}).count(),0,'arcada, extensión y piezas se muestran sin campo de resultado');
   await odont.getByRole('combobox',{name:'Papel al seleccionar'}).selectOption('pilar_removible');await tooth(18).click();await odont.getByRole('button',{name:'Aplicar a la selección'}).click();assert.match(await deduced.textContent(),/2 piezas repuestas · 1 gancho/,'el gancho tiene su propia cantidad y no suma una pieza');
   await odont.getByRole('checkbox',{name:'Diseño bilateral'}).check();assert.match(await deduced.textContent(),/superior · bilateral · 2 piezas repuestas/);
   await abrirDiente(17);await odont.getByRole('button',{name:'Quitar diente 17 de esta línea'}).click();await odont.getByRole('alertdialog',{name:'Confirmar cambio del odontograma'}).getByRole('button',{name:'Confirmar y continuar'}).click();assert.match(await deduced.textContent(),/superior · bilateral · 1 pieza repuesta/);
   assert.deepEqual(errors,[]);
  }finally{await browser.close();}
 }finally{await db.end();}
});
