import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createServer} from 'vite';
import {GUIAS_CAPTURA} from '../shared/captura-ayuda.mjs';

let vite,RepeticionOrdenPanel;
before(async()=>{
 vite=await createServer({root:'apps/web',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'});
 RepeticionOrdenPanel=(await vite.ssrLoadModule('/src/components/captura/RepeticionOrdenPanel.jsx')).default;
});
after(async()=>vite?.close());

const render=(canCapture,permissions,initialMetadata={eligible_work_ids:['trabajo-sintetico'],reasons:[],source:{works:[]}})=>renderToStaticMarkup(React.createElement(RepeticionOrdenPanel,{
 orderId:'orden-sintetica',contextId:'contexto-sintetico',canCapture,permissions:{lab:permissions},initialMetadata,
}));

test('L12: repetición solo se ofrece con permiso de crear y contexto de captura vigente',()=>{
 assert.equal(render(false,['ordenes.crear']),'');
 assert.equal(render(true,['ordenes.leer']),'');
 assert.match(render(true,['ordenes.crear']),/Repetición de la orden/);
});

test('David 2026-11-19: sin trabajos entregados que repetir, el panel no aparece',()=>{
 assert.equal(render(true,['ordenes.crear'],{eligible_work_ids:[],reasons:[],source:{works:[]}}),'');
 assert.equal(render(true,['ordenes.crear'],null),'','mientras no hay datos tampoco se muestra');
});

test('L12: la ayuda exige contexto de recepción y permiso de crear',()=>{
 const guide=GUIAS_CAPTURA.find(item=>item.id==='captura.repeticion');
 assert.match(guide.text,/permiso para crear órdenes/);
 assert.match(guide.text,/contexto de recepción habilitado para ese cliente/);
});
