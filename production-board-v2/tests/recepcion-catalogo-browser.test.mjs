import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {mkdir} from 'node:fs/promises';
import {startStack} from './surtido-browser-stack.mjs';
import {openReception} from './recepcion-browser-helpers.mjs';
import {evidenceRun} from './evidence-run.mjs';

// Deuda D1 · criterio J en NAVEGADOR REAL (Chromium) contra backend y PostgreSQL reales. Opt-in:
// INNOVATECH_RECEPCION_BROWSER=1. Sesión sintética por cookie (no es evidencia OIDC). El código de 100
// caracteres multibyte y escapables queda al final de la primera página (limit=20 de la interfaz):
// «Cargar más materiales» usa el next_cursor emitido y alcanza un SKU posterior sin duplicar filas.
const enabled=process.env.INNOVATECH_RECEPCION_BROWSER==='1';
// Capturas por ejecución (tests/evidence-run.mjs): nunca en la carpeta histórica de la entrega original.
const run=evidenceRun('deuda-D1');

test('D1-J catálogo de recepción paginado en navegador más allá de un código largo',{skip:!enabled,timeout:240000},async t=>{
 const s=await startStack(t,'D1J');const {owner,L}=s;
 const tag='D1J'+randomUUID().slice(0,8);
 const fill=['ñ','€','&','?','#','%','+',' ','/','"','\\','漢'];
 const codes=[];
 for(let n=0;n<26;n++) {
  let code=`${tag}-${String(n).padStart(2,'0')}-`;
  if(n===19) {let i=0;while(code.length<100) code+=fill[i++%fill.length];} else code+='corto';
  const id=randomUUID();await owner.query("INSERT INTO skus(laboratory_id,id,code,display_name,unit,synthetic) VALUES($1,$2,$3,'Material fixture D1-J · SINTÉTICO','g',true)",[L,id,code]);codes.push({id,code});
 }
 const expected=(await owner.query('SELECT id FROM skus WHERE laboratory_id=$1 AND active AND (code ILIKE $2 OR display_name ILIKE $2) ORDER BY code',[L,`%${tag}%`])).rows.map(r=>r.id);
 assert.deepEqual(expected,codes.map(c=>c.id),'orden real: el código largo es el 20.º');
 const who=await s.actor('RECEPTOR CATÁLOGO D1',[['inventario.recibir','laboratorio'],['inventario.leer','laboratorio']],20000);const page=who.page;
 const region=await openReception(page);
 await page.getByLabel('Buscar material',{exact:true}).fill(tag);await page.getByRole('button',{name:'Buscar',exact:true}).click();
 const list=page.getByRole('list',{name:'Materiales'});
 const rows=()=>list.locator('li[data-sku-id]').evaluateAll(r=>r.map(x=>x.getAttribute('data-sku-id')));
 await list.locator(`li[data-sku-id="${codes[19].id}"]`).waitFor();
 assert.deepEqual(await rows(),expected.slice(0,20));
 // Barrera: se retiene la respuesta REAL de la página siguiente; doble activación en la misma tarea.
 const held=[],requests=[];
 const handler=async route=>{const u=new URL(route.request().url());if(!u.searchParams.has('cursor')) return route.fallback();
  requests.push(u.searchParams.get('cursor'));const r=await route.fetch();await new Promise(o=>held.push(o));await route.fulfill({response:r});};
 await page.route('**/api/v1/inventario/recepcion/catalogo*',handler);
 let status=null;page.on('response',r=>{if(new URL(r.url()).searchParams.has('cursor')&&r.url().includes('/recepcion/catalogo')) status=r.status();});
 try {
  const more=region.locator('[data-paginator="materiales"]');
  await more.evaluate(b=>{b.click();b.click();});
  const end=Date.now()+20000;while(!held.length) {if(Date.now()>end) throw new Error('página siguiente no retenida');await new Promise(r=>setTimeout(r,25));}
  assert.equal(await more.getAttribute('aria-busy'),'true');
  held.forEach(o=>o());
  await list.locator(`li[data-sku-id="${codes[25].id}"]`).waitFor();
 } finally {held.forEach(o=>o());await page.unroute('**/api/v1/inventario/recepcion/catalogo*',handler);}
 assert.equal(requests.length,1,'una sola petición de la página siguiente');assert.equal(status,200,'el cursor emitido fue aceptado');
 const all=await rows();assert.deepEqual(all,expected);assert.equal(new Set(all).size,26,'sin filas duplicadas');
 assert.equal(await region.locator('[data-paginator="materiales"]').count(),0,'fin del catálogo');
 await page.getByRole('button',{name:`Elegir ${codes[22].code}`,exact:true}).click();
 assert.match(await region.locator('[data-field="material"]').innerText(),new RegExp(codes[22].code));
 await run.shot(page,'J-catalogo-paginado.png');
 console.log('D1-J',JSON.stringify({filas:all.length,unicas:new Set(all).size,peticiones_pagina_2:requests.length,cursor_bytes:Buffer.byteLength(requests[0]),estado:status}));
});
