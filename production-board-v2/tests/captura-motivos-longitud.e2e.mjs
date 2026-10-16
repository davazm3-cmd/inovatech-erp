import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from 'playwright';

const root=process.cwd();
const props={commercialAccess:{canRead:true,canEdit:true,canQuote:true,canRequote:true,frozen:false,closed:false,commercialRevision:'1'},
 current:{quote:{total:'1.00'},lines:[{work_line_key:'line-1',line_kind:'concepto',price_key:'principal',display_name:'Corona'}]},
 adminRevision:'1',contextId:'contexto-sintetico',works:[{id:'work-1',urgent:true,admin_revision:'1'}],
 reasonCodes:[{code:'otro',label:'Otro'}]};

test('CA-220: pegar 501 caracteres en motivos comerciales conserva el texto, muestra contador y bloquea callbacks',async()=>{
 const bundle=await build({stdin:{contents:`import React from 'react';import{createRoot}from'react-dom/client';import CotizacionCaptura from './apps/web/src/components/captura/CotizacionCaptura.jsx';window.calls=[];createRoot(document.getElementById('app')).render(React.createElement(CotizacionCaptura,{...${JSON.stringify(props)},onSaveQuote:v=>window.calls.push(['quote',v]),onCommercial:v=>window.calls.push(['commercial',v]),onUrgency:v=>window.calls.push(['urgency',v])}));`,resolveDir:root,loader:'jsx'},bundle:true,write:false,format:'iife',platform:'browser',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'}});
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage(),pageErrors=[];page.on('pageerror',e=>pageErrors.push(e.message));await page.setContent('<div id="app"></div>');await page.addScriptTag({content:bundle.outputFiles[0].text});
  const quote=page.getByRole('textbox',{name:'Motivo de la cotización'}),quoteButton=page.getByRole('button',{name:'Recotizar orden'});
  await quote.waitFor({timeout:5000}).catch(async()=>assert.fail(`No se montó cotización. Errores: ${pageErrors.join(' | ')}. HTML: ${(await page.content()).slice(0,1200)}`));
  await quote.fill('Q'.repeat(501));assert.equal((await quote.inputValue()).length,501);assert.equal(await quote.getAttribute('aria-invalid'),'true');assert.match(await page.locator('form').filter({has:quote}).textContent(),/501 \/ 500 caracteres/);assert.equal(await quoteButton.isDisabled(),true);assert.deepEqual(await page.evaluate(()=>window.calls),[]);
  await quote.fill('😀'.repeat(251));assert.match(await page.locator('form').filter({has:quote}).textContent(),/251 \/ 500 caracteres/);assert.equal(await quoteButton.isDisabled(),false);
  await quote.fill('😀'.repeat(501));assert.match(await page.locator('form').filter({has:quote}).textContent(),/501 \/ 500 caracteres/);assert.equal(await quoteButton.isDisabled(),true);
  await quote.fill('Q'.repeat(500));await quoteButton.click();assert.equal((await page.evaluate(()=>window.calls)).length,1);
  const commercial=page.getByRole('form',{name:'Editar descuentos y ajustes'});await commercial.getByRole('combobox',{name:'Línea de precio'}).selectOption('0');await commercial.getByRole('combobox',{name:'Operación'}).selectOption('ajuste');await commercial.getByRole('textbox',{name:'Monto'}).fill('1.00');
  const commercialReason=commercial.getByRole('textbox',{name:'Detalle del motivo'}),commercialButton=commercial.getByRole('button',{name:'Guardar cambio comercial'});
  await commercialReason.fill('A'.repeat(501));assert.equal((await commercialReason.inputValue()).length,501);assert.match(await commercial.textContent(),/501 \/ 500 caracteres/);assert.equal(await commercialButton.isDisabled(),true);assert.equal((await page.evaluate(()=>window.calls)).length,1);
  await commercialReason.fill('A'.repeat(500));await commercialButton.click();assert.equal((await page.evaluate(()=>window.calls)).length,2);
  const urgency=page.getByRole('form',{name:'Porcentaje de urgencia'});await urgency.getByRole('combobox',{name:'Trabajo urgente'}).selectOption('work-1');await urgency.getByRole('textbox',{name:'Porcentaje'}).fill('10');
  const urgencyReason=urgency.getByRole('textbox',{name:'Motivo'}),urgencyButton=urgency.getByRole('button',{name:'Guardar porcentaje de urgencia'});
  await urgencyReason.fill('U'.repeat(501));assert.equal((await urgencyReason.inputValue()).length,501);assert.match(await urgency.textContent(),/501 \/ 500 caracteres/);assert.equal(await urgencyButton.isDisabled(),true);assert.equal((await page.evaluate(()=>window.calls)).length,2);
  await urgencyReason.fill('U'.repeat(500));await urgencyButton.click();assert.deepEqual((await page.evaluate(()=>window.calls)).map(x=>x[0]),['quote','commercial','urgency']);
 }finally{await browser.close();}
});

test('CA-220/V-034: explicación de cancelación conserva 501, cuenta y bloquea la aplicación',async()=>{
 const metadata={order_revision:'4',terminated:false,actor:{can_resolve:true,can_apply:{cancelacion:true}},
  items:[{id:'solicitud-1',status:'abierta',revision:'1',base_order_revision:'4',request_kind:'cancelacion',reason:'Solicitud sintética'}],
  cancellation:{reasons:[{code:'otro',label:'Otro',requires_related:false}],related_orders:[]}};
 const bundle=await build({stdin:{contents:`import React from 'react';import{createRoot}from'react-dom/client';import Panel from './apps/web/src/components/captura/SolicitudesCambioOrdenPanel.jsx';window.calls=[];createRoot(document.getElementById('app')).render(React.createElement(Panel,{orderId:'orden-sintetica',contextId:'contexto-sintetico',initialMetadata:${JSON.stringify(metadata)}}));`,resolveDir:root,loader:'jsx'},
  plugins:[{name:'sin-servicios',setup(plugin){plugin.onResolve({filter:/^@\/lib\/(api|useApi)$/},args=>({path:args.path,namespace:'sin-servicios'}));plugin.onLoad({filter:/.*/,namespace:'sin-servicios'},args=>({contents:args.path.endsWith('/api')?"export const api=async()=>{throw Error('Sin servicio de prueba')};export const describeError=e=>e?.message||'Error de prueba'":"export const useCommand=()=>({enviarComando:async(path,body)=>{window.calls.push({path,body});return {operation_id:'operacion-sintetica'};}})",loader:'js'}));}}],
  bundle:true,write:false,format:'iife',platform:'browser',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'}});
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage(),pageErrors=[];page.on('pageerror',e=>pageErrors.push(e.message));await page.setContent('<div id="app"></div>');await page.addScriptTag({content:bundle.outputFiles[0].text});
  const decision=page.getByRole('textbox',{name:'Motivo del resultado'});
  await decision.waitFor({timeout:5000}).catch(async()=>assert.fail(`No se montó panel de solicitudes. Errores: ${pageErrors.join(' | ')}. HTML: ${(await page.content()).slice(0,1200)}`));
  await decision.fill('D'.repeat(20));
  await page.getByRole('combobox',{name:'Motivo del catálogo'}).selectOption('otro');
  const reason=page.getByRole('textbox',{name:'Explicación de cancelación'}),button=page.getByRole('button',{name:'Aplicar mediante el circuito autorizado'});
  await reason.fill('C'.repeat(501));assert.equal((await reason.inputValue()).length,501);assert.equal(await reason.getAttribute('aria-invalid'),'true');
  assert.match(await page.getByRole('group',{name:'Motivo de cancelación'}).textContent(),/501 \/ 500 caracteres/);
  assert.equal(await button.isDisabled(),true);assert.deepEqual(await page.evaluate(()=>window.calls),[]);
  await reason.fill('C'.repeat(500));await button.click();await page.waitForFunction(()=>window.calls.length===1);
  assert.equal((await page.evaluate(()=>window.calls))[0].body.cancellation.reason_text.length,500);
 }finally{await browser.close();}
});
