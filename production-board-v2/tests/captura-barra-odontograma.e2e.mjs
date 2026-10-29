// Navegador real: solo base y puertos desechables del arnés ERP.
// La barra de acciones (fija abajo, o columna derecha en pantallas anchas) no debe tapar el odontograma (la arcada inferior) en pantallas bajas.
import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import pg from 'pg';
import {cargarConfig,ownerDb,LAB_ID} from '../apps/api/src/config.js';

const env=process.env;
if(!/^innovatech_erp_local_test_[a-z0-9_]{1,40}$/.test(env.ERP_DB_NAME??'')||!/^302[1-9]$/.test(env.ERP_WEB_PORT??''))throw Error('Exige base y web propios del arnés ERP.');
const base=`http://127.0.0.1:${env.ERP_WEB_PORT}`;

test('Captura: la barra fija de acciones no tapa el odontograma en pantallas bajas',{timeout:120000},async()=>{
 const db=new pg.Pool(ownerDb(cargarConfig()));
 try{
  const capture=(await db.query("SELECT oc.id,cp.customer_id,(SELECT cd.dentist_id FROM customer_dentists cd WHERE cd.laboratory_id=cp.laboratory_id AND cd.customer_id=cp.customer_id AND cd.active LIMIT 1) AS dentist_id FROM order_contexts oc JOIN customer_profiles cp ON cp.laboratory_id=oc.laboratory_id WHERE oc.laboratory_id=$1 AND oc.user_id='a0000000-0000-4000-8000-000000000009' AND oc.kind='lab_staff' AND oc.capture_duty='reception' AND cp.code='CLN-001' LIMIT 1",[LAB_ID])).rows[0];assert.ok(capture);
  const browser=await chromium.launch();
  try{
   const page=await browser.newPage({viewport:{width:1280,height:720}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.goto(`${base}/captura/ordenes`);await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
   await page.waitForURL(u=>u.port===String(env.ERP_OIDC_PORT));await page.fill('#username','recepcion');await page.fill('#password','Sintetico-local-123!');await page.click('#kc-login');await page.waitForURL(u=>u.toString().startsWith(base));
   const context=page.getByRole('combobox',{name:/Contexto de captura/});await context.waitFor();await context.selectOption(capture.id);
   await page.getByRole('combobox',{name:/Cliente responsable/}).selectOption(capture.customer_id);
   await page.getByRole('radiogroup',{name:'Tipo',exact:true}).getByRole('radio',{name:'Fija',exact:true}).check();
   const odont=page.getByRole('region',{name:'Odontograma de captura'});
   await odont.getByRole('group',{name:'Dentición'}).getByRole('button',{name:'Adulta',exact:true}).click();
   const aside=page.getByRole('complementary',{name:'Odontograma de la orden'}),barra=page.locator('.captura-barra');
   const medir=async etapa=>{for(const [width,height] of [[1280,720],[1440,800],[1366,640]]){
    await page.setViewportSize({width,height});
    // A media página: el odontograma queda pegado arriba y la barra pegada abajo, como al capturar.
    await page.evaluate(()=>{const s=document.scrollingElement;s.scrollTop=Math.floor((s.scrollHeight-s.clientHeight)/2);});
    await page.waitForTimeout(150);
    const a=await aside.boundingBox(),b=await barra.boundingBox();assert.ok(a&&b);
    // En pantallas anchas la barra es la columna derecha (maqueta 2026-10-28): basta con que no se encimen.
    const aparte=(r,q)=>r.y+r.height<=q.y+0.5||r.x+r.width<=q.x+0.5;
    assert.ok(aparte(a,b),`${etapa} ${width}×${height}: el odontograma (${Math.round(a.x)},${Math.round(a.y)} ${Math.round(a.width)}×${Math.round(a.height)}) y la barra (${Math.round(b.x)},${Math.round(b.y)}) se enciman`);
    // El diente más bajo de la arcada inferior se alcanza desplazando el odontograma y queda visible sobre la barra.
    const diente=odont.getByRole('button',{name:/^Diente 41,/});await diente.scrollIntoViewIfNeeded();
    const d=await diente.boundingBox();assert.ok(d);
    assert.ok(aparte(d,b),`${etapa} ${width}×${height}: el diente 41 termina en ${Math.round(d.y+d.height)} y la barra empieza en ${Math.round(b.y)}`);
   }};
   await medir('orden nueva');
   // Borrador guardado: la barra suma «Motivo del cambio» y crece.
   await page.setViewportSize({width:1280,height:720});
   const dentist=page.getByRole('combobox',{name:/Dentista solicitante/});await dentist.locator(`option[value="${capture.dentist_id}"]`).waitFor({state:'attached'});await dentist.selectOption(capture.dentist_id);
   await page.getByRole('textbox',{name:/Nombre o referencia del paciente/}).fill('Barra paciente SINTÉTICO');
   const concepto=page.getByRole('combobox',{name:/Concepto principal/});const valor=await concepto.locator('option:not([value=""])').first().getAttribute('value');await concepto.selectOption(valor);
   await odont.getByRole('button',{name:/^Diente 11,/}).click();
   const guardado=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/v1/captura/ordenes');
   await page.locator('.captura-barra').getByRole('button',{name:'Guardar borrador privado'}).click();assert.equal((await guardado).status(),201);
   await page.locator('.captura-barra').getByRole('button',{name:'Guardar cambios del borrador'}).waitFor();
   await medir('borrador guardado');
   assert.deepEqual(errors,[]);
  }finally{await browser.close();}
 }finally{await db.end();}
});
