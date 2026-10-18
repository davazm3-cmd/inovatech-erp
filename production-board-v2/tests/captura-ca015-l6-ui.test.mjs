import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createServer} from 'vite';
import {GUIAS_CAPTURA} from '../shared/captura-ayuda.mjs';

let vite,CotizacionCaptura;
before(async()=>{
 vite=await createServer({root:'apps/web',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'});
 CotizacionCaptura=(await vite.ssrLoadModule('/src/components/captura/CotizacionCaptura.jsx')).default;
});
after(async()=>vite?.close());

const base={canRead:true,canQuote:true,canEdit:false,frozen:false,closed:false,commercialRevision:'0'};
const current={quote:{total:'100.00'},lines:[],works:[]};
const render=(access,quote)=>renderToStaticMarkup(React.createElement(CotizacionCaptura,{
 commercialAccess:access,current:quote,initial:null,adminRevision:'1',contextId:'contexto-sintetico',onSaveQuote:()=>{},
}));

test('L6: economía sola puede guardar cotización inicial y sólo revisión con economía muestra recotizar',()=>{
 const economyOnly={...base,canRequote:false};
 assert.match(render(economyOnly,null),/>Guardar cotización<\/button>/);
 assert.doesNotMatch(render(economyOnly,current),/Recotizar orden|Guardar cotización/);
 const both={...base,canRequote:true};
 assert.match(render(both,current),/>Recotizar orden<\/button>/);
 assert.doesNotMatch(render({...both,frozen:true},current),/Recotizar orden/);
});

test('L6: ayuda de cotización comunica las dos facultades',()=>{
 const guide=GUIAS_CAPTURA.find(row=>row.id==='captura.cotizacion');
 assert.match(guide.text,/Guardar la primera cotización requiere acceso a economía/);
 assert.match(guide.text,/recotizar exige además permiso para revisar órdenes/);
});
