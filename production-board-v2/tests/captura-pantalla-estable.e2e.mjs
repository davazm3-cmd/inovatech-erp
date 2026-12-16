import {mediosActuales} from './captura-medios-e2e.mjs';
import test from 'node:test';
import {dentistaDeCliente,elegirDentista} from './_selector-dentista.mjs';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import pg from 'pg';
import {instalarCalendarioSintetico} from '../apps/api/test-erp/captura-configuracion-fixture.js';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';

const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??'')||!env.ERP_OIDC_PORT)throw Error('Pantalla estable exige base, web y OIDC desechables del arnés.');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`;
const ADMIN='a0000000-0000-4000-8000-000000000001';

test('Pantalla de nueva orden estable (David, 2026-12-08): nada se mueve al elegir doctor ni al marcar piezas, la cotización no muestra cifras viejas ni recalcula por campos sin precio',{timeout:180000},async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig()));let browser,restaurar=null; // sucursal y asignación que la prueba crea en la clínica de la semilla
 try{
  await instalarCalendarioSintetico(db,LAB_ID,ADMIN);
  const c=await db.connect();let customer,dentist,context,items=[],list;const sucursal=randomUUID();
  try{await c.query('BEGIN');
   ({customer_id:customer,dentist_id:dentist}=(await c.query("SELECT cd.customer_id,cd.dentist_id FROM customer_dentists cd JOIN customer_profiles cp USING(laboratory_id,customer_id) WHERE cd.laboratory_id=$1 AND cd.active AND cp.code='CLN-001' ORDER BY cd.dentist_id LIMIT 1",[LAB_ID])).rows[0]);
   context=randomUUID();const previo=(await c.query("SELECT id FROM order_contexts WHERE laboratory_id=$1 AND user_id=$2 AND kind='lab_staff' AND customer_id IS NULL AND capture_duty='reception'",[LAB_ID,ADMIN])).rows[0];
   if(previo)context=previo.id;else await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',NULL,'reception')",[LAB_ID,context,ADMIN]);
   for(const permission of ['orders.read','orders.create','orders.economy.read'])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)ON CONFLICT DO NOTHING',[LAB_ID,context,permission]);
   const route=(await c.query("SELECT r.id,r.line_id FROM production_routes r JOIN route_versions v ON(v.laboratory_id,v.route_id)=(r.laboratory_id,r.id) JOIN route_nodes n ON(n.laboratory_id,n.route_id,n.version)=(v.laboratory_id,v.route_id,v.version) JOIN stations s ON(s.laboratory_id,s.id)=(n.laboratory_id,n.station_id) WHERE r.laboratory_id=$1 AND r.active AND v.status='publicada' AND s.active ORDER BY r.id,n.ordinal LIMIT 1",[LAB_ID])).rows[0];assert.ok(route);
   list=(await c.query('SELECT coalesce(price_list_id,(SELECT id FROM price_lists WHERE laboratory_id=$1 AND is_default AND active LIMIT 1)) id FROM customer_profiles WHERE laboratory_id=$1 AND customer_id=$2',[LAB_ID,customer])).rows[0].id;
   const op=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','ESTABLE-BROWSER-SINTETICO')",[LAB_ID,ADMIN,op]);
   for(const [scope,patch] of [['comercial.precios',{redondeo:'ninguno',mostrar_iva_incluido:false}],['ordenes.duplicados',{valor:24,unidad:'horas'}],['finanzas.credito',{bloquear_con_vencido:false,dias_credito_default:30}],['clientes.estados',{activo:{bloquea_aprobacion:false,descripcion:'Estado SINTÉTICO'}}]]){
    const prior=(await c.query('SELECT v.payload FROM settings_current s JOIN settings_versions v ON(v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision) WHERE s.laboratory_id=$1 AND s.scope=$2',[LAB_ID,scope])).rows[0]?.payload??{};
    const revision=(await c.query('SELECT coalesce(max(revision),0)+1 AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[LAB_ID,scope])).rows[0].revision;
    await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[LAB_ID,scope,revision,{...prior,...patch},ADMIN,op,'Configuración navegador ESTABLE SINTÉTICA']);
    await c.query('INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,$2,$3) ON CONFLICT(laboratory_id,scope) DO UPDATE SET revision=excluded.revision',[LAB_ID,scope,revision]);
   }
   const revision=(await c.query('SELECT coalesce(max(config_revision),0)+1 rev FROM incorporation_config_versions WHERE laboratory_id=$1',[LAB_ID])).rows[0].rev;
   await c.query("INSERT INTO incorporation_config_versions(laboratory_id,config_revision,mode,reason)VALUES($1,$2,'por_trabajos','ESTABLE navegador SINTÉTICO')",[LAB_ID,revision]);
   await c.query('INSERT INTO incorporation_config(laboratory_id,config_revision)VALUES($1,$2) ON CONFLICT(laboratory_id) DO UPDATE SET config_revision=excluded.config_revision',[LAB_ID,revision]);
   await c.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'motivos_cancelacion','estable-browser','Cancelación navegador estable SINTÉTICA',jsonb_build_object('exige_orden_relacionada',false))",[LAB_ID,randomUUID()]);
   await c.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'elementos_enviados','estable-modelo','Modelo de trabajo estable SINTÉTICO',$3)",[LAB_ID,randomUUID(),JSON.stringify({tipos_trabajo:['fija'],avisar_si_falta_en:[]})]);
   for(let i=0;i<2;i++){const item=randomUUID();items.push(item);await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'fija')",[LAB_ID,item]);
    await c.query("INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)VALUES($1,$2,1,$3,'pieza','sin-detalles-v1',true,true,'principal',$4,'pieza','no_aplica','definitiva',0)",[LAB_ID,item,`Trabajo ESTABLE ${i+1} SINTÉTICO`,`trabajo-estable-${i+1}`]);
    await c.query("INSERT INTO catalog_item_version_roles(laboratory_id,item_id,version,role,admits_normal,admits_ausente,admits_implante)VALUES($1,$2,1,'unidad',true,false,false)",[LAB_ID,item]);
    if(i===0)await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price)VALUES($1,$2,$3,'unico',1400)",[LAB_ID,list,item]);
    await c.query('INSERT INTO catalog_item_routing(laboratory_id,catalog_item_id,line_id,route_id)VALUES($1,$2,$3,$4)',[LAB_ID,item,route.line_id,route.id]);
   }
   // Guía de color Vita con tonos: reproduce el paso 4 con «Guía de color» y «Tono» (David, 2026-12-08).
   const guia=randomUUID(),opGuia=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarGuiaColorCaptura','PANTALLA-ESTABLE-GUIA-SINTETICA')",[LAB_ID,ADMIN,opGuia]);
   await c.query("INSERT INTO capture_color_guide_versions(laboratory_id,guide_id,revision,label,active,actor_id,operation_id,reason)VALUES($1,$2,1,'Vita SINTÉTICA',true,$3,$4,'Guía de ejemplo de la prueba')",[LAB_ID,guia,ADMIN,opGuia]);
   for(const [i,t] of [['a1','A1'],['a2','A2'],['b1','B1']].entries())await c.query('INSERT INTO capture_color_tones(laboratory_id,guide_id,guide_revision,code,label,ordinal)VALUES($1,$2,1,$3,$4,$5)',[LAB_ID,guia,t[0],t[1],i]);
   await c.query('INSERT INTO capture_color_guides(laboratory_id,id,current_revision)VALUES($1,$2,1)',[LAB_ID,guia]);
   await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=ANY($3)",[LAB_ID,ADMIN,[op,opGuia]]);await c.query('COMMIT');
  }catch(error){await c.query('ROLLBACK');throw error;}finally{c.release();}
  browser=await chromium.launch();const page=await browser.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto(`${base}/captura/ordenes`);await page.waitForURL(url=>url.port===String(env.ERP_OIDC_PORT));await page.locator('#username').fill('admin-lab');await page.locator('#password').fill('Sintetico-local-123!');await page.locator('#kc-login').click();await page.waitForURL(url=>url.toString().startsWith(base));
  const S=env.ERP_CAPTURAS_DIR;
  await page.setViewportSize({width:1440,height:1000});
  const peticiones=[];page.on('request',r=>{if(r.method()==='POST'&&new URL(r.url()).pathname==='/api/v1/captura/ordenes/montos-previos')peticiones.push(Date.now());});
  await page.goto(`${base}/captura/ordenes?context=${context}`);
  const opcion=await dentistaDeCliente(db,customer);await page.getByRole('combobox',{name:/Dentista solicitante/}).waitFor();
  const trabajo=page.getByRole('article',{name:'Trabajo 1',exact:true}),boca=trabajo.locator('[aria-label="Odontograma del trabajo 1"]');
  await boca.waitFor();
  const rect=async()=>{const b=await boca.boundingBox();return {x:Math.round(b.x*10)/10,y:Math.round((b.y+await page.evaluate(()=>window.scrollY))*10)/10,w:Math.round(b.width*10)/10,h:Math.round(b.height*10)/10};};
  const quieto=async(antes,etapa)=>{await page.waitForTimeout(400);assert.deepEqual(await rect(),antes,`el odontograma no se mueve: ${etapa}`);};
  if(S)await page.screenshot({path:`${S}/alta-0-inicio.png`,fullPage:true});
  // El primer pintado llega antes que las referencias (el aviso de configuración pendiente depende de ellas): se mide ya cargada la pantalla; lo que prueba la prueba es que ELEGIR doctor no mueve nada.
  await page.waitForLoadState('networkidle');await page.getByText('Cargando referencias autorizadas…').waitFor({state:'detached'});
  const r0=await rect();
  // 1) Elegir doctor: aparecen «Cliente:» y «+ Nuevo dentista»; el odontograma no se mueve.
  // Con respuestas lentas (1,5 s) al recargar las referencias del cliente nada se mueve: ni el aviso «Cargando…» ni los de configuración empujan la pantalla.
  let lento=true;await page.route('**/api/v1/captura/**',async r=>{if(lento&&r.request().method()==='GET'&&!/dentistas/.test(r.request().url()))await new Promise(x=>setTimeout(x,1500));await r.continue();});
  await elegirDentista(page,opcion.nombre,{cliente:opcion.cliente});
  await page.getByText(/^Cliente:/).first().waitFor();
  await quieto(r0,'al elegir el doctor');
  await page.getByText('Cargando referencias autorizadas…').waitFor({state:'detached'});lento=false;
  await quieto(r0,'tras cargar las referencias del cliente');
  // La tarjeta de datos no crece al elegir doctor ni al aparecer la sucursal, y «Prioridad» queda bajo el paciente (columna derecha).
  const tarjeta=page.locator('.captura-simple-datos');
  const alto=async()=>Math.round((await tarjeta.boundingBox()).height);
  const altoDoctor=await alto();
  if(S)await tarjeta.screenshot({path:`${S}/tarjeta-1-doctor.png`});
  const pos=async nombre=>(await page.getByRole('combobox',{name:nombre}).boundingBox()??await page.getByRole('textbox',{name:nombre}).boundingBox());
  const prioridad=await page.getByRole('combobox',{name:'Prioridad de la orden'}).boundingBox(),paciente=await page.getByRole('textbox',{name:/Nombre o referencia del paciente/}).first().boundingBox();
  assert.ok(prioridad.y>paciente.y+paciente.height&&Math.abs(prioridad.x-paciente.x)<2,'Prioridad va debajo del paciente, en su misma columna');
  restaurar={customer,sucursal,dentista:opcion.id,previa:(await db.query('SELECT customer_branch_id FROM customer_dentists WHERE laboratory_id=$1 AND customer_id=$2 AND dentist_id=$3',[LAB_ID,customer,opcion.id])).rows[0]?.customer_branch_id??null};
  await db.query("INSERT INTO customer_branches(laboratory_id,id,customer_id,name,address,phone,email,active,revision)VALUES($1,$2,$3,'Sucursal ESTABLE SINTÉTICA',NULL,NULL,NULL,true,1)",[LAB_ID,sucursal,customer]);
  await db.query('UPDATE customer_dentists SET customer_branch_id=$3 WHERE laboratory_id=$1 AND dentist_id=$2',[LAB_ID,opcion.id,sucursal]);
  await page.goto(`${base}/captura/ordenes?context=${context}`);await boca.waitFor();
  await quieto(r0,'al recargar la pantalla');
  await elegirDentista(page,opcion.nombre,{cliente:opcion.cliente});
  await page.getByText(/^Sucursal del dentista: Sucursal ESTABLE/).waitFor();
  await quieto(r0,'al aparecer la sucursal');
  assert.equal(await alto(),altoDoctor,'la tarjeta no crece al aparecer la sucursal');
  if(S)await tarjeta.screenshot({path:`${S}/tarjeta-2-sucursal.png`});
  await page.getByRole('textbox',{name:/Nombre o referencia del paciente/}).first().fill('Paciente SINTÉTICO '+randomUUID().slice(0,6));
  await trabajo.getByRole('radio',{name:'Fija',exact:true}).check();
  await page.waitForFunction(i=>[...document.querySelectorAll('select')].some(s=>[...s.options].some(o=>o.value===i)),items[0]);
  await trabajo.getByRole('combobox',{name:'Material del trabajo 1'}).selectOption(items[0]);
  const r1=await rect();
  if(S)await page.screenshot({path:`${S}/alta-1-antes-11y21.png`,fullPage:true});
  const total=page.getByTestId('captura-monto-total');
  // 2) Marcar 11: el odontograma no se mueve y el total llega a $1,400.00.
  await boca.getByRole('button',{name:'11',exact:true}).click();
  await quieto(r1,'al marcar 11');
  await page.waitForFunction(()=>/\$1,400\.00/.test(document.querySelector('[data-testid="captura-monto-total"]')?.textContent?.replace(/\s+/g,'')??''),null,{timeout:30000});
  await page.waitForTimeout(800);
  // 3) Marcar 21: nunca se ve el total viejo como vigente; al terminar no queda «Calculando…».
  await page.evaluate(()=>{window.__vistos=[];const barra=document.querySelector('.captura-barra');const leer=()=>window.__vistos.push({t:performance.now(),total:barra.querySelector('[data-testid="captura-monto-total"]')?.textContent?.replace(/\s+/g,'')??'',renglon:[...barra.querySelectorAll('[data-testid="captura-monto-renglon"]')].map(x=>x.textContent.replace(/\s+/g,' ')).join('|'),calculando:/Calculando/.test(barra.textContent),atenuado:Boolean(barra.querySelector('[aria-busy="true"]'))});window.__obs=new MutationObserver(leer);window.__obs.observe(barra,{subtree:true,childList:true,characterData:true,attributes:true});leer();});
  const antesPeticiones=peticiones.length;
  await boca.getByRole('button',{name:'21',exact:true}).click();
  await quieto(r1,'al marcar 21');
  await page.waitForFunction(()=>/\$2,800\.00/.test(document.querySelector('[data-testid="captura-monto-total"]')?.textContent?.replace(/\s+/g,'')??''),null,{timeout:30000});
  await page.waitForTimeout(500);
  const vistos=await page.evaluate(()=>{window.__obs.disconnect();return window.__vistos;});
  const vigentesViejos=vistos.slice(1).filter(v=>(/\$1,400\.00/.test(v.total)||/Cantidad 1/.test(v.renglon))&&!v.calculando&&!v.atenuado);
  assert.deepEqual(vigentesViejos,[],'mientras recalcula no muestra $1,400 / «Cantidad 1» como si fueran vigentes (debe verse atenuado o con marcador)');
  assert.equal(await page.locator('.captura-barra').getByText(/Calculando/).count(),0,'al llegar la respuesta se apaga «Calculando…»');
  assert.match(await page.locator('.captura-barra').getByTestId('captura-monto-renglon').first().innerText().then(t=>t.replace(/\s+/g,' ')),/Cantidad 2/);
  assert.equal(peticiones.length-antesPeticiones,1,'marcar 21 pide una sola vez los montos');
  // 4) Campos que no cambian el precio (instrucciones del trabajo, nota, paciente) no recalculan.
  const antes=peticiones.length;
  await trabajo.getByRole('textbox',{name:/Instrucciones|Indicaciones/}).first().fill('Color A2 en tercio cervical');
  await page.getByRole('textbox',{name:/Nombre o referencia del paciente/}).first().fill('Paciente SINTÉTICO otro nombre');
  await page.waitForTimeout(2200);
  assert.equal(peticiones.length,antes,'color, instrucciones y paciente no recalculan los montos');
  assert.equal(await page.locator('.captura-barra').getByText(/Calculando/).count(),0);
  // Colorímetro con guía y tono: sin hueco entre su último campo y el paso siguiente.
  await trabajo.getByRole('combobox',{name:'Guía de color del trabajo 1'}).selectOption({label:'Vita SINTÉTICA'});
  await trabajo.getByRole('combobox',{name:'Tono del trabajo 1'}).waitFor();
  const medidas=await page.evaluate(()=>{const sec=document.querySelector('section[aria-label="Colorímetro del trabajo 1"]'),sig=sec.nextElementSibling,r=sec.getBoundingClientRect(),n=sig.getBoundingClientRect();
   const hijos=[...sec.querySelectorAll('select,input,p,h4')].filter(e=>e.getBoundingClientRect().height>0),ultimo=Math.max(...hijos.map(e=>e.getBoundingClientRect().bottom));
   return {seccion:r.height,hueco:Math.round(n.top-ultimo),sig:sig.getAttribute('aria-label')};});
  // David, 2026-12-08: guía elegida exige tono; sin tono «Registrar orden» está apagado y la tarjeta dice qué falta.
  const registrarTono=page.getByTestId('captura-alta-directa-registrar');
  assert.equal(await registrarTono.isDisabled(),true,'con guía y sin tono no se puede registrar');
  assert.equal(await page.getByRole('button',{name:'Guardar borrador privado',exact:true}).isDisabled(),true,'con guía y sin tono tampoco se guarda (SPEC §6.3)');
  assert.match(await page.getByRole('region',{name:'Revisa antes de guardar'}).innerText(),/Elige un tono de la guía Vita SINTÉTICA o quita la guía\./);
  // El tono no entra al precio: con guía sin tono el total sigue a la vista y no vuelve el aviso de «Completa la orden».
  await page.waitForTimeout(1500);
  assert.match((await total.innerText()).replace(/\s+/g,''),/\$2,800\.00/,'con guía sin tono el total sigue visible');
  assert.equal(await page.locator('.captura-barra').getByText(/Completa la orden para ver los montos/).count(),0);
  await trabajo.getByRole('combobox',{name:'Tono del trabajo 1'}).selectOption({label:'A2'});
  await page.waitForFunction(()=>!/Elige un tono/.test(document.querySelector('[data-capture-id="captura.captura-orden-page.pantalla-revisa"]')?.textContent??''));
  // R-133: registrar exige algo enviado o un escaneo; el borrador, no. Se dice antes de pulsar el botón.
  assert.match(await page.getByRole('region',{name:'Revisa antes de guardar'}).innerText(),/Marca «Lo que envía el dentista\/clínica» o agrega un escaneo en «Subir archivo»\./);
  assert.equal(await registrarTono.isDisabled(),true,'sin nada enviado no se puede registrar');
  assert.equal(await page.getByRole('button',{name:'Guardar borrador privado',exact:true}).isEnabled(),true);
  assert.ok(medidas.hueco<=30,`entre el último campo del Colorímetro y el paso siguiente solo cabe su separación (${medidas.hueco}px)`);
  if(S)await trabajo.locator('section[aria-label="Colorímetro del trabajo 1"]').screenshot({path:`${S}/colorimetro.png`});
  // Congruencia: lo que exige el servidor apaga el botón y sale en «Revisa antes de guardar»; ya completa, nada pendiente.
  await trabajo.getByRole('region',{name:'Lo que envía el dentista/clínica, trabajo 1'}).getByRole('checkbox').first().check();
  await page.waitForFunction(()=>!document.querySelector('[data-testid="captura-alta-directa-registrar"]')?.disabled);
  const registrar=page.getByTestId('captura-alta-directa-registrar');
  assert.equal(await registrar.isEnabled(),true,'con la orden completa «Registrar orden» está habilitado');
  const faltas=page.getByRole('region',{name:'Revisa antes de guardar'});
  assert.match(await faltas.innerText(),/Nada pendiente/);
  assert.equal(await faltas.locator('.captura-lista-recomendaciones').count(),0);
  if(S)await page.screenshot({path:`${S}/alta-2-despues-11y21.png`,fullPage:true});
  assert.deepEqual(errors,[]);
 }finally{
  if(restaurar){
   await db.query('UPDATE customer_dentists SET customer_branch_id=$4 WHERE laboratory_id=$1 AND customer_id=$2 AND dentist_id=$3',[LAB_ID,restaurar.customer,restaurar.dentista,restaurar.previa]);
   await db.query('UPDATE customer_dentists SET customer_branch_id=NULL WHERE laboratory_id=$1 AND customer_branch_id=$2',[LAB_ID,restaurar.sucursal]);
   await db.query('UPDATE customer_branches SET active=false,revision=revision+1 WHERE laboratory_id=$1 AND id=$2',[LAB_ID,restaurar.sucursal]);
  }
  await browser?.close();await db.end();
 }
});
