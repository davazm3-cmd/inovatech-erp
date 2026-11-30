import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {owner,sesion,nuevaApp,cliente,config,capturarOrden} from '../apps/api/test-erp/helpers.js';
import {exigirBaseDePrueba} from '../dev/erp/volumen/comun.mjs';
import {BUSCAR_ORDENES} from './_produccion.mjs';
if(!/^302[1-9]$/.test(process.env.ERP_WEB_PORT ?? ''))throw new Error('Solo web del arnés aislado');
const BASE=`http://127.0.0.1:${process.env.ERP_WEB_PORT}`;
let browser,oldFolio;const folios=[];
before(async()=>{
 await exigirBaseDePrueba(owner,config.db.database);const app=await nuevaApp();
 try{
  const http=cliente(app),recepcion=await sesion('recepcion');let old;
  for(let i=0;i<53;i++){
   const o=await capturarOrden(http,recepcion,{patient:'Orden multipágina · SINTÉTICO'});
   const row=(await owner.query('SELECT folio FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,o.orderId])).rows[0];
   folios.push(row.folio);if(!old){old=o.orderId;oldFolio=row.folio;}
  }
  const c=await owner.connect();
  try{await c.query('BEGIN');await c.query('SET LOCAL session_replication_role=replica');
   await c.query("UPDATE orders SET submitted_at=now()-interval '400 days' WHERE laboratory_id=$1 AND id=$2",[config.labId,old]);await c.query('COMMIT');
  }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 }finally{await app.close();}
 browser=await chromium.launch();
});
after(async()=>{await browser?.close();await owner.end();});
test('Órdenes: 53 filas, pendiente de 400 días en segunda página, búsqueda y recarga',async()=>{
 const context=await browser.newContext({locale:'es-MX',timezoneId:'America/Mexico_City'}),page=await context.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(String(e)));
 try{
  await page.goto(BASE);await page.getByRole('button',{name:'Iniciar sesión'}).click();
  await page.waitForURL(u=>new URL(u).port===String(process.env.ERP_OIDC_PORT));
  await page.fill('#username','admin-lab');await page.fill('#password','Sintetico-local-123!');await page.click('#kc-login');
  await page.waitForURL(u=>u.toString().startsWith(BASE));await page.waitForSelector('[data-testid="aviso-entorno"]');
  await page.goto(`${BASE}/?modulo=ordenes&pestana=listado`);
  const search=page.getByPlaceholder(BUSCAR_ORDENES);await search.fill('Orden multipágina');
  const pager=page.getByLabel('Paginación de órdenes');await pager.getByText(/Página 1 · 50 de 53/).waitFor();
  const rows=page.locator('table tbody tr');
  const first=await rows.allTextContents();assert.equal(first.length,50);
  await pager.getByRole('button',{name:'Siguiente',exact:true}).click();await pager.getByText(/Página 2 · 3 de 53/).waitFor();
  const second=await rows.allTextContents();assert.equal(second.length,3);assert.ok(second.some(s=>s.includes(oldFolio)));
  const actual=[...first,...second].map(s=>folios.find(f=>s.includes(f)));
  assert.equal(new Set(actual).size,53);assert.ok(actual.every(Boolean));
  await search.fill(oldFolio);await pager.getByText(/Página 1 · 1 de 1/).waitFor();assert.ok((await rows.innerText()).includes(oldFolio));
  await page.reload();await search.fill(oldFolio);await pager.getByText(/Página 1 · 1 de 1/).waitFor();
  assert.ok((await rows.innerText()).includes(oldFolio));assert.deepEqual(errors,[]);
 }finally{await context.close();}
});
