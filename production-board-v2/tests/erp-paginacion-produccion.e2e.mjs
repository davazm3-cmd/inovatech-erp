// UI → API → base sintética aislada. No usar contra el entorno de trabajo.
import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {owner,sesion,nuevaApp,cliente,config,capturarOrden} from '../apps/api/test-erp/helpers.js';
import {exigirBaseDePrueba} from '../dev/erp/volumen/comun.mjs';
import {BUSCAR_TABLERO} from './_produccion.mjs';
const port=process.env.ERP_WEB_PORT;
if (!/^302[1-9]$/.test(port ?? '')) throw new Error('Solo web del arnés aislado');
const BASE=`http://127.0.0.1:${port}`;
let browser,folio;
before(async()=>{
  await exigirBaseDePrueba(owner,config.db.database);
  const app=await nuevaApp();
  try {
    const http=cliente(app), recepcion=await sesion('recepcion');
    const order=await capturarOrden(http,recepcion,{patient:'Paginada antigua 400 · SINTÉTICO',
      works:Array.from({length:60},()=>({variant:'Corona de zirconio · EJEMPLO',quantity:'1'}))});
    folio=(await owner.query('SELECT folio FROM order_admin WHERE laboratory_id=$1 AND order_id=$2',[config.labId,order.orderId])).rows[0].folio;
    const c=await owner.connect();
    try {await c.query('BEGIN');await c.query('SET LOCAL session_replication_role=replica');
      await c.query("UPDATE orders SET submitted_at=now()-interval '400 days' WHERE laboratory_id=$1 AND id=$2",[config.labId,order.orderId]);await c.query('COMMIT');
    } catch(e) {await c.query('ROLLBACK');throw e;} finally {c.release();}
    const admin=await sesion('admin');
    const cut=await http.post(admin,'/api/v1/produccion/tablero/consultas',{q:'Paginada antigua 400'});
    assert.equal(cut.status,201,JSON.stringify(cut.body));
    const data=await http.get(admin,`/api/v1/produccion/tablero?consulta_id=${cut.body.consulta_id}&limit=50`);
    assert.equal(data.body.total,60,JSON.stringify({total:data.body.total,items:data.body.items?.length,error:data.body.code}));
    for(const [table,description,actor,extra] of [['nonconformities','description','detected_by',"'menor'"],['reworks','reason','created_by',"'inspeccion'"]]) {
      await owner.query(`INSERT INTO ${table}(laboratory_id,id,unit_id,order_id,${table==='nonconformities'?'severity':'origin'},${description},station_id,${actor},operation_id,created_at)
        SELECT b.laboratory_id,gen_random_uuid(),b.unit_id,b.order_id,${extra},'Paginada calidad 400 · SINTÉTICO',b.station_id,b.${actor},b.operation_id,
        transaction_timestamp()-interval '400 days' FROM (SELECT * FROM ${table} WHERE laboratory_id=$1 LIMIT 1) b CROSS JOIN generate_series(1,105)`,[config.labId]);
    }
  } finally {await app.close();}
  browser=await chromium.launch();
});
after(async()=>{await browser?.close();await owner.end();});
async function login(viewport={width:1500,height:950}) {
  const context=await browser.newContext({viewport,locale:'es-MX',timezoneId:'America/Mexico_City'});
  const page=await context.newPage(), errors=[], requests=[];
  page.on('pageerror',e=>errors.push(String(e)));page.on('request',r=>requests.push(new URL(r.url()).pathname+new URL(r.url()).search));
  await page.goto(BASE);await page.getByRole('button',{name:'Iniciar sesión'}).click();
  await page.waitForURL(u=>new URL(u).port===String(process.env.ERP_OIDC_PORT));
  await page.fill('#username','admin-lab');await page.fill('#password','Sintetico-local-123!');await page.click('#kc-login');
  await page.waitForURL(u=>u.toString().startsWith(BASE));
  await page.waitForSelector('[data-testid="aviso-entorno"]',{timeout:30000});
  return {context,page,errors,requests};
}
test('Producción: pendiente de 400 días, dos páginas y totales globales tras recarga',async()=>{
  const {context,page,errors,requests}=await login();
  try {
    await page.goto(`${BASE}/?modulo=produccion&pestana=tablero`);
    const search=page.getByPlaceholder(BUSCAR_TABLERO);
    await search.fill('Paginada antigua 400');
    const pager=page.getByLabel('Paginación');await pager.getByText('60 registros · Página 1',{exact:true}).waitFor();
    const cards=page.locator('article[aria-label^="Unidad de Producción"]');await page.waitForFunction(()=>document.querySelectorAll('article[aria-label^="Unidad de Producción"]').length===50);
    const first=await cards.evaluateAll(xs=>xs.map(x=>x.getAttribute('aria-label')));
    await pager.getByRole('button',{name:'Siguiente',exact:true}).click();await pager.getByText('60 registros · Página 2',{exact:true}).waitFor();
    // B8 (David, 2026-12-05): la paginación va abajo del tablero, no arriba.
    {const pg=await pager.boundingBox(),card=await cards.first().boundingBox();assert.ok(pg&&card&&pg.y>card.y,`paginación abajo: ${pg?.y} > ${card?.y}`);}
    const second=await cards.evaluateAll(xs=>xs.map(x=>x.getAttribute('aria-label')));assert.equal(second.length,10);assert.equal(new Set([...first,...second]).size,60);
    assert.ok((await page.locator('body').innerText()).includes(folio));
    await pager.getByRole('button',{name:'Anterior',exact:true}).click();await pager.getByText('60 registros · Página 1',{exact:true}).waitFor();
    await page.reload();await search.fill('Paginada antigua 400');await pager.getByText('60 registros · Página 1',{exact:true}).waitFor();
    assert.ok(!requests.some(p=>/^\/api\/v1\/(produccion\/unidades\?|calidad\/no-conformidades$|tablero\/ordenes\?dias_historial)/.test(p)),requests.join('\n'));
    assert.deepEqual(errors,[]);
  } finally {await context.close();}
});
for(const [tab,searchName] of [['no-conformidades','Buscar no conformidades'],['retrabajos','Buscar retrabajos']]) {
  test(tab+': búsqueda en servidor, tres páginas y selector de UP bajo demanda',async()=>{
    const {context,page,errors}=await login();
    try {
      await page.goto(`${BASE}/?modulo=produccion&pestana=${tab}`);
      await page.getByRole('textbox',{name:searchName,exact:true}).fill('No existe esta referencia · SINTÉTICO');
      await page.getByText(tab==='no-conformidades' ? 'Ninguna NC coincide con los filtros' : 'Ningún retrabajo coincide con los filtros',{exact:true}).waitFor();
      await page.getByRole('textbox',{name:searchName,exact:true}).fill('Paginada calidad 400');
      const pager=page.getByLabel('Paginación');await pager.getByText('105 registros · Página 1',{exact:true}).waitFor();
      await pager.getByRole('button',{name:'Siguiente',exact:true}).click();await pager.getByText('105 registros · Página 2',{exact:true}).waitFor();
      await pager.getByRole('button',{name:'Siguiente',exact:true}).click();await pager.getByText('105 registros · Página 3',{exact:true}).waitFor();
      await page.getByRole('button',{name:tab==='retrabajos'?'Crear retrabajo':'Registrar',exact:true}).click();
      const dialog=page.getByRole('dialog');await dialog.getByRole('textbox',{name:'Buscar unidad de producción',exact:true}).fill('UP-');
      await dialog.getByRole('combobox').first().click();await page.getByRole('option').first().waitFor();await page.getByRole('option').first().click();
      if(tab==='retrabajos') {await dialog.getByText('Paso anterior de la ruta',{exact:false}).waitFor();}
      assert.deepEqual(errors,[]);
    } finally {await context.close();}
  });
}
test('390×844: el listado productivo permite buscar y paginar',async()=>{
  const {context,page,errors}=await login({width:390,height:844});
  try {await page.goto(`${BASE}/?modulo=produccion&pestana=tablero`);
    await page.getByPlaceholder(BUSCAR_TABLERO).fill('Paginada antigua 400');
    const pager=page.getByLabel('Paginación');await pager.getByText('60 registros · Página 1',{exact:true}).waitFor();
    await pager.getByRole('button',{name:'Siguiente',exact:true}).click();await pager.getByText('60 registros · Página 2',{exact:true}).waitFor();assert.deepEqual(errors,[]);
  } finally {await context.close();}
});
