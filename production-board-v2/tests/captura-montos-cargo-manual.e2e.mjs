import {mediosActuales} from './captura-medios-e2e.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import pg from 'pg';
import {instalarCalendarioSintetico} from '../apps/api/test-erp/captura-configuracion-fixture.js';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';

const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??'')||!env.ERP_OIDC_PORT)throw Error('M4-MONTOS navegador exige base, web y OIDC desechables del arnés.');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`;
const ADMIN='a0000000-0000-4000-8000-000000000001';

test('M4: el monto de cada rubro se ve al capturar, el cargo manual suma al total y el precio se escribe al aceptar',{timeout:180000},async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig()));let browser;
 try{
  await instalarCalendarioSintetico(db,LAB_ID,ADMIN);
  const c=await db.connect();let customer,dentist,context,items=[],list;
  try{await c.query('BEGIN');
   ({customer_id:customer,dentist_id:dentist}=(await c.query("SELECT cd.customer_id,cd.dentist_id FROM customer_dentists cd JOIN customer_profiles cp USING(laboratory_id,customer_id) WHERE cd.laboratory_id=$1 AND cd.active AND cp.code='CLN-001' ORDER BY cd.dentist_id LIMIT 1",[LAB_ID])).rows[0]);
   context=randomUUID();await c.query("INSERT INTO order_contexts(laboratory_id,id,user_id,kind,customer_id,capture_duty)VALUES($1,$2,$3,'lab_staff',$4,'reception')",[LAB_ID,context,ADMIN,customer]);
   for(const permission of ['orders.read','orders.create','orders.economy.read'])await c.query('INSERT INTO order_context_grants(laboratory_id,context_id,permission)VALUES($1,$2,$3)',[LAB_ID,context,permission]);
   const route=(await c.query("SELECT r.id,r.line_id FROM production_routes r JOIN route_versions v ON(v.laboratory_id,v.route_id)=(r.laboratory_id,r.id) JOIN route_nodes n ON(n.laboratory_id,n.route_id,n.version)=(v.laboratory_id,v.route_id,v.version) JOIN stations s ON(s.laboratory_id,s.id)=(n.laboratory_id,n.station_id) WHERE r.laboratory_id=$1 AND r.active AND v.status='publicada' AND s.active ORDER BY r.id,n.ordinal LIMIT 1",[LAB_ID])).rows[0];assert.ok(route);
   list=(await c.query('SELECT coalesce(price_list_id,(SELECT id FROM price_lists WHERE laboratory_id=$1 AND is_default AND active LIMIT 1)) id FROM customer_profiles WHERE laboratory_id=$1 AND customer_id=$2',[LAB_ID,customer])).rows[0].id;
   const op=randomUUID();await c.query("INSERT INTO operations(laboratory_id,actor_id,operation_id,command,request_hash)VALUES($1,$2,$3,'guardarConfiguracion','M4-MONTOS-BROWSER-SINTETICO')",[LAB_ID,ADMIN,op]);
   for(const [scope,patch] of [['comercial.precios',{redondeo:'ninguno',mostrar_iva_incluido:false}],['ordenes.duplicados',{valor:24,unidad:'horas'}],['finanzas.credito',{bloquear_con_vencido:false,dias_credito_default:30}],['clientes.estados',{activo:{bloquea_aprobacion:false,descripcion:'Estado SINTÉTICO'}}]]){
    const prior=(await c.query('SELECT v.payload FROM settings_current s JOIN settings_versions v ON(v.laboratory_id,v.scope,v.revision)=(s.laboratory_id,s.scope,s.revision) WHERE s.laboratory_id=$1 AND s.scope=$2',[LAB_ID,scope])).rows[0]?.payload??{};
    const revision=(await c.query('SELECT coalesce(max(revision),0)+1 AS revision FROM settings_versions WHERE laboratory_id=$1 AND scope=$2',[LAB_ID,scope])).rows[0].revision;
    await c.query('INSERT INTO settings_versions(laboratory_id,scope,revision,payload,actor_id,operation_id,reason)VALUES($1,$2,$3,$4,$5,$6,$7)',[LAB_ID,scope,revision,{...prior,...patch},ADMIN,op,'Configuración navegador M4-MONTOS SINTÉTICA']);
    await c.query('INSERT INTO settings_current(laboratory_id,scope,revision)VALUES($1,$2,$3) ON CONFLICT(laboratory_id,scope) DO UPDATE SET revision=excluded.revision',[LAB_ID,scope,revision]);
   }
   const revision=(await c.query('SELECT coalesce(max(config_revision),0)+1 rev FROM incorporation_config_versions WHERE laboratory_id=$1',[LAB_ID])).rows[0].rev;
   await c.query("INSERT INTO incorporation_config_versions(laboratory_id,config_revision,mode,reason)VALUES($1,$2,'por_trabajos','M4-MONTOS navegador SINTÉTICO')",[LAB_ID,revision]);
   await c.query('INSERT INTO incorporation_config(laboratory_id,config_revision)VALUES($1,$2) ON CONFLICT(laboratory_id) DO UPDATE SET config_revision=excluded.config_revision',[LAB_ID,revision]);
   await c.query("INSERT INTO tech_catalog_items(laboratory_id,id,catalog_key,code,label,attributes)VALUES($1,$2,'motivos_cancelacion','cierre3-g05-browser','Cancelación navegador SINTÉTICA',jsonb_build_object('exige_orden_relacionada',false))",[LAB_ID,randomUUID()]);
   for(let i=0;i<2;i++){const item=randomUUID();items.push(item);await c.query("INSERT INTO catalog_items(laboratory_id,id,category)VALUES($1,$2,'fija')",[LAB_ID,item]);
    await c.query("INSERT INTO catalog_item_versions(laboratory_id,item_id,version,display_name,unit,details_schema_version,synthetic,enabled,concept_class,search_key,charge_unit,material_mode,restoration_kind,business_days)VALUES($1,$2,1,$3,'pieza','sin-detalles-v1',true,true,'principal',$4,'pieza','no_aplica','definitiva',0)",[LAB_ID,item,`Trabajo M4-MONTOS ${i+1} SINTÉTICO`,`trabajo-cierre3-g05-${i+1}`]);
    await c.query("INSERT INTO catalog_item_version_roles(laboratory_id,item_id,version,role,admits_normal,admits_ausente,admits_implante)VALUES($1,$2,1,'unidad',true,false,false)",[LAB_ID,item]);
    if(i===0)await c.query("INSERT INTO price_list_items(laboratory_id,price_list_id,catalog_item_id,price_key,price)VALUES($1,$2,$3,'unico',100)",[LAB_ID,list,item]);
    await c.query('INSERT INTO catalog_item_routing(laboratory_id,catalog_item_id,line_id,route_id)VALUES($1,$2,$3,$4)',[LAB_ID,item,route.line_id,route.id]);
   }
   await c.query("UPDATE operations SET status='confirmed',http_status=200,result='{}' WHERE laboratory_id=$1 AND actor_id=$2 AND operation_id=$3",[LAB_ID,ADMIN,op]);await c.query('COMMIT');
  }catch(error){await c.query('ROLLBACK');throw error;}finally{c.release();}
  browser=await chromium.launch();const page=await browser.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto(`${base}/captura/ordenes`);await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();await page.waitForURL(url=>url.port===String(env.ERP_OIDC_PORT));await page.locator('#username').fill('admin-lab');await page.locator('#password').fill('Sintetico-local-123!');await page.locator('#kc-login').click();await page.waitForURL(url=>url.toString().startsWith(base));
  const session=await(await page.request.get(`${base}/api/v1/session`)).json(),headers={'X-CSRF-Token':session.csrf_token,'X-Order-Context':context,Origin:base};
  const post=async(path,body)=>{const response=await page.request.post(`${base}/api/v1${path}`,{headers:{...headers,'Idempotency-Key':randomUUID()},data:body});assert.ok(response.ok(),`${response.status()} ${await response.text()}`);return response.json();};
  const work=(item,i)=>({client_work_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',quantity:'1',description:`Trabajo M4-MONTOS ${i+1} SINTÉTICO`,instructions:null,requested_due_date:null,lines:[{line_no:1,line_key:randomUUID(),catalog_item_id:item,catalog_item_version:'1',restoration_kind:'definitiva',arch:'superior',teeth:[{tooth:11+i,role:'unidad'}],connectors:[]}]});
  const crear=async lista=>(await post('/captura/ordenes',{contract_version:'2',context_id:context,customer_id:customer,header:{patient_reference:`Paciente M4-MONTOS SINTÉTICO ${randomUUID()}`,requesting_dentist_id:dentist,dentition:'adulta',received_at:null,requested_due_date:null,instructions:null},sent_items:[],tooth_states:[],works:lista.map(work)})).order_id;
  const dinero=t=>t.replace(/\s+/g,'');
  // 1) Borrador guardado con un rubro de $100: la barra muestra el importe del renglón, el subtotal y el total que calcula el servidor.
  const borrador=await crear([items[0]]);
  await page.goto(`${base}/captura/ordenes/${borrador}?context=${context}`);
  const barra=page.locator('.captura-barra');
  await barra.getByTestId('captura-monto-subtotal').waitFor({timeout:30000});
  assert.equal(dinero(await barra.getByTestId('captura-monto-subtotal').innerText()),'$100.00');
  assert.equal(dinero(await barra.getByTestId('captura-monto-total').innerText()),'$100.00');
  assert.equal(await barra.getByTestId('captura-monto-renglon').count(),1);
  // 2) Cargo manual: único bloque comercial. Sin «Línea de precio», «Operación» ni «Quitar descuento».
  const cot=page.getByRole('region',{name:'Cotización de la orden'}),form=cot.getByRole('form',{name:'Cargo manual'});
  await form.waitFor({timeout:30000});
  for(const ausente of['Línea de precio','Operación'])assert.equal(await cot.getByRole('combobox',{name:ausente}).count(),0);
  assert.equal(await cot.getByRole('button',{name:'Quitar descuento'}).count(),0);assert.equal(await cot.getByRole('form',{name:'Editar ajustes'}).count(),0);
  await form.getByRole('textbox',{name:'Monto del cargo manual'}).fill('300');await form.getByRole('textbox',{name:'Motivo del cargo'}).fill('Flete especial SINTÉTICO');
  const guardado=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===`/api/v1/captura/ordenes/${borrador}/cargo-manual`);
  await form.getByRole('button',{name:'Agregar cargo manual'}).click();assert.equal((await guardado).status(),200);
  await page.waitForFunction(()=>/\$400\.00/.test(document.querySelector('[data-testid="captura-monto-total"]')?.textContent?.replace(/\s+/g,'')??''),null,{timeout:30000});
  // El cargo es de la orden, no de un renglón: el renglón y el subtotal del trabajo siguen en $100 y solo el total lo suma.
  assert.equal(dinero(await barra.getByTestId('captura-monto-subtotal').innerText()),'$100.00');
  assert.equal(dinero(await barra.getByTestId('captura-monto-renglon').first().innerText()).includes('$100.00'),true);
  assert.equal(dinero(await barra.getByTestId('captura-monto-renglon').first().innerText()).includes('$400.00'),false);
  assert.match(await barra.getByTestId('captura-monto-cargos').innerText(),/\$300\.00.*Flete especial SINTÉTICO/);
  await cot.getByText(/Cargos manuales de la orden: \$300\.00/).waitFor({timeout:30000});
  await cot.getByText(/Subtotal: \$100\.00/).waitFor({timeout:30000});
  // Capturas de pantalla para revisión visual (solo si se pide con ERP_CAPTURAS_DIR; no es parte de la verificación).
  if(env.ERP_CAPTURAS_DIR){await page.setViewportSize({width:1440,height:1000});await cot.scrollIntoViewIfNeeded();await cot.screenshot({path:`${env.ERP_CAPTURAS_DIR}/cotizacion-orden.png`});
   const imp=page.getByRole('region',{name:'Impresión clínica'});if(await imp.count()){await imp.scrollIntoViewIfNeeded();await imp.screenshot({path:`${env.ERP_CAPTURAS_DIR}/impresion-orden.png`});}}
  const total=(await db.query('SELECT q.total::text FROM order_admin a JOIN order_quotes q ON(q.laboratory_id,q.order_id,q.quote_revision)=(a.laboratory_id,a.order_id,a.current_quote_revision) WHERE a.laboratory_id=$1 AND a.order_id=$2',[LAB_ID,borrador])).rows[0].total;
  assert.equal(total,'400.00','al guardar, la orden queda con su precio y su cargo manual');
  // 3) Precio al aceptar: el rubro sin precio en la lista se escribe en la revisión; aceptar deja de estar bloqueado.
  const sinPrecio=await crear([items[1]]);
  await post(`/captura/ordenes/${sinPrecio}/escaneos`,{context_id:context,url:'https://example.com/m4-montos-sintetico',replaces_link_id:null});
  const detalle=async()=>{const r=await page.request.get(`${base}/api/v1/captura/ordenes/${sinPrecio}`,{headers});assert.equal(r.status(),200,await r.text());return r.json();};
  await post(`/captura/ordenes/${sinPrecio}/enviar`,{context_id:context,expected_revision:(await detalle()).revision,...(await mediosActuales(page.request,base,headers,sinPrecio))});
  await page.goto(`${base}/captura/ordenes/${sinPrecio}?context=${context}`);
  const review=page.getByRole('region',{name:'Revisión del laboratorio'});
  await review.getByRole('region',{name:'Lo que falta'}).waitFor({timeout:30000});
  assert.ok(await review.locator('[data-missing-code="ACEPTACION_INCOMPLETA"]').count()>0,'sin precio, aceptar está bloqueado');
  await review.getByRole('textbox',{name:/^Precio de /}).fill('250');
  const precio=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===`/api/v1/captura/ordenes/${sinPrecio}/precio-rubro`);
  await review.getByRole('button',{name:'Guardar precio'}).click();assert.equal((await precio).status(),200);
  await page.waitForFunction(()=>document.querySelectorAll('[data-missing-code="ACEPTACION_INCOMPLETA"]').length===0,null,{timeout:30000});
  assert.equal((await db.query("SELECT amount::text FROM capture_order_commercial_entries WHERE laboratory_id=$1 AND order_id=$2 AND kind='precio_rubro'",[LAB_ID,sinPrecio])).rows[0].amount,'250.00');
  assert.equal((await db.query("SELECT count(*)::int n FROM price_list_items WHERE laboratory_id=$1 AND catalog_item_id=$2",[LAB_ID,items[1]])).rows[0].n,0,'la lista de precios no cambia');
  assert.deepEqual(errors,[]);
 }finally{await browser?.close();await db.end();}
});
