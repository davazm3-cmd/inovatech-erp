// Interfaz real y datos sintéticos: ejecutar exclusivamente mediante entorno-prueba.mjs.
import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {owner,config,nuevaApp,cliente,sesion,capturarOrden,aprobarOrden} from '../apps/api/test-erp/helpers.js';
import {exigirBaseDePrueba} from '../dev/erp/volumen/comun.mjs';
import {abrirModulo, abrirVistaInventarios} from './_modulos.mjs';
if(!/^302[1-9]$/.test(process.env.ERP_WEB_PORT??''))throw new Error('Solo web del arnés aislado');
const BASE=`http://127.0.0.1:${process.env.ERP_WEB_PORT}`;
let browser,total;const codes=[];
before(async()=>{
  await exigirBaseDePrueba(owner,config.db.database);
  const app=await nuevaApp();
  try{
    const http=cliente(app),recepcion=await sesion('recepcion'),coordinador=await sesion('coordinador');
    for(let i=0;i<2;i++){
      const order=await capturarOrden(http,recepcion,{patient:'Consumo navegador · SINTÉTICO',
        works:Array.from({length:30},()=>({variant:'Corona de zirconio · EJEMPLO',quantity:'1'}))});
      await aprobarOrden(http,coordinador,order.orderId,{incorporar:true});
      const units=await owner.query('SELECT code FROM production_units WHERE laboratory_id=$1 AND order_id=$2',[config.labId,order.orderId]);
      codes.push(...units.rows.map(x=>x.code));
    }
    assert.equal(codes.length,60);
    const reference=await http.get(await sesion('admin'),'/api/v1/inventario/consumo-up');
    assert.equal(reference.status,200);codes.splice(0,codes.length,...reference.body.items.map(u=>u.code));total=codes.length;
    assert.ok(total>50&&total<=100);
  }finally{await app.close();}
  browser=await chromium.launch();
});
after(async()=>{await browser?.close();await owner.end();});
test('Consumo: páginas completas, búsqueda, corte vencido y recuperación en navegador',async()=>{
  const context=await browser.newContext({locale:'es-MX',timezoneId:'America/Mexico_City'}),page=await context.newPage(),errors=[],requests=[];
  page.on('pageerror',e=>errors.push(String(e)));
  page.on('request',r=>{if(new URL(r.url()).pathname.includes('/inventario/consumo-up'))requests.push(r.url());});
  try{
    await page.goto(BASE);await page.getByRole('button',{name:'Iniciar sesión'}).click();
    await page.waitForURL(u=>new URL(u).port===String(process.env.ERP_OIDC_PORT));
    await page.fill('#username','admin-lab');await page.fill('#password','Sintetico-local-123!');await page.click('#kc-login');
    await page.waitForURL(u=>u.toString().startsWith(BASE));await page.getByTestId('aviso-entorno').waitFor();
    await abrirModulo(page,'Inventarios');await abrirVistaInventarios(page, 'consumo-pu');
    const search=page.getByPlaceholder('Buscar orden o trabajo…');
    const pager=page.getByLabel('Paginación'),rows=page.getByTestId('inv-consumo-up-fila');
    await pager.getByText(`${total} registros · Página 1`,{exact:true}).waitFor();
    const first=await rows.locator('td:first-child > p:first-child').allTextContents();assert.equal(first.length,50);
    await pager.getByRole('button',{name:'Siguiente',exact:true}).click();
    await pager.getByText(`${total} registros · Página 2`,{exact:true}).waitFor();
    const second=await rows.locator('td:first-child > p:first-child').allTextContents();assert.equal(second.length,total-50);
    const actual=[...first,...second];assert.deepEqual(actual,codes);assert.equal(new Set(actual).size,total);
    const uniqueCode=codes.find(code=>codes.filter(x=>x.includes(code)).length===1);assert.ok(uniqueCode);
    await search.fill(uniqueCode);await pager.getByText('1 registros · Página 1',{exact:true}).waitFor();
    assert.equal(await rows.count(),1);assert.ok((await rows.innerText()).includes(uniqueCode));
    await search.fill('');await pager.getByText(`${total} registros · Página 1`,{exact:true}).waitFor();
    const last=requests.filter(url=>new URL(url).searchParams.has('consulta_id')).at(-1);
    assert.ok(last);const id=new URL(last).searchParams.get('consulta_id');
    await owner.query("UPDATE read_queries SET created_at=clock_timestamp()-interval '10 minutes',expires_at=clock_timestamp()-interval '1 minute' WHERE laboratory_id=$1 AND id=$2",[config.labId,id]);
    await pager.getByRole('button',{name:'Siguiente',exact:true}).click();
    const retry=page.getByRole('button',{name:'Reintentar',exact:true});await retry.waitFor();await retry.click();
    await pager.getByText(`${total} registros · Página 1`,{exact:true}).waitFor();assert.equal(await rows.count(),50);
    assert.ok(requests.some(url=>new URL(url).pathname.endsWith('/lista/consultas')));
    assert.ok(requests.every(url=>!new URL(url).pathname.endsWith('/consumo-up')));
    assert.deepEqual(errors,[]);
  }finally{await context.close();}
});
