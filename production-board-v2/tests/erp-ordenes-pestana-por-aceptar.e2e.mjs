import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';

// David, 2026-12-08: «Órdenes por aceptar debe ir después de Todas y antes de Borradores». La pestaña lista lo mismo que la bandeja de Captura
// (R-164): sin filtro propio; el folio abre la revisión de la orden. «En revisión» sigue donde estaba.
const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??'')||!/^312[1-9]$/.test(env.ERP_API_PORT??'')||!env.ERP_OIDC_PORT)throw Error('Exige arnés aislado con puertos propios.');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`;
const fila=(n)=>({order_id:`00000000-0000-4000-8000-00000000000${n}`,folio:`ORD-9100${n}`,sent_at:'2031-03-01 15:00:00+00',origin_channel:'captura_laboratorio',submitted_by_name:'Recepción SINTÉTICA',
 customer_name:'Clínica SINTÉTICA',dentist_name:'Dra. SINTÉTICA',patient_name:`Paciente SINTÉTICO ${n}`,works_count:1,work_types:[{type:'fija',count:1}],desired_date:'2031-03-20',has_missing:n===2,missing_count:n===2?1:0});

test('Órdenes: pestaña «Por aceptar» entre «Todas» y «Borradores», con lo de la bandeja y el folio hacia la revisión',{timeout:240000},async()=>{
 const browser=await chromium.launch(),errors=[];
 try{
  const page=await browser.newPage();page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(30000);await page.setViewportSize({width:1440,height:900});
  await page.route('**/api/v1/captura/bandeja/por-aceptar*',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({items:[fila(1),fila(2)],next_cursor:'c',total:137})}));
  await page.goto(`${base}/`);await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();await page.waitForURL(u=>u.port===String(env.ERP_OIDC_PORT));
  await page.locator('#username').fill('coordinador');await page.locator('#password').fill('Sintetico-local-123!');await page.locator('#kc-login').click();await page.waitForURL(u=>u.toString().startsWith(base));
  const grupo=page.getByRole('group',{name:'Estado de la orden'});await grupo.waitFor();
  const nombres=(await grupo.getByRole('button').allInnerTexts()).map(t=>t.replace(/\s*\d+\+?\s*$/,'').trim());
  assert.deepEqual(nombres.slice(0,4),['Todas','Por aceptar','Borradores','En revisión'],nombres.join(' | '));
  const pestana=grupo.getByRole('button',{name:/^Por aceptar/});
  await pestana.filter({hasText:'137'}).waitFor(); // el total exacto de la bandeja, no las filas de la primera página
  const dir=process.env.ERP_CAPTURAS_DIR;if(dir)await grupo.screenshot({path:`${dir}/pestanas-ordenes.png`});
  await pestana.click();
  const lista=page.getByTestId('por-aceptar-lista');await lista.waitFor();
  assert.equal(await page.getByTestId('por-aceptar-fila').count(),2);await page.getByText('137 por aceptar').waitFor();
  const r1=page.getByTestId('por-aceptar-fila').filter({hasText:'ORD-91001'});
  await r1.getByText('Paciente SINTÉTICO 1').waitFor();await r1.getByText('Lista para aceptar').waitFor();
  await page.getByTestId('por-aceptar-fila').filter({hasText:'ORD-91002'}).getByText('1 pendiente').waitFor();
  const enlace=new URL(await r1.getByRole('link',{name:'ORD-91001',exact:true}).getAttribute('href'),base);
  assert.equal(enlace.pathname,'/ordenes/00000000-0000-4000-8000-000000000001');assert.ok(enlace.searchParams.get('context'));
  // «En revisión» conserva su sitio y su filtro.
  await grupo.getByRole('button',{name:/^En revisión/}).click();
  await page.waitForFunction(()=>new URL(location.href).searchParams.get('estado')==='en-revision');
  await page.getByTestId('por-aceptar-lista').waitFor({state:'detached'});
  assert.deepEqual(errors,[]);
 }finally{await browser.close();}
});

// Un rol sin `ordenes.revisar` no ve la pestaña, y la dirección con `estado=por-aceptar` cae en «Todas».
test('Órdenes: sin «ordenes.revisar» no aparece «Por aceptar» y ?estado=por-aceptar cae en «Todas»',{timeout:240000},async()=>{
 const browser=await chromium.launch(),errors=[];
 try{
  const page=await browser.newPage();page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(30000);await page.setViewportSize({width:1440,height:900});
  const llamadas=[];page.on('request',r=>{if(r.url().includes('/captura/bandeja/por-aceptar'))llamadas.push(r.url());});
  await page.goto(`${base}/?estado=por-aceptar`);await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();await page.waitForURL(u=>u.port===String(env.ERP_OIDC_PORT));
  await page.locator('#username').fill('finanzas');await page.locator('#password').fill('Sintetico-local-123!');await page.locator('#kc-login').click();await page.waitForURL(u=>u.toString().startsWith(base));
  const grupo=page.getByRole('group',{name:'Estado de la orden'});await grupo.waitFor();
  assert.equal(await grupo.getByRole('button',{name:/^Por aceptar/}).count(),0,'sin permiso de revisión no hay pestaña');
  assert.equal(await grupo.getByRole('button',{name:/^Todas/}).getAttribute('aria-pressed'),'true','la dirección con estado=por-aceptar cae en «Todas»');
  assert.deepEqual(llamadas,[],'sin permiso tampoco se consulta la bandeja');
  assert.deepEqual(errors,[]);
 }finally{await browser.close();}
});
