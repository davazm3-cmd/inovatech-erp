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
 commercialAccess:access,current:quote,initial:null,adminRevision:'1',contextId:'contexto-sintetico',
}));

test('R-113: la cotización es informativa; no hay motivo, «Recotizar orden» ni «Guardar cotización» con ningún acceso',()=>{
 for(const access of[{...base,canRequote:false},{...base,canRequote:true},{...base,canRequote:true,frozen:true}])
  for(const quote of[null,current])assert.doesNotMatch(render(access,quote),/Recotizar orden|Guardar cotización|Motivo de la cotización/);
 assert.match(render({...base,canRequote:true},null),/se guarda sola/);
 assert.match(render({...base,canRequote:true},current).replace(/<[^>]+>/g,' ').replace(/\s+/g,' '),/Total: \$100\.00/);
});

test('L6: ayuda de cotización comunica que el sistema cotiza solo',()=>{
 const guide=GUIAS_CAPTURA.find(row=>row.id==='captura.cotizacion');
 assert.match(guide.text,/la guarda sola el sistema/);
 assert.doesNotMatch(guide.text,/recotizar exige/);
});
