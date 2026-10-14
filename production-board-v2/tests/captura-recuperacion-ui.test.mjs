import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'vite';
let vite,ui;
before(async()=>{vite=await createServer({root:'apps/web',optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'});ui=await vite.ssrLoadModule('/src/pages/CapturaOrdenPage.jsx');});
after(async()=>vite?.close());
test('el recibo confirmado conserva identidad y revisión aunque falle la lectura posterior',()=>{
 const receipt={order_id:'00000000-0000-4000-8000-000000000001',revision:'2',header_revision:'1',works:[]};
 const result=ui.estadoCapturaConfirmada(receipt,null);
 assert.equal(result.order_id,receipt.order_id);assert.equal(String(result.revision),'2');
 assert.equal(receipt.order_id,'00000000-0000-4000-8000-000000000001');
});
test('el recibo no elimina la cabecera comprobada ni muta la lectura anterior',()=>{
 const previous={order_id:'00000000-0000-4000-8000-000000000001',revision:'2',header:{patient_reference:'SINTETICO',dentition:'permanente'},works:[]};
 const before=structuredClone(previous);
 const receipt={order_id:previous.order_id,revision:'3',header_revision:'2'};
 const result=ui.estadoCapturaConfirmada(receipt,previous);
 assert.equal(result.order_id,previous.order_id);assert.equal(String(result.revision),'3');
 assert.deepEqual(result.header,previous.header);assert.deepEqual(previous,before);
});
